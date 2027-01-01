import { get as httpGet, type IncomingMessage } from "node:http";
import { get as httpsGet } from "node:https";
import { isIP } from "node:net";
import { publicAddress, publicUrl, UnsafeAddress } from "./fetch/network";

const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 15000;

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

export class ImageFetchError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "ImageFetchError";
  }
}

/** Don't serve HTML/SVG on our origin, even if the publisher labels it PNG. */
function raster(data: Buffer, declared: string): { data: Buffer; mime: string } {
  if (data.byteLength > MAX_BYTES) throw new ImageFetchError("Image exceeds the 12MB limit.", 413);
  const mime = declared.toLowerCase().replace(/^image\/jpg$/, "image/jpeg");
  const head = data.toString("latin1", 0, 16);
  if ((mime === "image/png" && head.startsWith("\x89PNG\r\n\x1a\n")) ||
      (mime === "image/jpeg" && head.startsWith("\xff\xd8\xff")) ||
      (mime === "image/webp" && head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") ||
      (mime === "image/avif" && /^ftypavi[fs]/.test(head.slice(4)))) {
    return { data, mime };
  }
  throw new ImageFetchError("Choose a JPEG, PNG, WebP or AVIF image.", 415);
}

async function download(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const address = await publicAddress(url);
  signal.throwIfAborted();
  const get = url.protocol === "https:" ? httpsGet : httpGet;
  return new Promise((resolve, reject) => {
    get({
      hostname: address, servername: isIP(host) ? undefined : host,
      path: url.pathname + url.search, signal, agent: false,
      headers: { Host: url.host, "User-Agent": UA, Accept: "image/*", Referer: url.origin },
    }, resolve).on("error", reject);
  });
}

export async function fetchImage(rawUrl: string): Promise<{ data: Buffer; mime: string }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    let url = publicUrl(rawUrl);
    for (let hop = 0; hop <= 5; hop++) {
      const res = await download(url, signal);
      try {
        const status = res.statusCode ?? 502;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          url = publicUrl(new URL(res.headers.location, url).href);
          continue;
        }
        if (status !== 200) throw new ImageFetchError(`Image host returned ${status}.`, 502);
        const mime = (res.headers["content-type"] ?? "").split(";")[0].trim();
        if (Number(res.headers["content-length"]) > MAX_BYTES) {
          throw new ImageFetchError("Image exceeds the 12MB limit.", 413);
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of res) {
          size += chunk.length;
          if (size > MAX_BYTES) throw new ImageFetchError("Image exceeds the 12MB limit.", 413);
          chunks.push(chunk);
        }
        return raster(Buffer.concat(chunks, size), mime);
      } finally {
        res.destroy();
      }
    }
    throw new ImageFetchError("Too many image redirects.", 502);
  } catch (error) {
    if (error instanceof ImageFetchError) throw error;
    if (error instanceof UnsafeAddress) throw new ImageFetchError(error.message, 403);
    if (signal.aborted) throw new ImageFetchError("Image request timed out.", 504);
    throw new ImageFetchError("Could not retrieve this image. Try another image.", 502);
  }
}

/** Splits a data: URL into bytes and mime type. */
export function parseDataUrl(dataUrl: string): { data: Buffer; mime: string } {
  const match = dataUrl.match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/);
  if (!match) throw new ImageFetchError("Malformed data URL.");
  const [, mime, isBase64, payload] = match;
  if (payload.length > MAX_BYTES * (isBase64 ? 4 / 3 : 3)) {
    throw new ImageFetchError("Image exceeds the 12MB limit.", 413);
  }
  try {
    return raster(isBase64 ? Buffer.from(payload, "base64") : Buffer.from(decodeURIComponent(payload)), mime);
  } catch (error) {
    if (error instanceof ImageFetchError) throw error;
    throw new ImageFetchError("Malformed image data.");
  }
}

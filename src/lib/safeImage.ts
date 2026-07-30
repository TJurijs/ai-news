import dns from "dns/promises";
import net from "net";

const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 15000;

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

export class ImageFetchError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ImageFetchError";
    this.status = status;
  }
}

function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
    return false;
  }
  const lower = address.toLowerCase();
  return (
    lower === "::1" ||
    lower === "::" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe80") ||
    lower.startsWith("::ffff:127.") ||
    lower.startsWith("::ffff:10.")
  );
}

/**
 * Fetches a remote image with the guards a URL-taking endpoint needs: scheme
 * allow-list, no internal network targets, a size cap, and a timeout.
 */
export async function fetchImage(
  rawUrl: string,
): Promise<{ data: Buffer; mime: string }> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ImageFetchError("Not a valid URL.");
  }
  if (!/^https?:$/.test(url.protocol)) {
    throw new ImageFetchError("Only http and https image URLs are supported.");
  }

  // Block internal targets before connecting.
  if (net.isIP(url.hostname)) {
    if (isPrivateAddress(url.hostname)) {
      throw new ImageFetchError("Refusing to fetch from a private address.", 403);
    }
  } else {
    let records;
    try {
      records = await dns.lookup(url.hostname, { all: true });
    } catch {
      throw new ImageFetchError(`Could not resolve ${url.hostname}.`, 502);
    }
    if (records.some((r) => isPrivateAddress(r.address))) {
      throw new ImageFetchError("Refusing to fetch from a private address.", 403);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": UA, Accept: "image/*,*/*;q=0.8", Referer: url.origin },
      redirect: "follow",
    });
    if (!res.ok) {
      throw new ImageFetchError(`Image host returned ${res.status}.`, res.status);
    }

    const declared = Number(res.headers.get("content-length") || 0);
    if (declared > MAX_BYTES) {
      throw new ImageFetchError("Image is larger than the 12MB limit.", 413);
    }

    const data = Buffer.from(await res.arrayBuffer());
    if (data.byteLength > MAX_BYTES) {
      throw new ImageFetchError("Image is larger than the 12MB limit.", 413);
    }

    const mime = (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
    if (!mime.startsWith("image/")) {
      throw new ImageFetchError(`Expected an image but got ${mime}.`, 415);
    }
    return { data, mime };
  } catch (error) {
    if (error instanceof ImageFetchError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ImageFetchError("Image request timed out.", 504);
    }
    throw new ImageFetchError(
      error instanceof Error ? error.message : "Image request failed.",
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Splits a data: URL into bytes and mime type. */
export function parseDataUrl(dataUrl: string): { data: Buffer; mime: string } {
  // [\s\S] rather than the /s flag, which needs a newer compile target.
  const match = dataUrl.match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/);
  if (!match) throw new ImageFetchError("Malformed data URL.");
  const [, mime, isBase64, payload] = match;
  const data = isBase64
    ? Buffer.from(payload, "base64")
    : Buffer.from(decodeURIComponent(payload), "utf8");
  if (!mime.startsWith("image/")) throw new ImageFetchError(`Expected an image but got ${mime}.`);
  if (data.byteLength > MAX_BYTES) throw new ImageFetchError("Image exceeds the 12MB limit.", 413);
  return { data, mime };
}

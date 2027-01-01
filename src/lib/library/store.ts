import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { LibraryEntry } from "@/types";

const LIBRARY_DIR = path.join(process.cwd(), "data", "library");
const FILES_DIR = path.join(LIBRARY_DIR, "files");
const INDEX_PATH = path.join(LIBRARY_DIR, "index.json");

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

/** Serialises index writes so concurrent saves can't clobber each other. */
let writeChain: Promise<unknown> = Promise.resolve();
function serialise<T>(task: () => Promise<T>): Promise<T> {
  const next = writeChain.then(task, task);
  writeChain = next.catch(() => {});
  return next;
}

async function readIndex(): Promise<LibraryEntry[]> {
  try {
    return JSON.parse(await fs.readFile(INDEX_PATH, "utf8")) as LibraryEntry[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Cannot read the image library. Check data/library/index.json.");
  }
}

async function writeIndex(entries: LibraryEntry[]): Promise<void> {
  await fs.mkdir(FILES_DIR, { recursive: true });
  const tmp = `${INDEX_PATH}.${randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(entries, null, 2), "utf8");
  await fs.rename(tmp, INDEX_PATH);
}

/**
 * Reads intrinsic dimensions straight from the file header. Avoids pulling in
 * a native image library just to label library entries.
 */
function readDimensions(buf: Buffer, mime: string): { width?: number; height?: number } {
  try {
    if (mime.includes("png") && buf.length > 24) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mime.includes("webp") && buf.length > 30 && buf.toString("ascii", 12, 16) === "VP8X") {
      return {
        width: 1 + buf.readUIntLE(24, 3),
        height: 1 + buf.readUIntLE(27, 3),
      };
    }
    if (mime.includes("jpeg") || mime.includes("jpg")) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buf[offset + 1];
        const length = buf.readUInt16BE(offset + 2);
        // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
        }
        offset += 2 + length;
      }
    }
  } catch {
    // Malformed or unsupported header — dimensions are optional metadata.
  }
  return {};
}

export async function listAll(): Promise<LibraryEntry[]> {
  return readIndex();
}

export async function get(id: string): Promise<{ entry: LibraryEntry; data: Buffer } | null> {
  const entry = (await readIndex()).find((e) => e.id === id);
  if (!entry) return null;
  try {
    return { entry, data: await fs.readFile(path.join(FILES_DIR, entry.file)) };
  } catch {
    return null;
  }
}

export interface SaveInput {
  data: Buffer;
  mime: string;
  keywords: string[];
  alt?: string;
  sourceUrl?: string;
  internal?: boolean;
}

export async function save(input: SaveInput): Promise<LibraryEntry> {
  const mime = EXT_BY_MIME[input.mime] ? input.mime : "image/jpeg";
  const id = randomUUID();
  const file = `${id}.${EXT_BY_MIME[mime]}`;
  const { width, height } = readDimensions(input.data, mime);

  return serialise(async () => {
    await fs.mkdir(FILES_DIR, { recursive: true });
    await fs.writeFile(path.join(FILES_DIR, file), input.data);
    const entry: LibraryEntry = {
      id,
      file,
      keywords: normaliseKeywords(input.keywords),
      alt: input.alt,
      sourceUrl: input.sourceUrl,
      width,
      height,
      mime,
      addedAt: new Date().toISOString(),
      useCount: 0,
      internal: input.internal || undefined,
    };
    await writeIndex([entry, ...(await readIndex())]);
    return entry;
  });
}

export async function remove(id: string): Promise<boolean> {
  return serialise(async () => {
    const entries = await readIndex();
    const entry = entries.find((e) => e.id === id);
    if (!entry) return false;
    await writeIndex(entries.filter((e) => e.id !== id));
    await fs.unlink(path.join(FILES_DIR, entry.file)).catch(() => {});
    return true;
  });
}

export async function update(
  id: string,
  patch: { keywords?: string[]; alt?: string; bumpUse?: boolean },
): Promise<LibraryEntry | null> {
  return serialise(async () => {
    const entries = await readIndex();
    const entry = entries.find((e) => e.id === id);
    if (!entry) return null;
    if (patch.keywords) entry.keywords = normaliseKeywords(patch.keywords);
    if (patch.alt !== undefined) entry.alt = patch.alt;
    if (patch.bumpUse) entry.useCount += 1;
    await writeIndex(entries);
    return entry;
  });
}

export function normaliseKeywords(keywords: string[]): string[] {
  return [
    ...new Set(
      keywords
        .flatMap((k) => String(k).split(/[,;]/))
        .map((k) => k.trim().toLowerCase())
        .filter((k) => k.length > 1 && k.length < 60),
    ),
  ];
}

/** Public URL used by the UI to render a library image. */
export function fileUrl(id: string): string {
  return `/api/library/${id}/file`;
}

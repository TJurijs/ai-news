import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { MAX_SOURCES, normalizeSources } from "./sources";
import type { Edition } from "@/types";

const file = path.join(process.cwd(), "data", "edition.json");
const imageUrl = z.string().max(16384).refine((value) => {
  if (/^\/api\/library\/[a-zA-Z0-9_-]+\/file$/.test(value)) return true;
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}, "Choose an image from the library or use an HTTP or HTTPS image URL.");

const candidate = z.object({
  url: imageUrl,
  origin: z.enum(["article", "search", "library"]),
  alt: z.string().optional(), libraryId: z.string().optional(),
  width: z.number().optional(), height: z.number().optional(), inArticle: z.boolean().optional(),
});
const story = z.object({
  id: z.string().trim().min(1).max(128),
  headline: z.string().trim().min(1).max(500),
  summary: z.string().trim().min(1).max(10000),
  imageSuggestion: z.string().max(10000).default(""),
  imageUrl: z.union([imageUrl, z.literal("")]).optional(),
  sourceUrl: z.string().optional(),
  sourceUrls: z.array(z.string()).optional(),
  imageQueries: z.array(z.string()).optional(),
  availableImages: z.array(candidate).optional(),
  createdAt: z.string().optional(),
}).transform((item, ctx) => {
  try {
    const sourceUrls = normalizeSources(item.sourceUrls ?? (item.sourceUrl ? [item.sourceUrl] : []));
    if (sourceUrls.length > MAX_SOURCES) throw new Error();
    return { ...item, sourceUrls, sourceUrl: sourceUrls[0] };
  } catch {
    ctx.addIssue({ code: "custom", message: `Provide up to ${MAX_SOURCES} valid source links per story.` });
    return z.NEVER;
  }
});

export const editionSchema = z.object({
  revision: z.number().int().nonnegative(),
  articles: z.array(story).max(100).refine(
    (stories) => new Set(stories.map(s => s.id)).size === stories.length,
    "Each story must have a different ID.",
  ),
});

export async function readEdition(): Promise<Edition> {
  try {
    return editionSchema.parse(JSON.parse(await fs.readFile(file, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { revision: 0, articles: [] };
    // Never let an unreadable draft be overwritten by a new empty one.
    throw new Error("Cannot read data/edition.json. Your saved edition has been left untouched.");
  }
}

export class EditionConflict extends Error {}

// Atomic rename prevents partial reads. Exclusively creating the lock also
// protects against separate Next workers and simultaneous CLI/browser edits.
export async function writeEdition(input: Edition): Promise<Edition> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  const lock = `${file}.lock`;
  const handle = await fs.open(lock, "wx").catch((err) => {
    if (err.code === "EEXIST") throw new EditionConflict("Another save is in progress. Refresh the edition and try again.");
    throw err;
  });
  try {
    const previous = await readEdition();
    if (input.revision !== previous.revision) {
      throw new EditionConflict("The edition changed in another window or tool. Refresh and retry your edit.");
    }
    const next = { ...input, revision: input.revision + 1 };
    await fs.writeFile(temp, JSON.stringify(next), { mode: 0o600 });
    if (previous.articles.length && !input.articles.length) {
      const backup = path.join(path.dirname(file), "last-cleared.json");
      await fs.copyFile(file, backup);
    }
    await fs.rename(temp, file);
    return next;
  } finally {
    await handle.close();
    await fs.unlink(lock);
    await fs.unlink(temp).catch(() => {});
  }
}

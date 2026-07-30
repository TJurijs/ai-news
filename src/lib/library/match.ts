import type { ImageCandidate, LibraryEntry } from "@/types";
import { fileUrl, listAll } from "./store";

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "with", "is",
  "its", "new", "says", "said", "at", "by", "from", "as", "that", "this",
  "will", "but", "not", "how", "why", "you", "your", "more", "than", "into",
  "after", "over", "amid", "could", "would", "about",
]);

function tokenise(terms: string[]): Set<string> {
  const out = new Set<string>();
  for (const term of terms) {
    const lower = String(term).toLowerCase().trim();
    if (lower.length > 1) out.add(lower); // keep multi-word phrases intact
    for (const word of lower.match(/[a-z0-9]{3,}/g) || []) {
      if (!STOP_WORDS.has(word)) out.add(word);
    }
  }
  return out;
}

function scoreEntry(entry: LibraryEntry, tokens: Set<string>): number {
  let score = 0;
  for (const keyword of entry.keywords) {
    if (tokens.has(keyword)) {
      score += 3; // whole-keyword hit, e.g. "nvidia"
      continue;
    }
    // Partial credit when a keyword's words appear among the article terms.
    const words = keyword.match(/[a-z0-9]{3,}/g) || [];
    if (words.length && words.every((w) => tokens.has(w))) score += 2;
    else if (words.some((w) => tokens.has(w))) score += 1;
  }
  return score;
}

/**
 * Finds saved images whose keywords overlap the article's search terms, so
 * recurring assets like company logos are offered without a fresh search.
 */
export async function matchLibrary(terms: string[], limit = 12): Promise<ImageCandidate[]> {
  const entries = await listAll();
  if (!entries.length) return [];

  const tokens = tokenise(terms);
  return entries
    .filter((entry) => !entry.internal)
    .map((entry) => ({ entry, score: scoreEntry(entry, tokens) }))
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.entry.useCount - a.entry.useCount ||
        b.entry.addedAt.localeCompare(a.entry.addedAt),
    )
    .slice(0, limit)
    .map(({ entry }) => ({
      url: fileUrl(entry.id),
      width: entry.width,
      height: entry.height,
      alt: entry.alt || entry.keywords.join(", "),
      origin: "library" as const,
      libraryId: entry.id,
    }));
}

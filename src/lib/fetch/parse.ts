import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import type { ArticleCandidate } from "./candidates";
import { checkAccess, ExtractionError, MIN_CHARS } from "./validation";

const MIN_TITLE_OVERLAP = 0.3;

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "with", "is",
  "its", "new", "says", "said", "at", "by", "from", "as", "that", "this",
  "will", "but", "not", "how", "why", "you", "your", "more", "than", "into",
]);

/**
 * Readability sometimes latches onto a neighbouring story in a recirculation
 * module. Comparing headline keywords against the body catches that.
 */
function titleOverlap(title: string, text: string): number {
  const words = (title || "").toLowerCase().match(/[a-z0-9]{4,}/g) || [];
  const keys = [...new Set(words)].filter((w) => !STOP_WORDS.has(w));
  if (keys.length < 3) return 1; // Too little signal to judge — don't penalise.
  const head = text.toLowerCase().slice(0, 2500);
  return keys.filter((k) => head.includes(k)).length / keys.length;
}

function readabilityParse(html: string, url: string) {
  const dom = new JSDOM(html, { url });
  try {
    const parsed = new Readability(dom.window.document, { maxElemsToParse: 15000 }).parse();
    return {
      title: parsed?.title || "",
      text: (parsed?.textContent || "").replace(/\s+/g, " ").trim(),
      byline: parsed?.byline || undefined,
      siteName: parsed?.siteName || undefined,
    };
  } finally {
    dom.window.close();
  }
}

type ParsedArticle = ReturnType<typeof readabilityParse> & {
  strategy: ArticleCandidate["strategy"];
  overlap: number;
};

/** Prefer a headline match. For comparable scores, keep the longer body. */
export function selectArticle(candidates: ArticleCandidate[], pageTitle: string, url: string): ParsedArticle {
  let best: ParsedArticle | null = null;
  for (const candidate of candidates) {
    const wrapped =
      candidate.strategy === "full" ? candidate.html : `<html><body>${candidate.html}</body></html>`;
    let parsed;
    try {
      parsed = readabilityParse(wrapped, url);
    } catch {
      continue;
    }
    if (parsed.text.length < MIN_CHARS) continue;
    const overlap = titleOverlap(pageTitle, parsed.text);
    if (
      !best ||
      overlap > best.overlap + 0.1 ||
      (Math.abs(overlap - best.overlap) <= 0.1 && parsed.text.length > best.text.length)
    ) {
      best = { ...parsed, strategy: candidate.strategy, overlap };
    }
  }

  if (!best) {
    throw new ExtractionError("Too little article text was readable. Paste the article text or try a direct link.");
  }

  checkAccess(best.text, pageTitle);

  if (best.overlap < MIN_TITLE_OVERLAP) {
    throw new ExtractionError(
      "The text on this page does not match the headline. Paste the article text or try its direct link.",
      422, "MISMATCH",
    );
  }
  return best;
}

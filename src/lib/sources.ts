import { stripTracking, unwrapRedirect } from "./url";

export const MAX_SOURCES = 5;

export function normalizeSources(values: string[]): string[] {
  return [...new Set(values.map((value) => {
    const raw = value.trim();
    if (!raw) return "";
    const cleaned = stripTracking(unwrapRedirect(raw));
    if (!/^https?:\/\//i.test(cleaned) || !URL.canParse(cleaned)) {
      throw new Error("Enter a complete source link starting with https:// or http://.");
    }
    const url = new URL(cleaned);
    if (url.username || url.password) throw new Error("Remove credentials from the source link.");
    if (url.href.length > 8192) throw new Error("Use a shorter, direct article link.");
    return cleaned;
  }).filter(Boolean))];
}

export function articleSources(article: { sourceUrls?: string[]; sourceUrl?: string }): string[] {
  const values = article.sourceUrls ?? (article.sourceUrl ? [article.sourceUrl] : []);
  // Old saves may contain invalid links. Never render executable URLs.
  return values.flatMap((value) => {
    try { return normalizeSources([value]); } catch { return []; }
  }).filter((url, index, all) => all.indexOf(url) === index);
}

export function sourceLabel(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

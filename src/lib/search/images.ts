import type { ImageCandidate } from "@/types";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

/**
 * DuckDuckGo's image endpoint needs a short-lived `vqd` token scraped from the
 * HTML search page first. Tokens are reusable for a while, so they're cached to
 * halve the request count on repeat searches.
 */
const vqdCache = new Map<string, { vqd: string; at: number }>();
const VQD_TTL_MS = 10 * 60 * 1000;

async function getVqd(query: string): Promise<string> {
  const cached = vqdCache.get(query);
  if (cached && Date.now() - cached.at < VQD_TTL_MS) return cached.vqd;

  const res = await fetch(
    `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`,
    { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(10000) },
  );
  if (!res.ok) throw new Error(`Image search unavailable (token request returned ${res.status}).`);

  const html = await res.text();
  const match = html.match(/vqd="([^"]+)"/) || html.match(/vqd=([\d-]+)&/);
  if (!match) throw new Error("Image search unavailable (could not read search token).");

  vqdCache.set(query, { vqd: match[1], at: Date.now() });
  return match[1];
}

interface DdgImageResult {
  image?: string;
  thumbnail?: string;
  width?: number;
  height?: number;
  title?: string;
}

export async function searchImages(query: string, limit = 24): Promise<ImageCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const vqd = await getVqd(trimmed);
  const url =
    `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(trimmed)}` +
    `&vqd=${encodeURIComponent(vqd)}&f=,,,&p=1`;

  const res = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    headers: { "User-Agent": UA, Accept: "application/json", Referer: "https://duckduckgo.com/" },
  });
  if (!res.ok) {
    // A stale token is the usual cause; drop it so the next attempt re-fetches.
    vqdCache.delete(trimmed);
    throw new Error(`Image search failed (${res.status}). Try again in a moment.`);
  }

  const data = (await res.json()) as { results?: DdgImageResult[] };
  const seen = new Set<string>();

  return (data.results || [])
    .filter((r): r is DdgImageResult & { image: string } => {
      if (!r.image || seen.has(r.image)) return false;
      if (!/^https?:/.test(r.image)) return false;
      // Match the article harvester: svg/gif don't survive Outlook.
      if (/\.(svg|gif)(\?|$)/i.test(r.image)) return false;
      seen.add(r.image);
      return true;
    })
    .slice(0, limit)
    .map<ImageCandidate>((r) => ({
      url: r.image,
      width: r.width,
      height: r.height,
      alt: r.title,
      origin: "search",
    }));
}

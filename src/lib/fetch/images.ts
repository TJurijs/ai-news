import type { Page } from "playwright";
import type { ImageCandidate } from "@/types";
import { publicUrl } from "./network";

/** Selectors that identify an article body across the CMSes we care about. */
export const ARTICLE_SCOPES = [
  "[itemprop='articleBody']",
  "[class*='wp-block-post-content' i]",
  "[class*='entry-content' i]",
  "[class*='article-body' i]",
  "[class*='article-content' i]",
  ".body.markup", // Substack
  "main article",
  "article",
];

/** Below this on either known axis an image is a logo, icon, or tracking pixel. */
const MIN_DIMENSION = 200;

/**
 * Filenames that are real images but never the story's picture. Some sites
 * (The Verge on short posts) even set one of these as og:image, so these are
 * demoted rather than dropped — still selectable, just never the default.
 */
const JUNK_FILENAME =
  /placehold|placeholder|default[-_.]|fallback|sprite|avatar|gravatar|logo|watermark|1x1|pixel|blank|transparent/i;

type RawCandidate = {
  url: string;
  width?: number;
  height?: number;
  alt?: string;
  inArticle: boolean;
  isSocial: boolean;
};

export async function harvestImages(page: Page): Promise<ImageCandidate[]> {
  const raw: RawCandidate[] = await page.evaluate((scopes) => {
    const out: RawCandidate[] = [];
    const seen = new Set<string>();

    const abs = (u: string | null) => {
      if (!u) return null;
      try {
        return new URL(u, document.baseURI).href;
      } catch {
        return null;
      }
    };

    // Lazy-loaded images report naturalWidth 0, so fall back to the size hints
    // that CMS and CDN filenames almost always carry.
    const inferFromUrl = (u: string): [number, number] => {
      let m = u.match(/[-_/](\d{2,4})x(\d{2,4})[._-]/);
      if (m) return [Number(m[1]), Number(m[2])];
      m = u.match(/[?&](?:w|width)=(\d{2,4})/i) || u.match(/\/w_(\d{2,4})/i);
      if (m) return [Number(m[1]), 0];
      m = u.match(/[-_.](\d{3,4})w[._]/i) || u.match(/\.width-(\d{2,4})/i);
      if (m) return [Number(m[1]), 0];
      return [0, 0];
    };

    const largestFromSrcset = (srcset: string | null) => {
      if (!srcset) return null;
      let best: string | null = null;
      let bestWidth = -1;
      for (const part of srcset.split(",")) {
        const bits = part.trim().split(/\s+/);
        if (!bits[0]) continue;
        const match = (bits[1] || "").match(/^(\d+)w$/);
        const width = match ? Number(match[1]) : 0;
        if (width >= bestWidth) {
          bestWidth = width;
          best = bits[0];
        }
      }
      return best;
    };

    const push = (
      candidate: string | null,
      width: number,
      height: number,
      alt: string | null,
      inArticle: boolean,
      isSocial: boolean,
    ) => {
      const url = abs(candidate);
      if (!url || url.length > 16384 || !/^https?:/.test(url) || seen.has(url)) return;
      // svg and gif don't render reliably in Outlook, so they're not useful here.
      if (/\.(svg|gif)(\?|$)/i.test(url)) return;
      let w = width;
      let h = height;
      if (!w && !h) [w, h] = inferFromUrl(url);
      seen.add(url);
      out.push({
        url,
        width: w || undefined,
        height: h || undefined,
        alt: alt?.slice(0, 500) || undefined,
        inArticle,
        isSocial,
      });
    };

    // The publisher's declared preview image is the most reliable hero.
    for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]', 'link[rel="image_src"]']) {
      for (const el of document.querySelectorAll(selector)) {
        const value = el.getAttribute("content") || el.getAttribute("href");
        push(value, 0, 0, "article preview image", true, true);
      }
    }

    const collect = (root: ParentNode, inArticle: boolean) => {
      for (const img of root.querySelectorAll("img")) {
        push(
          largestFromSrcset(img.getAttribute("srcset")) || img.currentSrc || img.getAttribute("src"),
          img.naturalWidth,
          img.naturalHeight,
          img.alt,
          inArticle,
          false,
        );
      }
      for (const source of root.querySelectorAll("picture source[srcset]")) {
        push(largestFromSrcset(source.getAttribute("srcset")), 0, 0, null, inArticle, false);
      }
    };

    const scope = document.querySelector(scopes.join(", "));
    if (scope) collect(scope, true);
    collect(document, false);
    return out;
  }, ARTICLE_SCOPES);

  const filtered = raw.filter((c) => {
    try { publicUrl(c.url); } catch { return false; }
    // Only reject on dimensions we actually know; unknown stays in.
    if (c.width && c.width < MIN_DIMENSION) return false;
    if (c.height && c.height < MIN_DIMENSION) return false;
    return true;
  });

  const score = (c: RawCandidate) => {
    if (JUNK_FILENAME.test(c.url)) return -1;
    return (c.isSocial ? 1e9 : 0) + (c.inArticle ? 1e6 : 0) + (c.width || 0) * (c.height || 0);
  };

  return filtered
    .sort((a, b) => score(b) - score(a))
    .slice(0, 100)
    .map<ImageCandidate>((c) => ({
      url: c.url,
      width: c.width,
      height: c.height,
      alt: c.alt,
      origin: "article",
      inArticle: c.inArticle,
    }));
}

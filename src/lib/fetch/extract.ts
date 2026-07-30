import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import type { ExtractedArticle } from "@/types";
import { canonicaliseArticleUrl, unwrapRedirect } from "../url";
import { getContext } from "./browser";
import { dismissConsent, removeOverlays } from "./consent";
import { ARTICLE_SCOPES, harvestImages } from "./images";

/** Carries an actionable reason and an HTTP status back to the UI. */
export class ExtractionError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.name = "ExtractionError";
    this.status = status;
  }
}

/**
 * Page regions that are usually not the article body.
 *
 * These are deliberately broad class-substring matches, which means they can
 * also match the article itself — Substack wraps posts in
 * `<article class="newsletter-post">`, so `[class*='newsletter']` would delete
 * the whole story. The removal pass below therefore protects the detected
 * article subtree and only strips small junk found inside it.
 */
const JUNK_SELECTORS = [
  "nav",
  "header",
  "footer",
  "aside",
  "form",
  "iframe",
  "noscript",
  "[role='navigation']",
  "[role='banner']",
  "[role='complementary']",
  "[class*='related' i]",
  "[class*='recirc' i]",
  "[class*='promo' i]",
  "[class*='newsletter' i]",
  "[class*='sidebar' i]",
  "[class*='advert' i]",
  "[class*='most-read' i]",
  "[class*='trending' i]",
  "[class*='subscribe' i]",
  "[class*='more-from' i]",
  "[id*='comments' i]",
  "[data-testid*='recirc' i]",
  ".ad",
];

const CONSENT_SIGNS = [
  "manage your consent preferences",
  "targeted advertising",
  "these cookies allow us",
  "strictly necessary cookies",
  "consent preferences",
  "privacy center",
  "store and/or access information on a device",
  "we and our partners use cookies",
];

const PAYWALL_SIGNS = [
  "subscribe to continue",
  "sign in to read",
  "become a subscriber",
  "this article is for subscribers",
];

const MIN_CHARS = 400;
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
  const parsed = new Readability(dom.window.document).parse();
  return {
    title: parsed?.title || "",
    text: (parsed?.textContent || "").replace(/\s+/g, " ").trim(),
    byline: parsed?.byline || undefined,
    siteName: parsed?.siteName || undefined,
  };
}

function validate(text: string, url: string): void {
  const lower = text.toLowerCase();
  if (text.length < MIN_CHARS) {
    throw new ExtractionError(
      `Only ${text.length} characters of article text could be extracted from ${url} (need at least ${MIN_CHARS}). The page may be a listing, a video, or behind a wall.`,
    );
  }
  const consentHits = CONSENT_SIGNS.filter((s) => lower.includes(s));
  if (consentHits.length >= 2) {
    throw new ExtractionError(
      `${url} returned a cookie-consent page instead of the article (matched "${consentHits[0]}"). The consent wall could not be dismissed automatically.`,
    );
  }
  const paywallHits = PAYWALL_SIGNS.filter((s) => lower.includes(s));
  if (paywallHits.length && text.length < 1200) {
    throw new ExtractionError(
      `${url} appears to be paywalled (matched "${paywallHits[0]}"). Only ${text.length} characters were readable.`,
    );
  }
}

export async function fetchArticle(rawUrl: string): Promise<ExtractedArticle> {
  // Newsletter click-trackers hide the article inside a query parameter; fetch
  // the real page rather than the redirector.
  const url = unwrapRedirect(rawUrl.trim());

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new ExtractionError(`"${url}" is not a valid URL.`, 400);
  }
  if (!/^https?:$/.test(parsedUrl.protocol)) {
    throw new ExtractionError("Only http and https URLs are supported.", 400);
  }

  const context = await getContext();
  const page = await context.newPage();

  try {
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    const status = response?.status() ?? 0;
    if (status >= 400) {
      throw new ExtractionError(
        `${url} returned HTTP ${status}. The site is blocking automated access; open it in your browser and use a different source.`,
        status,
      );
    }

    await dismissConsent(page);
    await removeOverlays(page);

    // Nudge lazy-loading images into existence before harvesting.
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) {
        window.scrollBy(0, window.innerHeight * 1.5);
        await new Promise((r) => setTimeout(r, 200));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});

    // Images first: scrubbing junk below would strip figure wrappers.
    const images = await harvestImages(page);

    const { candidates, pageTitle, canonical, ogUrl } = await page.evaluate(
      ({ junk, scopes }) => {
        // Densest-text container: works on sites with no <article> element
        // and no recognisable content class.
        const findDensest = () => {
          const blocks = document.querySelectorAll("div, section, main, article");
          let best: Element | null = null;
          let bestScore = 0;
          for (const el of blocks) {
            const paragraphs = el.querySelectorAll(":scope > p").length;
            if (paragraphs < 3) continue;
            const score = paragraphs * 1000 + (el.textContent || "").length;
            if (score > bestScore) {
              bestScore = score;
              best = el;
            }
          }
          if (best) return best;

          // Some sites nest paragraphs deeper, leaving no direct-child match.
          // Without this fallback there'd be nothing to protect from the junk
          // pass, which is how a whole article can get deleted.
          let deepest: Element | null = null;
          let deepestCount = 0;
          for (const el of blocks) {
            const paragraphs = el.querySelectorAll("p").length;
            if (paragraphs < 3 || (el.textContent || "").length < 500) continue;
            // Prefer the smallest container holding that many paragraphs.
            if (
              paragraphs > deepestCount ||
              (paragraphs === deepestCount &&
                deepest &&
                (el.textContent || "").length < (deepest.textContent || "").length)
            ) {
              deepestCount = paragraphs;
              deepest = el;
            }
          }
          return deepest;
        };

        // Identify the article *before* deleting anything, so it can be spared.
        const scoped = document.querySelector(scopes.join(", "));
        const densest = findDensest();
        const protectedRoot = scoped ?? densest;

        for (const selector of junk) {
          for (const el of document.querySelectorAll(selector)) {
            if (protectedRoot) {
              // Never remove the article or anything wrapping it.
              if (el === protectedRoot || el.contains(protectedRoot)) continue;
              // Inside the article, only strip small widgets (inline CTAs),
              // never substantial prose.
              if (protectedRoot.contains(el) && (el.textContent || "").length > 400) continue;
            }
            el.remove();
          }
        }

        const html: { strategy: string; html: string }[] = [];
        if (scoped?.isConnected) html.push({ strategy: "scoped", html: scoped.outerHTML });
        if (densest?.isConnected && densest !== scoped) {
          html.push({ strategy: "densest", html: densest.outerHTML });
        }

        html.push({ strategy: "full", html: document.documentElement.outerHTML });

        return {
          candidates: html,
          pageTitle:
            document.querySelector('meta[property="og:title"]')?.getAttribute("content") ||
            document.querySelector("h1")?.textContent ||
            document.title ||
            "",
          canonical: document.querySelector("link[rel='canonical']")?.getAttribute("href") || null,
          ogUrl: document.querySelector('meta[property="og:url"]')?.getAttribute("content") || null,
        };
      },
      { junk: JUNK_SELECTORS, scopes: ARTICLE_SCOPES },
    );

    // Pick the candidate whose body best matches the real headline, preferring
    // longer text when overlap is comparable.
    let best: (ReturnType<typeof readabilityParse> & { strategy: string; overlap: number }) | null =
      null;
    for (const candidate of candidates) {
      const wrapped =
        candidate.strategy === "full" ? candidate.html : `<html><body>${candidate.html}</body></html>`;
      let parsed;
      try {
        parsed = readabilityParse(wrapped, url);
      } catch {
        continue;
      }
      if (!parsed.text) continue;
      const overlap = titleOverlap(pageTitle, parsed.text);
      const enriched = { ...parsed, strategy: candidate.strategy, overlap };
      if (!best) {
        best = enriched;
        continue;
      }
      const beats =
        overlap > best.overlap + 0.1 ||
        (Math.abs(overlap - best.overlap) <= 0.1 && parsed.text.length > best.text.length);
      if (beats && parsed.text.length >= MIN_CHARS) best = enriched;
    }

    if (!best || !best.text) {
      throw new ExtractionError(`No article text could be extracted from ${url}.`);
    }

    validate(best.text, url);

    if (best.overlap < MIN_TITLE_OVERLAP) {
      throw new ExtractionError(
        `The text extracted from ${url} doesn't match its headline ("${pageTitle.slice(0, 60)}") — it likely belongs to a different story on the page. Try the article's canonical URL.`,
      );
    }

    return {
      title: pageTitle.trim() || best.title,
      text: best.text,
      // page.url() is post-redirect; the page's own canonical is cleaner still.
      canonicalUrl: canonicaliseArticleUrl(page.url(), [canonical, ogUrl]),
      byline: best.byline,
      siteName: best.siteName,
      images,
      titleOverlap: best.overlap,
      strategy: best.strategy,
    };
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
    if (/Timeout|timeout/.test(message)) {
      throw new ExtractionError(`${url} took too long to load (30s timeout).`, 504);
    }
    throw new ExtractionError(`Could not load ${url}: ${message}`, 502);
  } finally {
    await page.close().catch(() => {});
  }
}

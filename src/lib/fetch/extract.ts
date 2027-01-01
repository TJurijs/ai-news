import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import type { ExtractedArticle } from "@/types";
import { canonicaliseArticleUrl, unwrapRedirect } from "../url";
import { getContext } from "./browser";
import { dismissConsent, removeOverlays } from "./consent";
import { ARTICLE_SCOPES, harvestImages } from "./images";
import { checkAccess, checkResponse, ExtractionError, MIN_CHARS } from "./validation";
import { publicUrl, UnsafeAddress } from "./network";

export { ExtractionError } from "./validation";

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
  "script",
  "style",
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

export async function fetchArticle(rawUrl: string, signal?: AbortSignal): Promise<ExtractedArticle> {
  const url = unwrapRedirect(rawUrl.trim());
  const timeout = AbortSignal.timeout(30000);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let context: Awaited<ReturnType<typeof getContext>> | undefined;
  const close = () => context?.close().catch(() => {});

  try {
    publicUrl(url);
    stop.throwIfAborted();
    context = await getContext();
    stop.throwIfAborted();
    stop.addEventListener("abort", close, { once: true });
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
    checkResponse(response?.status() ?? 0);
    const mime = response?.headers()["content-type"]?.split(";")[0].trim();
    if (mime && !["text/html", "application/xhtml+xml", "text/plain"].includes(mime)) {
      throw new ExtractionError("This link does not lead to an article page. Paste its text or choose another link.");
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
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});

    const visible = await page.evaluate(() => ({
      title: document.title,
      text: document.body.innerText.slice(0, 100000),
    }));
    checkAccess(visible.text, visible.title);

    // If optional image discovery fails, the article is still usable.
    const images = await harvestImages(page).catch(() => []);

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

        // Scripts/styles are never article prose. Strip them even inside a
        // protected article before JSDOM parses the HTML on the server.
        document.querySelectorAll("script, style").forEach((el) => el.remove());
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
          candidates: html.filter((item) => item.html.length <= 2_000_000),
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
      if (parsed.text.length < MIN_CHARS) continue;
      const overlap = titleOverlap(pageTitle, parsed.text);
      const enriched = { ...parsed, strategy: candidate.strategy, overlap };
      if (!best) {
        best = enriched;
        continue;
      }
      const beats =
        overlap > best.overlap + 0.1 ||
        (Math.abs(overlap - best.overlap) <= 0.1 && parsed.text.length > best.text.length);
      if (beats) best = enriched;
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
    const canonicalUrl = canonicaliseArticleUrl(page.url(), [canonical, ogUrl]);
    publicUrl(canonicalUrl);
    stop.throwIfAborted();

    return {
      title: pageTitle.trim() || best.title,
      text: best.text,
      canonicalUrl,
      byline: best.byline,
      siteName: best.siteName,
      images,
      titleOverlap: best.overlap,
      strategy: best.strategy,
    };
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    if (error instanceof UnsafeAddress) throw new ExtractionError(error.message, 400, "UNSAFE_URL");
    const message = error instanceof Error ? error.message : "";
    if (timeout.aborted || /timeout/i.test(message)) {
      throw new ExtractionError("The page took too long to load. Retry or paste the article text.", 504, "TIMEOUT");
    }
    if (/executable doesn't exist|playwright install/i.test(message)) {
      throw new ExtractionError(
        "Chromium is missing. Run npx playwright install chromium or paste the article text.",
        503, "BROWSER_UNAVAILABLE",
      );
    }
    throw new ExtractionError("Could not load the page. Check the link or paste the article text.", 502, "NETWORK");
  } finally {
    stop.removeEventListener("abort", close);
    await close();
  }
}

import type { Page } from "playwright";
import { ARTICLE_SCOPES } from "./images";

export interface ArticleCandidate {
  strategy: "scoped" | "densest" | "full";
  html: string;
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

/** Run after image discovery. Cleaning the DOM removes elements from the page. */
export function collectCandidates(page: Page) {
  return page.evaluate(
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

      const candidates: ArticleCandidate[] = [];
      if (scoped?.isConnected) candidates.push({ strategy: "scoped", html: scoped.outerHTML });
      if (densest?.isConnected && densest !== scoped) {
        candidates.push({ strategy: "densest", html: densest.outerHTML });
      }

      candidates.push({ strategy: "full", html: document.documentElement.outerHTML });

      return {
        candidates: candidates.filter((item) => item.html.length <= 2_000_000),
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
}

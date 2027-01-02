import type { ExtractedArticle } from "@/types";
import { canonicaliseArticleUrl, unwrapRedirect } from "../url";
import { getContext } from "./browser";
import { dismissConsent, removeOverlays } from "./consent";
import { collectCandidates } from "./candidates";
import { selectArticle } from "./parse";
import { harvestImages } from "./images";
import { checkAccess, checkResponse, ExtractionError } from "./validation";
import { publicUrl, UnsafeAddress } from "./network";

export { ExtractionError } from "./validation";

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

    const { candidates, pageTitle, canonical, ogUrl } = await collectCandidates(page);
    const best = selectArticle(candidates, pageTitle, url);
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

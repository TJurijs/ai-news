import { AIError, summariseArticle } from "@/lib/ai";
import { inputFailure, readBody, readSources, unavailable } from "@/lib/fetch/sources";
import { invalid, MAX_TEXT } from "@/lib/fetch/validation";
import { matchLibrary } from "@/lib/library/match";
import type { ImageCandidate } from "@/types";

export const runtime = "nodejs";
export const maxDuration = 180;

export async function POST(req: Request) {
  try {
    const body = await readBody(req);
    const { provider, model } = body;
    if (provider !== undefined && provider !== "codex" && provider !== "gemini") {
      invalid("Select Codex or Gemini.");
    }
    if (model !== undefined && typeof model !== "string") invalid("Model must be a string.");

    const { extracted, links, failures } = await readSources(body, req.signal);
    if (!extracted.length || (failures.length && !body.allowPartial)) {
      return unavailable(failures, extracted.length);
    }

    const article = extracted[0];
    const budget = Math.floor(MAX_TEXT / extracted.length);
    // Keep gift-link tokens and URL query strings out of model requests.
    const content = extracted.map((item, i) => {
      const site = item.canonicalUrl ? new URL(item.canonicalUrl).hostname : "Pasted text";
      return `SOURCE ${i + 1}: ${site}\n${item.text.slice(0, budget)}`;
    }).join("\n\n");
    req.signal.throwIfAborted();
    const summary = await summariseArticle(content, { provider, model, signal: req.signal });

    const libraryMatches = await matchLibrary([
      ...summary.imageQueries,
      ...summary.headline.split(/\s+/),
    ]).catch(() => []);
    const seen = new Set<string>();
    const availableImages: ImageCandidate[] = [
      ...libraryMatches, ...extracted.flatMap((item) => item.images),
    ].filter(({ url }) => {
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    });

    return Response.json({
      ...summary,
      sourceUrl: links[0],
      sourceUrls: links,
      availableImages,
      warnings: failures,
      meta: {
        extractedChars: extracted.reduce((total, item) => total + item.text.length, 0),
        sourceCount: links.length || 1,
        titleOverlap: Number(article.titleOverlap.toFixed(2)),
        strategy: article.strategy,
        siteName: article.siteName,
        imageCount: availableImages.length,
        libraryMatches: libraryMatches.length,
      },
    });
  } catch (error) {
    if (error instanceof AIError && !req.signal.aborted) {
      return Response.json({ error: error.message, code: "AI_ERROR" }, { status: error.status });
    }
    return inputFailure(error, req.signal);
  }
}

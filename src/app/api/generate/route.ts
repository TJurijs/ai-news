import { NextResponse } from "next/server";
import { ExtractionError, fetchArticle } from "@/lib/fetch/extract";
import { DEFAULT_MODEL, GeminiError, summariseArticle } from "@/lib/gemini";
import { matchLibrary } from "@/lib/library/match";
import type { ImageCandidate } from "@/types";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  let url: string;
  let model: string;
  try {
    const body = await req.json();
    url = typeof body.url === "string" ? body.url.trim() : "";
    model = typeof body.model === "string" && body.model ? body.model : DEFAULT_MODEL;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!url) {
    return NextResponse.json({ error: "A URL is required." }, { status: 400 });
  }

  try {
    const article = await fetchArticle(url);
    const summary = await summariseArticle(article.text, model);

    // Surface previously saved images that match this article's keywords, so
    // logos and stock shots don't have to be found again.
    const libraryMatches = await matchLibrary([
      ...summary.imageQueries,
      ...summary.headline.split(/\s+/),
    ]);

    const availableImages: ImageCandidate[] = [...libraryMatches, ...article.images];

    return NextResponse.json({
      ...summary,
      // The cleaned link, not what was pasted: redirects followed, tracking gone.
      sourceUrl: article.canonicalUrl,
      availableImages,
      meta: {
        extractedChars: article.text.length,
        titleOverlap: Number(article.titleOverlap.toFixed(2)),
        strategy: article.strategy,
        siteName: article.siteName,
        imageCount: article.images.length,
        libraryMatches: libraryMatches.length,
      },
    });
  } catch (error) {
    if (error instanceof ExtractionError || error instanceof GeminiError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to process request";
    console.error("Error generating article:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { fetchArticle } from "@/lib/fetch/extract";
import { cleanUrls, failureInfo, inputFailure, readBody, unavailable } from "@/lib/fetch/sources";
import { invalid, MAX_TEXT } from "@/lib/fetch/validation";

export const runtime = "nodejs";
export const maxDuration = 45;

/** Read one source without invoking an AI provider or changing the edition. */
export async function POST(req: Request) {
  let url: string | undefined;
  try {
    const body = await readBody(req);
    [url] = cleanUrls([body.url]);
    if (!url) invalid("Enter the article link.");
    const article = await fetchArticle(url, req.signal);
    return Response.json({
      ...article,
      text: article.text.slice(0, MAX_TEXT),
      truncated: article.text.length > MAX_TEXT,
    });
  } catch (error) {
    if (url && !req.signal.aborted) return unavailable([{ url, ...failureInfo(error) }], 0);
    return inputFailure(error, req.signal);
  }
}

import { MAX_SOURCES, normalizeSources } from "../sources";
import { fetchArticle } from "./extract";
import { checkAccess, ExtractionError, invalid, MAX_TEXT } from "./validation";
import type { ExtractedArticle } from "@/types";

interface Failure {
  url: string;
  error: string;
  code: string;
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const data = await req.json().catch(() => null);
  if (!data || typeof data !== "object" || Array.isArray(data)) invalid("Expected a JSON object.");
  return data;
}

export function cleanUrls(input: unknown): string[] {
  if (!Array.isArray(input) || input.some((url) => typeof url !== "string")) {
    invalid("Sources must be a list of links.");
  }
  let urls: string[];
  try {
    urls = normalizeSources(input);
  } catch (error) {
    invalid(error instanceof Error ? error.message : "Check the source links.");
  }
  if (urls.length > MAX_SOURCES) invalid(`Use at most ${MAX_SOURCES} links per story.`);
  return urls;
}

/** Never refetch a protected page in paste mode. Links are citations only. */
export async function readSources(body: Record<string, unknown>, signal: AbortSignal) {
  const urls = cleanUrls(body.urls !== undefined ? body.urls : body.url !== undefined ? [body.url] : []);
  if (body.allowPartial !== undefined && typeof body.allowPartial !== "boolean") {
    invalid("allowPartial must be a boolean.");
  }
  if (body.text !== undefined) {
    if (typeof body.text !== "string" || !body.text.trim()) invalid("Paste the article text first.");
    const text = body.text.trim();
    if (text.length > MAX_TEXT) invalid(`Paste an excerpt of up to ${MAX_TEXT} characters.`);
    checkAccess(text);
    return {
      extracted: [{ title: "", text, canonicalUrl: urls[0] ?? "", images: [], titleOverlap: 1, strategy: "pasted" } as ExtractedArticle],
      links: urls,
      failures: [] as Failure[],
    };
  }
  if (!urls.length) invalid("Enter an article link or paste the article text.");

  // Keep the original order even when sources finish out of order. Limit
  // concurrent pages so a multi-link story does not overload local Chromium.
  const extracted: ExtractedArticle[] = [];
  const failures: Failure[] = [];
  for (let i = 0; i < urls.length; i += 3) {
    signal.throwIfAborted();
    const batch = urls.slice(i, i + 3);
    const results = await Promise.allSettled(batch.map((url) => fetchArticle(url, signal)));
    signal.throwIfAborted();
    results.forEach((result, index) => {
      if (result.status === "fulfilled") {
        extracted.push(result.value);
      } else {
        const { error, code } = failureInfo(result.reason);
        failures.push({ url: batch[index], error, code });
      }
    });
  }
  return { extracted, links: normalizeSources(extracted.map((item) => item.canonicalUrl)), failures };
}

export function failureInfo(error: unknown) {
  return error instanceof ExtractionError
    ? { error: error.message, code: error.code }
    : { error: "Could not read the article. Retry or paste the text.", code: "UNREADABLE" };
}

export function unavailable(failures: Failure[], readableCount: number) {
  const error = failures.length === 1 ? failures[0].error
    : `Could not read ${failures.length} sources. Replace the links or paste the article text.`;
  return Response.json({ error, code: "SOURCE_UNAVAILABLE", failures, readableCount }, { status: 422 });
}

export function inputFailure(error: unknown, signal: AbortSignal) {
  if (signal.aborted) {
    return Response.json({ error: "Request cancelled.", code: "CANCELLED" }, { status: 499 });
  }
  return Response.json(failureInfo(error), {
    status: error instanceof ExtractionError ? error.status : 500,
  });
}

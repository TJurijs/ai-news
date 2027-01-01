import { z } from "zod";
import { AIError, chatGPT } from "./codex";
import { readConfig } from "./config";
import { formatNewsletterSubject } from "./email/subject";
import * as gemini from "./gemini";
import { MODELS } from "./models";
import { subjectPrompt, summaryPrompt } from "./prompts";
import type { Article, Provider } from "@/types";

export { AIError };
type Options = { provider?: Provider; model?: string; signal?: AbortSignal };

const summary = z.object({
  headline: z.string(), summary: z.string(), imageSuggestion: z.string(), imageQueries: z.array(z.string()),
});
const subject = z.object({ hooks: z.array(z.object({ story: z.number().int(), text: z.string() })) });

function providerError(error: unknown): never {
  if (error instanceof AIError) throw error;
  if (error instanceof gemini.GeminiError) throw new AIError(error.message, error.status);
  throw new AIError("The writing model returned an invalid response. Try again or change providers in Settings.");
}

export async function summariseArticle(content: string, opts: Options = {}): Promise<gemini.Summary> {
  const config = await readConfig();
  const provider = opts.provider ?? config.provider;
  const model = opts.model || config.model;
  if (provider === "gemini" && !MODELS.some(m => m.id === model)) throw new AIError("Unknown Gemini model.", 400);
  try {
    const data = provider === "codex"
      ? await chatGPT(summaryPrompt(content), summary, opts.signal)
      : summary.parse(await gemini.summariseArticle(content, model));
    if (!data.headline.trim() || !data.summary.trim()) throw new AIError("The model returned an empty story. Try again.");
    return data;
  } catch (error) { providerError(error); }
}

export async function generateNewsletterSubject(articles: Pick<Article, "headline" | "summary">[], weeks: number, opts: Options) {
  try {
    if (opts.provider === "gemini") return await gemini.generateNewsletterSubject(articles, weeks, opts.model);
    const { hooks } = await chatGPT(subjectPrompt(articles), subject, opts.signal);
    return formatNewsletterSubject(hooks, articles.length, weeks);
  } catch (error) { providerError(error); }
}

import { subjectPrompt, summaryPrompt } from "./prompts";
import {
  GoogleGenerativeAI,
  SchemaType,
  HarmCategory,
  HarmBlockThreshold,
} from "@google/generative-ai";

import { DEFAULT_MODEL } from "./models";
import { formatNewsletterSubject } from "./email/subject";
import type { Article } from "@/types";

export { DEFAULT_MODEL, MODELS } from "./models";

export interface Summary {
  headline: string;
  summary: string;
  imageSuggestion: string;
  imageQueries: string[];
}

const SAFETY_SETTINGS = [
  HarmCategory.HARM_CATEGORY_HARASSMENT,
  HarmCategory.HARM_CATEGORY_HATE_SPEECH,
  HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
  HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
].map((category) => ({ category, threshold: HarmBlockThreshold.BLOCK_NONE }));

export class GeminiError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "GeminiError";
    this.status = status;
  }
}

/** Uses only the story copy; recipient addresses and newsletter HTML stay local. */
export async function generateNewsletterSubject(
  articles: Pick<Article, "headline" | "summary">[],
  weeks: number,
  modelName: string = DEFAULT_MODEL,
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiError("GEMINI_API_KEY is not set.");
  const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
    model: modelName,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          hooks: {
            type: SchemaType.ARRAY,
            items: {
              type: SchemaType.OBJECT,
              properties: { story: { type: SchemaType.INTEGER }, text: { type: SchemaType.STRING } },
              required: ["story", "text"],
            },
          },
        },
        required: ["hooks"],
      },
    },
  }, { timeout: 15000 });
  const prompt = subjectPrompt(articles);
  let result: string;
  try {
    result = (await model.generateContent(prompt)).response.text();
  } catch (error) {
    const failure = toGeminiError(error, modelName);
    throw new GeminiError(`Could not generate the newsletter subject. ${failure.message}`, failure.status);
  }
  try {
    return formatNewsletterSubject(JSON.parse(result).hooks, articles.length, weeks);
  } catch {
    throw new GeminiError("Gemini did not return usable newsletter subject hooks. Try again.");
  }
}

/**
 * The SDK surfaces quota failures as a wall of JSON. Reduce the common cases to
 * one actionable sentence — the free tier's daily cap is easy to hit.
 */
function toGeminiError(error: unknown, modelName: string): GeminiError {
  const raw = error instanceof Error ? error.message : String(error);

  if (/\[429|Too Many Requests|exceeded your current quota/i.test(raw)) {
    // Google reports a daily quota id here, but the retry delay it returns is
    // usually under a minute, so quote its own number rather than guessing.
    const retry = raw.match(/Please retry in ([\d.]+)s/i);
    const wait = retry
      ? ` Retry in about ${Math.ceil(Number(retry[1]))}s.`
      : " Wait a minute and try again.";
    return new GeminiError(
      `${modelName} hit its free-tier rate limit.${wait} You can also switch model in Settings, or add billing to your Google AI Studio project.`,
      429,
    );
  }
  if (/API key not valid|API_KEY_INVALID|\[400.*key/i.test(raw)) {
    return new GeminiError("GEMINI_API_KEY is not valid. Check the value in .env.", 401);
  }
  if (/\[404|not found for API version|is not found/i.test(raw)) {
    return new GeminiError(
      `${modelName} isn't available on this API key. Pick a different model in Settings.`,
      404,
    );
  }
  if (/SAFETY|blocked|PROHIBITED_CONTENT/i.test(raw)) {
    return new GeminiError(`${modelName} declined to process the text.`, 422);
  }
  return new GeminiError("Gemini could not complete this request. Retry or switch providers in Settings.");
}

export async function summariseArticle(
  articleText: string,
  modelName: string = DEFAULT_MODEL,
): Promise<Summary> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiError("Add GEMINI_API_KEY to .env or select ChatGPT in Settings.", 503);

  const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
    model: modelName,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          headline: { type: SchemaType.STRING },
          summary: { type: SchemaType.STRING },
          imageSuggestion: { type: SchemaType.STRING },
          imageQueries: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
        },
        required: ["headline", "summary", "imageSuggestion", "imageQueries"],
      },
    },
    safetySettings: SAFETY_SETTINGS,
  }, { timeout: 60000 });

  const prompt = summaryPrompt(articleText);
  let text: string;
  try {
    text = (await model.generateContent(prompt)).response.text();
  } catch (error) {
    throw toGeminiError(error, modelName);
  }

  let parsed: Partial<Summary>;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Surface the failure rather than inventing placeholder article content.
    throw new Error(`${modelName} returned unparseable JSON: ${text.slice(0, 200)}`);
  }

  if (!parsed.headline || !parsed.summary) {
    throw new Error(`${modelName} returned an incomplete summary.`);
  }

  return {
    headline: parsed.headline,
    summary: parsed.summary,
    imageSuggestion: parsed.imageSuggestion || "",
    imageQueries: parsed.imageQueries || [],
  };
}

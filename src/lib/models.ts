/**
 * Client-safe model list. Kept separate from lib/gemini.ts so the UI can render
 * the picker without pulling the Gemini SDK into the browser bundle.
 *
 * Verified present on this account via the v1beta models endpoint.
 */
export const MODELS = [
  { id: "gemini-3.6-flash", label: "gemini-3.6-flash (default)" },
  { id: "gemini-3.5-flash", label: "gemini-3.5-flash" },
  { id: "gemini-3.1-pro-preview", label: "gemini-3.1-pro-preview" },
  { id: "gemini-2.5-flash", label: "gemini-2.5-flash" },
] as const;

export const DEFAULT_MODEL = MODELS[0].id;

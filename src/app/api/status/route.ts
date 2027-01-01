import { chatGPTReady } from "@/lib/codex";
import { readConfig } from "@/lib/config";

export async function GET() {
  const [config, codex] = await Promise.all([readConfig(), chatGPTReady()]);
  return Response.json({
    codex, gemini: Boolean(process.env.GEMINI_API_KEY),
    provider: config.provider, model: config.provider === "codex" ? "default" : config.model,
  });
}

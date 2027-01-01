import { AIError, generateImage } from "@/lib/codex";
import { fileUrl, save } from "@/lib/library/store";
import type { ImageCandidate } from "@/types";

export const maxDuration = 270;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 2000) {
    return Response.json({ error: "Describe the image in 1 to 2,000 characters." }, { status: 400 });
  }
  try {
    const result = await generateImage(prompt, req.signal);
    const entry = await save({ ...result, alt: prompt, keywords: ["ChatGPT", ...prompt.match(/[\p{Lu}][\p{L}\d-]{1,30}/gu) ?? []] });
    const image: ImageCandidate = {
      url: fileUrl(entry.id), libraryId: entry.id, origin: "library",
      alt: entry.alt, width: entry.width, height: entry.height,
    };
    return Response.json({ image });
  } catch (error) {
    if (error instanceof AIError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "Could not save your generated image. Check local storage." }, { status: 500 });
  }
}

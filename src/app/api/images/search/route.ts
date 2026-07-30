import { NextResponse } from "next/server";
import { searchImages } from "@/lib/search/images";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams.get("q")?.trim();
  if (!query) {
    return NextResponse.json({ error: "A search query is required." }, { status: 400 });
  }

  try {
    return NextResponse.json({ results: await searchImages(query) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Image search failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

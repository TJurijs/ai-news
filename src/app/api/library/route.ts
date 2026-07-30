import { NextResponse } from "next/server";
import { fetchImage, ImageFetchError, parseDataUrl } from "@/lib/safeImage";
import { matchLibrary } from "@/lib/library/match";
import { fileUrl, listAll, save } from "@/lib/library/store";
import type { ImageCandidate } from "@/types";

export const runtime = "nodejs";

/** GET /api/library            -> everything, newest first */
/** GET /api/library?q=a,b,c    -> keyword matches only */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q");

  if (q && q.trim()) {
    const terms = q.split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
    return NextResponse.json({ results: await matchLibrary(terms, 48) });
  }

  // Internal blobs (saved crops) are storage plumbing, not library assets.
  const entries = (await listAll()).filter((entry) => !entry.internal);
  const results: ImageCandidate[] = entries.map((entry) => ({
    url: fileUrl(entry.id),
    width: entry.width,
    height: entry.height,
    alt: entry.alt || entry.keywords.join(", "),
    origin: "library",
    libraryId: entry.id,
  }));
  return NextResponse.json({ results, entries });
}

/** POST /api/library — save a remote URL or a data: URL into the library. */
export async function POST(req: Request) {
  let body: {
    url?: string;
    keywords?: string[] | string;
    alt?: string;
    sourceUrl?: string;
    internal?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const source = body.url?.trim();
  if (!source) {
    return NextResponse.json({ error: "An image url is required." }, { status: 400 });
  }

  const keywords = Array.isArray(body.keywords)
    ? body.keywords
    : String(body.keywords || "").split(/[,\n]/);
  // Internal blobs are addressed by id, so they don't need keywords.
  if (!body.internal && !keywords.some((k) => String(k).trim())) {
    return NextResponse.json(
      { error: "At least one keyword is required so the image can be found again." },
      { status: 400 },
    );
  }

  try {
    const { data, mime } = source.startsWith("data:")
      ? parseDataUrl(source)
      : await fetchImage(source);

    const entry = await save({
      data,
      mime,
      keywords,
      alt: body.alt,
      sourceUrl: source.startsWith("data:") ? body.sourceUrl : source,
      internal: body.internal,
    });

    return NextResponse.json({ entry, url: fileUrl(entry.id) }, { status: 201 });
  } catch (error) {
    const status = error instanceof ImageFetchError ? error.status : 500;
    const message = error instanceof Error ? error.message : "Failed to save image.";
    return NextResponse.json({ error: message }, { status });
  }
}

import { NextResponse } from "next/server";
import { get } from "@/lib/library/store";

export const runtime = "nodejs";

/** Serves the stored bytes for a library image. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const found = await get(id);
  if (!found) return new NextResponse("Not found", { status: 404 });

  return new NextResponse(new Uint8Array(found.data), {
    headers: {
      "Content-Type": found.entry.mime,
      // Content is immutable once saved: the id changes when the image does.
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}

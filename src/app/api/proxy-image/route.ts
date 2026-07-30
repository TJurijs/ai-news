import { NextResponse } from "next/server";
import { fetchImage, ImageFetchError } from "@/lib/safeImage";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url).searchParams.get("url");
  if (!url) {
    return new NextResponse("URL is required", { status: 400 });
  }

  try {
    const { data, mime } = await fetchImage(url);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": mime,
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch (error) {
    const status = error instanceof ImageFetchError ? error.status : 502;
    const message = error instanceof Error ? error.message : "Failed to fetch image";
    return new NextResponse(message, { status });
  }
}

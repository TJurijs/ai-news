import { NextResponse } from "next/server";
import { get, remove, update } from "@/lib/library/store";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  let body: { keywords?: string[]; alt?: string; bumpUse?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const entry = await update(id, body);
  if (!entry) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ entry });
}

export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const removed = await remove(id);
  if (!removed) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const found = await get(id);
  if (!found) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ entry: found.entry });
}

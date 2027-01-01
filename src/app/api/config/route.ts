import { NextResponse } from "next/server";
import { readConfig, writeConfig } from "@/lib/config";
import { parseRecipient } from "@/lib/email/recipients";
import { MODELS } from "@/lib/models";
import type { NewsletterConfig } from "@/types";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json(await readConfig());
}

function parseRecipients(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  const list = Array.isArray(value) ? value : String(value).split(/[,;\n]/);
  return list
    .map((v) => String(v).trim())
    .filter((v) => parseRecipient(v) !== undefined);
}

export async function PUT(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid settings." }, { status: 400 });
  const patch: Partial<NewsletterConfig> = {};
  const to = parseRecipients(body.to);
  const cc = parseRecipients(body.cc);
  if (to) patch.to = to;
  if (cc) patch.cc = cc;
  if (body.provider === "codex" || body.provider === "gemini") patch.provider = body.provider;
  if (typeof body.model === "string" && MODELS.some(m => m.id === body.model)) patch.model = body.model;
  if (typeof body.autoPaste === "boolean") patch.autoPaste = body.autoPaste;
  if (typeof body.emailWidth === "number" && body.emailWidth >= 320 && body.emailWidth <= 1200) {
    patch.emailWidth = Math.round(body.emailWidth);
  }

  return NextResponse.json(await writeConfig(patch));
}

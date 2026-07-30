import { NextResponse } from "next/server";
import { readConfig, renderSubject } from "@/lib/config";
import { createDraft, OutlookError } from "@/lib/email/outlook";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: { articleCount?: number; subject?: string; html?: string };
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const config = await readConfig();
  const subject =
    body.subject?.trim() || renderSubject(config.subjectTemplate, body.articleCount ?? 0);

  try {
    const { autoPasted } = await createDraft({
      subject,
      to: config.to,
      cc: config.cc,
      html: body.html,
      autoPaste: config.autoPaste,
    });

    return NextResponse.json({
      ok: true,
      autoPasted,
      subject,
      to: config.to,
      cc: config.cc,
    });
  } catch (error) {
    if (error instanceof OutlookError) {
      return NextResponse.json(
        { error: error.message, needsPermission: error.needsPermission },
        { status: error.status },
      );
    }
    const message = error instanceof Error ? error.message : "Failed to open Outlook draft.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { readConfig } from "@/lib/config";
import { cadenceForDraft, editionKey, readDraftCadence, saveDraftCadence } from "@/lib/email/draftCadence";
import { createDraft, OutlookError } from "@/lib/email/outlook";
import { generateNewsletterSubject, AIError } from "@/lib/ai";
import type { Article } from "@/types";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: { articles?: unknown; html?: unknown; timeZone?: unknown };
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  if (!Array.isArray(body?.articles) || !body.articles.length) {
    return NextResponse.json({ error: "Add at least one story before opening a draft." }, { status: 400 });
  }
  const articles: (Pick<Article, "headline" | "summary"> & { id?: string })[] = [];
  for (const item of body.articles) {
    if (typeof item?.headline !== "string" || !item.headline.trim() || typeof item.summary !== "string") {
      return NextResponse.json({ error: "Each story needs a headline and summary." }, { status: 400 });
    }
    articles.push({
      id: typeof item.id === "string" ? item.id : undefined,
      headline: item.headline,
      summary: item.summary,
    });
  }

  let timeZone: string;
  try {
    timeZone = new Intl.DateTimeFormat(undefined, {
      timeZone: typeof body.timeZone === "string" ? body.timeZone : undefined,
    }).resolvedOptions().timeZone;
  } catch {
    return NextResponse.json({ error: "The browser time zone is invalid." }, { status: 400 });
  }

  try {
    const [config, previous] = await Promise.all([readConfig(), readDraftCadence()]);
    const cadence = cadenceForDraft(previous, editionKey(articles), new Date(), timeZone);
    const subject = await generateNewsletterSubject(articles, cadence.weeks, { ...config, signal: req.signal });
    const { autoPasted } = await createDraft({
      subject,
      to: config.to,
      cc: config.cc,
      html: typeof body.html === "string" ? body.html : undefined,
      autoPaste: config.autoPaste,
    });

    let cadenceSaved = true;
    if (cadence !== previous) {
      try {
        await saveDraftCadence(cadence);
      } catch (error) {
        cadenceSaved = false;
        console.error("Could not save the newsletter generation date:", error);
      }
    }
    return NextResponse.json({
      ok: true,
      autoPasted,
      subject,
      cadenceSaved,
      to: config.to,
      cc: config.cc,
    });
  } catch (error) {
    if (error instanceof AIError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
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

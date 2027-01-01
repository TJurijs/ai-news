import { AIError, generateNewsletterSubject } from "@/lib/ai";
import { readConfig } from "@/lib/config";
import { readEdition } from "@/lib/edition";
import { cadenceForDraft, editionKey, readDraftCadence } from "@/lib/email/draftCadence";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  let timeZone: string;
  try {
    timeZone = new Intl.DateTimeFormat(undefined, { timeZone: body?.timeZone }).resolvedOptions().timeZone;
  } catch {
    return Response.json({ error: "Invalid time zone." }, { status: 400 });
  }
  try {
    const [{ articles }, previous, config] = await Promise.all([readEdition(), readDraftCadence(), readConfig()]);
    if (!articles.length) return Response.json({ error: "Add at least one story first." }, { status: 400 });
    const { weeks } = cadenceForDraft(previous, editionKey(articles), new Date(), timeZone);
    const subject = await generateNewsletterSubject(articles, weeks, { ...config, signal: req.signal });
    return Response.json({ subject, weeks });
  } catch (error) {
    if (error instanceof AIError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "Unable to load the edition or its previous draft date." }, { status: 500 });
  }
}

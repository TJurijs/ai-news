import { EditionConflict, editionSchema, readEdition, writeEdition } from "@/lib/edition";

function failed(error: unknown) {
  const conflict = error instanceof EditionConflict;
  return Response.json({ error: conflict ? error.message : "Could not access data/edition.json. Check the file and try again." },
    { status: conflict ? 409 : 500 });
}

export async function GET(req: Request) {
  try {
    const edition = await readEdition();
    if (new URL(req.url).searchParams.get("since") === String(edition.revision)) {
      return new Response(null, { status: 204 });
    }
    return Response.json(edition, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failed(error); }
}

export async function PUT(req: Request) {
  const parsed = editionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return Response.json({ error: `${issue.path.join(".") || "Edition"} — ${issue.message}` }, { status: 400 });
  }
  try {
    return Response.json(await writeEdition(parsed.data));
  } catch (error) { return failed(error); }
}

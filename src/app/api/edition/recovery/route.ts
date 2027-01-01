import { promises as fs } from "node:fs";
import path from "node:path";
import { editionSchema } from "@/lib/edition";

const issues = path.join(process.cwd(), "data", "issues");
const dated = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get("key");
  if (key === null) {
    const dates = await fs.readdir(issues, { withFileTypes: true }).catch(() => []);
    const keys = dates.filter(d => d.isDirectory() && dated.test(d.name)).map(d => d.name).sort().reverse();
    if (await fs.access(path.join(issues, "..", "last-cleared.json")).then(() => true, () => false)) keys.unshift("cleared");
    return Response.json({ keys });
  }
  if (key === "cleared" || dated.test(key)) {
    const files = key === "cleared" ? [path.join(issues, "..", "last-cleared.json")]
      : ["edition.json", "newsletter.json"].map(file => path.join(issues, key, file));
    for (const file of files) {
      try {
        const { articles } = JSON.parse(await fs.readFile(file, "utf8"));
        const saved = editionSchema.parse({
          revision: 0,
          articles: articles.map((item: { id?: string; key?: string }, i: number) =>
            ({ ...item, id: item.id ?? `${key}-${item.key ?? i}` })),
        });
        return Response.json({ articles: saved.articles });
      } catch { /* Older editions use a different file name. */ }
    }
  }
  return Response.json({ error: "Could not read the selected edition. The original has been left untouched." }, { status: 404 });
}

import { promises as fs } from "fs";
import path from "path";
import type { NewsletterConfig } from "@/types";
import { DEFAULT_CONFIG } from "./configDefaults";

const DATA_DIR = path.join(process.cwd(), "data");
const CONFIG_PATH = path.join(DATA_DIR, "config.json");

export { DEFAULT_CONFIG };

export async function readConfig(): Promise<NewsletterConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<NewsletterConfig>;
    return { ...DEFAULT_CONFIG, ...parsed };
  } catch {
    // No config yet (or unreadable) — defaults are a valid starting point.
    return { ...DEFAULT_CONFIG };
  }
}

export async function writeConfig(patch: Partial<NewsletterConfig>): Promise<NewsletterConfig> {
  const next = { ...(await readConfig()), ...patch };
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${CONFIG_PATH}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), "utf8");
  await fs.rename(tmp, CONFIG_PATH);
  return next;
}

/** Fills {date} and {count} in the configured subject template. */
export function renderSubject(template: string, count: number): string {
  const date = new Date().toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return template.replace(/\{date\}/g, date).replace(/\{count\}/g, String(count));
}

import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { NewsletterConfig } from "@/types";
import { DEFAULT_CONFIG } from "./configDefaults";

const DATA_DIR = path.join(process.cwd(), "data");
const CONFIG_PATH = path.join(DATA_DIR, "config.json");

export { DEFAULT_CONFIG };

const schema = z.object({
  to: z.array(z.string()), cc: z.array(z.string()),
  model: z.string(), provider: z.enum(["codex", "gemini"]),
  autoPaste: z.boolean(), emailWidth: z.number().min(320).max(1200),
});

export async function readConfig(): Promise<NewsletterConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<NewsletterConfig>;
    return schema.parse({ ...DEFAULT_CONFIG, ...parsed });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULT_CONFIG };
    throw new Error("Could not read settings. Check data/config.json.");
  }
}

export async function writeConfig(patch: Partial<NewsletterConfig>): Promise<NewsletterConfig> {
  const next = { ...(await readConfig()), ...patch };
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${CONFIG_PATH}.${randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), "utf8");
  await fs.rename(tmp, CONFIG_PATH);
  return next;
}

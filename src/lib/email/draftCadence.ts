import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Article } from "@/types";

const HISTORY_PATH = path.join(process.cwd(), "data", "newsletter-cadence.json");
const DEFAULT_WEEKS = 3;

export interface DraftCadence {
  editionKey: string;
  generatedAt: string;
  weeks: number;
}

type Story = Pick<Article, "headline" | "summary"> & { id?: string };

/** Reordering or editing the same saved stories shouldn't start a new edition. */
export function editionKey(stories: Story[]): string {
  const ids = stories.map(({ id, headline, summary }) =>
    id ? JSON.stringify(["id", id]) : JSON.stringify(["text", headline, summary]),
  );
  return createHash("sha256").update(JSON.stringify(ids.sort())).digest("hex");
}

function calendarDay(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, year: "numeric", month: "numeric", day: "numeric",
  }).formatToParts(date);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(part("year"), part("month") - 1, part("day")) / 86400000;
}

export function cadenceForDraft(
  previous: DraftCadence | undefined,
  key: string,
  now: Date,
  timeZone: string,
): DraftCadence {
  if (previous?.editionKey === key) return previous;

  const days = previous
    ? calendarDay(now, timeZone) - calendarDay(new Date(previous.generatedAt), timeZone)
    : undefined;
  return {
    editionKey: key,
    generatedAt: now.toISOString(),
    weeks: days === undefined ? DEFAULT_WEEKS : Math.max(1, Math.round(days / 7)),
  };
}

export async function readDraftCadence(): Promise<DraftCadence | undefined> {
  try {
    const value = JSON.parse(await fs.readFile(HISTORY_PATH, "utf8")) as Partial<DraftCadence>;
    if (typeof value?.editionKey === "string" && typeof value.generatedAt === "string" &&
        Number.isFinite(Date.parse(value.generatedAt)) && typeof value.weeks === "number" &&
        Number.isSafeInteger(value.weeks) && value.weeks > 0) {
      return { editionKey: value.editionKey, generatedAt: value.generatedAt, weeks: value.weeks };
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
  }
}

export async function saveDraftCadence(value: DraftCadence): Promise<void> {
  await fs.mkdir(path.dirname(HISTORY_PATH), { recursive: true });
  const temp = `${HISTORY_PATH}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(value, null, 2), "utf8");
    await fs.rename(temp, HISTORY_PATH);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}

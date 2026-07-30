import { DEFAULT_MODEL } from "./models";
import type { NewsletterConfig } from "@/types";

/**
 * Client-safe defaults. lib/config.ts adds the filesystem read/write on top;
 * keeping the values here means the UI can render before /api/config responds.
 */
export const DEFAULT_CONFIG: NewsletterConfig = {
  to: [],
  cc: [],
  subjectTemplate: "AI News Digest — {date}",
  model: DEFAULT_MODEL,
  // Off by default: writing the body directly needs only the Outlook Automation
  // grant, while pasting also needs System Events plus Accessibility.
  autoPaste: false,
  emailWidth: 600,
};

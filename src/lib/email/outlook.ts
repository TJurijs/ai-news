import { execFile } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import { promisify } from "util";
import { parseRecipient } from "./recipients";

const run = promisify(execFile);

export class OutlookError extends Error {
  status: number;
  /** Set when a macOS privacy permission is the blocker. */
  needsPermission: boolean;
  constructor(message: string, status = 500, needsPermission = false) {
    super(message);
    this.name = "OutlookError";
    this.status = status;
    this.needsPermission = needsPermission;
  }
}

const SCRIPT_TIMEOUT_MS = 20000;

/** execFile errors hide the useful part in stderr. */
function describe(error: unknown): string {
  const err = error as { stderr?: string; message?: string; killed?: boolean };
  const stderr = (err.stderr || "").trim();
  return (stderr || err.message || String(error)).split("\n")[0];
}

function wasKilled(error: unknown): boolean {
  const err = error as { killed?: boolean; signal?: string };
  return Boolean(err.killed || err.signal);
}

/**
 * Turns an osascript failure into something the user can act on. The two
 * macOS gates are Automation (controlling Outlook at all) and Accessibility
 * (synthesising the Cmd+V keystroke); both surface as AppleEvent errors.
 */
function toOutlookError(error: unknown, stage: "draft" | "paste"): OutlookError {
  const detail = describe(error);

  if (wasKilled(error)) {
    return new OutlookError(
      "Outlook didn't respond in time. macOS is probably showing a permission dialog — look for “wants to control Microsoft Outlook” and click OK, then try again.",
      504,
      true,
    );
  }
  if (/-1743|not authori[sz]ed|assistive access/i.test(detail)) {
    return stage === "draft"
      ? new OutlookError(
          "macOS blocked control of Outlook. Allow it in System Settings > Privacy & Security > Automation (and Accessibility for automatic pasting), then try again.",
          403,
          true,
        )
      : new OutlookError(
          "The draft is open, but macOS blocked the automatic paste. Press Cmd+V in Outlook, or grant Accessibility permission to your terminal in System Settings > Privacy & Security > Accessibility.",
          403,
          true,
        );
  }
  if (/-1728|Application isn't running|Can’t get application|can't get application/i.test(detail)) {
    return new OutlookError("Could not reach Microsoft Outlook. Is it installed and open?", 503);
  }
  return stage === "draft"
    ? new OutlookError(`Outlook draft failed: ${detail}`, 500)
    : new OutlookError(`The draft is open but the paste failed: ${detail}. Press Cmd+V in Outlook.`, 500);
}

/**
 * Escapes a value for an AppleScript string literal. Newlines matter: a raw
 * newline inside a double-quoted AppleScript string is a syntax error, so a
 * multi-line HTML body has to be escaped rather than embedded verbatim.
 */
function esc(value: string): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
}

function recipientBlock(kind: "to" | "cc", addresses: string[]): string {
  return addresses
    .flatMap((value) => {
      const recipient = parseRecipient(value);
      if (!recipient) return [];
      const name = recipient.name ? `name:"${esc(recipient.name)}", ` : "";
      return `    make new ${kind} recipient at end of ${kind} recipients with properties {email address:{${name}address:"${esc(recipient.address)}"}}`;
    })
    .join("\n");
}

export interface DraftOptions {
  subject: string;
  to: string[];
  cc: string[];
  /** Newsletter HTML. Written into the body unless autoPaste is set. */
  html?: string;
  /**
   * Paste the body from the clipboard with Cmd+V instead of writing it.
   * Needs macOS Accessibility permission; writing the body directly does not.
   */
  autoPaste: boolean;
}

/**
 * Opens a prefilled Outlook draft. Never sends: the message is created, filled,
 * and displayed for review.
 *
 * Two ways to get the body in:
 *
 * - Writing `content` directly. Only needs the Automation grant for Outlook.
 * - Pasting from the clipboard. Outlook's paste path converts images into real
 *   inline attachments, which is the most delivery-safe result, but it needs
 *   Automation for System Events *and* Accessibility, and Cmd+V lands wherever
 *   the compose window put the cursor.
 *
 * Direct write is the default because it works with one permission instead of
 * three. The clipboard still holds the same HTML either way, so Cmd+V remains
 * available as a manual fallback.
 */
export async function createDraft(options: DraftOptions): Promise<{ autoPasted: boolean }> {
  if (process.platform !== "darwin") {
    throw new OutlookError("Outlook automation requires macOS.", 400);
  }

  const properties = [`subject:"${esc(options.subject)}"`];
  // When pasting, a single space leaves an empty body for Cmd+V to fill.
  const body = options.autoPaste ? " " : (options.html ?? " ");
  properties.push(`content:"${esc(body)}"`);

  const script = `
tell application "Microsoft Outlook"
  activate
  set newMessage to make new outgoing message with properties {${properties.join(", ")}}
  tell newMessage
${recipientBlock("to", options.to)}
${recipientBlock("cc", options.cc)}
  end tell
  open newMessage
end tell
`.trim();

  const scriptPath = path.join(os.tmpdir(), `ai-news-draft-${randomUUID()}.applescript`);
  try {
    await fs.writeFile(scriptPath, script, "utf8");
    await run("osascript", [scriptPath], { timeout: SCRIPT_TIMEOUT_MS });
  } catch (error) {
    throw toOutlookError(error, "draft");
  } finally {
    await fs.unlink(scriptPath).catch(() => {});
  }

  if (!options.autoPaste) return { autoPasted: false };

  // Separate step so a missing Accessibility grant still leaves a usable draft.
  const pasteScript = `
delay 1.2
tell application "System Events"
  tell process "Microsoft Outlook"
    set frontmost to true
    keystroke "v" using command down
  end tell
end tell
`.trim();

  const pastePath = path.join(os.tmpdir(), `ai-news-paste-${randomUUID()}.applescript`);
  try {
    await fs.writeFile(pastePath, pasteScript, "utf8");
    await run("osascript", [pastePath], { timeout: SCRIPT_TIMEOUT_MS });
    return { autoPasted: true };
  } catch (error) {
    throw toOutlookError(error, "paste");
  } finally {
    await fs.unlink(pastePath).catch(() => {});
  }
}

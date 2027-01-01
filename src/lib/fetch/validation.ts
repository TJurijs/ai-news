/** Expected failures safe to display, without browser stack traces or request credentials. */
export class ExtractionError extends Error {
  constructor(message: string, readonly status = 422, readonly code = "UNREADABLE") {
    super(message);
    this.name = "ExtractionError";
  }
}

export function invalid(message: string): never {
  throw new ExtractionError(message, 400, "INVALID_INPUT");
}

const fallback = "Paste the article text you can access, or use another source.";

export function checkResponse(status: number): void {
  if (status < 400) return;
  if ([401, 403, 407, 451].includes(status)) {
    throw new ExtractionError(`The publisher restricted access (HTTP ${status}). ${fallback}`, 422, "BLOCKED");
  }
  if (status === 429) {
    throw new ExtractionError("The publisher is limiting requests. Try again later or paste the article text.", 429, "RATE_LIMITED");
  }
  if ([404, 410].includes(status)) {
    throw new ExtractionError("The article could not be found. Check the link or use another source.", 422, "NOT_FOUND");
  }
  throw new ExtractionError(`The publisher returned HTTP ${status}. Try again later or paste the article text.`, 502, "HTTP_ERROR");
}

const challengeTitle = /^(?:just a moment|attention required|access denied|robot check|captcha|human verification|security verification|pardon our interruption|are you a robot|verify you are human)(?:[\s!?.…|\-:]*$|.*cloudflare)/i;
const challengeSigns = [
  /verify (?:that )?you(?: are|'re|’re) (?:a )?(?:human|not a (?:robot|bot))/i,
  /checking (?:if )?your browser|checking if (?:the )?site connection is secure/i,
  /please (?:complete|solve) (?:the |a )?captcha|please enable js and disable any ad blocker/i,
  /unusual traffic from your computer network|enable javascript and cookies to continue/i,
  /performing security verification|you have been blocked|access denied.{0,30}reference #/i,
  /automated (?:access|requests) (?:is|are) (?:blocked|not permitted)/i,
  /press (?:and|&) hold to (?:confirm|verify)|incapsula incident id/i,
];

const consentSigns = [
  "targeted advertising", "these cookies allow us",
  "strictly necessary cookies", "consent preferences", "privacy center",
  "store and/or access information on a device", "we and our partners use cookies",
];
const paywall = /(?:subscribe|sign in|log in|register) to (?:continue|keep reading|read (?:this|the (?:full|rest)))|this article is (?:only )?for subscribers|you(?:'ve|’ve| have) reached your (?:free )?article limit/i;

// HTTP 200 challenges can be far longer than a genuine article. Inspect the
// visible page before Readability removes the very evidence of a block.
export function checkAccess(text: string, title = ""): void {
  const clean = text.replace(/\s+/g, " ").trim();
  if (challengeTitle.test(title.trim()) || challengeSigns.some((pattern) => pattern.test(clean.slice(0, 1000)))) {
    throw new ExtractionError(`The publisher blocked automated access or requires verification. ${fallback}`, 422, "BLOCKED");
  }
  if (paywall.test(clean) || (clean.length < 1200 && /sign in to read|become a subscriber/i.test(clean))) {
    throw new ExtractionError(`The publisher requires a login or subscription. ${fallback}`, 422, "PAYWALL");
  }
  const lower = clean.toLowerCase();
  if (consentSigns.filter((s) => lower.includes(s)).length >= 2) {
    throw new ExtractionError(`The page shows a cookie consent form. ${fallback}`, 422, "CONSENT");
  }
}

export const MIN_CHARS = 400;
export const MAX_TEXT = 18000;

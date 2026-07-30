/**
 * URL cleanup for article links. Pure and dependency-free so both the fetch
 * pipeline and the client-side migration can use it.
 */

/** Exact query parameters that only exist for analytics. */
const TRACKING_PARAMS = new Set([
  // link taggers
  "fbclid", "gclid", "gbraid", "wbraid", "dclid", "msclkid", "twclid", "yclid",
  "ttclid", "igshid", "mibextid",
  // email platforms
  "mc_cid", "mc_eid", "_hsenc", "_hsmi", "__hstc", "__hssc", "__hsfp",
  "vero_id", "vero_conv", "oly_anon_id", "oly_enc_id", "ck_subscriber_id",
  // publisher campaign tags
  "cmpid", "cmp", "ito", "smid", "at_medium", "at_campaign", "at_custom1",
  "at_custom2", "at_custom3", "at_custom4", "spm", "sc_channel", "sc_campaign",
  "ref", "ref_src", "refsrc", "referrer", "source",
]);

/**
 * Note the deliberate omissions: `unlocked_article_code` (NYT gift links) and
 * `share_key` are functional — stripping them would break the link.
 */
function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAMS.has(lower);
}

/** Query parameters newsletters use to carry the real destination. */
const WRAPPER_PARAMS = ["url", "u", "redirect", "redirect_url", "target", "dest", "destination", "link"];

/**
 * Newsletter click-trackers wrap the real article in a parameter, e.g.
 * `link.example.com/e/c/abc?url=https%3A%2F%2Fsite.com%2Fpost`. Unwrap those so
 * the fetch and the stored link point at the article itself.
 */
export function unwrapRedirect(raw: string, depth = 0): string {
  if (depth > 3) return raw;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }

  for (const key of WRAPPER_PARAMS) {
    const value = url.searchParams.get(key);
    if (!value) continue;
    const candidate = value.trim();
    if (!/^https?:\/\/./i.test(candidate)) continue;
    try {
      new URL(candidate);
      return unwrapRedirect(candidate, depth + 1);
    } catch {
      // Not a usable URL — keep looking.
    }
  }
  return raw;
}

/** Removes tracking parameters, leaving everything functional intact. */
export function stripTracking(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }

  for (const key of [...url.searchParams.keys()]) {
    if (isTrackingParam(key)) url.searchParams.delete(key);
  }

  // Drop a bare "?" and analytics-only fragments like #xtor=...
  const search = url.searchParams.toString();
  url.search = search ? `?${search}` : "";
  if (/^#(xtor|utm_)/i.test(url.hash)) url.hash = "";

  return url.toString();
}

/** True when two URLs share a registrable-ish domain (last two labels). */
function sameSite(a: string, b: string): boolean {
  try {
    const tail = (host: string) => host.toLowerCase().split(".").slice(-2).join(".");
    return tail(new URL(a).hostname) === tail(new URL(b).hostname);
  } catch {
    return false;
  }
}

/**
 * Picks the cleanest link for an article: the page's own canonical URL when it
 * agrees with where we ended up, otherwise the post-redirect URL. Either way the
 * result is stripped of tracking parameters.
 */
export function canonicaliseArticleUrl(
  finalUrl: string,
  candidates: (string | null | undefined)[] = [],
): string {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const trimmed = candidate.trim();
    if (!/^https?:\/\/./i.test(trimmed)) continue;
    // A cross-domain canonical usually means syndication; don't follow it.
    if (!sameSite(trimmed, finalUrl)) continue;
    try {
      new URL(trimmed);
      return stripTracking(trimmed);
    } catch {
      // Malformed canonical — fall through.
    }
  }
  return stripTracking(finalUrl);
}

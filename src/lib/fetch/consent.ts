import type { Page } from "playwright";

/**
 * Consent walls are dismissed by choosing the *privacy-preserving* option.
 * We never click "Accept all" — rejecting non-essential tracking is both the
 * right default and enough to reveal the article.
 */
const REJECT_SELECTORS = [
  "#onetrust-reject-all-handler",
  "#didomi-notice-disagree-button",
  "#CybotCookiebotDialogBodyButtonDecline",
  ".qc-cmp2-summary-buttons button[mode='secondary']",
  "#truste-consent-required",
  "button[data-testid='reject-all']",
  "button[aria-label*='Reject' i]",
  "button[aria-label*='Decline' i]",
  ".fc-cta-do-not-consent",
  "[data-role='b_decline']",
];

const REJECT_TEXT =
  /^(reject all|reject|decline all|decline|necessary only|only essential|essential only|continue without accepting|refuse all|do not consent|manage.{0,3}reject)$/i;

/** Overlays that survive dismissal and would otherwise pollute extraction. */
const OVERLAY_SELECTORS = [
  "#onetrust-consent-sdk",
  "#didomi-host",
  "#CybotCookiebotDialog",
  ".qc-cmp2-container",
  ".fc-consent-root",
  "[id*='cookie-banner' i]",
  "[class*='cookie-banner' i]",
  "[id*='consent' i][role='dialog']",
];

export async function dismissConsent(page: Page): Promise<string | null> {
  for (const selector of REJECT_SELECTORS) {
    try {
      const el = page.locator(selector).first();
      if ((await el.count()) && (await el.isVisible({ timeout: 300 }))) {
        await el.click({ timeout: 1500, force: true });
        await page.waitForTimeout(300);
        return selector;
      }
    } catch {
      // Selector absent or detached — try the next one.
    }
  }

  // Fallback: scan visible buttons for a reject-flavoured label.
  try {
    const buttons = await page.locator("button, a[role='button'], [role='button']").all();
    for (const button of buttons.slice(0, 100)) {
      const label = (await button.innerText({ timeout: 150 }).catch(() => "")).trim();
      if (REJECT_TEXT.test(label) && (await button.isVisible().catch(() => false))) {
        await button.click({ timeout: 1500, force: true });
        await page.waitForTimeout(300);
        return `text:${label}`;
      }
    }
  } catch {
    // No consent UI present.
  }
  return null;
}

export async function removeOverlays(page: Page): Promise<void> {
  await page
    .evaluate((selectors) => {
      for (const selector of selectors) {
        for (const el of document.querySelectorAll(selector)) el.remove();
      }
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
    }, OVERLAY_SELECTORS)
    .catch(() => {});
}

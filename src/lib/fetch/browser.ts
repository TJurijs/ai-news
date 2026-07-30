import { chromium, type Browser, type BrowserContext } from "playwright";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

/**
 * Next's dev server re-evaluates modules on hot reload, so a module-level
 * variable would leak a browser process per edit. Park it on globalThis.
 */
const globalForBrowser = globalThis as unknown as {
  __newsletterBrowser?: Browser;
  __newsletterContext?: BrowserContext;
};

const BLOCKED_HOSTS =
  /doubleclick|googletagmanager|google-analytics|googlesyndication|scorecardresearch|taboola|outbrain|adsystem|amazon-adsystem|criteo|quantserve|hotjar|segment\.(io|com)/i;

export async function getContext(): Promise<BrowserContext> {
  if (globalForBrowser.__newsletterContext) {
    return globalForBrowser.__newsletterContext;
  }

  const browser =
    globalForBrowser.__newsletterBrowser ?? (await chromium.launch({ headless: true }));
  globalForBrowser.__newsletterBrowser = browser;

  const context = await browser.newContext({
    userAgent: UA,
    viewport: { width: 1280, height: 900 },
    locale: "en-US",
    timezoneId: "Europe/Riga",
  });

  // Article text and image URLs don't need fonts, video, or ad/analytics traffic.
  // Dropping them cut a typical fetch from ~18s to ~8s in testing.
  await context.route("**/*", (route) => {
    const type = route.request().resourceType();
    if (type === "font" || type === "media" || type === "websocket") return route.abort();
    if (BLOCKED_HOSTS.test(route.request().url())) return route.abort();
    return route.continue();
  });

  globalForBrowser.__newsletterContext = context;
  return context;
}

export async function closeBrowser(): Promise<void> {
  await globalForBrowser.__newsletterContext?.close().catch(() => {});
  await globalForBrowser.__newsletterBrowser?.close().catch(() => {});
  globalForBrowser.__newsletterContext = undefined;
  globalForBrowser.__newsletterBrowser = undefined;
}

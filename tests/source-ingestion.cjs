/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
const ts = require("typescript");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Readable } = require("node:stream");

// Load TypeScript modules directly, replacing only external service boundaries.
function harness(stubs = {}) {
  const cache = new Map();
  function load(name, parent = "") {
    if (stubs[name]) return stubs[name];
    const file = name.startsWith("@/") ? path.resolve("src", name.slice(2) + ".ts")
      : name.startsWith(".") ? path.resolve(path.dirname(parent), name + ".ts") : null;
    if (!file) return require(name);
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    new Function("require", "exports", js)((dep) => load(dep, file), exports);
    return exports;
  }
  return load;
}

const load = harness({
  "@/lib/library/match": { matchLibrary: async () => [] },
  "@/lib/ai": {
    AIError: class AIError extends Error {},
    summariseArticle: async (content) => {
      calls.push(content);
      return { headline: "Story", summary: "News", imageSuggestion: "Image", imageQueries: [] };
    },
  },
  "./extract": {
    fetchArticle: async (url) => {
      visits.push(url);
      if (url.includes("private")) checkResponse(403);
      return { title: "Headline", text: "Readable source", canonicalUrl: url, images: [], titleOverlap: 1 };
    },
  },
});
const { checkResponse, checkAccess } = load("@/lib/fetch/validation");
const { POST } = load("@/app/api/generate/route");
const visits = [];
const calls = [];
async function generate(body) {
  const res = await POST(new Request("http://localhost/api/generate", {
    method: "POST", body: JSON.stringify(body),
  }));
  return { status: res.status, data: await res.json() };
}

test("URL and text validation run before fetching or calling the model", async () => {
  for (const body of [null, {}, { urls: "https://example.com" }, { url: "file:///tmp/x" },
    { url: "https://name:password@example.com" }, { provider: "unknown", text: "abc" },
    { urls: Array.from({ length: 6 }, (_, index) => "https://example.com/" + index) },
    { text: "x".repeat(18001) }, { text: " ", url: "https://example.com" }]) {
    const { status, data } = await generate(body);
    assert.equal(status, 400);
    assert.equal(data.code, "INVALID_INPUT");
  }
  assert.equal(visits.length, 0);
  assert.equal(calls.length, 0);
});

test("pasted text skips fetching, works without URLs and preserves optional citations", async () => {
  const { status, data } = await generate({ text: "Pasted news",
    urls: ["https://example.com/private?utm_source=abc&share_key=token", "https://example.com/b"] });
  assert.equal(status, 200);
  assert.equal(data.meta.strategy, "pasted");
  assert.deepEqual(data.sourceUrls, ["https://example.com/private?share_key=token", "https://example.com/b"]);
  assert.match(calls.at(-1), /Pasted news/);
  assert.doesNotMatch(calls.at(-1), /token/);
  assert.deepEqual((await generate({ text: "Pasted article" })).data.sourceUrls, []);
  assert.equal(visits.length, 0);
});

test("unreadable links stop the request unless partial synthesis is explicitly selected", async () => {
  const urls = ["https://example.com/private", "https://example.com/public"];
  const before = calls.length;
  const { status, data } = await generate({ urls });
  assert.equal(status, 422);
  assert.equal(data.readableCount, 1);
  assert.equal(data.failures[0].code, "BLOCKED");
  assert.equal(data.failures[0].url, urls[0]);
  assert.match(data.error, /paste/i);
  assert.equal((await generate({ url: urls[0], allowPartial: true })).status, 422);
  assert.equal(calls.length, before);
  const partial = await generate({ urls, allowPartial: true });
  assert.equal(partial.status, 200);
  assert.deepEqual(partial.data.sourceUrls, urls.slice(1));
  assert.deepEqual(partial.data.warnings, data.failures);
  assert.equal(calls.length, before + 1);
});

test("human verification, subscription and consent text are never summarized", async () => {
  assert.throws(() => checkAccess("Text", "Just a moment..."), { code: "BLOCKED" });
  assert.throws(() => checkAccess("Strictly necessary cookies. Manage your consent preferences."), { code: "CONSENT" });
  assert.throws(() => checkAccess("abc ".repeat(600) + "Subscribe to continue"), { code: "PAYWALL" });
  assert.throws(() => checkResponse(429), { code: "RATE_LIMITED" });
  assert.throws(() => checkResponse(404), { code: "NOT_FOUND" });
  const before = calls.length;
  const response = await generate({ text: "Please verify you are human to continue." });
  assert.equal(response.data.code, "BLOCKED");
  assert.equal(calls.length, before);
});

const { selectArticle } = load("@/lib/fetch/parse");
const headline = "Robots repair lunar bridges";
const storyUrl = "https://example.com/story";
const paragraph = "<p>Robots repair lunar bridges using compact reusable instruments. The team published its findings.</p>";
const unrelated = "<p>The lake was unusually calm on a warm summer evening. Ducks gathered near the water.</p>";

test("headline matches outrank longer unrelated stories, with length breaking ties", () => {
  const scoped = { strategy: "scoped", html: paragraph.repeat(6) };
  const densest = { strategy: "densest", html: paragraph.repeat(8) };
  const full = { strategy: "full", html: `<html><body>${unrelated.repeat(20)}</body></html>` };
  for (const choices of [[full, scoped, densest], [densest, scoped, full]]) {
    const selected = selectArticle(choices, headline, storyUrl);
    assert.equal(selected.strategy, "densest");
    assert.equal(selected.overlap, 1);
    assert.doesNotMatch(selected.text, /Ducks/);
  }
});

test("article selection distinguishes thin pages, wrong stories and subscription prompts", () => {
  const select = (html) => selectArticle([{ strategy: "scoped", html }], headline, storyUrl);
  assert.throws(() => select(paragraph), { code: "UNREADABLE", status: 422 });
  assert.throws(() => select(unrelated.repeat(8)), { code: "MISMATCH", status: 422 });
  assert.throws(() => select(unrelated.repeat(8) + "<p>Subscribe to continue</p>"), { code: "PAYWALL" });
});

test("non-public destinations are denied, including mapped and encoded IPs", async () => {
  const { publicUrl } = load("@/lib/fetch/network");
  for (const host of ["127.1", "localhost.", "[::1]", "0x7f000001", "169.254.169.254",
    "192.168.10.1", "[::ffff:7f00:1]", "10.0.0.1", "[fd00::1]", "example.local", "192.0.2.50"]) {
    assert.throws(() => publicUrl("https://" + host));
  }
  assert.doesNotThrow(() => publicUrl("https://example.com/path"));
  const { POST: extract } = load("@/app/api/extract/route");
  const res = await extract(new Request("http://localhost/api/extract", {
    method: "POST", body: JSON.stringify({ url: "http://127.0.0.1/" }),
  }));
  assert.equal(res.status, 422);
  assert.equal((await res.json()).failures[0].code, "UNSAFE_URL");
});

test("images check byte signatures and validate every redirect before connecting", async () => {
  let requests = 0;
  const fake = harness({
    "node:https": {
      get(options, callback) {
        requests++;
        assert.equal(options.hostname, "8.8.8.8");
        const response = Object.assign(Readable.from([]), {
          statusCode: 302, headers: { location: "http://127.0.0.1/private" },
        });
        callback(response);
        return response;
      },
    },
  });
  const { fetchImage, parseDataUrl } = fake("@/lib/safeImage");
  await assert.rejects(() => fetchImage("https://8.8.8.8/image"), { status: 403 });
  assert.equal(requests, 1);
  assert.throws(() => parseDataUrl("data:image/svg+xml;base64,PHN2Zz4="), { status: 415 });
  assert.throws(() => parseDataUrl("data:image/png;base64,PGh0bWw+"), { status: 415 });
  assert.equal(parseDataUrl("data:image/png;base64,iVBORw0KGgo=").mime, "image/png");
});

// Opt in to an end-to-end browser and HTTPS check on a stable public help page.
test("live Chromium smoke test", { skip: !process.env.SOURCE_SMOKE }, async () => {
  const { fetchArticle } = load("@/lib/fetch/extract");
  const { closeBrowser } = load("@/lib/fetch/browser");
  try {
    const article = await fetchArticle("https://www.iana.org/help/example-domains");
    assert.match(article.text, /documentation/);
    const { fetchImage } = load("@/lib/safeImage");
    const result = await fetchImage("https://www.w3.org/Icons/w3c_home.png");
    assert.equal(result.mime, "image/png");
  } finally { await closeBrowser(); }
});

// Run after a production build. Uses an isolated copy with no .env or user data.
import { test } from "node:test";
import { once } from "node:events";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { chromium } from "playwright";
import { execute } from "../scripts/commands.mjs";

test("the built editor and agent tools share an isolated edition", { timeout: 500000 }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "newsletter-check-"));
  await fs.mkdir(path.join(dir, ".next"));
  for (const name of await fs.readdir(".next")) {
    // Turbopack resolves external packages through aliases in .next/node_modules.
    if (["server", "static", "node_modules", "BUILD_ID"].includes(name) || name.endsWith(".json")) {
      await fs.cp(path.join(".next", name), path.join(dir, ".next", name), { recursive: true });
    }
  }
  await fs.symlink(path.resolve("node_modules"), path.join(dir, "node_modules"), "dir");
  await fs.cp("public", path.join(dir, "public"), { recursive: true });
  const app = spawn(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", "0"], {
    cwd: dir, stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, NO_COLOR: "1" },
  });
  const exited = once(app, "exit");
  t.after(async () => {
    app.kill();
    const timer = setTimeout(() => app.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(timer);
    await fs.rm(dir, { recursive: true, force: true });
  });
  let origin;
  for await (const chunk of app.stdout) {
    origin ??= chunk.toString().match(/http:\/\/127\.0\.0\.1:[1-9]\d*/)?.[0];
    if (origin && /ready/i.test(chunk)) break;
  }
  assert.ok(origin);
  process.env.AI_NEWS_URL = origin;
  const api = (name, body, extra) => fetch(origin + "/api/" + name, {
    method: name === "edition" ? "PUT" : "POST", headers: { "Content-Type": "application/json", ...extra },
    body: JSON.stringify(body),
  });
  assert.equal((await api("edition", {}, { origin: "https://example.org" })).status, 403);
  assert.equal((await api("edition", { revision: 0, articles: [{ id: "x", headline: "No summary" }] })).status, 400);
  assert.equal((await api("images/generate", { prompt: "" })).status, 400);
  assert.equal((await api("generate", { text: "Verify you are human" })).status, 422);
  const old = { id: "story", headline: "Fictional robot workshop", summary: "Twelve people built robots.",
    sourceUrl: "https://example.org/robot?utm_source=abc", availableImages: ["https://example.org/picture.jpg"] };
  // Hosted Linux runners already include Chrome. Local checks use the
  // Playwright-managed browser unless explicitly asked to use that channel.
  const browser = await chromium.launch(process.env.TEST_CHROME === "1" ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  await page.addInitScript(story => localStorage.setItem("newsletter_articles", JSON.stringify([story])), old);
  await page.goto(origin);
  await page.getByText(old.headline, { exact: true }).waitFor();
  const first = await execute("read", { id: old.id });
  assert.equal(first.revision, 1);
  assert.deepEqual(first.article.sourceUrls, ["https://example.org/robot"]);
  assert.equal(first.article.availableImages[0].origin, "article");
  const button = name => page.getByRole("button", { name, exact: true }).first();
  await button("Edit story").click();
  await page.locator("#story-headline").fill("Edited workshop");
  const stories = [
    { headline: "Example Corp opens lab", summary: "The new lab will train students." },
    { headline: "Local college adds class", summary: "The class teaches web design." },
  ];
  await execute("batch", { articles: stories, revision: first.revision });
  await button("Save story").click();
  await page.getByText(/Another tool changed/).waitFor();
  assert.equal(await page.locator("#story-headline").inputValue(), "Edited workshop");
  await button("Save story").click();
  // The text is also visible in the open form before the save completes.
  await page.getByRole("heading", { name: "Edited workshop", exact: true }).waitFor();
  const latest = await execute("list", {});
  assert.equal(latest.count, 3);
  assert.equal(latest.revision, 3);
  assert.equal((await api("edition", { revision: 1, articles: [] })).status, 409);
  await button("Preview").click();
  await page.frameLocator("iframe").getByText("Edited workshop").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  const preview = page.frameLocator("iframe").locator("html");
  assert.ok(await preview.evaluate(root => root.scrollWidth <= root.clientWidth), "preview fits a phone screen");
  await page.setViewportSize({ width: 1280, height: 800 });
  await button("Edit stories").click();
  await page.getByPlaceholder("Paste one link per line…").fill("http://127.0.0.1/story");
  await button("Generate story").click();
  await button("Paste article text").click();
  assert.equal(await page.locator("textarea").last().inputValue(), "http://127.0.0.1/story");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await button("Clear edition").click();
  await page.getByRole("dialog").getByRole("button", { name: "Clear edition" }).click();
  await button("Restore a copy").click();
  await page.getByText("Edited workshop", { exact: true }).waitFor();
  const restored = await execute("list", {});
  assert.deepEqual(restored.articles, latest.articles);
  assert.equal(restored.revision, latest.revision + 2);
  await browser.close();

  if (process.env.LIVE_CHATGPT === "1") {
    const { subject, weeks } = await execute("subject", {});
    assert.equal(weeks, 3);
    assert.ok(subject.startsWith("3 Weeks in AI: Things you probably missed."));
    assert.equal((await fs.readdir(path.join(dir, "data"))).includes("newsletter-cadence.json"), false);
    const { image } = await execute("image", { prompt: "An original flat illustration of a tiny desk robot and three books." });
    assert.ok(image.width > 0);
    const response = await fetch(origin + image.url);
    assert.ok(response.ok);
    assert.ok((await response.arrayBuffer()).byteLength > 0);
    assert.equal((await execute("library", {})).results[0].url, image.url);
    assert.equal((await execute("list", {})).revision, restored.revision);
  }
});

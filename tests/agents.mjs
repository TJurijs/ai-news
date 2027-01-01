import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// Both clients get a private test edition. No real draft, browser, model or
// outside network is involved, even when the real app is running.
async function fixture(t) {
  const state = { revision: 1, articles: [{ id: "a1", headline: "First", summary: "First summary." }] };
  const events = [];
  const server = createServer(async (req, res) => {
    const body = JSON.parse((await text(req)) || "{}");
    const route = [req.method, req.url].join(" ");
    events.push({ route, body });
    function send(data, status = 200) {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    }
    switch (route) {
      case "GET /api/edition": return send(state);
      case "PUT /api/edition":
        if (body.revision !== state.revision) return send({ error: "Revision changed." }, 409);
        state.articles = body.articles;
        state.revision++;
        return send(state);
      case "POST /api/generate": {
        if (body.text === "simulate a concurrent edit") state.revision++;
        if (!body.text && !body.allowPartial) return send({
          error: "Cannot read one source.", code: "SOURCE_UNAVAILABLE", readableCount: 1,
          failures: [{ url: body.urls[0], code: "BLOCKED", error: "Blocked." }],
        }, 422);
        return send({
          headline: "A story", summary: "A short summary.", sourceUrls: body.urls?.slice(body.allowPartial ? 1 : 0),
          availableImages: [{ url: "/api/library/preview/file", origin: "library" }],
          warnings: body.allowPartial ? [{ url: body.urls[0], code: "BLOCKED" }] : [],
        });
      }
      case "POST /api/extract": return send({ text: "Extracted text", canonicalUrl: body.url });
      case "POST /api/images/generate": return send({ image: { url: "/api/library/generated/file" } });
      case "POST /api/subject": return send({ subject: "2 Weeks in AI", weeks: 2 });
      default: return send({ error: "Unexpected request" }, 404);
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const env = { AI_NEWS_URL: "http://127.0.0.1:" + server.address().port };
  return { state, events, env };
}

function cli(env, args, stdin = "") {
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, ["scripts/news.mjs", ...args], { env, timeout: 10000 }, (err, stdout, stderr) => {
      try {
        if (err) reject(Object.assign(err, { result: JSON.parse(stderr) }));
        else resolve(JSON.parse(stdout));
      } catch {
        reject(err || new Error("Non-JSON CLI output"));
      }
    });
    child.stdin.end(stdin);
  });
}

test("CLI flags, stdin, preview, append, update, reordering and guarded removal", async t => {
  const { state, env, events } = await fixture(t);
  const { revision } = await cli(env, ["list"]);
  const { article } = await cli(env, ["generate", "--url", "https://example.com/a", "--text", "-"], "Pasted news");
  assert.equal(events.at(-1).body.text, "Pasted news");
  assert.equal(state.revision, revision);
  const added = await cli(env, ["add", "--json", "-", "--revision", String(revision)], JSON.stringify(article));
  assert.equal(added.position, 2);
  assert.equal(state.articles[1].availableImages[0].origin, "library");
  const { id } = added;
  await cli(env, ["move", "--id", id, "--revision", "2", "--position", "1"]);
  await cli(env, ["update", "--id", id, "--revision", "3", "--headline", "New", "--image-url", "/api/library/a/file"]);
  assert.equal(state.articles[0].headline, "New");
  assert.equal(state.articles[0].imageUrl, "/api/library/a/file");
  await assert.rejects(cli(env, ["update", "--id", id, "--revision", "3", "--headline", "Old"]),
    ({ result }) => result.code === "REVISION_CONFLICT");
  await assert.rejects(cli(env, ["remove", "--id", id, "--revision", "4"]), ({ result }) => result.code === "INVALID_INPUT");
  assert.equal(state.revision, 4);
  await cli(env, ["remove", "--id", id, "--revision", "4", "--confirm"]);
  assert.deepEqual(state.articles.map(a => a.id), ["a1"]);
});

test("CLI reports blocked links and preserves a generated preview on a concurrent edit", async t => {
  const { env, state, events } = await fixture(t);
  const args = ["generate", "--url", "https://example.org/a", "--url", "https://example.org/b", "--save", "--revision", "1"];
  await assert.rejects(cli(env, args), ({ result }) =>
    result.code === "SOURCE_UNAVAILABLE" && result.readableCount === 1 && result.status === 422);
  const result = await cli(env, [...args, "--allow-partial"]);
  assert.equal(result.warnings[0].code, "BLOCKED");
  assert.deepEqual(state.articles[1].sourceUrls, ["https://example.org/b"]);
  await assert.rejects(cli(env, ["generate", "--text", "simulate a concurrent edit", "--save", "--revision", "2"]),
    ({ result }) => result.code === "REVISION_CONFLICT" && result.article.headline === "A story");
  assert.equal(state.articles.length, 2);
  assert.equal(events.filter(e => e.route === "PUT /api/edition").length, 2);
});

test("CLI rejects non-local origins, invalid URLs and unknown input", async () => {
  await assert.rejects(cli({ AI_NEWS_URL: "http://localhost@outside.example.com/" }, ["list"]),
    ({ result }) => /local app origin/.test(result.error));
  await assert.rejects(cli({}, ["add", "--revision", "1", "--headline", "Test", "--summary", "Test", "--url", "file:///tmp/test"]),
    ({ result }) => result.code === "INVALID_INPUT");
  await assert.rejects(cli({}, ["list", "--json", '{"save":true}']), ({ result }) => result.code === "INVALID_INPUT");
});

test("batch appends reviewed copy in order with one write and validates every entry first", async t => {
  const { env, state, events } = await fixture(t);
  const batch = articles => cli(env, ["batch", "--revision", "1", "--json", "-"], JSON.stringify({ articles }));
  const first = { headline: "Story A", summary: "First of two." };
  await assert.rejects(batch([first, { headline: "Missing summary" }]), ({ result }) => result.code === "INVALID_INPUT");
  assert.equal(events.length, 0);
  const { ids, revision } = await batch([first, { headline: "Story B", summary: "Last story." }]);
  assert.equal(revision, 2);
  assert.deepEqual(state.articles.map(a => a.id), ["a1", ...ids]);
  assert.deepEqual(state.articles.map(a => a.headline), ["First", "Story A", "Story B"]);
});

test("MCP client can discover tools and use the same local edition as the CLI", async t => {
  const { env, state } = await fixture(t);
  const transport = new StdioClientTransport({ command: process.execPath, args: ["scripts/mcp.mjs"], env });
  const client = new Client({ name: "test", version: "1.0" });
  t.after(() => client.close());
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.equal(tools.find(t => t.name === "news_list").annotations.readOnlyHint, true);
  assert.equal(tools.find(t => t.name === "news_remove").annotations.destructiveHint, true);
  const call = (name, args = {}) => client.callTool({ name: "news_" + name, arguments: args });
  const { revision } = (await call("list")).structuredContent;
  assert.equal((await call("extract", { url: "https://example.org/a" })).structuredContent.text, "Extracted text");
  const { image } = (await call("image", { prompt: "Newsroom" })).structuredContent;
  const added = await call("add", { revision, headline: "Second", summary: "News", imageUrl: image.url });
  assert.equal((await cli(env, ["read", "--id", added.structuredContent.id])).article.imageUrl, image.url);
  assert.equal((await call("remove", { revision: 2, id: "a1" })).isError, true);
  const stale = await call("move", { revision, id: "a1", position: 2 });
  assert.equal(stale.isError, true);
  assert.equal(JSON.parse(stale.content[0].text).code, "REVISION_CONFLICT");
  assert.equal((await call("subject")).structuredContent.weeks, 2);
  assert.equal(state.articles[0].id, "a1");
  assert.equal(state.revision, 2);
});

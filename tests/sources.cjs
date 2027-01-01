/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = { exports: {} }; cache.set(file, loaded);
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  new Function('require', 'module', 'exports', js)((name) => load(path.resolve(path.dirname(file), name + '.ts')), loaded, loaded.exports);
  return loaded.exports;
}
const {normalizeSources, articleSources} = load('src/lib/sources.ts');
const {renderNewsletterHtml, renderNewsletterText} = load('src/lib/email/render.ts');
assert.deepEqual(normalizeSources(['https://example.com/a?utm_source=test','https://example.com/a']), ['https://example.com/a']);
assert.throws(() => normalizeSources(['javascript:alert(1)']));
assert.deepEqual(articleSources({sourceUrl:'https://example.com/old'}), ['https://example.com/old']);
assert.deepEqual(articleSources({sourceUrl:'https://example.com/old',sourceUrls:[]}), []);
const item = {headline:'Models & work',summary:'Summary <safe>',sourceUrls:['https://openai.com/news','https://anthropic.com/news'],sourceUrl:'https://example.com/stale'};
const html = renderNewsletterHtml([item]);
assert.ok(html.includes('https://openai.com/news') && html.includes('https://anthropic.com/news'));
assert.ok(!html.includes('example.com/stale'));
assert.ok(html.includes('Summary &lt;safe&gt;'));
assert.ok(renderNewsletterText([item]).includes('https://anthropic.com/news'));
assert.ok(!renderNewsletterHtml([{...item,sourceUrls:['javascript:alert(1)']}]).includes('javascript:'));
console.log('Passed: multiple sources, legacy saves, deduplication, removal, safe HTML and plain text.');

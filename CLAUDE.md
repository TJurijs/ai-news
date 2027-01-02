# CLAUDE.md

For the shared edition, CLI, and MCP tools, see [AGENTS.md](AGENTS.md) and [docs/agents.md](docs/agents.md).

## What this is

A local-only Next.js 16 app for assembling a corporate tech newsletter: fetch article URLs,
summarise with ChatGPT via Codex or Gemini, pick or generate images, open a prefilled Outlook draft. Single user, runs on
`localhost`, no auth, no deployment target.

## Commands

```bash
npm run dev     # dev server on :3000
npm run build   # production build
npm run lint    # eslint
npx tsc --noEmit  # typecheck
```

## Architecture

```
src/types/index.ts        Shared types. Article, ImageCandidate, LibraryEntry, NewsletterConfig.
src/lib/
  models.ts               Client-safe model list.
  configDefaults.ts       Client-safe config defaults.
  config.ts               Server-side config read/write (data/config.json).
  ai.ts                   Article and subject generation. Server only.
  codex.ts                ChatGPT subscription via Codex CLI, including illustrations.
  gemini.ts               Optional Gemini generation.
  edition.ts              Shared edition schema, revision checks and storage.
  fetch/browser.ts        Playwright Chromium singleton.
  fetch/consent.ts        Consent-wall dismissal.
  fetch/extract.ts        Coordinates navigation, access checks and extraction in fetchArticle().
  fetch/candidates.ts     Collects candidate HTML and page metadata in the browser.
  fetch/parse.ts          Parses candidates with Readability and ranks them against the headline.
  fetch/images.ts         In-page image harvest and ranking.
  search/images.ts        DuckDuckGo image search.
  library/store.ts        Disk-backed image store.
  library/match.ts        Keyword scoring against the library.
  email/render.ts         Newsletter HTML/plaintext. Pure, used client-side.
  email/prepare.ts        Client-side image resolve + downscale before export.
  email/outlook.ts        AppleScript draft creation. Server only, macOS only.
  safeImage.ts            Guarded remote image fetch (SSRF, size, timeout).
src/components/           UI. editor/ holds the article editor and its panels.
src/hooks/                Small shared hooks.
data/                     Gitignored local state: config.json, library/.
```

### Client/server split

`lib/config.ts`, `lib/gemini.ts`, `lib/email/outlook.ts`, `lib/library/*`, and `lib/safeImage.ts`
use Node APIs and must not be imported from client components. That is why `models.ts` and
`configDefaults.ts` exist separately — the UI imports those. Keep it that way.

`playwright`, `jsdom`, and `@mozilla/readability` are listed in `serverExternalPackages` in
`next.config.ts`. Bundling them breaks Playwright's browser resolution and jsdom's dynamic
requires.

## Things that are the way they are on purpose

**Extraction is validated, not trusted.** The original version fed whatever came back into the
model, and Jina Reader returned HTTP 200 with cookie-consent text as the body — producing
confident summaries of a consent policy. `fetch/candidates.ts` collects several candidate bodies
(explicit content selectors, densest-text container, whole document). `fetch/parse.ts` scores
each by keyword overlap with the real headline and rejects results that are too short, look like consent
boilerplate, look paywalled, or don't match the headline. When changing extraction, keep the
validation: a clear error beats a plausible wrong answer.

**Images: `og:image` first, then in-article, then by area.** Sorting purely by size surfaces promo
banners and sitewide artwork. Junk filenames (`placeholder`, `logo`, `sprite`, …) are demoted
rather than dropped, because some sites use one as their `og:image`. Unknown dimensions are kept —
lazy-loaded images report `naturalWidth` 0, so sizes are also inferred from CDN filename patterns.

**Two ways to fill the Outlook body, and the permission cost decides.** Writing `content`
directly needs only the Automation grant for Outlook. Pasting needs Automation for Outlook,
Automation for System Events, *and* Accessibility — and Cmd+V goes wherever the compose window
left the cursor, which on a new message is the To field, not the body. Direct write is therefore
the default (`autoPaste: false`).

Pasting remains available because Outlook's paste path converts images into real inline
attachments, which is the most delivery-safe result; base64 `data:` URIs may not render for
recipients on Outlook for Windows. The clipboard is filled on every export either way, so Cmd+V
is always available manually. That write must happen inside the click handler (browser gesture
requirement), so `page.tsx` fills the clipboard *before* calling the API.

**`esc()` in `outlook.ts` must escape newlines.** A raw newline inside a double-quoted AppleScript
string is a syntax error, so a multi-line HTML body breaks the script unless `\n` is escaped.

**Article links are cleaned, not stored as pasted.** `lib/url.ts` unwraps newsletter
click-trackers (`?url=https%3A%2F%2F…`) before fetching, and the stored `sourceUrl` comes from the
page's own `rel=canonical` (when same-domain) with tracking parameters stripped. The strip list is
a denylist on purpose: `unlocked_article_code` (NYT gift links) and `share_key` are functional and
must survive. Don't switch it to an allowlist.

**Draft only, never send.** Nothing in this repo should call Outlook's `send`.

**Crops go to disk.** Articles live in data/edition.json. Cropped images are
POSTed to `/api/library` with `internal: true` and referenced by URL. Internal entries are hidden
from the Library tab and from keyword matching.

## macOS permissions

The Outlook flow needs **Automation** (to control Outlook) and, for auto-paste, **Accessibility**
(to synthesise Cmd+V) granted to whatever runs the dev server. Both appear as AppleEvent
error `-1743`; a hung `osascript` usually means an unanswered permission dialog. `toOutlookError`
in `email/outlook.ts` maps these to actionable messages — extend it rather than adding ad-hoc
string matching at call sites.

## Gotchas

- Fetches take roughly 7–15s. Fonts, media, and ad/analytics hosts are aborted in
  `fetch/browser.ts` to keep that down; Chromium is reused across requests with a fresh context per source.
- Some publishers block real browsers too (Reuters → 401). That is expected, not a bug.
- DuckDuckGo image search is unofficial and needs a scraped `vqd` token. If it breaks, it is
  isolated to `search/images.ts`; article images and the library keep working.
- Model IDs are verified against the account's `v1beta/models` list. Don't add a model without
  checking it exists.

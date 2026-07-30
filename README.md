# AI Newsletter Generator

A local tool for building corporate technology newsletters. Paste an article URL, get a
headline and summary, pick an image, and open a prefilled Outlook draft.

## Features

- **Real-browser fetching** — pages load in a local headless Chromium, so JavaScript-rendered
  articles work, cookie-consent walls are dismissed automatically, and there are no third-party
  rate limits.
- **Validated extraction** — the extracted text is checked against the headline and screened for
  consent-page and paywall boilerplate. A bad fetch produces a clear error instead of a
  confidently wrong summary.
- **Clean article links** — newsletter click-tracker wrappers are unwrapped and `utm_*`-style
  tracking parameters stripped, so the published link is the plain article URL. Functional
  parameters such as NYT gift-link codes are preserved.
- **AI summarisation** — headline, summary, and image search keywords via Google Gemini.
- **Three image sources** — every image found on the article page (with real dimensions), a
  keyword web search, and a reusable local library of saved images.
- **Reusable image library** — save logos and stock shots once with keywords; they are suggested
  automatically on future articles that mention the same companies or products.
- **Cropping** — 16:9, 4:3, 1:1, or free, applied client-side.
- **Outlook draft automation** — opens a draft on macOS with To, Cc, and subject prefilled from
  your settings, and pastes the newsletter in. It never sends.

## Tech stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript
- **Styling**: Tailwind CSS 4
- **Fetching**: Playwright (Chromium) + `@mozilla/readability` + jsdom
- **AI**: Google Gemini (`gemini-3.6-flash` by default)
- **Image search**: DuckDuckGo (no API key required)

## Quickstart

### Prerequisites

- Node.js 18+
- A Google Gemini API key from [Google AI Studio](https://aistudio.google.com/)
- macOS with classic Microsoft Outlook, for the draft automation only

### Install

```bash
npm install
```

Playwright needs a Chromium build. If you don't already have one cached:

```bash
npx playwright install chromium
```

Create `.env` in the project root:

```env
GEMINI_API_KEY=your_api_key_here
```

Then start the dev server:

```bash
npm run dev
```

Open http://localhost:3000.

## Usage

1. Paste an article URL and press **Generate**.
2. Click the pencil to edit. In the right-hand panel pick an image from **From article**,
   **Web search**, or **Library**, and crop it if needed.
3. Hover any image and click the bookmark icon to save it to the library with keywords, so it is
   offered automatically next time.
4. Open **Settings** (gear icon) to set the recipients, subject template, model, and email width.
5. Click **Open in Outlook**. A draft opens, prefilled and populated. Review it, then send it
   yourself.

**Copy** puts the same newsletter on your clipboard without touching Outlook.

## macOS permissions

The Outlook integration drives Outlook through AppleScript, which macOS gates behind privacy
prompts.

**Default setup needs one grant.** The first attempt shows a *"wants to control Microsoft
Outlook"* dialog — click OK. That's enough to open a draft with the recipients, subject, and
newsletter body all filled in. Manage it later under System Settings → Privacy & Security →
Automation.

**Only if you enable "insert the body with Cmd+V" in Settings** do you also need:

- Automation for **System Events** (another *"wants to control"* dialog), and
- **Accessibility**, granted to whichever app runs the dev server (Terminal, iTerm, VS Code),
  under System Settings → Privacy & Security → Accessibility.

Denied Accessibility shows up as `osascript is not allowed assistive access`. Note that Cmd+V
pastes wherever the cursor happens to be, and a new Outlook message starts with focus in the To
field — so the paste mode expects you to click into the body first. The clipboard always holds the
newsletter, so pressing Cmd+V yourself works regardless of this setting.

## Local data

Everything user-specific lives in `data/`, which is gitignored:

- `data/config.json` — recipients, subject template, model, email width
- `data/library/index.json` — image library metadata and keywords
- `data/library/files/` — the saved image bytes

Articles in progress are held in browser localStorage. Cropped images are written to `data/`
rather than inlined, so the storage quota isn't a problem.

## Notes

- Some publishers block automated access outright (Reuters returns 401 even to a real browser).
  These produce an explicit error; use a different source.
- Images are inlined as data URIs when exporting, because that is what lets Outlook's paste
  handler convert them into proper inline attachments. Remote or base64 images written directly
  into an HTML body do not render for recipients on Outlook for Windows.

## License

MIT

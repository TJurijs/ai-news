![AI News — a local newsletter studio. From source links to email drafts.](docs/assets/cover.jpg)

<p align="center">
  <a href="#quick-start"><strong>Quick start</strong></a> &nbsp;·&nbsp;
  <a href="docs/setup.md">Setup &amp; privacy</a> &nbsp;·&nbsp;
  <a href="docs/agents.md">CLI &amp; MCP</a> &nbsp;·&nbsp;
  <a href="https://github.com/TJurijs/ai-news/releases/latest">Latest release</a>
</p>

**AI News** turns a reading list into an illustrated newsletter. Combine several sources into one story, check the copy against the original links, and preview the email before it leaves your desk.

The editor runs on your computer. You can write by hand, ask ChatGPT or Gemini for a draft, or work with an agent in the same edition. **You decide when to send.**

[![AI News editor with a source panel and three illustrated example stories about birdsong, maps and satellite imagery](docs/assets/editor.png)](docs/assets/editor.png)

*The sample edition uses fictional stories and links. A fresh install starts empty.*

## Quick start

Use **Node.js 24** and npm. Node.js 22.13 or later in the 22.x series also works.

```sh
git clone https://github.com/TJurijs/ai-news.git
cd ai-news
npm ci
npx playwright install chromium
npm run dev
```

Open [localhost:3000](http://localhost:3000) or the local address printed in your terminal. Select **Write manually**, add a headline and summary, then **Save story** and **Preview**. You can try this without an AI account.

For a stable local build, run `npm run build` and then `npm start` in place of `npm run dev`.

## Make an edition

| Step | What you can do |
| --- | --- |
| **Collect** | Paste up to five links about the same story. If a publisher blocks access, keep the readable sources or paste text you have permission to use. |
| **Edit** | Generate a first draft or start with your own notes. Open a headline to revise the story and its citations. |
| **Illustrate** | Pick an image from the article, search the web, upload a file or generate an illustration. Crop it and save it to your library. |
| **Arrange** | Move stories into reading order. Preview the email, including its images and source links, at your preferred width. |
| **Export** | Copy formatted HTML and plain text to the clipboard. On macOS, you can also open a draft in classic Outlook with recipients and a generated subject. |

The subject uses the number of weeks since your previous edition and up to three highlights. An example for the sample stories above would be

> 4 Weeks in AI: Things you probably missed. A tiny model recognizes birdsong. AI traces a shifting coastline. Satellites sort photos in orbit.

## Choose a writing tool

| Option | Setup | Available for |
| --- | --- | --- |
| **ChatGPT via Codex** | Sign in with ChatGPT using `codex login`, then check **Settings**. | Stories, subjects and image generation |
| **Gemini** | Set `GEMINI_API_KEY` in `.env`, restart, and select a model in **Settings**. | Stories and subjects |
| **Manual editing** | Choose **Write manually**. | Writing, image selection, preview and copy |

Writing and image generation are separate choices. Generating an image always uses ChatGPT, even when Gemini writes the story. See [account setup and data flow](docs/setup.md) for what each provider receives.

## Work with an agent

The browser, command line and [Model Context Protocol](https://modelcontextprotocol.io/) server share one edition. Ask an agent to prepare stories, then review them in the browser. Each save checks the edition revision so an older draft cannot silently overwrite a newer one.

Run these read-only commands in a second terminal while the app is running.

```sh
node scripts/news.mjs status
node scripts/news.mjs list
node scripts/news.mjs help
```

The [agent guide](docs/agents.md) covers all 14 commands, batch imports, blocked sources and MCP setup. The agent tools cannot open Outlook or send mail.

## Local data

Keep the server on **localhost**. It is a single-user editor with access to local files and connected accounts. Generation uses the provider you select. Visiting sources and searching for images also makes network requests.

Back up the whole `data/` folder to keep your drafts, pictures and settings together. Both `data/` and `.env` are ignored by Git. Read the [setup guide](docs/setup.md) for recovery, privacy, alternate ports and Outlook permissions.

## Development

```sh
npm run lint
npm test
npm run build
npm run test:app
```

The browser test runs the production build against temporary data. The default checks do not request AI generation or open Outlook. See [testing notes](docs/setup.md#testing) for optional live checks.

[MIT license](LICENSE) · [Report a bug](https://github.com/TJurijs/ai-news/issues) · [Release notes](https://github.com/TJurijs/ai-news/releases)

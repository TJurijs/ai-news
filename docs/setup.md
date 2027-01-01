# Set up AI News

[Back to the project](../README.md) · [Agent guide](agents.md)

## Local server

Follow the [quick start](../README.md#quick-start) to install the app. Keep the terminal open while you work. To stop it, press **Ctrl+C**. Your saved edition is available the next time you start the server.

If another project uses port 3000, choose a different port and open the address shown in the terminal.

```sh
npm run dev -- --port 3001
```

In a second terminal, set the same address for command-line tools. Set this variable in your MCP client's server environment too if it launches the tools independently.

```sh
export AI_NEWS_URL=http://localhost:3001
node scripts/news.mjs status
```

If Chromium is missing, run `npx playwright install chromium` from the project directory. On Linux you may also need Chromium's system libraries, which Playwright can install with `npx playwright install --with-deps chromium`.

## Accounts and privacy

No account is required to write a story manually, add your own pictures, preview an edition or copy it to another app.

### ChatGPT via Codex

The default provider uses the [Codex CLI](https://developers.openai.com/codex/cli/) signed in with ChatGPT. Install a recent CLI if you do not already have one.

```sh
npm install -g @openai/codex
codex login
codex login status
```

Choose the ChatGPT sign-in option. The app checks for the CLI bundled with the ChatGPT desktop app on macOS, then looks for `codex` on your PATH. Set `CODEX_BIN` in `.env` to point to a different executable. Restart the server after changing the file.

Each request runs in a temporary directory with read-only permissions. The app uses your [ChatGPT plan allowance](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan). Image generation requires access to the built-in image tool. You can review or rewrite the image prompt before submitting it.

### Gemini

Create a local `.env` file if needed. The [example](../.env.example) lists the available settings. Add `GEMINI_API_KEY` with your own key, restart the server, and choose **Gemini** and a model under **Settings → Writing & subjects**. Model availability depends on your account. A failed request stays with the provider you selected.

### What leaves the computer

| Action | Destination and data |
| --- | --- |
| Read a link | Chromium visits the publisher in a temporary browser context without your saved logins. |
| Draft a story | The selected writing provider receives article text or notes and source context. |
| Create a subject | The selected writing provider receives headlines and summaries. Recipient settings stay out of the prompt. |
| Search or load images | DuckDuckGo receives image searches. Image hosts receive requests for selected or displayed files. |
| Generate an image | ChatGPT receives the prompt you approve. Generated files stay in the local library even if you cancel the edit. |
| Open a draft | The app puts the newsletter on your clipboard and opens it in Outlook. Your mail account may sync the draft. |

Use sources and pictures you have permission to share. Review generated copy against the citations and check that each image represents the story. The editor has no multi-user authentication. Keep its APIs on the loopback interface and connect only trusted clients.

## Drafts in Outlook

**Copy** puts HTML and plain text on your clipboard. Use it with your preferred mail client on any supported platform.

**Open in Outlook** requires classic Microsoft Outlook on macOS and a configured writing provider for the subject. Under **Settings**, enter recipients as plain addresses or as `Editorial team <team@example.com>`. Adjust the email width from 320 to 1,200 pixels. The default is 600.

The first draft may trigger a macOS request to control Outlook. Manage this under **System Settings → Privacy & Security → Automation**. The default mode writes the message body directly.

The optional **Paste with Cmd+V** mode also needs Automation for System Events and Accessibility for the app running the server. Focus the message body first because the paste goes to the active field. If images fail to display in a receiving client, try pasting into the message body manually so Outlook can create inline attachments.

The subject starts at three weeks for the first tracked edition. The app then rounds calendar days since the previous edition's first successful Outlook draft to the nearest week, with a minimum of one. Editing or reordering the same saved stories preserves that count. A subject preview leaves the date unchanged.

## Backup and recovery

Back up `data/` as a unit. The library stores the files that your edition references.

| Path under `data/` | Contents |
| --- | --- |
| `edition.json` | Stories, source links and current revision |
| `last-cleared.json` | Most recently cleared edition |
| `issues/YYYY-MM-DD/` | Optional saved issue snapshots |
| `config.json` | Recipients, writing provider, model and email settings |
| `newsletter-cadence.json` | Week count and date of the last Outlook edition |
| `library/index.json` and `library/files/` | Image metadata and files, including uploads and crops |

An empty editor offers **Restore a copy** when a backup or saved issue is available. If you are upgrading from a browser-only edition, open the app in the original browser at its previous address first. The editor retains the old browser copy.

When an edit conflicts with another tool, review the latest edition and retry. If an interrupted save left `edition.json.lock`, stop all instances, back up the data folder and confirm that no editor is writing before removing the stale lock.

## Testing

Run the [development checks](../README.md#development) after installing Chromium. Build before running the browser test. The browser test uses a temporary copy of the build, exercises conflicting edits, previews at desktop and mobile widths, and checks recovery after clearing the edition.

Two optional checks use external services. `LIVE_CHATGPT=1 npm run test:app` uses your signed-in account for a subject and an image. `SOURCE_SMOKE=1 npm test` checks a public web page and image through the article reader.

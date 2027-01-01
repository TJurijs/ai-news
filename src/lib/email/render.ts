import { articleSources, sourceLabel } from "../sources";
import type { Article } from "@/types";

function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Only http(s) and data: images belong in the email body. */
function safeImageSrc(url: string | undefined): string | null {
  if (!url) return null;
  if (/^data:image\//i.test(url) || /^https?:\/\//i.test(url)) return url;
  return null;
}

export interface RenderOptions {
  width?: number;
}

/**
 * Table-based markup, which is what survives Outlook's HTML renderer. Kept
 * deliberately plain: no flexbox, no external CSS, inline styles only.
 */
export function renderNewsletterHtml(articles: Article[], options: RenderOptions = {}): string {
  const width = options.width ?? 600;

  const rows = articles
    .map((article) => {
      const headline = escapeHtml(article.headline);
      const summary = escapeHtml(article.summary);
      const sources = articleSources(article);
      const href = sources[0] ? escapeHtml(sources[0]) : null;
      const sourcesHtml = sources.length ? `<p style="margin: 10px 0 0; font-size: 12px; line-height: 1.5;">Sources: ${sources.map((url) => `<a href="${escapeHtml(url)}" style="color: #2563eb;">${escapeHtml(sourceLabel(url))}</a>`).join(" &middot; ")}</p>` : "";
      const src = safeImageSrc(article.imageUrl);

      const titleHtml = href
        ? `<a href="${href}" style="color: #2563eb; text-decoration: none;">${headline}</a>`
        : `<span style="color: #2563eb;">${headline}</span>`;

      const imageHtml = src
        ? `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="table-layout: fixed;">
              <tr>
                <td style="padding-bottom: 15px;">
                  <img src="${escapeHtml(src)}" alt="${headline}" width="${width}" style="width: ${width}px; max-width: 100%; height: auto; display: block; border-radius: 8px;" />
                </td>
              </tr>
            </table>`
        : "";

      return `<tr>
          <td style="padding-bottom: 30px; overflow-wrap: anywhere;">
            <h2 style="margin-top: 0; margin-bottom: 10px; font-size: 18px; line-height: 1.4;">${titleHtml}</h2>
            ${imageHtml}
            <p style="margin: 0; color: #374151; line-height: 1.6; font-size: 14px;">${summary}</p>
            ${sourcesHtml}
            <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-top: 20px;">
              <tr><td style="border-top: 1px solid #e5e7eb;"></td></tr>
            </table>
          </td>
        </tr>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin: 0; padding: 0;">
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="table-layout: fixed; font-family: Arial, sans-serif;">
  <tr>
    <td align="center">
      <table role="presentation" width="${width}" border="0" cellpadding="0" cellspacing="0" style="width: ${width}px; max-width: 100%; table-layout: fixed; text-align: left;">
${rows}
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

export function renderNewsletterText(articles: Article[]): string {
  return articles
    .map((a) => [a.headline, a.summary, ...articleSources(a)].filter(Boolean).join("\n"))
    .join("\n\n");
}

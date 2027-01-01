import type { Article } from "@/types";
import { resizeToDataUrl } from "@/utils/resizeImage";

/** Remote and library images need proxying to stay canvas-readable. */
function loadableUrl(url: string): string {
  if (url.startsWith("data:") || url.startsWith("/api/library/")) return url;
  return `/api/proxy-image?url=${encodeURIComponent(url)}`;
}

/**
 * Turns every article image into a downscaled data: URI.
 *
 * This matters for Outlook: the clipboard HTML must carry the pixels inline so
 * Outlook's paste handler can convert them into real inline attachments. A
 * remote <img src> would either be blocked as a tracked external image or break
 * once the source rotates.
 */
export async function prepareArticlesForEmail(
  articles: Article[],
  width: number,
): Promise<Article[]> {
  return Promise.all(
    articles.map(async (article, index) => {
      if (!article.imageUrl) return article;
      try {
        const dataUrl = await resizeToDataUrl(loadableUrl(article.imageUrl), width);
        return { ...article, imageUrl: dataUrl };
      } catch {
        throw new Error(`The image in story ${index + 1} could not be loaded. Replace or remove it, then retry.`);
      }
    }),
  );
}

import type { Article } from "@/types";
import { MAX_SOURCES } from "@/lib/sources";
import styles from "./editor.module.css";

interface ArticleFieldsProps {
  value: Article;
  onChange: (patch: Partial<Article>) => void;
}

export function ArticleFields({ value, onChange }: ArticleFieldsProps) {
  const words = value.summary.match(/\S+/g)?.length ?? 0;
  const links = value.sourceUrls ?? (value.sourceUrl ? [value.sourceUrl] : []);
  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="story-headline">Headline</label>
        <textarea
          id="story-headline"
          name="headline"
          value={value.headline}
          onChange={(e) => onChange({ headline: e.target.value })}
          required
          rows={2}
          placeholder="What changed?"
        />
      </div>
      <div>
        <label htmlFor="story-summary">
          Summary
          <span className={styles.hint}>{words} {words === 1 ? "word" : "words"}</span>
        </label>
        <textarea
          id="story-summary"
          value={value.summary}
          onChange={(e) => onChange({ summary: e.target.value })}
          required
          rows={5}
          placeholder="Describe the news and why it matters."
        />
      </div>
      <div>
        <label htmlFor="story-links">
          Sources
          <span className={styles.hint}>Up to {MAX_SOURCES} links, one per line</span>
        </label>
        <textarea
          id="story-links"
          rows={3}
          value={links.join("\n")}
          onChange={(e) => onChange({ sourceUrls: e.target.value.split("\n") })}
          spellCheck={false}
          inputMode="url"
          placeholder="https://example.com/article"
        />
      </div>
      <div>
        <label htmlFor="story-idea">
          Image idea
          <span className={styles.hint}>Excluded from the email</span>
        </label>
        <textarea
          id="story-idea"
          value={value.imageSuggestion}
          onChange={(e) => onChange({ imageSuggestion: e.target.value })}
          rows={2}
          placeholder="Describe the people, products or setting."
        />
      </div>
    </div>
  );
}

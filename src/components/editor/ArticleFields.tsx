"use client";

import React from "react";
import type { Article } from "@/types";

const INPUT_CLASS =
  "w-full px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:ring-2 focus:ring-blue-500 focus:border-transparent";

interface ArticleFieldsProps {
  value: Article;
  onChange: (patch: Partial<Article>) => void;
}

export function ArticleFields({ value, onChange }: ArticleFieldsProps) {
  return (
    <div className="space-y-6">
      <div>
        <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
          Headline
        </label>
        <input
          type="text"
          value={value.headline || ""}
          onChange={(e) => onChange({ headline: e.target.value })}
          required
          className={INPUT_CLASS}
          placeholder="Enter article headline"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
          Summary
        </label>
        <textarea
          value={value.summary || ""}
          onChange={(e) => onChange({ summary: e.target.value })}
          required
          rows={5}
          className={INPUT_CLASS}
          placeholder="Enter article summary"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
          Image note (internal, not sent)
        </label>
        <input
          type="text"
          value={value.imageSuggestion || ""}
          onChange={(e) => onChange({ imageSuggestion: e.target.value })}
          className={INPUT_CLASS}
          placeholder="Describe the image needed"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
          Image URL
        </label>
        <input
          type="text"
          value={value.imageUrl || ""}
          onChange={(e) => onChange({ imageUrl: e.target.value })}
          className={INPUT_CLASS}
          placeholder="https://example.com/image.jpg"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
          Source URL (optional)
        </label>
        <input
          type="url"
          value={value.sourceUrl || ""}
          onChange={(e) => onChange({ sourceUrl: e.target.value })}
          className={INPUT_CLASS}
          placeholder="https://example.com/news-article"
        />
      </div>
    </div>
  );
}

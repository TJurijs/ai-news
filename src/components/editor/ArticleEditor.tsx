"use client";

import React, { useEffect, useState } from "react";
import { Crop as CropIcon, Image as ImageIcon, Save, X } from "lucide-react";
import type { Article } from "@/types";
import { useScrollLock } from "@/hooks/useScrollLock";
import { ArticleFields } from "./ArticleFields";
import { ImageCropper, loadableUrl } from "./ImageCropper";
import { ImagePicker } from "./ImagePicker";

interface ArticleEditorProps {
  article?: Article;
  onSave: (article: Article) => void;
  onCancel: () => void;
  onNotify: (message: string, kind: "success" | "error") => void;
}

function emptyArticle(): Article {
  return {
    id: crypto.randomUUID(),
    headline: "",
    summary: "",
    imageSuggestion: "",
    imageUrl: "",
    sourceUrl: "",
    availableImages: [],
    imageQueries: [],
    createdAt: new Date().toISOString(),
  };
}

/**
 * Parks a base64 image on disk and returns its short URL. Keeps multi-megabyte
 * data URLs out of localStorage, which silently fails once it passes ~5MB.
 */
async function offloadDataUrl(dataUrl: string): Promise<string> {
  const res = await fetch("/api/library", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: dataUrl, internal: true, keywords: [] }),
  });
  if (!res.ok) throw new Error((await res.json()).error || "Could not store the edited image.");
  return (await res.json()).url as string;
}

export function ArticleEditor({ article, onSave, onCancel, onNotify }: ArticleEditorProps) {
  const [formData, setFormData] = useState<Article>(article ?? emptyArticle());
  const [isCropping, setIsCropping] = useState(false);
  const [saving, setSaving] = useState(false);
  useScrollLock();

  useEffect(() => {
    setFormData(article ?? emptyArticle());
    setIsCropping(false);
  }, [article]);

  const patch = (changes: Partial<Article>) => setFormData((prev) => ({ ...prev, ...changes }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      let next = formData;
      if (next.imageUrl?.startsWith("data:")) {
        next = { ...next, imageUrl: await offloadDataUrl(next.imageUrl) };
      }
      onSave(next);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Failed to save the article.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto flex flex-col md:flex-row">
        <div className="flex-1 p-6 border-r border-zinc-200 dark:border-zinc-800 overflow-y-auto">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
              {article ? "Edit Article" : "New Article"}
            </h2>
            <button
              onClick={onCancel}
              className="md:hidden text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
            >
              <X size={24} />
            </button>
          </div>

          <form id="article-form" onSubmit={handleSubmit}>
            <ArticleFields value={formData} onChange={patch} />
          </form>
        </div>

        <div className="w-full md:w-96 bg-zinc-50 dark:bg-zinc-900/50 p-6 flex flex-col overflow-hidden">
          <div className="hidden md:flex justify-end mb-2">
            <button
              onClick={onCancel}
              className="text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
            >
              <X size={24} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-4">
            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="block text-xs uppercase text-zinc-500 font-semibold">
                  Current image
                </label>
                {formData.imageUrl && !isCropping && (
                  <button
                    type="button"
                    onClick={() => setIsCropping(true)}
                    className="text-xs flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium"
                  >
                    <CropIcon size={12} />
                    Crop
                  </button>
                )}
              </div>

              {isCropping && formData.imageUrl ? (
                <ImageCropper
                  imageUrl={formData.imageUrl}
                  onApply={(dataUrl) => {
                    patch({ imageUrl: dataUrl });
                    setIsCropping(false);
                  }}
                  onCancel={() => setIsCropping(false)}
                  onError={(message) => onNotify(message, "error")}
                />
              ) : formData.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={loadableUrl(formData.imageUrl)}
                  alt="Selected"
                  className="w-full h-auto object-contain bg-white rounded-lg border border-zinc-200 dark:border-zinc-700 shadow-sm"
                />
              ) : (
                <div className="w-full h-40 bg-zinc-200 dark:bg-zinc-800 rounded-lg flex items-center justify-center text-zinc-400">
                  <ImageIcon size={32} />
                </div>
              )}
            </div>

            <ImagePicker
              articleImages={formData.availableImages ?? []}
              queries={formData.imageQueries ?? []}
              selectedUrl={formData.imageUrl}
              onSelect={(url) => {
                patch({ imageUrl: url });
                setIsCropping(false);
              }}
              onNotify={onNotify}
            />
          </div>

          <div className="pt-4 mt-4 border-t border-zinc-200 dark:border-zinc-800">
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 rounded-lg text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="article-form"
                disabled={saving}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors font-medium disabled:opacity-50"
              >
                <Save size={18} />
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

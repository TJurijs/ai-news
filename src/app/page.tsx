"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Loader2, Mail, Plus, Settings, Sparkles, Trash2 } from "lucide-react";
import { ArticleCard } from "@/components/ArticleCard";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SettingsPanel } from "@/components/SettingsPanel";
import { Toast, type ToastKind } from "@/components/Toast";
import { ArticleEditor } from "@/components/editor/ArticleEditor";
import { DEFAULT_CONFIG } from "@/lib/configDefaults";
import { prepareArticlesForEmail } from "@/lib/email/prepare";
import { renderNewsletterHtml, renderNewsletterText } from "@/lib/email/render";
import { stripTracking, unwrapRedirect } from "@/lib/url";
import type { Article, ImageCandidate, NewsletterConfig } from "@/types";

const STORAGE_KEY = "newsletter_articles";

/** Newsletter links carry campaign tags; the published link shouldn't. */
function cleanSourceUrl(url: string | undefined): string | undefined {
  if (!url) return url;
  return stripTracking(unwrapRedirect(url));
}

/**
 * Brings older saves forward: availableImages used to be plain URL strings, and
 * source links used to be stored exactly as pasted, tracking parameters included.
 */
function migrateArticle(raw: unknown): Article {
  const article = raw as Article & { availableImages?: unknown };
  const images = article.availableImages;
  if (Array.isArray(images) && images.some((i) => typeof i === "string")) {
    article.availableImages = (images as (string | ImageCandidate)[]).map((entry) =>
      typeof entry === "string" ? { url: entry, origin: "article" as const } : entry,
    );
  }
  article.sourceUrl = cleanSourceUrl(article.sourceUrl);
  return article;
}

export default function Home() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [config, setConfig] = useState<NewsletterConfig>(DEFAULT_CONFIG);
  const [isLoading, setIsLoading] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [currentArticle, setCurrentArticle] = useState<Article | undefined>();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [toast, setToast] = useState<{ message: string; kind: ToastKind } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const notify = useCallback((message: string, kind: ToastKind = "info") => {
    setToast({ message, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const ms = toast.kind === "error" ? 9000 : 3500;
    const timer = setTimeout(() => setToast(null), ms);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        setArticles((JSON.parse(saved) as unknown[]).map(migrateArticle));
      } catch {
        notify("Saved articles could not be read and were left untouched.", "error");
      }
    }
    setHydrated(true);

    fetch("/api/config")
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => notify("Could not load settings; using defaults.", "error"));
  }, [notify]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(articles));
    } catch {
      notify(
        "Browser storage is full, so this change wasn't saved. Re-crop large images so they're stored on disk instead.",
        "error",
      );
    }
  }, [articles, hydrated, notify]);

  const handleGenerate = async (input: string) => {
    const url = input.trim();
    if (!url) return;

    setIsLoading(true);
    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, model: config.model }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to generate article.");

      setArticles((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          headline: data.headline,
          summary: data.summary,
          imageSuggestion: data.imageSuggestion,
          imageUrl: data.availableImages?.[0]?.url,
          sourceUrl: data.sourceUrl,
          availableImages: data.availableImages ?? [],
          imageQueries: data.imageQueries ?? [],
          createdAt: new Date().toISOString(),
        },
      ]);
      if (inputRef.current) inputRef.current.value = "";

      const found = data.meta?.libraryMatches
        ? ` ${data.meta.libraryMatches} library match${data.meta.libraryMatches === 1 ? "" : "es"}.`
        : "";
      notify(`Added. ${data.availableImages?.length ?? 0} images available.${found}`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "An error occurred.", "error");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveArticle = (incoming: Article) => {
    // Applies to hand-typed links too, not just fetched ones.
    const article = { ...incoming, sourceUrl: cleanSourceUrl(incoming.sourceUrl) };
    setArticles((prev) =>
      prev.some((a) => a.id === article.id)
        ? prev.map((a) => (a.id === article.id ? article : a))
        : [...prev, article],
    );
    setIsEditing(false);
    setCurrentArticle(undefined);
  };

  const moveArticle = (index: number, direction: "up" | "down") => {
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= articles.length) return;
    const next = [...articles];
    [next[index], next[target]] = [next[target], next[index]];
    setArticles(next);
  };

  /**
   * Builds the newsletter with every image inlined and downscaled, and puts it
   * on the clipboard. Returns the HTML so it can also be handed to Outlook.
   */
  const writeNewsletterToClipboard = async () => {
    const prepared = await prepareArticlesForEmail(articles, config.emailWidth);
    const html = renderNewsletterHtml(prepared, { width: config.emailWidth });
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([renderNewsletterText(prepared)], { type: "text/plain" }),
      }),
    ]);
    return html;
  };

  const handleCopy = async () => {
    setBusyLabel("Preparing images…");
    try {
      await writeNewsletterToClipboard();
      notify("Copied. Paste into Outlook with Cmd+V.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Failed to copy.", "error");
    } finally {
      setBusyLabel(null);
    }
  };

  const handleOpenInOutlook = async () => {
    setBusyLabel("Opening Outlook…");
    try {
      // Clipboard first, inside the click gesture. It stays useful even when the
      // body is written directly, as a manual Cmd+V fallback.
      const html = await writeNewsletterToClipboard();

      const res = await fetch("/api/outlook/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articleCount: articles.length, html }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to open Outlook.");

      const recipients = data.to?.length ? data.to.join(", ") : "no recipients set yet";
      notify(
        data.autoPasted
          ? `Draft open for ${recipients} — review before sending.`
          : `Draft open for ${recipients}, newsletter inserted. Review before sending.`,
        "success",
      );
    } catch (error) {
      notify(error instanceof Error ? error.message : "Failed to open Outlook.", "error");
    } finally {
      setBusyLabel(null);
    }
  };

  const disabled = articles.length === 0 || busyLabel !== null;

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-sans">
      <header className="bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 py-4 flex justify-between items-center gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="text-blue-600" />
            <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-blue-600 to-purple-600">
              Newsletter
            </h1>
          </div>
          <div className="flex gap-2 flex-wrap justify-end">
            <button
              onClick={() => {
                setCurrentArticle(undefined);
                setIsEditing(true);
              }}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors text-sm font-medium"
            >
              <Plus size={16} />
              Add manually
            </button>
            <button
              onClick={handleCopy}
              disabled={disabled}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors text-sm font-medium disabled:opacity-50"
            >
              <Copy size={16} />
              Copy
            </button>
            <button
              onClick={handleOpenInOutlook}
              disabled={disabled}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors text-sm font-medium shadow-sm disabled:opacity-50"
            >
              {busyLabel ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
              {busyLabel ?? "Open in Outlook"}
            </button>
            <button
              onClick={() => setShowSettings(true)}
              title="Settings"
              className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
            >
              <Settings size={16} />
            </button>
            {articles.length > 0 && (
              <button
                onClick={() => setIsDeletingAll(true)}
                className="p-2 rounded-lg bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/50 transition-colors"
                title="Delete all articles"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8">
        <div className="mb-12 max-w-2xl mx-auto">
          <div className="bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-zinc-200 dark:border-zinc-800 p-2 flex gap-2">
            <textarea
              ref={inputRef}
              rows={2}
              placeholder="Paste a news article URL…"
              className="flex-1 px-4 py-3 rounded-lg bg-transparent focus:outline-none placeholder-zinc-400 resize-y max-h-64"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleGenerate(e.currentTarget.value);
                }
              }}
            />
            <button
              disabled={isLoading}
              onClick={() => void handleGenerate(inputRef.current?.value ?? "")}
              className="px-6 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-medium hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center gap-2 self-start"
            >
              {isLoading ? <Loader2 className="animate-spin" size={18} /> : "Generate"}
            </button>
          </div>
          <p className="text-xs text-zinc-400 mt-2 text-center">
            Fetched with a real browser, so consent walls and rate limits aren&apos;t a problem.
            Using {config.model}.
          </p>
        </div>

        <div className="space-y-6">
          {articles.length === 0 && !isLoading && (
            <div className="text-center py-20 text-zinc-400">
              <p>No articles yet. Paste a URL above to get started.</p>
            </div>
          )}

          {articles.map((article, index) => (
            <ArticleCard
              key={article.id}
              article={article}
              onEdit={(a) => {
                setCurrentArticle(a);
                setIsEditing(true);
              }}
              onDelete={setDeletingId}
              onMoveUp={index > 0 ? () => moveArticle(index, "up") : undefined}
              onMoveDown={index < articles.length - 1 ? () => moveArticle(index, "down") : undefined}
            />
          ))}
        </div>
      </main>

      {isEditing && (
        <ArticleEditor
          article={currentArticle}
          onSave={handleSaveArticle}
          onCancel={() => {
            setIsEditing(false);
            setCurrentArticle(undefined);
          }}
          onNotify={notify}
        />
      )}

      {showSettings && (
        <SettingsPanel
          config={config}
          onSaved={setConfig}
          onClose={() => setShowSettings(false)}
          onNotify={notify}
        />
      )}

      {deletingId && (
        <ConfirmDialog
          title="Delete article?"
          message="Are you sure you want to delete this article? This action cannot be undone."
          onConfirm={() => {
            setArticles((prev) => prev.filter((a) => a.id !== deletingId));
            setDeletingId(null);
          }}
          onCancel={() => setDeletingId(null)}
        />
      )}

      {isDeletingAll && (
        <ConfirmDialog
          title="Delete all articles?"
          message="Are you sure you want to delete ALL articles? This action cannot be undone."
          confirmLabel="Delete all"
          onConfirm={() => {
            setArticles([]);
            setIsDeletingAll(false);
          }}
          onCancel={() => setIsDeletingAll(false)}
        />
      )}

      {toast && (
        <Toast message={toast.message} kind={toast.kind} onDismiss={() => setToast(null)} />
      )}
    </div>
  );
}

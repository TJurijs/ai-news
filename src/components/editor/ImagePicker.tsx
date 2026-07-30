"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BookmarkPlus, Loader2, Search, Trash2 } from "lucide-react";
import type { ImageCandidate } from "@/types";
import { loadableUrl } from "./ImageCropper";

type Tab = "article" | "search" | "library";

const TABS: { id: Tab; label: string }[] = [
  { id: "article", label: "From article" },
  { id: "search", label: "Web search" },
  { id: "library", label: "Library" },
];

interface ImagePickerProps {
  articleImages: ImageCandidate[];
  queries: string[];
  selectedUrl?: string;
  onSelect: (url: string) => void;
  onNotify: (message: string, kind: "success" | "error") => void;
}

export function ImagePicker({
  articleImages,
  queries,
  selectedUrl,
  onSelect,
  onNotify,
}: ImagePickerProps) {
  const [tab, setTab] = useState<Tab>("article");
  const [query, setQuery] = useState(queries[0] ?? "");
  const [searchResults, setSearchResults] = useState<ImageCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [library, setLibrary] = useState<ImageCandidate[]>([]);
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const [savingUrl, setSavingUrl] = useState<string | null>(null);
  const [keywordDraft, setKeywordDraft] = useState("");
  // Web results routinely include hosts that block hotlinking; drop the dead
  // ones rather than leaving empty tiles in the grid.
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(new Set());

  const runSearch = useCallback(
    async (term: string) => {
      const trimmed = term.trim();
      if (!trimmed) return;
      setTab("search");
      setSearching(true);
      try {
        const res = await fetch(`/api/images/search?q=${encodeURIComponent(trimmed)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Image search failed.");
        setSearchResults(data.results ?? []);
        if (!data.results?.length) onNotify(`No images found for "${trimmed}".`, "error");
      } catch (error) {
        onNotify(error instanceof Error ? error.message : "Image search failed.", "error");
      } finally {
        setSearching(false);
      }
    },
    [onNotify],
  );

  const loadLibrary = useCallback(async () => {
    try {
      const res = await fetch("/api/library");
      const data = await res.json();
      setLibrary(data.results ?? []);
    } catch {
      onNotify("Could not load the image library.", "error");
    } finally {
      setLibraryLoaded(true);
    }
  }, [onNotify]);

  useEffect(() => {
    if (tab === "library" && !libraryLoaded) void loadLibrary();
  }, [tab, libraryLoaded, loadLibrary]);

  const saveToLibrary = async (url: string) => {
    const keywords = keywordDraft.trim();
    if (!keywords) {
      onNotify("Add at least one keyword so the image can be found again.", "error");
      return;
    }
    try {
      const res = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, keywords: keywords.split(","), alt: keywords }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save image.");
      onNotify("Saved to library.", "success");
      setSavingUrl(null);
      setKeywordDraft("");
      setLibraryLoaded(false);
      if (tab === "library") void loadLibrary();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Failed to save image.", "error");
    }
  };

  const deleteFromLibrary = async (libraryId: string) => {
    try {
      const res = await fetch(`/api/library/${libraryId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to remove image.");
      setLibrary((prev) => prev.filter((c) => c.libraryId !== libraryId));
      onNotify("Removed from library.", "success");
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Failed to remove image.", "error");
    }
  };

  const pool = tab === "article" ? articleImages : tab === "search" ? searchResults : library;
  const shown = pool.filter((c) => !brokenUrls.has(c.url));

  const grid = (
    <div className="grid grid-cols-2 gap-2">
      {shown.map((candidate) => {
        const isSelected = candidate.url === selectedUrl;
        return (
          <div key={candidate.url} className="relative group">
            <button
              type="button"
              onClick={() => onSelect(candidate.url)}
              title={candidate.alt || candidate.url}
              className={`block w-full overflow-hidden rounded-lg border transition-all ${
                isSelected
                  ? "border-blue-500 ring-2 ring-blue-500"
                  : "border-zinc-200 dark:border-zinc-700 hover:ring-2 hover:ring-blue-400"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={loadableUrl(candidate.url)}
                alt={candidate.alt || "Image option"}
                loading="lazy"
                onError={() =>
                  setBrokenUrls((prev) => new Set(prev).add(candidate.url))
                }
                // White, not themed: transparent logos would vanish on dark, and
                // the newsletter background is white anyway.
                className="w-full h-24 object-contain bg-white"
              />
            </button>

            {candidate.width ? (
              <span className="absolute bottom-1 left-1 text-[10px] px-1 rounded bg-black/60 text-white pointer-events-none">
                {candidate.width}
                {candidate.height ? `×${candidate.height}` : "w"}
              </span>
            ) : null}

            {candidate.libraryId ? (
              <button
                type="button"
                onClick={() => deleteFromLibrary(candidate.libraryId!)}
                title="Remove from library"
                className="absolute top-1 right-1 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600"
              >
                <Trash2 size={12} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSavingUrl(candidate.url);
                  setKeywordDraft([...queries].slice(0, 3).join(", "));
                }}
                title="Save to library for reuse"
                className="absolute top-1 right-1 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity hover:bg-blue-600"
              >
                <BookmarkPlus size={12} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex-1 text-xs py-1.5 rounded-md font-medium transition-colors ${
              tab === t.id
                ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            {t.label}
            {t.id === "article" && articleImages.length ? ` (${articleImages.length})` : ""}
          </button>
        ))}
      </div>

      {tab === "search" && (
        <div className="flex flex-col gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(query);
            }}
            className="flex gap-1"
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search the web for images…"
              className="flex-1 px-3 py-1.5 text-sm rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800"
            />
            <button
              type="submit"
              disabled={searching}
              className="px-3 py-1.5 rounded-md bg-blue-600 text-white disabled:opacity-50"
            >
              {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
            </button>
          </form>
          {queries.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {queries.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setQuery(q);
                    void runSearch(q);
                  }}
                  className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:border-blue-400 text-zinc-700 dark:text-zinc-300"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {savingUrl && (
        <div className="p-2 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 flex flex-col gap-2">
          <label className="text-[11px] font-medium text-blue-900 dark:text-blue-200">
            Keywords for reuse (comma separated)
          </label>
          <input
            value={keywordDraft}
            onChange={(e) => setKeywordDraft(e.target.value)}
            placeholder="nvidia, logo"
            autoFocus
            className="px-2 py-1 text-sm rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setSavingUrl(null);
                setKeywordDraft("");
              }}
              className="flex-1 text-xs py-1 rounded bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void saveToLibrary(savingUrl)}
              className="flex-1 text-xs py-1 rounded bg-blue-600 text-white hover:bg-blue-700"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {shown.length > 0 ? (
        grid
      ) : (
        <p className="text-xs text-zinc-500 text-center py-6">
          {tab === "article"
            ? "No images were found on the article page."
            : tab === "search"
              ? searching
                ? "Searching…"
                : "Search for images by keyword."
              : libraryLoaded
                ? "The library is empty. Hover an image and use the bookmark icon to save it."
                : "Loading…"}
        </p>
      )}
    </div>
  );
}

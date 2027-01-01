"use client";

import { useEffect, useRef, useState } from "react";
import { BookmarkPlus, Check, Loader2, Search, Sparkles, Trash2 } from "lucide-react";
import type { ImageCandidate } from "@/types";
import { loadableUrl } from "./ImageCropper";
import styles from "./editor.module.css";

const TABS = {
  article: "Story",
  search: "Web",
  library: "Library",
  generate: "Generate",
};
type Tab = keyof typeof TABS;
type Action = Exclude<Tab, "article"> | "save" | "delete";

interface ImagePickerProps {
  articleImages: ImageCandidate[];
  queries: string[];
  selectedUrl?: string;
  headline: string;
  idea: string;
  onSelect: (url: string, generated?: ImageCandidate) => void;
  onBusy: (busy: boolean) => void;
  onDelete: (libraryId: string) => void;
}

export function ImagePicker({
  articleImages, queries, selectedUrl, headline, idea, onSelect, onBusy, onDelete,
}: ImagePickerProps) {
  const [tab, setTab] = useState<Tab>(articleImages.length ? "article" : "generate");
  const [query, setQuery] = useState(queries[0] ?? "");
  const [results, setResults] = useState<ImageCandidate[]>([]);
  const [library, setLibrary] = useState<ImageCandidate[]>([]);
  const [savingUrl, setSavingUrl] = useState("");
  const [keywords, setKeywords] = useState("");
  const [customPrompt, setCustomPrompt] = useState<string>();
  const [pending, setPending] = useState<Action>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const request = useRef<AbortController | null>(null);
  const locked = pending === "generate" || pending === "save" || pending === "delete";

  // Preserve user edits when they switch tabs, or continue writing during generation.
  const prompt = customPrompt ?? [
    headline.trim() && `Editorial illustration for “${headline.trim()}”.`,
    idea.trim(),
  ].filter(Boolean).join(" ").slice(0, 2000);

  useEffect(() => () => request.current?.abort(), []);

  function stop() {
    request.current?.abort();
    request.current = null;
    setPending(undefined);
    onBusy(false);
  }

  // Starting another search, changing tabs or closing discards late results.
  async function run(action: Action, url: string, options: RequestInit = {}) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(action);
    onBusy(action === "generate" || action === "save" || action === "delete");
    setError("");
    setNotice("");
    const timeout = AbortSignal.timeout(action === "generate" ? 300000 : 30000);

    try {
      const res = await fetch(url, {
        ...options,
        signal: AbortSignal.any([controller.signal, timeout]),
      });
      const data = await res.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!res.ok || !data) throw new Error(data?.error || "No response from the image service. Try again.");

      if (action === "generate") {
        if (!data.image?.url) throw new Error("No image was returned. Try another prompt.");
        onSelect(data.image.url, data.image);
        setNotice("Saved the generated image to your library.");
      } else if (action === "save") {
        setSavingUrl("");
        setNotice("Saved in the image library.");
      } else if (action === "delete") {
        const id = url.split("/").pop()!;
        setLibrary((prev) => prev.filter((item) => item.libraryId !== id));
        onDelete(id);
        setNotice("Removed from the library.");
      } else {
        if (!Array.isArray(data.results)) throw new Error("Could not read the image list. Try again.");
        if (action === "search") {
          setResults(data.results);
          if (!data.results.length) setNotice("No matching images. Try different keywords.");
        } else {
          setLibrary(data.results);
          if (!data.results.length) setNotice("Your library is empty. Bookmark or generate an image to save it here.");
        }
      }
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(timeout.aborted
        ? "The request timed out. Try again or choose another image source."
        : reason instanceof TypeError ? "Cannot reach the image service. Check the connection and try again."
        : reason instanceof Error ? reason.message : "Could not load images. Please retry.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(undefined);
        onBusy(false);
      }
    }
  }

  function switchTab(next: Tab) {
    stop();
    setTab(next);
    setError("");
    setNotice("");
    setSavingUrl("");
    if (next === "library") void run("library", "/api/library");
  }

  function search(term: string) {
    if (!term.trim()) return;
    setQuery(term);
    setResults([]);
    setSavingUrl("");
    void run("search", "/api/images/search?q=" + encodeURIComponent(term.trim()));
  }

  const pool = tab === "article" ? articleImages : tab === "search" ? results : tab === "library" ? library : [];
  const shown = pool.filter((c) => !broken.has(c.url));
  const idle = !pending && !notice && !error;

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Image source" className="flex p-1 gap-0.5 rounded-lg bg-[#eeefe9]">
        {(Object.keys(TABS) as Tab[]).map((id) => (
          <button
            key={id}
            type="button"
            disabled={locked}
            aria-pressed={tab === id}
            onClick={() => switchTab(id)}
            className={`grow flex items-center justify-center gap-1 px-1 py-2 text-xs font-medium rounded-md transition-colors ${
              tab === id ? "bg-white text-[var(--green)] shadow-sm" : "text-[var(--quiet)] hover:text-[var(--ink)]"
            }`}
          >
            {id === "generate" && <Sparkles size={13} />}
            {TABS[id]}
            {id === "article" && articleImages.length > 0 && ` (${articleImages.length})`}
          </button>
        ))}
      </div>

      {tab === "generate" && (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!prompt.trim() || pending) return;
          void run("generate", "/api/images/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt: prompt.trim() }),
          });
        }}>
          <div className="flex items-center justify-between">
            <label htmlFor="image-prompt">Image prompt</label>
            {customPrompt !== undefined && (
              <button type="button" className={styles.link} disabled={locked} onClick={() => setCustomPrompt(undefined)}>
                Reset to story
              </button>
            )}
          </div>
          <textarea
            id="image-prompt"
            rows={4}
            maxLength={2000}
            value={prompt}
            disabled={locked}
            onChange={(event) => setCustomPrompt(event.target.value)}
            placeholder="Describe the subject, setting and style of your image."
          />
          <div className="mt-3 flex gap-2 justify-between items-center flex-wrap">
            <span className={styles.hint} role="status">{pending === "generate" ? "Generating with ChatGPT…" : "ChatGPT via Codex"}</span>
            {pending === "generate" ? (
              <button type="button" className={styles.button} onClick={stop}>
                <Loader2 className="animate-spin" size={14} /> Stop
              </button>
            ) : (
              <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={!prompt.trim()}>
                <Sparkles size={14} /> Generate image
              </button>
            )}
          </div>
        </form>
      )}

      {tab === "search" && (
        <>
          <form onSubmit={(event) => { event.preventDefault(); search(query); }} className="flex gap-2">
            <input
              aria-label="Search the web for images"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search for images…"
              disabled={locked}
            />
            <button type="submit" aria-label="Search images" disabled={!query.trim() || locked} className={`${styles.button} ${styles.primary}`}>
              {pending === "search" ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            </button>
          </form>
          {!!queries.length && (
            <div className="flex gap-1 flex-wrap">
              {[...new Set(queries)].map((q) => (
                <button key={q} type="button" disabled={locked} onClick={() => search(q)}
                  className="text-xs px-2 py-1 bg-[var(--sage)] rounded-md text-[var(--green)] hover:underline">
                  {q}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {savingUrl && (
        <form
          className="flex flex-col gap-1 rounded-lg bg-[var(--sage)] p-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || !keywords.trim()) return;
            void run("save", "/api/library", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ url: savingUrl, keywords: keywords.split(","), alt: keywords }),
            });
          }}
        >
          <label htmlFor="library-keywords">Keywords, separated by commas</label>
          <input id="library-keywords" value={keywords} onChange={(event) => setKeywords(event.target.value)}
            placeholder="NVIDIA, logo" autoFocus required disabled={locked} />
          <div className="flex gap-2 mt-1 justify-end">
            <button type="button" onClick={() => setSavingUrl("")} disabled={locked} className={styles.link}>Cancel</button>
            <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={locked || !keywords.trim()}>
              {pending === "save" ? "Saving…" : "Save to library"}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div role="alert" className="text-sm break-words bg-red-50 text-red-800 rounded-md p-3">
          {error}
          {tab === "library" && <button type="button" className={styles.link} onClick={() => switchTab("library")}>Retry</button>}
        </div>
      )}
      {notice && <p role="status" className="text-sm text-[var(--green)]">{notice}</p>}
      {pending === "library" && <p role="status" className={styles.hint}>Loading library…</p>}
      {idle && tab === "article" && !pool.length && (
        <p className={styles.hint}>No images found in this story. Search the web, upload a file or generate an illustration.</p>
      )}

      {pool.length > shown.length && (
        <div className={styles.hint}>
          Some images could not load.
          <button type="button" className={styles.link} onClick={() => setBroken(new Set())}>Retry</button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {shown.map((candidate, i) => {
          const selected = candidate.url === selectedUrl;
          const name = candidate.alt || `Image ${i + 1}`;
          const { libraryId } = candidate;
          return (
            <div key={candidate.url} className="relative">
              <button type="button" className={`block w-full overflow-hidden rounded-lg border bg-white ${
                selected ? "border-[var(--green)] ring-2 ring-[var(--green)]" : "border-[var(--line)] hover:border-[var(--green)]"
              }`} title={name} onClick={() => onSelect(candidate.url)} aria-pressed={selected} disabled={locked}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={loadableUrl(candidate.url)}
                  alt={name}
                  loading="lazy"
                  onError={() => setBroken((prev) => new Set(prev).add(candidate.url))}
                  className="w-full h-24 object-contain"
                />
                {selected && <Check size={18} className="absolute top-1 left-1 p-0.5 rounded bg-[var(--green)] text-white" />}
                {candidate.width && (
                  <span className="absolute bottom-1 left-1 text-[10px] px-1 rounded bg-black/60 text-white">
                    {candidate.width}{candidate.height ? `×${candidate.height}` : "w"}
                  </span>
                )}
              </button>
              {!libraryId && (
                <button type="button" disabled={locked}
                  onClick={() => { setSavingUrl(candidate.url); setKeywords(queries.slice(0, 3).join(", ")); setNotice(""); setError(""); }}
                  title="Save to library" aria-label={`Save ${name} to library`}
                  className="absolute top-1 right-1 p-2 rounded bg-black/60 text-white hover:bg-[var(--green)]">
                  <BookmarkPlus size={14} />
                </button>
              )}
              {libraryId && tab === "library" && !selected && (
                <button type="button" disabled={locked}
                  onClick={() => {
                    if (window.confirm("Delete this image from the library? Other stories using it will lose the image.")) {
                      void run("delete", `/api/library/${libraryId}`, { method: "DELETE" });
                    }
                  }}
                  title="Remove from library" aria-label={`Remove ${name} from library`}
                  className="absolute top-1 right-1 p-2 rounded bg-black/60 text-white hover:bg-red-700">
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { Crop, Image as ImageIcon, Link2, Loader2, Upload, X } from "lucide-react";
import { normalizeSources, MAX_SOURCES } from "@/lib/sources";
import type { Article, ImageCandidate } from "@/types";
import { useScrollLock } from "@/hooks/useScrollLock";
import { ArticleFields } from "./ArticleFields";
import { ImageCropper, loadableUrl } from "./ImageCropper";
import { ImagePicker } from "./ImagePicker";
import styles from "./editor.module.css";

interface ArticleEditorProps {
  article?: Article;
  initialSources?: string[];
  initialText?: string;
  onSave: (article: Article) => Promise<void>;
  onCancel: () => void;
  onNotify: (message: string, kind: "success" | "error") => void;
}

/** Store crops and uploads only on submit. The draft just needs the short local URL. */
async function offloadDataUrl(dataUrl: string): Promise<string> {
  const res = await fetch("/api/library", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: dataUrl, internal: true, keywords: [] }),
    signal: AbortSignal.timeout(30000),
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || !result?.url) throw new Error(result?.error || "Could not store the image. Try again.");
  return result.url;
}

export function ArticleEditor({ article, initialSources, initialText, onSave, onCancel }: ArticleEditorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [story, setStory] = useState<Article>(() => article ?? {
    id: crypto.randomUUID(),
    headline: "",
    summary: initialText ?? "",
    sourceUrls: initialSources ?? [],
    imageSuggestion: "",
    createdAt: new Date().toISOString(),
  });
  const [cropping, setCropping] = useState(false);
  const [preview, setPreview] = useState<"loading" | "ready" | "failed">(article?.imageUrl ? "loading" : "ready");
  const [showLink, setShowLink] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const busy = saving || reading || imageBusy;
  const [error, setError] = useState("");
  useScrollLock();

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    modal.querySelector<HTMLTextAreaElement>("#story-headline")?.focus({ preventScroll: true });
    return () => modal.close();
  }, []);

  const patch = (changes: Partial<Article>) => {
    setError("");
    setStory((prev) => ({ ...prev, ...changes }));
  };

  const selectImage = (imageUrl: string, generated?: ImageCandidate) => {
    setShowLink(false);
    setCropping(false);
    if (imageUrl !== story.imageUrl || preview === "failed") {
      setPreview(imageUrl ? "loading" : "ready");
    }
    patch(generated
      ? { imageUrl, availableImages: [generated, ...(story.availableImages ?? []).filter((c) => c.url !== imageUrl)] }
      : { imageUrl });
  };

  const readImage = (file: File) => {
    if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type) || file.size > 12 * 1024 * 1024) {
      setError("Choose a JPEG, PNG, WebP or AVIF file up to 12 MB.");
      return;
    }
    const reader = new FileReader();
    setReading(true);
    reader.onload = () => selectImage(String(reader.result));
    reader.onerror = () => setError("Could not read the file. Try another image.");
    reader.onloadend = () => setReading(false);
    reader.readAsDataURL(file);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || cropping || preview !== "ready") return;
    setSaving(true);
    setError("");
    try {
      const headline = story.headline.trim();
      const summary = story.summary.trim();
      if (!headline || !summary) throw new Error("Enter a headline and a summary.");
      const sourceUrls = normalizeSources(story.sourceUrls ?? (story.sourceUrl ? [story.sourceUrl] : []));
      if (sourceUrls.length > MAX_SOURCES) throw new Error(`Use at most ${MAX_SOURCES} sources per story.`);
      let imageUrl = story.imageUrl || undefined;
      if (imageUrl?.startsWith("data:")) {
        imageUrl = await offloadDataUrl(imageUrl);
        patch({ imageUrl });
      }
      await onSave({ ...story, headline, summary, imageUrl, sourceUrls, sourceUrl: sourceUrls[0] });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your story. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="editor-title"
      className={styles.dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onCancel();
      }}
    >
      <header className="shrink-0 flex items-center justify-between border-b border-[var(--line)] px-5 sm:px-7 py-4">
        <h2 id="editor-title" className="text-[26px] font-[Georgia,serif]">
          {article ? "Edit story" : "New story"}
        </h2>
        <button type="button" className={styles.link} onClick={onCancel} disabled={saving} aria-label="Close editor">
          <X size={20} />
        </button>
      </header>

      <div className="min-h-0 overflow-y-auto overscroll-contain md:grid md:grid-cols-[1.08fr_1fr] md:overflow-hidden">
        <form id="article-form" onSubmit={save} className="min-w-0 p-5 sm:p-7 md:overflow-y-auto">
          <fieldset disabled={saving} className="min-w-0">
            <ArticleFields value={story} onChange={patch} />
          </fieldset>
        </form>

        <section aria-label="Story image" className="min-w-0 bg-[#fafaf7] p-5 sm:p-7 border-t md:border-t-0 md:border-l border-[var(--line)] md:overflow-y-auto">
          <fieldset disabled={busy || cropping} className="min-w-0">
            <div className="flex items-center justify-between gap-1 mb-2 flex-wrap">
              <h3 className="text-sm font-semibold">Story image</h3>
              <div className="flex gap-1">
                <button type="button" className={styles.link} onClick={() => upload.current?.click()}>
                  <Upload size={14} /> Upload
                </button>
                <input
                  ref={upload}
                  type="file"
                  hidden
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  aria-label="Upload an image"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) readImage(file);
                    e.target.value = "";
                  }}
                />
                <button type="button" className={styles.link} aria-expanded={showLink} onClick={() => setShowLink(!showLink)}>
                  <Link2 size={14} /> Image URL
                </button>
              </div>
            </div>
            {showLink && (
              <form className="flex gap-2 mb-3" onSubmit={(event) => {
                event.preventDefault();
                const link = String(new FormData(event.currentTarget).get("url")).trim();
                const url = URL.canParse(link) ? new URL(link) : null;
                if (!url || !/^https?:\/\//i.test(link) || url.username || url.password) {
                  setError("Use a public image URL starting with https:// or http://.");
                  return;
                }
                selectImage(url.href);
              }}>
                <input type="url" name="url" aria-label="Image URL" required autoFocus
                  placeholder="https://example.com/image.jpg"
                  defaultValue={story.imageUrl?.startsWith("http") ? story.imageUrl : ""}
                />
                <button type="submit" className={styles.button}>Use image</button>
              </form>
            )}
          </fieldset>

          {cropping && story.imageUrl ? (
            <ImageCropper
              imageUrl={story.imageUrl}
              onApply={selectImage}
              onCancel={() => { setCropping(false); setError(""); }}
              onError={setError}
            />
          ) : story.imageUrl ? (
            <>
              {preview === "failed" ? (
                <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
                  This image could not load. Replace or remove it to save your story.
                  <button type="button" className={styles.link} onClick={() => setPreview("loading")}>Retry</button>
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={story.imageUrl}
                  src={loadableUrl(story.imageUrl)}
                  alt="Selected story image"
                  onLoad={() => setPreview("ready")}
                  onError={() => setPreview("failed")}
                  className="w-full max-h-52 object-contain bg-white rounded-lg border border-[var(--line)]"
                />
              )}
              <div className="flex items-center justify-end gap-2 mt-1">
                {preview === "loading" && <span className={styles.hint} role="status">Loading image…</span>}
                <button type="button" disabled={busy || preview !== "ready"} className={styles.link} onClick={() => setCropping(true)}>
                  <Crop size={14} /> Crop
                </button>
                <button type="button" disabled={busy} className={styles.link} onClick={() => selectImage("")}>
                  <X size={14} /> Remove
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-center gap-2 py-7 bg-white border border-dashed border-[var(--line)] rounded-lg text-sm text-[#62726a]">
              <ImageIcon size={18} /> No image selected
            </div>
          )}

          <fieldset className="mt-4 min-w-0" hidden={cropping} disabled={saving || reading}>
            <ImagePicker
              articleImages={story.availableImages ?? []}
              queries={story.imageQueries ?? []}
              selectedUrl={story.imageUrl}
              headline={story.headline}
              idea={story.imageSuggestion}
              onSelect={selectImage}
              onBusy={setImageBusy}
              onDelete={(id) => patch({ availableImages: story.availableImages?.filter((item) => item.libraryId !== id) })}
            />
          </fieldset>
        </section>
      </div>

      <footer className="flex flex-col sm:flex-row sm:items-center gap-2 px-5 sm:px-7 py-4 shrink-0 border-t border-[var(--line)]">
        {error && <p role="alert" className="text-sm text-red-800 break-words min-w-0 max-h-20 overflow-y-auto">{error}</p>}
        <div className="flex ml-auto gap-2">
          <button type="button" onClick={onCancel} disabled={saving} className={styles.button}>Cancel</button>
          <button type="submit" form="article-form" disabled={busy || cropping || preview !== "ready"}
            className={`${styles.button} ${styles.primary}`}>
            {saving && <Loader2 className="animate-spin" size={16} />}
            {saving ? "Saving…" : "Save story"}
          </button>
        </div>
      </footer>
    </dialog>
  );
}

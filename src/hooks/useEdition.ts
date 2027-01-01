"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { articleSources } from "@/lib/sources";
import type { Article, Edition, ImageCandidate } from "@/types";

const legacyKey = "newsletter_articles";
const importKey = "newsletter_imported_v1";

function legacyArticles(): Article[] {
  const saved = localStorage.getItem(legacyKey);
  if (!saved || localStorage.getItem(importKey)) return [];
  return JSON.parse(saved).map((article: Article) => {
    const sourceUrls = articleSources(article);
    return {
      ...article, id: article.id || crypto.randomUUID(),
      sourceUrls, sourceUrl: sourceUrls[0],
      availableImages: article.availableImages?.map((img: string | ImageCandidate) =>
        typeof img === "string" ? { url: img, origin: "article" } : img),
    };
  });
}

async function put(input: Edition) {
  const res = await fetch("/api/edition", {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input), signal: AbortSignal.timeout(20000),
  });
  const result = await res.json();
  if (!res.ok) throw Object.assign(new Error(result.error || "Save failed."), { status: res.status });
  return result as Edition;
}

export function useEdition(paused: boolean) {
  const [edition, setEdition] = useState<Edition>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const [legacy, setLegacy] = useState<Article[]>([]);
  const current = useRef<Edition | undefined>(undefined);
  const writing = useRef(false);
  const refreshing = useRef(false);

  const accept = useCallback((next: Edition) => {
    current.current = next;
    setEdition(next);
    setFailure("");
  }, []);

  const refresh = useCallback(async () => {
    if (writing.current || refreshing.current) return;
    refreshing.current = true;
    const before = current.current;
    try {
      const res = await fetch("/api/edition" + (before ? "?since=" + before.revision : ""),
        { cache: "no-store", signal: AbortSignal.timeout(12000) });
      if (res.status === 204) { setFailure(""); return; }
      if (!res.ok) throw new Error();
      const next: Edition = await res.json();
      if (before !== current.current || writing.current) return;
      if (!before) {
        try {
          const saved = legacyArticles();
          if (saved.length && next.revision === 0) {
            accept(await put({ revision: 0, articles: saved }));
            localStorage.setItem(importKey, "true");
            return;
          }
          if (saved.length) setLegacy(saved.filter(a => !next.articles.some(b => a.id === b.id)));
        } catch {
          setFailure("Could not import the previous browser draft. Its original copy is still in this browser.");
          current.current = next;
          setEdition(next);
          return;
        }
      }
      accept(next);
    } catch {
      setFailure("Cannot sync the edition. Check the local app and data/edition.json, then retry.");
    } finally { refreshing.current = false; }
  }, [accept]);

  useEffect(() => {
    if (paused) return;
    const sync = () => { if (!document.hidden) void refresh(); };
    sync();
    const interval = setInterval(sync, 5000);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [paused, refresh]);

  const save = async (change: (stories: Article[]) => Article[], expected?: Edition) => {
    if (writing.current) throw new Error("Another story is saving. Please retry in a moment.");
    const before = current.current;
    if (!before) throw new Error("Wait for the edition to load before saving.");
    if (expected && expected !== before) throw new Error("The edition changed. Review it and try again.");
    writing.current = true;
    setSaving(true);
    try {
      const next = await put({ revision: before.revision, articles: change(before.articles) });
      accept(next);
    } catch (error) {
      writing.current = false;
      if ((error as {status?: number}).status === 409) {
        await refresh();
        throw new Error("Another tool changed the edition. Review the latest version before saving again.");
      }
      if (error instanceof TypeError || error instanceof DOMException) {
        throw new Error("Could not confirm the save. Check the local connection and retry.");
      }
      throw error;
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  const finishLegacy = () => {
    setLegacy([]);
    localStorage.setItem(importKey, "true");
  };
  return { edition, saving, failure, refresh, save, legacy, finishLegacy };
}

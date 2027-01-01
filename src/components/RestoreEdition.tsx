"use client";
import { useEffect, useState } from "react";
import { History } from "lucide-react";
import type { Article } from "@/types";

export function RestoreEdition({ disabled, onRestore }: { disabled: boolean; onRestore: (stories: Article[]) => Promise<void> }) {
  const [keys, setKeys] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    fetch("/api/edition/recovery").then(res => res.json()).then(data => setKeys(data.keys ?? [])).catch(() => {});
  }, []);

  if (!keys.length) return null;
  return <form className="mt-5" onSubmit={async e => {
    e.preventDefault();
    const key = new FormData(e.currentTarget).get("key");
    setLoading(true);
    setError("");
    try {
      const result = await fetch("/api/edition/recovery?key=" + encodeURIComponent(String(key)));
      const data = await result.json();
      if (!result.ok) throw new Error(data.error);
      await onRestore(data.articles);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load this edition."); }
    finally { setLoading(false); }
  }}>
    <div className="flex items-center justify-center flex-wrap gap-2">
      <select className="text-sm rounded-lg border border-[var(--line)] py-2 px-2" aria-label="Previous edition" name="key">
        {keys.map(key => <option key={key} value={key}>{key === "cleared" ? "Last cleared edition" : key}</option>)}
      </select>
      <button className="btn secondary" type="submit" disabled={disabled || loading}><History/>Restore a copy</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </form>;
}

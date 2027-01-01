"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, CloudOff, Copy, Eye, List, Loader2, Mail, RefreshCw, Settings, Trash2 } from "lucide-react";
import { ArticleCard } from "@/components/ArticleCard";
import { RestoreEdition } from "@/components/RestoreEdition";
import { Composer } from "@/components/Composer";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SettingsPanel } from "@/components/SettingsPanel";
import { Toast, type ToastKind } from "@/components/Toast";
import { ArticleEditor } from "@/components/editor/ArticleEditor";
import { useEdition } from "@/hooks/useEdition";
import { DEFAULT_CONFIG } from "@/lib/configDefaults";
import { prepareArticlesForEmail } from "@/lib/email/prepare";
import { renderNewsletterHtml, renderNewsletterText } from "@/lib/email/render";
import { articleSources } from "@/lib/sources";
import type { Article, NewsletterConfig, ProviderStatus } from "@/types";

interface Edit {
  article?: Article;
  sources?: string[];
  text?: string;
}

export default function Home() {
  const [config, setConfig] = useState<NewsletterConfig>(DEFAULT_CONFIG);
  const [status, setStatus] = useState<ProviderStatus>();
  const [busy, setBusy] = useState("");
  const [generating, setGenerating] = useState(false);
  const [preview, setPreview] = useState("");
  const [edit, setEdit] = useState<Edit>();
  const [settings, setSettings] = useState(false);
  const [removing, setRemoving] = useState<Article | "all">();
  const [toast, setToast] = useState<{ message: string; kind: ToastKind }>();
  const { edition, save, saving, failure, refresh, legacy, finishLegacy } = useEdition(!!(edit || removing || busy || preview));
  const articles = edition?.articles ?? [];
  const count = articles.length;

  const notify = useCallback((message: string, kind: ToastKind = "info") => setToast({ message, kind }), []);
  const report = (error: unknown) => notify(error instanceof Error ? error.message : "Please try again.", "error");
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), toast.kind === "error" ? 10000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    fetch("/api/status", options).then(res => res.ok && res.json()).then(data => data && setStatus(data)).catch(() => {});
    fetch("/api/config", options)
      .then(res => { if (!res.ok) throw new Error(); return res.json(); })
      .then(setConfig)
      .catch(() => { if (!controller.signal.aborted) notify("Settings unavailable. Check your connection before generating.", "error"); });
    return () => controller.abort();
  }, [notify, settings]);

  const add = async (story: Article) => {
    await save(list => list.some(a => a.id === story.id) ? list : [...list, story]);
    setPreview("");
    requestAnimationFrame(() => document.getElementById("stories")?.lastElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  const saveEditor = async (story: Article) => {
    if (edit?.article) {
      await save(list => {
        if (!list.some(a => a.id === story.id)) throw new Error("This story has been removed in another window.");
        return list.map(a => a.id === story.id ? story : a);
      });
    } else await add(story);
    setEdit(undefined);
    notify("Story saved.", "success");
  };
  const move = (from: number, to: number) => {
    void save(list => {
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    }, edition).catch(report);
  };

  const exportEdition = async (destination: "preview" | "clipboard" | "outlook") => {
    setBusy("Preparing images…");
    try {
      const prepared = await prepareArticlesForEmail(articles, config.emailWidth);
      const html = renderNewsletterHtml(prepared, { width: config.emailWidth });
      if (destination === "preview") { setPreview(html); return; }
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([renderNewsletterText(prepared)], { type: "text/plain" }),
      })]);
      if (destination === "clipboard") { notify("Newsletter copied.", "success"); return; }
      setBusy("Generating subject…");
      const res = await fetch("/api/outlook/draft", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          articles: articles.map(({ id, headline, summary }) => ({ id, headline, summary })),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, html,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || "Could not confirm the Outlook draft. A copy is on the clipboard.");
      if (data.cadenceSaved === false) notify("Outlook opened, but its draft date could not be saved.", "error");
      else notify("Draft opened in Outlook. Review it before sending.", "success");
    } catch (error) { report(error); }
    finally { setBusy(""); }
  };

  const disabled = !edition || saving || !!busy || generating;
  const images = articles.filter(a => a.imageUrl).length;
  const links = new Set(articles.flatMap(articleSources)).size;
  return <>
    <header className="top">
      <div className="wrap">
        <div className="brand"><span/>AI News</div>
        <div className="sync-status" role="status">
          {failure ? <><CloudOff/>Sync paused</> : !edition || saving ? <><Loader2 className="animate-spin"/>{saving ? "Saving…" : "Loading…"}</> : <><Check/>Saved locally</>}
        </div>
        <div className="toolbar">
          <button className="btn secondary" disabled={disabled || !count} onClick={() => void exportEdition("clipboard")} aria-label="Copy newsletter"><Copy/><span className="optional">Copy</span></button>
          <button className="btn primary" disabled={disabled || !count} onClick={() => void exportEdition("outlook")}>
            {busy ? <Loader2 className="animate-spin"/> : <Mail/>}
            <span className="optional">{busy || "Open in Outlook"}</span><span className="mobile-only">Outlook</span>
          </button>
          <button title="Settings" aria-label="Settings" className="icon-btn" onClick={() => setSettings(true)}><Settings size={19}/></button>
        </div>
      </div>
    </header>

    <main className="wrap workspace">
      {failure && <div role="alert" className="notice problem wide">{failure}
        <button className="textlink" onClick={() => void refresh()}>Retry <RefreshCw size={14}/></button></div>}
      {legacy.length > 0 && <div className="notice wide">
        Found {legacy.length} earlier stories in this browser.
        <button className="textlink" disabled={disabled} onClick={() => void save(a => [...a, ...legacy]).then(finishLegacy).catch(report)}>Import stories</button>
        <button className="textlink" onClick={finishLegacy}>Keep separate</button>
      </div>}
      <aside>
        <Composer config={config} status={status} disabled={!edition || saving || !!busy}
          onManual={(sources, text) => setEdit({ sources, text })} onAdd={add}
          onSettings={() => setSettings(true)} onBusy={setGenerating}/>
      </aside>

      <section className="edition" aria-label="Current edition">
        <div className="edition-heading">
          <div>
            <h1>Current edition</h1>
            <p>{count} {count === 1 ? "story" : "stories"}<i/> {links} {links === 1 ? "source" : "sources"}<i/> {images} {images === 1 ? "image" : "images"}</p>
          </div>
          <div className="flex items-center gap-2">
            {preview ? <button className="btn secondary" onClick={() => setPreview("")}><List/>Edit stories</button> :
              <button className="btn secondary" disabled={disabled || !count} onClick={() => void exportEdition("preview")}><Eye/>Preview</button>}
            {!preview && !!count && <button className="icon-btn delete" disabled={disabled} title="Clear edition" aria-label="Clear edition" onClick={() => setRemoving("all")}><Trash2/></button>}
          </div>
        </div>

        {!edition ? <div className="panel blank">{failure ? "Edition unavailable" : "Opening edition…"}</div>
          : preview ? <iframe className="panel preview" sandbox="" srcDoc={preview} title="Newsletter preview"/>
          : !count ? <div className="panel empty">
              <div role="img" aria-label="Folded newspaper with a teal wave illustration"/>
              <h2>Start your next edition</h2>
              <p>Add a link, paste article text or write a story. Your stories will appear here in email order.</p>
              <RestoreEdition disabled={disabled} onRestore={stories => save(list => {
                if (list.length) throw new Error("An edition is already open.");
                return stories;
              }, edition)}/>
            </div>
          : <div id="stories">{articles.map((article, i) =>
            <ArticleCard key={article.id} article={article} index={i} disabled={disabled}
              onEdit={() => setEdit({ article })} onDelete={() => setRemoving(article)}
              onMoveUp={i ? () => move(i, i-1) : undefined}
              onMoveDown={i < count - 1 ? () => move(i, i+1) : undefined}/>)}</div>}
      </section>
    </main>
    {edit && <ArticleEditor article={edit.article} initialSources={edit.sources} initialText={edit.text}
      onSave={saveEditor} onCancel={() => setEdit(undefined)} onNotify={notify}/>}
    {settings && <SettingsPanel config={config} status={status} onSaved={setConfig} onClose={() => setSettings(false)} onNotify={notify}/>}
    {removing && <ConfirmDialog title={removing === "all" ? "Clear this edition?" : "Delete this story?"}
      message={removing === "all" ? `This will remove all ${count} stories from the shared edition. You can restore a copy until the next clear.` : removing.headline}
      confirmLabel={removing === "all" ? "Clear edition" : "Delete story"}
      onConfirm={() => {
        void save(list => removing === "all" ? [] : list.filter(a => a.id !== removing.id), edition).catch(report);
        setRemoving(undefined);
      }} onCancel={() => setRemoving(undefined)}/>}
    {toast && <Toast message={toast.message} kind={toast.kind} onDismiss={() => setToast(undefined)}/>}
  </>;
}

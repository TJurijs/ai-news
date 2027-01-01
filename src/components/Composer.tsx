"use client";
import { useRef, useState } from "react";
import { AlertCircle, ArrowRight, Check, ChevronDown, FileText, Link2, Loader2, PenLine, Sparkles, X } from "lucide-react";
import { normalizeSources, sourceLabel } from "@/lib/sources";
import type { Article, NewsletterConfig, ProviderStatus } from "@/types";

interface Problem {
  error: string;
  failures?: { url: string; error: string }[];
  readableCount?: number;
}
interface Props {
  config: NewsletterConfig;
  status?: ProviderStatus;
  disabled: boolean;
  onAdd: (story: Article) => Promise<void>;
  onManual: (sources: string[], text: string) => void;
  onSettings: () => void;
  onBusy: (busy: boolean) => void;
}

export function Composer({ config, status, disabled, onAdd, onManual, onSettings, onBusy }: Props) {
  const [paste, setPaste] = useState(false);
  const [links, setLinks] = useState("");
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<Problem>();
  const [pending, setPending] = useState<Article>();
  const [success, setSuccess] = useState("");
  const [working, setWorking] = useState(false);
  const [saving, setSaving] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const inputs = links.trim().split(/\s+/).filter(Boolean);
  const ready = !!(paste ? text.trim() : inputs.length);
  const provider = config.provider === "codex" ? "ChatGPT" : "Gemini";
  const unavailable = status?.[config.provider] === false;
  const clear = () => { setProblem(undefined); setSuccess(""); };
  const changeMode = (useText: boolean) => {
    clear();
    setPaste(useText);
    if (useText) requestAnimationFrame(() => bodyRef.current?.focus());
  };

  const generate = async (readableOnly = false) => {
    if (disabled || working || (!ready && !pending)) return;
    const excluded = readableOnly ? problem?.failures?.map(f => f.url) ?? [] : [];
    clear();
    setWorking(true);
    onBusy(true);
    const abort = new AbortController();
    controller.current = abort;
    const timeout = setTimeout(() => abort.abort("timeout"), 185000);
    try {
      let story = pending;
      let skipped = "";
      if (!story) {
        const res = await fetch("/api/generate", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: abort.signal,
          body: JSON.stringify({
            urls: readableOnly ? normalizeSources(inputs).filter(url => !excluded.includes(url)) : inputs,
            text: paste ? text : undefined,
            provider: config.provider, model: config.model,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.headline) {
          setProblem(data?.error ? data : { error: "No story returned. Try again or paste the article text." });
          return;
        }
        const { headline, summary, imageSuggestion, imageQueries, sourceUrls, sourceUrl } = data;
        const availableImages: Article["availableImages"] = data.availableImages ?? [];
        story = {
          id: crypto.randomUUID(), createdAt: new Date().toISOString(),
          headline, summary, imageSuggestion, imageQueries, sourceUrls, sourceUrl, availableImages,
          imageUrl: availableImages?.find(i => i.origin === "article")?.url,
        };
        if (excluded.length) skipped = " Skipped " + excluded.map(sourceLabel).join(", ") + ".";
      }
      clearTimeout(timeout);
      if (abort.signal.aborted) return;
      setPending(story);
      setSaving(true);
      await onAdd(story);
      setPending(undefined);
      setLinks("");
      setText("");
      setSuccess("Story added." + skipped);
    } catch (error) {
      if (abort.signal.aborted && abort.signal.reason !== "timeout") return;
      const message = abort.signal.aborted ? "Request timed out. Retry or paste the article."
        : error instanceof Error && !(error instanceof TypeError) ? error.message
        : "Connection interrupted. Your input is still here. Try again.";
      setProblem({ error: message });
    } finally {
      clearTimeout(timeout);
      controller.current = null;
      setWorking(false);
      setSaving(false);
      onBusy(false);
    }
  };

  return <section className="composer panel" aria-label="Add a story">
    <h2>Add a story</h2>
    <div className="segmented">
      <button aria-pressed={!paste} disabled={working || !!pending} onClick={() => changeMode(false)}><Link2/>Source links</button>
      <button aria-pressed={paste} disabled={working || !!pending} onClick={() => changeMode(true)}><FileText/>Paste text</button>
    </div>
    <form onSubmit={e => { e.preventDefault(); void generate(); }}
      onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void generate(); } }}>
      {paste && <label className="field">Article text
        <textarea value={text} ref={bodyRef} disabled={working || !!pending} rows={7} maxLength={18000}
          placeholder="Paste an article you can read or your own notes…"
          onChange={e => { setText(e.target.value); clear(); }}/>
        <small>{text.length.toLocaleString("en")} / 18,000 characters</small>
      </label>}
      <label className="field">
        <span className="flex items-center justify-between">{paste ? "Citation links (optional)" : "Article URLs"}
          <span className={inputs.length > 5 ? "danger" : "muted"}>{inputs.length} / 5</span>
        </span>
        <textarea value={links} spellCheck={false} rows={paste ? 2 : 5} disabled={working || !!pending}
          placeholder={paste ? "https://…" : "Paste one link per line…"}
          onChange={e => { setLinks(e.target.value); clear(); }}/>
        <small>{paste ? "Only the pasted text is summarized. Links are kept as citations." : "Combine up to five sources into one story."}</small>
      </label>
      {problem && <div role="alert" className="notice problem">
        <AlertCircle size={16}/>
        <div>
          {problem.failures?.length ? problem.failures.map(f =>
            <p key={f.url}><strong>{sourceLabel(f.url)}</strong> {f.error}</p>) : <p>{problem.error}</p>}
          {!paste && !pending && <button type="button" className="textlink" onClick={() => changeMode(true)}>Paste article text <ArrowRight size={14}/></button>}
          {!!problem.readableCount && <button type="button" className="textlink" onClick={() => void generate(true)}>
            Use {problem.readableCount} readable {problem.readableCount === 1 ? "source" : "sources"} only
          </button>}
        </div>
      </div>}
      {success && <div className="notice" role="status"><Check size={16}/>{success}</div>}
      <div className="flex gap-2">
        <button type="submit" className="btn primary grow" disabled={disabled || working || (!pending && !ready)}>
          {working ? <Loader2 className="animate-spin"/> : <Sparkles/>}
          {saving ? "Saving…" : working ? "Generating…" : pending ? "Retry save" : problem ? "Try again" : "Generate story"}
        </button>
        {working && !saving && <button type="button" className="btn secondary" onClick={() => controller.current?.abort()}>Cancel</button>}
        {pending && !working && <button type="button" className="btn secondary" aria-label="Discard generated result" onClick={() => { setPending(undefined); clear(); }}><X/></button>}
      </div>
    </form>
    <button className="btn secondary w-full" disabled={disabled || working || !!pending} onClick={() => {
      try { onManual(normalizeSources(inputs), paste ? text : ""); }
      catch { setProblem({ error: "Fix or remove the invalid link before adding a story." }); }
    }}><PenLine/>Write manually</button>
    <button className="provider" onClick={onSettings}>
      <span className={unavailable ? "indicator offline" : status ? "indicator" : "indicator idle"}/>
      {provider}{unavailable ? " · Setup needed" : config.provider === "codex" ? " via Codex" : " API"}
      <ChevronDown size={15}/>
    </button>
  </section>;
}

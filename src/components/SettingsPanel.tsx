"use client";
import { useState, useEffect, useRef } from "react";
import { Loader2, X } from "lucide-react";
import { useScrollLock } from "@/hooks/useScrollLock";
import { MODELS } from "@/lib/models";
import { parseRecipient } from "@/lib/email/recipients";
import type { NewsletterConfig, ProviderStatus } from "@/types";

interface Props {
  config: NewsletterConfig;
  status?: ProviderStatus;
  onSaved: (config: NewsletterConfig) => void;
  onClose: () => void;
  onNotify: (message: string, kind: "success" | "error") => void;
}

export function SettingsPanel({ config, status, onSaved, onClose, onNotify }: Props) {
  const [to, setTo] = useState(config.to.join(", "));
  const [cc, setCc] = useState(config.cc.join(", "));
  const [values, setValues] = useState(config);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  useScrollLock();
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      if ([to, cc].some(v => v.split(/[,;\n]/).some(s => s.trim() && !parseRecipient(s)))) {
        throw new Error("Check each email address. Separate recipients with commas.");
      }
      const res = await fetch("/api/config", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, to, cc }), signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error("Unable to save settings. Check the local app and try again.");
      onSaved(await res.json());
      onNotify("Settings saved.", "success");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally { setSaving(false); }
  };
  return <dialog className="settings panel" aria-labelledby="settings-heading" ref={modal}
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <div className="flex items-center justify-between"><h2 id="settings-heading">Settings</h2>
      <button className="icon-btn" aria-label="Close settings" disabled={saving} onClick={onClose}><X/></button></div>
    <form onSubmit={save}>
      <fieldset disabled={saving}>
        <legend>Writing &amp; subjects</legend>
        <div className="segmented">
          {(["codex", "gemini"] as const).map(provider => <button key={provider} type="button" aria-pressed={values.provider === provider}
            onClick={() => setValues({ ...values, provider })}>{provider === "codex" ? "ChatGPT" : "Gemini"}</button>)}
        </div>
        {values.provider === "codex" ? <p>Uses your ChatGPT sign-in and the default Codex model. Your plan’s usage limits apply.</p>
          : <label className="field">Gemini model
            <select value={values.model} onChange={event => setValues({ ...values, model: event.target.value })}>
              {MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>}
        <p>Images always use ChatGPT. You choose when to generate one in the story editor.</p>
        <div className="connections">
          <span><i className={status?.codex ? "indicator" : "indicator idle"}/>{status?.codex ? "ChatGPT signed in" : "Sign in with codex login"}</span>
          {values.provider === "gemini" && <span><i className={status?.gemini ? "indicator" : "indicator offline"}/>{status?.gemini ? "Gemini key configured" : "Add GEMINI_API_KEY to .env"}</span>}
        </div>
      </fieldset>
      <fieldset disabled={saving}>
        <legend>Outlook draft</legend>
        <label className="field">To<input value={to} onChange={event => setTo(event.target.value)} placeholder="Team <team@example.com>"/></label>
        <label className="field">Cc<input value={cc} onChange={event => setCc(event.target.value)} placeholder="Optional"/></label>
        <p>The subject uses the weeks since the last edition and up to three highlights. Only headlines and summaries go to the model for this step.</p>
        <label className="field">Email width (px)
          <input type="number" required min={320} max={1200} value={values.emailWidth || ""}
            onChange={e => setValues({ ...values, emailWidth: Number(e.target.value) })}/>
        </label>
        <label className="flex gap-2 items-center text-sm">
          <input type="checkbox" checked={values.autoPaste} onChange={event => setValues({ ...values, autoPaste: event.target.checked })}/>
          Paste with Cmd+V instead of writing to the draft
        </label>
        {values.autoPaste && <p>Requires macOS Accessibility and Automation permissions. Focus the message body before pasting.</p>}
      </fieldset>
      {error && <div role="alert" className="notice problem">{error}</div>}
      <div className="flex justify-end gap-2">
        <button disabled={saving} type="button" className="btn secondary" onClick={onClose}>Cancel</button>
        <button disabled={saving} className="btn primary" type="submit">{saving && <Loader2 className="animate-spin"/>}Save settings</button>
      </div>
    </form>
  </dialog>;
}

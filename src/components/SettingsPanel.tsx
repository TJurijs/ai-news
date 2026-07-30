"use client";

import React, { useState } from "react";
import { Loader2, Save, X } from "lucide-react";
import { useScrollLock } from "@/hooks/useScrollLock";
import { MODELS } from "@/lib/models";
import type { NewsletterConfig } from "@/types";

const INPUT_CLASS =
  "w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm text-zinc-900 dark:text-zinc-100 focus:ring-2 focus:ring-blue-500 focus:border-transparent";

interface SettingsPanelProps {
  config: NewsletterConfig;
  onSaved: (config: NewsletterConfig) => void;
  onClose: () => void;
  onNotify: (message: string, kind: "success" | "error") => void;
}

export function SettingsPanel({ config, onSaved, onClose, onNotify }: SettingsPanelProps) {
  const [to, setTo] = useState(config.to.join(", "));
  const [cc, setCc] = useState(config.cc.join(", "));
  const [subjectTemplate, setSubjectTemplate] = useState(config.subjectTemplate);
  const [model, setModel] = useState(config.model);
  const [autoPaste, setAutoPaste] = useState(config.autoPaste);
  const [emailWidth, setEmailWidth] = useState(config.emailWidth);
  const [saving, setSaving] = useState(false);
  useScrollLock();

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, cc, subjectTemplate, model, autoPaste, emailWidth }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save settings.");
      onSaved(data as NewsletterConfig);
      onNotify("Settings saved.", "success");
      onClose();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Failed to save settings.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <form
        onSubmit={save}
        className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-lg p-6 border border-zinc-200 dark:border-zinc-800 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex justify-between items-center mb-5">
          <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
          >
            <X size={22} />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Send to
            </label>
            <input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="team@example.com, lead@example.com"
              className={INPUT_CLASS}
            />
            <p className="text-xs text-zinc-500 mt-1">Comma separated. Prefills the Outlook draft.</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Cc
            </label>
            <input
              value={cc}
              onChange={(e) => setCc(e.target.value)}
              placeholder="optional"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Subject template
            </label>
            <input
              value={subjectTemplate}
              onChange={(e) => setSubjectTemplate(e.target.value)}
              className={INPUT_CLASS}
            />
            <p className="text-xs text-zinc-500 mt-1">
              <code>{"{date}"}</code> and <code>{"{count}"}</code> are replaced when the draft opens.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Model
              </label>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className={INPUT_CLASS}
              >
                {MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Email width (px)
              </label>
              <input
                type="number"
                min={320}
                max={1200}
                value={emailWidth}
                onChange={(e) => setEmailWidth(Number(e.target.value))}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <label className="flex items-start gap-3 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 cursor-pointer">
            <input
              type="checkbox"
              checked={autoPaste}
              onChange={(e) => setAutoPaste(e.target.checked)}
              className="mt-0.5"
            />
            <span className="text-sm text-zinc-700 dark:text-zinc-300">
              Insert the body with Cmd+V instead of writing it
              <span className="block text-xs text-zinc-500 mt-0.5">
                Leave this off unless you need it. Off, the newsletter is written straight into the
                draft using the Outlook permission you already granted. On, it is pasted from the
                clipboard — which embeds images the most reliably for recipients, but also needs
                Automation for System Events and Accessibility, and the cursor has to already be in
                the message body. The clipboard is filled either way, so you can always press
                Cmd+V yourself.
              </span>
            </span>
          </label>
        </div>

        <div className="flex justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-medium disabled:opacity-50"
          >
            {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

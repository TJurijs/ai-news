"use client";

import React from "react";
import { AlertTriangle, Check, Sparkles } from "lucide-react";

export type ToastKind = "success" | "error" | "info";

interface ToastProps {
  message: string;
  kind?: ToastKind;
  onDismiss?: () => void;
}

const ICONS = {
  success: <Check size={18} className="text-emerald-400 shrink-0" />,
  error: <AlertTriangle size={18} className="text-amber-400 shrink-0" />,
  info: <Sparkles size={18} className="text-yellow-400 shrink-0" />,
};

export function Toast({ message, kind = "info", onDismiss }: ToastProps) {
  return (
    <div role={kind === "error" ? "alert" : "status"} className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 px-4 max-w-[min(90vw,42rem)]">
      <button
        onClick={onDismiss}
        className="bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-6 py-3 rounded-2xl shadow-lg flex items-start gap-2 text-left"
      >
        {ICONS[kind]}
        <span className="font-medium text-sm leading-snug">{message}</span>
      </button>
    </div>
  );
}

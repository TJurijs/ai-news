"use client";

import { useEffect, useRef } from "react";
import { useScrollLock } from "@/hooks/useScrollLock";

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ title, message, confirmLabel = "Delete", onConfirm, onCancel }: ConfirmDialogProps) {
  const modal = useRef<HTMLDialogElement>(null);
  useScrollLock();
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="settings panel" aria-labelledby="confirm-title" ref={modal} onCancel={onCancel}>
    <h2 id="confirm-title">{title}</h2>
    <p className="break-words">{message}</p>
    <div className="flex justify-end gap-3 mt-5">
      <button className="btn secondary" onClick={onCancel}>Cancel</button>
      <button className="btn bg-red-700 text-white hover:bg-red-800" onClick={onConfirm}>{confirmLabel}</button>
    </div>
  </dialog>;
}

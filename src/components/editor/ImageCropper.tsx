"use client";

import React, { useRef, useState } from "react";
import ReactCrop, {
  centerCrop,
  convertToPixelCrop,
  makeAspectCrop,
  type Crop,
} from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Check, Crop as CropIcon, Monitor, RectangleHorizontal, Square } from "lucide-react";
import getCroppedImg from "@/utils/cropImage";
import styles from "./editor.module.css";

const ASPECT_RATIOS = [
  { label: "16:9", value: 16 / 9, icon: Monitor },
  { label: "4:3", value: 4 / 3, icon: RectangleHorizontal },
  { label: "1:1", value: 1, icon: Square },
  { label: "Free", value: undefined, icon: CropIcon },
];

function centerAspectCrop(width: number, height: number, aspect: number) {
  return centerCrop(makeAspectCrop({ unit: "%", width: 90 }, aspect, width, height), width, height);
}

/** Remote images must go through the proxy to keep the canvas readable. */
export function loadableUrl(url: string): string {
  if (url.startsWith("data:image/") || url.startsWith("/api/library/")) return url;
  return `/api/proxy-image?url=${encodeURIComponent(url)}`;
}

interface ImageCropperProps {
  imageUrl: string;
  onApply: (dataUrl: string) => void;
  onCancel: () => void;
  onError: (message: string) => void;
}

export function ImageCropper({ imageUrl, onApply, onCancel, onError }: ImageCropperProps) {
  const [crop, setCrop] = useState<Crop>();
  const [aspect, setAspect] = useState<number | undefined>(16 / 9);
  const [busy, setBusy] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  const src = loadableUrl(imageUrl);

  const handleAspectChange = (next: number | undefined) => {
    setAspect(next);
    if (!imgRef.current) return;
    const { width, height } = imgRef.current;
    setCrop(
      next
        ? centerAspectCrop(width, height, next)
        : { unit: "%", width: 50, height: 50, x: 25, y: 25 },
    );
  };

  const apply = async () => {
    const image = imgRef.current;
    if (!image || !crop?.width || !crop?.height) {
      onError("Drag a selection on the image first.");
      return;
    }
    setBusy(true);
    try {
      // The percentage selection stays valid through a resize or aspect change.
      const cropped = await getCroppedImg(src, convertToPixelCrop(crop, image.naturalWidth, image.naturalHeight));
      if (cropped) onApply(cropped);
      else onError("Cropping produced no image.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Failed to crop the image.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="relative w-full bg-black/5 rounded-lg overflow-hidden flex justify-center">
        <ReactCrop
          crop={crop}
          onChange={(_, percentCrop) => setCrop(percentCrop)}
          disabled={busy}
          aspect={aspect}
          className="max-h-64"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            alt="Crop preview"
            src={src}
            crossOrigin="anonymous"
            onLoad={(e) => {
              if (!aspect) return;
              const { width, height } = e.currentTarget;
              setCrop(centerAspectCrop(width, height, aspect));
            }}
            onError={() => onError("Could not load this image for cropping.")}
            className="max-h-64 object-contain"
          />
        </ReactCrop>
      </div>

      <div className="flex flex-wrap justify-center gap-2 py-1">
        {ASPECT_RATIOS.map((ratio) => (
          <button
            key={ratio.label}
            type="button"
            disabled={busy}
            aria-pressed={aspect === ratio.value}
            onClick={() => handleAspectChange(ratio.value)}
            className={`p-1.5 rounded-md text-xs flex items-center gap-1 transition-colors ${
              aspect === ratio.value
                ? "bg-[var(--sage)] text-[var(--green)] ring-1 ring-[var(--green)]"
                : "bg-white text-[var(--quiet)] hover:bg-[var(--sage)]"
            }`}
            title={ratio.label}
          >
            <ratio.icon size={14} />
            <span>{ratio.label}</span>
          </button>
        ))}
      </div>

      <div className="flex justify-between gap-2 mt-1">
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className={`${styles.button} flex-1`}
        >
          Cancel crop
        </button>
        <button
          type="button"
          onClick={apply}
          disabled={busy || !crop?.width || !crop?.height}
          className={`${styles.button} ${styles.primary} flex-1`}
        >
          <Check size={12} />
          {busy ? "Applying…" : "Apply crop"}
        </button>
      </div>
    </div>
  );
}

"use client";

import React, { useRef, useState } from "react";
import ReactCrop, {
  centerCrop,
  makeAspectCrop,
  type Crop,
  type PixelCrop,
} from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Check, Crop as CropIcon, Monitor, RectangleHorizontal, Square } from "lucide-react";
import getCroppedImg from "@/utils/cropImage";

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
  if (url.startsWith("data:") || url.startsWith("/api/")) return url;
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
  const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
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
    if (!image || !completedCrop?.width || !completedCrop?.height) {
      onError("Drag a selection on the image first.");
      return;
    }
    setBusy(true);
    try {
      // react-image-crop reports display pixels; scale to the natural size.
      const scaleX = image.naturalWidth / image.width;
      const scaleY = image.naturalHeight / image.height;
      const cropped = await getCroppedImg(src, {
        x: completedCrop.x * scaleX,
        y: completedCrop.y * scaleY,
        width: completedCrop.width * scaleX,
        height: completedCrop.height * scaleY,
      });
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
          onComplete={setCompletedCrop}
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

      <div className="flex justify-center gap-2 py-1">
        {ASPECT_RATIOS.map((ratio) => (
          <button
            key={ratio.label}
            type="button"
            onClick={() => handleAspectChange(ratio.value)}
            className={`p-1.5 rounded-md text-xs flex items-center gap-1 transition-colors ${
              aspect === ratio.value
                ? "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 ring-1 ring-blue-500"
                : "bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-700"
            }`}
            title={ratio.label}
          >
            <ratio.icon size={14} />
            <span className="hidden sm:inline">{ratio.label}</span>
          </button>
        ))}
      </div>

      <div className="flex justify-between gap-2 mt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-1.5 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs rounded-md font-medium shadow-sm hover:bg-zinc-50 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={apply}
          disabled={busy}
          className="flex-1 px-3 py-1.5 bg-blue-600 text-white text-xs rounded-md font-medium shadow-sm hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1"
        >
          <Check size={12} />
          {busy ? "Applying…" : "Apply"}
        </button>
      </div>
    </div>
  );
}

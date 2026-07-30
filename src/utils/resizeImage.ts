/**
 * Loads any image URL (data:, same-origin, or proxied) and returns a JPEG data
 * URL no wider than maxWidth. Runs in the browser via canvas.
 */
export function resizeToDataUrl(src: string, maxWidth = 600): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Needed so the canvas isn't tainted when the bytes come from our proxy.
    if (!src.startsWith("data:")) img.crossOrigin = "anonymous";

    img.onload = () => {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const width = Math.round(img.width * scale);
      const height = Math.round(img.height * scale);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas is unavailable."));
        return;
      }
      // White backdrop so transparent PNGs don't turn black as JPEG.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error(`Could not load image: ${src.slice(0, 80)}`));
    img.src = src;
  });
}

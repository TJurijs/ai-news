import { useEffect } from "react";

/** Prevents the page behind a modal from scrolling while it's open. */
export function useScrollLock(): void {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);
}

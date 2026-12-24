"use client";

import { useCallback, useState } from "react";

/** Whether a picture failed to load. Give the <img> both `ref` and `onError`. */
export function usePicture(src: string | null | undefined) {
  const [failed, setFailed] = useState<string | null>(null);
  // A picture written into the page itself can fail before React listens. Asking for it again
  // makes a failed one say so again; one that loaded, or is still loading, is left alone.
  const ref = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth === 0) img.src = img.getAttribute("src")!;
  }, []);
  return {
    missing: !src || failed === src, // another picture gets its own chance
    ref,
    onError: () => setFailed(src ?? null),
  };
}

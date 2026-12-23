import { flushSync } from "react-dom";

/** Makes a change with a slow cross-fade from the old page to the new one. At once where the
 *  browser cannot, or where the visitor prefers less motion. */
export function fade(change: () => void) {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    change();
    return;
  }
  // Resizing the window cuts a fade short, and the browser reports that here. The change itself is
  // made all the same; if making it fails, that is still reported.
  document.startViewTransition(() => flushSync(change)).ready.catch(() => {});
}

"use client";

import { useEffect } from "react";

/** Safari does not focus a button that is clicked, so a window opened by one had nowhere to return to
 *  when it closed, and the keyboard started again from the top. This gives the button its focus, as
 *  other browsers do, unless pressing it was meant to leave the focus where it was. */
export function ClickFocus() {
  useEffect(() => {
    let kept = false;
    const pressed = (e: MouseEvent) => (kept = e.defaultPrevented);
    const clicked = (e: MouseEvent) => {
      const button = e.target instanceof Element && e.target.closest("button");
      if (button && !kept && e.detail > 0 && document.activeElement !== button) button.focus({ preventScroll: true });
      kept = false;
    };
    addEventListener("mousedown", pressed);
    addEventListener("click", clicked, true); // before the button's own work, such as opening a window
    return () => {
      removeEventListener("mousedown", pressed);
      removeEventListener("click", clicked, true);
    };
  }, []);
  return null;
}

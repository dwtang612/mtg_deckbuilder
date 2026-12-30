"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { fade } from "@/lib/fade";

/** The browser's own modal dialog: it traps focus, closes on Escape, and returns focus. On a phone it
 *  is a sheet that slides up from the bottom. */
export function Dialog({
  title,
  beside,
  wide = false,
  onClose,
  onFoot,
  children,
}: {
  title: string;
  /** Shown after the title, such as a mana cost. */
  beside?: ReactNode;
  wide?: boolean;
  onClose: () => void;
  /** Asks for a place at the bottom of the window that stays in view on a phone, and is given it. */
  onFoot?: (foot: HTMLElement | null) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = () => fade(onClose);
  // A layout effect, so it closes while still on the page: only then does focus go back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === ref.current && close()}
      className={`sheet m-auto max-h-[92dvh] overflow-y-auto overscroll-contain rounded-2xl border max-sm:mx-0 max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 border-line bg-panel p-0 shadow-2xl text-ink ${wide ? "sm:w-[min(60rem,calc(100vw-2rem))]" : "sm:w-[min(36rem,calc(100vw-2rem))]"}`}
    >
      <div className="p-5 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
            {beside && <p>{beside}</p>}
          </div>
          <button
            aria-label="Close"
            className="-mt-1 -mr-2 press size-9 max-sm:size-11 shrink-0 rounded-md text-2xl leading-none text-muted hover:bg-ink/10 hover:text-ink"
            onClick={close}
          >
            ×
          </button>
        </div>
        {children}
      </div>
      {onFoot && (
        <div
          ref={onFoot}
          className="sticky bottom-0 border-t border-line bg-panel px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] empty:hidden sm:hidden"
        />
      )}
    </dialog>
  );
}

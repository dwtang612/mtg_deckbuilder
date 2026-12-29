"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { fade } from "@/lib/fade";

/** The browser's own modal dialog: it traps focus, closes on Escape, and returns focus. */
export function Dialog({
  title,
  beside,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  /** Shown after the title, such as a mana cost. */
  beside?: ReactNode;
  wide?: boolean;
  onClose: () => void;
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
      className={`m-auto max-h-[92dvh] overflow-y-auto rounded-2xl border border-line bg-panel p-0 shadow-2xl text-ink ${wide ? "w-[min(60rem,calc(100vw-2rem))]" : "w-[min(36rem,calc(100vw-2rem))]"}`}
    >
      <div className="p-5 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
            {beside && <p>{beside}</p>}
          </div>
          <button
            aria-label="Close"
            className="-mt-1 -mr-2 press size-9 shrink-0 rounded-md text-2xl leading-none text-muted hover:bg-ink/10 hover:text-ink"
            onClick={close}
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

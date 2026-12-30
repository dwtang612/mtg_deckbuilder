"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent } from "react";
import { getNames, type NameSource } from "@/lib/api";
import { restOf, stillFitting } from "@/lib/suggestions";

/** A search box for card names, or names of sets, that writes the rest of the name in gray while typing. Tab takes it, as
 *  does a tap on the marker at the end; the up and down arrows go through the other names. Enter keeps
 *  the text as typed, unless an arrow picked a name. Escape puts the gray name away. */
export function SearchBox({
  label,
  labelHidden = false,
  placeholder = "Sol Ring, MUL or MUL 33",
  className = "",
  value,
  source,
  friend = null,
  onType,
  onChoose,
  onEnter,
}: {
  label: string;
  /** Only read aloud, where the placeholder says enough to the eye. */
  labelHidden?: boolean | "phone";
  placeholder?: string;
  className?: string;
  value: string;
  source: NameSource;
  /** Whose cards, when the source is a friend. */
  friend?: string | null;
  onType: (value: string) => void;
  onChoose: (name: string) => void;
  /** Enter with the text as typed. Not needed where results follow the typing. */
  onEnter?: () => void;
}) {
  const id = useId();
  const [names, setNames] = useState<{ asked: string; list: string[] }>({ asked: "", list: [] });
  const [open, setOpen] = useState(false); // only typing opens it
  const [picked, setPicked] = useState<string | null>(null); // with an arrow key
  const part = value.trim();

  useEffect(() => {
    if (!open || part.length < 2) return;
    const leaving = new AbortController();
    const timer = setTimeout(() => {
      getNames(source, friend, part, leaving.signal).then(
        (list) => setNames({ asked: part, list }),
        () => {
          // Suggestions are a help, not the search: without them, the box works as before.
          if (!leaving.signal.aborted) setNames({ asked: "", list: [] });
        },
      );
    }, 150);
    return () => {
      clearTimeout(timer);
      leaving.abort();
    };
  }, [open, part, source, friend]);

  // The box is on the page before our script runs: what was typed in it by then counts as typed now.
  const box = useRef<HTMLInputElement>(null);
  const takeOver = useEffectEvent(() => {
    const early = box.current?.value;
    if (!early || early === value) return;
    put(false);
    onType(early);
  });
  useEffect(() => takeOver(), []);

  // The last names are narrowed at once, before the server's answer for the new text.
  const offered = open ? stillFitting(names.list, part, names.asked) : [];
  // Kept by name, so names arriving late do not change what was picked.
  const at = picked === null ? 0 : Math.max(offered.indexOf(picked), 0);
  const name = offered[at];

  function put(away: boolean) {
    setOpen(!away);
    setPicked(null);
  }

  function take(taken: string) {
    put(true);
    onChoose(taken);
  }

  function press(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === "Enter" && !(name && name === picked)) {
      put(true); // names still on their way must not appear over the results afterwards
      if (!onEnter) return;
      onEnter();
    } else if (!name) {
      if (event.key === "Escape") put(true);
      return;
    } else if (event.key === "Escape") {
      put(true);
    } else if (step) {
      setPicked(offered[(at + step + offered.length) % offered.length]!);
    } else if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) {
      take(name);
    } else {
      return;
    }
    event.preventDefault();
  }

  return (
    <div className={`text-sm ${className}`}>
      <label
        htmlFor={`${id}box`}
        className={labelHidden === "phone" ? "max-sm:sr-only" : labelHidden ? "sr-only" : undefined}
      >
        {label}
      </label>
      <div className={`relative ${labelHidden === "phone" ? "sm:mt-1.5" : labelHidden ? "" : "mt-1.5"}`}>
        <input
          ref={box}
          id={`${id}box`}
          type="search"
          autoComplete="off"
          data-on={value.trim() !== ""}
          className={`field ${name ? "pr-14" : ""}`}
          placeholder={placeholder}
          maxLength={100}
          value={value}
          onChange={(e) => {
            put(false);
            onType(e.target.value);
          }}
          onKeyDown={press}
          onBlur={() => put(true)}
        />
        {name && (
          <>
            {/* Lies exactly over the box: the typed part takes its room, unseen, and the rest follows. */}
            <span
              aria-hidden
              data-testid="rest"
              className="pointer-events-none absolute inset-0 right-20 flex items-center border border-transparent pl-3 text-base text-muted sm:text-sm"
            >
              <span className="truncate whitespace-pre">
                <span className="invisible">{value}</span>
                {restOf(name, value)}
              </span>
            </span>
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Tab: ${name}`}
              className="press absolute inset-y-1.5 right-1.5 rounded-md border border-line bg-raised px-2 text-xs font-medium text-muted hover:text-ink"
              onMouseDown={(e) => e.preventDefault()} // the box keeps the focus
              onClick={() => take(name)}
            >
              <span className="pointer-coarse:hidden">Tab</span>
              <span className="hidden pointer-coarse:inline">Use</span>
            </button>
          </>
        )}
        <span aria-live="polite" className="sr-only">
          {name && `${name}, Tab to take it`}
        </span>
      </div>
    </div>
  );
}

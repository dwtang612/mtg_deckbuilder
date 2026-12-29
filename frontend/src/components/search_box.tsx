"use client";

import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { getNames, type NameSource } from "@/lib/api";
import { stillFitting } from "@/lib/suggestions";

/** A search box for card names that offers names while typing. Arrow keys move through them, Tab
 *  takes the marked one (or the first), Enter the marked one. Escape, or Enter with none marked,
 *  puts the list away and keeps the text. */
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
  labelHidden?: boolean;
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
  const [names, setNames] = useState<string[]>([]);
  const [open, setOpen] = useState(false); // only typing opens it
  const [markedName, setMarkedName] = useState<string | null>(null);
  const part = value.trim();

  useEffect(() => {
    if (!open || part.length < 2) return;
    const leaving = new AbortController();
    const timer = setTimeout(() => {
      getNames(source, friend, part, leaving.signal).then(
        setNames,
        () => {
          // Suggestions are a help, not the search: without them, the box works as before.
          if (!leaving.signal.aborted) setNames([]);
        },
      );
    }, 150);
    return () => {
      clearTimeout(timer);
      leaving.abort();
    };
  }, [open, part, source, friend]);

  // The last names are narrowed at once, before the server's answer for the new text.
  const offered = open ? stillFitting(names, part) : [];
  const showing = offered.length > 0;
  // Kept by name, so names arriving late do not move or lose the mark.
  const marked = markedName === null ? -1 : offered.indexOf(markedName);

  function take(name: string) {
    setOpen(false);
    setMarkedName(null);
    onChoose(name);
  }

  function press(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (onEnter && event.key === "Enter" && marked < 0) {
      setOpen(false);
      event.preventDefault();
      return onEnter();
    }
    if (!showing) {
      // Names still on their way must not open over the results afterwards.
      if (event.key === "Enter" || event.key === "Escape") setOpen(false);
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const name = offered[event.key === "Tab" ? Math.max(marked, 0) : marked];
    if (step) {
      // One place more than there are names: the text as typed, with none marked.
      const places = offered.length + 1;
      setMarkedName(offered[((marked + 1 + step + places) % places) - 1] ?? null);
    } else if (event.key === "Escape" || (event.key === "Enter" && marked < 0)) {
      setOpen(false); // the text as typed is what they want
    } else if (name && (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey))) {
      take(name);
    } else {
      return;
    }
    event.preventDefault();
  }

  return (
    <div className={`relative text-sm ${className}`}>
      <label htmlFor={`${id}box`} className={labelHidden ? "sr-only" : undefined}>{label}</label>
      <input
        id={`${id}box`}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={`${id}list`}
        aria-activedescendant={showing && marked >= 0 ? `${id}${marked}` : undefined}
        autoComplete="off"
        className={`field ${labelHidden ? "" : "mt-1.5"}`}
        placeholder={placeholder}
        maxLength={100}
        value={value}
        onChange={(e) => {
          setOpen(true);
          setMarkedName(null);
          onType(e.target.value);
        }}
        onKeyDown={press}
        onBlur={() => setOpen(false)}
      />
      <ul
        id={`${id}list`}
        role="listbox"
        aria-label="Suggestions"
        hidden={!showing}
        className="absolute inset-x-0 top-full z-20 mt-1.5 animate-fade overflow-hidden rounded-xl border border-line bg-panel p-1 shadow-2xl"
        onMouseDown={(e) => e.preventDefault()} // the box keeps the focus
      >
        {offered.map((name, i) => (
          <li
            key={name}
            id={`${id}${i}`}
            role="option"
            aria-selected={i === marked}
            className="flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 transition-colors duration-200 hover:bg-raised pointer-coarse:min-h-10 aria-selected:bg-raised"
            onClick={() => take(name)}
          >
            {name}
            {i === Math.max(marked, 0) && (
              <kbd
                aria-hidden
                className="shrink-0 rounded-md border border-line px-1.5 text-xs text-muted pointer-coarse:hidden"
              >
                Tab
              </kbd>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

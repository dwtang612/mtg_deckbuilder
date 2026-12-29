import type { ReactNode } from "react";
import { CardPicture } from "./card_picture";

/** The list such rows stand in, with lines from edge to edge of a phone. */
export const ROWS = "cascade -mx-4 mt-4 border-t border-line";

/** One card to a slim row on a phone: a small picture, which card it is, and its price in view. */
export function CardRow({
  name,
  image,
  label,
  lines,
  end,
  selected,
  onOpen,
}: {
  name: string;
  image: string | null | undefined;
  label: string;
  lines: ReactNode[];
  /** At the right: how many, the price, the gain. */
  end: ReactNode;
  /** Set only while cards are being chosen: whether this one is. */
  selected?: boolean;
  onOpen: () => void;
}) {
  return (
    <li className="border-b border-line">
      <button
        onClick={onOpen}
        aria-label={label}
        aria-pressed={selected}
        className="press flex w-full items-center gap-3.5 px-4 py-2.5 text-left aria-pressed:bg-raised"
      >
        {selected !== undefined && (
          <span aria-hidden className="w-3 text-accent">
            {selected ? "✓" : "○"}
          </span>
        )}
        <CardPicture lazy src={image} card={{ name }} alt="" className="aspect-[488/680] h-auto w-16 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 leading-snug font-semibold">{name}</span>
          {lines.map((line, n) => (
            <span key={n} className="block truncate text-[0.8125rem] leading-relaxed text-muted">
              {line}
            </span>
          ))}
        </span>
        <span className="shrink-0 text-right tabular-nums">{end}</span>
      </button>
    </li>
  );
}

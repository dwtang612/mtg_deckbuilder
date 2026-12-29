import type { ReactNode } from "react";
import type { CardText } from "@/lib/card_face";
import { CardPicture } from "./card_picture";

/** The grid a wall of cards sits in: one to a row on a phone, where two are too small to read. */
export const WALL =
  "cascade mt-6 grid gap-x-6 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]";

/** One card on a wall: the art, with its name, one detail and a price under it. */
export function CardTile({
  name,
  image,
  card,
  label,
  badge,
  detail,
  price,
  selected,
  onOpen,
}: {
  name: string;
  image: string | null | undefined;
  /** Its words, drawn if the picture cannot be loaded; without them, only the name. */
  card?: CardText;
  label: string;
  badge?: string;
  detail: ReactNode;
  price: string;
  /** Set only while cards are being chosen: whether this one is. */
  selected?: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      onClick={onOpen}
      aria-label={label}
      aria-pressed={selected}
      className="group block w-full text-left"
    >
      <span className="relative block aspect-[488/680] overflow-hidden rounded-[4.5%] bg-raised group-aria-pressed:outline-3 group-aria-pressed:outline-offset-3 group-aria-pressed:outline-accent">
        <CardPicture lazy src={image} card={card ?? { name }} alt="" className="h-full w-full object-cover" />
        {/* Over the art: the name above it and the artist's credit below stay in view. */}
        {badge && (
          <span className="absolute top-[14%] right-[8%] rounded-md bg-bench px-2 py-0.5 text-sm font-medium tabular-nums">
            {badge}
          </span>
        )}
      </span>
      <span className="mt-2.5 block truncate text-sm font-medium transition-colors duration-200 group-hover:text-accent">{name}</span>
      <span className="flex justify-between gap-2 text-sm text-muted tabular-nums">
        <span className="truncate">{detail}</span>
        <span className="shrink-0">{price}</span>
      </span>
    </button>
  );
}

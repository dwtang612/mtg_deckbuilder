import type { ReactNode } from "react";

/** The grid a wall of cards sits in. */
export const WALL =
  "mt-6 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]";

/** One card on a wall: the art, with its name, one detail and a price under it. */
export function CardTile({
  name,
  image,
  label,
  badge,
  detail,
  price,
  onOpen,
}: {
  name: string;
  image: string | null | undefined;
  label: string;
  badge?: string;
  detail: ReactNode;
  price: string;
  onOpen: () => void;
}) {
  return (
    <button onClick={onOpen} aria-label={label} className="group block w-full text-left">
      <span className="relative block aspect-[488/680] overflow-hidden rounded-[4.5%] bg-raised">
        {image ? (
          <img
            src={image}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-[filter] group-hover:brightness-110"
          />
        ) : (
          <span className="flex h-full items-center justify-center p-4 text-center text-sm">
            {name}
          </span>
        )}
        {badge && (
          <span className="absolute right-2 bottom-2 rounded bg-bench px-2 py-0.5 text-sm font-medium tabular-nums">
            {badge}
          </span>
        )}
      </span>
      <span className="mt-2 block truncate text-sm">{name}</span>
      <span className="flex justify-between gap-2 text-sm text-muted tabular-nums">
        <span className="truncate">{detail}</span>
        <span className="shrink-0">{price}</span>
      </span>
    </button>
  );
}

import { nextSort } from "@/lib/sorting";

/** A column's name as a button: click to sort by it, click again to flip the order. */
export function SortableHeading({
  label,
  orders,
  sort,
  onSort,
  className = "",
}: {
  label: string;
  orders: readonly [string, string];
  sort: string;
  onSort: (sort: string) => void;
  className?: string;
}) {
  const direction = sort === orders[0] ? "ascending" : sort === orders[1] ? "descending" : undefined;
  return (
    <th aria-sort={direction} className={`p-0 font-normal whitespace-nowrap ${className}`}>
      <button
        onClick={() => onSort(nextSort(orders, sort))}
        className={`group relative min-h-10 px-2 hover:text-ink ${direction ? "text-ink" : ""}`}
      >
        {label}
        {/* In the gap between columns, on the side with room, so the words stay in line with the cells. */}
        <span
          aria-hidden
          className={`absolute w-3 text-accent ${className.includes("text-right") ? "right-full -mr-2" : "left-full -ml-2"} ${direction ? "" : "opacity-0 group-hover:opacity-60"}`}
        >
          {direction === "descending" ? "↓" : "↑"}
        </span>
      </button>
    </th>
  );
}

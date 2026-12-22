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
        className={`group min-h-10 px-3 hover:text-ink ${direction ? "text-ink" : ""}`}
      >
        {label}
        {/* Always takes its space, so a column never shifts when it is chosen. */}
        <span
          aria-hidden
          className={`ml-1 inline-block w-3 text-brass ${direction ? "" : "opacity-0 group-hover:opacity-60"}`}
        >
          {direction === "descending" ? "↓" : "↑"}
        </span>
      </button>
    </th>
  );
}

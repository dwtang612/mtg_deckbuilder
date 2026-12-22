import { count } from "@/lib/format";

/** Previous and next. Without a known total, a full page is taken to mean there may be more. */
export function Pager({
  offset,
  shown,
  pageSize,
  total,
  onTurn,
}: {
  offset: number;
  shown: number;
  pageSize: number;
  total?: number;
  onTurn: (offset: number) => void;
}) {
  const more = total === undefined ? shown === pageSize : offset + pageSize < total;
  if (offset === 0 && !more) return null;
  return (
    <nav aria-label="Pages" className="mt-8 flex items-center justify-between gap-4 text-sm">
      <button
        className="button"
        disabled={offset === 0}
        onClick={() => onTurn(Math.max(0, offset - pageSize))}
      >
        Previous
      </button>
      {shown > 0 && (
        <span className="text-muted tabular-nums">
          {count(offset + 1)} to {count(offset + shown)}
          {total !== undefined && ` of ${count(total)}`}
        </span>
      )}
      <button className="button" disabled={!more} onClick={() => onTurn(offset + pageSize)}>
        Next
      </button>
    </nav>
  );
}

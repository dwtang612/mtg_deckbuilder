import { CARDS_PER_PACK, PACK_CARD, PACK_USD, type Source } from "@/lib/pack";

/** Where a card came from, and its price when it was bought single. */
export function PaidFields({
  source,
  onSource,
  price,
  onPrice,
  label,
}: {
  source: Source;
  onSource: (source: Source) => void;
  price: string;
  onPrice: (price: string) => void;
  label: string;
}) {
  return (
    <div className="text-sm">
      <div className="grid grid-cols-2 items-end gap-3">
        <label className={source === "pack" ? "col-span-2" : undefined}>
          <span className="mb-1.5 block">How you got it</span>
          <select
            className="field"
            value={source}
            onChange={(e) => onSource(e.target.value as Source)}
          >
            <option value="pack">From a pack</option>
            <option value="single">Bought single</option>
          </select>
        </label>
        {source === "single" && (
          <label>
            <span className="mb-1.5 block">{label}</span>
            <input
              className="field"
              inputMode="decimal"
              placeholder="1.29"
              value={price}
              onChange={(e) => onPrice(e.target.value)}
            />
          </label>
        )}
      </div>
      {source === "pack" && (
        <p className="mt-2 text-muted">
          Counts as {PACK_CARD} paid for each: 1/{CARDS_PER_PACK} of a ${PACK_USD} pack.
        </p>
      )}
    </div>
  );
}

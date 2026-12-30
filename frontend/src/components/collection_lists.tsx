import type { Entry, EntryKey, SharedEntry } from "@/lib/api";
import { conditionName, count, finishName, gain, gainColor, plural, usd } from "@/lib/format";
import { COLLECTION_SORTS } from "@/lib/sorting";
import { CardRow, ROWS } from "./card_row";
import { CardTile, WALL } from "./card_tile";
import { SortableHeading } from "./sortable_heading";
import { usePhone } from "./use_phone";

export const entryId = (e: EntryKey) =>
  `${e.scryfall_id} ${e.finish} ${e.condition} ${e.language}`;

const isOwn = (e: SharedEntry): e is Entry => "paid_each_usd" in e;

const describe = (e: SharedEntry) =>
  `${e.name}, ${e.code}, ${finishName(e.finish)}, ${plural(e.quantity, "copy", "copies")}`;

/** Cards being chosen; null when nothing is. */
type Selected = ReadonlyMap<string, SharedEntry> | null;

export function CollectionWall<E extends SharedEntry>({
  items,
  selected = null,
  onOpen,
}: {
  items: E[];
  selected?: Selected;
  onOpen: (entry: E) => void;
}) {
  return (
    <ul className={WALL}>
      {items.map((e) => (
        <li key={entryId(e)}>
          <CardTile
            name={e.name}
            image={e.image_normal}
            label={describe(e)}
            badge={e.quantity > 1 ? `×${count(e.quantity)}` : undefined}
            detail={e.finish === "nonfoil" ? e.code : `${e.code}, ${finishName(e.finish).toLowerCase()}`}
            price={usd(e.price_usd)}
            selected={selected?.has(entryId(e))}
            onOpen={() => onOpen(e)}
          />
        </li>
      ))}
    </ul>
  );
}

function CollectionRows<E extends SharedEntry>({
  items,
  selected = null,
  onOpen,
}: {
  items: E[];
  selected?: Selected;
  onOpen: (entry: E) => void;
}) {
  return (
    <ul className={ROWS}>
      {items.map((e) => (
        <CardRow
          key={entryId(e)}
          name={e.name}
          image={e.image}
          label={describe(e)}
          lines={[`${e.code}, ${finishName(e.finish).toLowerCase()}`, conditionName(e.condition)]}
          selected={selected?.has(entryId(e))}
          onOpen={() => onOpen(e)}
          end={
            <>
              {e.quantity > 1 && (
                <span className="block text-[0.8125rem] text-muted">×{count(e.quantity)}</span>
              )}
              <span className="block font-semibold">{usd(e.price_usd)}</span>
              {isOwn(e) && e.gain_usd !== null && (
                <span className={`block text-[0.8125rem] ${gainColor(e.gain_usd)}`}>{gain(e.gain_usd)}</span>
              )}
            </>
          }
        />
      ))}
    </ul>
  );
}

/** On a phone, where a table hides its prices off to the side, rows instead. */
export function CollectionTable<E extends SharedEntry>(props: Parameters<typeof WideTable<E>>[0]) {
  return usePhone() ? <CollectionRows {...props} /> : <WideTable {...props} />;
}

/** What was paid and gained has columns only in the player's own collection: a friend's entries do not
 *  hold it. */
function WideTable<E extends SharedEntry>({
  items,
  selected = null,
  sort,
  onSort,
  onOpen,
}: {
  items: E[];
  selected?: Selected;
  sort: string;
  onSort: (sort: string) => void;
  onOpen: (entry: E) => void;
}) {
  const heading = (column: keyof typeof COLLECTION_SORTS, label: string, className?: string) => (
    <SortableHeading
      label={label}
      orders={COLLECTION_SORTS[column]}
      sort={sort}
      onSort={onSort}
      className={className}
    />
  );
  const own = items.some(isOwn);
  const cell = "px-2 py-1.5 whitespace-nowrap tabular-nums";
  return (
    <div className="mt-6 surface overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-muted">
          <tr>
            {heading("name", "Card")}
            {heading("code", "Printing")}
            {heading("finish", "Finish")}
            {heading("condition", "Condition")}
            {heading("copies", "Copies", "text-right")}
            {heading("price", "Price", "text-right")}
            {heading("value", "Value", "text-right")}
            {own && heading("paid", "Paid each", "text-right")}
            {own && heading("gain", "Gain", "text-right")}
          </tr>
        </thead>
        <tbody className="cascade">
          {items.map((e) => (
            <tr
              key={entryId(e)}
              // While choosing, anywhere on the row counts; a click on the name arrives here too.
              onClick={selected ? () => onOpen(e) : undefined}
              className={`border-b border-line last:border-0 ${selected?.has(entryId(e)) ? "bg-raised" : "transition-colors duration-200 hover:bg-raised"} ${selected ? "cursor-pointer select-none" : ""}`}
            >
              <td className="min-w-36 px-2 py-1.5">
                <button
                  className="min-h-8 text-left hover:text-accent"
                  aria-pressed={selected?.has(entryId(e))}
                  onClick={selected ? undefined : () => onOpen(e)}
                >
                  {selected && (
                    <span aria-hidden className="mr-2.5 inline-block w-3 text-accent">
                      {selected.has(entryId(e)) ? "✓" : "○"}
                    </span>
                  )}
                  {e.name}
                </button>
              </td>
              <td className={`${cell} text-muted`}>{e.code}</td>
              <td className={`${cell} text-muted`}>{finishName(e.finish)}</td>
              <td className={`${cell} text-muted`}>{conditionName(e.condition)}</td>
              <td className={`${cell} text-right`}>{count(e.quantity)}</td>
              <td className={`${cell} text-right`}>{usd(e.price_usd)}</td>
              <td className={`${cell} text-right`}>{e.value_usd === null ? "" : usd(e.value_usd)}</td>
              {isOwn(e) && (
                <>
                  <td className={`${cell} text-right`}>
                    {e.paid_each_usd === null ? "" : usd(e.paid_each_usd)}
                  </td>
                  <td className={`${cell} text-right ${e.gain_usd === null ? "" : gainColor(e.gain_usd)}`}>
                    {e.gain_usd === null ? "" : gain(e.gain_usd)}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

import type { ReactNode } from "react";
import { Symbols } from "@/components/symbols";
import {
  COLORS,
  FORMATS,
  MANA_VALUES,
  RARITIES,
  severalColors,
  toggleColor,
  type Filters,
} from "@/lib/card_search";
import { parsePrice } from "@/lib/format";

export const options = (names: Record<string, string>) =>
  Object.entries(names).map(([value, name]) => (
    <option key={value} value={value}>
      {name}
    </option>
  ));

/** What describes a card, for the card search and the collection alike. Beside the results where
 *  there is room, else above them: the page's grid has this first column. `children` are a page's
 *  own filters. */
export function CardFilters({
  filters,
  type,
  choose,
  children,
}: {
  filters: Filters;
  type: (change: Partial<Filters>) => void; // typing: waits for a pause
  choose: (change: Partial<Filters>) => void; // applies at once
  children?: ReactNode;
}) {
  const badPrice = filters.price.trim() !== "" && parsePrice(filters.price) === null;
  return (
    <section
      aria-label="Filters"
      className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:sticky lg:top-20 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:max-h-[calc(100dvh-6.25rem)] lg:grid-cols-1 lg:self-start lg:overflow-y-auto lg:rounded-xl lg:border lg:border-line lg:bg-panel lg:p-4"
    >
      <fieldset className="col-span-full">
        <legend className="text-sm">Only these colors</legend>
        <div className="mt-1.5 grid max-w-72 grid-cols-6 gap-1">
          {Object.entries(COLORS).map(([letter, name]) => (
            <button
              key={letter}
              aria-label={name}
              title={name}
              aria-pressed={filters.colors.includes(letter)}
              onClick={() => choose({ colors: toggleColor(filters.colors, letter) })}
              className="press flex h-9 items-center justify-center rounded-md border border-line bg-bench text-lg hover:border-muted aria-pressed:border-accent aria-pressed:bg-raised aria-pressed:ring-1 aria-pressed:ring-accent"
            >
              <Symbols text={`{${letter}}`} />
            </button>
          ))}
        </div>
        {severalColors(filters.colors) && (
          <label className="mt-3 flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              className="mt-1 accent-accent"
              checked={filters.some === "1"}
              onChange={(e) => choose({ some: e.target.checked ? "1" : "" })}
            />
            Also cards with only some of them
          </label>
        )}
      </fieldset>
      <Field label="Type contains">
        <input
          className="field"
          maxLength={50}
          placeholder="Legendary Creature"
          value={filters.type}
          onChange={(e) => type({ type: e.target.value })}
        />
      </Field>
      <Field label="Rules text contains">
        <input
          className="field"
          maxLength={100}
          placeholder="draw a card"
          value={filters.text}
          onChange={(e) => type({ text: e.target.value })}
        />
      </Field>
      <Field label="Playable in">
        <select
          className="field"
          value={filters.format}
          onChange={(e) => choose({ format: e.target.value })}
        >
          <option value="">Any format</option>
          {options(FORMATS)}
        </select>
      </Field>
      <Field label="Rarity">
        <select
          className="field capitalize"
          value={filters.rarity}
          onChange={(e) => choose({ rarity: e.target.value })}
        >
          <option value="">Any</option>
          {RARITIES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </Field>
      <Field label="Mana value">
        <select
          className="field"
          value={filters.mana}
          onChange={(e) => choose({ mana: e.target.value })}
        >
          <option value="">Any</option>
          {MANA_VALUES.map((n) => (
            <option key={n} value={n}>
              {n === "0" ? "0" : `${n} or less`}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Price up to">
        <input
          className="field aria-invalid:border-loss"
          inputMode="decimal"
          placeholder="$"
          maxLength={12}
          aria-invalid={badPrice}
          value={filters.price}
          onChange={(e) => type({ price: e.target.value })}
        />
        {badPrice && <span className="mt-1 block text-loss">Use dollars, such as 1.50.</span>}
      </Field>
      {children}
    </section>
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-sm">
    <span className="mb-1.5 block">{label}</span>
    {children}
  </label>
);

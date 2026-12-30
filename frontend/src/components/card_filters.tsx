import { useState, type ReactNode } from "react";
import { Symbols } from "@/components/symbols";
import { usePhone } from "@/components/use_phone";
import {
  COLORS,
  FORMATS,
  isBackwards,
  MANA_VALUES,
  RARITIES,
  severalColors,
  toggleColor,
  TYPES,
  type Filters,
} from "@/lib/card_search";
import { parsePrice } from "@/lib/format";

export const options = (names: Record<string, string>) =>
  Object.entries(names).map(([value, name]) => (
    <option key={value} value={value}>
      {name}
    </option>
  ));

/** What a list says while nothing is chosen from it. A phone has no name above it, and little room. */
export function useAny() {
  const phone = usePhone();
  return (name: string) => (phone ? name : `Any ${name.toLowerCase()}`);
}

/** What describes a card, for the card search and the collection alike. Beside the results where
 *  there is room, else above them: the page's grid has this first column. On a phone all of it stands
 *  in a few short lines of a grid of twelve, each filter with its name inside it. A page's own filters
 *  are `first` and `second`, after the rules text; `thirds`: all three share a line there. */
export function CardFilters({
  filters,
  type,
  choose,
  thirds = false,
  first,
  second,
}: {
  filters: Filters;
  type: (change: Partial<Filters>) => void; // typing: waits for a pause
  choose: (change: Partial<Filters>) => void; // applies at once
  thirds?: boolean;
  first?: ReactNode;
  second: ReactNode;
}) {
  const badPrice = (end: "priceFrom" | "price") =>
    filters[end].trim() !== "" && parsePrice(filters[end]) === null;
  const any = useAny();
  return (
    <section
      aria-label="Filters"
      className="filters mt-2 grid grid-cols-12 gap-2 sm:mt-6 sm:grid-cols-3 sm:gap-4 lg:sticky lg:top-20 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:max-h-[calc(100dvh-6.25rem)] lg:grid-cols-1 lg:self-start lg:overflow-y-auto lg:rounded-xl lg:border lg:border-line lg:bg-panel lg:p-4"
    >
      <fieldset className="col-span-7 sm:col-span-full">
        <legend className="text-sm max-sm:sr-only">Only these colors</legend>
        <div className="grid max-w-72 grid-cols-6 sm:mt-1.5 sm:gap-1">
          {Object.entries(COLORS).map(([letter, name]) => (
            <button
              key={letter}
              aria-label={name}
              title={name}
              aria-pressed={filters.colors.includes(letter)}
              onClick={() => choose({ colors: toggleColor(filters.colors, letter) })}
              className="press flex h-10 items-center justify-center rounded-md border border-transparent text-xl hover:border-muted aria-pressed:border-accent aria-pressed:bg-raised aria-pressed:ring-1 aria-pressed:ring-accent sm:h-9 sm:border-line sm:bg-bench sm:text-lg"
            >
              <Symbols text={`{${letter}}`} />
            </button>
          ))}
        </div>
      </fieldset>
      <Field label="Rarity" className="max-sm:col-span-5">
        <select
          className="field"
          data-on={filters.rarity !== ""}
          value={filters.rarity}
          onChange={(e) => choose({ rarity: e.target.value })}
        >
          <option value="">{any("Rarity")}</option>
          {RARITIES.map((r) => (
            <option key={r} value={r}>
              {r[0]!.toUpperCase() + r.slice(1)}
            </option>
          ))}
        </select>
      </Field>
      {severalColors(filters.colors) && (
        <label className="col-span-full flex items-start gap-2.5 text-sm max-sm:py-1">
          <input
            type="checkbox"
            className="mt-1 accent-accent"
            checked={filters.some === "1"}
            onChange={(e) => choose({ some: e.target.checked ? "1" : "" })}
          />
          Also cards with only some of them
        </label>
      )}
      <TypeField className="max-sm:col-span-6" value={filters.type} type={type} choose={choose} />
      <Field label="Playable in" className="max-sm:col-span-6">
        <select
          className="field"
          data-on={filters.format !== ""}
          value={filters.format}
          onChange={(e) => choose({ format: e.target.value })}
        >
          <option value="">{any("Format")}</option>
          {options(FORMATS)}
        </select>
      </Field>
      <Field label="Rules text contains" className={thirds ? "max-sm:col-span-4" : "max-sm:col-span-6"}>
        <input
          className="field"
          data-on={filters.text.trim() !== ""}
          maxLength={100}
          placeholder="Rules text"
          value={filters.text}
          onChange={(e) => type({ text: e.target.value })}
        />
        <span className="mt-1 block text-xs text-muted max-sm:hidden">
          Quotes keep words together: &quot;draw a card&quot;
        </span>
      </Field>
      {first}
      {second}
      <Range
        label="Mana value"
        short="Mana"
        on={Boolean(filters.manaFrom || filters.mana)}
        problem={isBackwards(filters.manaFrom, filters.mana) && BACKWARDS}
      >
        {(["manaFrom", "mana"] as const).map((end) => (
          <select
            key={end}
            className={`field range_end ${filters[end] ? "" : "max-sm:text-muted"}`}
            aria-label={`Mana value, ${end === "mana" ? "at most" : "at least"}`}
            value={filters[end]}
            onChange={(e) => choose({ [end]: e.target.value })}
          >
            <option value="">{end === "mana" ? "Max" : "Min"}</option>
            {MANA_VALUES.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        ))}
      </Range>
      <Range
        label="Price in dollars"
        short="Price"
        on={Boolean(filters.priceFrom.trim() || filters.price.trim())}
        problem={
          badPrice("priceFrom") || badPrice("price")
            ? "Use dollars, such as 1.50."
            : isBackwards(parsePrice(filters.priceFrom), parsePrice(filters.price)) && BACKWARDS
        }
      >
        {(["priceFrom", "price"] as const).map((end) => (
          <input
            key={end}
            className="field range_end aria-invalid:border-loss"
            inputMode="decimal"
            aria-label={`Price, ${end === "price" ? "at most" : "at least"}`}
            placeholder={end === "price" ? "Max" : "Min"}
            maxLength={12}
            aria-invalid={badPrice(end)}
            value={filters[end]}
            onChange={(e) => type({ [end]: e.target.value })}
          />
        ))}
      </Range>
    </section>
  );
}

/** A filter with its name above it; on a phone the name is only read aloud, since it says it itself. */
export const Field = ({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) => (
  <label className={`block min-w-0 text-sm ${className}`}>
    <span className="mb-1.5 block max-sm:sr-only">{label}</span>
    {children}
  </label>
);

/** A filter that is on or off. */
export const Toggle = ({
  label,
  title,
  className = "",
  on,
  onChange,
}: {
  label: string;
  title: string;
  className?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) => (
  <button
    aria-pressed={on}
    title={title}
    data-on={on}
    onClick={() => onChange(!on)}
    className={`press field self-start truncate text-left sm:self-end ${className}`}
  >
    {label}
  </button>
);

const OTHER = "other";

/** The usual types to choose from, or any words, such as a creature's: "Legendary Elf". */
function TypeField({
  className,
  value,
  type,
  choose,
}: {
  className: string;
  value: string;
  type: (change: Partial<Filters>) => void;
  choose: (change: Partial<Filters>) => void;
}) {
  const [writing, setWriting] = useState(false);
  const any = useAny();
  if (!writing && (value === "" || TYPES.includes(value)))
    return (
      <Field label="Type" className={className}>
        <select
          className="field"
          data-on={value !== ""}
          value={value}
          onChange={(e) =>
            e.target.value === OTHER ? setWriting(true) : choose({ type: e.target.value })
          }
        >
          <option value="">{any("Type")}</option>
          {TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
          <option value={OTHER}>Type your own...</option>
        </select>
      </Field>
    );
  return (
    <div className={`relative min-w-0 ${className}`}>
      <Field label="Type contains">
        <input
          className="field pr-9"
          data-on={value.trim() !== ""}
          autoFocus={writing}
          maxLength={50}
          placeholder="Elf"
          value={value}
          onFocus={() => setWriting(true)} // or emptying it would swap it for the list at once
          onBlur={() => setWriting(false)}
          onChange={(e) => type({ type: e.target.value })}
        />
      </Field>
      <button
        aria-label="Back to the list of types"
        className="absolute right-0 bottom-0 h-9 w-9 text-lg leading-none text-muted hover:text-ink pointer-coarse:h-10"
        onMouseDown={(e) => e.preventDefault()} // the box would be left, and this button gone, before the click
        onClick={() => {
          setWriting(false);
          choose({ type: "" });
        }}
      >
        ×
      </button>
    </div>
  );
}

const BACKWARDS = "The first is higher than the second.";

/** Two controls for the two ends of a range. On a phone, one box with its name and both ends. */
const Range = ({
  label,
  short,
  on,
  problem,
  children,
}: {
  label: string;
  short: string;
  on: boolean;
  problem: string | false;
  children: ReactNode;
}) => (
  <div role="group" aria-label={label} className="col-span-6 min-w-0 text-sm sm:col-span-1">
    <p aria-hidden className="mb-1.5 max-sm:hidden">
      {label}
    </p>
    <div className="range" data-on={on}>
      <span aria-hidden className="text-muted sm:hidden">
        {short}
      </span>
      {children}
    </div>
    <p aria-live="polite" className="text-loss">
      {problem && <span className="mt-1 block">{problem}</span>}
    </p>
  </div>
);

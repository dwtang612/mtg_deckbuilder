"use client";

import { useState, type FormEvent } from "react";
import { addCopy, ApiError, removeCopy, setPrice, type Entry } from "@/lib/api";
import {
  conditionName,
  finishName,
  gain,
  gainColor,
  languageName,
  parsePrice,
  plural,
  usd,
} from "@/lib/format";
import { fade } from "@/lib/fade";
import { Dialog } from "./dialog";
import { Notice } from "./notice";

/** One entry: its details, how many copies you own, and what you paid. */
export function EntryDialog({
  entry,
  onClose,
  onChanged,
}: {
  entry: Entry;
  onClose: () => void;
  /** Brings the entry up to date; the buttons stay off until it is. */
  onChanged: () => Promise<void>;
}) {
  const [price, setPriceText] = useState(entry.paid_each_usd?.toFixed(2) ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, closeAfter = false) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (closeAfter) fade(onClose);
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function savePrice(event: FormEvent) {
    event.preventDefault();
    const parsed = parsePrice(price);
    if (price.trim() && parsed === null) {
      setError("Enter a price in dollars, such as 1.29.");
      return;
    }
    void run(() => setPrice(entry, parsed));
  }

  const facts: [string, string][] = [
    ["Printing", `${entry.set_name}, ${entry.code}`],
    ["Finish", finishName(entry.finish)],
    ["Condition", conditionName(entry.condition)],
    ["Language", languageName(entry.language)],
    ["Price today", usd(entry.price_usd)],
  ];
  const last = entry.quantity === 1;
  const unpriced = entry.quantity - entry.paid_copies;
  // The field shows a rounded average, so saving it untouched would alter the true total.
  const unchanged = unpriced === 0 && price === entry.paid_each_usd?.toFixed(2);

  return (
    <Dialog wide title={entry.name} onClose={onClose}>
      <div className="mt-6 grid gap-8 sm:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] sm:gap-10">
        {entry.image_normal && (
          <img
            src={entry.image_normal}
            alt=""
            width={488}
            height={680}
            className="mx-auto w-64 self-start rounded-[4.5%] sm:w-full"
          />
        )}
        <div className="min-w-0 space-y-6">
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            {entry.gain_usd !== null && (
              <div className="contents">
                <dt className="text-muted">Gain</dt>
                <dd className={gainColor(entry.gain_usd)}>
                  {gain(entry.gain_usd)}
                  {unpriced > 0 && ` on ${plural(entry.paid_copies, "copy", "copies")}`}
                </dd>
              </div>
            )}
          </dl>
          <div>
            <p className="text-sm">Copies</p>
            <div className="mt-2 flex items-center gap-3">
              <button
                className={`button ${last ? "button_danger" : "px-4"}`}
                disabled={busy}
                aria-label={last ? undefined : "Remove one copy"}
                onClick={() => run(() => removeCopy(entry), last)}
              >
                {last ? "Remove from collection" : "−"}
              </button>
              <span className="min-w-8 text-center text-lg tabular-nums" aria-live="polite">
                {entry.quantity}
              </span>
              <button
                className="button px-4"
                disabled={busy}
                aria-label="Add one copy"
                onClick={() => run(() => addCopy(entry))}
              >
                +
              </button>
            </div>
          </div>
          <form onSubmit={savePrice}>
            <label className="block text-sm" htmlFor="paid_each">
              {entry.quantity === 1 ? "What you paid" : "What you paid for each copy"}
            </label>
            <div className="mt-2 flex gap-3">
              <input
                id="paid_each"
                className="field max-w-36"
                inputMode="decimal"
                placeholder="Not recorded"
                value={price}
                onChange={(e) => setPriceText(e.target.value)}
              />
              <button className="button" disabled={busy || unchanged}>
                Save price
              </button>
            </div>
            <p className="mt-2 text-sm text-muted">
              {unpriced > 0 && entry.paid_copies > 0
                ? `${plural(unpriced, "copy has", "copies have")} no price yet. Saving sets all ${entry.quantity}.`
                : entry.quantity > 1
                  ? `Saving sets all ${entry.quantity} copies. Leave it empty if you do not know.`
                  : "Leave it empty if you do not know."}
            </p>
          </form>
          {error && <Notice tone="error">{error}</Notice>}
        </div>
      </div>
    </Dialog>
  );
}

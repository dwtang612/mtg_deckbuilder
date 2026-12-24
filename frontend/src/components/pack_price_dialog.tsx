"use client";

import { useState } from "react";
import { ApiError, clearPrices, type Totals } from "@/lib/api";
import { fade } from "@/lib/fade";
import { plural, usd } from "@/lib/format";
import { CARDS_PER_PACK, PACK_CARD, PACK_USD } from "@/lib/pack";
import { Dialog } from "./dialog";
import { Notice } from "./notice";

/** Counts every card as from a pack, after showing what that does to the total. */
export function PackPriceDialog({
  totals,
  exporting,
  onExport,
  onClose,
  onDone,
}: {
  totals: Totals;
  exporting: boolean;
  onExport: () => Promise<boolean>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      await clearPrices();
      fade(onDone);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The prices could not be changed.");
      setBusy(false);
    }
  }

  return (
    <Dialog title="Set all to pack price?" onClose={onClose}>
      <p className="mt-4 leading-relaxed text-muted">
        {plural(totals.paid_copies, "copy has a price of its own", "copies have a price of their own")}
        . This forgets {totals.paid_copies === 1 ? "it" : "them"}, and counts every card as from a
        pack: {PACK_CARD} each, 1/{CARDS_PER_PACK} of a ${PACK_USD} pack. Cards you bought single can
        be given their price again, one by one.
      </p>
      <dl className="mt-5 grid grid-cols-2 gap-6 border-y border-line py-5">
        <div>
          <dt className="text-sm text-muted">Paid now</dt>
          <dd className="text-xl tabular-nums">{usd(totals.paid_usd)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Paid after</dt>
          <dd className="text-xl tabular-nums">
            {usd((totals.copies * PACK_USD) / CARDS_PER_PACK)}
          </dd>
        </div>
      </dl>
      <p className="mt-5 leading-relaxed text-muted">
        This cannot be undone here. Export first to keep the prices: importing that file brings
        them back.
      </p>
      {error && (
        <div className="mt-5">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <button className="button button_primary" disabled={busy || exporting} onClick={apply}>
          {busy ? "Setting..." : `Set all to ${PACK_CARD}`}
        </button>
        <button
          className="button"
          disabled={busy || exporting}
          onClick={async () => {
            setError((await onExport()) ? null : "The export did not work, so nothing is saved yet.");
          }}
        >
          {exporting ? "Exporting..." : "Export a copy"}
        </button>
      </div>
    </Dialog>
  );
}

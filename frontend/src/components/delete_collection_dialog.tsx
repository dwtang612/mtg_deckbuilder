"use client";

import { useState, type FormEvent } from "react";
import { ApiError, deleteCollection, type Totals } from "@/lib/api";
import { fade } from "@/lib/fade";
import { plural } from "@/lib/format";
import { Dialog } from "./dialog";
import { Notice } from "./notice";

/** Deletes every card in the collection, after a typed confirmation. The account stays. */
export function DeleteCollectionDialog({
  totals,
  exporting,
  onExport,
  onClose,
  onDeleted,
}: {
  totals: Totals;
  exporting: boolean;
  onExport: () => Promise<boolean>;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toLowerCase() === "delete";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setError(null);
    try {
      await deleteCollection();
      fade(onDeleted);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Your collection could not be deleted.");
      setBusy(false);
    }
  }

  return (
    <Dialog title="Delete your collection?" onClose={onClose}>
      <p className="mt-4 leading-relaxed text-muted">
        This removes all {plural(totals.copies, "copy", "copies")} of{" "}
        {plural(totals.cards, "card")}, with what you paid for them. It cannot be undone. Your
        account, your decks and the daily record of what your collection was worth stay.
      </p>
      <p className="mt-3 leading-relaxed text-muted">
        Export first to keep a copy: importing that file brings everything back.
      </p>
      <button
        className="button mt-5"
        disabled={exporting || busy}
        onClick={async () => {
          setError((await onExport()) ? null : "The export did not work, so nothing is saved yet.");
        }}
      >
        {exporting ? "Exporting..." : "Export a copy"}
      </button>
      <form onSubmit={submit} className="mt-6 space-y-4 border-t border-line pt-6">
        <label className="block space-y-1.5 text-sm">
          <span>Type &quot;delete&quot; to confirm</span>
          <input
            className="field"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <button className="button button_danger" disabled={busy || exporting || !ready}>
          {busy ? "Deleting..." : "Delete my collection"}
        </button>
      </form>
    </Dialog>
  );
}

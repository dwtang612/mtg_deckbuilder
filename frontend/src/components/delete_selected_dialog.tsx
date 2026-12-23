"use client";

import { useState } from "react";
import { ApiError, deleteEntries, type Entry } from "@/lib/api";
import { fade } from "@/lib/fade";
import { finishName, plural } from "@/lib/format";
import { Dialog } from "./dialog";
import { Notice } from "./notice";

/** Names what is about to go, then deletes it: every copy of each chosen entry. */
export function DeleteSelectedDialog({
  entries,
  onClose,
  onDeleted,
}: {
  entries: Entry[];
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copies = entries.reduce((n, e) => n + e.quantity, 0);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteEntries(entries);
      fade(onDeleted);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The cards could not be deleted.");
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Delete ${plural(copies, "copy", "copies")}?`} onClose={onClose}>
      <p className="mt-4 leading-relaxed text-muted">
        They leave your collection, with what you paid for them. This cannot be undone.
      </p>
      <ul className="mt-5 max-h-64 space-y-2 overflow-y-auto border-y border-line py-4 text-sm">
        {entries.map((e) => (
          <li key={`${e.scryfall_id} ${e.finish} ${e.condition} ${e.language}`}>
            {e.quantity} × {e.name}{" "}
            <span className="text-muted">
              {e.code}, {finishName(e.finish).toLowerCase()}
            </span>
          </li>
        ))}
      </ul>
      {error && (
        <div className="mt-5">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <button className="button button_danger" disabled={busy} onClick={remove}>
          {busy ? "Deleting..." : `Delete ${plural(copies, "copy", "copies")}`}
        </button>
        <button className="button" disabled={busy} onClick={() => fade(onClose)}>
          Keep them
        </button>
      </div>
    </Dialog>
  );
}

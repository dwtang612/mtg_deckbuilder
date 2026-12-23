"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, checkDeck, type DeckReport } from "@/lib/api";
import {
  coverOf,
  DECK_FORMATS,
  deckTitle,
  deleteDeck,
  listProblem,
  recordCheck,
  saveDeck,
  type SavedDeck,
} from "@/lib/decks";
import { DECK_ADVICE } from "@/lib/config";
import { DeckAdvice } from "./deck_advice";
import { DeckResult } from "./deck_result";
import { Dialog } from "./dialog";
import { Notice } from "./notice";

const EXAMPLE = "Commander\n1 Atraxa, Praetors' Voice\n\nDeck\n1 Sol Ring\n1 Arcane Signet\n...";

/** One deck: its list on one side, and what the check found on the other. */
export function DeckEditor({ id, saved }: { id: string; saved: SavedDeck | undefined }) {
  const router = useRouter();
  const [draft, setDraft] = useState({
    name: saved?.name ?? "",
    format: saved?.format ?? "commander",
    text: saved?.text ?? "",
  });
  // What was last sent to be checked. A saved deck is checked on opening: bans change.
  const [asked, setAsked] = useState(() => (saved && !listProblem(saved.text) ? draft : null));
  const [settled, setSettled] = useState<typeof asked>(null);
  const [found, setFound] = useState<{ report: DeckReport; from: typeof draft } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const result = useRef<HTMLDivElement>(null);

  const checking = asked !== settled;
  const changed = found && (found.from.text !== draft.text || found.from.format !== draft.format);

  useEffect(() => {
    if (!asked) return;
    const controller = new AbortController();
    checkDeck(asked.text.trimEnd(), asked.format, controller.signal)
      .then((report) => {
        setFound({ report, from: asked });
        setError(null);
        setSettled(asked);
        recordCheck(id, asked.text, report);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setError(e instanceof ApiError ? e.message : "The deck could not be checked.");
        setSettled(asked);
      });
    return () => controller.abort();
  }, [asked, id]);

  /** Saved as it is typed, so nothing is lost by leaving the page. */
  function edit(change: Partial<typeof draft>) {
    const next = { ...draft, ...change };
    setDraft(next);
    if (!saved && !next.text.trim()) return; // nothing worth keeping yet
    setKept(saveDeck({ id, ...next }));
    if (!saved) window.history.replaceState(null, "", `?deck=${id}`);
  }

  function check(event: FormEvent) {
    event.preventDefault();
    const problem = listProblem(draft.text);
    setError(problem);
    if (!problem) setAsked({ ...draft });
    // On a small screen the answer is below the list, out of sight.
    if (!window.matchMedia("(min-width: 64rem)").matches) result.current?.scrollIntoView();
  }

  const cover = found ? coverOf(found.report.cards) : (saved?.cover ?? null);
  const title = deckTitle({ name: draft.name, cover });
  return (
    <>
      <Link href="/decks/" className="link text-sm">
        All decks
      </Link>
      <h1 className="mt-2 title break-words">
        {title}
      </h1>
      <div className="mt-6 grid gap-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <form onSubmit={check} className="space-y-4">
          <label className="block text-sm">
            Name
            <input
              className="field mt-1.5"
              maxLength={100}
              placeholder={cover?.name ?? "Optional"}
              value={draft.name}
              onChange={(e) => edit({ name: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            Format
            <select
              className="field mt-1.5"
              value={draft.format}
              onChange={(e) => edit({ format: e.target.value })}
            >
              {Object.entries(DECK_FORMATS).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Decklist
            <textarea
              className="field mt-1.5 h-64 resize-y py-2 leading-relaxed lg:h-[28rem]"
              placeholder={EXAMPLE}
              spellCheck={false}
              value={draft.text}
              onChange={(e) => edit({ text: e.target.value })}
            />
          </label>
          <button className="button button_primary w-full" disabled={checking}>
            {checking ? "Checking..." : "Check deck"}
          </button>
          {kept ? (
            <p className="text-sm text-muted">Kept in this browser as you type.</p>
          ) : (
            <Notice tone="error">
              This browser is not saving the deck. Copy the list before you leave.
            </Notice>
          )}
          {saved && (
            <button
              type="button"
              className="min-h-10 text-sm text-muted hover:text-loss"
              onClick={() => setDeleting(true)}
            >
              Delete deck
            </button>
          )}
        </form>
        <div ref={result} className="min-h-screen min-w-0 space-y-8 lg:min-h-0">
          {error && <Notice tone="error">{error}</Notice>}
          {changed && !checking && (
            <Notice tone="info">The list has changed since this check. Check it again.</Notice>
          )}
          {found ? (
            <DeckResult report={found.report}>
              {DECK_ADVICE && found.report.valid && !changed && (
                <DeckAdvice
                  key={`${found.from.format} ${found.from.text}`}
                  id={id}
                  title={title}
                  list={found.from}
                  cards={found.report.cards}
                  answers={saved?.answers}
                />
              )}
            </DeckResult>
          ) : (
            !error && (
              <p className="max-w-md leading-relaxed text-muted">
                {checking
                  ? "Laying out your deck..."
                  : "Paste a list exported from Moxfield, Archidekt, ManaBox or MTG Arena. Put your commander under a line that says Commander."}
              </p>
            )
          )}
        </div>
      </div>
      {deleting && (
        <Dialog title="Delete this deck?" onClose={() => setDeleting(false)}>
          <p className="mt-4 text-muted">It is kept nowhere else, so this cannot be undone.</p>
          <button
            className="button button_danger mt-6"
            onClick={() => {
              if (deleteDeck(id)) router.replace("/decks/");
            }}
          >
            Delete deck
          </button>
        </Dialog>
      )}
    </>
  );
}

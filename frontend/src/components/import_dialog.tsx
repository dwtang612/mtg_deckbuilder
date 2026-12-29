"use client";

import { useState } from "react";
import {
  ApiError,
  importCollection,
  type ImportMode,
  type ImportPrices,
  type ImportReport,
} from "@/lib/api";
import { count, plural } from "@/lib/format";
import { fade } from "@/lib/fade";
import { PACK_CARD } from "@/lib/pack";
import { Dialog } from "./dialog";
import { Notice } from "./notice";

const MAX_BYTES = 8_000_000; // the API's limit

/** Choose a file, see what it would change, then apply it. Nothing is saved before that. */
export function ImportDialog({
  hasCollection,
  onClose,
  onImported,
}: {
  hasCollection: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<ImportMode>("replace");
  const [prices, setPrices] = useState<ImportPrices>("auto");
  const [report, setReport] = useState<ImportReport | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(
    nextFile: File,
    nextMode: ImportMode,
    nextPrices: ImportPrices,
    dryRun: boolean,
  ) {
    setBusy(true);
    setError(null);
    try {
      setReport(await importCollection(nextFile, nextMode, nextPrices, dryRun));
      if (!dryRun) {
        setDone(true);
        onImported();
      }
    } catch (e) {
      if (dryRun) setReport(null);
      setError(e instanceof ApiError ? e.message : "The file could not be read.");
    } finally {
      setBusy(false);
    }
  }

  function choose(next: File | undefined) {
    if (!next) return;
    setFile(next);
    setReport(null);
    setPrices("auto"); // each file has its own answer
    if (next.size > MAX_BYTES) setError("That file is larger than 8 MB.");
    else void run(next, mode, "auto", true);
  }

  function changeMode(next: ImportMode) {
    setMode(next);
    if (file && file.size <= MAX_BYTES) void run(file, next, prices, true);
  }

  function changePrices(next: ImportPrices) {
    setPrices(next);
    if (file) void run(file, mode, next, true);
  }

  return (
    <Dialog title={done ? "Import finished" : "Import a collection"} onClose={onClose}>
      {!done && (
        <>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Choose a CSV exported from ManaBox, Moxfield, Deckbox, Archidekt or this site. You see
            what would change before anything is saved.
          </p>
          <label className="mt-5 block space-y-1.5 text-sm">
            <span>CSV file</span>
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(e) => choose(e.target.files?.[0])}
              className="block w-full text-sm text-muted file:mr-4 file:min-h-10 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-line file:bg-transparent file:px-4 file:text-sm file:font-medium file:text-ink"
            />
          </label>
          {hasCollection && (
            <Choice
              legend="What to do with the cards you already have"
              name="mode"
              options={[
                ["replace", "Replace", "Your collection becomes exactly what the file says."],
                ["add", "Add", "The file's copies are added to the ones you have."],
              ]}
              value={mode}
              onChange={changeMode}
              disabled={busy}
            />
          )}
          {report?.prices && Boolean(report.file_prices) && (
            <Choice
              legend="What the cards cost you"
              name="prices"
              options={[
                [
                  "pack",
                  "Count these as from packs",
                  `${PACK_CARD} each. Many apps fill in the market price of the day, which is not what you paid.`,
                ],
                ["file", "Use the file's prices", "For cards you bought single and entered prices for."],
              ]}
              value={prices === "auto" ? report.prices : prices}
              onChange={changePrices}
              disabled={busy}
            />
          )}
        </>
      )}
      <div className="mt-6 space-y-5" aria-live="polite">
        {busy && <p className="text-sm text-muted">{report ? "Working..." : "Reading the file..."}</p>}
        {error && <Notice tone="error">{error}</Notice>}
        {report && <Report report={report} done={done} />}
      </div>
      {report && (
        <div className="mt-6 flex flex-wrap gap-3">
          {done ? (
            <button className="button button_primary" onClick={() => fade(onClose)}>
              See your collection
            </button>
          ) : (
            <button
              className="button button_primary"
              disabled={busy || !file || report.importing.copies === 0}
              onClick={() => file && run(file, mode, prices, false)}
            >
              Import {plural(report.importing.copies, "copy", "copies")}
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}

function Choice<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
  disabled,
}: {
  legend: string;
  name: string;
  options: readonly (readonly [T, string, string])[];
  value: T;
  onChange: (value: T) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="mt-5 space-y-3 text-sm" disabled={disabled}>
      <legend className="mb-2">{legend}</legend>
      {options.map(([option, label, hint]) => (
        <label key={option} className="flex items-start gap-3">
          <input
            type="radio"
            name={name}
            className="mt-1 accent-accent"
            checked={value === option}
            onChange={() => onChange(option)}
          />
          <span>
            {label}
            <span className="block text-muted">{hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Report({ report, done }: { report: ImportReport; done: boolean }) {
  const { changes, skipped, unused_prices: prices, importing } = report;
  const lines: [string, number][] = [
    [done ? "Added" : "To add", changes.added],
    [done ? "Changed" : "To change", changes.changed],
    [done ? "Removed" : "To remove", changes.removed],
    ["Already the same", changes.unchanged],
  ];
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-line py-5 sm:grid-cols-4">
        {lines.map(([label, n]) => (
          <div key={label}>
            <dt className="text-sm text-muted">{label}</dt>
            <dd
              className={`text-xl tabular-nums ${label.includes("emove") && n > 0 ? "text-loss" : ""}`}
            >
              {count(n)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted">
        {plural(importing.copies, "copy", "copies")} across {plural(importing.entries, "entry", "entries")}
        ; {count(importing.copies_with_price)} with a price of their own.
        {importing.copies > importing.copies_with_price &&
          ` The rest count as from a pack, at ${PACK_CARD} each.`}
      </p>
      <Rows title={`${plural(skipped.rows, "row")} skipped`} report={skipped} />
      <Rows title={`${plural(prices.rows, "price")} left out (the cards still count)`} report={prices} />
    </>
  );
}

function Rows({ title, report }: { title: string; report: ImportReport["skipped"] }) {
  if (report.rows === 0) return null;
  return (
    <details className="rounded-md border border-line text-sm">
      <summary className="px-4 py-3">{title}</summary>
      <ul className="max-h-56 space-y-3 overflow-y-auto border-t border-line px-4 py-3">
        {report.items.map((item) => (
          <li key={`${item.line} ${item.code}`}>
            Line {item.line}
            {item.name && `: ${item.name}`}
            <span className="block text-muted">{item.message}</span>
          </li>
        ))}
        {report.truncated && <li className="text-muted">Only the first 1,000 are listed.</li>}
      </ul>
    </details>
  );
}

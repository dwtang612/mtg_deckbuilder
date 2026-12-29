"use client";

import { SignInLink } from "./sign_in_link";
import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  addCopies,
  ApiError,
  getHoldings,
  getPrintings,
  type Card,
  type Finish,
  type Holdings,
  type Printing,
} from "@/lib/api";
import { cardFace } from "@/lib/card_face";
import { finishesOf, FORMATS, priceOf } from "@/lib/card_search";
import {
  conditionName,
  CONDITIONS,
  finishName,
  LANGUAGES,
  languageName,
  parsePrice,
  plural,
  usd,
} from "@/lib/format";
import type { Source } from "@/lib/pack";
import { CardPicture } from "./card_picture";
import { Dialog } from "./dialog";
import { Notice } from "./notice";
import { PaidFields } from "./paid_fields";
import { useSession } from "./session";
import { Symbols } from "./symbols";
import { usePhone } from "./use_phone";

const message = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** One card: its rules, where it is legal, and its printings to add to your collection. */
export function CardDialog({
  card,
  printingId,
  onClose,
}: {
  card: Card;
  printingId?: string;
  onClose: () => void;
}) {
  const session = useSession();
  const signedIn = session.status === "signed_in";
  const [printings, setPrintings] = useState<Printing[] | null>(null);
  const [chosen, setChosen] = useState(printingId);
  const [holdings, setHoldings] = useState<Holdings | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getPrintings(card.oracle_id, controller.signal)
      .then(setPrintings)
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(message(e, "The printings could not be loaded."));
      });
    return () => controller.abort();
  }, [card.oracle_id]);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    getHoldings(card.oracle_id, controller.signal)
      .then(setHoldings)
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(message(e, "Your copies could not be loaded."));
      });
    return () => controller.abort();
  }, [card.oracle_id, signedIn, version]);

  // Start on the printing whose picture was clicked.
  const printing =
    printings?.find((p) => p.scryfall_id === chosen) ??
    printings?.find((p) => p.images[0] === card.images[0]) ??
    printings?.[0];
  const pictured = printing?.images.some(Boolean) ? printing.images : card.images;
  const images = pictured.some(Boolean) ? pictured.filter(Boolean) : [null];

  return (
    <Dialog
      wide
      onFoot={setFoot}
      title={card.name}
      beside={
        card.mana_cost && (
          <span className="text-xl">
            <Symbols text={card.mana_cost} />
          </span>
        )
      }
      onClose={onClose}
    >
      <div className="mt-6 grid gap-8 sm:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] sm:gap-10">
        <div className="flex justify-center gap-3 self-start sm:block sm:space-y-3">
          {images.map((src, side) => (
            <CardPicture
              key={side}
              src={src}
              card={cardFace(card, side, images.length)}
              alt={side === 0 ? card.name : `${card.name}, other side`}
              className={`min-w-0 shrink sm:w-full ${images.length > 1 ? "w-44" : "w-64"}`}
            />
          ))}
        </div>
        <div className="min-w-0 space-y-6 text-sm">
          <div>
            <p className="text-muted">{card.type_line}</p>
            {card.oracle_text && (
              <p className="mt-2 leading-relaxed whitespace-pre-line">
                <Symbols text={card.oracle_text} />
              </p>
            )}
          </div>

          {error && <Notice tone="error">{error}</Notice>}
          {!printings && !error && <p className="text-muted">Finding its printings...</p>}
          {printings?.length === 0 && <p className="text-muted">No paper printing on record.</p>}

          {signedIn && holdings && <Owned name={card.name} holdings={holdings} shown={printing} />}
          {printings && printing && (
            <AddForm
              key={printing.scryfall_id}
              printings={printings}
              printing={printing}
              onChoose={setChosen}
              signedIn={signedIn}
              foot={foot}
              onAdded={() => setVersion((v) => v + 1)}
            />
          )}

          <Legality legalities={card.legalities} />
          {card.scryfall_uri && (
            <a className="link inline-block" href={card.scryfall_uri} target="_blank" rel="noreferrer">
              Rulings and more on Scryfall
            </a>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** Copies of the card in any printing, so it says whether the one pictured is among them. */
function Owned({
  name,
  holdings,
  shown,
}: {
  name: string;
  holdings: Holdings;
  shown: Printing | undefined;
}) {
  if (holdings.copies === 0) return <p className="text-muted">You do not own this card yet.</p>;
  const printings = new Set(holdings.items.map((e) => e.scryfall_id));
  return (
    <div>
      <p className="font-medium">
        You own {plural(holdings.copies, "copy", "copies")} of {name}
        {printings.size > 1 && `, across ${printings.size} printings`}
      </p>
      {shown && !printings.has(shown.scryfall_id) && (
        <p className="mt-1">None of them is the printing shown here, {shown.code}.</p>
      )}
      <ul className="mt-1 max-h-32 overflow-y-auto text-muted">
        {holdings.items.map((e) => (
          <li key={`${e.scryfall_id} ${e.finish} ${e.condition} ${e.language}`}>
            {e.quantity} × {e.code}, {finishName(e.finish).toLowerCase()},{" "}
            {conditionName(e.condition).toLowerCase()}
            {e.language !== "en" && `, ${languageName(e.language)}`}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Keyed by printing, so changing it starts from a finish that printing really has. */
function AddForm({
  printings,
  printing,
  onChoose,
  signedIn,
  foot,
  onAdded,
}: {
  printings: Printing[];
  printing: Printing;
  onChoose: (id: string) => void;
  signedIn: boolean;
  /** Where the button stands on a phone: always in reach, however long the card's text is. */
  foot: HTMLElement | null;
  onAdded: () => void;
}) {
  const phone = usePhone();
  const finishes = finishesOf(printing);
  const [finish, setFinish] = useState<Finish>(finishes[0] ?? "nonfoil");
  const [condition, setCondition] = useState("NM");
  const [language, setLanguage] = useState(printing.lang in LANGUAGES ? printing.lang : "en");
  const [quantity, setQuantity] = useState("1");
  const [source, setSource] = useState<Source>("pack");
  const [paid, setPaid] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    const copies = Number(quantity);
    if (!/^\d+$/.test(quantity.trim()) || copies < 1 || copies > 1000) {
      setResult({ tone: "error", text: "Add between 1 and 1,000 copies." });
      return;
    }
    const price = source === "single" ? parsePrice(paid) : null;
    if (source === "single" && price === null) {
      setResult({ tone: "error", text: "Enter a price in dollars, such as 1.29." });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const owned = await addCopies({
        scryfall_id: printing.scryfall_id,
        finish,
        condition,
        language,
        quantity: copies,
        paid_each: price,
      });
      setResult({
        tone: "info",
        text: `Added ${plural(copies, "copy", "copies")}. You now own ${owned} of this version.`,
      });
      setQuantity("1");
      setSource("pack");
      setPaid(""); // so the next copies never inherit this price unnoticed
      onAdded();
    } catch (e) {
      setResult({ tone: "error", text: message(e, "That did not work. Try again.") });
    } finally {
      setBusy(false);
    }
  }

  const notice = result && <Notice tone={result.tone}>{result.text}</Notice>;
  const button = (
    <button form="add_copies" className="button button_primary max-sm:min-h-11 max-sm:w-full" disabled={busy}>
      {busy ? "Adding..." : "Add to collection"}
    </button>
  );
  const atFoot = phone && foot !== null;
  return (
    <form id="add_copies" onSubmit={add} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block">
          {printings.length === 1 ? "Printing" : `Printing (${printings.length} to choose from)`}
        </span>
        <select
          className="field"
          value={printing.scryfall_id}
          onChange={(e) => onChoose(e.target.value)}
        >
          {printings.map((p) => (
            <option key={p.scryfall_id} value={p.scryfall_id}>
              {p.code}, {p.set_name}
              {p.released_at && ` (${p.released_at.slice(0, 4)})`}
            </option>
          ))}
        </select>
      </label>
      <dl className="flex flex-wrap gap-x-6 gap-y-1">
        {finishes.map((f) => (
          <div key={f} className="flex gap-2">
            <dt className="text-muted">{finishName(f)}</dt>
            <dd className="tabular-nums">{usd(priceOf(printing, f))}</dd>
          </div>
        ))}
      </dl>
      {signedIn ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className="mb-1.5 block">Finish</span>
              <select
                className="field"
                value={finish}
                onChange={(e) => setFinish(e.target.value as Finish)}
              >
                {finishes.map((f) => (
                  <option key={f} value={f}>
                    {finishName(f)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="mb-1.5 block">Condition</span>
              <select className="field" value={condition} onChange={(e) => setCondition(e.target.value)}>
                {Object.entries(CONDITIONS).map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="mb-1.5 block">Language</span>
              <select className="field" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {Object.entries(LANGUAGES).map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="mb-1.5 block">Copies</span>
              <input
                className="field"
                inputMode="numeric"
                maxLength={4}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </label>
          </div>
          <PaidFields
            source={source}
            onSource={setSource}
            price={paid}
            onPrice={setPaid}
            label="What you paid for each"
          />
          {atFoot
            ? createPortal(
                <div className="space-y-2">
                  {notice}
                  {button}
                </div>,
                foot,
              )
            : button}
        </>
      ) : (
        <p className="text-muted">
          <SignInLink className="link">Sign in</SignInLink> to add it to your collection.
        </p>
      )}
      {!atFoot && notice}
    </form>
  );
}

const STATUS: Record<string, string> = { legal: "Legal", restricted: "Restricted", banned: "Banned" };

function Legality({ legalities }: { legalities: Record<string, string> }) {
  const formats = Object.entries(FORMATS).flatMap(([format, name]) => {
    const status = legalities[format];
    return status ? [{ format, name, status }] : [];
  });
  const playable = formats.filter((f) => f.status === "legal" || f.status === "restricted");
  return (
    <details>
      <summary className="min-h-8 py-1">
        Playable in {playable.length} of {plural(formats.length, "format")}
      </summary>
      <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        {formats.map(({ format, name, status }) => (
          <div key={format} className="contents">
            <dt>{name}</dt>
            <dd className={status === "legal" ? undefined : "text-muted"}>
              {STATUS[status] ?? "Not legal"}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

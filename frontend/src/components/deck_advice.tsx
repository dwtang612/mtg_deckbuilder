"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import {
  ApiError,
  reviewDeck,
  suggestUpgrades,
  type DeckCard,
  type Review,
  type Upgrades,
} from "@/lib/api";
import { listWith, recordAnswer, saveDeck, type Answers } from "@/lib/decks";
import { parsePrice, usd } from "@/lib/format";
import { forgetKey, keyProblem, providerKey, saveKey, subscribeToKey } from "@/lib/provider_key";
import { Notice } from "./notice";

/** Claude's review of a valid deck, and its suggested upgrades, on the player's own key. */
export function DeckAdvice({
  id,
  title,
  list,
  cards,
  answers,
}: {
  id: string;
  title: string;
  list: { text: string; format: string };
  cards: DeckCard[];
  answers: Answers | undefined;
}) {
  const key = useSyncExternalStore(subscribeToKey, providerKey, () => "");
  const [busy, setBusy] = useState<"review" | "upgrades" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [goal, setGoal] = useState("");
  const [price, setPrice] = useState("");
  // Answers live with the saved deck; these are the ones from this visit, in case it is not saved.
  const [fresh, setFresh] = useState<Pick<Answers, "review" | "upgrades">>({});
  const kept = answers?.text === list.text && answers.format === list.format ? answers : undefined;
  const review = fresh.review ?? kept?.review;
  const upgrades = fresh.upgrades ?? kept?.upgrades;

  async function ask(
    what: "review" | "upgrades",
    request: () => Promise<Pick<Answers, "review" | "upgrades">>,
  ) {
    setBusy(what);
    setError(null);
    try {
      const answer = await request();
      const { text, format } = list;
      recordAnswer(id, { text, format }, answer); // kept even if the player has left this page
      setFresh((old) => ({ ...old, ...answer }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Claude's answer could not be read.");
    } finally {
      setBusy(null);
    }
  }

  const decklist = list.text.trimEnd();
  const askReview = () =>
    ask("review", async () => ({ review: await reviewDeck(key, decklist, list.format) }));
  function askUpgrades(event: FormEvent) {
    event.preventDefault();
    const limit = parsePrice(price);
    if (price.trim() && limit === null) {
      setError("Enter the most to spend on a card in dollars, such as 5 or 1.50.");
      return;
    }
    void ask("upgrades", async () => {
      const answer = await suggestUpgrades(key, {
        decklist,
        format: list.format,
        goal: goal.trim(),
        max_price_per_card: limit === null ? null : Number(limit),
      });
      return { ...answer, review: review ?? answer.review };
    });
  }

  return (
    <section aria-label="Advice from Claude" className="rounded-md border border-line p-4 sm:p-6">
      <h2 className="text-xl font-semibold">Advice from Claude</h2>
      {!key ? (
        <KeyForm />
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button className="button" disabled={busy !== null} onClick={askReview}>
              {busy === "review" ? "Reviewing..." : review ? "Review again" : "Review this deck"}
            </button>
            <button
              className="min-h-10 px-1 text-sm text-muted hover:text-ink"
              disabled={busy !== null}
              onClick={forgetKey}
            >
              Remove your key
            </button>
          </div>
          <form onSubmit={askUpgrades} className="mt-6 grid gap-4 sm:grid-cols-[1fr_9rem]">
            <label className="block text-sm">
              What would you like to improve?
              <input
                className="field mt-1.5"
                maxLength={500}
                placeholder="Optional, such as more card draw"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              Most per card
              <input
                className="field mt-1.5"
                inputMode="decimal"
                placeholder="No limit"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
            <button className="button justify-self-start" disabled={busy !== null}>
              {busy === "upgrades" ? "Finding upgrades..." : "Suggest upgrades"}
            </button>
          </form>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            Anthropic charges your key for each request. Upgrades cost more than a review: a larger
            model works through several steps.
          </p>
        </>
      )}
      <div className="mt-4 empty:hidden">
        {busy && (
          <Notice tone="info">
            Claude is working on your deck. This can take a few minutes. Keep this tab open: a
            request you walk away from is still charged.
          </Notice>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
      {upgrades && <UpgradesView upgrades={upgrades} cards={cards} title={title} list={list} />}
      {review && <ReviewView review={review} />}
    </section>
  );
}

function KeyForm() {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    const problem = keyProblem(text);
    setError(problem);
    if (!problem) saveKey(text);
  }
  return (
    <form onSubmit={submit} className="mt-3 max-w-xl space-y-4">
      <p className="text-sm leading-relaxed text-muted">
        Claude can review how this deck plays and suggest changes to it. It runs on your own
        Anthropic API key, so you pay Anthropic directly. Everything else here is free.
      </p>
      <label className="block text-sm">
        Anthropic API key
        <input
          className="field mt-1.5"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="sk-ant-..."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <p className="text-sm leading-relaxed text-muted">
        Your key is kept in this browser until you remove it or sign out. It is sent to our server
        with each request to Claude, used for that request only, and never stored there.{" "}
        <a
          className="link"
          href="https://console.anthropic.com/settings/keys"
          target="_blank"
          rel="noreferrer"
        >
          Get a key from Anthropic
        </a>
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      <button className="button button_primary">Save key</button>
    </form>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="text-sm font-medium text-muted">{title}</h4>
      <div className="mt-1.5 leading-relaxed">{children}</div>
    </div>
  );
}

const Points = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1.5 pl-5">
    {items.map((item, i) => (
      <li key={i}>{item}</li>
    ))}
  </ul>
);

const ROLES: Record<string, string> = {
  ramp: "Ramp",
  card_draw: "Card draw",
  targeted_removal: "Removal",
  board_wipe: "Board wipes",
  counterspell: "Counterspells",
  protection: "Protection",
  tutor: "Tutors",
  win_condition: "Ways to win",
};

function ReviewView({ review: { audit, dropped_card_names: dropped, model } }: { review: Review }) {
  return (
    <section aria-label="Review" className="mt-8 border-t border-line pt-6">
      <h3 className="font-sign text-lg font-semibold">Review</h3>
      <div className="mt-4 max-w-prose space-y-5 text-sm">
        <p className="text-base leading-relaxed">{audit.summary}</p>
        <Part title="Game plan">{audit.game_plan}</Part>
        {audit.strengths.length > 0 && (
          <Part title="Strengths">
            <Points items={audit.strengths} />
          </Part>
        )}
        {audit.weaknesses.length > 0 && (
          <Part title="Weaknesses">
            <Points items={audit.weaknesses} />
          </Part>
        )}
        {audit.upgrade_priorities.length > 0 && (
          <Part title="What to improve first">
            <ol className="list-decimal space-y-1.5 pl-5">
              {audit.upgrade_priorities.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ol>
          </Part>
        )}
        <Part title="What each card does for the deck">
          <dl className="space-y-1.5">
            {audit.roles.map(({ role, cards }) => (
              <div key={role} className="sm:grid sm:grid-cols-[8.5rem_1fr] sm:gap-3">
                <dt>
                  {ROLES[role] ?? role} <span className="text-muted tabular-nums">{cards.length}</span>
                </dt>
                <dd className="text-muted">{cards.join("; ") || "None"}</dd>
              </div>
            ))}
          </dl>
        </Part>
        <p className="text-muted">
          Written by {model}, which can be wrong.
          {dropped.length > 0 &&
            ` It counted ${dropped.join("; ")} toward a role, but not in this deck, so we left that out.`}
        </p>
      </div>
    </section>
  );
}

function UpgradesView({
  upgrades,
  cards,
  title,
  list,
}: {
  upgrades: Upgrades;
  cards: DeckCard[];
  title: string;
  list: { format: string };
}) {
  const router = useRouter();
  const [error, setError] = useState(false);
  const { add, cut, dropped, resulting_deck: result, reason, model } = upgrades;
  const imageOf = (oracleId: string) =>
    cards.find((c) => c.oracle_id === oracleId)?.card.images[0] ?? null;
  const problems = result.issues.filter((i) => !i.warning);

  /** The original deck stays as it is. */
  function saveCopy() {
    const id = crypto.randomUUID();
    const name = `${title.slice(0, 88)}, upgraded`;
    if (saveDeck({ id, name, format: list.format, text: listWith(cards, cut, add) }))
      router.push(`/decks/?deck=${id}`);
    else setError(true);
  }

  return (
    <section aria-label="Upgrades" className="mt-8 border-t border-line pt-6">
      <h3 className="font-sign text-lg font-semibold">Upgrades</h3>
      <p className="mt-4 max-w-prose text-sm leading-relaxed">{reason}</p>
      {add.length + cut.length > 0 ? (
        <>
          <div className="mt-6 grid gap-8 md:grid-cols-2">
            <Changes title="Add">
              {add.map((c, i) => (
                <Change
                  key={i}
                  change={c}
                  image={c.card?.images[0] ?? null}
                  price={usd(c.price_usd)}
                />
              ))}
            </Changes>
            <Changes title="Cut">
              {cut.map((c, i) => (
                <Change key={i} change={c} image={imageOf(c.oracle_id)} />
              ))}
            </Changes>
          </div>
          {problems.length > 0 && (
            <div className="mt-6 text-sm">
              <p>With these changes the deck still needs work:</p>
              <Points items={problems.map((i) => i.message)} />
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <button className="button button_primary" onClick={saveCopy}>
              Save as a new deck
            </button>
            <span className="text-sm text-muted">This deck stays as it is.</span>
          </div>
          {error && (
            <div className="mt-4">
              <Notice tone="error">This browser could not save the new deck.</Notice>
            </div>
          )}
        </>
      ) : (
        <p className="mt-4 text-sm text-muted">No changes passed our check.</p>
      )}
      {dropped.length > 0 && (
        <details className="mt-6 text-sm">
          <summary className="text-muted">
            Left out because they failed our check ({dropped.length})
          </summary>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            {dropped.map((d, i) => (
              <li key={i}>
                {d.kind === "add" ? "Add" : "Cut"} {d.name}: {d.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-6 text-sm text-muted">
        Suggested by {model}. Every card added is a real one, checked against this format&apos;s
        rules.
      </p>
    </section>
  );
}

function Changes({ title, children }: { title: string; children: ReactNode[] }) {
  const id = useId();
  return (
    <div>
      <h4 id={id} className="font-medium">
        {title} <span className="text-muted">{children.length}</span>
      </h4>
      <ul aria-labelledby={id} className="mt-3 space-y-4">
        {children}
      </ul>
    </div>
  );
}

function Change({
  change: { name, quantity, reason },
  image,
  price,
}: {
  change: { name: string; quantity: number; reason: string };
  image: string | null;
  price?: string;
}) {
  return (
    <li className="flex gap-3 text-sm">
      {image && (
        <img
          src={image}
          alt=""
          loading="lazy"
          width={488}
          height={680}
          className="w-20 shrink-0 self-start rounded-[4.5%]"
        />
      )}
      <div className="min-w-0">
        <p className="font-medium">
          {quantity > 1 && `${quantity} `}
          {name} {price && <span className="font-normal text-muted tabular-nums">{price}</span>}
        </p>
        <p className="mt-1 leading-relaxed text-muted">{reason}</p>
      </div>
    </li>
  );
}

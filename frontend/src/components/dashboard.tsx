"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  ApiError,
  getDashboard,
  getMovers,
  type DashboardData,
  type Holding,
  type Movers,
  type Share,
} from "@/lib/api";
import {
  dayNumber,
  everyYear,
  longest,
  offered,
  PERIODS,
  savedPeriod,
  savePeriod,
  shorten,
  within,
  type Period,
} from "@/lib/chart";
import { conditionName, count, finishName, gain, gainColor, longDay, percent, plural, shortDay, usd } from "@/lib/format";
import { PACK_CARD } from "@/lib/pack";
import { Choice } from "./choice";
import { Notice } from "./notice";
import { BarTable, Concentration, PriceBands, YearColumns } from "./share_charts";
import { Symbols } from "./symbols";
import { ValueChart } from "./value_chart";

/** The home page of a signed-in player: everything about the collection's value on one page. */
export function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [chosen, setChosen] = useState(savedPeriod);

  useEffect(() => {
    const controller = new AbortController();
    getDashboard(controller.signal)
      .then((next) => {
        setData(next);
        setError(null);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setError(e instanceof ApiError ? e.message : "Your dashboard could not be loaded.");
      });
    return () => controller.abort();
  }, [version]);

  const full = !error && data !== null && data.totals.entries > 0;
  const history = data?.history ?? [];
  const periods = offered(history);
  // One chosen when there was more history, or by another player here, may not be on offer.
  const period = chosen && periods.includes(chosen) ? chosen : longest(history);
  const choose = (next: Period) => {
    savePeriod(next);
    setChosen(next);
  };
  return (
    <div className="dashboard">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        {full &&
          (periods.length > 1 ? (
            <Choice
              label="Period"
              options={Object.fromEntries(periods.map((p) => [p, PERIODS[p]]))}
              value={period}
              onChange={choose}
            />
          ) : (
            <p className="ml-auto text-xs text-muted">Longer periods appear as your history grows</p>
          ))}
      </div>
      {error ? (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Notice tone="error">{error}</Notice>
          <button className="button" onClick={() => setVersion((v) => v + 1)}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <p className="mt-6 text-muted">Adding up your collection...</p>
      ) : !full ? (
        <Empty />
      ) : (
        <Panels data={data} period={period} />
      )}
    </div>
  );
}

function Empty() {
  return (
    <div className="mt-6 max-w-md">
      <p className="leading-relaxed text-muted">
        Nothing to add up yet. Bring in your collection, and this page follows what it is worth from
        then on.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/collection/" className="button button_primary">
          Import a collection
        </Link>
        <Link href="/cards/" className="button">
          Add cards one by one
        </Link>
      </div>
    </div>
  );
}

const PRICE_ORDER = ["$50 and up", "$20 to $50", "$5 to $20", "$1 to $5", "$0.25 to $1", "Under $0.25", "No price"];
const SYMBOL: Record<string, string> = {
  White: "{W}", Blue: "{U}", Black: "{B}", Red: "{R}", Green: "{G}", Colorless: "{C}",
};
const capital = (r: Share) => ({ ...r, name: r.name[0]!.toUpperCase() + r.name.slice(1) });

function Panels({ data, period }: { data: DashboardData; period: Period }) {
  const { totals, breakdown } = data;
  const total = totals.value_usd;
  const days = within(data.history, period);
  const bands = PRICE_ORDER.flatMap((name) => breakdown.price.find((r) => r.name === name) ?? []);
  return (
    <>
      <Figures data={data} period={period} />
      <div className="cascade mt-px grid gap-px text-xs tabular-nums md:grid-cols-2 xl:grid-cols-12">
        <Panel title="Value against what you paid" className="md:col-span-2 xl:col-span-8">
          <History data={data} days={days} />
        </Panel>
        <Panel title={`Price changes, ${PERIODS[period]}`} className="md:col-span-2 xl:col-span-4">
          <PriceChanges period={period} />
        </Panel>
        <Panel title="Sets" className="xl:col-span-4">
          <BarTable label="Set" rows={shorten(breakdown.set, 9)} total={total} />
        </Panel>
        <Panel title="Price bands" className="xl:col-span-3">
          <PriceBands rows={bands} copies={totals.copies} total={total} />
        </Panel>
        <Panel title="Concentration" className="xl:col-span-3">
          {data.concentration.length > 0 ? (
            <Concentration shares={data.concentration} />
          ) : (
            <p className="text-muted">None of your cards has a price today.</p>
          )}
        </Panel>
        <Panel title="Release years" className="xl:col-span-2">
          <YearColumns years={everyYear(breakdown.year)} />
        </Panel>
        <Panel title="Colors" className="xl:col-span-3">
          <BarTable
            label="Color"
            rows={breakdown.color}
            total={total}
            icon={(r) => (
              <span aria-hidden className="mr-1.5 inline-block w-4 text-center">
                {SYMBOL[r.name] && <Symbols text={SYMBOL[r.name]!} />}
              </span>
            )}
          />
        </Panel>
        <Panel title="Card types" className="xl:col-span-3">
          <BarTable label="Type" rows={breakdown.type} total={total} />
        </Panel>
        <Panel title="Rarity" className="xl:col-span-3">
          <BarTable label="Rarity" rows={breakdown.rarity.map(capital)} total={total} />
        </Panel>
        <Panel title="Finish and condition" className="xl:col-span-3">
          <div className="space-y-3">
            <BarTable label="Finish" rows={breakdown.finish.map(capital)} total={total} />
            <BarTable
              label="Condition"
              rows={breakdown.condition.map((r) => ({ ...r, name: conditionName(r.name) }))}
              total={total}
            />
          </div>
        </Panel>
        <Panel title="Most valuable cards" className="md:col-span-2 xl:col-span-8">
          <TopCards rows={data.top_cards} total={total} />
        </Panel>
        <Panel title="Best and worst buys" className="md:col-span-2 xl:col-span-4">
          {data.best_buys.length + data.worst_buys.length === 0 ? (
            <p className="leading-relaxed text-muted">
              The cards worth the most above and below what they cost you appear here. One bought
              single needs its own price; every other counts as {PACK_CARD}, from a pack.
            </p>
          ) : (
            <Changes
              up={{ title: "Best buys", rows: data.best_buys.map(buy) }}
              down={{ title: "Worst buys", rows: data.worst_buys.map(buy) }}
              from="Paid"
            />
          )}
        </Panel>
      </div>
    </>
  );
}

// Each panel draws its own hairline, so the page reads as one ruled sheet instead of boxes.
const RULED = "shadow-[0_0_0_1px_var(--color-line)]";

function Panel({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={`min-w-0 bg-panel p-4 ${RULED} ${className}`}>
      <h2 className="mb-3 font-sans text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Figures({ data: { totals, stats, history }, period }: { data: DashboardData; period: Period }) {
  const days = within(history, period);
  const [first, last] = [days[0], days.at(-1)];
  const compared = first && last && first !== last;
  const change = compared ? last.value_usd - first.value_usd : null;
  const bought = compared ? last.paid_usd - first.paid_usd : 0;
  const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;
  return (
    <dl className="mt-5 grid grid-cols-2 gap-px tabular-nums md:grid-cols-4 xl:grid-cols-8">
      <Figure
        name="Value"
        value={usd(totals.value_usd)}
        note={totals.unpriced_entries > 0 ? `${plural(totals.unpriced_entries, "entry", "entries")} without a price` : "Every entry priced"}
      />
      <Figure
        name={`Change, ${PERIODS[period]}`}
        value={change === null ? "Not yet" : gain(change)}
        // Cards bought or sold move the value too, which is neither a gain nor a loss.
        color={change === null ? "text-muted" : bought ? "" : gainColor(change)}
        note={
          change === null
            ? "Needs two recorded days"
            : bought
              ? `${gain(bought)} in what you paid`
              : first!.value_usd > 0
                ? `${signed((change / first!.value_usd) * 100)} since ${shortDay(first!.day)}`
                : `Since ${shortDay(first!.day)}`
        }
      />
      <Figure
        name="Gain"
        value={totals.gain_usd === null ? "Unknown" : gain(totals.gain_usd)}
        color={totals.gain_usd === null ? "text-muted" : gainColor(totals.gain_usd)}
        note={
          totals.gain_usd === null
            ? "No card has a price today"
            : stats.gain_percent === null
              ? "Against what you paid"
              : `${signed(stats.gain_percent)} on what you paid`
        }
      />
      <Figure
        name="Paid"
        value={usd(totals.paid_usd)}
        note={totals.paid_copies === totals.copies ? "Every copy bought single" : `${count(totals.copies - totals.paid_copies)} from packs, at ${PACK_CARD}`}
      />
      <Figure name="Copies" value={count(totals.copies)} note={`Of ${plural(totals.cards, "card")}`} />
      <Figure name="Average copy" value={usd(stats.average_usd)} note="Among priced copies" />
      <Figure name="Median copy" value={usd(stats.median_usd)} note="Half are worth less" />
      <Figure
        name="Top 10"
        value={stats.top_share === null ? "No price" : percent(stats.top_share)}
        note="Of the whole value"
      />
    </dl>
  );
}

function Figure({ name, value, note, color = "" }: { name: string; value: string; note: string; color?: string }) {
  return (
    <div className={`min-w-0 bg-panel p-4 ${RULED}`}>
      <dt className="text-xs text-muted">{name}</dt>
      <dd className={`mt-1 text-xl font-semibold tracking-tight ${color}`}>{value}</dd>
      <dd className="mt-0.5 text-xs text-muted">{note}</dd>
    </div>
  );
}

function History({ data: { history }, days }: { data: DashboardData; days: DashboardData["history"] }) {
  const first = history[0];
  if (!first || history.length === 1)
    return (
      <p className="max-w-prose leading-relaxed text-muted">
        {first
          ? `Recording began on ${longDay(first.day)}, at ${usd(first.value_usd)}. The line starts with the second day.`
          : "We save what your collection is worth once a day. The first day appears here after the next daily update."}
      </p>
    );
  return <ValueChart days={days} />;
}

function PriceChanges({ period }: { period: Period }) {
  const [movers, setMovers] = useState<Movers | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getMovers(period, controller.signal)
      .then((next) => {
        setMovers(next);
        setError(null);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setError(e instanceof ApiError ? e.message : "The price changes could not be loaded.");
      });
    return () => controller.abort();
  }, [period]);

  if (error) return <Notice tone="error">{error}</Notice>;
  // The heading already names the new period: never show the old one's prices under it.
  if (movers?.days !== Number(period)) return <p className="text-muted">Comparing prices...</p>;
  const { gainers, losers } = movers;
  if (gainers.length + losers.length === 0)
    return <p className="leading-relaxed text-muted">{nothingYet(movers)}</p>;
  return (
    <Changes
      up={{ title: "Gainers", rows: gainers.map((m) => ({ ...m, from: m.before_usd, change: m.change_usd })) }}
      down={{ title: "Losers", rows: losers.map((m) => ({ ...m, from: m.before_usd, change: m.change_usd })) }}
      from="Was"
    />
  );
}

function nothingYet({ first_day, days }: Movers): string {
  if (!first_day) return "We save the prices of your cards once a week, starting with the next daily update.";
  const ready = new Date((dayNumber(first_day) + days) * 86_400_000).toISOString().slice(0, 10);
  return ready > new Date().toISOString().slice(0, 10)
    ? `We began saving the prices of your cards on ${longDay(first_day)}, so this comparison starts on ${longDay(ready)}.`
    : "None of your cards changed in price.";
}

interface Change {
  scryfall_id: string;
  name: string;
  code: string;
  finish: Holding["finish"];
  copies: number;
  from: number;
  price_usd: number;
  change: number;
}
const buy = (h: Holding): Change => ({ ...h, from: h.paid_each_usd!, change: h.gain_usd! });

const NUMBER = "py-1 pl-3 text-right whitespace-nowrap";
const WORD = "py-1 pl-3 text-left whitespace-nowrap";

/** Two short lists in one table, so their columns line up. */
function Changes({ up, down, from }: Record<"up" | "down", { title: string; rows: Change[] }> & { from: string }) {
  return (
    <table className="w-full">
      <thead className="text-muted">
        <tr>
          <th className="pb-1.5 text-left font-normal">{up.title}</th>
          <th className="pb-1.5 text-right font-normal">{from}</th>
          <th className="pb-1.5 text-right font-normal">Now</th>
          <th className="pb-1.5 text-right font-normal">Total</th>
        </tr>
      </thead>
      {[up, down].map(({ title, rows }, i) => (
        <tbody key={title} aria-label={title}>
          {i === 1 && (
            <tr>
              <th colSpan={4} className="pt-3 pb-1.5 text-left font-normal text-muted">
                {title}
              </th>
            </tr>
          )}
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="py-1 text-muted">
                No card
              </td>
            </tr>
          )}
          {rows.map((r, n) => (
            <tr key={n}>
              <td className="w-full max-w-0 truncate py-1" title={`${r.name}, ${r.code}`}>
                <CardLink name={r.name} />{" "}
                <span className="text-muted">
                  {r.code}
                  {r.finish !== "nonfoil" && ` ${finishName(r.finish).toLowerCase()}`}
                  {r.copies > 1 && ` x${r.copies}`}
                </span>
              </td>
              <td className={`${NUMBER} text-muted`}>{usd(r.from)}</td>
              <td className={NUMBER}>{usd(r.price_usd)}</td>
              <td className={`${NUMBER} font-medium ${gainColor(r.change)}`}>{gain(r.change)}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

const CardLink = ({ name }: { name: string }) => (
  <Link href={`/cards/?q=${encodeURIComponent(name)}`} className="font-medium underline-offset-4 hover:underline">
    {name}
  </Link>
);

function TopCards({ rows, total }: { rows: Holding[]; total: number }) {
  if (rows.length === 0) return <p className="text-muted">None of your cards has a price today.</p>;
  const wide = "hidden sm:table-cell";
  return (
    <table aria-label="Most valuable cards" className="w-full">
      <thead className="text-muted">
        <tr>
          <th className="pb-1.5 text-left font-normal">Card</th>
          <th className={`pb-1.5 pl-3 text-left font-normal ${wide}`}>Printing</th>
          <th className={`pb-1.5 pl-3 text-left font-normal ${wide}`}>Finish</th>
          <th className={`pb-1.5 pl-3 text-left font-normal ${wide}`}>Condition</th>
          <th className="pb-1.5 pl-3 text-right font-normal">Copies</th>
          <th className="pb-1.5 pl-3 text-right font-normal">Price</th>
          <th className={`pb-1.5 pl-3 text-right font-normal whitespace-nowrap ${wide}`}>Paid each</th>
          <th className="pb-1.5 pl-3 text-right font-normal">Value</th>
          <th className={`pb-1.5 pl-3 text-right font-normal ${wide}`}>%</th>
          <th className={`pb-1.5 pl-3 text-right font-normal ${wide}`}>Gain</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, n) => (
          <tr key={n} className="border-t border-line">
            <td className="w-full max-w-0 truncate py-1.5" title={`${r.name}, ${r.code}`}>
              <CardLink name={r.name} />
            </td>
            <td className={`${WORD} ${wide}`}>{r.code}</td>
            <td className={`${WORD} ${wide}`}>{finishName(r.finish)}</td>
            <td className={`${WORD} ${wide}`}>{r.condition}</td>
            <td className={NUMBER}>{count(r.copies)}</td>
            <td className={NUMBER}>{usd(r.price_usd)}</td>
            <td className={`${NUMBER} text-muted ${wide}`}>{r.paid_each_usd === null ? "Unknown" : usd(r.paid_each_usd)}</td>
            <td className={`${NUMBER} font-medium`}>{usd(r.value_usd)}</td>
            <td className={`${NUMBER} text-muted ${wide}`}>{percent(r.value_usd / total)}</td>
            <td className={`${NUMBER} ${wide} ${r.gain_usd === null ? "text-muted" : gainColor(r.gain_usd)}`}>
              {r.gain_usd === null ? "Unknown" : gain(r.gain_usd)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

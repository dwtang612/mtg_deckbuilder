import type { ReactNode } from "react";
import type { SharedEntry } from "@/lib/api";
import { conditionName, count, finishName, languageName, plural, usd } from "@/lib/format";
import { ahead } from "@/lib/trades";
import { CardPicture } from "./card_picture";

type Shown = Omit<SharedEntry, "value_usd">;

/** One entry in a trade: a small picture, which copy it is, and whatever belongs at its end. */
export function TradeRow({ item, note, children }: { item: Shown; note?: ReactNode; children: ReactNode }) {
  const copy = [
    item.code,
    item.finish !== "nonfoil" && finishName(item.finish),
    conditionName(item.condition),
    item.language !== "en" && languageName(item.language),
  ];
  return (
    <li className="flex items-center gap-3 py-2.5">
      <CardPicture lazy src={item.image} card={{ name: item.name }} alt="" className="w-11 shrink-0 rounded-[4.5%]" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium wrap-anywhere">{item.name}</p>
        <p className="text-xs leading-relaxed text-muted">{copy.filter(Boolean).join(", ")}</p>
        {note}
      </div>
      {children}
    </li>
  );
}

/** Copies without a price are said, never counted as worth nothing. */
export const unpricedNote = (copies: number) =>
  copies > 0 && (
    <p className="mt-1 text-xs text-muted">Not counting {plural(copies, "copy", "copies")} without a price</p>
  );

export function Balance({
  username,
  give,
  get,
  cash,
  cashFromYou,
}: {
  username: string;
  give: number;
  get: number;
  cash: number;
  cashFromYou: boolean;
}) {
  const difference = ahead(give, get, cash, cashFromYou);
  return (
    <p className="text-sm">
      <span className="font-semibold tabular-nums">
        {difference === 0
          ? "Even"
          : `${difference > 0 ? "You get" : `${username} gets`} ${usd(Math.abs(difference))} more`}
      </span>
      {cash > 0 && (
        <span className="text-muted">
          , counting {usd(cash)} in cash from {cashFromYou ? "you" : username}
        </span>
      )}
    </p>
  );
}

export const copiesAndValue = (item: Shown) => (
  <span className="shrink-0 text-right text-sm tabular-nums">
    {item.quantity > 1 && <span className="mr-2 text-muted">{count(item.quantity)} ×</span>}
    {usd(item.price_usd)}
  </span>
);

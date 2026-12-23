const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const whole = new Intl.NumberFormat("en-US");

export const usd = (amount: number | null) => (amount === null ? "No price" : dollars.format(amount));
/** For an axis: "$1,200", and cents only when the steps are that small. */
export const usdRound = (amount: number) =>
  Number.isInteger(amount) ? `$${whole.format(amount)}` : dollars.format(amount);

const date = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...options });
const [short, long] = [date({}), date({ year: "numeric" })];
/** "Dec 23" and "Dec 23, 2026", from a day the API recorded. */
export const shortDay = (day: string) => short.format(new Date(day));
export const longDay = (day: string) => long.format(new Date(day));

export const count = (n: number) => whole.format(n);
export const plural = (n: number, one: string, many = `${one}s`) =>
  `${count(n)} ${n === 1 ? one : many}`;

/** "+$1.50" or "-$0.42": the sign carries the meaning, so color is never the only clue. */
export function gain(amount: number): string {
  const cents = Math.round(amount * 100);
  if (cents === 0) return dollars.format(0);
  return `${cents > 0 ? "+" : "-"}${dollars.format(Math.abs(cents) / 100)}`;
}

export const gainColor = (amount: number) =>
  Math.round(amount * 100) === 0 ? "text-muted" : amount > 0 ? "text-gain" : "text-loss";

/** A part of a whole, from 0 to 1. */
export function percent(share: number): string {
  if (share > 0 && share < 0.01) return "<1%";
  return `${Math.round(share * 100)}%`;
}

/** What the API accepts for a price: dollars with at most two decimals, or null. */
export function parsePrice(text: string): string | null {
  const value = text.trim().replace(/^\$\s*/, "").replace(/,(?=\d{3}(\D|$))/g, "");
  return /^\d{1,7}(\.\d{1,2})?$/.test(value) && Number(value) <= 1_000_000 ? value : null;
}

export const FINISHES = { nonfoil: "Nonfoil", foil: "Foil", etched: "Etched" } as const;
export const finishName = (finish: keyof typeof FINISHES) => FINISHES[finish];

export const CONDITIONS: Record<string, string> = {
  NM: "Near mint",
  LP: "Lightly played",
  MP: "Moderately played",
  HP: "Heavily played",
  DMG: "Damaged",
};
export const conditionName = (code: string) => CONDITIONS[code] ?? code;

export const LANGUAGES: Record<string, string> = {
  en: "English", es: "Spanish", fr: "French", de: "German", it: "Italian", pt: "Portuguese",
  ja: "Japanese", ko: "Korean", ru: "Russian", zhs: "Simplified Chinese",
  zht: "Traditional Chinese", he: "Hebrew", la: "Latin", grc: "Ancient Greek", ar: "Arabic",
  sa: "Sanskrit", ph: "Phyrexian", qya: "Quenya", tlh: "Klingon",
};
export const languageName = (code: string) => LANGUAGES[code] ?? code;

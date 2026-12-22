const NAMED: Record<string, string> = { "½": "HALF", "∞": "INFINITY" };

/** Scryfall's icon for a symbol written the way cards write it: "{T}", "{W/U}", "{10}".
 *  Null for anything else in braces, which then stays as text. */
export function symbolUrl(symbol: string): string | null {
  const inside = /^\{([A-Z0-9/]+|½|∞)\}$/.exec(symbol)?.[1];
  const name = inside && (NAMED[inside] ?? inside.replaceAll("/", ""));
  return name ? `https://svgs.scryfall.io/card-symbols/${name}.svg` : null;
}

/** Splits rules text into symbols and the words between them. */
export const splitSymbols = (text: string): string[] =>
  text.split(/(\{[^{}]*\})/).filter((part) => part !== "");

/** The parts of a symbol written the way cards write it: "{T}" is T, "{W/U}" is W and U.
 *  Null for anything else in braces, which then stays as text. */
export function symbolParts(symbol: string): string[] | null {
  const inside = /^\{((?:[A-Z0-9]+|½|∞)(?:\/[A-Z0-9]+)*)\}$/.exec(symbol)?.[1];
  return inside ? inside.split("/") : null;
}

/** Splits rules text into symbols and the words between them. */
export const splitSymbols = (text: string): string[] =>
  text.split(/(\{[^{}]*\})/).filter((part) => part !== "");

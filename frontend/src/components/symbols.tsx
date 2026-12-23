import { splitSymbols, symbolParts } from "@/lib/symbols";

/** Rules text or a mana cost with its symbols drawn as our own round badges: the official
 *  symbols are Wizards' trademarks. A screen reader hears the code, such as "{T}". */
export function Symbols({ text }: { text: string }) {
  return splitSymbols(text).map((symbol, i) => {
    const parts = symbolParts(symbol);
    return parts ? (
      <span key={i} role="img" aria-label={symbol} className="mana">
        {parts.map((part, side) => (
          <span key={side} data-mana={part}>
            {part}
          </span>
        ))}
      </span>
    ) : (
      symbol
    );
  });
}

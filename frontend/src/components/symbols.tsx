import { splitSymbols, symbolUrl } from "@/lib/symbols";

/** Rules text or a mana cost with its symbols drawn. The code stays as the picture's text, so
 *  it is what a screen reader says, what copying gives, and what shows if a picture fails. */
export function Symbols({ text }: { text: string }) {
  return splitSymbols(text).map((part, i) => {
    const src = symbolUrl(part);
    return src ? (
      <img
        key={i}
        src={src}
        alt={part}
        className="max-w-none mana mx-px inline-block h-[1.15em] w-auto align-[-0.2em]"
      />
    ) : (
      part
    );
  });
}

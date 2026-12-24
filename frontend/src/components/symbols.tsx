"use client";

import { splitSymbols, symbolUrl } from "@/lib/symbols";
import { usePicture } from "./picture";

/** Rules text or a mana cost with its symbols drawn. The code stays as the picture's text, so
 *  it is what a screen reader says and what copying gives. */
export function Symbols({ text }: { text: string }) {
  return splitSymbols(text).map((part, i) => {
    const src = symbolUrl(part);
    return src ? <Symbol key={i} src={src} code={part} /> : part;
  });
}

function Symbol({ src, code }: { src: string; code: string }) {
  const { missing, ref, onError } = usePicture(src);
  if (missing)
    return (
      <span role="img" aria-label={code} className="plain_symbol">
        {code.slice(1, -1)}
      </span>
    );
  return (
    <img
      ref={ref}
      src={src}
      alt={code}
      onError={onError}
      className="max-w-none mana mx-px inline-block h-[1.15em] w-auto align-[-0.2em]"
    />
  );
}

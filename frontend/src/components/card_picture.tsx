"use client";

import type { CardText } from "@/lib/card_face";
import { usePicture } from "./picture";
import { Symbols } from "./symbols";

/** A card's picture, or, if Scryfall's cannot be loaded, a plain card of our own with its words. */
export function CardPicture({
  src,
  card,
  alt,
  className,
  lazy,
}: {
  src: string | null | undefined;
  card: CardText;
  /** Empty where the words are beside the picture already. */
  alt: string;
  className: string;
  lazy?: boolean;
}) {
  const { missing, ref, onError } = usePicture(src);
  if (!missing)
    return (
      <img
        ref={ref}
        src={src!}
        alt={alt}
        width={488}
        height={680}
        loading={lazy ? "lazy" : undefined}
        onError={onError}
        className={`rounded-[4.5%] ${className}`}
      />
    );
  return (
    <span
      {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}
      className={`plain_card ${className}`}
    >
      <span className="plain_card_words">
        <span className="plain_card_name">{card.name}</span>
        {card.mana_cost && (
          <span>
            <Symbols text={card.mana_cost} />
          </span>
        )}
        {card.type_line && <span className="plain_card_type">{card.type_line}</span>}
        {card.oracle_text && (
          <span className="whitespace-pre-line">
            <Symbols text={card.oracle_text} />
          </span>
        )}
      </span>
    </span>
  );
}

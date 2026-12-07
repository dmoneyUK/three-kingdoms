import { cardDefinition } from "../game/cards";
import type { Card } from "../game/model";

function suitColorClass(suit: Card["suit"]) {
  return suit === "♥" || suit === "♦" ? "red-suit" : "black-suit";
}

const MINIATURE_DISPLAY_NAME: Partial<Record<Card["kind"], string>> = {
  DrawTwo: "Some\u00adthing Out of Nothing",
  Lightning: "Light\u00adning",
  Overindulgence: "Over\u00adindulgence",
  Shadowrunner: "Shadow\u00adrunner",
  DefensiveHorse: "Shadow\u00adrunner",
};

export function CardRankSuit({ card, hand = false }: { card: Pick<Card, "rank" | "suit">; hand?: boolean }) {
  return hand
    ? <span className="corner card-rank-suit">{card.rank}<i className="card-rank-suit-glyph">{card.suit}</i></span>
    : <i className="card-rank-suit">{card.rank}<small className="card-rank-suit-glyph">{card.suit}</small></i>;
}

export function CardFace({ card, settlementCardId, harvestChoice = false, publicEffectFrameCardId, density = "full" }: {
  card: Card;
  settlementCardId?: string;
  harvestChoice?: boolean;
  publicEffectFrameCardId?: string;
  density?: "full" | "miniature";
}) {
  const definition = cardDefinition(card.kind);
  // Keep the official card name, adding only invisible discretionary breaks
  // where a long word needs to fit a genuinely small physical CardFace.
  const displayName = density === "miniature"
    ? MINIATURE_DISPLAY_NAME[card.kind] ?? definition.name
    : harvestChoice && card.kind === "Overindulgence"
      ? "Overindul\u00adgence"
      : definition.name;
  return <div className={`played-card ${card.kind.toLowerCase()} ${suitColorClass(card.suit)}`} data-card-face-density={density} data-card-title-fit={definition.name.length > 20 ? "long" : undefined} data-settlement-card-id={settlementCardId} data-public-card-effect-frame-card-id={publicEffectFrameCardId}>
    <CardRankSuit card={card} />
    <b className="card-name-mark">{displayName}</b>
    {density === "miniature" ? null : <strong>{definition.category} card</strong>}
  </div>;
}

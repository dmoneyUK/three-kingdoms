import type { CSSProperties } from "react";

export type ConcealedCardBackRole = "target-pool" | "draw" | "public-result";

export const CONCEALED_CARD_BACK_METRICS = Object.freeze({
  width: 44,
  height: 66,
  gap: 3,
});

type ConcealedCardBackStyle = CSSProperties & {
  "--concealed-card-back-width": string;
  "--concealed-card-back-height": string;
  "--concealed-card-back-gap": string;
};

export const concealedCardBackStyleVariables: ConcealedCardBackStyle = Object.freeze({
  "--concealed-card-back-width": `${CONCEALED_CARD_BACK_METRICS.width}px`,
  "--concealed-card-back-height": `${CONCEALED_CARD_BACK_METRICS.height}px`,
  "--concealed-card-back-gap": `${CONCEALED_CARD_BACK_METRICS.gap}px`,
});

/** A decorative anonymous card back. Selection and journey ownership stay in the caller. */
export function ConcealedCardBack({ backRole }: { backRole: ConcealedCardBackRole }) {
  if (backRole === "target-pool") {
    return <i className="concealed-card-back card-pool-panel__target-public-back" aria-hidden="true" />;
  }
  if (backRole === "public-result") {
    return <span
      className="concealed-card-back public-card-result-back"
      data-public-result-back="true"
      aria-hidden="true"
    />;
  }
  return <span
    className="concealed-card-back public-draw-journey-back"
    data-public-draw-back="true"
    aria-hidden="true"
  />;
}

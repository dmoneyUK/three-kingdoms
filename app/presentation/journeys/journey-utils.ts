import type { CardRect } from "./contracts";
import type { PublicCardDisplayAction } from "./contracts";



export function cardRectsMatch(left: CardRect | null, right: CardRect | null) {
  if (!left || !right) return left === right;
  const epsilon = 0.25;
  return Math.abs(left.left - right.left) < epsilon
    && Math.abs(left.top - right.top) < epsilon
    && Math.abs(left.width - right.width) < epsilon
    && Math.abs(left.height - right.height) < epsilon;
}


// Single-target and Attack/Dodge use standard Hand-card proportions; Duel uses
// the larger family-specific reveal before shrinking to its parked history.
// Match the mobile Hand CardFace dimensions so the centre reveal is plainly
// readable before it shrinks to the 48×72 parked thumbnail.
export const REVEAL_CARD = { width: 90, height: 135 };

export const DUEL_REVEAL_CARD = { width: 90, height: 135 };

export const HARVEST_MOBILE_RESPONSE_CARD = { width: 32, height: 48 };

export const STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS = 4000;

export const DUEL_REVEAL_HOLD_MS = 4000;

export const MOVE_DURATION_MS = 380;


export function rectsOverlap(a: CardRect, b: CardRect | DOMRect, gap = 0) {
  return a.left < b.left + b.width + gap && a.left + a.width > b.left - gap
    && a.top < b.top + b.height + gap && a.top + a.height > b.top - gap;
}


export function hasExactZoneTransitionClaim(action: PublicCardDisplayAction, eventId: string, cardId: string): boolean {
  const claim = action.zoneTransition;
  return action.motion?.type === "zone-transition" && action.rootEventId === eventId
    && action.motion.scopeKey === claim?.claimId
    && action.cardFace?.id === cardId && Boolean(claim?.claimId && claim.eventId === eventId
      && claim.physicalCardId === cardId && claim.h4EventId === eventId && claim.ownerId && claim.slot);
}

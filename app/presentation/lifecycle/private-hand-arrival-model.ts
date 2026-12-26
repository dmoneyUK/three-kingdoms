import type { Card } from "../../../game/model";
import { privateProofWindowContains } from "../../../game/room-safety.js";
import { PRIVATE_HAND_REVEAL_DURATION_MS } from "../../../game/private-hand.js";

export type PrivateProofClock = () => Readonly<{ lower: number; upper: number }> | null;

// Local receipt holds use elapsed time. Server proof bounds use the room clock.
export function privatePresentationNow(clock?: PrivateProofClock) {
  return clock ? performance.now() : Date.now();
}

export function privateTransferClockTime(clock: PrivateProofClock | undefined, legacyNow: number) {
  return clock ? clock()?.upper ?? Number.POSITIVE_INFINITY : legacyNow;
}

export function privateTransferInClockWindow(
  transfer: { committedAt?: number; revealUntil: number },
  bounds: ReturnType<PrivateProofClock>,
) {
  return privateProofWindowContains(bounds, transfer.committedAt, transfer.revealUntil, PRIVATE_HAND_REVEAL_DURATION_MS)
    && Boolean(bounds && bounds.upper < transfer.revealUntil);
}

export type PrivateHandArrivalTransfer = {
  transferId: string;
  cardId: string;
  committedAt?: number;
  revealUntil: number;
};

export type PrivateHandArrivalReceipt = {
  transferId: string;
  cardId: string;
  card: Card;
  proofExpiresAtWallMs: number;
  visibleSinceWallMs: number | null;
  releaseAtWallMs: number;
  committedAt?: number;
  revealUntil?: number;
};

export type PrivateHandArrivalState = {
  scopeKey: string;
  receipts: PrivateHandArrivalReceipt[];
  retiredTransferIds: string[];
};

export function privateHandArrivalScopeKey(roomCode: string, viewerId: string, instance: string | null = null) {
  return JSON.stringify(instance === null ? [roomCode, viewerId] : [roomCode, viewerId, instance]);
}

export function emptyPrivateHandArrivalState(scopeKey: string): PrivateHandArrivalState {
  return { scopeKey, receipts: [], retiredTransferIds: [] };
}

export function admitPrivateHandArrivals(state: PrivateHandArrivalState, {
  scopeKey,
  transfers,
  cards,
  serverNow,
  wallNow,
  clockBounds,
}: {
  scopeKey: string;
  transfers: readonly PrivateHandArrivalTransfer[];
  cards: readonly Card[];
  serverNow: number;
  wallNow: number;
  clockBounds?: ReturnType<PrivateProofClock>;
}): PrivateHandArrivalState {
  if (!Number.isFinite(serverNow) || !Number.isFinite(wallNow)) return state;
  const scoped = state.scopeKey === scopeKey ? state : emptyPrivateHandArrivalState(scopeKey);
  let changed = scoped !== state;
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const retired = new Set(scoped.retiredTransferIds);
  const receipts = [...scoped.receipts];
  const retiredTransferIds = new Set(scoped.retiredTransferIds);

  for (const transfer of transfers) {
    const card = cardById.get(transfer.cardId);
    if (!transfer.transferId || !transfer.cardId || !card || retired.has(transfer.transferId)
      || clockBounds !== undefined && !privateTransferInClockWindow(transfer, clockBounds)
      || !Number.isFinite(transfer.revealUntil)) continue;
    const existing = receipts.find((receipt) => receipt.transferId === transfer.transferId);
    if (existing) continue;

    // The same physical card can have a newer committed receipt after a prior
    // receipt was spent. Old callbacks must not keep or extend that identity.
    for (let index = receipts.length - 1; index >= 0; index -= 1) {
      if (receipts[index].cardId !== transfer.cardId) continue;
      retiredTransferIds.add(receipts[index].transferId);
      retired.add(receipts[index].transferId);
      receipts.splice(index, 1);
      changed = true;
    }

    const proofExpiresAtWallMs = wallNow + Math.max(0, transfer.revealUntil - serverNow);
    receipts.push({
      transferId: transfer.transferId,
      cardId: transfer.cardId,
      card,
      proofExpiresAtWallMs,
      visibleSinceWallMs: null,
      releaseAtWallMs: proofExpiresAtWallMs,
      ...(clockBounds !== undefined ? { committedAt: transfer.committedAt, revealUntil: transfer.revealUntil } : {}),
    });
    changed = true;
  }

  if (!changed) return state;
  return {
    scopeKey,
    receipts,
    retiredTransferIds: [...retiredTransferIds],
  };
}

export function markPrivateHandArrivalVisible(state: PrivateHandArrivalState, {
  scopeKey,
  transferId,
  cardId,
  handCardIds,
  wallNow,
  holdMs,
}: {
  scopeKey: string;
  transferId: string;
  cardId: string;
  handCardIds: ReadonlySet<string>;
  wallNow: number;
  holdMs: number;
}): PrivateHandArrivalState {
  if (state.scopeKey !== scopeKey || !handCardIds.has(cardId)
    || !Number.isFinite(wallNow) || !Number.isFinite(holdMs) || holdMs < 0) return state;
  let changed = false;
  const receipts = state.receipts.map((receipt) => {
    if (receipt.transferId !== transferId || receipt.cardId !== cardId
      || receipt.visibleSinceWallMs !== null || wallNow >= receipt.proofExpiresAtWallMs) return receipt;
    changed = true;
    return { ...receipt, visibleSinceWallMs: wallNow, releaseAtWallMs: wallNow + holdMs };
  });
  return changed ? { ...state, receipts } : state;
}

export function retireExpiredPrivateHandArrivals(state: PrivateHandArrivalState, wallNow: number) {
  const expired = state.receipts.filter((receipt) => wallNow >= receipt.releaseAtWallMs);
  if (!expired.length) return { state, retiredTransferIds: [] as string[] };
  const retiredTransferIds = expired.map((receipt) => receipt.transferId);
  const retired = new Set(retiredTransferIds);
  return {
    state: {
      ...state,
      receipts: state.receipts.filter((receipt) => !retired.has(receipt.transferId)),
      retiredTransferIds: [...new Set([...state.retiredTransferIds, ...retiredTransferIds])],
    },
    retiredTransferIds,
  };
}

export function activePrivateHandArrivalReceipts(
  state: PrivateHandArrivalState,
  scopeKey: string,
  hand: readonly Card[],
  wallNow: number,
) {
  if (state.scopeKey !== scopeKey) return [];
  const handCardIds = new Set(hand.map((card) => card.id));
  return state.receipts.filter((receipt) => handCardIds.has(receipt.cardId)
    && wallNow < receipt.releaseAtWallMs
    && (receipt.visibleSinceWallMs !== null || wallNow < receipt.proofExpiresAtWallMs));
}

export function selectPrivateHandDockCards({
  hand,
  pendingCardIds = [],
  genericReceipts = [],
  normalDrawCardIds = [],
}: {
  hand: readonly Card[];
  pendingCardIds?: Iterable<string>;
  genericReceipts?: readonly PrivateHandArrivalReceipt[];
  normalDrawCardIds?: Iterable<string>;
}) {
  const excluded = new Set<string>(pendingCardIds);
  for (const receipt of genericReceipts) excluded.add(receipt.cardId);
  for (const cardId of normalDrawCardIds) excluded.add(cardId);
  return hand.filter((card) => !excluded.has(card.id));
}

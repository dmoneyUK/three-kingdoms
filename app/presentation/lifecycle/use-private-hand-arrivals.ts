"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Card } from "../../../game/model";
import {
  activePrivateHandArrivalReceipts,
  admitPrivateHandArrivals,
  emptyPrivateHandArrivalState,
  markPrivateHandArrivalVisible,
  privatePresentationNow,
  privateTransferInClockWindow,
  privateHandArrivalScopeKey,
  retireExpiredPrivateHandArrivals,
  type PrivateHandArrivalState,
  type PrivateHandArrivalTransfer,
  type PrivateProofClock,
} from "./private-hand-arrival-model";

type PrivateHandArrivalScopeToken = { key: string; roomCode: string; viewerId: string; instance: string | null };

export function usePrivateHandArrivals({
  roomCode,
  viewerId,
  instance = null,
  hand,
  holdMs,
  readProofClock,
  proofClockRevision,
  onRetire,
}: {
  roomCode: string;
  viewerId: string;
  instance?: string | null;
  hand: readonly Card[];
  holdMs: number;
  readProofClock?: PrivateProofClock;
  proofClockRevision?: unknown;
  onRetire: (roomCode: string, viewerId: string, transferIds: readonly string[], instance: string | null) => void;
}) {
  const scopeKey = privateHandArrivalScopeKey(roomCode, viewerId, instance);
  const scopeToken = useMemo<PrivateHandArrivalScopeToken>(
    () => ({ key: scopeKey, roomCode, viewerId, instance }), [roomCode, scopeKey, viewerId, instance],
  );
  const [state, setState] = useState<PrivateHandArrivalState>(() => emptyPrivateHandArrivalState(scopeKey));
  const [clockNow, setClockNow] = useState(0);
  const stateRef = useRef(state);
  const handRef = useRef(hand);
  const tokenRef = useRef<PrivateHandArrivalScopeToken | null>(null);
  const onRetireRef = useRef(onRetire);

  useLayoutEffect(() => { stateRef.current = state; }, [state]);
  useLayoutEffect(() => { handRef.current = hand; }, [hand]);
  useLayoutEffect(() => { onRetireRef.current = onRetire; }, [onRetire]);

  const recordRetirement = useCallback((token: PrivateHandArrivalScopeToken, transferIds: readonly string[]) => {
    if (!transferIds.length) return;
    onRetireRef.current(token.roomCode, token.viewerId, transferIds, token.instance);
  }, []);

  useLayoutEffect(() => {
    const previousToken = tokenRef.current;
    if (previousToken && previousToken !== scopeToken) {
      const previousState = stateRef.current;
      if (previousState.scopeKey === previousToken.key) {
        recordRetirement(previousToken, previousState.receipts.map((receipt) => receipt.transferId));
      }
    }
    tokenRef.current = scopeToken;
    if (stateRef.current.scopeKey !== scopeKey) {
      const next = emptyPrivateHandArrivalState(scopeKey);
      stateRef.current = next;
      setState(next);
    }
    return () => {
      if (tokenRef.current !== scopeToken) return;
      const current = stateRef.current;
      if (current.scopeKey === scopeKey) recordRetirement(scopeToken, current.receipts.map((receipt) => receipt.transferId));
      tokenRef.current = null;
    };
  }, [recordRetirement, scopeKey, scopeToken]);

  const admit = useCallback((
    transfers: readonly PrivateHandArrivalTransfer[],
    cards: readonly Card[],
    serverNow: number,
  ) => {
    if (tokenRef.current !== scopeToken) return;
    const previous = stateRef.current;
    const clockBounds = readProofClock?.();
    if (readProofClock && !clockBounds) return;
    const wallNow = privatePresentationNow(readProofClock);
    const next = admitPrivateHandArrivals(previous, {
      scopeKey,
      transfers,
      cards,
      serverNow: clockBounds?.upper ?? serverNow,
      wallNow,
      clockBounds,
    });
    setClockNow(wallNow);
    if (next === previous) return;
    const previousRetired = new Set(previous.retiredTransferIds);
    const newlyRetired = next.retiredTransferIds.filter((transferId) => !previousRetired.has(transferId));
    stateRef.current = next;
    setState(next);
    recordRetirement(scopeToken, newlyRetired);
  }, [readProofClock, recordRetirement, scopeKey, scopeToken]);

  const markVisible = useCallback((transferId: string, cardId: string) => {
    if (tokenRef.current !== scopeToken) return;
    const previous = stateRef.current;
    const wallNow = privatePresentationNow(readProofClock);
    const receipt = previous.receipts.find((item) => item.transferId === transferId && item.cardId === cardId);
    if (readProofClock && (!receipt || !privateTransferInClockWindow({
      committedAt: receipt.committedAt, revealUntil: receipt.revealUntil ?? 0,
    }, readProofClock()))) return;
    const next = markPrivateHandArrivalVisible(previous, {
      scopeKey,
      transferId,
      cardId,
      handCardIds: new Set(handRef.current.map((card) => card.id)),
      wallNow,
      holdMs,
    });
    setClockNow(wallNow);
    if (next === previous) return;
    stateRef.current = next;
    setState(next);
  }, [holdMs, readProofClock, scopeKey, scopeToken]);

  const retireTransfers = useCallback((transferIds: readonly string[]) => {
    if (tokenRef.current !== scopeToken || transferIds.length === 0) return;
    const previous = stateRef.current;
    const retired = new Set(previous.retiredTransferIds);
    const newlyRetired = transferIds.filter((transferId) => transferId && !retired.has(transferId));
    const requested = new Set(transferIds);
    const receipts = previous.receipts.filter((receipt) => !requested.has(receipt.transferId));
    if (newlyRetired.length === 0 && receipts.length === previous.receipts.length) return;
    const next = {
      ...previous,
      receipts,
      retiredTransferIds: [...new Set([...previous.retiredTransferIds, ...transferIds])],
    };
    stateRef.current = next;
    setState(next);
    recordRetirement(scopeToken, newlyRetired);
  }, [recordRetirement, scopeToken]);

  const retireExpired = useCallback((wallNow = privatePresentationNow(readProofClock)) => {
    if (tokenRef.current !== scopeToken) return;
    setClockNow(wallNow);
    const previous = stateRef.current;
    const result = retireExpiredPrivateHandArrivals(previous, wallNow);
    if (result.state === previous) return;
    stateRef.current = result.state;
    setState(result.state);
    recordRetirement(scopeToken, result.retiredTransferIds);
  }, [readProofClock, recordRetirement, scopeToken]);

  const scopedState = state.scopeKey === scopeKey ? state : emptyPrivateHandArrivalState(scopeKey);
  const bounds = readProofClock?.();
  const receipts = readProofClock && !bounds ? []
    : activePrivateHandArrivalReceipts(scopedState, scopeKey, hand, readProofClock ? privatePresentationNow(readProofClock) : clockNow)
      .filter((receipt) => !readProofClock || receipt.visibleSinceWallMs !== null || privateTransferInClockWindow({
        committedAt: receipt.committedAt, revealUntil: receipt.revealUntil ?? 0,
      }, bounds ?? null));
  const currentCardsById = new Map(hand.map((card) => [card.id, card]));
  const arrivals = receipts.flatMap((receipt) => {
    const card = currentCardsById.get(receipt.cardId);
    return card ? [{ ...receipt, card }] : [];
  });

  useEffect(() => {
    if (!readProofClock || tokenRef.current !== scopeToken) return;
    const bounds = readProofClock();
    if (!bounds) return;
    const previous = stateRef.current;
    const now = privatePresentationNow(readProofClock);
    const expired = previous.receipts.filter((receipt) => receipt.visibleSinceWallMs === null
      && receipt.revealUntil !== undefined && bounds.upper >= receipt.revealUntil).map((receipt) => receipt.transferId);
    let changed = expired.length > 0;
    const receipts = previous.receipts.filter((receipt) => !expired.includes(receipt.transferId)).map((receipt) => {
      if (receipt.visibleSinceWallMs !== null || receipt.revealUntil === undefined) return receipt;
      const cap = now + Math.max(0, receipt.revealUntil - bounds.upper);
      if (cap >= receipt.proofExpiresAtWallMs) return receipt;
      changed = true;
      return { ...receipt, proofExpiresAtWallMs: cap, releaseAtWallMs: Math.min(receipt.releaseAtWallMs, cap) };
    });
    if (!changed) return;
    const next = { ...previous, receipts, retiredTransferIds: [...new Set([...previous.retiredTransferIds, ...expired])] };
    stateRef.current = next;
    setState(next);
    recordRetirement(scopeToken, expired);
  }, [proofClockRevision, readProofClock, recordRetirement, scopeToken]);

  useEffect(() => {
    if (scopedState.receipts.length === 0) return;
    const dueAt = Math.min(...scopedState.receipts.map((receipt) => receipt.releaseAtWallMs));
    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      const remaining = dueAt - privatePresentationNow(readProofClock);
      if (remaining <= 0) {
        retireExpired();
        return;
      }
      timer = setTimeout(() => {
        if (privatePresentationNow(readProofClock) < dueAt) arm();
        else retireExpired();
      }, remaining);
    };
    arm();
    return () => { if (timer) clearTimeout(timer); };
  }, [readProofClock, retireExpired, scopedState]);

  useEffect(() => {
    const reconcile = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") retireExpired();
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", reconcile);
    if (typeof window !== "undefined") window.addEventListener("focus", reconcile);
    return () => {
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", reconcile);
      if (typeof window !== "undefined") window.removeEventListener("focus", reconcile);
    };
  }, [retireExpired]);

  return { arrivals, admit, markVisible, retireTransfers };
}

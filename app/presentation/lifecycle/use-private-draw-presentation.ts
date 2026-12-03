"use client";

import { useRef, useState } from "react";
import type { Card } from "../../../game/model";
import { baselineHand } from "../../../game/private-hand.js";
import type { GameEvent } from "../../room-session/room-contracts";
import { usePrivateHandArrivals } from "./use-private-hand-arrivals";

export type NormalDrawPresentationState = {
  roomCode: string;
  viewerId: string;
  eventId: string;
  cards: Card[];
  transferIds: string[];
  expiresAtWallMs: number;
  visibleSinceMs: number | null;
};

export type PrivateDrawPresentationState = {
  playerId: string;
  normalDraw: NormalDrawPresentationState | null;
};

export type NormalDrawPresentationUpdate = NormalDrawPresentationState | null
  | ((current: NormalDrawPresentationState | null) => NormalDrawPresentationState | null);

export function withNormalDrawPresentation(state: PrivateDrawPresentationState, update: NormalDrawPresentationUpdate) {
  const normalDraw = typeof update === "function" ? update(state.normalDraw) : update;
  return state.normalDraw === normalDraw ? state : { ...state, normalDraw };
}

function privateHandTransferScope(roomCode: string, playerId: string) {
  return `wtk:private-hand-arrivals:v1:${roomCode}:${playerId}`;
}

export function readSeenPrivateHandTransfers(roomCode: string, playerId: string) {
  try {
    if (typeof window === "undefined") return new Set<string>();
    const raw = window.sessionStorage.getItem(privateHandTransferScope(roomCode, playerId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : []);
  } catch { return new Set<string>(); }
}

export function rememberPrivateHandTransfers(roomCode: string, playerId: string, ids: readonly string[]) {
  try {
    if (typeof window === "undefined" || !ids.length) return;
    const key = privateHandTransferScope(roomCode, playerId);
    const existing = readSeenPrivateHandTransfers(roomCode, playerId);
    for (const id of ids) existing.add(id);
    window.sessionStorage.setItem(key, JSON.stringify([...existing].slice(-500)));
  } catch { /* A blocked session store must not prevent the private Hand update. */ }
}

export function privateHandTimelineEvents(timeline: readonly GameEvent[]) {
  return timeline.flatMap((event) => event.type === "card" ? [event] : []);
}

type KnownPrivateHandCards = { roomCode: string; baseline: ReturnType<typeof baselineHand> };

export function usePrivateDrawPresentationState(playerId: string) {
  return useState<PrivateDrawPresentationState>({ playerId, normalDraw: null });
}

// D22.31 retains the original render-time baseline-ref initializer at this exact hook slot.
// Its room reset and server-clock fallback must stay synchronous with the existing GameRoom render.
/* eslint-disable react-hooks/refs, react-hooks/purity */
export function useKnownPrivateHandCards({
  roomCode,
  viewerId,
  hand,
  privateHandEvents,
  serverNow,
}: {
  roomCode: string;
  viewerId: string;
  hand: readonly Card[];
  privateHandEvents: readonly GameEvent[];
  serverNow: number | undefined;
}) {
  const knownHandCards = useRef<KnownPrivateHandCards | null>(null);
  if (!knownHandCards.current || knownHandCards.current.roomCode !== roomCode) {
    knownHandCards.current = { roomCode, baseline: baselineHand(viewerId, hand, privateHandEvents, {
      now: serverNow ?? Date.now(),
      seenTransferIds: readSeenPrivateHandTransfers(roomCode, viewerId),
    }) };
  }
  return knownHandCards;
}
/* eslint-enable react-hooks/refs, react-hooks/purity */

export function usePrivateHandArrivalAdapter({
  roomCode,
  viewerId,
  hand,
  privateHandEvents,
  serverNow,
  holdMs,
}: {
  roomCode: string;
  viewerId: string;
  hand: readonly Card[];
  privateHandEvents: readonly GameEvent[];
  serverNow: number | undefined;
  holdMs: number;
}) {
  // Keep the adapter input bounded and explicit even though the canonical arrival hook only needs its original four values.
  void privateHandEvents;
  void serverNow;
  return usePrivateHandArrivals({
    roomCode,
    viewerId,
    hand,
    holdMs,
    onRetire: rememberPrivateHandTransfers,
  });
}

export type PrivateDrawArrivalFace = { transferId: string; cardId: string };

type PrivateDrawStageElement = Pick<HTMLElement, "isConnected" | "getClientRects" | "querySelectorAll">;
type PrivateDrawFaceStyle = Pick<CSSStyleDeclaration, "display" | "visibility" | "opacity">;

export function visiblePrivateDrawArrivalReceipts({
  stage,
  arrivals,
  unobservedArrivals,
  viewportWidth,
  viewportHeight,
  getComputedStyle,
}: {
  stage: PrivateDrawStageElement;
  arrivals: readonly PrivateDrawArrivalFace[];
  unobservedArrivals: readonly PrivateDrawArrivalFace[];
  viewportWidth: number;
  viewportHeight: number;
  getComputedStyle: (element: Element) => PrivateDrawFaceStyle;
}) {
  const stageStyle = getComputedStyle(stage as HTMLElement);
  const stageVisible = Boolean(stage.isConnected && stage.getClientRects().length > 0
    && stageStyle.display !== "none" && stageStyle.visibility !== "hidden" && Number(stageStyle.opacity ?? 1) > 0.01);
  if (!stageVisible) return null;

  const faces = [...stage.querySelectorAll<HTMLElement>(".private-draw-row > .played-card")];
  if (faces.length !== arrivals.length) return null;

  return unobservedArrivals.flatMap((receipt) => {
    const face = faces[arrivals.findIndex((candidate) => candidate.transferId === receipt.transferId
      && candidate.cardId === receipt.cardId)];
    if (!face) return [];
    const faceStyle = getComputedStyle(face);
    const faceRect = face.getBoundingClientRect();
    const rowRect = face.parentElement?.getBoundingClientRect();
    const visibleLeft = Math.max(0, faceRect.left, rowRect?.left ?? faceRect.left);
    const visibleTop = Math.max(0, faceRect.top, rowRect?.top ?? faceRect.top);
    const visibleRight = Math.min(viewportWidth, faceRect.right, rowRect?.right ?? faceRect.right);
    const visibleBottom = Math.min(viewportHeight, faceRect.bottom, rowRect?.bottom ?? faceRect.bottom);
    const faceVisible = face.getClientRects().length > 0 && faceStyle.visibility !== "hidden"
      && faceStyle.display !== "none" && Number(faceStyle.opacity) > 0.01
      && visibleRight > visibleLeft && visibleBottom > visibleTop;
    return faceVisible ? [receipt] : [];
  });
}

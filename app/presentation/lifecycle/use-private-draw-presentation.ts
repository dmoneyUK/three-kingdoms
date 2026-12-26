"use client";

import { useRef, useState } from "react";
import type { Card } from "../../../game/model";
import { baselineHand } from "../../../game/private-hand.js";
import type { GameEvent } from "../../room-session/room-contracts";
import { usePrivateHandArrivals } from "./use-private-hand-arrivals";
import { privateHandArrivalScopeKey, privateTransferClockTime, privateTransferInClockWindow, type PrivateProofClock } from "./private-hand-arrival-model";

export type NormalDrawPresentationState = {
  roomCode: string;
  viewerId: string;
  instance: string | null;
  eventId: string;
  cards: Card[];
  transferIds: string[];
  expiresAtWallMs: number;
  proofCommittedAt?: number;
  proofExpiresAtServerMs?: number;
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

function privateHandTransferScope(roomCode: string, playerId: string, instance: string | null) {
  return instance === null
    ? `wtk:private-hand-arrivals:v1:${roomCode}:${playerId}`
    : `wtk:private-hand-arrivals:v2:${privateHandArrivalScopeKey(roomCode, playerId, instance)}`;
}

export function readSeenPrivateHandTransfers(roomCode: string, playerId: string, instance: string | null = null) {
  try {
    if (typeof window === "undefined") return new Set<string>();
    const raw = window.sessionStorage.getItem(privateHandTransferScope(roomCode, playerId, instance));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : []);
  } catch { return new Set<string>(); }
}

export function rememberPrivateHandTransfers(roomCode: string, playerId: string, ids: readonly string[], instance: string | null = null) {
  try {
    if (typeof window === "undefined" || !ids.length) return;
    const key = privateHandTransferScope(roomCode, playerId, instance);
    const existing = readSeenPrivateHandTransfers(roomCode, playerId, instance);
    for (const id of ids) existing.add(id);
    window.sessionStorage.setItem(key, JSON.stringify([...existing].slice(-500)));
  } catch { /* A blocked session store must not prevent the private Hand update. */ }
}

export function privateHandTimelineEvents(timeline: readonly GameEvent[]) {
  return timeline.flatMap((event) => event.type === "card" ? [event] : []);
}

export function privateHandEventsAtClock(events: readonly GameEvent[], readProofClock?: PrivateProofClock) {
  if (!readProofClock) return events;
  const bounds = readProofClock();
  return events.filter((event) => event.type === "card" && event.privateHandTransfer
    && privateTransferInClockWindow(event.privateHandTransfer, bounds));
}

type KnownPrivateHandCards = {
  roomCode: string;
  viewerId: string;
  instance: string | null;
  baseline: ReturnType<typeof baselineHand>;
};

export function usePrivateDrawPresentationState(playerId: string) {
  return useState<PrivateDrawPresentationState>({ playerId, normalDraw: null });
}

// D22.31 retains the original render-time baseline-ref initializer at this exact hook slot.
// Its room reset and server-clock fallback must stay synchronous with the existing GameRoom render.
/* eslint-disable react-hooks/refs, react-hooks/purity */
export function useKnownPrivateHandCards({
  roomCode,
  viewerId,
  instance = null,
  hand,
  privateHandEvents,
  serverNow,
  readProofClock,
}: {
  roomCode: string;
  viewerId: string;
  instance?: string | null;
  hand: readonly Card[];
  privateHandEvents: readonly GameEvent[];
  serverNow: number | undefined;
  readProofClock?: PrivateProofClock;
}) {
  const knownHandCards = useRef<KnownPrivateHandCards | null>(null);
  const current = knownHandCards.current;
  if (!current || current.roomCode !== roomCode || current.instance !== instance
    || (instance !== null && current.viewerId !== viewerId)) {
    knownHandCards.current = { roomCode, viewerId, instance, baseline: baselineHand(viewerId, hand, privateHandEventsAtClock(privateHandEvents, readProofClock), {
      now: privateTransferClockTime(readProofClock, serverNow ?? Date.now()),
      seenTransferIds: readSeenPrivateHandTransfers(roomCode, viewerId, instance),
    }) };
  }
  return knownHandCards;
}
/* eslint-enable react-hooks/refs, react-hooks/purity */

export function usePrivateHandArrivalAdapter({
  roomCode,
  viewerId,
  instance = null,
  hand,
  privateHandEvents,
  serverNow,
  holdMs,
  readProofClock,
  proofClockRevision,
}: {
  roomCode: string;
  viewerId: string;
  instance?: string | null;
  hand: readonly Card[];
  privateHandEvents: readonly GameEvent[];
  serverNow: number | undefined;
  holdMs: number;
  readProofClock?: PrivateProofClock;
  proofClockRevision?: unknown;
}) {
  // Keep the adapter input bounded and explicit even though the canonical arrival hook only needs its original four values.
  void privateHandEvents;
  void serverNow;
  return usePrivateHandArrivals({
    roomCode,
    viewerId,
    instance,
    hand,
    holdMs,
    readProofClock,
    proofClockRevision,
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

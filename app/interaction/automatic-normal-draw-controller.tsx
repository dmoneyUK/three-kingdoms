"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { canUseAction, type GameplayAction } from "../../game/protocol.js";
import {
  beginAutomaticDrawAttempt,
  createAutomaticDrawAttempt,
  normalDrawDecisionIdentity,
  prepareAutomaticDrawAttempt,
  reconcileAutomaticDrawAttempt,
} from "../../game/normal-draw-decision.js";
import type { Room } from "../room-session/room-contracts";
import type { RoomActionClock } from "../room-session/room-session-store";
import { recordAttackDodgeUxTrace } from "../attack-dodge-ux-trace";

export const AUTOMATIC_DRAW_INITIAL_DELAY_MS = 100;

type AutomaticDrawAttempt = {
  identity: string;
  phase: "idle" | "scheduled" | "sending" | "awaiting" | "retry-ready" | "done" | "exhausted";
  requests: number;
  lastAttemptServerNow: number;
  revalidatedServerNow: number;
};

type AutomaticNormalDrawProps = {
  room: Room;
  actionClock?: RoomActionClock<Room>;
  clockGeneration?: number | null;
  busy: boolean;
  onAction: (action: GameplayAction, extra?: Record<string, unknown>) => Promise<boolean>;
  onRefreshRoom: () => Promise<Room | false>;
  presentationDiagnostics: { activeType: string | null; queuedCount: number; unseenCount: number };
};

function normalDrawDecisionForRoom(room: Room) {
  return normalDrawDecisionIdentity({
    roomCode: room.code,
    viewerId: room.meId,
    actionRevision: room.actionRevision ?? "",
    turnSeat: room.turnSeat,
    phase: room.phase,
    status: room.status,
    isMyTurn: room.isMyTurn,
    isMyAction: room.isMyAction,
    actorId: room.currentAction?.actorId,
    canDraw: canUseAction(room.currentAction, "draw"),
  });
}

function useAutomaticNormalDraw({
  room,
  actionClock,
  clockGeneration,
  busy,
  onAction,
  onRefreshRoom,
  presentationDiagnostics,
}: AutomaticNormalDrawProps) {
  const attemptRef = useRef<AutomaticDrawAttempt | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waitingForClockRef = useRef(false);
  const mountedRef = useRef(true);
  const [attemptVersion, setAttemptVersion] = useState(0);
  const latestRoomRef = useRef(room);
  const latestBusyRef = useRef(busy);
  const onActionRef = useRef(onAction);
  const onRefreshRoomRef = useRef(onRefreshRoom);
  const diagnosticsRef = useRef(presentationDiagnostics);
  const decisionObservedRef = useRef<{ identity: string; at: number } | null>(null);
  const identity = normalDrawDecisionForRoom(room);
  const legacyServerNow = actionClock ? undefined : room.serverNow;

  useLayoutEffect(() => {
    latestRoomRef.current = room;
    latestBusyRef.current = busy;
    onActionRef.current = onAction;
    onRefreshRoomRef.current = onRefreshRoom;
    diagnosticsRef.current = presentationDiagnostics;
    if (!identity) decisionObservedRef.current = null;
    else if (decisionObservedRef.current?.identity !== identity) {
      decisionObservedRef.current = { identity, at: performance.now() };
    }
  }, [room, busy, onAction, onRefreshRoom, presentationDiagnostics, identity]);
  useLayoutEffect(() => {
    attemptRef.current = null;
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [actionClock]);
  useEffect(() => actionClock?.subscribe(() => {
    const attempt = attemptRef.current;
    const reading = actionClock.read();
    if (reading && (waitingForClockRef.current
      || attempt?.phase === "awaiting" && reading.serverEpochMs > attempt.lastAttemptServerNow)) {
      waitingForClockRef.current = false;
      setAttemptVersion((version) => version + 1);
    }
  }), [actionClock]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      attemptRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (!identity) {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      attemptRef.current = null;
      waitingForClockRef.current = false;
      return;
    }
    if (attemptRef.current?.identity !== identity) {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      attemptRef.current = createAutomaticDrawAttempt(identity) as AutomaticDrawAttempt;
    }
    const attempt = attemptRef.current;
    const reading = actionClock?.read();
    if (actionClock && !reading) {
      waitingForClockRef.current = true;
      if (!busy && attempt.phase !== "sending" && attempt.phase !== "done" && attempt.phase !== "exhausted") {
        actionClock.recover();
      }
      return;
    }
    waitingForClockRef.current = false;
    const plan = prepareAutomaticDrawAttempt(attempt, {
      identity,
      busy,
      serverNow: reading?.serverEpochMs ?? legacyServerNow ?? 0,
      initialDelayMs: AUTOMATIC_DRAW_INITIAL_DELAY_MS,
      retryDelayMs: 250,
    });
    if (!plan) return;
    let fired = false;
    const timer = setTimeout(() => {
      fired = true;
      if (timerRef.current !== timer || attemptRef.current !== attempt || !mountedRef.current) return;
      timerRef.current = null;
      const latestRoom = actionClock ? actionClock.getRoom() : latestRoomRef.current;
      const latestReading = actionClock?.read();
      if (!latestRoom || actionClock && (!latestReading || latestReading.generation !== clockGeneration)) {
        if (latestRoom && actionClock && !latestReading) waitingForClockRef.current = true;
        attempt.phase = attempt.requests === 0 ? "idle" : "awaiting";
        if (actionClock && !latestReading) actionClock.recover();
        return;
      }
      const latestServerNow = latestReading?.serverEpochMs ?? latestRoom.serverNow ?? Date.now();
      if (!beginAutomaticDrawAttempt(attempt, {
        identity: normalDrawDecisionForRoom(latestRoom),
        busy: latestBusyRef.current,
        serverNow: latestServerNow,
      })) {
        setAttemptVersion((version) => version + 1);
        return;
      }
      const startedAt = performance.now();
      const diagnostics = diagnosticsRef.current;
      const decisionObservedAt = decisionObservedRef.current?.identity === attempt.identity
        ? decisionObservedRef.current.at : startedAt;
      recordAttackDodgeUxTrace("normal-draw-attempt", {
        status: "started",
        turnSeat: latestRoom.turnSeat,
        phase: latestRoom.phase,
        actionRevisionPresent: Boolean(latestRoom.actionRevision),
        authorizationToRequestMs: Math.max(0, startedAt - decisionObservedAt),
        activePresentationType: diagnostics.activeType,
        queuedPresentationCount: diagnostics.queuedCount,
        unseenPresentationCount: diagnostics.unseenCount,
        requestNumber: attempt.requests,
      });
      void (async () => {
        const accepted = await onActionRef.current("draw");
        const requestCompletedAt = performance.now();
        if (actionClock && (!mountedRef.current || !actionClock.getRoom())) return;
        const refreshed = await onRefreshRoomRef.current();
        if (actionClock && (!mountedRef.current || !actionClock.getRoom() || attemptRef.current !== attempt)) return;
        const refreshedClock = actionClock?.read();
        const refreshedIdentity = refreshed ? normalDrawDecisionForRoom(refreshed) : null;
        const freshSnapshot = actionClock
          ? Boolean(refreshed && refreshed === actionClock.getRoom() && refreshedClock
            && refreshedClock.generation !== latestReading?.generation
            && refreshedClock.serverEpochMs > latestServerNow)
          : Boolean(refreshed);
        reconcileAutomaticDrawAttempt(attempt, {
          identity: refreshedIdentity,
          freshSnapshot,
          serverNow: refreshedClock?.serverEpochMs ?? (actionClock ? 0 : (refreshed || null)?.serverNow ?? Date.now()),
        });
        if (refreshed) latestRoomRef.current = refreshed;
        recordAttackDodgeUxTrace("normal-draw-attempt", {
          status: accepted ? "request-returned-accepted" : "request-returned-false",
          requestNumber: attempt.requests,
          postRoundTripMs: Math.max(0, requestCompletedAt - startedAt),
          revalidationMs: Math.max(0, performance.now() - requestCompletedAt),
          freshSnapshotReceived: Boolean(refreshed),
          sameDrawAuthorization: refreshedIdentity === attempt.identity,
          resultingAttemptState: attempt.phase,
        });
        if (mountedRef.current && attemptRef.current === attempt) setAttemptVersion((version) => version + 1);
      })();
    }, plan.delayMs);
    timerRef.current = timer;
    return () => {
      if (timerRef.current === timer) timerRef.current = null;
      clearTimeout(timer);
      if (!fired && attemptRef.current === attempt && attempt.phase === "scheduled") {
        attempt.phase = attempt.requests === 0 ? "idle"
          : attempt.revalidatedServerNow >= attempt.lastAttemptServerNow ? "retry-ready" : "awaiting";
      }
    };
  }, [identity, busy, legacyServerNow, attemptVersion, actionClock, clockGeneration]);
}

export function AutomaticNormalDrawController(props: AutomaticNormalDrawProps) {
  useAutomaticNormalDraw(props);
  return null;
}

"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { canUseAction, type GameplayAction } from "../../game/protocol.js";
import type { Room } from "../room-session/room-contracts";
import type { RoomActionClock } from "../room-session/room-session-store";

type ActionRef = {
  current: (action: GameplayAction, extra?: Record<string, unknown>) => Promise<boolean>;
};

type MandatoryChoiceTimeout = {
  effectId: string;
  timeoutChoiceId?: string | null;
} | null;

export function useAutomaticResponseTimeoutRefs() {
  const automaticResponseTimeout = useRef("");
  const automaticRescueSkip = useRef("");
  return { automaticResponseTimeout, automaticRescueSkip };
}

function delayUntil(deadline: number) { return Math.max(0, deadline - Date.now()); }

function scheduleActionDeadline(
  clock: RoomActionClock<Room> | undefined,
  generation: number | null | undefined,
  deadline: number,
  isCurrent: () => boolean,
  expire: () => void,
) {
  if (!clock) {
    const timer = setTimeout(expire, delayUntil(deadline));
    return () => clearTimeout(timer);
  }
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    if (!active || !isCurrent()) return;
    const reading = clock.read();
    if (!reading) { clock.recover(); return; }
    if (reading.generation !== generation) return;
    const remaining = deadline - reading.lower;
    if (remaining > 0) { timer = setTimeout(check, Math.ceil(remaining)); return; }
    active = false;
    expire();
  };
  if (generation == null) clock.recover();
  else timer = setTimeout(check, Math.max(0, Math.ceil(deadline - (clock.read()?.lower ?? deadline))));
  return () => { active = false; clearTimeout(timer); };
}

export function useAutomaticResponseTimeouts({
  automaticResponseTimeout: automaticResponseTimeoutRef,
  automaticRescueSkip: automaticRescueSkipRef,
  onActionRef,
  actionClock,
  clockGeneration,
  activeSharedResponseWindow,
  responseTimerActive,
  triggerResponse,
  triggerDeclineAction,
  mandatoryChoiceTriggerOption,
  busy,
  responseDecisionReady,
  responseDeadline,
  responseDamageAction,
  roomActionPlayerId,
  roomActionRevision,
  roomCurrentActionKind,
  canRescue,
  presentationBusy,
  pendingDyingTargetId,
  pendingDyingDeadline,
}: {
  automaticResponseTimeout: { current: string };
  automaticRescueSkip: { current: string };
  onActionRef: ActionRef;
  actionClock?: RoomActionClock<Room>;
  clockGeneration?: number | null;
  activeSharedResponseWindow: boolean;
  responseTimerActive: boolean;
  triggerResponse: boolean;
  triggerDeclineAction: boolean;
  mandatoryChoiceTriggerOption: MandatoryChoiceTimeout;
  busy: boolean;
  responseDecisionReady: boolean;
  responseDeadline: number;
  responseDamageAction: GameplayAction | null;
  roomActionPlayerId?: string | null;
  roomActionRevision?: string | null;
  roomCurrentActionKind?: string | null;
  canRescue: boolean;
  presentationBusy: boolean;
  pendingDyingTargetId?: string | null;
  pendingDyingDeadline?: number | null;
}) {
  // A fresh clock sample can retain the same write generation after recovery.
  // Re-evaluate the existing deadline effects on each accepted sample.
  const [clockSampleVersion, setClockSampleVersion] = useState(0);
  useEffect(() => actionClock?.subscribe(() => {
    setClockSampleVersion((version) => version + 1);
  }), [actionClock]);

  const readiness = useRef({ response: false, rescue: false });
  useLayoutEffect(() => {
    readiness.current = {
      response: !activeSharedResponseWindow && responseTimerActive && !busy && responseDecisionReady,
      rescue: !activeSharedResponseWindow && canRescue && !busy && !presentationBusy,
    };
    return () => { readiness.current = { response: false, rescue: false }; };
  }, [activeSharedResponseWindow, responseTimerActive, busy, responseDecisionReady, canRescue, presentationBusy]);

  useEffect(() => {
    if (activeSharedResponseWindow) { automaticResponseTimeoutRef.current = ""; return; }
    if (!responseTimerActive || !responseDamageAction && !triggerResponse) { automaticResponseTimeoutRef.current = ""; return; }
    if (busy || !responseDecisionReady) return;
    const key = roomActionRevision ?? `${roomActionPlayerId}-${roomCurrentActionKind ?? "response"}`;
    const startKey = `start-${key}`;
    const expiredKey = `expired-${key}-${responseDeadline}`;
    const isCurrent = (expiryAction?: GameplayAction) => {
      const current = actionClock?.getRoom();
      const action = current?.currentAction;
      return Boolean(readiness.current.response && current && action && roomActionRevision && current.actionRevision === roomActionRevision
        && current.phase === "response" && action.actorId === current.meId && action.actorId === roomActionPlayerId
        && action.kind === roomCurrentActionKind && action.deadline === responseDeadline
        && !action.sharedWindow && !action.negationWindowId && !current.pendingNegation
        && (!expiryAction || canUseAction(action, expiryAction)));
    };
    if (actionClock && (!isCurrent() || automaticResponseTimeoutRef.current === expiredKey)) return;
    if (actionClock) {
      const reading = actionClock.read();
      if (!reading) {
        actionClock.recover();
        if (responseDeadline > 0) return;
      } else if (reading.generation !== clockGeneration) return;
    }
    const timerPrefix = `timer-${key}-`;
    if (automaticResponseTimeoutRef.current !== startKey && !automaticResponseTimeoutRef.current.startsWith(timerPrefix)) {
      automaticResponseTimeoutRef.current = startKey;
      if (!actionClock || responseDeadline <= 0) {
        onActionRef.current("start_response_timer");
        return;
      }
    }
    if (responseDeadline <= 0) return;
    automaticResponseTimeoutRef.current = `timer-${key}-${responseDeadline}`;
    return scheduleActionDeadline(actionClock, clockGeneration, responseDeadline, () => isCurrent(), () => {
      automaticResponseTimeoutRef.current = expiredKey;
      if (!triggerResponse) {
        if (responseDamageAction && (!actionClock || isCurrent(responseDamageAction))) {
          void onActionRef.current(responseDamageAction);
        }
        return;
      }
      if (triggerDeclineAction) {
        if (!actionClock || isCurrent("decline_trigger")) void onActionRef.current("decline_trigger");
        return;
      }
      if (mandatoryChoiceTriggerOption?.timeoutChoiceId && (!actionClock || isCurrent("trigger")
        && actionClock.getRoom()?.currentAction?.triggerOptions?.some((option) => option.effectId === mandatoryChoiceTriggerOption.effectId
          && option.timeoutChoiceId === mandatoryChoiceTriggerOption.timeoutChoiceId))) {
        void onActionRef.current("trigger", {
          providerId: mandatoryChoiceTriggerOption.effectId,
          choice: mandatoryChoiceTriggerOption.timeoutChoiceId,
        });
      }
    });
  }, [actionClock, clockGeneration, clockSampleVersion, automaticResponseTimeoutRef, onActionRef, activeSharedResponseWindow, responseTimerActive, triggerResponse, triggerDeclineAction, mandatoryChoiceTriggerOption?.effectId, mandatoryChoiceTriggerOption?.timeoutChoiceId, busy, responseDecisionReady, responseDeadline, responseDamageAction, roomActionPlayerId, roomActionRevision, roomCurrentActionKind]);

  useEffect(() => {
    if (activeSharedResponseWindow || !canRescue) { automaticRescueSkipRef.current = ""; return; }
    if (busy || presentationBusy) return;
    const key = actionClock ? roomActionRevision ?? "" : `${pendingDyingTargetId}-${roomActionPlayerId}`;
    const deadline = pendingDyingDeadline ?? 0;
    const isCurrent = () => {
      const current = actionClock?.getRoom();
      const action = current?.currentAction;
      return Boolean(readiness.current.rescue && current && action && key && current.actionRevision === key
        && current.phase === "dying" && action.kind === "dying" && action.actorId === current.meId
        && action.actorId === roomActionPlayerId && !action.sharedWindow
        && current.pendingDying?.targetId === pendingDyingTargetId && current.pendingDying?.deadline === deadline
        && action.deadline === deadline && canUseAction(action, "skip_rescue"));
    };
    if (actionClock && !isCurrent()) return;
    if (actionClock) {
      const reading = actionClock.read();
      if (!reading) {
        actionClock.recover();
        if (deadline > 0) return;
      } else if (reading.generation !== clockGeneration) return;
    }
    if (deadline <= 0) {
      const startKey = `start-${key}`;
      if (automaticRescueSkipRef.current !== startKey) {
        automaticRescueSkipRef.current = startKey;
        onActionRef.current("start_rescue_timer");
      }
      return;
    }
    const timerKey = `timer-${key}-${deadline}`;
    const skipKey = actionClock ? `skip-${key}-${deadline}` : `skip-${key}`;
    if (actionClock ? automaticRescueSkipRef.current === skipKey : automaticRescueSkipRef.current === timerKey) return;
    automaticRescueSkipRef.current = timerKey;
    return scheduleActionDeadline(actionClock, clockGeneration, deadline, isCurrent, () => {
      automaticRescueSkipRef.current = skipKey;
      onActionRef.current("skip_rescue");
    });
  }, [actionClock, clockGeneration, clockSampleVersion, automaticRescueSkipRef, onActionRef, roomActionRevision, activeSharedResponseWindow, canRescue, busy, presentationBusy, pendingDyingTargetId, pendingDyingDeadline, roomActionPlayerId]);
}

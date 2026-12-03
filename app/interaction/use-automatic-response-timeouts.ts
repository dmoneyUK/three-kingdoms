"use client";

import { useEffect, useRef } from "react";
import type { GameplayAction } from "../../game/protocol.js";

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

export function useAutomaticResponseTimeouts({
  automaticResponseTimeout: automaticResponseTimeoutRef,
  automaticRescueSkip: automaticRescueSkipRef,
  onActionRef,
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
  useEffect(() => {
    if (activeSharedResponseWindow) { automaticResponseTimeoutRef.current = ""; return; }
    if (!responseTimerActive || !responseDamageAction && !triggerResponse) { automaticResponseTimeoutRef.current = ""; return; }
    if (busy || !responseDecisionReady) return;
    const key = roomActionRevision ?? `${roomActionPlayerId}-${roomCurrentActionKind ?? "response"}`;
    const startKey = `start-${key}`;
    const timerPrefix = `timer-${key}-`;
    if (automaticResponseTimeoutRef.current !== startKey && !automaticResponseTimeoutRef.current.startsWith(timerPrefix)) {
      automaticResponseTimeoutRef.current = startKey;
      onActionRef.current("start_response_timer");
      return;
    }
    if (responseDeadline <= 0) return;
    automaticResponseTimeoutRef.current = `timer-${key}-${responseDeadline}`;
    const timer = setTimeout(() => {
      automaticResponseTimeoutRef.current = `expired-${key}-${responseDeadline}`;
      if (!triggerResponse) {
        if (responseDamageAction) void onActionRef.current(responseDamageAction);
        return;
      }
      if (triggerDeclineAction) {
        void onActionRef.current("decline_trigger");
        return;
      }
      if (mandatoryChoiceTriggerOption?.timeoutChoiceId) {
        void onActionRef.current("trigger", {
          providerId: mandatoryChoiceTriggerOption.effectId,
          choice: mandatoryChoiceTriggerOption.timeoutChoiceId,
        });
      }
    }, delayUntil(responseDeadline));
    return () => clearTimeout(timer);
  }, [activeSharedResponseWindow, responseTimerActive, triggerResponse, triggerDeclineAction, mandatoryChoiceTriggerOption?.effectId, mandatoryChoiceTriggerOption?.timeoutChoiceId, busy, responseDecisionReady, responseDeadline, responseDamageAction, roomActionPlayerId, roomActionRevision, roomCurrentActionKind]);

  useEffect(() => {
    if (activeSharedResponseWindow || !canRescue) { automaticRescueSkipRef.current = ""; return; }
    if (busy || presentationBusy) return;
    const key = `${pendingDyingTargetId}-${roomActionPlayerId}`;
    const deadline = pendingDyingDeadline ?? 0;
    if (deadline <= 0) {
      const startKey = `start-${key}`;
      if (automaticRescueSkipRef.current !== startKey) {
        automaticRescueSkipRef.current = startKey;
        onActionRef.current("start_rescue_timer");
      }
      return;
    }
    const timerKey = `timer-${key}-${deadline}`;
    if (automaticRescueSkipRef.current === timerKey) return;
    automaticRescueSkipRef.current = timerKey;
    const timer = setTimeout(() => {
      automaticRescueSkipRef.current = `skip-${key}`;
      onActionRef.current("skip_rescue");
    }, delayUntil(deadline));
    return () => clearTimeout(timer);
  }, [activeSharedResponseWindow, canRescue, busy, presentationBusy, pendingDyingTargetId, pendingDyingDeadline, roomActionPlayerId]);
}

"use client";

import { useEffect, useRef, useState } from "react";
import type { CurrentAction, TriggerOptionView } from "../../game/protocol";
import {
  createPrecommitScopeForAction,
  precommitDraftForScope,
  resetPrecommitOwnerDraft,
  togglePrecommitDraftCard,
  togglePrecommitDraftTarget,
  togglePrecommitOwnerDraft,
  type PrecommitSelectionDraft,
} from "../local-precommit-selection";

export type ActiveCardSkillSelection = {
  min: number;
  max: number;
  eligibleCardIds: string[];
  targetIds: string[];
  targetMin: number;
  targetMax: number;
};

export type ActiveSkillSubmission = {
  providerId: string;
  cardIds?: string[];
  targetId?: string;
  targetIds?: string[];
};

export type ActiveSkillDraftControllerInput = {
  roomCode: string;
  viewerId: string;
  actionRevision: string;
  phase: string | null;
  turnSeat: number;
  isMyAction: boolean;
  currentAction: CurrentAction | null;
  options: readonly TriggerOptionView[];
};

export type ActiveSkillConfirmRequest = {
  authorized: boolean;
  ready: boolean;
  submit: (submission: ActiveSkillSubmission) => Promise<boolean>;
};

export function normalizeActiveCardSkillSelection(selection: TriggerOptionView["selection"]): ActiveCardSkillSelection | null {
  if (selection?.type !== "cards") return null;
  const min = Number.isInteger(selection.min) ? selection.min : 1;
  const max = Number.isInteger(selection.max) ? selection.max : min;
  const targetMin = Number.isInteger(selection.targetMin) ? selection.targetMin : 1;
  const targetMax = Number.isInteger(selection.targetMax) ? selection.targetMax : targetMin;
  return {
    min,
    max,
    eligibleCardIds: Array.isArray(selection.eligibleCardIds) ? selection.eligibleCardIds : [],
    targetIds: Array.isArray(selection.targetIds) ? selection.targetIds : [],
    targetMin,
    targetMax,
  };
}

export function buildActiveSkillSubmission(effectId: string, selection: ActiveCardSkillSelection, state: Pick<PrecommitSelectionDraft, "cardIds" | "targetIds">): ActiveSkillSubmission {
  const cardIds = state.cardIds.filter((id) => selection.eligibleCardIds.includes(id));
  const targetIds = state.targetIds.filter((id) => selection.targetIds.includes(id));
  const targetId = targetIds[0] ?? "";
  return { providerId: effectId, cardIds, ...(targetIds.length > 1 ? { targetIds } : targetId ? { targetId } : {}) };
}

function actionAuthorizesSkill(input: ActiveSkillDraftControllerInput) {
  return Boolean(input.isMyAction
    && input.currentAction?.actorId === input.viewerId
    && (input.currentAction.kind === "turn" || input.currentAction.kind === "trigger")
    && input.currentAction.legalActions.includes("trigger"));
}

/** Owns the one reversible active-skill draft for the current room/viewer/action. */
export function useActiveSkillDraftController(input: ActiveSkillDraftControllerInput) {
  const [selectedEffectId, setSelectedEffectId] = useState("");
  const [selectionState, setSelectionState] = useState<PrecommitSelectionDraft | null>(null);
  const confirmationInFlightRef = useRef<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSelectedEffectId("");
      setSelectionState(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [input.roomCode, input.turnSeat, input.phase, input.viewerId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSelectedEffectId("");
      setSelectionState(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [input.actionRevision]);

  const activeSkillOption = input.options.find((option) => option.effectId === selectedEffectId) ?? null;
  const activeSkillSelection = normalizeActiveCardSkillSelection(activeSkillOption?.selection ?? null);
  const activeSkillTargetSelection = activeSkillOption?.selection?.type === "target" ? activeSkillOption.selection : null;
  const activeSkillScope = activeSkillOption ? createPrecommitScopeForAction({
    roomCode: input.roomCode,
    viewerId: input.viewerId,
    actionRevision: input.actionRevision,
    actionKind: input.currentAction?.kind,
    kind: "skill",
    ownerId: activeSkillOption.effectId,
  }) : null;
  const activeSkillDraft = precommitDraftForScope(selectionState, activeSkillScope);
  const activeSkillStateIsCurrent = Boolean(activeSkillOption && activeSkillDraft);
  const activeSkillSelectedCardIds = activeSkillSelection && activeSkillDraft
    ? activeSkillDraft.cardIds.filter((id) => activeSkillSelection.eligibleCardIds.includes(id))
    : [];
  const activeSkillTargetIds = activeSkillSelection?.targetIds ?? activeSkillTargetSelection?.targetIds ?? [];
  const activeSkillTargetMin = activeSkillSelection?.targetMin ?? (activeSkillTargetSelection?.min ?? 1);
  const activeSkillTargetMax = activeSkillSelection?.targetMax ?? (activeSkillTargetSelection?.max ?? 1);
  const activeSkillSelectedTargetIds = activeSkillDraft
    ? activeSkillDraft.targetIds.filter((id) => activeSkillTargetIds.includes(id))
    : [];
  const activeSkillTargetId = activeSkillSelectedTargetIds[0] ?? "";
  const activeSkillComplete = Boolean(activeSkillOption && activeSkillStateIsCurrent
    && (activeSkillSelection
      ? activeSkillSelectedCardIds.length >= activeSkillSelection.min && activeSkillSelectedCardIds.length <= activeSkillSelection.max
      : activeSkillTargetSelection)
    && (activeSkillTargetIds.length === 0
      || activeSkillSelectedTargetIds.length >= activeSkillTargetMin && activeSkillSelectedTargetIds.length <= activeSkillTargetMax));
  const activeSkillSubmission = activeSkillOption && activeSkillSelection && activeSkillStateIsCurrent && activeSkillDraft
    ? buildActiveSkillSubmission(activeSkillOption.effectId, activeSkillSelection, activeSkillDraft)
    : activeSkillOption && activeSkillStateIsCurrent
      ? { providerId: activeSkillOption.effectId, ...(activeSkillTargetSelection && activeSkillTargetMax > 1 ? { targetIds: activeSkillSelectedTargetIds } : activeSkillTargetId ? { targetId: activeSkillTargetId } : {}) }
      : null;

  const toggleSkill = (effectId: string): "activated" | "cancelled" | "ignored" => {
    if (!actionAuthorizesSkill(input)) return "ignored";
    const option = input.options.find((candidate) => candidate.effectId === effectId);
    if (!option || !["cards", "target", "target_cards"].includes(option.selection?.type ?? "")) return "ignored";
    const scope = createPrecommitScopeForAction({
      roomCode: input.roomCode,
      viewerId: input.viewerId,
      actionRevision: input.actionRevision,
      actionKind: input.currentAction?.kind,
      kind: "skill",
      ownerId: option.effectId,
    });
    if (!scope) return "ignored";
    const currentDraft = precommitDraftForScope(selectionState, scope);
    const nextDraft = togglePrecommitOwnerDraft(currentDraft, scope);
    if (!nextDraft) {
      setSelectedEffectId("");
      setSelectionState((current) => resetPrecommitOwnerDraft(current, scope));
      return "cancelled";
    }
    setSelectedEffectId(option.effectId);
    setSelectionState(nextDraft);
    return "activated";
  };

  const toggleCard = (cardId: string) => setSelectionState((state) => {
    if (!state || !activeSkillStateIsCurrent || !activeSkillSelection || !activeSkillScope) return state;
    return togglePrecommitDraftCard(state, activeSkillScope, cardId, activeSkillSelection.eligibleCardIds, activeSkillSelection.max);
  });

  const toggleTarget = (targetId: string) => setSelectionState((state) => {
    if (!state || !activeSkillStateIsCurrent || !activeSkillScope || !actionAuthorizesSkill(input)) return state;
    return togglePrecommitDraftTarget(state, activeSkillScope, targetId, activeSkillTargetIds, activeSkillTargetMax);
  });

  const clearTargets = () => setSelectionState((state) => state && activeSkillStateIsCurrent && activeSkillScope ? { ...state, targetIds: [] } : state);

  const cancel = () => {
    const scope = activeSkillScope;
    setSelectedEffectId("");
    setSelectionState((state) => resetPrecommitOwnerDraft(state, scope));
  };

  const clear = () => {
    setSelectedEffectId("");
    setSelectionState(null);
  };

  const confirm = async ({ authorized, ready, submit }: ActiveSkillConfirmRequest) => {
    if (!authorized || !ready || !activeSkillSubmission || !activeSkillComplete || !actionAuthorizesSkill(input)) return false;
    const key = JSON.stringify([activeSkillScope, activeSkillSubmission]);
    if (confirmationInFlightRef.current) return false;
    confirmationInFlightRef.current = key;
    try {
      return await submit(activeSkillSubmission);
    } finally {
      if (confirmationInFlightRef.current === key) confirmationInFlightRef.current = null;
    }
  };

  return {
    selectedEffectId,
    activeSkillOption,
    activeSkillSelection,
    activeSkillTargetSelection,
    activeSkillScope,
    activeSkillDraft,
    activeSkillStateIsCurrent,
    activeSkillSelectedCardIds,
    activeSkillTargetIds,
    activeSkillTargetMin,
    activeSkillTargetMax,
    activeSkillSelectedTargetIds,
    activeSkillTargetId,
    activeSkillComplete,
    activeSkillSubmission,
    toggleSkill,
    toggleCard,
    toggleTarget,
    clearTargets,
    cancel,
    clear,
    confirm,
  };
}

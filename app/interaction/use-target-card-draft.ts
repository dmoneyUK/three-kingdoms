import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react";
import type { CurrentAction, GameplayAction } from "../../game/protocol";
import {
  createTargetCardDraftState,
  reduceTargetCardDraft,
  targetCardDraftMeetsMinimum,
  targetCardDraftPayload,
  targetCardDraftScopeKey,
  targetCardDraftSelectionFromKey,
  targetCardDraftSelectionKey,
  targetCardDraftSelectionIsEligible,
  targetCardDraftSubmissionKey,
  type TargetCardDraftScope,
  type TargetCardDraftSelection,
  type TargetCardDraftTarget,
} from "./target-card-draft";

export type TargetCardDraftInput = {
  scope: TargetCardDraftScope;
  currentAction: CurrentAction | null;
  canChooseTargetCard: boolean;
  busy: boolean;
  target: TargetCardDraftTarget | null;
  eligibleKeys: readonly string[];
  availabilityIdentity: string;
  eligibilityIdentity: string;
  onAction: (action: GameplayAction, extra?: Record<string, unknown>) => Promise<boolean>;
};

type TargetCardSubmission = { scopeKey: string; submissionKey: string; token: symbol };

export function useTargetCardDraft(input: TargetCardDraftInput) {
  const { scope, currentAction, canChooseTargetCard, busy, target, eligibleKeys, availabilityIdentity, eligibilityIdentity, onAction } = input;
  const scopeKey = targetCardDraftScopeKey(scope);
  const [state, dispatch] = useReducer(reduceTargetCardDraft, scopeKey, createTargetCardDraftState);
  const scopeKeyRef = useRef(scopeKey);
  const submissionRef = useRef<TargetCardSubmission | null>(null);

  useLayoutEffect(() => {
    scopeKeyRef.current = scopeKey;
  }, [scopeKey]);

  useEffect(() => {
    if (state.scopeKey === scopeKey) return;
    const timer = setTimeout(() => {
      if (scopeKeyRef.current !== scopeKey) return;
      submissionRef.current = null;
      dispatch({ type: "reset", scopeKey });
    }, 0);
    return () => clearTimeout(timer);
  }, [scopeKey, state.scopeKey]);

  const selection: TargetCardDraftSelection = state.scopeKey === scopeKey ? state.selection : null;
  const stateScopeKey = state.scopeKey;
  const scopeMatchesState = stateScopeKey === scopeKey;
  const isCurrentScope = useCallback(() => stateScopeKey === scopeKey && scopeKeyRef.current === scopeKey, [scopeKey, stateScopeKey]);
  const action = currentAction;
  const actionOwnsTargetCardDecision = scopeMatchesState
    && canChooseTargetCard
    && scope.targetId.length > 0
    && scope.actorId === scope.viewerId
    && scope.pendingActorId === scope.viewerId
    && action?.kind === "target_card"
    && action.actorId === scope.viewerId
    && action.targetCardSelection?.targetId === scope.targetId
    && action.legalActions.includes("choose_target_card")
    && target?.alive === true
    && target.id === scope.targetId;
  const decisionIsCurrent = actionOwnsTargetCardDecision && !busy;

  const selectionComplete = decisionIsCurrent
    && targetCardDraftMeetsMinimum(selection, 1, scope.targetId, target, eligibleKeys);
  const selectedKey = targetCardDraftSelectionKey(selection);
  const selectedKeys = selectedKey ? [selectedKey] : [];

  const setSelection = useCallback((next: TargetCardDraftSelection) => {
    if (!isCurrentScope()) return false;
    dispatch({ type: "select", scopeKey, selection: next });
    return true;
  }, [isCurrentScope, scopeKey]);

  const clearSelection = useCallback(() => {
    setSelection(null);
  }, [setSelection]);

  const clearIndex = useCallback(() => {
    if (selection?.zone === "hand") clearSelection();
  }, [clearSelection, selection]);

  const toggleKey = useCallback((key: string) => {
    if (!decisionIsCurrent || !isCurrentScope()) return false;
    const resolved = targetCardDraftSelectionFromKey(key, scope.targetId, target, eligibleKeys);
    if (!resolved) return false;
    const next = selectedKey === key ? null : resolved;
    return setSelection(next);
  }, [decisionIsCurrent, eligibleKeys, isCurrentScope, scope.targetId, selectedKey, setSelection, target]);

  const confirm = useCallback(async () => {
    if (!selection || !selectionComplete || !decisionIsCurrent || !isCurrentScope()) return false;
    const action = currentAction;
    if (action?.kind !== "target_card" || !action.legalActions.includes("choose_target_card")) return false;
    const submissionKey = targetCardDraftSubmissionKey(scopeKey, selection);
    if (submissionRef.current?.scopeKey === scopeKey) return false;
    const submission: TargetCardSubmission = { scopeKey, submissionKey, token: Symbol("target-card-submit") };
    submissionRef.current = submission;
    const accepted = await onAction("choose_target_card", targetCardDraftPayload(selection));
    if (!accepted && submissionRef.current === submission && scopeKeyRef.current === scopeKey) submissionRef.current = null;
    return accepted;
  }, [currentAction, decisionIsCurrent, isCurrentScope, onAction, scopeKey, selection, selectionComplete]);

  const submitKeys = useCallback((keys: readonly string[]) => {
    if (keys.length !== 1 || keys[0] !== selectedKey || !eligibleKeys.includes(keys[0])) return false;
    void confirm();
    return true;
  }, [confirm, eligibleKeys, selectedKey]);

  useEffect(() => {
    if (!selection || !isCurrentScope() || actionOwnsTargetCardDecision
      && targetCardDraftSelectionIsEligible(selection, scope.targetId, target, eligibleKeys)) return;
    const timer = setTimeout(() => clearSelection(), 0);
    return () => clearTimeout(timer);
  }, [actionOwnsTargetCardDecision, availabilityIdentity, clearSelection, eligibilityIdentity, eligibleKeys, isCurrentScope, scope.targetId, selection, target]);

  const targetCardIndex = selection?.zone === "hand" ? selection.index : null;
  const targetCardZone = selection?.zone ?? "";
  const targetCardId = selection && selection.zone !== "hand" ? selection.id : "";

  return {
    selection,
    selectedKey,
    selectedKeys,
    selectionComplete,
    targetCardIndex,
    targetCardZone,
    targetCardId,
    clearSelection,
    clearIndex,
    toggleKey,
    submitKeys,
    confirm,
    isCurrentScope,
  };
}

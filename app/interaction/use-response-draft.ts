import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import type { CurrentAction, GameplayAction, ResponseOptionView, TriggerOptionView } from "../../game/protocol";
import {
  responseCostIsValid,
  responseDraftScopeKey,
  responseSelectedCardIds as deriveResponseSelectedCardIds,
  responseSelectionIsComplete,
  responseSubmissionPayload,
  selectedResponseProvider as selectResponseProvider,
  type ResponseDraftScope,
} from "./response-draft";
import type { OrdinaryPlayDraftController } from "./use-ordinary-play-draft";

type SharedResponseDraft = Pick<
  OrdinaryPlayDraftController,
  | "selected"
  | "setSelected"
  | "serpentSelected"
  | "setSerpentSelected"
  | "targetIds"
  | "setTargetIds"
  | "serpentMode"
  | "setSerpentMode"
  | "wushengMode"
  | "setWushengMode"
  | "longdanMode"
  | "setLongdanMode"
  | "isCurrentScope"
>;

type ResponseProviderDraftState = { scopeKey: string; providerId: string };
type ResponseProviderDraftAction =
  | { type: "reset"; scopeKey: string }
  | { type: "set"; scopeKey: string; providerId: string };

export type ResponseSubmissionPresentationRequest = {
  provider: ResponseOptionView;
  selectedCardIds: readonly string[];
  privateSharedWindow: boolean;
};

export type ResponseDraftInput = {
  scope: ResponseDraftScope;
  currentAction: CurrentAction | null;
  semanticOptions: readonly ResponseOptionView[];
  triggerOptions: readonly TriggerOptionView[];
  busy: boolean;
  responseDecisionReady: boolean;
  genericResponse: boolean;
  expired: boolean;
  deadline: number;
  viewerPresent: boolean;
  handCardIds: readonly string[];
  sharedDraft: SharedResponseDraft;
  onAction: (action: GameplayAction, extra?: Record<string, unknown>) => Promise<boolean>;
  preparePresentation?: (request: ResponseSubmissionPresentationRequest) => void | (() => void);
};

function reduceResponseProviderDraft(
  state: ResponseProviderDraftState,
  action: ResponseProviderDraftAction,
): ResponseProviderDraftState {
  if (action.type === "reset") return { scopeKey: action.scopeKey, providerId: "" };
  if (action.scopeKey !== state.scopeKey) return state;
  return action.providerId === state.providerId ? state : { ...state, providerId: action.providerId };
}

export function useResponseDraft(input: ResponseDraftInput) {
  const {
    setSelected: setSharedSelected,
    setSerpentSelected: setSharedSerpentSelected,
    setTargetIds: setSharedTargetIds,
    setSerpentMode: setSharedSerpentMode,
    setWushengMode: setSharedWushengMode,
    setLongdanMode: setSharedLongdanMode,
  } = input.sharedDraft;
  const scopeKey = responseDraftScopeKey(input.scope);
  const [state, dispatch] = useReducer(reduceResponseProviderDraft, scopeKey, (key) => ({ scopeKey: key, providerId: "" }));
  const scopeKeyRef = useRef(scopeKey);
  const submissionRef = useRef<{ scopeKey: string; token: symbol } | null>(null);

  useLayoutEffect(() => {
    scopeKeyRef.current = scopeKey;
  }, [scopeKey]);

  const resetSharedResponseDraft = useCallback(() => {
    setSharedSelected("");
    setSharedSerpentSelected([]);
    setSharedTargetIds([]);
    setSharedSerpentMode(false);
    setSharedWushengMode(null);
    setSharedLongdanMode(null);
  }, [
    setSharedLongdanMode,
    setSharedSelected,
    setSharedSerpentMode,
    setSharedSerpentSelected,
    setSharedTargetIds,
    setSharedWushengMode,
  ]);

  useEffect(() => {
    if (state.scopeKey === scopeKey) return;
    const timer = setTimeout(() => {
      resetSharedResponseDraft();
      dispatch({ type: "reset", scopeKey });
    }, 0);
    return () => clearTimeout(timer);
  }, [resetSharedResponseDraft, scopeKey, state.scopeKey]);

  const isCurrentScope = useCallback(() => state.scopeKey === scopeKey
    && scopeKeyRef.current === scopeKey
    && input.sharedDraft.isCurrentScope(), [input.sharedDraft, scopeKey, state.scopeKey]);
  const responseProviderId = state.scopeKey === scopeKey ? state.providerId : "";
  const clearProvider = useCallback(() => {
    if (scopeKeyRef.current !== scopeKey || state.scopeKey !== scopeKey) return;
    dispatch({ type: "set", scopeKey, providerId: "" });
  }, [scopeKey, state.scopeKey]);
  const setProviderId = useCallback((providerId: string) => {
    if (!isCurrentScope()) return false;
    dispatch({ type: "set", scopeKey, providerId });
    return true;
  }, [isCurrentScope, scopeKey]);

  const selectedResponseProvider = selectResponseProvider(input.semanticOptions, responseProviderId);
  const currentSharedDraft = state.scopeKey === scopeKey ? input.sharedDraft : null;
  const responseSelection = selectedResponseProvider?.selection ?? null;
  const responseSelectionUsesCards = responseSelection?.type === "cards";
  const responseSelectionMax = responseSelectionUsesCards ? responseSelection.max : 0;
  const responseSelectedCardIds = deriveResponseSelectedCardIds(
    selectedResponseProvider,
    currentSharedDraft?.selected ?? "",
    currentSharedDraft?.serpentSelected ?? [],
  );
  const responseSelectionComplete = responseSelectionIsComplete(selectedResponseProvider, responseProviderId, responseSelectedCardIds);

  const explicitProviderIsCurrent = useCallback((providerId: string) => Boolean(providerId
    && input.semanticOptions.some((option) => option.providerId === providerId && option.activation === "explicit")
    && input.currentAction?.actorId === input.scope.viewerId
    && input.genericResponse
    && input.currentAction.legalActions.includes("respond")
    && (input.responseDecisionReady || input.currentAction.kind === "dying")
    && !input.busy
    && !input.expired
    && !(input.deadline > 0 && Date.now() >= input.deadline)
    && isCurrentScope()), [
    input.busy,
    input.currentAction,
    input.deadline,
    input.expired,
    input.genericResponse,
    input.responseDecisionReady,
    input.scope.viewerId,
    input.semanticOptions,
    isCurrentScope,
  ]);

  const selectExplicitProvider = useCallback((providerId: string) => {
    if (!explicitProviderIsCurrent(providerId)) return false;
    resetSharedResponseDraft();
    return setProviderId(providerId);
  }, [explicitProviderIsCurrent, resetSharedResponseDraft, setProviderId]);

  const toggleExplicitProvider = useCallback((providerId: string) => {
    if (!explicitProviderIsCurrent(providerId)) return false;
    resetSharedResponseDraft();
    return setProviderId(responseProviderId === providerId ? "" : providerId);
  }, [explicitProviderIsCurrent, resetSharedResponseDraft, responseProviderId, setProviderId]);

  const toggleGenericProviderDraft = useCallback((
    providerId: string,
    availableProviderIds: readonly string[],
    clearCrossControllerDrafts?: () => void,
  ) => {
    if (!providerId || !availableProviderIds.includes(providerId) || !isCurrentScope()
      || input.busy || !input.responseDecisionReady || input.expired
      || input.deadline > 0 && Date.now() >= input.deadline) return false;
    const action = input.currentAction;
    const isResponseProvider = input.genericResponse
      && action?.actorId === input.scope.viewerId
      && action.legalActions.includes("respond")
      && input.semanticOptions.some((option) => option.providerId === providerId && option.activation === "explicit");
    const isTriggerProvider = action?.kind === "trigger"
      && action.actorId === input.scope.viewerId
      && action.legalActions.includes("trigger")
      && input.triggerOptions.some((option) => option.effectId === providerId
        && (option.selection?.type === "cards" || option.selection?.type === "target"));
    if (!isResponseProvider && !isTriggerProvider) return false;
    const nextProviderId = responseProviderId === providerId ? "" : providerId;
    clearCrossControllerDrafts?.();
    resetSharedResponseDraft();
    return setProviderId(nextProviderId);
  }, [
    input.busy,
    input.currentAction,
    input.deadline,
    input.expired,
    input.genericResponse,
    input.responseDecisionReady,
    input.scope.viewerId,
    input.semanticOptions,
    input.triggerOptions,
    isCurrentScope,
    resetSharedResponseDraft,
    responseProviderId,
    setProviderId,
  ]);

  const responseWindowExpired = useCallback(() => input.expired || input.deadline > 0 && Date.now() >= input.deadline, [input.deadline, input.expired]);
  const responseSubmitContext = useMemo(() => ({
    currentAction: input.currentAction,
    viewerPresent: input.viewerPresent,
    busy: input.busy,
    genericResponse: input.genericResponse,
    viewerId: input.scope.viewerId,
    responseDecisionReady: input.responseDecisionReady,
    semanticOptions: input.semanticOptions,
    handCardIds: input.handCardIds,
    preparePresentation: input.preparePresentation,
    onAction: input.onAction,
  }), [
    input.busy,
    input.currentAction,
    input.genericResponse,
    input.handCardIds,
    input.onAction,
    input.preparePresentation,
    input.responseDecisionReady,
    input.scope.viewerId,
    input.semanticOptions,
    input.viewerPresent,
  ]);
  const submitResponseProvider = useCallback(async (provider = selectedResponseProvider): Promise<boolean> => {
    const action = responseSubmitContext.currentAction;
    if (!provider || !action || !responseSubmitContext.viewerPresent || !isCurrentScope() || responseSubmitContext.busy || responseWindowExpired()
      || !responseSubmitContext.genericResponse || action.actorId !== responseSubmitContext.viewerId || !action.legalActions.includes("respond")
      || !(responseSubmitContext.responseDecisionReady || action.kind === "dying")) return false;
    const currentProvider = responseSubmitContext.semanticOptions.find((option) => option.providerId === provider.providerId) ?? null;
    if (!currentProvider || currentProvider.activation !== provider.activation) return false;
    const selectedIds = currentProvider.providerId === selectedResponseProvider?.providerId ? responseSelectedCardIds : [];
    if (!responseCostIsValid(currentProvider, selectedIds, new Set(responseSubmitContext.handCardIds))) return false;
    if (submissionRef.current?.scopeKey === scopeKey) return false;

    const token = Symbol("response-submit");
    submissionRef.current = { scopeKey, token };
    const rollbackPresentation = responseSubmitContext.preparePresentation?.({
      provider: currentProvider,
      selectedCardIds: selectedIds,
      privateSharedWindow: Boolean(action.negationWindowId || action.sharedWindow),
    });
    clearProvider();
    resetSharedResponseDraft();
    try {
      const accepted = await responseSubmitContext.onAction("respond", responseSubmissionPayload(currentProvider.providerId, selectedIds));
      if (!accepted && isCurrentScope() && submissionRef.current?.token === token) rollbackPresentation?.();
      return accepted;
    } catch (error) {
      if (isCurrentScope() && submissionRef.current?.token === token) rollbackPresentation?.();
      throw error;
    } finally {
      if (submissionRef.current?.token === token) submissionRef.current = null;
    }
  }, [
    clearProvider,
    responseSubmitContext,
    isCurrentScope,
    resetSharedResponseDraft,
    responseSelectedCardIds,
    responseWindowExpired,
    scopeKey,
    selectedResponseProvider,
  ]);

  return {
    responseProviderId,
    selectedResponseProvider,
    responseSelection,
    responseSelectionUsesCards,
    responseSelectionMax,
    responseSelectedCardIds,
    responseSelectionComplete,
    isCurrentScope,
    clearProvider,
    selectExplicitProvider,
    toggleExplicitProvider,
    toggleGenericProviderDraft,
    submitResponseProvider,
  };
}

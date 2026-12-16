import { useCallback, useLayoutEffect, useMemo, useReducer, useRef } from "react";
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

type ResponseProviderDraftState = { scopeKey: string; generation: number; providerId: string };
type ResponseProviderDraftAction =
  | { type: "reset"; scopeKey: string; generation: number }
  | { type: "set"; scopeKey: string; generation: number; providerId: string };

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
  readDeadlineTime?: () => number | null;
  isCurrentRoomDecision?: () => boolean;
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
  if (action.type === "reset") {
    if (action.generation <= state.generation) return state;
    return { scopeKey: action.scopeKey, generation: action.generation, providerId: "" };
  }
  if (action.scopeKey !== state.scopeKey || action.generation !== state.generation) return state;
  return action.providerId === state.providerId ? state : { ...state, providerId: action.providerId };
}

export function useResponseDraft(input: ResponseDraftInput) {
  const { deadline, expired, isCurrentRoomDecision, readDeadlineTime, sharedDraft } = input;
  const {
    setSelected: setSharedSelected,
    setSerpentSelected: setSharedSerpentSelected,
    setTargetIds: setSharedTargetIds,
    setSerpentMode: setSharedSerpentMode,
    setWushengMode: setSharedWushengMode,
    setLongdanMode: setSharedLongdanMode,
  } = input.sharedDraft;
  const scopeKey = responseDraftScopeKey(input.scope);
  const [state, dispatch] = useReducer(reduceResponseProviderDraft, scopeKey, (key) => ({ scopeKey: key, generation: 0, providerId: "" }));
  const committedScopeRef = useRef({ key: scopeKey, generation: 0 });
  const submissionRef = useRef<{ scopeKey: string; generation: number; token: symbol } | null>(null);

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

  useLayoutEffect(() => {
    const committed = committedScopeRef.current;
    if (committed.key === scopeKey) return;
    const generation = committed.generation + 1;
    committedScopeRef.current = { key: scopeKey, generation };
    resetSharedResponseDraft();
    dispatch({ type: "reset", scopeKey, generation });
  }, [resetSharedResponseDraft, scopeKey]);

  const stateMatchesScope = state.scopeKey === scopeKey;
  const isCurrentScope = useCallback(() => stateMatchesScope
    && committedScopeRef.current.key === scopeKey
    && committedScopeRef.current.generation === state.generation
    && sharedDraft.isCurrentScope()
    && (isCurrentRoomDecision?.() ?? true), [
    isCurrentRoomDecision, sharedDraft, scopeKey, state.generation, stateMatchesScope,
  ]);
  const responseProviderId = stateMatchesScope ? state.providerId : "";
  const clearProvider = useCallback(() => {
    if (!stateMatchesScope || state.scopeKey !== scopeKey
      || committedScopeRef.current.key !== scopeKey
      || committedScopeRef.current.generation !== state.generation) return;
    dispatch({ type: "set", scopeKey, generation: state.generation, providerId: "" });
  }, [scopeKey, state.generation, state.scopeKey, stateMatchesScope]);
  const setProviderId = useCallback((providerId: string) => {
    if (!isCurrentScope()) return false;
    dispatch({ type: "set", scopeKey, generation: state.generation, providerId });
    return true;
  }, [isCurrentScope, scopeKey, state.generation]);

  const selectedResponseProvider = selectResponseProvider(input.semanticOptions, responseProviderId);
  const currentSharedDraft = stateMatchesScope ? input.sharedDraft : null;
  const responseSelection = selectedResponseProvider?.selection ?? null;
  const responseSelectionUsesCards = responseSelection?.type === "cards";
  const responseSelectionMax = responseSelectionUsesCards ? responseSelection.max : 0;
  const responseSelectedCardIds = deriveResponseSelectedCardIds(
    selectedResponseProvider,
    currentSharedDraft?.selected ?? "",
    currentSharedDraft?.serpentSelected ?? [],
  );
  const responseSelectionComplete = responseSelectionIsComplete(selectedResponseProvider, responseProviderId, responseSelectedCardIds);

  const responseWindowExpired = useCallback(() => {
    if (expired) return true;
    if (deadline <= 0) return false;
    const now = readDeadlineTime ? readDeadlineTime() : Date.now();
    return now !== null && now >= deadline;
  }, [deadline, expired, readDeadlineTime]);

  const explicitProviderIsCurrent = useCallback((providerId: string) => Boolean(providerId
    && input.semanticOptions.some((option) => option.providerId === providerId && option.activation === "explicit")
    && input.currentAction?.actorId === input.scope.viewerId
    && input.genericResponse
    && input.currentAction.legalActions.includes("respond")
    && (input.responseDecisionReady || input.currentAction.kind === "dying")
    && !input.busy
    && !responseWindowExpired()
    && isCurrentScope()), [
    input.busy,
    input.currentAction,
    input.genericResponse,
    input.responseDecisionReady,
    input.scope.viewerId,
    input.semanticOptions,
    isCurrentScope,
    responseWindowExpired,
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
      || input.busy || !input.responseDecisionReady || responseWindowExpired()) return false;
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
    input.genericResponse,
    input.responseDecisionReady,
    input.scope.viewerId,
    input.semanticOptions,
    input.triggerOptions,
    isCurrentScope,
    responseWindowExpired,
    resetSharedResponseDraft,
    responseProviderId,
    setProviderId,
  ]);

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
    if (submissionRef.current?.scopeKey === scopeKey && submissionRef.current.generation === state.generation) return false;

    const token = Symbol("response-submit");
    submissionRef.current = { scopeKey, generation: state.generation, token };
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
    state.generation,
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

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, type Dispatch, type SetStateAction } from "react";
import {
  createOrdinaryPlayDraftState,
  inspectionCardAfterHandChange,
  noticeAfterTargetModeChange,
  ordinaryPlayDraftScopeKey,
  ordinaryPlayDraftValuesForScope,
  reduceOrdinaryPlayDraft,
  type LocalPlayTargetNotice,
  type OrdinaryPlayDraftScope,
  type OrdinaryPlayDraftState,
  type OrdinaryPlayDraftValues,
} from "./ordinary-play-draft";

type DraftField = keyof OrdinaryPlayDraftValues;
type DraftFieldValue<K extends DraftField> = OrdinaryPlayDraftValues[K];
type CommittedScope = { key: string; value: OrdinaryPlayDraftScope; generation: number };
type DeferredResetName = "borrowed-sword" | "wusheng" | "longdan";

export type OrdinaryPlayDraftTargetLifecycleInput = {
  roomCode: string;
  viewerId: string;
  actionRevision: string;
  targetEligibilityModeKey: string;
  normalSelectionActive: boolean;
  eligibleTargetIds: ReadonlySet<string>;
  borrowedSwordSelectionActive: boolean;
  borrowedSwordEligibleTargetIds: readonly string[];
  canUseWushengInPlay: boolean;
  canUseWushengInResponse: boolean;
  canUseLongdanInPlay: boolean;
  canUseLongdanInResponse: boolean;
  clearResponseProvider: () => void;
};

export type OrdinaryPlayDraftController = {
  selected: string;
  inspectOnlyHandCardId: string;
  wushengMode: OrdinaryPlayDraftValues["wushengMode"];
  longdanMode: OrdinaryPlayDraftValues["longdanMode"];
  targetIds: string[];
  borrowedSwordTargetId: string;
  localPlayTargetNotice: LocalPlayTargetNotice | null;
  serpentMode: boolean;
  serpentSelected: string[];
  setSelected: Dispatch<SetStateAction<string>>;
  setInspectOnlyHandCardId: Dispatch<SetStateAction<string>>;
  setWushengMode: Dispatch<SetStateAction<OrdinaryPlayDraftValues["wushengMode"]>>;
  setLongdanMode: Dispatch<SetStateAction<OrdinaryPlayDraftValues["longdanMode"]>>;
  setTargetIds: Dispatch<SetStateAction<string[]>>;
  setBorrowedSwordTargetId: Dispatch<SetStateAction<string>>;
  setLocalPlayTargetNotice: Dispatch<SetStateAction<LocalPlayTargetNotice | null>>;
  setSerpentMode: Dispatch<SetStateAction<boolean>>;
  setSerpentSelected: Dispatch<SetStateAction<string[]>>;
  isCurrentScope: () => boolean;
};

function lifecycleMatchesScope(lifecycle: OrdinaryPlayDraftTargetLifecycleInput | null, scope: OrdinaryPlayDraftScope): lifecycle is OrdinaryPlayDraftTargetLifecycleInput {
  return Boolean(lifecycle
    && lifecycle.roomCode === scope.roomCode
    && lifecycle.viewerId === scope.viewerId
    && lifecycle.actionRevision === scope.actionRevision);
}

function clearDeferredTimers(timers: Map<DeferredResetName, ReturnType<typeof setTimeout>>, pendingKeys: Record<DeferredResetName, string>): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  pendingKeys["borrowed-sword"] = "";
  pendingKeys.wusheng = "";
  pendingKeys.longdan = "";
}

export function useOrdinaryPlayDraft(input: {
  scope: OrdinaryPlayDraftScope;
  handCardIds: readonly string[];
  currentActionOwnedByViewer: boolean;
  privateHandDetailsOpen: boolean;
  closePrivateHandDetails: () => void;
  getTargetLifecycleInput: () => OrdinaryPlayDraftTargetLifecycleInput | null;
}): OrdinaryPlayDraftController {
  const { scope, handCardIds, currentActionOwnedByViewer, privateHandDetailsOpen, closePrivateHandDetails, getTargetLifecycleInput } = input;
  const scopeKey = ordinaryPlayDraftScopeKey(scope);
  const [state, dispatch] = useReducer(reduceOrdinaryPlayDraft, scope, createOrdinaryPlayDraftState);
  const committedScopeRef = useRef<CommittedScope>({ key: scopeKey, value: scope, generation: 0 });
  const committedStateRef = useRef<OrdinaryPlayDraftState>(state);
  const committedTargetLifecycleRef = useRef<OrdinaryPlayDraftTargetLifecycleInput | null>(null);
  const targetEligibilityModeKeyRef = useRef("");
  const deferredTimersRef = useRef(new Map<DeferredResetName, ReturnType<typeof setTimeout>>());
  const pendingResetKeysRef = useRef<Record<DeferredResetName, string>>({ "borrowed-sword": "", wusheng: "", longdan: "" });

  const stateMatchesRender = state.scopeKey === scopeKey;
  const visibleValues = stateMatchesRender
    ? state.value
    : ordinaryPlayDraftValuesForScope({
      previous: state,
      nextScope: scope,
      currentActionOwnedByViewer,
      handCardIds,
      targetLifecycle: null,
    });

  useLayoutEffect(() => {
    const lifecycle = getTargetLifecycleInput();
    const committedLifecycle = lifecycleMatchesScope(lifecycle, scope) ? lifecycle : null;
    committedTargetLifecycleRef.current = committedLifecycle;
    const previousCommittedScope = committedScopeRef.current;
    if (previousCommittedScope.key !== scopeKey) {
      const previousState = committedStateRef.current;
      const nextGeneration = previousCommittedScope.generation + 1;
      const value = ordinaryPlayDraftValuesForScope({
        previous: previousState,
        nextScope: scope,
        currentActionOwnedByViewer,
        handCardIds,
        targetLifecycle: committedLifecycle,
      });
      clearDeferredTimers(deferredTimersRef.current, pendingResetKeysRef.current);
      const nextState = { scopeKey, scope, generation: nextGeneration, value };
      committedScopeRef.current = { key: scopeKey, value: scope, generation: nextGeneration };
      committedStateRef.current = nextState;
      dispatch({ type: "reset-scope", scopeKey, scope, generation: nextGeneration, value });
      return;
    }

    committedScopeRef.current = { ...previousCommittedScope, value: scope };
    if (state.scopeKey === scopeKey && state.generation === previousCommittedScope.generation) {
      committedStateRef.current = state;
    }
  });

  const setField = useCallback(<K extends DraftField>(field: K, value: SetStateAction<DraftFieldValue<K>>) => {
    const committed = committedScopeRef.current;
    if (committed.key !== scopeKey || committed.generation !== state.generation
      || state.scopeKey !== scopeKey || !stateMatchesRender) return;
    dispatch({ type: "set", scopeKey, generation: state.generation, field, value });
  }, [scopeKey, state.generation, state.scopeKey, stateMatchesRender]);
  const setSelected = useCallback<Dispatch<SetStateAction<string>>>((value) => setField("selected", value), [setField]);
  const setInspectOnlyHandCardId = useCallback<Dispatch<SetStateAction<string>>>((value) => setField("inspectOnlyHandCardId", value), [setField]);
  const setWushengMode = useCallback<Dispatch<SetStateAction<OrdinaryPlayDraftValues["wushengMode"]>>>((value) => setField("wushengMode", value), [setField]);
  const setLongdanMode = useCallback<Dispatch<SetStateAction<OrdinaryPlayDraftValues["longdanMode"]>>>((value) => setField("longdanMode", value), [setField]);
  const setTargetIds = useCallback<Dispatch<SetStateAction<string[]>>>((value) => setField("targetIds", value), [setField]);
  const setBorrowedSwordTargetId = useCallback<Dispatch<SetStateAction<string>>>((value) => setField("borrowedSwordTargetId", value), [setField]);
  const setLocalPlayTargetNotice = useCallback<Dispatch<SetStateAction<LocalPlayTargetNotice | null>>>((value) => setField("localPlayTargetNotice", value), [setField]);
  const setSerpentMode = useCallback<Dispatch<SetStateAction<boolean>>>((value) => setField("serpentMode", value), [setField]);
  const setSerpentSelected = useCallback<Dispatch<SetStateAction<string[]>>>((value) => setField("serpentSelected", value), [setField]);

  const isCurrentScope = useCallback(() => stateMatchesRender
    && state.scopeKey === scopeKey
    && committedScopeRef.current.key === scopeKey
    && committedScopeRef.current.generation === state.generation, [scopeKey, state.generation, state.scopeKey, stateMatchesRender]);

  const handActionIdentity = JSON.stringify([
    scope.roomCode,
    scope.viewerId,
    scope.phase ?? "",
    scope.actionRevision,
    scope.actorId ?? "",
    scope.actionKind,
  ]);
  const handActionIdentityRef = useRef(handActionIdentity);
  useEffect(() => {
    if (handActionIdentityRef.current === handActionIdentity) return;
    handActionIdentityRef.current = handActionIdentity;
    if (!currentActionOwnedByViewer || scope.actionKind === "none") return;
    if (privateHandDetailsOpen) closePrivateHandDetails();
  }, [handActionIdentity, closePrivateHandDetails, currentActionOwnedByViewer, privateHandDetailsOpen, scope.actionKind]);

  useEffect(() => {
    const nextInspectOnlyId = inspectionCardAfterHandChange(visibleValues.inspectOnlyHandCardId, handCardIds);
    if (nextInspectOnlyId !== visibleValues.inspectOnlyHandCardId) setInspectOnlyHandCardId(nextInspectOnlyId);
  }, [handCardIds, setInspectOnlyHandCardId, visibleValues.inspectOnlyHandCardId]);

  useEffect(() => {
    const lifecycle = committedTargetLifecycleRef.current;
    if (!lifecycleMatchesScope(lifecycle, scope) || !stateMatchesRender) return;

    if (targetEligibilityModeKeyRef.current !== lifecycle.targetEligibilityModeKey) {
      targetEligibilityModeKeyRef.current = lifecycle.targetEligibilityModeKey;
      setLocalPlayTargetNotice((notice) => noticeAfterTargetModeChange(notice));
    }

    const scheduleReset = (
      name: DeferredResetName,
      key: string,
      fieldMatches: (latest: OrdinaryPlayDraftValues) => boolean,
      remainsInvalid: (latest: OrdinaryPlayDraftValues, latestLifecycle: OrdinaryPlayDraftTargetLifecycleInput) => boolean,
      apply: (latest: OrdinaryPlayDraftValues, latestLifecycle: OrdinaryPlayDraftTargetLifecycleInput) => void,
    ) => {
      if (pendingResetKeysRef.current[name] === key) return;
      const oldTimer = deferredTimersRef.current.get(name);
      if (oldTimer) clearTimeout(oldTimer);
      pendingResetKeysRef.current[name] = key;
      const generation = state.generation;
      const timer = setTimeout(() => {
        deferredTimersRef.current.delete(name);
        if (pendingResetKeysRef.current[name] !== key) return;
        pendingResetKeysRef.current[name] = "";
        const latestScope = committedScopeRef.current;
        const latestState = committedStateRef.current;
        const latestLifecycle = committedTargetLifecycleRef.current;
        if (latestScope.key !== scopeKey || latestScope.generation !== generation
          || latestState.scopeKey !== scopeKey || latestState.generation !== generation
          || !fieldMatches(latestState.value) || !lifecycleMatchesScope(latestLifecycle, latestScope.value)
          || !remainsInvalid(latestState.value, latestLifecycle)) return;
        apply(latestState.value, latestLifecycle);
      }, 0);
      deferredTimersRef.current.set(name, timer);
    };

    const clearReset = (name: DeferredResetName) => {
      const timer = deferredTimersRef.current.get(name);
      if (timer) clearTimeout(timer);
      deferredTimersRef.current.delete(name);
      pendingResetKeysRef.current[name] = "";
    };

    const borrowedSwordTargetId = visibleValues.borrowedSwordTargetId;
    const borrowedSwordInvalid = Boolean(borrowedSwordTargetId)
      && (!lifecycle.borrowedSwordSelectionActive || !lifecycle.borrowedSwordEligibleTargetIds.includes(borrowedSwordTargetId));
    if (!borrowedSwordInvalid) clearReset("borrowed-sword");
    else {
      const key = JSON.stringify([scopeKey, state.generation, borrowedSwordTargetId, lifecycle.borrowedSwordSelectionActive, ...lifecycle.borrowedSwordEligibleTargetIds]);
      scheduleReset("borrowed-sword", key,
        (latest) => latest.borrowedSwordTargetId === borrowedSwordTargetId,
        (latest, latestLifecycle) => Boolean(latest.borrowedSwordTargetId)
          && (!latestLifecycle.borrowedSwordSelectionActive || !latestLifecycle.borrowedSwordEligibleTargetIds.includes(latest.borrowedSwordTargetId)),
        () => dispatch({ type: "set", scopeKey, generation: state.generation, field: "borrowedSwordTargetId", value: "" }));
    }

    const wushengMode = visibleValues.wushengMode;
    const wushengInvalid = wushengMode === "play" && !lifecycle.canUseWushengInPlay
      || wushengMode === "response" && !lifecycle.canUseWushengInResponse;
    if (!wushengMode || !wushengInvalid) clearReset("wusheng");
    else {
      const key = JSON.stringify([scopeKey, state.generation, wushengMode, lifecycle.canUseWushengInPlay, lifecycle.canUseWushengInResponse]);
      scheduleReset("wusheng", key,
        (latest) => latest.wushengMode === wushengMode,
        (latest, latestLifecycle) => latest.wushengMode === "play" && !latestLifecycle.canUseWushengInPlay
          || latest.wushengMode === "response" && !latestLifecycle.canUseWushengInResponse,
        (_latest, latestLifecycle) => {
          dispatch({ type: "set", scopeKey, generation: state.generation, field: "wushengMode", value: null });
          dispatch({ type: "set", scopeKey, generation: state.generation, field: "selected", value: "" });
          dispatch({ type: "set", scopeKey, generation: state.generation, field: "targetIds", value: [] });
          if (wushengMode === "response" && !latestLifecycle.canUseWushengInResponse) latestLifecycle.clearResponseProvider();
        });
    }

    const longdanMode = visibleValues.longdanMode;
    const longdanInvalid = longdanMode === "play" && !lifecycle.canUseLongdanInPlay
      || longdanMode === "response" && !lifecycle.canUseLongdanInResponse;
    if (!longdanMode || !longdanInvalid) clearReset("longdan");
    else {
      const key = JSON.stringify([scopeKey, state.generation, longdanMode, lifecycle.canUseLongdanInPlay, lifecycle.canUseLongdanInResponse]);
      scheduleReset("longdan", key,
        (latest) => latest.longdanMode === longdanMode,
        (latest, latestLifecycle) => latest.longdanMode === "play" && !latestLifecycle.canUseLongdanInPlay
          || latest.longdanMode === "response" && !latestLifecycle.canUseLongdanInResponse,
        (_latest, latestLifecycle) => {
          dispatch({ type: "set", scopeKey, generation: state.generation, field: "longdanMode", value: null });
          dispatch({ type: "set", scopeKey, generation: state.generation, field: "selected", value: "" });
          dispatch({ type: "set", scopeKey, generation: state.generation, field: "targetIds", value: [] });
          if (longdanMode === "response" && !latestLifecycle.canUseLongdanInResponse) latestLifecycle.clearResponseProvider();
        });
    }
  });

  useLayoutEffect(() => () => {
    committedTargetLifecycleRef.current = null;
    clearDeferredTimers(deferredTimersRef.current, pendingResetKeysRef.current);
  }, []);

  return {
    ...visibleValues,
    setSelected,
    setInspectOnlyHandCardId,
    setWushengMode,
    setLongdanMode,
    setTargetIds,
    setBorrowedSwordTargetId,
    setLocalPlayTargetNotice,
    setSerpentMode,
    setSerpentSelected,
    isCurrentScope,
  };
}

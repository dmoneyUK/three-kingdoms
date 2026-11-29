import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, type Dispatch, type SetStateAction } from "react";
import {
  createOrdinaryPlayDraftState,
  ordinaryHandActionIdentity,
  inspectionCardAfterHandChange,
  noticeAfterTargetModeChange,
  ordinaryPlayDraftScopeKey,
  reconcileOrdinaryTargetIdentity,
  reduceOrdinaryPlayDraft,
  sameOrdinaryPlayDraftScope,
  targetActionIdentity,
  type LocalPlayTargetNotice,
  type OrdinaryPlayDraftScope,
  type OrdinaryPlayDraftValues,
} from "./ordinary-play-draft";

type DraftField = keyof OrdinaryPlayDraftValues;
type DraftFieldValue<K extends DraftField> = OrdinaryPlayDraftValues[K];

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
  const [state, dispatch] = useReducer(reduceOrdinaryPlayDraft, scopeKey, createOrdinaryPlayDraftState);
  const scopeRef = useRef({ key: scopeKey, value: scope });
  const previousScopeRef = useRef({ key: scopeKey, value: scope });
  const pendingScopeNoticeRef = useRef<{ scopeKey: string; notice: LocalPlayTargetNotice | null } | null>(null);
  const targetActionIdentityRef = useRef(targetActionIdentity(scope));
  const targetEligibilityModeKeyRef = useRef("");
  const pendingBorrowedSwordResetRef = useRef("");
  const pendingWushengResetRef = useRef("");
  const pendingLongdanResetRef = useRef("");
  useLayoutEffect(() => {
    scopeRef.current = { key: scopeKey, value: scope };
  }, [scope, scopeKey]);

  const setField = useCallback(<K extends DraftField>(field: K, value: SetStateAction<DraftFieldValue<K>>) => {
    if (state.scopeKey !== scopeRef.current.key) return;
    dispatch({ type: "set", scopeKey: state.scopeKey, field, value });
  }, [state.scopeKey]);
  const setSelected = useCallback<Dispatch<SetStateAction<string>>>((value) => setField("selected", value), [setField]);
  const setInspectOnlyHandCardId = useCallback<Dispatch<SetStateAction<string>>>((value) => setField("inspectOnlyHandCardId", value), [setField]);
  const setWushengMode = useCallback<Dispatch<SetStateAction<OrdinaryPlayDraftValues["wushengMode"]>>>((value) => setField("wushengMode", value), [setField]);
  const setLongdanMode = useCallback<Dispatch<SetStateAction<OrdinaryPlayDraftValues["longdanMode"]>>>((value) => setField("longdanMode", value), [setField]);
  const setTargetIds = useCallback<Dispatch<SetStateAction<string[]>>>((value) => setField("targetIds", value), [setField]);
  const setBorrowedSwordTargetId = useCallback<Dispatch<SetStateAction<string>>>((value) => setField("borrowedSwordTargetId", value), [setField]);
  const setLocalPlayTargetNotice = useCallback<Dispatch<SetStateAction<LocalPlayTargetNotice | null>>>((value) => setField("localPlayTargetNotice", value), [setField]);
  const setSerpentMode = useCallback<Dispatch<SetStateAction<boolean>>>((value) => setField("serpentMode", value), [setField]);
  const setSerpentSelected = useCallback<Dispatch<SetStateAction<string[]>>>((value) => setField("serpentSelected", value), [setField]);
  const expectedScopeKey = scopeKey;
  const renderedStateScopeKey = state.scopeKey;
  const isCurrentScope = useCallback(() => renderedStateScopeKey === scopeRef.current.key
    && scopeRef.current.key === expectedScopeKey, [expectedScopeKey, renderedStateScopeKey]);

  useEffect(() => {
    const previous = previousScopeRef.current;
    if (sameOrdinaryPlayDraftScope(previous.value, scope)) return;
    previousScopeRef.current = { key: scopeKey, value: scope };
    pendingScopeNoticeRef.current = null;
    const clearNotice = previous.value.roomCode !== scope.roomCode || previous.value.viewerId !== scope.viewerId;
    const clearInspection = clearNotice
      || currentActionOwnedByViewer && scope.actionKind !== "none"
        && ordinaryHandActionIdentity(previous.value) !== ordinaryHandActionIdentity(scope);
    const timer = setTimeout(() => {
      const pendingNotice = pendingScopeNoticeRef.current;
      pendingScopeNoticeRef.current = null;
      dispatch({
        type: "reset-scope",
        scopeKey,
        clearNotice,
        clearInspection,
        ...(pendingNotice?.scopeKey === scopeKey ? { notice: pendingNotice.notice } : {}),
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [currentActionOwnedByViewer, scope, scopeKey]);

  const handActionIdentity = ordinaryHandActionIdentity(scope);
  const handActionIdentityRef = useRef(handActionIdentity);
  useEffect(() => {
    if (handActionIdentityRef.current === handActionIdentity) return;
    handActionIdentityRef.current = handActionIdentity;
    if (!currentActionOwnedByViewer || scope.actionKind === "none") return;
    if (privateHandDetailsOpen) closePrivateHandDetails();
  }, [handActionIdentity, closePrivateHandDetails, currentActionOwnedByViewer, privateHandDetailsOpen, scope.actionKind]);

  const handCardIdsKey = handCardIds.join("\u001f");
  useEffect(() => {
    const inspectOnlyId = state.value.inspectOnlyHandCardId;
    const nextInspectOnlyId = inspectionCardAfterHandChange(inspectOnlyId, handCardIds);
    if (nextInspectOnlyId === inspectOnlyId) return;
    setInspectOnlyHandCardId(nextInspectOnlyId);
  }, [handCardIdsKey, handCardIds, setInspectOnlyHandCardId, state.value.inspectOnlyHandCardId]);

  useEffect(() => {
    const lifecycleInput = getTargetLifecycleInput();
    if (!lifecycleInput) return;

    if (targetEligibilityModeKeyRef.current !== lifecycleInput.targetEligibilityModeKey) {
      targetEligibilityModeKeyRef.current = lifecycleInput.targetEligibilityModeKey;
      setLocalPlayTargetNotice((notice) => noticeAfterTargetModeChange(notice));
    }

    const previousTargetIdentity = targetActionIdentityRef.current;
    const nextTargetIdentity = {
      roomCode: lifecycleInput.roomCode,
      viewerId: lifecycleInput.viewerId,
      actionRevision: lifecycleInput.actionRevision,
    };
    const targetIdentityResult = reconcileOrdinaryTargetIdentity({
      previous: previousTargetIdentity,
      next: nextTargetIdentity,
      targetIds: state.value.targetIds,
      normalSelectionActive: lifecycleInput.normalSelectionActive,
      eligibleTargetIds: lifecycleInput.eligibleTargetIds,
    });
    if (targetIdentityResult.changed) {
      targetActionIdentityRef.current = nextTargetIdentity;
      if (state.scopeKey !== scopeRef.current.key) {
        pendingScopeNoticeRef.current = { scopeKey: scopeRef.current.key, notice: targetIdentityResult.notice };
      } else {
        setLocalPlayTargetNotice(targetIdentityResult.notice);
      }
    }

    const borrowedSwordTargetId = state.value.borrowedSwordTargetId;
    const borrowedSwordEligible = lifecycleInput.borrowedSwordSelectionActive
      && lifecycleInput.borrowedSwordEligibleTargetIds.includes(borrowedSwordTargetId);
    if (!borrowedSwordTargetId || borrowedSwordEligible) pendingBorrowedSwordResetRef.current = "";
    else {
      const resetKey = JSON.stringify([scopeKey, borrowedSwordTargetId, lifecycleInput.borrowedSwordSelectionActive, ...lifecycleInput.borrowedSwordEligibleTargetIds]);
      if (pendingBorrowedSwordResetRef.current !== resetKey) {
        pendingBorrowedSwordResetRef.current = resetKey;
        setTimeout(() => setBorrowedSwordTargetId(""), 0);
      }
    }

    const wushengMode = state.value.wushengMode;
    const wushengModeValid = wushengMode === "play" && lifecycleInput.canUseWushengInPlay
      || wushengMode === "response" && lifecycleInput.canUseWushengInResponse;
    if (!wushengMode || wushengModeValid) pendingWushengResetRef.current = "";
    else {
      const resetKey = JSON.stringify([scopeKey, wushengMode, lifecycleInput.canUseWushengInPlay, lifecycleInput.canUseWushengInResponse]);
      if (pendingWushengResetRef.current !== resetKey) {
        pendingWushengResetRef.current = resetKey;
        setTimeout(() => {
          setWushengMode(null);
          setSelected("");
          setTargetIds([]);
          if (!lifecycleInput.canUseWushengInResponse) lifecycleInput.clearResponseProvider();
        }, 0);
      }
    }

    const longdanMode = state.value.longdanMode;
    const longdanModeValid = longdanMode === "play" && lifecycleInput.canUseLongdanInPlay
      || longdanMode === "response" && lifecycleInput.canUseLongdanInResponse;
    if (!longdanMode || longdanModeValid) pendingLongdanResetRef.current = "";
    else {
      const resetKey = JSON.stringify([scopeKey, longdanMode, lifecycleInput.canUseLongdanInPlay, lifecycleInput.canUseLongdanInResponse]);
      if (pendingLongdanResetRef.current !== resetKey) {
        pendingLongdanResetRef.current = resetKey;
        setTimeout(() => {
          setLongdanMode(null);
          setSelected("");
          setTargetIds([]);
          if (!lifecycleInput.canUseLongdanInResponse) lifecycleInput.clearResponseProvider();
        }, 0);
      }
    }
  });

  return {
    ...state.value,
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

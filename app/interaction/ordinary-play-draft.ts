import type { VerifiedPlayerCopySegment } from "../../game/verified-player-copy";

export type OrdinaryPlayDraftScope = {
  roomCode: string;
  viewerId: string;
  actionRevision: string;
  turnSeat: number | null;
  phase: string | null;
  actorId: string | null;
  actionKind: string;
};

export type LocalPlayTargetNotice = {
  roomCode: string;
  viewerId: string;
  actionRevision: string;
  modeKey: string;
  targetId: string;
  message: string;
  segments?: readonly VerifiedPlayerCopySegment[];
  stale?: boolean;
};

export type OrdinaryPlayDraftValues = {
  selected: string;
  inspectOnlyHandCardId: string;
  wushengMode: "play" | "response" | null;
  longdanMode: "play" | "response" | null;
  targetIds: string[];
  borrowedSwordTargetId: string;
  localPlayTargetNotice: LocalPlayTargetNotice | null;
  serpentMode: boolean;
  serpentSelected: string[];
};

export type OrdinaryPlayDraftState = {
  scopeKey: string;
  value: OrdinaryPlayDraftValues;
};

export type OrdinaryPlayDraftAction =
  | {
    type: "set";
    scopeKey: string;
    field: keyof OrdinaryPlayDraftValues;
    value: unknown;
  }
  | { type: "reset-scope"; scopeKey: string; clearNotice: boolean; clearInspection?: boolean; notice?: LocalPlayTargetNotice | null };

export type TargetActionIdentity = Pick<OrdinaryPlayDraftScope, "roomCode" | "viewerId" | "actionRevision">;

export function ordinaryPlayDraftScopeKey(scope: OrdinaryPlayDraftScope): string {
  return JSON.stringify([
    scope.roomCode,
    scope.viewerId,
    scope.actionRevision,
    scope.turnSeat,
    scope.phase,
    scope.actorId,
    scope.actionKind,
  ]);
}

export function ordinaryHandActionIdentity(scope: OrdinaryPlayDraftScope): string {
  return JSON.stringify([
    scope.roomCode,
    scope.viewerId,
    scope.phase ?? "",
    scope.actionRevision,
    scope.actorId ?? "",
    scope.actionKind,
  ]);
}

export function sameOrdinaryPlayDraftScope(left: OrdinaryPlayDraftScope, right: OrdinaryPlayDraftScope): boolean {
  return ordinaryPlayDraftScopeKey(left) === ordinaryPlayDraftScopeKey(right);
}

export function targetActionIdentity(scope: TargetActionIdentity): TargetActionIdentity {
  return { roomCode: scope.roomCode, viewerId: scope.viewerId, actionRevision: scope.actionRevision };
}

export function sameTargetActionIdentity(left: TargetActionIdentity, right: TargetActionIdentity): boolean {
  return left.roomCode === right.roomCode
    && left.viewerId === right.viewerId
    && left.actionRevision === right.actionRevision;
}

export function emptyOrdinaryPlayDraftValues(): OrdinaryPlayDraftValues {
  return {
    selected: "",
    inspectOnlyHandCardId: "",
    wushengMode: null,
    longdanMode: null,
    targetIds: [],
    borrowedSwordTargetId: "",
    localPlayTargetNotice: null,
    serpentMode: false,
    serpentSelected: [],
  };
}

export function createOrdinaryPlayDraftState(scopeKey: string): OrdinaryPlayDraftState {
  return { scopeKey, value: emptyOrdinaryPlayDraftValues() };
}

export function reduceOrdinaryPlayDraft(
  state: OrdinaryPlayDraftState,
  action: OrdinaryPlayDraftAction,
): OrdinaryPlayDraftState {
  if (action.type === "reset-scope") {
    const value = emptyOrdinaryPlayDraftValues();
    if (!action.clearNotice) {
      value.localPlayTargetNotice = Object.hasOwn(action, "notice")
        ? action.notice ?? null
        : state.value.localPlayTargetNotice;
    }
    if (!action.clearInspection) value.inspectOnlyHandCardId = state.value.inspectOnlyHandCardId;
    return { scopeKey: action.scopeKey, value };
  }

  const current = state.scopeKey === action.scopeKey ? state : createOrdinaryPlayDraftState(action.scopeKey);
  const prior = current.value[action.field];
  const next = typeof action.value === "function"
    ? (action.value as (value: unknown) => unknown)(prior)
    : action.value;
  if (Object.is(prior, next)) return current;
  return {
    scopeKey: action.scopeKey,
    value: { ...current.value, [action.field]: next } as OrdinaryPlayDraftValues,
  };
}

export function toggleOrderedSelection(selection: readonly string[], id: string, maximum: number): string[] {
  if (!id || !Number.isInteger(maximum) || maximum < 1) return [...selection];
  if (selection.includes(id)) return selection.filter((selectedId) => selectedId !== id);
  return selection.length >= maximum ? [...selection] : [...selection, id];
}

export function toggleSingleSelection(currentId: string, nextId: string): string {
  return currentId === nextId ? "" : nextId;
}

export function deriveOrdinaryTargetEligibilityActionAvailable(input: {
  serpentMode: boolean;
  cardAvailable: boolean;
  ordinaryTurnSerpentAuthorized: boolean;
  ordinaryTurnPlayAuthorized: boolean;
}): boolean {
  return input.serpentMode
    ? input.ordinaryTurnSerpentAuthorized
    : Boolean(input.cardAvailable && input.ordinaryTurnPlayAuthorized);
}

export function ordinaryPlayTargetModeKey(input: {
  serpentMode: boolean;
  cardId: string | null;
  effectiveKind: string | null;
  wushengMode: "play" | "response" | null;
  longdanMode: "play" | "response" | null;
}): string {
  if (input.serpentMode) return "serpent_spear_attack:Attack";
  if (!input.cardId || !input.effectiveKind) return "";
  return `card:${input.cardId}:${input.effectiveKind}:${input.wushengMode ?? ""}:${input.longdanMode ?? ""}`;
}

export function toggleOrdinaryPlayTarget(input: {
  targetIds: readonly string[];
  playerId: string;
  authorized: boolean;
  eligibleTargetIds: ReadonlySet<string>;
  maximumTargets: number;
  forceSingleTarget?: boolean;
}): string[] {
  if (!input.authorized || !input.playerId || !input.eligibleTargetIds.has(input.playerId)) return [...input.targetIds];
  if (input.forceSingleTarget) return [input.playerId];
  return input.maximumTargets > 1
    ? toggleOrderedSelection(input.targetIds, input.playerId, input.maximumTargets)
    : [input.playerId];
}

export function ordinaryPlayTargetsAreValid(
  targetIds: readonly string[],
  eligibleTargetIds: ReadonlySet<string>,
  maximumTargets: number,
): boolean {
  return targetIds.length > 0
    && targetIds.length <= maximumTargets
    && new Set(targetIds).size === targetIds.length
    && targetIds.every((id) => eligibleTargetIds.has(id));
}

export function reconcileOrdinaryTargetIdentity(input: {
  previous: TargetActionIdentity;
  next: TargetActionIdentity;
  targetIds: readonly string[];
  normalSelectionActive: boolean;
  eligibleTargetIds: ReadonlySet<string>;
}): { changed: boolean; notice: LocalPlayTargetNotice | null } {
  if (sameTargetActionIdentity(input.previous, input.next)) return { changed: false, notice: null };
  if (input.previous.roomCode !== input.next.roomCode || input.previous.viewerId !== input.next.viewerId) {
    return { changed: true, notice: null };
  }
  if (!input.normalSelectionActive) return { changed: true, notice: null };
  const invalidatedTarget = input.targetIds.find((id) => !input.eligibleTargetIds.has(id));
  return {
    changed: true,
    notice: invalidatedTarget ? {
      roomCode: input.next.roomCode,
      viewerId: input.next.viewerId,
      actionRevision: input.next.actionRevision,
      modeKey: "stale",
      targetId: invalidatedTarget,
      message: "Target is no longer eligible. Select another target.",
      stale: true,
    } : null,
  };
}

export function noticeAfterTargetModeChange(notice: LocalPlayTargetNotice | null): LocalPlayTargetNotice | null {
  return notice?.stale ? notice : null;
}

export function inspectionCardAfterHandChange(
  inspectOnlyHandCardId: string,
  handCardIds: readonly string[],
): string {
  return inspectOnlyHandCardId && !handCardIds.includes(inspectOnlyHandCardId) ? "" : inspectOnlyHandCardId;
}

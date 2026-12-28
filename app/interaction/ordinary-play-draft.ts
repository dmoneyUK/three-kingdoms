import type { VerifiedPlayerCopySegment } from "../../game/verified-player-copy";
import type { Room } from "../room-session/room-contracts";

export type OrdinaryDiscardDraftContext = Readonly<{
  scopeKey: string;
  handIds: ReadonlySet<string>;
  required: number;
}>;

/** The server authorizes the turn; the client only scopes a manual selection. */
export function ordinaryDiscardDraftContext(room: Pick<Room,
  "code" | "status" | "phase" | "meId" | "isMyTurn" | "isMyAction" | "turnSeat" | "actionRevision"
  | "publicPresentationTurn" | "currentAction" | "myHand" | "players"
> | null, sessionEpoch: number, instance: string | null): OrdinaryDiscardDraftContext | null {
  const action = room?.currentAction;
  const viewer = room?.players.find((player) => player.id === room.meId);
  if (!room || room.status !== "playing" || room.phase !== "discard" || !room.isMyTurn || !room.isMyAction
    || !room.meId || room.turnSeat === null || !viewer || viewer.seat !== room.turnSeat
    || !Number.isSafeInteger(viewer.hp) || viewer.hp === null || viewer.hp < 0
    || action?.kind !== "turn" || action.actorId !== room.meId || !action.legalActions.includes("discard_cards")) return null;
  const handIds = new Set(room.myHand.map((card) => card.id));
  if (handIds.size !== room.myHand.length || handIds.has("")) return null;
  return {
    scopeKey: JSON.stringify([room.code, room.meId, sessionEpoch, instance, room.turnSeat,
      room.publicPresentationTurn?.epoch ?? null, room.actionRevision ?? null]),
    handIds,
    required: Math.max(0, handIds.size - viewer.hp),
  };
}

export function reconcileOrdinaryDiscardSelection(ids: readonly string[], context: OrdinaryDiscardDraftContext | null): string[] {
  if (!context) return [];
  return [...new Set(ids)].filter((id) => context.handIds.has(id)).slice(0, context.required);
}

export function ordinaryDiscardSelectionComplete(ids: readonly string[], context: OrdinaryDiscardDraftContext | null): boolean {
  return Boolean(context && ids.length === context.required && new Set(ids).size === ids.length
    && ids.every((id) => context.handIds.has(id)));
}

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
  scope: OrdinaryPlayDraftScope;
  generation: number;
  value: OrdinaryPlayDraftValues;
};

export type OrdinaryPlayDraftAction =
  | {
    type: "set";
    scopeKey: string;
    generation: number;
    field: keyof OrdinaryPlayDraftValues;
    value: unknown;
  }
  | {
    type: "reset-scope";
    scopeKey: string;
    scope: OrdinaryPlayDraftScope;
    generation: number;
    value: OrdinaryPlayDraftValues;
  };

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

export function createOrdinaryPlayDraftState(scope: OrdinaryPlayDraftScope, generation = 0): OrdinaryPlayDraftState {
  return { scopeKey: ordinaryPlayDraftScopeKey(scope), scope, generation, value: emptyOrdinaryPlayDraftValues() };
}

export function ordinaryPlayDraftValuesForScope(input: {
  previous: OrdinaryPlayDraftState;
  nextScope: OrdinaryPlayDraftScope;
  currentActionOwnedByViewer: boolean;
  handCardIds: readonly string[];
  targetLifecycle: {
    roomCode: string;
    viewerId: string;
    actionRevision: string;
    normalSelectionActive: boolean;
    eligibleTargetIds: ReadonlySet<string>;
  } | null;
}): OrdinaryPlayDraftValues {
  const value = emptyOrdinaryPlayDraftValues();
  const { previous, nextScope } = input;
  const sameRoomViewer = previous.scope.roomCode === nextScope.roomCode
    && previous.scope.viewerId === nextScope.viewerId;
  if (!sameRoomViewer) return value;

  const clearInspection = input.currentActionOwnedByViewer
    && nextScope.actionKind !== "none"
    && ordinaryHandActionIdentity(previous.scope) !== ordinaryHandActionIdentity(nextScope);
  if (!clearInspection) {
    value.inspectOnlyHandCardId = inspectionCardAfterHandChange(previous.value.inspectOnlyHandCardId, input.handCardIds);
  }

  const priorNotice = previous.value.localPlayTargetNotice;
  if (priorNotice?.stale === true
    && priorNotice.roomCode === nextScope.roomCode
    && priorNotice.viewerId === nextScope.viewerId) {
    value.localPlayTargetNotice = priorNotice;
  }

  const lifecycle = input.targetLifecycle;
  const lifecycleMatchesScope = Boolean(lifecycle
    && lifecycle.roomCode === nextScope.roomCode
    && lifecycle.viewerId === nextScope.viewerId
    && lifecycle.actionRevision === nextScope.actionRevision);
  if (lifecycleMatchesScope && lifecycle) {
    const invalidated = reconcileOrdinaryTargetIdentity({
      previous: targetActionIdentity(previous.scope),
      next: {
        roomCode: lifecycle.roomCode,
        viewerId: lifecycle.viewerId,
        actionRevision: lifecycle.actionRevision,
      },
      targetIds: previous.value.targetIds,
      normalSelectionActive: lifecycle.normalSelectionActive,
      eligibleTargetIds: lifecycle.eligibleTargetIds,
    });
    if (invalidated.notice) value.localPlayTargetNotice = invalidated.notice;
  }

  return value;
}

export function reduceOrdinaryPlayDraft(
  state: OrdinaryPlayDraftState,
  action: OrdinaryPlayDraftAction,
): OrdinaryPlayDraftState {
  if (action.type === "reset-scope") {
    if (action.scopeKey !== ordinaryPlayDraftScopeKey(action.scope)
      || action.generation <= state.generation) return state;
    return {
      scopeKey: action.scopeKey,
      scope: action.scope,
      generation: action.generation,
      value: { ...action.value },
    };
  }

  if (state.scopeKey !== action.scopeKey || state.generation !== action.generation) return state;
  const prior = state.value[action.field];
  const next = typeof action.value === "function"
    ? (action.value as (value: unknown) => unknown)(prior)
    : action.value;
  if (Object.is(prior, next)) return state;
  return {
    ...state,
    value: { ...state.value, [action.field]: next } as OrdinaryPlayDraftValues,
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

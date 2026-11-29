export type TargetCardDraftSelection =
  | { zone: "hand"; index: number }
  | { zone: "equipment" | "judgement"; id: string }
  | null;

export type TargetCardDraftScope = {
  roomCode: string;
  viewerId: string;
  actionRevision: string;
  turnSeat: number | null;
  phase: string | null;
  targetId: string;
  actionKind: string;
  actorId: string | null;
  pendingActorId: string | null;
};

export type TargetCardDraftTarget = {
  id: string;
  alive: boolean;
  handCount: number;
  equipmentCardIds: readonly string[];
  judgementCardIds: readonly string[];
};

export type TargetCardDraftState = {
  scopeKey: string;
  selection: TargetCardDraftSelection;
};

export type TargetCardDraftAction =
  | { type: "reset"; scopeKey: string }
  | { type: "select"; scopeKey: string; selection: TargetCardDraftSelection };

export function targetCardDraftScopeKey(scope: TargetCardDraftScope): string {
  return JSON.stringify([
    scope.roomCode,
    scope.viewerId,
    scope.actionRevision,
    scope.turnSeat,
    scope.phase,
    scope.targetId,
    scope.actionKind,
    scope.actorId,
    scope.pendingActorId,
  ]);
}

export function createTargetCardDraftState(scopeKey: string): TargetCardDraftState {
  return { scopeKey, selection: null };
}

export function reduceTargetCardDraft(
  state: TargetCardDraftState,
  action: TargetCardDraftAction,
): TargetCardDraftState {
  if (action.type === "reset") return createTargetCardDraftState(action.scopeKey);
  if (action.scopeKey !== state.scopeKey || sameTargetCardDraftSelection(state.selection, action.selection)) return state;
  return { ...state, selection: action.selection };
}

export function sameTargetCardDraftSelection(
  first: TargetCardDraftSelection,
  second: TargetCardDraftSelection,
): boolean {
  if (first === second) return true;
  if (!first || !second || first.zone !== second.zone) return false;
  return first.zone === "hand" && second.zone === "hand"
    ? first.index === second.index
    : first.zone !== "hand" && second.zone !== "hand" && first.id === second.id;
}

export function targetCardDraftSelectionKey(selection: TargetCardDraftSelection): string {
  if (!selection) return "";
  return selection.zone === "hand" ? `hand:${selection.index}` : selection.id;
}

export function targetCardDraftSelectionFromKey(
  key: string,
  expectedTargetId: string,
  target: TargetCardDraftTarget | null,
  eligibleKeys: readonly string[],
): TargetCardDraftSelection | undefined {
  if (!target || !target.alive || !expectedTargetId || target.id !== expectedTargetId || !eligibleKeys.includes(key)) return undefined;
  const handPosition = /^hand:(0|[1-9]\d*)$/.exec(key);
  if (handPosition) {
    const index = Number(handPosition[1]);
    return Number.isSafeInteger(index) && index < target.handCount ? { zone: "hand", index } : undefined;
  }
  const inEquipment = target.equipmentCardIds.includes(key);
  const inJudgement = target.judgementCardIds.includes(key);
  if (inEquipment === inJudgement) return undefined;
  return inEquipment ? { zone: "equipment", id: key } : { zone: "judgement", id: key };
}

export function targetCardDraftSelectionIsEligible(
  selection: TargetCardDraftSelection,
  expectedTargetId: string,
  target: TargetCardDraftTarget | null,
  eligibleKeys: readonly string[],
): selection is Exclude<TargetCardDraftSelection, null> {
  if (!selection) return false;
  const resolved = targetCardDraftSelectionFromKey(
    targetCardDraftSelectionKey(selection),
    expectedTargetId,
    target,
    eligibleKeys,
  );
  return sameTargetCardDraftSelection(selection, resolved ?? null);
}

export function targetCardDraftMeetsMinimum(
  selection: TargetCardDraftSelection,
  minimum: 0 | 1,
  expectedTargetId: string,
  target: TargetCardDraftTarget | null,
  eligibleKeys: readonly string[],
): boolean {
  if (!selection) return minimum === 0;
  return targetCardDraftSelectionIsEligible(selection, expectedTargetId, target, eligibleKeys);
}

export function targetCardDraftPayload(selection: Exclude<TargetCardDraftSelection, null>): {
  targetCardZone: "hand" | "equipment" | "judgement";
  targetCardIndex?: number;
  targetCardId?: string;
} {
  return selection.zone === "hand"
    ? { targetCardZone: "hand", targetCardIndex: selection.index }
    : { targetCardZone: selection.zone, targetCardId: selection.id };
}

export function targetCardDraftSubmissionKey(scopeKey: string, selection: Exclude<TargetCardDraftSelection, null>): string {
  return JSON.stringify([scopeKey, targetCardDraftSelectionKey(selection)]);
}

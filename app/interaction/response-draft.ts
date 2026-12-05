import type { ResponseOptionView, ResponseRequirement } from "../../game/protocol";

export type ResponseDraftScope = {
  roomCode: string;
  viewerId: string;
  actionRevision: string;
  turnSeat: number | null;
  phase: string | null;
  actorId: string | null;
  actionKind: string;
  responseRequirement: ResponseRequirement | null;
  windowIdentity: string;
};

export function responseDraftScopeKey(scope: ResponseDraftScope): string {
  return JSON.stringify([
    scope.roomCode,
    scope.viewerId,
    scope.actionRevision,
    scope.turnSeat,
    scope.phase,
    scope.actorId,
    scope.actionKind,
    scope.responseRequirement,
    scope.windowIdentity,
  ]);
}

export function selectedResponseProvider(
  options: readonly ResponseOptionView[],
  providerId: string,
): ResponseOptionView | null {
  return options.find((option) => option.providerId === providerId && option.activation === "explicit")
    ?? options.find((option) => option.activation === "implicit")
    ?? null;
}

export function responseSelectedCardIds(
  provider: ResponseOptionView | null,
  selected: string,
  orderedSelected: readonly string[],
): string[] {
  if (provider?.selection?.type !== "cards") return [];
  return provider.selection.max === 1
    ? (selected ? [selected] : [])
    : [...orderedSelected];
}

export function responseSelectionIsComplete(
  provider: ResponseOptionView | null,
  providerId: string,
  selectedIds: readonly string[],
): boolean {
  if (!provider) return false;
  if (provider.selection?.type !== "cards") {
    return provider.activation === "explicit" && providerId === provider.providerId;
  }
  return selectedIds.length >= provider.selection.min
    && selectedIds.length <= provider.selection.max
    && new Set(selectedIds).size === selectedIds.length
    && selectedIds.every((id) => provider.selection?.eligibleCardIds.includes(id));
}

export function responseCostIsValid(
  provider: ResponseOptionView,
  selectedIds: readonly string[],
  handCardIds: ReadonlySet<string>,
): boolean {
  if (!provider.selection) return selectedIds.length === 0;
  return selectedIds.length >= provider.selection.min
    && selectedIds.length <= provider.selection.max
    && new Set(selectedIds).size === selectedIds.length
    && selectedIds.every((id) => handCardIds.has(id) && provider.selection?.eligibleCardIds.includes(id));
}

export function responseSubmissionPayload(providerId: string, selectedIds: readonly string[]): {
  providerId: string;
  cardId?: string;
  cardIds?: string[];
} {
  return {
    providerId,
    ...(selectedIds.length === 1
      ? { cardId: selectedIds[0] }
      : selectedIds.length > 1 ? { cardIds: [...selectedIds] } : {}),
  };
}

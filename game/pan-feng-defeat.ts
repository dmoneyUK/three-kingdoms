/** Public-safe proof of one non-terminal Pan Feng self-loss defeat.
 * No private rescue submissions, hand cards, or roles are included. */
export type PublicPanFengDefeat = {
  semantics: "PROVEN"; visibility: "PUBLIC"; rootEventId: string; rootResolutionId: string;
  interactionId: string; frameId: string; costEventId: string; noRescueEventId: string;
  defeatEventId: string; defeatedPlayerId: string; sourceId: null;
  nextPlayerId: string; nextSeat: number; turnEpoch: number; nextTurnEpoch: number;
  schedulingRevision: number; projectionRevision: number;
};

const record = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const id = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 160;
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Copy only the explicitly public fields of a server-authored proof. */
export function parsePublicPanFengDefeat(value: unknown): PublicPanFengDefeat | null {
  const p = record(value);
  if (!p || p.semantics !== "PROVEN" || p.visibility !== "PUBLIC" || p.sourceId !== null
    || !id(p.rootEventId) || !id(p.rootResolutionId) || !id(p.interactionId) || !id(p.frameId)
    || !id(p.costEventId) || !id(p.noRescueEventId) || !id(p.defeatEventId)
    || !id(p.defeatedPlayerId) || !id(p.nextPlayerId) || p.defeatedPlayerId === p.nextPlayerId
    || !count(p.nextSeat) || !count(p.turnEpoch) || !count(p.nextTurnEpoch) || p.nextTurnEpoch !== p.turnEpoch + 1
    || !count(p.schedulingRevision) || !count(p.projectionRevision)
    || new Set([p.rootEventId, p.costEventId, p.noRescueEventId, p.defeatEventId]).size !== 4) return null;
  return { semantics: "PROVEN", visibility: "PUBLIC", rootEventId: p.rootEventId, rootResolutionId: p.rootResolutionId,
    interactionId: p.interactionId, frameId: p.frameId, costEventId: p.costEventId, noRescueEventId: p.noRescueEventId,
    defeatEventId: p.defeatEventId, defeatedPlayerId: p.defeatedPlayerId, sourceId: null, nextPlayerId: p.nextPlayerId,
    nextSeat: p.nextSeat, turnEpoch: p.turnEpoch, nextTurnEpoch: p.nextTurnEpoch,
    schedulingRevision: p.schedulingRevision, projectionRevision: p.projectionRevision };
}

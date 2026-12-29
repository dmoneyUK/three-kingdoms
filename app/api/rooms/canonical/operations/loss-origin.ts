import type { CanonicalLossOrigin, TriggerOrigin, TriggerPending } from "../../../../../game/pending";
import type { Card } from "../../../../../game/model";
import type { CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function simpleLossContinuation(continuation: Record<string, unknown>, equipment: boolean): boolean {
  if (!equipment) return continuation.resumePending == null && continuation.resumeRecovery == null
    && ["play", "play-struck"].includes(String(continuation.resumePhase));
  const resume = object(continuation.resume);
  return Array.isArray(continuation.remaining) && continuation.remaining.length === 0 && Boolean(resume
    && ["phase", "damage_suffered"].includes(String(resume.kind)) && resume.handLoss == null);
}

/** Attach provenance only at the physical-loss commit that opened this exact notice. */
export function bindCanonicalLossOrigin(pending: TriggerPending, input: {
  originEventId: string; rootEventId: string; rootResolutionId: string;
  affectedPlayerId: string; lossZone: "equipment" | "hand"; card: Card;
}): TriggerPending | null {
  const { continuation: c } = pending;
  const event = input.lossZone === "equipment" ? "equipment_lost" : "hand_lost";
  const loss = c.kind === "equipment_lost_event" ? c.loss : c.kind === "hand_loss_event"
    ? { playerId: c.playerId, lostCards: c.lostCards } : null;
  if (pending.event !== event || pending.actorId !== input.affectedPlayerId || !nonempty(pending.readyAfterEventId)
    || !nonempty(input.originEventId) || !nonempty(input.rootEventId) || !nonempty(input.rootResolutionId)
    || !loss || loss.playerId !== input.affectedPlayerId || loss.lostCards.length !== 1
    || loss.lostCards[0]?.id !== input.card.id || loss.lostCards[0]?.kind !== input.card.kind
    || loss.lostCards[0]?.suit !== input.card.suit || loss.lostCards[0]?.rank !== input.card.rank
    || (input.lossZone === "equipment" ? c.kind !== "equipment_lost_event" : c.kind !== "hand_loss_event")) return null;
  // Existing nested continuations remain playable without claiming this narrow proof.
  if (!simpleLossContinuation(c as unknown as Record<string, unknown>, input.lossZone === "equipment")) return pending;
  const origin: CanonicalLossOrigin = { originEventId: input.originEventId, rootEventId: input.rootEventId,
    rootResolutionId: input.rootResolutionId, triggerNoticeEventId: pending.readyAfterEventId, event,
    affectedPlayerId: input.affectedPlayerId, lossZone: input.lossZone, count: 1 };
  return { ...pending, canonicalLossOrigin: origin };
}

/** Recheck the committed public fact and the actual physical destination before projecting. */
export function readCanonicalLossOriginEvidence(snapshot: Pick<CanonicalSnapshot, "room" | "players"> & {
  control: import("../contracts").CanonicalControlRow; hasWork: boolean; hasScheduler: boolean; hasScratch: boolean;
}): TriggerOrigin | null {
  const { room, players, control } = snapshot;
  if (room.write_protocol !== 1 || room.status !== "playing" || room.phase !== "response"
    || room.turn_seat === null || room.shared_response_commit_id !== null || control.room_uuid !== room.id
    || control.lifecycle !== "active" || control.scheduler_initialized !== 1 || snapshot.hasWork
    || snapshot.hasScheduler || snapshot.hasScratch || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  try {
    const pending = object(JSON.parse(room.pending_json ?? "null"));
    const origin = object(pending?.canonicalLossOrigin);
    const continuation = object(pending?.continuation);
    if (!pending || pending.kind !== "trigger" || !origin || !continuation
      || !nonempty(origin.originEventId) || !nonempty(origin.rootEventId) || !nonempty(origin.rootResolutionId)
      || !nonempty(origin.triggerNoticeEventId) || !nonempty(origin.affectedPlayerId) || origin.count !== 1
      || pending.readyAfterEventId !== origin.triggerNoticeEventId || pending.actorId !== origin.affectedPlayerId
      || pending.event !== origin.event || !["equipment", "hand"].includes(String(origin.lossZone))) return null;
    const actor = players.find(p => p.id === origin.affectedPlayerId && p.alive === 1);
    const equipment = origin.lossZone === "equipment";
    const loss = equipment ? object(continuation.loss) : continuation;
    const lost = loss?.lostCards;
    if (!actor || actor.hero !== (equipment ? "sun-shangxiang" : "lu-xun")
      || origin.event !== (equipment ? "equipment_lost" : "hand_lost")
      || continuation.kind !== (equipment ? "equipment_lost_event" : "hand_loss_event")
      || !simpleLossContinuation(continuation, equipment) || loss?.playerId !== actor.id || !Array.isArray(lost) || lost.length !== 1) return null;
    const card = object(lost[0]);
    if (!card || !nonempty(card.id)) return null;
    if (!equipment && JSON.parse(actor.hand_json ?? "null")?.length !== 0) return null;
    const entries: Array<Record<string, unknown>> = [];
    for (const line of JSON.parse(room.log_json ?? "null") as string[]) {
      const prefix = ["@card:", "@event:", "@cards:"].find(p => line.startsWith(p));
      if (!prefix) continue;
      const entry = object(JSON.parse(line.slice(prefix.length)));
      if (!entry) return null;
      entries.push(entry);
    }
    const unique = (id: unknown) => {
      const found = entries.filter(e => e.id === id);
      return found.length === 1 ? found[0]! : null;
    };
    const settlement = unique(origin.originEventId), root = unique(origin.rootEventId), notice = unique(origin.triggerNoticeEventId);
    if (!settlement || !root || !notice || root.resolutionId !== origin.rootResolutionId
      || root.action !== "play" || root.presentation === false || typeof root.privateToPlayerId === "string"
      || settlement.resolutionId !== origin.rootResolutionId || typeof settlement.privateToPlayerId === "string"
      || typeof notice.privateToPlayerId === "string" || notice.presentation === false
      || notice.message !== (equipment ? `${actor.name} may use Daredevil.` : `${actor.name} may use Second Wind to draw 1 card, or decline.`)) return null;
    const proof = object(settlement.publicDismantleSettlement) ?? object(settlement.publicStealSettlement)
      ?? object(settlement.publicCardAcquisitionSettlement);
    const fact = object(settlement.publicFact), identity = object(fact?.committedIdentity), outcome = object(fact?.committedOutcome);
    if (!proof || proof.semantics !== "PROVEN" || proof.rootEventId !== origin.rootEventId
      || proof.rootResolutionId !== origin.rootResolutionId || proof.targetId !== actor.id
      || proof.sourceZone !== origin.lossZone || proof.affectedCardOwnerId !== actor.id
      || !nonempty(proof.sourceId) || !fact || fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC"
      || fact.rootEventId !== origin.rootEventId || !nonempty(fact.interactionId) || !nonempty(fact.frameId)
      || !identity || identity.interactionId !== fact.interactionId || !nonempty(identity.rootFrameId)
      || !nonempty(identity.checkpointId) || !Number.isSafeInteger(identity.presentationRevision)
      || proof.rootFrameId !== undefined && proof.rootFrameId !== identity.rootFrameId
      || !outcome || !Array.isArray(outcome.changes) || outcome.changes.length !== 1) return null;
    const change = object(outcome.changes[0]);
    const fromZone = equipment ? "EQUIPMENT" : "HAND";
    const discard = proof.outcome === "DISMANTLE_RESOLVED";
    const acquisition = proof.outcome === "STEAL_RESOLVED" || proof.outcome === "RETALIATION_RESOLVED";
    if (!change || change.amount !== 1 || change.fromZone !== fromZone
      || (discard ? fact.category !== "CARD_DISCARDED" || change.kind !== "CARD_DISCARDED"
        || change.playerId !== actor.id || change.toZone !== "DISCARD"
        : !acquisition || fact.category !== (proof.outcome === "RETALIATION_RESOLVED" ? "SKILL_USED" : "CARD_TRANSFERRED")
          || change.kind !== "CARD_TRANSFERRED" || change.fromPlayerId !== actor.id
          || change.toPlayerId !== proof.sourceId || change.toZone !== "HAND")) return null;
    if (equipment) {
      const face = object(proof.affectedCardFace);
      if (!face || ["id", "kind", "suit", "rank"].some(key => face[key] !== card[key])) return null;
    } else {
      if (discard) return null; // No protected hidden-hand Dismantle trigger is currently produced.
      const receipts = entries.filter(e => {
        const p = object(e.privateStealParticipantResult), face = object(e.card);
        return e.action === "private_loss" && e.privateToPlayerId === actor.id && e.presentation === false
          && p?.semantics === "PRIVATE_PROVEN" && p.viewerId === actor.id && p.role === "FORMER_OWNER"
          && p.settlementEventId === origin.originEventId && p.rootEventId === origin.rootEventId
          && p.rootResolutionId === origin.rootResolutionId && p.targetId === actor.id
          && p.sourceId === proof.sourceId && p.physicalCardId === card.id && face?.id === card.id;
      });
      if (receipts.length !== 1) return null;
    }
    const destination = discard ? JSON.parse(room.discard_json ?? "null")
      : JSON.parse(players.find(p => p.id === proof.sourceId)?.hand_json ?? "null");
    if (!Array.isArray(destination) || destination.filter(c => object(c)?.id === card.id).length !== 1) return null;
    const stillOwned = equipment ? Object.values(JSON.parse(actor.equipment_json ?? "{}"))
      : JSON.parse(actor.hand_json ?? "null");
    if (!Array.isArray(stillOwned) || stillOwned.some(c => object(c)?.id === card.id)) return null;
    const zones: unknown[] = [JSON.parse(room.deck_json ?? "null"), JSON.parse(room.discard_json ?? "null")];
    for (const player of players) {
      zones.push(JSON.parse(player.hand_json ?? "null"), JSON.parse(player.judgement_json ?? "null"),
        Object.values(JSON.parse(player.equipment_json ?? "{}")));
    }
    if (zones.some(zone => !Array.isArray(zone))
      || zones.flatMap(zone => zone as unknown[]).filter(c => object(c)?.id === card.id).length !== 1) return null;
    return { semantics: "PROVEN", originEventId: origin.originEventId, triggerNoticeEventId: origin.triggerNoticeEventId,
      event: equipment ? "equipment_lost" : "hand_lost", affectedPlayerId: actor.id,
      lossZone: equipment ? "equipment" : "hand", count: 1 };
  } catch { return null; }
}

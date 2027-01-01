import { cardDefinition } from "../../../../../game/cards";
import { CARD_KINDS, type Card } from "../../../../../game/model";
import type { TurnEndCostOrigin } from "../../../../../game/pending";
import type { CanonicalSnapshot } from "../contracts";
import { readCanonicalTurnChoice } from "./turn-reactions";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const object = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
function parse(value: string | null): unknown {
  try { return JSON.parse(value ?? "null"); } catch { return undefined; }
}
function card(value: unknown): value is Card {
  const c = object(value);
  return Boolean(c && Object.keys(c).length === 4 && typeof c.id === "string" && c.id
    && CARD_KINDS.includes(c.kind as Card["kind"]) && ["♥", "♦", "♣", "♠"].includes(String(c.suit))
    && ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].includes(String(c.rank)));
}
function sameCard(value: unknown, expected: Card): boolean {
  return card(value) && value.id === expected.id && value.kind === expected.kind
    && value.suit === expected.suit && value.rank === expected.rank;
}

/** Reconstruct the paid equipment choice from its real public cost and physical
 * discard. The caller separately fences projection to the exact acknowledged W13. */
export function readCanonicalDauntlessCostOrigin(snapshot: CanonicalSnapshot): TurnEndCostOrigin | null {
  const { room, players, protocol } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.room_uuid !== room.id
    || protocol.control.lifecycle !== "active" || protocol.control.scheduler_initialized !== 1) return null;
  try {
    const choice = readCanonicalTurnChoice(snapshot);
    if (choice?.kind !== "turn_end" || choice.continuation.stage !== "equipment") return null;
    const { continuation, pending, actor } = choice;
    const binding = continuation.costBinding, costId = continuation.costEventId;
    const source = players.find(p => p.id === continuation.sourceId && p.alive === 1 && p.hero === "yue-jin");
    if (!source || source.id === actor.id || continuation.targetId !== actor.id || !costId || !uuid.test(costId)
      || !binding || Object.keys(binding).length !== 5 || binding.roomUuid !== room.id
      || binding.turnEpoch !== room.turn_epoch || binding.turnSeat !== room.turn_seat
      || actor.seat !== room.turn_seat || !uuid.test(binding.resolutionId)
      || !uuid.test(binding.noticeEventId) || pending.readyAfterEventId !== binding.noticeEventId
      || new Set([costId, binding.resolutionId, binding.noticeEventId]).size !== 3) return null;
    const lines = parse(room.log_json);
    if (!Array.isArray(lines) || !lines.every(line => typeof line === "string")) return null;
    const events: { tag: string; value: Record<string, unknown> }[] = [];
    for (const line of lines as string[]) {
      if (!/^@(card|cards|event|history):/.test(line)) continue;
      const separator = line.indexOf(":");
      const value = object(parse(line.slice(separator + 1)));
      if (!value) return null;
      events.push({ tag: line.slice(0, separator), value });
    }
    const unique = (id: string, tag: string) => {
      const found = events.filter(e => e.value.id === id);
      return found.length === 1 && found[0]!.tag === tag ? found[0]!.value : null;
    };
    const cost = unique(costId, "@cards"), notice = unique(binding.noticeEventId, "@event");
    if (!cost || !notice || cost.presentation !== true || cost.privateToPlayerId !== undefined
      || cost.action !== "discard" || cost.player !== source.name || cost.target !== source.name
      || cost.resolutionId !== binding.resolutionId || !Array.isArray(cost.cards) || cost.cards.length !== 1
      || !card(cost.cards[0]) || cardDefinition(cost.cards[0].kind)?.category !== "basic"
      || !Array.isArray(cost.publicCardEffects) || cost.publicCardEffects.length !== 1
      || notice.presentation === false || notice.privateToPlayerId !== undefined
      || notice.resolutionId !== binding.resolutionId
      || notice.message !== `${actor.name} must choose 1 Equipment card to discard for Dauntless.`) return null;
    const paid = cost.cards[0], proof = object(cost.publicCardEffects[0]), origin = object(proof?.source);
    const materials = proof?.materials;
    const material = Array.isArray(materials) && materials.length === 1 ? object(materials[0]) : null;
    if (!proof || proof.semantics !== "PROVEN" || proof.effectId !== "yue_jin_dauntless" || proof.effectClass !== "COST"
      || proof.eventId !== costId || proof.rootEventId !== costId || proof.rootResolutionId !== binding.resolutionId
      || proof.activationOwnerId !== source.id || proof.targetId !== actor.id || proof.outcome !== "ACTIVATION_COST"
      || origin?.kind !== "skill" || origin.providerId !== "yue_jin_dauntless"
      || !material || material.cardId !== paid.id || material.ownerId !== source.id
      || material.fromZone !== "HAND" || material.toZone !== "DISCARD") return null;
    const zones: unknown[] = [parse(room.deck_json), parse(room.discard_json)];
    for (const player of players) {
      zones.push(parse(player.hand_json), parse(player.judgement_json), Object.values(object(parse(player.equipment_json)) ?? {}));
    }
    if (zones.some(zone => !Array.isArray(zone))) return null;
    const occurrences = (zones as unknown[][]).flat().filter(value => object(value)?.id === paid.id);
    const discard = parse(room.discard_json);
    if (occurrences.length !== 1 || !sameCard(occurrences[0], paid) || !Array.isArray(discard)
      || discard.filter(value => sameCard(value, paid)).length !== 1) return null;
    return { semantics: "PROVEN", effectId: "yue_jin_dauntless", originEventId: costId, rootEventId: costId,
      rootResolutionId: binding.resolutionId, triggerNoticeEventId: binding.noticeEventId, sourceId: source.id, targetId: actor.id };
  } catch { return null; }
}

/** Private marker stored with the W13 equipment effect. It is never sent to a
 * viewer. Its revisions are the exact successful W13 commit, not a timeline
 * estimate. The projection separately checks the room's complete ACK fence. */
export type CanonicalDauntlessEffectMarker = {
  roomUuid: string; turnEpoch: number; turnSeat: number; schedulingRevision: number; projectionRevision: number;
  effectEventId: string; costEventId: string; rootResolutionId: string; triggerNoticeEventId: string;
  sourceId: string; targetId: string;
};

export function readCanonicalDauntlessEffectMarker(event: Record<string, unknown>, events: readonly Record<string, unknown>[],
  snapshot: Pick<CanonicalSnapshot, "room" | "players">): CanonicalDauntlessEffectMarker | null {
  const m = object(event.canonicalDauntlessEffect);
  const keys = ["roomUuid", "turnEpoch", "turnSeat", "schedulingRevision", "projectionRevision", "effectEventId",
    "costEventId", "rootResolutionId", "triggerNoticeEventId", "sourceId", "targetId"];
  const counter = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  if (!m || Object.keys(m).length !== keys.length || !keys.every(k => Object.hasOwn(m, k))
    || ![m.roomUuid, m.effectEventId, m.costEventId, m.rootResolutionId, m.triggerNoticeEventId, m.sourceId, m.targetId]
      .every(v => typeof v === "string" && uuid.test(v))
    || m.roomUuid !== snapshot.room.id || !counter(m.turnEpoch) || m.turnEpoch < 1 || m.turnEpoch > snapshot.room.turn_epoch
    || !counter(m.turnSeat) || m.turnSeat >= snapshot.room.max_players
    || !counter(m.schedulingRevision) || m.schedulingRevision < 1
    || !counter(m.projectionRevision) || m.projectionRevision < 1
    || m.sourceId === m.targetId || new Set([m.effectEventId, m.costEventId, m.rootResolutionId, m.triggerNoticeEventId]).size !== 4) return null;
  const marker = m as CanonicalDauntlessEffectMarker;
  const unique = (id: string) => {
    const matches = events.filter(e => e.id === id);
    return matches.length === 1 ? matches[0]! : null;
  };
  const source = snapshot.players.find(p => p.id === marker.sourceId && p.hero === "yue-jin");
  const target = snapshot.players.find(p => p.id === marker.targetId && p.seat === marker.turnSeat);
  const cost = unique(marker.costEventId), notice = unique(marker.triggerNoticeEventId);
  if (!source || !target || unique(marker.effectEventId) !== event || !cost || !notice
    || event.type !== "cards" || event.action !== "discard" || event.presentation === false || event.privateToPlayerId !== undefined
    || event.player !== target.name || event.target !== target.name || event.resolutionId !== marker.rootResolutionId
    || cost.type !== "cards" || cost.action !== "discard" || cost.presentation === false || cost.privateToPlayerId !== undefined
    || cost.player !== source.name || cost.target !== source.name || cost.resolutionId !== marker.rootResolutionId
    || notice.type !== "message" || notice.privateToPlayerId !== undefined || notice.resolutionId !== marker.rootResolutionId
    || notice.message !== `${target.name} must choose 1 Equipment card to discard for Dauntless.`) return null;
  const proof = (e: Record<string, unknown>, effectClass: "COST" | "EFFECT") => {
    if (!Array.isArray(e.publicCardEffects) || e.publicCardEffects.length !== 1 || !Array.isArray(e.cards) || e.cards.length !== 1
      || !card(e.cards[0])) return false;
    const p = object(e.publicCardEffects[0]), s = object(p?.source);
    const materials = p?.materials, mat = Array.isArray(materials) && materials.length === 1 ? object(materials[0]) : null;
    return Boolean(p && p.semantics === "PROVEN" && p.effectId === "yue_jin_dauntless" && p.effectClass === effectClass
      && p.eventId === e.id && p.rootEventId === marker.costEventId && p.rootResolutionId === marker.rootResolutionId
      && p.activationOwnerId === marker.sourceId && p.targetId === marker.targetId
      && s?.kind === "skill" && s.providerId === "yue_jin_dauntless" && mat && mat.cardId === e.cards[0].id
      && mat.toZone === "DISCARD" && (effectClass === "COST"
        ? p.outcome === "ACTIVATION_COST" && mat.ownerId === marker.sourceId && mat.fromZone === "HAND"
          && cardDefinition(e.cards[0].kind)?.category === "basic"
        : p.outcome === "DAMAGE_PREVENTED" && p.activationEventId === marker.costEventId
          && mat.ownerId === marker.targetId && mat.fromZone === "EQUIPMENT"));
  };
  return proof(cost, "COST") && proof(event, "EFFECT") ? marker : null;
}

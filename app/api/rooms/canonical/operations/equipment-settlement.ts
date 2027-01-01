import { cardDefinition } from "../../../../../game/cards";
import type { Card, EquipmentZone } from "../../../../../game/model";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { decodePublicLog } from "../../../../../game/public-log-sequence";
import { isCanonicalControl, type CanonicalPermit, type CanonicalSnapshot } from "../contracts";
import { judgementCardLocations, judgementRosterIsHumanOrControlledTest, sameJudgementCard } from "./judgement-checkpoint";

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function sameCard(value: unknown, card: Card): boolean {
  const item = record(value);
  return Boolean(item && Object.keys(item).length === 4 && item.id === card.id && item.kind === card.kind
    && item.suit === card.suit && item.rank === card.rank);
}
function exactIds(value: unknown, id: string): boolean {
  return Array.isArray(value) && value.length === 1 && value[0] === id;
}
function exactChange(value: unknown, kind: string, actorId: string, fromZone: string, toZone: string): boolean {
  const change = record(value);
  return Boolean(change && Object.keys(change).length === 5 && change.kind === kind && change.playerId === actorId
    && change.amount === 1 && change.fromZone === fromZone && change.toZone === toZone);
}

/** Verify the actual W05 equipment event, its fresh causal root, and the physical destination.
 * This also checks replacement events when the writer replaces an occupied slot. */
export function readCanonicalEquipmentPlay(snapshot: CanonicalSnapshot, actorId: string, card: Card, replaced?: Card) {
  const { room, players } = snapshot;
  const actor = players.find(player => player.id === actorId);
  const slot = cardDefinition(card.kind).equipmentSlot;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames[0];
  if (!actor || !slot || !envelope || !frame || envelope.frames.length !== 1 || !envelope.interactionId
    || !frame.frameId || !envelope.checkpoint.checkpointId || envelope.presentationRevision !== 0
    || envelope.activeFrameId !== frame.frameId || envelope.checkpoint.frameId !== frame.frameId
    || envelope.checkpoint.stage !== "SETTLEMENT" || frame.stage !== "SETTLEMENT"
    || frame.parentFrameId != null || frame.causeNodeId !== undefined || frame.origin.originRef !== undefined
    || frame.origin.originSourceId !== actor.id || frame.origin.originEffect !== "equipment"
    || !exactIds(frame.origin.originalTargetIds, actor.id) || frame.current.currentSourceId !== actor.id
    || frame.current.currentEffect !== "equipment" || !exactIds(frame.current.currentTargetIds, actor.id)
    || frame.current.resolvingPlayerId !== null) return null;
  const locations = judgementCardLocations(snapshot);
  if (!locations || locations.filter(location => location.card.id === card.id && location.zone === "EQUIPMENT"
    && location.ownerId === actor.id && sameJudgementCard(location.card, card)).length !== 1) return null;
  let equipment: Record<string, unknown> | null;
  let log: unknown;
  try {
    equipment = record(JSON.parse(actor.equipment_json ?? "{}"));
    log = JSON.parse(room.log_json ?? "[]");
  } catch { return null; }
  if (!equipment || !sameCard(equipment[slot as keyof EquipmentZone], card) || !Array.isArray(log)
    || !log.every(line => typeof line === "string")) return null;
  if (replaced && (cardDefinition(replaced.kind).equipmentSlot !== slot
    || locations.filter(location => location.card.id === replaced.id && location.zone === "DISCARD"
      && sameJudgementCard(location.card, replaced)).length !== 1)) return null;
  const decoded = decodePublicLog(log as string[]);
  if (!decoded.valid || !decoded.hasMetadata || !decoded.publicSequences
    || decoded.entries.some(entry => entry.prefix && !entry.value)) return null;
  const identityMatches = (fact: Record<string, unknown> | null) => {
    const identity = record(fact?.committedIdentity);
    return Boolean(fact && identity && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
      && fact.interactionId === envelope.interactionId && fact.frameId === frame.frameId && fact.parentFrameId === undefined
      && identity.interactionId === envelope.interactionId && identity.rootFrameId === frame.frameId
      && identity.checkpointId === envelope.checkpoint.checkpointId && identity.presentationRevision === envelope.presentationRevision);
  };
  const matches = decoded.entries.filter(entry => entry.prefix === "@card:" && entry.value?.action === "equip"
    && identityMatches(record(entry.value.publicFact)));
  if (matches.length !== 1) return null;
  const entry = matches[0]!, event = entry.value!, fact = record(event.publicFact)!;
  const rootId = event.id, name = cardDefinition(card.kind).name, effect = record(fact.effect);
  const outcome = record(fact.committedOutcome), source = record(outcome?.source), changes = outcome?.changes;
  if (typeof rootId !== "string" || !rootId || event.presentation !== true || event.privateToPlayerId !== undefined
    || event.actorId !== actor.id || event.player !== actor.name || event.target !== actor.name || !sameCard(event.card, card)
    || fact.rootEventId !== rootId || fact.category !== "CARD_EQUIPPED" || fact.actorId !== actor.id
    || !exactIds(fact.affectedPlayerIds, actor.id) || fact.label !== name || effect?.kind !== "equipment_play"
    || effect.label !== name || fact.amount !== (replaced ? 2 : 1)
    || fact.outcomeLabel !== (replaced ? "equipment slot replacement committed" : "equipment committed")
    || source?.kind !== "card" || source.label !== name || !Array.isArray(changes)
    || changes.length !== (replaced ? 2 : 1)
    || !exactChange(changes[changes.length - 1], "CARD_EQUIPPED", actor.id, "HAND", "EQUIPMENT")
    || replaced && !exactChange(changes[0], "CARD_DISCARDED", actor.id, "EQUIPMENT", "DISCARD")) return null;
  const rootFacts = decoded.entries.filter(item => record(item.value?.publicFact)?.rootEventId === rootId);
  if (rootFacts.length !== (replaced ? 2 : 1)) return null;
  if (decoded.entries.some(item => item.index !== entry.index && !replaced
    && (record(item.value?.publicZoneTransition)?.rootEventId === rootId
      || record(item.value?.publicDiscardContext)?.rootEventId === rootId))) return null;
  if (replaced) {
    const previous = rootFacts.find(item => item.index !== entry.index);
    const old = previous?.value, oldFact = record(old?.publicFact), movement = record(old?.publicZoneTransition);
    const from = record(movement?.from), to = record(movement?.to);
    if (!old || previous!.prefix !== "@card:" || previous!.index >= entry.index || old.action !== "discard"
      || old.actorId !== actor.id || old.player !== actor.name || !sameCard(old.card, replaced)
      || !identityMatches(oldFact) || oldFact?.category !== "CARD_DISCARDED" || oldFact.actorId !== actor.id
      || !exactIds(oldFact.affectedPlayerIds, actor.id) || movement?.semantics !== "PROVEN"
      || movement.visibility !== "PUBLIC" || movement.eventId !== old.id || movement.sourceEventId !== old.id
      || movement.rootEventId !== rootId || movement.physicalCardId !== replaced.id
      || from?.zone !== "EQUIPMENT" || from.ownerId !== actor.id || from.slot !== slot
      || to?.zone !== "DISCARD" || to.ownerId !== null) return null;
  }
  const sequence = decoded.publicSequences.get(rootId);
  return sequence === undefined || decoded.publicSequenceWatermark === null ? null
    : { actor, card, slot, rootId, index: entry.index, logLength: log.length, sequence, watermark: decoded.publicSequenceWatermark };
}

/** A completed first equipment play may be retired only by the next Equilibrium.
 * During registry compilation the current W05 permit may already be reserved. */
export function readRetirableCanonicalEquipment(snapshot: CanonicalSnapshot, actorId: string, permit?: CanonicalPermit): boolean {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control) || protocol.control.room_uuid !== room.id
    || protocol.control.lifecycle !== "active" || protocol.control.scheduler_initialized !== 1
    || room.write_protocol !== 1 || room.status !== "playing" || !["play", "play-struck"].includes(room.phase ?? "")
    || room.pending_json !== null || room.shared_response_commit_id !== null || room.turn_seat === null
    || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || !Number.isSafeInteger(room.turn_start_public_sequence) || (room.turn_start_public_sequence ?? -1) < 0
    || snapshot.work.length || snapshot.scheduler || snapshot.submissions.length || snapshot.scratchCount
    || !judgementRosterIsHumanOrControlledTest(snapshot)) return false;
  const c = protocol.control;
  if (c.sealed_through !== c.acked_through) return false;
  if (permit ? permit.roomUuid !== room.id || permit.operationKind !== "f1.w05.play"
    || permit.sequence !== c.acked_through + 1
    || (c.reserved_high !== permit.sequence - 1 && c.reserved_high !== permit.sequence)
    : c.reserved_high !== c.acked_through) return false;
  const actor = players.find(p => p.id === actorId && p.seat === room.turn_seat && p.alive === 1 && p.hero === "sun-quan");
  if (!actor || !room.log_json) return false;
  let log: unknown;
  try { log = JSON.parse(room.log_json); } catch { return false; }
  if (!Array.isArray(log) || !log.length || typeof log.at(-1) !== "string" || !log.at(-1).startsWith("@card:")) return false;
  let event: Record<string, unknown> | null;
  try { event = record(JSON.parse(log.at(-1).slice(6))); } catch { return false; }
  const locations = judgementCardLocations(snapshot);
  const card = locations?.find(location => location.zone === "EQUIPMENT" && location.ownerId === actor.id
    && location.card.id === record(event?.card)?.id)?.card;
  if (!card) return false;
  const proof = readCanonicalEquipmentPlay(snapshot, actor.id, card);
  if (!proof || proof.index !== proof.logLength - 1 || proof.sequence !== proof.watermark
    || proof.sequence <= (room.turn_start_public_sequence as number)) return false;
  const decoded = decodePublicLog(log as string[]);
  return !decoded.entries.some(item => item.index < proof.index && item.prefix === "@card:"
    && item.value?.action === "equip" && item.value.actorId === actor.id
    && (decoded.publicSequences?.get(String(item.value.id)) ?? -1) > (room.turn_start_public_sequence as number));
}

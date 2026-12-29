import { cardDefinition } from "../../../../../game/cards";
import { borrowedSwordLegality } from "../../../../../game/capabilities/borrowed-sword";
import { CARD_KINDS, type Card, type EquipmentZone } from "../../../../../game/model";
import type { BorrowedSwordPending, ResponsePending } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { isCanonicalControl, type CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";
import { readCanonicalBorrowedSwordWindow } from "./target-choice";

function parse(raw: string | null): unknown { try { return raw === null ? null : JSON.parse(raw); } catch { return undefined; } }
function obj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function card(value: unknown): value is Card {
  const c = obj(value);
  return !!c && Object.keys(c).length === 4 && typeof c.id === "string" && !!c.id
    && CARD_KINDS.includes(c.kind as Card["kind"]) && ["♥","♦","♣","♠"].includes(String(c.suit))
    && ["A","2","3","4","5","6","7","8","9","10","J","Q","K"].includes(String(c.rank));
}
function cards(raw: string | null): Card[] | null {
  const value = parse(raw ?? "[]");
  return Array.isArray(value) && value.every(card) ? value : null;
}
function equipment(raw: string | null): EquipmentZone | null {
  const value = parse(raw ?? "{}"), zone = obj(value);
  return zone && Object.entries(zone).every(([key, c]) =>
    ["weapon","armor","offensiveHorse","defensiveHorse"].includes(key)
    && (c === null || card(c) && cardDefinition(c.kind).equipmentSlot === key)) ? zone as EquipmentZone : null;
}
function records(log: unknown) {
  if (!Array.isArray(log) || !log.every(e => typeof e === "string")) return null;
  const events: Record<string, unknown>[] = [];
  for (const entry of log) {
    if (!/^@(card|cards|event):/.test(entry)) continue;
    const event = obj(parse(entry.slice(entry.indexOf(":") + 1)));
    if (!event) return null;
    events.push(event);
  }
  return events;
}
function sameCard(a: Card, b: unknown) {
  return card(b) && a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
}
/** Prove the actual physical materials and their server-authored Attack conversion. */
export function borrowedAttackRootProven(root: Record<string, unknown>, materials: Card[],
  holderId: string, holderName: string, targetId: string, targetName: string, resolutionId: string | undefined) {
  if (!materials.length || materials.length > 2 || new Set(materials.map(c => c.id)).size !== materials.length
    || root.action !== "play" || root.presentation === false || root.privateToPlayerId !== undefined
    || root.player !== holderName || root.target !== targetName || !resolutionId || root.resolutionId !== resolutionId) return false;
  const physical = Array.isArray(root.cards) ? root.cards : [root.card];
  if (physical.length !== materials.length || materials.some((c, i) => !sameCard(c, physical[i]))) return false;
  const proofs = Array.isArray(root.publicCardEffects) ? root.publicCardEffects.map(obj).filter(p => p?.effectClass === "CONVERSION") : [];
  if (materials.length === 1 && materials[0].kind === "Attack" && !proofs.length) return root.playedAs === undefined;
  const proof = proofs[0], proofMaterials = Array.isArray(proof?.materials) ? proof.materials.map(obj) : [];
  if (proofs.length !== 1 || !proof || proof.semantics !== "PROVEN" || proof.eventId !== root.id
    || proof.activationOwnerId !== holderId || proof.targetId !== targetId || proof.resultingCardKind !== "Attack"
    || proof.outcome !== "AS_ATTACK" || proofMaterials.length !== materials.length
    || proofMaterials.some((m, i) => m?.cardId !== materials[i].id || m.ownerId !== holderId
      || m.fromZone !== "HAND" || m.toZone !== "DISCARD")) return false;
  return materials.length === 2 ? proof.effectId === "serpent_spear_attack" && root.playedAs === "attack"
    : ["guan_yu_red_card_attack", "zhao_yun_dodge_as_attack"].includes(String(proof.effectId))
      && (root.playedAs === "attack" || root.playedAs === undefined);
}
export function readCanonicalBorrowedSword(snapshot: CanonicalSnapshot, stage: "choose" | "force" | "attack") {
  const { room, players, protocol } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control) || protocol.control.room_uuid !== room.id
    || protocol.control.lifecycle !== "active" || protocol.control.scheduler_initialized !== 1 || room.write_protocol !== 1
    || room.status !== "playing" || room.phase !== "response" || room.turn_seat === null
    || room.shared_response_commit_id !== null || snapshot.work.length || snapshot.scheduler || snapshot.scratchCount
    || snapshot.submissions.length || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  const pending = parse(room.pending_json) as BorrowedSwordPending | ResponsePending | null;
  const env = parseCausalEnvelope(room.causal_envelope_json);
  const frame = env?.frames.find(f => f.frameId === env.activeFrameId);
  const events = records(parse(room.log_json));
  if (!pending || !env || !frame || !events || !pending.causal || pending.causal.interactionId !== env.interactionId
    || pending.causal.frameId !== frame.frameId || env.checkpoint.frameId !== frame.frameId) return null;
  const choice = pending.kind === "borrowed_sword" && pending.stage === "choose_target" ? pending : null;
  const force = pending.kind === "response" && pending.continuation?.kind === "borrowed_sword_attack" ? pending.continuation : null;
  const attack = pending.kind === "response" && pending.continuation?.kind === "attack" && pending.continuation.origin === "borrowed_sword" ? pending.continuation : null;
  if (stage === "choose" ? !choice : stage === "force" ? !force : !attack) return null;
  const sourceId = choice?.sourceId ?? force?.sourceId ?? attack?.resumePlayerId;
  const holderId = choice?.holderId ?? force?.holderId ?? attack?.sourceId;
  const targetId = force?.targetId ?? attack?.targetId;
  const source = players.find(p => p.id === sourceId && p.alive === 1 && p.seat === room.turn_seat);
  const holder = players.find(p => p.id === holderId && p.alive === 1 && p.id !== sourceId);
  const target = players.find(p => p.id === targetId && p.alive === 1 && p.id !== holderId);
  if (!source || !holder || stage !== "choose" && !target) return null;
  const sourceHand = cards(source.hand_json), holderHand = cards(holder.hand_json), holderEquipment = equipment(holder.equipment_json);
  const deck = cards(room.deck_json), discard = cards(room.discard_json);
  if (!sourceHand || !holderHand || !holderEquipment || !deck || !discard) return null;
  const all: Card[] = [...deck, ...discard];
  for (const p of players) {
    const hand = cards(p.hand_json), judgement = cards(p.judgement_json), equip = equipment(p.equipment_json);
    if (!hand || !judgement || !equip) return null;
    all.push(...hand, ...judgement, ...Object.values(equip).filter((c): c is Card => !!c));
  }
  if (new Set(all.map(c => c.id)).size !== all.length) return null;
  const rootId = choice?.rootEventId ?? force?.rootEventId;
  const rootCardId = choice?.rootCardId ?? force?.rootCardId;
  const rootResolutionId = choice?.rootResolutionId ?? force?.rootResolutionId;
  const expectedWeaponId = choice?.weaponId ?? force?.weaponId;
  const weaponUnchanged = Boolean(expectedWeaponId && holderEquipment.weapon?.id === expectedWeaponId);
  const roots = events.filter(e => e.id === rootId);
  const root = roots[0];
  if (stage !== "attack") {
    if (!rootId || !rootCardId || !rootResolutionId || roots.length !== 1 || !root || root.action !== "play"
      || root.presentation === false || root.privateToPlayerId !== undefined || root.playedAs !== undefined
      || root.player !== source.name || root.target !== holder.name || root.resolutionId !== rootResolutionId
      || !card(root.card) || root.card.id !== rootCardId || root.card.kind !== "BorrowedSword"
      || discard.filter(c => c.id === rootCardId && JSON.stringify(c) === JSON.stringify(root.card)).length !== 1
      || !expectedWeaponId) return null;
  }
  const roster = players.map(p => ({ id: p.id, seat: p.seat, hero: p.hero, alive: !!p.alive, hp: p.hp ?? 0,
    maxHp: p.max_hp ?? 0, handCount: (cards(p.hand_json) ?? []).length, equipment: equipment(p.equipment_json) ?? {} }));
  const legal = borrowedSwordLegality(roster, source.id).forcedTargetIdsByHolderId[holder.id] ?? [];
  if (choice && (choice.actorId !== source.id || choice.targetId !== holder.id || frame.stage !== "SEQUENTIAL_CHOICE"
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== "Borrowed Sword"
    || frame.current.currentSourceId !== source.id || frame.current.currentEffect !== "Borrowed Sword"
    || frame.current.resolvingPlayerId !== source.id || frame.current.currentTargetIds.length !== 1
    || frame.current.currentTargetIds[0] !== holder.id)) return null;
  if (force && (pending.kind !== "response" || pending.actorId !== holder.id || force.origin !== "borrowed_sword"
    || !target || weaponUnchanged && !legal.includes(target.id) || frame.stage !== "FORCED_ACTION"
    || frame.origin.originSourceId !== holder.id || frame.origin.originEffect !== "borrowed_sword_attack"
    || !force.causal || force.causal.interactionId !== env.interactionId || force.causal.frameId !== frame.frameId
    || frame.origin.originalTargetIds.length !== 1 || frame.origin.originalTargetIds[0] !== target.id
    || frame.current.currentSourceId !== holder.id || frame.current.currentEffect !== "borrowed_sword_attack" || frame.current.resolvingPlayerId !== holder.id
    || frame.current.currentTargetIds.length !== 1 || frame.current.currentTargetIds[0] !== target.id
    || pending.requirement.kind !== "attack")) return null;
  if (attack && (pending.kind !== "response" || !target || pending.actorId !== target.id
    || attack.resumePlayerId !== source.id || attack.requiredDodgeCount !== 1 || !attack.damageCards?.length
    || attack.sequenceStartCardId !== attack.damageCards[0].id
    || !attack.rootEventId || frame.stage !== "ATTACK_RESPONSE" || frame.origin.originEffect !== "borrowed_sword"
    || !attack.causal || attack.causal.interactionId !== env.interactionId || attack.causal.frameId !== frame.frameId
    || frame.origin.originalTargetIds.length !== 1 || frame.origin.originalTargetIds[0] !== target.id
    || frame.current.currentEffect !== "borrowed_sword"
    || frame.origin.originSourceId !== holder.id || frame.current.currentSourceId !== holder.id
    || frame.current.resolvingPlayerId !== target.id || frame.current.currentTargetIds.length !== 1
    || frame.current.currentTargetIds[0] !== target.id || pending.requirement.kind !== "dodge"
    || attack.damageCards.some(c => discard.filter(d => sameCard(c, d)).length !== 1)
    || events.filter(e => e.id === attack.rootEventId).length !== 1
    || !borrowedAttackRootProven(events.find(e => e.id === attack.rootEventId)!, attack.damageCards,
      holder.id, holder.name, target.id, target.name, attack.resolutionId))) return null;
  return { source, holder, target, sourceHand, holderHand, holderEquipment, deck, discard, pending, choice, force, attack, env, frame, legal, weaponUnchanged };
}

export function canTransferBorrowedWeapon(read: NonNullable<ReturnType<typeof readCanonicalBorrowedSword>>) {
  const weapon = read.holderEquipment.weapon;
  return Boolean(read.weaponUnchanged && weapon && !read.sourceHand.some(c => c.id === weapon.id));
}
export { readCanonicalBorrowedSwordWindow };

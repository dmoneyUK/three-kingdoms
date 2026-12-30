import { cardDefinition } from "../../../../../game/cards";
import { CARD_KINDS, type Card } from "../../../../../game/model";
import type { CanonicalSnapshot } from "../contracts";

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function parse(value: string | null, fallback: unknown): unknown {
  try { return value === null ? fallback : JSON.parse(value); } catch { return undefined; }
}

function card(value: unknown): value is Card {
  const c = object(value);
  return Boolean(c && Object.keys(c).length === 4 && typeof c.id === "string" && c.id
    && CARD_KINDS.includes(c.kind as Card["kind"]) && ["♥", "♦", "♣", "♠"].includes(String(c.suit))
    && ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].includes(String(c.rank)));
}

function cards(value: unknown): Card[] | null {
  return Array.isArray(value) && value.every(card) ? value : null;
}

/** Resolve the currently offered Retaliation key against the actual source zones. */
export function selectCanonicalRetaliationCard(snapshot: CanonicalSnapshot, actorId: string, key: string) {
  const pending = object(parse(snapshot.room.pending_json, null));
  const continuation = object(pending?.continuation);
  if (pending?.kind !== "trigger" || pending.event !== "damage_suffered" || pending.actorId !== actorId
    || continuation?.kind !== "damage_suffered_event" || continuation.stage !== "reaction"
    || continuation.targetId !== actorId || typeof continuation.sourceId !== "string"
    || continuation.sourceId === actorId || typeof key !== "string") return null;
  const actor = snapshot.players.find(p => p.id === actorId && p.alive === 1 && p.hero === "simayi");
  const source = snapshot.players.find(p => p.id === continuation.sourceId && p.alive === 1);
  if (!actor || !source) return null;
  const hand = cards(parse(source.hand_json, []));
  const judgement = cards(parse(source.judgement_json, []));
  const equipment = object(parse(source.equipment_json, {}));
  const slots = ["weapon", "armor", "offensiveHorse", "defensiveHorse"];
  if (!hand || !judgement || !equipment || Object.entries(equipment).some(([slot, value]) => !slots.includes(slot)
    || value != null && (!card(value) || cardDefinition(value.kind).equipmentSlot !== slot))) return null;
  const equipped = Object.values(equipment).filter(card);
  const all = [...hand, ...equipped, ...judgement];
  if (new Set(all.map(c => c.id)).size !== all.length) return null;
  const index = /^hand:(0|[1-9][0-9]*)$/.exec(key);
  const selected = index ? hand[Number(index[1])] : all.find(c => c.id === key);
  if (!selected) return null;
  const zone = index ? "hand" as const : equipped.some(c => c.id === selected.id) ? "equipment" as const
    : judgement.some(c => c.id === selected.id) ? "judgement" as const : null;
  if (!zone) return null;
  const nextEquipment = { ...equipment };
  if (zone === "equipment") for (const [slot, value] of Object.entries(nextEquipment)) {
    if (card(value) && value.id === selected.id) delete nextEquipment[slot];
  }
  return { actor, source, selected, zone, beforeHand: hand,
    hand: zone === "hand" ? hand.filter(c => c.id !== selected.id) : hand,
    equipment: nextEquipment, judgement: zone === "judgement" ? judgement.filter(c => c.id !== selected.id) : judgement };
}

/** Recognize only the protected waits produced by the paid reaction paths. */
export function isCanonicalPaidReactionWait(snapshot: CanonicalSnapshot): boolean {
  const pending = object(parse(snapshot.room.pending_json, null));
  const continuation = object(pending?.continuation);
  const actor = snapshot.players.find(p => p.id === pending?.actorId && p.alive === 1);
  if (pending?.kind !== "trigger" || !continuation || !actor) return false;
  if (pending.event === "equipment_lost" && continuation.kind === "equipment_lost_event") {
    const loss = object(continuation.loss), resume = object(continuation.resume);
    if (resume?.kind === "turn_end") {
      const turn = object(resume.continuation), ending = snapshot.players.find(p => p.id === actor.id
        && p.seat === snapshot.room.turn_seat && p.alive === 1);
      const lost = Array.isArray(loss?.lostCards) && loss.lostCards.length === 1 && card(loss.lostCards[0]) ? loss.lostCards[0] : null;
      const source = snapshot.players.find(p => p.id === turn?.sourceId && p.alive === 1 && p.hero === "yue-jin");
      if (!ending || !source || !lost || loss?.playerId !== actor.id || loss.reason !== "dauntless"
        || !Array.isArray(continuation.remaining) || continuation.remaining.length || turn?.kind !== "turn_end_event"
        || turn.stage !== "activation" || turn.endingPlayerId !== actor.id || turn.endingSeat !== actor.seat
        || turn.sourceId !== undefined || turn.targetId !== undefined || !Array.isArray(turn.resolvedEffectIds)
        || !turn.resolvedEffectIds.includes("yue_jin_dauntless")) return false;
      const log = parse(snapshot.room.log_json, []), discard = parse(snapshot.room.discard_json, []);
      if (!Array.isArray(log) || !Array.isArray(discard) || discard.filter(c => card(c) && c.id === lost.id
        && c.kind === lost.kind && c.suit === lost.suit && c.rank === lost.rank).length !== 1) return false;
      return log.filter(line => {
        if (typeof line !== "string" || !line.startsWith("@cards:")) return false;
        try {
          const event = object(JSON.parse(line.slice(7))), effects = Array.isArray(event?.publicCardEffects) ? event.publicCardEffects : [];
          const effect = effects.length === 1 ? object(effects[0]) : null;
          const materials = Array.isArray(effect?.materials) ? effect.materials : [];
          const material = materials.length === 1 ? object(materials[0]) : null;
          return event?.action === "discard" && event.presentation !== false && event.player === actor.name
            && effect?.semantics === "PROVEN" && effect.eventId === event.id && effect.effectId === "yue_jin_dauntless"
            && effect.effectClass === "EFFECT" && effect.activationOwnerId === source.id && effect.targetId === actor.id
            && effect.outcome === "DAMAGE_PREVENTED" && material?.cardId === lost.id
            && material.ownerId === actor.id && material.fromZone === "EQUIPMENT" && material.toZone === "DISCARD";
        } catch { return false; }
      }).length === 1;
    }
    return actor.hero === "sun-shangxiang" && loss?.playerId === actor.id
      && Array.isArray(loss.lostCards) && loss.lostCards.length === 1 && loss.lostCards.every(card)
      && Array.isArray(continuation.remaining) && Boolean(resume && ["phase", "damage_suffered"].includes(String(resume.kind)));
  }
  if (pending.event === "damage_suffered" && continuation.kind === "damage_suffered_event") {
    return actor.hero === "simayi" && continuation.stage === "reaction" && continuation.targetId === actor.id
      && snapshot.players.some(p => p.id === continuation.sourceId && p.id !== actor.id && p.alive === 1);
  }
  if (pending.event === "hand_lost" && continuation.kind === "hand_loss_event") {
    const lost = cards(continuation.lostCards);
    if (actor.hero !== "lu-xun" || continuation.playerId !== actor.id || !lost || lost.length !== 1) return false;
    const log = parse(snapshot.room.log_json, []);
    return Array.isArray(log) && log.some(entry => {
      if (typeof entry !== "string" || !entry.startsWith("@card:")) return false;
      try {
        const event = object(JSON.parse(entry.slice(6)));
        const proof = object(event?.privateStealParticipantResult);
        return event?.action === "private_loss" && event.privateToPlayerId === actor.id
          && proof?.acquisitionKind === "RETALIATION" && proof.targetId === actor.id && proof.physicalCardId === lost[0]!.id;
      } catch { return false; }
    });
  }
  return false;
}

import { readPaidCheckpoint } from "../paid-checkpoint";
import type { CanonicalSnapshot } from "../contracts";
import type { DyingPending, SharedResponseWindowPending } from "../../../../../game/pending";
import { judgementRosterIsHumanOrControlledTest, judgementCardLocations, judgementLogRecords, sameJudgementCard } from "./judgement-checkpoint";
import { judgementResolutionFor, resolveJudgement } from "../../../../../game/decisions/judgement";
import type { Card } from "../../../../../game/model";
import { sharedResponsePriority } from "../../../../../game/shared-response-strategies";
import { SHARED_RESPONSE_WINDOW_MS } from "../../../../../game/shared-response-window";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { borrowedSwordOriginProven } from "./borrowed-sword";
import { cardDefinition } from "../../../../../game/cards";
import { isCanonicalSelfSacrificeDying, readCanonicalSelfSacrificeDraw } from "./self-sacrifice";

function ordinary(snapshot: CanonicalSnapshot) {
  const { room, protocol } = snapshot;
  return protocol.kind === "protected" && protocol.control.lifecycle === "active"
    && protocol.control.scheduler_initialized === 1 && room.write_protocol === 1
    && room.status === "playing" && room.turn_seat !== null && !room.shared_response_commit_id
    && !snapshot.work.length && !snapshot.scheduler && !snapshot.scratchCount && !snapshot.submissions.length
    && judgementRosterIsHumanOrControlledTest(snapshot);
}

/** A Fanjian card is transferred to the target, never paid into Discard.
 * The committed skill root, reveal, settlement and damage prove this rescue. */
function provenFanjianDamage(snapshot: Pick<CanonicalSnapshot, "room" | "players">, pending: DyingPending) {
  const source = snapshot.players.find(p => p.id === pending.sourceId);
  if (!source || source.hero !== "zhou-yu" || !pending.rootEventId || !pending.causal) return false;
  type LogEntry = {
    id?: string; action?: string; card?: { id: string; suit: string };
    publicSkillEffect?: { effectId: string; sourceId: string; targetId: string };
    publicFact?: { semantics: string; visibility: string; category: string; rootEventId: string; actorId: string;
      interactionId: string; frameId: string; amount?: number; affectedPlayerIds?: string[];
      committedIdentity?: { rootFrameId: string } };
    publicZoneTransition?: { semantics: string; visibility: string; rootEventId: string; physicalCardId: string;
      from: { zone: string; ownerId: string }; to: { zone: string; ownerId: string } };
    publicSkillEffectSettlement?: { semantics: string; effectId: string; rootEventId: string; sourceId: string; targetId: string;
      interactionId: string; rootFrameId: string; outcome: string; revealEventId: string; physicalCardId: string; guess: string;
      damage: { outcome: string; amount: number; eventId?: string } };
  };
  try {
    const lines: unknown = JSON.parse(snapshot.room.log_json ?? "[]");
    if (!Array.isArray(lines)) return false;
    const events = lines.flatMap((line: unknown) => {
      if (typeof line !== "string" || !/^@(event|card):/.test(line)) return [];
      try { return [{ prefix: line.slice(0, line.indexOf(":") + 1), value: JSON.parse(line.slice(line.indexOf(":") + 1)) as LogEntry }]; }
      catch { return []; }
    });
    const unique = (id: string | undefined, prefix: string) => {
      const matches = events.filter(e => e.value.id === id && e.prefix === prefix);
      return id && matches.length === 1 ? matches[0]!.value : null;
    };
    const root = unique(pending.rootEventId, "@event:");
    const settlements = events.filter(e => e.prefix === "@event:" && e.value.publicSkillEffectSettlement?.rootEventId === pending.rootEventId);
    if (!root || settlements.length !== 1) return false;
    const proof = settlements[0]!.value.publicSkillEffectSettlement;
    if (!proof) return false;
    const reveal = unique(proof.revealEventId, "@card:"), damage = unique(proof.damage.eventId, "@event:");
    const rootFact = root.publicFact, damageFact = damage?.publicFact, zone = reveal?.publicZoneTransition;
    return root.publicSkillEffect?.effectId === "zhou_yu_fanjian"
      && root.publicSkillEffect.sourceId === source.id && root.publicSkillEffect.targetId === pending.targetId
      && rootFact?.semantics === "PROVEN" && rootFact.visibility === "PUBLIC" && rootFact.category === "SKILL_USED"
      && rootFact.rootEventId === pending.rootEventId && rootFact.actorId === source.id
      && rootFact.interactionId === pending.causal.interactionId && rootFact.frameId === pending.causal.frameId
      && rootFact.committedIdentity?.rootFrameId === pending.causal.frameId
      && proof.semantics === "PROVEN" && proof.effectId === "zhou_yu_fanjian" && proof.outcome === "SUITS_DIFFERED"
      && proof.sourceId === source.id && proof.targetId === pending.targetId
      && proof.interactionId === pending.causal.interactionId && proof.rootFrameId === pending.causal.frameId
      && proof.damage.outcome === "DAMAGE_APPLIED" && proof.damage.amount === 1
      && reveal?.action === "reveal" && reveal.card?.id === proof.physicalCardId && reveal.card?.suit !== proof.guess
      && zone?.semantics === "PROVEN" && zone.visibility === "PUBLIC" && zone.rootEventId === pending.rootEventId
      && zone.physicalCardId === proof.physicalCardId && zone.from?.zone === "HAND" && zone.from.ownerId === source.id
      && zone.to?.zone === "HAND" && zone.to.ownerId === pending.targetId
      && damageFact?.semantics === "PROVEN" && damageFact.visibility === "PUBLIC" && damageFact.category === "DAMAGE_APPLIED"
      && damageFact.rootEventId === pending.rootEventId && damageFact.actorId === source.id && damageFact.amount === 1
      && damageFact.interactionId === pending.causal.interactionId && damageFact.frameId === pending.causal.frameId
      && Array.isArray(damageFact.affectedPlayerIds) && damageFact.affectedPlayerIds.length === 1
      && damageFact.affectedPlayerIds[0] === pending.targetId;
  } catch { return false; }
}

/** A self HP loss is not damage. The original Attack and the committed skill
 * outcome must both belong to this exact dying frame before it can resume. */
export function panFengLossPending(snapshot: Pick<CanonicalSnapshot, "room" | "players">, pending: DyingPending, shared: boolean) {
  const { room, players } = snapshot;
  const owner = players.find(p => p.id === pending.targetId);
  if (!owner || owner.hero !== "pan-feng" || owner.alive !== 1 || owner.seat !== room.turn_seat
    || pending.sourceId !== null || pending.actorId !== owner.id || pending.resumePlayerId !== owner.id
    || pending.origin || pending.borrowedSwordOrigin || pending.resumePending || pending.resumeTrigger || pending.resumeEffect
    || !shared && pending.sharedRescue || !pending.rootEventId || !pending.causal
    || !["play", "play-struck"].includes(pending.resumePhase ?? "")
    || pending.remainingIds.some(id => !players.some(p => p.id === id && p.alive === 1))
    || new Set([pending.actorId, ...pending.remainingIds]).size !== 1 + pending.remainingIds.length) return false;
  const envelope = parseCausalEnvelope(room.causal_envelope_json), frame = envelope?.frames[0];
  if (!envelope || envelope.frames.length !== 1 || !frame || frame.parentFrameId != null
    || envelope.interactionId !== pending.causal.interactionId || envelope.activeFrameId !== pending.causal.frameId
    || envelope.checkpoint.frameId !== frame.frameId || envelope.checkpoint.stage !== "DYING"
    || frame.frameId !== pending.causal.frameId || frame.origin.originSourceId !== owner.id
    || frame.origin.originEffect !== "card" || frame.origin.originalTargetIds.length !== 1
    || frame.origin.originalTargetIds[0] === owner.id || frame.current.currentSourceId !== null
    || frame.current.currentEffect !== "pan_feng_axe_of_insanity" || frame.current.currentTargetIds.length !== 1
    || frame.current.currentTargetIds[0] !== owner.id || frame.current.resolvingPlayerId !== null) return false;
  const victim = players.find(p => p.id === frame.origin.originalTargetIds[0] && p.alive === 1);
  if (!victim) return false;
  try {
    const lines: unknown = JSON.parse(room.log_json ?? "[]"), discard: unknown = JSON.parse(room.discard_json ?? "[]");
    const state = object(JSON.parse(room.skill_state_json ?? "{}"));
    if (!Array.isArray(lines) || !Array.isArray(discard) || state?.axeOfInsanityUsed !== true) return false;
    const events = lines.flatMap((line: unknown) => {
      if (typeof line !== "string" || !/^@(event|card):/.test(line)) return [];
      try { const value = object(JSON.parse(line.slice(line.indexOf(":") + 1))); return value ? [value] : []; }
      catch { return []; }
    });
    const roots = events.filter(e => e.id === pending.rootEventId), root = roots[0], card = object(root?.card);
    if (roots.length !== 1 || root?.action !== "play" || root.presentation === false || root.player !== owner.name
      || root.target !== victim.name || card?.kind !== "Attack" || typeof card.id !== "string"
      || discard.filter(c => object(c)?.id === card.id && object(c)?.kind === card.kind
        && object(c)?.suit === card.suit && object(c)?.rank === card.rank).length !== 1) return false;
    const facts = events.map(e => object(e.publicFact)).filter(f => f?.rootEventId === pending.rootEventId
      && f.interactionId === pending.causal?.interactionId && f.frameId === pending.causal?.frameId
      && f.actorId === owner.id && object(f.committedIdentity)?.rootFrameId === frame.frameId
      && f.semantics === "PROVEN" && f.visibility === "PUBLIC");
    const damage = facts.filter(f => f?.category === "DAMAGE_APPLIED" && f.amount === 1
      && Array.isArray(f.affectedPlayerIds) && f.affectedPlayerIds.length === 1 && f.affectedPlayerIds[0] === victim.id);
    const loss = facts.filter(f => f?.category === "SKILL_USED" && f.label === "Axe of Insanity");
    const changes = object(loss[0]?.committedOutcome)?.changes;
    return damage.length === 1 && loss.length === 1 && Array.isArray(changes) && changes.length === 1
      && object(changes[0])?.kind === "HP_LOST_TO_EFFECT" && object(changes[0])?.playerId === owner.id
      && object(changes[0])?.amount === 1;
  } catch { return false; }
}


function directPending(snapshot: Pick<CanonicalSnapshot, "room" | "players">, pending: DyingPending, shared = false) {
  if (pending.hpLossCause === "pan_feng_axe_of_insanity") return panFengLossPending(snapshot, pending, shared);
  if (pending.resumeEffect) return shared && isCanonicalSelfSacrificeDying(snapshot, pending);
  if (pending.resumeTrigger?.resumeTurnEnd) return dauntlessPending(snapshot, pending, shared);
  if (pending.resumeTrigger?.resolvedEffectIds?.includes("xiahou_dun_ganglie")) return shared && isCanonicalGanglieDying(snapshot, pending);
  const borrowed = pending.origin === "borrowed_sword" ? pending.borrowedSwordOrigin : null;
  const fanjian = shared && pending.origin === undefined && provenFanjianDamage(snapshot, pending);
  if (pending.kind !== "dying" || !shared && pending.sharedRescue || pending.resumePending || pending.resumeTrigger || pending.resumeEffect
    || pending.origin !== "card" && !borrowed && !fanjian || pending.origin !== "borrowed_sword" && pending.borrowedSwordOrigin
    || !pending.rootEventId || !pending.sourceId
    || !["play", "play-struck"].includes(pending.resumePhase ?? "")) return false;
  const { room, players } = snapshot;
  const target = players.find(p => p.id === pending.targetId);
  const source = players.find(p => p.id === pending.sourceId);
  const actor = players.find(p => p.id === pending.actorId);
  if (!target || !source || !actor || !pending.causal) return false;
  if (borrowed) return Boolean(borrowed.holderId === source.id && borrowed.targetId === target.id
    && borrowed.borrowerId === pending.resumePlayerId && borrowed.attackEventId === pending.rootEventId
    && actor.id === target.id && actor.alive === 1 && (!shared || pending.remainingIds.length === 0)
    && borrowedSwordOriginProven(snapshot, borrowed, pending.causal, "dying"));
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames[0];
  if (!envelope || envelope.frames.length !== 1 || !frame || envelope.interactionId !== pending.causal.interactionId
    || envelope.activeFrameId !== pending.causal.frameId || envelope.checkpoint.frameId !== frame.frameId
    || envelope.checkpoint.stage !== "DYING" || frame.frameId !== pending.causal.frameId || frame.parentFrameId != null
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== (fanjian ? "Sowing Distrust" : "card")
    || frame.origin.originalTargetIds.length !== 1 || frame.origin.originalTargetIds[0] !== target.id
    || frame.current.currentSourceId !== source.id || frame.current.currentEffect !== (fanjian ? "damage" : "card")
    || frame.current.currentTargetIds.length !== 1 || frame.current.currentTargetIds[0] !== target.id
    || frame.current.resolvingPlayerId !== (shared ? null : pending.actorId)) return false;
  if (!fanjian) try {
    const log: unknown = JSON.parse(room.log_json ?? "[]");
    const discard: unknown = JSON.parse(room.discard_json ?? "[]");
    if (!Array.isArray(log) || !Array.isArray(discard)) return false;
    const roots = log.flatMap((entry: unknown) => {
      if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
      try {
        const event = JSON.parse(entry.slice(6));
        return event?.id === pending.rootEventId ? [event] : [];
      } catch { return []; }
    });
    const root = roots[0];
    if (roots.length !== 1 || root.action !== "play" || root.presentation === false || root.player !== source.name
      || root.target !== target.name || root.card?.kind !== "Attack" || typeof root.card?.id !== "string"
      || discard.filter(card => card?.id === root.card.id && card.kind === "Attack"
        && card.suit === root.card.suit && card.rank === root.card.rank).length !== 1) return false;
  } catch { return false; }
  return Boolean(target.alive === 1 && source.alive === 1 && source.seat === room.turn_seat
    && source.id === pending.resumePlayerId && actor?.alive === 1
    && pending.remainingIds.every(id => players.some(p => p.id === id && p.alive === 1))
    && new Set([pending.actorId, ...pending.remainingIds]).size === 1 + pending.remainingIds.length);
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** The committed Stauchness damage suspends the original, physical Attack. */
export function isCanonicalGanglieDying(snapshot: Pick<CanonicalSnapshot, "room" | "players">, pending: DyingPending) {
  const damage = pending.resumeTrigger;
  const { room, players } = snapshot;
  const source = players.find(p => p.id === pending.targetId && p.alive === 1 && p.seat === room.turn_seat);
  const target = players.find(p => p.id === pending.sourceId && p.alive === 1 && p.hero === "xiahou-dun");
  if (!source || !target || source.id === target.id || pending.kind !== "dying" || pending.actorId !== source.id
    || pending.remainingIds.length || pending.resumePlayerId !== source.id || !["play", "play-struck"].includes(pending.resumePhase ?? "")
    || pending.origin !== undefined || pending.borrowedSwordOrigin || pending.resumePending || pending.resumeEffect
    || !damage || damage.kind !== "damage_suffered_event" || damage.sourceId !== source.id || damage.targetId !== target.id
    || damage.amount !== 1 || damage.damagePointIndex !== 0 || damage.damagePointCount !== 1 || damage.damageCause !== "attack"
    || damage.origin !== "card" || damage.stage !== "reaction" || damage.resumePlayerId !== source.id
    || damage.resumePhase !== pending.resumePhase || damage.rootEventId !== pending.rootEventId || !damage.resolutionId
    || damage.resumeGroup || damage.resumeDamageSuffered || damage.resumeTurnEnd || damage.secondaryEffectId || damage.judgementCard
    || damage.resolvedEffectIds?.length !== 1 || damage.resolvedEffectIds[0] !== "xiahou_dun_ganglie"
    || damage.resolvedDamagePointEffectIds?.length || damage.damageCards?.length !== 1
    || damage.damageCards[0]?.kind !== "Attack" || damage.sequenceStartCardId !== damage.damageCards[0]?.id
    || !pending.causal || !damage.causal || JSON.stringify(pending.causal) !== JSON.stringify(damage.causal)) return false;
  const envelope = parseCausalEnvelope(room.causal_envelope_json), frame = envelope?.frames[0];
  if (!envelope || !frame || envelope.frames.length !== 1 || frame.parentFrameId != null
    || envelope.interactionId !== pending.causal.interactionId || envelope.activeFrameId !== pending.causal.frameId
    || envelope.checkpoint.frameId !== frame.frameId || envelope.checkpoint.stage !== "DYING"
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== "card"
    || JSON.stringify(frame.origin.originalTargetIds) !== JSON.stringify([target.id])
    || frame.current.currentSourceId !== target.id || frame.current.currentEffect !== "damage"
    || JSON.stringify(frame.current.currentTargetIds) !== JSON.stringify([source.id]) || frame.current.resolvingPlayerId !== null) return false;
  const events = judgementLogRecords(room.log_json), locations = judgementCardLocations(snapshot);
  if (!events || !locations) return false;
  const root = events.find(e => e.id === pending.rootEventId);
  const card = damage.damageCards[0]!;
  const judgements = events.filter(e => {
    const j = object(e.publicJudgementPresentation);
    return j?.purpose === "ganglie" && j.stage === "FINAL" && object(j.originatingAction)?.eventId === pending.rootEventId;
  });
  const judgement = object(judgements[0]?.publicJudgementPresentation);
  const final = events.find(e => e.id === (judgement?.replacementEventId ?? judgements[0]?.id));
  const finalCard = object(final?.card) as Card | null;
  const facts = (actorId: string, victimId: string, label: string) => events.filter(e => {
    const f = object(e.publicFact), outcome = object(f?.committedOutcome), origin = object(outcome?.source);
    const changes = outcome?.changes;
    return f?.semantics === "PROVEN" && f.visibility === "PUBLIC" && f.category === "DAMAGE_APPLIED"
      && f.rootEventId === pending.rootEventId && f.actorId === actorId && f.amount === 1
      && f.interactionId === pending.causal!.interactionId && f.frameId === pending.causal!.frameId
      && e.resolutionId === damage.resolutionId && origin?.label === label
      && JSON.stringify(f.affectedPlayerIds) === JSON.stringify([victimId]) && Array.isArray(changes)
      && changes.length === 1 && object(changes[0])?.kind === "DAMAGE_APPLIED"
      && object(changes[0])?.playerId === victimId && object(changes[0])?.amount === 1;
  });
  return Boolean(root?.action === "play" && root.presentation !== false && !root.privateToPlayerId
    && root.player === source.name && root.target === target.name && root.resolutionId === damage.resolutionId
    && object(root.card) && sameJudgementCard(root.card as Card, card)
    && locations.filter(l => l.zone === "DISCARD" && sameJudgementCard(l.card, card)).length === 1
    && judgements.length === 1 && judgement?.semantics === "PROVEN" && judgement.visibility === "PUBLIC"
    && judgement.targetId === target.id && judgement.finalStatus === "satisfied" && judgement.resolutionId === damage.resolutionId
    && object(judgement.causal)?.interactionId === pending.causal.interactionId && object(judgement.causal)?.frameId === pending.causal.frameId
    && final?.action === "reveal" && final.judgement === true && final.presentation !== false && !final.privateToPlayerId
    && final.resolutionId === damage.resolutionId && finalCard
    && locations.filter(l => l.zone === "DISCARD" && sameJudgementCard(l.card, finalCard)).length === 1
    && resolveJudgement(finalCard, judgementResolutionFor("ganglie")).status === "satisfied"
    && facts(source.id, target.id, "Attack").length === 1 && facts(target.id, source.id, "Stauchness").length === 1);
}

/** A paid Dauntless consequence is the only turn-end Dying path admitted here.
 * The physical Basic cost and the published damage fact must belong to this frame. */
function dauntlessPending(snapshot: Pick<CanonicalSnapshot, "room" | "players">, pending: DyingPending, shared: boolean) {
  const damage = pending.resumeTrigger!, turn = damage.resumeTurnEnd!, { room, players } = snapshot;
  const source = players.find(p => p.id === pending.sourceId && p.alive === 1 && p.hero === "yue-jin");
  const target = players.find(p => p.id === pending.targetId && p.alive === 1 && p.seat === room.turn_seat);
  const envelope = parseCausalEnvelope(room.causal_envelope_json), frame = envelope?.frames[0];
  if (!source || !target || source.id === target.id || pending.actorId !== target.id || pending.remainingIds.length
    || pending.resumePlayerId !== target.id || pending.resumePhase !== "resolving" || !pending.rootEventId
    || pending.resumePending || pending.resumeEffect || !shared && pending.sharedRescue
    || damage.kind !== "damage_suffered_event" || damage.sourceId !== source.id || damage.targetId !== target.id
    || damage.amount !== 1 || damage.damagePointIndex !== 0 || damage.damagePointCount !== 1
    || damage.resumePhase !== "resolving" || damage.resumePlayerId !== target.id || damage.rootEventId !== pending.rootEventId
    || damage.stage !== "reaction" || damage.resumeGroup || damage.resumeDamageSuffered || damage.damageCards?.length
    || damage.resolvedEffectIds?.length || damage.resolvedDamagePointEffectIds?.length || damage.secondaryEffectId
    || turn.kind !== "turn_end_event" || turn.stage !== "activation" || turn.endingPlayerId !== target.id
    || turn.endingSeat !== target.seat || turn.sourceId !== undefined || turn.targetId !== undefined
    || !turn.resolvedEffectIds?.includes("yue_jin_dauntless")
    || turn.resolvedEffectIds.some(id => !["yue_jin_dauntless", "diao_chan_beauty_outshining_moon"].includes(id))
    || !pending.causal || !damage.causal || pending.causal.frameId !== damage.causal.frameId
    || !envelope || envelope.frames.length !== 1 || !frame || frame.parentFrameId != null
    || envelope.interactionId !== pending.causal.interactionId || envelope.activeFrameId !== pending.causal.frameId
    || envelope.checkpoint.frameId !== frame.frameId || envelope.checkpoint.stage !== "DYING"
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== "dauntless"
    || frame.origin.originalTargetIds.length !== 1 || frame.origin.originalTargetIds[0] !== target.id
    || frame.current.currentSourceId !== source.id || frame.current.currentTargetIds.length !== 1
    || frame.current.currentTargetIds[0] !== target.id || frame.current.resolvingPlayerId !== null) return false;
  try {
    const log: unknown = JSON.parse(room.log_json ?? "[]"), discard: unknown = JSON.parse(room.discard_json ?? "[]");
    if (!Array.isArray(log) || !Array.isArray(discard)) return false;
    const events = log.flatMap((line: unknown) => {
      if (typeof line !== "string" || !/^@(event|card|cards):/.test(line)) return [];
      try { const event = object(JSON.parse(line.slice(line.indexOf(":") + 1))); return event ? [event] : []; } catch { return []; }
    });
    const roots = events.filter(event => event.id === pending.rootEventId), root = roots[0];
    const effects = Array.isArray(root?.publicCardEffects) ? root.publicCardEffects.map(object) : [];
    const effect = effects[0], materials = Array.isArray(effect?.materials) ? effect.materials.map(object) : [];
    const cards = Array.isArray(root?.cards) ? root.cards.map(object) : [];
    if (roots.length !== 1 || root?.action !== "discard" || root.presentation === false || root.player !== source.name
      || effects.length !== 1 || effect?.semantics !== "PROVEN" || effect.effectId !== "yue_jin_dauntless"
      || effect.effectClass !== "COST" || effect.activationOwnerId !== source.id || effect.targetId !== target.id
      || effect.eventId !== pending.rootEventId || materials.length !== 1 || materials[0]?.ownerId !== source.id
      || materials[0]?.fromZone !== "HAND" || materials[0]?.toZone !== "DISCARD" || cards.length !== 1
      || typeof cards[0]?.id !== "string" || materials[0]?.cardId !== cards[0].id
      || cardDefinition(cards[0].kind as Parameters<typeof cardDefinition>[0]).category !== "basic"
      || discard.filter(c => c?.id === cards[0]!.id && c.kind === cards[0]!.kind && c.suit === cards[0]!.suit && c.rank === cards[0]!.rank).length !== 1) return false;
    const facts = events.map(event => object(event.publicFact)).filter(fact => fact?.category === "DAMAGE_APPLIED"
      && fact.rootEventId === pending.rootEventId && fact.interactionId === pending.causal?.interactionId
      && fact.frameId === pending.causal?.frameId && fact.actorId === source.id && fact.amount === 1
      && Array.isArray(fact.affectedPlayerIds) && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === target.id
      && object(fact.committedIdentity)?.rootFrameId === frame.frameId);
    const changes = object(facts[0]?.committedOutcome)?.changes;
    if (facts.length !== 1 || !Array.isArray(changes) || changes.length !== 1
      || object(changes[0])?.kind !== "DAMAGE_APPLIED" || object(changes[0])?.playerId !== target.id
      || object(changes[0])?.amount !== 1) return false;
    if (turn.discardHandoff) {
      const h = turn.discardHandoff, matches = events.filter(e => e.id === h.eventId);
      const event = matches[0], context = object(event?.publicDiscardContext);
      const transitions = Array.isArray(event?.publicZoneTransitions) ? event.publicZoneTransitions.map(object) : [];
      const held = Array.isArray(event?.cards) ? event.cards.map(object) : [];
      if (matches.length !== 1 || h.actorId !== target.id || !Number.isSafeInteger(h.cardCount) || h.cardCount < 1
        || !Number.isSafeInteger(h.deadline) || h.deadline < 1 || event?.action !== "discard" || event.presentation === false
        || event.actorId !== target.id || context?.semantics !== "PROVEN" || context.eventId !== h.eventId
        || context.mode !== "self" || context.activationOwnerId !== target.id || object(context.source)?.kind !== "phase"
        || object(context.source)?.label !== "Discard phase" || held.length !== h.cardCount || transitions.length !== held.length
        || new Set(held.map(c => c?.id)).size !== held.length || held.some((c, i) => {
          const t = transitions[i], from = object(t?.from), to = object(t?.to);
          return !c || typeof c.id !== "string" || t?.semantics !== "PROVEN" || t.visibility !== "PUBLIC"
            || t.eventId !== h.eventId || t.sourceEventId !== h.eventId || t.rootEventId !== h.eventId || t.physicalCardId !== c.id
            || from?.zone !== "HAND" || from.ownerId !== target.id || to?.zone !== "DISCARD" || to.ownerId !== null
            || discard.filter(d => d?.id === c.id && d.kind === c.kind && d.suit === c.suit && d.rank === c.rank).length !== 1;
        })) return false;
    }
    return true;
  } catch { return false; }
}

/** Used by the claimed rescue planner after its independent lease validation. */
export function isCanonicalTurnEndDying(snapshot: Pick<CanonicalSnapshot, "room" | "players">, pending: DyingPending) {
  return Boolean(pending.resumeTrigger?.resumeTurnEnd && dauntlessPending(snapshot, pending, true));
}

/** The same narrow predicate is used for writer snapshots and an authorized full read. */
export function readCanonicalDyingWindowEvidence(snapshot: Pick<CanonicalSnapshot, "room" | "players"> & {
  control: import("../contracts").CanonicalControlRow;
  hasWork: boolean; hasScheduler: boolean; hasScratch: boolean;
}): SharedResponseWindowPending | null {
  const { room, control, players } = snapshot;
  if (control.lifecycle !== "active" || control.scheduler_initialized !== 1 || control.room_uuid !== room.id
    || room.write_protocol !== 1 || room.status !== "playing" || room.phase !== "dying"
    || room.turn_seat === null || room.shared_response_commit_id || snapshot.hasWork || snapshot.hasScheduler
    || snapshot.hasScratch || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  try {
    const window = JSON.parse(room.pending_json ?? "null") as SharedResponseWindowPending | null;
    if (!window || window.kind !== "shared_response_window" || window.version !== 1
      || window.continuation?.mode !== "DYING_PEACH" || window.settlement
      || !/^[0-9a-f-]{36}$/i.test(window.windowId) || !Number.isSafeInteger(window.openedAt)
      || window.openedAt < 0 || window.deadline !== window.openedAt + SHARED_RESPONSE_WINDOW_MS) return null;
    const dying = window.continuation.dying;
    const target = players.find(player => player.id === dying?.targetId);
    if (!dying || !directPending(snapshot, dying, true) || !target || target.hp === null || target.hp > 0
      || window.requesterId !== target.id || window.targetId !== target.id
      || !Number.isSafeInteger(window.round) || window.round !== (dying.sharedRescue?.round ?? 0) + 1
      || JSON.stringify(window.causal ?? null) !== JSON.stringify(dying.causal ?? null)) return null;
    const priority = sharedResponsePriority([...players], target.id, "DYING_PEACH", room.turn_seat);
    if (!priority.length || JSON.stringify(window.eligiblePlayerIds) !== JSON.stringify(priority)
      || JSON.stringify(window.priorityPlayerIds) !== JSON.stringify(priority)) return null;
    return window;
  } catch { return null; }
}

/** Validate the ordinary protected DYING_PEACH window without consulting private availability. */
export function readCanonicalDyingWindow(snapshot: CanonicalSnapshot): SharedResponseWindowPending | null {
  if (snapshot.protocol.kind !== "protected") return null;
  return readCanonicalDyingWindowEvidence({ room: snapshot.room, players: snapshot.players,
    control: snapshot.protocol.control, hasWork: snapshot.work.length !== 0,
    hasScheduler: snapshot.scheduler !== null, hasScratch: snapshot.scratchCount !== 0 });
}

export function readCanonicalDying(snapshot: CanonicalSnapshot): DyingPending | null {
  if (!ordinary(snapshot) || snapshot.room.phase !== "dying") return null;
  try {
    const pending = JSON.parse(snapshot.room.pending_json ?? "null") as DyingPending;
    const target = snapshot.players.find(p => p.id === pending?.targetId);
    return pending && directPending(snapshot, pending) && target?.hp !== null && target?.hp !== undefined && target.hp <= 0 ? pending : null;
  } catch { return null; }
}

export type DyingResumeObligation = {
  kind: "server_immediate"; operation: "dying_continue"; roomUuid: string; turnEpoch: number; turnSeat: number;
  actorId: string; actionRevision: string; phase: "resolving"; observedS: number; observedP: number;
  checkpointId: string; paidEventId: string; checkpointRef: string;
};

export async function classifyCanonicalDying(snapshot: CanonicalSnapshot): Promise<DyingResumeObligation | null> {
  if (!ordinary(snapshot) || snapshot.protocol.kind !== "protected") return null;
  const { room, players, protocol } = snapshot;
  const checkpoint = readPaidCheckpoint(room)?.checkpoint;
  if (!checkpoint?.paidEventId || !checkpoint.rootEventId) return null;
  const draw = checkpoint.stage === "dying_draw" ? readCanonicalSelfSacrificeDraw(snapshot) : null;
  const pending = checkpoint.stage === "dying_resume" ? checkpoint.task.pending
    : checkpoint.stage === "recovery" && checkpoint.task.resume.kind === "dying" ? checkpoint.task.resume.pending : null;
  if (!draw && (!pending || !directPending(snapshot, pending, true) || pending.rootEventId !== checkpoint.rootEventId)) return null;
  const actorId = draw ? draw.actor.id : checkpoint.stage === "recovery" ? checkpoint.task.records[0]?.playerId : pending?.targetId;
  const actor = players.find(p => p.id === actorId);
  if (!actor || actor.alive !== 1) return null;
  try {
    const log: unknown = JSON.parse(room.log_json ?? "[]");
    if (!Array.isArray(log)) return null;
    const events = log.flatMap((entry: unknown) => {
      if (typeof entry !== "string" || !/^@(event|card|cards):/.test(entry)) return [];
      try { return [JSON.parse(entry.slice(entry.indexOf(":") + 1)) as { id?: string }]; } catch { return []; }
    });
    if (events.filter(e => e?.id === checkpoint.paidEventId).length !== 1
      || events.filter(e => e?.id === checkpoint.rootEventId).length !== 1) return null;
    const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))),
      b => b.toString(16).padStart(2, "0")).join("");
    const [pendingHash, skills, hands] = await Promise.all([sha(room.pending_json ?? ""), sha(room.skill_state_json ?? ""),
      sha(players.map(p => `${p.id}:${p.hand_json ?? "[]"}`).join("|"))]);
    const actionRevision = [room.status, room.phase ?? "", room.turn_epoch, actor.id, pendingHash, skills, hands].join("|");
    const checkpointRef = await sha(JSON.stringify(["dying_continue", room.id, checkpoint.id, checkpoint.paidEventId,
      room.turn_epoch, room.turn_seat, actor.id, actionRevision, protocol.control.scheduling_revision, protocol.control.projection_revision]));
    return { kind: "server_immediate", operation: "dying_continue", roomUuid: room.id, turnEpoch: room.turn_epoch,
      turnSeat: room.turn_seat!, actorId: actor.id, actionRevision, phase: "resolving",
      observedS: protocol.control.scheduling_revision, observedP: protocol.control.projection_revision,
      checkpointId: checkpoint.id, paidEventId: checkpoint.paidEventId, checkpointRef };
  } catch { return null; }
}

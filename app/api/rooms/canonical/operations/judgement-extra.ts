import { isCanonicalControl, type CanonicalSnapshot } from "../contracts";
import { readPaidCheckpoint } from "../paid-checkpoint";
import type { Card } from "../../../../../game/model";
import type { JudgementContinuation, JudgementEffectiveTriggerContinuation, ResponsePending, TriggerPending } from "../../../../../game/pending";
import { judgementResolutionFor, resolveJudgement } from "../../../../../game/decisions/judgement";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { getTriggeredEffects } from "../../../../../game/capabilities/triggers";
import { playersInTurnOrder } from "../../../../../game/rules";
import {
  checkpointJudgementHeader, judgementCardLocations, judgementLogRecords,
  judgementRosterIsHumanOrControlledTest, sameJudgementCard,
} from "./judgement-checkpoint";

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function parse(value: string | null): unknown {
  try { return value === null ? null : JSON.parse(value); } catch { return null; }
}
function same(left: unknown, right: unknown) { return JSON.stringify(left) === JSON.stringify(right); }
function hand(value: string | null): Card[] | null {
  const parsed = parse(value);
  return Array.isArray(parsed) && parsed.every(card => object(card) && typeof card.id === "string") ? parsed as Card[] : null;
}
function base(snapshot: CanonicalSnapshot) {
  const { room, protocol } = snapshot;
  return protocol.kind === "protected" && isCanonicalControl(protocol.control)
    && protocol.control.lifecycle === "active" && protocol.control.scheduler_initialized === 1
    && protocol.control.room_uuid === room.id && room.write_protocol === 1 && room.status === "playing"
    && room.turn_seat !== null && Number.isSafeInteger(room.turn_epoch) && room.turn_epoch >= 1
    && !snapshot.scratchCount && !snapshot.work.length && !snapshot.scheduler && !snapshot.submissions.length
    && !room.shared_response_commit_id && judgementRosterIsHumanOrControlledTest(snapshot);
}

/** Establish the real physical and causal witnesses for the additional judgement purposes.
 * Historical cards in the continuation are references. Only the final card may be held.
 */
function witness(snapshot: CanonicalSnapshot, judgement: JudgementContinuation, finalCard: Card, finalEventId: string) {
  const { room, players } = snapshot;
  const target = players.find(player => player.id === judgement.targetId && player.alive === 1);
  if (!target || !checkpointJudgementHeader(judgement, target.id) || !judgement.causal
    || !judgement.revealedEventId || !judgement.resolutionId || !judgement.actionRootEventId) return null;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(item => item.frameId === judgement.causal!.frameId);
  const events = judgementLogRecords(room.log_json);
  const locations = judgementCardLocations(snapshot);
  const reveal = events?.find(event => event.id === judgement.revealedEventId);
  const root = events?.find(event => event.id === judgement.actionRootEventId);
  const final = events?.find(event => event.id === finalEventId);
  const equalCard = (value: unknown, card: Card) => Boolean(object(value) && object(card) && sameJudgementCard(value as Card, card));
  if (!envelope || envelope.interactionId !== judgement.causal.interactionId || envelope.activeFrameId !== judgement.causal.frameId
    || !frame || frame.stage !== "JUDGEMENT" || !events || !locations || !reveal || reveal.action !== "reveal" || reveal.judgement !== true
    || reveal.presentation === false || reveal.privateToPlayerId || reveal.resolutionId !== judgement.resolutionId
    || !equalCard(reveal.card, judgement.revealedCard) || !root || root.presentation === false || !final
    || final.action !== "reveal" || final.judgement !== true || final.presentation === false || final.privateToPlayerId
    || final.resolutionId !== judgement.resolutionId || !equalCard(final.card, finalCard)) return null;
  const resume = judgement.resume;
  if (judgement.purpose === "luoshen") {
    if (resume.kind !== "luoshen" || resume.playerId !== target.id || target.hero !== "zhen-ji"
      || target.seat !== room.turn_seat || frame.origin.originSourceId !== target.id || frame.origin.originEffect !== "luoshen") return null;
  } else if (judgement.purpose === "cavalry") {
    if (resume.kind !== "attack_targeted" || resume.group || target.hero !== "ma-chao"
      || resume.declaration.sourceId !== target.id || target.seat !== room.turn_seat || resume.declaration.origin !== "card"
      || resume.declaration.physicalCards.length !== 1 || resume.declaration.physicalCards[0]?.kind !== "Attack"
      || resume.declaration.rootEventId !== root.id || root.action !== "play"
      || !equalCard(root.card, resume.declaration.physicalCards[0]) || root.resolutionId !== judgement.resolutionId
      || !locations.some(location => location.zone === "DISCARD" && equalCard(location.card, resume.declaration.physicalCards[0]!))) return null;
  } else if (judgement.purpose === "ganglie") {
    if (resume.kind !== "damage_suffered" || target.hero !== "xiahou-dun"
      || resume.continuation.targetId !== target.id || resume.continuation.secondaryEffectId !== "xiahou_dun_ganglie"
      || !players.some(player => player.id === resume.continuation.sourceId && player.alive === 1)
      || resume.continuation.rootEventId !== root.id || root.action !== "play"
      || !equalCard(root.card, resume.continuation.damageCards?.[0] as Card)
      || root.resolutionId !== judgement.resolutionId) return null;
  } else if (judgement.purpose === "eight_trigrams") {
    if (resume.kind !== "response" || resume.actorId !== target.id || resume.providerId !== "eight_trigrams_dodge"
      || resume.requirement.kind !== "dodge" || resume.continuation.kind !== "attack"
      || resume.continuation.targetId !== target.id || resume.continuation.rootEventId !== root.id
      || root.action !== "play" || !equalCard(root.card, resume.continuation.damageCards?.[0] as Card)) return null;
  } else return null;
  return { target, envelope, frame, events, locations, reveal, root, final };
}

/** Only a proven existing replacement or effective choice may be consumed. */
export function readCanonicalExtraJudgementWait(snapshot: CanonicalSnapshot) {
  if (!base(snapshot) || snapshot.room.phase !== "response") return null;
  const pending = object(parse(snapshot.room.pending_json)) as TriggerPending | null;
  if (!pending || pending.kind !== "trigger" || !["judgement_revealed", "judgement_effective"].includes(pending.event)
    || pending.resolvedEffectIds?.length || !pending.continuation) return null;
  const cont = pending.continuation;
  if (cont.kind !== "judgement_revealed_event" && cont.kind !== "judgement_effective_event") return null;
  const judgement = cont.judgement;
  if (!judgement || !checkpointJudgementHeader(judgement, judgement.targetId)) return null;
  const finalCard = cont.kind === "judgement_effective_event" ? cont.finalCard : judgement.revealedCard;
  const finalEventId = pending.readyAfterEventId;
  if (!finalEventId || pending.resolutionId !== judgement.resolutionId || !same(pending.causal, judgement.causal)) return null;
  const proof = witness(snapshot, judgement, finalCard, finalEventId);
  if (!proof || proof.locations.some(location => location.card.id === finalCard.id)) return null;
  const { target, locations, final, reveal } = proof;
  if (finalCard.id !== judgement.revealedCard.id && !locations.some(location => location.zone === "DISCARD"
    && sameJudgementCard(location.card, judgement.revealedCard))) return null;
  const actor = snapshot.players.find(player => player.id === pending.actorId && player.alive === 1);
  if (!actor) return null;
  if (pending.event === "judgement_revealed" && cont.kind === "judgement_revealed_event") {
    if (final.id !== reveal.id || actor.hero !== "simayi") return null;
    const expected = playersInTurnOrder([...snapshot.players], target.seat).find(player => {
      const cards = hand(player.hand_json);
      return player.alive === 1 && cards && getTriggeredEffects({ event: "judgement_revealed", sourceEquipment: [],
        sourceHand: cards, playerId: player.id, hero: player.hero, targetId: target.id,
        judgementCard: judgement.revealedCard, judgementPurpose: judgement.purpose }).some(option => option.effectId === "sima_yi_guicai");
    });
    if (expected?.id !== actor.id || !hand(actor.hand_json)) return null;
  } else if (pending.event === "judgement_effective" && cont.kind === "judgement_effective_event") {
    const effective = cont as JudgementEffectiveTriggerContinuation;
    if (actor.id !== target.id || actor.hero !== "guo-jia" || effective.result !==
      resolveJudgement(judgement.revealedCard, judgementResolutionFor(judgement.purpose), finalCard).status) return null;
    const options = getTriggeredEffects({ event: "judgement_effective", sourceEquipment: [], sourceHand: hand(actor.hand_json) ?? [],
      playerId: actor.id, hero: actor.hero, targetId: target.id, judgementCard: finalCard, judgementPurpose: judgement.purpose });
    if (options.length !== 1 || options[0]?.effectId !== "guo_jia_jealousy_of_god") return null;
  } else return null;
  return { actor, target, pending, judgement, finalCard, finalEventId, proof };
}

/** A W10 stage is private and owns only its actual still-held final card. */
export function readCanonicalExtraJudgementFinal(snapshot: CanonicalSnapshot): boolean {
  if (!base(snapshot)) return false;
  const parsed = readPaidCheckpoint(snapshot.room)?.checkpoint;
  if (!parsed || parsed.stage !== "judgement_final") return false;
  const task = parsed.task;
  const proof = witness(snapshot, task.judgement, task.finalCard, task.finalEventId);
  if (!proof) return false;
  const locations = proof.locations;
  if (task.originalDestination === "discard" && !locations.some(location => location.zone === "DISCARD"
    && sameJudgementCard(location.card, task.judgement.revealedCard))) return false;
  const found = locations.filter(location => location.card.id === task.finalCard.id);
  if (task.finalDestination === "held") return found.length === 0;
  return found.length === 1 && sameJudgementCard(found[0]!.card, task.finalCard)
    && (task.finalDestination === "discard" ? found[0]!.zone === "DISCARD"
      : found[0]!.zone === "HAND" && found[0]!.ownerId === task.destinationOwnerId);
}

/** The paid Cavalry result owns the held judgement, never a second Attack.
 * The original card, target and frame must still be the same committed ones. */
export function readCanonicalCavalryFinal(snapshot: CanonicalSnapshot) {
  if (!readCanonicalExtraJudgementFinal(snapshot)) return null;
  const checkpoint = readPaidCheckpoint(snapshot.room)?.checkpoint;
  if (!checkpoint || checkpoint.stage !== "judgement_final") return null;
  const { task } = checkpoint, judgement = task.judgement;
  const resume = judgement.resume;
  if (judgement.purpose !== "cavalry" || resume.kind !== "attack_targeted" || resume.group
    || task.decision !== "not_required" || task.finalDestination !== "held") return null;
  const proof = witness(snapshot, judgement, task.finalCard, task.finalEventId);
  const attack = resume.declaration, source = proof?.target;
  const target = snapshot.players.find(p => p.id === attack.targetId && p.alive === 1);
  if (!proof || !source || !target || source.id === target.id || source.hero !== "ma-chao"
    || source.seat !== snapshot.room.turn_seat || attack.sourceId !== source.id || attack.resumePlayerId !== source.id
    || attack.origin !== "card" || attack.requiredDodgeCount !== 1 || attack.ignoresArmor || attack.dodgeSuppressed
    || !["play", "play-struck"].includes(attack.resumePhase) || attack.physicalCards.length !== 1
    || attack.physicalCards[0]?.kind !== "Attack" || attack.sequenceStartCardId !== attack.physicalCards[0].id
    || !attack.causal || !judgement.causal || !same(attack.causal, judgement.causal)
    || proof.envelope.frames.length !== 1 || proof.frame.parentFrameId != null
    || proof.frame.origin.originSourceId !== source.id || proof.frame.origin.originEffect !== "card"
    || !same(proof.frame.origin.originalTargetIds, [target.id])
    || proof.frame.current.currentSourceId !== source.id || proof.frame.current.currentEffect !== "cavalry"
    || !same(proof.frame.current.currentTargetIds, [source.id]) || proof.frame.current.resolvingPlayerId !== source.id
    || checkpoint.rootEventId !== attack.rootEventId || checkpoint.paidEventId !== task.finalEventId) return null;
  return { checkpoint, task, attack, source, target, proof };
}

/** Bind Stauchness to the actual, already committed single Attack damage point. */
export function readCanonicalGanglieFinal(snapshot: CanonicalSnapshot) {
  if (!readCanonicalExtraJudgementFinal(snapshot)) return null;
  const checkpoint = readPaidCheckpoint(snapshot.room)?.checkpoint;
  if (!checkpoint || checkpoint.stage !== "judgement_final") return null;
  const { task } = checkpoint, judgement = task.judgement, resume = judgement.resume;
  if (judgement.purpose !== "ganglie" || resume.kind !== "damage_suffered"
    || task.decision !== "not_required" || task.finalDestination !== "held") return null;
  const damage = resume.continuation;
  const proof = witness(snapshot, judgement, task.finalCard, task.finalEventId);
  const target = snapshot.players.find(p => p.id === damage.targetId && p.alive === 1);
  const source = snapshot.players.find(p => p.id === damage.sourceId && p.alive === 1);
  const card = damage.damageCards?.[0];
  const facts = proof?.events.map(e => object(e.publicFact)).filter(f => f?.category === "DAMAGE_APPLIED"
    && f.rootEventId === damage.rootEventId && f.actorId === source?.id && f.amount === 1
    && same(f.affectedPlayerIds, [target?.id]) && f.interactionId === damage.causal?.interactionId
    && f.frameId === damage.causal?.frameId) ?? [];
  if (!proof || !target || !source || source.id === target.id || target.hero !== "xiahou-dun"
    || source.seat !== snapshot.room.turn_seat || damage.resumePlayerId !== source.id
    || damage.stage !== "reaction" || damage.amount !== 1 || damage.damagePointIndex !== 0 || damage.damagePointCount !== 1
    || damage.damageCause !== "attack" || damage.origin !== "card" || damage.resumeGroup || damage.resumeDamageSuffered
    || damage.resumeTurnEnd || damage.resolvedEffectIds?.length || damage.resolvedDamagePointEffectIds?.length
    || damage.secondaryEffectId !== "xiahou_dun_ganglie" || damage.judgementCard || damage.damageCards?.length !== 1
    || card?.kind !== "Attack" || damage.sequenceStartCardId !== card.id || !damage.causal || !same(damage.causal, judgement.causal)
    || proof.frame.origin.originSourceId !== source.id || proof.frame.origin.originEffect !== "card"
    || !same(proof.frame.origin.originalTargetIds, [target.id]) || proof.frame.current.currentSourceId !== target.id
    || !same(proof.frame.current.currentTargetIds, [target.id]) || proof.frame.current.resolvingPlayerId !== target.id
    || proof.root.player !== source.name || proof.root.target !== target.name || proof.root.resolutionId !== damage.resolutionId
    || !object(proof.root.card) || !sameJudgementCard(proof.root.card as Card, card)
    || checkpoint.rootEventId !== damage.rootEventId || checkpoint.paidEventId !== task.finalEventId || facts.length !== 1
    || proof.locations.filter(l => l.zone === "DISCARD" && sameJudgementCard(l.card, card)).length !== 1) return null;
  return { checkpoint, task, damage, source, target, proof };
}

/** Bind a physical Attack's source-owned Cavalry prompt before W05 can commit it. */
export function readCanonicalCavalryTarget(snapshot: CanonicalSnapshot) {
  if (!base(snapshot) || snapshot.room.phase !== "response") return null;
  const pending = object(parse(snapshot.room.pending_json)) as TriggerPending | null;
  if (pending?.kind !== "trigger" || pending.event !== "attack_targeted" || pending.resolvedEffectIds?.length
    || pending.continuation?.kind !== "attack_targeted_event" || pending.continuation.group
    || pending.continuation.resolvedEffectIds?.length) return null;
  const attack = pending.continuation.declaration;
  const source = snapshot.players.find(player => player.id === attack.sourceId && player.alive === 1);
  const target = snapshot.players.find(player => player.id === attack.targetId && player.alive === 1);
  const envelope = parseCausalEnvelope(snapshot.room.causal_envelope_json);
  const frame = envelope?.frames.find(item => item.frameId === attack.causal?.frameId);
  const events = judgementLogRecords(snapshot.room.log_json);
  const locations = judgementCardLocations(snapshot);
  const card = attack.physicalCards?.[0];
  const root = events?.find(event => event.id === attack.rootEventId);
  if (!source || !target || source.id === target.id || source.hero !== "ma-chao" || source.seat !== snapshot.room.turn_seat
    || pending.actorId !== source.id || attack.origin !== "card" || attack.requiredDodgeCount !== 1 || attack.ignoresArmor
    || attack.dodgeSuppressed || attack.physicalCards?.length !== 1 || card?.kind !== "Attack"
    || attack.sequenceStartCardId !== card.id || attack.resumePlayerId !== source.id
    || !["play", "play-struck"].includes(attack.resumePhase) || !attack.causal || !same(pending.causal, attack.causal)
    || !envelope || envelope.interactionId !== attack.causal.interactionId || envelope.activeFrameId !== attack.causal.frameId
    || envelope.frames.length !== 1 || attack.causal.parentFrameId || frame?.stage !== "ATTACK_RESPONSE"
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== "card"
    || !same(frame.origin.originalTargetIds, [target.id]) || frame.current.currentSourceId !== source.id
    || !same(frame.current.currentTargetIds, [target.id]) || frame.current.resolvingPlayerId !== target.id
    || !root || root.action !== "play" || root.player !== source.name || root.target !== target.name || !root.resolutionId
    || !object(root.card) || !sameJudgementCard(root.card as Card, card)
    || !locations?.some(location => location.zone === "DISCARD" && sameJudgementCard(location.card, card))) return null;
  return { source, target, attack, pending, envelope, root };
}

/** The black Cavalry result leaves the original physical Attack open for Dodge.
 * Bind its response to the committed judgement and physical discard, not a log message. */
export function readCanonicalCavalryResponse(snapshot: CanonicalSnapshot) {
  if (!base(snapshot) || snapshot.room.phase !== "response") return null;
  const pending = object(parse(snapshot.room.pending_json)) as ResponsePending | null;
  if (pending?.kind !== "response" || pending.delegation || pending.disabledProviderIds?.length
    || pending.requirement.kind !== "dodge" || pending.continuation.kind !== "attack") return null;
  const attack = pending.continuation;
  const source = snapshot.players.find(p => p.id === attack.sourceId && p.alive === 1);
  const target = snapshot.players.find(p => p.id === attack.targetId && p.alive === 1);
  const envelope = parseCausalEnvelope(snapshot.room.causal_envelope_json);
  const frame = envelope?.frames.find(f => f.frameId === envelope.activeFrameId);
  const events = judgementLogRecords(snapshot.room.log_json), locations = judgementCardLocations(snapshot);
  const card = attack.damageCards?.[0];
  const root = events?.find(e => e.id === attack.rootEventId);
  const result = events?.find(e => e.id === pending.readyAfterEventId);
  const reveals = events?.filter(e => object(e.publicJudgementPresentation)?.purpose === "cavalry"
    && object(e.publicJudgementPresentation)?.stage === "FINAL"
    && object(object(e.publicJudgementPresentation)?.originatingAction)?.eventId === attack.rootEventId) ?? [];
  const judgement = object(reveals[0]?.publicJudgementPresentation);
  const finalId = judgement?.replacementEventId ?? reveals[0]?.id;
  const final = events?.find(e => e.id === finalId), finalCard = object(final?.card) as Card | null;
  const moves = events?.filter(e => object(e.publicZoneTransition)?.sourceEventId === finalId
    && object(e.publicZoneTransition)?.rootEventId === attack.rootEventId) ?? [];
  const move = object(moves[0]?.publicZoneTransition), fact = object(moves[0]?.publicFact);
  if (!source || !target || source.id === target.id || source.hero !== "ma-chao" || source.seat !== snapshot.room.turn_seat
    || pending.actorId !== target.id || pending.requirement.sourceId !== source.id || pending.requirement.targetId !== target.id
    || (pending.requirement.count ?? 1) !== 1 || attack.origin !== "card" || attack.requiredDodgeCount !== 1
    || attack.ignoresArmor || attack.resumePlayerId !== source.id || !["play", "play-struck"].includes(attack.resumePhase ?? "")
    || attack.damageCards?.length !== 1 || card?.kind !== "Attack" || attack.sequenceStartCardId !== card.id
    || attack.physicalCardId !== card.id || !attack.causal || !same(pending.causal, attack.causal)
    || !envelope || !frame || envelope.frames.length !== 1 || envelope.interactionId !== attack.causal.interactionId
    || frame.frameId !== attack.causal.frameId || attack.causal.parentFrameId || frame.stage !== "ATTACK_RESPONSE"
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== "card"
    || !same(frame.origin.originalTargetIds, [target.id]) || frame.current.currentSourceId !== source.id
    || !same(frame.current.currentTargetIds, [target.id]) || frame.current.resolvingPlayerId !== target.id
    || !root || root.action !== "play" || root.player !== source.name || root.target !== target.name || !root.resolutionId
    || !object(root.card) || !sameJudgementCard(root.card as Card, card) || attack.resolutionId !== root.resolutionId
    || !result || result.finalResult !== true || result.actorId !== source.id || result.resolutionId !== root.resolutionId
    || reveals.length !== 1 || !judgement || judgement.semantics !== "PROVEN" || judgement.visibility !== "PUBLIC"
    || judgement.targetId !== source.id || judgement.judgingPlayerId !== source.id || judgement.continuationKind !== "attack_targeted"
    || judgement.finalStatus !== "unsatisfied" || judgement.resolutionId !== root.resolutionId
    || object(judgement.originatingAction)?.resolutionId !== root.resolutionId
    || object(judgement.causal)?.interactionId !== envelope.interactionId || object(judgement.causal)?.frameId !== frame.frameId
    || final?.action !== "reveal" || final.judgement !== true || !finalCard
    || resolveJudgement(finalCard, judgementResolutionFor("cavalry")).status !== "unsatisfied"
    || moves.length !== 1 || move?.semantics !== "PROVEN" || move.visibility !== "PUBLIC" || move.eventId !== moves[0].id
    || move.physicalCardId !== finalCard.id || object(move.from)?.zone !== "JUDGEMENT" || object(move.from)?.ownerId !== source.id
    || object(move.to)?.zone !== "DISCARD" || fact?.semantics !== "PROVEN" || fact.rootEventId !== attack.rootEventId
    || fact.interactionId !== envelope.interactionId || fact.frameId !== frame.frameId || fact.actorId !== source.id
    || !locations || locations.filter(l => l.zone === "DISCARD" && sameJudgementCard(l.card, card)).length !== 1
    || locations.filter(l => l.zone === "DISCARD" && sameJudgementCard(l.card, finalCard)).length !== 1) return null;
  return { source, target, pending, attack, envelope, frame, root };
}

/** A post-damage Ganglie prompt is owned by the actual damaged player, not the Attack source. */
export function readCanonicalGanglieTarget(snapshot: CanonicalSnapshot) {
  if (!base(snapshot) || snapshot.room.phase !== "response") return null;
  const pending = object(parse(snapshot.room.pending_json)) as TriggerPending | null;
  if (pending?.kind !== "trigger" || pending.event !== "damage_suffered" || pending.continuation?.kind !== "damage_suffered_event") return null;
  const damage = pending.continuation;
  const target = snapshot.players.find(player => player.id === damage.targetId && player.alive === 1);
  const source = snapshot.players.find(player => player.id === damage.sourceId && player.alive === 1);
  const envelope = parseCausalEnvelope(snapshot.room.causal_envelope_json);
  const frame = envelope?.frames.find(item => item.frameId === damage.causal?.frameId);
  const events = judgementLogRecords(snapshot.room.log_json);
  const root = events?.find(event => event.id === damage.rootEventId);
  const card = damage.damageCards?.[0];
  const locations = judgementCardLocations(snapshot);
  const fact = events?.map(event => object(event.publicFact)).findLast(item => item?.category === "DAMAGE_APPLIED"
    && item.rootEventId === damage.rootEventId && Array.isArray(item.affectedPlayerIds)
    && item.affectedPlayerIds.length === 1 && item.affectedPlayerIds[0] === target?.id && item.amount === 1);
  if (!source || !target || target.hero !== "xiahou-dun" || pending.actorId !== target.id || damage.stage !== "reaction"
    || damage.amount !== 1 || damage.damagePointIndex !== 0 || damage.damagePointCount !== 1 || damage.damageCause !== "attack"
    || damage.origin !== "card" || damage.resumePlayerId !== source.id || damage.resumeGroup || damage.resumeDamageSuffered
    || damage.resumeTurnEnd || damage.secondaryEffectId || damage.judgementCard || damage.resolvedEffectIds?.length
    || damage.resolvedDamagePointEffectIds?.length || !damage.causal || !same(pending.causal, damage.causal)
    || !envelope || envelope.interactionId !== damage.causal.interactionId || envelope.activeFrameId !== damage.causal.frameId
    || frame?.stage !== "DAMAGE" || frame.current.currentSourceId !== source.id || !same(frame.current.currentTargetIds, [target.id])
    || damage.damageCards?.length !== 1 || card?.kind !== "Attack" || damage.sequenceStartCardId !== card.id
    || !root || root.action !== "play" || root.player !== source.name || root.target !== target.name
    || !object(root.card) || !sameJudgementCard(root.card as Card, card) || !fact
    || !locations?.some(location => location.zone === "DISCARD" && sameJudgementCard(location.card, card))) return null;
  return { source, target, pending, damage, envelope };
}

/** A non-Heart result is a mandatory choice belonging to the original damage source. */
export function readCanonicalGanglieConsequence(snapshot: CanonicalSnapshot) {
  if (!base(snapshot) || snapshot.room.phase !== "response") return null;
  const pending = object(parse(snapshot.room.pending_json)) as TriggerPending | null;
  if (pending?.kind !== "trigger" || pending.event !== "damage_suffered" || pending.continuation?.kind !== "damage_suffered_event") return null;
  const damage = pending.continuation;
  const source = snapshot.players.find(p => p.id === damage.sourceId && p.alive === 1);
  const target = snapshot.players.find(p => p.id === damage.targetId && p.alive === 1);
  const envelope = parseCausalEnvelope(snapshot.room.causal_envelope_json);
  const frame = envelope?.frames.find(f => f.frameId === envelope.activeFrameId);
  const events = judgementLogRecords(snapshot.room.log_json), locations = judgementCardLocations(snapshot);
  const root = events?.find(e => e.id === damage.rootEventId), notice = events?.find(e => e.id === pending.readyAfterEventId);
  const judgements = events?.filter(e => object(e.publicJudgementPresentation)?.purpose === "ganglie"
    && object(e.publicJudgementPresentation)?.stage === "FINAL"
    && object(object(e.publicJudgementPresentation)?.originatingAction)?.eventId === damage.rootEventId) ?? [];
  const judgement = object(judgements[0]?.publicJudgementPresentation);
  const finalId = judgement?.replacementEventId ?? judgements[0]?.id;
  const final = events?.find(e => e.id === finalId), finalCard = object(final?.card) as Card | null;
  const card = damage.damageCards?.[0];
  const facts = events?.map(e => object(e.publicFact)).filter(f => f?.category === "DAMAGE_APPLIED"
    && f.rootEventId === damage.rootEventId && f.actorId === source?.id && f.amount === 1
    && same(f.affectedPlayerIds, [target?.id]) && f.interactionId === damage.causal?.interactionId
    && f.frameId === damage.causal?.frameId) ?? [];
  if (!source || !target || source.id === target.id || target.hero !== "xiahou-dun" || source.seat !== snapshot.room.turn_seat
    || pending.actorId !== source.id || damage.stage !== "secondary" || damage.secondaryEffectId !== "xiahou_dun_ganglie"
    || damage.amount !== 1 || damage.damagePointIndex !== 0 || damage.damagePointCount !== 1 || damage.damageCause !== "attack"
    || damage.origin !== "card" || damage.resumePlayerId !== source.id || damage.resumeGroup || damage.resumeDamageSuffered
    || damage.resumeTurnEnd || damage.resolvedEffectIds?.length || damage.resolvedDamagePointEffectIds?.length
    || damage.damageCards?.length !== 1 || card?.kind !== "Attack" || damage.sequenceStartCardId !== card.id
    || !damage.causal || !same(pending.causal, damage.causal) || !envelope || !frame || envelope.frames.length !== 1
    || envelope.interactionId !== damage.causal.interactionId || frame.frameId !== damage.causal.frameId
    || frame.stage !== "DAMAGE" || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== "card"
    || !same(frame.origin.originalTargetIds, [target.id]) || frame.current.currentSourceId !== target.id
    || !same(frame.current.currentTargetIds, [source.id]) || frame.current.resolvingPlayerId !== source.id
    || !root || root.action !== "play" || root.player !== source.name || root.target !== target.name
    || root.resolutionId !== damage.resolutionId || !object(root.card) || !sameJudgementCard(root.card as Card, card)
    || !notice || notice.finalResult !== true || notice.actorId !== target.id || notice.resolutionId !== damage.resolutionId
    || judgements.length !== 1 || !judgement || judgement.semantics !== "PROVEN" || judgement.visibility !== "PUBLIC"
    || judgement.targetId !== target.id || judgement.finalStatus !== "satisfied" || judgement.resolutionId !== damage.resolutionId
    || object(judgement.causal)?.interactionId !== envelope.interactionId || object(judgement.causal)?.frameId !== frame.frameId
    || final?.action !== "reveal" || final.judgement !== true || !finalCard || !damage.judgementCard
    || !sameJudgementCard(finalCard, damage.judgementCard) || resolveJudgement(finalCard, judgementResolutionFor("ganglie")).status !== "satisfied"
    || facts.length !== 1 || !locations || locations.filter(l => l.zone === "DISCARD" && sameJudgementCard(l.card, card)).length !== 1
    || locations.filter(l => l.zone === "DISCARD" && sameJudgementCard(l.card, finalCard)).length !== 1) return null;
  return { source, target, pending, damage, envelope, frame, root };
}


/** A no-supply/declined Judgement has no held card or private checkpoint.
 * Bind only the exact resulting boundary of a committed W10 operation.
 */
export function readCanonicalExtraJudgementExit(snapshot: CanonicalSnapshot): boolean {
  if (!base(snapshot)) return false;
  const { room, players } = snapshot;
  const events = judgementLogRecords(room.log_json);
  const last = events?.at(-1);
  if (!last || typeof last.actorId !== "string" || typeof last.resolutionId !== "string"
    || last.presentation === false || last.privateToPlayerId || typeof last.message !== "string") return false;
  const actor = players.find(player => player.id === last.actorId && player.alive === 1);
  if (!actor) return false;
  if (actor.hero === "zhen-ji" && actor.seat === room.turn_seat && room.phase === "draw"
    && room.pending_json === null && room.causal_envelope_json === null) {
    return last.message === actor.name + " declines Godess of Luo River; normal turn processing begins."
      || last.message === actor.name + " has no card available for Godess of Luo River; normal turn processing begins.";
  }
  if (actor.hero === "xiahou-dun" && ["play", "play-struck"].includes(room.phase ?? "")
    && room.pending_json === null && room.causal_envelope_json === null) {
    return last.message === actor.name + " declines Stauchness; normal processing resumes."
      || last.message === actor.name + " has no card available for Stauchness Judgement; normal processing resumes.";
  }
  if (room.phase !== "response" || !room.pending_json) return false;
  const pending = object(parse(room.pending_json));
  const attack = object(pending?.continuation);
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const causal = object(pending?.causal);
  const frame = envelope?.frames.find(item => item.frameId === causal?.frameId);
  if (pending?.kind !== "response" || object(pending.requirement)?.kind !== "dodge" || attack?.kind !== "attack"
    || !envelope || !causal || envelope.interactionId !== causal.interactionId || envelope.activeFrameId !== causal.frameId
    || frame?.stage !== "ATTACK_RESPONSE" || frame.current.resolvingPlayerId !== pending.actorId
    || frame.current.currentTargetIds.length !== 1 || frame.current.currentTargetIds[0] !== pending.actorId
    || attack.sourceId !== frame.current.currentSourceId || attack.targetId !== pending.actorId) return false;
  if (actor.hero === "ma-chao" && actor.id === attack.sourceId && actor.seat === room.turn_seat) {
    return last.message === actor.name + " declines Cavalry; the Attack continues normally."
      || last.message === actor.name + " has no card available for Cavalry; the Attack continues normally.";
  }
  return actor.id === pending.actorId && Array.isArray(pending.disabledProviderIds)
    && pending.disabledProviderIds.includes("eight_trigrams_dodge")
    && last.message === actor.name + "'s Eight Trigrams has no Judgement card; the Dodge requirement remains.";
}

/** A successful Luoshen can offer another judgement. Its private arrival and
 * public repeat notice prove this is the same real turn-start interaction. */
export function readCanonicalLuoshenRepeat(snapshot: CanonicalSnapshot) {
  if (!base(snapshot) || snapshot.room.phase !== "response") return null;
  const pending = object(parse(snapshot.room.pending_json)) as TriggerPending | null;
  if (pending?.kind !== "trigger" || pending.event !== "turn_start" || pending.continuation?.kind !== "turn_start_event"
    || pending.resolvedEffectIds?.length || pending.continuation.resolvedEffectIds?.length
    || !pending.causal || !same(pending.causal, pending.continuation.causal)) return null;
  const actor = snapshot.players.find(p => p.id === pending.actorId && p.alive === 1 && p.hero === "zhen-ji"
    && p.seat === snapshot.room.turn_seat && p.id === pending.continuation.playerId);
  const envelope = parseCausalEnvelope(snapshot.room.causal_envelope_json);
  const frame = envelope?.frames.find(f => f.frameId === pending.causal!.frameId);
  const events = judgementLogRecords(snapshot.room.log_json);
  const last = events?.at(-1);
  const cards = actor && hand(actor.hand_json);
  if (!actor || !cards || !envelope || envelope.frames.length !== 1 || envelope.interactionId !== pending.causal.interactionId
    || envelope.activeFrameId !== pending.causal.frameId || frame?.stage !== "JUDGEMENT"
    || frame.origin.originSourceId !== actor.id || frame.origin.originEffect !== "luoshen"
    || frame.current.currentSourceId !== actor.id || frame.current.currentTargetIds.length !== 1
    || frame.current.currentTargetIds[0] !== actor.id || frame.current.resolvingPlayerId !== actor.id
    || !last || last.id !== pending.readyAfterEventId || last.message !== actor.name + " may use Godess of Luo River again.") return null;
  const arrival = events?.findLast(e => {
    const transfer = object(e.privateHandTransfer);
    return transfer?.semantics === "PRIVATE_PROVEN" && transfer.recipientId === actor.id && transfer.sourceZone === "judgement"
      && transfer.interactionId === pending.causal!.interactionId && transfer.frameId === pending.causal!.frameId
      && cards.some(card => card.id === transfer.cardId);
  });
  return arrival ? { actor, pending, envelope } : null;
}

/** Bind only the real held final card of the active Luoshen judgement.
 * The checkpoint and public/physical witnesses must agree before a purpose can resume.
 */
function readCanonicalExtraJudgementPurpose(snapshot: CanonicalSnapshot) {
  if (!base(snapshot)) return null;
  const checkpoint = readPaidCheckpoint(snapshot.room)?.checkpoint;
  if (!checkpoint || checkpoint.stage !== "judgement_final") return null;
  const { task } = checkpoint;
  const { judgement } = task;
  if (judgement.purpose !== "luoshen" || judgement.resume.kind !== "luoshen"
    || !judgement.actionRootEventId || checkpoint.rootEventId !== judgement.actionRootEventId
    || checkpoint.paidEventId !== task.finalEventId || task.decision !== "not_required"
    || task.finalDestination !== "held" || task.destinationOwnerId !== undefined
    || !readCanonicalExtraJudgementFinal(snapshot)) return null;
  const proof = witness(snapshot, judgement, task.finalCard, task.finalEventId);
  const actor = proof?.target;
  const frame = proof?.envelope.frames.find(item => item.frameId === judgement.causal?.frameId);
  if (!actor || actor.alive !== 1 || actor.hero !== "zhen-ji" || actor.seat !== snapshot.room.turn_seat
    || judgement.resume.playerId !== actor.id || !frame || frame.current.currentSourceId !== actor.id
    || frame.current.currentEffect !== "luoshen" || frame.current.currentTargetIds.length !== 1
    || frame.current.currentTargetIds[0] !== actor.id || frame.current.resolvingPlayerId !== actor.id) return null;
  return { checkpoint, task, judgement, actor };
}

/** Only Luoshen's exact paid final card may enter the protected purpose continuation. */
export function readCanonicalLuoshenPurpose(snapshot: CanonicalSnapshot) {
  const bound = readCanonicalExtraJudgementPurpose(snapshot);
  return bound && bound.judgement.purpose === "luoshen" && bound.judgement.resume.kind === "luoshen" ? bound : null;
}

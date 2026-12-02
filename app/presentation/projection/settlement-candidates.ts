import { publicH4CardFaceReference } from "../../../game/public-h4-copy.ts";
import { selectPublicAnnouncementCandidate } from "../../../game/public-announcement.ts";
import { publicCardPlayProvesEffectiveKind, type PresentationAttackHitSettlement, type PresentationDismantleSettlement, type PresentationSkillEffectAction, type PresentationSkillEffectSettlement } from "../../../game/presentation-v2.ts";
import { publicSequenceForEvent } from "./event-helpers.ts";
import { verifiedSerpentSpearAttackFrameForEvent } from "../proofs/equipment-proofs.ts";
import type { Player } from "../../components/game/player-types.ts";
import type { PublicInteractionNarration } from "../../../game/presentation-client.ts";
import type { PresentationSnapshotPublicCardEffect } from "../../../game/presentation-snapshot.ts";
import type { CardEvent, GameEvent } from "../../room-session/room-contracts.ts";

export type SettlementCandidatePlayer = Readonly<{ id: string; name: string }>;

export type SkillEffectActionCandidate = Readonly<{
  action: PresentationSkillEffectAction;
  rootEvent: Extract<GameEvent, { type: "message" }>;
  source: SettlementCandidatePlayer;
  target: SettlementCandidatePlayer;
}>;

export type SkillEffectSettlementCandidate = Readonly<{
  action: PresentationSkillEffectSettlement;
  rootEvent: Extract<GameEvent, { type: "message" }>;
  settlementEvent: Extract<GameEvent, { type: "message" }>;
  revealEvent: CardEvent;
  source: SettlementCandidatePlayer;
  target: SettlementCandidatePlayer;
  exiting: boolean;
}>;

export type DismantleSettlementCandidate = Readonly<{
  action: PresentationDismantleSettlement;
  rootEvent: CardEvent;
  settlementEvent: CardEvent;
  source: SettlementCandidatePlayer;
  target: SettlementCandidatePlayer;
  exiting: boolean;
  journeySettled: boolean;
  h4VisibleSinceMs: number | null;
}>;

export type AttackHitSettlementCandidate = Readonly<{
  action: PresentationAttackHitSettlement;
  rootEvent: Extract<GameEvent, { type: "card" | "cards" }>;
  settlementEvent: Extract<GameEvent, { type: "message" }>;
  source: SettlementCandidatePlayer;
  target: SettlementCandidatePlayer;
  serpentSpearProof: ReturnType<typeof verifiedSerpentSpearAttackFrameForEvent>;
  exiting: boolean;
}>;

function publicPlayer(players: readonly SettlementCandidatePlayer[], playerId: string): SettlementCandidatePlayer | null {
  const player = players.find((candidate) => candidate.id === playerId);
  return player?.name ? { id: player.id, name: player.name } : null;
}

export function skillEffectActionCandidate(input: Readonly<{
  action: PresentationSkillEffectAction | null;
  timeline: readonly GameEvent[];
  players: readonly SettlementCandidatePlayer[];
}>): SkillEffectActionCandidate | null {
  const action = input.action;
  if (!action || action.semantics !== "PROVEN" || action.effectId !== "zhou_yu_fanjian"
    || action.sourceId === action.targetId) return null;
  const rootEvents = input.timeline.filter((event) => event.id === action.rootEventId);
  if (rootEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  if (rootEvent.type !== "message" || rootEvent.presentation === false
    || rootEvent.publicSkillEffect?.effectId !== action.effectId
    || rootEvent.publicSkillEffect.sourceId !== action.sourceId
    || rootEvent.publicSkillEffect.targetId !== action.targetId) return null;
  const rootFact = rootEvent.publicFact;
  const rootIdentity = rootFact?.committedIdentity;
  if (action.interactionId && (rootFact?.semantics !== "PROVEN" || rootFact.visibility !== "PUBLIC"
    || rootFact.category !== "SKILL_USED" || rootFact.rootEventId !== rootEvent.id
    || rootFact.actorId !== action.sourceId || rootFact.affectedPlayerIds?.length !== 1
    || rootFact.affectedPlayerIds[0] !== action.targetId || rootFact.effect?.kind !== "targeted_skill"
    || rootFact.interactionId !== action.interactionId || rootFact.frameId !== action.rootFrameId
    || rootIdentity?.interactionId !== action.interactionId || rootIdentity.rootFrameId !== action.rootFrameId)) return null;
  const source = publicPlayer(input.players, action.sourceId);
  const target = publicPlayer(input.players, action.targetId);
  if (!source || !target) return null;
  return { action, rootEvent, source, target };
}

export function skillEffectSettlementCandidate(input: Readonly<{
  settlements: readonly PresentationSkillEffectSettlement[];
  active: Readonly<{ eventId: string; exiting: boolean }> | null;
  timeline: readonly GameEvent[];
  players: readonly SettlementCandidatePlayer[];
  publicAnnouncementTimelineEventIds: readonly string[];
  laterPublicCardPlayEventIds: readonly string[];
}>): SkillEffectSettlementCandidate | null {
  const settlement = input.settlements.find((candidate) => candidate.eventId === input.active?.eventId);
  if (!settlement || settlement.semantics !== "PROVEN" || settlement.effectId !== "zhou_yu_fanjian") return null;
  const rootEvents = input.timeline.filter((event) => event.id === settlement.rootEventId);
  const settlementEvents = input.timeline.filter((event) => event.id === settlement.eventId);
  if (rootEvents.length !== 1 || settlementEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  const settlementEvent = settlementEvents[0];
  const revealEvents = input.timeline.filter((event) => event.id === settlement.revealEventId);
  const revealEvent = revealEvents.length === 1 ? revealEvents[0] : null;
  const transition = revealEvent?.type === "card" ? revealEvent.publicZoneTransition : null;
  const rootFact = rootEvent.type === "message" ? rootEvent.publicFact : undefined;
  const rootIdentity = rootFact?.committedIdentity;
  const resultProof = settlementEvent.type === "message" ? settlementEvent.publicSkillEffectSettlement : undefined;
  if (rootEvent.type !== "message" || rootEvent.presentation === false
    || rootEvent.publicSkillEffect?.effectId !== settlement.effectId
    || rootEvent.publicSkillEffect.sourceId !== settlement.sourceId
    || rootEvent.publicSkillEffect.targetId !== settlement.targetId
    || rootFact?.semantics !== "PROVEN" || rootFact.visibility !== "PUBLIC" || rootFact.category !== "SKILL_USED"
    || rootFact.rootEventId !== settlement.rootEventId || rootFact.actorId !== settlement.sourceId
    || rootFact.affectedPlayerIds?.length !== 1 || rootFact.affectedPlayerIds[0] !== settlement.targetId
    || rootFact.effect?.kind !== "targeted_skill" || rootFact.interactionId !== settlement.interactionId
    || rootIdentity?.interactionId !== settlement.interactionId || rootIdentity.rootFrameId !== settlement.rootFrameId
    || settlementEvent.type !== "message" || settlementEvent.presentation === false
    || settlementEvent.importance !== "essential" || settlementEvent.finalResult !== true
    || resultProof?.semantics !== settlement.semantics || resultProof.effectId !== settlement.effectId
    || resultProof.rootEventId !== settlement.rootEventId || resultProof.sourceId !== settlement.sourceId
    || resultProof.targetId !== settlement.targetId || resultProof.outcome !== settlement.outcome
    || resultProof.interactionId !== settlement.interactionId || resultProof.rootFrameId !== settlement.rootFrameId
    || resultProof.guess !== settlement.guess || resultProof.revealEventId !== settlement.revealEventId
    || resultProof.physicalCardId !== settlement.physicalCardId
    || resultProof.damage?.outcome !== settlement.damage.outcome || resultProof.damage?.amount !== settlement.damage.amount
    || resultProof.damage?.eventId !== settlement.damage.eventId
    || revealEvents.length !== 1 || revealEvent?.type !== "card" || revealEvent.presentation === false
    || revealEvent.privateToPlayerId || revealEvent.action !== "reveal"
    || revealEvent.card.id !== settlement.physicalCardId
    || settlement.outcome === "SUITS_MATCHED" && revealEvent.card.suit !== settlement.guess
    || settlement.outcome === "SUITS_DIFFERED" && revealEvent.card.suit === settlement.guess
    || transition?.semantics !== "PROVEN" || transition.visibility !== "PUBLIC"
    || transition.eventId !== settlement.revealEventId || transition.physicalCardId !== settlement.physicalCardId
    || transition.rootEventId !== settlement.rootEventId
    || transition.from.zone !== "HAND" || transition.from.ownerId !== settlement.sourceId
    || transition.to.zone !== "HAND" || transition.to.ownerId !== settlement.targetId
    || input.timeline.indexOf(revealEvent) >= input.timeline.indexOf(settlementEvent)) return null;
  if (settlement.damage.outcome === "NO_DAMAGE") {
    if (settlement.outcome !== "SUITS_MATCHED" || settlement.guess !== revealEvent.card.suit
      || settlement.damage.amount !== 0 || settlement.damage.eventId) return null;
  } else {
    const damageEvent = input.timeline.find((event) => event.id === settlement.damage.eventId);
    const damageFact = damageEvent?.publicFact;
    const damageIdentity = damageFact?.committedIdentity;
    const category = settlement.damage.outcome;
    if (settlement.outcome !== "SUITS_DIFFERED" || settlement.guess === revealEvent.card.suit
      || !damageEvent || damageEvent.type !== "message" || damageEvent.presentation === false || damageEvent.privateToPlayerId
      || damageFact?.semantics !== "PROVEN" || damageFact.visibility !== "PUBLIC"
      || damageFact.category !== category || damageFact.interactionId !== settlement.interactionId
      || damageFact.frameId !== settlement.rootFrameId || damageIdentity?.interactionId !== settlement.interactionId
      || damageIdentity.rootFrameId !== settlement.rootFrameId || damageFact.actorId !== settlement.sourceId
      || damageFact.affectedPlayerIds?.length !== 1 || damageFact.affectedPlayerIds[0] !== settlement.targetId
      || damageFact.amount !== settlement.damage.amount
      || input.timeline.indexOf(damageEvent) <= input.timeline.indexOf(settlementEvent)) return null;
  }
  const source = publicPlayer(input.players, settlement.sourceId);
  const target = publicPlayer(input.players, settlement.targetId);
  if (!source || !target) return null;
  const currentSettlementEventId = selectPublicAnnouncementCandidate([
    {
      value: settlement.eventId,
      rootEventId: settlement.rootEventId,
      checkpointEventId: settlement.damage.eventId ?? settlement.eventId,
      priority: 0,
      supersedeOnNewerPublicPlay: true,
    },
  ], input.publicAnnouncementTimelineEventIds, input.laterPublicCardPlayEventIds);
  if (currentSettlementEventId !== settlement.eventId) return null;
  return { action: settlement, rootEvent, settlementEvent, revealEvent, source, target, exiting: input.active?.exiting === true };
}

export function dismantleSettlementCandidate(input: Readonly<{
  settlements: readonly PresentationDismantleSettlement[];
  active: Readonly<{
    eventId: string;
    roomCode: string;
    rootEventId: string;
    publicSequence: number;
    exiting: boolean;
    journeySettled: boolean;
    h4VisibleSinceMs: number | null;
  }> | null;
  retirementReason: string | null;
  roomCode: string;
  liveRootEventId: string | null;
  timeline: readonly GameEvent[];
  players: readonly SettlementCandidatePlayer[];
}>): DismantleSettlementCandidate | null {
  const settlement = input.settlements.find((candidate) => candidate.eventId === input.active?.eventId);
  if (!settlement || settlement.semantics !== "PROVEN" || settlement.outcome !== "DISMANTLE_RESOLVED") return null;
  if (input.retirementReason || input.active?.roomCode !== input.roomCode
    || input.active.rootEventId !== settlement.rootEventId
    || input.active.publicSequence !== publicSequenceForEvent(input.timeline, settlement.eventId)) return null;
  if (input.liveRootEventId && input.liveRootEventId !== settlement.rootEventId) return null;
  const rootEvents = input.timeline.filter((event) => event.id === settlement.rootEventId);
  const settlementEvents = input.timeline.filter((event) => event.id === settlement.eventId);
  if (rootEvents.length !== 1 || settlementEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  const settlementEvent = settlementEvents[0];
  if (rootEvent.type !== "card" || rootEvent.presentation === false || rootEvent.action !== "play"
    || rootEvent.resolutionId !== settlement.rootResolutionId
    || settlementEvent.type !== "card" || settlementEvent.presentation === false || settlementEvent.action !== "discard"
    || settlementEvent.importance !== "essential" || settlementEvent.finalResult !== true
    || settlementEvent.resolutionId !== settlement.rootResolutionId
    || settlementEvent.publicDismantleSettlement?.semantics !== settlement.semantics
    || settlementEvent.publicDismantleSettlement.rootEventId !== settlement.rootEventId
    || settlementEvent.publicDismantleSettlement.rootResolutionId !== settlement.rootResolutionId
    || settlementEvent.publicDismantleSettlement.sourceId !== settlement.sourceId
    || settlementEvent.publicDismantleSettlement.targetId !== settlement.targetId
    || settlementEvent.publicDismantleSettlement.outcome !== settlement.outcome
    || settlementEvent.publicDismantleSettlement.sourceZone !== settlement.sourceZone
    || settlementEvent.publicDismantleSettlement.affectedCardOwnerId !== settlement.affectedCardOwnerId
    || settlementEvent.publicDismantleSettlement.destinationZone !== settlement.destinationZone
    || settlementEvent.publicDismantleSettlement.destinationOwnerId !== settlement.destinationOwnerId
    || settlementEvent.publicDismantleSettlement.rootInteractionId !== settlement.rootInteractionId
    || settlementEvent.publicDismantleSettlement.rootFrameId !== settlement.rootFrameId
    || settlementEvent.publicDismantleSettlement.rootPhysicalCard?.id !== settlement.rootPhysicalCard?.id
    || settlementEvent.publicDismantleSettlement.rootPhysicalCard?.kind !== settlement.rootPhysicalCard?.kind
    || settlementEvent.publicDismantleSettlement.rootPhysicalCard?.suit !== settlement.rootPhysicalCard?.suit
    || settlementEvent.publicDismantleSettlement.rootPhysicalCard?.rank !== settlement.rootPhysicalCard?.rank
    || settlementEvent.publicDismantleSettlement.resultingCardKind !== settlement.resultingCardKind
    || settlementEvent.publicDismantleSettlement.affectedCardFace?.id !== settlement.affectedCardFace?.id
    || settlementEvent.publicDismantleSettlement.affectedCardFace?.kind !== settlement.affectedCardFace?.kind
    || settlementEvent.publicDismantleSettlement.affectedCardFace?.suit !== settlement.affectedCardFace?.suit
    || settlementEvent.publicDismantleSettlement.affectedCardFace?.rank !== settlement.affectedCardFace?.rank
    || settlementEvent.card.id !== settlement.affectedCardFace?.id
    || settlementEvent.card.kind !== settlement.affectedCardFace?.kind
    || settlementEvent.card.suit !== settlement.affectedCardFace?.suit
    || settlementEvent.card.rank !== settlement.affectedCardFace?.rank) return null;
  const rootPhysicalCard = settlement.rootPhysicalCard ?? rootEvent.card;
  if (!rootPhysicalCard || !publicCardPlayProvesEffectiveKind(rootEvent, rootPhysicalCard, "Dismantle", settlement.sourceId, settlement.targetId)) return null;
  const source = publicPlayer(input.players, settlement.sourceId);
  const target = publicPlayer(input.players, settlement.targetId);
  if (!source || !target || source.id === target.id) return null;
  return {
    action: settlement, rootEvent, settlementEvent, source, target,
    exiting: input.active?.exiting === true,
    journeySettled: input.active?.journeySettled === true,
    h4VisibleSinceMs: input.active?.h4VisibleSinceMs ?? null,
  };
}

export function attackHitSettlementCandidate(input: Readonly<{
  settlements: readonly PresentationAttackHitSettlement[];
  active: Readonly<{ eventId: string; exiting: boolean }> | null;
  supersessionReason: string | null;
  timeline: readonly GameEvent[];
  players: readonly Player[];
  publicCardEffects: readonly PresentationSnapshotPublicCardEffect[];
}>): AttackHitSettlementCandidate | null {
  if (input.supersessionReason) return null;
  const settlement = input.settlements.find((candidate) => candidate.eventId === input.active?.eventId);
  if (!settlement || settlement.semantics !== "PROVEN" || settlement.outcome !== "ATTACK_DAMAGE_APPLIED") return null;
  const rootEvents = input.timeline.filter((event) => event.id === settlement.rootEventId);
  const settlementEvents = input.timeline.filter((event) => event.id === settlement.eventId);
  if (rootEvents.length !== 1 || settlementEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  const settlementEvent = settlementEvents[0];
  const serpentSpearProof = rootEvent.type === "cards"
    ? verifiedSerpentSpearAttackFrameForEvent(input.timeline, input.publicCardEffects, input.players, rootEvent.id)
    : null;
  const physicalAttackRoot = rootEvent.type === "card" && rootEvent.card.kind === "Attack" && rootEvent.playedAs === undefined;
  const serpentAttackRoot = Boolean(serpentSpearProof?.target
    && serpentSpearProof.owner.id === settlement.sourceId && serpentSpearProof.target.id === settlement.targetId);
  if ((rootEvent.type !== "card" && rootEvent.type !== "cards") || rootEvent.presentation === false || rootEvent.privateToPlayerId
    || rootEvent.action !== "play" || !(physicalAttackRoot || serpentAttackRoot)
    || rootEvent.resolutionId !== settlement.rootResolutionId
    || settlementEvent.type !== "message" || settlementEvent.presentation === false
    || settlementEvent.importance !== "essential" || settlementEvent.finalResult !== true
    || settlementEvent.resolutionId !== settlement.rootResolutionId
    || settlementEvent.publicAttackHitSettlement?.semantics !== settlement.semantics
    || settlementEvent.publicAttackHitSettlement.rootEventId !== settlement.rootEventId
    || settlementEvent.publicAttackHitSettlement.rootResolutionId !== settlement.rootResolutionId
    || settlementEvent.publicAttackHitSettlement.sourceId !== settlement.sourceId
    || settlementEvent.publicAttackHitSettlement.targetId !== settlement.targetId
    || settlementEvent.publicAttackHitSettlement.outcome !== settlement.outcome) return null;
  const source = publicPlayer(input.players, settlement.sourceId);
  const target = publicPlayer(input.players, settlement.targetId);
  if (!source || !target || source.id === target.id) return null;
  return {
    action: settlement, rootEvent, settlementEvent, source, target,
    serpentSpearProof: serpentAttackRoot ? serpentSpearProof : null,
    exiting: input.active?.exiting === true,
  };
}

export function fanjianSettlementNarration(
  candidate: SkillEffectSettlementCandidate | null,
  timeline: readonly GameEvent[],
): PublicInteractionNarration | null {
  if (!candidate) return null;
  const settlement = candidate.action;
  const card = candidate.revealEvent.card;
  const firstLine = `${candidate.target.name} guessed ${settlement.guess}; revealed ${publicH4CardFaceReference(card, "a card")}.`;
  const effectLine = settlement.outcome === "SUITS_MATCHED"
    ? "Suits match; no damage."
    : settlement.damage.outcome === "DAMAGE_PREVENTED"
      ? `Suits differ; ${candidate.target.name}'s damage was prevented.`
      : `Suits differ; ${candidate.target.name} takes ${settlement.damage.amount} damage.`;
  return {
    eventId: settlement.eventId,
    publicSequence: publicSequenceForEvent(timeline, settlement.eventId),
    rootEventId: settlement.rootEventId,
    interactionId: settlement.interactionId,
    rootFrameId: settlement.rootFrameId,
    actorId: settlement.targetId,
    headline: firstLine,
    compactHeadline: firstLine,
    accessibleLabel: `${firstLine} ${effectLine}`,
    supportingMessage: effectLine,
    compactSupportingMessage: effectLine,
    latestCommittedEventId: settlement.damage.eventId ?? settlement.eventId,
    phase: "FINAL",
  };
}

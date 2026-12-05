import { cardDefinition } from "../../../game/cards";
import { heroGender } from "../../../game/heroes";
import { attackDodgeResponseEventMatchesProof } from "../../../game/presentation-v2";
import { isEntourageDodgeFor } from "../../../game/entourage-presentation";
import { createPublicCardEffectFrameView, type PublicCardEffectFrameView } from "../../public-card-display";
import { eventCards } from "../projection/event-helpers";
import type { Card } from "../../../game/model";
import type { Player } from "../../components/game/player-types";
import type { PresentationSnapshotDiaoChanSkillNotice, PresentationSnapshotPublicCardEffect } from "../../../game/presentation-snapshot";
import type { PresentationAttackDodgeResponse } from "../../../game/presentation-v2";
import type { CardEvent, CardGroupEvent, GameEvent } from "../../room-session/room-contracts";

export function diaoChanNoticeMatchesEvent(value: unknown, proof: PresentationSnapshotDiaoChanSkillNotice) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = { ...(value as Record<string, unknown>) };
  // The activation can remain a truthful standalone notice when its optional
  // cost relation fails validation. Ignore only that unproven relation field;
  // all actor, participant and first-actor facts must still match exactly.
  if (proof.effectId === "diao_chan_lust" && proof.notice === "ACTIVATION"
    && proof.costEventId === undefined && typeof actual.costEventId === "string") delete actual.costEventId;
  const expected = Object.fromEntries(Object.entries(proof).filter(([key]) => key !== "eventId"
    && !(key === "rootEventId" && proof.notice === "ACTIVATION" && proof.rootEventId === proof.eventId)));
  return Object.keys(actual).length === Object.keys(expected).length
    && Object.entries(expected).every(([key, fieldValue]) => actual[key] === fieldValue);
}

export type LustActivationNotice = Extract<PresentationSnapshotDiaoChanSkillNotice, {
  effectId: "diao_chan_lust";
  notice: "ACTIVATION";
}>;

export type VerifiedLustCostFrameProof = {
  activation: LustActivationNotice & { costEventId: string };
  activationEvent: Extract<GameEvent, { type: "message" }>;
  costEvent: CardEvent | CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  costCard: Card;
  owner: Player;
  firstParticipant: Player;
  secondParticipant: Player;
  firstActor: Player;
};

export type VerifiedProdigalHealerCostFrameProof = {
  costEvent: CardEvent | CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  costCard: Card;
  owner: Player;
  target: Player;
};

export function verifiedProdigalHealerCostFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedProdigalHealerCostFrameProof | null {
  const costMatches = timeline.filter((event) => event.id === eventId);
  const costEvent = costMatches.length === 1 && (costMatches[0].type === "card" || costMatches[0].type === "cards")
    ? costMatches[0] : null;
  if (!costEvent || costEvent.presentation === false || costEvent.privateToPlayerId
    || costEvent.action !== "discard" || !costEvent.resolutionId) return null;

  const matchingEffects = effects.filter((effect) => effect.eventId === costEvent.id
    && effect.effectId === "hua_tuo_prodigal_healer" && effect.effectClass === "COST");
  const matchingRawEffects = (costEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "hua_tuo_prodigal_healer" && effect.effectClass === "COST");
  if (matchingEffects.length !== 1 || matchingRawEffects.length !== 1) return null;
  const effect = matchingEffects[0];
  const rawEffect = matchingRawEffects[0];
  const costCards = costEvent.type === "card" ? [costEvent.card] : costEvent.cards;
  const [costCard] = costCards;
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const targetId = effect.targetId;
  if (costCards.length !== 1 || !costCard || !material || !rawMaterial || !projectedCard
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || !targetId || targetId !== rawEffect.targetId
    || effect.outcome !== "RECOVERY_APPLIED" || rawEffect.outcome !== "RECOVERY_APPLIED"
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || material.cardId !== costCard.id || rawMaterial.cardId !== costCard.id || projectedCard.id !== costCard.id
    || material.ownerId !== effect.activationOwnerId || rawMaterial.ownerId !== effect.activationOwnerId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD"
    || projectedCard.kind !== costCard.kind || projectedCard.suit !== costCard.suit || projectedCard.rank !== costCard.rank) return null;
  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "hua-tuo");
  const target = players.find((player) => player.id === targetId);
  if (!owner?.name || !target?.name) return null;
  return { costEvent, effect, costCard, owner, target };
}

export type VerifiedDivineWisdomCostFrameProof = {
  costEvent: CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  costCards: readonly Card[];
  owner: Player;
};

export function verifiedDivineWisdomCostFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedDivineWisdomCostFrameProof | null {
  const costMatches = timeline.filter((event) => event.id === eventId);
  const costEvent = costMatches.length === 1 && costMatches[0].type === "cards" ? costMatches[0] : null;
  if (!costEvent || costEvent.presentation === false || costEvent.privateToPlayerId
    || costEvent.action !== "discard" || !costEvent.resolutionId || costEvent.cards.length === 0) return null;

  const matchingEffects = effects.filter((effect) => effect.eventId === costEvent.id
    && effect.effectId === "lady_gan_divine_wisdom" && effect.effectClass === "COST");
  const matchingRawEffects = (costEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "lady_gan_divine_wisdom" && effect.effectClass === "COST");
  if (matchingEffects.length !== 1 || matchingRawEffects.length !== 1) return null;
  const effect = matchingEffects[0];
  const rawEffect = matchingRawEffects[0];
  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "lady-gan");
  if (!owner?.name || !costEvent.cards.every((card) => card.id)
    || new Set(costEvent.cards.map((card) => card.id)).size !== costEvent.cards.length
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || effect.outcome !== rawEffect.outcome
    || (effect.outcome !== "RECOVERY_APPLIED" && effect.outcome !== "NO_RECOVERY")
    || effect.cards.length !== costEvent.cards.length
    || effect.materials.length !== costEvent.cards.length
    || rawEffect.materials.length !== costEvent.cards.length) return null;

  for (const [index, costCard] of costEvent.cards.entries()) {
    const material = effect.materials[index];
    const rawMaterial = rawEffect.materials[index];
    const projectedCard = effect.cards[index];
    if (!material || !rawMaterial || !projectedCard
      || material.cardId !== costCard.id || rawMaterial.cardId !== costCard.id || projectedCard.id !== costCard.id
      || material.ownerId !== owner.id || rawMaterial.ownerId !== owner.id
      || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
      || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD"
      || projectedCard.kind !== costCard.kind || projectedCard.suit !== costCard.suit || projectedCard.rank !== costCard.rank) return null;
  }
  return { costEvent, effect, costCards: costEvent.cards, owner };
}

export type VerifiedDauntlessCostFrameProof = {
  costEvent: CardEvent | CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  costCard: Card;
  owner: Player;
  target: Player;
};

export function verifiedDauntlessCostFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedDauntlessCostFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const costEvent = eventMatches.length === 1
    && (eventMatches[0].type === "card" || eventMatches[0].type === "cards") ? eventMatches[0] : null;
  if (!costEvent || costEvent.presentation === false || costEvent.privateToPlayerId
    || costEvent.action !== "discard" || !costEvent.resolutionId) return null;

  const matchingEffects = effects.filter((effect) => effect.eventId === costEvent.id
    && effect.effectId === "yue_jin_dauntless" && effect.effectClass === "COST");
  const matchingRawEffects = (costEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "yue_jin_dauntless" && effect.effectClass === "COST");
  if (matchingEffects.length !== 1 || matchingRawEffects.length !== 1) return null;
  const effect = matchingEffects[0];
  const rawEffect = matchingRawEffects[0];
  const costCards = costEvent.type === "card" ? [costEvent.card] : costEvent.cards;
  const [costCard] = costCards;
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const targetId = effect.targetId;
  if (costCards.length !== 1 || !costCard || cardDefinition(costCard.kind).category !== "basic"
    || !material || !rawMaterial || !projectedCard
    || effect.semantics !== "PROVEN"
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || !targetId || targetId !== rawEffect.targetId
    || effect.outcome !== "ACTIVATION_COST" || rawEffect.outcome !== "ACTIVATION_COST"
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || material.cardId !== costCard.id || rawMaterial.cardId !== costCard.id || projectedCard.id !== costCard.id
    || material.ownerId !== effect.activationOwnerId || rawMaterial.ownerId !== effect.activationOwnerId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD"
    || projectedCard.kind !== costCard.kind || projectedCard.suit !== costCard.suit || projectedCard.rank !== costCard.rank) return null;
  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "yue-jin");
  const target = players.find((player) => player.id === targetId);
  if (!owner?.name || !target?.name || owner.id === target.id) return null;
  return { costEvent, effect, costCard, owner, target };
}

export type VerifiedDauntlessEquipmentEffectFrameProof = {
  effectEvent: CardEvent | CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  equipmentCard: Card;
  activationOwner: Player;
  materialOwner: Player;
};

export function verifiedDauntlessEquipmentEffectFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedDauntlessEquipmentEffectFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const effectEvent = eventMatches.length === 1
    && (eventMatches[0].type === "card" || eventMatches[0].type === "cards") ? eventMatches[0] : null;
  if (!effectEvent || effectEvent.presentation === false || effectEvent.privateToPlayerId
    || effectEvent.action !== "discard" || !effectEvent.resolutionId) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === effectEvent.id
    && effect.effectId === "yue_jin_dauntless" && effect.effectClass === "EFFECT");
  const rawMatches = (effectEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "yue_jin_dauntless" && effect.effectClass === "EFFECT");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const cards = eventCards(effectEvent);
  const [equipmentCard] = cards;
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const targetId = effect.targetId;
  if (cards.length !== 1 || !equipmentCard || cardDefinition(equipmentCard.kind).category !== "equipment"
    || !material || !rawMaterial || !projectedCard
    || effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.eventId !== effectEvent.id || rawEffect.eventId !== effectEvent.id
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.rootEventId !== undefined || rawEffect.rootEventId !== undefined
    || effect.rootResolutionId !== undefined || rawEffect.rootResolutionId !== undefined
    || effect.interactionId !== undefined || rawEffect.interactionId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || !targetId || targetId !== rawEffect.targetId
    || effect.outcome !== "DAMAGE_PREVENTED" || rawEffect.outcome !== "DAMAGE_PREVENTED"
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || material.cardId !== equipmentCard.id || rawMaterial.cardId !== equipmentCard.id || projectedCard.id !== equipmentCard.id
    || material.ownerId !== targetId || rawMaterial.ownerId !== targetId
    || material.fromZone !== "EQUIPMENT" || rawMaterial.fromZone !== "EQUIPMENT"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD"
    || projectedCard.kind !== equipmentCard.kind || projectedCard.suit !== equipmentCard.suit
    || projectedCard.rank !== equipmentCard.rank) return null;

  const activationOwner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "yue-jin");
  const materialOwner = players.find((player) => player.id === targetId);
  if (!activationOwner?.name || !materialOwner?.name || activationOwner.id === materialOwner.id
    || effectEvent.player !== materialOwner.name || effectEvent.target !== materialOwner.name) return null;
  return { effectEvent, effect, equipmentCard, activationOwner, materialOwner };
}

export type VerifiedBetrothmentCostFrameProof = {
  costEvent: CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  costCards: readonly Card[];
  owner: Player;
  target: Player;
  recoveryCopy: string;
};

export function verifiedBetrothmentCostFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedBetrothmentCostFrameProof | null {
  const costMatches = timeline.filter((event) => event.id === eventId);
  const costEvent = costMatches.length === 1 && costMatches[0].type === "cards" ? costMatches[0] : null;
  if (!costEvent || costEvent.presentation === false || costEvent.privateToPlayerId
    || costEvent.action !== "discard" || !costEvent.resolutionId || costEvent.cards.length !== 2) return null;

  const matchingEffects = effects.filter((effect) => effect.eventId === costEvent.id
    && effect.effectId === "sun_shangxiang_betrothment" && effect.effectClass === "COST");
  const matchingRawEffects = (costEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "sun_shangxiang_betrothment" && effect.effectClass === "COST");
  if (matchingEffects.length !== 1 || matchingRawEffects.length !== 1) return null;
  const effect = matchingEffects[0];
  const rawEffect = matchingRawEffects[0];
  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "sun-shangxiang");
  const targetId = effect.targetId;
  const target = targetId ? players.find((player) => player.id === targetId) : null;
  if (!owner?.name || !target?.name || owner.id === target.id || heroGender(target.hero) !== "male"
    || effect.semantics !== "PROVEN"
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || !targetId || targetId !== rawEffect.targetId
    || effect.cards.length !== 2 || effect.materials.length !== 2 || rawEffect.materials.length !== 2
    || !["SOURCE_AND_TARGET_RECOVERED", "TARGET_RECOVERED"].includes(effect.outcome ?? "")
    || effect.outcome !== rawEffect.outcome) return null;

  for (const [index, costCard] of costEvent.cards.entries()) {
    const material = effect.materials[index];
    const rawMaterial = rawEffect.materials[index];
    const projectedCard = effect.cards[index];
    if (!costCard?.id || !material || !rawMaterial || !projectedCard
      || material.cardId !== costCard.id || rawMaterial.cardId !== costCard.id || projectedCard.id !== costCard.id
      || material.ownerId !== owner.id || rawMaterial.ownerId !== owner.id
      || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
      || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD"
      || projectedCard.kind !== costCard.kind || projectedCard.suit !== costCard.suit || projectedCard.rank !== costCard.rank) return null;
  }

  const recoveryCopy = effect.outcome === "SOURCE_AND_TARGET_RECOVERED"
    ? `${owner.name} and ${target.name} each recovered 1 HP through Betrothment.`
    : `${target.name} recovered 1 HP through ${owner.name}'s Betrothment.`;
  return { costEvent, effect, costCards: costEvent.cards, owner, target, recoveryCopy };
}

export type VerifiedEquilibriumCostFrameProof = {
  costEvent: CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  costCards: readonly Card[];
  owner: Player;
};

export function verifiedEquilibriumCostFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedEquilibriumCostFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const costEvent = eventMatches.length === 1 && eventMatches[0].type === "cards" ? eventMatches[0] : null;
  if (!costEvent || costEvent.presentation === false || costEvent.privateToPlayerId
    || costEvent.action !== "discard" || !costEvent.resolutionId || costEvent.cards.length === 0
    || costEvent.cards.some((card) => !card.id)
    || new Set(costEvent.cards.map((card) => card.id)).size !== costEvent.cards.length) return null;

  const matchingEffects = effects.filter((effect) => effect.eventId === costEvent.id
    && effect.effectId === "sun_quan_zhiheng" && effect.effectClass === "COST");
  const matchingRawEffects = (costEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "sun_quan_zhiheng" && effect.effectClass === "COST");
  if (matchingEffects.length !== 1 || matchingRawEffects.length !== 1) return null;
  const effect = matchingEffects[0];
  const rawEffect = matchingRawEffects[0];
  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "sun-quan");
  if (!owner?.name || effect.semantics !== "PROVEN"
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || effect.targetId || rawEffect.targetId || effect.targetIds?.length || rawEffect.targetIds?.length
    || effect.outcome !== "DRAW_COUNT_MATCHES_DISCARDED" || rawEffect.outcome !== effect.outcome
    || effect.cards.length !== costEvent.cards.length
    || effect.materials.length !== costEvent.cards.length
    || rawEffect.materials.length !== costEvent.cards.length) return null;

  for (const [index, costCard] of costEvent.cards.entries()) {
    const projectedCard = effect.cards[index];
    const material = effect.materials[index];
    const rawMaterial = rawEffect.materials[index];
    if (!projectedCard || !material || !rawMaterial
      || projectedCard.id !== costCard.id || projectedCard.kind !== costCard.kind
      || projectedCard.suit !== costCard.suit || projectedCard.rank !== costCard.rank
      || material.cardId !== costCard.id || rawMaterial.cardId !== costCard.id
      || material.ownerId !== owner.id || rawMaterial.ownerId !== owner.id
      || (material.fromZone !== "HAND" && material.fromZone !== "EQUIPMENT")
      || rawMaterial.fromZone !== material.fromZone
      || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD") return null;
  }

  return { costEvent, effect, costCards: costEvent.cards, owner };
}

export type VerifiedFirstAidConversionFrameProof = {
  conversionEvent: CardEvent;
  effect: PresentationSnapshotPublicCardEffect;
  sourceCard: Card;
  owner: Player;
  target: Player;
};

export type AttackConversionFrameSpec = {
  effectId: "guan_yu_red_card_attack" | "zhao_yun_dodge_as_attack";
  hero: "guan-yu" | "zhao-yun";
  skillName: "God of War" | "Braveheart";
  title: "GOD OF WAR · AS ATTACK" | "BRAVEHEART · DODGE AS ATTACK";
  titleParts: { skillName: "GOD OF WAR" | "BRAVEHEART"; effectLabel: "AS ATTACK" | "DODGE AS ATTACK" };
  sourceKind: "RED_NON_ATTACK" | "DODGE";
};

export type VerifiedAttackConversionFrameProof = {
  conversionEvent: CardEvent;
  effect: PresentationSnapshotPublicCardEffect;
  sourceCard: Card;
  owner: Player;
  target: Player;
  spec: AttackConversionFrameSpec;
};

export type VerifiedBraveheartDodgeResponseFrameProof = {
  responseEvent: CardEvent;
  effect: PresentationSnapshotPublicCardEffect;
  sourceCard: Card;
  owner: Player;
  target: Player;
  attackSource: Player;
};

export type VerifiedEmpressDowagerDodgeResponseFrameProof = VerifiedBraveheartDodgeResponseFrameProof;

export type VerifiedAmbushmentConversionFrameProof = {
  conversionEvent: CardEvent;
  effect: PresentationSnapshotPublicCardEffect;
  sourceCard: Card;
  owner: Player;
  target: Player;
};

export type VerifiedCaptivatingConversionFrameProof = VerifiedAmbushmentConversionFrameProof;

export function verifiedBraveheartDodgeResponseFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  responseProofs: readonly PresentationAttackDodgeResponse[],
  players: readonly Player[],
  rootEventId: string,
  responseEventId: string,
  expectedCardId: string,
): VerifiedBraveheartDodgeResponseFrameProof | null {
  const proofMatches = responseProofs.filter((proof) => proof.rootEventId === rootEventId
    && proof.responseEventId === responseEventId
    && proof.responsePhysicalCardKind === "Attack" && proof.responsePlayedAs === "dodge"
    && proof.responseCardKind === "Dodge" && (proof.responseActorId === proof.targetId || isEntourageDodgeFor(proof)));
  if (proofMatches.length !== 1) return null;
  const proof = proofMatches[0];
  const rootMatches = timeline.filter((event) => event.id === proof.rootEventId);
  const responseMatches = timeline.filter((event) => event.id === proof.responseEventId);
  const rootEvent = rootMatches.length === 1 && rootMatches[0].type === "card" ? rootMatches[0] : null;
  const responseEvent = responseMatches.length === 1 && responseMatches[0].type === "card" ? responseMatches[0] : null;
  const rootIsAttack = rootEvent && (rootEvent.playedAs === undefined
    ? rootEvent.card.kind === "Attack"
    : rootEvent.playedAs === "attack" && rootEvent.card.kind !== "Attack");
  if (!rootEvent || !responseEvent || rootEvent.action !== "play" || rootEvent.presentation === false
    || rootEvent.privateToPlayerId || rootEvent.resolutionId !== proof.rootResolutionId || !rootIsAttack
    || responseEvent.action !== "play" || responseEvent.presentation === false || responseEvent.privateToPlayerId
    || responseEvent.playedAs !== "dodge" || responseEvent.card.kind !== "Attack"
    || responseEvent.card.id !== expectedCardId || responseEvent.resolutionId !== proof.responseResolutionId
    || !attackDodgeResponseEventMatchesProof(proof, responseEvent)) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === responseEvent.id && effect.effectId === "zhao_yun_attack_as_dodge");
  const rawMatches = (responseEvent.publicCardEffects ?? []).filter((effect) => effect.effectId === "zhao_yun_attack_as_dodge");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const sourceCard = responseEvent.card;
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.effectClass !== "CONVERSION" || rawEffect.effectClass !== "CONVERSION"
    || effect.activationOwnerId !== proof.responseActorId || effect.activationOwnerId !== rawEffect.activationOwnerId
    || effect.rootEventId !== proof.rootEventId || rawEffect.rootEventId !== proof.rootEventId
    || effect.rootResolutionId !== proof.rootResolutionId || rawEffect.rootResolutionId !== proof.rootResolutionId
    || effect.targetId !== proof.targetId || rawEffect.targetId !== proof.targetId
    || effect.resultingCardKind !== "Dodge" || rawEffect.resultingCardKind !== "Dodge"
    || effect.outcome !== "AS_DODGE" || rawEffect.outcome !== "AS_DODGE"
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard
    || sourceCard.id !== projectedCard.id || sourceCard.id !== material.cardId || sourceCard.id !== rawMaterial.cardId
    || sourceCard.kind !== projectedCard.kind
    || sourceCard.suit !== projectedCard.suit || sourceCard.rank !== projectedCard.rank
    || material.ownerId !== proof.responseActorId || rawMaterial.ownerId !== proof.responseActorId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD") return null;

  const owner = players.find((player) => player.id === proof.responseActorId && player.hero === "zhao-yun");
  const target = players.find((player) => player.id === proof.targetId);
  const attackSource = players.find((player) => player.id === proof.rootSourceId);
  if (!owner?.name || !target?.name || !attackSource?.name || (owner.id !== target.id && !isEntourageDodgeFor(proof))
    || attackSource.id === target.id || responseEvent.player !== owner.name || responseEvent.target !== attackSource.name
    || rootEvent.player !== attackSource.name) return null;
  return { responseEvent, effect, sourceCard, owner, target, attackSource };
}

export function verifiedEmpressDowagerDodgeResponseFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  responseProofs: readonly PresentationAttackDodgeResponse[],
  players: readonly Player[],
  rootEventId: string,
  responseEventId: string,
  expectedCardId: string,
): VerifiedEmpressDowagerDodgeResponseFrameProof | null {
  const proofMatches = responseProofs.filter((proof) => proof.rootEventId === rootEventId
    && proof.responseEventId === responseEventId
    && proof.responseConversionEffectId === "zhen_ji_black_card_dodge"
    && proof.responseCardKind === "Dodge" && (proof.responseActorId === proof.targetId || isEntourageDodgeFor(proof)));
  if (proofMatches.length !== 1) return null;
  const proof = proofMatches[0];
  const rootMatches = timeline.filter((event) => event.id === proof.rootEventId);
  const responseMatches = timeline.filter((event) => event.id === proof.responseEventId);
  const rootEvent = rootMatches.length === 1 && rootMatches[0].type === "card" ? rootMatches[0] : null;
  const responseEvent = responseMatches.length === 1 && responseMatches[0].type === "card" ? responseMatches[0] : null;
  const rootIsAttack = rootEvent && (rootEvent.playedAs === undefined
    ? rootEvent.card.kind === "Attack"
    : rootEvent.playedAs === "attack" && rootEvent.card.kind !== "Attack");
  if (!rootEvent || !responseEvent || rootEvent.action !== "play" || rootEvent.presentation === false
    || rootEvent.privateToPlayerId || rootEvent.resolutionId !== proof.rootResolutionId || !rootIsAttack
    || responseEvent.action !== "play" || responseEvent.presentation === false || responseEvent.privateToPlayerId
    || responseEvent.card.kind !== proof.responsePhysicalCardKind
    || (responseEvent.card.suit !== "♠" && responseEvent.card.suit !== "♣")
    || responseEvent.card.id !== expectedCardId || responseEvent.resolutionId !== proof.responseResolutionId
    || !attackDodgeResponseEventMatchesProof(proof, responseEvent)) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === responseEvent.id && effect.effectId === "zhen_ji_black_card_dodge");
  const rawMatches = (responseEvent.publicCardEffects ?? []).filter((effect) => effect.effectId === "zhen_ji_black_card_dodge");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const sourceCard = responseEvent.card;
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.effectClass !== "CONVERSION" || rawEffect.effectClass !== "CONVERSION"
    || effect.activationOwnerId !== proof.responseActorId || effect.activationOwnerId !== rawEffect.activationOwnerId
    || effect.rootEventId !== proof.rootEventId || rawEffect.rootEventId !== proof.rootEventId
    || effect.rootResolutionId !== proof.rootResolutionId || rawEffect.rootResolutionId !== proof.rootResolutionId
    || effect.targetId !== proof.targetId || rawEffect.targetId !== proof.targetId
    || effect.resultingCardKind !== "Dodge" || rawEffect.resultingCardKind !== "Dodge"
    || effect.outcome !== "AS_DODGE" || rawEffect.outcome !== "AS_DODGE"
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard
    || sourceCard.id !== projectedCard.id || sourceCard.id !== material.cardId || sourceCard.id !== rawMaterial.cardId
    || sourceCard.kind !== projectedCard.kind || sourceCard.suit !== projectedCard.suit || sourceCard.rank !== projectedCard.rank
    || material.ownerId !== proof.responseActorId || rawMaterial.ownerId !== proof.responseActorId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD") return null;

  const owner = players.find((player) => player.id === proof.responseActorId && player.hero === "zhen-ji");
  const target = players.find((player) => player.id === proof.targetId);
  const attackSource = players.find((player) => player.id === proof.rootSourceId);
  if (!owner?.name || !target?.name || !attackSource?.name || (owner.id !== target.id && !isEntourageDodgeFor(proof))
    || attackSource.id === target.id || responseEvent.player !== owner.name || responseEvent.target !== attackSource.name
    || rootEvent.player !== attackSource.name) return null;
  return { responseEvent, effect, sourceCard, owner, target, attackSource };
}

export function verifiedAttackConversionFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
  spec: AttackConversionFrameSpec,
): VerifiedAttackConversionFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const conversionEvent = eventMatches.length === 1 && eventMatches[0].type === "card" ? eventMatches[0] : null;
  if (!conversionEvent || conversionEvent.action !== "play" || conversionEvent.presentation === false
    || conversionEvent.privateToPlayerId || conversionEvent.playedAs !== "attack") return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === conversionEvent.id && effect.effectId === spec.effectId);
  const rawMatches = (conversionEvent.publicCardEffects ?? []).filter((effect) => effect.effectId === spec.effectId);
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const sourceCard = conversionEvent.card;
  const targetNames = conversionEvent.target.split(",").map((name) => name.trim()).filter(Boolean);
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.effectClass !== "CONVERSION" || rawEffect.effectClass !== "CONVERSION"
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.rootEventId !== undefined || rawEffect.rootEventId !== undefined
    || effect.rootResolutionId !== undefined || rawEffect.rootResolutionId !== undefined
    || effect.interactionId !== undefined || rawEffect.interactionId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || effect.targetId !== rawEffect.targetId || !effect.targetId
    || effect.resultingCardKind !== "Attack" || rawEffect.resultingCardKind !== "Attack"
    || effect.outcome !== "AS_ATTACK" || rawEffect.outcome !== "AS_ATTACK"
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard
    || spec.sourceKind === "RED_NON_ATTACK" && (sourceCard.kind === "Attack" || sourceCard.suit !== "♥" && sourceCard.suit !== "♦")
    || spec.sourceKind === "DODGE" && sourceCard.kind !== "Dodge"
    || sourceCard.id !== projectedCard.id || sourceCard.id !== material.cardId || sourceCard.id !== rawMaterial.cardId
    || sourceCard.kind !== projectedCard.kind || sourceCard.suit !== projectedCard.suit || sourceCard.rank !== projectedCard.rank
    || material.ownerId !== effect.activationOwnerId || rawMaterial.ownerId !== effect.activationOwnerId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD") return null;

  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === spec.hero);
  const target = players.find((player) => player.id === effect.targetId);
  if (!owner?.name || !target?.name || owner.id === target.id
    || conversionEvent.player !== owner.name || targetNames[0] !== target.name) return null;
  return { conversionEvent, effect, sourceCard, owner, target, spec };
}

export function verifiedAmbushmentConversionFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
  expectedCardId: string,
): VerifiedAmbushmentConversionFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const conversionEvent = eventMatches.length === 1 && eventMatches[0].type === "card" ? eventMatches[0] : null;
  if (!conversionEvent || conversionEvent.action !== "play" || conversionEvent.presentation === false
    || conversionEvent.playedAs !== undefined
    || conversionEvent.privateToPlayerId || conversionEvent.card.id !== expectedCardId
    || conversionEvent.card.suit !== "♣" && conversionEvent.card.suit !== "♠") return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === conversionEvent.id && effect.effectId === "gan_ning_qixi");
  const rawMatches = (conversionEvent.publicCardEffects ?? []).filter((effect) => effect.effectId === "gan_ning_qixi");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const sourceCard = conversionEvent.card;
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.effectClass !== "CONVERSION" || rawEffect.effectClass !== "CONVERSION"
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || effect.targetId !== rawEffect.targetId || !effect.targetId
    || effect.resultingCardKind !== "Dismantle" || rawEffect.resultingCardKind !== "Dismantle"
    || effect.outcome !== "AS_DISMANTLE" || rawEffect.outcome !== "AS_DISMANTLE"
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard
    || sourceCard.id !== projectedCard.id || sourceCard.id !== material.cardId || sourceCard.id !== rawMaterial.cardId
    || sourceCard.kind !== projectedCard.kind || sourceCard.suit !== projectedCard.suit || sourceCard.rank !== projectedCard.rank
    || material.ownerId !== effect.activationOwnerId || rawMaterial.ownerId !== effect.activationOwnerId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD") return null;

  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "gan-ning");
  const target = players.find((player) => player.id === effect.targetId);
  if (!owner?.name || !target?.name || owner.id === target.id
    || conversionEvent.player !== owner.name || conversionEvent.target !== target.name) return null;
  return { conversionEvent, effect, sourceCard, owner, target };
}

export function verifiedCaptivatingConversionFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
  expectedCardId: string,
): VerifiedCaptivatingConversionFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const conversionEvent = eventMatches.length === 1 && eventMatches[0].type === "card" ? eventMatches[0] : null;
  if (!conversionEvent || conversionEvent.action !== "play" || conversionEvent.presentation === false
    || conversionEvent.playedAs !== undefined || conversionEvent.privateToPlayerId
    || conversionEvent.card.id !== expectedCardId || conversionEvent.card.suit !== "♦"
    || !conversionEvent.resolutionId) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === conversionEvent.id && effect.effectId === "daqiao_captivating");
  const rawMatches = (conversionEvent.publicCardEffects ?? []).filter((effect) => effect.effectId === "daqiao_captivating");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const sourceCard = conversionEvent.card;
  const validDestination = material?.toZone === "PUBLIC_PLAY" || material?.toZone === "JUDGEMENT" || material?.toZone === "DISCARD";
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.eventId !== conversionEvent.id || rawEffect.eventId !== conversionEvent.id
    || effect.effectClass !== "CONVERSION" || rawEffect.effectClass !== "CONVERSION"
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || effect.targetId !== rawEffect.targetId || !effect.targetId
    || effect.resultingCardKind !== "Overindulgence" || rawEffect.resultingCardKind !== "Overindulgence"
    || effect.outcome !== "AS_OVERINDULGENCE" || rawEffect.outcome !== "AS_OVERINDULGENCE"
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.rootEventId !== undefined || rawEffect.rootEventId !== undefined
    || effect.rootResolutionId !== undefined || rawEffect.rootResolutionId !== undefined
    || effect.interactionId !== undefined || rawEffect.interactionId !== undefined
    || effect.rootFrameId !== undefined || rawEffect.rootFrameId !== undefined
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard || !validDestination
    || rawMaterial.toZone !== material.toZone
    || sourceCard.id !== projectedCard.id || sourceCard.id !== material.cardId || sourceCard.id !== rawMaterial.cardId
    || sourceCard.kind !== projectedCard.kind || sourceCard.suit !== projectedCard.suit || sourceCard.rank !== projectedCard.rank
    || material.ownerId !== effect.activationOwnerId || rawMaterial.ownerId !== effect.activationOwnerId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND") return null;

  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "daqiao");
  const target = players.find((player) => player.id === effect.targetId);
  if (!owner?.name || !target?.name || owner.id === target.id
    || conversionEvent.player !== owner.name || conversionEvent.target !== target.name) return null;
  return { conversionEvent, effect, sourceCard, owner, target };
}

export function verifiedFirstAidConversionFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedFirstAidConversionFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const conversionEvent = eventMatches.length === 1 && eventMatches[0].type === "card" ? eventMatches[0] : null;
  if (!conversionEvent || conversionEvent.action !== "play" || conversionEvent.presentation === false
    || conversionEvent.privateToPlayerId || conversionEvent.playedAs !== "peach") return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === conversionEvent.id && effect.effectId === "hua_tuo_first_aid");
  const rawMatches = (conversionEvent.publicCardEffects ?? []).filter((effect) => effect.effectId === "hua_tuo_first_aid");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const sourceCard = conversionEvent.card;
  if (effect.semantics !== "PROVEN" || effect.effectClass !== "CONVERSION" || rawEffect.effectClass !== "CONVERSION"
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.rootEventId !== undefined || rawEffect.rootEventId !== undefined
    || effect.rootResolutionId !== undefined || rawEffect.rootResolutionId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || effect.targetId !== rawEffect.targetId || !effect.targetId
    || effect.resultingCardKind !== "Peach" || rawEffect.resultingCardKind !== "Peach"
    || effect.outcome !== "AS_PEACH" || rawEffect.outcome !== "AS_PEACH"
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard
    || sourceCard.kind === "Peach" || (sourceCard.suit !== "♥" && sourceCard.suit !== "♦")
    || sourceCard.id !== projectedCard.id || sourceCard.id !== material.cardId || sourceCard.id !== rawMaterial.cardId
    || sourceCard.kind !== projectedCard.kind || sourceCard.suit !== projectedCard.suit || sourceCard.rank !== projectedCard.rank
    || material.ownerId !== effect.activationOwnerId || rawMaterial.ownerId !== effect.activationOwnerId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
    || material.toZone !== "PUBLIC_PLAY" || rawMaterial.toZone !== "PUBLIC_PLAY") return null;

  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "hua-tuo");
  const target = players.find((player) => player.id === effect.targetId);
  if (!owner?.name || !target?.name || owner.id === target.id
    || conversionEvent.player !== owner.name || conversionEvent.target !== target.name) return null;
  return { conversionEvent, effect, sourceCard, owner, target };
}

export type VerifiedNecromancyJudgementFrameProof = {
  replacementEvent: CardEvent & { type: "card" };
  originalEvent: CardEvent & { type: "card" };
  effect: PresentationSnapshotPublicCardEffect;
  replacementCard: Card;
  owner: Player;
  target: Player;
};

export function verifiedNecromancyJudgementFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedNecromancyJudgementFrameProof | null {
  const replacementMatches = timeline.filter((event) => event.id === eventId);
  const replacementEvent = replacementMatches.length === 1 && replacementMatches[0].type === "card"
    ? replacementMatches[0] : null;
  if (!replacementEvent || replacementEvent.action !== "reveal" || replacementEvent.judgement !== true
    || replacementEvent.presentation === false || replacementEvent.privateToPlayerId || !replacementEvent.resolutionId) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === replacementEvent.id
    && effect.effectId === "sima_yi_guicai" && effect.effectClass === "JUDGEMENT");
  const rawMatches = (replacementEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "sima_yi_guicai" && effect.effectClass === "JUDGEMENT");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const replacementCard = replacementEvent.card;
  const rootEventId = effect.rootEventId;
  const rootResolutionId = effect.rootResolutionId;
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || effect.targetId !== rawEffect.targetId || !effect.targetId
    || effect.outcome !== "REPLACED_JUDGEMENT" || rawEffect.outcome !== "REPLACED_JUDGEMENT"
    || !rootEventId || rootEventId !== rawEffect.rootEventId || !rootResolutionId
    || rootResolutionId !== rawEffect.rootResolutionId || replacementEvent.resolutionId !== rootResolutionId
    || rootEventId === replacementEvent.id
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard
    || material.cardId !== replacementCard.id || rawMaterial.cardId !== replacementCard.id
    || projectedCard.id !== replacementCard.id || material.ownerId !== effect.activationOwnerId
    || rawMaterial.ownerId !== effect.activationOwnerId || material.fromZone !== "HAND"
    || rawMaterial.fromZone !== "HAND" || material.toZone !== "JUDGEMENT" || rawMaterial.toZone !== "JUDGEMENT"
    || projectedCard.kind !== replacementCard.kind || projectedCard.suit !== replacementCard.suit
    || projectedCard.rank !== replacementCard.rank) return null;

  const originalMatches = timeline.filter((event) => event.id === rootEventId);
  const originalEvent = originalMatches.length === 1 && originalMatches[0].type === "card"
    ? originalMatches[0] : null;
  if (!originalEvent || originalEvent.action !== "reveal" || originalEvent.judgement !== true
    || originalEvent.presentation === false || originalEvent.privateToPlayerId
    || !originalEvent.resolutionId || originalEvent.resolutionId !== rootResolutionId
    || originalEvent.card.id === replacementCard.id) return null;

  const owner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "simayi");
  const target = players.find((player) => player.id === effect.targetId);
  if (!owner?.name || !target?.name || replacementEvent.player !== owner.name
    || replacementEvent.target !== target.name) return null;
  return { replacementEvent, originalEvent, effect, replacementCard, owner, target };
}

export type VerifiedStauchnessCostFrameProof = {
  costEvent: CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  rootEvent: CardEvent | CardGroupEvent;
  costCards: readonly [Card, Card];
  activationOwner: Player;
  materialOwner: Player;
};

export function verifiedStauchnessCostFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedStauchnessCostFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const costEvent = eventMatches.length === 1 && eventMatches[0].type === "cards"
    ? eventMatches[0] : null;
  if (!costEvent || costEvent.presentation === false || costEvent.privateToPlayerId
    || costEvent.action !== "discard" || !costEvent.resolutionId || costEvent.cards.length !== 2
    || new Set(costEvent.cards.map((card) => card.id)).size !== 2) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === costEvent.id
    && effect.effectId === "xiahou_dun_ganglie" && effect.effectClass === "COST");
  const rawMatches = (costEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "xiahou_dun_ganglie" && effect.effectClass === "COST");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const rootEventId = effect.rootEventId;
  const rootResolutionId = effect.rootResolutionId;
  const targetId = effect.targetId;
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.eventId !== costEvent.id || rawEffect.eventId !== costEvent.id
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || !targetId || targetId !== rawEffect.targetId
    || effect.outcome !== "SOURCE_DISCARDED_TWO" || rawEffect.outcome !== "SOURCE_DISCARDED_TWO"
    || !rootEventId || rootEventId !== rawEffect.rootEventId || rootEventId === costEvent.id
    || !rootResolutionId || rootResolutionId !== rawEffect.rootResolutionId
    || effect.cards.length !== 2 || effect.materials.length !== 2
    || rawEffect.materials.length !== 2) return null;

  const materialsMatch = effect.materials.every((material, index) => {
    const rawMaterial = rawEffect.materials[index];
    const projectedCard = effect.cards[index];
    const costCard = costEvent.cards[index];
    return Boolean(rawMaterial && projectedCard && costCard
      && material.cardId === costCard.id && rawMaterial.cardId === costCard.id
      && projectedCard.id === costCard.id && projectedCard.kind === costCard.kind
      && projectedCard.suit === costCard.suit && projectedCard.rank === costCard.rank
      && material.ownerId === targetId && rawMaterial.ownerId === targetId
      && material.fromZone === "HAND" && rawMaterial.fromZone === "HAND"
      && material.toZone === "DISCARD" && rawMaterial.toZone === "DISCARD");
  });
  if (!materialsMatch) return null;

  const rootMatches = timeline.filter((event) => event.id === rootEventId);
  const rootEvent = rootMatches.length === 1 && (rootMatches[0].type === "card" || rootMatches[0].type === "cards")
    ? rootMatches[0] : null;
  if (!rootEvent || rootEvent.presentation === false || rootEvent.privateToPlayerId
    || !rootEvent.resolutionId || rootEvent.resolutionId !== rootResolutionId) return null;

  const activationOwner = players.find((player) => player.id === effect.activationOwnerId && player.hero === "xiahou-dun");
  const materialOwner = players.find((player) => player.id === targetId);
  if (!activationOwner?.name || !materialOwner?.name || activationOwner.id === materialOwner.id
    || costEvent.player !== materialOwner.name || costEvent.target !== materialOwner.name) return null;
  const costCards: readonly [Card, Card] = [costEvent.cards[0], costEvent.cards[1]];
  return { costEvent, effect, rootEvent, costCards, activationOwner, materialOwner };
}

export function verifiedLustCostFrameForEvent(
  timeline: readonly GameEvent[],
  notices: readonly PresentationSnapshotDiaoChanSkillNotice[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  activationEventId?: string,
): VerifiedLustCostFrameProof | null {
  const activations = notices.filter((notice): notice is VerifiedLustCostFrameProof["activation"] =>
    notice.effectId === "diao_chan_lust" && notice.notice === "ACTIVATION" && Boolean(notice.costEventId)
      && (!activationEventId || notice.eventId === activationEventId));
  if (activations.length !== 1) return null;
  const activation = activations[0];
  const activationMatches = timeline.filter((event) => event.id === activation.eventId);
  const activationEvent = activationMatches.length === 1 && activationMatches[0].type === "message"
    ? activationMatches[0] : null;
  if (!activationEvent || activationEvent.presentation === false || activationEvent.privateToPlayerId
    || activationEvent.importance !== "essential"
    || !diaoChanNoticeMatchesEvent(activationEvent.publicDiaoChanNotice, activation)) return null;

  const costMatches = timeline.filter((event) => event.id === activation.costEventId);
  const costEvent = costMatches.length === 1 && (costMatches[0].type === "card" || costMatches[0].type === "cards")
    ? costMatches[0] : null;
  if (!costEvent || costEvent.presentation === false || costEvent.privateToPlayerId
    || costEvent.action !== "discard" || !costEvent.resolutionId) return null;
  const matchingEffects = effects.filter((effect) => effect.eventId === costEvent.id
    && effect.effectId === "diao_chan_lust" && effect.effectClass === "COST");
  const matchingRawEffects = (costEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "diao_chan_lust" && effect.effectClass === "COST");
  if (matchingEffects.length !== 1 || matchingRawEffects.length !== 1) return null;
  const effect = matchingEffects[0];
  const rawEffect = matchingRawEffects[0];
  const costCards = costEvent.type === "card" ? [costEvent.card] : costEvent.cards;
  const [costCard] = costCards;
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  if (costCards.length !== 1 || !costCard || !material || !rawMaterial || !projectedCard
    || effect.activationEventId !== activation.eventId || rawEffect.activationEventId !== activation.eventId
    || effect.activationOwnerId !== activation.sourceId || rawEffect.activationOwnerId !== activation.sourceId
    || effect.outcome !== "DUEL_DECLARED" || rawEffect.outcome !== "DUEL_DECLARED"
    || effect.targetIds?.length !== 2 || rawEffect.targetIds?.length !== 2
    || effect.targetIds[0] !== activation.firstParticipantId || effect.targetIds[1] !== activation.secondParticipantId
    || rawEffect.targetIds[0] !== activation.firstParticipantId || rawEffect.targetIds[1] !== activation.secondParticipantId
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || material.cardId !== costCard.id || rawMaterial.cardId !== costCard.id || projectedCard.id !== costCard.id
    || material.ownerId !== activation.sourceId || rawMaterial.ownerId !== activation.sourceId
    || (material.fromZone !== "HAND" && material.fromZone !== "EQUIPMENT")
    || rawMaterial.fromZone !== material.fromZone || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD"
    || projectedCard.kind !== costCard.kind || projectedCard.suit !== costCard.suit || projectedCard.rank !== costCard.rank) return null;
  const owner = players.find((player) => player.id === activation.sourceId && player.hero === "diao-chan");
  const firstParticipant = players.find((player) => player.id === activation.firstParticipantId);
  const secondParticipant = players.find((player) => player.id === activation.secondParticipantId);
  const firstActor = players.find((player) => player.id === activation.firstActorId);
  if (!owner?.name || !firstParticipant?.name || !secondParticipant?.name || !firstActor?.name) return null;
  return { activation, activationEvent, costEvent, effect, costCard, owner, firstParticipant, secondParticipant, firstActor };
}

export function lustPublicCardEffectFrame(
  proof: VerifiedLustCostFrameProof,
  players: readonly Player[],
  accessibleLabel: string,
): PublicCardEffectFrameView | null {
  return createPublicCardEffectFrameView(proof.effect, {
    title: "LUST",
    accessibleLabel,
    activationOwnerName: proof.owner.name,
    ownerNamesById: Object.fromEntries(players.map((player) => [player.id, player.name])),
  });
}

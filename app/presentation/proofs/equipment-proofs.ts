import { cardDefinition } from "../../../game/cards";
import { publicH4CardFaceReference, PUBLIC_H4_CARD_KIND_REFERENCES } from "../../../game/public-h4-copy";
import type { Card } from "../../../game/model";
import type { PresentationSnapshotPublicCardEffect } from "../../../game/presentation-snapshot";
import { verifiedPlayerCopy } from "../../../game/verified-player-copy";
import type { Player } from "../../components/game/player-types";
import { createPublicCardEffectFrameView } from "../../public-card-display";
import type { CardEvent, CardGroupEvent, GameEvent } from "../../room-session/room-contracts";

type VerifiedSerpentSpearAttackFrameProof = {
  conversionEvent: CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  sourceCards: readonly [Card, Card];
  owner: Player;
  semanticActor: Player;
  target: Player | null;
};

export function verifiedSerpentSpearAttackFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedSerpentSpearAttackFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const conversionEvent = eventMatches.length === 1 && eventMatches[0].type === "cards" ? eventMatches[0] : null;
  if (!conversionEvent || conversionEvent.presentation === false || conversionEvent.privateToPlayerId
    || conversionEvent.action !== "play" || conversionEvent.playedAs !== "attack"
    || !conversionEvent.resolutionId || conversionEvent.cards.length !== 2
    || new Set(conversionEvent.cards.map((card) => card.id)).size !== 2) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === conversionEvent.id
    && effect.effectId === "serpent_spear_attack");
  const rawMatches = (conversionEvent.publicCardEffects ?? []).filter((effect) => effect.effectId === "serpent_spear_attack");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const owner = players.find((player) => player.id === effect.activationOwnerId);
  const context = effect.attackContext;
  const semanticActor = context ? players.find((player) => player.id === context.semanticActorId) : null;
  const targetId = context && "targetId" in context ? context.targetId : null;
  const target = targetId ? players.find((player) => player.id === targetId) ?? null : null;
  const projectedCards = effect.cards;
  if (!context || !owner?.name || !semanticActor?.name || targetId && !target?.name
    || effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.eventId !== conversionEvent.id || rawEffect.eventId !== conversionEvent.id
    || effect.effectClass !== "CONVERSION" || rawEffect.effectClass !== "CONVERSION"
    || JSON.stringify(effect.attackContext) !== JSON.stringify(rawEffect.attackContext)
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId || effect.activationOwnerId !== owner.id
    || context.providerId !== owner.id
    || effect.resultingCardKind !== "Attack" || rawEffect.resultingCardKind !== "Attack"
    || effect.outcome !== "AS_ATTACK" || rawEffect.outcome !== "AS_ATTACK"
    || effect.materials.length !== 2 || rawEffect.materials.length !== 2 || projectedCards.length !== 2) return null;

  const materialsMatch = conversionEvent.cards.every((sourceCard, index) => {
    const material = effect.materials[index];
    const rawMaterial = rawEffect.materials[index];
    const projectedCard = projectedCards[index];
    return Boolean(material && rawMaterial && projectedCard
      && sourceCard.id === material.cardId && sourceCard.id === rawMaterial.cardId && sourceCard.id === projectedCard.id
      && sourceCard.kind === projectedCard.kind && sourceCard.suit === projectedCard.suit && sourceCard.rank === projectedCard.rank
      && material.ownerId === owner.id && rawMaterial.ownerId === owner.id
      && material.fromZone === "HAND" && rawMaterial.fromZone === "HAND"
      && material.toZone === "DISCARD" && rawMaterial.toZone === "DISCARD");
  });
  if (!materialsMatch || conversionEvent.player !== owner.name || conversionEvent.actorId !== owner.id
    || context.kind === "DIRECT_ATTACK" && (semanticActor.id !== owner.id || target?.id === owner.id || conversionEvent.target !== target?.name)
    || context.kind === "GROUP_RESPONSE" && (context.semanticActorId !== effect.targetId
      || context.groupCardKind !== "BarbarianInvasion"
      || !context.interactionId || !context.rootFrameId || !context.participantIds.length
      || new Set(context.participantIds).size !== context.participantIds.length
      || !context.participantIds.includes(context.semanticActorId)
      || context.participantIds.indexOf(context.semanticActorId) + 1 !== context.participantOrdinal
      || effect.rootEventId !== context.rootEventId || effect.rootResolutionId !== context.rootResolutionId
      || effect.interactionId !== context.interactionId || effect.rootFrameId !== context.rootFrameId)
    || context.kind !== "GROUP_RESPONSE" && (!target || conversionEvent.target !== target.name)) return null;
  if (context.kind === "BORROWED_SWORD") {
    const roots = timeline.filter((candidate) => candidate.id === context.borrowedSwordEventId);
    const root = roots.length === 1 ? roots[0] : null;
    if (!root || root.type !== "card" || root.card.kind !== "BorrowedSword"
      || root.card.id !== context.borrowedSwordCardId || root.resolutionId !== context.borrowedSwordResolutionId
      || root.actorId !== context.borrowerId || root.target !== semanticActor.name) return null;
  }
  return { conversionEvent, effect, sourceCards: [conversionEvent.cards[0], conversionEvent.cards[1]], owner, semanticActor, target };
}

export function publicSerpentSpearAttackFrame(
  proof: VerifiedSerpentSpearAttackFrameProof,
  players: readonly Player[],
) {
  const materials = proof.sourceCards.map((card) => publicH4CardFaceReference(card, "a card")).join(" and ");
  const spear = PUBLIC_H4_CARD_KIND_REFERENCES.SerpentSpear;
  const attack = PUBLIC_H4_CARD_KIND_REFERENCES.Attack;
  const owner = { id: proof.owner.id, name: proof.owner.name };
  const semanticActor = { id: proof.semanticActor.id, name: proof.semanticActor.name };
  const target = proof.target ? { id: proof.target.id, name: proof.target.name } : null;
  const context = proof.effect.attackContext!;
  const borrower = context.kind === "BORROWED_SWORD"
    ? players.find((player) => player.id === context.borrowerId) : null;
  const semanticActorQualifier = owner.id === semanticActor.id ? [] : [" for ", semanticActor] as const;
  const copy = context.kind === "DIRECT_ATTACK" && target
    ? verifiedPlayerCopy([owner, " used ", spear, " to play ", attack, " against ", target, " with ", materials, "."])
    : context.kind === "DUEL_RESPONSE"
      ? verifiedPlayerCopy([owner, " used ", spear, " to respond to ", PUBLIC_H4_CARD_KIND_REFERENCES.Duel, ...semanticActorQualifier, " with ", materials, " as ", attack, "."])
      : context.kind === "LUST_DUEL_RESPONSE"
        ? verifiedPlayerCopy([owner, " used ", spear, " to respond to a Lust Duel", ...semanticActorQualifier, " with ", materials, " as ", attack, "."])
        : context.kind === "GROUP_RESPONSE"
          ? verifiedPlayerCopy([owner, " used ", spear, " to respond to ", PUBLIC_H4_CARD_KIND_REFERENCES[context.groupCardKind], ...semanticActorQualifier, " with ", materials, " as ", attack, "."])
          : context.kind === "BORROWED_SWORD" && target && borrower?.name
            ? verifiedPlayerCopy([owner, " used ", spear, " to answer ", borrower, "'s ", PUBLIC_H4_CARD_KIND_REFERENCES.BorrowedSword, " with ", attack, " against ", target, " using ", materials, "."])
            : context.kind === "INFLUENCING_RESPONSE" && target
              ? verifiedPlayerCopy([owner, " used ", spear, " to provide ", attack, " for ", semanticActor, " against ", target, " with ", materials, "."])
              : null;
  if (!copy) return null;
  const publicNotice = copy.message;
  const accessibleLabel = copy.message;
  const frame = createPublicCardEffectFrameView(proof.effect, {
    title: "SERPENT SPEAR · AS ATTACK",
    titleParts: { skillName: "SERPENT SPEAR", effectLabel: "AS ATTACK" },
    accessibleLabel,
    activationOwnerName: proof.owner.name,
    ownerNamesById: Object.fromEntries(players.map((player) => [player.id, player.name])),
  });
  return frame ? { frame, publicNotice, publicNoticeSegments: copy.segments, publicNoticeCompact: copy.message, accessibleLabel } : null;
}

type VerifiedRockCleavingAxeCostFrameProof = {
  costEvent: CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  rootEvent: CardEvent | CardGroupEvent;
  costCards: readonly [Card, Card];
  activationOwner: Player;
  target: Player;
};

export function verifiedRockCleavingAxeCostFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedRockCleavingAxeCostFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const costEvent = eventMatches.length === 1 && eventMatches[0].type === "cards"
    ? eventMatches[0] : null;
  if (!costEvent || costEvent.presentation === false || costEvent.privateToPlayerId
    || costEvent.action !== "play" || !costEvent.resolutionId || costEvent.cards.length !== 2
    || new Set(costEvent.cards.map((card) => card.id)).size !== 2) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === costEvent.id
    && effect.effectId === "rock_cleaving_axe_attack_dodged" && effect.effectClass === "COST");
  const rawMatches = (costEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "rock_cleaving_axe_attack_dodged" && effect.effectClass === "COST");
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
    || effect.outcome !== "FORCED_HIT" || rawEffect.outcome !== "FORCED_HIT"
    || !rootEventId || rootEventId !== rawEffect.rootEventId || rootEventId === costEvent.id
    || !rootResolutionId || rootResolutionId !== rawEffect.rootResolutionId
    || effect.cards.length !== 2 || effect.materials.length !== 2 || rawEffect.materials.length !== 2) return null;

  const materialsMatch = effect.materials.every((material, index) => {
    const rawMaterial = rawEffect.materials[index];
    const projectedCard = effect.cards[index];
    const costCard = costEvent.cards[index];
    return Boolean(rawMaterial && projectedCard && costCard
      && material.cardId === costCard.id && rawMaterial.cardId === costCard.id
      && projectedCard.id === costCard.id && projectedCard.kind === costCard.kind
      && projectedCard.suit === costCard.suit && projectedCard.rank === costCard.rank
      && material.ownerId === effect.activationOwnerId && rawMaterial.ownerId === effect.activationOwnerId
      && (material.fromZone === "HAND" || material.fromZone === "EQUIPMENT")
      && rawMaterial.fromZone === material.fromZone
      && material.toZone === "DISCARD" && rawMaterial.toZone === "DISCARD");
  });
  if (!materialsMatch) return null;

  const rootMatches = timeline.filter((event) => event.id === rootEventId);
  const rootEvent = rootMatches.length === 1 && (rootMatches[0].type === "card" || rootMatches[0].type === "cards")
    ? rootMatches[0] : null;
  if (!rootEvent || rootEvent.presentation === false || rootEvent.privateToPlayerId
    || !rootEvent.resolutionId || rootEvent.resolutionId !== rootResolutionId || rootEvent.action !== "play") return null;

  const activationOwner = players.find((player) => player.id === effect.activationOwnerId);
  const target = players.find((player) => player.id === targetId);
  const isAttackRoot = rootEvent.type === "card"
    ? rootEvent.card.kind === "Attack" || rootEvent.playedAs === "attack"
    : rootEvent.playedAs === "attack" && rootEvent.cards.length === 2
      && (rootEvent.publicCardEffects ?? []).some((rootEffect) => rootEffect.semantics === "PROVEN"
        && rootEffect.effectId === "serpent_spear_attack" && rootEffect.effectClass === "CONVERSION"
        && rootEffect.resultingCardKind === "Attack" && rootEffect.outcome === "AS_ATTACK"
        && rootEffect.activationOwnerId === activationOwner?.id && rootEffect.targetId === target?.id);
  if (!activationOwner?.name || !target?.name || activationOwner.id === target.id || !isAttackRoot
    || rootEvent.player !== activationOwner.name || rootEvent.target !== target.name
    || costEvent.player !== activationOwner.name || costEvent.target !== target.name) return null;
  return { costEvent, effect, rootEvent, costCards: [costEvent.cards[0], costEvent.cards[1]], activationOwner, target };
}

type VerifiedKirinBowEffectFrameProof = {
  effectEvent: CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  rootEvent: CardEvent | CardGroupEvent;
  mount: Card;
  activationOwner: Player;
  materialOwner: Player;
};

export function verifiedKirinBowEffectFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedKirinBowEffectFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const effectEvent = eventMatches.length === 1 && eventMatches[0].type === "cards"
    ? eventMatches[0] : null;
  if (!effectEvent || effectEvent.presentation === false || effectEvent.privateToPlayerId
    || effectEvent.action !== "discard" || !effectEvent.resolutionId || effectEvent.cards.length !== 1) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === effectEvent.id
    && effect.effectId === "kirin_bow_damage_about_to_apply" && effect.effectClass === "EFFECT");
  const rawMatches = (effectEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "kirin_bow_damage_about_to_apply" && effect.effectClass === "EFFECT");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const mount = effectEvent.cards[0];
  const targetId = effect.targetId;
  const rootEventId = effect.rootEventId;
  const rootResolutionId = effect.rootResolutionId;
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  const mountSlot = cardDefinition(mount.kind).equipmentSlot;
  if ((mountSlot !== "offensiveHorse" && mountSlot !== "defensiveHorse")
    || effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.eventId !== effectEvent.id || rawEffect.eventId !== effectEvent.id
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || !targetId || targetId !== rawEffect.targetId
    || effect.outcome !== "MOUNT_DISCARDED_DAMAGE_CONTINUES" || rawEffect.outcome !== "MOUNT_DISCARDED_DAMAGE_CONTINUES"
    || !rootEventId || rootEventId !== rawEffect.rootEventId || rootEventId === effectEvent.id
    || !rootResolutionId || rootResolutionId !== rawEffect.rootResolutionId
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard
    || material.cardId !== mount.id || rawMaterial.cardId !== mount.id || projectedCard.id !== mount.id
    || material.ownerId !== targetId || rawMaterial.ownerId !== targetId
    || material.fromZone !== "EQUIPMENT" || rawMaterial.fromZone !== "EQUIPMENT"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD"
    || projectedCard.kind !== mount.kind || projectedCard.suit !== mount.suit || projectedCard.rank !== mount.rank) return null;

  const rootMatches = timeline.filter((event) => event.id === rootEventId);
  const rootEvent = rootMatches.length === 1 && (rootMatches[0].type === "card" || rootMatches[0].type === "cards")
    ? rootMatches[0] : null;
  if (!rootEvent || rootEvent.presentation === false || rootEvent.privateToPlayerId
    || !rootEvent.resolutionId || rootEvent.resolutionId !== rootResolutionId || rootEvent.action !== "play") return null;

  const activationOwner = players.find((player) => player.id === effect.activationOwnerId);
  const materialOwner = players.find((player) => player.id === targetId);
  const isAttackRoot = rootEvent.type === "card"
    ? rootEvent.card.kind === "Attack" || rootEvent.playedAs === "attack"
    : rootEvent.playedAs === "attack" && rootEvent.cards.length === 2
      && (rootEvent.publicCardEffects ?? []).some((rootEffect) => rootEffect.semantics === "PROVEN"
        && rootEffect.effectId === "serpent_spear_attack" && rootEffect.effectClass === "CONVERSION"
        && rootEffect.resultingCardKind === "Attack" && rootEffect.outcome === "AS_ATTACK"
        && rootEffect.activationOwnerId === activationOwner?.id && rootEffect.targetId === materialOwner?.id);
  if (!activationOwner?.name || !materialOwner?.name || activationOwner.id === materialOwner.id || !isAttackRoot
    || rootEvent.player !== activationOwner.name || rootEvent.target !== materialOwner.name
    || effectEvent.player !== materialOwner.name || effectEvent.target !== materialOwner.name) return null;
  return { effectEvent, effect, rootEvent, mount, activationOwner, materialOwner };
}

type VerifiedFrostSwordEffectFrameProof = {
  effectEvent: CardGroupEvent;
  effect: PresentationSnapshotPublicCardEffect;
  rootEvent: CardEvent | CardGroupEvent;
  discardedCards: readonly [Card, Card];
  activationOwner: Player;
  materialOwner: Player;
};

export function verifiedFrostSwordEffectFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedFrostSwordEffectFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const effectEvent = eventMatches.length === 1 && eventMatches[0].type === "cards"
    ? eventMatches[0] : null;
  if (!effectEvent || effectEvent.presentation === false || effectEvent.privateToPlayerId
    || effectEvent.action !== "discard" || !effectEvent.resolutionId || effectEvent.cards.length !== 2
    || new Set(effectEvent.cards.map((card) => card.id)).size !== 2) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === effectEvent.id
    && effect.effectId === "frost_sword_damage_about_to_apply" && effect.effectClass === "EFFECT");
  const rawMatches = (effectEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "frost_sword_damage_about_to_apply" && effect.effectClass === "EFFECT");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const targetId = effect.targetId;
  const rootEventId = effect.rootEventId;
  const rootResolutionId = effect.rootResolutionId;
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.eventId !== effectEvent.id || rawEffect.eventId !== effectEvent.id
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || !targetId || targetId !== rawEffect.targetId
    || effect.outcome !== "DAMAGE_PREVENTED" || rawEffect.outcome !== "DAMAGE_PREVENTED"
    || !rootEventId || rootEventId !== rawEffect.rootEventId || rootEventId === effectEvent.id
    || !rootResolutionId || rootResolutionId !== rawEffect.rootResolutionId
    || effect.cards.length !== 2 || effect.materials.length !== 2 || rawEffect.materials.length !== 2) return null;

  const materialsMatch = effect.materials.every((material, index) => {
    const rawMaterial = rawEffect.materials[index];
    const projectedCard = effect.cards[index];
    const discardedCard = effectEvent.cards[index];
    return Boolean(rawMaterial && projectedCard && discardedCard
      && material.cardId === discardedCard.id && rawMaterial.cardId === discardedCard.id
      && projectedCard.id === discardedCard.id && projectedCard.kind === discardedCard.kind
      && projectedCard.suit === discardedCard.suit && projectedCard.rank === discardedCard.rank
      && material.ownerId === targetId && rawMaterial.ownerId === targetId
      && (material.fromZone === "HAND" || material.fromZone === "EQUIPMENT")
      && rawMaterial.fromZone === material.fromZone
      && material.toZone === "DISCARD" && rawMaterial.toZone === "DISCARD");
  });
  if (!materialsMatch) return null;

  const rootMatches = timeline.filter((event) => event.id === rootEventId);
  const rootEvent = rootMatches.length === 1 && (rootMatches[0].type === "card" || rootMatches[0].type === "cards")
    ? rootMatches[0] : null;
  if (!rootEvent || rootEvent.presentation === false || rootEvent.privateToPlayerId
    || !rootEvent.resolutionId || rootEvent.resolutionId !== rootResolutionId || rootEvent.action !== "play") return null;

  const activationOwner = players.find((player) => player.id === effect.activationOwnerId);
  const materialOwner = players.find((player) => player.id === targetId);
  const isAttackRoot = rootEvent.type === "card"
    ? rootEvent.card.kind === "Attack" || rootEvent.playedAs === "attack"
    : rootEvent.playedAs === "attack" && rootEvent.cards.length === 2
      && (rootEvent.publicCardEffects ?? []).some((rootEffect) => rootEffect.semantics === "PROVEN"
        && rootEffect.effectId === "serpent_spear_attack" && rootEffect.effectClass === "CONVERSION"
        && rootEffect.resultingCardKind === "Attack" && rootEffect.outcome === "AS_ATTACK"
        && rootEffect.activationOwnerId === activationOwner?.id && rootEffect.targetId === materialOwner?.id);
  if (!activationOwner?.name || !materialOwner?.name || activationOwner.id === materialOwner.id || !isAttackRoot
    || rootEvent.player !== activationOwner.name || rootEvent.target !== materialOwner.name
    || effectEvent.player !== materialOwner.name || effectEvent.target !== materialOwner.name) return null;
  return {
    effectEvent, effect, rootEvent,
    discardedCards: [effectEvent.cards[0], effectEvent.cards[1]],
    activationOwner, materialOwner,
  };
}

type VerifiedYinYangSwordsEffectFrameProof = {
  effectEvent: CardEvent;
  effect: PresentationSnapshotPublicCardEffect;
  rootEvent: CardEvent | CardGroupEvent;
  discardedCard: Card;
  activationOwner: Player;
  materialOwner: Player;
};

export function verifiedYinYangSwordsEffectFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedYinYangSwordsEffectFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const effectEvent = eventMatches.length === 1 && eventMatches[0].type === "card"
    ? eventMatches[0] : null;
  if (!effectEvent || effectEvent.presentation === false || effectEvent.privateToPlayerId
    || effectEvent.action !== "discard" || !effectEvent.resolutionId) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === effectEvent.id
    && effect.effectId === "yin_yang_swords_attack_targeted" && effect.effectClass === "EFFECT");
  const rawMatches = (effectEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "yin_yang_swords_attack_targeted" && effect.effectClass === "EFFECT");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const discardedCard = effectEvent.card;
  const targetId = effect.targetId;
  const rootEventId = effect.rootEventId;
  const rootResolutionId = effect.rootResolutionId;
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.eventId !== effectEvent.id || rawEffect.eventId !== effectEvent.id
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || !targetId || targetId !== rawEffect.targetId
    || effect.outcome !== "TARGET_DISCARDED" || rawEffect.outcome !== "TARGET_DISCARDED"
    || !rootEventId || rootEventId !== rawEffect.rootEventId || rootEventId === effectEvent.id
    || !rootResolutionId || rootResolutionId !== rawEffect.rootResolutionId
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard
    || material.cardId !== discardedCard.id || rawMaterial.cardId !== discardedCard.id || projectedCard.id !== discardedCard.id
    || material.ownerId !== targetId || rawMaterial.ownerId !== targetId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD"
    || projectedCard.kind !== discardedCard.kind || projectedCard.suit !== discardedCard.suit
    || projectedCard.rank !== discardedCard.rank) return null;

  const rootMatches = timeline.filter((event) => event.id === rootEventId);
  const rootEvent = rootMatches.length === 1 && (rootMatches[0].type === "card" || rootMatches[0].type === "cards")
    ? rootMatches[0] : null;
  if (!rootEvent || rootEvent.presentation === false || rootEvent.privateToPlayerId
    || !rootEvent.resolutionId || rootEvent.resolutionId !== rootResolutionId || rootEvent.action !== "play") return null;

  const activationOwner = players.find((player) => player.id === effect.activationOwnerId);
  const materialOwner = players.find((player) => player.id === targetId);
  const isAttackRoot = rootEvent.type === "card"
    ? rootEvent.card.kind === "Attack" || rootEvent.playedAs === "attack"
    : rootEvent.playedAs === "attack" && rootEvent.cards.length === 2
      && (rootEvent.publicCardEffects ?? []).some((rootEffect) => rootEffect.semantics === "PROVEN"
        && rootEffect.effectId === "serpent_spear_attack" && rootEffect.effectClass === "CONVERSION"
        && rootEffect.resultingCardKind === "Attack" && rootEffect.outcome === "AS_ATTACK"
        && rootEffect.activationOwnerId === activationOwner?.id && rootEffect.targetId === materialOwner?.id);
  if (!activationOwner?.name || !materialOwner?.name || activationOwner.id === materialOwner.id || !isAttackRoot
    || rootEvent.player !== activationOwner.name || rootEvent.target !== materialOwner.name
    || effectEvent.player !== materialOwner.name || effectEvent.target !== materialOwner.name) return null;
  return { effectEvent, effect, rootEvent, discardedCard, activationOwner, materialOwner };
}

type VerifiedGreenDragonBladeEffectFrameProof = {
  effectEvent: CardEvent & { type: "card" };
  effect: PresentationSnapshotPublicCardEffect;
  rootEvent: CardEvent | CardGroupEvent;
  followUpAttack: Card;
  activationOwner: Player;
  target: Player;
};

export function verifiedGreenDragonBladeEffectFrameForEvent(
  timeline: readonly GameEvent[],
  effects: readonly PresentationSnapshotPublicCardEffect[],
  players: readonly Player[],
  eventId: string,
): VerifiedGreenDragonBladeEffectFrameProof | null {
  const eventMatches = timeline.filter((event) => event.id === eventId);
  const effectEvent = eventMatches.length === 1 && eventMatches[0].type === "card"
    ? eventMatches[0] : null;
  if (!effectEvent || effectEvent.presentation === false || effectEvent.privateToPlayerId
    || effectEvent.action !== "play" || !effectEvent.resolutionId
    || effectEvent.card.kind !== "Attack" || (effectEvent.playedAs && effectEvent.playedAs !== "attack")) return null;

  const projectedMatches = effects.filter((effect) => effect.eventId === effectEvent.id
    && effect.effectId === "green_dragon_blade_attack_dodged" && effect.effectClass === "EFFECT");
  const rawMatches = (effectEvent.publicCardEffects ?? []).filter((effect) =>
    effect.effectId === "green_dragon_blade_attack_dodged" && effect.effectClass === "EFFECT");
  if (projectedMatches.length !== 1 || rawMatches.length !== 1) return null;
  const effect = projectedMatches[0];
  const rawEffect = rawMatches[0];
  const followUpAttack = effectEvent.card;
  const rootEventId = effect.rootEventId;
  const rootResolutionId = effect.rootResolutionId;
  const targetId = effect.targetId;
  const [material] = effect.materials;
  const [rawMaterial] = rawEffect.materials;
  const [projectedCard] = effect.cards;
  if (effect.semantics !== "PROVEN" || rawEffect.semantics !== "PROVEN"
    || effect.eventId !== effectEvent.id || rawEffect.eventId !== effectEvent.id
    || effect.activationEventId !== undefined || rawEffect.activationEventId !== undefined
    || effect.activationOwnerId !== rawEffect.activationOwnerId
    || !targetId || targetId !== rawEffect.targetId
    || effect.outcome !== "FOLLOW_UP_ATTACK_PLAYED" || rawEffect.outcome !== "FOLLOW_UP_ATTACK_PLAYED"
    || !rootEventId || rootEventId !== rawEffect.rootEventId || rootEventId === effectEvent.id
    || !rootResolutionId || rootResolutionId !== rawEffect.rootResolutionId
    || effect.cards.length !== 1 || effect.materials.length !== 1 || rawEffect.materials.length !== 1
    || !material || !rawMaterial || !projectedCard
    || material.cardId !== followUpAttack.id || rawMaterial.cardId !== followUpAttack.id || projectedCard.id !== followUpAttack.id
    || projectedCard.kind !== followUpAttack.kind || projectedCard.suit !== followUpAttack.suit || projectedCard.rank !== followUpAttack.rank
    || material.ownerId !== effect.activationOwnerId || rawMaterial.ownerId !== effect.activationOwnerId
    || material.fromZone !== "HAND" || rawMaterial.fromZone !== "HAND"
    || material.toZone !== "DISCARD" || rawMaterial.toZone !== "DISCARD") return null;

  const rootMatches = timeline.filter((event) => event.id === rootEventId);
  const rootEvent = rootMatches.length === 1 && (rootMatches[0].type === "card" || rootMatches[0].type === "cards")
    ? rootMatches[0] : null;
  if (!rootEvent || rootEvent.presentation === false || rootEvent.privateToPlayerId
    || !rootEvent.resolutionId || rootEvent.resolutionId !== rootResolutionId
    || rootEvent.action !== "play" || timeline.indexOf(rootEvent) >= timeline.indexOf(effectEvent)) return null;

  const activationOwner = players.find((player) => player.id === effect.activationOwnerId);
  const target = players.find((player) => player.id === targetId);
  const rootIsAttack = rootEvent.type === "card"
    ? rootEvent.playedAs === "attack" || rootEvent.card.kind === "Attack" && rootEvent.playedAs === undefined
    : rootEvent.playedAs === "attack" && rootEvent.cards.length === 2
      && new Set(rootEvent.cards.map((card) => card.id)).size === 2
      && (rootEvent.publicCardEffects ?? []).filter((rootEffect) => rootEffect.semantics === "PROVEN"
        && rootEffect.effectId === "serpent_spear_attack" && rootEffect.effectClass === "CONVERSION"
        && rootEffect.resultingCardKind === "Attack" && rootEffect.outcome === "AS_ATTACK"
        && rootEffect.activationOwnerId === activationOwner?.id && rootEffect.targetId === target?.id).length === 1;
  if (!activationOwner?.name || !target?.name || activationOwner.id === target.id || !rootIsAttack
    || rootEvent.player !== activationOwner.name || rootEvent.target !== target.name
    || rootEvent.actorId && rootEvent.actorId !== activationOwner.id
    || effectEvent.player !== activationOwner.name || effectEvent.target !== target.name
    || effectEvent.actorId && effectEvent.actorId !== activationOwner.id) return null;
  return { effectEvent, effect, rootEvent, followUpAttack, activationOwner, target };
}

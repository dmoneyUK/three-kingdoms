import { parsePublicBorrowedSwordFollowUp, type PublicBorrowedSwordFollowUp } from "../../game/borrowed-sword-follow-up";
import type { Card } from "../../game/model";
import type { PresentationPublicCardEffectMaterial } from "../../game/presentation-v2";
import type { Room } from "./room-contracts";

export type BorrowedSwordAttackSubmission = Readonly<{ providerId: string; cardIds: readonly string[] }>;

const sameCard = (left: Card, right: Card) => left.id === right.id && left.kind === right.kind
  && left.suit === right.suit && left.rank === right.rank;

/** Proves a committed Attack for this exact forced choice. The caller owns the session, clock and revision barriers. */
export function isProvenBorrowedSwordAttackFollowUp(
  current: Room | null, candidate: Room, submission: BorrowedSwordAttackSubmission,
): boolean {
  const pending = current?.pendingBorrowedSword, action = current?.currentAction;
  const snapshot = current?.presentationSnapshot, identity = snapshot?.identity, scene = snapshot?.interaction;
  const chain = snapshot?.reactionChain, rootCard = chain?.rootCard, link = chain?.publicEventLinks?.root;
  if (!current || !pending || pending.stage !== "force_attack" || !action || !identity || !scene || !chain || !rootCard || !link
    || current.status !== "playing" || current.phase !== "response" || candidate.status !== "playing" || candidate.code !== current.code
    || candidate.meId !== current.meId || current.meId !== pending.holderId || pending.actorId !== pending.holderId
    || !current.isMyAction || !pending.weaponId || !link.eventId || !link.resolutionId
    || !identity.interactionId || !identity.checkpointId || !Number.isSafeInteger(identity.presentationRevision)
    || action.version !== 3 || action.kind !== "response" || action.actorId !== pending.holderId
    || action.requirement !== "attack" || !action.legalActions.includes("respond")
    || chain.semantics !== "PROVEN" || chain.rootEffectState !== "ACTIVE" || rootCard.cardKind !== "BorrowedSword"
    || !scene.rootFrameId || !scene.activeFrameId || scene.activeFrameId === scene.rootFrameId
    || scene.semantics !== "PROVEN" || scene.stage !== "FORCED_ACTION" || scene.effect !== "borrowed_sword_attack"
    || scene.continuity?.relation !== "CHILD_FRAME" || scene.parentFrameId !== scene.rootFrameId
    || scene.interactionId !== identity.interactionId || scene.checkpointId !== identity.checkpointId
    || scene.presentationRevision !== identity.presentationRevision || chain.interactionId !== identity.interactionId
    || rootCard.interactionId !== identity.interactionId || chain.frameId !== scene.rootFrameId || rootCard.frameId !== scene.rootFrameId
    || rootCard.sourceId !== pending.sourceId || rootCard.targetId !== pending.holderId
    || scene.rootOrigin?.frameId !== scene.rootFrameId || scene.rootOrigin.sourceId !== pending.sourceId
    || scene.rootOrigin.effect !== "Borrowed Sword" || !Array.isArray(scene.rootOrigin.targetIds) || scene.rootOrigin.targetIds.length !== 1
    || scene.rootOrigin.targetIds[0] !== pending.holderId || scene.activeSourceId !== pending.holderId
    || !Array.isArray(scene.activeTargetIds) || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== pending.targetId
    || scene.decisionActorId !== pending.holderId || scene.activeResolverId !== pending.holderId
    || pending.sourceId === pending.holderId || pending.targetId === pending.holderId
    || [pending.sourceId, pending.holderId, pending.targetId].some((id) => current.players.filter((p) => p.id === id && p.alive).length !== 1)) return false;

  const options = action.options?.filter((option) => option.providerId === submission.providerId && option.satisfies === "attack") ?? [];
  const selection = options[0]?.selection;
  const ids = submission.cardIds;
  if (options.length !== 1 || selection?.type !== "cards" || !Array.isArray(ids)
    || !["card", "guan_yu_red_card_attack", "zhao_yun_dodge_as_attack", "serpent_spear_attack"].includes(submission.providerId)
    || ids.length !== (submission.providerId === "serpent_spear_attack" ? 2 : 1)
    || selection.min !== ids.length || selection.max !== ids.length || new Set(ids).size !== ids.length
    || ids.some((id) => !id || !selection.eligibleCardIds.includes(id))) return false;
  const held = ids.map((id) => current.myHand.filter((card) => card.id === id));
  if (held.some((cards) => cards.length !== 1) || submission.providerId === "card" && held[0][0].kind !== "Attack") return false;

  const roots = current.timeline.filter((event) => event.id === link.eventId);
  const candidateRoots = candidate.timeline.filter((event) => event.id === link.eventId);
  const root = roots[0], candidateRoot = candidateRoots[0];
  if (roots.length !== 1 || candidateRoots.length !== 1 || root.type !== "card" || candidateRoot.type !== "card"
    || root.action !== "play" || candidateRoot.action !== "play" || root.presentation === false || candidateRoot.presentation === false
    || root.privateToPlayerId !== undefined || candidateRoot.privateToPlayerId !== undefined
    || root.resolutionId !== link.resolutionId || candidateRoot.resolutionId !== link.resolutionId
    || root.card.kind !== "BorrowedSword" || !sameCard(root.card, candidateRoot.card)
    || root.actorId !== undefined && root.actorId !== pending.sourceId
    || candidateRoot.actorId !== undefined && candidateRoot.actorId !== pending.sourceId) return false;

  const after = candidate.presentationSnapshot;
  if (!after || !Array.isArray(after.publicEventFacts) || after.retainedPublicEventFacts !== undefined
    && !Array.isArray(after.retainedPublicEventFacts)) return false;
  const facts = [...after.publicEventFacts, ...(after.retainedPublicEventFacts ?? [])];
  if (facts.some((fact) => !fact || typeof fact.eventId !== "string")) return false;
  // A repeated use of the same physical Sword may exist. Identify this use by event or resolution.
  const linked = facts.filter((fact) => fact.borrowedSwordFollowUp?.borrowedSwordEventId === link.eventId
    || fact.borrowedSwordFollowUp?.borrowedSwordResolutionId === link.resolutionId);
  if (linked.length !== 1) return false;
  const fact = linked[0], proof = parsePublicBorrowedSwordFollowUp(fact.borrowedSwordFollowUp);
  if (!proof || !matchesSubmission(proof, pending.sourceId, pending.holderId, pending.targetId, submission)
    || proof.borrowedSwordEventId !== link.eventId || proof.borrowedSwordResolutionId !== link.resolutionId
    || proof.borrowedSwordCardId !== root.card.id || fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC"
    || fact.category !== "CARD_PLAYED" || fact.eventId !== proof.attackEventId || fact.resolutionId !== proof.attackResolutionId
    || fact.rootEventId !== proof.attackEventId || fact.actorId !== pending.holderId
    || !Array.isArray(fact.affectedPlayerIds) || fact.affectedPlayerIds.length !== 1 || fact.affectedPlayerIds[0] !== pending.targetId
    || typeof fact.frameId !== "string" || !fact.frameId || fact.parentFrameId !== undefined || !fact.identity
    || typeof fact.identity.interactionId !== "string" || !fact.identity.interactionId
    || typeof fact.identity.checkpointId !== "string" || !fact.identity.checkpointId
    || !Number.isSafeInteger(fact.identity.presentationRevision) || fact.identity.presentationRevision < 0
    || fact.identity.interactionId === identity.interactionId || fact.identity.rootFrameId !== fact.frameId
    || !Number.isSafeInteger(fact.order) || fact.order < 0
    || facts.filter((other) => other.eventId === fact.eventId).length !== 1) return false;

  const attacks = candidate.timeline.filter((event) => event.id === proof.attackEventId);
  const attack = attacks[0];
  if (attacks.length !== 1 || (attack.type !== "card" && attack.type !== "cards") || attack.action !== "play"
    || attack.presentation === false || attack.privateToPlayerId !== undefined || attack.actorId !== pending.holderId
    || attack.resolutionId !== proof.attackResolutionId || attack.publicSequence !== fact.order
    || !("borrowedSwordFollowUp" in attack)) return false;
  const timelineProof = parsePublicBorrowedSwordFollowUp(attack.borrowedSwordFollowUp);
  if (!timelineProof || !sameProof(proof, timelineProof)) return false;
  const physical = attack.type === "card" ? [attack.card] : attack.cards;
  if (physical.length !== ids.length || physical.some((card, index) => !sameCard(card, held[index][0]))
    || candidate.myHand.some((card) => ids.includes(card.id))) return false;

  const effects = attack.publicCardEffects ?? [];
  if (!Array.isArray(effects)) return false;
  if (submission.providerId === "card") return attack.type === "card" && attack.playedAs === undefined
    && physical[0].kind === "Attack" && effects.length === 0;
  if (attack.playedAs !== "attack" || effects.length !== 1) return false;
  const effect = effects[0];
  if (!effect || effect.semantics !== "PROVEN" || effect.effectClass !== "CONVERSION" || effect.effectId !== submission.providerId
    || effect.eventId !== proof.attackEventId || effect.activationOwnerId !== pending.holderId
    || effect.targetId !== pending.targetId || effect.resultingCardKind !== "Attack" || effect.outcome !== "AS_ATTACK"
    || !Array.isArray(effect.materials) || effect.materials.length !== ids.length
    || effect.materials.some((material: PresentationPublicCardEffectMaterial, index: number) => !material
      || material.cardId !== ids[index] || material.ownerId !== pending.holderId
      || material.fromZone !== "HAND" || material.toZone !== "DISCARD")) return false;
  if (submission.providerId !== "serpent_spear_attack") return effect.attackContext === undefined;
  const context = effect.attackContext;
  return effect.rootEventId === link.eventId && effect.rootResolutionId === link.resolutionId
    && context?.kind === "BORROWED_SWORD" && context.providerId === pending.holderId && context.semanticActorId === pending.holderId
    && context.borrowerId === pending.sourceId && context.holderId === pending.holderId && context.targetId === pending.targetId
    && context.borrowedSwordEventId === link.eventId && context.borrowedSwordResolutionId === link.resolutionId
    && context.borrowedSwordCardId === root.card.id;
}

function matchesSubmission(proof: PublicBorrowedSwordFollowUp, borrower: string, holder: string, target: string,
  submission: BorrowedSwordAttackSubmission): boolean {
  return proof.borrowerId === borrower && proof.holderId === holder && proof.forcedTargetId === target
    && proof.providerId === submission.providerId && proof.materials.length === submission.cardIds.length
    && proof.materials.every((material, index) => material.cardId === submission.cardIds[index]
      && material.ownerId === holder && material.fromZone === "HAND" && material.toZone === "DISCARD");
}

function sameProof(left: PublicBorrowedSwordFollowUp, right: PublicBorrowedSwordFollowUp): boolean {
  return left.borrowedSwordEventId === right.borrowedSwordEventId && left.borrowedSwordResolutionId === right.borrowedSwordResolutionId
    && left.borrowedSwordCardId === right.borrowedSwordCardId && left.attackEventId === right.attackEventId
    && left.attackResolutionId === right.attackResolutionId && left.borrowerId === right.borrowerId
    && left.holderId === right.holderId && left.forcedTargetId === right.forcedTargetId && left.providerId === right.providerId
    && left.materials.length === right.materials.length && left.materials.every((material, index) => material.cardId === right.materials[index].cardId);
}

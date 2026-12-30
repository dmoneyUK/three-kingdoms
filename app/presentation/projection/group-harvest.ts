import { CARD_DEFINITIONS } from "../../../game/cards";
import { PUBLIC_H4_CARD_KIND_REFERENCES } from "../../../game/public-h4-copy";
import { derivePublicNegationNarration, type PublicActivityPlayer, type PublicNegationNarration } from "../../../game/public-activity";
import type {
  PresentationSnapshot,
  PresentationSnapshotBumperHarvestProgress,
  PresentationSnapshotBumperHarvestSettlement,
  PresentationSnapshotGroupParticipantProgress,
  PresentationSnapshotGroupProgress,
  PresentationSnapshotGroupSettlement,
  PresentationSnapshotOathRecipientScope,
} from "../../../game/presentation-snapshot";
import type { ReactionChainView } from "../../../game/presentation-client";
import { publicPlayCardFaceReferenceForFact } from "./public-play-card-reference";
import type { Card } from "../../../game/model";
import type { GameEvent } from "../../room-session/room-contracts";

export type GroupHarvestPlayerProjection = Pick<PublicActivityPlayer, "id" | "name">;
type RootOriginProjection = {
  frameId: string;
  stage: string | null;
  effect: string;
  sourceId: string | null;
  targetIds: readonly string[];
} | null;

export type OathSimultaneousRootCandidate = {
  scope: PresentationSnapshotOathRecipientScope;
  chain: NonNullable<PresentationSnapshot["reactionChain"]>;
  rootEvent: Extract<GameEvent, { type: "card" }>;
  source: GroupHarvestPlayerProjection;
  recipients: { playerId: string; playerName: string }[];
  responses: Array<{
    index: number;
    ordinal: number;
    eventId: string;
    actorId: string;
    actorName: string;
    cardFace: Card;
    cardLabel: string;
    ariaLabel: string;
    counterTarget: { kind: "ROOT" } | { kind: "RESPONSE"; index: number };
  }>;
};

export function projectOathSimultaneousRootCandidate(input: {
  scope: PresentationSnapshotOathRecipientScope | null;
  chain: PresentationSnapshot["reactionChain"];
  hasInteraction: boolean;
  stage: string | null;
  interactionId: string | null;
  rootFrameId: string | null;
  activeFrameId: string | null;
  checkpointId: string | null;
  presentationRevision: number | null;
  sourceId: string | null;
  timeline: readonly GameEvent[];
  players: readonly GroupHarvestPlayerProjection[];
}): OathSimultaneousRootCandidate | null {
  const { scope, chain } = input;
  if (!input.hasInteraction || input.stage !== "NEGATION" || !scope || !chain
    || scope.semantics !== "PROVEN" || scope.cardKind !== "Oath"
    || scope.interactionId !== input.interactionId
    || scope.rootFrameId !== input.rootFrameId || scope.activeFrameId !== input.activeFrameId
    || scope.checkpointId !== input.checkpointId || scope.presentationRevision !== input.presentationRevision
    || scope.sourceId !== input.sourceId || scope.effectState !== (chain.nodes.length % 2 === 0 ? "ACTIVE" : "BLOCKED")
    || chain.semantics !== "PROVEN" || chain.rootCard !== null
    || chain.interactionId !== scope.interactionId || chain.frameId !== scope.activeFrameId
    || !Array.isArray(scope.recipientIds) || !scope.recipientIds.length
    || new Set(scope.recipientIds).size !== scope.recipientIds.length
    || !Array.isArray(chain.nodes) || !Array.isArray(chain.publicNodeEventLinks)
    || chain.publicNodeEventLinks.length !== chain.nodes.length) return null;
  const rootMatches = input.timeline.filter((event) => event.id === scope.rootEventId);
  if (rootMatches.length !== 1) return null;
  const rootEvent = rootMatches[0];
  if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
    || rootEvent.playedAs !== undefined || rootEvent.card?.kind !== "Oath"
    || rootEvent.resolutionId !== scope.rootResolutionId || !rootEvent.card.id) return null;
  const source = input.players.find((player) => player.id === scope.sourceId);
  if (!source?.name || rootEvent.player !== source.name) return null;
  const recipients = scope.recipientIds.flatMap<{ playerId: string; playerName: string }>((playerId) => {
    const player = input.players.find((candidate) => candidate.id === playerId);
    return player?.name ? [{ playerId, playerName: player.name }] : [];
  });
  if (recipients.length !== scope.recipientIds.length) return null;
  const responseEventIds = new Set([rootEvent.id]);
  const responseCardIds = new Set([rootEvent.card.id]);
  const responses = chain.nodes.flatMap<OathSimultaneousRootCandidate["responses"][number]>((node, index) => {
    const link = chain.publicNodeEventLinks?.[index];
    const matches = link ? input.timeline.filter((event) => event.id === link.eventId) : [];
    const event = matches.length === 1 ? matches[0] : null;
    const actor = input.players.find((player) => player.id === node.actorId);
    if (!link || link.nodeId !== node.nodeId || !event || !actor?.name
      || node.causedByNodeId !== (index === 0 ? null : chain.nodes[index - 1]?.nodeId)
      || event.type !== "card" || event.action !== "play" || event.presentation === false || event.privateToPlayerId
      || event.playedAs !== undefined || event.card?.kind !== "Negation"
      || event.resolutionId !== link.resolutionId || event.id === rootEvent.id
      || event.resolutionId === scope.rootResolutionId || event.player !== actor.name || !event.card.id
      || responseEventIds.has(event.id) || responseCardIds.has(event.card.id)
      || chain.publicNodeEventLinks?.slice(0, index).some((previous) => previous.eventId === event.id || previous.resolutionId === event.resolutionId)) return [];
    responseEventIds.add(event.id);
    responseCardIds.add(event.card.id);
    return [{
      index,
      ordinal: index + 1,
      eventId: event.id,
      actorId: actor.id,
      actorName: actor.name,
      cardFace: event.card,
      cardLabel: "NEGATION",
      ariaLabel: `${actor.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} to counter ${index === 0
        ? PUBLIC_H4_CARD_KIND_REFERENCES.Oath : `${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} ${index}`}`,
      counterTarget: index === 0 ? { kind: "ROOT" } : { kind: "RESPONSE", index: index - 1 },
    }];
  });
  if (responses.length !== chain.nodes.length) return null;
  return {
    scope,
    chain,
    rootEvent,
    source,
    recipients,
    responses,
  };
}

/** Oath has simultaneous recoveries, not an ordered group settlement. */
export function projectOathRecoveryCandidate(input: {
  snapshot: PresentationSnapshot | null;
  timeline: readonly GameEvent[];
  players: readonly GroupHarvestPlayerProjection[];
}) {
  const facts = [...(input.snapshot?.publicEventFacts ?? []), ...(input.snapshot?.retainedPublicEventFacts ?? [])];
  const matches = facts.filter(fact => fact.category === "EFFECT_APPLIED"
    && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
    && fact.committedOutcome?.source.kind === "card" && fact.committedOutcome.source.label === CARD_DEFINITIONS.Oath.name);
  if (matches.length !== 1) return null;
  const fact = matches[0], outcome = fact.committedOutcome!;
  if (!fact.rootEventId || !fact.actorId || !fact.frameId || fact.parentFrameId
    || fact.identity.rootFrameId !== fact.frameId || outcome.semantics !== "PROVEN" || outcome.visibility !== "PUBLIC"
    || outcome.eventId !== fact.eventId || outcome.rootEventId !== fact.rootEventId || outcome.frameId !== fact.frameId
    || outcome.parentFrameId || outcome.category !== fact.category || outcome.actorId !== fact.actorId
    || outcome.identity.interactionId !== fact.identity.interactionId || outcome.identity.rootFrameId !== fact.frameId
    || outcome.identity.presentationRevision > fact.identity.presentationRevision
    || !outcome.changes.length || outcome.changes.length !== fact.affectedPlayerIds.length
    || outcome.changes.length !== outcome.affectedPlayerIds.length) return null;
  const recipientIds = outcome.changes.flatMap(change => change.kind === "HP_RECOVERED" && change.amount === 1 ? [change.playerId] : []);
  const sameSet = (ids: readonly string[]) => ids.length === recipientIds.length && new Set(ids).size === ids.length
    && recipientIds.every(id => ids.includes(id));
  if (new Set(recipientIds).size !== outcome.changes.length || !sameSet(fact.affectedPlayerIds)
    || !sameSet(outcome.affectedPlayerIds)) return null;
  const roots = input.timeline.filter(event => event.id === fact.rootEventId);
  const results = input.timeline.filter(event => event.id === fact.eventId);
  if (roots.length !== 1 || results.length !== 1) return null;
  const root = roots[0], result = results[0], proof = result.publicFact, committed = proof?.committedIdentity;
  const source = input.players.find(player => player.id === fact.actorId);
  if (!source?.name || root.type !== "card" || root.action !== "play" || root.presentation === false || root.privateToPlayerId
    || root.playedAs !== undefined || root.card?.kind !== "Oath" || !root.card.id || !root.resolutionId || root.player !== source.name
    || result.type !== "message" || result.presentation === false || result.privateToPlayerId || result.finalResult !== true
    || result.resolutionId !== root.resolutionId || proof?.semantics !== "PROVEN" || proof.visibility !== "PUBLIC"
    || proof.category !== fact.category || proof.rootEventId !== root.id || proof.frameId !== fact.frameId
    || proof.parentFrameId || proof.actorId !== source.id || !proof.affectedPlayerIds || !sameSet(proof.affectedPlayerIds)
    || proof.committedOutcome?.source.kind !== "card" || proof.committedOutcome.source.label !== outcome.source.label
    || proof.committedOutcome.changes.length !== recipientIds.length
    || !sameSet(proof.committedOutcome.changes.flatMap(change => change.kind === "HP_RECOVERED" && change.amount === 1 ? [change.playerId] : [])) || !committed
    || committed.interactionId !== outcome.identity.interactionId || committed.rootFrameId !== fact.frameId
    || committed.checkpointId !== outcome.identity.checkpointId || committed.presentationRevision !== outcome.identity.presentationRevision) return null;
  const recipients = recipientIds.map(id => input.players.find(player => player.id === id));
  if (recipients.some(player => !player?.name)) return null;
  const latest = !facts.some(other => other.order > fact.order)
    && !input.timeline.some(event => (event.publicSequence ?? -1) > fact.order && event.presentation !== false
      && (event.type === "card" && event.action === "play" || Boolean(event.publicFact)));
  return { root, source, fact, recipientIds, recipients: recipients as GroupHarvestPlayerProjection[], latest };
}
export type BumperHarvestRootCandidate = {
  progress: PresentationSnapshotBumperHarvestProgress;
  rootEvent: Extract<GameEvent, { type: "card" }>;
  source: GroupHarvestPlayerProjection;
  targets: Array<PresentationSnapshotBumperHarvestProgress["participants"][number] & { playerName: string }>;
  responses: Array<{
    index: number;
    ordinal: number;
    eventId: string;
    actorId: string;
    actorName: string;
    cardFace: Card;
    cardLabel: string;
    ariaLabel: string;
    counterTarget: { kind: "ORDERED_TARGET_EFFECT"; targetId: string } | { kind: "RESPONSE"; index: number };
  }>;
  publicResponseHistory: Array<{ eventId: string; ordinal: number; actorId: string; actorName: string; cardFace: Card; ariaLabel: string }>;
  isNegationScene: boolean;
  currentParticipantIsProven: boolean;
  negationProofIsValid: boolean;
};

export function projectBumperHarvestRootCandidate(input: {
  progress: PresentationSnapshotBumperHarvestProgress | null;
  validatedProgress: PresentationSnapshotBumperHarvestProgress | null;
  stage: string | null;
  continuityRelation: string;
  hasInteraction: boolean;
  interactionId: string | null;
  rootFrameId: string | null;
  activeFrameId: string | null;
  checkpointId: string | null;
  presentationRevision: number | null;
  sourceId: string | null;
  currentParticipantId: string | null;
  snapshotInteraction: {
    targetIds: readonly string[];
    rootOrigin?: { frameId: string; effect: string; targetIds: readonly string[] } | null;
    decisionActorId: string | null;
    activeResolverId: string | null;
  } | null;
  reactionChain: PresentationSnapshot["reactionChain"];
  timeline: readonly GameEvent[];
  players: readonly GroupHarvestPlayerProjection[];
}): BumperHarvestRootCandidate | null {
  const progress = input.progress;
  const isSequentialScene = input.stage === "SEQUENTIAL_CHOICE"
    && input.continuityRelation === "ROOT_FRAME"
    && progress?.activeFrameId === progress?.rootFrameId;
  const isNegationScene = input.stage === "NEGATION"
    && input.continuityRelation === "CHILD_FRAME"
    && progress?.activeFrameId !== progress?.rootFrameId;
  if (!input.hasInteraction || (!isSequentialScene && !isNegationScene)
    || !progress || progress.semantics !== "PROVEN"
    || progress.interactionId !== input.interactionId
    || progress.rootFrameId !== input.rootFrameId
    || progress.activeFrameId !== input.activeFrameId
    || progress.checkpointId !== input.checkpointId
    || progress.presentationRevision !== input.presentationRevision
    || progress.sourceId !== input.sourceId
    || !progress.rootEventId || !progress.rootResolutionId || !progress.rootCardId
    || !progress.targetIds.length || progress.targetIds.length !== progress.participants.length
    || new Set(progress.targetIds).size !== progress.targetIds.length) return null;

  const expectedTargetIds = isSequentialScene ? input.snapshotInteraction?.targetIds : input.snapshotInteraction?.rootOrigin?.targetIds;
  if (!expectedTargetIds || expectedTargetIds.length !== progress.targetIds.length
    || progress.targetIds.some((targetId, index) => targetId !== expectedTargetIds[index])
    || isSequentialScene && progress.currentEffectState !== undefined
    || isNegationScene && (input.snapshotInteraction?.rootOrigin?.frameId !== progress.rootFrameId
      || input.snapshotInteraction.rootOrigin.effect !== "BumperHarvest"
      || input.snapshotInteraction.decisionActorId !== null || input.snapshotInteraction.activeResolverId !== null
      || progress.currentEffectState !== "ACTIVE" && progress.currentEffectState !== "BLOCKED")) return null;

  const currentParticipants = progress.participants.filter(({ status }) => status === "CURRENT");
  const participantOrderIsValid = progress.participants.every((participant, index) =>
    participant.playerId === progress.targetIds[index] && participant.order === index + 1);
  const validStatuses = new Set(["PENDING", "CURRENT", "RESOLVED", "NO_LONGER_APPLICABLE"]);
  const participantStatesAreValid = progress.participants.every((participant) => validStatuses.has(participant.status)
    && (participant.status === "RESOLVED"
      ? participant.outcome === "CHOSE_CARD" || participant.outcome === "NEGATED"
      : participant.outcome === undefined));
  if (!participantOrderIsValid || !participantStatesAreValid) return null;
  const currentParticipantIsProven = Boolean(input.validatedProgress && progress.currentParticipantId
    && input.validatedProgress.currentParticipantId === progress.currentParticipantId
    && progress.currentParticipantId === input.currentParticipantId
    && currentParticipants.length === 1
    && currentParticipants[0].playerId === progress.currentParticipantId);

  const rootMatches = input.timeline.filter((event) => event.id === progress.rootEventId);
  if (rootMatches.length !== 1) return null;
  const rootEvent = rootMatches[0];
  if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
    || rootEvent.playedAs !== undefined || rootEvent.card?.kind !== "BumperHarvest"
    || rootEvent.card.id !== progress.rootCardId || rootEvent.resolutionId !== progress.rootResolutionId) return null;
  const source = input.players.find((player) => player.id === progress.sourceId);
  if (!source?.name || rootEvent.player !== source.name) return null;
  const targets = progress.participants.flatMap<BumperHarvestRootCandidate["targets"][number]>((participant) => {
    const player = input.players.find((candidate) => candidate.id === participant.playerId);
    return player?.name ? [{ ...participant, playerName: player.name }] : [];
  });
  if (targets.length !== progress.participants.length) return null;

  const publicResponseHistory: BumperHarvestRootCandidate["publicResponseHistory"] = [];
  const historyEventIds = new Set<string>();
  const historyCardIds = new Set<string>();
  let responseHistoryIsValid = true;
  for (const response of progress.publicNegationResponses ?? []) {
    const matches = input.timeline.filter((event) => event.id === response.eventId);
    const event = matches.length === 1 ? matches[0] : null;
    const actor = input.players.find((player) => player.id === response.actorId);
    if (response.semantics !== "PROVEN" || response.interactionId !== progress.interactionId
      || response.rootFrameId !== progress.rootFrameId || response.rootEventId !== progress.rootEventId
      || response.rootResolutionId !== progress.rootResolutionId || response.rootCardId !== progress.rootCardId
      || response.parentFrameId !== progress.rootFrameId || !progress.targetIds.includes(response.effectParticipantId)
      || response.order !== publicResponseHistory.length + 1 || !actor?.name || !event
      || event.type !== "card" || event.action !== "play" || event.presentation === false || event.privateToPlayerId
      || event.playedAs !== undefined || event.card?.kind !== "Negation" || event.card.id !== response.cardId
      || event.player !== actor.name || event.resolutionId !== response.resolutionId
      || historyEventIds.has(response.eventId) || historyCardIds.has(response.cardId)) {
      responseHistoryIsValid = false;
      break;
    }
    historyEventIds.add(response.eventId);
    historyCardIds.add(response.cardId);
    publicResponseHistory.push({
      eventId: event.id,
      ordinal: response.order,
      actorId: actor.id,
      actorName: actor.name,
      cardFace: event.card,
      ariaLabel: `${actor.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} during ${PUBLIC_H4_CARD_KIND_REFERENCES.BumperHarvest}.`,
    });
  }
  if (!responseHistoryIsValid) publicResponseHistory.length = 0;

  let responses: BumperHarvestRootCandidate["responses"] = [];
  let negationProofIsValid = false;
  if (isNegationScene) {
    const chain = input.reactionChain;
    const validChain = Boolean(chain && chain.semantics === "PROVEN" && chain.rootCard === null
      && chain.interactionId === progress.interactionId && chain.frameId === progress.activeFrameId
      && Array.isArray(chain.nodes) && Array.isArray(chain.publicNodeEventLinks)
      && chain.publicNodeEventLinks.length === chain.nodes.length
      && progress.currentEffectState === (chain.nodes.length % 2 === 0 ? "ACTIVE" : "BLOCKED"));
    if (validChain && chain) negationProofIsValid = true;
    // The separately proven root remains visible when participant identity is
    // stale. Effect-response attribution is withheld until both proofs agree.
    if (validChain && chain && currentParticipantIsProven && progress.currentParticipantId) {
      const currentParticipantId = progress.currentParticipantId;
      const responseEventIds = new Set([rootEvent.id]);
      const responseCardIds = new Set([rootEvent.card.id]);
      const mapped = chain.nodes.flatMap<BumperHarvestRootCandidate["responses"][number]>((node, index) => {
        const link = chain.publicNodeEventLinks?.[index];
        const matches = link ? input.timeline.filter((event) => event.id === link.eventId) : [];
        const event = matches.length === 1 ? matches[0] : null;
        const actor = input.players.find((player) => player.id === node.actorId);
        const previousNodeId = index === 0 ? null : chain.nodes[index - 1]?.nodeId;
        if (!link || link.nodeId !== node.nodeId
          || node.frameId !== progress.activeFrameId
          || node.causedByNodeId !== previousNodeId || !event || !actor?.name
          || event.type !== "card" || event.action !== "play" || event.presentation === false || event.privateToPlayerId
          || event.playedAs !== undefined || event.card?.kind !== "Negation"
          || !link.eventId || !link.resolutionId || !event.card.id || event.player !== actor.name
          || event.id === rootEvent.id || event.resolutionId !== link.resolutionId
          || responseEventIds.has(event.id) || responseCardIds.has(event.card.id)
          || chain.publicNodeEventLinks?.slice(0, index).some((previous) => previous.eventId === event.id || previous.resolutionId === event.resolutionId)) return [];
        responseEventIds.add(event.id);
        responseCardIds.add(event.card.id);
        return [{
          index,
          ordinal: index + 1,
          eventId: event.id,
          actorId: actor.id,
          actorName: actor.name,
          cardFace: event.card,
          cardLabel: "NEGATION",
          ariaLabel: `${actor.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} to counter ${index === 0
            ? `${PUBLIC_H4_CARD_KIND_REFERENCES.BumperHarvest}'s effect on ${input.players.find((player) => player.id === progress.currentParticipantId)?.name ?? "the current participant"}`
            : `${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} ${index}`}`,
          counterTarget: index === 0
            ? { kind: "ORDERED_TARGET_EFFECT", targetId: currentParticipantId }
            : { kind: "RESPONSE", index: index - 1 },
        }];
      });
      if (mapped.length !== chain.nodes.length) return null;
      responses = mapped;
    }
  } else if (progress.currentEffectState !== undefined || input.reactionChain !== null) {
    return null;
  }

  return {
    progress,
    rootEvent,
    source,
    targets,
    responses,
    publicResponseHistory,
    isNegationScene,
    currentParticipantIsProven,
    negationProofIsValid,
  };
}

export function projectHarvestEffectRecipient(candidate: BumperHarvestRootCandidate | null, stage: string | null): {
  participantId: string;
  participantName: string;
} | null {
  if (stage !== "NEGATION") return null;
  const participantId = candidate?.currentParticipantIsProven && candidate.negationProofIsValid
    ? candidate.progress.currentParticipantId
    : null;
  const currentParticipants = participantId
    ? candidate?.targets.filter((target) => target.playerId === participantId && target.status === "CURRENT") ?? []
    : [];
  return participantId && currentParticipants.length === 1
    ? { participantId, participantName: currentParticipants[0].playerName }
    : null;
}

export function deriveHarvestPublicNarration(input: {
  candidate: BumperHarvestRootCandidate | null;
  snapshot: PresentationSnapshot | null;
  players: readonly PublicActivityPlayer[];
  timeline: readonly GameEvent[];
}): PublicNegationNarration | null {
  return input.candidate
    ? derivePublicNegationNarration({
      snapshot: input.snapshot,
      players: input.players,
      rootEventId: input.candidate.rootEvent.id,
      publicCardFaceReferenceForFact: (fact) => publicPlayCardFaceReferenceForFact(fact, input.timeline),
    })
    : null;
}

export type HalberdOrderedRootCandidate = {
  group: PresentationSnapshotGroupProgress;
  rootProof: NonNullable<PresentationSnapshotGroupProgress["orderedAttackRoot"]>;
  rootEvent: Extract<GameEvent, { type: "card" }>;
  source: GroupHarvestPlayerProjection;
  targets: Array<PresentationSnapshotGroupProgress["participants"][number] & { playerName: string }>;
};

export function projectHalberdOrderedRootCandidate(input: {
  group: PresentationSnapshotGroupProgress | null;
  rootOrigin: RootOriginProjection;
  stage: string | null;
  continuityRelation: string;
  hasInteraction: boolean;
  interactionId: string | null;
  rootFrameId: string | null;
  activeFrameId: string | null;
  checkpointId: string | null;
  presentationRevision: number | null;
  sourceId: string | null;
  currentParticipantId: string | null;
  timeline: readonly GameEvent[];
  players: readonly GroupHarvestPlayerProjection[];
}): HalberdOrderedRootCandidate | null {
  const group = input.group;
  const rootProof = group?.orderedAttackRoot;
  const isRootResponse = input.stage === "GROUP_RESOLUTION" && input.continuityRelation === "ROOT_FRAME";
  const isChildDying = input.stage === "DYING" && input.continuityRelation === "CHILD_FRAME";
  if (!input.hasInteraction || (!isRootResponse && !isChildDying)
    || !group || group.cardKind !== "SkyPiercingHalberdAttack" || group.resolutionSemantics !== "ORDERED"
    || group.interactionId !== input.interactionId
    || group.groupFrameId !== input.rootFrameId
    || group.activeFrameId !== input.activeFrameId
    || group.checkpointId !== input.checkpointId
    || group.presentationRevision !== input.presentationRevision
    || group.currentParticipantId !== input.currentParticipantId
    || !input.sourceId || !rootProof
    || rootProof.semantics !== "PROVEN" || rootProof.relation !== "ORDERED_ATTACK_ROOT"
    || rootProof.cardKind !== "Attack" || rootProof.resolutionSemantics !== "ORDERED"
    || rootProof.interactionId !== group.interactionId || rootProof.groupFrameId !== group.groupFrameId
    || rootProof.sourceId !== input.sourceId
    || rootProof.targetIds.length !== group.targetIds.length
    || rootProof.targetIds.some((targetId, index) => targetId !== group.targetIds[index])) return null;

  if (input.rootOrigin && (input.rootOrigin.frameId !== group.groupFrameId
    || input.rootOrigin.stage !== "GROUP_RESOLUTION"
    || input.rootOrigin.effect !== "SkyPiercingHalberdAttack"
    || input.rootOrigin.sourceId !== input.sourceId
    || input.rootOrigin.targetIds.length !== group.targetIds.length
    || input.rootOrigin.targetIds.some((targetId, index) => targetId !== group.targetIds[index]))) return null;

  const activeStatus = isChildDying ? "PAUSED" : "CURRENT";
  const activeParticipants = group.participants.filter(({ status }) => status === "CURRENT" || status === "PAUSED");
  if (!group.targetIds.length || group.targetIds.length !== group.participants.length
    || new Set(group.targetIds).size !== group.targetIds.length
    || activeParticipants.length !== 1 || activeParticipants[0]?.status !== activeStatus
    || activeParticipants[0]?.playerId !== group.currentParticipantId
    || group.participants.some((participant, index) => participant.playerId !== group.targetIds[index]
      || participant.order !== index + 1)) return null;

  const rootEvents = input.timeline.filter((event) => event.id === rootProof.rootEventId);
  if (rootEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
    || rootEvent.id !== rootProof.rootEventId || rootEvent.resolutionId !== rootProof.rootEventResolutionId
    || rootEvent.card?.id !== rootProof.rootCardId || rootEvent.card.kind !== rootProof.physicalCardKind
    || rootEvent.playedAs !== rootProof.playedAs) return null;
  const source = input.players.find((player) => player.id === rootProof.sourceId);
  if (!source?.name || rootEvent.player !== source.name) return null;
  const targets = group.participants.flatMap<HalberdOrderedRootCandidate["targets"][number]>((participant) => {
    const player = input.players.find(({ id }) => id === participant.playerId);
    return player?.name ? [{ ...participant, playerName: player.name }] : [];
  });
  if (targets.length !== group.participants.length) return null;
  return { group, rootProof, rootEvent, source, targets };
}

export type GroupTargetBranchCandidate = {
  group: PresentationSnapshotGroupProgress & { cardKind: "RainingArrows" | "BarbarianInvasion" };
  rootEvent: Extract<GameEvent, { type: "card" }>;
  source: GroupHarvestPlayerProjection;
  targets: Array<PresentationSnapshotGroupProgress["participants"][number] & { playerName: string }>;
  groupTargetEffectScope: NonNullable<ReactionChainView["groupTargetEffectScope"]> | null;
  responses: Array<{
    index: number;
    ordinal: number;
    eventId: string;
    actorId: string;
    actorName: string;
    cardFace: Card;
    cardLabel: string;
    ariaLabel: string;
    counterTarget: { kind: "GROUP_TARGET_EFFECT"; targetId: string } | { kind: "RESPONSE"; index: number };
  }>;
  responseHistory: Array<{ eventId: string; ordinal: number; actorId: string; actorName: string; cardFace: Card; cardLabel: string; ariaLabel: string }>;
};

export function projectGroupTargetBranchCandidate(input: {
  group: PresentationSnapshotGroupProgress | null;
  rootOrigin: RootOriginProjection;
  stage: string | null;
  continuityRelation: string;
  hasInteraction: boolean;
  interactionId: string | null;
  rootFrameId: string | null;
  activeFrameId: string | null;
  checkpointId: string | null;
  presentationRevision: number | null;
  sourceId: string | null;
  currentParticipantId: string | null;
  groupParticipantProgress: readonly PresentationSnapshotGroupParticipantProgress[];
  negationChain: ReactionChainView | null;
  publicEventFacts: readonly PresentationSnapshot["publicEventFacts"][number][];
  timeline: readonly GameEvent[];
  players: readonly GroupHarvestPlayerProjection[];
}): GroupTargetBranchCandidate | null {
  const group = input.group;
  const rootOrigin = input.rootOrigin;
  const isRootGroupScene = input.stage === "GROUP_RESOLUTION" && input.continuityRelation === "ROOT_FRAME";
  const negationChain = input.stage === "NEGATION" ? input.negationChain : null;
  const groupTargetEffectScope = negationChain?.groupTargetEffectScope ?? null;
  const isGroupNegationScene = input.stage === "NEGATION"
    && input.continuityRelation === "SAME_FRAME"
    && groupTargetEffectScope !== null;
  const isGroupChildScene = Boolean(input.continuityRelation === "CHILD_FRAME"
    && group && rootOrigin
    && rootOrigin.frameId === group.groupFrameId
    && rootOrigin.stage === "GROUP_RESOLUTION"
    && rootOrigin.effect === group.cardKind
    && rootOrigin.sourceId);
  const groupSourceId = isGroupChildScene ? rootOrigin?.sourceId ?? input.sourceId : input.sourceId;
  if (!input.hasInteraction || (!isRootGroupScene && !isGroupNegationScene && !isGroupChildScene)
    || !group || group.resolutionSemantics !== "GROUP") return null;
  if (group.cardKind !== "RainingArrows" && group.cardKind !== "BarbarianInvasion") return null;
  const groupCardKind = group.cardKind;
  const provenGroup = { ...group, cardKind: groupCardKind };
  if (group.interactionId !== input.interactionId
    || group.groupFrameId !== input.rootFrameId
    || group.activeFrameId !== input.activeFrameId
    || group.checkpointId !== input.checkpointId
    || group.presentationRevision !== input.presentationRevision
    || (isRootGroupScene && group.currentParticipantId !== input.currentParticipantId)
    || !groupSourceId) return null;

  if (rootOrigin && (rootOrigin.frameId !== group.groupFrameId || rootOrigin.stage !== "GROUP_RESOLUTION"
    || rootOrigin.effect !== group.cardKind || rootOrigin.sourceId !== groupSourceId
    || !rootOrigin.sourceId || rootOrigin.targetIds.length !== group.targetIds.length
    || rootOrigin.targetIds.some((targetId, index) => targetId !== group.targetIds[index]))) return null;

  if (isGroupNegationScene && (!negationChain?.visible
    || negationChain.interactionId !== group.interactionId
    || !negationChain.root || negationChain.root.cardKind !== null
    || negationChain.root?.source.id !== groupSourceId
    || !negationChain.root.source.known
    || negationChain.root.targets.length !== group.targetIds.length
    || negationChain.root.targets.some((target, index) => target.id !== group.targetIds[index])
    || negationChain.rootEffectState !== null
    || groupTargetEffectScope?.interactionId !== group.interactionId
    || groupTargetEffectScope.groupFrameId !== group.groupFrameId
    || groupTargetEffectScope.activeFrameId !== group.activeFrameId
    || groupTargetEffectScope.checkpointId !== group.checkpointId
    || groupTargetEffectScope.presentationRevision !== group.presentationRevision
    || groupTargetEffectScope.sourceId !== groupSourceId
    || groupTargetEffectScope.cardKind !== group.cardKind
    || groupTargetEffectScope.targetId !== group.currentParticipantId
    || !group.targetIds.includes(groupTargetEffectScope.targetId))) return null;

  const participants = group.participants;
  const activeParticipants = participants.filter(({ status }) => status === "CURRENT" || status === "PAUSED");
  if (!group.targetIds.length || group.targetIds.length !== participants.length
    || input.groupParticipantProgress.length !== participants.length
    || activeParticipants.length !== 1
    || activeParticipants[0]?.playerId !== group.currentParticipantId
    || activeParticipants[0]?.status !== (isGroupChildScene ? "PAUSED" : "CURRENT")
    || participants.some((participant, index) => participant.playerId !== group.targetIds[index]
      || participant.order !== index + 1
      || participant.playerId !== input.groupParticipantProgress[index]?.playerId
      || participant.status !== input.groupParticipantProgress[index]?.status
      || participant.outcome !== input.groupParticipantProgress[index]?.outcome)) return null;

  const rootProof = group.rootCardProof;
  if (!rootProof || rootProof.semantics !== "PROVEN" || rootProof.interactionId !== group.interactionId
    || rootProof.groupFrameId !== group.groupFrameId || rootProof.sourceId !== groupSourceId
    || rootProof.cardKind !== group.cardKind || rootProof.targetIds.length !== group.targetIds.length
    || rootProof.targetIds.some((targetId, index) => targetId !== group.targetIds[index])) return null;
  const rootEvents = input.timeline.filter((event) => event.id === rootProof.rootEventId);
  if (rootEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
    || rootEvent.playedAs !== undefined || rootEvent.card?.kind !== group.cardKind
    || rootEvent.card.id !== rootProof.rootCardId || rootEvent.resolutionId !== rootProof.rootEventResolutionId) return null;

  const historyFacts = [...input.publicEventFacts]
    .filter((fact) => fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
      && fact.identity.interactionId === group.interactionId
      && fact.identity.rootFrameId === group.groupFrameId
      && fact.identity.presentationRevision <= group.presentationRevision
      && fact.frameId === group.groupFrameId
      && (!fact.rootEventId || fact.rootEventId === rootEvent.id)
      && fact.category === "CARD_PLAYED"
      && fact.effect?.kind === "card_play" && fact.effect.label === "Negation")
    .sort((left, right) => left.order - right.order);
  const responseHistory: GroupTargetBranchCandidate["responseHistory"] = [];
  const historyEventIds = new Set<string>([rootEvent.id]);
  const historyCardIds = new Set<string>([rootEvent.card.id]);
  let responseHistoryIsValid = true;
  for (const fact of historyFacts) {
    const matches = input.timeline.filter((event) => event.id === fact.eventId);
    const event = matches.length === 1 ? matches[0] : null;
    const actor = fact.actorId ? input.players.find((player) => player.id === fact.actorId) : null;
    if (!event || event.type !== "card" || event.action !== "play" || event.presentation === false
      || typeof event.privateToPlayerId === "string" || event.playedAs !== undefined
      || event.card?.kind !== "Negation" || !event.card.id || event.publicSequence !== fact.order
      || !fact.actorId || !actor?.name || event.actorId !== fact.actorId || event.player !== actor.name
      || event.resolutionId !== fact.resolutionId || !fact.frameId
      || historyEventIds.has(event.id) || historyCardIds.has(event.card.id)) {
      responseHistoryIsValid = false;
      break;
    }
    historyEventIds.add(event.id);
    historyCardIds.add(event.card.id);
    responseHistory.push({
      eventId: event.id,
      ordinal: responseHistory.length + 1,
      actorId: actor.id,
      actorName: actor.name,
      cardFace: event.card,
      cardLabel: "NEGATION",
      ariaLabel: `${actor.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} during ${PUBLIC_H4_CARD_KIND_REFERENCES[group.cardKind]}.`,
    });
  }
  if (!responseHistoryIsValid) responseHistory.length = 0;

  const responses: GroupTargetBranchCandidate["responses"] = [];
  if (isGroupNegationScene) {
    const chain = negationChain;
    const scope = groupTargetEffectScope;
    if (!chain || !scope) return null;
    const responseEventIds = new Set([rootEvent.id]);
    const responseCardIds = new Set([rootEvent.card.id]);
    const provenResponses = chain.negationNodes.flatMap<GroupTargetBranchCandidate["responses"][number]>((node, index) => {
      const responseMatches = node.eventId ? input.timeline.filter((event) => event.id === node.eventId) : [];
      const event = responseMatches.length === 1 ? responseMatches[0] : null;
      const expectedCounterTarget = index === 0
        ? node.counterTarget?.kind === "GROUP_TARGET_EFFECT" && node.counterTarget.targetId === scope.targetId
        : node.counterTarget?.kind === "NEGATION_NODE" && node.counterTarget.index === index - 1;
      const actor = node.actor.id ? input.players.find((player) => player.id === node.actor.id) : null;
      if (!node.eventId || !node.resolutionId || !node.actor.known || !actor?.name || !expectedCounterTarget || !event
        || event.type !== "card" || event.action !== "play" || event.presentation === false || event.privateToPlayerId
        || event.playedAs !== undefined || event.card?.kind !== "Negation"
        || !event.card.id || event.id !== node.eventId || event.resolutionId !== node.resolutionId
        || event.player !== actor.name || responseEventIds.has(event.id) || responseCardIds.has(event.card.id)) return [];
      responseEventIds.add(event.id);
      responseCardIds.add(event.card.id);
      return [{
        index,
        ordinal: index + 1,
        eventId: node.eventId,
        actorId: actor.id,
        actorName: actor.name,
        cardFace: event.card,
        cardLabel: "NEGATION",
        ariaLabel: `${actor.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} to counter ${index === 0
          ? `${PUBLIC_H4_CARD_KIND_REFERENCES[groupCardKind]} effect on ${input.players.find((player) => player.id === scope.targetId)?.name ?? "the proven target"}`
          : `${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} ${index}`}`,
        counterTarget: index === 0
          ? { kind: "GROUP_TARGET_EFFECT", targetId: scope.targetId }
          : { kind: "RESPONSE", index: index - 1 },
      }];
    });
    if (provenResponses.length !== chain.negationNodes.length) return null;
    responses.push(...provenResponses);
  }
  const source = input.players.find((player) => player.id === groupSourceId);
  if (!source?.name || rootEvent.player !== source.name) return null;
  const targets = participants.flatMap<GroupTargetBranchCandidate["targets"][number]>((participant) => {
    const player = input.players.find(({ id }) => id === participant.playerId);
    return player?.name ? [{ ...participant, playerName: player.name }] : [];
  });
  if (targets.length !== participants.length) return null;
  return {
    group: provenGroup,
    rootEvent,
    source,
    targets,
    groupTargetEffectScope: isGroupNegationScene ? groupTargetEffectScope : null,
    responses,
    responseHistory,
  };
}

export function deriveGroupTargetNegationNarration(candidate: GroupTargetBranchCandidate | null): PublicNegationNarration | null {
  if (!candidate) return null;
  const scope = candidate.groupTargetEffectScope;
  const depth = candidate.responses.length;
  const latest = candidate.responses.at(-1);
  if (!scope || !candidate.group.rootCardProof
    || scope.semantics !== "PROVEN" || scope.interactionId !== candidate.group.interactionId
    || scope.groupFrameId !== candidate.group.groupFrameId || scope.activeFrameId !== candidate.group.activeFrameId
    || scope.checkpointId !== candidate.group.checkpointId || scope.presentationRevision !== candidate.group.presentationRevision
    || scope.sourceId !== candidate.source.id || !candidate.group.targetIds.includes(scope.targetId)) return null;
  const targetMatches = candidate.targets.filter((target) => target.playerId === scope.targetId);
  const targetName = targetMatches.length === 1 ? targetMatches[0]?.playerName.trim() : "";
  const sourceName = candidate.source.name.trim();
  const rootLabel = CARD_DEFINITIONS[candidate.group.cardKind].name;
  const targetIndex = candidate.group.targetIds.indexOf(scope.targetId);
  const expectedEffectState = depth % 2 === 0 ? "ACTIVE" : "BLOCKED";
  if (!targetName || !sourceName || scope.effectState !== expectedEffectState) return null;

  if (depth === 0) {
    const hasCompletedPriorTarget = targetIndex > 0
      && candidate.group.participants.slice(0, targetIndex).every((participant) =>
        participant.status === "RESOLVED" || participant.status === "NO_LONGER_APPLICABLE");
    if (!hasCompletedPriorTarget || scope.effectState !== "ACTIVE") return null;
    const compactTarget = targetName.length <= 16 ? targetName : `Target ${targetIndex + 1}`;
    const headline = `${rootLabel} · ${compactTarget} · Negation open`;
    return {
      rootLabel,
      eventId: candidate.rootEvent.id,
      checkpointId: scope.checkpointId,
      phase: "WINDOW_OPEN",
      rootEffectState: scope.effectState,
      headline,
      compactHeadline: headline,
      supportingMessage: "",
      compactSupportingMessage: "",
      accessibleLabel: `CURRENT. Negation window open. ${rootLabel} effect is active for ${targetName}.`,
    };
  }
  if (!latest) return null;

  let headline: string;
  let compactHeadline: string;
  let supportingMessage: string;
  let compactSupportingMessage: string;
  if (depth === 1) {
    if (latest.counterTarget?.kind !== "GROUP_TARGET_EFFECT" || latest.counterTarget.targetId !== scope.targetId) return null;
    headline = `${latest.actorName}'s Negation counters ${rootLabel}.`;
    compactHeadline = `Negation → ${rootLabel} · T${targetIndex + 1} · ${scope.effectState}`;
    supportingMessage = `On ${targetName} · ${scope.effectState} · response open.`;
    compactSupportingMessage = "";
  } else {
    const previous = candidate.responses[depth - 2];
    if (!previous || latest.counterTarget?.kind !== "RESPONSE" || latest.counterTarget.index !== depth - 2) return null;
    headline = `${latest.actorName} counters ${previous.actorName}'s Negation.`;
    compactHeadline = `${latest.actorName} counters ${previous.actorName}'s Negation.`;
    supportingMessage = `${rootLabel} on ${targetName} · ${scope.effectState} · response open.`;
    compactSupportingMessage = `${rootLabel} · T${targetIndex + 1} ${scope.effectState} · open`;
  }
  return {
    rootLabel,
    eventId: latest.eventId,
    latestCommittedEventId: latest.eventId,
    checkpointId: scope.checkpointId,
    phase: "WINDOW_OPEN",
    rootEffectState: scope.effectState,
    headline,
    compactHeadline,
    supportingMessage,
    compactSupportingMessage,
    accessibleLabel: `CURRENT, response still open. ${headline} ${supportingMessage}`,
  };
}

export type GroupSettlementCandidate = {
  settlement: PresentationSnapshotGroupSettlement;
  rootEvent: Extract<GameEvent, { type: "card" }>;
  settlementEvent: Extract<GameEvent, { type: "message" }>;
  source: GroupHarvestPlayerProjection;
  targets: Array<PresentationSnapshotGroupSettlement["participants"][number] & { playerName: string }>;
  exiting: boolean;
};

export function projectGroupSettlementCandidate(input: {
  settlement: PresentationSnapshotGroupSettlement | null;
  timeline: readonly GameEvent[];
  players: readonly GroupHarvestPlayerProjection[];
  exiting: boolean;
}): GroupSettlementCandidate | null {
  const settlement = input.settlement;
  if (!settlement || settlement.semantics !== "PROVEN") return null;
  const rootEvents = input.timeline.filter((event) => event.id === settlement.rootEventId);
  const settlementEvents = input.timeline.filter((event) => event.id === settlement.eventId);
  if (rootEvents.length !== 1 || settlementEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  const settlementEvent = settlementEvents[0];
  if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
    || rootEvent.playedAs !== undefined || rootEvent.card?.kind !== settlement.cardKind
    || rootEvent.resolutionId !== settlement.rootResolutionId
    || settlementEvent.type !== "message" || settlementEvent.presentation === false
    || settlementEvent.importance !== "essential" || settlementEvent.finalResult !== true
    || settlementEvent.resolutionId !== settlement.rootResolutionId
    || settlementEvent.publicGroupSettlement?.semantics !== settlement.semantics
    || settlementEvent.publicGroupSettlement.rootEventId !== settlement.rootEventId
    || settlementEvent.publicGroupSettlement.rootResolutionId !== settlement.rootResolutionId
    || settlementEvent.publicGroupSettlement.interactionId !== settlement.interactionId
    || settlementEvent.publicGroupSettlement.groupFrameId !== settlement.groupFrameId
    || settlementEvent.publicGroupSettlement.sourceId !== settlement.sourceId
    || settlementEvent.publicGroupSettlement.cardKind !== settlement.cardKind
    || JSON.stringify(settlementEvent.publicGroupSettlement.participants) !== JSON.stringify(settlement.participants)) return null;
  const source = input.players.find((player) => player.id === settlement.sourceId);
  if (!source?.name || rootEvent.player !== source.name) return null;
  const targets = settlement.participants.flatMap<GroupSettlementCandidate["targets"][number]>((participant) => {
    const player = input.players.find(({ id }) => id === participant.playerId);
    return player?.name ? [{ ...participant, playerName: player.name }] : [];
  });
  if (targets.length !== settlement.participants.length) return null;
  return {
    settlement,
    rootEvent,
    settlementEvent,
    source,
    targets,
    exiting: input.exiting,
  };
}

export type BumperHarvestSettlementCandidate = {
  settlement: PresentationSnapshotBumperHarvestSettlement;
  rootEvent: Extract<GameEvent, { type: "card" }>;
  settlementEvent: Extract<GameEvent, { type: "message" }>;
  source: GroupHarvestPlayerProjection;
  targets: Array<PresentationSnapshotBumperHarvestSettlement["participants"][number] & { playerName: string }>;
  exiting: boolean;
};

export function projectBumperHarvestSettlementCandidate(input: {
  settlement: PresentationSnapshotBumperHarvestSettlement | null;
  timeline: readonly GameEvent[];
  players: readonly GroupHarvestPlayerProjection[];
  exiting: boolean;
}): BumperHarvestSettlementCandidate | null {
  const settlement = input.settlement;
  if (!settlement || settlement.semantics !== "PROVEN") return null;
  const rootEvents = input.timeline.filter((event) => event.id === settlement.rootEventId);
  const settlementEvents = input.timeline.filter((event) => event.id === settlement.eventId);
  if (rootEvents.length !== 1 || settlementEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  const settlementEvent = settlementEvents[0];
  const rootProof = rootEvent.type === "card" ? rootEvent.bumperHarvestRoot : null;
  const eventProof = settlementEvent.type === "message" ? settlementEvent.publicBumperHarvestSettlement : null;
  if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
    || rootEvent.playedAs !== undefined || rootEvent.card?.kind !== "BumperHarvest"
    || rootEvent.resolutionId !== settlement.rootResolutionId
    || rootProof?.semantics !== "PROVEN" || rootProof.sourceId !== settlement.sourceId || rootProof.cardId !== rootEvent.card.id
    || rootProof.interactionId !== settlement.interactionId || rootProof.rootFrameId !== settlement.rootFrameId
    || settlementEvent.type !== "message" || settlementEvent.presentation === false
    || settlementEvent.importance !== "essential" || settlementEvent.finalResult !== true
    || settlementEvent.resolutionId !== settlement.rootResolutionId
    || eventProof?.semantics !== settlement.semantics || eventProof.rootEventId !== settlement.rootEventId
    || eventProof.rootResolutionId !== settlement.rootResolutionId || eventProof.interactionId !== settlement.interactionId
    || eventProof.rootFrameId !== settlement.rootFrameId || eventProof.sourceId !== settlement.sourceId
    || JSON.stringify(eventProof.participants) !== JSON.stringify(settlement.participants)) return null;
  const source = input.players.find((player) => player.id === settlement.sourceId);
  if (!source?.name || rootEvent.player !== source.name) return null;
  const targets = settlement.participants.flatMap<BumperHarvestSettlementCandidate["targets"][number]>((participant) => {
    const player = input.players.find(({ id }) => id === participant.playerId);
    return player?.name ? [{ ...participant, playerName: player.name }] : [];
  });
  if (targets.length !== settlement.participants.length) return null;
  return {
    settlement,
    rootEvent,
    settlementEvent,
    source,
    targets,
    exiting: input.exiting,
  };
}

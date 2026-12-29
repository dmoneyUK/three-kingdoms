import { CARD_DEFINITIONS } from "../../../game/cards";
import { PUBLIC_H4_CARD_KIND_REFERENCES, type PublicH4Segment } from "../../../game/public-h4-copy";
import { derivePublicNegationNarration, type PublicActivityPlayer, type PublicNegationNarration } from "../../../game/public-activity";
import type { PresentationSnapshot } from "../../../game/presentation-snapshot";
import type { PresentationNegationSettlement } from "../../../game/presentation-v2";
import type { InteractionStageView, PresentationClientView, ReactionChainView } from "../../../game/presentation-client";
import type { VerifiedAmbushmentConversionFrameProof, VerifiedCaptivatingConversionFrameProof } from "../proofs/hero-skill-proofs";
import { publicNegationResponseCopy, publicPlayCardFaceReferenceForFact, type PublicNegationResponseCopyInput } from "./public-play-card-reference";
import type { PublicCardDisplayAction } from "../journeys/contracts";
import type { Card } from "../../../game/model";
import type { GameEvent } from "../../room-session/room-contracts";

export type NegationPlayerProjection = Pick<PublicActivityPlayer, "id" | "name">;

export function canProjectSingleTargetReactionStage(view: Pick<PresentationClientView, "stage" | "reactionChain">): boolean {
  return view.stage === "NEGATION"
    || (view.reactionChain?.rootCard?.cardKind === "BorrowedSword"
      && (view.stage === "SEQUENTIAL_CHOICE" || view.stage === "FORCED_ACTION"));
}

export function projectSingleTargetNegationProofCandidates(input: {
  stage: InteractionStageView | null;
  chain: ReactionChainView | null;
  timeline: readonly GameEvent[];
  players: readonly NegationPlayerProjection[];
  ambushmentRootProof: VerifiedAmbushmentConversionFrameProof | null;
  captivatingRootProof: VerifiedCaptivatingConversionFrameProof | null;
}): Array<{
  chain: ReactionChainView;
  root: NonNullable<ReactionChainView["root"]>;
  rootEvent: Extract<GameEvent, { type: "card" }>;
  responseNodes: Array<{
    node: NonNullable<ReactionChainView["negationNodes"][number]>;
    event: Extract<GameEvent, { type: "card" }>;
    actor: NegationPlayerProjection;
  }>;
  ambushmentRootProof: VerifiedAmbushmentConversionFrameProof | null;
  captivatingRootProof: VerifiedCaptivatingConversionFrameProof | null;
}> {
  const { stage, chain } = input;
  if (!stage || !chain) return [];
  const root = chain.root;
  const links = chain.publicEventLinks;
  const rootCard = stage.reactionChainRootCard;
  const targetBindingIsProven = Boolean(rootCard && root && (rootCard.cardKind === "Duel"
    ? root.targets.length === 2 && root.targets[0]?.id === rootCard.targetId && root.targets[1]?.id === root.source.id
    : root.targets.length === 1 && root.targets[0]?.id === rootCard.targetId));
  if (!chain.visible || !root || !links || !chain.interactionId || !root.cardKind || !rootCard
    || !root.source.id || !root.targets[0]?.id || !targetBindingIsProven
    || rootCard.sourceId !== root.source.id || !rootCard.targetId
    || chain.negationNodes.length !== links.nodes.length) return [];
  const expectedRootEffectState = chain.negationNodes.length % 2 === 0 ? "ACTIVE" : "BLOCKED";
  if (chain.rootEffectState !== expectedRootEffectState) return [];
  const rootEvents = input.timeline.filter((event) => event.id === links.root.eventId);
  if (rootEvents.length !== 1) return [];
  const rootEvent = rootEvents[0];
  const ambushmentRootProof = root.cardKind === "Dismantle" ? input.ambushmentRootProof : null;
  const captivatingRootProof = root.cardKind === "Overindulgence" ? input.captivatingRootProof : null;
  const isProvenAmbushmentRoot = Boolean(ambushmentRootProof
    && ambushmentRootProof.owner.id === root.source.id
    && ambushmentRootProof.target.id === root.targets[0]?.id);
  const isProvenCaptivatingRoot = Boolean(captivatingRootProof
    && captivatingRootProof.owner.id === root.source.id
    && captivatingRootProof.target.id === root.targets[0]?.id);
  if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
    || ((rootEvent.playedAs !== undefined || rootEvent.card?.kind !== root.cardKind)
      && !isProvenAmbushmentRoot && !isProvenCaptivatingRoot)
    || rootEvent.resolutionId !== links.root.resolutionId) return [];
  const rootSource = input.players.find((player) => player.id === root.source.id);
  const rootTarget = input.players.find((player) => player.id === root.targets[0]?.id);
  // The public play event is the physical identity owner. A prior private draw
  // can carry the same card ID in a viewer timeline and is intentionally not
  // part of the public projection input.
  if (!rootSource?.name || !rootTarget?.name || rootEvent.player !== rootSource.name || !rootEvent.card.id) return [];
  const responseEventIds = new Set([rootEvent.id]);
  const responseCardIds = new Set([rootEvent.card.id]);
  const responseNodes = chain.negationNodes.flatMap((node, index) => {
    const responseLink = links.nodes[index];
    const expectedCounterTarget = index === 0
      ? node.counterTarget?.kind === "ROOT"
      : node.counterTarget?.kind === "NEGATION_NODE" && node.counterTarget.index === index - 1;
    const responseEvents = responseLink ? input.timeline.filter((event) => event.id === responseLink.eventId) : [];
    const responseEvent = responseEvents.length === 1 ? responseEvents[0] : null;
    const responseActor = node.actor.id ? input.players.find((player) => player.id === node.actor.id) : undefined;
    if (!responseLink || !expectedCounterTarget || !node.actor.known || !responseActor?.name || !responseEvent
      || node.eventId !== responseLink.eventId || node.resolutionId !== responseLink.resolutionId
      || responseEvent.type !== "card" || responseEvent.action !== "play" || responseEvent.presentation === false
      || responseEvent.playedAs !== undefined || responseEvent.card?.kind !== "Negation"
      || !responseEvent.card.id || responseEvent.player !== responseActor.name
      || responseEvent.resolutionId !== responseLink.resolutionId) return [];
    if (responseEventIds.has(responseEvent.id) || responseCardIds.has(responseEvent.card.id)) return [];
    responseEventIds.add(responseEvent.id);
    responseCardIds.add(responseEvent.card.id);
    return [{ node, event: responseEvent, actor: responseActor }];
  });
  if (responseNodes.length !== chain.negationNodes.length) return [];
  return [{ chain, root, rootEvent, responseNodes, ambushmentRootProof, captivatingRootProof }];
}

export function projectDuelNegationProofCandidate(input: {
  candidate: ReturnType<typeof projectSingleTargetNegationProofCandidates>[number] | null;
  stage: string | null;
  hasInteraction: boolean;
  rootFrameId: string | null;
  interactionId: string | null;
  sourceId: string | null;
  currentParticipantId: string | null;
  activeTargetIds: readonly string[];
  originalTargetIds: readonly string[];
}): ReturnType<typeof projectSingleTargetNegationProofCandidates>[number] | null {
  const candidate = input.candidate;
  return candidate
    && input.stage === "NEGATION"
    && input.hasInteraction
    && typeof input.rootFrameId === "string"
    && candidate.root.cardKind === "Duel"
    && candidate.root.source.id === input.sourceId
    && candidate.root.targets[0]?.id === input.currentParticipantId
    && input.activeTargetIds.length === 1
    && candidate.root.targets[0]?.id === input.activeTargetIds[0]
    && input.originalTargetIds.length === 2
    && input.originalTargetIds[0] === candidate.root.targets[0]?.id
    && input.originalTargetIds[1] === candidate.root.source.id
    && candidate.rootEvent.card?.kind === "Duel"
    && candidate.chain.interactionId === input.interactionId
    && candidate.chain.publicEventLinks?.root.eventId === candidate.rootEvent.id
    ? candidate
    : null;
}

export function singleTargetNegationActionKey(
  candidate: ReturnType<typeof projectSingleTargetNegationProofCandidates>[number] | null,
): string | null {
  return candidate
    ? [candidate.chain.interactionId, candidate.chain.publicEventLinks?.root.eventId, candidate.chain.rootEffectState,
      ...candidate.responseNodes.flatMap(({ event, node }) => [event.id, node.actor.id ?? ""])].join(":")
    : null;
}

export function deriveSingleTargetNegationNarration(input: {
  candidate: ReturnType<typeof projectSingleTargetNegationProofCandidates>[number] | null;
  stage: string | null;
  snapshot: PresentationSnapshot | null;
  players: readonly PublicActivityPlayer[];
  timeline: readonly GameEvent[];
}): PublicNegationNarration | null {
  return input.candidate && input.stage === "NEGATION"
    ? derivePublicNegationNarration({
      snapshot: input.snapshot,
      players: input.players,
      rootEventId: input.candidate.rootEvent.id,
      publicCardFaceReferenceForFact: (fact) => publicPlayCardFaceReferenceForFact(fact, input.timeline),
    })
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function projectProvenDuelNegationSettlement(input: {
  proof: PresentationSnapshot["settlement"] | PresentationNegationSettlement | null | undefined;
  timeline: readonly GameEvent[];
  players: readonly NegationPlayerProjection[];
}): {
  proof: PresentationNegationSettlement;
  rootEvent: Extract<GameEvent, { type: "card" }>;
  settlementEvent: Extract<GameEvent, { type: "message" }>;
  source: NegationPlayerProjection;
  target: NegationPlayerProjection;
} | null {
  const proof = input.proof;
  if (proof?.semantics !== "PROVEN" || proof.rootCardKind !== "Duel") return null;
  const roots = input.timeline.filter((event) => event.type === "card" && event.action === "play"
    && event.presentation !== false && event.playedAs === undefined && event.card?.kind === "Duel"
    && event.resolutionId === proof.resolutionId);
  const settlements = input.timeline.filter((event) => event.id === proof.eventId);
  if (roots.length !== 1 || settlements.length !== 1) return null;
  const rootEvent = roots[0];
  const settlementEvent = settlements[0];
  const source = input.players.find((player) => player.id === proof.sourceId);
  const target = input.players.find((player) => player.id === proof.targetId);
  if (rootEvent.type !== "card") return null;
  const eventProofValue = settlementEvent.type === "message" && "negationSettlement" in settlementEvent
    ? settlementEvent.negationSettlement
    : undefined;
  const eventProof = isRecord(eventProofValue) ? eventProofValue : null;
  if (source?.name && target?.name && rootEvent.player === source.name && rootEvent.card.id
    && input.timeline.filter((event) => event.type === "card" && event.card.id === rootEvent.card.id).length === 1
    && settlementEvent.type === "message" && settlementEvent.presentation !== false
    && settlementEvent.importance === "essential" && settlementEvent.finalResult === true
    && settlementEvent.resolutionId === proof.resolutionId
    && eventProof?.semantics === proof.semantics && eventProof.outcome === proof.outcome
    && eventProof.interactionId === proof.interactionId && eventProof.rootFrameId === proof.rootFrameId
    && eventProof.checkpointId === proof.checkpointId && eventProof.presentationRevision === proof.presentationRevision
    && eventProof.resolutionId === proof.resolutionId && eventProof.rootCardKind === proof.rootCardKind
    && eventProof.sourceId === proof.sourceId && eventProof.targetId === proof.targetId) {
    return { proof, rootEvent, settlementEvent, source, target };
  }
  return null;
}

export function projectSingleTargetNegationSettlement(input: {
  candidate: ReturnType<typeof projectSingleTargetNegationProofCandidates>[number] | null;
  proof: PresentationSnapshot["settlement"] | null | undefined;
  rootFrameId: string | null;
  timeline: readonly GameEvent[];
}): { eventId: string; outcome: "ROOT_CANCELLED" | "ROOT_RESTORED" } | null {
  const candidate = input.candidate;
  const proof = input.proof;
  if (!candidate || !proof || proof.semantics !== "PROVEN"
    || proof.interactionId !== candidate.chain.interactionId
    || proof.rootFrameId !== input.rootFrameId
    || proof.rootCardKind !== candidate.root.cardKind
    || proof.sourceId !== candidate.root.source.id
    || proof.targetId !== candidate.root.targets[0]?.id
    || proof.outcome !== "ROOT_CANCELLED" && proof.outcome !== "ROOT_RESTORED") return null;
  const rootEvents = input.timeline.filter((event) => event.id === candidate.rootEvent.id);
  const settlementEvents = input.timeline.filter((event) => event.id === proof.eventId);
  if (rootEvents.length !== 1 || settlementEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  const event = settlementEvents[0];
  const eventProofValue = event.type === "message" && "negationSettlement" in event
    ? event.negationSettlement
    : undefined;
  const eventProof = isRecord(eventProofValue) ? eventProofValue : null;
  const rootIsProvenCaptivating = Boolean(candidate.captivatingRootProof
    && candidate.captivatingRootProof.conversionEvent.id === rootEvent.id
    && candidate.captivatingRootProof.owner.id === proof.sourceId
    && candidate.captivatingRootProof.target.id === proof.targetId);
  if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
    || (rootEvent.playedAs !== undefined && !rootIsProvenCaptivating)
    || (rootEvent.card?.kind !== proof.rootCardKind && !rootIsProvenCaptivating)
    || rootEvent.resolutionId !== proof.resolutionId
    || event.type !== "message" || event.presentation === false || event.importance !== "essential"
    || event.finalResult !== true || event.resolutionId !== proof.resolutionId
    || eventProof?.semantics !== proof.semantics || eventProof.outcome !== proof.outcome
    || eventProof.interactionId !== proof.interactionId || eventProof.rootFrameId !== proof.rootFrameId
    || eventProof.checkpointId !== proof.checkpointId || eventProof.presentationRevision !== proof.presentationRevision
    || eventProof.resolutionId !== proof.resolutionId || eventProof.rootCardKind !== proof.rootCardKind
    || eventProof.sourceId !== proof.sourceId || eventProof.targetId !== proof.targetId) return null;
  return { eventId: proof.eventId, outcome: proof.outcome };
}

export function projectSingleTargetNegationResponses(input: {
  candidate: ReturnType<typeof projectSingleTargetNegationProofCandidates>[number] | null;
}): Array<{
  eventId: string;
  ordinal: number;
  actorId: string;
  actorName: string;
  cardFace: Card;
  publicNotice?: string;
  publicNoticeSegments?: readonly PublicH4Segment[];
  publicNoticeCompact?: string;
  ariaLabel: string;
}> {
  const candidate = input.candidate;
  if (!candidate) return [];
  const rootSourceId = candidate.root.source.id;
  const rootCardKind = candidate.root.cardKind;
  if (!rootSourceId || !rootCardKind) return [];
  return candidate.responseNodes.flatMap(({ event, node, actor }, index) => {
    if (!node.actor.id) return [];
    const counterTarget = node.counterTarget;
    const counterLabel = counterTarget?.kind === "ROOT"
      ? PUBLIC_H4_CARD_KIND_REFERENCES[rootCardKind]
      : `${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} ${index}`;
    const countered: PublicNegationResponseCopyInput["countered"] | null = counterTarget?.kind === "ROOT"
      ? {
        actorId: rootSourceId,
        actorName: candidate.root.source.name,
        cardFace: candidate.rootEvent.card,
        effectiveKind: rootCardKind,
        ...((candidate.ambushmentRootProof || candidate.captivatingRootProof)
          ? { conversionMaterial: candidate.ambushmentRootProof?.sourceCard ?? candidate.captivatingRootProof?.sourceCard }
          : {}),
      }
      : counterTarget?.kind === "NEGATION_NODE" && counterTarget.index === index - 1
        ? (() => {
          const previous = candidate.responseNodes[counterTarget.index];
          return previous?.node.actor.id ? {
            actorId: previous.node.actor.id,
            actorName: previous.actor.name,
            cardFace: previous.event.card,
            effectiveKind: "Negation",
            ordinal: counterTarget.index + 1,
          } : null;
        })()
        : null;
    const exactResponseCopy = countered
      ? publicNegationResponseCopy({
        response: { actorId: node.actor.id, actorName: actor.name, cardFace: event.card },
        countered,
      })
      : null;
    return [{
      eventId: event.id,
      ordinal: index + 1,
      actorId: node.actor.id,
      actorName: actor.name,
      cardFace: event.card,
      ...(exactResponseCopy ? {
        publicNotice: exactResponseCopy.message,
        publicNoticeSegments: exactResponseCopy.segments,
        publicNoticeCompact: exactResponseCopy.message,
      } : {}),
      ariaLabel: exactResponseCopy?.message ?? `${actor.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} to counter ${counterLabel}`,
    }];
  });
}

export function finalizePublicNegationNarration(
  narration: PublicNegationNarration,
  outcome: "ROOT_CANCELLED" | "ROOT_RESTORED",
  settlementEventId: string,
  settlementPublicSequence?: number,
): PublicNegationNarration {
  const rootEffectState = outcome === "ROOT_CANCELLED" ? "BLOCKED" : "ACTIVE";
  const disposition = outcome === "ROOT_CANCELLED" ? "cancelled" : "restored";
  const publicHeadline = `The ${narration.rootLabel} is ${disposition}.`;
  return {
    ...narration,
    eventId: settlementEventId,
    ...(settlementPublicSequence !== undefined ? { publicSequence: settlementPublicSequence } : {}),
    phase: "FINAL",
    rootEffectState,
    headline: publicHeadline,
    compactHeadline: publicHeadline,
    supportingMessage: "",
    compactSupportingMessage: "",
    accessibleLabel: publicHeadline,
  };
}

export function buildSingleTargetNegationPublicAction(input: {
  candidate: ReturnType<typeof projectSingleTargetNegationProofCandidates>[number] | null;
  actionKey: string | null;
  rootFrameId: string | null;
  stage: string | null;
  roomCode: string;
  useJourney: boolean;
  narration: PublicNegationNarration | null;
  settlement: { eventId: string; outcome: "ROOT_CANCELLED" | "ROOT_RESTORED" } | null;
  settlementPublicSequence?: number;
  responses: ReturnType<typeof projectSingleTargetNegationResponses>;
  seenEventIds: ReadonlySet<string>;
  counterReadExiting: boolean;
}): PublicCardDisplayAction | null {
  const candidate = input.candidate;
  if (!candidate) return null;
  const sourceId = candidate.root.source.id;
  const target = candidate.root.targets[0];
  const cardKind = candidate.root.cardKind;
  if (!sourceId || !target?.id || !cardKind) return null;
  const motionType: NonNullable<PublicCardDisplayAction["motion"]>["type"] = cardKind === "Dismantle"
    || cardKind === "Steal" || cardKind === "BorrowedSword" ? "single-target" : "negation";
  const latestResponse = input.responses.at(-1);
  return {
    key: input.actionKey ?? "public-negation-read",
    interactionId: candidate.chain.interactionId ?? undefined,
    rootFrameId: input.rootFrameId ?? undefined,
    rootEventId: candidate.rootEvent.id,
    sourceId,
    targetId: target.id,
    cardKind,
    ...(input.useJourney ? { showNegationChainOrdinals: true } : {}),
    cardFace: candidate.rootEvent.card,
    cardLabel: CARD_DEFINITIONS[cardKind].name.toUpperCase(),
    ariaLabel: `${candidate.root.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES[cardKind]} targeting ${target.name}`,
    ...(input.useJourney && input.narration ? {
      publicNegationNarration: input.settlement
        ? finalizePublicNegationNarration(input.narration, input.settlement.outcome,
          input.settlement.eventId, input.settlementPublicSequence)
        : input.narration,
    } : {}),
    phaseNotice: input.useJourney && input.stage === "NEGATION"
      ? input.settlement ? undefined : input.responses.length ? "NEGATION RESPONSE" : "NEGATION MAY BE PLAYED"
      : undefined,
    ...(input.useJourney ? {
      motion: {
        type: motionType,
        scopeKey: cardKind === "Dismantle"
          || cardKind === "Steal"
          ? [input.roomCode, candidate.rootEvent.id].join(":")
          : [input.roomCode, candidate.chain.interactionId, candidate.rootEvent.id].join(":"),
        freshEventIds: [candidate.rootEvent.id, ...input.responses.map((response) => response.eventId)]
          .filter((eventId) => !input.seenEventIds.has(eventId)),
      },
    } : {}),
    ...(input.useJourney && input.settlement ? {
      settlement: { ...input.settlement, exiting: input.counterReadExiting },
    } : {}),
    ...(latestResponse ? {
      publicCounterRead: { eventId: latestResponse.eventId, exiting: input.counterReadExiting },
      responses: input.responses,
    } : {}),
  };
}

export function buildDuelNegationPublicAction(input: {
  candidate: ReturnType<typeof projectSingleTargetNegationProofCandidates>[number] | null;
  stageOpen: boolean;
  rootFrameId: string | null;
  checkpointId: string | null;
  presentationRevision: number | null;
  roomCode: string;
  narration: PublicNegationNarration | null;
  responses: ReturnType<typeof projectSingleTargetNegationResponses>;
  seenEventIds: ReadonlySet<string>;
  counterReadExiting: boolean;
}): PublicCardDisplayAction | null {
  const candidate = input.candidate;
  if (!input.stageOpen || !candidate) return null;
  const interactionId = candidate.chain.interactionId;
  const rootFrameId = input.rootFrameId;
  const sourceId = candidate.root.source.id;
  const target = candidate.root.targets[0];
  if (!interactionId || !rootFrameId || !sourceId || !target?.id) return null;
  const latestResponse = candidate.responseNodes.at(-1);
  return {
    key: ["duel", interactionId, rootFrameId, candidate.rootEvent.id, sourceId, target.id].join(":"),
    interactionId,
    rootFrameId,
    checkpointId: input.checkpointId ?? undefined,
    presentationRevision: input.presentationRevision ?? undefined,
    rootEventId: candidate.rootEvent.id,
    sourceId,
    targetId: target.id,
    cardKind: "Duel",
    cardFace: candidate.rootEvent.card,
    cardLabel: "DUEL",
    ariaLabel: `${candidate.root.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Duel} targeting ${target.name}`,
    ...(input.narration ? { publicNegationNarration: input.narration } : {}),
    phaseNotice: candidate.responseNodes.length
      ? "NEGATION RESPONSE"
      : candidate.chain.rootEffectState === "BLOCKED" ? "DUEL NEGATED" : "NEGATION MAY BE PLAYED",
    motion: {
      type: "duel",
      scopeKey: [input.roomCode, interactionId, rootFrameId, candidate.rootEvent.id].join(":"),
      freshEventIds: [candidate.rootEvent.id, ...input.responses.map((response) => response.eventId)]
        .filter((eventId) => !input.seenEventIds.has(eventId)),
    },
    ...(latestResponse ? {
      publicCounterRead: {
        eventId: latestResponse.event.id,
        exiting: input.counterReadExiting,
      },
    } : {}),
    ...(input.responses.length ? { responses: input.responses } : {}),
  };
}

import { publicH4CardFaceReference, publicH4CardKindReference, publicH4Copy } from "./public-h4-copy";
import type { PublicInteractionNarration, PublicNegationNarration } from "./public-activity";
import type { Card } from "./model";

type SnapshotIdentity = {
  interactionId: string;
  checkpointId: string;
  presentationRevision: number;
} | null;

type SnapshotInteraction = {
  semantics: "PROVEN" | "UNPROVEN";
  interactionId: string | null;
  rootFrameId: string | null;
  activeFrameId: string | null;
  checkpointId: string | null;
  presentationRevision: number | null;
  stage: string | null;
  sourceId: string | null;
  targetIds: readonly string[];
  currentParticipantId: string | null;
  decisionActorId: string | null;
  participantIds: readonly string[];
} | null;

type DuelNegationProof = {
  semantics: "PROVEN";
  interactionId: string;
  rootFrameId: string;
  checkpointId: string;
  presentationRevision: number;
  rootEventId: string;
  publicEventId: string;
  sourceId: string;
  targetId: string;
  responseEventIds: readonly string[];
  responseActorIds: readonly string[];
} | null;

type DuelSettlementProof = {
  semantics: "PROVEN";
  outcome: "ROOT_CANCELLED" | "ROOT_RESTORED";
  interactionId: string;
  rootFrameId: string;
  checkpointId: string;
  presentationRevision: number;
  eventId: string;
  rootEventId: string;
  rootCardKind: "Duel";
  sourceId: string;
  targetId: string;
} | null;

type DuelExchangeProof = {
  semantics: "PROVEN";
  interactionId: string;
  rootFrameId: string;
  checkpointId: string;
  presentationRevision: number;
  rootEventId: string;
  sourceId: string;
  targetId: string;
  currentParticipantId: string;
  decisionActorId: string | null;
  responseEventIds: readonly string[];
  responseActorIds: readonly string[];
} | null;

export type DuelPublicStageOwnerInput = {
  identity: SnapshotIdentity;
  interaction: SnapshotInteraction;
  rootEventId: string | null;
  knownPlayerIds: readonly string[];
  negationProof: DuelNegationProof;
  settlementProof: DuelSettlementProof;
  exchangeProof: DuelExchangeProof;
};

export type DuelPublicStageOwner = {
  stageOwner: "NEGATION" | "NEGATION_SETTLEMENT" | "DUEL_EXCHANGE" | null;
  announcement: "NEGATION_OPEN" | "NEGATION_FINAL" | null;
  semanticCopyIdentity: string | null;
};

export type DuelExchangeAttackNarrationInput = {
  stageOwner: DuelPublicStageOwner["stageOwner"];
  identity: SnapshotIdentity;
  interaction: SnapshotInteraction;
  rootEventId: string | null;
  exchange: {
    semantics: "PROVEN";
    interactionId: string;
    rootFrameId: string;
    rootEventId: string;
    rootResolutionId: string;
    sourceId: string;
    targetId: string;
    checkpointId: string;
    presentationRevision: number;
    responseCount: number;
    currentParticipantId: string;
    decisionActorId: string | null;
    responses: readonly {
      semantics: "PROVEN";
      relation: "DUEL_EXCHANGE";
      interactionId: string;
      rootFrameId: string;
      rootEventId: string;
      rootResolutionId: string;
      responseEventId: string;
      responseResolutionId: string;
      ordinal: number;
      sourceId: string;
      targetId: string;
      decisionActorId: string;
      responseActorId: string;
      responseCardKind: "Attack";
    }[];
  } | null;
  players: readonly { id: string; name: string }[];
};

export type DuelExchangeAttackNarration = {
  eventId: string;
  actorId: string;
  decisionActorId: string;
  targetId: string;
  ordinal: number;
  message: string;
  compactMessage: string;
};

type DuelCursorFact = {
  semantics: "PROVEN";
  visibility: "PUBLIC";
  eventId: string;
  resolutionId?: string;
  order: number;
  frameId?: string;
  rootEventId?: string;
  category: string;
  actorId?: string;
  label?: string;
  effect?: { kind: string; label?: string };
  identity: { interactionId: string; rootFrameId: string; checkpointId: string; presentationRevision: number };
};

type DuelCursorResponse = {
  semantics: "PROVEN";
  relation: "DUEL_EXCHANGE";
  interactionId: string;
  rootFrameId: string;
  rootEventId: string;
  rootResolutionId: string;
  responseEventId: string;
  responseResolutionId: string;
  ordinal: number;
  sourceId: string;
  targetId: string;
  decisionActorId: string;
  responseActorId: string;
  responseCardKind: "Attack";
  cardFaces: readonly Card[];
  playedAs?: string;
  serpentSpearFrame: boolean;
};

/**
 * Keeps the committed Duel root's target in its first public H4 while the
 * server-owned Negation window is still open. That initial snapshot has a
 * proven Negation root but intentionally does not expose a Duel exchange yet.
 */
export function duelNegationRootCursorNarration(input: {
  identity: SnapshotIdentity;
  interaction: SnapshotInteraction;
  cursorEventId: string | null;
  fact: DuelCursorFact | null;
  factCount: number;
  root: {
    semantics: "PROVEN";
    interactionId: string;
    rootFrameId: string;
    checkpointId: string;
    presentationRevision: number;
    eventId: string;
    resolutionId: string;
    sourceId: string;
    targetId: string;
    card: Card;
  } | null;
  players: readonly { id: string; name: string }[];
}): PublicInteractionNarration | null {
  const { identity, interaction, cursorEventId, fact, root } = input;
  if (!identity || !interaction || !root || !fact || input.factCount !== 1
    || !isId(cursorEventId) || cursorEventId !== root.eventId || fact.eventId !== root.eventId
    || fact.rootEventId !== root.eventId || fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC"
    || fact.category !== "CARD_PLAYED" || fact.resolutionId !== root.resolutionId
    || fact.actorId !== root.sourceId || fact.label !== "Duel"
    || fact.effect?.kind !== "card_play" || fact.effect.label !== "Duel"
    || fact.identity.interactionId !== identity.interactionId
    || fact.identity.rootFrameId !== root.rootFrameId
    || fact.identity.checkpointId !== root.checkpointId
    || fact.identity.presentationRevision !== root.presentationRevision
    || identity.interactionId !== root.interactionId || identity.checkpointId !== root.checkpointId
    || identity.presentationRevision !== root.presentationRevision
    || interaction.semantics !== "PROVEN" || interaction.stage !== "NEGATION"
    || interaction.interactionId !== root.interactionId || interaction.rootFrameId !== root.rootFrameId
    || interaction.sourceId !== root.sourceId || interaction.currentParticipantId !== root.targetId
    || interaction.targetIds.length !== 2 || !interaction.targetIds.includes(root.sourceId)
    || !interaction.targetIds.includes(root.targetId) || root.sourceId === root.targetId
    || root.card.kind !== "Duel" || !root.card.id) return null;

  const source = input.players.find((player) => player.id === root.sourceId);
  const target = input.players.find((player) => player.id === root.targetId);
  const face = publicH4CardFaceReference(root.card);
  if (!source?.name.trim() || !target?.name.trim() || !face) return null;
  const copy = publicH4Copy([
    { id: source.id, name: source.name.trim() }, " played ", face, " targeting ",
    { id: target.id, name: target.name.trim() }, ".",
  ]);
  return {
    eventId: root.eventId,
    publicSequence: fact.order,
    rootEventId: root.eventId,
    interactionId: root.interactionId,
    rootFrameId: root.rootFrameId,
    actorId: source.id,
    headline: copy.message,
    headlineSegments: copy.segments,
    compactHeadline: copy.message,
    accessibleLabel: copy.message,
  };
}

/**
 * Routes the exact committed Duel root copy through the existing open-negation
 * H4 owner. Generic negation narration remains the fallback unless every
 * cursor, stage and identity binding still names this exact root.
 */
export function duelNegationRootH4Narration(input: {
  stageOwner: DuelPublicStageOwner["stageOwner"];
  identity: SnapshotIdentity;
  interaction: SnapshotInteraction;
  rootEventId: string | null;
  rootNarration: PublicInteractionNarration | null;
  negationNarration: PublicNegationNarration | null;
}): PublicNegationNarration | null {
  const fallback = input.negationNarration;
  const { identity, interaction, rootNarration, rootEventId } = input;
  if (!fallback) return null;
  if (input.stageOwner !== "NEGATION" || !identity || !interaction || !rootNarration || !isId(rootEventId)
    || fallback.phase !== "WINDOW_OPEN" || fallback.rootEffectState !== "ACTIVE"
    || fallback.eventId !== rootEventId || fallback.latestCommittedEventId !== rootEventId
    || fallback.checkpointId !== identity.checkpointId
    || interaction.semantics !== "PROVEN" || interaction.stage !== "NEGATION"
    || interaction.interactionId !== identity.interactionId || interaction.checkpointId !== identity.checkpointId
    || interaction.presentationRevision !== identity.presentationRevision
    || rootNarration.eventId !== rootEventId || rootNarration.rootEventId !== rootEventId
    || rootNarration.interactionId !== identity.interactionId || rootNarration.rootFrameId !== interaction.rootFrameId
    || rootNarration.publicSequence !== undefined && fallback.publicSequence !== undefined
      && rootNarration.publicSequence !== fallback.publicSequence) return fallback;
  return {
    ...fallback,
    headline: rootNarration.headline,
    headlineSegments: rootNarration.headlineSegments,
    compactHeadline: rootNarration.compactHeadline,
    accessibleLabel: rootNarration.accessibleLabel,
  };
}

/**
 * Creates the single public Duel H4 for the exact committed card event under
 * the presentation cursor. The input proof/event cards are already produced
 * by projectDuelExchangeDisplayCandidate; this boundary rechecks their cursor,
 * resolution, actor, target and ordinal bindings before constructing copy.
 */
export function duelPublicCursorNarration(input: {
  stageOwner: DuelPublicStageOwner["stageOwner"];
  identity: SnapshotIdentity;
  interaction: SnapshotInteraction;
  cursorEventId: string | null;
  fact: DuelCursorFact | null;
  factCount: number;
  exchange: {
    semantics: "PROVEN";
    interactionId: string;
    rootFrameId: string;
    checkpointId: string;
    presentationRevision: number;
    root: { eventId: string; resolutionId: string; sourceId: string; targetId: string };
    responses: readonly DuelCursorResponse[];
    responseCount: number;
  } | null;
  rootCard: Card | null;
  players: readonly { id: string; name: string }[];
}): PublicInteractionNarration | null {
  const { identity, interaction, exchange, fact, cursorEventId } = input;
  if (input.stageOwner !== "DUEL_EXCHANGE" || !identity || !interaction || !exchange || !fact
    || !isId(cursorEventId) || fact.eventId !== cursorEventId || input.factCount !== 1
    || fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.category !== "CARD_PLAYED"
    || fact.rootEventId !== exchange.root.eventId || fact.frameId !== exchange.rootFrameId
    || fact.identity.interactionId !== identity.interactionId
    || fact.identity.rootFrameId !== exchange.rootFrameId
    || fact.identity.checkpointId !== exchange.checkpointId
    || fact.identity.presentationRevision !== exchange.presentationRevision
    || identity.interactionId !== exchange.interactionId || identity.checkpointId !== exchange.checkpointId
    || identity.presentationRevision !== exchange.presentationRevision
    || interaction.semantics !== "PROVEN" || interaction.stage !== "DUEL_EXCHANGE"
    || interaction.interactionId !== exchange.interactionId || interaction.rootFrameId !== exchange.rootFrameId
    || interaction.sourceId !== exchange.root.sourceId || interaction.targetIds.length !== 2
    || !interaction.targetIds.includes(exchange.root.sourceId) || !interaction.targetIds.includes(exchange.root.targetId)
    || exchange.root.sourceId === exchange.root.targetId || exchange.responseCount !== exchange.responses.length
    || exchange.responses.some((response, index) => response.semantics !== "PROVEN"
      || response.relation !== "DUEL_EXCHANGE" || response.interactionId !== exchange.interactionId
      || response.rootFrameId !== exchange.rootFrameId || response.rootEventId !== exchange.root.eventId
      || response.rootResolutionId !== exchange.root.resolutionId || response.responseResolutionId !== exchange.root.resolutionId
      || response.ordinal !== index + 1 || !isId(response.responseEventId)
      || !isId(response.sourceId) || response.sourceId !== response.decisionActorId
      || !isId(response.targetId) || response.sourceId === response.targetId
      || ![exchange.root.sourceId, exchange.root.targetId].includes(response.sourceId)
      || ![exchange.root.sourceId, exchange.root.targetId].includes(response.targetId)
      || !isId(response.responseActorId) || response.responseCardKind !== "Attack")
    || new Set(exchange.responses.map((response) => response.responseEventId)).size !== exchange.responses.length) return null;

  const eventBase = {
    eventId: cursorEventId,
    publicSequence: fact.order,
    rootEventId: exchange.root.eventId,
    interactionId: exchange.interactionId,
    rootFrameId: exchange.rootFrameId,
  };
  const narration = (copy: ReturnType<typeof publicH4Copy>, actorId?: string): PublicInteractionNarration => ({
    ...eventBase,
    ...(actorId ? { actorId } : {}),
    headline: copy.message,
    headlineSegments: copy.segments,
    compactHeadline: copy.message,
    accessibleLabel: copy.message,
  });
  const safeCopy = () => narration(publicH4Copy(["A public card was played."]));

  if (cursorEventId === exchange.root.eventId) {
    const source = input.players.find((player) => player.id === exchange.root.sourceId);
    const target = input.players.find((player) => player.id === exchange.root.targetId);
    const face = input.rootCard;
    if (fact.resolutionId !== exchange.root.resolutionId || fact.actorId !== exchange.root.sourceId
      || fact.label !== "Duel" || fact.effect?.kind !== "card_play" || fact.effect.label !== "Duel"
      || !source?.name.trim() || !target?.name.trim() || !face?.id || face.kind !== "Duel") return safeCopy();
    const faceReference = publicH4CardFaceReference(face);
    if (!faceReference) return safeCopy();
    return narration(publicH4Copy([
      { id: source.id, name: source.name.trim() }, " played ", faceReference, " targeting ",
      { id: target.id, name: target.name.trim() }, ".",
    ]), source.id);
  }

  const matchingResponses = exchange.responses.filter((response) => response.responseEventId === cursorEventId);
  if (matchingResponses.length !== 1) return safeCopy();
  const response = matchingResponses[0]!;
  const provider = input.players.find((player) => player.id === response.responseActorId);
  const decisionActor = input.players.find((player) => player.id === response.decisionActorId);
  const target = input.players.find((player) => player.id === response.targetId);
  if (fact.resolutionId !== response.responseResolutionId || fact.actorId !== response.responseActorId
    || fact.label !== "Attack" || fact.effect?.kind !== "card_play" || fact.effect.label !== "Attack"
    || !provider?.name.trim() || !decisionActor?.name.trim() || !target?.name.trim()) return safeCopy();

  const faces = response.cardFaces.map((face) => publicH4CardFaceReference(face));
  if (!faces.length || faces.some((face) => !face)) return safeCopy();
  const attack = publicH4CardKindReference("Attack");
  const delegated = response.responseActorId !== response.decisionActorId;
  const converted = response.playedAs?.toLowerCase() === "attack"
    && (response.cardFaces.length !== 1 || response.cardFaces[0]?.kind !== "Attack");
  const effectiveAttack = converted ? [" as ", attack] : [];
  const actor = { id: provider.id, name: provider.name.trim() };
  const semanticActor = { id: decisionActor.id, name: decisionActor.name.trim() };
  const duelTarget = { id: target.id, name: target.name.trim() };
  const faceParts: (string | { id: string; name: string })[] = [];
  faces.forEach((face, index) => {
    if (index) faceParts.push(index === faces.length - 1 ? " and " : ", ");
    faceParts.push(face!);
  });
  const copy = response.serpentSpearFrame
    ? publicH4Copy([
      actor, " used ", publicH4CardKindReference("SerpentSpear"), delegated ? " to provide " : " to play ", attack,
      ...(delegated ? [" for ", semanticActor] : []), " in the Duel against ", duelTarget,
      " with ", ...faceParts, ".",
    ])
    : delegated
      ? publicH4Copy([
        actor, " provided ", ...faceParts, ...effectiveAttack, " for ", semanticActor,
        " in the Duel against ", duelTarget, ".",
      ])
      : publicH4Copy([
        actor, " played ", ...faceParts, ...effectiveAttack, " in the Duel against ", duelTarget, ".",
      ]);
  return narration(copy, provider.id);
}

const none: DuelPublicStageOwner = { stageOwner: null, announcement: null, semanticCopyIdentity: null };
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isRevision = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

/**
 * Selects Duel H4 ownership from the current server-proven snapshot identity and
 * stage. Viewer-local read state and animation/card-history state are excluded.
 */
export function selectDuelPublicStageOwner(input: DuelPublicStageOwnerInput): DuelPublicStageOwner {
  const { identity, interaction, rootEventId } = input;
  if (!identity || !interaction || interaction.semantics !== "PROVEN"
    || !isId(identity.interactionId) || !isId(identity.checkpointId) || !isRevision(identity.presentationRevision)
    || interaction.interactionId !== identity.interactionId
    || interaction.checkpointId !== identity.checkpointId
    || interaction.presentationRevision !== identity.presentationRevision
    || !isId(interaction.rootFrameId) || !isId(interaction.activeFrameId)
    || interaction.rootFrameId !== interaction.activeFrameId
    || !isRevision(interaction.presentationRevision)) return none;

  const common = (proof: { interactionId: string; rootFrameId: string; checkpointId: string; presentationRevision: number }) =>
    proof.interactionId === identity.interactionId
    && proof.rootFrameId === interaction.rootFrameId
    && proof.checkpointId === identity.checkpointId
    && proof.presentationRevision === identity.presentationRevision;
  const participants = new Set(interaction.participantIds.filter(isId));
  const eventKey = (stage: string, eventId: string) => [identity.interactionId, interaction.rootFrameId,
    identity.checkpointId, identity.presentationRevision, stage, eventId].join(":");

  if (interaction.stage === "NEGATION") {
    const proof = input.negationProof;
    if (!proof || proof.semantics !== "PROVEN" || !common(proof)
      || !isId(rootEventId) || proof.rootEventId !== rootEventId
      || !isId(proof.publicEventId) || !isId(proof.sourceId) || !isId(proof.targetId)
      || proof.sourceId === proof.targetId || interaction.sourceId !== proof.sourceId
      || interaction.currentParticipantId !== proof.targetId
      || interaction.targetIds.length !== 2 || interaction.targetIds[0] !== proof.targetId || interaction.targetIds[1] !== proof.sourceId
      || !Array.isArray(proof.responseEventIds) || !Array.isArray(proof.responseActorIds)
      || proof.responseEventIds.length !== proof.responseActorIds.length
      || new Set(proof.responseEventIds).size !== proof.responseEventIds.length
      || proof.responseEventIds.some((eventId) => !isId(eventId) || eventId === proof.rootEventId)
      || proof.responseActorIds.some((actorId) => !isId(actorId) || !input.knownPlayerIds.includes(actorId))
      || proof.publicEventId !== (proof.responseEventIds.at(-1) ?? proof.rootEventId)) return none;
    const settlement = input.settlementProof;
    if (settlement && settlement.interactionId === identity.interactionId
      && settlement.rootFrameId === interaction.rootFrameId && settlement.rootEventId === proof.rootEventId) return none;
    return {
      stageOwner: "NEGATION",
      announcement: "NEGATION_OPEN",
      semanticCopyIdentity: eventKey("NEGATION", proof.publicEventId),
    };
  }

  if (interaction.stage === "SETTLEMENT") {
    const proof = input.settlementProof;
    if (!proof || proof.semantics !== "PROVEN"
      || proof.interactionId !== identity.interactionId || proof.rootFrameId !== interaction.rootFrameId
      || proof.rootCardKind !== "Duel" || !isId(rootEventId) || proof.rootEventId !== rootEventId
      || !isId(proof.checkpointId) || !isRevision(proof.presentationRevision)
      || proof.presentationRevision > identity.presentationRevision || !isId(proof.eventId)
      || !isId(proof.sourceId) || !isId(proof.targetId) || proof.sourceId === proof.targetId
      || interaction.sourceId !== proof.sourceId || !participants.has(proof.sourceId) || !participants.has(proof.targetId)) return none;
    return {
      stageOwner: "NEGATION_SETTLEMENT",
      announcement: "NEGATION_FINAL",
      semanticCopyIdentity: eventKey("NEGATION_SETTLEMENT", proof.eventId),
    };
  }

  if (interaction.stage === "DUEL_EXCHANGE") {
    const exchange = input.exchangeProof;
    if (exchange && exchange.semantics === "PROVEN" && common(exchange)
      && isId(rootEventId) && exchange.rootEventId === rootEventId
      && isId(exchange.sourceId) && isId(exchange.targetId) && exchange.sourceId !== exchange.targetId
      && interaction.sourceId === exchange.sourceId
      && exchange.currentParticipantId === interaction.currentParticipantId
      && (exchange.decisionActorId === null || exchange.decisionActorId === exchange.currentParticipantId)
      && participants.has(exchange.sourceId) && participants.has(exchange.targetId)
      && Array.isArray(exchange.responseEventIds) && Array.isArray(exchange.responseActorIds)
      && exchange.responseEventIds.length === exchange.responseActorIds.length
      && new Set(exchange.responseEventIds).size === exchange.responseEventIds.length
      && exchange.responseEventIds.every(isId)
      && exchange.responseActorIds.every((actorId) => isId(actorId) && participants.has(actorId))) {
      const settlement = input.settlementProof;
      if (settlement && settlement.interactionId === identity.interactionId
        && settlement.rootFrameId === interaction.rootFrameId && settlement.rootEventId === exchange.rootEventId
        && settlement.outcome === "ROOT_CANCELLED") return none;
      const latestEventId = exchange.responseEventIds.at(-1) ?? exchange.rootEventId;
      return { stageOwner: "DUEL_EXCHANGE", announcement: null, semanticCopyIdentity: eventKey("DUEL_EXCHANGE", latestEventId) };
    }
    // A proven stage change still retires Negation H4 even if the nested
    // exchange projection is temporarily unavailable. It does not authorize
    // card rendering; that remains gated by the separately validated proof.
    return { stageOwner: "DUEL_EXCHANGE", announcement: null, semanticCopyIdentity: null };
  }

  return none;
}

/**
 * Describes one newly committed Attack only when its responder and the next
 * decision actor are both bound to the same authoritative exchange checkpoint.
 */
export function duelExchangeAttackNarration(
  input: DuelExchangeAttackNarrationInput,
): DuelExchangeAttackNarration | null {
  const { identity, interaction, exchange, rootEventId } = input;
  if (input.stageOwner !== "DUEL_EXCHANGE" || !identity || !interaction || !exchange
    || interaction.semantics !== "PROVEN" || interaction.stage !== "DUEL_EXCHANGE"
    || !isId(identity.interactionId) || !isId(identity.checkpointId) || !isRevision(identity.presentationRevision)
    || identity.interactionId !== interaction.interactionId
    || identity.checkpointId !== interaction.checkpointId
    || identity.presentationRevision !== interaction.presentationRevision
    || !isId(interaction.rootFrameId) || interaction.activeFrameId !== interaction.rootFrameId
    || !isId(rootEventId) || exchange.rootEventId !== rootEventId
    || exchange.semantics !== "PROVEN"
    || exchange.interactionId !== identity.interactionId || exchange.rootFrameId !== interaction.rootFrameId
    || exchange.checkpointId !== identity.checkpointId || exchange.presentationRevision !== identity.presentationRevision
    || exchange.sourceId !== interaction.sourceId || exchange.sourceId === exchange.targetId
    || interaction.currentParticipantId !== exchange.currentParticipantId
    || !isId(exchange.currentParticipantId) || exchange.decisionActorId !== exchange.currentParticipantId
    || interaction.decisionActorId !== exchange.currentParticipantId
    || !Number.isSafeInteger(exchange.responseCount) || exchange.responseCount < 1
    || exchange.responseCount !== exchange.responses.length) return null;

  // DUEL_EXCHANGE intentionally publishes participantIds as empty in the
  // current snapshot shape. The same proven interaction still carries its
  // public source and targetIds, while the exchange proof supplies the
  // immutable root endpoints. Use those server-owned identities instead of
  // treating the empty convenience list as evidence that no response exists.
  if (!Array.isArray(interaction.targetIds)) return null;
  const participants = new Set([interaction.sourceId, ...interaction.targetIds].filter(isId));
  if (!participants.has(exchange.sourceId) || !participants.has(exchange.targetId)) return null;
  const response = exchange.responses.at(-1);
  if (!response || response.semantics !== "PROVEN" || response.relation !== "DUEL_EXCHANGE"
    || response.interactionId !== exchange.interactionId || response.rootFrameId !== exchange.rootFrameId
    || response.rootEventId !== exchange.rootEventId || response.rootResolutionId !== exchange.rootResolutionId
    || response.responseResolutionId !== exchange.rootResolutionId || response.ordinal !== exchange.responseCount
    || !isId(response.responseEventId)
    || response.sourceId !== response.decisionActorId || response.targetId !== exchange.currentParticipantId
    || !participants.has(response.sourceId) || !participants.has(response.targetId)
    || response.responseCardKind !== "Attack") return null;

  const responder = input.players.find((player) => player.id === response.responseActorId)?.name.trim();
  const decisionActor = input.players.find((player) => player.id === response.decisionActorId)?.name.trim();
  const target = input.players.find((player) => player.id === response.targetId)?.name.trim();
  if (!responder || !decisionActor || !target) return null;
  const copy = response.responseActorId === response.decisionActorId
    ? publicH4Copy([{ id: response.responseActorId, name: responder }, " played ", publicH4CardKindReference("Attack"), " in the Duel against ", { id: response.targetId, name: target }, "."])
    : publicH4Copy([{ id: response.responseActorId, name: responder }, " provided ", publicH4CardKindReference("Attack"), " for ",
      { id: response.decisionActorId, name: decisionActor }, " in the Duel against ", { id: response.targetId, name: target }, "."]);
  return {
    eventId: response.responseEventId,
    actorId: response.responseActorId,
    decisionActorId: response.decisionActorId,
    targetId: response.targetId,
    ordinal: response.ordinal,
    message: copy.message,
    compactMessage: copy.message,
  };
}

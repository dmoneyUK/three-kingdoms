import type { PresentationSnapshot } from "../../../game/presentation-snapshot";
import type { PublicPresentationEvent } from "../../../game/presentation-semantics";
import { derivePublicInteractionNarration, derivePublicNegationNarration, isPublicInteractionOutcomeFact, type PublicActivityPlayer, type PublicInteractionNarration, type PublicNegationNarration } from "../../../game/public-activity.ts";
import { selectPublicAnnouncementCandidate } from "../../../game/public-announcement.ts";
import { publicRetaliationSettlementOwnsEvent, publicH4FactAtPresentationCursor, selectPublicH4AnnouncementOwner, uniquePublicH4Facts } from "../../public-presentation-routing.ts";
import type { PublicSkillEventAnnouncement } from "../../public-card-display";
import type { PublicCardDisplayAction } from "../journeys/contracts";
import type { PublicJudgementPresentation } from "../../../game/public-judgement-presentation";

/** Public immutable portion of PresentationSnapshot; viewer controls stay in GameRoom. */
export type PublicStagePresentationSnapshot = Omit<PresentationSnapshot, "localControl" | "viewerNegationChoice">;

type PublicStageFact = PublicPresentationEvent;
type PublicCursor = { id: string; publicSequence?: number } | null;
type PublicH4FrontierEvent = {
  id: string;
  type?: string;
  action?: string;
  publicSequence?: number;
  presentation?: boolean;
  privateToPlayerId?: unknown;
  privateHandTransfer?: unknown;
};
const PUBLIC_H4_VISIBLE_CARD_ACTIONS = new Set(["play", "equip", "activate", "discard", "reveal", "draw", "gain"]);
const PUBLIC_H4_VISIBLE_GROUP_ACTIONS = new Set(["play", "discard", "reveal"]);

/**
 * Keeps history lookup separate from live H4 ownership. Only a proven Judgement
 * at the newest already-presented semantic event may remain as the passive H4;
 * an exact active cursor may paint first while newer server events are still
 * unseen. The caller supplies one room/viewer/session-scoped timeline and its
 * existing consumed IDs, so no cross-room state or second queue is introduced.
 */
export function selectLivePublicJudgementH4(input: {
  candidate: PublicJudgementPresentation | null;
  timeline: readonly PublicH4FrontierEvent[];
  cursor: PublicCursor;
  cursorIsActive?: boolean;
  presentedEventIds: ReadonlySet<string>;
  semanticFacts: readonly Pick<PublicStageFact, "eventId" | "order">[];
}): PublicJudgementPresentation | null {
  const candidate = input.candidate;
  if (!candidate || candidate.semantics !== "PROVEN" || candidate.visibility !== "PUBLIC"
    || !candidate.eventId || !Number.isSafeInteger(candidate.order) || candidate.order < 0) return null;

  const timelineById = new Map<string, PublicH4FrontierEvent[]>();
  for (const event of input.timeline) {
    if (!event.id) continue;
    const rows = timelineById.get(event.id) ?? [];
    rows.push(event);
    timelineById.set(event.id, rows);
  }
  const rowsForId = (eventId: string) => timelineById.get(eventId) ?? [];
  const publicTimelineRow = (eventId: string) => {
    const rows = rowsForId(eventId);
    if (rows.length !== 1) return null;
    const event = rows[0];
    if (event.privateToPlayerId !== undefined || event.privateHandTransfer !== undefined
      || !Number.isSafeInteger(event.publicSequence) || (event.publicSequence as number) < 0) return null;
    return event;
  };

  const candidateEvent = publicTimelineRow(candidate.eventId);
  if (!candidateEvent || candidateEvent.publicSequence !== candidate.order) return null;
  const cursorEvent = input.cursor ? publicTimelineRow(input.cursor.id) : null;
  if (input.cursor && cursorEvent && Number.isSafeInteger(input.cursor.publicSequence)
    && cursorEvent.publicSequence !== input.cursor.publicSequence) return null;

  const semanticFactOrders = new Map<string, number>();
  for (const fact of input.semanticFacts) {
    if (!fact.eventId) continue;
    const isPresented = input.presentedEventIds.has(fact.eventId)
      || input.cursorIsActive === true && input.cursor?.id === fact.eventId;
    if (!Number.isSafeInteger(fact.order) || fact.order < 0) {
      if (isPresented) return null;
      continue;
    }
    const previous = semanticFactOrders.get(fact.eventId);
    if (previous !== undefined && previous !== fact.order) return null;
    semanticFactOrders.set(fact.eventId, fact.order);
  }

  const frontier = new Map<string, number>();
  const addFrontier = (eventId: string, order: number | undefined) => {
    if (!Number.isSafeInteger(order) || (order as number) < 0) return false;
    const event = publicTimelineRow(eventId);
    if (!event || event.publicSequence !== order) return false;
    frontier.set(eventId, order as number);
    return true;
  };
  for (const [eventId, order] of semanticFactOrders) {
    if (!input.presentedEventIds.has(eventId)
      && !(input.cursorIsActive === true && input.cursor?.id === eventId)) continue;
    if (!addFrontier(eventId, order)) return null;
  }

  for (const event of input.timeline) {
    if (event.privateToPlayerId !== undefined || event.privateHandTransfer !== undefined) continue;
    const semanticAction = event.type === "card" && PUBLIC_H4_VISIBLE_CARD_ACTIONS.has(event.action ?? "")
      || event.type === "cards" && PUBLIC_H4_VISIBLE_GROUP_ACTIONS.has(event.action ?? "");
    const currentActiveCursor = input.cursorIsActive === true && input.cursor?.id === event.id;
    if (!semanticAction || !input.presentedEventIds.has(event.id) && !currentActiveCursor) continue;
    if (!addFrontier(event.id, event.publicSequence)) return null;
  }

  // A valid Judgement is itself a semantic event, including a settled reveal
  // whose physical zone owner marked the source row presentation:false.
  if (input.presentedEventIds.has(candidate.eventId) || input.cursor?.id === candidate.eventId) {
    if (!addFrontier(candidate.eventId, candidate.order)) return null;
  }
  const candidateAtFrontier = frontier.get(candidate.eventId);
  if (candidateAtFrontier === undefined) return null;
  if (new Set(frontier.values()).size !== frontier.size) return null;
  const newestOrder = [...frontier.values()].reduce((latest, order) => Math.max(latest, order), -1);
  const newest = [...frontier].filter(([, order]) => order === newestOrder);
  return newest.length === 1 && newest[0][0] === candidate.eventId ? candidate : null;
}

export function hasDedicatedPublicCardZoneOwner(input: {
  cardId?: string;
  equipmentCardId?: string;
  judgementCardId?: string;
  publicJudgementCardIds: ReadonlySet<string>;
  discardCardIds: readonly string[];
  handRevealCardId?: string;
}): boolean {
  const { cardId } = input;
  return Boolean(cardId && (input.equipmentCardId === cardId
    || input.judgementCardId === cardId
    || input.publicJudgementCardIds.has(cardId)
    || input.discardCardIds.includes(cardId)
    || input.handRevealCardId === cardId));
}

export function isPublicStageNegationPresentation(input: {
  action: PublicCardDisplayAction | null;
  interactionStage?: string | null;
}): boolean {
  return Boolean(input.action && (input.action.motion?.type === "negation" || input.interactionStage === "NEGATION"));
}

export function narratablePublicStageFacts(input: {
  publicFacts: readonly PublicStageFact[];
  retainedFacts: readonly PublicStageFact[];
  queuedFacts: readonly PublicStageFact[];
}): PublicStageFact[] {
  const candidates = [...input.publicFacts, ...input.retainedFacts, ...input.queuedFacts]
    .filter((fact) => Boolean(fact.rootEventId) && isPublicInteractionOutcomeFact(fact));
  return uniquePublicH4Facts(candidates);
}

export function selectPublicStageCurrentFact(input: {
  facts: readonly PublicStageFact[];
  cursor: PublicCursor;
  interactionStage?: string | null;
  retainedPublicEvent?: PublicStageFact | null;
  timelineEventIds: readonly string[];
  laterPublicPlayEventIds: readonly string[];
}): {
  factAtCursor: PublicStageFact | null;
  isExactCursorFact: boolean;
  currentInteractionFact: PublicStageFact | null;
} {
  const { fact: factAtCursor, isExactCursorFact } = publicH4FactAtPresentationCursor(input.facts, input.cursor);
  const candidate = input.interactionStage !== "NEGATION"
    ? input.cursor ? factAtCursor : factAtCursor ?? input.retainedPublicEvent ?? null
    : null;
  const currentInteractionFact = candidate
    ? selectPublicAnnouncementCandidate([
      {
        value: candidate,
        rootEventId: candidate.rootEventId ?? candidate.eventId,
        checkpointEventId: candidate.eventId,
        priority: 1,
        supersedeOnNewerPublicPlay: !isExactCursorFact,
      },
    ], input.timelineEventIds, input.laterPublicPlayEventIds)
    : null;
  return { factAtCursor, isExactCursorFact, currentInteractionFact };
}

function narrationSnapshot(snapshot: PublicStagePresentationSnapshot | null): PresentationSnapshot | null {
  if (!snapshot) return null;
  return {
    ...snapshot,
    localControl: { source: "CurrentAction", actionRevision: null, kind: null, actorId: null, entitled: false },
    viewerNegationChoice: null,
  };
}

export type PublicCardFaceReferencesByEventId = Readonly<Record<string, string | null | undefined>>;

function faceReferenceForFact(references: PublicCardFaceReferencesByEventId, fact: PublicStageFact): string | null {
  return references[fact.eventId] ?? null;
}

export function derivePublicStageNegationNarration(input: {
  snapshot: PublicStagePresentationSnapshot | null;
  players: readonly PublicActivityPlayer[];
  action: PublicCardDisplayAction | null;
  isNegationPresentation: boolean;
  faceReferencesByEventId: PublicCardFaceReferencesByEventId;
}): PublicNegationNarration | null {
  if (!input.action || !input.isNegationPresentation) return null;
  return derivePublicNegationNarration({
    snapshot: narrationSnapshot(input.snapshot),
    players: input.players,
    rootEventId: input.action.rootEventId,
    publicCardFaceReferenceForFact: (fact) => faceReferenceForFact(input.faceReferencesByEventId, fact),
  });
}

export function derivePublicStageInteractionNarration(input: {
  snapshot: PublicStagePresentationSnapshot | null;
  players: readonly PublicActivityPlayer[];
  currentFact: Pick<PublicStageFact, "eventId" | "rootEventId" | "identity"> | null;
  duelCursorNarration?: PublicInteractionNarration | null;
  liveKirinBowEffectEventId?: string;
  retaliationSettlementOwnsCurrentFact: boolean;
  committedPublicFacts: readonly PublicStageFact[];
  canonicalDiscardCopy?: {
    eventId: string;
    headline: string;
    segments?: PublicInteractionNarration["headlineSegments"];
  };
  faceReferencesByEventId: PublicCardFaceReferencesByEventId;
}): PublicInteractionNarration | null {
  const currentFact = input.currentFact;
  if (!currentFact?.rootEventId || input.retaliationSettlementOwnsCurrentFact) return null;
  const duelCursorNarration = input.duelCursorNarration;
  if (duelCursorNarration?.eventId === currentFact.eventId
    && duelCursorNarration.rootEventId === currentFact.rootEventId
    && duelCursorNarration.interactionId === currentFact.identity.interactionId
    && duelCursorNarration.rootFrameId === currentFact.identity.rootFrameId) return duelCursorNarration;
  return derivePublicInteractionNarration({
    snapshot: narrationSnapshot(input.snapshot),
    players: input.players,
    rootEventId: currentFact.rootEventId,
    interactionId: currentFact.identity.interactionId,
    rootFrameId: currentFact.identity.rootFrameId,
    eventId: currentFact.eventId,
    committedPublicFacts: input.committedPublicFacts,
    publicCardFaceReferenceForFact: (fact) => faceReferenceForFact(input.faceReferencesByEventId, fact),
    ...(input.canonicalDiscardCopy ? { canonicalDiscardCopy: input.canonicalDiscardCopy } : {}),
    ...(input.liveKirinBowEffectEventId ? { liveKirinBowEffectEventId: input.liveKirinBowEffectEventId } : {}),
  });
}

export function publicStageDiscardCandidate(input: {
  announcement: { eventId: string; order: number; cards?: readonly { id: string }[] | null } | null;
  presentedEventIds: ReadonlySet<string>;
  superseded: boolean;
}): { eventId: string; order: number; materialIds?: string[] } | null {
  const announcement = input.announcement;
  if (!announcement || input.presentedEventIds.has(announcement.eventId) || input.superseded) return null;
  const materialIds = announcement.cards?.map((card) => card.id);
  return materialIds?.length
    ? { eventId: announcement.eventId, order: announcement.order, materialIds }
    : { eventId: announcement.eventId, order: announcement.order };
}

export function publicStageDiscardH4Context(settlement: {
  eventId: string;
  cards?: readonly { id: string }[] | null;
} | null | undefined) {
  return settlement ? {
    discardEventId: settlement.eventId,
    discardMaterialIds: settlement.cards?.map((card) => card.id),
  } : {};
}

export function publicStageDiscardIsSuperseded(input: {
  cursorEventId?: string;
  cursorPublicSequence?: number;
  discardEventId?: string;
  discardOrder?: number;
}): boolean {
  return Boolean(input.cursorEventId && input.cursorEventId !== input.discardEventId
    && Number.isSafeInteger(input.cursorPublicSequence)
    && (input.cursorPublicSequence ?? -1) > (input.discardOrder ?? -1));
}

export function publicCardDisplayReadiness(input: {
  action: PublicCardDisplayAction | null;
  sourceName?: string;
  targetName?: string;
  rootActionBlocked: boolean;
}): { enabled: boolean; ready: boolean } {
  const enabled = Boolean(input.action?.motion && input.sourceName
    && (input.action.targetId === null || input.targetName)
    && !input.rootActionBlocked);
  // This is the existing render-eligibility flag only; actual paint/read remains with the renderer report.
  return { enabled, ready: enabled };
}

export function publicEffectFrameOwnership(input: {
  displayReady: boolean;
  action: PublicCardDisplayAction | null;
  interactionNarration: PublicInteractionNarration | null;
  effectNoticeEventId?: string;
  acquisitionSettlements: Parameters<typeof publicRetaliationSettlementOwnsEvent>[1];
}): boolean {
  const activeAction = input.displayReady && input.action?.publicCardEffectFrame ? input.action : null;
  const activeEventIds = new Set([
    activeAction?.publicCardEffectFrame?.eventId,
    activeAction?.publicCardEffectFrame?.activationEventId,
    activeAction?.settlement?.eventId,
  ].filter((eventId): eventId is string => Boolean(eventId)));
  return Boolean(input.effectNoticeEventId
    && (activeEventIds.has(input.effectNoticeEventId)
      || input.interactionNarration?.eventId === input.effectNoticeEventId
      || publicRetaliationSettlementOwnsEvent(input.effectNoticeEventId, input.acquisitionSettlements)));
}

export function publicCardDisplayOwnsStage(input: {
  ready: boolean;
  action: PublicCardDisplayAction | null;
  sourceName?: string;
  targetName?: string;
}): boolean {
  const { action } = input;
  return Boolean(input.ready
    || action?.motion?.type === "attack-dodge" && input.sourceName
      && (action.targetId === null || input.targetName)
    || action?.motion?.type === "duel" && input.sourceName && input.targetName
    || action?.motion?.type === "lust-duel" && input.sourceName
    || (action?.motion?.type === "single-target" || action?.motion?.type === "negation" || action?.motion?.type === "group-root")
      && input.sourceName && (action.targetId === null || input.targetName));
}

export type PublicBeautyNoticeInput = {
  eventId: string;
  heading: string;
  message: string;
  segments?: PublicSkillEventAnnouncement["segments"];
  exiting: boolean;
  beautyRootEventId?: string;
  beautySourceId?: string;
  beautyProofEventId?: string;
  beautyPhase?: "ACTIVATION" | "DRAWN";
};

export function publicBeautyNotice(
  notice: PublicBeautyNoticeInput | null,
  publicSequence?: number,
): PublicSkillEventAnnouncement | null {
  if (!notice?.beautyRootEventId || !notice.beautySourceId || !notice.beautyProofEventId || !notice.beautyPhase) return null;
  return {
    semantics: "PROVEN",
    kind: "SKILL_OUTCOME",
    eventId: notice.eventId,
    publicSequence,
    rootEventId: notice.beautyRootEventId,
    sourceId: notice.beautySourceId,
    proofEventId: notice.beautyProofEventId,
    phase: notice.beautyPhase,
    heading: notice.heading,
    message: notice.message,
    segments: notice.segments,
    exiting: notice.exiting,
  };
}

export function publicBeautyNoticeEligible(input: {
  notice: PublicSkillEventAnnouncement | null;
  scopeMatches: boolean;
  cardDisplayOwnsPresentation: boolean;
  interactionNarration: PublicInteractionNarration | null;
}): boolean {
  return Boolean(input.notice && input.scopeMatches && input.notice.sourceId && input.notice.proofEventId
    && !input.cardDisplayOwnsPresentation && !input.interactionNarration);
}

export function selectPublicStageH4Owner(input: {
  fact?: PublicStageFact | null;
  factIsActive?: boolean;
  judgement?: {
    presentation: PublicJudgementPresentation;
    isActive: boolean;
    replacementFrameMatches: boolean;
  } | null;
  cardDisplay?: Parameters<typeof selectPublicH4AnnouncementOwner>[0]["cardDisplay"];
  discard?: Parameters<typeof selectPublicH4AnnouncementOwner>[0]["discard"];
  skillEvent?: Parameters<typeof selectPublicH4AnnouncementOwner>[0]["skillEvent"];
  interactionEventId?: string;
}): {
  owner: ReturnType<typeof selectPublicH4AnnouncementOwner>;
  suppressDuplicatePublicCardAnnouncement: boolean;
} {
  const owner = selectPublicH4AnnouncementOwner({
    fact: input.fact,
    factIsActive: input.factIsActive,
    judgement: input.judgement,
    cardDisplay: input.cardDisplay,
    discard: input.discard,
    skillEvent: input.skillEvent,
  });
  return {
    owner,
    // The owner arbitration chooses one existing H4 surface for the current
    // semantic checkpoint. CardDisplay still renders its physical card, but
    // its separate announcement must not race a different canonical owner.
    suppressDuplicatePublicCardAnnouncement: Boolean(owner
      && owner.owner !== "PublicCardDisplay" && input.cardDisplay),
  };
}

export function publicDisplayOwnedResponseHistory(input: {
  action: PublicCardDisplayAction | null;
  ownership: {
    ready: boolean;
    roomCode: string;
    viewerId: string;
    actionKey: string;
    scopeGeneration: string;
    eventIds: ReadonlySet<string>;
    cardIds: ReadonlySet<string>;
  };
  expected: { roomCode: string; viewerId: string; actionKey: string; scopeGeneration: string };
}): NonNullable<PublicCardDisplayAction["responseHistory"]> {
  const { action, ownership, expected } = input;
  if (!action || !ownership.ready || ownership.roomCode !== expected.roomCode
    || ownership.viewerId !== expected.viewerId || ownership.actionKey !== expected.actionKey
    || ownership.scopeGeneration !== expected.scopeGeneration) return [];
  const duelJourneyOwnsRootAndAttacks = action.motion?.type === "duel" || action.motion?.type === "lust-duel";
  return (action.responseHistory ?? []).filter((response) => {
    const responseCards = response.cardFaces ?? (response.cardFace ? [response.cardFace] : []);
    return ownership.eventIds.has(response.eventId)
      && responseCards.length > 0
      && responseCards.every((card) => ownership.cardIds.has(card.id))
      && (!duelJourneyOwnsRootAndAttacks || Number.isInteger(response.ordinal));
  });
}

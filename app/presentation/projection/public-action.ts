import { cardDefinition } from "../../../game/cards";
import { PUBLIC_H4_CARD_KIND_REFERENCES, type PublicH4Segment } from "../../../game/public-h4-copy";
import { compactLustDuelOrderMessage, compactLustDuelResultMessage } from "../../lust-public-copy";
import type {
  PresentationSnapshotAttackDodgeResponse,
  PresentationSnapshotBumperHarvestProgress,
  PresentationSnapshotBumperHarvestSettlement,
  PresentationSnapshotDuelExchange,
  PresentationSnapshotGroupProgress,
  PresentationSnapshotGroupSettlement,
  PresentationSnapshotLustDuelExchange,
  PresentationSnapshotOathRecipientScope,
  PresentationSnapshotRootAction,
  PresentationSnapshotSelfTargetAction,
  PresentationSnapshotSkillEffectAction,
  PresentationSnapshotSkillEffectSettlement,
  PresentationSnapshotAttackHitSettlement,
  PresentationSnapshotDismantleSettlement,
} from "../../../game/presentation-snapshot";
import { formatCommittedPublicOutcomeWithSegments, type PublicNegationNarration } from "../../../game/public-activity";
import type { projectOathRecoveryCandidate } from "./group-harvest";
import type { Card, CardKind } from "../../../game/model";
import type { CardEvent, CardGroupEvent, GameEvent } from "../../room-session/room-contracts";
import type { PublicCardDisplayAction } from "../../public-card-display";
import type { PublicCardEffectFrameView } from "../journeys/contracts";

type PublicPlayerIdentity = Readonly<{ id: string; name: string }>;
type PublicResponseNode = NonNullable<PublicCardDisplayAction["responses"]>[number];
type SerpentPublicFrame = Readonly<{
  accessibleLabel: string;
  publicNotice: string;
  publicNoticeSegments?: readonly PublicH4Segment[];
  publicNoticeCompact?: string;
  frame: PublicCardEffectFrameView;
}>;

type GroupSettlementCandidate = Readonly<{
  settlement: PresentationSnapshotGroupSettlement;
  rootEvent: CardEvent;
  source: PublicPlayerIdentity;
  targets: readonly unknown[];
  exiting: boolean;
}>;

type BumperHarvestSettlementCandidate = Readonly<{
  settlement: PresentationSnapshotBumperHarvestSettlement;
  rootEvent: CardEvent;
  source: PublicPlayerIdentity;
  targets: readonly unknown[];
  exiting: boolean;
}>;

type OathRootCandidate = Readonly<{
  scope: PresentationSnapshotOathRecipientScope;
  rootEvent: CardEvent;
  source: PublicPlayerIdentity;
  responses: readonly PublicResponseNode[];
}>;
type OathRecoveryCandidate = NonNullable<ReturnType<typeof projectOathRecoveryCandidate>>;

type BumperHarvestRootCandidate = Readonly<{
  progress: PresentationSnapshotBumperHarvestProgress;
  rootEvent: CardEvent;
  source: PublicPlayerIdentity;
  responses: readonly PublicResponseNode[];
  publicResponseHistory: readonly PublicResponseNode[];
  isNegationScene: boolean;
  currentParticipantIsProven: boolean;
  negationProofIsValid: boolean;
}>;

type HalberdOrderedRootCandidate = Readonly<{
  rootProof: NonNullable<PresentationSnapshotGroupProgress["orderedAttackRoot"]>;
  rootEvent: CardEvent;
  source: PublicPlayerIdentity;
}>;

type GroupTargetBranchCandidate = Readonly<{
  group: PresentationSnapshotGroupProgress & { cardKind: "RainingArrows" | "BarbarianInvasion" };
  rootEvent: CardEvent;
  source: PublicPlayerIdentity;
  groupTargetEffectScope: object | null;
  responses: readonly PublicResponseNode[];
  responseHistory: readonly PublicResponseNode[];
}>;

type SkillEffectActionCandidate = Readonly<{
  action: PresentationSnapshotSkillEffectAction;
  source: PublicPlayerIdentity;
  target: PublicPlayerIdentity;
}>;

type SkillEffectSettlementCandidate = Readonly<{
  action: PresentationSnapshotSkillEffectSettlement;
  source: PublicPlayerIdentity;
  target: PublicPlayerIdentity;
  exiting: boolean;
}>;

type DismantleSettlementCandidate = Readonly<{
  action: PresentationSnapshotDismantleSettlement;
  rootEvent: CardEvent;
  source: PublicPlayerIdentity;
  target: PublicPlayerIdentity;
  exiting: boolean;
}>;

type AttackHitSettlementCandidate = Readonly<{
  action: PresentationSnapshotAttackHitSettlement;
  rootEvent: CardEvent | CardGroupEvent;
  source: PublicPlayerIdentity;
  target: PublicPlayerIdentity;
  serpentSpearProof: Readonly<{ sourceCards: readonly Card[] }> | null;
  exiting: boolean;
}>;

type DuelExchangeCandidate = Readonly<{
  exchange: PresentationSnapshotDuelExchange;
  rootEvent: CardEvent;
  source: PublicPlayerIdentity;
  target: PublicPlayerIdentity;
  negationResponses: readonly Readonly<{
    response: NonNullable<PresentationSnapshotDuelExchange["negationResponses"]>[number];
    responseEvent: CardEvent;
    responseActor: PublicPlayerIdentity;
  }>[];
  responses: readonly Readonly<{
    response: PresentationSnapshotDuelExchange["responses"][number];
    responseEvent: CardEvent | CardGroupEvent;
    responseActor: PublicPlayerIdentity;
    responseTarget: PublicPlayerIdentity;
    cardFaces: readonly Card[];
    serpentFrame?: SerpentPublicFrame;
  }>[];
}>;

type LustDuelActionCandidate = Readonly<{
  exchange: PresentationSnapshotLustDuelExchange;
  costFrame: Readonly<{
    costCard: Card;
    firstParticipant: PublicPlayerIdentity;
    secondParticipant: PublicPlayerIdentity;
    firstActor: PublicPlayerIdentity;
  }>;
  responses: readonly Readonly<{
    response: PresentationSnapshotLustDuelExchange["responses"][number];
    responseEvent: GameEvent;
    responseActor: PublicPlayerIdentity;
    responseTarget: PublicPlayerIdentity;
    cardFaces: readonly Card[];
    serpentFrame?: SerpentPublicFrame;
  }>[];
  settlementCopy: Readonly<{ message: string }> | null;
}>;

type AttackDodgeDisplayCandidate = Readonly<{
  proof: PresentationSnapshotAttackDodgeResponse;
  rootEvent: CardEvent | CardGroupEvent;
  responseEvent: CardEvent;
}>;

type SelfTargetCandidate = Readonly<{
  action: PresentationSnapshotSelfTargetAction;
  event: CardEvent;
  source: PublicPlayerIdentity;
}>;

type PublicCopy = Readonly<{
  message: string;
  compactMessage?: string;
  segments?: readonly PublicH4Segment[];
  eventId?: string;
  actorId?: string;
}>;

function eventWasPlayedAsAttack(event: GameEvent | CardEvent | CardGroupEvent): boolean {
  return "playedAs" in event && typeof event.playedAs === "string" && event.playedAs.toLowerCase() === "attack";
}

export type PreAcquisitionPublicActionSelectionInput = Readonly<{
  heldNegationAction: PublicCardDisplayAction | null;
  serpentGroupResponseAction: PublicCardDisplayAction | null;
  lustDuel: LustDuelActionCandidate | null;
  groupSettlement: GroupSettlementCandidate | null;
  bumperHarvestSettlement: BumperHarvestSettlementCandidate | null;
  oathRoot: OathRootCandidate | null;
  oathRecovery?: OathRecoveryCandidate | null;
  bumperHarvestRoot: BumperHarvestRootCandidate | null;
  halberdRoot: HalberdOrderedRootCandidate | null;
  groupTargetBranch: GroupTargetBranchCandidate | null;
  skillEffectAction: SkillEffectActionCandidate | null;
  skillEffectSettlement: SkillEffectSettlementCandidate | null;
  dismantleSettlement: DismantleSettlementCandidate | null;
  harvestPublicNarration: PublicNegationNarration | null;
  harvestEffectRecipient: Readonly<{ participantId: string; participantName: string }> | null;
  groupTargetNegationNarration: PublicNegationNarration | null;
}>;

export type PreAcquisitionPublicActionPlan =
  | Readonly<{ kind: "existing-action"; action: PublicCardDisplayAction }>
  | Readonly<{ kind: "lust-duel"; candidate: LustDuelActionCandidate }>
  | Readonly<{ kind: "group-settlement"; candidate: GroupSettlementCandidate }>
  | Readonly<{ kind: "harvest-settlement"; candidate: BumperHarvestSettlementCandidate }>
  | Readonly<{ kind: "oath-root"; candidate: OathRootCandidate }>
  | Readonly<{ kind: "oath-recovery"; candidate: OathRecoveryCandidate }>
  | Readonly<{ kind: "harvest-root"; candidate: BumperHarvestRootCandidate; narration: PublicNegationNarration | null; recipient: Readonly<{ participantId: string; participantName: string }> | null }>
  | Readonly<{ kind: "halberd-root"; candidate: HalberdOrderedRootCandidate }>
  | Readonly<{ kind: "group-target-root"; candidate: GroupTargetBranchCandidate; narration: PublicNegationNarration | null }>
  | Readonly<{ kind: "skill-action"; candidate: SkillEffectActionCandidate }>
  | Readonly<{ kind: "skill-settlement"; candidate: SkillEffectSettlementCandidate }>
  | Readonly<{ kind: "dismantle-settlement"; candidate: DismantleSettlementCandidate }>;

export function selectPreAcquisitionPublicAction(
  input: PreAcquisitionPublicActionSelectionInput,
): PreAcquisitionPublicActionPlan | null {
  if (input.heldNegationAction) return { kind: "existing-action", action: input.heldNegationAction };
  if (input.serpentGroupResponseAction) return { kind: "existing-action", action: input.serpentGroupResponseAction };
  if (input.lustDuel) return { kind: "lust-duel", candidate: input.lustDuel };
  if (input.groupSettlement) return { kind: "group-settlement", candidate: input.groupSettlement };
  if (input.bumperHarvestSettlement) return { kind: "harvest-settlement", candidate: input.bumperHarvestSettlement };
  if (input.oathRecovery?.latest) return { kind: "oath-recovery", candidate: input.oathRecovery };
  if (input.oathRoot) return { kind: "oath-root", candidate: input.oathRoot };
  if (input.bumperHarvestRoot) return {
    kind: "harvest-root",
    candidate: input.bumperHarvestRoot,
    narration: input.harvestPublicNarration,
    recipient: input.harvestEffectRecipient,
  };
  if (input.halberdRoot) return { kind: "halberd-root", candidate: input.halberdRoot };
  if (input.groupTargetBranch) return {
    kind: "group-target-root",
    candidate: input.groupTargetBranch,
    narration: input.groupTargetNegationNarration,
  };
  if (input.skillEffectAction) return { kind: "skill-action", candidate: input.skillEffectAction };
  if (input.skillEffectSettlement) return { kind: "skill-settlement", candidate: input.skillEffectSettlement };
  if (input.dismantleSettlement) return { kind: "dismantle-settlement", candidate: input.dismantleSettlement };
  return null;
}

export type PreAcquisitionPublicActionBuildOptions = Readonly<{
  roomCode: string;
  seenEventIds: ReadonlySet<string>;
  players: readonly PublicPlayerIdentity[];
  lustPublicCardEffectFrame: PublicCardEffectFrameView | null;
}>;

export function lustDuelEffectAccessibleMessage(candidate: LustDuelActionCandidate): string {
  return `${candidate.costFrame.firstParticipant.name} vs. ${candidate.costFrame.secondParticipant.name} · ${candidate.costFrame.firstActor.name} attacks first.`;
}

function buildLustDuelAction(
  candidate: LustDuelActionCandidate,
  input: PreAcquisitionPublicActionBuildOptions,
): PublicCardDisplayAction {
  const exchange = candidate.exchange;
  const orderAccessibleMessage = lustDuelEffectAccessibleMessage(candidate);
  const orderedMessage = compactLustDuelOrderMessage(
    candidate.costFrame.firstParticipant,
    candidate.costFrame.secondParticipant,
    candidate.costFrame.firstActor,
  ) ?? "LUST Duel order unavailable.";
  const settlement = exchange.settlement;
  return {
    key: ["lust-duel", exchange.interactionId, exchange.rootFrameId,
      exchange.root.activationEventId, exchange.root.costEventId].join(":"),
    interactionId: exchange.interactionId,
    rootFrameId: exchange.rootFrameId,
    rootEventId: exchange.root.costEventId,
    sourceId: exchange.root.ownerId,
    targetId: null,
    cardFace: candidate.costFrame.costCard,
    cardLabel: "LUST",
    ariaLabel: candidate.settlementCopy?.message ?? `Diao Chan used Lust: ${orderAccessibleMessage}`,
    publicNotice: candidate.settlementCopy?.message
      ?? (candidate.responses.at(-1)?.responseEvent.type === "message"
        ? `${candidate.responses.at(-1)?.responseActor.name} provided an Attack in the Lust Duel.`
        : undefined),
    motion: {
      type: "lust-duel",
      scopeKey: [input.roomCode, exchange.interactionId, exchange.rootFrameId,
        exchange.root.activationEventId].join(":"),
      freshEventIds: [exchange.root.costEventId,
        ...candidate.responses.map(({ response }) => response.responseEventId)]
        .filter((eventId) => !input.seenEventIds.has(eventId)),
    },
    lustCostFrame: {
      activationEventId: exchange.root.activationEventId,
      title: "LUST",
      message: orderedMessage,
      accessibleMessage: orderAccessibleMessage,
      compactMessage: compactLustDuelOrderMessage(
        candidate.costFrame.firstParticipant,
        candidate.costFrame.secondParticipant,
        candidate.costFrame.firstActor,
      ) ?? undefined,
    },
    ...(input.lustPublicCardEffectFrame
      ? { publicCardEffectFrame: input.lustPublicCardEffectFrame }
      : {}),
    ...(settlement ? {
      publicNoticeCompact: compactLustDuelResultMessage(
        input.players.find((player) => player.id === settlement.failedPlayerId)?.name,
        input.players.find((player) => player.id === settlement.damageSourceId)?.name,
        settlement.damageAmount,
      ),
      settlement: {
        eventId: settlement.eventId,
        outcome: settlement.outcome === "DAMAGE_APPLIED"
          ? "LUST_DUEL_DAMAGE_APPLIED" as const : "LUST_DUEL_DAMAGE_PREVENTED" as const,
        exiting: false,
        readRemainingMs: settlement.readRemainingMs,
      },
    } : {}),
    ...(candidate.responses.length ? {
      responses: candidate.responses.map(({ response, responseActor, responseTarget, cardFaces, responseEvent, serpentFrame }) => ({
        eventId: response.responseEventId,
        ordinal: response.ordinal,
        actorId: response.responseActorId,
        actorName: responseActor.name,
        targetName: responseTarget.name,
        ...(cardFaces.length ? { cardFace: cardFaces[0], cardFaces } : {}),
        ...(serpentFrame ? {
          publicNotice: serpentFrame.publicNotice,
          publicNoticeSegments: serpentFrame.publicNoticeSegments,
          publicNoticeCompact: serpentFrame.publicNoticeCompact,
          publicCardEffectFrame: serpentFrame.frame,
        } : {}),
        ...(eventWasPlayedAsAttack(responseEvent)
          && cardFaces.some((card) => card.kind !== "Attack")
          ? { semanticLabel: "AS ATTACK" }
          : {}),
        ariaLabel: serpentFrame?.accessibleLabel ?? `${responseActor.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} targeting ${responseTarget.name}`,
      })),
    } : {}),
  };
}

function buildGroupSettlementAction(candidate: GroupSettlementCandidate, roomCode: string): PublicCardDisplayAction {
  const settlement = candidate.settlement;
  return {
    key: ["group", settlement.interactionId, settlement.groupFrameId, candidate.rootEvent.id].join(":"),
    rootEventId: candidate.rootEvent.id,
    interactionId: settlement.interactionId,
    rootFrameId: settlement.groupFrameId,
    sourceId: settlement.sourceId,
    targetId: null,
    cardFace: candidate.rootEvent.card,
    cardKind: settlement.cardKind,
    cardLabel: cardDefinition(settlement.cardKind).name.toUpperCase(),
    publicResolvedCount: { count: candidate.targets.length, noun: "targets" },
    ariaLabel: `${candidate.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES[settlement.cardKind]}. ${candidate.targets.length} targets resolved.`,
    motion: {
      type: "group-root",
      scopeKey: [roomCode, settlement.interactionId, settlement.groupFrameId, candidate.rootEvent.id].join(":"),
      freshEventIds: [],
    },
    settlement: { eventId: settlement.eventId, outcome: "GROUP_RESOLVED", exiting: candidate.exiting },
  };
}

function buildHarvestSettlementAction(candidate: BumperHarvestSettlementCandidate): PublicCardDisplayAction {
  const settlement = candidate.settlement;
  return {
    key: ["bumper-harvest", settlement.interactionId, settlement.rootFrameId, candidate.rootEvent.id].join(":"),
    rootEventId: candidate.rootEvent.id,
    sourceId: settlement.sourceId,
    targetId: null,
    cardFace: candidate.rootEvent.card,
    cardKind: "BumperHarvest",
    cardLabel: cardDefinition("BumperHarvest").name.toUpperCase(),
    publicResolvedCount: { count: candidate.targets.length, noun: "choices" },
    ariaLabel: `${candidate.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.BumperHarvest}. ${candidate.targets.length} choices resolved.`,
    settlement: { eventId: settlement.eventId, outcome: "BUMPER_HARVEST_RESOLVED", exiting: candidate.exiting },
  };
}

function buildOathRootAction(candidate: OathRootCandidate, input: PreAcquisitionPublicActionBuildOptions): PublicCardDisplayAction {
  const scope = candidate.scope;
  return {
    key: ["oath", scope.interactionId, scope.rootFrameId, candidate.rootEvent.id].join(":"),
    rootEventId: candidate.rootEvent.id,
    sourceId: scope.sourceId,
    targetId: null,
    cardFace: candidate.rootEvent.card,
    cardKind: "Oath",
    cardLabel: cardDefinition("Oath").name.toUpperCase(),
    ariaLabel: `${candidate.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Oath}.`,
    phaseNotice: candidate.responses.length ? "NEGATION RESPONSE" : "NEGATION MAY BE PLAYED",
    motion: {
      type: "negation",
      scopeKey: [input.roomCode, scope.interactionId, candidate.rootEvent.id].join(":"),
      freshEventIds: [candidate.rootEvent.id, ...candidate.responses.map((response) => response.eventId)]
        .filter((eventId) => !input.seenEventIds.has(eventId)),
    },
    ...(candidate.responses.length ? { responses: candidate.responses } : {}),
  };
}

function buildOathRecoveryAction(candidate: OathRecoveryCandidate, input: PreAcquisitionPublicActionBuildOptions): PublicCardDisplayAction {
  const { root, source, fact, recipients } = candidate;
  const copy = formatCommittedPublicOutcomeWithSegments(fact.committedOutcome!, [source, ...recipients]);
  const headline = copy?.message ?? "Oath recovery resolved.";
  return {
    key: ["oath", fact.identity.interactionId, fact.frameId, root.id].join(":"),
    rootEventId: root.id, interactionId: fact.identity.interactionId, rootFrameId: fact.frameId,
    checkpointId: fact.identity.checkpointId, presentationRevision: fact.identity.presentationRevision,
    sourceId: source.id, targetId: null, cardFace: root.card, cardKind: "Oath",
    cardLabel: cardDefinition("Oath").name.toUpperCase(), ariaLabel: headline, phaseNotice: "RECOVERY RESOLVED",
    motion: { type: "negation", scopeKey: [input.roomCode, fact.identity.interactionId, root.id].join(":"), freshEventIds: [] },
    publicInteractionNarration: {
      eventId: fact.eventId, publicSequence: fact.order, rootEventId: root.id,
      interactionId: fact.identity.interactionId, rootFrameId: fact.frameId, actorId: source.id,
      checkpointId: fact.identity.checkpointId, headline, headlineSegments: copy?.segments,
      compactHeadline: headline, accessibleLabel: headline, phase: "FINAL",
    },
  };
}

function buildHarvestRootAction(
  candidate: BumperHarvestRootCandidate,
  narration: PublicNegationNarration | null,
  recipient: Readonly<{ participantId: string; participantName: string }> | null,
  input: PreAcquisitionPublicActionBuildOptions,
): PublicCardDisplayAction {
  const progress = candidate.progress;
  return {
    key: ["bumper-harvest", progress.interactionId, progress.rootFrameId, candidate.rootEvent.id].join(":"),
    rootEventId: candidate.rootEvent.id,
    interactionId: progress.interactionId,
    rootFrameId: progress.rootFrameId,
    checkpointId: progress.checkpointId,
    sourceId: progress.sourceId,
    targetId: null,
    cardFace: candidate.rootEvent.card,
    ...(narration ? { publicNegationNarration: narration } : {}),
    ...(candidate.publicResponseHistory.length ? { responseHistory: candidate.publicResponseHistory } : {}),
    ...(candidate.isNegationScene ? {
      ...(candidate.currentParticipantIsProven && candidate.negationProofIsValid
        ? { phaseNotice: candidate.responses.length ? "NEGATION RESPONSE" : "NEGATION MAY BE PLAYED" }
        : {}),
      ...(recipient ? { harvestEffectRecipient: recipient } : {}),
      ...(candidate.responses.length ? { responses: candidate.responses } : {}),
    } : {}),
    motion: {
      type: candidate.isNegationScene ? "negation" : "group-root",
      scopeKey: [input.roomCode, progress.interactionId, candidate.rootEvent.id].join(":"),
      freshEventIds: candidate.isNegationScene
        ? [candidate.rootEvent.id, ...candidate.responses.map((response) => response.eventId)]
          .filter((eventId) => !input.seenEventIds.has(eventId))
        : [],
    },
    cardKind: "BumperHarvest",
    cardLabel: cardDefinition("BumperHarvest").name.toUpperCase(),
    ariaLabel: `${candidate.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.BumperHarvest}.`,
  };
}

function buildHalberdRootAction(candidate: HalberdOrderedRootCandidate): PublicCardDisplayAction {
  const proof = candidate.rootProof;
  return {
    key: ["halberd-ordered-attack", proof.interactionId, proof.groupFrameId, proof.rootEventId].join(":"),
    rootEventId: proof.rootEventId,
    interactionId: proof.interactionId,
    rootFrameId: proof.groupFrameId,
    sourceId: proof.sourceId,
    targetId: null,
    cardFace: candidate.rootEvent.card,
    cardKind: "Attack",
    ariaLabel: `${candidate.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack}.`,
  };
}

function buildGroupTargetRootAction(
  candidate: GroupTargetBranchCandidate,
  narration: PublicNegationNarration | null,
  input: PreAcquisitionPublicActionBuildOptions,
): PublicCardDisplayAction {
  const group = candidate.group;
  return {
    key: ["group", group.interactionId, group.groupFrameId, candidate.rootEvent.id].join(":"),
    rootEventId: candidate.rootEvent.id,
    interactionId: group.interactionId,
    rootFrameId: group.groupFrameId,
    checkpointId: group.checkpointId,
    presentationRevision: group.presentationRevision,
    sourceId: candidate.source.id,
    targetId: null,
    cardFace: candidate.rootEvent.card,
    motion: {
      type: "group-root",
      scopeKey: [input.roomCode, group.interactionId, group.groupFrameId, candidate.rootEvent.id].join(":"),
      freshEventIds: [candidate.rootEvent.id,
        ...candidate.responseHistory.map((response) => response.eventId),
        ...candidate.responses.map((response) => response.eventId)]
        .filter((eventId) => !input.seenEventIds.has(eventId)),
    },
    ...(narration ? { publicNegationNarration: narration } : {}),
    ...(candidate.responseHistory.length ? { responseHistory: candidate.responseHistory } : {}),
    ...(candidate.groupTargetEffectScope ? {
      phaseNotice: candidate.responses.length ? "NEGATION RESPONSE" : "NEGATION MAY BE PLAYED",
      ...(candidate.responses.length ? { responses: candidate.responses } : {}),
    } : {}),
    cardKind: group.cardKind,
    cardLabel: cardDefinition(group.cardKind).name.toUpperCase(),
    ariaLabel: `${candidate.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES[group.cardKind]}.`,
  };
}

function buildSkillAction(candidate: SkillEffectActionCandidate): PublicCardDisplayAction {
  return {
    key: ["effect", candidate.action.effectId, candidate.action.rootEventId, candidate.action.sourceId, candidate.action.targetId].join(":"),
    rootEventId: candidate.action.rootEventId,
    sourceId: candidate.action.sourceId,
    targetId: candidate.action.targetId,
    cardLabel: "SOWING DISTRUST",
    ariaLabel: `${candidate.source.name} used Sowing Distrust targeting ${candidate.target.name}`,
  };
}

function buildSkillSettlementAction(candidate: SkillEffectSettlementCandidate): PublicCardDisplayAction {
  return {
    key: ["effect", candidate.action.effectId, candidate.action.rootEventId, candidate.action.sourceId, candidate.action.targetId, "settled", candidate.action.eventId].join(":"),
    rootEventId: candidate.action.rootEventId,
    sourceId: candidate.action.sourceId,
    targetId: candidate.action.targetId,
    cardLabel: "SOWING DISTRUST",
    ariaLabel: `${candidate.source.name} used Sowing Distrust targeting ${candidate.target.name}. Resolved: ${candidate.action.outcome === "SUITS_MATCHED" ? "suits matched" : "suits differed"}`,
    settlement: { eventId: candidate.action.eventId, outcome: candidate.action.outcome, exiting: candidate.exiting },
  };
}

function buildDismantleSettlementAction(
  candidate: DismantleSettlementCandidate,
  input: PreAcquisitionPublicActionBuildOptions,
): PublicCardDisplayAction {
  const action = candidate.action;
  return {
    key: ["dismantle-settlement", action.rootEventId, action.eventId].join(":"),
    rootEventId: action.rootEventId,
    ...(action.rootInteractionId ? { interactionId: action.rootInteractionId } : {}),
    ...(action.rootFrameId ? { rootFrameId: action.rootFrameId } : {}),
    sourceId: action.sourceId,
    targetId: action.targetId,
    cardKind: "Dismantle",
    cardFace: candidate.rootEvent.card,
    cardLabel: "BURNING BRIDGE",
    ariaLabel: `${candidate.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Dismantle} targeting ${candidate.target.name}`,
    motion: {
      type: "single-target",
      scopeKey: [input.roomCode, action.rootEventId].join(":"),
      freshEventIds: input.seenEventIds.has(action.rootEventId) ? [] : [action.rootEventId],
    },
    settlement: {
      eventId: action.eventId,
      rootEventId: action.rootEventId,
      rootResolutionId: action.rootResolutionId,
      sourceId: action.sourceId,
      targetId: action.targetId,
      outcome: action.outcome,
      exiting: candidate.exiting,
      targetCardMovement: {
        sourceZone: action.sourceZone,
        affectedCardOwnerId: action.affectedCardOwnerId,
        destinationZone: action.destinationZone,
        destinationOwnerId: action.destinationOwnerId,
        ...(action.affectedCardFace ? { affectedCardFace: action.affectedCardFace } : {}),
      },
    },
  };
}

export function buildPreAcquisitionPublicAction(
  plan: PreAcquisitionPublicActionPlan | null,
  input: PreAcquisitionPublicActionBuildOptions,
): PublicCardDisplayAction | null {
  if (!plan) return null;
  switch (plan.kind) {
    case "existing-action": return plan.action;
    case "lust-duel": return buildLustDuelAction(plan.candidate, input);
    case "group-settlement": return buildGroupSettlementAction(plan.candidate, input.roomCode);
    case "harvest-settlement": return buildHarvestSettlementAction(plan.candidate);
    case "oath-root": return buildOathRootAction(plan.candidate, input);
    case "oath-recovery": return buildOathRecoveryAction(plan.candidate, input);
    case "harvest-root": return buildHarvestRootAction(plan.candidate, plan.narration, plan.recipient, input);
    case "halberd-root": return buildHalberdRootAction(plan.candidate);
    case "group-target-root": return buildGroupTargetRootAction(plan.candidate, plan.narration, input);
    case "skill-action": return buildSkillAction(plan.candidate);
    case "skill-settlement": return buildSkillSettlementAction(plan.candidate);
    case "dismantle-settlement": return buildDismantleSettlementAction(plan.candidate, input);
  }
}

export function singleTargetNegationOwnsRoot(input: Readonly<{
  useJourney: boolean;
  candidate: Readonly<{ root: Readonly<{ cardKind: CardKind | null }>; rootEvent: Readonly<{ id: string }> }> | null;
  rootAction: PresentationSnapshotRootAction | null;
}>): boolean {
  return Boolean(input.useJourney && input.candidate
    && (!input.rootAction || input.rootAction.rootEventId === input.candidate.rootEvent.id));
}

export type PostAcquisitionPublicActionSelectionInput = Readonly<{
  attackHit: AttackHitSettlementCandidate | null;
  duelNegationAction: PublicCardDisplayAction | null;
  duelExchange: DuelExchangeCandidate | null;
  duelStageOwner: string | null;
  singleTargetOwnsRoot: boolean;
  singleTargetAction: PublicCardDisplayAction | null;
  rootAction: PresentationSnapshotRootAction | null;
  rootCardFace: Card | null;
  attackDodgeOwnsCurrentRoot: boolean;
  attackDodge: AttackDodgeDisplayCandidate | null;
  fallbackNegationCandidate: boolean;
  selfTarget: SelfTargetCandidate | null;
  roomCode: string;
  seenEventIds: ReadonlySet<string>;
  pendingAttackDodgeEventIds: ReadonlySet<string>;
  attackHitSerpentFrame: SerpentPublicFrame | null;
  duelExchangeAttackCopy: PublicCopy | null;
  duelExchangeAttackFaceCopy: PublicCopy | null;
  rootActionKey: string;
  rootActionName: string | null;
  rootActionPhysicalActorName: string | undefined;
  rootActionSourceName: string | undefined;
  rootActionTargetName: string | undefined;
  rootActionHasSharedNotice: boolean;
  rootActionSharedNotice: string | undefined;
  rootActionSerpentFrame: SerpentPublicFrame | null;
  rootActionAttackResponseNotice: string | undefined;
  attackDodgeSerpentFrame: SerpentPublicFrame | null;
  attackDodgeSerpentProofPresent: boolean;
  attackDodgeRootSerpentPhysicalCard: Card | null | undefined;
  attackDodgeBlockMessage: string | undefined;
  attackDodgeSettlementExiting: boolean;
  attackDodgeRootSourceName: string | undefined;
  attackDodgeTargetName: string | undefined;
  attackDodgeResponseActorName: string | undefined;
}>;

function buildAttackHitAction(input: PostAcquisitionPublicActionSelectionInput): PublicCardDisplayAction {
  const candidate = input.attackHit!;
  const action = candidate.action;
  const frame = input.attackHitSerpentFrame;
  return {
    key: ["attack-hit-settlement", action.rootEventId, action.eventId].join(":"),
    rootEventId: action.rootEventId,
    sourceId: action.sourceId,
    targetId: action.targetId,
    cardKind: "Attack",
    cardFace: frame && candidate.serpentSpearProof
      ? candidate.serpentSpearProof.sourceCards[0]
      : candidate.rootEvent.type === "card" ? candidate.rootEvent.card : undefined,
    cardLabel: frame ? "SERPENT SPEAR · AS ATTACK" : "ATTACK",
    ariaLabel: frame?.accessibleLabel
      ?? `${candidate.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} targeting ${candidate.target.name}`,
    ...(frame ? {
      publicNotice: frame.publicNotice,
      publicNoticeSegments: frame.publicNoticeSegments,
      publicNoticeCompact: frame.publicNoticeCompact,
      publicCardEffectFrame: frame.frame,
    } : {}),
    motion: {
      type: "attack-dodge",
      scopeKey: [input.roomCode, action.rootEventId].join(":"),
      rootFresh: input.pendingAttackDodgeEventIds.has(action.rootEventId),
      responseFresh: false,
      deflectionFresh: false,
    },
    settlement: { eventId: action.eventId, outcome: action.outcome, exiting: candidate.exiting },
  };
}

function buildDuelExchangeAction(input: PostAcquisitionPublicActionSelectionInput): PublicCardDisplayAction {
  const candidate = input.duelExchange!;
  const exchange = candidate.exchange;
  const attackCopy = input.duelExchangeAttackCopy;
  const faceCopy = input.duelExchangeAttackFaceCopy;
  return {
    key: ["duel", exchange.interactionId, exchange.rootFrameId, exchange.root.eventId, exchange.root.sourceId, exchange.root.targetId].join(":"),
    interactionId: exchange.interactionId,
    rootFrameId: exchange.rootFrameId,
    checkpointId: exchange.checkpointId,
    presentationRevision: exchange.presentationRevision,
    rootEventId: exchange.root.eventId,
    sourceId: exchange.root.sourceId,
    targetId: exchange.root.targetId,
    cardKind: "Duel",
    cardFace: candidate.rootEvent.card,
    cardLabel: "DUEL",
    ariaLabel: `${candidate.source.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Duel} targeting ${candidate.target.name}`,
    // The exact cursor H4 is selected by the shared Duel semantic owner. A
    // zero-response exchange still needs its committed root announcement.
    suppressAnnouncement: false,
    ...(attackCopy ? {
      publicNotice: faceCopy?.message ?? attackCopy.message,
      publicNoticeCompact: faceCopy?.message ?? attackCopy.compactMessage,
      ...(faceCopy ? { publicNoticeSegments: faceCopy.segments } : {}),
      publicNoticeEventId: attackCopy.eventId,
    } : {}),
    motion: {
      type: "duel",
      scopeKey: [input.roomCode, exchange.interactionId, exchange.rootFrameId, exchange.root.eventId].join(":"),
      freshEventIds: [
        exchange.root.eventId,
        ...candidate.negationResponses.map(({ response }) => response.responseEventId),
        ...candidate.responses.map(({ response }) => response.responseEventId),
      ].filter((eventId) => !input.seenEventIds.has(eventId)),
    },
    ...(candidate.negationResponses.length || candidate.responses.length ? {
      responses: [
        ...candidate.negationResponses.map(({ response, responseEvent, responseActor }) => ({
          eventId: response.responseEventId,
          ordinal: response.ordinal,
          actorId: response.responseActorId,
          actorName: responseActor.name,
          cardFace: responseEvent.card,
          ariaLabel: `${responseActor.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Negation} during ${candidate.source.name}'s ${PUBLIC_H4_CARD_KIND_REFERENCES.Duel}.`,
        })),
        ...candidate.responses.map(({ response, responseEvent, responseActor, decisionActor, responseTarget, cardFaces, serpentFrame }) => ({
          eventId: response.responseEventId,
          ordinal: candidate.negationResponses.length + response.ordinal,
          actorId: response.responseActorId,
          actorName: responseActor.name,
          cardFace: cardFaces[0],
          cardFaces,
          ...(serpentFrame ? {
            publicNotice: serpentFrame.publicNotice,
            publicNoticeSegments: serpentFrame.publicNoticeSegments,
            publicNoticeCompact: serpentFrame.publicNoticeCompact,
            publicCardEffectFrame: serpentFrame.frame,
          } : {}),
          ...(cardFaces.some((card) => card.kind !== "Attack") && responseEvent.playedAs?.toLowerCase() === "attack"
            ? { semanticLabel: "AS ATTACK" }
            : {}),
          targetName: responseTarget.name,
          ariaLabel: serpentFrame?.accessibleLabel
            ?? (response.responseActorId !== decisionActor.id
              ? `${responseActor.name} provided ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} for ${decisionActor.name} in the Duel against ${responseTarget.name}`
              : `${responseActor.name} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} in the Duel against ${responseTarget.name}`),
        })),
      ],
    } : {}),
  };
}

function buildOrdinaryRootAction(input: PostAcquisitionPublicActionSelectionInput): PublicCardDisplayAction | null {
  const action = input.rootAction!;
  const cardFace = input.rootCardFace;
  // A matching ordinary-root branch with no proven physical face is terminal;
  // the selector must not fall through to Attack/Dodge or a weaker owner.
  if (!cardFace) return null;
  const frame = input.rootActionSerpentFrame;
  return {
    key: input.rootActionKey,
    interactionId: action.interactionId,
    rootFrameId: action.rootFrameId,
    rootEventId: action.rootEventId,
    sourceId: action.sourceId,
    physicalActorId: action.physicalActorId,
    physicalActorName: input.rootActionPhysicalActorName,
    ...(input.rootActionHasSharedNotice ? { publicNotice: input.rootActionSharedNotice } : {}),
    targetId: action.targetId,
    cardKind: action.cardKind,
    cardFace,
    cardLabel: frame ? "SERPENT SPEAR · AS ATTACK" : input.rootActionName?.toUpperCase() ?? "ACTION",
    ariaLabel: frame?.accessibleLabel
      ?? `${input.rootActionSourceName ?? "Unknown player"} played ${input.rootActionName ?? "an action"}${action.targetId ? ` targeting ${input.rootActionTargetName ?? "the target"}` : ""}`,
    ...(action.action === "ATTACK" ? {
      motion: {
        type: "attack-dodge" as const,
        scopeKey: [input.roomCode, action.rootEventId].join(":"),
        rootFresh: input.pendingAttackDodgeEventIds.has(action.rootEventId),
        responseFresh: false,
        deflectionFresh: false,
      },
      ...(frame ? {
        publicNotice: frame.publicNotice,
        publicNoticeSegments: frame.publicNoticeSegments,
        publicNoticeCompact: frame.publicNoticeCompact,
        publicCardEffectFrame: frame.frame,
      } : {}),
      ...(!frame && input.rootActionAttackResponseNotice
        ? { publicNotice: input.rootActionAttackResponseNotice }
        : {}),
    } : action.cardKind === "Dismantle" || action.cardKind === "Steal" ? {
      motion: {
        type: "single-target" as const,
        scopeKey: [input.roomCode, action.rootEventId].join(":"),
        freshEventIds: input.seenEventIds.has(action.rootEventId) ? [] : [action.rootEventId],
      },
    } : {}),
  };
}

function buildAttackDodgeAction(input: PostAcquisitionPublicActionSelectionInput): PublicCardDisplayAction {
  const candidate = input.attackDodge!;
  const proof = candidate.proof;
  const frame = input.attackDodgeSerpentFrame;
  const rootCardFace = candidate.rootEvent.type === "card" ? candidate.rootEvent.card : undefined;
  const responseActorName = input.attackDodgeResponseActorName ?? "Unknown player";
  const rootSourceName = input.attackDodgeRootSourceName ?? "Unknown player";
  const targetName = input.attackDodgeTargetName ?? "Unknown player";
  return {
    key: [proof.interactionId, proof.rootFrameId, proof.rootEventId, proof.responseEventId].join(":"),
    interactionId: proof.interactionId,
    rootFrameId: proof.rootFrameId,
    rootEventId: proof.rootEventId,
    sourceId: proof.rootSourceId,
    targetId: proof.targetId,
    cardKind: "Attack",
    cardFace: frame && input.attackDodgeSerpentProofPresent
      ? input.attackDodgeRootSerpentPhysicalCard ?? undefined
      : rootCardFace,
    cardLabel: frame ? "SERPENT SPEAR · AS ATTACK" : "ATTACK",
    ariaLabel: frame?.accessibleLabel
      ?? `${rootSourceName} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} targeting ${input.attackDodgeTargetName ?? "unknown player"}`,
    ...(frame ? {
      publicNotice: frame.publicNotice,
      publicNoticeSegments: frame.publicNoticeSegments,
      publicNoticeCompact: frame.publicNoticeCompact,
      publicCardEffectFrame: frame.frame,
    } : {}),
    motion: {
      type: "attack-dodge",
      scopeKey: [input.roomCode, proof.rootEventId].join(":"),
      rootFresh: input.pendingAttackDodgeEventIds.has(proof.rootEventId),
      responseFresh: input.pendingAttackDodgeEventIds.has(proof.responseEventId),
      deflectionFresh: false,
    },
    settlement: {
      eventId: proof.responseEventId,
      outcome: "ATTACK_BLOCKED_BY_DODGE",
      publicOutcomeMessage: input.attackDodgeBlockMessage,
      exiting: input.attackDodgeSettlementExiting,
    },
    response: {
      eventId: proof.responseEventId,
      actorId: proof.responseActorId,
      actorName: responseActorName,
      cardFace: candidate.responseEvent.card,
      semanticAction: "DODGE",
      ...((proof.responsePhysicalCardKind === "Attack" && proof.responsePlayedAs === "dodge")
        || proof.responseConversionEffectId === "zhen_ji_black_card_dodge"
        ? { semanticLabel: "AS DODGE" }
        : {}),
      ariaLabel: proof.responsePhysicalCardKind === "Attack"
        ? `${responseActorName} used ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} as ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge} against ${rootSourceName}'s ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} on ${targetName}`
        : `${responseActorName} played ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge} against ${rootSourceName}'s ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} on ${targetName}`,
    },
  };
}

export function selectPostAcquisitionPublicAction(
  input: PostAcquisitionPublicActionSelectionInput,
): PublicCardDisplayAction | null {
  if (input.attackHit) return buildAttackHitAction(input);
  if (input.duelNegationAction && !input.duelExchange) return input.duelNegationAction;
  if (input.duelExchange && input.duelStageOwner === "DUEL_EXCHANGE") return buildDuelExchangeAction(input);
  if (input.singleTargetOwnsRoot) return input.singleTargetAction;
  if (input.rootAction && !input.attackDodgeOwnsCurrentRoot) return buildOrdinaryRootAction(input);
  if (input.attackDodge) return buildAttackDodgeAction(input);
  if (input.fallbackNegationCandidate) return input.singleTargetAction;
  if (input.selfTarget) return {
    key: ["self", input.selfTarget.action.rootEventId, input.selfTarget.action.resolutionId, input.selfTarget.action.sourceId].join(":"),
    rootEventId: input.selfTarget.action.rootEventId,
    sourceId: input.selfTarget.action.sourceId,
    targetId: input.selfTarget.action.targetId,
    cardFace: input.selfTarget.event.card,
    cardKind: "Peach",
    cardLabel: "PEACH",
    ariaLabel: `${input.selfTarget.source.name} used ${PUBLIC_H4_CARD_KIND_REFERENCES.Peach} on self`,
  };
  return null;
}

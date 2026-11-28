import type { Card, CardKind } from "../../../game/model";
import type { PresentationTargetCardSettlementMovement } from "../../../game/presentation-v2";
import type { PublicInteractionNarration } from "../../../game/public-activity";
import type { PublicH4Segment } from "../../../game/public-h4-copy";
import type { PublicCardEffectFrameTitleLayout } from "../../../game/public-card-effect-frame-layout";
import type { PublicStageVisibleHoldPolicy } from "../../../game/public-stage-layout";
import type { PublicDiscardSettlementCopy } from "../../public-discard-settlement";



export type PublicCardDisplayResponseNode = {
  eventId: string;
  /** One-based order from the validated Duel or Negation response proof. */
  ordinal?: number;
  actorId: string;
  actorName: string;
  targetName?: string;
  cardFace?: Card;
  cardFaces?: readonly Card[];
  publicNotice?: string;
  publicNoticeSegments?: readonly PublicH4Segment[];
  publicNoticeCompact?: string;
  publicCardEffectFrame?: PublicCardEffectFrameView;
  semanticLabel?: string;
  ariaLabel: string;
};


export type PublicCardDisplayMotion = {
  type: "attack-dodge";
  /** Room and interaction identity keep retained card state isolated. */
  scopeKey: string;
  rootFresh: boolean;
  responseFresh: boolean;
  deflectionFresh: boolean;
} | {
  type: "negation" | "single-target";
  /** Stable across committed counters and settlement for this proven root. */
  scopeKey: string;
  freshEventIds: readonly string[];
} | {
  type: "group-root";
  /** Stable across every checkpoint of one proven physical Group root. */
  scopeKey: string;
  freshEventIds: readonly string[];
} | {
  type: "duel";
  /** Room and proven Duel identity keep retained card state isolated. */
  scopeKey: string;
  freshEventIds: readonly string[];
} | {
  type: "lust-duel";
  /** Stable generated-Duel identity, separate from a printed Duel CardFace. */
  scopeKey: string;
  freshEventIds: readonly string[];
} | {
  type: "lust-cost";
  /** The paired activation/cost IDs keep this public frame event-scoped. */
  scopeKey: string;
  freshEventIds: readonly string[];
} | {
  type: "zone-transition";
  /** Exact committed equipment event claim; it supplies the physical endpoint. */
  scopeKey: string;
  freshEventIds: readonly string[];
};


export type PublicNegationNarration = {
  rootLabel: string;
  eventId: string;
  latestCommittedEventId?: string;
  checkpointId?: string;
  phase: "WINDOW_OPEN" | "FINAL";
  rootEffectState: "ACTIVE" | "BLOCKED";
  headline: string;
  headlineSegments?: readonly PublicH4Segment[];
  compactHeadline: string;
  supportingMessage: string;
  compactSupportingMessage: string;
  accessibleLabel: string;
};


export type PublicCardAnnouncementIdentity = {
  presentationStage: string;
  serverRevision: number;
  selectedPresenterRevision: number | null;
  semanticOwner: string;
  interactionId: string;
  rootFrameId: string;
  checkpointId: string;
  latestPublicEventId: string;
  latestPublicActorId: string;
};


/**
 * Read-only, proof-backed public action facts used by public-card presenters.
 * Legal actions remain owned by CurrentAction.
 */
export type PublicCardDisplayAction = {
  key: string;
  rootEventId: string;
  cardFace?: Card;
  interactionId?: string;
  rootFrameId?: string;
  checkpointId?: string;
  presentationRevision?: number;
  /** Current server-proven public stage identity, separate from card motion and viewer layout. */
  publicAnnouncementIdentity?: PublicCardAnnouncementIdentity;
  sourceId: string;
  physicalActorId?: string;
  physicalActorName?: string;
  targetId: string | null;
  cardKind?: CardKind;
  cardLabel: string;
  /** Typed public count for an already-proven group outcome. */
  publicResolvedCount?: { count: number; noun: "targets" | "choices" };
  ariaLabel: string;
  publicNotice?: string;
  publicNoticeSegments?: readonly PublicH4Segment[];
  publicNoticeCompact?: string;
  publicNoticeEventId?: string;
  /** Canonical detail for this exact committed discard event/material set. */
  publicDiscardSettlement?: PublicDiscardSettlementCopy;
  /** Keep a proved historical CardFace while retiring its active announcement. */
  suppressAnnouncement?: boolean;
  /** True only when this action was built from the fully validated public Negation-chain proof. */
  showNegationChainOrdinals?: boolean;
  /** Shared, read-only H4 explanation derived only from a proven public reaction chain. */
  publicNegationNarration?: PublicNegationNarration;
  /** Shared H4 copy for the latest committed event in the current interaction. */
  publicInteractionNarration?: PublicInteractionNarration;
  /** Shared waiting label derived from the proven public LUST Duel actor. */
  publicActivityMessage?: string;
  /** Full accessible activity copy when a short stage label is shown visually. */
  publicActivityAccessibleMessage?: string;
  /** Public participant proven to be affected by the active Bumper Harvest Negation. */
  harvestEffectRecipient?: { participantId: string; participantName: string };
  motion?: PublicCardDisplayMotion;
  /** Narrow adapter for one exact committed equipment-zone destination. */
  zoneTransition?: {
    claimId: string;
    eventId: string;
    physicalCardId: string;
    ownerId: string;
    slot: "weapon" | "armor" | "offensiveHorse" | "defensiveHorse";
    h4EventId: string;
  };
  /** Exact proof-bound shared visible hold and real completion endpoint. */
  visibleHoldPolicy?: PublicStageVisibleHoldPolicy;
  settlement?: {
    eventId: string;
    /** Authenticated root proof used to match an actor-private Steal result. */
    rootResolutionId?: string;
    /** Identities copied from the validated public target-card settlement proof. */
    rootEventId?: string;
    sourceId?: string;
    targetId?: string;
    /** Verified resolution copy; does not create a physical card or animation. */
    publicOutcomeMessage?: string;
    outcome: "SUITS_MATCHED" | "SUITS_DIFFERED" | "ATTACK_BLOCKED_BY_DODGE" | "ATTACK_DAMAGE_APPLIED" | "DISMANTLE_RESOLVED" | "STEAL_RESOLVED" | "RETALIATION_RESOLVED" | "GROUP_RESOLVED" | "BUMPER_HARVEST_RESOLVED" | "ROOT_CANCELLED" | "ROOT_RESTORED" | "LUST_DUEL_DAMAGE_APPLIED" | "LUST_DUEL_DAMAGE_PREVENTED";
    exiting: boolean;
    /** Server-derived remaining portion of a proof-backed public-card read, when supplied. */
    readRemainingMs?: number;
    /** Validated source/destination facts for Steal and Burning Bridges. */
    targetCardMovement?: PresentationTargetCardSettlementMovement;
  };
  publicCounterRead?: { eventId: string; exiting: boolean };
  phaseNotice?: string;
  /** Previously committed, root-bound public Negation cards; these restore parked history only. */
  responseHistory?: readonly PublicCardDisplayResponseNode[];
  response?: {
    eventId: string;
    actorId: string;
    actorName: string;
    cardFace?: Card;
    ariaLabel: string;
    semanticAction?: "DODGE";
    semanticLabel?: string;
  };
  /** A proven Da Qiao discard cost, shown as a distinct physical public card. */
  deflection?: {
    eventId: string;
    actorId: string;
    actorName: string;
    cardFace: Card;
    ariaLabel: string;
    publicNotice: string;
  };
  lustCostFrame?: {
    activationEventId: string;
    title: string;
    message: string;
    accessibleMessage?: string;
    compactMessage?: string;
  };
  /** Validated public proof material for a shared A/C/E frame. */
  publicCardEffectFrame?: PublicCardEffectFrameView;
  responses?: readonly PublicCardDisplayResponseNode[];
};


export const publicCardEffectFrameViewBrand: unique symbol = Symbol("validatedPublicCardEffectFrameView");


export type PublicCardEffectFrameView = {
  [publicCardEffectFrameViewBrand]: true;
  eventId: string;
  activationEventId?: string;
  /** Server-proven causal parent; H4 facts for this exact root may share the frame owner. */
  rootEventId?: string;
  rootResolutionId?: string;
  effectId: string;
  effectClass: "COST" | "CONVERSION" | "EFFECT" | "JUDGEMENT";
  activationOwnerId: string;
  activationOwnerName: string;
  title: string;
  titleParts?: { skillName: string; effectLabel?: string };
  titlePresentation?: PublicCardEffectFrameTitleLayout["titlePresentation"];
  showMaterialCount?: boolean;
  /** A deterministic preference relative to the shared Effect Frame lane center. */
  preferredLaneTopOffset?: number;
  materials: readonly { card: Card; ownerId: string | null; ownerName?: string }[];
  accessibleLabel: string;
};


export type CardRect = { left: number; top: number; width: number; height: number };


export type JourneyCard = {
  eventId: string;
  actorId: string;
  actorName: string;
  cardFace: Card;
  cardFaces?: readonly Card[];
  /** Public material context retained for this physical event through parking. */
  parkedPublicEffect?: {
    placement: "above-pac";
    ownerId: string;
    cardId: string;
    title: string;
  };
  ariaLabel: string;
  publicNotice?: string;
  publicNoticeSegments?: readonly PublicH4Segment[];
  publicNoticeCompact?: string;
  publicCardEffectFrame?: PublicCardEffectFrameView;
  semanticLabel?: string;
  role: "root" | "response" | "deflection";
  globalOrdinal?: number;
  phase: "queued" | "reveal" | "move" | "parked";
  rect: CardRect;
  target: CardRect;
  revealStartedAtMs?: number | null;
  revealStartedAtIso?: string | null;
  revealElapsedMs?: number;
  revealRemainingMs?: number;
  moveStartedAtMs?: number | null;
  moveRemainingMs?: number;
  awaitingParkingTarget?: boolean;
  /** Viewer whose geometry last proved this card's author parking slot. */
  parkingTargetViewerId?: string;
  layoutChangeReason?: string;
  /** Keep one unresolved actor placement from hiding unrelated public cards. */
  layoutPending?: boolean;
};

export type JourneyState = {
  scopeKey: string;
  viewerId: string;
  cards: JourneyCard[];
  center: CardRect | null;
  suppressTransitions: boolean;
  layoutPending: boolean;
  framePlacementUnavailable?: boolean;
};


export type SeatHistoryCardParking = { rect: CardRect; side: "local" | "top" | "left" | "right" };


export type SeatHistoryCardParkingOptions = {
  cardSize?: Pick<CardRect, "width" | "height">;
  sameAuthorRects?: readonly CardRect[];
  extendNegationChainCollisionSlots?: boolean;
  onPlacementFailure?: (detail: Record<string, unknown>) => void;
  anchorLocalHero?: boolean;
  preferLocalAuthorDock?: boolean;
  protectSingleTargetControls?: boolean;
  avoidAuthorSeat?: boolean;
  protectInteractionControls?: boolean;
  allowStatusOverParked?: boolean;
  allowHarvestPoolOverlap?: boolean;
  allowAuthorPortraitEdgeOverlap?: boolean;
  preserveAuthorControls?: boolean;
  keepHarvestResponseNearAuthor?: boolean;
  placeKirinMaterialAbovePacReserve?: boolean;
  parkedEffectLabel?: string;
};


export type CompactPublicPlayerNames = Readonly<Record<string, string>>;

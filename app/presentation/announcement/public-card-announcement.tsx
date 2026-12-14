"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PublicH4Text } from "../../components/game/public-h4-text";
import {
  publicH4CardFaceReference,
  publicH4CardKindReference,
  publicH4Copy,
  matchingPublicH4Segments,
  publicH4WidthLimit,
  type PublicH4Segment,
} from "../../../game/public-h4-copy";
import { fixedPublicH4Band, fixedUpperHistoryAnnouncementAnchor } from "../../public-upper-anchor";
import { tableLocalPublicCorridorWidth } from "../../public-corridor";
import type { PublicInteractionNarration } from "../../../game/public-activity";
import {
  publicStageCoordinateFromTableLocal,
  publicStageRectToTableLocal,
  publicStageRectFromTableLocal,
  publicStageCoordinateToTableLocal,
  publicStageLengthToTableLocal,
  publicStageStaticAnnouncementMatchesReveal,
  type PublicStageVisibleHoldPolicy,
} from "../../../game/public-stage-layout";
import { cardDefinition } from "../../../game/cards";
import {
  publicAnnouncementEventCopyKey as buildPublicAnnouncementEventCopyKey,
  publicAnnouncementGeometryIdentity,
  transitionPublicAnnouncementCopyLifecycle,
  type PublicAnnouncementCopyLifecycle,
  type PublicAnnouncementProtectedGeometry,
  type PublicAnnouncementSeatGeometry,
} from "../../../game/public-announcement";
import { compactLustDuelAttackMessage } from "../../lust-public-copy";
import {
  isAttackDodgeUxTraceActive,
  recordAttackDodgeUxTrace,
} from "../../attack-dodge-ux-trace";
import {
  committedPublicStageLayout,
  canRetainPublicStageLayout,
  publicStageLayoutCandidateMatchesElement,
  sharedPublicStageMatchesElement,
  publicStageCoordinateSpaceForTable,
  usePublicStageLayout,
} from "../../public-stage-layout-context";
import type {
  CardRect,
  CompactPublicPlayerNames,
  JourneyCard,
  PublicCardDisplayAction,
  PublicNegationNarration,
  PublicCardAnnouncementIdentity,
} from "../journeys/contracts";
import { rectsOverlap } from "../journeys/journey-utils";

const PUBLIC_CARD_ANNOUNCEMENT_MAX_WIDTH = 520;
const PUBLIC_CARD_ANNOUNCEMENT_GAP = 7;

function publicVisibleHoldFrameMatchesElement(
  policy: PublicStageVisibleHoldPolicy,
  card: HTMLElement,
  framePanel: HTMLElement | null,
): boolean {
  const { frame, materialCardIds } = policy.identity;
  if (card.dataset.publicCardJourneyCardIds !== materialCardIds.join(",")) return false;
  if (!frame) return framePanel === null;
  return Boolean(framePanel
    && framePanel.dataset.publicCardFrameEffectId === frame.effectId
    && framePanel.dataset.publicCardFrameClass === frame.effectClass
    && framePanel.dataset.publicCardFrameActivationOwnerId === frame.activationOwnerId
    && framePanel.dataset.publicCardFrameEventId === (frame.activationEventId ?? frame.eventId)
    && framePanel.dataset.publicCardFrameCardEventId === frame.eventId
    && (framePanel.dataset.publicCardFrameRootEventId ?? "") === (frame.rootEventId ?? "")
    && (framePanel.dataset.publicCardFrameRootResolutionId ?? "") === (frame.rootResolutionId ?? "")
    && framePanel.dataset.publicCardFrameMaterialCardIds === frame.materialCardIds.join(",")
    && framePanel.dataset.publicCardFrameMaterialOwnerIds === frame.materialOwnerIds.map((ownerId) => ownerId ?? "deck").join(",")
    && Number(framePanel.dataset.publicCardFrameMaterialCount) === frame.materialCardIds.length);
}

function settlementLabel(action: PublicCardDisplayAction, targetName: string | null) {
  switch (action.settlement?.outcome) {
    case "ATTACK_DAMAGE_APPLIED": return `TAKE DAMAGE · ${targetName ?? "target"}`;
    case "ATTACK_BLOCKED_BY_DODGE": return "ATTACK BLOCKED BY DODGE";
    case "SUITS_MATCHED": return "SUITS MATCHED";
    case "SUITS_DIFFERED": return "SUITS DIFFERED";
    case "DISMANTLE_RESOLVED": return "BURNING BRIDGE RESOLVED";
    case "STEAL_RESOLVED": return "STEAL RESOLVED";
    case "RETALIATION_RESOLVED": return "RETALIATION RESOLVED";
    case "GROUP_RESOLVED": return "GROUP EFFECT RESOLVED";
    case "BUMPER_HARVEST_RESOLVED": return "BUMPER HARVEST RESOLVED";
    case "LUST_DUEL_DAMAGE_APPLIED":
    case "LUST_DUEL_DAMAGE_PREVENTED": return action.publicNotice ?? "LUST DUEL RESOLVED";
    case "ROOT_CANCELLED": return "EFFECT NEGATED";
    case "ROOT_RESTORED": return "EFFECT RESTORED";
    default: return null;
  }
}

export function publicCardAnnouncement(
  action: PublicCardDisplayAction,
  _notice: string,
  actorName: string | null,
  sourceName: string | null,
  targetName: string | null,
  eventId?: string,
) {
  const outcome = action.settlement?.outcome;
  const source = sourceName ?? "A player";
  const target = targetName ?? "the target";
  const actor = actorName ?? targetName ?? "The target";
  const publicCardKind = action.cardKind ?? action.cardFace?.kind;
  const cardName = publicCardKind ? publicH4CardKindReference(publicCardKind) : "a card";
  const rootPlayedCardName = !action.settlement && eventId && action.rootEventId === eventId && action.cardFace
    && publicCardKind === action.cardFace.kind
    ? publicH4CardFaceReference(action.cardFace) ?? cardName
    : cardName;
  const targetCardMovement = action.settlement?.targetCardMovement;
  const targetCardSourceZone = targetCardMovement?.sourceZone === "hand" ? "Hand"
    : targetCardMovement?.sourceZone === "equipment" ? "Equipment"
      : targetCardMovement?.sourceZone === "judgement" ? "Judgement" : null;
  const targetCardFace = targetCardMovement?.affectedCardFace;
  const targetCardName = targetCardFace
    ? publicH4CardFaceReference(targetCardFace) ?? "a public card"
    : "one card";
  const dismantleFaceCopy = publicDismantleCardFaceCopy(action, sourceName, targetName, action.settlement?.eventId);

  if ((action.cardKind === "BumperHarvest" || action.cardFace?.kind === "BumperHarvest")
    && action.motion?.type === "negation" && !action.publicNegationNarration) {
    return `${source} played ${rootPlayedCardName}.`;
  }

  switch (outcome) {
    case "ATTACK_DAMAGE_APPLIED":
      return targetName ? `${targetName} took damage from ${source}'s ${publicH4CardKindReference("Attack")}.`
        : `${source} resolved ${publicH4CardKindReference("Attack")}.`;
    case "ATTACK_BLOCKED_BY_DODGE":
      return action.response?.semanticLabel === "AS DODGE"
        ? `${actor} used ${publicH4CardKindReference("Attack")} as ${publicH4CardKindReference("Dodge")} against ${source}'s ${publicH4CardKindReference("Attack")}.`
        : `${actor} played ${publicH4CardKindReference("Dodge")} against ${source}'s ${publicH4CardKindReference("Attack")}.`;
    case "SUITS_MATCHED":
    case "SUITS_DIFFERED":
      return publicCardKind
        ? `${source} used ${cardName} on ${target}; suits ${outcome === "SUITS_MATCHED" ? "matched" : "differed"}.`
        : action.ariaLabel;
    case "GROUP_RESOLVED":
    case "BUMPER_HARVEST_RESOLVED": {
      if (!publicCardKind) return "A public group effect resolved.";
      const resolved = action.publicResolvedCount;
      const resolutionCopy = resolved && Number.isSafeInteger(resolved.count) && resolved.count >= 0
        ? `. ${resolved.count} ${resolved.noun} resolved.` : ".";
      return `${source} played ${rootPlayedCardName}${resolutionCopy}`;
    }
    case "DISMANTLE_RESOLVED":
      return dismantleFaceCopy?.message ?? `${source} resolved ${cardName} on ${target}.`;
    case "STEAL_RESOLVED":
      if (targetCardMovement?.destinationZone === "hand"
        && targetCardMovement.destinationOwnerId === action.sourceId
        && action.targetId !== null
        && (targetCardMovement.sourceZone === "judgement"
          ? targetCardMovement.affectedCardOwnerId === null
          : targetCardMovement.affectedCardOwnerId === action.targetId)) {
        if (targetCardMovement.sourceZone === "hand" && !targetCardFace) {
          return `${source} took 1 hidden card from ${target} (Hand).`;
        }
        if ((targetCardMovement.sourceZone === "equipment" || targetCardMovement.sourceZone === "judgement")
          && targetCardFace) {
          return `${source} took ${targetCardName} from ${target} (${targetCardSourceZone}).`;
        }
      }
      return `${source} resolved ${cardName} on ${target}.`;
    case "ROOT_CANCELLED":
      return `${actor}'s ${publicH4CardKindReference("Negation")} cancelled ${source}'s ${cardName}${targetName ? ` on ${targetName}` : ""}.`;
    case "ROOT_RESTORED":
      return `${actor}'s ${publicH4CardKindReference("Negation")} restored ${source}'s ${cardName}${targetName ? ` on ${targetName}` : ""}.`;
    default:
      return settlementLabel(action, targetName) ?? (publicCardKind
        ? targetName ? `${source} played ${rootPlayedCardName} on ${targetName}.` : `${source} played ${rootPlayedCardName}.`
        : "A public effect resolved.");
  }
}

function publicTargetCardSettlementAccessibleLabel(
  action: PublicCardDisplayAction,
  sourceName: string | null,
  targetName: string | null,
) {
  const movement = action.settlement?.targetCardMovement;
  const source = sourceName ?? "A player";
  const target = targetName ?? "the target";
  const face = movement?.affectedCardFace;
  const faceDescription = face ? publicH4CardFaceReference(face) : null;
  const zone = movement?.sourceZone === "hand" ? "Hand"
    : movement?.sourceZone === "equipment" ? "Equipment"
      : movement?.sourceZone === "judgement" ? "Judgement" : null;

  if (action.settlement?.outcome === "DISMANTLE_RESOLVED"
    && action.targetId !== null
    && action.settlement.eventId
    && (!action.publicNoticeEventId || action.publicNoticeEventId === action.settlement.eventId)
    && zone
    && movement?.destinationZone === "discard"
    && movement.destinationOwnerId === null
    && movement.affectedCardOwnerId === (movement.sourceZone === "judgement" ? null : action.targetId)
    && face?.id
    && (face.suit === "♠" || face.suit === "♥" || face.suit === "♦" || face.suit === "♣")
    && faceDescription) {
    return `${source} discarded ${faceDescription} from ${target}'s ${zone} to the discard pile.`;
  }

  if (action.settlement?.outcome !== "STEAL_RESOLVED"
    || action.targetId === null
    || movement?.destinationZone !== "hand"
    || movement.destinationOwnerId !== action.sourceId
    || !zone
    || movement.affectedCardOwnerId !== (movement.sourceZone === "judgement" ? null : action.targetId)) return undefined;

  if (movement.sourceZone === "hand" && !faceDescription) {
    return `${source} took one concealed card from ${target}'s Hand into ${source}'s Hand. The stolen card identity is not public.`;
  }
  if ((movement.sourceZone === "equipment" || movement.sourceZone === "judgement") && faceDescription) {
    return `${source} took ${faceDescription} from ${target}'s ${zone} into ${source}'s Hand.`;
  }
  return undefined;
}

type DisplayedPublicCardAnnouncement = {
  message: string;
  segments?: readonly PublicH4Segment[];
  compactMessage?: string;
  supporting: string;
  eventId: string;
  latestCommittedEventId?: string;
  checkpointId?: string;
  phase?: PublicNegationNarration["phase"];
  rootEffectState?: PublicNegationNarration["rootEffectState"];
  accessibleLabel?: string;
  dismantleCardFace?: PublicDismantleCardFaceCopy;
  copySource: "resolved-response" | "narration" | "message";
  responseCopyStatus: "absent" | "matched" | "event-mismatch" | "narration-event-mismatch" | "newer-narration" | "special-owner";
  inputMessageFingerprint: string;
  narrationMessageFingerprint: string;
  resolvedMessageFingerprint: string;
  responseCopyEvidence?: PublicCardAnnouncementResponseCopyEvidence;
};

export type PublicDismantleCardFaceCopy = {
  settlementEventId: string;
  cardId: string;
  message: string;
  prefix: string;
  prefixSegments?: readonly PublicH4Segment[];
  suit: string;
  rank?: string;
  name: string;
  suffix: string;
  suffixSegments?: readonly PublicH4Segment[];
};

/** The physical discard face stays one authentic element between verified H4 fragments. */
export function PublicDismantleCardFaceH4({ copy }: { copy: PublicDismantleCardFaceCopy }) {
  return <>
    <PublicH4Text message={copy.prefix} segments={copy.prefixSegments} />
    <span
      className="public-dismantle-card-face"
      data-settlement-event-id={copy.settlementEventId}
      data-card-id={copy.cardId}
      aria-hidden="true"
    >
      {"["}
      <span className={`public-dismantle-card-suit-rank ${copy.suit === "♥" || copy.suit === "♦" ? "is-red" : "is-black"}`}>
        {copy.rank}{copy.suit}
      </span>
      <strong className="public-dismantle-card-name">{copy.name}</strong>
      {"]"}
    </span>
    <PublicH4Text message={copy.suffix} segments={copy.suffixSegments} />
  </>;
}

function verifiedAnnouncementSegments(
  message: string,
  narrationSegments?: readonly PublicH4Segment[],
  suppliedSegments?: readonly PublicH4Segment[],
) {
  return matchingPublicH4Segments(message, narrationSegments)
    ?? matchingPublicH4Segments(message, suppliedSegments);
}

export type PublicCardAnnouncementResolvedResponseCopy = {
  eventId: string;
  message: string;
  segments?: readonly PublicH4Segment[];
  compactMessage?: string;
  accessibleLabel?: string;
};

/** Bounded, identity-only evidence used by the existing opt-in UX trace. */
export type PublicCardAnnouncementResponseCopyEvidence = {
  selectedEventId: string | null;
  responseEventId: string | null;
  settlementEventId: string | null;
  counterReadEventId: string | null;
  actorMatches: boolean | null;
  facePresent: boolean;
  faceKindMatches: boolean;
  faceValid: boolean;
  formatterBranch: "attack-dodge-exact" | "negation-proof-copy" | "fallback";
  markerMatches: boolean;
};

type PublicCardAnnouncementRenderCopyInput = {
  eventId: string;
  message: string;
  segments?: readonly PublicH4Segment[];
  compactMessage?: string;
  accessibleLabel?: string;
  dismantleCardFace?: PublicDismantleCardFaceCopy;
  supportingMessage?: string;
  compactSupportingMessage?: string;
  presentationNarration?: PublicNegationNarration | PublicInteractionNarration;
  negationNarration?: PublicNegationNarration;
  resolvedResponseCopy?: PublicCardAnnouncementResolvedResponseCopy;
  responseCopyEvidence?: PublicCardAnnouncementResponseCopyEvidence;
};

/** One copy selector is shared by H4 initialization, placement measurement and updates. */
export function resolvePublicCardAnnouncementRenderCopy(
  input: PublicCardAnnouncementRenderCopyInput,
): DisplayedPublicCardAnnouncement {
  const narration = input.presentationNarration ?? input.negationNarration;
  const responseCopy = input.resolvedResponseCopy;
  let responseCopyStatus: DisplayedPublicCardAnnouncement["responseCopyStatus"] = "absent";
  if (responseCopy) {
    if (responseCopy.eventId !== input.eventId) responseCopyStatus = "event-mismatch";
    else if (input.dismantleCardFace) responseCopyStatus = "special-owner";
    else if (narration?.eventId && narration.eventId !== input.eventId) responseCopyStatus = "narration-event-mismatch";
    else if (narration?.latestCommittedEventId && narration.latestCommittedEventId !== input.eventId) responseCopyStatus = "newer-narration";
    else responseCopyStatus = "matched";
  }
  const useResponseCopy = responseCopyStatus === "matched" && responseCopy !== undefined;
  const message = useResponseCopy ? responseCopy.message : narration?.headline ?? input.message;
  const segments = useResponseCopy
    ? matchingPublicH4Segments(message, responseCopy.segments)
    : verifiedAnnouncementSegments(message, narration?.headlineSegments, input.segments);
  return {
    message,
    segments,
    compactMessage: useResponseCopy
      ? responseCopy.compactMessage
      : narration?.compactHeadline ?? input.compactMessage,
    supporting: narration?.supportingMessage ?? input.supportingMessage ?? "",
    eventId: narration?.eventId ?? input.eventId,
    latestCommittedEventId: narration?.latestCommittedEventId,
    checkpointId: narration?.checkpointId,
    phase: narration?.phase,
    rootEffectState: narration?.rootEffectState,
    accessibleLabel: useResponseCopy
      ? responseCopy.accessibleLabel ?? responseCopy.message
      : narration?.accessibleLabel ?? input.accessibleLabel,
    dismantleCardFace: input.dismantleCardFace,
    copySource: useResponseCopy ? "resolved-response" : narration ? "narration" : "message",
    responseCopyStatus,
    inputMessageFingerprint: publicAnnouncementTraceHash(input.message),
    narrationMessageFingerprint: publicAnnouncementTraceHash(narration?.headline ?? input.message),
    resolvedMessageFingerprint: publicAnnouncementTraceHash(message),
    responseCopyEvidence: input.responseCopyEvidence,
  };
}

export type PublicAnnouncementMeasurementOption = {
  message: string;
  supporting: string;
  compact: false;
  segments?: readonly PublicH4Segment[];
  dismantleCardFace?: PublicDismantleCardFaceCopy;
};

/** The actual placement candidate is a projection of the already selected H4 copy. */
export function publicAnnouncementMeasurementOption(
  copy: Pick<DisplayedPublicCardAnnouncement, "message" | "supporting" | "segments" | "dismantleCardFace">,
): PublicAnnouncementMeasurementOption {
  return {
    message: copy.message,
    supporting: copy.supporting,
    compact: false,
    segments: copy.segments,
    dismantleCardFace: copy.dismantleCardFace,
  };
}

type PublicCardAnnouncementCopy = {
  message: string;
  segments?: readonly PublicH4Segment[];
  compactMessage?: string;
  accessibleLabel?: string;
  dismantleCardFace?: PublicDismantleCardFaceCopy;
  /** Marks copy tied to one independently validated public response event. */
  responseEventId?: string;
};

function publicDismantleCardFaceCopy(
  action: PublicCardDisplayAction,
  sourceName: string | null,
  targetName: string | null,
  eventId?: string,
): PublicDismantleCardFaceCopy | undefined {
  const settlement = action.settlement;
  const movement = settlement?.targetCardMovement;
  const face = movement?.affectedCardFace;
  const validZones = movement?.sourceZone === "hand" || movement?.sourceZone === "equipment" || movement?.sourceZone === "judgement";
  const validSuit = face?.suit === "♠" || face?.suit === "♥" || face?.suit === "♦" || face?.suit === "♣";
  if (action.cardKind !== "Dismantle"
    || settlement?.outcome !== "DISMANTLE_RESOLVED"
    || !settlement.eventId
    || settlement.rootEventId !== action.rootEventId
    || !settlement.rootResolutionId
    || settlement.sourceId !== action.sourceId
    || settlement.targetId !== action.targetId
    || eventId !== settlement.eventId
    || action.publicNoticeEventId && action.publicNoticeEventId !== settlement.eventId
    || action.targetId === null
    || !validZones
    || movement?.destinationZone !== "discard"
    || movement.destinationOwnerId !== null
    || movement.affectedCardOwnerId !== (movement.sourceZone === "judgement" ? null : action.targetId)
    || !face?.id
    || !validSuit) return undefined;
  const rank = typeof face.rank === "string" && face.rank.trim() ? face.rank.trim() : undefined;
  const name = cardDefinition(face.kind).name;
  const source = sourceName ?? "A player";
  const target = targetName ?? "the target";
  const zone = movement.sourceZone === "hand" ? "Hand" : movement.sourceZone === "equipment" ? "Equipment" : "Judgement";
  const prefix = `${source} discarded `;
  const suffix = ` from ${target} (${zone}).`;
  const faceReference = publicH4CardFaceReference(face);
  if (!faceReference) return undefined;
  const message = `${prefix}${faceReference}${suffix}`;
  const prefixCopy = sourceName && settlement.sourceId === action.sourceId
    ? publicH4Copy([{ id: settlement.sourceId, name: sourceName }, " discarded "])
    : undefined;
  const suffixCopy = targetName && settlement.targetId === action.targetId
    ? publicH4Copy([" from ", { id: settlement.targetId, name: targetName }, ` (${zone}).`])
    : undefined;
  return {
    settlementEventId: settlement.eventId,
    cardId: face.id,
    message,
    prefix,
    ...(matchingPublicH4Segments(prefix, prefixCopy?.segments) ? { prefixSegments: prefixCopy!.segments } : {}),
    suit: face.suit,
    ...(rank ? { rank } : {}),
    name,
    suffix,
    ...(matchingPublicH4Segments(suffix, suffixCopy?.segments) ? { suffixSegments: suffixCopy!.segments } : {}),
  };
}

export function publicSettlementCardFaceId(action: PublicCardDisplayAction, dismantleFaceCopy?: PublicDismantleCardFaceCopy) {
  if (action.settlement?.outcome === "DISMANTLE_RESOLVED") return dismantleFaceCopy?.cardId;
  if (action.settlement?.outcome === "STEAL_RESOLVED" && action.settlement.targetCardMovement?.sourceZone === "hand") return undefined;
  return action.settlement?.targetCardMovement?.affectedCardFace?.id;
}

function publicCardPlayerSegments(action: PublicCardDisplayAction, message: string,
  actorId: string, actorName: string | null, sourceName: string | null, targetName: string | null, eventId?: string) {
  const source = sourceName ? { id: action.sourceId, name: sourceName } : null;
  const target = targetName && action.targetId ? { id: action.targetId, name: targetName } : null;
  const actor = actorName && actorId ? { id: actorId, name: actorName } : null;
  const sentences: ReturnType<typeof publicH4Copy>[] = [];
  if (source) {
    const publicCardKind = action.cardKind ?? action.cardFace?.kind;
    const typedCardName = eventId && action.rootEventId === eventId && action.cardFace
      && publicCardKind === action.cardFace.kind
      ? publicH4CardFaceReference(action.cardFace) ?? publicH4CardKindReference(publicCardKind)
      : publicCardKind ? publicH4CardKindReference(publicCardKind) : "a card";
    sentences.push(publicH4Copy([source, " played ", typedCardName, "."]));
    if (target) {
      sentences.push(publicH4Copy([source, " played ", typedCardName, " on ", target, "."]));
      sentences.push(publicH4Copy([source, " played ", typedCardName, " targeting ", target, "."]));
      if (action.settlement?.outcome === "ATTACK_DAMAGE_APPLIED")
        sentences.push(publicH4Copy([target, " took damage from ", source, "'s ", publicH4CardKindReference("Attack"), "."]));
    }
    if (actor && action.settlement?.outcome === "ATTACK_BLOCKED_BY_DODGE")
      sentences.push(publicH4Copy([actor, action.response?.semanticLabel === "AS DODGE"
        ? ` used ${publicH4CardKindReference("Attack")} as ${publicH4CardKindReference("Dodge")} against `
        : ` played ${publicH4CardKindReference("Dodge")} against `, source, "'s ", publicH4CardKindReference("Attack"), "."]));
  }
  return sentences.find((copy) => copy.message === message)?.segments;
}

function directRootOpeningCardFaceCopy(
  action: PublicCardDisplayAction,
  candidateMessage: string,
  sourceName: string | null,
  targetName: string | null,
  actorId: string,
  eventId: string | undefined,
): PublicCardAnnouncementCopy | null {
  const face = action.cardFace;
  const kind = action.cardKind ?? face?.kind;
  if (action.settlement || action.publicCardEffectFrame || !eventId || action.rootEventId !== eventId
    || !face?.id || !action.sourceId || actorId !== action.sourceId || !sourceName?.trim()
    || !kind || kind !== face.kind) return null;
  const faceReference = publicH4CardFaceReference(face);
  if (!faceReference) return null;

  const source = { id: action.sourceId, name: sourceName.trim() };
  const target = action.targetId && targetName?.trim()
    ? { id: action.targetId, name: targetName.trim() } : null;
  const reference = publicH4CardKindReference(kind);
  const variants = cardDefinition(kind).category === "equipment"
    ? [[source, " equipped ", reference, "."]]
    : [
      [source, " played ", reference, "."],
      ...(target ? [[source, " played ", reference, " targeting ", target, "."]] : []),
      ...(target ? [[source, " played ", reference, " on ", target, "."]] : []),
    ];
  const matched = variants.some((parts) => publicH4Copy(parts).message === candidateMessage);
  if (!matched) return null;

  const parts = cardDefinition(kind).category === "equipment"
    ? [source, " equipped ", faceReference, "."]
    : candidateMessage === publicH4Copy([source, " played ", reference, "."]).message
      ? kind === "Duel" && target
        ? [source, " played ", faceReference, " targeting ", target, "."]
        : [source, " played ", faceReference, "."]
      : candidateMessage === publicH4Copy([source, " played ", reference, " on ", target!, "."]).message
        ? [source, " played ", faceReference, " on ", target!, "."]
        : [source, " played ", faceReference, " targeting ", target!, "."];
  const copy = publicH4Copy(parts);
  return {
    message: copy.message,
    segments: copy.segments,
    compactMessage: copy.message,
    accessibleLabel: copy.message,
  };
}

function directAttackDodgeResponseCardFaceCopy(
  action: PublicCardDisplayAction,
  actorName: string | null,
  actorId: string,
  sourceName: string | null,
  targetName: string | null,
  eventId: string | undefined,
): PublicCardAnnouncementCopy | null {
  const response = action.response;
  if (action.motion?.type !== "attack-dodge" || action.cardKind !== "Attack"
    || action.settlement?.outcome !== "ATTACK_BLOCKED_BY_DODGE"
    || !action.rootEventId || !response || !eventId || eventId !== response.eventId
    || action.rootEventId === eventId || action.settlement.eventId !== response.eventId
    || action.settlement.exiting || action.settlement.publicOutcomeMessage
    || response.actorId !== actorId
    || !actorName?.trim() || actorName.trim() !== response.actorName.trim()
    || response.semanticAction !== "DODGE" || response.semanticLabel
    || !response.cardFace?.id || response.cardFace.kind !== "Dodge"
    || !action.sourceId || action.sourceId === response.actorId || !sourceName?.trim()
    || action.publicCardEffectFrame && action.publicCardEffectFrame.eventId !== eventId) return null;

  const narration = action.publicInteractionNarration;
  if (narration?.eventId === eventId && narration.actorId && narration.actorId !== response.actorId) return null;
  const faceReference = publicH4CardFaceReference(response.cardFace);
  if (!faceReference) return null;

  const actor = { id: response.actorId, name: response.actorName.trim() };
  const source = { id: action.sourceId, name: sourceName.trim() };
  const target = action.targetId && targetName?.trim()
    ? { id: action.targetId, name: targetName.trim() } : null;
  const ordinaryPhysicalRootAttack = action.cardFace?.id && action.cardFace.kind === "Attack"
    && action.cardKind === action.cardFace.kind && !response.semanticLabel && !action.publicCardEffectFrame
    ? publicH4CardFaceReference(action.cardFace) : null;
  const rootReference = ordinaryPhysicalRootAttack ?? publicH4CardKindReference("Attack");
  const copy = publicH4Copy([
    actor, " played ", faceReference, " against ", source, "'s ", rootReference,
    ...(target ? [" on ", target] : []), ".",
  ]);
  return {
    responseEventId: eventId,
    message: copy.message,
    segments: copy.segments,
    compactMessage: copy.message,
    accessibleLabel: copy.message,
  };
}

function directNegationResponseCardFaceCopy(
  action: PublicCardDisplayAction,
  notice: string,
  actorName: string | null,
  actorId: string,
  eventId: string | undefined,
): PublicCardAnnouncementCopy | null {
  if (!eventId || action.publicCounterRead?.eventId !== eventId || action.publicCounterRead.exiting) return null;
  const matches = action.responses?.filter((response) => response.eventId === eventId) ?? [];
  if (matches.length !== 1) return null;
  const response = matches[0]!;
  if (!Number.isSafeInteger(response.ordinal) || response.ordinal! < 1
    || response.actorId !== actorId || !actorName?.trim() || response.actorName.trim() !== actorName.trim()
    || response.cardFace?.kind !== "Negation" || !response.cardFace.id
    || !response.publicNotice || (notice !== response.publicNotice && notice !== response.ariaLabel)
    || response.publicNoticeCompact !== response.publicNotice) return null;
  const faceReference = publicH4CardFaceReference(response.cardFace);
  const segments = matchingPublicH4Segments(response.publicNotice, response.publicNoticeSegments);
  if (!faceReference || !response.publicNotice.includes(faceReference) || !segments) return null;
  return {
    responseEventId: eventId,
    message: response.publicNotice,
    segments,
    compactMessage: response.publicNoticeCompact,
    accessibleLabel: response.publicNotice,
  };
}

export function publicCardAnnouncementCopy(
  action: PublicCardDisplayAction,
  notice: string,
  actorName: string | null,
  actorId: string,
  sourceName: string | null,
  targetName: string | null,
  compactPlayerNamesById: CompactPublicPlayerNames,
  eventId?: string,
): PublicCardAnnouncementCopy {
  const dismantleFace = publicDismantleCardFaceCopy(action, sourceName, targetName, eventId);
  if (action.publicDiscardSettlement && action.publicDiscardSettlement.eventId === eventId) {
    return {
      message: action.publicDiscardSettlement.headline,
      segments: matchingPublicH4Segments(action.publicDiscardSettlement.headline, action.publicDiscardSettlement.segments),
      compactMessage: action.publicDiscardSettlement.headline,
      accessibleLabel: action.publicDiscardSettlement.accessibleLabel,
      ...(dismantleFace ? { dismantleCardFace: dismantleFace } : {}),
    };
  }
  if (dismantleFace) {
    return {
      message: dismantleFace.message,
      accessibleLabel: publicTargetCardSettlementAccessibleLabel(action, sourceName, targetName),
      dismantleCardFace: dismantleFace,
    };
  }
  const blockedAttackCopy = action.settlement?.outcome === "ATTACK_BLOCKED_BY_DODGE"
    && action.settlement.publicOutcomeMessage && action.sourceId && sourceName
    && action.targetId && targetName && action.response?.actorId && action.response.actorName
    ? publicH4Copy([
      { id: action.sourceId, name: sourceName }, "'s ", publicH4CardKindReference("Attack"), " on ",
      { id: action.targetId, name: targetName }, " was blocked by ",
      { id: action.response.actorId, name: action.response.actorName }, "'s ", publicH4CardKindReference("Dodge"), ".",
    ])
    : undefined;
  if (blockedAttackCopy && blockedAttackCopy.message === action.settlement?.publicOutcomeMessage) {
    return {
      message: blockedAttackCopy.message,
      segments: blockedAttackCopy.segments,
      compactMessage: blockedAttackCopy.message,
      accessibleLabel: blockedAttackCopy.message,
    };
  }
  if (action.settlement?.outcome === "ATTACK_BLOCKED_BY_DODGE"
    && action.settlement.eventId === eventId && action.settlement.publicOutcomeMessage) {
    return {
      message: action.settlement.publicOutcomeMessage,
      compactMessage: action.settlement.publicOutcomeMessage,
      accessibleLabel: action.settlement.publicOutcomeMessage,
    };
  }
  const exactDodgeResponse = directAttackDodgeResponseCardFaceCopy(
    action, actorName, actorId, sourceName, targetName, eventId,
  );
  if (exactDodgeResponse) return exactDodgeResponse;
  const exactNegationResponse = directNegationResponseCardFaceCopy(action, notice, actorName, actorId, eventId);
  if (exactNegationResponse) return exactNegationResponse;
  const sameEventConversionCopy = action.publicCardEffectFrame?.effectClass === "CONVERSION"
    && action.publicCardEffectFrame.eventId === eventId
    && action.publicCardEffectFrame.eventId === action.rootEventId
    && Boolean(action.publicNotice)
    && (!action.publicInteractionNarration
      || action.publicInteractionNarration.eventId === action.publicCardEffectFrame.eventId);
  if (action.publicInteractionNarration && !sameEventConversionCopy) {
    const narration = action.publicInteractionNarration;
    const exactRootOpening = narration.eventId === eventId && narration.rootEventId === action.rootEventId
      && narration.actorId === action.sourceId
      ? directRootOpeningCardFaceCopy(action, narration.headline, sourceName, targetName, actorId, eventId)
      : null;
    if (exactRootOpening) return exactRootOpening;
    return {
      message: narration.headline,
      segments: narration.headlineSegments,
      compactMessage: narration.compactHeadline,
      accessibleLabel: narration.accessibleLabel,
    };
  }
  if ((action.motion?.type === "lust-cost" || action.motion?.type === "lust-duel") && action.lustCostFrame) {
    if (action.motion.type === "lust-duel" && action.settlement) {
      const message = action.publicNotice ?? action.ariaLabel;
      return { message, compactMessage: action.publicNoticeCompact, accessibleLabel: message };
    }
    const responseByEvent = action.motion.type === "lust-duel" && eventId
      ? action.responses?.filter((entry) => entry.eventId === eventId && entry.actorId === actorId) ?? []
      : [];
    const responseByNotice = action.motion.type === "lust-duel"
      ? action.responses?.filter((entry) => entry.ariaLabel === notice && entry.actorId === actorId) ?? []
      : [];
    const response = responseByEvent.length === 1 ? responseByEvent[0]
      : responseByEvent.length === 0 && responseByNotice.length === 1 ? responseByNotice[0]
        : undefined;
    if (response) {
      const responseActorName = response.actorName ?? actorName ?? compactPlayerNamesById[actorId] ?? null;
      if (response.targetName) {
        const compact = compactLustDuelAttackMessage(responseActorName, response.targetName);
        return { message: notice, segments: matchingPublicH4Segments(notice, response.publicNoticeSegments), compactMessage: response.publicNoticeCompact ?? compact ?? notice, accessibleLabel: notice };
      }
      return { message: notice, segments: matchingPublicH4Segments(notice, response.publicNoticeSegments), compactMessage: response.publicNoticeCompact, accessibleLabel: notice };
    }
    return {
      message: action.lustCostFrame.message,
      compactMessage: action.lustCostFrame.compactMessage,
      accessibleLabel: action.lustCostFrame.accessibleMessage ?? action.lustCostFrame.message,
    };
  }
  if (action.motion?.type === "duel" && action.publicNotice) {
    const exactRootOpening = (!action.publicNoticeEventId || action.publicNoticeEventId === eventId)
      ? directRootOpeningCardFaceCopy(action, action.publicNotice, sourceName, targetName, actorId, eventId)
      : null;
    if (exactRootOpening) return exactRootOpening;
    return {
      message: action.publicNotice,
      segments: matchingPublicH4Segments(action.publicNotice, action.publicNoticeSegments),
      compactMessage: action.publicNoticeCompact,
      accessibleLabel: action.publicNotice,
    };
  }
  if (action.publicCardEffectFrame && action.publicNotice
    && (action.publicCardEffectFrame.effectClass !== "CONVERSION"
      || action.publicCardEffectFrame.eventId === eventId)) {
    const compactMessage = action.publicNoticeCompact?.trim();
    return {
      message: action.publicNotice,
      segments: matchingPublicH4Segments(action.publicNotice, action.publicNoticeSegments),
      compactMessage: compactMessage && compactMessage !== action.publicNotice ? compactMessage : undefined,
      accessibleLabel: action.publicCardEffectFrame.accessibleLabel,
    };
  }
  const message = publicCardAnnouncement(action, notice, actorName, sourceName, targetName, eventId);
  const compactMessage = publicCardAnnouncement(
    action,
    notice,
    compactPlayerNamesById[actorId] ?? actorName,
    compactPlayerNamesById[action.sourceId] ?? sourceName,
    action.targetId ? compactPlayerNamesById[action.targetId] ?? targetName : targetName,
    eventId,
  );
  const explicitCompactMessage = action.publicNoticeCompact?.trim();
  const selectedCompactMessage = explicitCompactMessage || compactMessage;
  const accessibleLabel = publicTargetCardSettlementAccessibleLabel(action, sourceName, targetName);
  const publicCardKind = action.cardKind ?? action.cardFace?.kind;
  const exactRootFace = Boolean(eventId && action.rootEventId === eventId && action.cardFace
    && publicCardKind === action.cardFace.kind && publicH4CardFaceReference(action.cardFace));
  return {
    message,
    segments: publicCardPlayerSegments(action, message, actorId, actorName, sourceName, targetName, eventId),
    compactMessage: selectedCompactMessage === message ? undefined : selectedCompactMessage,
    ...(accessibleLabel ?? (exactRootFace ? message : undefined) ? { accessibleLabel: accessibleLabel ?? message } : {}),
  };
}

export function publicNegationNarrationOwnsCopy(action: PublicCardDisplayAction): boolean {
  const narration = action.publicNegationNarration;
  return Boolean(narration && !(
    action.publicCardEffectFrame?.effectClass === "CONVERSION"
      && action.publicCardEffectFrame.eventId === action.rootEventId
      && narration.eventId === action.rootEventId
  ));
}

export function publicCardCommittedFactCopy(
  action: PublicCardDisplayAction,
  copy: PublicCardAnnouncementCopy,
): PublicCardAnnouncementCopy {
  const narration = action.publicNegationNarration;
  const negationNarrationOwnsCopy = publicNegationNarrationOwnsCopy(action);
  const markedResponse = copy.responseEventId;
  const isExactAttackDodgeResponse = Boolean(markedResponse && action.motion?.type === "attack-dodge"
    && action.response?.eventId === markedResponse && action.settlement?.eventId === markedResponse
    && action.settlement.outcome === "ATTACK_BLOCKED_BY_DODGE" && !action.settlement.exiting
    && action.response.actorId && action.response.actorId !== action.sourceId
    && action.response.semanticAction === "DODGE" && !action.response.semanticLabel
    && action.response.cardFace?.id && action.response.cardFace.kind === "Dodge"
    && publicH4CardFaceReference(action.response.cardFace));
  const matchingNegationResponses = markedResponse
    ? action.responses?.filter((response) => response.eventId === markedResponse) ?? []
    : [];
  const isExactNegationResponse = Boolean(markedResponse && action.publicCounterRead?.eventId === markedResponse
    && !action.publicCounterRead.exiting && matchingNegationResponses.length === 1
    && matchingNegationResponses[0]!.cardFace?.kind === "Negation"
    && matchingNegationResponses[0]!.publicNotice === copy.message);
  if (isExactAttackDodgeResponse || isExactNegationResponse) return copy;
  const normalize = (message: string | undefined) => message?.trim()
    .replace(/\.\s+Play Dodge or Skip\.$/i, ".")
    .replace(/\.\s+(Resolved:)/i, "; $1")
    .replace(/\.\s+(\d+\s+(?:targets|choices) resolved\.)/i, "; $1");
  if (narration && !copy.dismantleCardFace && negationNarrationOwnsCopy) {
    const narrationPlayers = narration.headlineSegments?.filter((segment) => segment.kind === "player") ?? [];
    const source = narrationPlayers[0];
    const target = narrationPlayers.length === 2 && narrationPlayers[1]?.playerId === action.targetId
      ? narrationPlayers[1].text : null;
    const exactRootOpening = source?.playerId === action.sourceId
      ? directRootOpeningCardFaceCopy(action, narration.headline, source.text, target, action.sourceId, narration.eventId)
      : null;
    if (exactRootOpening) return exactRootOpening;
    return {
      message: narration.headline,
      ...(matchingPublicH4Segments(narration.headline, narration.headlineSegments)
        ? { segments: narration.headlineSegments } : {}),
      compactMessage: narration.compactHeadline,
      accessibleLabel: narration.accessibleLabel,
    };
  }
  return {
    ...copy,
    message: normalize(copy.message) ?? copy.message,
    compactMessage: normalize(copy.compactMessage),
  };
}

type PublicCardAnnouncementBand = {
  left: number;
  top: number;
  width: number;
  centerX: number;
  centerY: number;
  centerCardRect: CardRect;
  verticalMode: "above" | "below";
};

const publicCardAnnouncementBands = new Map<string, PublicCardAnnouncementBand>();

const announcementMeasurementStyleProperties = [
  "display", "box-sizing", "flex-direction", "align-items", "justify-content", "gap",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin-top", "margin-right", "margin-bottom", "margin-left",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
  "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-radius",
  "background-color", "box-shadow", "color", "font-family", "font-size", "font-weight", "font-style",
  "line-height", "letter-spacing", "text-align", "text-transform", "text-indent", "white-space",
  "overflow", "overflow-wrap", "word-break", "text-overflow", "max-width", "min-height",
  "-webkit-box-orient", "-webkit-line-clamp",
] as const;

function copyAnnouncementMeasurementStyles(source: HTMLElement, target: HTMLElement) {
  const computed = window.getComputedStyle(source);
  for (const property of announcementMeasurementStyleProperties) {
    const value = computed.getPropertyValue(property);
    if (value) target.style.setProperty(property, value);
  }
}

function setAnnouncementMessageTextOnMeasurementClone(
  element: HTMLElement,
  message: string,
  dismantleCardFace?: PublicDismantleCardFaceCopy,
  segments?: readonly PublicH4Segment[],
) {
  if (!element.closest("[data-h4-measurement-copy='true']")) {
    throw new Error("H4 candidate text may only be changed on a detached measurement copy.");
  }
  if (!dismantleCardFace || dismantleCardFace.message !== message) {
    const parts = matchingPublicH4Segments(message, segments);
    if (parts) {
      element.replaceChildren(...parts.map((part) => {
        if (part.kind === "text") return document.createTextNode(part.text);
        const name = document.createElement("span");
        name.className = "message-player-name public-h4-player";
        name.dataset.playerId = part.playerId;
        name.dataset.publicPlayerId = part.playerId;
        name.textContent = part.text;
        return name;
      }));
    } else if (element.textContent !== message || element.querySelector(".public-h4-player")) element.textContent = message;
    return;
  }
  const face = document.createElement("span");
  face.className = "public-dismantle-card-face";
  face.dataset.settlementEventId = dismantleCardFace.settlementEventId;
  face.dataset.cardId = dismantleCardFace.cardId;
  face.setAttribute("aria-hidden", "true");
  const suitRank = document.createElement("span");
  suitRank.className = `public-dismantle-card-suit-rank ${dismantleCardFace.suit === "♥" || dismantleCardFace.suit === "♦" ? "is-red" : "is-black"}`;
  suitRank.textContent = `${dismantleCardFace.suit}${dismantleCardFace.rank ?? ""}`;
  const name = document.createElement("strong");
  name.className = "public-dismantle-card-name";
  name.textContent = dismantleCardFace.name;
  face.append(suitRank, name);
  const appendText = (messagePart: string, segments?: readonly PublicH4Segment[]) => {
    const parts = matchingPublicH4Segments(messagePart, segments);
    if (!parts) {
      element.append(document.createTextNode(messagePart));
      return;
    }
    for (const part of parts) {
      if (part.kind === "text") {
        element.append(document.createTextNode(part.text));
        continue;
      }
      const name = document.createElement("span");
      name.className = "message-player-name public-h4-player";
      name.dataset.playerId = part.playerId;
      name.dataset.publicPlayerId = part.playerId;
      name.textContent = part.text;
      element.append(name);
    }
  };
  element.replaceChildren();
  appendText(dismantleCardFace.prefix, dismantleCardFace.prefixSegments);
  element.append(face);
  appendText(dismantleCardFace.suffix, dismantleCardFace.suffixSegments);
}

function measureAnnouncementCopy(
  copy: HTMLElement,
  message: string,
  supporting: string,
  dismantleCardFace?: PublicDismantleCardFaceCopy,
  segments?: readonly PublicH4Segment[],
) {
  const measurementCopy = copy.cloneNode(true) as HTMLElement;
  measurementCopy.dataset.h4MeasurementCopy = "true";
  measurementCopy.setAttribute("aria-hidden", "true");
  measurementCopy.inert = true;
  const sourceElements = [copy, ...Array.from(copy.querySelectorAll<HTMLElement>("*"))];
  const measurementElements = [measurementCopy, ...Array.from(measurementCopy.querySelectorAll<HTMLElement>("*"))];
  sourceElements.forEach((source, index) => {
    const target = measurementElements[index];
    if (target) copyAnnouncementMeasurementStyles(source, target);
  });

  const width = copy.getBoundingClientRect().width;
  Object.assign(measurementCopy.style, {
    position: "fixed",
    left: "-10000px",
    top: "0px",
    right: "auto",
    bottom: "auto",
    width: `${width}px`,
    height: "auto",
    maxHeight: "none",
    visibility: "hidden",
    pointerEvents: "none",
    zIndex: "-1",
    translate: "none",
  });

  const sourceText = copy.querySelector<HTMLElement>("b");
  const measurementText = measurementCopy.querySelector<HTMLElement>("b");
  const measurementSupport = measurementCopy.querySelector<HTMLElement>(".public-negation-narration-support");
  if (measurementText) setAnnouncementMessageTextOnMeasurementClone(measurementText, message, dismantleCardFace, segments);
  if (measurementSupport) measurementSupport.textContent = supporting;

  // Candidate text may create new semantic spans. Apply the resolved style of
  // its matching React-rendered template node so the detached copy measures the
  // same typography without changing any live React-owned H4 child.
  if (sourceText && measurementText) {
    const sourceTextElements = [sourceText, ...Array.from(sourceText.querySelectorAll<HTMLElement>("*"))];
    for (const target of Array.from(measurementText.querySelectorAll<HTMLElement>("*"))) {
      const source = sourceTextElements.find((candidate) => candidate.tagName === target.tagName
        && candidate.className === target.className);
      if (source) copyAnnouncementMeasurementStyles(source, target);
    }
  }

  document.body.append(measurementCopy);
  try {
    const rect = measurementCopy.getBoundingClientRect();
    const linesFor = (element: HTMLElement | null) => {
      if (!element || !element.textContent?.trim()) return 0;
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects().length;
    };
    return {
      height: rect.height,
      lines: linesFor(measurementText) + linesFor(measurementSupport),
    };
  } finally {
    measurementCopy.remove();
  }
}

function rememberPublicCardAnnouncementBand(key: string, band: PublicCardAnnouncementBand) {
  publicCardAnnouncementBands.delete(key);
  publicCardAnnouncementBands.set(key, band);
  while (publicCardAnnouncementBands.size > 128) {
    const oldest = publicCardAnnouncementBands.keys().next().value;
    if (oldest === undefined) break;
    publicCardAnnouncementBands.delete(oldest);
  }
}

export function publicCardAnnouncementPlacementKey(action: PublicCardDisplayAction, roomCode?: string) {
  const scope = action.motion?.scopeKey ?? action.interactionId ?? action.rootEventId;
  return `${roomCode ?? "room"}:${scope}`;
}

export function publicCardAnnouncementCopyKey(
  action: PublicCardDisplayAction,
  eventId: string,
  actorId: string,
  roomCode: string,
) {
  const narration = action.publicNegationNarration;
  const identity = action.publicAnnouncementIdentity;
  const checkpointEventId = identity?.latestPublicEventId
    ?? (narration?.phase === "FINAL" ? narration.eventId : narration?.latestCommittedEventId)
    ?? action.settlement?.eventId
    ?? eventId;
  const proofEventId = identity?.checkpointId
    ?? narration?.checkpointId
    ?? action.publicCardEffectFrame?.eventId
    ?? action.settlement?.eventId
    ?? eventId;
  return buildPublicAnnouncementEventCopyKey({
    roomCode,
    rootEventId: action.rootEventId,
    checkpointEventId,
    proofEventId,
    actorId: identity?.latestPublicActorId ?? actorId,
    actionClass: action.publicCardEffectFrame?.effectId ?? action.cardKind ?? action.motion?.type ?? action.cardLabel,
    presentationRevision: identity?.serverRevision ?? action.presentationRevision,
    presentationStage: identity?.presentationStage ?? narration?.phase ?? null,
    serverRevision: identity?.serverRevision ?? null,
    semanticOwner: identity?.semanticOwner ?? narration?.phase ?? null,
    interactionId: identity?.interactionId ?? action.interactionId ?? null,
    rootFrameId: identity?.rootFrameId ?? action.rootFrameId ?? null,
    authoritativeCheckpointId: identity?.checkpointId ?? action.checkpointId ?? narration?.checkpointId ?? null,
    latestPublicEventId: identity?.latestPublicEventId
      ?? (narration?.phase === "FINAL" ? narration.eventId
        : narration?.latestCommittedEventId ?? narration?.eventId)
      ?? action.response?.eventId
      ?? action.responses?.at(-1)?.eventId
      ?? eventId,
  });
}

export function publicCardAnnouncementLifecycleStage(action: PublicCardDisplayAction): "ACTIVE" | "READING" {
  return action.settlement || action.publicCounterRead ? "READING" : "ACTIVE";
}

function publicAnnouncementTraceHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function PublicCardAnnouncement({
  eventId,
  h4Owner,
  h4PublicSequence,
  anchorEventId,
  stagePrimaryEventId,
  eventCopyKey,
  announcementIdentity,
  geometryKey,
  publicSequenceForEvent,
  copyLifecycleStage,
  placementKey,
  viewerLayoutKey,
  phase,
  heading,
  message,
  segments,
  compactMessage,
  accessibleLabel,
  dismantleCardFace,
  supportingMessage,
  compactSupportingMessage,
  presentationNarration,
  negationNarration,
  resolvedResponseCopy,
  responseCopyEvidence,
  pendingVisibleHoldPolicy,
  fallbackCardRect,
  phaseNotice,
  outcome,
  negationWaiting = false,
  stableCenterAnchor = false,
  keepCenterAnchorClear = false,
  stableHarvestAnchor = false,
  ignoreJourneyLayoutPending = false,
  clearCenterAnchorWhenParked = false,
  viewerGeometryReady = true,
  preferredVerticalMode,
  privateDrawAware = false,
  protectFirstParkedMiniature = false,
}: {
  eventId: string;
  h4Owner: "PublicCardDisplay" | "PublicInteractionAnnouncementLayer" | "PublicDiscardAnnouncementLayer" | "PublicSkillEventAnnouncementLayer";
  h4PublicSequence?: number;
  publicSequenceForEvent?: (eventId: string) => number | undefined;
  anchorEventId?: string | null;
  stagePrimaryEventId?: string | null;
  eventCopyKey: string;
  announcementIdentity?: PublicCardAnnouncementIdentity;
  geometryKey: string;
  copyLifecycleStage: "ACTIVE" | "READING";
  placementKey: string;
  viewerLayoutKey: string;
  phase: JourneyCard["phase"] | "static";
  heading?: string;
  message: string;
  segments?: readonly PublicH4Segment[];
  compactMessage?: string;
  accessibleLabel?: string;
  dismantleCardFace?: PublicDismantleCardFaceCopy;
  supportingMessage?: string;
  compactSupportingMessage?: string;
  presentationNarration?: PublicNegationNarration | PublicInteractionNarration;
  negationNarration?: PublicNegationNarration;
  resolvedResponseCopy?: PublicCardAnnouncementResolvedResponseCopy;
  responseCopyEvidence?: PublicCardAnnouncementResponseCopyEvidence;
  pendingVisibleHoldPolicy?: PublicStageVisibleHoldPolicy | null;
  fallbackCardRect: CardRect | null;
  phaseNotice?: string;
  outcome?: NonNullable<PublicCardDisplayAction["settlement"]>["outcome"];
  negationWaiting?: boolean;
  stableCenterAnchor?: boolean;
  keepCenterAnchorClear?: boolean;
  stableHarvestAnchor?: boolean;
  ignoreJourneyLayoutPending?: boolean;
  clearCenterAnchorWhenParked?: boolean;
  viewerGeometryReady?: boolean;
  preferredVerticalMode?: "above" | "below";
  privateDrawAware?: boolean;
  protectFirstParkedMiniature?: boolean;
}) {
  const sharedPublicStage = usePublicStageLayout();
  const copyRef = useRef<HTMLDivElement>(null);
  const lastH4TraceSignatureRef = useRef("");
  const h4TraceCountRef = useRef(0);
  const measuredCenterRef = useRef<{ bandKey: string; rect: CardRect } | null>(null);
  const placementGenerationRef = useRef(0);
  const deliveryRef = useRef<{ eventCopyKey: string; stage: "COMMITTED" | "PENDING_PLACEMENT" | "VISIBLE" | "SUPERSEDED" | "RETIRED" }>({
    eventCopyKey,
    stage: "COMMITTED",
  });
  const lastValidPlacementRef = useRef<{
    geometryIdentity: string;
    layoutEpoch: string;
    viewerLayoutKey: string;
    eventCopyKey: string;
    copySignature: string;
    left: number;
    top: number;
    width: number;
    height: number;
    compact: boolean;
    message: string;
    supporting: string;
  } | null>(null);
  const placementFailureRef = useRef<{ identity: string; layoutEpoch: string; startedAt: number } | null>(null);
  const copyLifecycleRef = useRef<PublicAnnouncementCopyLifecycle>({ eventCopyKey: "", stage: "UNSEEN" });
  const lastGeometryKeyRef = useRef("");
  const initialDisplayedCopy = resolvePublicCardAnnouncementRenderCopy({
    eventId, message, segments, compactMessage, accessibleLabel, dismantleCardFace,
    supportingMessage, compactSupportingMessage, presentationNarration, negationNarration, resolvedResponseCopy,
    responseCopyEvidence,
  });
  const [displayedCopy, setDisplayedCopy] = useState<DisplayedPublicCardAnnouncement>(() => initialDisplayedCopy);
  const displayedCopyRef = useRef(displayedCopy);
  useLayoutEffect(() => () => {
    copyLifecycleRef.current = transitionPublicAnnouncementCopyLifecycle(copyLifecycleRef.current, null);
    if (copyRef.current) copyRef.current.dataset.publicCardAnnouncementDelivery = "RETIRED";
    deliveryRef.current = { ...deliveryRef.current, stage: "RETIRED" };
  }, []);
  const fallbackLeft = fallbackCardRect?.left;
  const fallbackTop = fallbackCardRect?.top;
  const fallbackWidth = fallbackCardRect?.width;
  const fallbackHeight = fallbackCardRect?.height;
  const stableFallbackCardRect = useMemo(() => fallbackLeft === undefined || fallbackTop === undefined
    || fallbackWidth === undefined || fallbackHeight === undefined
    ? null
    : { left: fallbackLeft, top: fallbackTop, width: fallbackWidth, height: fallbackHeight },
  [fallbackHeight, fallbackLeft, fallbackTop, fallbackWidth]);
  const latestInputs = {
    eventId, anchorEventId, eventCopyKey, announcementIdentity, geometryKey, copyLifecycleStage, placementKey, viewerLayoutKey,
    phase, heading, message, compactMessage, accessibleLabel, dismantleCardFace, segments, supportingMessage, compactSupportingMessage,
    presentationNarration, negationNarration, resolvedResponseCopy, responseCopyEvidence,
    fallbackCardRect: stableFallbackCardRect, phaseNotice, outcome, negationWaiting,
    pendingVisibleHoldPolicy,
    stableCenterAnchor, keepCenterAnchorClear, stableHarvestAnchor, ignoreJourneyLayoutPending, clearCenterAnchorWhenParked,
    viewerGeometryReady, preferredVerticalMode, privateDrawAware, protectFirstParkedMiniature,
  };
  const latestInputsRef = useRef(latestInputs);
  const placementInputKey = JSON.stringify(latestInputs);
  const schedulePlacementRef = useRef<(() => void) | null>(null);
  const reportH4Placement = useCallback((input: {
    geometryEpoch: string | null;
    obstacleIds: readonly string[];
    decision: "reuse" | "reflow" | "hide";
    reason: string;
    compact: boolean | null;
    rect: { left: number; top: number; width: number; height: number } | null;
    visible: boolean;
    text?: string;
  }) => {
    if (!isAttackDodgeUxTraceActive()) return;
    const current = latestInputsRef.current;
    const identity = current.announcementIdentity;
    const narration = current.presentationNarration ?? current.negationNarration;
    const renderCopy = resolvePublicCardAnnouncementRenderCopy(current);
    const isH4 = Boolean(narration || current.negationWaiting
      || current.phaseNotice?.toUpperCase().includes("NEGATION")
      || ["NEGATION", "NEGATION_SETTLEMENT", "DUEL_EXCHANGE"].includes(identity?.semanticOwner ?? ""));
    if (!isH4) return;
    const text = input.text ?? renderCopy.message;
    const geometryEpoch = input.geometryEpoch;
    const data = {
      presentationStage: identity?.presentationStage ?? narration?.phase ?? null,
      serverRevision: identity?.serverRevision ?? null,
      selectedPresenterRevision: identity?.selectedPresenterRevision ?? null,
      h4SemanticOwner: identity?.semanticOwner ?? narration?.phase ?? null,
      h4EventCopyKey: current.eventCopyKey,
      h4TextVersion: publicAnnouncementTraceHash(text),
      h4CopySource: renderCopy.copySource,
      responseCopyStatus: renderCopy.responseCopyStatus,
      h4InputTextVersion: renderCopy.inputMessageFingerprint,
      h4NarrationTextVersion: renderCopy.narrationMessageFingerprint,
      h4ResolvedTextVersion: renderCopy.resolvedMessageFingerprint,
      responseCopyEvidence: renderCopy.responseCopyEvidence ?? null,
      narrationEventMatches: !narration?.eventId || narration.eventId === current.eventId,
      narrationLatestCommittedMatches: !narration?.latestCommittedEventId
        || narration.latestCommittedEventId === current.eventId,
      h4Compact: input.compact,
      h4Rect: input.rect ? {
        left: Math.round(input.rect.left * 2) / 2,
        top: Math.round(input.rect.top * 2) / 2,
        width: Math.round(input.rect.width * 2) / 2,
        height: Math.round(input.rect.height * 2) / 2,
      } : null,
      h4Visibility: input.visible ? "visible" : "hidden",
      geometryEpoch,
      actualObstacleIds: [...input.obstacleIds].sort(),
      placementDecision: input.decision,
      placementReason: input.reason,
    };
    const signature = JSON.stringify(data);
    if (signature === lastH4TraceSignatureRef.current || h4TraceCountRef.current >= 32) return;
    lastH4TraceSignatureRef.current = signature;
    h4TraceCountRef.current += 1;
    recordAttackDodgeUxTrace("h4-public-announcement-placement", data);
  }, []);

  useLayoutEffect(() => {
    const placementGeneration = ++placementGenerationRef.current;
    const copy = copyRef.current;
    const display = copy?.closest<HTMLElement>(".public-card-display");
    if (!copy || !display) return;
    const sharedTable = display.closest<HTMLElement>(".play-table");
    const geometryChanged = Boolean(lastGeometryKeyRef.current && lastGeometryKeyRef.current !== geometryKey);
    if (geometryChanged && copy.style.visibility !== "hidden") copy.style.visibility = "hidden";
    if (geometryChanged) lastGeometryKeyRef.current = geometryKey;

    const copyAnchorEventId = anchorEventId === null ? "" : anchorEventId ?? eventId;
    const getAnchor = () => {
      if (!copyAnchorEventId) return null;
      const table = display.closest<HTMLElement>(".play-table");
      return (table ? Array.from(table.querySelectorAll<HTMLElement>("[data-public-card-copy-anchor-event-id]")) : [])
        .find((element) => element !== copy && element.dataset.publicCardCopyAnchorEventId === copyAnchorEventId) ?? null;
    };
    const toCardRect = (rect: DOMRect): CardRect => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    let resizeObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    let anchorObserver: MutationObserver | null = null;
    let frame = 0;
    let placementFailureTimer: number | null = null;
    let revealAnchorFollowTimer: number | null = null;
    let currentGeometryIdentity = "";
    let currentTableCoordinates: ReturnType<typeof publicStageCoordinateSpaceForTable> = null;
    const clientCardRectToTableLocal = (rect: CardRect): CardRect | null => {
      if (!currentTableCoordinates) return null;
      const local = publicStageRectToTableLocal({
        left: rect.left, top: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height,
      }, currentTableCoordinates);
      return local ? { left: local.left, top: local.top, width: local.right - local.left, height: local.bottom - local.top } : null;
    };
    const tableLocalCardRectToClient = (rect: CardRect): CardRect | null => {
      if (!currentTableCoordinates) return null;
      const client = publicStageRectFromTableLocal({
        left: rect.left, top: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height,
      }, currentTableCoordinates);
      return client ? { left: client.left, top: client.top, width: client.right - client.left, height: client.bottom - client.top } : null;
    };
    const lastValidPlacementInClientSpace = () => {
      const placement = lastValidPlacementRef.current;
      const rect = placement ? tableLocalCardRectToClient(placement) : null;
      return placement && rect ? { ...placement, ...rect } : null;
    };
    const passiveStationaryReveal = phase === "reveal";
    const protectedSelectors = [".opponent-player-card", ".player-square", ".player-board-status", ".visible-countdown", ".stage-system-cluster", ".public-activity-chip", ".harvest-choice-panel", ".local-player-dock", ".local-hand-rail", ".console-guidance", ...(privateDrawAware ? [".private-draw-row"] : []), ...(protectFirstParkedMiniature && !passiveStationaryReveal ? ['.public-card-journey-card[data-public-card-journey-phase="parked"]'] : [])].join(", ");
    const setData = (name: string, value: string | undefined) => {
      const current = copy.getAttribute(name);
      if (value === undefined) {
        if (current !== null) copy.removeAttribute(name);
      } else if (current !== value) copy.setAttribute(name, value);
    };
    const setDelivery = (stage: typeof deliveryRef.current.stage, nextEventCopyKey = latestInputsRef.current.eventCopyKey) => {
      const previous = deliveryRef.current;
      if (previous.eventCopyKey && previous.eventCopyKey !== nextEventCopyKey) {
        setData("data-public-card-announcement-superseded-event-key", previous.eventCopyKey);
      }
      deliveryRef.current = { eventCopyKey: nextEventCopyKey, stage };
      setData("data-public-card-announcement-delivery", stage);
    };
    const setPx = (property: "left" | "top" | "width", value: number) => {
      const table = display.closest<HTMLElement>(".play-table");
      const coordinates = table ? publicStageCoordinateSpaceForTable(table) : null;
      const localValue = coordinates ? property === "width"
        ? publicStageLengthToTableLocal(value, "x", coordinates)
        : publicStageCoordinateToTableLocal(value, property === "left" ? "x" : "y", coordinates)
        : null;
      if (localValue === null) return;
      const current = Number.parseFloat(copy.style[property]);
      if (!Number.isFinite(current) || Math.abs(current - localValue) > 1) copy.style[property] = `${localValue}px`;
    };
    const commitDisplayedCopy = (next: DisplayedPublicCardAnnouncement) => {
      const previous = displayedCopyRef.current!;
      if (previous.message === next.message
        && previous.compactMessage === next.compactMessage
        && previous.supporting === next.supporting
        && previous.eventId === next.eventId
        && previous.latestCommittedEventId === next.latestCommittedEventId
        && previous.checkpointId === next.checkpointId
        && previous.phase === next.phase
        && previous.rootEffectState === next.rootEffectState
        && previous.accessibleLabel === next.accessibleLabel
        && previous.copySource === next.copySource
        && previous.responseCopyStatus === next.responseCopyStatus
        && previous.inputMessageFingerprint === next.inputMessageFingerprint
        && previous.narrationMessageFingerprint === next.narrationMessageFingerprint
        && previous.resolvedMessageFingerprint === next.resolvedMessageFingerprint
        && JSON.stringify(previous.responseCopyEvidence) === JSON.stringify(next.responseCopyEvidence)
        && JSON.stringify(previous.segments) === JSON.stringify(next.segments)
        && JSON.stringify(previous.dismantleCardFace) === JSON.stringify(next.dismantleCardFace)) return;
      displayedCopyRef.current = next;
      setDisplayedCopy(next);
    };

    const notePlacementFailure = (layoutEpoch: string) => {
      const now = performance.now();
      const failure = placementFailureRef.current;
      if (!failure || failure.identity !== currentGeometryIdentity || failure.layoutEpoch !== layoutEpoch) {
        placementFailureRef.current = { identity: currentGeometryIdentity, layoutEpoch, startedAt: now };
        if (placementFailureTimer === null) {
          placementFailureTimer = window.setTimeout(() => {
            placementFailureTimer = null;
            schedule();
          }, 520);
        }
        return false;
      }
      if (now - failure.startedAt > 500) {
        if (copy.style.visibility !== "hidden") copy.style.visibility = "hidden";
        setDelivery("PENDING_PLACEMENT");
        setData("data-public-card-announcement-stability", "hidden-after-sustained-placement-failure");
        return true;
      }
      return false;
    };

    const retainLastValidPlacement = (layoutEpoch: string) => {
      const previous = lastValidPlacementInClientSpace();
      const sustainedFailure = notePlacementFailure(layoutEpoch);
      if (sustainedFailure || !previous || previous.geometryIdentity !== currentGeometryIdentity
        || previous.layoutEpoch !== layoutEpoch) return false;
      const setPx = (property: "left" | "top" | "width", value: number) => {
        const current = Number.parseFloat(copy.style[property]);
        if (!Number.isFinite(current) || Math.abs(current - value) > 1) copy.style[property] = `${value}px`;
      };
      setPx("left", previous.left);
      setPx("top", previous.top);
      setPx("width", previous.width);
      if (copy.getBoundingClientRect().height > previous.height + 1) return false;
      setData("data-public-card-announcement-compact", previous.compact ? "true" : undefined);
      setData("data-public-card-announcement-stability", "retained-same-viewer-geometry");
      if (copy.style.visibility !== "visible") copy.style.visibility = "visible";
      return true;
    };

    const place = () => {
      if (placementGeneration !== placementGenerationRef.current) return;
      const currentEventCopyKey = latestInputsRef.current.eventCopyKey;
      const eventChanged = deliveryRef.current.eventCopyKey !== currentEventCopyKey;
      if (eventChanged) setDelivery("COMMITTED", currentEventCopyKey);
      if (eventChanged || copy.style.visibility !== "visible") setDelivery("PENDING_PLACEMENT", currentEventCopyKey);
      const currentInputs = latestInputsRef.current;
      const {
        eventCopyKey, geometryKey, viewerLayoutKey, phase,
        heading,
        negationNarration,
        pendingVisibleHoldPolicy,
        fallbackCardRect: currentFallbackCardRect, outcome, stableCenterAnchor,
        keepCenterAnchorClear, stableHarvestAnchor, ignoreJourneyLayoutPending, viewerGeometryReady, preferredVerticalMode,
        privateDrawAware, protectFirstParkedMiniature,
      } = currentInputs;
      const hasNegationNarration = Boolean(negationNarration);
      const incomingDisplayedCopy = resolvePublicCardAnnouncementRenderCopy(currentInputs);
      const copySignature = JSON.stringify([
        eventCopyKey, heading, incomingDisplayedCopy.message, incomingDisplayedCopy.compactMessage,
        incomingDisplayedCopy.accessibleLabel, incomingDisplayedCopy.dismantleCardFace,
        incomingDisplayedCopy.segments, incomingDisplayedCopy.supporting, compactSupportingMessage,
      ]);
      commitDisplayedCopy(incomingDisplayedCopy);
      const sharedTable = display.closest<HTMLElement>(".play-table");
      const currentSharedStage = sharedTable ? committedPublicStageLayout(sharedTable) ?? sharedPublicStage : sharedPublicStage;
      const sharedStageCandidate = Boolean(!protectFirstParkedMiniature && sharedTable
        && publicStageLayoutCandidateMatchesElement(sharedTable, {
          scopeId: display.dataset.publicCardRootEventId ?? "",
          viewerId: display.dataset.publicCardViewerId ?? "",
          interactionId: display.dataset.publicCardInteractionId,
          eventIds: [
            copy.dataset.publicCardAnnouncementEventId ?? "",
            copy.dataset.publicCardAnnouncementAnchorEventId ?? "",
          ],
        }));
      const matchingSharedPrimaryCards = currentSharedStage && sharedTable
        ? [...sharedTable.querySelectorAll<HTMLElement>('.public-card-journey-card[data-public-card-primary-card="true"]')]
          .filter((primary) => primary.dataset.publicCardJourneyEventId === currentSharedStage.primaryEventId
            && primary.dataset.publicCardJourneyCardId === currentSharedStage.primaryCardId)
        : [];
      const sharedPrimaryGenerationMatches = Boolean(currentSharedStage && matchingSharedPrimaryCards.length === 1
        && matchingSharedPrimaryCards[0].dataset.publicStageLayoutIdentity === currentSharedStage.layout.identity
        && matchingSharedPrimaryCards[0].dataset.publicCardJourneyPhase?.toUpperCase() === currentSharedStage.layout.scene.phase);
      const sharedGenerationAwaitingPrimary = Boolean(sharedStageCandidate && !sharedPrimaryGenerationMatches);
      const sharedPlacementIsCurrent = Boolean(!protectFirstParkedMiniature && currentSharedStage
        && sharedTable
        && (sharedPublicStageMatchesElement(sharedTable, currentSharedStage)
          || sharedPrimaryGenerationMatches && canRetainPublicStageLayout(sharedTable, currentSharedStage))
        && currentSharedStage.announcementEventId === copy.dataset.publicCardAnnouncementEventId
        && currentSharedStage.layout.scene.scopeId === display.dataset.publicCardRootEventId
        && currentSharedStage.layout.scene.viewerId === display.dataset.publicCardViewerId
        && display.dataset.publicCardLayoutViewerId === display.dataset.publicCardViewerId);
      if (sharedPlacementIsCurrent && currentSharedStage) {
        const rect = currentSharedStage.layout.announcement;
        setPx("left", rect.left);
        setPx("top", rect.top);
        setPx("width", rect.right - rect.left);
        setData("data-public-stage-layout-identity", currentSharedStage.layout.identity);
        setData("data-public-card-announcement-placement", `shared-${currentSharedStage.layout.scene.phase.toLowerCase()}`);
        setData("data-public-card-announcement-positioned", "true");
        const sharedUpper = sharedTable ? fixedUpperHistoryAnnouncementAnchor(sharedTable) : null;
        const matchesUpper = sharedUpper && Math.abs(sharedUpper.top - rect.top) <= 0.5;
        const sharedCoordinates = sharedTable ? publicStageCoordinateSpaceForTable(sharedTable) : null;
        const sharedUpperLocalTop = matchesUpper && sharedCoordinates
          ? publicStageCoordinateToTableLocal(rect.top, "y", sharedCoordinates) : null;
        setData("data-public-card-announcement-fixed-upper", matchesUpper ? "true" : undefined);
        setData("data-public-card-announcement-fixed-upper-top", sharedUpperLocalTop === null ? undefined : `${Math.round(sharedUpperLocalTop * 2) / 2}`);
        setData("data-public-card-announcement-width", `${Math.round(rect.right - rect.left)}`);
        const text = copy.querySelector("b");
        if (text) {
          const range = document.createRange();
          range.selectNodeContents(text);
          const lines = new Set([...range.getClientRects()].map((line) => Math.round(line.top)));
          setData("data-public-card-announcement-lines", `${Math.max(1, lines.size)}`);
        }
        if (copy.style.visibility !== "visible") copy.style.visibility = "visible";
        setDelivery("VISIBLE", currentEventCopyKey);
        reportH4Placement({
          geometryEpoch: currentSharedStage.layout.identity,
          obstacleIds: [],
          decision: "reflow",
          reason: `shared-public-stage-layout-${currentSharedStage.layout.scene.phase.toLowerCase()}`,
          compact: copy.dataset.publicCardAnnouncementCompact === "true",
          rect: { left: rect.left, top: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top },
          visible: true,
          text: copy.textContent ?? "",
        });
        return;
      }
      const pendingRevealCardNodes = pendingVisibleHoldPolicy && sharedTable
        ? [...sharedTable.querySelectorAll<HTMLElement>("[data-public-card-journey-event-id]")].filter((candidate) =>
          candidate.dataset.publicCardJourneyEventId === pendingVisibleHoldPolicy.identity.eventId
          && candidate.dataset.publicCardJourneyCardId === pendingVisibleHoldPolicy.identity.cardId)
        : [];
      const pendingRevealCard = pendingRevealCardNodes?.length === 1 ? pendingRevealCardNodes[0] : null;
      const pendingRevealFrameNodes = pendingRevealCard
        ? [...pendingRevealCard.querySelectorAll<HTMLElement>(".public-card-effect-frame-panel")] : [];
      const pendingRevealFrame = pendingRevealFrameNodes.length === 1 ? pendingRevealFrameNodes[0] : null;
      const pendingStaticRevealMatches = Boolean(pendingVisibleHoldPolicy && pendingRevealCard
        && pendingRevealFrameNodes.length === (pendingVisibleHoldPolicy.identity.frame ? 1 : 0)
        && publicStageStaticAnnouncementMatchesReveal({
          phase,
          expected: { ...pendingVisibleHoldPolicy.identity, eventId: pendingVisibleHoldPolicy.identity.h4EventId },
          actual: {
            roomId: display.dataset.publicCardRoomId ?? "",
            rootEventId: display.dataset.publicCardRootEventId ?? "",
            interactionId: display.dataset.publicCardInteractionId ?? "",
            eventId: copy.dataset.publicCardAnnouncementEventId ?? "",
            cardId: pendingRevealCard.dataset.publicCardJourneyCardId ?? "",
            viewerId: display.dataset.publicCardViewerId ?? "",
          },
        })
        && display.dataset.publicCardEventId === pendingVisibleHoldPolicy.identity.eventId
        && display.dataset.publicCardViewerId === display.dataset.publicCardLayoutViewerId
        && pendingRevealCard.dataset.publicCardJourneyPhase === "reveal"
        && publicVisibleHoldFrameMatchesElement(pendingVisibleHoldPolicy, pendingRevealCard, pendingRevealFrame));
      const sharedPendingReveal = phase === "reveal" || phase === "move" || pendingStaticRevealMatches;
      if (sharedStageCandidate && sharedTable && sharedPendingReveal && !sharedGenerationAwaitingPrimary) {
        // Keep the independently anchored factual H4 paint-enabled while the
        // same-event shared card geometry is being measured. Passive card/H4
        // intersections and parked-slot reservations never suppress copy.
        const tableBounds = sharedTable.getBoundingClientRect();
        const upper = fixedUpperHistoryAnnouncementAnchor(sharedTable);
        const band = fixedPublicH4Band(sharedTable);
        const safeLeft = tableBounds.left + 8;
        const safeRight = tableBounds.right - 8;
        const width = Math.max(1, Math.min(band?.width ?? tableBounds.width - 16, safeRight - safeLeft));
        const left = band && width >= band.width - 1 ? band.left : (safeLeft + safeRight - width) / 2;
        const top = upper?.top ?? band?.top ?? tableBounds.top + 8;
        setPx("left", left);
        setPx("top", top);
        setPx("width", width);
        if (pendingStaticRevealMatches) {
          const rect = copy.getBoundingClientRect();
          const wrapper = sharedTable.querySelector<HTMLElement>(".battlefield-choice-stage.stauchness-choice-stage[data-stauchness-choice='true']");
          const panel = wrapper?.querySelector<HTMLElement>(".stauchness-choice-panel") ?? null;
          const consoleTop = document.querySelector<HTMLElement>(".local-player-dock .console-guidance")?.getBoundingClientRect().top ?? tableBounds.bottom;
          const controls = [...sharedTable.querySelectorAll<HTMLElement>(".opponent-player-card[data-player-anchor], .player-square, .public-activity-chip, [data-public-activity-chip], .visible-countdown, .stage-system-cluster, .card-pool-target-stage, .battlefield-choice-stage, .opponent-inspection-floating-shell")]
            .filter((element) => element !== wrapper);
          if (panel && !controls.includes(panel)) controls.push(panel);
          const collides = (element: HTMLElement) => {
            const style = window.getComputedStyle(element);
            const other = element.getBoundingClientRect();
            return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0
              && other.width > 0 && other.height > 0
              && rect.left < other.right && rect.right > other.left && rect.top < other.bottom && rect.bottom > other.top;
          };
          const safeUpper = Boolean(upper && rect.left >= safeLeft - 0.5 && rect.right <= safeRight + 0.5
            && rect.top >= tableBounds.top && rect.bottom <= Math.min(tableBounds.bottom, consoleTop)
            && upper.slots.every(({ rect: slot }) => rect.right <= slot.left || rect.left >= slot.left + slot.width
              || rect.bottom <= slot.top || rect.top >= slot.top + slot.height)
            && !controls.some(collides));
          if (!safeUpper) {
            if (copy.style.visibility !== "hidden") copy.style.visibility = "hidden";
            setDelivery("PENDING_PLACEMENT", currentEventCopyKey);
            setData("data-public-card-announcement-placement", undefined);
            setData("data-public-card-announcement-positioned", undefined);
            setData("data-public-card-announcement-stability", "verified-reveal-awaiting-hard-safe-upper-anchor");
            reportH4Placement({ geometryEpoch: null, obstacleIds: ["actual-choice-or-control"], decision: "hide",
              reason: "verified-replacement-upper-anchor-blocked-by-real-control", compact: null,
              rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, visible: false,
              text: copy.textContent ?? "" });
            return;
          }
        }
        if (copy.style.visibility !== "visible") copy.style.visibility = "visible";
        setData("data-public-stage-layout-identity", undefined);
        setData("data-public-card-announcement-positioned", "true");
        setData("data-public-card-announcement-fixed-upper", "true");
        const sharedCoordinates = publicStageCoordinateSpaceForTable(sharedTable);
        const topLocal = sharedCoordinates ? publicStageCoordinateToTableLocal(top, "y", sharedCoordinates) : null;
        setData("data-public-card-announcement-fixed-upper-top", topLocal === null ? undefined : `${Math.round(topLocal * 2) / 2}`);
        setData("data-public-card-announcement-width", `${Math.round(width)}`);
        setData("data-public-card-announcement-placement", "independent-upper-anchor-shared-pending");
        setData("data-public-card-announcement-stability", "canonical-anchor-during-shared-measurement");
        setDelivery("VISIBLE", currentEventCopyKey);
        const rect = copy.getBoundingClientRect();
        reportH4Placement({
          geometryEpoch: null, obstacleIds: [], decision: "reuse", reason: "canonical-upper-anchor-shared-layout-pending",
          compact: copy.dataset.publicCardAnnouncementCompact === "true",
          rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, visible: true,
        });
        return;
      }
      if (sharedStageCandidate && sharedTable && copy.style.visibility === "visible" && !sharedGenerationAwaitingPrimary) {
        // A measured viewport reflow can briefly outpace the shared context.
        // Keep the same committed copy visible only after validating its new
        // upper anchor, the current real card and every visible control.
        const upper = fixedUpperHistoryAnnouncementAnchor(sharedTable);
        const tableBounds = sharedTable.getBoundingClientRect();
        const safeLeft = tableBounds.left + 8;
        const safeRight = tableBounds.right - 8;
        const width = Math.min(copy.getBoundingClientRect().width, safeRight - safeLeft);
        if (upper && width > 0) {
          setPx("left", (safeLeft + safeRight - width) / 2);
          setPx("top", upper.top);
          setPx("width", width);
          const rect = copy.getBoundingClientRect();
          const wrapper = pendingStaticRevealMatches
            ? sharedTable.querySelector<HTMLElement>(".battlefield-choice-stage.stauchness-choice-stage[data-stauchness-choice='true']")
            : null;
          const controls = [...sharedTable.querySelectorAll<HTMLElement>(".opponent-player-card[data-player-anchor], .player-square, .public-activity-chip, [data-public-activity-chip], .visible-countdown, .stage-system-cluster, .card-pool-target-stage, .battlefield-choice-stage, .opponent-inspection-floating-shell")]
            .filter((element) => element !== wrapper);
          const choicePanel = wrapper?.querySelector<HTMLElement>(".stauchness-choice-panel");
          if (choicePanel && !controls.includes(choicePanel)) controls.push(choicePanel);
          const collision = (element: HTMLElement) => {
            const style = window.getComputedStyle(element);
            const other = element.getBoundingClientRect();
            return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0 && other.width > 0 && other.height > 0
              && rect.left < other.right && rect.right > other.left && rect.top < other.bottom && rect.bottom > other.top;
          };
          const tableBottom = tableBounds.bottom;
          const consoleTop = document.querySelector<HTMLElement>(".local-player-dock .console-guidance")?.getBoundingClientRect().top ?? tableBottom;
          const safePaint = rect.top >= tableBounds.top && rect.bottom <= Math.min(tableBottom, consoleTop)
            && upper.slots.every(({ rect: slot }) => rect.right <= slot.left || rect.left >= slot.left + slot.width
              || rect.bottom <= slot.top || rect.top >= slot.top + slot.height);
          if (rect.left >= safeLeft - 0.5 && rect.right <= safeRight + 0.5 && safePaint && !controls.some(collision)) {
            setData("data-public-card-announcement-positioned", "true");
            setData("data-public-card-announcement-fixed-upper", "true");
            const tableCoordinates = publicStageCoordinateSpaceForTable(sharedTable);
            const topLocal = tableCoordinates ? publicStageCoordinateToTableLocal(upper.top, "y", tableCoordinates) : null;
            setData("data-public-card-announcement-fixed-upper-top", topLocal === null ? undefined : `${Math.round(topLocal * 2) / 2}`);
            setData("data-public-card-announcement-width", `${Math.round(rect.width)}`);
            setData("data-public-card-announcement-placement", "measured-upper-reflow");
            setDelivery("VISIBLE", currentEventCopyKey);
            reportH4Placement({ geometryEpoch: null, obstacleIds: [], decision: "reuse", reason: "measured-upper-reflow-before-shared-generation", compact: null,
              rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, visible: true });
            return;
          }
        }
      }
      if (sharedStageCandidate) {
        // The provider publishes a new generation before React delivers its
        // matching context value. Never expose the prior H4 placement or fall
        // back to an independent solver during that short mismatch window.
        if (copy.style.visibility !== "hidden") copy.style.visibility = "hidden";
        setDelivery("PENDING_PLACEMENT", currentEventCopyKey);
        setData("data-public-stage-layout-identity", undefined);
        setData("data-public-card-announcement-placement", undefined);
        setData("data-public-card-announcement-positioned", undefined);
        setData("data-public-card-announcement-stability", "awaiting-current-shared-stage-layout");
        reportH4Placement({
          geometryEpoch: null,
          obstacleIds: [],
          decision: "hide",
          reason: "awaiting-current-shared-stage-layout-generation",
          compact: null,
          rect: null,
          visible: false,
          text: copy.textContent ?? "",
        });
        return;
      }
      setData("data-public-stage-layout-identity", undefined);
      setData("data-public-card-announcement-placement", undefined);
      const anchor = getAnchor();
      const actualRect = anchor?.getBoundingClientRect();
      const table = display.closest<HTMLElement>(".play-table");
      const tableRect = table?.getBoundingClientRect() ?? null;
      const tableCoordinates = table ? publicStageCoordinateSpaceForTable(table) : null;
      if (!table || !tableRect || !tableCoordinates) {
        if (copy.style.visibility !== "hidden") copy.style.visibility = "hidden";
        setDelivery("PENDING_PLACEMENT", currentEventCopyKey);
        reportH4Placement({
          geometryEpoch: null, obstacleIds: [], decision: "hide", reason: "play-table-unmeasurable; recover-on-table-mount-or-resize",
          compact: null, rect: null, visible: false,
        });
        return;
      }
      currentTableCoordinates = tableCoordinates;
      const localRect = (rect: { left: number; top: number; right: number; bottom: number }) =>
        publicStageRectToTableLocal(rect, tableCoordinates) ?? rect;
      const localTableRect = localRect(tableRect);
      const upperHistoryAnchor = fixedUpperHistoryAnnouncementAnchor(table);
      const fixedUpperTop = upperHistoryAnchor?.top ?? null;
      const fixedUpperLocalTop = fixedUpperTop === null
        ? null : publicStageCoordinateToTableLocal(fixedUpperTop, "y", tableCoordinates);
      setData("data-public-card-announcement-fixed-upper", fixedUpperTop === null ? undefined : "true");
      setData("data-public-card-announcement-fixed-upper-top", fixedUpperLocalTop === null ? undefined : `${Math.round(fixedUpperLocalTop * 2) / 2}`);
      // An announcement band and its measured centre card belong to the
      // viewer's current battlefield geometry. Reuse them across semantic
      // checkpoints only while that geometry remains materially unchanged.
      // A phone resize can shorten the battlefield by 100px while the old
      // centre remains barely inside safeBottom; keeping that band would hide
      // the next two-line public result behind the Local Player Dock.
      const layoutEpoch = `${Math.round(tableRect.width / tableCoordinates.scaleX)}:${Math.round(tableRect.height / tableCoordinates.scaleY)}`;
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const geometryNumber = (value: number) => Math.round(value * 2) / 2;
      const shell = display.closest<HTMLElement>(".game-shell") ?? document;
      const playerAnchorGeometry: PublicAnnouncementSeatGeometry[] = [...shell.querySelectorAll<HTMLElement>("[data-player-anchor]")]
        .flatMap((element) => {
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          if (style.display === "none" || style.visibility === "hidden" || rect.width <= 0 || rect.height <= 0) return [];
          return [{
            anchorId: element.dataset.playerAnchor ?? "",
            rect: (() => {
              const local = localRect(rect);
              return {
                left: geometryNumber(local.left), top: geometryNumber(local.top),
                right: geometryNumber(local.right), bottom: geometryNumber(local.bottom),
              };
            })(),
          }];
        })
        .sort((left, right) => left.anchorId.localeCompare(right.anchorId)
          || left.rect.left - right.rect.left || left.rect.top - right.rect.top);
      const isLargeRevealAnchor = phase === "reveal" && !stableCenterAnchor
        && actualRect && actualRect.width > 0 && actualRect.height > 0;
      const obstacles: Array<{ element: HTMLElement | null; rect: DOMRect }> = [...document.querySelectorAll<HTMLElement>(
        [".opponent-player-card", ".player-square", ".player-board-status", ".visible-countdown", ".stage-system-cluster", ".public-activity-chip", ...(fixedUpperTop === null ? [".harvest-choice-panel"] : []), ".local-player-dock", ".local-hand-rail", ".console-guidance", ...(privateDrawAware ? [".private-draw-row"] : [])].join(", "),
      )].flatMap((element) => {
        const parked = element.closest<HTMLElement>('[data-public-card-journey-phase="parked"]');
        const parkedBounds = parked?.getBoundingClientRect();
        if (parkedBounds && parkedBounds.width <= 70 && parkedBounds.height <= 110) return [];
        if (element === anchor || element === copy
          || element.dataset.publicCardCopyAnchorEventId === copyAnchorEventId
          || element.contains(copy)) return [];
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return style.display === "none" || style.visibility === "hidden" || rect.width <= 0 || rect.height <= 0
          ? []
          : [{ element, rect }];
      });
      if (!passiveStationaryReveal) for (const slot of upperHistoryAnchor?.slots ?? []) {
        const rect = slot.rect;
        obstacles.push({ element: slot.element, rect: new DOMRect(rect.left, rect.top, rect.width, rect.height) });
      }
      const protectedGeometry: PublicAnnouncementProtectedGeometry[] = obstacles.map(({ element, rect }) => {
        const local = localRect(rect);
        return {
          kind: element?.className?.toString() ?? "journey-target",
          identity: element?.dataset.publicCardCopyAnchorEventId ?? element?.dataset.playerAnchor ?? "",
          rect: {
            left: geometryNumber(local.left), top: geometryNumber(local.top),
            right: geometryNumber(local.right), bottom: geometryNumber(local.bottom),
          },
        };
      }).sort((left, right) => left.kind.localeCompare(right.kind)
        || left.identity.localeCompare(right.identity)
        || left.rect.left - right.rect.left || left.rect.top - right.rect.top);
      const actualObstacleIds = protectedGeometry.map(({ kind, identity }) => identity ? `${kind}:${identity}` : kind).sort();
      const anchorLocalRect = actualRect && actualRect.width > 0 && actualRect.height > 0 ? localRect(actualRect) : null;
      const anchorGeometry = anchorLocalRect ? {
        left: geometryNumber(anchorLocalRect.left), top: geometryNumber(anchorLocalRect.top),
        right: geometryNumber(anchorLocalRect.right), bottom: geometryNumber(anchorLocalRect.bottom),
      } : null;
      currentGeometryIdentity = publicAnnouncementGeometryIdentity({
        viewerKey: geometryKey,
        layoutRevision: `${viewerLayoutKey}:${layoutEpoch}`,
        viewport: localTableRect,
        table: localTableRect,
        seats: playerAnchorGeometry,
        anchor: anchorGeometry,
        protectedRects: protectedGeometry,
      });
      setData("data-public-card-announcement-geometry-key", currentGeometryIdentity);
      // The H4 band belongs to this viewer's battlefield and seat geometry,
      // not to a moving CardFace, event copy, timer or private card journey.
      const bandKey = `${publicAnnouncementGeometryIdentity({
        viewerKey: geometryKey,
        layoutRevision: `${viewerLayoutKey}:${layoutEpoch}`,
        viewport: localTableRect,
        table: localTableRect,
        seats: playerAnchorGeometry,
        anchor: null,
        protectedRects: [],
      })}:${stableHarvestAnchor ? "harvest" : "public"}${fixedUpperLocalTop === null ? "" : `:upper-${Math.round(fixedUpperLocalTop * 2) / 2}`}`;
      const geometryEpoch = `${layoutEpoch}:${publicAnnouncementTraceHash(currentGeometryIdentity)}`;
      if (!viewerGeometryReady && fixedUpperTop === null) {
        if (copy.style.visibility !== "hidden") copy.style.visibility = "hidden";
        setDelivery("PENDING_PLACEMENT", currentEventCopyKey);
        setData("data-public-card-announcement-stability", "waiting-current-viewer-geometry");
        reportH4Placement({
          geometryEpoch, obstacleIds: actualObstacleIds, decision: "hide", reason: "viewer-seat-geometry-not-ready; recover-on-current-viewer-geometry",
          compact: null, rect: null, visible: false,
        });
        return;
      }
      if (!ignoreJourneyLayoutPending && display.dataset.publicCardLayoutPending === "true") {
        const retained = retainLastValidPlacement(layoutEpoch);
        if (!retained && copy.style.visibility !== "hidden") copy.style.visibility = "hidden";
        setDelivery(retained ? "VISIBLE" : "PENDING_PLACEMENT", currentEventCopyKey);
        const previous = lastValidPlacementInClientSpace();
        reportH4Placement({
          geometryEpoch, obstacleIds: actualObstacleIds, decision: retained ? "reuse" : "hide",
          reason: retained ? "journey-layout-pending; retained-same-geometry-placement-until-layout-settles"
            : "journey-layout-pending; recover-on-journey-layout-settle",
          compact: retained ? previous?.compact ?? null : null,
          rect: retained && previous ? { left: previous.left, top: previous.top, width: previous.width, height: previous.height } : null,
          visible: retained,
        });
        return;
      }
      const safeLeft = tableRect.left + 8;
      const safeRight = tableRect.right - 8;
      const safeTop = tableRect.top + 8;
      const safeBottom = Math.min(tableRect.bottom - 8,
        document.querySelector<HTMLElement>(".local-player-dock .console-guidance")?.getBoundingClientRect().top ?? tableRect.bottom);
      const terminalLustResult = outcome === "LUST_DUEL_DAMAGE_APPLIED" || outcome === "LUST_DUEL_DAMAGE_PREVENTED";
      const lustDisplayAllowsNameWrapping = display.dataset.publicCardMotion === "lust-cost"
        || display.dataset.publicCardMotion === "lust-duel";
      const mobileLustFrame = !terminalLustResult && lustDisplayAllowsNameWrapping && viewportWidth <= 480;
      const compactMobileLustFrame = mobileLustFrame && (document.documentElement.clientHeight || window.innerHeight) <= 860;
      const availableAnnouncementWidth = mobileLustFrame
        ? Math.min(PUBLIC_CARD_ANNOUNCEMENT_MAX_WIDTH, viewportWidth - 16)
        : PUBLIC_CARD_ANNOUNCEMENT_MAX_WIDTH;
      const cachedBand = fixedUpperTop === null ? publicCardAnnouncementBands.get(bandKey) : undefined;
      const existingBandPosition = cachedBand ? tableLocalCardRectToClient({
        left: cachedBand.left, top: cachedBand.top, width: cachedBand.width, height: 1,
      }) : null;
      const existingBand = cachedBand && existingBandPosition
        ? {
          ...cachedBand,
          left: existingBandPosition.left,
          top: existingBandPosition.top,
          width: existingBandPosition.width,
          centerX: publicStageCoordinateFromTableLocal(cachedBand.centerX, "x", tableCoordinates) ?? existingBandPosition.left + existingBandPosition.width / 2,
          centerY: publicStageCoordinateFromTableLocal(cachedBand.centerY, "y", tableCoordinates) ?? existingBandPosition.top,
          centerCardRect: tableLocalCardRectToClient(cachedBand.centerCardRect) ?? cachedBand.centerCardRect,
        }
        : undefined;
      const defaultCenterY = stableHarvestAnchor
        ? tableRect.top + tableRect.height * 0.3
        : tableRect.top + tableRect.height * 0.45;
      const initialCopyHeight = copy.getBoundingClientRect().height;
      const stableCenterY = fixedUpperTop === null
        ? existingBand?.centerY ?? defaultCenterY
        : fixedUpperTop + initialCopyHeight / 2;
      // Reserve one fixed H4 stage band so text length and countdown mounting
      // cannot alter its width or horizontal center.
      const h4CorridorBand = { top: stableCenterY - 64, bottom: stableCenterY + 64 };
      const h4CorridorTopLocal = publicStageCoordinateToTableLocal(h4CorridorBand.top, "y", tableCoordinates);
      const h4CorridorBottomLocal = publicStageCoordinateToTableLocal(h4CorridorBand.bottom, "y", tableCoordinates);
      const corridorWidth = h4CorridorTopLocal !== null && h4CorridorBottomLocal !== null
        ? tableLocalPublicCorridorWidth(table, { top: h4CorridorTopLocal, bottom: h4CorridorBottomLocal })
        : Math.max(1, table.clientWidth - 16);
      const localSafeWidth = (safeRight - safeLeft) / tableCoordinates.scaleX;
      const maxWidth = Math.max(1, Math.min(
        corridorWidth,
        availableAnnouncementWidth,
        publicH4WidthLimit(viewportWidth, corridorWidth, localSafeWidth),
        localSafeWidth,
      ));
      const harvestPool = stableHarvestAnchor
        ? display.closest<HTMLElement>(".play-table")?.querySelector<HTMLElement>(".harvest-choice-panel") ?? null
        : null;
      const harvestPoolBounds = harvestPool?.getBoundingClientRect();
      const stableHarvestPoolRect = harvestPoolBounds && harvestPoolBounds.width > 0 && harvestPoolBounds.height > 0
        ? toCardRect(harvestPoolBounds)
        : null;
      let centerCardRect = stableHarvestAnchor
        ? stableHarvestPoolRect
        : isLargeRevealAnchor ? toCardRect(actualRect) : null;
      if (centerCardRect) {
        const localCenter = clientCardRectToTableLocal(centerCardRect);
        if (localCenter) measuredCenterRef.current = { bandKey, rect: localCenter };
      }
      if (!centerCardRect && measuredCenterRef.current?.bandKey === bandKey) {
        centerCardRect = tableLocalCardRectToClient(measuredCenterRef.current.rect);
      }
      if (!centerCardRect && currentFallbackCardRect) centerCardRect = currentFallbackCardRect;
      if (!centerCardRect) {
        centerCardRect = {
          left: tableRect.left + tableRect.width / 2,
          top: tableRect.top + tableRect.height * 0.45,
          width: 0,
          height: 0,
        };
      }
      // Keep the previous LUST card frame as the announcement's positional
      // anchor, but stop treating that old frame as occupied once the final
      // result has no card left in REVEAL or MOVE. Every physical card is then
      // parked by its real seat and independently reserved as an obstacle.
      // Public REVEAL and authentic PARKED miniatures remain allowed beneath
      // H4. A centre frame explicitly marked to stay clear remains protected.
      // A fixed-upper result can outlive its explicitly identified reveal.
      // Once that actual anchor is gone, its cached rectangle is no longer a
      // live obstacle; still protect every current Seat, miniature and control.
      // Only the matching committed Hand-to-Hand reveal may cross H4 in
      // flight. Its stationary centre remains a protected card rectangle.
      const handReveal = protectFirstParkedMiniature && anchor
        ? anchor.closest<HTMLElement>(".public-hand-transfer") : null;
      const handAnimation = handReveal?.getAnimations().find((animation) =>
        "animationName" in animation && animation.animationName === "revealedCardToHand");
      const timing = handAnimation?.effect?.getComputedTiming();
      const progress = timing?.progress;
      const isHandRevealFlight = Boolean(handReveal && (handReveal.classList.contains("public-hand-transfer-preflight")
        || (typeof progress === "number" && (progress < 0.08 || progress > 0.92))));
      const centerCardStillOccupiesStage = !passiveStationaryReveal && keepCenterAnchorClear && !isHandRevealFlight
        && !(protectFirstParkedMiniature && Boolean(copyAnchorEventId) && !anchor && !currentFallbackCardRect);

      const gap = upperHistoryAnchor && window.matchMedia("(max-width: 700px)").matches
        ? 3 : PUBLIC_CARD_ANNOUNCEMENT_GAP;
      const obstacleClearance = (element: HTMLElement | null) => Boolean(upperHistoryAnchor) && window.matchMedia("(max-width: 700px)").matches
        && upperHistoryAnchor?.slots.some((slot) => slot.element === element) ? 0
        : privateDrawAware && element?.matches(".private-draw-row")
        ? 10
        : compactMobileLustFrame && element?.matches(".public-activity-chip") ? 6
          : element?.matches(".opponent-player-card, .player-square") ? 0 : 2;
      const overlapsObstacle = (rect: DOMRect, element: HTMLElement | null, obstacleRect: DOMRect) =>
        rectsOverlap(toCardRect(rect), obstacleRect, obstacleClearance(element));
      const privateDrawObstacle = privateDrawAware
        ? obstacles.find(({ element }) => element?.matches(".private-draw-row")) ?? null
        : null;
      const staysAbovePrivateDraw = (top: number, height: number) => !privateDrawObstacle
        || top + height + 10 <= privateDrawObstacle.rect.top;
      const previousPlacement = lastValidPlacementInClientSpace();
      const sameCopyAndGeometry = previousPlacement?.eventCopyKey === eventCopyKey
        && previousPlacement.copySignature === copySignature
        && previousPlacement.geometryIdentity === currentGeometryIdentity
        && previousPlacement.layoutEpoch === layoutEpoch
        && previousPlacement.viewerLayoutKey === viewerLayoutKey;
      if (sameCopyAndGeometry && previousPlacement
        && (fixedUpperTop === null || Math.abs(previousPlacement.top - fixedUpperTop) <= 1)) {
        const measuredHeight = measureAnnouncementCopy(
          copy,
          previousPlacement.message,
          previousPlacement.supporting,
          incomingDisplayedCopy.dismantleCardFace,
          incomingDisplayedCopy.segments,
        ).height;
        const previousRect = new DOMRect(previousPlacement.left, previousPlacement.top, previousPlacement.width, measuredHeight);
        const overlapsCurrentCard = (phase === "reveal" || stableCenterAnchor || keepCenterAnchorClear)
          && centerCardStillOccupiesStage && rectsOverlap(toCardRect(previousRect), centerCardRect, gap);
        const blockingObstacle = obstacles.find(({ element, rect }) => element !== anchor
          && overlapsObstacle(previousRect, element, rect));
        const safelyReusable = previousPlacement.left >= safeLeft
          && previousPlacement.left + previousPlacement.width <= safeRight
          && previousPlacement.top >= safeTop
          && previousPlacement.top + measuredHeight <= safeBottom
          && measuredHeight <= previousPlacement.height + 1
          && !overlapsCurrentCard && !blockingObstacle
          && staysAbovePrivateDraw(previousPlacement.top, measuredHeight);
        if (safelyReusable) {
          setPx("left", previousPlacement.left);
          setPx("top", previousPlacement.top);
          setPx("width", previousPlacement.width);
          commitDisplayedCopy({
            ...incomingDisplayedCopy,
            message: previousPlacement.message,
            supporting: previousPlacement.supporting,
            segments: matchingPublicH4Segments(previousPlacement.message, incomingDisplayedCopy.segments),
          });
          setData("data-public-card-announcement-compact", previousPlacement.compact ? "true" : undefined);
          setData("data-public-card-announcement-width", `${Math.round(previousPlacement.width)}`);
          setData("data-public-card-announcement-positioned", "true");
          setData("data-public-card-announcement-stability", "reused-same-event-geometry-obstacles");
          if (copy.style.visibility !== "visible") copy.style.visibility = "visible";
          setDelivery("VISIBLE", currentEventCopyKey);
          placementFailureRef.current = null;
          if (placementFailureTimer !== null) {
            window.clearTimeout(placementFailureTimer);
            placementFailureTimer = null;
          }
          reportH4Placement({
            geometryEpoch, obstacleIds: actualObstacleIds, decision: "reuse", reason: "same-copy-geometry-and-obstacles-remain-collision-free",
            compact: previousPlacement.compact,
            rect: { left: previousPlacement.left, top: previousPlacement.top, width: previousPlacement.width, height: measuredHeight },
            visible: true, text: previousPlacement.message,
          });
          return;
        }
      }
      const narrationCenterX = (safeLeft + safeRight) / 2;
      const targetCenterX = narrationCenterX;
      const centerOffsets = [0];
      const measuredCopyHeight = copy.getBoundingClientRect().height;
      const existingBandCenterY = existingBand?.centerY ?? stableCenterY;
      const existingBandTop = existingBandCenterY === null ? null : existingBandCenterY - measuredCopyHeight / 2;
      const existingBandRect = existingBand
        ? new DOMRect(existingBand.left, existingBandTop ?? existingBand.top, existingBand.width, measuredCopyHeight)
        : null;
      const existingBandOverlapsObstacle = existingBandRect && obstacles.some(({ element, rect }) =>
        element !== anchor && overlapsObstacle(existingBandRect, element, rect));
      const existingBandFitsCurrentStage = existingBand && existingBandTop !== null
        && !existingBandOverlapsObstacle
        && existingBandTop >= safeTop
        && existingBandTop + measuredCopyHeight <= safeBottom;
      const existingBandHasCurrentVerticalRoom = existingBandCenterY !== null
        && existingBandCenterY - measuredCopyHeight / 2 >= safeTop
        && existingBandCenterY + measuredCopyHeight / 2 <= safeBottom;
      const reusableBand = existingBandFitsCurrentStage && existingBand && existingBandTop !== null
        ? { ...existingBand, top: existingBandTop }
        : null;
      // Even when the previous box is temporarily blocked by a moving card,
      // search around its established centre first. Falling straight back to
      // the reveal-card side can move the shared H4 narration across the table.
      // A viewport/layout change can shrink the battlefield while leaving its
      // old centre technically inside the safe bounds. Do not treat that
      // clipped band as reusable: the next copy would be forced into a box
      // that no longer fits above the Local Player Dock.
      const placementBand = fixedUpperTop !== null
        ? {
          left: targetCenterX - maxWidth / 2,
          top: fixedUpperTop,
          width: maxWidth,
          centerX: targetCenterX,
          centerY: fixedUpperTop + measuredCopyHeight / 2,
          centerCardRect,
          verticalMode: "above" as const,
        }
        : reusableBand ?? (existingBand && existingBandHasCurrentVerticalRoom
        ? existingBand
        : {
          left: targetCenterX - maxWidth / 2,
          top: stableCenterY - measuredCopyHeight / 2,
          width: maxWidth,
          centerX: targetCenterX,
          centerY: stableCenterY,
          centerCardRect,
          verticalMode: preferredVerticalMode ?? "above",
        });
      const canonicalCenterX = targetCenterX;
      const widths = [maxWidth];
      // LUST participant names are identity, not expendable copy. Let their
      // measured text grow naturally; safe bounds and obstacle checks below
      // still reject any placement that would cover a Seat or the Dock.
      const maxTextLines = Number.POSITIVE_INFINITY;
      const announcementOptions = [publicAnnouncementMeasurementOption(incomingDisplayedCopy)];
      const setAnnouncementMeasureMode = (compact: boolean, width: number) => {
        setPx("width", width);
        setData("data-public-card-announcement-compact", compact ? "true" : undefined);
        setData("data-public-card-announcement-tight-copy", hasNegationNarration && width <= 224 ? "true" : undefined);
        setData("data-public-card-announcement-width", `${Math.round(width)}`);
      };
      let measuredTextLines = 0;
      const textLines = () => measuredTextLines;
      const measureOption = (option: (typeof announcementOptions)[number]) => {
        setData("data-public-card-copy-measured-fingerprint", publicAnnouncementTraceHash(option.message));
        const measured = measureAnnouncementCopy(
          copy,
          option.message,
          option.supporting,
          option.dismantleCardFace,
          option.segments,
        );
        measuredTextLines = measured.lines;
        return measured.height;
      };
      let selected: { left: number; top: number; width: number; height: number; lines: number; message: string; supporting: string; compact: boolean } | null = null;
      let verticalMode: "above" | "below" = fixedUpperTop !== null ? "above" : preferredVerticalMode ?? (placementBand && centerCardStillOccupiesStage
        ? placementBand.centerY >= centerCardRect.top + centerCardRect.height / 2 ? "below" : "above"
        : placementBand?.verticalMode ?? "above");
      // Keep the established H4 centre within its accepted 16px vertical
      // tolerance while allowing a small obstacle-clearing adjustment. A
      // narrow phone can otherwise have no legal fit between parked history
      // cards and the activity chip even though the band has safe room nearby.
      const topOffsets = fixedUpperTop !== null ? [0] : placementBand
        ? [0, -2, 2, -4, 4, -6, 6, -8, 8, -10, 10, -12, 12, -14, 14, -16, 16]
        : [0, -1, 1, -2, 2, -4, 4, -8, 8, -12, 12, -16, 16];
      const considerCandidate = (
        option: (typeof announcementOptions)[number],
        width: number,
        height: number,
        centerOffset: number,
        top: number,
        allowBandEscape = false,
      ) => {
        if (fixedUpperTop !== null && Math.abs(top - fixedUpperTop) > 0.5) return false;
        const centeredLeft = canonicalCenterX + centerOffset - width / 2;
        if (centeredLeft < safeLeft || centeredLeft + width > safeRight) return false;
        if (fixedUpperTop === null && placementBand && !allowBandEscape && Math.abs(top + height / 2 - placementBand.centerY) > 16) return false;
        if (top < safeTop || top + height > safeBottom || !staysAbovePrivateDraw(top, height)) return false;
        const clearsCenterCard = (!isLargeRevealAnchor && !stableCenterAnchor && !keepCenterAnchorClear) || !centerCardStillOccupiesStage
          || (allowBandEscape
            ? top >= centerCardRect.top + centerCardRect.height + gap - 0.5
              || top + height + gap <= centerCardRect.top + 0.5
            : verticalMode === "below"
              ? top >= centerCardRect.top + centerCardRect.height + gap - 0.5
              : top + height + gap <= centerCardRect.top + 0.5);
        if (!clearsCenterCard) return false;
        const rect = new DOMRect(centeredLeft, top, width, height);
        const lines = textLines();
        if (lines > maxTextLines || obstacles.some(({ element, rect: obstacleRect }) => element !== anchor
          && overlapsObstacle(rect, element, obstacleRect))) return false;
        selected = { left: centeredLeft, top, width, height: rect.height, lines, message: option.message, supporting: option.supporting, compact: option.compact };
        if (allowBandEscape && centerCardStillOccupiesStage) {
          verticalMode = top >= centerCardRect.top + centerCardRect.height + gap - 0.5 ? "below" : "above";
        }
        return true;
      };
      if (hasNegationNarration && placementBand) {
        // For stage narration, find the nearest safe vertical band first,
        // then use a narrower/mobile copy or a small horizontal adjustment.
        // Searching each width's full vertical range first caused the same
        // H4 caption to jump above a revealed card and below its parked mini.
        for (const offset of topOffsets) {
          for (const option of announcementOptions) {
            for (const width of widths) {
              setAnnouncementMeasureMode(option.compact, width);
              setPx("width", width);
              const height = measureOption(option);
              const top = fixedUpperTop ?? placementBand.centerY - height / 2 + offset;
              for (const centerOffset of centerOffsets) {
                if (considerCandidate(option, width, height, centerOffset, top)) break;
              }
              if (selected) break;
            }
            if (selected) break;
          }
          if (selected) break;
        }
      } else {
        for (const option of announcementOptions) {
          for (const width of widths) {
            setAnnouncementMeasureMode(option.compact, width);
            setPx("width", width);
            const height = measureOption(option);
            const baseTop = fixedUpperTop ?? (placementBand
              ? placementBand.centerY - height / 2
              : verticalMode === "below"
                ? centerCardRect.top + centerCardRect.height + gap
                : centerCardRect.top - height - gap);
            for (const centerOffset of centerOffsets) {
              for (const offset of topOffsets) {
                if (considerCandidate(option, width, height, centerOffset, baseTop + offset)) break;
              }
              if (selected) break;
            }
            if (selected) break;
          }
          if (selected) break;
        }
      }

      const previousCopy = lastValidPlacementInClientSpace();
      const previousCopyRect = previousCopy
        ? new DOMRect(previousCopy.left, previousCopy.top, previousCopy.width, previousCopy.height)
        : null;
      const priorBandOverlapsProtectedCenter = keepCenterAnchorClear && (
        Boolean(existingBandRect && rectsOverlap(existingBandRect, centerCardRect, gap))
        || Boolean(previousCopyRect && rectsOverlap(previousCopyRect, centerCardRect, gap))
      );
      const canReflowCurrentBand = (!lastValidPlacementRef.current
        || lastValidPlacementRef.current.viewerLayoutKey !== viewerLayoutKey
        || lastValidPlacementRef.current.layoutEpoch !== layoutEpoch);
      if (!selected && fixedUpperTop === null && (stableCenterAnchor || (hasNegationNarration && canReflowCurrentBand)
        || priorBandOverlapsProtectedCenter)) {
        // Keep the previous H4 position and preferred side when either fits.
        // A layout change or a protected centre-card collision can invalidate
        // that baseline; then search the current safe area around the frame.
        // Protected Seat, Dock, Hand and control rects still apply.
        for (const option of announcementOptions) {
          for (const width of widths) {
            setAnnouncementMeasureMode(option.compact, width);
            setPx("width", width);
            const height = measureOption(option);
            const preferredTop = placementBand
              ? placementBand.centerY - height / 2
              : verticalMode === "below"
                ? centerCardRect.top + centerCardRect.height + gap
                : centerCardRect.top - height - gap;
            const preferredCenterY = placementBand?.centerY ?? preferredTop + height / 2;
            const candidateTops = new Set<number>([
              preferredTop,
              safeTop,
              safeBottom - height,
              centerCardRect.top - height - gap,
              centerCardRect.top + centerCardRect.height + gap,
            ]);
            for (let top = safeTop; top + height <= safeBottom; top += 2) candidateTops.add(top);
            for (const { rect } of obstacles) {
              candidateTops.add(rect.top - height - gap);
              candidateTops.add(rect.bottom + gap);
            }
            const orderedTops = [...candidateTops]
              .filter((top) => Number.isFinite(top) && top >= safeTop && top + height <= safeBottom)
              .sort((first, second) => Math.abs(first + height / 2 - preferredCenterY)
                - Math.abs(second + height / 2 - preferredCenterY));
            for (const top of orderedTops) {
              for (const centerOffset of centerOffsets) {
                if (considerCandidate(option, width, height, centerOffset, top, true)) break;
              }
              if (selected) break;
            }
            if (selected) break;
          }
          if (selected) break;
        }
      }

      if (!selected && fixedUpperTop === null && !placementBand && centerCardStillOccupiesStage) {
        // A constrained short battlefield can place its one stable band just
        // below the reveal card. Skip every real or projected owner-card slot.
        const compactOption = announcementOptions.find((option) => option.compact) ?? announcementOptions[0];
        if (compactOption) {
          for (const width of widths) {
            setAnnouncementMeasureMode(compactOption.compact, width);
            setPx("width", width);
            const height = measureOption(compactOption);
            for (const centerOffset of centerOffsets) {
              const left = canonicalCenterX + centerOffset - width / 2;
              if (left < safeLeft || left + width > safeRight) continue;
              const belowCandidates = [
                centerCardRect.top + centerCardRect.height + gap,
                ...obstacles.map(({ rect }) => rect.bottom + gap),
              ].filter((top) => Number.isFinite(top) && top >= safeTop && staysAbovePrivateDraw(top, height))
                .sort((first, second) => first - second);
              for (const belowTop of belowCandidates) {
                if (belowTop + height > safeBottom) continue;
                const cardObstacle = new DOMRect(centerCardRect.left, centerCardRect.top, centerCardRect.width, centerCardRect.height);
                const candidateRect = new DOMRect(left, belowTop, width, height);
                if (rectsOverlap(candidateRect, cardObstacle, gap)) continue;
                const rect = new DOMRect(left, belowTop, width, height);
                const lines = textLines();
                const hasObstacleCollision = obstacles.some(({ element, rect: obstacleRect }) => element !== anchor
                  && overlapsObstacle(rect, element, obstacleRect));
                if (lines <= maxTextLines && !hasObstacleCollision) {
                  selected = { left, top: belowTop, width, height: rect.height, lines, message: compactOption.message, supporting: compactOption.supporting, compact: compactOption.compact };
                  verticalMode = "below";
                  break;
                }
              }
              if (selected) break;
            }
            if (selected) break;
          }
        }
      }

      if (!selected) {
        for (const option of announcementOptions) {
          for (const width of widths) {
            setAnnouncementMeasureMode(option.compact, width);
            setPx("width", width);
            const height = measureOption(option);
            const preferredTop = fixedUpperTop ?? (placementBand
              ? placementBand.centerY - height / 2
              : verticalMode === "below"
                ? centerCardRect.top + centerCardRect.height + gap
                : centerCardRect.top - height - gap);
            for (const centerOffset of centerOffsets) {
              const left = canonicalCenterX + centerOffset - width / 2;
              if (left < safeLeft || left + width > safeRight) continue;
              const candidateTops = new Set<number>(fixedUpperTop !== null ? [fixedUpperTop] : placementBand ? [preferredTop] : [
                safeTop,
                preferredTop,
                safeBottom - height,
                centerCardRect.top - height - gap,
                centerCardRect.top + centerCardRect.height + gap,
              ]);
              if (!placementBand && fixedUpperTop === null) {
                for (let top = safeTop; top + height <= safeBottom; top += 2) candidateTops.add(top);
                for (const { element, rect } of obstacles) {
                  const clearance = obstacleClearance(element);
                  candidateTops.add(rect.top - height - clearance);
                  candidateTops.add(rect.bottom + clearance);
                }
              }
              const orderedTops = [...candidateTops]
                .filter((top) => Number.isFinite(top) && top >= safeTop && top + height <= safeBottom && staysAbovePrivateDraw(top, height))
                .sort((first, second) => Math.abs(first - preferredTop) - Math.abs(second - preferredTop));
              for (const top of orderedTops) {
                if (fixedUpperTop === null && placementBand && Math.abs(top + height / 2 - placementBand.centerY) > 16) continue;
                const rect = new DOMRect(left, top, width, height);
                const lines = textLines();
                const centerCardOverlap = centerCardStillOccupiesStage
                  && rectsOverlap(toCardRect(rect), centerCardRect, gap);
                const hasObstacleCollision = obstacles.some(({ element, rect: obstacleRect }) =>
                  overlapsObstacle(rect, element, obstacleRect));
                if (lines <= maxTextLines && !centerCardOverlap && !hasObstacleCollision) {
                  selected = { left, top, width, height: rect.height, lines, message: option.message, supporting: option.supporting, compact: option.compact };
                  verticalMode = top + height + gap <= centerCardRect.top ? "above" : "below";
                  break;
                }
              }
              if (selected) break;
            }
            if (selected) break;
          }
          if (selected) break;
        }
      }

      if (!selected) {
        const previous = lastValidPlacementInClientSpace();
        if (previous?.geometryIdentity === currentGeometryIdentity) setPx("width", previous.width);
        const retained = retainLastValidPlacement(layoutEpoch);
        if (!retained && copy.style.visibility !== "hidden") copy.style.visibility = "hidden";
        setDelivery(retained ? "VISIBLE" : "PENDING_PLACEMENT", currentEventCopyKey);
        setData("data-public-card-announcement-fallback", "true");
        const blockedPreviousBand = previous && obstacles.find(({ element, rect }) => element !== anchor
          && overlapsObstacle(new DOMRect(previous.left, previous.top, previous.width, previous.height), element, rect));
        const blockerId = blockedPreviousBand?.element
          ? `${blockedPreviousBand.element.className?.toString() ?? "obstacle"}:${blockedPreviousBand.element.dataset.publicCardCopyAnchorEventId ?? blockedPreviousBand.element.dataset.playerAnchor ?? "present"}`
          : null;
        reportH4Placement({
          geometryEpoch, obstacleIds: actualObstacleIds, decision: retained ? "reuse" : "hide",
          reason: retained ? "new-candidate-unavailable; retained-prior-safe-band-until-next-layout-change"
            : blockerId ? `prior-band-blocked-by-${blockerId}; recover-on-obstacle-or-geometry-change`
              : "no-safe-collision-free-placement; recover-on-material-geometry-or-obstacle-change",
          compact: retained ? previous?.compact ?? null : null,
          rect: retained && previous ? { left: previous.left, top: previous.top, width: previous.width, height: previous.height } : null,
          visible: retained, text: incomingDisplayedCopy.message,
        });
        return;
      }
      if (stableHarvestAnchor) {
        const parkedMiniOverlaps = [...display.querySelectorAll<HTMLElement>("[data-public-card-harvest-history-parked='true']")]
          .filter((mini) => {
            const style = window.getComputedStyle(mini);
            const rect = mini.getBoundingClientRect();
            return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0
              && rectsOverlap(selected!, rect, 0);
          });
        setData("data-public-card-announcement-harvest-mini-overlap-count", parkedMiniOverlaps.length ? `${parkedMiniOverlaps.length}` : undefined);
      }
      placementFailureRef.current = null;
      if (placementFailureTimer !== null) {
        window.clearTimeout(placementFailureTimer);
        placementFailureTimer = null;
      }
      setData("data-public-card-announcement-fallback", undefined);
      setPx("left", selected.left);
      setPx("top", selected.top);
      setPx("width", selected.width);
      const selectedLocal = clientCardRectToTableLocal({
        left: selected.left, top: selected.top, width: selected.width, height: selected.height,
      });
      const centerCardLocal = clientCardRectToTableLocal(centerCardRect);
      if (selectedLocal && centerCardLocal) {
        const localCenterX = hasNegationNarration && placementBand
          ? publicStageCoordinateToTableLocal(placementBand.centerX, "x", tableCoordinates)
          : selectedLocal.left + selectedLocal.width / 2;
        const localCenterY = fixedUpperTop !== null ? selectedLocal.top + selectedLocal.height / 2
          : hasNegationNarration && placementBand
            ? publicStageCoordinateToTableLocal(placementBand.centerY, "y", tableCoordinates)
            : selectedLocal.top + selectedLocal.height / 2;
        if (localCenterX !== null && localCenterY !== null) {
          rememberPublicCardAnnouncementBand(bandKey, {
            left: selectedLocal.left,
            top: selectedLocal.top,
            width: selectedLocal.width,
            centerX: localCenterX,
            centerY: localCenterY,
            centerCardRect: centerCardLocal,
            verticalMode,
          });
        }
      }
      const nextDisplayedCopy: DisplayedPublicCardAnnouncement = {
        ...incomingDisplayedCopy,
        message: selected.message,
        supporting: selected.supporting,
        segments: matchingPublicH4Segments(selected.message, incomingDisplayedCopy.segments),
      };
      commitDisplayedCopy(nextDisplayedCopy);
      const previous = lastValidPlacementInClientSpace();
      const sameBand = previous?.geometryIdentity === currentGeometryIdentity
        && previous.layoutEpoch === layoutEpoch
        && Math.abs(previous.left - selected.left) <= 1
        && Math.abs(previous.top - selected.top) <= 1
        && Math.abs(previous.width - selected.width) <= 1;
      setData("data-public-card-announcement-compact", selected.compact ? "true" : undefined);
      setData("data-public-card-announcement-tight-copy", hasNegationNarration && selected.width <= 224 ? "true" : undefined);
      setData("data-public-card-announcement-width", `${Math.round(selected.width)}`);
      setData("data-public-card-announcement-lines", `${selected.lines}`);
      setData("data-public-card-announcement-positioned", "true");
      setData("data-public-card-announcement-placement", verticalMode === "above" ? "center-band-above" : "center-band-below");
      setData("data-public-card-announcement-stability", undefined);
      if (copy.style.visibility !== "visible") copy.style.visibility = "visible";
      setDelivery("VISIBLE", currentEventCopyKey);
      reportH4Placement({
        geometryEpoch, obstacleIds: actualObstacleIds,
        decision: sameBand ? "reuse" : "reflow",
        reason: fixedUpperTop !== null ? sameBand ? "fixed-upper-first-history-slot-band-reused" : "fixed-upper-first-history-slot-reservation"
          : sameBand ? "existing-safe-band-remains-valid-for-current-copy"
          : previous ? "material-geometry-or-obstacle-change-required-safe-reflow" : "initial-safe-placement",
        compact: selected.compact,
        rect: { left: selected.left, top: selected.top, width: selected.width, height: selected.height },
        visible: true, text: selected.message,
      });
      lastGeometryKeyRef.current = geometryKey;
      const selectedInTableLocal = clientCardRectToTableLocal({
        left: selected.left, top: selected.top, width: selected.width, height: selected.height,
      });
      if (!selectedInTableLocal) {
        if (copy.style.visibility !== "hidden") copy.style.visibility = "hidden";
        setDelivery("PENDING_PLACEMENT", currentEventCopyKey);
        return;
      }
      lastValidPlacementRef.current = {
        geometryIdentity: currentGeometryIdentity,
        layoutEpoch,
        viewerLayoutKey,
        eventCopyKey,
        copySignature,
        ...selectedInTableLocal,
        compact: selected.compact,
        message: selected.message,
        supporting: selected.supporting,
      };
      placementFailureRef.current = null;
    };
    const schedule = () => {
      if (placementGeneration !== placementGenerationRef.current) return;
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        place();
      });
    };
    schedulePlacementRef.current = schedule;
    // Resolve the new viewer geometry in the same layout commit, before paint.
    // The solver still hides the announcement if the new bounds are unsafe.
    if (geometryChanged && protectFirstParkedMiniature) place();
    const anchor = getAnchor();
    const sharedPrimarySelector = '.public-card-journey-card[data-public-card-primary-card="true"]';
    const tableGenerationAttributes = ["data-public-stage-layout-scope", "data-public-stage-layout-status", "data-public-stage-layout-phase",
      "data-public-stage-layout-failure", "data-public-stage-layout-identity"];
    const displayGenerationAttributes = ["data-public-card-layout-viewer-id", "data-public-card-layout-pending",
      "data-public-card-root-event-id", "data-public-card-interaction-id", "data-public-card-viewer-id"];
    const primaryGenerationAttributes = ["data-public-stage-layout-identity", "data-public-card-journey-phase"];
    const harvestStage = display.closest<HTMLElement>(".play-table")?.querySelector<HTMLElement>(".harvest-choice-stage");
    const observedPrimaryCards = new WeakSet<Element>();
    const observePrimaryCards = () => {
      if (!sharedTable || !anchorObserver) return;
      for (const primary of sharedTable.querySelectorAll<HTMLElement>(sharedPrimarySelector)) {
        if (observedPrimaryCards.has(primary)) continue;
        observedPrimaryCards.add(primary);
        anchorObserver.observe(primary, { attributes: true, attributeFilter: primaryGenerationAttributes });
      }
    };
    anchorObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver((records) => {
      observePrimaryCards();
      const sharedGenerationChanged = records.some((record) => {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        if (target === sharedTable) return record.type === "attributes" && tableGenerationAttributes.includes(record.attributeName ?? "");
        if (target === display) {
          if (record.type === "attributes") return displayGenerationAttributes.includes(record.attributeName ?? "");
          if (record.type === "childList") return [...record.addedNodes, ...record.removedNodes].some((node) =>
            node instanceof Element && (node.matches(sharedPrimarySelector) || Boolean(node.querySelector(sharedPrimarySelector))));
        }
        return Boolean(target?.matches(sharedPrimarySelector) && record.type === "attributes"
          && primaryGenerationAttributes.includes(record.attributeName ?? ""));
      });
      const anchorChanged = records.some((record) => {
        const target = record.target instanceof Node ? record.target : null;
        return Boolean(anchor && (target === anchor || target instanceof Element && anchor.contains(target)))
          || Boolean(harvestStage && target instanceof Element && (target === harvestStage || harvestStage.contains(target)));
      });
      if (sharedGenerationChanged || anchorChanged) schedule();
    });
    if (anchor) anchorObserver?.observe(anchor, { attributes: true, attributeFilter: ["style", "data-harvest-root-parked"] });
    if (sharedTable) {
      anchorObserver?.observe(sharedTable, { attributes: true, attributeFilter: tableGenerationAttributes });
      anchorObserver?.observe(display, { attributes: true, attributeFilter: displayGenerationAttributes, childList: true });
      observePrimaryCards();
    }
    const revealTransfer = anchor?.closest<HTMLElement>(".public-hand-transfer") ?? null;
    if (revealTransfer && phase === "reveal") {
      const followDeadline = performance.now() + 5_000;
      const followRevealAnchor = () => {
        if (placementGeneration !== placementGenerationRef.current) return;
        schedule();
        const animationRunning = revealTransfer.getAnimations().some((animation) => animation.playState === "running" || animation.playState === "pending");
        if (animationRunning && performance.now() < followDeadline) {
          revealAnchorFollowTimer = window.setTimeout(followRevealAnchor, 80);
        }
      };
      revealAnchorFollowTimer = window.setTimeout(followRevealAnchor, 0);
    }
    if (harvestStage) anchorObserver?.observe(harvestStage, { attributes: true, attributeFilter: ["style"], childList: stableHarvestAnchor, subtree: stableHarvestAnchor });
    const onResize = schedule;
    schedule();
    window.addEventListener("resize", onResize);
    resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onResize);
    const table = display.closest<HTMLElement>(".play-table");
    const playerBoard = document.querySelector<HTMLElement>(".player-board");
    if (table) resizeObserver?.observe(table);
    if (playerBoard) resizeObserver?.observe(playerBoard);
    for (const element of document.querySelectorAll<HTMLElement>(protectedSelectors)) resizeObserver?.observe(element);
    if (stableHarvestAnchor) {
      const harvestPool = table?.querySelector<HTMLElement>(".harvest-choice-panel");
      if (harvestPool) resizeObserver?.observe(harvestPool);
    }
    if ((privateDrawAware || protectFirstParkedMiniature) && typeof MutationObserver !== "undefined") {
      mutationObserver = new MutationObserver((records) => {
        const affectsPrivateDraw = privateDrawAware && records.some((record) => {
          const target = record.target instanceof Element ? record.target : record.target.parentElement;
          if (target?.closest(".public-skill-event-announcement")) return false;
          if (target?.closest(".private-draw-row")) return true;
          return [...record.addedNodes, ...record.removedNodes].some((node) => node instanceof Element
            && (node.matches(".private-draw-row") || Boolean(node.querySelector(".private-draw-row"))));
        });
        const affectsParkedCard = protectFirstParkedMiniature && records.some((record) => {
          const target = record.target instanceof Element ? record.target : record.target.parentElement;
          return Boolean(target?.closest(".public-card-journey-card")
            || [...record.addedNodes, ...record.removedNodes].some((node) => node instanceof Element
              && (node.matches(".public-card-journey-card") || Boolean(node.querySelector(".public-card-journey-card")))));
        });
        if (!affectsPrivateDraw && !affectsParkedCard) return;
        if (privateDrawAware) for (const element of document.querySelectorAll<HTMLElement>(".private-draw-row")) resizeObserver?.observe(element);
        if (protectFirstParkedMiniature) for (const element of document.querySelectorAll<HTMLElement>('.public-card-journey-card[data-public-card-journey-phase="queued"], .public-card-journey-card[data-public-card-journey-phase="reveal"], .public-card-journey-card[data-public-card-journey-phase="move"], .public-card-journey-card[data-public-card-journey-phase="parked"]')) resizeObserver?.observe(element);
        schedule();
      });
      // Observe only actual private-draw changes; rewriting this live region's
      // own text must not schedule another placement pass.
      mutationObserver.observe(display.closest<HTMLElement>(".game-shell") ?? document.body, {
        attributes: protectFirstParkedMiniature,
        attributeFilter: protectFirstParkedMiniature ? ["style", "data-public-card-journey-phase", "data-public-card-journey-target-left", "data-public-card-journey-target-top", "data-public-card-journey-target-width", "data-public-card-journey-target-height", "data-public-card-journey-author-reservation-left", "data-public-card-journey-author-reservation-top", "data-public-card-journey-author-reservation-width", "data-public-card-journey-author-reservation-height"] : undefined,
        childList: true,
        subtree: true,
      });
    }

    return () => {
      if (placementGeneration === placementGenerationRef.current) placementGenerationRef.current += 1;
      if (schedulePlacementRef.current === schedule) schedulePlacementRef.current = null;
      window.removeEventListener("resize", onResize);
      if (placementFailureTimer !== null) window.clearTimeout(placementFailureTimer);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      anchorObserver?.disconnect();
      if (revealAnchorFollowTimer !== null) window.clearTimeout(revealAnchorFollowTimer);
      window.cancelAnimationFrame(frame);
    };
  }, [anchorEventId, eventCopyKey, eventId, geometryKey, privateDrawAware, protectFirstParkedMiniature, reportH4Placement, sharedPublicStage, stableHarvestAnchor]);

  useLayoutEffect(() => {
    latestInputsRef.current = latestInputs;
  });

  useLayoutEffect(() => {
    const inputs = latestInputsRef.current;
    const lifecycle = transitionPublicAnnouncementCopyLifecycle(copyLifecycleRef.current, {
      eventCopyKey: inputs.eventCopyKey,
      stage: inputs.copyLifecycleStage,
    });
    copyLifecycleRef.current = lifecycle;
    const copy = copyRef.current;
    if (copy && copy.dataset.publicCardAnnouncementLifecycle !== lifecycle.stage) {
      copy.dataset.publicCardAnnouncementLifecycle = lifecycle.stage;
    }
    schedulePlacementRef.current?.();
  }, [placementInputKey]);

  return <div
    ref={copyRef}
    className={`public-card-display-copy public-card-display-journey-copy${negationWaiting ? " is-negation-waiting" : ""}${negationNarration ? " is-negation-narration" : ""}${heading ? " public-event-announcement-copy" : ""}`}
    role="status"
    aria-live="polite"
    aria-atomic="true"
    data-public-card-announcement="true"
    data-public-card-announcement-delivery="COMMITTED"
    data-public-h4-event-id={displayedCopy.eventId}
    data-public-h4-public-sequence={Number.isSafeInteger(h4PublicSequence) ? h4PublicSequence : publicSequenceForEvent?.(displayedCopy.eventId)}
    data-public-h4-owner={h4Owner}
    data-public-card-announcement-key={displayedCopy.eventId}
    data-public-card-announcement-copy-key={eventCopyKey}
    data-public-card-announcement-geometry-key={geometryKey}
    data-public-card-announcement-event-id={displayedCopy.eventId}
    data-public-card-stage-primary-event-id={stagePrimaryEventId ?? undefined}
    data-public-card-announcement-anchor-event-id={anchorEventId === null ? undefined : anchorEventId ?? eventId}
    data-public-negation-latest-event-id={displayedCopy.latestCommittedEventId}
    data-public-negation-checkpoint-id={displayedCopy.checkpointId}
    data-public-negation-phase={displayedCopy.phase}
    data-public-negation-effect-state={displayedCopy.rootEffectState}
    data-public-card-copy-source={displayedCopy.copySource}
    data-public-card-response-copy-status={displayedCopy.responseCopyStatus}
    data-public-card-copy-input-fingerprint={displayedCopy.inputMessageFingerprint}
    data-public-card-copy-narration-fingerprint={displayedCopy.narrationMessageFingerprint}
    data-public-card-copy-resolved-fingerprint={displayedCopy.resolvedMessageFingerprint}
    data-public-card-copy-rendered-fingerprint={publicAnnouncementTraceHash(displayedCopy.message)}
    data-public-card-copy-selected-event-id={isAttackDodgeUxTraceActive() ? displayedCopy.responseCopyEvidence?.selectedEventId ?? undefined : undefined}
    data-public-card-copy-response-event-id={isAttackDodgeUxTraceActive() ? displayedCopy.responseCopyEvidence?.responseEventId ?? undefined : undefined}
    data-public-card-copy-settlement-event-id={isAttackDodgeUxTraceActive() ? displayedCopy.responseCopyEvidence?.settlementEventId ?? undefined : undefined}
    data-public-card-copy-counter-read-event-id={isAttackDodgeUxTraceActive() ? displayedCopy.responseCopyEvidence?.counterReadEventId ?? undefined : undefined}
    data-public-card-copy-actor-matches={isAttackDodgeUxTraceActive() ? String(displayedCopy.responseCopyEvidence?.actorMatches ?? "") || undefined : undefined}
    data-public-card-copy-face-present={isAttackDodgeUxTraceActive() ? String(displayedCopy.responseCopyEvidence?.facePresent ?? "") || undefined : undefined}
    data-public-card-copy-face-kind-matches={isAttackDodgeUxTraceActive() ? String(displayedCopy.responseCopyEvidence?.faceKindMatches ?? "") || undefined : undefined}
    data-public-card-copy-face-valid={isAttackDodgeUxTraceActive() ? String(displayedCopy.responseCopyEvidence?.faceValid ?? "") || undefined : undefined}
    data-public-card-copy-formatter-branch={isAttackDodgeUxTraceActive() ? displayedCopy.responseCopyEvidence?.formatterBranch ?? undefined : undefined}
    data-public-card-copy-marker-matches={isAttackDodgeUxTraceActive() ? String(displayedCopy.responseCopyEvidence?.markerMatches ?? "") || undefined : undefined}
    data-public-card-copy-anchor-event-id={anchorEventId === null ? undefined : anchorEventId ?? eventId}
    data-public-card-phase-notice={phaseNotice}
    data-public-card-result={outcome}
    style={{ top: 0, left: 0, visibility: "hidden" }}
  >
    {heading && <span className="public-event-announcement-heading">{heading}</span>}
    <b aria-label={displayedCopy.accessibleLabel ?? displayedCopy.message}>
      {displayedCopy.dismantleCardFace && displayedCopy.dismantleCardFace.message === displayedCopy.message
        ? <PublicDismantleCardFaceH4 copy={displayedCopy.dismantleCardFace} />
        : <PublicH4Text message={displayedCopy.message} segments={displayedCopy.segments} />}
    </b>
    {displayedCopy.supporting && <span className="public-card-announcement-support public-negation-narration-support" aria-hidden="true">{displayedCopy.supporting}</span>}
  </div>;
}

"use client";

import { fixedPublicActivityBand, measuredPublicH4PaintRect, parkedCardSize, publicStationaryCardPlacement } from "./public-upper-anchor";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Card } from "../game/model";
import type { PublicH4Segment } from "../game/public-h4-copy";
import type { PresentationSnapshotPublicCardEffect, PresentationSnapshotRootAction } from "../game/presentation-snapshot";
import type { PublicInteractionNarration } from "../game/public-activity";
import type { PublicDiscardAnnouncement } from "./public-discard-transition";
import { publicCardEffectFrameLayout, type PublicCardEffectFrameTitleLayout } from "../game/public-card-effect-frame-layout";
import {
  positionLabeledCardAboveBand,
  publicStageCoordinateToTableLocal,
  publicStageEffectFrameRevealTargetMatches,
  publicStagePrimaryOriginFromVisualRect,
  publicStageRectToTableLocal,
  publicStageSceneMatchesCard,
  createPublicStageVisibleHoldPolicy,
  publicStageVisibleHoldPolicyMatches,
  type PublicStageVisibleHoldPolicy,
  type PublicStageVisibleHoldPolicyInput,
  type PublicStageStationarySurface,
} from "../game/public-stage-layout";
import { cardDefinition } from "../game/cards";
import { publicAnnouncementEventCopyKey as buildPublicAnnouncementEventCopyKey, publicAnnouncementGeometryKey } from "../game/public-announcement";
import { CardFace } from "./card-face";
import {
  committedPublicStageLayout,
  publicEffectFrameVisualFootprint,
  sharedPublicStageMatchesElement,
  publicStageCoordinateSpaceForTable,
  usePublicStageCoordinates,
  usePublicStageLayout,
  type SharedPublicStageLayout,
} from "./public-stage-layout-context";
import { publicCardEffectFrameViewBrand } from "./presentation/journeys/contracts";
import type {
  CardRect,
  CompactPublicPlayerNames,
  JourneyCard,
  PublicCardDisplayAction,
  PublicCardEffectFrameView,
  SeatHistoryCardParking,
  SeatHistoryCardParkingOptions,
} from "./presentation/journeys/contracts";
import {
  hasExactZoneTransitionClaim,
  MOVE_DURATION_MS,
  PUBLIC_CARD_RECT_MOTION_CLASS,
  publicCardRectMotionStyle,
  REVEAL_CARD,
  rectsOverlap,
} from "./presentation/journeys/journey-utils";
import { AttackDodgeCardJourney } from "./presentation/journeys/attack-dodge-card-journey";
import { SingleTargetCardJourney } from "./presentation/journeys/single-target-card-journey";
import { DuelCardJourney } from "./presentation/journeys/duel-card-journey";
import {
  PublicCardAnnouncement,
  PublicDismantleCardFaceH4,
  publicCardAnnouncement,
  publicCardAnnouncementCopy,
  publicCardAnnouncementCopyKey,
  publicCardAnnouncementLifecycleStage,
  publicCardAnnouncementPlacementKey,
  publicCardCommittedFactCopy,
  publicNegationNarrationOwnsCopy,
  publicSettlementCardFaceId,
} from "./presentation/announcement/public-card-announcement";

export type {
  PublicCardDisplayAction,
  PublicCardEffectFrameView,
  PublicNegationNarration,
  PublicCardAnnouncementIdentity,
} from "./presentation/journeys/contracts";

export { PublicH4Text } from "./components/game/public-h4-text";
export {
  PublicDismantleCardFaceH4,
  publicCardAnnouncement,
  publicCardAnnouncementCopy,
  publicCardCommittedFactCopy,
};

/** Routes a proven physical public root through the shared Journey when a more specific Journey was not selected. */
export function publicCardMotionForCommittedCard(
  action: Pick<PublicCardDisplayAction, "rootEventId" | "cardFace" | "motion">,
  roomCode: string,
  seenEventIds: ReadonlySet<string>,
  hasDedicatedZoneOwner = false,
): PublicCardDisplayAction["motion"] | null {
  if (action.motion) return action.motion;
  if (!action.cardFace || hasDedicatedZoneOwner) return null;
  return {
    type: "single-target",
    scopeKey: [roomCode, "public-physical-card", action.rootEventId].join(":"),
    freshEventIds: seenEventIds.has(action.rootEventId) ? [] : [action.rootEventId],
  };
}

/**
 * Keeps the renderer owner stable while a proven Steal/Dismantle root moves
 * through Negation, target choice, and settlement presentation wrappers.
 */
export function publicCardJourneyOwnershipIdentity(
  action: PublicCardDisplayAction,
  roomCode: string,
): string {
  const scope = action.motion?.scopeKey ?? action.interactionId ?? action.rootEventId;
  return [roomCode, "public-journey-root", scope, action.rootEventId, action.cardFace?.id ?? "", action.sourceId].join("\u001f");
}

/** Converts the already-validated public snapshot proof into immutable renderer input. */
export function createPublicCardEffectFrameView(
  effect: PresentationSnapshotPublicCardEffect,
  copy: {
    title: string;
    titleParts?: { skillName: string; effectLabel?: string };
    titlePresentation?: PublicCardEffectFrameTitleLayout["titlePresentation"];
    showMaterialCount?: boolean;
    preferredLaneTopOffset?: number;
    accessibleLabel: string;
    activationOwnerName: string;
    ownerNamesById: Readonly<Record<string, string>>;
  },
): PublicCardEffectFrameView | null {
  const classIsSupported = effect.effectClass === "COST" || effect.effectClass === "CONVERSION"
    || effect.effectClass === "EFFECT" || effect.effectClass === "JUDGEMENT";
  const cards = Array.isArray(effect.cards) ? effect.cards : [];
  const materials = Array.isArray(effect.materials) ? effect.materials : [];
  const hasRootIdentity = Boolean(effect.rootEventId) === Boolean(effect.rootResolutionId);
  const normalizedTitleParts = copy.titleParts && {
    skillName: copy.titleParts.skillName.trim(),
    ...(copy.titleParts.effectLabel?.trim() ? { effectLabel: copy.titleParts.effectLabel.trim() } : {}),
  };
  const titlePartsMatch = !normalizedTitleParts
    || `${normalizedTitleParts.skillName}${normalizedTitleParts.effectLabel ? ` · ${normalizedTitleParts.effectLabel}` : ""}` === copy.title.trim();
  if (effect.semantics !== "PROVEN" || !effect.eventId || !effect.activationOwnerId || !classIsSupported || !hasRootIdentity
    || !copy.title.trim() || copy.title.length > 40 || !copy.accessibleLabel.trim() || copy.accessibleLabel.length > 240
    || copy.titlePresentation !== undefined && copy.titlePresentation !== "compact-single-line"
    || copy.showMaterialCount !== undefined && typeof copy.showMaterialCount !== "boolean"
    || copy.preferredLaneTopOffset !== undefined && !Number.isFinite(copy.preferredLaneTopOffset)
    || normalizedTitleParts && !normalizedTitleParts.skillName || !titlePartsMatch
    || !copy.activationOwnerName.trim() || !cards.length || cards.length !== materials.length
    || new Set(cards.map((card) => card.id)).size !== cards.length
    || materials.some((material, index) => !material.cardId || material.cardId !== cards[index]?.id
      || material.ownerId !== null && !copy.ownerNamesById[material.ownerId]?.trim())
    || effect.activationEventId === effect.eventId) return null;
  const suitNames: Record<Card["suit"], string> = { "♥": "Hearts", "♦": "Diamonds", "♣": "Clubs", "♠": "Spades" };
  const materialsAccessibleLabel = cards.map((card, index) => {
    const material = materials[index];
    const ownerName = material.ownerId ? copy.ownerNamesById[material.ownerId] : null;
    return `${ownerName ? `${ownerName}'s ` : "Public-source "}${cardDefinition(card.kind).name}, ${card.rank} of ${suitNames[card.suit]}`;
  }).join("; ");
  return {
    [publicCardEffectFrameViewBrand]: true,
    eventId: effect.eventId,
    ...(effect.activationEventId ? { activationEventId: effect.activationEventId } : {}),
    ...(effect.rootEventId && effect.rootResolutionId ? {
      rootEventId: effect.rootEventId,
      rootResolutionId: effect.rootResolutionId,
    } : {}),
    effectId: effect.effectId,
    effectClass: effect.effectClass,
    activationOwnerId: effect.activationOwnerId,
    activationOwnerName: copy.activationOwnerName,
    title: copy.title.trim(),
    ...(normalizedTitleParts ? { titleParts: normalizedTitleParts } : {}),
    ...(copy.titlePresentation ? { titlePresentation: copy.titlePresentation } : {}),
    ...(copy.showMaterialCount !== undefined ? { showMaterialCount: copy.showMaterialCount } : {}),
    ...(copy.preferredLaneTopOffset !== undefined ? { preferredLaneTopOffset: copy.preferredLaneTopOffset } : {}),
    materials: cards.map((card, index) => ({
      card,
      ownerId: materials[index].ownerId,
      ...(materials[index].ownerId ? { ownerName: copy.ownerNamesById[materials[index].ownerId!] } : {}),
    })),
    accessibleLabel: `${copy.title.trim()} ${effect.effectClass.toLowerCase()} frame. Material cards: ${materialsAccessibleLabel}. ${copy.accessibleLabel.trim()}`,
  };
}

/** Renders the public title using the layout already validated for this Frame. */
export function PublicCardEffectFrameTitle({ frame, lustCostFrame = false }: {
  frame: PublicCardEffectFrameView;
  lustCostFrame?: boolean;
}) {
  return <strong className={`public-card-effect-frame-title${lustCostFrame ? " public-card-lust-cost-frame-title" : ""}${frame.titlePresentation === "compact-single-line" ? " is-compact-single-line" : ""}`}>
    {frame.titlePresentation === "compact-single-line"
      ? <span className="public-card-effect-frame-title-line">{frame.title}</span>
      : frame.titleParts ? <>
      <span className="public-card-effect-frame-title-line">
        {frame.titleParts.skillName}{frame.titleParts.effectLabel ? <span className="public-card-effect-frame-title-separator">{" · "}</span> : null}
      </span>
      {frame.titleParts.effectLabel
        ? <span className="public-card-effect-frame-title-line is-effect">{frame.titleParts.effectLabel}</span>
        : null}
    </> : <span className="public-card-effect-frame-title-line">{frame.title}</span>}
  </strong>;
}

export function PublicCardEffectFrameMaterialCount({ frame, materialCount }: {
  frame: PublicCardEffectFrameView;
  materialCount: number;
}) {
  return materialCount > 1 && frame.showMaterialCount !== false
    ? <small className="public-card-effect-frame-count">{materialCount} MATERIAL CARDS</small>
    : null;
}

/** A public, proof-backed event with no physical card face or card anchor. */
export type PublicSkillEventAnnouncement = {
  semantics: "PROVEN";
  kind: "SKILL_OUTCOME";
  eventId: string;
  publicSequence?: number;
  rootEventId: string;
  sourceId: string;
  proofEventId: string;
  phase: "ACTIVATION" | "DRAWN";
  heading: string;
  message: string;
  segments?: readonly PublicH4Segment[];
  exiting: boolean;
};

function PublicJourneyCard({
  card,
  parkingTargetKnown = true,
  preservePendingParking = false,
  visualPlacementUnavailable = false,
  authorReservation,
  className = "",
  size,
  primary = false,
  parkingSide,
  showOrdinal = false,
  ordinalContext,
  harvestHistory = false,
  passive = false,
  harvestRootParked = false,
  lustCostFrame,
  publicCardEffectFrame,
  sharedStageIdentity,
  visibleHoldPolicy,
  parkedEffectLabel,
  zoneTransition,
  onInspectCard,
}: {
  card: JourneyCard;
  parkingTargetKnown?: boolean;
  preservePendingParking?: boolean;
  visualPlacementUnavailable?: boolean;
  authorReservation?: CardRect | null;
  className?: string;
  size: string;
  primary?: boolean;
  parkingSide?: string;
  showOrdinal?: boolean;
  ordinalContext?: "negation-chain" | "duel";
  harvestHistory?: boolean;
  passive?: boolean;
  harvestRootParked?: boolean;
  lustCostFrame?: PublicCardDisplayAction["lustCostFrame"];
  publicCardEffectFrame?: PublicCardEffectFrameView;
  sharedStageIdentity?: { roomId: string; scopeId: string; interactionId?: string | null; viewerId: string };
  visibleHoldPolicy?: PublicStageVisibleHoldPolicy;
  parkedEffectLabel?: string;
  zoneTransition?: PublicCardDisplayAction["zoneTransition"];
  onInspectCard?: (card: Card, trigger: HTMLButtonElement) => void;
}) {
  const matchedZoneTransition = zoneTransition?.eventId === card.eventId
    && zoneTransition.physicalCardId === card.cardFace.id ? zoneTransition : undefined;
  const sharedPublicStage = usePublicStageLayout();
  const coordinateSpace = usePublicStageCoordinates();
  const sharesCurrentStageIdentity = Boolean(sharedPublicStage && primary && !visualPlacementUnavailable
    && sharedStageIdentity
    && publicStageSceneMatchesCard(sharedPublicStage.layout.scene, {
      ...sharedStageIdentity,
      eventId: card.eventId,
      cardId: card.cardFace.id,
      phase: card.phase.toUpperCase() as "REVEAL" | "MOVE" | "PARKED",
    }));
  const usesSharedRevealLayout = sharesCurrentStageIdentity && card.phase === "reveal";
  const pendingVisibleHoldLayout = Boolean(visibleHoldPolicy && primary && usesSharedRevealLayout
    && visibleHoldPolicy.identity.roomId === sharedStageIdentity?.roomId
    && visibleHoldPolicy.identity.rootEventId === sharedStageIdentity?.scopeId
    && visibleHoldPolicy.identity.interactionId === sharedStageIdentity?.interactionId
    && visibleHoldPolicy.identity.viewerId === sharedStageIdentity?.viewerId
    && visibleHoldPolicy.identity.phase === "REVEAL"
    && visibleHoldPolicy.identity.eventId === card.eventId
    && visibleHoldPolicy.identity.cardId === card.cardFace.id
    && visibleHoldPolicy.identity.h4EventId === card.eventId
    && !sharedPublicStage?.revealReady
    && publicStageEffectFrameRevealTargetMatches({
      layout: sharedPublicStage?.layout,
      roomId: visibleHoldPolicy.identity.roomId,
      rootEventId: visibleHoldPolicy.identity.rootEventId,
      interactionId: visibleHoldPolicy.identity.interactionId,
      eventId: card.eventId,
      cardId: card.cardFace.id,
      viewerId: visibleHoldPolicy.identity.viewerId,
      primaryEventId: sharedPublicStage?.primaryEventId ?? "",
      primaryCardId: sharedPublicStage?.primaryCardId ?? "",
      announcementEventId: sharedPublicStage?.announcementEventId ?? "",
      announcementAnchorEventId: sharedPublicStage?.announcementAnchorEventId ?? null,
    }));
  const journeyLeft = usesSharedRevealLayout && sharedPublicStage
    ? sharedPublicStage.layout.card.left - sharedPublicStage.primaryOffset.left
    : card.rect.left;
  const journeyTop = usesSharedRevealLayout && sharedPublicStage
    ? sharedPublicStage.layout.card.top - sharedPublicStage.primaryOffset.top
    : card.rect.top;
  const ordinarySingleFaceReveal = primary && card.phase === "reveal" && size === "reveal"
    && !publicCardEffectFrame && !lustCostFrame && !harvestHistory && !passive
    && (card.cardFaces?.length ?? 1) === 1
    && card.rect.width === REVEAL_CARD.width && card.rect.height === REVEAL_CARD.height;
  const tableLocalCardRect = coordinateSpace ? publicStageRectToTableLocal({
    left: journeyLeft,
    top: journeyTop,
    right: journeyLeft + card.rect.width,
    bottom: journeyTop + card.rect.height,
  }, coordinateSpace) : null;
  const usesTableLocalPosition = card.phase === "reveal";
  const authoredLocalCardRect = ordinarySingleFaceReveal && coordinateSpace ? (() => {
    const left = publicStageCoordinateToTableLocal(journeyLeft, "x", coordinateSpace);
    const top = publicStageCoordinateToTableLocal(journeyTop, "y", coordinateSpace);
    return left === null || top === null ? null : {
      left, top, right: left + REVEAL_CARD.width, bottom: top + REVEAL_CARD.height,
    };
  })() : null;
  const localCardRect = usesTableLocalPosition
    ? ordinarySingleFaceReveal ? authoredLocalCardRect : tableLocalCardRect
    : null;
  const placementUnavailable = visualPlacementUnavailable
    || !parkingTargetKnown && card.phase === "parked" && !preservePendingParking;
  const sharedRevealReadinessPending = Boolean(primary && card.phase === "reveal" && sharedStageIdentity
    && (!sharesCurrentStageIdentity || !sharedPublicStage?.revealReady));
  const positionUnavailable = placementUnavailable || (sharedRevealReadinessPending && !pendingVisibleHoldLayout)
    || usesTableLocalPosition && !localCardRect;
  const inspectable = !positionUnavailable && !passive && card.phase === "parked" && Boolean(onInspectCard);
  const publicFrameAccessible = !positionUnavailable && Boolean(publicCardEffectFrame && card.phase !== "move");
  const frameMaterials = publicCardEffectFrame?.materials ?? [];
  const frameLayout = publicCardEffectFrame && typeof window !== "undefined"
    ? publicCardEffectFrameLayout(frameMaterials.length, window.innerWidth, window.innerHeight, publicCardEffectFrame)
    : null;
  // publicCardEffectFrameLayout returns CSS dimensions, already in the same
  // local coordinate space as the positioned CardFace. Only measured DOMRects
  // are converted through the table scale; dividing these values again would
  // shrink the authored Frame geometry under a transformed ancestor.
  const renderedFrameLayout = frameLayout;
  const physicalCards = card.cardFaces ?? [card.cardFace];
  const definition = cardDefinition(card.cardFace.kind);
  const groupDescription = physicalCards.map((face) => {
    const cardDefinitionForFace = cardDefinition(face.kind);
    return `${cardDefinitionForFace.name} ${face.rank}${face.suit}`;
  }).join(", ");
  const publicOrdinalLabel = card.globalOrdinal === undefined ? ""
    : ordinalContext === "negation-chain" ? `, Negation chain step ${card.globalOrdinal}`
      : ordinalContext === "duel" ? `, Duel event ${card.globalOrdinal}`
        : `, public card chain step ${card.globalOrdinal}`;
  const accessibleName = inspectable
    ? publicCardEffectFrame
      ? `View public ${publicCardEffectFrame.accessibleLabel}. Parked cards: ${groupDescription}.`
      : `View public ${card.actorName}'s ${physicalCards.length > 1 ? `${physicalCards.length}-card group` : definition.name} card details, ${groupDescription}${publicOrdinalLabel}`
    : publicFrameAccessible ? publicCardEffectFrame?.accessibleLabel : undefined;
  return <button
    type="button"
    role={publicFrameAccessible && !inspectable ? "group" : undefined}
    className={`public-card-journey-card ${PUBLIC_CARD_RECT_MOTION_CLASS} ${card.phase === "reveal" ? "is-revealing" : ""} ${card.phase === "move" ? "is-moving" : ""} ${card.phase === "parked" ? "is-parked" : ""} ${card.layoutPending ? "is-layout-pending" : ""} ${harvestHistory && card.phase === "parked" ? "is-harvest-history-parked" : ""} ${passive ? "is-harvest-history-passive" : ""} ${className} ${lustCostFrame ? "is-lust-cost" : ""} ${publicCardEffectFrame ? "is-public-effect-frame" : ""} ${inspectable ? "is-inspectable" : ""}`}
    disabled={!inspectable && !publicFrameAccessible}
    tabIndex={inspectable ? 0 : -1}
    aria-hidden={positionUnavailable ? true : inspectable || publicFrameAccessible ? undefined : true}
    aria-label={accessibleName}
    onClick={inspectable ? (event) => {
      const requestedCardId = (event.target as HTMLElement).closest<HTMLElement>("[data-public-card-effect-frame-card-id]")?.dataset.publicCardEffectFrameCardId;
      const inspectedCard = physicalCards.find((face) => face.id === requestedCardId) ?? card.cardFace;
      onInspectCard?.(inspectedCard, event.currentTarget);
    } : undefined}
    data-public-card-journey-event-id={card.eventId}
    data-public-card-journey-actor-id={card.actorId}
    data-public-card-journey-card-id={card.cardFace.id}
    data-public-card-room-id={primary ? sharedStageIdentity?.roomId : undefined}
    data-public-zone-transition-event-id={matchedZoneTransition?.eventId}
    data-public-zone-transition-card-id={matchedZoneTransition?.physicalCardId}
    data-public-zone-transition-destination={matchedZoneTransition ? "EQUIPMENT" : undefined}
    data-public-zone-transition-owner-id={matchedZoneTransition?.ownerId}
    data-public-zone-transition-slot={matchedZoneTransition?.slot}
    data-public-card-journey-card-ids={(card.cardFaces ?? [card.cardFace]).map((face) => face.id).join(",")}
    data-public-card-journey-role={card.role}
    data-public-card-journey-preserve-authentic-position={preservePendingParking ? "true" : undefined}
    data-public-card-journey-author-reservation={authorReservation ? "true" : undefined}
    data-public-card-journey-author-reservation-left={authorReservation?.left}
    data-public-card-journey-author-reservation-top={authorReservation?.top}
    data-public-card-journey-author-reservation-width={authorReservation?.width}
    data-public-card-journey-author-reservation-height={authorReservation?.height}
    data-public-card-harvest-history-parked={harvestHistory && card.phase === "parked" ? "true" : undefined}
    data-public-card-compact-response={(harvestHistory || card.role === "response") && card.rect.width < parkedCardSize().width ? "true" : undefined}
    data-harvest-root-parked={harvestRootParked ? "true" : undefined}
    data-public-card-journey-phase={card.phase}
    data-public-card-journey-size={size}
    data-public-card-journey-layout-pending={card.layoutPending ? "true" : "false"}
    data-public-card-reveal-readiness={primary && card.phase === "reveal" && sharedStageIdentity
      ? sharesCurrentStageIdentity && sharedPublicStage?.revealReady ? "ready" : "pending" : undefined}
    data-public-card-journey-layout-reason={card.layoutChangeReason}
    data-public-card-journey-effect-parking-placement={card.parkedPublicEffect?.placement}
    data-public-card-journey-effect-parking-owner-id={card.parkedPublicEffect?.ownerId}
    data-public-card-journey-reveal-started-at={card.revealStartedAtIso ?? undefined}
    data-public-card-journey-target-left={parkingTargetKnown ? card.target.left : undefined}
    data-public-card-journey-target-top={parkingTargetKnown ? card.target.top : undefined}
    data-public-card-journey-target-width={parkingTargetKnown ? card.target.width : undefined}
    data-public-card-journey-target-height={parkingTargetKnown ? card.target.height : undefined}
    data-public-card-primary-card={primary ? "true" : undefined}
    data-public-stage-layout-identity={sharesCurrentStageIdentity ? sharedPublicStage?.layout.identity : undefined}
    data-public-card-journey-parking-side={parkingSide}
    data-public-card-journey-ordinal={card.globalOrdinal}
    data-public-card-inspectable={inspectable ? "true" : "false"}
    data-public-card-copy-anchor-event-id={card.eventId}
    style={{
      ...publicCardRectMotionStyle({
        left: localCardRect?.left ?? journeyLeft,
        top: localCardRect?.top ?? journeyTop,
        width: localCardRect ? localCardRect.right - localCardRect.left : card.rect.width,
        height: localCardRect ? localCardRect.bottom - localCardRect.top : card.rect.height,
      }, card.moveRemainingMs ?? MOVE_DURATION_MS),
      ...(positionUnavailable ? { visibility: "hidden", pointerEvents: "none" } : {}),
    } as CSSProperties}
  >
    {publicCardEffectFrame && renderedFrameLayout && card.phase !== "parked" && <span
      className={`public-card-effect-frame-panel public-card-lust-cost-frame-panel${card.phase === "move" ? " is-moving" : ""}`}
      aria-hidden="true"
      data-public-card-frame-kind={publicCardEffectFrame.effectId === "diao_chan_lust" ? "DIAO_CHAN_LUST_COST" : publicCardEffectFrame.effectClass}
      data-public-card-frame-class={publicCardEffectFrame.effectClass}
      data-public-card-frame-effect-id={publicCardEffectFrame.effectId}
      data-public-card-frame-activation-owner-id={publicCardEffectFrame.activationOwnerId}
      data-public-card-frame-material-owner-ids={frameMaterials.map((material) => material.ownerId ?? "deck").join(",")}
      data-public-card-frame-material-card-ids={frameMaterials.map((material) => material.card.id).join(",")}
      data-public-card-frame-material-count={frameMaterials.length}
      data-public-card-frame-event-id={publicCardEffectFrame.activationEventId ?? publicCardEffectFrame.eventId}
      data-public-card-frame-card-event-id={card.eventId}
      data-public-card-frame-preferred-lane-top-offset={publicCardEffectFrame.preferredLaneTopOffset ?? 0}
      data-public-card-frame-root-event-id={publicCardEffectFrame.rootEventId}
      data-public-card-frame-root-resolution-id={publicCardEffectFrame.rootResolutionId}
      style={{
        left: -renderedFrameLayout.cardOffsetLeft,
        top: -renderedFrameLayout.cardOffsetTop,
        width: renderedFrameLayout.frameWidth,
        height: renderedFrameLayout.frameHeight,
        transform: `scale(${(localCardRect ? localCardRect.right - localCardRect.left : card.rect.width) / REVEAL_CARD.width})`,
        transformOrigin: `${renderedFrameLayout.cardOffsetLeft}px ${renderedFrameLayout.cardOffsetTop}px`,
        opacity: card.phase === "move" ? 0 : 1,
      }}
    >
      <PublicCardEffectFrameTitle frame={publicCardEffectFrame} lustCostFrame={Boolean(lustCostFrame)} />
      <PublicCardEffectFrameMaterialCount frame={publicCardEffectFrame} materialCount={frameMaterials.length} />
      <span
        className="public-card-effect-frame-materials"
        data-public-card-frame-grid-columns={renderedFrameLayout.columns}
        style={{
          left: renderedFrameLayout.cardOffsetLeft,
          top: renderedFrameLayout.cardOffsetTop,
          width: renderedFrameLayout.gridWidth,
          height: renderedFrameLayout.gridHeight,
          gridTemplateColumns: `repeat(${renderedFrameLayout.columns}, minmax(0, 1fr))`,
          gridAutoRows: renderedFrameLayout.cardHeight,
          columnGap: renderedFrameLayout.gap,
          rowGap: renderedFrameLayout.gap,
        }}
      >
        {frameMaterials.map(({ card: face, ownerId }, index) => <span
          className="public-card-effect-frame-material"
          key={face.id}
          data-public-card-effect-frame-material-owner-id={ownerId ?? "deck"}
          data-public-card-effect-frame-material-index={index}
        ><CardFace card={face} publicEffectFrameCardId={face.id} /></span>)}
      </span>
    </span>}
    {card.cardFaces && card.cardFaces.length > 1
      ? <span className="public-card-duel-physical-group">
        {card.cardFaces.map((face, index) => <span
          className="public-card-duel-physical-face"
          key={face.id}
          data-public-card-effect-frame-card-id={face.id}
          style={{ left: `calc(50% + ${(index - (card.cardFaces!.length - 1) / 2) * 6}px)`, zIndex: index + 1 }}
        ><CardFace card={face} density={size === "thumbnail" ? "miniature" : "full"} /></span>)}
      </span>
      : <CardFace card={card.cardFace} publicEffectFrameCardId={publicCardEffectFrame ? card.cardFace.id : undefined}
        density={size === "thumbnail" ? "miniature" : "full"} />}
    {(publicCardEffectFrame?.title ?? parkedEffectLabel) && card.phase === "parked" && <small className="public-card-lust-cost-parked">{publicCardEffectFrame?.title ?? parkedEffectLabel}</small>}
    {card.semanticLabel && <small className="public-card-journey-semantic">{card.semanticLabel}</small>}
    {showOrdinal && card.globalOrdinal !== undefined && <small className="public-card-journey-ordinal" aria-hidden="true">#{card.globalOrdinal}</small>}
  </button>;
}

export function shouldDirectParkPublicJourney(
  action: PublicCardDisplayAction,
  role: JourneyCard["role"],
  hasProvenParkingTarget: boolean,
  phoneViewport: boolean,
): boolean {
  return phoneViewport
    && hasProvenParkingTarget
    && (role === "root" || role === "response")
    && action.motion?.type !== "zone-transition"
    && action.cardFace?.kind !== "BumperHarvest"
    && !action.publicCardEffectFrame
    && !action.lustCostFrame
    && action.motion?.type !== "lust-cost";
}

function directParkPublicJourneyOnPhone(
  action: PublicCardDisplayAction,
  role: JourneyCard["role"],
  hasProvenParkingTarget: boolean,
): boolean {
  return shouldDirectParkPublicJourney(action, role, hasProvenParkingTarget,
    typeof window !== "undefined" && window.matchMedia("(max-width: 520px)").matches);
}

function boundCardRect(left: number, top: number, width: number, height: number): CardRect {
  const maxLeft = Math.max(8, window.innerWidth - width - 8);
  const maxTop = Math.max(8, window.innerHeight - height - 8);
  return {
    left: Math.min(maxLeft, Math.max(8, left)),
    top: Math.min(maxTop, Math.max(8, top)),
    width,
    height,
  };
}

type BattlefieldCenterCardSafety = {
  stationarySurface?: PublicStageStationarySurface;
  preferredEffectFrameTopOffset?: number;
};

function committedEquipmentSlotTarget(action: PublicCardDisplayAction, event: JourneyCard): CardRect | null {
  const claim = action.zoneTransition;
  if (!claim || claim.eventId !== event.eventId || claim.physicalCardId !== event.cardFace.id
    || event.actorId !== action.sourceId) return null;
  const slot = [...document.querySelectorAll<HTMLElement>("[data-player-equipment-slot-owner][data-slot]")]
    .find((candidate) => candidate.dataset.playerEquipmentSlotOwner === claim.ownerId
      && candidate.dataset.slot === claim.slot);
  if (!slot || ![...slot.querySelectorAll<HTMLElement>("[data-equipment-id]")]
    .some((face) => face.dataset.equipmentId === claim.physicalCardId)) return null;
  const rect = slot.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function battlefieldCenterCard(
  size: { width: number; height: number } = REVEAL_CARD,
  safety: BattlefieldCenterCardSafety = {},
): CardRect | null {
  const table = document.querySelector<HTMLElement>(".play-table");
  const coordinates = table ? publicStageCoordinateSpaceForTable(table) : null;
  if (!table || !coordinates) return null;
  const placement = publicStationaryCardPlacement(table, size, coordinates,
    safety.stationarySurface === "effect-frame" ? safety.preferredEffectFrameTopOffset ?? 0 : 0);
  if (!placement) return null;
  const { clientRect } = placement;
  return { left: clientRect.left, top: clientRect.top, width: size.width, height: size.height };
}

/** Full-size public reveal placement at the canonical nominal table-local centre. */
export function stationaryBattlefieldCardRect(size: { width: number; height: number }) {
  return battlefieldCenterCard(size);
}

function battlefieldPublicEffectFrameCard(): CardRect | null;
function battlefieldPublicEffectFrameCard(frame: PublicCardEffectFrameView): CardRect | null;
function battlefieldPublicEffectFrameCard(frame?: PublicCardEffectFrameView): CardRect | null {
  const table = document.querySelector<HTMLElement>(".play-table");
  const frameLayout = publicCardEffectFrameLayout(frame?.materials.length ?? 1, window.innerWidth, window.innerHeight, frame);
  const expectedCardIds = frame?.materials.map(({ card }) => card.id).join(",") ?? "";
  const expectedOwnerIds = frame?.materials.map(({ ownerId }) => ownerId ?? "deck").join(",") ?? "";
  const renderedFrame = frame && table
    ? [...table.querySelectorAll<HTMLElement>(".public-card-effect-frame-panel")].find((element) =>
      element.closest<HTMLElement>(".public-card-journey-card")?.dataset.publicCardJourneyEventId === frame.eventId
      && element.closest<HTMLElement>(".public-card-journey-card")?.dataset.publicCardJourneyCardIds === expectedCardIds
      && element.dataset.publicCardFrameEffectId === frame.effectId
      && element.dataset.publicCardFrameEventId === (frame.activationEventId ?? frame.eventId)
      && element.dataset.publicCardFrameCardEventId === frame.eventId
      && (element.dataset.publicCardFrameRootEventId ?? "") === (frame.rootEventId ?? "")
      && (element.dataset.publicCardFrameRootResolutionId ?? "") === (frame.rootResolutionId ?? "")
      && element.dataset.publicCardFrameMaterialCardIds === expectedCardIds
      && element.dataset.publicCardFrameMaterialOwnerIds === expectedOwnerIds)
    : undefined;
  const primary = renderedFrame?.closest<HTMLElement>(".public-card-journey-card");
  const renderedFootprint = primary && renderedFrame
    ? publicEffectFrameVisualFootprint(primary)
    : null;
  // Once the committed frame exists, an incomplete DOM footprint is not a
  // license to position from only its panel or first material. Wait for the
  // validated complete title + all physical material faces instead.
  if (renderedFrame && !renderedFootprint) return null;
  const renderedFrameRect = renderedFrame?.getBoundingClientRect();
  const renderedCard = frame && renderedFrame
    ? [...renderedFrame.querySelectorAll<HTMLElement>("[data-public-card-effect-frame-card-id]")]
      .find((element) => element.dataset.publicCardEffectFrameCardId === frame.materials[0]?.card.id)
    : undefined;
  const renderedCardRect = renderedCard?.getBoundingClientRect();
  const measuredRects = [renderedFrameRect, renderedCardRect]
    .filter((rect): rect is DOMRect => Boolean(rect && rect.width > 0 && rect.height > 0));
  const measuredFrame = renderedFootprint?.rect ?? (measuredRects.length > 0 ? {
    left: Math.min(...measuredRects.map((rect) => rect.left)),
    top: Math.min(...measuredRects.map((rect) => rect.top)),
    right: Math.max(...measuredRects.map((rect) => rect.right)),
    bottom: Math.max(...measuredRects.map((rect) => rect.bottom)),
  } : null);
  const frameWidth = measuredFrame ? measuredFrame.right - measuredFrame.left : frameLayout.frameWidth;
  const frameHeight = measuredFrame ? measuredFrame.bottom - measuredFrame.top : frameLayout.frameHeight;
  const cardOffsetLeft = measuredFrame && renderedCardRect
    ? renderedCardRect.left - measuredFrame.left : frameLayout.cardOffsetLeft;
  const cardOffsetTop = measuredFrame && renderedCardRect
    ? renderedCardRect.top - measuredFrame.top : frameLayout.cardOffsetTop;
  const canonicalFrame = battlefieldCenterCard({ width: frameWidth, height: frameHeight }, {
    stationarySurface: "effect-frame",
    preferredEffectFrameTopOffset: frame?.preferredLaneTopOffset ?? 0,
  });
  if (!canonicalFrame) return null;
  return {
    left: canonicalFrame.left + cardOffsetLeft,
    top: canonicalFrame.top + cardOffsetTop,
    width: REVEAL_CARD.width,
    height: REVEAL_CARD.height,
  };
}

function effectFramePrimaryRectFromSharedLayout(
  shared: SharedPublicStageLayout | null,
  input: { roomId: string; rootEventId: string; interactionId?: string | null; eventId: string; cardId: string; viewerId: string },
): CardRect | null {
  if (!shared || !publicStageEffectFrameRevealTargetMatches({
    layout: shared.layout,
    roomId: input.roomId,
    rootEventId: input.rootEventId,
    interactionId: input.interactionId,
    eventId: input.eventId,
    cardId: input.cardId,
    viewerId: input.viewerId,
    primaryEventId: shared.primaryEventId,
    primaryCardId: shared.primaryCardId,
    announcementEventId: shared.announcementEventId,
    announcementAnchorEventId: shared.announcementAnchorEventId,
  })) return null;
  const primaryOrigin = publicStagePrimaryOriginFromVisualRect(shared.layout.card, shared.primaryOffset);
  if (!primaryOrigin) return null;
  return {
    left: primaryOrigin.left,
    top: primaryOrigin.top,
    width: REVEAL_CARD.width,
    height: REVEAL_CARD.height,
  };
}

function publicStageRejectedEffectFrame(frame: PublicCardEffectFrameView, input: {
  roomId: string;
  rootEventId: string;
  interactionId?: string | null;
  viewerId: string;
}): boolean {
  const table = document.querySelector<HTMLElement>(".play-table");
  if (!table || table.dataset.publicStageLayoutStatus !== "unavailable"
    || table.dataset.publicStageLayoutPhase !== "reveal") return false;
  try {
    const failure = JSON.parse(table.dataset.publicStageLayoutFailure ?? "null") as {
      roomId?: string; rootEventId?: string; scopeId?: string; interactionId?: string | null;
      eventId?: string; cardId?: string; viewerId?: string; phase?: string;
    } | null;
    return Boolean(failure
      && failure.roomId === input.roomId
      && (failure.rootEventId ?? failure.scopeId) === input.rootEventId
      && (failure.interactionId ?? null) === (input.interactionId ?? null)
      && failure.eventId === frame.eventId
      && failure.cardId === frame.materials[0]?.card.id
      && failure.viewerId === input.viewerId
      && failure.phase === "REVEAL");
  } catch {
    return false;
  }
}

function isKirinBowPublicEffectFrame(frame?: PublicCardEffectFrameView): frame is PublicCardEffectFrameView {
  return frame?.effectId === "kirin_bow_damage_about_to_apply";
}

function battlefieldLustCostCard(): CardRect | null {
  return battlefieldPublicEffectFrameCard();
}

function battlefieldPublicEffectFrame(card: CardRect, frame?: PublicCardEffectFrameView): CardRect {
  const layout = publicCardEffectFrameLayout(frame?.materials.length ?? 1, window.innerWidth, window.innerHeight, frame);
  return {
    left: card.left - layout.cardOffsetLeft,
    top: card.top - layout.cardOffsetTop,
    width: layout.frameWidth,
    height: layout.frameHeight,
  };
}

function battlefieldLustDuelAnnouncementAnchor(card: CardRect): CardRect {
  return battlefieldPublicEffectFrame(card);
}

function paintEnabledThroughAncestors(node: HTMLElement): boolean {
  for (let current: HTMLElement | null = node; current; current = current.parentElement) {
    const style = window.getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse"
      || Number(style.opacity) <= 0 || style.contentVisibility === "hidden") return false;
  }
  return node.isConnected && node.getClientRects().length > 0;
}

function connectedPublicH4EventCandidates(root: ParentNode, eventId: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("[data-public-h4-event-id], [data-public-card-announcement='true']")]
    .filter((candidate) => candidate.isConnected
      && (candidate.dataset.publicH4EventId === eventId || candidate.dataset.publicCardAnnouncementEventId === eventId));
}

function hasPaintedLargePublicEffectFrame(
  eventId: string,
  frame: PublicCardEffectFrameView,
  identity: { roomId: string; rootEventId: string; interactionId?: string | null; viewerId: string;
    allowPendingSameEventLayout?: boolean; requireVisibleH4?: { eventId: string; owner: string } },
  element: HTMLElement,
  onFailure?: (reason: string) => void,
  allowPendingSameEventLayout = false,
): boolean {
  const fail = (reason: string) => {
    onFailure?.(reason);
    return false;
  };
  const table = element.closest<HTMLElement>(".play-table");
  if (!table) return fail("missing-play-table");
  const shared = committedPublicStageLayout(table);
  if (!shared) return fail("missing-shared-layout");
  if (!sharedPublicStageMatchesElement(table, shared)) return fail("effect-frame-current-generation-mismatch");
  if (!shared.revealReady && !allowPendingSameEventLayout) return fail("shared-reveal-not-ready");
  const expectedCardIds = frame.materials.map(({ card }) => card.id).join(",");
  const expectedOwnerIds = frame.materials.map(({ ownerId }) => ownerId ?? "deck").join(",");
  const panels = [...element.querySelectorAll<HTMLElement>(".public-card-effect-frame-panel")];
  const panel = panels.length === 1 ? panels[0] : null;
  const primaryStyle = window.getComputedStyle(element);
  const footprint = panel ? publicEffectFrameVisualFootprint(element) : null;
  const display = element.closest<HTMLElement>(".public-card-display");
  const h4Candidates = display && shared ? connectedPublicH4EventCandidates(display, shared.announcementEventId) : [];
  const announcements = display && shared ? h4Candidates.filter((candidate) => candidate.matches("[data-public-card-announcement='true']")
    && candidate.dataset.publicCardAnnouncementEventId === shared.announcementEventId
    && (candidate.dataset.publicCardAnnouncementCopyKey ?? "") === shared.announcementCopyKey) : [];
  const announcement = h4Candidates.length === 1 && announcements.length === 1 ? announcements[0] : null;
  if (!panel || !footprint
    || !display || !announcement
    || frame.eventId !== eventId
    || element.dataset.publicCardJourneyEventId !== eventId
    || element.dataset.publicCardJourneyCardIds !== expectedCardIds
    || panel.dataset.publicCardFrameEffectId !== frame.effectId
    || panel.dataset.publicCardFrameEventId !== (frame.activationEventId ?? frame.eventId)
    || panel.dataset.publicCardFrameCardEventId !== frame.eventId
    || (panel.dataset.publicCardFrameRootEventId ?? "") !== (frame.rootEventId ?? "")
    || (panel.dataset.publicCardFrameRootResolutionId ?? "") !== (frame.rootResolutionId ?? "")
    || panel.dataset.publicCardFrameMaterialCardIds !== expectedCardIds
    || panel.dataset.publicCardFrameMaterialOwnerIds !== expectedOwnerIds
    || Number(panel.dataset.publicCardFrameMaterialCount) !== frame.materials.length
    || identity.requireVisibleH4 !== undefined
      && (announcement?.dataset.publicCardAnnouncementEventId !== identity.requireVisibleH4.eventId
        || announcement?.dataset.publicH4EventId !== identity.requireVisibleH4.eventId
        || announcement?.dataset.publicH4Owner !== identity.requireVisibleH4.owner
        || announcement?.dataset.publicCardAnnouncementDelivery !== "VISIBLE")
    || !publicStageEffectFrameRevealTargetMatches({
      layout: shared.layout,
      roomId: identity.roomId,
      rootEventId: identity.rootEventId,
      interactionId: identity.interactionId,
      eventId: frame.eventId,
      cardId: frame.materials[0]?.card.id ?? "",
      viewerId: identity.viewerId,
      primaryEventId: shared.primaryEventId,
      primaryCardId: shared.primaryCardId,
      announcementEventId: shared.announcementEventId,
      announcementAnchorEventId: shared.announcementAnchorEventId,
    })) return fail("frame-or-h4-public-identity-mismatch");

  const primaryRect = element.getBoundingClientRect();
  const visualRect = footprint.rect;
  const layoutCard = shared.layout.card;
  const announcementStyle = window.getComputedStyle(announcement);
  const announcementPaint = measuredPublicH4PaintRect(announcement);
  const tableRect = table.getBoundingClientRect();
  const tableCoordinates = publicStageCoordinateSpaceForTable(table);
  const localPrimaryRect = tableCoordinates ? publicStageRectToTableLocal({
    left: primaryRect.left, top: primaryRect.top, right: primaryRect.right, bottom: primaryRect.bottom,
  }, tableCoordinates) : null;
  const withinOnePixel = (left: number, right: number) => Math.abs(left - right) <= 1;
  const consoleGuidance = document.querySelector<HTMLElement>(".local-player-dock .console-guidance");
  if (!consoleGuidance) return fail("missing-console-boundary");
  const consoleStyle = window.getComputedStyle(consoleGuidance);
  const consoleRect = consoleGuidance.getBoundingClientRect();
  if (consoleStyle.display === "none" || consoleStyle.visibility === "hidden" || Number(consoleStyle.opacity) <= 0
    || consoleRect.width <= 0 || consoleRect.height <= 0) return fail("console-boundary-not-paint-enabled");
  const consoleTop = consoleRect.top;
  if (!element.isConnected || element.getClientRects().length === 0
    || primaryStyle.display === "none" || primaryStyle.visibility === "hidden" || Number(primaryStyle.opacity) <= 0
    || !paintEnabledThroughAncestors(element) || !paintEnabledThroughAncestors(panel)) {
    return fail("frame-not-paint-enabled");
  }
  if (!announcement.isConnected || announcement.getClientRects().length === 0
    || announcementStyle.display === "none" || announcementStyle.visibility === "hidden"
    || Number(announcementStyle.opacity) <= 0 || !announcementPaint
    || !paintEnabledThroughAncestors(announcement)) return fail("matching-h4-not-paint-enabled");
  if (!localPrimaryRect
    || !withinOnePixel(localPrimaryRect.right - localPrimaryRect.left, REVEAL_CARD.width)
    || !withinOnePixel(localPrimaryRect.bottom - localPrimaryRect.top, REVEAL_CARD.height)) {
    return fail("card-face-size-mismatch");
  }
  if (!withinOnePixel(visualRect.left, layoutCard.left) || !withinOnePixel(visualRect.top, layoutCard.top)
    || !withinOnePixel(visualRect.right, layoutCard.right) || !withinOnePixel(visualRect.bottom, layoutCard.bottom)) {
    return fail("frame-not-at-canonical-anchor");
  }
  if (visualRect.left < tableRect.left || visualRect.right > tableRect.right
    || visualRect.top < tableRect.top || visualRect.bottom > Math.min(tableRect.bottom, consoleTop)) return fail("frame-outside-safe-scene");
  return true;
}

type PublicCardPaintIdentity = {
  roomId: string;
  rootEventId: string;
  interactionId?: string | null;
  viewerId: string;
  allowPendingSameEventLayout?: boolean;
  requireVisibleH4?: { eventId: string; owner: string };
} | {
  viewerId: string;
  requireVisibleH4: { eventId: string; owner: string };
};

function publicVisibleHoldPolicyFor(
  action: PublicCardDisplayAction,
  roomId: string,
  viewerId: string,
  eventId: string,
  cardId: string,
): PublicStageVisibleHoldPolicy | null {
  const expected = action.visibleHoldPolicy;
  if (!expected || action.rootEventId !== eventId || action.cardFace?.id !== cardId) return null;
  const frame = action.publicCardEffectFrame;
  let completion: PublicStageVisibleHoldPolicyInput["completion"] | null = null;
  if (action.motion?.type === "zone-transition" && hasExactZoneTransitionClaim(action, eventId, cardId)) {
    const claim = action.zoneTransition!;
    completion = { kind: "EQUIPMENT_ARRIVAL", claimId: claim.claimId, eventId: claim.eventId,
      physicalCardId: claim.physicalCardId, ownerId: claim.ownerId, destination: "EQUIPMENT", slot: claim.slot };
  } else if (action.motion?.type === "single-target" && !action.zoneTransition) {
    completion = { kind: "CENTRE_RETIRE" };
  }
  if (!completion) return null;
  const actual = createPublicStageVisibleHoldPolicy({
    semantics: "PROVEN",
    identity: {
      roomId,
      rootEventId: action.rootEventId,
      interactionId: action.interactionId ?? "",
      eventId,
      cardId,
      viewerId,
      rootFrameId: action.rootFrameId ?? "",
      h4EventId: action.zoneTransition?.h4EventId ?? action.rootEventId,
      phase: "REVEAL",
      materialCardIds: frame?.materials.map(({ card }) => card.id) ?? [cardId],
      frame: frame ? {
        eventId: frame.eventId,
        activationEventId: frame.activationEventId ?? null,
        rootEventId: frame.rootEventId ?? null,
        rootResolutionId: frame.rootResolutionId ?? null,
        effectId: frame.effectId,
        effectClass: frame.effectClass,
        activationOwnerId: frame.activationOwnerId,
        materialCardIds: frame.materials.map(({ card }) => card.id),
        materialOwnerIds: frame.materials.map(({ ownerId }) => ownerId),
      } : null,
    },
    completion,
  });
  return actual && publicStageVisibleHoldPolicyMatches(expected, actual) ? expected : null;
}

function publicVisibleHoldPaintIdentity(policy: PublicStageVisibleHoldPolicy): PublicCardPaintIdentity {
  return {
    roomId: policy.identity.roomId,
    rootEventId: policy.identity.rootEventId,
    interactionId: policy.identity.interactionId,
    viewerId: policy.identity.viewerId,
    allowPendingSameEventLayout: true,
    requireVisibleH4: { eventId: policy.identity.h4EventId, owner: "PublicCardDisplay" },
  };
}

function hasPaintedLargePublicCard(
  eventId: string,
  size: Pick<CardRect, "width" | "height">,
  effectFrame?: PublicCardEffectFrameView,
  identity?: PublicCardPaintIdentity,
  onFailure?: (reason: string) => void,
) {
  const elements = [...document.querySelectorAll<HTMLElement>("[data-public-card-journey-event-id]")]
    .filter((candidate) => candidate.dataset.publicCardJourneyEventId === eventId);
  if (elements.length !== 1) {
    onFailure?.(elements.length === 0 ? "missing-card-node" : "ambiguous-card-nodes");
    return false;
  }
  const element = elements[0];
  if (effectFrame) return Boolean(identity && "roomId" in identity
    && hasPaintedLargePublicEffectFrame(eventId, effectFrame, identity, element, onFailure, identity.allowPendingSameEventLayout === true));
  const face = element?.querySelector<HTMLElement>(".played-card");
  const rect = element?.getBoundingClientRect();
  const table = element?.closest<HTMLElement>(".play-table");
  const coordinates = table ? publicStageCoordinateSpaceForTable(table) : null;
  const localRect = rect && coordinates ? publicStageRectToTableLocal({
    left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
  }, coordinates) : null;
  const elementStyle = element ? window.getComputedStyle(element) : null;
  const faceStyle = face ? window.getComputedStyle(face) : null;
  const matchingH4Candidates = identity?.requireVisibleH4
    ? connectedPublicH4EventCandidates(document, identity.requireVisibleH4.eventId) : [];
  const matchingH4Candidate = matchingH4Candidates.length === 1 ? matchingH4Candidates[0] : null;
  const matchingH4 = identity?.requireVisibleH4 ? Boolean(matchingH4Candidate
    && matchingH4Candidate.dataset.publicH4EventId === identity.requireVisibleH4.eventId
    && matchingH4Candidate.dataset.publicCardAnnouncementEventId === identity.requireVisibleH4.eventId
    && matchingH4Candidate.dataset.publicH4Owner === identity.requireVisibleH4.owner
    && matchingH4Candidate.dataset.publicCardAnnouncementDelivery === "VISIBLE"
    && paintEnabledThroughAncestors(matchingH4Candidate)
    && window.getComputedStyle(matchingH4Candidate).visibility !== "hidden"
    && window.getComputedStyle(matchingH4Candidate).display !== "none"
    && Number(window.getComputedStyle(matchingH4Candidate).opacity) > 0) : true;
  const shared = table && identity?.requireVisibleH4 && "roomId" in identity
    ? committedPublicStageLayout(table) : null;
  const requiresCurrentSharedGeneration = Boolean(identity?.requireVisibleH4 && identity && "roomId" in identity);
  const currentSharedGenerationMatches = !requiresCurrentSharedGeneration
    || Boolean(table && shared && sharedPublicStageMatchesElement(table, shared));
  const sharedIdentityMatches = Boolean(shared && identity && "roomId" in identity
    && currentSharedGenerationMatches
    && publicStageEffectFrameRevealTargetMatches({
      layout: shared.layout,
      roomId: identity.roomId,
      rootEventId: identity.rootEventId,
      interactionId: identity.interactionId,
      eventId,
      cardId: element.dataset.publicCardJourneyCardId ?? "",
      viewerId: identity.viewerId,
      primaryEventId: shared.primaryEventId,
      primaryCardId: shared.primaryCardId,
      announcementEventId: shared.announcementEventId,
      announcementAnchorEventId: shared.announcementAnchorEventId,
    }));
  const sharedAnchorMatches = !requiresCurrentSharedGeneration || Boolean(sharedIdentityMatches && rect && shared
    && Math.abs(rect.left - shared.layout.card.left) <= 1
    && Math.abs(rect.top - shared.layout.card.top) <= 1
    && Math.abs(rect.right - shared.layout.card.right) <= 1
    && Math.abs(rect.bottom - shared.layout.card.bottom) <= 1);
  const localSizeMatches = Boolean(localRect
    && Math.abs((localRect.right - localRect.left) - size.width) < 1
    && Math.abs((localRect.bottom - localRect.top) - size.height) < 1);
  const actualPaintEnabled = Boolean(element && face && rect && elementStyle && faceStyle
    && element.isConnected && element.getClientRects().length > 0
    && elementStyle.display !== "none" && elementStyle.visibility !== "hidden" && Number(elementStyle.opacity) > 0
    && faceStyle.display !== "none" && faceStyle.visibility !== "hidden" && Number(faceStyle.opacity) > 0
    && paintEnabledThroughAncestors(element) && paintEnabledThroughAncestors(face));
  const painted = Boolean(actualPaintEnabled && matchingH4 && currentSharedGenerationMatches
    && sharedAnchorMatches && localSizeMatches);
  if (!painted) {
    const reason = !matchingH4 ? "matching-h4-not-paint-enabled"
      : !currentSharedGenerationMatches ? "ordinary-current-generation-mismatch"
        : !sharedAnchorMatches ? "shared-anchor-mismatch"
          : !localSizeMatches ? "local-size-mismatch" : "actual-paint-failure";
    onFailure?.(reason);
  }
  return painted;
}

function observeUntilPublicCardFirstPaint(table: HTMLElement | null, check: () => boolean): () => void {
  let stopped = false;
  let scheduled = false;
  let firstFrame = 0;
  let secondFrame = 0;
  const observedSizes = new Set<Element>();
  const relevantSelector = ".public-card-display, .public-card-journey-card, .public-card-effect-frame-panel, .public-card-display-journey-copy, [data-public-activity-chip='true'], .console-guidance";
  const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => schedule());
  const observeCurrentNodes = () => {
    if (!table || !resizeObserver) return;
    const nodes: Element[] = [table, ...table.querySelectorAll(relevantSelector)];
    for (const node of nodes) {
      if (observedSizes.has(node)) continue;
      observedSizes.add(node);
      resizeObserver.observe(node);
    }
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (firstFrame) window.cancelAnimationFrame(firstFrame);
    if (secondFrame) window.cancelAnimationFrame(secondFrame);
    mutationObserver?.disconnect();
    resizeObserver?.disconnect();
    window.removeEventListener("resize", schedule);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
  const runCheck = () => {
    scheduled = false;
    if (stopped || document.visibilityState !== "visible") return;
    if (check()) stop();
  };
  function schedule() {
    if (stopped || scheduled) return;
    scheduled = true;
    observeCurrentNodes();
    firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(runCheck);
    });
  }
  function onVisibilityChange() {
    if (document.visibilityState === "visible") schedule();
  }
  const mutationObserver = typeof MutationObserver === "undefined" || !table ? null : new MutationObserver((records) => {
    const relevant = records.some((record) => {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target === table) {
        if (record.type === "attributes") return ["data-public-stage-layout-status", "data-public-stage-layout-phase", "data-public-stage-layout-identity"].includes(record.attributeName ?? "");
        return [...record.addedNodes, ...record.removedNodes].some((node) => node instanceof Element
          && (node.matches(relevantSelector) || Boolean(node.querySelector(relevantSelector))));
      }
      return Boolean(target?.closest(relevantSelector));
    });
    if (!relevant) return;
    observeCurrentNodes();
    schedule();
  });
  observeCurrentNodes();
  mutationObserver?.observe(table!, { attributes: true, childList: true, subtree: true, characterData: true });
  window.addEventListener("resize", schedule);
  document.addEventListener("visibilitychange", onVisibilityChange);
  schedule();
  return stop;
}

function renderedJourneyCardRect(eventId: string): CardRect | null {
  const element = [...document.querySelectorAll<HTMLElement>("[data-public-card-journey-event-id]")]
    .find((candidate) => candidate.dataset.publicCardJourneyEventId === eventId);
  const rect = element?.getBoundingClientRect();
  return rect && rect.width > 0 && rect.height > 0
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : null;
}

function actorParkedCard(actorId: string, cardIndex = 0, preferLocalAuthorDock = false): CardRect | null {
  const actorAnchors = [...document.querySelectorAll<HTMLElement>("[data-player-anchor]")]
    .filter((candidate) => candidate.dataset.playerAnchor === actorId);
  const visible = (candidate: HTMLElement) => {
    const rect = candidate.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const anchor = (preferLocalAuthorDock
    ? actorAnchors.find((candidate) => candidate.classList.contains("local-player-dock") && visible(candidate))
    : null)
    ?? actorAnchors.find(visible);
  if (!anchor) return null;
  const bounds = anchor.getBoundingClientRect();
  if (bounds.width <= 0 || bounds.height <= 0) return null;

  if (anchor.classList.contains("local-player-dock")) {
    return boundCardRect(bounds.left + 8 + cardIndex * (parkedCardSize().width + 6), bounds.top - parkedCardSize().height - 6, parkedCardSize().width, parkedCardSize().height);
  }

  const table = document.querySelector<HTMLElement>(".play-table");
  const board = document.querySelector<HTMLElement>(".player-board");
  const tableBounds = table?.getBoundingClientRect();
  const boardBounds = board?.getBoundingClientRect();
  const boardCenterX = boardBounds ? boardBounds.left + boardBounds.width / 2 : window.innerWidth / 2;
  const boardCenterY = boardBounds ? boardBounds.top + boardBounds.height / 2 : window.innerHeight / 2;
  const anchorCenterX = bounds.left + bounds.width / 2;
  const anchorCenterY = bounds.top + bounds.height / 2;
  const isUpperSeat = tableBounds ? anchorCenterY < tableBounds.top + tableBounds.height * 0.38 : anchorCenterY < boardCenterY;

  if (isUpperSeat) {
    const topGap = window.matchMedia("(max-width: 700px)").matches ? 0 : 6;
    return boundCardRect(anchorCenterX - parkedCardSize().width / 2 + cardIndex * (parkedCardSize().width + 6), bounds.bottom + topGap, parkedCardSize().width, parkedCardSize().height);
  }

  if (Math.abs(anchorCenterX - boardCenterX) > Math.abs(anchorCenterY - boardCenterY)) {
    const facesCenterFromLeft = anchorCenterX < boardCenterX;
    const left = facesCenterFromLeft
      ? bounds.right + 6 + cardIndex * (parkedCardSize().width + 6)
      : bounds.left - parkedCardSize().width - 6 - cardIndex * (parkedCardSize().width + 6);
    return boundCardRect(left, anchorCenterY - parkedCardSize().height / 2, parkedCardSize().width, parkedCardSize().height);
  }

  return boundCardRect(anchorCenterX - parkedCardSize().width / 2 + cardIndex * (parkedCardSize().width + 6), bounds.top - parkedCardSize().height - 6, parkedCardSize().width, parkedCardSize().height);
}

const parkedEffectLabelMetricCache = new WeakMap<HTMLElement, Map<string, { left: number; top: number; right: number; bottom: number }>>();

function measureParkedEffectLabelOffset(
  table: HTMLElement,
  cardSize: Pick<CardRect, "width" | "height">,
  labelText: string,
): { left: number; top: number; right: number; bottom: number } | null {
  if (!labelText.trim()) return null;
  const cacheKey = [labelText, cardSize.width, cardSize.height, window.innerWidth, window.innerHeight,
    table.closest<HTMLElement>(".game-shell")?.className ?? ""].join(":");
  const tableCache = parkedEffectLabelMetricCache.get(table) ?? new Map();
  parkedEffectLabelMetricCache.set(table, tableCache);
  const cached = tableCache.get(cacheKey);
  if (cached) return cached;
  const card = document.createElement("button");
  card.className = "public-card-journey-card is-parked is-public-effect-frame";
  card.dataset.publicCardJourneyPhase = "parked";
  card.dataset.publicCardJourneySize = "thumbnail";
  card.dataset.publicLayoutProbe = "true";
  card.setAttribute("aria-hidden", "true");
  card.inert = true;
  card.style.cssText = `position:absolute!important;left:-10000px!important;top:0!important;width:${cardSize.width}px!important;height:${cardSize.height}px!important;box-sizing:border-box!important;padding:0!important;border:0!important;margin:0!important;transform:none!important;transition:none!important;overflow:visible!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important`;
  const label = document.createElement("small");
  label.className = "public-card-lust-cost-parked";
  label.textContent = labelText;
  card.append(label);
  table.append(card);
  const cardRect = card.getBoundingClientRect();
  const labelRect = label.getBoundingClientRect();
  card.remove();
  if (cardRect.width <= 0 || cardRect.height <= 0 || labelRect.width <= 0 || labelRect.height <= 0) return null;
  const offset = {
    left: labelRect.left - cardRect.left,
    top: labelRect.top - cardRect.top,
    right: labelRect.right - cardRect.left,
    bottom: labelRect.bottom - cardRect.top,
  };
  tableCache.set(cacheKey, offset);
  return offset;
}

function seatHistoryParkingProtectedSelectors(options: SeatHistoryCardParkingOptions) {
  if (!options.protectInteractionControls) return [];
  return [
    ".console-guidance", ".decision-status", ".public-card-display-journey-copy", "[data-public-card-announcement='true']",
    ...(options.allowStatusOverParked ? [] : [".public-activity-chip", "[data-public-activity-chip]"]),
    ".visible-countdown", ".stage-system-cluster",
    ".local-judgement-cards",
    ".local-dock-zones", ".local-status-panel", ".local-equipment-panel", ".local-hand-section",
    ".local-hand-rail [data-hand-card-id]", ".local-hand-rail button", ".turn-controls", ".turn-controls button",
    // The picker stage measures the real root/author reservation and moves
    // itself around that geometry. Making the author solver also avoid the
    // panel creates a two-way layout dependency and can invalidate both slots.
    ...(options.protectSingleTargetControls ? [".opponent-inspection-floating-shell", ".target-card-picker-panel"] : []),
    ...(options.allowHarvestPoolOverlap ? [
      // The panel itself is a soft overlay for a parked Harvest history mini.
      // Keep the real choice faces and their Info/selection controls as hard
      // obstacles for any part of the miniature that remains visible.
      ".harvest-card-choice", ".harvest-card-select", ".harvest-card-info", ".card-pool-decision-footer button", ".harvest-confirm-row button",
    ] : [
      ".harvest-choice-panel", ".harvest-choice-heading",
      ".harvest-card-choice", ".harvest-card-select", ".harvest-card-info", ".card-pool-decision-footer button", ".harvest-confirm-row button",
    ]),
    ...(options.preserveAuthorControls ? [
      ".test-view-switch-button", ".opponent-seat-inspect-button", ".opponent-player-name",
      ".opponent-player-name-strip", ".opponent-status-equipment-strip", ".opponent-hp-chip",
      ".opponent-equipment-summary",
    ] : []),
  ];
}

function clippedElementBounds(element: HTMLElement): DOMRect | null {
  const bounds = element.getBoundingClientRect();
  let left = bounds.left;
  let right = bounds.right;
  let top = bounds.top;
  let bottom = bounds.bottom;
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = window.getComputedStyle(parent);
    const parentRect = parent.getBoundingClientRect();
    const contentLeft = parentRect.left + parent.clientLeft;
    const contentTop = parentRect.top + parent.clientTop;
    if (style.overflowX !== "visible") {
      left = Math.max(left, contentLeft);
      right = Math.min(right, contentLeft + parent.clientWidth);
    }
    if (style.overflowY !== "visible") {
      top = Math.max(top, contentTop);
      bottom = Math.min(bottom, contentTop + parent.clientHeight);
    }
    if (right <= left || bottom <= top) return null;
  }
  return new DOMRect(left, top, right - left, bottom - top);
}

function seatHistoryCardParking(
  actorId: string,
  actorIndex: number,
  occupied: readonly CardRect[],
  options: SeatHistoryCardParkingOptions = {},
): SeatHistoryCardParking | null {
  const reportEarlyFailure = (reason: string, detail: Record<string, unknown> = {}) => {
    options.onPlacementFailure?.({ actorId, reason, ...detail });
  };
  const actorAnchors = [...document.querySelectorAll<HTMLElement>("[data-player-anchor]")]
    .filter((candidate) => candidate.dataset.playerAnchor === actorId);
  // The switched viewer remains represented in the opponent-seat DOM while
  // also appearing in the local dock. Public cards authored by that viewer
  // belong beside the live local Hero, not the stale opponent-seat copy.
  const visibleAnchor = actorAnchors.find((candidate) => {
      const rect = candidate.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  const preferredLocalDock = options.anchorLocalHero || options.preferLocalAuthorDock
    ? actorAnchors.find((candidate) => candidate.classList.contains("local-player-dock") && (() => {
      const rect = candidate.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    })())
    : null;
  const anchor = preferredLocalDock
    ?? (options.anchorLocalHero
      ? actorAnchors.find((candidate) => candidate.classList.contains("local-player-dock"))
      : null)
    ?? visibleAnchor;
  const table = document.querySelector<HTMLElement>(".play-table");
  if (!anchor || !table) {
    reportEarlyFailure("author-anchor-or-table-missing", { actorAnchorCount: actorAnchors.length, hasTable: Boolean(table) });
    return null;
  }
  const seat = anchor.getBoundingClientRect();
  const tableRect = table.getBoundingClientRect();
  if (seat.width <= 0 || seat.height <= 0 || tableRect.width <= 0 || tableRect.height <= 0) {
    reportEarlyFailure("author-anchor-or-table-has-no-size", { actorRect: { left: seat.left, top: seat.top, width: seat.width, height: seat.height }, tableRect: { left: tableRect.left, top: tableRect.top, width: tableRect.width, height: tableRect.height } });
    return null;
  }
  const cardSize = options.cardSize ?? parkedCardSize();
  const isLocalAnchor = anchor.classList.contains("local-player-dock");
  if (options.protectInteractionControls && options.anchorLocalHero) {
    const authorHero = anchor.querySelector<HTMLElement>(isLocalAnchor ? ".local-hero-card" : ".opponent-hero-card");
    if (!authorHero) {
      reportEarlyFailure("author-hero-missing", { isLocalAnchor, anchorClass: anchor.className });
      return null;
    }
    const heroRect = authorHero.getBoundingClientRect();
    if (heroRect.width <= 0 || heroRect.height <= 0) {
      reportEarlyFailure("author-hero-has-no-size", { isLocalAnchor, heroRect: { left: heroRect.left, top: heroRect.top, width: heroRect.width, height: heroRect.height } });
      return null;
    }
    // Opponent Hero portraits end above their HP/equipment strip. Keep parked
    // Harvest cards clear of the complete seat, not just the portrait image.
    const authorSeatRect = options.avoidAuthorSeat && !isLocalAnchor ? seat : null;
    const identity = isLocalAnchor ? anchor.querySelector<HTMLElement>(".local-dock-identity") : null;
    const identityRect = identity?.getBoundingClientRect() ?? null;
    const protectedSelectors = seatHistoryParkingProtectedSelectors(options);
    const obstacleDetails = protectedSelectors.flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)]
      .filter((element) => {
        const style = window.getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden" && clippedElementBounds(element) !== null;
      })
      .flatMap((element) => {
        const rect = clippedElementBounds(element);
        return rect ? [{ selector, rect }] : [];
      }));
    const obstacles = obstacleDetails.map(({ rect }) => rect);
    const harvestPoolOverlayRects = options.allowHarvestPoolOverlap
      ? [...table.querySelectorAll<HTMLElement>(".harvest-choice-panel")]
        .flatMap((element) => {
          const style = window.getComputedStyle(element);
          const rect = style.display !== "none" && style.visibility !== "hidden" ? clippedElementBounds(element) : null;
          return rect ? [rect] : [];
        })
      : [];
    const otherAnchors = [...document.querySelectorAll<HTMLElement>("[data-player-anchor]")]
      .filter((candidate) => candidate !== anchor && candidate.dataset.playerAnchor !== actorId)
      .map((candidate) => candidate.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);
    const gap = 6;
    const heroCenterX = heroRect.left + heroRect.width / 2;
    const heroCenterY = heroRect.top + heroRect.height / 2;
    const harvestResponse = options.keepHarvestResponseNearAuthor === true;
    const harvestHistory = options.anchorLocalHero === true && options.protectInteractionControls === true;
    const compactFivePlayerPhone = window.matchMedia("(max-width: 520px)").matches
      && Boolean(document.querySelector<HTMLElement>(".player-board[data-player-count='5']"));
    const cascade = harvestResponse ? 0 : actorIndex * (cardSize.height + gap);
    const inViewport = (candidate: CardRect) => candidate.left >= 2
      && candidate.left + candidate.width <= window.innerWidth - 2
      && candidate.top >= 2
      && candidate.top + candidate.height <= window.innerHeight - 2;
    const visibleFront = (candidate: CardRect): { rect: CardRect; poolOccludedTail: number } | null => {
      const pool = harvestPoolOverlayRects.find((rect) => rectsOverlap(candidate, rect));
      if (!pool) return { rect: candidate, poolOccludedTail: 0 };
      const poolCoversCardWidth = pool.left <= candidate.left + 1 && pool.right >= candidate.left + candidate.width - 1;
      const visibleHeight = Math.min(candidate.height, pool.top - candidate.top);
      // The ordinal badge lives in the top 16px of a parked mini. Only accept
      // a pool overlap when that complete head stays visibly above the panel.
      if (!poolCoversCardWidth || visibleHeight < 16) return null;
      return {
        rect: { ...candidate, height: visibleHeight },
        poolOccludedTail: Math.max(0, candidate.height - visibleHeight),
      };
    };
    const isFree = (candidate: CardRect) => {
      const visible = visibleFront(candidate);
      if (!visible) return false;
      const seatClearance = window.matchMedia("(max-width: 700px)").matches && candidate.top >= seat.bottom - 0.5 ? 0 : 2;
      return inViewport(candidate)
        && !rectsOverlap(heroRect, visible.rect, seatClearance)
        && (!authorSeatRect || !rectsOverlap(authorSeatRect, visible.rect, seatClearance))
        && !occupied.some((rect) => rectsOverlap(rect, candidate, 2))
        && obstacles.every((rect) => !rectsOverlap(rect, visible.rect, 2))
        && otherAnchors.every((rect) => !rectsOverlap(rect, visible.rect, 2));
    };
    if (options.placeKirinMaterialAbovePacReserve) {
      const consoleGuidance = document.querySelector<HTMLElement>(".local-player-dock .console-guidance");
      const pacBand = consoleGuidance ? fixedPublicActivityBand(table, consoleGuidance,
        table.querySelector<HTMLElement>("[data-public-activity-chip='true']")) : null;
      const labelOffset = pacBand && options.parkedEffectLabel?.trim()
        ? measureParkedEffectLabelOffset(table, cardSize, options.parkedEffectLabel)
        : null;
      const placement = pacBand && labelOffset ? positionLabeledCardAboveBand({
        centerX: heroCenterX,
        bandTop: pacBand.top,
        card: cardSize,
        label: labelOffset,
        gap: 8,
      }) : null;
      const kirinMini = placement ? {
        left: placement.card.left,
        top: placement.card.top,
        width: placement.card.right - placement.card.left,
        height: placement.card.bottom - placement.card.top,
      } : null;
      const labeledFootprint = placement ? {
        left: placement.footprint.left,
        top: placement.footprint.top,
        width: placement.footprint.right - placement.footprint.left,
        height: placement.footprint.bottom - placement.footprint.top,
      } : null;
      if (!isLocalAnchor || !pacBand || !kirinMini || !labeledFootprint
        || labeledFootprint.left < tableRect.left + 8
        || labeledFootprint.left + labeledFootprint.width > tableRect.right - 8
        || labeledFootprint.top < tableRect.top + 8 || labeledFootprint.top + labeledFootprint.height > pacBand.top - 8
        || !isFree(labeledFootprint)) {
        reportEarlyFailure("kirin-material-no-safe-pac-reserve-slot", {
          pacReserve: pacBand, candidate: kirinMini, labeledFootprint, labelOffset,
          consoleGuidance: consoleGuidance ? (() => { const rect = consoleGuidance.getBoundingClientRect(); return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }; })() : null,
        });
        return null;
      }
      return { rect: kirinMini, side: "local" };
    }
    const belowSeatCandidates = (left: number): CardRect[] => {
      const firstTop = seat.bottom + (window.matchMedia("(max-width: 700px)").matches ? 0 : gap) + cascade;
      const tops = new Set([firstTop]);
      // A response mini must stay visibly attached to its real author. Do not
      // keep walking below obstacles (especially the Harvest pool), where a
      // technically clear slot becomes a misleading distant parking location.
      if (!options.keepHarvestResponseNearAuthor) {
        obstacles
          .filter((rect) => rect.right > left && rect.left < left + cardSize.width)
          .forEach((rect) => {
            const top = rect.bottom + gap + cascade;
            if (top > firstTop) tops.add(top);
          });
      }
      return [...tops].sort((a, b) => a - b).map((top) => ({ left, top, ...cardSize }));
    };
    const compactFivePlayerInnerLaneCandidates = (left: number): CardRect[] => {
      const centerTop = seat.top + (seat.height - cardSize.height) / 2;
      const tops = new Set([centerTop]);
      const announcementRects = [...document.querySelectorAll<HTMLElement>("[data-public-card-announcement='true']")]
        .flatMap((element) => {
          const style = window.getComputedStyle(element);
          const rect = style.display !== "none" && style.visibility !== "hidden" ? clippedElementBounds(element) : null;
          return rect ? [rect] : [];
        });
      obstacles.forEach((rect) => {
        const laneSharesObstacleColumn = left < rect.right + 2
          && left + cardSize.width > rect.left - 2;
        if (!laneSharesObstacleColumn) return;
        tops.add(rect.top - cardSize.height - gap);
        tops.add(rect.bottom + gap);
      });
      announcementRects.forEach((rect) => {
        const laneSharesAnnouncementColumn = left < rect.right + 2
          && left + cardSize.width > rect.left - 2;
        if (laneSharesAnnouncementColumn) tops.add(rect.top - cardSize.height - (gap - 2));
      });
      return [...tops]
        .sort((first, second) => Math.abs(first - centerTop) - Math.abs(second - centerTop))
        .map((top) => ({ left, top, ...cardSize }));
    };
    const candidates: CardRect[] = [];
    const topSeatHarvestCandidates = (firstTop: number): CardRect[] => {
      const minLeft = Math.max(2, seat.left + 2);
      const maxLeft = Math.min(window.innerWidth - cardSize.width - 2, seat.right - cardSize.width - 2);
      if (maxLeft < minLeft) return [];
      const lefts: number[] = [];
      const addLeft = (left: number) => {
        if (left < minLeft || left > maxLeft || lefts.some((value) => Math.abs(value - left) < 1)) return;
        lefts.push(left);
      };
      // Keep repeat plays in one horizontal row and fill the nearest free
      // column beside this author's existing real cards first.
      for (const authorCard of options.sameAuthorRects ?? []) {
        addLeft(authorCard.left + authorCard.width + gap);
        addLeft(authorCard.left - cardSize.width - gap);
      }
      const centered = Math.max(minLeft, Math.min(maxLeft, heroCenterX - cardSize.width / 2));
      addLeft(centered);
      for (let column = 1; column <= 4; column += 1) {
        addLeft(centered + column * (cardSize.width + gap));
        addLeft(centered - column * (cardSize.width + gap));
      }
      return lefts.map((left) => ({ left, top: firstTop, ...cardSize }));
    };
    if (harvestResponse && options.sameAuthorRects?.length) {
      const authorCards = [...options.sameAuthorRects].sort((first, second) =>
        Math.hypot(first.left + first.width / 2 - heroCenterX, first.top + first.height / 2 - heroCenterY)
        - Math.hypot(second.left + second.width / 2 - heroCenterX, second.top + second.height / 2 - heroCenterY));
      for (const authorCard of authorCards) {
        for (let column = 1; column <= 4; column += 1) {
          candidates.push(
            { left: authorCard.left + authorCard.width + gap + (column - 1) * (cardSize.width + gap), top: authorCard.top + (authorCard.height - cardSize.height) / 2, ...cardSize },
            { left: authorCard.left - cardSize.width - gap - (column - 1) * (cardSize.width + gap), top: authorCard.top + (authorCard.height - cardSize.height) / 2, ...cardSize },
          );
        }
      }
      // If the root/past response row is blocked by the public pool, stay in a
      // bounded horizontal band beside the true portrait. Control DOMRects
      // below continue to reject the name, HP, SWITCH and equipment regions.
      candidates.push(
        { left: heroRect.right + gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
        { left: heroRect.left - cardSize.width - gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
      );
    }
    if (isLocalAnchor) {
      // The local identity column is the only free area alongside the full-size
      // Hero on short phones. Use it only when the genuine thumbnail fits; the
      // Hero and the Hand/action rows keep their normal size and position.
      if (identityRect) {
        const belowHero: CardRect = {
          left: heroCenterX - cardSize.width / 2,
          top: heroRect.bottom + gap + cascade,
          ...cardSize,
        };
        if (belowHero.left >= identityRect.left + 2
          && belowHero.left + belowHero.width <= identityRect.right - 2
          && belowHero.top >= identityRect.top + 2
          && belowHero.top + belowHero.height <= identityRect.bottom - 2) candidates.push(belowHero);
      }
      candidates.push(
        { left: heroRect.right + gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
        { left: heroRect.left - cardSize.width - gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
        { left: heroCenterX - cardSize.width / 2, top: heroRect.top - cardSize.height - gap, ...cardSize },
        // A short phone can leave no full card-sized gap beside the local
        // portrait. In that case use the nearest lower battlefield edge,
        // aligned to the live Hero rather than a fixed viewport corner.
        { left: heroCenterX - cardSize.width / 2, top: tableRect.bottom - cardSize.height - gap, ...cardSize },
      );
    } else {
      const side = anchor.dataset.sideColumn;
      const isTopSeat = !side && heroRect.top + heroRect.height / 2 < tableRect.top + tableRect.height * 0.38;
      if (side === "left") {
        candidates.push(
          ...(options.avoidAuthorSeat ? [
            ...(compactFivePlayerPhone && harvestHistory
              ? compactFivePlayerInnerLaneCandidates(seat.right + 2 + cascade)
              : [{ left: seat.right + gap + cascade, top: seat.top + (seat.height - cardSize.height) / 2, ...cardSize }]),
            ...belowSeatCandidates(heroCenterX - cardSize.width / 2),
          ] : [
            { left: heroRect.right + gap + cascade, top: heroCenterY - cardSize.height / 2, ...cardSize },
            { left: heroCenterX - cardSize.width / 2, top: heroRect.bottom + gap, ...cardSize },
          ]),
          { left: heroCenterX - cardSize.width / 2, top: options.avoidAuthorSeat ? seat.top - cardSize.height - gap : heroRect.top - cardSize.height - gap, ...cardSize },
        );
      } else if (side === "right") {
        candidates.push(
          ...(options.avoidAuthorSeat ? [
            ...(compactFivePlayerPhone && harvestHistory
              ? compactFivePlayerInnerLaneCandidates(seat.left - cardSize.width - 2 - cascade)
              : [{ left: seat.left - cardSize.width - gap - cascade, top: seat.top + (seat.height - cardSize.height) / 2, ...cardSize }]),
            ...belowSeatCandidates(heroCenterX - cardSize.width / 2),
          ] : [
            { left: heroRect.left - cardSize.width - gap - cascade, top: heroCenterY - cardSize.height / 2, ...cardSize },
            { left: heroCenterX - cardSize.width / 2, top: heroRect.bottom + gap, ...cardSize },
          ]),
          { left: heroCenterX - cardSize.width / 2, top: options.avoidAuthorSeat ? seat.top - cardSize.height - gap : heroRect.top - cardSize.height - gap, ...cardSize },
        );
      } else if (isTopSeat) {
        const belowSeatLeft = heroCenterX - cardSize.width / 2;
        candidates.push(
          // Harvest history parks immediately below the whole top Seat. The
          // pool may cover only the lower tail after a measured 16px head and
          // its ordinal remain visible; do not walk the mini to a distant row.
          ...(harvestHistory
            ? topSeatHarvestCandidates(seat.bottom + gap)
            : options.avoidAuthorSeat
            ? belowSeatCandidates(belowSeatLeft)
            : [{ left: belowSeatLeft, top: heroRect.bottom + gap + cascade, ...cardSize }]),
          ...(!harvestHistory ? [
            { left: heroRect.right + gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
            { left: heroRect.left - cardSize.width - gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
            { left: heroCenterX - cardSize.width / 2, top: heroRect.top - cardSize.height - gap, ...cardSize },
          ] : []),
        );
      } else {
        candidates.push(
          ...(options.avoidAuthorSeat
            ? belowSeatCandidates(heroCenterX - cardSize.width / 2)
            : [{ left: heroCenterX - cardSize.width / 2, top: heroRect.bottom + gap + cascade, ...cardSize }]),
          { left: heroCenterX - cardSize.width / 2, top: options.avoidAuthorSeat ? seat.top - cardSize.height - gap : heroRect.top - cardSize.height - gap, ...cardSize },
          { left: heroRect.right + gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
          { left: heroRect.left - cardSize.width - gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
        );
      }
    }
    const parking = candidates.find(isFree);
    let localPortraitFallbackAudit: Record<string, unknown> = {
      attempted: false,
      isLocalAnchor,
      harvestHistory,
      compactFivePlayerPhone,
    };
    if (!parking && isLocalAnchor && harvestHistory && compactFivePlayerPhone) {
      // On short five-player phones, the public table, guidance strip and
      // fixed action row can leave no full 32×48 pocket around the local Dock
      // Hero. Keep the genuine mini attached to its real author inside the
      // portrait's artwork area as a final floating-overlay fallback; preserve
      // the Hero face, Info target, name, role and HP hit regions.
      const localPortrait = anchor.querySelector<HTMLElement>(".local-hero-portrait");
      const localPortraitRect = localPortrait?.getBoundingClientRect();
      localPortraitFallbackAudit = {
        attempted: true,
        isLocalAnchor,
        harvestHistory,
        compactFivePlayerPhone,
        localPortraitRect: localPortraitRect ? { left: localPortraitRect.left, top: localPortraitRect.top, right: localPortraitRect.right, bottom: localPortraitRect.bottom, width: localPortraitRect.width, height: localPortraitRect.height } : null,
      };
      if (localPortraitRect && localPortraitRect.width >= cardSize.width + 4
        && localPortraitRect.height >= cardSize.height + 4) {
        const protectedHeroContent = [...anchor.querySelectorAll<HTMLElement>(
          ".local-hero-label, .local-hero-vitals, .local-hero-info-button",
        )].map((element) => element.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
        const artCandidates: CardRect[] = [
          { left: localPortraitRect.left + 2, top: localPortraitRect.top + 2, ...cardSize },
          { left: localPortraitRect.right - cardSize.width - 2, top: localPortraitRect.top + 2, ...cardSize },
        ];
        const artCandidateAudit: Record<string, unknown>[] = [];
        const artParking = artCandidates.find((candidate) => {
          const visible = visibleFront(candidate);
          const withinPortrait = candidate.left >= localPortraitRect.left + 1
            && candidate.top >= localPortraitRect.top + 1
            && candidate.left + candidate.width <= localPortraitRect.right - 1
            && candidate.top + candidate.height <= localPortraitRect.bottom - 1;
          const heroContentClear = protectedHeroContent.every((rect) => !rectsOverlap(rect, candidate, 2));
          const unoccupied = !occupied.some((rect) => rectsOverlap(rect, candidate, 2));
          const obstacleClear = obstacles.every((rect) => !rectsOverlap(rect, visible?.rect ?? candidate, 2));
          const otherSeatsClear = otherAnchors.every((rect) => !rectsOverlap(rect, visible?.rect ?? candidate, 2));
          artCandidateAudit.push({ candidate, visible: visible?.rect ?? null, withinPortrait, inViewport: inViewport(candidate), heroContentClear, unoccupied, obstacleClear, otherSeatsClear });
          return visible && withinPortrait && inViewport(candidate)
            && protectedHeroContent.every((rect) => !rectsOverlap(rect, candidate, 2))
            && !occupied.some((rect) => rectsOverlap(rect, candidate, 2))
            && obstacles.every((rect) => !rectsOverlap(rect, visible.rect, 2))
            && otherAnchors.every((rect) => !rectsOverlap(rect, visible.rect, 2));
        });
        localPortraitFallbackAudit = { ...localPortraitFallbackAudit, artCandidateAudit };
        if (artParking) return { rect: artParking, side: "local" };
      }
    }
    let portraitEdgeCandidates: CardRect[] = [];
    const topSeatHarvestHistory = harvestHistory && !isLocalAnchor && !anchor.dataset.sideColumn
      && heroRect.top + heroRect.height / 2 < tableRect.top + tableRect.height * 0.38;
    if (!parking && options.allowAuthorPortraitEdgeOverlap && !isLocalAnchor && !topSeatHarvestHistory) {
      // Harvest responses still need an author-relative home when the pool and
      // H4 consume every clear pocket. Permit only a thin overlap on the
      // decorative portrait edge; keep the name, HP, SWITCH, Inspector,
      // equipment, judgement Info, other Seats and action controls untouched.
      const portrait = anchor.querySelector<HTMLElement>(".opponent-hero-portrait");
      const portraitRect = portrait?.getBoundingClientRect();
      if (portraitRect && portraitRect.width > 0 && portraitRect.height > 0) {
        const edgeOverlap = 6;
        const intersection = (first: CardRect | DOMRect, second: CardRect | DOMRect) => {
          const width = Math.max(0, Math.min(first.left + first.width, second.left + second.width) - Math.max(first.left, second.left));
          const height = Math.max(0, Math.min(first.top + first.height, second.top + second.height) - Math.max(first.top, second.top));
          return { width, height, area: width * height };
        };
        const portraitCenterX = portraitRect.left + portraitRect.width / 2;
        const portraitCenterY = portraitRect.top + portraitRect.height / 2;
        const edgeCandidates: CardRect[] = [
          { left: portraitRect.left - cardSize.width + edgeOverlap, top: portraitCenterY - cardSize.height / 2, ...cardSize },
          { left: portraitRect.right - edgeOverlap, top: portraitCenterY - cardSize.height / 2, ...cardSize },
          { left: portraitCenterX - cardSize.width / 2, top: portraitRect.top - cardSize.height + edgeOverlap, ...cardSize },
          { left: portraitCenterX - cardSize.width / 2, top: portraitRect.bottom - edgeOverlap, ...cardSize },
        ];
        portraitEdgeCandidates = edgeCandidates;
        edgeCandidates.sort((first, second) =>
          Math.hypot(first.left + first.width / 2 - heroCenterX, first.top + first.height / 2 - heroCenterY)
          - Math.hypot(second.left + second.width / 2 - heroCenterX, second.top + second.height / 2 - heroCenterY));
        const edgeParking = edgeCandidates.find((candidate) => {
          const portraitOverlap = intersection(candidate, portraitRect);
          const heroOverlap = intersection(candidate, heroRect);
          const seatOverlap = authorSeatRect ? intersection(candidate, authorSeatRect) : { area: 0, width: 0, height: 0 };
          const thinPortraitEdge = portraitOverlap.area > 0
            && (portraitOverlap.width <= edgeOverlap + 0.5 || portraitOverlap.height <= edgeOverlap + 0.5);
          return inViewport(candidate)
            && thinPortraitEdge
            && heroOverlap.area <= portraitOverlap.area + 0.5
            && seatOverlap.area <= portraitOverlap.area + 0.5
            && !occupied.some((rect) => rectsOverlap(rect, candidate, 2))
            && obstacles.every((rect) => !rectsOverlap(rect, candidate, 2))
            && otherAnchors.every((rect) => !rectsOverlap(rect, candidate, 2));
        });
        if (edgeParking) {
          const parkingSide = anchor.dataset.sideColumn === "left" ? "left" : anchor.dataset.sideColumn === "right" ? "right" : "top";
          return { rect: edgeParking, side: parkingSide };
        }
      }
    }
    if (!parking) {
      if (harvestResponse || harvestHistory) {
        const rectRecord = (rect: CardRect | DOMRect) => ({
          left: Math.round(rect.left * 10) / 10,
          top: Math.round(rect.top * 10) / 10,
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        });
        const candidateFailures = [...candidates, ...portraitEdgeCandidates].slice(0, 40).map((candidate) => {
          const visible = visibleFront(candidate);
          return {
            candidateRect: rectRecord(candidate),
            visibleFrontRect: visible ? rectRecord(visible.rect) : null,
            poolOccludedTailPx: visible?.poolOccludedTail ?? null,
            blockingRects: [
              ...(!inViewport(candidate) ? [{ kind: "viewport", rect: rectRecord({ left: 2, top: 2, width: window.innerWidth - 4, height: window.innerHeight - 4 }) }] : []),
              ...(!visible && harvestPoolOverlayRects.length ? [{ kind: "harvest-pool-peek-under-16px", rect: rectRecord(harvestPoolOverlayRects[0]) }] : []),
              ...(visible && rectsOverlap(heroRect, visible.rect, 2) ? [{ kind: "actor-hero", rect: rectRecord(heroRect) }] : []),
              ...(visible && authorSeatRect && rectsOverlap(authorSeatRect, visible.rect, 2) ? [{ kind: "actor-seat", rect: rectRecord(authorSeatRect) }] : []),
              ...occupied.filter((rect) => rectsOverlap(rect, candidate, 2)).map((rect) => ({ kind: "measured-card", rect: rectRecord(rect) })),
              ...obstacleDetails.filter(({ rect }) => visible && rectsOverlap(rect, visible.rect, 2)).map(({ selector, rect }) => ({ kind: selector, rect: rectRecord(rect) })),
              ...otherAnchors.filter((rect) => visible && rectsOverlap(rect, visible.rect, 2)).map((rect) => ({ kind: "other-player-seat", rect: rectRecord(rect) })),
            ],
          };
        });
        options.onPlacementFailure?.({
          actorId,
          actorRect: rectRecord(seat),
          heroRect: rectRecord(heroRect),
          cardSize,
          harvestPoolOverlayRects: harvestPoolOverlayRects.map(rectRecord),
          minimumVisiblePoolPeekPx: 16,
          occupiedAuthorRects: (options.sameAuthorRects ?? []).map(rectRecord),
          localPortraitFallbackAudit,
          candidateFailures,
        });
      }
      return null;
    }
    const parkingSide = isLocalAnchor ? "local" : anchor.dataset.sideColumn === "left" ? "left" : anchor.dataset.sideColumn === "right" ? "right" : "top";
    return { rect: parking, side: parkingSide };
  }
  const dock = document.querySelector<HTMLElement>(".local-player-dock")?.getBoundingClientRect() ?? null;
  const seatCenterX = seat.left + seat.width / 2;
  const seatCenterY = seat.top + seat.height / 2;
  const gap = 6;
  const safeTop = Math.max(4, tableRect.top + 4);
  const safeBottom = Math.min(window.innerHeight - cardSize.height - 4, tableRect.bottom - cardSize.height - 4, dock?.top ? dock.top - cardSize.height - 4 : window.innerHeight - cardSize.height - 4);
  let side: SeatHistoryCardParking["side"];
  let baseLeft: number;
  let baseTop: number;
  let direction = 1;
  if (isLocalAnchor && options.anchorLocalHero) {
    const hero = anchor.querySelector<HTMLElement>(".local-hero-card");
    const identity = anchor.querySelector<HTMLElement>(".local-dock-identity");
    if (!hero || !identity) return null;
    const heroRect = hero.getBoundingClientRect();
    const identityRect = identity.getBoundingClientRect();
    const identityStyle = window.getComputedStyle(identity);
    const insetLeft = (Number.parseFloat(identityStyle.borderLeftWidth) || 0) + (Number.parseFloat(identityStyle.paddingLeft) || 0);
    const insetRight = (Number.parseFloat(identityStyle.borderRightWidth) || 0) + (Number.parseFloat(identityStyle.paddingRight) || 0);
    const contentLeft = identityRect.left + insetLeft;
    const contentRight = identityRect.right - insetRight;
    const contentWidth = contentRight - contentLeft;
    const columns = Math.max(1, Math.floor((contentWidth + gap) / (cardSize.width + gap)));
    const protectedSelectors = seatHistoryParkingProtectedSelectors(options);
    const obstacles = protectedSelectors.flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
      })
      .map((element) => element.getBoundingClientRect()));
    const otherAnchors = [...document.querySelectorAll<HTMLElement>("[data-player-anchor]")]
      .filter((candidate) => candidate !== anchor && candidate.dataset.playerAnchor !== actorId)
      .map((candidate) => candidate.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);
    const fitsViewport = (candidate: CardRect) => candidate.left >= 4
      && candidate.left + candidate.width <= window.innerWidth - 4
      && candidate.top >= 4
      && candidate.top + candidate.height <= window.innerHeight - 4;
    const avoidsAuthorAndObstacles = (candidate: CardRect) => fitsViewport(candidate)
      && !occupied.some((rect) => rectsOverlap(rect, candidate, 4))
      && !rectsOverlap(heroRect, candidate, 2)
      && obstacles.every((obstacle) => !rectsOverlap(candidate, obstacle, 2))
      && otherAnchors.every((obstacle) => !rectsOverlap(candidate, obstacle, 2));
    const heroCenterX = heroRect.left + heroRect.width / 2;
    const heroCenterY = heroRect.top + heroRect.height / 2;
    const sideCandidates: CardRect[] = [
      { left: heroRect.right + gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
      { left: heroRect.left - cardSize.width - gap, top: heroCenterY - cardSize.height / 2, ...cardSize },
      { left: heroCenterX - cardSize.width / 2, top: heroRect.top - cardSize.height - gap, ...cardSize },
      { left: heroCenterX - cardSize.width / 2, top: heroRect.bottom + gap, ...cardSize },
    ];
    const safeSide = sideCandidates.find(avoidsAuthorAndObstacles);
    if (safeSide) return { rect: safeSide, side: "local" };

    // When the local identity column has enough room below its portrait, center
    // one physical card under that portrait and keep the whole action tray free.
    const row = Math.floor(actorIndex / columns);
    const column = actorIndex % columns;
    const rowWidth = Math.min(columns, Math.max(1, actorIndex + 1)) * cardSize.width
      + Math.max(0, Math.min(columns, actorIndex + 1) - 1) * gap;
    const rowLeft = Math.max(contentLeft, Math.min(contentRight - rowWidth, heroCenterX - rowWidth / 2));
    const underHero: CardRect = {
      left: rowLeft + column * (cardSize.width + gap),
      top: heroRect.bottom + gap + row * (cardSize.height + gap),
      ...cardSize,
    };
    if (underHero.left >= contentLeft - 0.5 && underHero.left + underHero.width <= contentRight + 0.5
      && avoidsAuthorAndObstacles(underHero)) {
      return { rect: underHero, side: "local" };
    }

    // On taller phones the local action tray can begin before a 48×72 card
    // clears the portrait. Use the nearest safe bottom-edge pocket in the
    // battlefield, aligned to the same real Hero. Never move it to a fixed
    // viewport corner or over the accepted H4/pool/control rectangles.
    const fieldLeft = Math.max(4, tableRect.left + 4);
    const fieldRight = Math.min(window.innerWidth - 4, tableRect.right - 4);
    const fieldTop = tableRect.bottom - cardSize.height - 4;
    if (fieldTop >= tableRect.top + 4 && fieldRight - fieldLeft >= cardSize.width) {
      const maxLeft = fieldRight - cardSize.width;
      const preferredLeft = Math.max(fieldLeft, Math.min(maxLeft, heroCenterX - cardSize.width / 2));
      const maxOffset = Math.ceil((maxLeft - fieldLeft) / (cardSize.width + gap));
      const offsets = [0, ...Array.from({ length: maxOffset }, (_, index) => [-(index + 1), index + 1]).flat()];
      const fieldCandidates = offsets.map((offset) => ({
        left: Math.max(fieldLeft, Math.min(maxLeft, preferredLeft + offset * (cardSize.width + gap))),
        top: fieldTop,
        ...cardSize,
      })).sort((first, second) => Math.abs(first.left - preferredLeft) - Math.abs(second.left - preferredLeft));
      const safeField = fieldCandidates.find((candidate) => avoidsAuthorAndObstacles(candidate)
        && candidate.top >= tableRect.top + 4
        && candidate.top + candidate.height <= tableRect.bottom - 2);
      if (safeField) return { rect: safeField, side: "local" };
    }
    return null;
  } else if (isLocalAnchor) {
    side = "local";
    baseLeft = seat.left + 8;
    baseTop = seat.top - cardSize.height - gap;
  } else {
    const edgeDistances = [
      { side: "top" as const, value: Math.abs(seatCenterY - tableRect.top) },
      { side: "left" as const, value: Math.abs(seatCenterX - tableRect.left) },
      { side: "right" as const, value: Math.abs(tableRect.right - seatCenterX) },
    ].sort((a, b) => a.value - b.value);
    side = edgeDistances[0].side;
    if (side === "top") {
      baseLeft = seatCenterX - cardSize.width / 2;
      baseTop = seat.bottom + (window.matchMedia("(max-width: 700px)").matches ? 0 : gap);
    } else if (side === "left") {
      baseLeft = seat.right + gap;
      baseTop = seatCenterY - cardSize.height / 2;
    } else {
      baseLeft = seat.left - cardSize.width - gap;
      baseTop = seatCenterY - cardSize.height / 2;
      direction = -1;
    }
  }

  // Top-row opponent histories descend below their Hero; side and local
  // histories progress horizontally toward the battlefield interior.
  const horizontalProgression = side !== "top";
  const progressionStride = horizontalProgression ? cardSize.width + gap : cardSize.height + gap;
  const perpendicularStride = horizontalProgression ? cardSize.height + gap : cardSize.width + gap;
  const preferred = {
    left: baseLeft + (horizontalProgression ? direction * actorIndex * progressionStride : 0),
    top: baseTop + (horizontalProgression ? 0 : actorIndex * progressionStride),
    ...cardSize,
  };
  const offsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6];
  const candidates = offsets.map((offset) => ({
    left: preferred.left + (horizontalProgression ? 0 : offset * perpendicularStride),
    top: preferred.top + (horizontalProgression ? offset * perpendicularStride : 0),
    ...cardSize,
  }));
  if (options.extendNegationChainCollisionSlots) {
    const extended: CardRect[] = [];
    const maxColumns = Math.max(0, Math.ceil(tableRect.width / (cardSize.width + gap)));
    const maxRows = Math.max(0, Math.ceil((safeBottom - safeTop) / (cardSize.height + gap)));
    if (side === "top") {
      const horizontalOffsets = [0, ...Array.from({ length: maxColumns }, (_, index) => [index + 1, -(index + 1)]).flat()];
      const rowsBelowAuthor = Math.max(0, Math.floor((safeBottom - preferred.top) / (cardSize.height + gap)));
      for (let row = 1; row <= rowsBelowAuthor; row += 1) {
        for (const column of horizontalOffsets) {
          extended.push({
            left: preferred.left + column * (cardSize.width + gap),
            top: preferred.top + row * (cardSize.height + gap),
            ...cardSize,
          });
        }
      }
    } else if (side === "left" || side === "right") {
      const verticalOffsets = [0, ...Array.from({ length: maxRows }, (_, index) => [index + 1, -(index + 1)]).flat()];
      for (let column = -maxColumns; column <= maxColumns; column += 1) {
        for (const row of verticalOffsets) {
          if (!column && !row) continue;
          extended.push({
            left: preferred.left + direction * column * (cardSize.width + gap),
            top: preferred.top + row * (cardSize.height + gap),
            ...cardSize,
          });
        }
      }
      // When repeated authors exhaust the regular 78px grid, align another
      // card in the same narrow seat-front lane to an occupied card edge.
      // This keeps the public card close to its real author while preserving
      // the measured 6px gap; the common safety predicate below still rejects
      // any edge that would intersect a card, seat, or viewport boundary.
      const seatFrontLeft = side === "left"
        ? seat.right + gap
        : seat.left - cardSize.width - gap;
      const edgeAlignedTops = occupied.flatMap((rect) => [
        rect.top + rect.height + gap,
        rect.top - cardSize.height - gap,
      ]);
      for (const top of edgeAlignedTops) {
        extended.push({ left: seatFrontLeft, top, ...cardSize });
      }
    }
    extended.sort((first, second) => {
      const distance = (candidate: CardRect) => Math.hypot(
        Math.max(seat.left - candidate.left - candidate.width, candidate.left - seat.right, 0),
        Math.max(seat.top - candidate.top - candidate.height, candidate.top - seat.bottom, 0),
      );
      return distance(first) - distance(second);
    });
    candidates.push(...extended);
  }
  const anchors = [...document.querySelectorAll<HTMLElement>("[data-player-anchor]")]
    .filter((candidate) => candidate !== anchor && candidate.dataset.playerAnchor !== actorId)
    .map((candidate) => candidate.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0);
  const localAnchor = side === "local";
  const protectedSelectors = seatHistoryParkingProtectedSelectors(options);
  const protectedObstacles = protectedSelectors.flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)]
    .filter((element) => {
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" && clippedElementBounds(element) !== null;
    })
    .map((element) => clippedElementBounds(element))
    .filter((rect): rect is DOMRect => rect !== null));
  if (options.protectInteractionControls && side === "top") {
    const horizontalSlots = new Set([
      ...candidates.map((candidate) => candidate.left),
      // The compact Harvest pool leaves exact 48px side gutters at common
      // phone widths. They sit outside the table's decorative frame but
      // inside the viewport; reserve the 2px gutter on both sides so a real
      // response card can remain below its top-row author without covering
      // any pool card or Info control.
      2,
      window.innerWidth - cardSize.width - 2,
      tableRect.left + 8,
      tableRect.right - cardSize.width - 8,
      ...protectedObstacles.flatMap((obstacle) => [
        obstacle.left - cardSize.width - 2,
        obstacle.right + 2,
      ]),
    ]);
    const verticalSlots = new Set([
      preferred.top,
      ...protectedObstacles.flatMap((obstacle) => [
        obstacle.bottom + 2,
        obstacle.top - cardSize.height - 2,
      ]),
    ]);
    for (let top = preferred.top + cardSize.height + gap; top <= safeBottom; top += cardSize.height + gap) {
      verticalSlots.add(top);
    }
    const actorCenterX = seat.left + seat.width / 2;
    const actorCenterY = seat.top + seat.height / 2;
    const extended = [...horizontalSlots].flatMap((left) => [...verticalSlots].map((top) => ({
      left,
      top,
      ...cardSize,
    }))).filter((candidate) => candidate.top >= preferred.top - 0.5);
    candidates.push(...extended);
    candidates.sort((first, second) => {
      const firstDistance = Math.hypot(first.left + first.width / 2 - actorCenterX, first.top + first.height / 2 - actorCenterY);
      const secondDistance = Math.hypot(second.left + second.width / 2 - actorCenterX, second.top + second.height / 2 - actorCenterY);
      return firstDistance - secondDistance;
    });
  }
  const topPhoneEdgeCorridor = options.protectInteractionControls && side === "top";
  const candidateSafety = (candidate: CardRect) => ({
    horizontalBounds: candidate.left >= (topPhoneEdgeCorridor ? 2 : Math.max(4, localAnchor ? 0 : tableRect.left + 4))
      && candidate.left + candidate.width <= (topPhoneEdgeCorridor
        ? window.innerWidth - 2
        : Math.min(window.innerWidth - 4, localAnchor ? window.innerWidth - 4 : tableRect.right - 4)),
    verticalBounds: candidate.top >= (localAnchor ? 4 : safeTop)
      && candidate.top <= (localAnchor ? window.innerHeight - cardSize.height - 4 : safeBottom),
    actorSeat: (!(options.extendNegationChainCollisionSlots || options.protectInteractionControls)
      || !rectsOverlap(candidate, seat, side === "top" && window.matchMedia("(max-width: 700px)").matches ? 0 : 2)),
    occupiedCards: occupied.filter((rect) => rectsOverlap(rect, new DOMRect(candidate.left, candidate.top, candidate.width, candidate.height), 4)),
    otherSeats: anchors.filter((obstacle) => rectsOverlap(candidate, obstacle, 3)),
    protectedObstacles: protectedObstacles.filter((obstacle) => rectsOverlap(candidate, obstacle, 2)),
  });
  const isSafeCandidate = (candidate: CardRect) => {
    const safety = candidateSafety(candidate);
    return safety.horizontalBounds
      && safety.verticalBounds
      && safety.actorSeat
      && safety.occupiedCards.length === 0
      && safety.otherSeats.length === 0
      && safety.protectedObstacles.length === 0;
  };
  const safe = candidates.find(isSafeCandidate);
  if (safe) return { rect: safe, side };
  if (options.protectInteractionControls) return null;
  // Preserve the seat-front anchor as the deterministic final fallback. This
  // is used only when every bounded collision-safe slot is occupied.
  return { rect: boundCardRect(preferred.left, preferred.top, cardSize.width, cardSize.height), side };
}



export function PublicSkillEventAnnouncementLayer({
  announcement,
  roomCode,
  viewerId,
}: {
  announcement: PublicSkillEventAnnouncement;
  roomCode: string;
  viewerId: string;
}) {
  return <section
    className={`public-card-display public-card-display-journey public-skill-event-announcement${announcement.exiting ? " is-exiting" : ""}`}
    data-public-skill-event-announcement="true"
    data-public-event-semantics={announcement.semantics}
    data-public-event-kind={announcement.kind}
    data-public-event-id={announcement.eventId}
    data-public-event-root-id={announcement.rootEventId}
    data-public-event-source-id={announcement.sourceId}
    data-public-event-proof-id={announcement.proofEventId}
    data-public-event-phase={announcement.phase}
  >
    <PublicCardAnnouncement
      eventId={announcement.eventId}
      h4Owner="PublicSkillEventAnnouncementLayer"
      h4PublicSequence={announcement.publicSequence}
      anchorEventId={null}
      eventCopyKey={buildPublicAnnouncementEventCopyKey({
        roomCode,
        rootEventId: announcement.rootEventId,
        checkpointEventId: announcement.eventId,
        proofEventId: announcement.proofEventId,
        actorId: announcement.sourceId,
        actionClass: `skill:${announcement.kind}`,
      })}
      geometryKey={publicAnnouncementGeometryKey(roomCode, viewerId)}
      copyLifecycleStage={announcement.exiting ? "READING" : "ACTIVE"}
      placementKey={`${roomCode}:public-skill-event-band`}
      viewerLayoutKey={viewerId}
      phase="static"
      heading={announcement.heading}
      message={announcement.message}
      segments={announcement.segments}
      fallbackCardRect={null}
      stableCenterAnchor
      privateDrawAware
    />
  </section>;
}

/** H4 for a proven outcome whose originating physical-card journey has ended. */
export function PublicInteractionAnnouncementLayer({
  narration,
  roomCode,
  viewerId,
  anchorEventId = null,
  protectFirstParkedMiniature = false,
  keepCenterAnchorClear = false,
  preferredVerticalMode,
}: {
  narration: PublicInteractionNarration;
  roomCode: string;
  viewerId: string;
  anchorEventId?: string | null;
  protectFirstParkedMiniature?: boolean;
  keepCenterAnchorClear?: boolean;
  preferredVerticalMode?: "above" | "below";
}) {
  const [expiredEventId, setExpiredEventId] = useState<string | null>(null);
  useEffect(() => {
    if (!narration.readDurationMs) return;
    const eventId = narration.eventId;
    const timer = window.setTimeout(() => setExpiredEventId(eventId), narration.readDurationMs);
    return () => window.clearTimeout(timer);
  }, [narration.eventId, narration.readDurationMs]);
  if (narration.readDurationMs && expiredEventId === narration.eventId) return null;
  return <section className="public-card-display public-card-display-journey public-interaction-event-announcement"
    data-public-interaction-event-id={narration.eventId} data-public-event-root-id={narration.rootEventId}>
    <PublicCardAnnouncement
      eventId={narration.eventId}
      h4Owner="PublicInteractionAnnouncementLayer"
      h4PublicSequence={narration.publicSequence}
      anchorEventId={anchorEventId}
      eventCopyKey={buildPublicAnnouncementEventCopyKey({
        roomCode, rootEventId: narration.rootEventId, checkpointEventId: narration.eventId,
        proofEventId: narration.eventId, actorId: narration.actorId ?? "public", actionClass: "interaction-outcome",
        interactionId: narration.interactionId, rootFrameId: narration.rootFrameId,
      })}
      geometryKey={publicAnnouncementGeometryKey(roomCode, viewerId)}
      copyLifecycleStage="ACTIVE"
      placementKey={`${roomCode}:public-interaction-event-band`}
      viewerLayoutKey={viewerId}
      phase={anchorEventId ? "reveal" : "static"}
      message={narration.headline}
      segments={narration.headlineSegments}
      compactMessage={narration.compactHeadline}
      accessibleLabel={narration.accessibleLabel}
      presentationNarration={narration}
      supportingMessage={narration.supportingMessage}
      compactSupportingMessage={narration.compactSupportingMessage}
      fallbackCardRect={null}
      stableCenterAnchor={!anchorEventId}
      keepCenterAnchorClear={keepCenterAnchorClear}
      preferredVerticalMode={preferredVerticalMode}
      protectFirstParkedMiniature={protectFirstParkedMiniature}
      ignoreJourneyLayoutPending
    />
  </section>;
}

/** H4 for a newer, server-proven public discard that supersedes an older result. */
export function PublicDiscardAnnouncementLayer({ announcement, roomCode, viewerId }: {
  announcement: PublicDiscardAnnouncement;
  roomCode: string;
  viewerId: string;
}) {
  return <section className="public-card-display public-card-display-journey public-interaction-event-announcement public-discard-announcement"
    data-public-discard-announcement-event-id={announcement.eventId}
    data-public-discard-announcement-card-ids={announcement.cards?.map((card) => card.id).join(",") ?? ""}
    data-public-discard-announcement-card-count={announcement.count}>
    <PublicCardAnnouncement
      eventId={announcement.eventId}
      h4Owner="PublicDiscardAnnouncementLayer"
      h4PublicSequence={announcement.order}
      anchorEventId={null}
      eventCopyKey={buildPublicAnnouncementEventCopyKey({
        roomCode,
        rootEventId: announcement.eventId,
        checkpointEventId: announcement.eventId,
        proofEventId: announcement.eventId,
        actorId: announcement.actorId,
        actionClass: "committed-public-discard",
      })}
      geometryKey={publicAnnouncementGeometryKey(roomCode, viewerId)}
      copyLifecycleStage="ACTIVE"
      placementKey={`${roomCode}:public-discard-announcement`}
      viewerLayoutKey={viewerId}
      phase="static"
      message={announcement.headline}
      segments={announcement.segments}
      compactMessage={announcement.headline}
      accessibleLabel={announcement.accessibleLabel}
      fallbackCardRect={null}
      stableCenterAnchor
      ignoreJourneyLayoutPending
    />
  </section>;
}

export function publicCardActionKey(action: PresentationSnapshotRootAction): string {
  return [action.interactionId, action.rootFrameId, action.checkpointId, action.presentationRevision, action.rootEventId, action.sourceId, action.targetId].join(":");
}

const publicCardJourneyServices = {
  PublicCardAnnouncement,
  PublicJourneyCard,
  actorParkedCard,
  battlefieldCenterCard,
  battlefieldLustCostCard,
  battlefieldLustDuelAnnouncementAnchor,
  battlefieldPublicEffectFrame,
  battlefieldPublicEffectFrameCard,
  committedEquipmentSlotTarget,
  directParkPublicJourneyOnPhone,
  effectFramePrimaryRectFromSharedLayout,
  hasPaintedLargePublicCard,
  observeUntilPublicCardFirstPaint,
  isKirinBowPublicEffectFrame,
  publicAnnouncementGeometryKey,
  publicCardAnnouncementCopy,
  publicCardAnnouncementCopyKey,
  publicCardAnnouncementLifecycleStage,
  publicCardAnnouncementPlacementKey,
  publicCardCommittedFactCopy,
  publicCardJourneyOwnershipIdentity,
  publicEffectFrameVisualFootprint,
  committedPublicStageLayout,
  publicNegationNarrationOwnsCopy,
  publicSettlementCardFaceId,
  publicStageCoordinateSpaceForTable,
  publicStageRectToTableLocal,
  publicStageRejectedEffectFrame,
  publicVisibleHoldPaintIdentity,
  publicVisibleHoldPolicyFor,
  renderedJourneyCardRect,
  seatHistoryCardParking,
  seatHistoryParkingProtectedSelectors,
};

/** Family modules receive existing shared render/layout owners without runtime imports back into this router. */
export type PublicCardJourneyServices = typeof publicCardJourneyServices;

export function PublicCardDisplay({
  action,
  enabled,
  suppressAnnouncement = false,
  retainHarvestHistory = false,
  retainDuelHistoryDuringInspection = false,
  protectFirstParkedMiniature = false,
  harvestChoiceActive = false,
  harvestPoolReadOnly = false,
  sourceName,
  targetName,
  compactPlayerNamesById,
  roomCode,
  viewerId,
  publicSequenceForEvent,
  viewerSeat,
  resultReadRemainingMs = null,
  responseHistoryOwnership = [],
  onInspectCard,
  onJourneyEventParked,
  onJourneyRevealCompleted,
  onJourneySettled,
  onJourneyOwnershipChange,
}: {
  action: PublicCardDisplayAction | null;
  enabled: boolean;
  suppressAnnouncement?: boolean;
  retainHarvestHistory?: boolean;
  retainDuelHistoryDuringInspection?: boolean;
  protectFirstParkedMiniature?: boolean;
  harvestChoiceActive?: boolean;
  harvestPoolReadOnly?: boolean;
  sourceName: string | null;
  targetName: string | null;
  compactPlayerNamesById: CompactPublicPlayerNames;
  roomCode: string;
  viewerId: string;
  publicSequenceForEvent?: (eventId: string) => number | undefined;
  viewerSeat: number | null;
  resultReadRemainingMs?: number | null;
  responseHistoryOwnership?: readonly { eventId: string; cardIds: readonly string[] }[];
  onInspectCard?: (card: Card, trigger: HTMLButtonElement) => void;
  onJourneyEventParked?: (eventId: string, equipmentClaim?: NonNullable<PublicCardDisplayAction["zoneTransition"]>) => void;
  onJourneyRevealCompleted?: (eventId: string, physicalCardId: string) => void;
  onJourneySettled?: (settlementEventId: string) => void;
  onJourneyOwnershipChange?: (
    roomCode: string,
    actionKey: string,
    ownerViewerId: string,
    scopeGeneration: string,
    ready: boolean,
    cards: readonly { eventId: string; cardIds: readonly string[] }[],
  ) => void;
}) {
  const committedPaintContextRef = useRef({ action, roomCode, viewerId });
  useLayoutEffect(() => {
    committedPaintContextRef.current = { action, roomCode, viewerId };
  }, [action, roomCode, viewerId]);
  const attackDodgeJourneyServices = useMemo<PublicCardJourneyServices>(() => ({
    ...publicCardJourneyServices,
    hasPaintedLargePublicCard: (eventId, size, effectFrame, identity, onFailure) => {
      const { action: currentAction, roomCode: currentRoomCode, viewerId: currentViewerId } = committedPaintContextRef.current;
      const currentEffectFrame = effectFrame ?? (currentAction?.publicCardEffectFrame?.eventId === eventId
        ? currentAction.publicCardEffectFrame : undefined);
      const currentIdentity = identity ?? (currentEffectFrame && currentAction ? {
        roomId: currentRoomCode,
        rootEventId: currentAction.rootEventId,
        interactionId: currentAction.interactionId,
        viewerId: currentViewerId,
      } : undefined);
      return hasPaintedLargePublicCard(eventId, size, currentEffectFrame, currentIdentity, onFailure);
    },
  }), []);
  if (!action) return null;
  if (action.motion?.type === "attack-dodge") {
    return <AttackDodgeCardJourney services={attackDodgeJourneyServices} action={action} enabled={enabled} sourceName={sourceName} targetName={targetName} compactPlayerNamesById={compactPlayerNamesById} roomCode={roomCode} viewerId={viewerId} publicSequenceForEvent={publicSequenceForEvent} resultReadRemainingMs={resultReadRemainingMs} onInspectCard={onInspectCard} onJourneyEventParked={onJourneyEventParked} />;
  }
  if (action.motion?.type === "single-target" || action.motion?.type === "negation"
    || action.motion?.type === "group-root" || action.motion?.type === "lust-cost"
    || action.motion?.type === "zone-transition") {
    return <SingleTargetCardJourney services={publicCardJourneyServices} action={action} enabled={enabled} suppressAnnouncement={suppressAnnouncement || action.suppressAnnouncement === true} retainHarvestHistory={retainHarvestHistory} protectFirstParkedMiniature={protectFirstParkedMiniature} responseHistoryOwnership={responseHistoryOwnership} harvestChoiceActive={harvestChoiceActive} harvestPoolReadOnly={harvestPoolReadOnly} sourceName={sourceName} targetName={targetName} compactPlayerNamesById={compactPlayerNamesById} roomCode={roomCode} viewerId={viewerId} publicSequenceForEvent={publicSequenceForEvent} onInspectCard={onInspectCard} onJourneySettled={onJourneySettled} onJourneyEventParked={onJourneyEventParked} onJourneyRevealCompleted={onJourneyRevealCompleted} onJourneyOwnershipChange={onJourneyOwnershipChange} />;
  }
  if (action.motion?.type === "duel" || action.motion?.type === "lust-duel") {
    return <DuelCardJourney services={publicCardJourneyServices} action={action} enabled={enabled} suppressAnnouncement={suppressAnnouncement || action.suppressAnnouncement === true} retainHistoryDuringInspection={retainDuelHistoryDuringInspection} sourceName={sourceName} targetName={targetName} compactPlayerNamesById={compactPlayerNamesById} roomCode={roomCode} viewerId={viewerId} viewerSeat={viewerSeat} resultReadRemainingMs={resultReadRemainingMs} publicSequenceForEvent={publicSequenceForEvent} onInspectCard={onInspectCard} onJourneyEventParked={onJourneyEventParked} />;
  }
  return null;
}

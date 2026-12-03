import type { PresentationSnapshotAttackDodgeResponse, PresentationSnapshotPublicCardEffect } from "../../../game/presentation-snapshot";
import type { SharedResponseContribution } from "../../../game/shared-response-contribution";
import { sharedResponseContributions } from "../../../game/shared-response-contribution";
import type { PublicInteractionNarration } from "../../../game/public-activity";
import type { Player } from "../../components/game/player-types";
import type { PublicCardDisplayAction } from "../../public-card-display";
import { createPublicCardEffectFrameView } from "../../public-card-display";
import { verifiedSerpentSpearAttackFrameForEvent, publicSerpentSpearAttackFrame } from "../proofs/equipment-proofs";
import { publicDiscardSettlementCopyForFacts, publicDiscardSettlementForMaterials, type CanonicalPublicDiscardSettlement } from "../../public-discard-settlement";
import type { CardAcquisitionSettlementCandidate } from "./acquisition-types";
import type { ActiveCardAcquisitionSettlementState, TargetCardSettlementOutcome } from "../lifecycle/use-target-card-settlement";
import type { GameEvent } from "../../room-session/room-contracts";

export type CanonicalPublicDiscardPresentation = {
  settlement: CanonicalPublicDiscardSettlement;
  copy: NonNullable<ReturnType<typeof publicDiscardSettlementCopyForFacts>>;
};

export function canonicalPublicDiscardPresentationForMaterials(
  presentations: ReadonlyMap<string, CanonicalPublicDiscardPresentation>,
  eventId: string | undefined,
  physicalCardIds: readonly string[],
): CanonicalPublicDiscardPresentation | null {
  if (!eventId || physicalCardIds.length === 0) return null;
  const presentation = presentations.get(eventId);
  if (!presentation) return null;
  const matched = publicDiscardSettlementForMaterials({
    settlements: [presentation.settlement], eventId, physicalCardIds,
  });
  return matched === presentation.settlement ? presentation : null;
}

export function retaliationSettlementH4IsActive(
  candidate: CardAcquisitionSettlementCandidate | null,
  active: ActiveCardAcquisitionSettlementState | null,
  mustHide: boolean,
  narration: PublicInteractionNarration | null,
  h4Owner: { eventId: string; owner: string } | null,
) {
  const eventId = candidate?.action.eventId;
  return Boolean(candidate?.action.acquisitionKind === "RETALIATION" && eventId
    && active?.eventId === eventId && !mustHide && narration?.eventId === eventId
    && h4Owner?.eventId === eventId
    && (h4Owner.owner === "PublicInteractionAnnouncementLayer" || h4Owner.owner === "PublicCardDisplay"));
}

export function targetCardSettlementPresentation<TD, TS>(
  retaliationH4Active: boolean,
  displayAction: PublicCardDisplayAction | null,
  activeDismantle: TD,
  activeAcquisition: TS,
  acquisitionCandidate: CardAcquisitionSettlementCandidate | null,
): { outcome: TargetCardSettlementOutcome | null; eventId: string | null; active: TD | TS | null } {
  const displayOutcome = displayAction?.settlement?.outcome;
  const outcome: TargetCardSettlementOutcome | null = retaliationH4Active ? "RETALIATION_RESOLVED"
    : displayOutcome === "DISMANTLE_RESOLVED" || displayOutcome === "STEAL_RESOLVED" ? displayOutcome : null;
  const eventId = outcome === "RETALIATION_RESOLVED" ? acquisitionCandidate?.action.eventId ?? null
    : outcome ? displayAction?.settlement?.eventId ?? null : null;
  const active = outcome === "DISMANTLE_RESOLVED" ? activeDismantle
    : outcome === "STEAL_RESOLVED" || outcome === "RETALIATION_RESOLVED" ? activeAcquisition : null;
  return { outcome, eventId, active };
}

type PublicPlayerSettlementIdentity = Pick<Player, "id" | "name" | "hero">;
type PublicAttackDodgeResponseIdentity = Pick<PresentationSnapshotAttackDodgeResponse, "responseEventId">;

export type SharedContributionDisplayInput = {
  roomCode: string;
  timeline: readonly GameEvent[];
  sharedResponseContributionProofs: readonly SharedResponseContribution[];
  attackDodgeResponseProofs: readonly PublicAttackDodgeResponseIdentity[];
  publicCardEffectProofs: readonly PresentationSnapshotPublicCardEffect[];
  publicPlayers: readonly PublicPlayerSettlementIdentity[];
  currentEventFact: { eventId: string; order: number } | null;
  seenEventIds: ReadonlySet<string>;
  selectedPublicDisplayAction: PublicCardDisplayAction | null;
  currentPublicNarration: PublicInteractionNarration | null;
  preserveDueJudgementReplacement: boolean;
};

function proofPlayers(players: readonly PublicPlayerSettlementIdentity[]) {
  // The canonical equipment validator consumes public identity/name/hero fields only.
  return players as readonly Player[];
}

export function sharedContributionDisplayAction(input: SharedContributionDisplayInput): PublicCardDisplayAction | null {
  if (input.preserveDueJudgementReplacement) return null;
  const proofs = sharedResponseContributions(input.timeline).filter((proof) =>
    input.sharedResponseContributionProofs.some((server) => server.eventId === proof.eventId
      && server.actorId === proof.actorId && server.windowId === proof.windowId));
  const proof = proofs.at(-1);
  const domainPublicCardDisplayAction = input.selectedPublicDisplayAction;
  if (!proof
    || domainPublicCardDisplayAction?.rootEventId === proof.eventId
    || domainPublicCardDisplayAction?.response?.eventId === proof.eventId
    || domainPublicCardDisplayAction?.responses?.some((response) => response.eventId === proof.eventId)
    || input.attackDodgeResponseProofs.some((response) => response.responseEventId === proof.eventId)) return null;
  const event = input.timeline.find((entry) => entry.id === proof.eventId);
  const face = event?.type === "card" ? event.card : event?.type === "cards" ? event.cards[0] : null;
  if (!event || !face || !input.publicPlayers.some((player) => player.id === proof.actorId)) return null;
  // Recency is the durable committed server sequence, never a client clock.
  const laterPhysicalPlay = input.timeline.some((entry) => (entry.type === "card" || entry.type === "cards")
    && entry.presentation !== false && !entry.privateToPlayerId && ["play", "equip", "activate"].includes(entry.action)
    && (entry.publicSequence ?? -1) > (event.publicSequence ?? -1));
  if (laterPhysicalPlay) return null;
  const nextFact = input.currentEventFact;
  if (nextFact && nextFact.eventId !== proof.eventId && nextFact.order > (event.publicSequence ?? -1)) return null;
  const conversion = input.publicCardEffectProofs.find((effect) => effect.eventId === proof.eventId
    && effect.effectClass === "CONVERSION" && effect.activationOwnerId === proof.actorId);
  const players = proofPlayers(input.publicPlayers);
  const serpentProof = conversion?.effectId === "serpent_spear_attack"
    ? verifiedSerpentSpearAttackFrameForEvent(input.timeline, input.publicCardEffectProofs, players, proof.eventId)
    : null;
  const serpentFrame = serpentProof?.effect.attackContext?.kind === "INFLUENCING_RESPONSE"
    ? publicSerpentSpearAttackFrame(serpentProof, players)
    : null;
  const matchingNarration = input.currentPublicNarration?.rootEventId === proof.eventId ? input.currentPublicNarration : null;
  return { key: `shared-contribution:${proof.eventId}`, rootEventId: proof.eventId,
    ...(matchingNarration ? { interactionId: matchingNarration.interactionId, rootFrameId: matchingNarration.rootFrameId,
      publicInteractionNarration: matchingNarration, suppressAnnouncement: false } : {}),
    sourceId: proof.actorId, targetId: serpentProof?.target?.id ?? proof.requesterId,
    ...(serpentProof ? { cardFace: serpentProof.sourceCards[0] } : { cardFace: face }),
    cardKind: proof.effectiveKind,
    cardLabel: serpentFrame ? "SERPENT SPEAR · AS ATTACK" : proof.effectiveKind.toUpperCase(),
    ariaLabel: serpentFrame?.accessibleLabel ?? proof.message,
    publicNotice: serpentFrame?.publicNotice ?? proof.message,
    ...(serpentFrame ? { publicNoticeCompact: serpentFrame.publicNoticeCompact } : {}),
    ...(serpentFrame ? { publicNoticeSegments: serpentFrame.publicNoticeSegments } : {}),
    publicNoticeEventId: proof.eventId,
    ...(conversion ? { publicCardEffectFrame: createPublicCardEffectFrameView(conversion, {
      title: `AS ${proof.effectiveKind.toUpperCase()}`, accessibleLabel: proof.message,
      activationOwnerName: input.publicPlayers.find((player) => player.id === proof.actorId)?.name ?? "A player",
      ownerNamesById: Object.fromEntries(input.publicPlayers.map((player) => [player.id, player.name])),
    }) ?? undefined } : {}),
    ...(serpentFrame ? { publicCardEffectFrame: serpentFrame.frame } : {}),
    motion: { type: "single-target", scopeKey: `${input.roomCode}:shared-contribution:${proof.eventId}`,
      freshEventIds: input.seenEventIds.has(proof.eventId) ? [] : [proof.eventId] } };
}

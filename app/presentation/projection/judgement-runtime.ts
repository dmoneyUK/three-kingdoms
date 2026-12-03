import type { PresentationSnapshotPublicCardEffect } from "../../../game/presentation-snapshot";
import { publicJudgementPresentationAtCursor, publicJudgementReplacementFrameMatches, type PublicJudgementPresentation } from "../../../game/public-judgement-presentation";
import { publicSequenceForEvent } from "./event-helpers";
import { verifiedNecromancyJudgementFrameForEvent, type VerifiedNecromancyJudgementFrameProof } from "../proofs/hero-skill-proofs";
import { createPublicStageVisibleHoldPolicy } from "../../../game/public-stage-layout";
import { publicH4RankSuitReference } from "../../../game/public-h4-copy";
import { createPublicCardEffectFrameView, type PublicCardDisplayAction } from "../../public-card-display";
import { publicJudgementReplacementOwnsActiveTimer } from "../../public-judgement-transition";
import type { GameEvent } from "../../room-session/room-contracts";
import type { Player } from "../../components/game/player-types";

type PublicPlayerProofIdentity = Pick<Player, "id" | "name" | "hero">;

type PublicNecromancyJudgementFrameCandidate = VerifiedNecromancyJudgementFrameProof & {
  judgementPresentation: PublicJudgementPresentation;
};

export type PublicNecromancyJudgementRuntimeInput = {
  roomCode: string;
  viewerId: string;
  timeline: readonly GameEvent[];
  effects: readonly PresentationSnapshotPublicCardEffect[];
  judgements: readonly PublicJudgementPresentation[];
  players: readonly PublicPlayerProofIdentity[];
  cursorEventId?: string;
  seenCardJourneyEventIds: ReadonlySet<string>;
};

function proofPlayers(players: readonly PublicPlayerProofIdentity[]) {
  // The canonical validators currently type this public identity set as Player[];
  // their Necromancy path reads only id, name and hero.
  return players as readonly Player[];
}

export function publicNecromancyJudgementFrameForCursor(input: PublicNecromancyJudgementRuntimeInput): {
  candidate: PublicNecromancyJudgementFrameCandidate | null;
  action: PublicCardDisplayAction | null;
} {
  const players = proofPlayers(input.players);
  const proved = input.effects.filter((effect) => effect.effectId === "sima_yi_guicai"
    && effect.effectClass === "JUDGEMENT" && effect.eventId === input.cursorEventId)
    .flatMap((effect) => {
      const frame = verifiedNecromancyJudgementFrameForEvent(input.timeline, input.effects, players, effect.eventId);
      const matching = input.judgements.filter((presentation) => presentation.eventId === effect.eventId
        && presentation.phase === "REPLACEMENT");
      const presentation = matching.length === 1 ? matching[0] : null;
      const frameMatches = frame && presentation && publicJudgementReplacementFrameMatches({
        presentation,
        actionEventId: frame.replacementEvent.id,
        actionCardId: frame.replacementCard.id,
        actionActorId: frame.owner.id,
        actionTargetId: frame.target.id,
        actionInteractionId: frame.effect.interactionId,
        actionRootFrameId: frame.effect.rootFrameId,
        frameEventId: frame.effect.eventId,
        frameRootEventId: frame.effect.rootEventId,
        frameResolutionId: frame.effect.rootResolutionId,
        frameEffectId: frame.effect.effectId,
        frameEffectClass: frame.effect.effectClass,
        frameActivationOwnerId: frame.effect.activationOwnerId,
        frameMaterialCardIds: frame.effect.cards.map((card) => card.id),
      });
      return frame && frame.effect.eventId === effect.eventId && presentation && frameMatches
        ? [{ ...frame, judgementPresentation: presentation }] : [];
    });
  const candidate = proved.length === 1 ? proved[0] : null;
  if (!candidate || candidate.replacementEvent.id !== input.cursorEventId
    || candidate.judgementPresentation.eventId !== input.cursorEventId) return { candidate, action: null };
  const originalJudgementFace = publicH4RankSuitReference(candidate.originalEvent.card.rank, candidate.originalEvent.card.suit, "a Judgement card");
  const replacementJudgementFace = publicH4RankSuitReference(candidate.replacementCard.rank, candidate.replacementCard.suit, "a Judgement card");
  const effectFrame = createPublicCardEffectFrameView(candidate.effect, {
    title: "NECROMANCY · JUDGEMENT REPLACEMENT",
    accessibleLabel: `${candidate.owner.name} used Necromancy to replace ${candidate.target.name}'s Judgement. Original: ${originalJudgementFace}. Replacement: ${replacementJudgementFace}.`,
    activationOwnerName: candidate.owner.name,
    ownerNamesById: Object.fromEntries(input.players.map((player) => [player.id, player.name])),
  });
  if (!effectFrame) return { candidate, action: null };
  const visibleHoldPolicy = createPublicStageVisibleHoldPolicy({
    semantics: "PROVEN",
    identity: {
      roomId: input.roomCode,
      rootEventId: candidate.replacementEvent.id,
      interactionId: candidate.effect.interactionId ?? "",
      eventId: candidate.replacementEvent.id,
      cardId: candidate.replacementCard.id,
      viewerId: input.viewerId,
      rootFrameId: candidate.effect.rootFrameId ?? "",
      h4EventId: candidate.replacementEvent.id,
      phase: "REVEAL",
      materialCardIds: effectFrame.materials.map(({ card }) => card.id),
      frame: {
        eventId: effectFrame.eventId,
        activationEventId: effectFrame.activationEventId ?? null,
        rootEventId: effectFrame.rootEventId ?? null,
        rootResolutionId: effectFrame.rootResolutionId ?? null,
        effectId: effectFrame.effectId,
        effectClass: effectFrame.effectClass,
        activationOwnerId: effectFrame.activationOwnerId,
        materialCardIds: effectFrame.materials.map(({ card }) => card.id),
        materialOwnerIds: effectFrame.materials.map(({ ownerId }) => ownerId),
      },
    },
    completion: { kind: "CENTRE_RETIRE" },
  });
  if (!visibleHoldPolicy) return { candidate, action: null };

  return {
    candidate,
    action: {
      key: ["sima-yi-necromancy-judgement", candidate.originalEvent.id, candidate.replacementEvent.id].join(":"),
      rootEventId: candidate.replacementEvent.id,
      interactionId: candidate.effect.interactionId,
      rootFrameId: candidate.effect.rootFrameId,
      sourceId: candidate.owner.id,
      targetId: candidate.target.id,
      cardFace: candidate.replacementCard,
      cardLabel: "NECROMANCY · JUDGEMENT REPLACEMENT",
      ariaLabel: `${candidate.owner.name} used Necromancy to replace ${candidate.target.name}'s Judgement: ${originalJudgementFace} → ${replacementJudgementFace}.`,
      publicNotice: `${candidate.owner.name} used Necromancy to replace ${candidate.target.name}'s Judgement: ${originalJudgementFace} → ${replacementJudgementFace}.`,
      publicNoticeCompact: `Necromancy replaced ${candidate.target.name}'s Judgement.`,
      visibleHoldPolicy,
      motion: {
        type: "single-target",
        scopeKey: [input.roomCode, "sima_yi_guicai", candidate.originalEvent.id, candidate.replacementEvent.id].join(":"),
        freshEventIds: input.seenCardJourneyEventIds.has(candidate.replacementEvent.id)
          ? [] : [candidate.replacementEvent.id],
      },
      publicCardEffectFrame: effectFrame,
    },
  };
}

export function publicJudgementReplacementRevealIdentity(input: {
  candidate: PublicNecromancyJudgementFrameCandidate | null;
  action: PublicCardDisplayAction | null;
  cursorEventId?: string | null;
}) {
  const candidate = input.candidate;
  if (!candidate || !input.action || input.cursorEventId !== candidate.replacementEvent.id) return null;
  return { eventId: candidate.replacementEvent.id, physicalCardId: candidate.replacementCard.id };
}

export function publicJudgementReplacementTimerIdentity(input: {
  activeEventId: string;
  candidate: PublicNecromancyJudgementFrameCandidate | null;
  action: PublicCardDisplayAction | null;
  roomCode: string;
  viewerId: string;
}) {
  const ownsTimer = publicJudgementReplacementOwnsActiveTimer({
    activeEventId: input.activeEventId,
    replacementEventId: input.candidate?.replacementEvent.id,
    selectedActionEventId: input.action?.rootEventId,
    hasVerifiedCandidate: Boolean(input.candidate && input.action),
  });
  return ownsTimer && input.candidate
    ? `${input.activeEventId}|${input.candidate.replacementCard.id}|${input.roomCode}|${input.viewerId}`
    : "";
}

export function publicJudgementReplacementRuntime(input: PublicNecromancyJudgementRuntimeInput & {
  activeEventId: string;
}) {
  const frame = publicNecromancyJudgementFrameForCursor(input);
  return {
    frame,
    revealContext: {
      roomCode: input.roomCode,
      viewerId: input.viewerId,
      timeline: input.timeline,
      replacementReveal: publicJudgementReplacementRevealIdentity({
        candidate: frame.candidate,
        action: frame.action,
        cursorEventId: input.cursorEventId,
      }),
    },
    activeTimerIdentity: publicJudgementReplacementTimerIdentity({
      activeEventId: input.activeEventId,
      candidate: frame.candidate,
      action: frame.action,
      roomCode: input.roomCode,
      viewerId: input.viewerId,
    }),
  };
}

export function publicJudgementPresentationForCursor(input: {
  timeline: readonly GameEvent[];
  presentations: readonly PublicJudgementPresentation[];
  cursorEventId?: string | null;
}) {
  const cursor = input.cursorEventId
    ? { eventId: input.cursorEventId, order: publicSequenceForEvent(input.timeline, input.cursorEventId) }
    : null;
  return publicJudgementPresentationAtCursor(input.presentations, cursor);
}

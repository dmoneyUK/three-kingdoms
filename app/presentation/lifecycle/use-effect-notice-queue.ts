import { useEffect, type Dispatch, type SetStateAction } from "react";
import { publicH4Copy } from "../../../game/public-h4-copy";
import type { Player } from "../../components/game/player-types";
import { diaoChanNoticeMatchesEvent, verifiedLustCostFrameForEvent } from "../proofs/hero-skill-proofs";
import type { PresentationSnapshotDiaoChanSkillNotice, PresentationSnapshotPublicCardEffect } from "../../../game/presentation-snapshot";
import type { GameEvent } from "../../room-session/room-contracts";
import type { EffectNoticeQueueEntry } from "../../effect-notice-queue";

type PublicMessageEvent = Extract<GameEvent, { type: "message" }>;

export type DiaoChanEffectNoticeAdmission = {
  seenEventId: string | null;
  notice: EffectNoticeQueueEntry | null;
};

export function diaoChanNoticeCopy(proof: PresentationSnapshotDiaoChanSkillNotice, players: readonly Player[]) {
  const owner = players.find((player) => player.id === proof.sourceId && player.hero === "diao-chan");
  if (!owner) return null;
  if (proof.effectId === "diao_chan_lust" && proof.notice === "ACTIVATION") {
    const first = players.find((player) => player.id === proof.firstParticipantId);
    const second = players.find((player) => player.id === proof.secondParticipantId);
    const firstActor = players.find((player) => player.id === proof.firstActorId);
    if (!first || !second || !firstActor) return null;
    return { heading: "LUST", message: `Diao Chan used Lust: ${first.name} and ${second.name} enter a Duel. ${firstActor.name} plays Attack first.` };
  }
  if (proof.effectId === "diao_chan_lust" && proof.notice === "DUEL_RESULT") {
    const failed = players.find((player) => player.id === proof.failedPlayerId);
    const damageSource = players.find((player) => player.id === proof.damageSourceId);
    if (!failed || !damageSource) return null;
    return { heading: "LUST · RESULT", message: proof.damageAmount === 0
      ? `${failed.name} failed to play Attack; Duel damage was prevented.`
      : `${failed.name} failed to play Attack; ${proof.damageAmount} Duel damage from ${damageSource.name} applies.` };
  }
  if (proof.effectId === "diao_chan_beauty_outshining_moon" && proof.notice === "ACTIVATION") {
    return { heading: "BEAUTY", ...publicH4Copy([owner, " activated Beauty Outshining the Moon."]) };
  }
  if (proof.effectId === "diao_chan_beauty_outshining_moon" && proof.notice === "DRAWN" && proof.drawCount === 1) {
    return { heading: "BEAUTY", ...publicH4Copy([owner, " used Beauty and drew 1 card."]) };
  }
  return null;
}

/**
 * Admits only the current Diao Chan public-notice branch from GameRoom's
 * shared ingress. Seen-set mutation and queue merging remain with that owner.
 */
export function admitDiaoChanEffectNotice(input: {
  event: PublicMessageEvent;
  timeline: readonly GameEvent[];
  proofs: readonly PresentationSnapshotDiaoChanSkillNotice[];
  publicCardEffects: readonly PresentationSnapshotPublicCardEffect[];
  players: readonly Player[];
  seenEventIds: ReadonlySet<string>;
  roomCode: string;
  viewerId: string;
  lustFramePresentationBlocked: boolean;
}): DiaoChanEffectNoticeAdmission {
  const { event } = input;
  if (!event.id.trim() || input.timeline.filter((candidate) => candidate.id === event.id).length !== 1
    || input.seenEventIds.has(event.id)) return { seenEventId: null, notice: null };

  const matchingProofs = input.proofs.filter((proof) => proof.eventId === event.id);
  if (matchingProofs.length !== 1 || !diaoChanNoticeMatchesEvent(event.publicDiaoChanNotice, matchingProofs[0])) {
    return { seenEventId: null, notice: null };
  }

  const proof = matchingProofs[0];
  const linkedBeautyDrawExists = proof.effectId === "diao_chan_beauty_outshining_moon" && proof.notice === "ACTIVATION"
    && input.proofs.some((candidate) => {
      if (candidate.effectId !== "diao_chan_beauty_outshining_moon" || candidate.notice !== "DRAWN"
        || candidate.rootEventId !== proof.rootEventId || candidate.sourceId !== proof.sourceId) return false;
      const drawEvents = input.timeline.filter((candidateEvent) => candidateEvent.id === candidate.eventId);
      return drawEvents.length === 1 && drawEvents[0].type === "message"
        && diaoChanNoticeMatchesEvent(drawEvents[0].publicDiaoChanNotice, candidate);
    });
  if (linkedBeautyDrawExists) return { seenEventId: event.id, notice: null };

  const committedLustFrame = proof.effectId === "diao_chan_lust" && proof.notice === "ACTIVATION"
    && !input.lustFramePresentationBlocked
    ? verifiedLustCostFrameForEvent(input.timeline, input.proofs, input.publicCardEffects, input.players, event.id)
    : null;
  if (committedLustFrame) return { seenEventId: event.id, notice: null };

  const copy = diaoChanNoticeCopy(proof, input.players);
  if (!copy) return { seenEventId: null, notice: null };
  return {
    seenEventId: event.id,
    notice: {
      roomCode: input.roomCode,
      viewerId: input.viewerId,
      eventId: proof.effectId === "diao_chan_beauty_outshining_moon" ? proof.rootEventId : event.id,
      ...copy,
      exiting: false,
      ...(proof.effectId === "diao_chan_beauty_outshining_moon" ? {
        beautyRootEventId: proof.rootEventId,
        beautySourceId: proof.sourceId,
        beautyProofEventId: proof.eventId,
        beautyPhase: proof.notice,
      } : {}),
    },
  };
}

export function useEffectNoticeQueue(input: {
  effectNotice: EffectNoticeQueueEntry | null;
  roomCode: string;
  viewerId: string;
  effectNoticeDurationMs: number;
  effectNoticeExitMs: number;
  setEffectNotices: Dispatch<SetStateAction<EffectNoticeQueueEntry[]>>;
}) {
  const {
    effectNotice, roomCode, viewerId, effectNoticeDurationMs, effectNoticeExitMs, setEffectNotices,
  } = input;
  const effectNoticeEventId = effectNotice?.eventId ?? "";
  const effectNoticeProofEventId = effectNotice?.beautyProofEventId ?? effectNoticeEventId;
  const effectNoticeRoomCode = effectNotice?.roomCode ?? "";
  const effectNoticeViewerId = effectNotice?.viewerId ?? "";

  useEffect(() => {
    if (!effectNoticeEventId || !effectNoticeProofEventId) return;
    if (effectNoticeRoomCode !== roomCode || effectNoticeViewerId !== viewerId) return;
    const eventId = effectNoticeEventId;
    const proofEventId = effectNoticeProofEventId;
    const noticeRoomCode = effectNoticeRoomCode;
    const noticeViewerId = effectNoticeViewerId;
    const exitTimer = window.setTimeout(() => setEffectNotices((current) => current.map((notice) => notice.eventId === eventId
      && (notice.beautyProofEventId ?? notice.eventId) === proofEventId
      && notice.roomCode === noticeRoomCode && notice.viewerId === noticeViewerId ? { ...notice, exiting: true } : notice)),
    Math.max(0, effectNoticeDurationMs - effectNoticeExitMs));
    const removeTimer = window.setTimeout(() => setEffectNotices((current) => current[0]?.eventId === eventId
      && (current[0]?.beautyProofEventId ?? current[0]?.eventId) === proofEventId
      && current[0]?.roomCode === noticeRoomCode && current[0]?.viewerId === noticeViewerId ? current.slice(1) : current), effectNoticeDurationMs);
    return () => { window.clearTimeout(exitTimer); window.clearTimeout(removeTimer); };
  }, [effectNoticeEventId, effectNoticeProofEventId, effectNoticeRoomCode, effectNoticeViewerId, roomCode, viewerId,
    effectNoticeDurationMs, effectNoticeExitMs, setEffectNotices]);
}

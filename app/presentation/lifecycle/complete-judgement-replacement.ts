import type { Dispatch, SetStateAction } from "react";
import { publicCardRevealCompletionFromCommittedEvent, publicJudgementReplacementRevealCompletion, type PublicCardRevealCompletion } from "../../public-judgement-transition";
import type { GameEvent } from "../../room-session/room-contracts";
import type { PublicPresentationEvent } from "../../../game/presentation-semantics";

export function completePublicCardRevealAndRetireReplacement(input: {
  context: {
    roomCode: string;
    viewerId: string;
    timeline: readonly GameEvent[];
    replacementReveal: { eventId: string; physicalCardId: string } | null;
  };
  sourceEventId: string;
  physicalCardId: string;
  setCompletedPublicCardReveals: Dispatch<SetStateAction<PublicCardRevealCompletion[]>>;
  setQueuedPublicH4Facts: Dispatch<SetStateAction<Map<string, PublicPresentationEvent>>>;
  setPresentedEventIds: Dispatch<SetStateAction<Set<string>>>;
  setActiveEvent: Dispatch<SetStateAction<GameEvent | null>>;
  setEventQueue: Dispatch<SetStateAction<GameEvent[]>>;
}) {
  const { context, sourceEventId, physicalCardId } = input;
  const proof = publicCardRevealCompletionFromCommittedEvent({
    roomCode: context.roomCode,
    viewerId: context.viewerId,
    sourceEventId,
    physicalCardId,
    timeline: context.timeline,
  });
  if (!proof) return;
  input.setCompletedPublicCardReveals((current) => {
    if (current.some((item) => item.roomCode === proof.roomCode && item.viewerId === proof.viewerId
      && item.sourceEventId === proof.sourceEventId && item.physicalCardId === proof.physicalCardId)) return current;
    return [...current, proof].slice(-500);
  });
  const replacement = context.replacementReveal;
  const replacementCompletion = replacement && publicJudgementReplacementRevealCompletion({
    completions: [proof],
    roomCode: context.roomCode,
    viewerId: context.viewerId,
    eventId: replacement.eventId,
    physicalCardId: replacement.physicalCardId,
  });
  if (!replacementCompletion) return;
  const eventId = replacementCompletion.sourceEventId;
  input.setQueuedPublicH4Facts((current) => {
    if (!current.has(eventId)) return current;
    const next = new Map(current);
    next.delete(eventId);
    return next;
  });
  input.setPresentedEventIds((current) => current.has(eventId) ? current : new Set([...current, eventId]));
  input.setActiveEvent((current) => current?.id === eventId ? null : current);
  input.setEventQueue((current) => current.some((event) => event.id === eventId)
    ? current.filter((event) => event.id !== eventId) : current);
}

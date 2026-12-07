export type CanonicalTimerDescriptor = {
  timerKind: string;
  identity: string;
  dueAt: number;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function validDue(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function stableIdentity(...parts: unknown[]): string | null {
  const normalized = parts.map((part) => typeof part === "string" ? part : "").filter(Boolean);
  if (!normalized.length) return null;
  const value = normalized.join(":");
  return value.length <= 256 ? value : null;
}

/**
 * Shared structural parser for the canonical pending timer. This does not
 * decide who is allowed to act; the route's fenced classifier owns that.
 */
export function canonicalPendingTimerDescriptor(pendingJson: string | null, allowedTimerKinds?: readonly string[]): CanonicalTimerDescriptor | null {
  if (!pendingJson) return null;
  let pending: Record<string, unknown> | null;
  try { pending = record(JSON.parse(pendingJson)); } catch { return null; }
  if (!pending) return null;

  if (pending.kind === "shared_response_window" || pending.kind === "negation_window") {
    const windowId = typeof pending.windowId === "string" ? pending.windowId : null;
    const settlement = record(pending.settlement);
    const dueAt = settlement && settlement.state === "CLAIMED" && validDue(settlement.leaseUntil)
      ? settlement.leaseUntil : pending.deadline;
    const descriptor = windowId && validDue(dueAt) ? { timerKind: pending.kind, identity: windowId, dueAt } : null;
    return descriptor && (!allowedTimerKinds || allowedTimerKinds.includes(descriptor.timerKind)) ? descriptor : null;
  }
  if (pending.kind === "discard_turn_handoff") {
    const descriptor = typeof pending.eventId === "string" && pending.eventId.length > 0 && validDue(pending.deadline)
      ? { timerKind: "discard_turn_handoff", identity: pending.eventId, dueAt: pending.deadline } : null;
    return descriptor && (!allowedTimerKinds || allowedTimerKinds.includes(descriptor.timerKind)) ? descriptor : null;
  }
  if (pending.kind === "harvest" && validDue(pending.completeAt)) {
    const progress = record(pending.participantProgress);
    const identity = stableIdentity(progress?.interactionId, pending.revealEventId,
      pending.sourceId, pending.actorId, progress?.currentParticipantId);
    const descriptor = identity ? { timerKind: "harvest_settlement", identity, dueAt: pending.completeAt } : null;
    return descriptor && (!allowedTimerKinds || allowedTimerKinds.includes(descriptor.timerKind)) ? descriptor : null;
  }
  if ((pending.kind === "dying" || pending.kind === "trigger" || pending.kind === "response") && validDue(pending.deadline)) {
    const sharedRescue = record(pending.sharedRescue);
    const identity = stableIdentity(pending.windowId, pending.resolutionId, pending.rootEventId,
      sharedRescue?.responseEventId, pending.readyAfterEventId, pending.kind,
      pending.actorId, pending.sourceId, pending.targetId, pending.resumePlayerId);
    const timerKind = pending.kind === "dying" ? "dying_deadline" : pending.kind;
    const descriptor = identity ? { timerKind, identity, dueAt: pending.deadline } : null;
    return descriptor && (!allowedTimerKinds || allowedTimerKinds.includes(descriptor.timerKind)) ? descriptor : null;
  }
  return null;
}

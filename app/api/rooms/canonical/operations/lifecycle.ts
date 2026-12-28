import { appendSequencedLogRecord } from "../../../../../game/public-log-sequence";
import type { CanonicalOperationInput, CanonicalSnapshot } from "../contracts";

export const CANONICAL_ROOM_IDLE_MS = 300_000;

/** Bind the existing idle-close history entry to the exact authorized room snapshot. */
export function bindCanonicalIdleExpiry(snapshot: CanonicalSnapshot, actorId: string, tokenHash: string,
  now: number, eventId: string): Extract<CanonicalOperationInput, { kind: "w14_idle_expiry" }> | null {
  const { room, players, protocol } = snapshot;
  const actor = players.find((player) => player.id === actorId && player.room_id === room.id && player.token_hash === tokenHash);
  const activity = room.last_activity_at !== null && room.last_activity_at > 0 ? room.last_activity_at : room.created_at;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active" || ![0, 1].includes(protocol.control.scheduler_initialized)
    || !["lobby", "playing"].includes(room.status) || room.phase === "resolving"
    || !Number.isSafeInteger(now) || now < CANONICAL_ROOM_IDLE_MS || !Number.isSafeInteger(activity)
    || activity > now - CANONICAL_ROOM_IDLE_MS || !/^[0-9a-f-]{36}$/.test(eventId)
    || !actor || !tokenHash || !(actor.controller_type === "human" && actor.is_test_player === 0
      || room.test_room === 1 && actor.controller_type === "test" && actor.is_test_player === 1)
    || players.some((player) => player.controller_type === "bot")
    || snapshot.work.length !== 0 || snapshot.scheduler !== null || snapshot.scratchCount !== 0) return null;
  try {
    const log: unknown = room.log_json === null ? [] : JSON.parse(room.log_json);
    if (!Array.isArray(log) || log.some((entry) => typeof entry !== "string")) return null;
    let resolutionId = eventId;
    for (let index = log.length - 1; index >= 0; index--) {
      const match = (log[index] as string).match(/^@(event|card|cards|history):(.*)$/);
      if (!match) continue;
      try {
        const record = JSON.parse(match[2]) as { resolutionId?: unknown };
        if (typeof record.resolutionId === "string") { resolutionId = record.resolutionId; break; }
      } catch { /* Legacy history entries have no resolution identity. */ }
    }
    const message = room.status === "lobby" ? "This room closes after five minutes with no activity."
      : "This game closes after five minutes with no game events.";
    const next = appendSequencedLogRecord(log, "@history:", {
      id: eventId, message, presentation: false, resolutionId, importance: "informational",
    });
    return { kind: "w14_idle_expiry", actorId, tokenHash, now, eventId, logJson: JSON.stringify(next) };
  } catch {
    return null;
  }
}

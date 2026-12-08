/** Internal structural proof shared by the canonical route and Bot Durable Object. */
export type CanonicalRoomStampInput = {
  id: string;
  code: string;
  status: string;
  phase?: string | null;
  turn_epoch?: number | null;
  turn_seat?: number | null;
  pending_json?: string | null;
};

/**
 * Hash only the canonical room fields used to detect a changed observation.
 * This value is internal and must never be included in diagnostics or clients.
 */
export async function canonicalRoomStamp(room: CanonicalRoomStampInput): Promise<string> {
  if (!room || typeof room.id !== "string" || typeof room.code !== "string" || typeof room.status !== "string") {
    throw new TypeError("canonical_room_identity_invalid");
  }
  const turnEpoch = Number.isSafeInteger(room.turn_epoch) ? room.turn_epoch! : null;
  const turnSeat = Number.isSafeInteger(room.turn_seat) ? room.turn_seat! : null;
  const canonical = JSON.stringify([
    room.id,
    room.code,
    room.status,
    room.phase ?? null,
    turnEpoch,
    turnSeat,
    room.pending_json ?? null,
  ]);
  const bytes = new TextEncoder().encode(canonical);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Stable internal reference for a legacy timer without a persisted ID. */
export async function canonicalTimerCheckpointRef(pendingJson: string, timerKind: string): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([pendingJson, timerKind]));
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

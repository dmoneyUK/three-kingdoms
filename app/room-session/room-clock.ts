export type RoomClockScope = Readonly<{
  epoch: number;
  instance: string;
  viewerId: string;
  generation: number;
}>;

export type RoomClockSnapshot = RoomClockScope & Readonly<{
  serverEpochMs: number;
  receivedMonotonicMs: number;
  rttMs: number;
  validity: "valid";
}>;

export function sampleRoomClock(
  scope: RoomClockScope,
  serverEpochMs: number,
  sentMonotonicMs: number,
  receivedMonotonicMs: number,
): RoomClockSnapshot | null {
  const rttMs = receivedMonotonicMs - sentMonotonicMs;
  if (!Number.isSafeInteger(serverEpochMs) || serverEpochMs < 0
    || !Number.isFinite(sentMonotonicMs) || sentMonotonicMs < 0
    || !Number.isFinite(rttMs) || rttMs < 0 || rttMs > 10_000) return null;
  return Object.freeze({ ...scope, serverEpochMs, receivedMonotonicMs, rttMs, validity: "valid" });
}

export function estimateRoomClock(sample: RoomClockSnapshot | null, monotonicNow: number, visible: boolean) {
  if (!sample || !visible) return null;
  const elapsed = monotonicNow - sample.receivedMonotonicMs;
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 30_000) return null;
  const lower = sample.serverEpochMs + elapsed;
  const upper = lower + sample.rttMs;
  return upper <= Number.MAX_SAFE_INTEGER ? { lower, upper } : null;
}

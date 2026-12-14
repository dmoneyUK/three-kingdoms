export const MIN_CLASSIC_PLAYERS = 4;
export const MAX_AVAILABLE_CLASSIC_PLAYERS = 6;
export const MAX_BOT_SEATS_PER_ROOM = 3;
export const MAX_TEST_BOT_SEATS_PER_ROOM = 4;
export const MAX_BOT_DEMO_ACTIVE_ROOMS = 8;

export function roomAvailabilityLimit(storedMaxPlayers: number): number {
  return Math.min(Math.max(0, Math.trunc(storedMaxPlayers)), MAX_AVAILABLE_CLASSIC_PLAYERS);
}

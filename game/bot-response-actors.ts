/**
 * Resolve Bot response candidates from the authoritative pending-window order.
 * Public projections may deliberately omit an actor for shared windows; the
 * server scheduler must use the stored priority/seat order instead of DOM or
 * database seat order.
 */

type WindowOrder = {
  kind: "negation_window" | "shared_response_window";
  eligiblePlayerIds?: readonly string[];
  seatOrderPlayerIds?: readonly string[];
  priorityPlayerIds?: readonly string[];
};

type ResponseActor = {
  id: string;
  alive: boolean | number;
  controller_type: string;
  is_test_player: boolean | number;
};

export function orderedEligibleBotResponseActorIds(
  pending: WindowOrder,
  players: readonly ResponseActor[],
  lockedPlayerIds: ReadonlySet<string> = new Set(),
) {
  const authoritativeOrder = pending.kind === "negation_window"
    ? pending.seatOrderPlayerIds ?? []
    : pending.priorityPlayerIds ?? [];
  const eligible = new Set(pending.eligiblePlayerIds ?? authoritativeOrder);
  const seen = new Set<string>();
  return authoritativeOrder.filter((playerId) => {
    if (seen.has(playerId) || !eligible.has(playerId) || lockedPlayerIds.has(playerId)) return false;
    seen.add(playerId);
    const player = players.find((candidate) => candidate.id === playerId);
    return Boolean(player && player.alive && player.controller_type === "bot" && !player.is_test_player);
  });
}

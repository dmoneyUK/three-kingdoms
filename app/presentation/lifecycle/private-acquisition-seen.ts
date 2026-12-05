import type { PrivateStealParticipantResult } from "../../room-session/room-contracts";

const seenPrivateStealResultScopes = new Set<string>();

export function privateStealParticipantScope(result: PrivateStealParticipantResult) {
  return [result.acquisitionKind === "RETALIATION" ? "wtk:private-acquisition-result:v1" : "wtk:private-steal-result:v1",
    result.roomCode, result.viewerId, result.settlementEventId, result.role, result.physicalCardId]
    .map((part) => encodeURIComponent(part)).join(":");
}

export function privateStealResultWasSeen(scope: string) {
  if (seenPrivateStealResultScopes.has(scope)) return true;
  try {
    if (typeof window === "undefined") return true;
    if (window.sessionStorage.getItem(scope) === "1") {
      seenPrivateStealResultScopes.add(scope);
      return true;
    }
  } catch { return true; }
  return false;
}

export function markPrivateStealResultSeen(scope: string) {
  seenPrivateStealResultScopes.add(scope);
  try { if (typeof window !== "undefined") window.sessionStorage.setItem(scope, "1"); }
  catch { /* A blocked session store must not prevent the settlement from resolving. */ }
}

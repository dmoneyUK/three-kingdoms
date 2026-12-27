import type { Room } from "./room-contracts";

export function localRoomReadCapability(room: Room | null): "v1" | "local-coherent" | undefined {
  if (typeof document === "undefined" || document.body?.dataset.wtkLocalRoomRead !== "v1") return undefined;
  if (room?.status === "lobby" && !room.isTestRoom && !room.isTestController) return "v1";
  if (room?.status !== "playing") return undefined;
  const window = room.presentationV2?.sharedResponseWindow ?? room.presentationSnapshot?.sharedResponseWindow;
  const root = room.presentationSnapshot?.rootAction;
  const influencingDodge = room.currentAction?.kind === "response" && room.currentAction.requirement === "dodge"
    && room.currentAction.actorId === room.meId && root?.semantics === "PROVEN" && root.action === "ATTACK"
    && root.targetId === room.meId && room.presentationSnapshot?.sharedResponseContributions?.some((proof) =>
      proof.semantics === "PROVEN" && proof.mode === "INFLUENCING_ATTACK" && proof.eventId === root.rootEventId
      && proof.requesterId === root.sourceId && proof.targetId === root.targetId);
  return window?.mode === "INFLUENCING_ATTACK" || influencingDodge ? "local-coherent" : undefined;
}

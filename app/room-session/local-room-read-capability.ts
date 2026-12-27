import type { Room } from "./room-contracts";

function localReadEnabled() {
  return typeof document !== "undefined" && document.body?.dataset.wtkLocalRoomRead === "v1";
}

export function isLocalDrawTwoNegation(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing") return false;
  const snapshot = room.presentationSnapshot;
  const scene = snapshot?.interaction;
  const chain = snapshot?.reactionChain;
  const rootCard = chain?.rootCard;
  const action = room.currentAction;
  return action?.kind === "response" && action.actorId === room.meId && Boolean(action.negationWindowId)
    && snapshot?.identity?.interactionId === chain?.interactionId
    && scene?.semantics === "PROVEN" && scene.stage === "NEGATION"
    && scene.interactionId === chain?.interactionId && scene.checkpointId === snapshot?.identity?.checkpointId
    && scene.presentationRevision === snapshot?.identity?.presentationRevision
    && chain?.semantics === "PROVEN" && Boolean(chain.interactionId && chain.frameId && snapshot?.identity?.checkpointId)
    && rootCard?.cardKind === "DrawTwo"
    && Boolean(rootCard.sourceId) && rootCard.sourceId === rootCard.targetId
    && rootCard.interactionId === chain.interactionId && rootCard.frameId === chain.frameId
    && scene.rootFrameId === chain.frameId && scene.activeFrameId === chain.frameId
    && scene.sourceId === rootCard.sourceId && scene.activeSourceId === rootCard.sourceId
    && scene.targetIds.length === 1 && scene.targetIds[0] === rootCard.targetId
    && scene.activeTargetIds.length === 1 && scene.activeTargetIds[0] === rootCard.targetId;
}

export function localRoomReadCapability(room: Room | null): "v1" | "local-coherent" | undefined {
  if (!localReadEnabled()) return undefined;
  if (room?.status === "lobby" && !room.isTestRoom && !room.isTestController) return "v1";
  if (room?.status !== "playing") return undefined;
  const window = room.presentationV2?.sharedResponseWindow ?? room.presentationSnapshot?.sharedResponseWindow;
  const root = room.presentationSnapshot?.rootAction;
  const influencingDodge = room.currentAction?.kind === "response" && room.currentAction.requirement === "dodge"
    && room.currentAction.actorId === room.meId && root?.semantics === "PROVEN" && root.action === "ATTACK"
    && root.targetId === room.meId && room.presentationSnapshot?.sharedResponseContributions?.some((proof) =>
      proof.semantics === "PROVEN" && proof.mode === "INFLUENCING_ATTACK" && proof.eventId === root.rootEventId
      && proof.requesterId === root.sourceId && proof.targetId === root.targetId);
  return window?.mode === "INFLUENCING_ATTACK" || influencingDodge || isLocalDrawTwoNegation(room) ? "local-coherent" : undefined;
}

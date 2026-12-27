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

/** The POST is only a hint. The scoped GET must supply the successor and clock. */
export function isLocalDrawTwoPostHint(current: Room | null, candidate: Room): boolean {
  return Boolean(current && isLocalDrawTwoNegation(current)
    && current.currentAction?.legalActions.some((action) => action === "respond" || action === "decline_response")
    && candidate.code === current.code && candidate.status === "playing"
    && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

export function isLocalDrawTwoSuccessor(current: Room | null, candidate: Room): boolean {
  if (!current || !isLocalDrawTwoNegation(current)) return false;
  const sourceId = current.presentationSnapshot?.reactionChain?.rootCard?.sourceId;
  return Boolean(sourceId && candidate.code === current.code && candidate.meId === current.meId
    && candidate.status === "playing" && candidate.actionRevision
    && candidate.actionRevision !== current.actionRevision
    && candidate.currentAction?.kind === "turn" && candidate.currentAction.actorId === sourceId);
}

export function isLocalJijiangDodge(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing") return false;
  const snapshot = room.presentationSnapshot;
  const root = snapshot?.rootAction;
  const action = room.currentAction;
  if (action?.kind !== "response" || action.requirement !== "dodge" || action.actorId !== room.meId
    || !action.legalActions.includes("respond") || !action.options?.some((option) => option.providerId === "card"
      && option.satisfies === "dodge" && !option.playedAs && option.selection?.eligibleCardIds.length)
    || root?.semantics !== "PROVEN" || root.action !== "ATTACK" || root.targetId !== room.meId
    || !root.sourceId || root.sourceId === root.targetId || !root.physicalActorId
    || !root.rootEventId || !root.interactionId || !root.rootFrameId
    || root.interactionId !== snapshot?.identity?.interactionId
    || root.checkpointId !== snapshot?.identity?.checkpointId) return false;
  const contributions = snapshot?.sharedResponseContributions?.filter((proof) => proof.eventId === root.rootEventId) ?? [];
  const proof = contributions[0];
  return contributions.length === 1 && proof.semantics === "PROVEN" && proof.mode === "INFLUENCING_ATTACK"
    && proof.effectiveKind === "Attack" && Boolean(proof.windowId) && proof.actorId === root.physicalActorId
    && proof.requesterId === root.sourceId && proof.targetId === root.targetId && proof.cardIds.length === 1;
}

export function isLocalJijiangDodgeSuccessor(current: Room | null, candidate: Room): boolean {
  if (!isLocalJijiangDodge(current) || !current) return false;
  const root = current.presentationSnapshot!.rootAction!;
  if (candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || candidate.currentAction?.kind !== "turn" || candidate.currentAction.actorId !== root.sourceId) return false;
  const responses = candidate.presentationSnapshot?.attackDodgeResponses?.filter((proof) => proof.rootEventId === root.rootEventId) ?? [];
  const proof = responses[0];
  return responses.length === 1 && proof.semantics === "PROVEN" && proof.counterRelation === "BLOCKS_TARGET_EFFECT"
    && proof.interactionId === root.interactionId && proof.rootFrameId === root.rootFrameId
    && proof.rootSourceId === root.sourceId && proof.targetId === root.targetId && proof.responseActorId === root.targetId
    && proof.rootCardKind === "Attack" && proof.responseCardKind === "Dodge"
    && !proof.entourage && proof.responsePhysicalCardKind === undefined && proof.responsePlayedAs === undefined
    && proof.responseConversionEffectId === undefined && Boolean(proof.responseEventId)
    && Boolean(proof.rootResolutionId) && proof.responseResolutionId === proof.rootResolutionId;
}

export function localRoomReadCapability(room: Room | null): "v1" | "local-coherent" | undefined {
  if (!localReadEnabled()) return undefined;
  if (room?.status === "lobby" && !room.isTestRoom && !room.isTestController) return "v1";
  if (room?.status !== "playing") return undefined;
  const window = room.presentationV2?.sharedResponseWindow ?? room.presentationSnapshot?.sharedResponseWindow;
  return window?.mode === "INFLUENCING_ATTACK" || isLocalJijiangDodge(room) || isLocalDrawTwoNegation(room) ? "local-coherent" : undefined;
}

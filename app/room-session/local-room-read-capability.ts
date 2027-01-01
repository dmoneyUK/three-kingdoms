import type { Room } from "./room-contracts";
import { isProvenBorrowedSwordAttackFollowUp } from "./borrowed-sword-follow-up";
import type { LocalAxeReadIntent, LocalBorrowedSwordReadIntent, LocalComposureReadIntent, LocalDeflectionReadIntent, LocalFanjianReadIntent, LocalGanglieReadIntent, LocalLuoshenReadIntent, LocalTargetPublicReadIntent, RoomSessionView } from "./room-command-gateway";
import { PRIVATE_HAND_REVEAL_DURATION_MS } from "../../game/private-hand.js";
import { privateProofWindowContains } from "../../game/room-safety.js";
import { cardDefinition } from "../../game/cards";
import { parsePublicPanFengDefeat } from "../../game/pan-feng-defeat";
import { normalizePublicSharedWindow, type PublicSharedResponseWindow } from "../../game/shared-response-presentation";
import { projectOathRecoveryCandidate, projectOathSimultaneousRootCandidate } from "../presentation/projection/group-harvest";
import { verifiedProdigalHealerCostFrameForEvent } from "../presentation/proofs/hero-skill-proofs";
import { skillEffectActionCandidate, skillEffectSettlementCandidate } from "../presentation/projection/settlement-candidates";

function localOathSource(room: Room | null): room is Room {
  if (!localReadEnabled() || room?.status !== "playing" || !room.meId
    || room.players.some(player => player.isBot || player.isTestPlayer && !(room.isTestRoom && room.isTestController))) return false;
  return room.players.some(player => player.id === room.meId && player.alive && player.seat === room.turnSeat);
}

function localOathWindow(room: Room | null) {
  if (!localOathSource(room) || room.phase !== "response") return null;
  const snapshot = room.presentationSnapshot, scene = snapshot?.interaction, scope = snapshot?.oathRecipientScope;
  const chain = snapshot?.reactionChain;
  if (!scene || scene.semantics !== "PROVEN" || !scope || scope.sourceId !== room.meId || scope.effectState !== "ACTIVE"
    || scope.activeFrameId !== scope.rootFrameId || !chain || chain.nodes.length !== 0) return null;
  return projectOathSimultaneousRootCandidate({ scope, chain, hasInteraction: true, stage: scene.stage,
    interactionId: scene.interactionId, rootFrameId: scene.rootFrameId, activeFrameId: scene.activeFrameId,
    checkpointId: scene.checkpointId, presentationRevision: scene.presentationRevision, sourceId: scene.sourceId,
    timeline: room.timelineHistory ?? room.timeline, players: room.players });
}

export function isLocalOathNegation(room: Room | null): boolean {
  return Boolean(localOathWindow(room));
}

function localOathRecovery(room: Room | null) {
  if (!localOathSource(room)) return null;
  const candidate = projectOathRecoveryCandidate({ snapshot: room.presentationSnapshot ?? null,
    timeline: room.timelineHistory ?? room.timeline, players: room.players });
  return candidate?.source.id === room.meId ? candidate : null;
}

function isLocalOathRecoveryRead(room: Room | null): boolean {
  return Boolean(room && ["response", "resolving"].includes(room.phase ?? "") && localOathRecovery(room));
}

/** A fresh read must carry the original root and the actual simultaneous recipients. */
export function isLocalOathSuccessor(current: Room | null, candidate: Room): boolean {
  if (!current || candidate.code !== current.code || candidate.meId !== current.meId || !candidate.actionRevision
    || candidate.actionRevision === current.actionRevision || !localOathSource(candidate)) return false;
  const window = localOathWindow(current), previous = localOathRecovery(current), after = localOathRecovery(candidate);
  if ((!window && !previous) || !after) return false;
  const scope = window?.scope;
  const recipientIds = scope?.recipientIds ?? previous!.recipientIds;
  if (after.recipientIds.length !== recipientIds.length || after.recipientIds.some(id => !recipientIds.includes(id))
    || after.root.id !== (scope?.rootEventId ?? previous!.root.id)
    || after.root.resolutionId !== (scope?.rootResolutionId ?? previous!.root.resolutionId)
    || after.fact.identity.interactionId !== (scope?.interactionId ?? previous!.fact.identity.interactionId)
    || after.fact.frameId !== (scope?.rootFrameId ?? previous!.fact.frameId)
    || previous && after.fact.eventId !== previous.fact.eventId) return false;
  if (["play", "play-struck"].includes(candidate.phase ?? "")) {
    return candidate.isMyTurn && candidate.currentAction?.kind === "turn" && candidate.currentAction.actorId === candidate.meId;
  }
  return isLocalOathRecoveryRead(candidate);
}

type LocalRendeIntent = {
  sourceId: string; targetId: string; cardIds: readonly string[]; handIds: readonly string[];
  hp: number; turnSeat: number; turnEpoch: number; phase: string;
};

/** Benevolence remains a CurrentAction-owned choice. Only the selected injured
 * Liu Bei, with two actual eligible hand cards, enters the local read path. */
export function isLocalRendeRead(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing" || !["play", "play-struck"].includes(room.phase ?? "")
    || !room.isMyTurn || !room.isMyAction || room.pending !== null || room.turnSeat === null
    || !room.actionRevision || !Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    || room.players.some(player => player.isBot)) return false;
  const source = room.players.find(player => player.id === room.meId && player.alive && player.hero === "liu-bei"
    && player.seat === room.turnSeat && (!player.isTestPlayer || room.isTestController) && typeof player.hp === "number" && player.hp > 0
    && typeof player.maxHp === "number" && player.hp < player.maxHp);
  const action = room.currentAction;
  const options = action?.triggerOptions?.filter(option => option.effectId === "liu_bei_rende") ?? [];
  const selection = options[0]?.selection;
  return Boolean(source && action?.version === 3 && action.kind === "turn" && action.actorId === source.id
    && action.legalActions.includes("trigger") && options.length === 1 && selection?.type === "cards"
    && selection.eligibleCardIds.length >= 2 && selection.targetIds?.some(id =>
      id !== source.id && room.players.some(player => player.id === id && player.alive)));
}

export function localRendePostIntent(current: Room | null, action: string, extra: Record<string, unknown>): LocalRendeIntent | null {
  if (!current || !isLocalRendeRead(current) || action !== "trigger" || extra.providerId !== "liu_bei_rende"
    || Object.keys(extra).some(key => !["providerId", "cardIds", "targetId"].includes(key))
    || !Array.isArray(extra.cardIds) || extra.cardIds.length !== 2 || typeof extra.targetId !== "string") return null;
  const source = current.players.find(player => player.id === current.meId);
  const target = current.players.find(player => player.id === extra.targetId && player.id !== current.meId && player.alive);
  const selection = current.currentAction?.triggerOptions?.find(option => option.effectId === "liu_bei_rende")?.selection;
  const ids: unknown[] = extra.cardIds;
  if (!source || typeof source.hp !== "number" || !target || selection?.type !== "cards"
    || !selection.targetIds?.includes(target.id) || new Set(ids).size !== 2
    || !ids.every((id): id is string => typeof id === "string" && selection.eligibleCardIds.includes(id)
      && current.myHand.filter(card => card.id === id).length === 1)) return null;
  return { sourceId: source.id, targetId: target.id, cardIds: [...ids], handIds: current.myHand.map(card => card.id),
    hp: source.hp, turnSeat: source.seat, turnEpoch: current.publicPresentationTurn!.epoch, phase: current.phase! };
}

/** The public outcome proves the count and recovery. Physical faces remain in
 * the recipient's private projection and never enter this public fact. */
function localRendeOutcome(room: Room, scope?: { sourceId: string; targetId: string; priorEvents: ReadonlySet<string> }, rootId?: string) {
  const facts = uniquePublicFacts(room);
  if (!facts) return null;
  const matches = facts.filter(fact => {
    const result = fact.committedOutcome, changes = result?.changes, transfer = changes?.[0], recovery = changes?.[1];
    return (!rootId || fact.eventId === rootId) && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "SKILL_USED"
      && fact.label === "Benevolence" && fact.effect?.kind === "skill_use" && Boolean(fact.eventId)
      && fact.rootEventId === fact.eventId && !fact.parentFrameId && Boolean(fact.actorId)
      && (!scope || fact.actorId === scope.sourceId && fact.affectedPlayerIds[1] === scope.targetId && !scope.priorEvents.has(fact.eventId))
      && fact.affectedPlayerIds.length === 2 && fact.affectedPlayerIds[0] === fact.actorId
      && fact.affectedPlayerIds[1] !== fact.actorId && result?.semantics === "PROVEN" && result.visibility === "PUBLIC"
      && result.eventId === fact.eventId && result.rootEventId === fact.eventId && result.frameId === fact.frameId
      && !result.parentFrameId && result.actorId === fact.actorId && result.category === fact.category
      && result.identity.interactionId === fact.identity.interactionId && result.identity.rootFrameId === fact.frameId
      && result.affectedPlayerIds.length === 2 && result.affectedPlayerIds[0] === fact.actorId
      && result.affectedPlayerIds[1] === fact.affectedPlayerIds[1]
      && result.source.kind === "skill" && result.source.label === "Benevolence" && changes?.length === 2
      && transfer?.kind === "CARD_TRANSFERRED" && transfer.fromPlayerId === fact.actorId
      && transfer.toPlayerId === fact.affectedPlayerIds[1] && transfer.amount === 2
      && transfer.fromZone === "HAND" && transfer.toZone === "HAND"
      && recovery?.kind === "HP_RECOVERED" && recovery.playerId === fact.actorId && recovery.amount === 1;
  });
  if (matches.length !== 1) return null;
  const fact = matches[0], events = (room.timelineHistory ?? room.timeline).filter(event => event.id === fact.eventId);
  const event = events[0], proof = event?.publicFact;
  if (events.length !== 1 || event.type !== "message" || event.presentation === false || event.privateToPlayerId
    || proof?.semantics !== "PROVEN" || proof.visibility !== "PUBLIC" || proof.category !== "SKILL_USED"
    || proof.rootEventId !== fact.eventId || proof.actorId !== fact.actorId || proof.interactionId !== fact.identity.interactionId
    || proof.frameId !== fact.frameId) return null;
  return { rootId: fact.eventId, interactionId: fact.identity.interactionId, frameId: fact.frameId,
    sourceId: fact.actorId!, targetId: fact.affectedPlayerIds[1] };
}

/** Validate a recipient's own receipts in their own view, never in the giver's. */
export function isLocalRendeRecipientRead(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing" || !room.meId || typeof room.serverNow !== "number"
    || !Number.isSafeInteger(room.serverNow)
    || room.players.some(player => player.isBot)) return false;
  const now = room.serverNow;
  const timeline = room.timelineHistory ?? room.timeline;
  const liveRoots = new Set(timeline.flatMap(event => {
    if (event.type !== "card" || event.action !== "gain" || event.privateToPlayerId !== room.meId) return [];
    const receipt = event.privateHandTransfer;
    return receipt?.semantics === "PRIVATE_PROVEN" && receipt.recipientId === room.meId && receipt.rootEventId
      && privateProofWindowContains({ lower: now, upper: now }, receipt.committedAt, receipt.revealUntil, PRIVATE_HAND_REVEAL_DURATION_MS)
      && now < receipt.revealUntil ? [receipt.rootEventId] : [];
  }));
  const outcomes = [...liveRoots].flatMap(rootId => {
    const outcome = localRendeOutcome(room, undefined, rootId);
    return outcome?.targetId === room.meId ? [outcome] : [];
  });
  if (outcomes.length !== 1) return false;
  const outcome = outcomes[0];
  const source = room.players.find(player => player.id === outcome.sourceId && player.hero === "liu-bei" && player.alive
    && player.seat === room.turnSeat);
  if (!source || !room.players.some(player => player.id === room.meId && player.alive && (!player.isTestPlayer || room.isTestController))) return false;
  const arrivals = timeline.filter(event => event.type === "card" && event.action === "gain"
    && event.privateHandTransfer?.rootEventId === outcome.rootId);
  if (arrivals.length !== 2) return false;
  const ids = new Set<string>(), events = new Set<string>();
  let committedAt: number | undefined;
  for (const event of arrivals) {
    if (event.type !== "card" || event.presentation !== false || event.privateToPlayerId !== room.meId) return false;
    const receipt = event.privateHandTransfer;
    if (!receipt || receipt.semantics !== "PRIVATE_PROVEN" || receipt.transferId !== event.id || receipt.cardId !== event.card.id
      || receipt.recipientId !== room.meId || receipt.sourcePlayerId !== source.id || receipt.sourceZone !== "hand"
      || receipt.destinationZone !== "hand" || receipt.interactionId !== outcome.interactionId || receipt.frameId !== outcome.frameId
      || !privateProofWindowContains({ lower: now, upper: now }, receipt.committedAt, receipt.revealUntil, PRIVATE_HAND_REVEAL_DURATION_MS)
      || now >= receipt.revealUntil || committedAt !== undefined && committedAt !== receipt.committedAt
      || room.myHand.filter(card => card.id === event.card.id && card.kind === event.card.kind
        && card.suit === event.card.suit && card.rank === event.card.rank).length !== 1) return false;
    committedAt = receipt.committedAt;
    ids.add(event.card.id); events.add(event.id);
  }
  return ids.size === 2 && events.size === 2;
}

export function isLocalRendeSuccessor(current: Room, candidate: Room, intent: LocalRendeIntent): boolean {
  if (candidate.code !== current.code || candidate.meId !== intent.sourceId || candidate.status !== "playing"
    || candidate.phase !== intent.phase || !candidate.isMyTurn || !candidate.isMyAction || candidate.turnSeat !== intent.turnSeat
    || candidate.publicPresentationTurn?.epoch !== intent.turnEpoch || !candidate.actionRevision
    || candidate.actionRevision === current.actionRevision || candidate.currentAction?.kind !== "turn"
    || candidate.currentAction.actorId !== intent.sourceId) return false;
  const priorFacts = current.presentationSnapshot ? uniquePublicFacts(current) : [];
  if (!priorFacts) return false;
  const outcome = localRendeOutcome(candidate, { sourceId: intent.sourceId, targetId: intent.targetId,
    priorEvents: new Set(priorFacts.map(fact => fact.eventId)) });
  if (!outcome || outcome.sourceId !== intent.sourceId || outcome.targetId !== intent.targetId
    || (current.timelineHistory ?? current.timeline).some(event => event.id === outcome.rootId)
    || candidate.players.find(player => player.id === intent.sourceId)?.hp !== intent.hp + 1) return false;
  const remaining = intent.handIds.filter(id => !intent.cardIds.includes(id));
  return candidate.myHand.length === remaining.length && candidate.myHand.every((card, index) => card.id === remaining[index]);
}

export type LocalRetaliationReadIntent = { kind: "apply"; key: string } | { kind: "decline" };

// The subsequent turn can retire the presentation snapshot. Bind the persisted
// viewer-projected facts and the exact physical cards instead.
type LocalDauntlessDamageIntent = {
  kind: "damage";
  sourceId: string; targetId: string; targetHp: number; card: Room["myHand"][number];
  hand: Room["myHand"]; turnSeat: number; turnEpoch: number; priorIds: ReadonlySet<string>;
};
type LocalDauntlessEquipmentIntent = {
  kind: "equipment"; origin: NonNullable<NonNullable<Room["currentAction"]>["turnEndCostOrigin"]>;
  targetHp: number; card: Room["myHand"][number]; equipment: Room["myHand"]; hand: Room["myHand"];
  turnSeat: number; turnEpoch: number; priorIds: ReadonlySet<string>;
};
type LocalDauntlessIntent = LocalDauntlessDamageIntent | LocalDauntlessEquipmentIntent;

function sameDauntlessCard(a: Room["myHand"][number], b: Room["myHand"][number]) {
  return a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
}

function dauntlessEquipmentCost(room: Room, origin: LocalDauntlessEquipmentIntent["origin"]) {
  const timeline = room.timelineHistory ?? room.timeline;
  const costs = timeline.filter(event => event.id === origin.originEventId);
  const notices = timeline.filter(event => event.id === origin.triggerNoticeEventId);
  if (costs.length !== 1 || notices.length !== 1) return false;
  const cost = costs[0], notice = notices[0];
  if (cost.type !== "cards" || cost.action !== "discard" || cost.presentation === false || cost.privateToPlayerId
    || cost.resolutionId !== origin.rootResolutionId || cost.cards.length !== 1
    || cardDefinition(cost.cards[0].kind).category !== "basic" || cost.publicCardEffects?.length !== 1
    || notice.type !== "message" || notice.presentation === false || notice.privateToPlayerId
    || notice.resolutionId !== origin.rootResolutionId) return false;
  const proof = cost.publicCardEffects[0], material = proof?.materials?.[0];
  return proof?.semantics === "PROVEN" && proof.eventId === origin.originEventId
    && proof.effectId === "yue_jin_dauntless" && proof.effectClass === "COST"
    && proof.activationOwnerId === origin.sourceId && proof.targetId === origin.targetId
    && proof.outcome === "ACTIVATION_COST" && proof.source?.kind === "skill"
    && proof.source.providerId === "yue_jin_dauntless" && proof.source.label === "Dauntless"
    && (!proof.rootEventId || proof.rootEventId === origin.rootEventId)
    && (!proof.rootResolutionId || proof.rootResolutionId === origin.rootResolutionId)
    && Array.isArray(proof.materials) && proof.materials.length === 1 && material?.cardId === cost.cards[0].id
    && material.ownerId === origin.sourceId && material.fromZone === "HAND" && material.toZone === "DISCARD";
}

function localDauntlessEquipmentWindow(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.isMyAction
    || room.pending?.kind !== "trigger" || room.turnSeat === null || !room.actionRevision
    || !Number.isSafeInteger(room.publicPresentationTurn?.epoch) || room.players.some(player => player.isBot)) return null;
  const action = room.currentAction, origin = action?.turnEndCostOrigin, options = action?.triggerOptions;
  const selection = options?.[0]?.selection;
  if (!origin || origin.semantics !== "PROVEN" || origin.effectId !== "yue_jin_dauntless"
    || origin.targetId !== room.meId || origin.sourceId === origin.targetId || origin.rootEventId !== origin.originEventId
    || !origin.rootResolutionId || !origin.triggerNoticeEventId || action?.version !== 3 || action.kind !== "trigger"
    || action.actorId !== room.meId || action.triggerEvent !== "turn_end" || !action.legalActions.includes("trigger")
    || action.presentation?.readyAfterEventId !== origin.triggerNoticeEventId || options?.length !== 1
    || options[0].effectId !== "yue_jin_dauntless"
    || selection?.type !== "target_cards" || selection.targetId !== room.meId || selection.min !== 1 || selection.max !== 1) return null;
  const source = room.players.find(player => player.id === origin.sourceId && player.alive && player.hero === "yue-jin"
    && (!player.isTestPlayer || room.isTestController));
  const target = room.players.find(player => player.id === origin.targetId && player.alive && player.seat === room.turnSeat
    && (!player.isTestPlayer || room.isTestController));
  if (!source || !target || !Number.isSafeInteger(target.hp) || target.hp! <= 0 || !Array.isArray(target.equipmentCards)
    || !target.equipmentCards.length || new Set(target.equipmentCards.map(card => card.id)).size !== target.equipmentCards.length
    || new Set(room.myHand.map(card => card.id)).size !== room.myHand.length
    || room.myHand.some(card => target.equipmentCards.some(equipped => equipped.id === card.id))
    || new Set(selection.eligibleKeys).size !== selection.eligibleKeys.length
    || selection.eligibleKeys.length !== target.equipmentCards.length
    || !target.equipmentCards.every(card => selection.eligibleKeys.includes(card.id)) || !dauntlessEquipmentCost(room, origin)) return null;
  return { origin, source, target, selection };
}

export function isLocalDauntlessRead(room: Room | null): boolean {
  if (localDauntlessEquipmentWindow(room)) return true;
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.isMyAction
    || room.pending?.kind !== "trigger" || room.turnSeat === null || !room.actionRevision
    || !Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    || room.players.some(player => player.isBot)) return false;
  const source = room.players.find(player => player.id === room.meId && player.alive && player.hero === "yue-jin"
    && (!player.isTestPlayer || room.isTestController));
  const ending = room.players.find(player => player.seat === room.turnSeat && player.alive
    && (!player.isTestPlayer || room.isTestController));
  const action = room.currentAction, options = action?.triggerOptions;
  const selection = options?.[0]?.selection;
  return Boolean(source && ending && source.id !== ending.id && Number.isSafeInteger(ending.hp)
    && ending.hp! > 1 && Array.isArray(ending.equipmentCards) && ending.equipmentCards.length === 0
    && action?.version === 3 && action.kind === "trigger" && action.actorId === source.id
    && action.triggerEvent === "turn_end" && action.legalActions.includes("trigger")
    && options?.length === 1 && options[0].effectId === "yue_jin_dauntless"
    && selection?.type === "cards" && selection.min === 1 && selection.max === 1
    && selection.eligibleCardIds.some(id => room.myHand.some(card => card.id === id && cardDefinition(card.kind).category === "basic")));
}

export function localDauntlessPostIntent(current: Room, action: string, extra: Record<string, unknown>): LocalDauntlessIntent | null {
  const equipment = localDauntlessEquipmentWindow(current);
  if (equipment) {
    if (action !== "trigger" || extra.providerId !== "yue_jin_dauntless"
      || Object.keys(extra).some(key => !["providerId", "cardKeys"].includes(key))
      || !Array.isArray(extra.cardKeys) || extra.cardKeys.length !== 1
      || typeof extra.cardKeys[0] !== "string" || !equipment.selection.eligibleKeys.includes(extra.cardKeys[0])) return null;
    const selectedId = extra.cardKeys[0];
    const cards = equipment.target.equipmentCards.filter(card => card.id === selectedId);
    if (cards.length !== 1) return null;
    return { kind: "equipment", origin: equipment.origin, targetHp: equipment.target.hp!, card: cards[0],
      equipment: [...equipment.target.equipmentCards], hand: [...current.myHand], turnSeat: current.turnSeat!,
      turnEpoch: current.publicPresentationTurn!.epoch, priorIds: new Set((current.timelineHistory ?? current.timeline).map(event => event.id)) };
  }
  if (!isLocalDauntlessRead(current) || action !== "trigger" || extra.providerId !== "yue_jin_dauntless"
    || Object.keys(extra).some(key => !["providerId", "cardId", "cardIds"].includes(key))
    || "cardId" in extra && "cardIds" in extra) return null;
  const ids = Array.isArray(extra.cardIds) ? extra.cardIds : [extra.cardId];
  const selection = current.currentAction?.triggerOptions?.[0]?.selection;
  const source = current.players.find(player => player.id === current.meId);
  const target = current.players.find(player => player.seat === current.turnSeat);
  if (!source || !target || target.hp === null || current.turnSeat === null || selection?.type !== "cards"
    || ids.length !== 1 || typeof ids[0] !== "string" || !selection.eligibleCardIds.includes(ids[0])
    || new Set(current.myHand.map(card => card.id)).size !== current.myHand.length) return null;
  const cards = current.myHand.filter(card => card.id === ids[0]);
  if (cards.length !== 1 || cardDefinition(cards[0].kind).category !== "basic") return null;
  return { kind: "damage", sourceId: source.id, targetId: target.id, targetHp: target.hp, card: cards[0],
    hand: [...current.myHand], turnSeat: current.turnSeat, turnEpoch: current.publicPresentationTurn!.epoch,
    priorIds: new Set((current.timelineHistory ?? current.timeline).map(event => event.id)) };
}

function localDauntlessPaid(current: Room, candidate: Room, intent: LocalDauntlessDamageIntent): boolean {
  if (candidate.code !== current.code || candidate.meId !== intent.sourceId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision) return false;
  const target = candidate.players.find(player => player.id === intent.targetId && player.alive);
  const remaining = intent.hand.filter(card => card.id !== intent.card.id);
  const sameCard = (a: Room["myHand"][number], b: Room["myHand"][number]) =>
    a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
  if (!target || target.hp !== intent.targetHp - 1 || !Array.isArray(target.equipmentCards) || target.equipmentCards.length
    || candidate.myHand.length !== remaining.length || !candidate.myHand.every((card, index) => sameCard(card, remaining[index]))) return false;
  const timeline = candidate.timelineHistory ?? candidate.timeline;
  const costs = timeline.filter(event => event.type === "cards" && !intent.priorIds.has(event.id)
    && event.presentation !== false && !event.privateToPlayerId && event.action === "discard"
    && event.cards.length === 1 && sameCard(event.cards[0], intent.card)
    && event.publicCardEffects?.some(proof => proof.semantics === "PROVEN" && proof.eventId === event.id
      && proof.effectId === "yue_jin_dauntless" && proof.effectClass === "COST"
      && proof.activationOwnerId === intent.sourceId && proof.targetId === intent.targetId
      && proof.source?.kind === "skill" && proof.source.label === "Dauntless" && proof.source.providerId === "yue_jin_dauntless"
      && proof.outcome === "ACTIVATION_COST" && Array.isArray(proof.materials) && proof.materials.length === 1
      && proof.materials[0].cardId === intent.card.id && proof.materials[0].ownerId === intent.sourceId
      && proof.materials[0].fromZone === "HAND" && proof.materials[0].toZone === "DISCARD"));
  if (costs.length !== 1 || timeline.filter(event => event.id === costs[0].id).length !== 1) return false;
  const damages = timeline.filter(event => {
    const fact = event.publicFact, identity = fact?.committedIdentity, outcome = fact?.committedOutcome;
    const change = Array.isArray(outcome?.changes) ? outcome.changes[0] : null;
    return event.type === "message" && !intent.priorIds.has(event.id) && event.presentation !== false && !event.privateToPlayerId
      && fact?.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "DAMAGE_APPLIED"
      && fact.rootEventId === costs[0].id && fact.actorId === intent.sourceId && fact.affectedPlayerIds?.length === 1
      && fact.affectedPlayerIds[0] === intent.targetId && fact.label === "Dauntless" && fact.amount === 1
      && fact.effect?.kind === "damage_applied" && !fact.parentFrameId && Boolean(fact.frameId)
      && Boolean(identity?.interactionId && identity.interactionId === fact.interactionId && identity.rootFrameId === fact.frameId
        && identity.checkpointId && Number.isSafeInteger(identity.presentationRevision))
      && outcome?.source?.kind === "skill" && outcome.source.label === "Dauntless" && Array.isArray(outcome.changes) && outcome.changes.length === 1
      && change?.kind === "DAMAGE_APPLIED" && change.playerId === intent.targetId && change.amount === 1;
  });
  return damages.length === 1 && timeline.filter(event => event.id === damages[0].id).length === 1;
}

function localDauntlessEquipmentPaid(current: Room, candidate: Room, intent: LocalDauntlessEquipmentIntent, waiting = false): boolean {
  if (candidate.code !== current.code || candidate.meId !== intent.origin.targetId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || candidate.players.some(player => player.isBot)
    || !dauntlessEquipmentCost(candidate, intent.origin)) return false;
  const target = candidate.players.find(player => player.id === intent.origin.targetId && player.alive && player.seat === intent.turnSeat);
  const source = candidate.players.find(player => player.id === intent.origin.sourceId && player.alive && player.hero === "yue-jin");
  const remaining = intent.equipment.filter(card => card.id !== intent.card.id);
  if (!source || !target || target.hp !== intent.targetHp || !Array.isArray(target.equipmentCards)
    || target.equipmentCards.length !== remaining.length
    || !remaining.every(card => target.equipmentCards.filter(held => sameDauntlessCard(held, card)).length === 1)
    || candidate.myHand.length !== intent.hand.length
    || !candidate.myHand.every((card, index) => sameDauntlessCard(card, intent.hand[index]))) return false;
  const timeline = candidate.timelineHistory ?? candidate.timeline;
  const candidates = timeline.filter(event => !intent.priorIds.has(event.id) && Array.isArray(event.publicCardEffects) && event.publicCardEffects.some(proof =>
    proof?.effectId === "yue_jin_dauntless" && proof.effectClass === "EFFECT"
    && proof.activationOwnerId === intent.origin.sourceId && proof.targetId === intent.origin.targetId));
  if (candidates.length !== 1) return false;
  const effects = candidates.filter(event => {
    if (event.type !== "cards" || intent.priorIds.has(event.id) || event.action !== "discard"
      || event.presentation === false || event.privateToPlayerId
      || event.cards.length !== 1 || !sameDauntlessCard(event.cards[0], intent.card)
      || event.publicCardEffects?.length !== 1) return false;
    const proof = event.publicCardEffects[0], material = proof?.materials?.[0];
    // Before the W13 ACK the server deliberately removes these links. This
    // shape can hold the old view during resolving, never publish a result.
    const linked = event.resolutionId === intent.origin.rootResolutionId
      && proof?.activationEventId === intent.origin.originEventId
      && proof.rootEventId === intent.origin.rootEventId && proof.rootResolutionId === intent.origin.rootResolutionId;
    const awaitingAck = waiting && event.resolutionId === undefined && proof?.activationEventId === undefined
      && proof?.rootEventId === undefined && proof?.rootResolutionId === undefined;
    return proof?.semantics === "PROVEN" && proof.eventId === event.id && proof.effectId === "yue_jin_dauntless"
      && proof.effectClass === "EFFECT" && (linked || awaitingAck)
      && proof.activationOwnerId === intent.origin.sourceId && proof.targetId === intent.origin.targetId
      && proof.outcome === "DAMAGE_PREVENTED" && proof.source?.kind === "skill"
      && proof.source.providerId === "yue_jin_dauntless" && proof.source.label === "Dauntless"
      && Array.isArray(proof.materials) && proof.materials.length === 1 && material?.cardId === intent.card.id
      && material.ownerId === intent.origin.targetId && material.fromZone === "EQUIPMENT" && material.toZone === "DISCARD";
  });
  return effects.length === 1 && timeline.filter(event => event.id === effects[0].id).length === 1;
}

export function isLocalDauntlessPending(current: Room, candidate: Room, intent: LocalDauntlessIntent): boolean {
  // A turn-end checkpoint retains the ending seat in the room projection.
  return candidate.phase === "resolving" && candidate.turnSeat === intent.turnSeat
    && candidate.publicPresentationTurn?.epoch === intent.turnEpoch
    && (intent.kind === "equipment" ? localDauntlessEquipmentPaid(current, candidate, intent, true) : localDauntlessPaid(current, candidate, intent));
}

export function isLocalDauntlessSuccessor(current: Room, candidate: Room, intent: LocalDauntlessIntent): boolean {
  const next = candidate.players.find(player => player.alive && player.seat === candidate.turnSeat);
  return candidate.phase === "draw" && candidate.pending === null && candidate.currentAction?.kind === "turn"
    && Boolean(next && next.id !== (intent.kind === "equipment" ? intent.origin.targetId : intent.targetId)
      && candidate.currentAction.actorId === next.id)
    && candidate.publicPresentationTurn?.epoch === intent.turnEpoch + 1
    && (intent.kind === "equipment" ? localDauntlessEquipmentPaid(current, candidate, intent) : localDauntlessPaid(current, candidate, intent));
}

// The local Equilibrium slice covers one real Hand cost and one Equipment
// cost. CurrentAction owns selection; the committed fact and private receipts
// independently prove the result of the atomic W05.
type LocalZhihengIntent = {
  sourceId: string; cards: readonly Room["myHand"][number][]; zones: readonly ("HAND" | "EQUIPMENT")[];
  hand: Room["myHand"]; equipment: Room["myHand"]; turnSeat: number; turnEpoch: number; phase: string;
};

function sameZhihengCard(a: Room["myHand"][number], b: Room["myHand"][number]) {
  return a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
}

export function isLocalZhihengRead(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing" || !["play", "play-struck"].includes(room.phase ?? "")
    || !room.isMyTurn || !room.isMyAction || room.pending !== null || room.turnSeat === null
    || !room.actionRevision || !Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    || room.players.some(player => player.isBot || player.isTestPlayer && !room.isTestController)) return false;
  const source = room.players.find(player => player.id === room.meId && player.alive
    && player.hero === "sun-quan" && player.seat === room.turnSeat);
  const action = room.currentAction;
  const options = action?.triggerOptions?.filter(option => option.effectId === "sun_quan_zhiheng") ?? [];
  const selection = options[0]?.selection;
  return Boolean(source && Array.isArray(source.equipmentCards) && action?.version === 3
    && action.kind === "turn" && action.actorId === source.id && action.legalActions.includes("trigger")
    && options.length === 1 && selection?.type === "cards" && selection.min <= 2 && selection.max >= 2
    && room.myHand.some(card => selection.eligibleCardIds.includes(card.id))
    && source.equipmentCards.some(card => selection.eligibleCardIds.includes(card.id)));
}

export function localZhihengPostIntent(current: Room | null, action: string, extra: Record<string, unknown>): LocalZhihengIntent | null {
  if (!current || !isLocalZhihengRead(current) || action !== "trigger" || extra.providerId !== "sun_quan_zhiheng"
    || Object.keys(extra).some(key => !["providerId", "cardIds"].includes(key))
    || !Array.isArray(extra.cardIds) || extra.cardIds.length !== 2 || new Set(extra.cardIds).size !== 2) return null;
  const source = current.players.find(player => player.id === current.meId)!;
  const selection = current.currentAction?.triggerOptions?.find(option => option.effectId === "sun_quan_zhiheng")?.selection;
  if (selection?.type !== "cards" || !extra.cardIds.every((id): id is string => typeof id === "string"
    && selection.eligibleCardIds.includes(id))) return null;
  const hand = current.myHand, equipment = source.equipmentCards;
  const all = [...hand, ...equipment];
  if (new Set(all.map(card => card.id)).size !== all.length) return null;
  const cards = extra.cardIds.map(id => all.find(card => card.id === id));
  if (!cards.every((card): card is Room["myHand"][number] => Boolean(card))) return null;
  const zones = cards.map(card => hand.some(held => held.id === card.id) ? "HAND" as const : "EQUIPMENT" as const);
  if (new Set(zones).size !== 2) return null;
  return { sourceId: source.id, cards, zones, hand: [...hand], equipment: [...equipment],
    turnSeat: source.seat, turnEpoch: current.publicPresentationTurn!.epoch, phase: current.phase! };
}

export function isLocalZhihengSuccessor(current: Room, candidate: Room, intent: LocalZhihengIntent): boolean {
  const source = candidate.players.find(player => player.id === intent.sourceId);
  const action = candidate.currentAction;
  if (candidate.code !== current.code || candidate.meId !== intent.sourceId || candidate.status !== "playing"
    || candidate.phase !== intent.phase || candidate.turnSeat !== intent.turnSeat || !candidate.isMyTurn || !candidate.isMyAction
    || candidate.pending !== null || candidate.publicPresentationTurn?.epoch !== intent.turnEpoch
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || !Number.isSafeInteger(candidate.serverNow) || candidate.serverNow! < 0
    || !source?.alive || source.hero !== "sun-quan" || source.seat !== intent.turnSeat
    || action?.version !== 3 || action.kind !== "turn" || action.actorId !== intent.sourceId
    || action.triggerOptions?.some(option => option.effectId === "sun_quan_zhiheng")) return false;

  const facts = uniquePublicFacts(candidate), prior = uniquePublicFacts(current);
  if (!facts || !prior) return false;
  const matches = facts.filter(fact => {
    const result = fact.committedOutcome, changes = result?.changes;
    if (fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.category !== "SKILL_USED"
      || fact.label !== "Equilibrium" || fact.effect?.kind !== "skill_use" || !fact.rootEventId
      || fact.rootEventId === fact.eventId || !fact.frameId || fact.parentFrameId || fact.actorId !== intent.sourceId
      || fact.affectedPlayerIds.length !== 1 || fact.affectedPlayerIds[0] !== intent.sourceId
      || !result || result.semantics !== "PROVEN" || result.visibility !== "PUBLIC" || result.eventId !== fact.eventId
      || result.rootEventId !== fact.rootEventId || result.frameId !== fact.frameId || result.parentFrameId
      || result.actorId !== intent.sourceId || result.category !== fact.category
      || result.identity.interactionId !== fact.identity.interactionId || result.identity.rootFrameId !== fact.frameId
      || result.affectedPlayerIds.length !== 1 || result.affectedPlayerIds[0] !== intent.sourceId
      || result.source.kind !== "skill" || result.source.label !== "Equilibrium" || changes.length !== 3
      || prior.some(old => old.eventId === fact.eventId || old.rootEventId === fact.rootEventId)) return false;
    return intent.zones.every((zone, index) => {
      const change = changes[index];
      return change.kind === "CARD_DISCARDED" && change.playerId === intent.sourceId && change.amount === 1
        && change.fromZone === zone && change.toZone === "DISCARD";
    }) && changes[2].kind === "CARD_DRAWN" && changes[2].playerId === intent.sourceId
      && changes[2].amount === 2 && changes[2].fromZone === "DECK" && changes[2].toZone === "HAND";
  });
  if (matches.length !== 1) return false;
  const fact = matches[0], timeline = candidate.timelineHistory ?? candidate.timeline;
  const costs = timeline.filter(event => event.id === fact.rootEventId);
  const notices = timeline.filter(event => event.id === fact.eventId);
  const cost = costs[0], notice = notices[0], publicFact = notice?.publicFact;
  const identity = publicFact?.committedIdentity, resultIdentity = fact.committedOutcome?.identity;
  if (costs.length !== 1 || cost.type !== "cards" || cost.action !== "discard" || cost.presentation === false
    || cost.privateToPlayerId || cost.cards.length !== 2 || !cost.cards.every((card, index) => sameZhihengCard(card, intent.cards[index]))
    || notices.length !== 1 || notice.type !== "message" || notice.presentation === false || notice.privateToPlayerId
    || publicFact?.semantics !== "PROVEN" || publicFact.visibility !== "PUBLIC" || publicFact.category !== "SKILL_USED"
    || publicFact.label !== "Equilibrium" || publicFact.rootEventId !== cost.id || publicFact.actorId !== intent.sourceId
    || publicFact.frameId !== fact.frameId || publicFact.parentFrameId || publicFact.interactionId !== fact.identity.interactionId
    || !identity || !resultIdentity || identity.interactionId !== resultIdentity.interactionId
    || identity.rootFrameId !== resultIdentity.rootFrameId || identity.checkpointId !== resultIdentity.checkpointId
    || identity.presentationRevision !== resultIdentity.presentationRevision) return false;
  const proofs = cost.publicCardEffects?.filter(proof => proof.effectId === "sun_quan_zhiheng") ?? [];
  const proof = proofs[0];
  if (proofs.length !== 1 || proof.semantics !== "PROVEN" || proof.eventId !== cost.id || proof.effectClass !== "COST"
    || proof.activationOwnerId !== intent.sourceId || proof.targetId !== undefined || proof.outcome !== "DRAW_COUNT_MATCHES_DISCARDED"
    || proof.source?.kind !== "skill" || proof.source.label !== "Equilibrium" || proof.source.providerId !== "sun_quan_zhiheng"
    || !Array.isArray(proof.materials) || proof.materials.length !== 2
    || !proof.materials.every((material, index) => material.cardId === intent.cards[index].id
      && material.ownerId === intent.sourceId && material.fromZone === intent.zones[index] && material.toZone === "DISCARD")) return false;

  const arrivals = timeline.filter(event => event.type === "card" && event.privateHandTransfer?.rootEventId === cost.id);
  if (arrivals.length !== 2 || new Set(arrivals.map(event => event.id)).size !== 2) return false;
  const drawnIds = new Set<string>();
  for (const event of arrivals) {
    if (event.type !== "card" || event.action !== "draw" || event.presentation !== false
      || event.privateToPlayerId !== intent.sourceId || event.drawPlayerId !== intent.sourceId) return false;
    const receipt = event.privateHandTransfer;
    if (!receipt || receipt.semantics !== "PRIVATE_PROVEN" || receipt.transferId !== event.id || receipt.cardId !== event.card.id
      || receipt.recipientId !== intent.sourceId || receipt.sourceZone !== "deck" || receipt.sourcePlayerId !== undefined
      || receipt.destinationZone !== "hand" || receipt.interactionId !== fact.identity.interactionId || receipt.frameId !== fact.frameId
      || !Number.isSafeInteger(receipt.committedAt) || receipt.committedAt < 0 || receipt.committedAt > candidate.serverNow!
      || !Number.isSafeInteger(receipt.revealUntil) || receipt.revealUntil - receipt.committedAt !== PRIVATE_HAND_REVEAL_DURATION_MS
      || drawnIds.has(event.card.id) || [...intent.hand, ...intent.equipment].some(card => card.id === event.card.id)
      || candidate.myHand.filter(card => sameZhihengCard(card, event.card)).length !== 1) return false;
    drawnIds.add(event.card.id);
  }
  const removed = new Set(intent.cards.map(card => card.id));
  const remainingHand = intent.hand.filter(card => !removed.has(card.id));
  const remainingEquipment = intent.equipment.filter(card => !removed.has(card.id));
  const sameSet = (actual: Room["myHand"], expected: Room["myHand"]) => actual.length === expected.length
    && new Set(actual.map(card => card.id)).size === actual.length
    && expected.every(card => actual.filter(other => sameZhihengCard(card, other)).length === 1);
  return sameSet(candidate.myHand.filter(card => !drawnIds.has(card.id)), remainingHand)
    && candidate.myHand.length === remainingHand.length + 2 && sameSet(source.equipmentCards, remainingEquipment);
}

type LocalBetrothmentIntent = {
  sourceId: string; targetId: string; cardIds: readonly string[]; handIds: readonly string[];
  sourceHp: number; sourceMaxHp: number; targetHp: number; targetMaxHp: number;
  turnSeat: number; turnEpoch: number; phase: string;
};

// CurrentAction supplies the eligible injured target and the two Hand choices.
// The public cost and recovery facts below establish the committed result only.
export function isLocalBetrothmentRead(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing" || !["play", "play-struck"].includes(room.phase ?? "")
    || !room.isMyTurn || !room.isMyAction || room.pending !== null || room.turnSeat === null
    || !room.actionRevision || !Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    || room.players.some(player => player.isBot)) return false;
  const source = room.players.find(player => player.id === room.meId && player.alive && player.hero === "sun-shangxiang"
    && player.seat === room.turnSeat && (!player.isTestPlayer || room.isTestController)
    && Number.isSafeInteger(player.hp) && Number.isSafeInteger(player.maxHp)
    && player.hp! > 0 && player.hp! <= player.maxHp!);
  const action = room.currentAction;
  const options = action?.triggerOptions?.filter(option => option.effectId === "sun_shangxiang_betrothment") ?? [];
  const selection = options[0]?.selection;
  return Boolean(source && action?.version === 3 && action.kind === "turn" && action.actorId === source.id
    && action.legalActions.includes("trigger") && options.length === 1 && selection?.type === "cards"
    && selection.min === 2 && selection.max === 2 && selection.eligibleCardIds.length >= 2
    && selection.targetIds?.some(id => id !== source.id && room.players.some(player => player.id === id
      && player.alive && Number.isSafeInteger(player.hp) && Number.isSafeInteger(player.maxHp)
      && player.hp! > 0 && player.hp! < player.maxHp!)));
}

export function localBetrothmentPostIntent(current: Room | null, action: string, extra: Record<string, unknown>): LocalBetrothmentIntent | null {
  if (!current || !isLocalBetrothmentRead(current) || action !== "trigger"
    || extra.providerId !== "sun_shangxiang_betrothment"
    || Object.keys(extra).some(key => !["providerId", "cardIds", "targetId"].includes(key))
    || !Array.isArray(extra.cardIds) || extra.cardIds.length !== 2 || typeof extra.targetId !== "string") return null;
  const source = current.players.find(player => player.id === current.meId);
  const target = current.players.find(player => player.id === extra.targetId && player.id !== current.meId && player.alive);
  const selection = current.currentAction?.triggerOptions?.find(option => option.effectId === "sun_shangxiang_betrothment")?.selection;
  const ids: unknown[] = extra.cardIds;
  if (!source || !target || source.hp === null || source.maxHp === null || target.hp === null || target.maxHp === null
    || target.hp <= 0 || target.hp >= target.maxHp || selection?.type !== "cards" || !selection.targetIds?.includes(target.id)
    || new Set(current.myHand.map(card => card.id)).size !== current.myHand.length
    || new Set(ids).size !== 2 || !ids.every((id): id is string => typeof id === "string"
      && selection.eligibleCardIds.includes(id) && current.myHand.filter(card => card.id === id).length === 1)) return null;
  return { sourceId: source.id, targetId: target.id, cardIds: [...ids], handIds: current.myHand.map(card => card.id),
    sourceHp: source.hp, sourceMaxHp: source.maxHp, targetHp: target.hp, targetMaxHp: target.maxHp,
    turnSeat: source.seat, turnEpoch: current.publicPresentationTurn!.epoch, phase: current.phase! };
}

function localBetrothmentProof(current: Room, candidate: Room, intent: LocalBetrothmentIntent) {
  const facts = uniquePublicFacts(candidate), previous = uniquePublicFacts(current);
  if (!facts || !previous) return false;
  const sourceRecovery = intent.sourceHp < intent.sourceMaxHp ? 1 : 0;
  const matches = facts.filter(fact => {
    const result = fact.committedOutcome, changes = result?.changes;
    if (fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.category !== "SKILL_USED"
      || fact.label !== "Betrothment" || fact.effect?.kind !== "skill_use" || !fact.eventId || !fact.rootEventId
      || fact.rootEventId === fact.eventId || !fact.frameId || fact.parentFrameId || fact.actorId !== intent.sourceId
      || fact.affectedPlayerIds?.length !== 2 || fact.affectedPlayerIds[0] !== intent.sourceId || fact.affectedPlayerIds[1] !== intent.targetId
      || !result || result.semantics !== "PROVEN" || result.visibility !== "PUBLIC" || result.eventId !== fact.eventId
      || result.rootEventId !== fact.rootEventId || result.frameId !== fact.frameId || result.parentFrameId
      || result.actorId !== intent.sourceId || result.category !== fact.category
      || result.identity.interactionId !== fact.identity.interactionId || result.identity.rootFrameId !== fact.frameId
      || result.source.kind !== "skill" || result.source.label !== "Betrothment"
      || result.affectedPlayerIds.length !== 2 || result.affectedPlayerIds[0] !== intent.sourceId || result.affectedPlayerIds[1] !== intent.targetId
      || changes?.length !== (sourceRecovery ? 3 : 2)) return false;
    const cost = changes[0], target = changes[changes.length - 1], source = sourceRecovery ? changes[1] : null;
    return cost.kind === "CARD_DISCARDED" && cost.playerId === intent.sourceId && cost.amount === 2
      && cost.fromZone === "HAND" && cost.toZone === "DISCARD"
      && (!sourceRecovery || source?.kind === "HP_RECOVERED" && source.playerId === intent.sourceId && source.amount === 1)
      && target.kind === "HP_RECOVERED" && target.playerId === intent.targetId && target.amount === 1
      && !previous.some(old => old.eventId === fact.eventId || old.rootEventId === fact.rootEventId);
  });
  if (matches.length !== 1) return false;
  const fact = matches[0], timeline = candidate.timelineHistory ?? candidate.timeline;
  const outcomes = timeline.filter(event => event.id === fact.eventId);
  const notice = outcomes[0], publicFact = notice?.publicFact, identity = publicFact?.committedIdentity;
  if (outcomes.length !== 1 || notice.type !== "message" || notice.presentation === false || notice.privateToPlayerId
    || publicFact?.semantics !== "PROVEN" || publicFact.visibility !== "PUBLIC" || publicFact.category !== "SKILL_USED"
    || publicFact.label !== "Betrothment" || publicFact.rootEventId !== fact.rootEventId || publicFact.actorId !== intent.sourceId
    || publicFact.frameId !== fact.frameId || publicFact.parentFrameId || publicFact.interactionId !== fact.identity.interactionId
    || !identity || identity.interactionId !== fact.identity.interactionId || identity.rootFrameId !== fact.frameId
    || identity.checkpointId !== fact.committedOutcome?.identity.checkpointId
    || identity.presentationRevision !== fact.committedOutcome?.identity.presentationRevision) return false;
  const costs = timeline.filter(event => event.id === fact.rootEventId);
  const cost = costs[0];
  if (costs.length !== 1 || cost.type !== "cards" || cost.action !== "discard" || cost.presentation === false
    || cost.privateToPlayerId || cost.cards.length !== 2 || cost.cards.some((card, index) => card.id !== intent.cardIds[index])) return false;
  const proofs = cost.publicCardEffects?.filter(proof => proof.effectId === "sun_shangxiang_betrothment") ?? [];
  const proof = proofs[0];
  return proofs.length === 1 && proof.semantics === "PROVEN" && proof.eventId === cost.id && proof.effectClass === "COST"
    && proof.activationOwnerId === intent.sourceId && proof.targetId === intent.targetId
    && proof.source?.kind === "skill" && proof.source.label === "Betrothment" && proof.source.providerId === "sun_shangxiang_betrothment"
    && proof.outcome === (sourceRecovery ? "SOURCE_AND_TARGET_RECOVERED" : "TARGET_RECOVERED")
    && proof.materials.length === 2 && proof.materials.every((material, index) => material.cardId === intent.cardIds[index]
      && material.ownerId === intent.sourceId && material.fromZone === "HAND" && material.toZone === "DISCARD");
}

function localBetrothmentPaid(current: Room, candidate: Room, intent: LocalBetrothmentIntent): boolean {
  const source = candidate.players.find(player => player.id === intent.sourceId);
  const target = candidate.players.find(player => player.id === intent.targetId);
  if (candidate.code !== current.code || candidate.meId !== intent.sourceId || candidate.status !== "playing"
    || candidate.publicPresentationTurn?.epoch !== intent.turnEpoch
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || !source?.alive || source.maxHp !== intent.sourceMaxHp || source.hp !== Math.min(intent.sourceHp + 1, intent.sourceMaxHp)
    || !target?.alive || target.maxHp !== intent.targetMaxHp || target.hp !== intent.targetHp + 1) return false;
  const remaining = intent.handIds.filter(id => !intent.cardIds.includes(id));
  return candidate.myHand.length === remaining.length && candidate.myHand.every((card, index) => card.id === remaining[index])
    && localBetrothmentProof(current, candidate, intent);
}

export function isLocalBetrothmentPending(current: Room, candidate: Room, intent: LocalBetrothmentIntent): boolean {
  // The paid checkpoint intentionally conceals the turn seat until it resumes.
  return candidate.phase === "resolving" && candidate.turnSeat === null && localBetrothmentPaid(current, candidate, intent);
}

export function isLocalBetrothmentSuccessor(current: Room, candidate: Room, intent: LocalBetrothmentIntent): boolean {
  return candidate.phase === intent.phase && candidate.turnSeat === intent.turnSeat && candidate.isMyTurn && candidate.isMyAction
    && candidate.pending === null && candidate.currentAction?.version === 3
    && candidate.currentAction.kind === "turn" && candidate.currentAction.actorId === intent.sourceId
    && localBetrothmentPaid(current, candidate, intent);
}

type LocalCommittedLossIntent = { effectId: "sun_shangxiang_daredevil" | "lu_xun_second_wind"; origin: NonNullable<NonNullable<Room["currentAction"]>["triggerOrigin"]> };

type LocalSelfSacrificeIntent = {
  rootId: string; interactionId: string; frameId: string; hp: number; handIds: readonly string[]; phase: string; turnSeat: number;
};

/** The active skill is authorized by CurrentAction, not by the public presentation. */
export function isLocalSelfSacrificeRead(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing" || !["play", "play-struck"].includes(room.phase ?? "")
    || !room.isMyTurn || !room.isMyAction || !room.actionRevision || room.turnSeat === null
    || room.players.some(player => player.isBot || player.isTestPlayer && !room.isTestRoom)) return false;
  const actor = room.players.find(player => player.id === room.meId && player.alive && player.hero === "huang-gai"
    && player.seat === room.turnSeat && typeof player.hp === "number" && player.hp > 1);
  const action = room.currentAction;
  return Boolean(actor && action?.kind === "turn" && action.actorId === actor.id && action.legalActions.includes("trigger")
    && action.triggerOptions?.filter(option => option.effectId === "huang_gai_kurou" && option.selection === null).length === 1);
}

function selfSacrificeFacts(room: Room) {
  const snapshot = room.presentationSnapshot;
  if (!snapshot) return null;
  const facts = [...snapshot.publicEventFacts, ...(snapshot.retainedPublicEventFacts ?? [])];
  const unique = new Map<string, typeof facts[number]>();
  for (const fact of facts) {
    if (!fact.eventId) return null;
    const prior = unique.get(fact.eventId);
    if (prior) {
      const scope = (item: typeof fact) => JSON.stringify([item.category, item.rootEventId, item.frameId,
        item.parentFrameId, item.actorId, item.affectedPlayerIds, item.label, item.effect,
        item.committedOutcome?.identity, item.committedOutcome?.source, item.committedOutcome?.changes]);
      if (scope(prior) !== scope(fact)) return null;
    } else unique.set(fact.eventId, fact);
  }
  return [...unique.values()];
}

function selfSacrificeRoot(room: Room) {
  const facts = selfSacrificeFacts(room);
  if (!facts) return null;
  const roots = facts.filter(fact => fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
    && Boolean(fact.eventId) && fact.category === "SKILL_USED" && fact.label === "Self Sacrifice" && fact.rootEventId === fact.eventId
    && fact.actorId === room.meId && fact.affectedPlayerIds?.length === 1 && fact.affectedPlayerIds[0] === room.meId
    && fact.effect?.kind === "skill_use" && !fact.parentFrameId
    && fact.committedOutcome?.semantics === "PROVEN" && fact.committedOutcome.visibility === "PUBLIC"
    && fact.committedOutcome.eventId === fact.eventId && fact.committedOutcome.rootEventId === fact.eventId
    && fact.committedOutcome.actorId === room.meId
    && fact.committedOutcome.frameId === fact.frameId && !fact.committedOutcome.parentFrameId
    && fact.frameId === fact.committedOutcome.identity.rootFrameId
    && fact.committedOutcome.source.kind === "skill" && fact.committedOutcome.source.label === "Self Sacrifice"
    && fact.committedOutcome.changes.length === 1 && fact.committedOutcome.changes[0].kind === "HP_COST_LOST"
    && fact.committedOutcome.changes[0].playerId === room.meId && fact.committedOutcome.changes[0].amount === 1);
  if (roots.length !== 1) return null;
  const root = roots[0];
  const events = (room.timelineHistory ?? room.timeline).filter(event => event.id === root.eventId);
  const event = events[0], fact = event?.publicFact;
  if (events.length !== 1 || event.type !== "message" || event.presentation === false || event.privateToPlayerId
    || fact?.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.category !== "SKILL_USED"
    || fact.label !== "Self Sacrifice" || fact.rootEventId !== root.eventId || fact.actorId !== room.meId
    || fact.interactionId !== root.committedOutcome?.identity.interactionId || fact.frameId !== root.committedOutcome?.identity.rootFrameId) return null;
  const identity = root.committedOutcome!.identity;
  return { rootId: root.eventId!, interactionId: identity.interactionId, frameId: identity.rootFrameId };
}

export function localSelfSacrificePostIntent(current: Room, candidate: Room, action: string, provider: unknown): LocalSelfSacrificeIntent | null {
  if (!isLocalSelfSacrificeRead(current) || action !== "trigger" || provider !== "huang_gai_kurou"
    || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision) return null;
  const root = selfSacrificeRoot(candidate), actor = current.players.find(player => player.id === current.meId);
  if (!root || typeof actor?.hp !== "number" || current.turnSeat === null || candidate.turnSeat !== current.turnSeat
    || candidate.players.find(player => player.id === current.meId)?.hp !== actor.hp - 1
    || (current.timelineHistory ?? current.timeline).some(event => event.id === root.rootId)) return null;
  return { ...root, hp: actor.hp, handIds: current.myHand.map(card => card.id), phase: current.phase!, turnSeat: current.turnSeat };
}

export function isLocalSelfSacrificePending(current: Room, candidate: Room, intent: LocalSelfSacrificeIntent): boolean {
  const root = selfSacrificeRoot(candidate);
  return candidate.code === current.code && candidate.meId === current.meId && candidate.status === "playing"
    && candidate.phase === "resolving" && candidate.turnSeat === intent.turnSeat
    && root?.rootId === intent.rootId && root.interactionId === intent.interactionId && root.frameId === intent.frameId
    && candidate.players.find(player => player.id === current.meId)?.hp === intent.hp - 1
    && candidate.myHand.length === intent.handIds.length
    && candidate.myHand.every((card, index) => card.id === intent.handIds[index]);
}

export function isLocalSelfSacrificeSuccessor(current: Room, candidate: Room, intent: LocalSelfSacrificeIntent): boolean {
  const root = selfSacrificeRoot(candidate), snapshot = candidate.presentationSnapshot;
  if (!root || !snapshot || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || candidate.phase !== intent.phase || !candidate.isMyTurn || !candidate.isMyAction || candidate.turnSeat !== intent.turnSeat
    || candidate.currentAction?.kind !== "turn" || candidate.currentAction.actorId !== current.meId
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || root.rootId !== intent.rootId || root.interactionId !== intent.interactionId || root.frameId !== intent.frameId
    || candidate.players.find(player => player.id === current.meId)?.hp !== intent.hp - 1) return false;
  const facts = selfSacrificeFacts(candidate);
  if (!facts) return false;
  const outcomes = facts.filter(fact => {
    const result = fact.committedOutcome, changes = result?.changes;
    return fact.eventId !== intent.rootId && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
      && fact.category === "SKILL_USED" && fact.label === "Self Sacrifice" && fact.rootEventId === intent.rootId
      && fact.actorId === current.meId && fact.affectedPlayerIds?.length === 1 && fact.affectedPlayerIds[0] === current.meId
      && result?.semantics === "PROVEN" && result.visibility === "PUBLIC" && result.eventId === fact.eventId
      && result.rootEventId === intent.rootId && result.frameId === intent.frameId && result.actorId === current.meId && !result.parentFrameId
      && result.identity.interactionId === intent.interactionId && result.identity.rootFrameId === intent.frameId
      && fact.frameId === intent.frameId && !fact.parentFrameId && result?.source.kind === "skill"
      && result.source.label === "Self Sacrifice" && changes?.length === 2
      && changes[0].kind === "HP_COST_LOST" && changes[0].playerId === current.meId && changes[0].amount === 1
      && changes[1].kind === "CARD_DRAWN" && changes[1].playerId === current.meId && (changes[1].amount === 1 || changes[1].amount === 2)
      && changes[1].fromZone === "DECK" && changes[1].toZone === "HAND";
  });
  if (outcomes.length !== 1) return false;
  const outcome = outcomes[0];
  const drawnCount = outcome.committedOutcome!.changes[1].amount;
  const publicEvents = (candidate.timelineHistory ?? candidate.timeline).filter(event => event.id === outcome.eventId
    && event.type === "message" && event.presentation !== false && !event.privateToPlayerId
    && event.publicFact?.rootEventId === intent.rootId && event.publicFact.interactionId === intent.interactionId
    && event.publicFact.frameId === intent.frameId);
  if (publicEvents.length !== 1) return false;
  const arrivals = (candidate.timelineHistory ?? candidate.timeline).filter(event => event.type === "card" && event.action === "draw"
    && event.presentation === false && event.privateToPlayerId === current.meId && event.privateHandTransfer?.rootEventId === intent.rootId
    && event.privateHandTransfer.interactionId === intent.interactionId && event.privateHandTransfer.frameId === intent.frameId);
  if (arrivals.length !== drawnCount) return false;
  const ids = new Set(arrivals.flatMap(event => {
    if (event.type !== "card") return [];
    const proof = event.privateHandTransfer;
    return proof?.semantics === "PRIVATE_PROVEN" && proof.transferId === event.id && proof.cardId === event.card.id
      && proof.recipientId === current.meId && proof.sourceZone === "deck" && proof.destinationZone === "hand"
      && Number.isSafeInteger(proof.committedAt) && proof.revealUntil === proof.committedAt + PRIVATE_HAND_REVEAL_DURATION_MS
      ? [event.card.id] : [];
  }));
  const handIds = new Set(candidate.myHand.map(card => card.id));
  return ids.size === drawnCount && handIds.size === candidate.myHand.length && handIds.size === intent.handIds.length + drawnCount
    && intent.handIds.every(id => handIds.has(id)) && [...ids].every(id => !intent.handIds.includes(id) && handIds.has(id));
}

function uniquePublicFacts(room: Room) {
  const snapshot = room.presentationSnapshot;
  if (!snapshot || !Array.isArray(snapshot.publicEventFacts)
    || (snapshot.retainedPublicEventFacts !== undefined && !Array.isArray(snapshot.retainedPublicEventFacts))) return null;
  const facts = [...snapshot.publicEventFacts, ...(snapshot.retainedPublicEventFacts ?? [])];
  const unique = new Map<string, typeof facts[number]>();
  for (const fact of facts) {
    const prior = unique.get(fact.eventId);
    if (prior) {
      const a = prior.identity, b = fact.identity;
      if (prior.category !== fact.category || prior.rootEventId !== fact.rootEventId || prior.frameId !== fact.frameId
        || prior.actorId !== fact.actorId || prior.parentFrameId !== fact.parentFrameId
        || JSON.stringify(prior.affectedPlayerIds) !== JSON.stringify(fact.affectedPlayerIds)
        || a?.interactionId !== b?.interactionId || a?.rootFrameId !== b?.rootFrameId
        || JSON.stringify(prior.committedOutcome) !== JSON.stringify(fact.committedOutcome)
        || JSON.stringify(prior.effect) !== JSON.stringify(fact.effect)) return null;
      continue;
    }
    unique.set(fact.eventId, fact);
  }
  return [...unique.values()];
}

type LocalProdigalHealerIntent = {
  cardId: string; targetId: string; targetHp: number; handIds: readonly string[]; phase: string; turnSeat: number;
};

/** CurrentAction owns the offered cost and target. This only opts into a local read. */
export function isLocalProdigalHealerRead(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing" || !["play", "play-struck"].includes(room.phase ?? "")
    || !room.isMyTurn || !room.isMyAction || !room.actionRevision || room.turnSeat === null
    || room.players.some(player => player.isBot || player.isTestPlayer && !room.isTestRoom)) return false;
  const actor = room.players.find(player => player.id === room.meId && player.alive
    && player.hero === "hua-tuo" && player.seat === room.turnSeat);
  const action = room.currentAction;
  const options = action?.triggerOptions?.filter(option => option.effectId === "hua_tuo_prodigal_healer");
  const selection = options?.length === 1 ? options[0].selection : null;
  return Boolean(actor && action?.kind === "turn" && action.actorId === actor.id && action.legalActions.includes("trigger")
    && selection?.type === "cards" && selection.min === 1 && selection.max === 1
    && selection.eligibleCardIds?.length && selection.targetIds?.length);
}

export function localProdigalHealerPostIntent(current: Room, action: string, extra: Record<string, unknown>): LocalProdigalHealerIntent | null {
  if (!isLocalProdigalHealerRead(current) || action !== "trigger" || extra.providerId !== "hua_tuo_prodigal_healer"
    || current.turnSeat === null) return null;
  const option = current.currentAction!.triggerOptions!.find(item => item.effectId === "hua_tuo_prodigal_healer");
  const selection = option?.selection;
  const cardId = typeof extra.cardId === "string" && !("cardIds" in extra) ? extra.cardId
    : !("cardId" in extra) && Array.isArray(extra.cardIds) && extra.cardIds.length === 1
      && typeof extra.cardIds[0] === "string" ? extra.cardIds[0] : null;
  const target = current.players.find(player => player.id === extra.targetId && player.alive
    && typeof player.hp === "number" && typeof player.maxHp === "number" && player.hp > 0 && player.hp < player.maxHp);
  // Lady Gan may open a separate private Prudence decision. Keep that path unchanged.
  if (selection?.type !== "cards" || !cardId || !selection.eligibleCardIds?.includes(cardId)
    || !current.myHand.some(card => card.id === cardId) || !target || target.hero === "lady-gan"
    || !selection.targetIds?.includes(target.id) || typeof target.hp !== "number") return null;
  return { cardId, targetId: target.id, targetHp: target.hp, handIds: current.myHand.map(card => card.id),
    phase: current.phase!, turnSeat: current.turnSeat };
}

// Bind the public cost and committed recovery to one root and frame. The
// selected physical card is checked against the original viewer's hand.
function prodigalHealerEvidence(current: Room, candidate: Room, intent: LocalProdigalHealerIntent) {
  if (candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || candidate.turnSeat !== intent.turnSeat || !candidate.actionRevision
    || candidate.actionRevision === current.actionRevision) return null;
  const snapshot = candidate.presentationSnapshot, facts = uniquePublicFacts(candidate);
  if (!snapshot || !facts) return null;
  const timeline = candidate.timelineHistory ?? candidate.timeline;
  const matches = facts.filter(fact => {
    const result = fact.committedOutcome, [cost, recovery] = result?.changes ?? [];
    return fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "SKILL_USED"
      && fact.label === "Prodigal Healer" && fact.effect?.kind === "skill_use" && fact.actorId === current.meId
      && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === intent.targetId
      && Boolean(fact.rootEventId && fact.frameId) && !fact.parentFrameId && fact.eventId !== fact.rootEventId
      && fact.identity.rootFrameId === fact.frameId && result?.semantics === "PROVEN" && result.visibility === "PUBLIC"
      && result.eventId === fact.eventId && result.rootEventId === fact.rootEventId && result.frameId === fact.frameId
      && !result.parentFrameId && result.actorId === current.meId && result.source.kind === "skill"
      && result.source.label === "Prodigal Healer" && result.identity.interactionId === fact.identity.interactionId
      && result.identity.rootFrameId === fact.frameId && result.changes.length === 2
      && cost?.kind === "CARD_DISCARDED" && cost.playerId === current.meId && cost.amount === 1
      && cost.fromZone === "HAND" && cost.toZone === "DISCARD" && recovery?.kind === "HP_RECOVERED"
      && recovery.playerId === intent.targetId && recovery.amount === 1;
  });
  if (matches.length !== 1) return null;
  const fact = matches[0];
  const cost = verifiedProdigalHealerCostFrameForEvent(timeline, snapshot.publicCardEffects, candidate.players, fact.rootEventId!);
  const notices = timeline.filter(event => event.id === fact.eventId);
  const notice = notices[0], raw = notice?.publicFact, identity = raw?.committedIdentity, result = fact.committedOutcome;
  const [rawCost, rawRecovery] = raw?.committedOutcome?.changes ?? [];
  if (!result || !identity || rawCost?.kind !== "CARD_DISCARDED" || rawCost.playerId !== current.meId
    || rawCost.amount !== 1 || rawCost.fromZone !== "HAND" || rawCost.toZone !== "DISCARD"
    || rawRecovery?.kind !== "HP_RECOVERED" || rawRecovery.playerId !== intent.targetId || rawRecovery.amount !== 1
    || raw?.committedOutcome?.changes?.length !== 2) return null;
  if (!cost || cost.owner.id !== current.meId || cost.target.id !== intent.targetId || cost.costCard.id !== intent.cardId
    || cost.effect.source?.kind !== "skill" || cost.effect.source.providerId !== "hua_tuo_prodigal_healer"
    || notices.length !== 1 || notice.type !== "message" || notice.presentation === false || notice.privateToPlayerId
    || notice.resolutionId !== cost.costEvent.resolutionId || raw?.semantics !== "PROVEN" || raw.visibility !== "PUBLIC"
    || raw.category !== "SKILL_USED" || raw.rootEventId !== fact.rootEventId || raw.frameId !== fact.frameId
    || raw.interactionId !== identity.interactionId || fact.identity.interactionId !== identity.interactionId
    || raw.actorId !== current.meId || raw.affectedPlayerIds?.length !== 1 || raw.affectedPlayerIds[0] !== intent.targetId
    || raw.committedOutcome?.source?.kind !== "skill" || raw.committedOutcome.source.label !== "Prodigal Healer"
    || identity.interactionId !== result.identity.interactionId || identity.rootFrameId !== result.identity.rootFrameId
    || identity.checkpointId !== result.identity.checkpointId || identity.presentationRevision !== result.identity.presentationRevision
    || (current.timelineHistory ?? current.timeline).some(event => event.id === fact.rootEventId || event.id === fact.eventId)) return null;
  const target = candidate.players.find(player => player.id === intent.targetId && player.alive);
  const handIds = candidate.myHand.map(card => card.id);
  if (target?.hp !== intent.targetHp + 1 || handIds.length !== intent.handIds.length - 1
    || new Set(handIds).size !== handIds.length || handIds.includes(intent.cardId)
    || !intent.handIds.filter(id => id !== intent.cardId).every(id => handIds.includes(id))) return null;
  return fact;
}

export function isLocalProdigalHealerPending(current: Room, candidate: Room, intent: LocalProdigalHealerIntent): boolean {
  return candidate.phase === "resolving" && Boolean(prodigalHealerEvidence(current, candidate, intent));
}

export function isLocalProdigalHealerSuccessor(current: Room, candidate: Room, intent: LocalProdigalHealerIntent): boolean {
  return candidate.phase === intent.phase && candidate.isMyTurn && candidate.isMyAction
    && candidate.currentAction?.kind === "turn" && candidate.currentAction.actorId === current.meId
    && Boolean(prodigalHealerEvidence(current, candidate, intent));
}

// Only the ordinary, physical red Attack and its committed damage establish
// this source-owned choice. Converted, nested and unproven roots stay legacy.
function triumphantDamage(room: Room, binding?: { rootId: string; interactionId: string; frameId: string }) {
  const facts = uniquePublicFacts(room);
  if (!facts) return null;
  const scene = room.presentationSnapshot?.interaction;
  const interactionId = binding?.interactionId ?? scene?.interactionId;
  const frameId = binding?.frameId ?? scene?.rootFrameId;
  if (!interactionId || !frameId) return null;
  const matches = facts.filter(fact => {
    const outcome = fact.committedOutcome, change = outcome?.changes[0];
    return fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "DAMAGE_APPLIED"
      && fact.identity.interactionId === interactionId && fact.frameId === frameId
      && (!binding || fact.rootEventId === binding.rootId)
      && fact.actorId === room.meId && fact.affectedPlayerIds.length === 1
      && room.players.some(player => player.id === fact.affectedPlayerIds[0] && player.hero === "huaxiong" && player.alive)
      && Boolean(fact.rootEventId && fact.frameId) && !fact.parentFrameId
      && outcome?.semantics === "PROVEN" && outcome.visibility === "PUBLIC" && outcome.eventId === fact.eventId
      && outcome.rootEventId === fact.rootEventId && outcome.frameId === fact.frameId && !outcome.parentFrameId
      && outcome.actorId === room.meId && outcome.source.kind === "damage" && outcome.source.cardKind === "Attack"
      && outcome.source.label === "Attack" && outcome.changes.length === 1 && change?.kind === "DAMAGE_APPLIED"
      && change.playerId === fact.affectedPlayerIds[0] && change.amount === 1;
  });
  if (matches.length !== 1) return null;
  const damage = matches[0], outcome = damage.committedOutcome!;
  const roots = (room.timelineHistory ?? room.timeline).filter(event => event.id === damage.rootEventId);
  const root = roots[0];
  if (roots.length !== 1 || root.type !== "card" || root.action !== "play" || root.presentation === false
    || root.privateToPlayerId || root.playedAs !== undefined || root.publicCardEffects?.length
    || root.card.kind !== "Attack" || !["♥", "♦"].includes(root.card.suit) || !root.resolutionId
    || damage.resolutionId && damage.resolutionId !== root.resolutionId) return null;
  const rootFacts = facts.filter(fact => fact.eventId === root.id && fact.category === "CARD_PLAYED"
    && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.rootEventId === root.id
    && fact.frameId === damage.frameId && !fact.parentFrameId && fact.actorId === room.meId
    && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === damage.affectedPlayerIds[0]
    && fact.identity.interactionId === outcome.identity.interactionId);
  if (rootFacts.length !== 1) return null;
  return { rootId: root.id, resolutionId: root.resolutionId, damageId: damage.eventId,
    interactionId: outcome.identity.interactionId, frameId: outcome.identity.rootFrameId,
    targetId: damage.affectedPlayerIds[0], cardId: root.card.id, suit: root.card.suit, rank: root.card.rank };
}

function localTriumphantChoice(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.isMyAction
    || room.players.some(player => player.isBot || player.isTestPlayer && !room.isTestRoom)
    || !room.players.some(player => player.id === room.meId && player.alive)) return null;
  const action = room.currentAction, scene = room.presentationSnapshot?.interaction;
  const option = action?.triggerOptions?.[0];
  if (action?.kind !== "trigger" || action.actorId !== room.meId || action.triggerEvent !== "damage_suffered"
    || !action.legalActions.includes("trigger") || action.triggerOptions?.length !== 1
    || option?.effectId !== "hua_xiong_triumphant" || option.selection?.type !== "choice"
    || option.selection.choices.filter(choice => choice.id === "recover").length !== 1
    || scene?.semantics !== "PROVEN" || scene.stage !== "DAMAGE" || !scene.rootFrameId
    || scene.activeFrameId !== scene.rootFrameId || scene.parentFrameId !== null
    || scene.activeSourceId !== room.meId || scene.activeResolverId !== room.meId || scene.decisionActorId !== room.meId) return null;
  const evidence = triumphantDamage(room);
  const noticeId = action.presentation?.readyAfterEventId;
  const notices = (room.timelineHistory ?? room.timeline).filter(event => event.id === noticeId);
  if (!evidence || scene.interactionId !== evidence.interactionId || scene.rootFrameId !== evidence.frameId
    || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== evidence.targetId
    || !action.presentation?.resolutionId || action.presentation.resolutionId !== evidence.resolutionId
    || notices.length !== 1 || notices[0].type !== "message" || notices[0].presentation === false
    || notices[0].privateToPlayerId || notices[0].resolutionId !== evidence.resolutionId) return null;
  return evidence;
}

export function isLocalTriumphantRead(room: Room | null): boolean {
  return Boolean(localTriumphantChoice(room));
}

export function isLocalTriumphantPostHint(current: Room | null, candidate: Room, action: string, provider: unknown, choice: unknown): boolean {
  return Boolean(current && localTriumphantChoice(current) && action === "trigger" && provider === "hua_xiong_triumphant"
    && choice === "recover" && candidate.code === current.code && candidate.status === "playing"
    && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

export function isLocalTriumphantSuccessor(current: Room | null, candidate: Room): boolean {
  const before = localTriumphantChoice(current);
  if (!current || !before || candidate.code !== current.code || candidate.meId !== current.meId
    || candidate.status !== "playing" || !["play", "play-struck"].includes(candidate.phase ?? "")
    || !candidate.isMyTurn || candidate.currentAction?.kind !== "turn" || candidate.currentAction.actorId !== current.meId
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision) return false;
  const after = triumphantDamage(candidate, before);
  if (!after || before.rootId !== after.rootId || before.resolutionId !== after.resolutionId || before.damageId !== after.damageId
    || before.interactionId !== after.interactionId || before.frameId !== after.frameId || before.targetId !== after.targetId
    || before.cardId !== after.cardId || before.suit !== after.suit || before.rank !== after.rank) return false;
  const facts = uniquePublicFacts(candidate);
  if (!facts) return false;
  const recoveries = facts.filter(fact => {
    const outcome = fact.committedOutcome, change = outcome?.changes[0];
    return fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "SKILL_USED"
      && fact.rootEventId === before.rootId && fact.frameId === before.frameId && !fact.parentFrameId
      && fact.actorId === current.meId && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === current.meId
      && fact.effect?.kind === "recover_player"
      && outcome?.semantics === "PROVEN" && outcome.visibility === "PUBLIC" && outcome.eventId === fact.eventId
      && outcome.rootEventId === before.rootId && outcome.frameId === before.frameId && !outcome.parentFrameId
      && outcome.identity.interactionId === before.interactionId && outcome.identity.rootFrameId === before.frameId
      && outcome.actorId === current.meId && outcome.changes.length === 1 && change?.kind === "HP_RECOVERED"
      && change.playerId === current.meId && change.amount === 1 && fact.eventId !== before.damageId
      // The H4 snapshot intentionally omits provider IDs. The committed public
      // timeline fact retains the typed effect identity for this exact event.
      && (candidate.timelineHistory ?? candidate.timeline).filter(event => {
        const publicFact = event.publicFact, identity = publicFact?.committedIdentity;
        return event.id === fact.eventId && event.type === "message" && event.effectNotice === true
          && event.presentation !== false && !event.privateToPlayerId && event.resolutionId === before.resolutionId
          && publicFact?.semantics === "PROVEN" && publicFact.visibility === "PUBLIC" && publicFact.category === "SKILL_USED"
          && publicFact.rootEventId === before.rootId && publicFact.actorId === current.meId
          && publicFact.frameId === before.frameId && !publicFact.parentFrameId
          && publicFact.effect?.kind === "recover_player" && publicFact.effect.effectId === "hua_xiong_triumphant"
          && identity?.interactionId === before.interactionId && identity.rootFrameId === before.frameId
          && identity.checkpointId === outcome.identity.checkpointId
          && identity.presentationRevision === outcome.identity.presentationRevision;
      }).length === 1;
  });
  return recoveries.length === 1;
}

// The legacy projection can request a protected read for this exact offered action.
// It cannot authorize a POST continuation without the protected origin below.
export function isLocalCommittedLossWindow(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.isMyAction
    || room.players.some(player => player.isBot || player.isTestPlayer && !room.isTestRoom)) return false;
  const action = room.currentAction, actor = room.players.find(player => player.id === room.meId && player.alive);
  if (!actor || action?.kind !== "trigger" || action.actorId !== actor.id || !action.legalActions.includes("trigger")
    || action.triggerOptions?.length !== 1 || action.triggerOptions[0].selection !== null) return false;
  const effect = action.triggerOptions[0].effectId;
  return actor.hero === "sun-shangxiang" && action.triggerEvent === "equipment_lost" && effect === "sun_shangxiang_daredevil"
    || actor.hero === "lu-xun" && action.triggerEvent === "hand_lost" && effect === "lu_xun_second_wind";
}

function committedLossEvidence(room: Room, origin: LocalCommittedLossIntent["origin"]) {
  const snapshot = room.presentationSnapshot;
  if (!snapshot || origin.semantics !== "PROVEN" || origin.count !== 1 || origin.affectedPlayerId !== room.meId
    || !origin.originEventId || !origin.triggerNoticeEventId || origin.originEventId === origin.triggerNoticeEventId) return null;
  const equipment = origin.event === "equipment_lost" && origin.lossZone === "equipment";
  const hand = origin.event === "hand_lost" && origin.lossZone === "hand";
  if (!equipment && !hand) return null;
  const facts = [...snapshot.publicEventFacts, ...(snapshot.retainedPublicEventFacts ?? [])].filter(fact => fact.eventId === origin.originEventId);
  if (facts.length !== 1) return null;
  const fact = facts[0], outcome = fact.committedOutcome, change = outcome?.changes[0];
  if (fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || !fact.rootEventId || !fact.identity?.interactionId
    || !fact.identity.rootFrameId || !outcome || outcome.semantics !== "PROVEN" || outcome.visibility !== "PUBLIC"
    || outcome.eventId !== fact.eventId || outcome.rootEventId !== fact.rootEventId
    || outcome.identity.interactionId !== fact.identity.interactionId || outcome.identity.rootFrameId !== fact.identity.rootFrameId
    || outcome.changes.length !== 1 || !change || change.amount !== 1) return null;
  const events = room.timelineHistory ?? room.timeline;
  const roots = events.filter(event => event.id === fact.rootEventId), settlements = events.filter(event => event.id === origin.originEventId);
  const notices = events.filter(event => event.id === origin.triggerNoticeEventId);
  const root = roots[0], settlement = settlements[0], notice = notices[0];
  if (roots.length !== 1 || settlements.length !== 1 || notices.length !== 1 || root.type !== "card" || root.action !== "play"
    || root.presentation === false || root.privateToPlayerId || !root.resolutionId || settlement.resolutionId !== root.resolutionId
    || settlement.presentation === false || settlement.privateToPlayerId || notice.presentation === false || notice.privateToPlayerId) return null;
  // Steal is also present in cardAcquisitionSettlements. Use its shared owner once.
  const proofs = (fact.category === "CARD_DISCARDED" ? snapshot.dismantleSettlements : snapshot.cardAcquisitionSettlements)
    .filter(proof => proof.eventId === origin.originEventId);
  if (proofs.length !== 1) return null;
  const proof = proofs[0];
  if (proof.semantics !== "PROVEN" || proof.rootEventId !== fact.rootEventId || proof.rootResolutionId !== root.resolutionId
    || proof.targetId !== room.meId || proof.sourceZone !== origin.lossZone || proof.affectedCardOwnerId !== room.meId
    || !proof.sourceId || !room.players.some(player => player.id === proof.sourceId)) return null;
  const discard = proof.outcome === "DISMANTLE_RESOLVED";
  const transfer = proof.outcome === "STEAL_RESOLVED" || proof.outcome === "RETALIATION_RESOLVED";
  if (discard ? !equipment || fact.category !== "CARD_DISCARDED" || change.kind !== "CARD_DISCARDED"
    || change.playerId !== room.meId || change.fromZone !== "EQUIPMENT" || change.toZone !== "DISCARD"
    : !transfer || fact.category !== (proof.outcome === "RETALIATION_RESOLVED" ? "SKILL_USED" : "CARD_TRANSFERRED")
      || change.kind !== "CARD_TRANSFERRED" || change.fromPlayerId !== room.meId || change.toPlayerId !== proof.sourceId
      || change.fromZone !== (equipment ? "EQUIPMENT" : "HAND") || change.toZone !== "HAND") return null;
  if (equipment) {
    const face = proof.affectedCardFace, owner = room.players.find(player => player.id === room.meId);
    if (!face?.id || !owner || owner.equipmentCards.some(card => card.id === face.id)) return null;
    if (discard && (settlement.type !== "card" || settlement.action !== "discard" || settlement.card.id !== face.id
      || settlement.card.kind !== face.kind || settlement.card.suit !== face.suit || settlement.card.rank !== face.rank)) return null;
  } else {
    const receipt = room.privateStealParticipantResult;
    if (!receipt || receipt.semantics !== "PRIVATE_PROVEN" || receipt.role !== "FORMER_OWNER" || receipt.roomCode !== room.code
      || receipt.viewerId !== room.meId || receipt.targetId !== room.meId || receipt.sourceId !== proof.sourceId
      || receipt.settlementEventId !== origin.originEventId || receipt.rootEventId !== fact.rootEventId
      || receipt.rootResolutionId !== root.resolutionId || receipt.sourceZone !== "hand" || receipt.physicalCardId !== receipt.card.id
      || room.myHand.some(card => card.id === receipt.physicalCardId)
      || (proof.outcome === "RETALIATION_RESOLVED" ? receipt.acquisitionKind !== "RETALIATION" : receipt.acquisitionKind !== "STEAL")) return null;
  }
  return { rootEventId: fact.rootEventId, rootResolutionId: root.resolutionId, interactionId: fact.identity.interactionId,
    rootFrameId: fact.identity.rootFrameId, sourceId: proof.sourceId, outcome: proof.outcome,
    physicalCardId: equipment ? proof.affectedCardFace!.id : room.privateStealParticipantResult!.physicalCardId };
}

export function localCommittedLossPostIntent(current: Room | null, action: string, provider: unknown, cardKeys: unknown): LocalCommittedLossIntent | null {
  if (!current || !isLocalCommittedLossWindow(current)) return null;
  const offered = current.currentAction!, origin = offered.triggerOrigin, effectId = offered.triggerOptions![0].effectId;
  if (!origin || offered.presentation?.readyAfterEventId !== origin.triggerNoticeEventId || !committedLossEvidence(current, origin)
    || cardKeys !== undefined && (!Array.isArray(cardKeys) || cardKeys.length !== 0)) return null;
  if (action === "trigger" && provider === effectId && offered.legalActions.includes("trigger")
    || action === "decline_trigger" && provider === undefined && offered.legalActions.includes("decline_trigger")) {
    return { effectId: effectId as LocalCommittedLossIntent["effectId"], origin };
  }
  return null;
}

export function isLocalCommittedLossSuccessor(current: Room | null, candidate: Room, intent: LocalCommittedLossIntent): boolean {
  if (!current || !isLocalCommittedLossWindow(current) || current.currentAction?.triggerOrigin?.originEventId !== intent.origin.originEventId
    || current.currentAction?.triggerOrigin?.triggerNoticeEventId !== intent.origin.triggerNoticeEventId
    || current.currentAction?.triggerOptions?.[0]?.effectId !== intent.effectId || candidate.code !== current.code
    || candidate.meId !== current.meId || candidate.status !== "playing" || candidate.phase === "resolving"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision || candidate.currentAction?.kind === "trigger") return false;
  const before = committedLossEvidence(current, intent.origin), after = committedLossEvidence(candidate, intent.origin);
  return Boolean(before && after && before.rootEventId === after.rootEventId && before.rootResolutionId === after.rootResolutionId
    && before.interactionId === after.interactionId && before.rootFrameId === after.rootFrameId
    && before.sourceId === after.sourceId && before.outcome === after.outcome && before.physicalCardId === after.physicalCardId);
}

/** Bind the offered Retaliation to one public, committed ordinary Attack hit. */
function localRetaliationChoice(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.isMyAction
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return null;
  const action = room.currentAction, snapshot = room.presentationSnapshot;
  const actor = room.players.find((player) => player.id === room.meId && player.alive && player.hero === "simayi");
  const options = action?.triggerOptions?.filter((option) => option.effectId === "sima_yi_fankui") ?? [];
  const selection = options[0]?.selection;
  if (!actor || !snapshot || action?.kind !== "trigger" || action.actorId !== actor.id
    || action.triggerEvent !== "damage_suffered" || !action.legalActions.includes("trigger")
    || options.length !== 1 || selection?.type !== "target_cards" || selection.min !== 1 || selection.max !== 1
    || !selection.eligibleKeys.length || new Set(selection.eligibleKeys).size !== selection.eligibleKeys.length) return null;
  const source = room.players.find((player) => player.id === selection.targetId && player.alive && player.id !== actor.id);
  if (!source) return null;
  const facts = [...snapshot.publicEventFacts, ...(snapshot.retainedPublicEventFacts ?? [])].filter((fact) => {
    const outcome = fact.committedOutcome, change = outcome?.changes[0];
    return fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "DAMAGE_APPLIED"
      && fact.actorId === source.id && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === actor.id
      && Boolean(fact.rootEventId && fact.identity.interactionId && fact.identity.rootFrameId)
      && fact.frameId === fact.identity.rootFrameId && outcome?.semantics === "PROVEN" && outcome.visibility === "PUBLIC"
      && outcome.eventId === fact.eventId && outcome.rootEventId === fact.rootEventId
      && outcome.identity.interactionId === fact.identity.interactionId && outcome.identity.rootFrameId === fact.identity.rootFrameId
      && outcome.source.kind === "damage" && outcome.source.cardKind === "Attack" && outcome.source.label === "Attack"
      && outcome.changes.length === 1 && change?.kind === "DAMAGE_APPLIED" && change.playerId === actor.id && change.amount === 1;
  });
  const scene = snapshot.interaction;
  const scoped = facts.filter((fact) => scene?.semantics === "PROVEN"
    && fact.identity.interactionId === scene.interactionId && fact.identity.rootFrameId === scene.rootFrameId);
  if (scoped.length !== 1) return null;
  const fact = scoped[0];
  const roots = (room.timelineHistory ?? room.timeline).filter((event) => event.id === fact.rootEventId);
  const root = roots[0];
  if (roots.length !== 1 || root.type !== "card" || root.action !== "play" || root.presentation === false
    || root.privateToPlayerId || root.playedAs !== undefined || root.card.kind !== "Attack"
    || !root.resolutionId || fact.resolutionId && fact.resolutionId !== root.resolutionId) return null;
  const keys = selection.eligibleKeys.map((key) => {
    const hand = /^hand:(0|[1-9][0-9]*)$/.exec(key);
    if (hand) return Number(hand[1]) < source.handCount ? { key, zone: "hand" as const, card: null } : null;
    const matches = [
      ...source.equipmentCards.map((card) => ({ key: card.id, zone: "equipment" as const, card })),
      ...source.judgementCards.map((card) => ({ key: card.id, zone: "judgement" as const, card })),
    ].filter((entry) => entry.key === key);
    return matches.length === 1 ? matches[0] : null;
  });
  if (keys.some((key) => !key)) return null;
  return { fact, source, actor, keys, rootResolutionId: root.resolutionId };
}

export function isLocalRetaliationRead(room: Room | null): boolean {
  return Boolean(localRetaliationChoice(room));
}

export function localRetaliationPostIntent(current: Room | null, action: string, provider: unknown, cardKeys: unknown): LocalRetaliationReadIntent | null {
  const choice = localRetaliationChoice(current);
  if (!choice || !current?.currentAction) return null;
  if (action === "decline_trigger" && provider === undefined && current.currentAction.legalActions.includes("decline_trigger")) return { kind: "decline" };
  if (action !== "trigger" || provider !== "sima_yi_fankui" || !Array.isArray(cardKeys) || cardKeys.length !== 1
    || typeof cardKeys[0] !== "string" || !choice.keys.some((entry) => entry?.key === cardKeys[0])) return null;
  return { kind: "apply", key: cardKeys[0] };
}

/** Only a clocked same-viewer GET may publish the selected transfer. */
export function isLocalRetaliationSuccessor(current: Room | null, candidate: Room, intent: LocalRetaliationReadIntent): boolean {
  const choice = localRetaliationChoice(current);
  if (!current || !choice || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision) return false;
  if (intent.kind === "decline") {
    return !(candidate.currentAction?.kind === "trigger" && candidate.currentAction.actorId === current.meId
      && candidate.currentAction.triggerOptions?.some((option) => option.effectId === "sima_yi_fankui"));
  }
  const selected = choice.keys.find((entry) => entry?.key === intent.key);
  if (!selected) return false;
  const proofs = candidate.presentationSnapshot?.cardAcquisitionSettlements.filter((proof) =>
    proof.semantics === "PROVEN" && proof.acquisitionKind === "RETALIATION" && proof.providerId === "sima_yi_fankui"
    && proof.rootEventId === choice.fact.rootEventId && proof.rootResolutionId === choice.rootResolutionId
    && proof.interactionId === choice.fact.identity.interactionId && proof.rootFrameId === choice.fact.identity.rootFrameId
    && proof.sourceId === choice.actor.id && proof.targetId === choice.source.id && proof.sourceZone === selected.zone
    && proof.outcome === "RETALIATION_RESOLVED" && proof.destinationZone === "hand" && proof.destinationOwnerId === choice.actor.id
    && proof.affectedCardOwnerId === (selected.zone === "judgement" ? null : choice.source.id)) ?? [];
  if (proofs.length !== 1) return false;
  const proof = proofs[0], sameCard = (card: { id: string; kind: string; suit: string; rank: string }) =>
    candidate.myHand.filter((hand) => hand.id === card.id && hand.kind === card.kind && hand.suit === card.suit && hand.rank === card.rank).length === 1;
  if (selected.card && (!proof.affectedCardFace || proof.affectedCardFace.id !== selected.card.id
    || proof.affectedCardFace.kind !== selected.card.kind || proof.affectedCardFace.suit !== selected.card.suit
    || proof.affectedCardFace.rank !== selected.card.rank || !sameCard(selected.card))) return false;
  const receipt = candidate.privateStealParticipantResult, legacy = candidate.privateStealResult;
  if (selected.zone === "hand" && (!receipt || receipt.acquisitionKind !== "RETALIATION" || receipt.role !== "TAKER"
    || receipt.roomCode !== current.code || receipt.viewerId !== current.meId || receipt.settlementEventId !== proof.eventId
    || receipt.rootEventId !== proof.rootEventId || receipt.rootResolutionId !== proof.rootResolutionId
    || receipt.sourceId !== choice.actor.id || receipt.targetId !== choice.source.id || !receipt.transferId
    || receipt.physicalCardId !== receipt.card.id || !sameCard(receipt.card)
    || !legacy || legacy.semantics !== "PRIVATE_PROVEN" || legacy.roomCode !== current.code
    || legacy.eventId !== proof.eventId || legacy.rootEventId !== proof.rootEventId
    || legacy.rootResolutionId !== proof.rootResolutionId || legacy.sourceId !== choice.actor.id
    || legacy.targetId !== choice.source.id || legacy.sourceZone !== "hand"
    || legacy.card.id !== receipt.card.id || legacy.card.kind !== receipt.card.kind
    || legacy.card.suit !== receipt.card.suit || legacy.card.rank !== receipt.card.rank)) return false;
  const arrivals = candidate.timeline.filter((event) => {
    if (event.type !== "card" || event.action !== "gain" || event.presentation !== false || event.privateToPlayerId !== current.meId) return false;
    const transfer = event.privateHandTransfer;
    return transfer?.semantics === "PRIVATE_PROVEN" && transfer.transferId === event.id && transfer.cardId === event.card.id
      && transfer.recipientId === current.meId && transfer.sourceZone === selected.zone && transfer.sourcePlayerId === choice.source.id
      && transfer.destinationZone === "hand" && transfer.rootEventId === proof.rootEventId && transfer.rootResolutionId === proof.rootResolutionId
      && (selected.zone !== "hand" || receipt?.transferId === event.id && receipt.physicalCardId === event.card.id) && sameCard(event.card);
  });
  return arrivals.length === 1;
}

function localReadEnabled() {
  return typeof document !== "undefined" && document.body?.dataset.wtkLocalRoomRead === "v1";
}

/** The server's target-card action and public root own this choice; hand keys stay opaque. */
function localTargetCardChoice(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response"
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return null;
  const action = room.currentAction, pending = room.pendingTargetCard;
  const snapshot = room.presentationSnapshot, scene = snapshot?.interaction, root = snapshot?.rootAction;
  const identity = snapshot?.identity, selection = action?.targetCardSelection;
  if (action?.kind !== "target_card" || action.actorId !== room.meId || !action.legalActions.includes("choose_target_card")
    || !pending || pending.actorId !== room.meId || pending.sourceId !== room.meId || pending.targetId === room.meId
    || pending.cardKind !== "Dismantle" && pending.cardKind !== "Steal"
    || !selection || selection.targetId !== pending.targetId || !selection.eligibleKeys.length
    || root?.semantics !== "PROVEN" || root.action !== "STRATAGEM" || root.cardKind !== pending.cardKind
    || root.sourceId !== room.meId || root.targetId !== pending.targetId || !root.rootEventId
    || !identity || root.interactionId !== identity.interactionId || root.checkpointId !== identity.checkpointId
    || root.presentationRevision !== identity.presentationRevision || root.activeFrameId !== root.rootFrameId
    || scene?.semantics !== "PROVEN" || scene.stage !== "SETTLEMENT" || scene.interactionId !== root.interactionId
    || scene.rootFrameId !== root.rootFrameId || scene.activeFrameId !== root.rootFrameId
    || scene.checkpointId !== identity.checkpointId || scene.presentationRevision !== identity.presentationRevision
    || scene.continuity.relation !== "ROOT_FRAME" || scene.sourceId !== room.meId || scene.activeSourceId !== room.meId
    || scene.decisionActorId !== room.meId || scene.activeResolverId !== room.meId
    || scene.targetIds.length !== 1 || scene.targetIds[0] !== pending.targetId
    || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== pending.targetId
    || !room.players.some((player) => player.id === room.meId && player.alive)
    || !room.players.some((player) => player.id === pending.targetId && player.alive)) return null;
  const roots = room.timeline.filter((event) => event.id === root.rootEventId);
  const event = roots[0];
  if (roots.length !== 1 || event.type !== "card" || event.action !== "play" || event.presentation === false
    || event.privateToPlayerId || event.playedAs !== undefined || !event.resolutionId
    || root.cardKind === "Steal" && event.card.kind !== "Steal") return null;
  return { root, rootCard: event.card, resolutionId: event.resolutionId, targetId: pending.targetId, kind: pending.cardKind, selection };
}

function localTargetHandChoice(room: Room | null) {
  const choice = localTargetCardChoice(room);
  return choice?.selection.eligibleKeys.some((key) => /^hand:(0|[1-9]\d*)$/.test(key)) ? choice : null;
}

function localTargetPublicChoice(room: Room | null, intent?: LocalTargetPublicReadIntent) {
  const choice = localTargetCardChoice(room);
  const target = room?.players.find((player) => player.id === choice?.targetId);
  if (!choice || !target) return null;
  const cards = [
    ...target.equipmentCards.map((card) => ({ zone: "equipment" as const, card })),
    ...target.judgementCards.map((card) => ({ zone: "judgement" as const, card })),
  ].filter(({ card }) => choice.selection.eligibleKeys.includes(card.id));
  if (!intent) return cards.length ? { ...choice, card: null } : null;
  const matches = cards.filter(({ card }) => card.id === intent.cardId);
  return matches.length === 1 && matches[0].zone === intent.zone ? { ...choice, card: matches[0].card } : null;
}

export function isLocalTargetPublicRead(room: Room | null): boolean {
  return Boolean(localTargetPublicChoice(room));
}

export function isLocalTargetPublicPostHint(current: Room | null, candidate: Room, intent: LocalTargetPublicReadIntent): boolean {
  return Boolean(current && localTargetPublicChoice(current, intent) && candidate.code === current.code
    && candidate.status === "playing" && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

/** A public choice is bound to the selected physical card, not merely the effect kind. */
export function isLocalTargetPublicSuccessor(current: Room | null, candidate: Room, intent: LocalTargetPublicReadIntent): boolean {
  const choice = localTargetPublicChoice(current, intent);
  if (!current || !choice?.card || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || !["play", "play-struck", "response"].includes(candidate.phase ?? "")
    || candidate.phase !== "response" && (candidate.currentAction?.kind !== "turn" || candidate.currentAction.actorId !== current.meId)) return false;
  const selected = choice.card;
  const sameCard = (card: typeof selected | null | undefined, expected = selected) => Boolean(card && card.id === expected.id
    && card.kind === expected.kind && card.suit === expected.suit && card.rank === expected.rank);
  const target = candidate.players.find((player) => player.id === choice.targetId);
  if (!target || [...target.equipmentCards, ...target.judgementCards].some((card) => card.id === selected.id)) return false;
  const snapshot = candidate.presentationSnapshot;
  if (!snapshot) return false;
  const matchesRoot = (proof: { rootEventId: string; rootResolutionId: string; sourceId: string; targetId: string; sourceZone: string;
    affectedCardOwnerId: string | null; affectedCardFace?: typeof selected }) => proof.rootEventId === choice.root.rootEventId
    && proof.rootResolutionId === choice.resolutionId && proof.sourceId === current.meId && proof.targetId === choice.targetId
    && proof.sourceZone === intent.zone && proof.affectedCardOwnerId === (intent.zone === "equipment" ? choice.targetId : null)
    && sameCard(proof.affectedCardFace);
  if (choice.kind === "Dismantle") {
    const proofs = snapshot.dismantleSettlements.filter((proof) => proof.semantics === "PROVEN"
      && proof.outcome === "DISMANTLE_RESOLVED" && matchesRoot(proof) && proof.destinationZone === "discard"
      && proof.destinationOwnerId === null && proof.rootInteractionId === choice.root.interactionId
      && proof.rootFrameId === choice.root.rootFrameId && proof.resultingCardKind === "Dismantle"
      && sameCard(proof.rootPhysicalCard, choice.rootCard));
    if (proofs.length !== 1 || candidate.myHand.some((card) => card.id === selected.id)) return false;
    const proof = proofs[0], events = candidate.timeline.filter((event) => event.id === proof.eventId), event = events[0];
    if (events.length !== 1 || event.type !== "card" || event.action !== "discard" || event.presentation === false
      || event.privateToPlayerId || event.actorId !== choice.targetId || event.resolutionId !== choice.resolutionId || !sameCard(event.card)) return false;
    const moves = event.publicZoneTransitions?.filter((move) => move.physicalCardId === selected.id) ?? [];
    const move = moves[0];
    return moves.length === 1 && move.semantics === "PROVEN" && move.visibility === "PUBLIC" && move.eventId === proof.eventId
      && move.sourceEventId === proof.eventId && move.rootEventId === choice.root.rootEventId
      && move.from.zone === (intent.zone === "equipment" ? "EQUIPMENT" : "JUDGEMENT") && move.from.ownerId === choice.targetId
      && move.to.zone === "DISCARD" && move.to.ownerId === null;
  }
  const proofs = snapshot.stealSettlements.filter((proof) => proof.semantics === "PROVEN" && proof.outcome === "STEAL_RESOLVED"
    && matchesRoot(proof) && proof.destinationZone === "hand" && proof.destinationOwnerId === current.meId);
  if (proofs.length !== 1 || candidate.myHand.filter((card) => sameCard(card)).length !== 1) return false;
  const settlements = candidate.timeline.filter((event) => event.id === proofs[0].eventId), settlement = settlements[0];
  if (settlements.length !== 1 || settlement.type !== "message" || settlement.presentation === false
    || settlement.privateToPlayerId || settlement.actorId !== current.meId || settlement.resolutionId !== choice.resolutionId) return false;
  const transfers = (candidate.timelineHistory ?? candidate.timeline).filter((event) => event.type === "card"
    && event.privateHandTransfer?.rootEventId === choice.root.rootEventId && event.privateHandTransfer.rootResolutionId === choice.resolutionId
    && event.privateHandTransfer.cardId === selected.id);
  const transfer = transfers[0];
  if (transfers.length !== 1 || transfer.type !== "card" || transfer.action !== "gain" || transfer.presentation !== false
    || transfer.privateToPlayerId !== current.meId || !sameCard(transfer.card)) return false;
  const receipt = transfer.privateHandTransfer;
  return receipt?.semantics === "PRIVATE_PROVEN" && receipt.transferId === transfer.id && receipt.recipientId === current.meId
    && receipt.cardId === selected.id && receipt.sourceZone === intent.zone && receipt.sourcePlayerId === choice.targetId
    && receipt.destinationZone === "hand" && Number.isSafeInteger(receipt.committedAt)
    && receipt.revealUntil === receipt.committedAt + PRIVATE_HAND_REVEAL_DURATION_MS;
}

export function isLocalTargetHandPostHint(current: Room | null, candidate: Room, index: number): boolean {
  const choice = localTargetHandChoice(current);
  return Boolean(current && choice && Number.isSafeInteger(index) && index >= 0 && choice.selection.eligibleKeys.includes(`hand:${index}`)
    && candidate.code === current.code && candidate.status === "playing"
    && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

export function isLocalTargetHandSuccessor(current: Room | null, candidate: Room): boolean {
  const choice = localTargetHandChoice(current);
  if (!current || !choice || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || !["play", "play-struck"].includes(candidate.phase ?? "") || candidate.currentAction?.kind !== "turn"
    || candidate.currentAction.actorId !== current.meId) return false;
  const snapshot = candidate.presentationSnapshot;
  if (!snapshot) return false;
  const matchesRoot = (proof: { rootEventId: string; rootResolutionId: string; sourceId: string; targetId: string; sourceZone: string }) =>
    proof.rootEventId === choice.root.rootEventId && proof.rootResolutionId === choice.resolutionId
    && proof.sourceId === current.meId && proof.targetId === choice.targetId && proof.sourceZone === "hand";
  if (choice.kind === "Dismantle") {
    const proofs = snapshot.dismantleSettlements.filter((proof) => proof.semantics === "PROVEN"
      && proof.outcome === "DISMANTLE_RESOLVED" && matchesRoot(proof) && proof.destinationZone === "discard"
      && proof.destinationOwnerId === null && proof.affectedCardOwnerId === choice.targetId
      && proof.rootInteractionId === choice.root.interactionId && proof.rootFrameId === choice.root.rootFrameId
      && proof.resultingCardKind === "Dismantle" && Boolean(proof.affectedCardFace));
    if (proofs.length !== 1) return false;
    const proof = proofs[0], cards = candidate.timeline.filter((event) => event.id === proof.eventId);
    const event = cards[0], face = proof.affectedCardFace;
    return cards.length === 1 && event.type === "card" && event.action === "discard" && event.presentation !== false
      && !event.privateToPlayerId && event.resolutionId === choice.resolutionId && Boolean(face)
      && event.card.id === face!.id && event.card.kind === face!.kind && event.card.suit === face!.suit && event.card.rank === face!.rank;
  }
  const proofs = snapshot.stealSettlements.filter((proof) => proof.semantics === "PROVEN" && proof.outcome === "STEAL_RESOLVED"
    && matchesRoot(proof) && proof.destinationZone === "hand" && proof.destinationOwnerId === current.meId
    && proof.affectedCardOwnerId === choice.targetId && proof.affectedCardFace === undefined);
  const receipt = candidate.privateStealParticipantResult, legacy = candidate.privateStealResult;
  if (proofs.length !== 1 || !receipt || !legacy || receipt.semantics !== "PRIVATE_PROVEN" || receipt.role !== "TAKER"
    || receipt.roomCode !== current.code || receipt.viewerId !== current.meId || receipt.sourceId !== current.meId
    || receipt.targetId !== choice.targetId || receipt.sourceZone !== "hand" || (receipt.acquisitionKind ?? "STEAL") !== "STEAL"
    || receipt.settlementEventId !== proofs[0].eventId || receipt.rootEventId !== choice.root.rootEventId
    || receipt.rootResolutionId !== choice.resolutionId || !receipt.transferId || receipt.physicalCardId !== receipt.card.id
    || legacy.semantics !== "PRIVATE_PROVEN" || legacy.roomCode !== current.code || legacy.eventId !== proofs[0].eventId
    || legacy.rootEventId !== choice.root.rootEventId || legacy.rootResolutionId !== choice.resolutionId
    || legacy.sourceId !== current.meId || legacy.targetId !== choice.targetId || legacy.sourceZone !== "hand") return false;
  const sameCard = (card: typeof receipt.card) => card.id === receipt.card.id && card.kind === receipt.card.kind
    && card.suit === receipt.card.suit && card.rank === receipt.card.rank;
  const transfers = (candidate.timelineHistory ?? candidate.timeline).filter((event) => event.id === receipt.transferId);
  const transfer = transfers[0];
  return sameCard(legacy.card) && candidate.myHand.filter(sameCard).length === 1 && transfers.length === 1
    && transfer.type === "card" && transfer.action === "gain" && transfer.presentation === false
    && transfer.privateToPlayerId === current.meId && sameCard(transfer.card)
    && transfer.privateHandTransfer?.semantics === "PRIVATE_PROVEN" && transfer.privateHandTransfer.transferId === receipt.transferId
    && transfer.privateHandTransfer.cardId === receipt.card.id && transfer.privateHandTransfer.recipientId === current.meId
    && transfer.privateHandTransfer.sourceZone === "hand" && transfer.privateHandTransfer.sourcePlayerId === choice.targetId
    && transfer.privateHandTransfer.rootEventId === choice.root.rootEventId && transfer.privateHandTransfer.rootResolutionId === choice.resolutionId;
}

/** Bind the optional blade decision to the physical Attack and its proven Dodge. */
function localGreenDragonChoice(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response"
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return null;
  const action = room.currentAction, snapshot = room.presentationSnapshot;
  const scene = snapshot?.interaction, identity = snapshot?.identity;
  if (action?.kind !== "trigger" || action.actorId !== room.meId || action.triggerEvent !== "attack_dodged"
    || !action.legalActions.includes("trigger") || !action.legalActions.includes("decline_trigger")
    || !action.presentation?.readyAfterEventId || !action.presentation.resolutionId
    || !identity || scene?.semantics !== "PROVEN" || scene.stage !== "DAMAGE" || scene.effect !== "card"
    || scene.interactionId !== identity.interactionId || scene.checkpointId !== identity.checkpointId
    || scene.presentationRevision !== identity.presentationRevision || !scene.rootFrameId
    || scene.activeFrameId !== scene.rootFrameId || scene.parentFrameId !== null || scene.continuity.relation !== "ROOT_FRAME"
    || scene.sourceId !== room.meId || scene.activeSourceId !== room.meId || scene.decisionActorId !== room.meId
    || scene.activeResolverId !== room.meId || scene.targetIds.length !== 1 || scene.activeTargetIds.length !== 1
    || scene.targetIds[0] !== scene.activeTargetIds[0] || scene.targetIds[0] === room.meId) return null;
  const targetId = scene.targetIds[0];
  const source = room.players.find((player) => player.id === room.meId && player.alive);
  const target = room.players.find((player) => player.id === targetId && player.alive);
  const options = action.triggerOptions?.filter((option) => option.effectId === "green_dragon_blade_attack_dodged") ?? [];
  const selection = options[0]?.selection;
  const proofs = snapshot?.attackDodgeResponses?.filter((proof) => proof.semantics === "PROVEN"
    && proof.counterRelation === "BLOCKS_TARGET_EFFECT" && proof.interactionId === scene.interactionId
    && proof.rootFrameId === scene.rootFrameId && proof.rootSourceId === room.meId && proof.targetId === targetId
    && proof.responseActorId === targetId && proof.rootCardKind === "Attack" && proof.responseCardKind === "Dodge"
    && !proof.entourage && proof.responsePhysicalCardKind === undefined && proof.responsePlayedAs === undefined
    && proof.responseConversionEffectId === undefined && proof.rootResolutionId === action.presentation?.resolutionId
    && proof.responseResolutionId === proof.rootResolutionId) ?? [];
  if (!source?.equipmentCards.some((card) => card.kind === "GreenDragonBlade") || !target?.hp || target.hp <= 1
    || options.length !== 1 || selection?.type !== "cards" || selection.min !== 1 || selection.max !== 1
    || !selection.eligibleCardIds.length || proofs.length !== 1) return null;
  const proof = proofs[0];
  const roots = room.timeline.filter((event) => event.id === proof.rootEventId);
  const dodges = room.timeline.filter((event) => event.id === proof.responseEventId);
  const root = roots[0], dodge = dodges[0];
  if (roots.length !== 1 || dodges.length !== 1 || root.type !== "card" || root.action !== "play"
    || root.presentation === false || root.privateToPlayerId || root.playedAs !== undefined || root.card.kind !== "Attack"
    || root.resolutionId !== proof.rootResolutionId || dodge.type !== "card" || dodge.action !== "play"
    || dodge.presentation === false || dodge.privateToPlayerId || dodge.playedAs !== undefined || dodge.card.kind !== "Dodge"
    || dodge.resolutionId !== proof.responseResolutionId
    || selection.eligibleCardIds.some((id) => room.myHand.filter((card) => card.id === id && card.kind === "Attack").length !== 1)) return null;
  return { proof, scene, targetId, selection };
}

export function isLocalGreenDragonPostHint(current: Room | null, candidate: Room, action: string, provider: unknown, cardId: unknown, cardIds: unknown): boolean {
  const bound = localGreenDragonChoice(current);
  if (!current || !bound || candidate.code !== current.code || candidate.status !== "playing"
    || !(candidate.meId === current.meId || current.isTestController && candidate.isTestController)) return false;
  if (action === "decline_trigger") return provider === undefined && cardId === undefined && cardIds === undefined;
  return action === "trigger" && provider === "green_dragon_blade_attack_dodged" && typeof cardId === "string"
    && bound.selection.eligibleCardIds.includes(cardId)
    && (cardIds === undefined || Array.isArray(cardIds) && cardIds.length === 1 && cardIds[0] === cardId);
}

/** Only a fresh authorized read may publish the follow-up or the resumed turn. */
export function isLocalGreenDragonSuccessor(current: Room | null, candidate: Room): boolean {
  const bound = localGreenDragonChoice(current);
  if (!current || !bound || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision) return false;
  const snapshot = candidate.presentationSnapshot;
  if (!snapshot) return false;
  const effects = snapshot.publicCardEffects.filter((effect) => effect.effectId === "green_dragon_blade_attack_dodged"
    && effect.rootEventId === bound.proof.rootEventId && effect.rootResolutionId === bound.proof.rootResolutionId);
  const resumed = ["play", "play-struck"].includes(candidate.phase ?? "") && candidate.currentAction?.kind === "turn"
    && candidate.currentAction.actorId === current.meId;
  if (!effects.length) {
    const dodges = snapshot.attackDodgeResponses?.filter((proof) => proof.semantics === "PROVEN"
      && proof.interactionId === bound.proof.interactionId && proof.rootFrameId === bound.proof.rootFrameId
      && proof.rootEventId === bound.proof.rootEventId && proof.rootResolutionId === bound.proof.rootResolutionId
      && proof.responseEventId === bound.proof.responseEventId && proof.responseResolutionId === bound.proof.responseResolutionId
      && proof.rootSourceId === current.meId && proof.targetId === bound.targetId && proof.responseActorId === bound.targetId) ?? [];
    return resumed && dodges.length === 1;
  }
  if (effects.length !== 1) return false;
  const effect = effects[0], material = effect.materials[0], card = effect.cards[0];
  if (effect.semantics !== "PROVEN" || effect.effectClass !== "EFFECT" || effect.outcome !== "FOLLOW_UP_ATTACK_PLAYED"
    || effect.activationOwnerId !== current.meId || effect.targetId !== bound.targetId
    || effect.materials.length !== 1 || effect.cards.length !== 1 || !card || card.kind !== "Attack"
    || material.cardId !== card.id || material.ownerId !== current.meId || material.fromZone !== "HAND" || material.toZone !== "DISCARD"
    || !bound.selection.eligibleCardIds.includes(card.id) || candidate.myHand.some((held) => held.id === card.id)) return false;
  const events = candidate.timeline.filter((event) => event.id === effect.eventId);
  const event = events[0];
  if (events.length !== 1 || event.type !== "card" || event.action !== "play" || event.presentation === false || event.privateToPlayerId
    || event.card.id !== card.id || event.card.kind !== card.kind || event.card.suit !== card.suit || event.card.rank !== card.rank) return false;
  const root = snapshot.rootAction, scene = snapshot.interaction, identity = snapshot.identity;
  if (candidate.phase === "response" && root?.semantics === "PROVEN" && root.action === "ATTACK"
    && "physicalCardKind" in root && root.physicalCardKind === "Attack" && root.playedAs === undefined
    && root.rootEventId === effect.eventId && root.sourceId === current.meId && root.targetId === bound.targetId
    && scene?.semantics === "PROVEN" && scene.stage === "ATTACK_RESPONSE" && identity
    && root.interactionId === identity.interactionId && root.checkpointId === identity.checkpointId
    && scene.interactionId === root.interactionId && scene.rootFrameId === root.rootFrameId) return true;
  if (!resumed) return false;
  const hits = snapshot.attackHitSettlements.filter((hit) => hit.semantics === "PROVEN" && hit.outcome === "ATTACK_DAMAGE_APPLIED"
    && hit.rootEventId === effect.eventId && hit.rootResolutionId === event.resolutionId
    && hit.sourceId === current.meId && hit.targetId === bound.targetId);
  const facts = [...snapshot.publicEventFacts, ...(snapshot.retainedPublicEventFacts ?? [])].filter((fact) =>
    fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "DAMAGE_APPLIED"
    && fact.rootEventId === effect.eventId && fact.resolutionId === event.resolutionId && fact.actorId === current.meId
    && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === bound.targetId
    && fact.committedOutcome?.source.kind === "damage" && fact.committedOutcome.source.cardKind === "Attack"
    && fact.committedOutcome.changes.length === 1 && fact.committedOutcome.changes[0].kind === "DAMAGE_APPLIED"
    && fact.committedOutcome.changes[0].playerId === bound.targetId && fact.committedOutcome.changes[0].amount === 1
    && hits.some((hit) => hit.eventId === fact.eventId));
  return hits.length === 1 && facts.length === 1;
}

/** Resolve the offered physical card in the viewer's Hand or Weapon slot. */
function localDeflectionPayment(room: Room, cardId: string) {
  const owners = room.players.filter((player) => player.id === room.meId && player.alive);
  if (owners.length !== 1) return null;
  const owner = owners[0];
  const hand = room.myHand.filter((card) => card.id === cardId);
  const equipment = room.players.flatMap((player) => player.equipmentCards
    .filter((card) => card.id === cardId).map((card) => ({ playerId: player.id, card })));
  if (hand.length === 1 && equipment.length === 0) return { zone: "hand" as const, card: hand[0] };
  if (hand.length || equipment.length !== 1 || equipment[0].playerId !== owner.id
    || cardDefinition(equipment[0].card.kind)?.equipmentSlot !== "weapon"
    || owner.equipmentCards.filter((card) => cardDefinition(card.kind)?.equipmentSlot === "weapon").length !== 1) return null;
  return { zone: "equipment" as const, card: equipment[0].card };
}

/** Only the ordinary, physical Attack and the viewer's offered Deflection choice. */
function localDeflectionChoice(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.isMyAction
    || !room.actionRevision || !Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    || room.players.some((player) => player.isBot || player.isTestPlayer && (!room.isTestRoom || !room.isTestController))) return null;
  const action = room.currentAction, snapshot = room.presentationSnapshot;
  const scene = snapshot?.interaction, identity = snapshot?.identity, root = snapshot?.rootAction;
  if (!identity || !scene || !root || root.semantics !== "PROVEN" || root.action !== "ATTACK"
    || !("physicalCardKind" in root) || root.physicalCardKind !== "Attack" || root.playedAs !== undefined
    || root.physicalActorId && root.physicalActorId !== root.sourceId || root.targetId !== room.meId
    || root.sourceId === room.meId || root.interactionId !== identity.interactionId
    || root.checkpointId !== identity.checkpointId || root.presentationRevision !== identity.presentationRevision
    || scene.semantics !== "PROVEN" || scene.stage !== "ATTACK_RESPONSE" || scene.effect !== "card"
    || scene.continuity?.relation !== "ROOT_FRAME" || scene.interactionId !== root.interactionId
    || scene.rootFrameId !== root.rootFrameId || scene.activeFrameId !== root.rootFrameId
    || scene.checkpointId !== identity.checkpointId || scene.presentationRevision !== identity.presentationRevision
    || scene.sourceId !== root.sourceId || scene.activeSourceId !== root.sourceId
    || scene.decisionActorId !== room.meId || scene.activeResolverId !== room.meId
    || !Array.isArray(scene.targetIds) || scene.targetIds.length !== 1 || scene.targetIds[0] !== room.meId
    || !Array.isArray(scene.activeTargetIds) || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== room.meId
    || action?.version !== 3 || action.kind !== "trigger" || action.actorId !== room.meId
    || action.triggerEvent !== "attack_targeted" || !action.legalActions.includes("trigger")
    || !action.legalActions.includes("decline_trigger") || !action.presentation?.readyAfterEventId
    || action.triggerOptions?.length !== 1) return null;
  const option = action.triggerOptions[0], selection = option.selection;
  const source = room.players.find((player) => player.id === root.sourceId && player.alive);
  const actor = room.players.find((player) => player.id === room.meId && player.alive && player.hero === "daqiao");
  const roots = room.timeline.filter((event) => event.id === root.rootEventId), event = roots[0];
  if (!source || source.seat !== room.turnSeat || source.equipmentCards.length || !actor
    || option.effectId !== "daqiao_deflection" || selection?.type !== "cards" || selection.min !== 1 || selection.max !== 1
    || !Array.isArray(selection.targetIds) || !selection.targetIds.length || !Array.isArray(selection.eligibleCardIds)
    || !selection.eligibleCardIds.some((id) => localDeflectionPayment(room, id))
    || roots.length !== 1 || event.type !== "card" || event.action !== "play" || event.presentation === false
    || event.privateToPlayerId || event.playedAs !== undefined || event.card.kind !== "Attack" || !event.resolutionId) return null;
  return { root, scene, identity, selection, event };
}

export function isLocalDeflectionRead(room: Room | null): boolean {
  return Boolean(localDeflectionChoice(room));
}

/** Capture only the actual selected card and server-offered target. */
export function localDeflectionPostIntent(room: Room | null, action: string, extra: Record<string, unknown>): LocalDeflectionReadIntent | null {
  const choice = localDeflectionChoice(room);
  if (!room || !choice || action !== "trigger" || extra.providerId !== "daqiao_deflection" || typeof extra.targetId !== "string" || extra.targetIds !== undefined
    || !choice.selection.targetIds?.includes(extra.targetId)) return null;
  const cardId = typeof extra.cardId === "string" && extra.cardIds === undefined ? extra.cardId
    : extra.cardId === undefined && Array.isArray(extra.cardIds) && extra.cardIds.length === 1
      && typeof extra.cardIds[0] === "string" ? extra.cardIds[0] : null;
  if (!cardId || !choice.selection.eligibleCardIds.includes(cardId) || !localDeflectionPayment(room, cardId)) return null;
  return { cardId, targetId: extra.targetId };
}

/** A fresh viewer read must prove the exact redirect and the physical payment. */
export function isLocalDeflectionSuccessor(
  current: Room | null, candidate: Room, intent: LocalDeflectionReadIntent, revision: string,
): boolean {
  const choice = localDeflectionChoice(current);
  if (!current || !choice || current.actionRevision !== revision || candidate.code !== current.code
    || candidate.meId !== current.meId || candidate.status !== "playing" || candidate.phase !== "response"
    || !candidate.actionRevision || candidate.actionRevision === revision
    || candidate.publicPresentationTurn?.epoch !== current.publicPresentationTurn?.epoch
    || !localDeflectionPostIntent(current, "trigger", { providerId: "daqiao_deflection", cardId: intent.cardId, targetId: intent.targetId })) return false;
  const snapshot = candidate.presentationSnapshot, scene = snapshot?.interaction, identity = snapshot?.identity, root = snapshot?.rootAction;
  if (!snapshot || !scene || !identity || root?.semantics !== "PROVEN" || root.action !== "ATTACK"
    || !("physicalCardKind" in root) || root.physicalCardKind !== "Attack" || root.playedAs !== undefined
    || root.physicalActorId && root.physicalActorId !== choice.root.sourceId
    || root.rootEventId !== choice.root.rootEventId || root.sourceId !== choice.root.sourceId
    || root.targetId !== intent.targetId || root.interactionId !== choice.root.interactionId
    || root.rootFrameId !== choice.root.rootFrameId || root.activeFrameId !== root.rootFrameId
    || root.checkpointId !== identity.checkpointId || root.presentationRevision !== identity.presentationRevision
    || root.presentationRevision <= choice.root.presentationRevision
    || scene.semantics !== "PROVEN" || scene.stage !== "ATTACK_RESPONSE" || scene.effect !== "card"
    || scene.continuity?.relation !== "ROOT_FRAME" || scene.interactionId !== root.interactionId
    || scene.rootFrameId !== root.rootFrameId || scene.activeFrameId !== root.rootFrameId
    || scene.checkpointId !== identity.checkpointId || scene.presentationRevision !== identity.presentationRevision
    || scene.sourceId !== root.sourceId || scene.activeSourceId !== root.sourceId
    || !Array.isArray(scene.targetIds) || scene.targetIds.length !== 1 || scene.targetIds[0] !== current.meId
    || !Array.isArray(scene.activeTargetIds) || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== intent.targetId
    || scene.decisionActorId !== intent.targetId || scene.activeResolverId !== intent.targetId
    || candidate.isMyAction || candidate.currentAction?.kind !== "response" || candidate.currentAction.actorId !== intent.targetId
    || !candidate.players.some((player) => player.id === intent.targetId && player.alive)
    || !Array.isArray(snapshot.deflectionActions)) return false;
  const sameCard = (a: Room["myHand"][number], b: Room["myHand"][number]) =>
    a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
  const payment = localDeflectionPayment(current, intent.cardId);
  const paid = payment?.card;
  const successorOwner = candidate.players.filter((player) => player.id === current.meId && player.alive);
  if (successorOwner.length !== 1 || candidate.players.some((player) => player.equipmentCards.some((card) => card.id === intent.cardId))
    || payment?.zone === "equipment" && successorOwner[0].equipmentCards.some((card) => cardDefinition(card.kind)?.equipmentSlot === "weapon")) return false;
  const proofs = snapshot.deflectionActions.filter((proof) => proof && typeof proof === "object" && proof.semantics === "PROVEN"
    && proof.effectId === "daqiao_deflection" && proof.rootEventId === choice.root.rootEventId
    && proof.interactionId === choice.root.interactionId && proof.rootFrameId === choice.root.rootFrameId);
  const proof = proofs[0];
  if (!paid || proofs.length !== 1 || snapshot.deflectionActions.filter((entry) => entry?.eventId === proof.eventId).length !== 1
    || proof.actorId !== current.meId || proof.originalTargetId !== current.meId
    || proof.replacementTargetId !== intent.targetId || proof.sourceId !== choice.root.sourceId
    || proof.rootResolutionId !== choice.event.resolutionId || proof.rootCardId !== choice.event.card.id
    || proof.costCardId !== paid.id || !proof.costCard || !sameCard(proof.costCard, paid)
    || candidate.myHand.some((card) => card.id === paid.id)) return false;
  const roots = candidate.timeline.filter((event) => event.id === proof.rootEventId), nextRoot = roots[0];
  const costs = candidate.timeline.filter((event) => event.id === proof.eventId), cost = costs[0];
  return roots.length === 1 && nextRoot.type === "card" && nextRoot.action === "play" && nextRoot.presentation !== false
    && !nextRoot.privateToPlayerId && nextRoot.playedAs === undefined && nextRoot.resolutionId === proof.rootResolutionId
    && sameCard(nextRoot.card, choice.event.card) && costs.length === 1 && cost.type === "cards"
    && cost.action === "discard" && cost.presentation !== false && !cost.privateToPlayerId
    && cost.resolutionId === proof.rootResolutionId && Array.isArray(cost.cards) && cost.cards.length === 1 && sameCard(cost.cards[0], paid);
}

/** Bind the server's Yin-Yang choice to the original public Attack and its target. */
function localYinYangChoice(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response"
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return null;
  const action = room.currentAction, snapshot = room.presentationSnapshot;
  const scene = snapshot?.interaction, identity = snapshot?.identity, root = snapshot?.rootAction;
  if (action?.kind !== "trigger" || action.actorId !== room.meId || action.triggerEvent !== "attack_targeted"
    || !action.legalActions.includes("trigger") || !action.presentation?.readyAfterEventId
    || root?.semantics !== "PROVEN" || root.action !== "ATTACK" || !("physicalCardKind" in root)
    || root.physicalCardKind !== "Attack" || root.playedAs !== undefined || root.targetId !== room.meId
    || root.sourceId === room.meId || !identity || root.interactionId !== identity.interactionId
    || root.checkpointId !== identity.checkpointId || root.presentationRevision !== identity.presentationRevision
    || scene?.semantics !== "PROVEN" || scene.stage !== "ATTACK_RESPONSE" || scene.effect !== "card"
    || scene.interactionId !== root.interactionId || scene.rootFrameId !== root.rootFrameId
    || scene.activeFrameId !== root.rootFrameId || scene.checkpointId !== identity.checkpointId
    || scene.presentationRevision !== identity.presentationRevision || scene.continuity.relation !== "ROOT_FRAME"
    || scene.sourceId !== root.sourceId || scene.activeSourceId !== root.sourceId
    || scene.decisionActorId !== room.meId || scene.activeResolverId !== room.meId
    || scene.targetIds.length !== 1 || scene.targetIds[0] !== room.meId
    || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== room.meId) return null;
  const options = action.triggerOptions?.filter((option) => option.effectId === "yin_yang_swords_attack_targeted") ?? [];
  const selection = options[0]?.selection;
  const source = room.players.find((player) => player.id === root.sourceId && player.alive);
  const target = room.players.find((player) => player.id === room.meId && player.alive);
  const roots = room.timeline.filter((event) => event.id === root.rootEventId);
  const event = roots[0];
  if (options.length !== 1 || options[0].allowDecline !== false || selection?.type !== "choice"
    || !selection.choices.some((choice) => choice.id === "draw") || !source || !target
    || !source.equipmentCards.some((card) => card.kind === "YinYangSwords")
    || roots.length !== 1 || event.type !== "card" || event.action !== "play" || event.presentation === false
    || event.privateToPlayerId || event.playedAs !== undefined || event.card.kind !== "Attack" || !event.resolutionId) return null;
  return { root, resolutionId: event.resolutionId, selection };
}

export function isLocalYinYangPostHint(current: Room | null, candidate: Room, choice: unknown, cardKeys: unknown): boolean {
  const bound = localYinYangChoice(current);
  if (!current || !bound || candidate.code !== current.code || candidate.status !== "playing"
    || !(candidate.meId === current.meId || current.isTestController && candidate.isTestController)
    || !bound.selection.choices.some((option) => option.id === choice)) return false;
  if (choice === "draw") return cardKeys === undefined || Array.isArray(cardKeys) && cardKeys.length === 0;
  return choice === "discard" && Array.isArray(cardKeys) && cardKeys.length === 1
    && typeof cardKeys[0] === "string" && /^hand:(0|[1-9]\d*)$/.test(cardKeys[0]) && bound.selection.eligibleHandKeys.includes(cardKeys[0]);
}

/** Accept only the proven sword result followed by the original target's Dodge window. */
export function isLocalYinYangSuccessor(current: Room | null, candidate: Room): boolean {
  const bound = localYinYangChoice(current);
  if (!current || !bound || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision || candidate.phase !== "response"
    || candidate.currentAction?.kind !== "response" || candidate.currentAction.actorId !== current.meId
    || candidate.currentAction.requirement !== "dodge") return false;
  const snapshot = candidate.presentationSnapshot, root = snapshot?.rootAction;
  if (!snapshot || root?.action !== "ATTACK" || root.rootEventId !== bound.root.rootEventId
    || root.interactionId !== bound.root.interactionId || root.rootFrameId !== bound.root.rootFrameId
    || root.sourceId !== bound.root.sourceId || root.targetId !== current.meId) return false;
  const facts = [...snapshot.publicEventFacts, ...(snapshot.retainedPublicEventFacts ?? [])].filter((fact) =>
    fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.identity.interactionId === bound.root.interactionId
    && fact.identity.rootFrameId === bound.root.rootFrameId && fact.frameId === bound.root.rootFrameId
    && fact.actorId === current.meId && Boolean(fact.committedOutcome));
  const discards = snapshot.publicCardEffects.filter((effect) => effect.semantics === "PROVEN"
    && effect.effectId === "yin_yang_swords_attack_targeted" && effect.effectClass === "EFFECT"
    && effect.rootEventId === bound.root.rootEventId && effect.rootResolutionId === bound.resolutionId
    && effect.activationOwnerId === bound.root.sourceId && effect.targetId === current.meId
    && effect.source?.kind === "equipment" && effect.source.providerId === "yin_yang_swords_attack_targeted"
    && effect.outcome === "TARGET_DISCARDED" && effect.materials.length === 1 && effect.cards.length === 1
    && effect.materials[0].cardId === effect.cards[0].id && effect.materials[0].ownerId === current.meId
    && effect.materials[0].fromZone === "HAND" && effect.materials[0].toZone === "DISCARD");
  const discarded = discards.filter((effect) => {
    const events = candidate.timeline.filter((event) => event.id === effect.eventId);
    const event = events[0], card = effect.cards[0];
    return events.length === 1 && event.type === "card" && event.action === "discard" && event.presentation !== false
      && !event.privateToPlayerId && event.card.id === card.id && event.card.kind === card.kind
      && event.card.suit === card.suit && event.card.rank === card.rank;
  });
  const draws = facts.filter((fact) => {
    const outcome = fact.committedOutcome, change = outcome?.changes[0];
    return fact.category === "SKILL_USED" && fact.effect?.kind === "attacker_draw"
      && fact.rootEventId === bound.root.rootEventId && outcome?.semantics === "PROVEN" && outcome.visibility === "PUBLIC"
      && outcome.eventId === fact.eventId && outcome.rootEventId === bound.root.rootEventId
      && outcome.identity.interactionId === bound.root.interactionId && outcome.identity.rootFrameId === bound.root.rootFrameId
      && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === bound.root.sourceId
      && outcome.changes.length === 1 && change?.kind === "CARD_DRAWN"
      && change.playerId === bound.root.sourceId && change.amount === 1 && change.fromZone === "DECK" && change.toZone === "HAND"
      && candidate.timeline.filter((event) => event.id === fact.eventId && event.type === "message"
        && event.presentation !== false && !event.privateToPlayerId).length === 1;
  });
  return discarded.length + draws.length === 1;
}

/** Bind the live Frost choice to the public physical Attack at its presentation barrier. */
function localFrostChoice(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response"
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return null;
  const action = room.currentAction, pending = room.pendingFrostSword;
  const scene = room.presentationSnapshot?.interaction, identity = room.presentationSnapshot?.identity;
  if (action?.kind !== "trigger" || action.actorId !== room.meId || action.triggerEvent !== "damage_about_to_apply"
    || !action.legalActions.includes("trigger") || !action.legalActions.includes("decline_trigger")
    || !pending || pending.sourceId !== room.meId || pending.actorId !== room.meId
    || !("sequenceStartCardId" in pending) || typeof pending.sequenceStartCardId !== "string"
    || !pending.sequenceStartCardId || !action.presentation?.readyAfterEventId || !action.presentation.resolutionId
    || scene?.semantics !== "PROVEN" || scene.stage !== "DAMAGE" || scene.effect !== "card"
    || !identity || scene.interactionId !== identity.interactionId || scene.checkpointId !== identity.checkpointId
    || scene.presentationRevision !== identity.presentationRevision || !scene.rootFrameId
    || scene.activeFrameId !== scene.rootFrameId || scene.parentFrameId !== null
    || scene.continuity.relation !== "ROOT_FRAME" || scene.sourceId !== room.meId || scene.activeSourceId !== room.meId
    || scene.decisionActorId !== room.meId || scene.targetIds.length !== 1 || scene.activeTargetIds.length !== 1
    || scene.targetIds[0] !== pending.targetId || scene.activeTargetIds[0] !== pending.targetId || pending.targetId === room.meId
    || scene.participantRoles.sourceId !== room.meId || scene.participantRoles.originalTargetIds.length !== 1
    || scene.participantRoles.originalTargetIds[0] !== pending.targetId || scene.participantRoles.activeTargetIds.length !== 1
    || scene.participantRoles.activeTargetIds[0] !== pending.targetId) return null;
  const options = action.triggerOptions?.filter((option) => option.effectId === "frost_sword_damage_about_to_apply") ?? [];
  const selection = options[0]?.selection;
  const source = room.players.find((player) => player.id === room.meId && player.alive);
  const target = room.players.find((player) => player.id === pending.targetId && player.alive);
  if (action.triggerOptions?.length !== 1 || options.length !== 1 || selection?.type !== "target_cards" || selection.targetId !== target?.id
    || selection.min !== 2 || selection.max !== 2 || new Set(selection.eligibleKeys.filter((key) => /^hand:(0|[1-9]\d*)$/.test(key))).size < 2
    || !source?.equipmentCards.some((card) => card.kind === "FrostSword") || !target?.hp || target.hp <= 1) return null;
  const roots = room.timeline.filter((event) => event.id === action.presentation!.readyAfterEventId);
  const root = roots[0];
  if (roots.length !== 1 || root.type !== "card" || root.action !== "play" || root.presentation === false
    || root.privateToPlayerId || root.playedAs !== undefined || root.actorId && root.actorId !== room.meId
    || root.resolutionId !== action.presentation.resolutionId || root.card.kind !== "Attack"
    || root.card.id !== pending.sequenceStartCardId) return null;
  return { scene, targetId: target.id, rootEventId: root.id, rootResolutionId: root.resolutionId };
}

export function isLocalFrostPostHint(current: Room | null, candidate: Room): boolean {
  return Boolean(current && localFrostChoice(current) && candidate.code === current.code && candidate.status === "playing"
    && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

export function isLocalFrostPending(current: Room | null, candidate: Room): boolean {
  return Boolean(current && localFrostChoice(current) && candidate.code === current.code && candidate.meId === current.meId
    && candidate.status === "playing" && candidate.phase === "resolving" && candidate.currentAction?.kind === "none"
    && candidate.actionRevision && candidate.actionRevision !== current.actionRevision);
}

export function isLocalFrostSuccessor(current: Room | null, candidate: Room): boolean {
  const choice = localFrostChoice(current);
  if (!current || !choice || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || !["play", "play-struck"].includes(candidate.phase ?? "") || candidate.currentAction?.kind !== "turn"
    || candidate.currentAction.actorId !== current.meId) return false;
  const snapshot = candidate.presentationSnapshot;
  if (!snapshot) return false;
  const facts = [...snapshot.publicEventFacts, ...(snapshot.retainedPublicEventFacts ?? [])].filter((fact) =>
    fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.rootEventId === choice.rootEventId
    && fact.resolutionId === choice.rootResolutionId && fact.identity.interactionId === choice.scene.interactionId
    && fact.identity.rootFrameId === choice.scene.rootFrameId && fact.frameId === choice.scene.rootFrameId
    && fact.actorId === current.meId && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === choice.targetId);
  const effects = snapshot.publicCardEffects.filter((effect) => effect.effectId === "frost_sword_damage_about_to_apply"
    && effect.rootEventId === choice.rootEventId && effect.rootResolutionId === choice.rootResolutionId);
  const hits = snapshot.attackHitSettlements.filter((hit) => hit.semantics === "PROVEN" && hit.rootEventId === choice.rootEventId
    && hit.rootResolutionId === choice.rootResolutionId && hit.sourceId === current.meId && hit.targetId === choice.targetId);
  if (effects.length === 1 && hits.length === 0) {
    const effect = effects[0];
    const applied = facts.filter((fact) => fact.eventId === effect.eventId && fact.category === "EFFECT_APPLIED");
    const outcome = applied[0]?.committedOutcome, change = outcome?.changes[0];
    return effect.semantics === "PROVEN" && effect.effectClass === "EFFECT" && effect.activationOwnerId === current.meId
      && effect.targetId === choice.targetId && effect.source?.kind === "equipment"
      && effect.source.providerId === "frost_sword_damage_about_to_apply" && effect.outcome === "DAMAGE_PREVENTED"
      && effect.materials.length === 2 && effect.cards.length === 2 && new Set(effect.materials.map((material) => material.cardId)).size === 2
      && effect.materials.every((material) => material.ownerId === choice.targetId && material.fromZone === "HAND"
        && material.toZone === "DISCARD" && effect.cards.some((card) => card.id === material.cardId))
      && applied.length === 1 && outcome?.semantics === "PROVEN" && outcome.visibility === "PUBLIC"
      && outcome.eventId === effect.eventId && outcome.rootEventId === choice.rootEventId
      && outcome.identity.interactionId === choice.scene.interactionId && outcome.identity.rootFrameId === choice.scene.rootFrameId
      && outcome.source.kind === "equipment" && outcome.source.label === "Frost Sword" && outcome.changes.length === 1
      && change?.kind === "CARD_DISCARDED" && change.playerId === choice.targetId && change.amount === 2
      && change.fromZone === "HAND" && change.toZone === "DISCARD" && !facts.some((fact) => fact.category === "DAMAGE_APPLIED");
  }
  if (effects.length || hits.length !== 1 || hits[0].outcome !== "ATTACK_DAMAGE_APPLIED") return false;
  const damage = facts.filter((fact) => fact.eventId === hits[0].eventId && fact.category === "DAMAGE_APPLIED");
  const outcome = damage[0]?.committedOutcome, change = outcome?.changes[0];
  return damage.length === 1 && outcome?.semantics === "PROVEN" && outcome.visibility === "PUBLIC"
    && outcome.eventId === hits[0].eventId && outcome.rootEventId === choice.rootEventId
    && outcome.identity.interactionId === choice.scene.interactionId && outcome.identity.rootFrameId === choice.scene.rootFrameId
    && outcome.source.kind === "damage" && outcome.source.cardKind === "Attack" && outcome.source.label === "Attack"
    && outcome.changes.length === 1 && change?.kind === "DAMAGE_APPLIED" && change.playerId === choice.targetId && change.amount === 1;
}

/** The current action owns the choice; the public scene scopes its participants. */
function localKirinChoice(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response"
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return null;
  const action = room.currentAction;
  const scene = room.presentationSnapshot?.interaction;
  const identity = room.presentationSnapshot?.identity;
  if (action?.kind !== "trigger" || action.actorId !== room.meId || action.triggerEvent !== "damage_about_to_apply"
    || !action.legalActions.includes("trigger") || !action.legalActions.includes("decline_trigger")
    || scene?.semantics !== "PROVEN" || scene.stage !== "DAMAGE" || scene.effect !== "card"
    || !identity || scene.interactionId !== identity.interactionId || scene.checkpointId !== identity.checkpointId
    || scene.presentationRevision !== identity.presentationRevision || !scene.rootFrameId
    || scene.activeFrameId !== scene.rootFrameId || scene.parentFrameId !== null
    || scene.continuity.relation !== "ROOT_FRAME" || scene.sourceId !== room.meId || scene.activeSourceId !== room.meId
    || scene.decisionActorId !== room.meId || scene.targetIds.length !== 1 || scene.activeTargetIds.length !== 1
    || scene.targetIds[0] !== scene.activeTargetIds[0] || scene.targetIds[0] === room.meId
    || scene.participantRoles.sourceId !== room.meId || scene.participantRoles.originalTargetIds.length !== 1
    || scene.participantRoles.originalTargetIds[0] !== scene.targetIds[0]
    || scene.participantRoles.activeTargetIds.length !== 1 || scene.participantRoles.activeTargetIds[0] !== scene.targetIds[0]) return null;
  const options = action.triggerOptions?.filter((option) => option.effectId === "kirin_bow_damage_about_to_apply") ?? [];
  const selection = options[0]?.selection;
  const source = room.players.find((player) => player.id === room.meId && player.alive);
  const target = room.players.find((player) => player.id === scene.targetIds[0] && player.alive);
  if (options.length !== 1 || selection?.type !== "target_cards" || selection.targetId !== target?.id
    || selection.min !== 1 || selection.max !== 1 || selection.eligibleKeys.length !== 1
    || !source?.equipmentCards.some((card) => card.kind === "KirinBow") || !target?.hp || target.hp <= 1) return null;
  const mount = target.equipmentCards.find((card) => {
    const slot = cardDefinition(card.kind).equipmentSlot;
    return card.id === selection.eligibleKeys[0] && (slot === "offensiveHorse" || slot === "defensiveHorse");
  });
  return mount ? { scene, targetId: target.id, mount } : null;
}

/** A successful choice POST is only a hint. The selected viewer's GET owns publication. */
export function isLocalKirinPostHint(current: Room | null, candidate: Room): boolean {
  return Boolean(current && localKirinChoice(current) && candidate.code === current.code && candidate.status === "playing"
    && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

/** A protected paid checkpoint may still be resolving. Never publish its body or clock. */
export function isLocalKirinPending(current: Room | null, candidate: Room): boolean {
  return Boolean(current && localKirinChoice(current) && candidate.code === current.code && candidate.meId === current.meId
    && candidate.status === "playing" && candidate.phase === "resolving" && candidate.currentAction?.kind === "none"
    && candidate.actionRevision && candidate.actionRevision !== current.actionRevision);
}

export function isLocalKirinSuccessor(current: Room | null, candidate: Room): boolean {
  const choice = localKirinChoice(current);
  if (!current || !choice || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || !["play", "play-struck"].includes(candidate.phase ?? "") || candidate.currentAction?.kind !== "turn"
    || candidate.currentAction.actorId !== current.meId) return false;
  const snapshot = candidate.presentationSnapshot;
  const hits = snapshot?.attackHitSettlements.filter((hit) => hit.semantics === "PROVEN"
    && hit.outcome === "ATTACK_DAMAGE_APPLIED" && hit.sourceId === current.meId && hit.targetId === choice.targetId) ?? [];
  if (hits.length !== 1) return false;
  const hit = hits[0];
  const facts = [...snapshot!.publicEventFacts, ...(snapshot!.retainedPublicEventFacts ?? [])];
  const damages = facts.filter((fact) => fact.eventId === hit.eventId && fact.category === "DAMAGE_APPLIED"
    && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.rootEventId === hit.rootEventId
    && fact.resolutionId === hit.rootResolutionId && fact.identity.interactionId === choice.scene.interactionId
    && fact.identity.rootFrameId === choice.scene.rootFrameId && fact.frameId === choice.scene.rootFrameId
    && fact.actorId === current.meId && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === choice.targetId);
  if (damages.length !== 1) return false;
  const outcome = damages[0].committedOutcome;
  if (!outcome || outcome.semantics !== "PROVEN" || outcome.visibility !== "PUBLIC" || outcome.eventId !== hit.eventId
    || outcome.rootEventId !== hit.rootEventId || outcome.identity.interactionId !== choice.scene.interactionId
    || outcome.identity.rootFrameId !== choice.scene.rootFrameId || outcome.source.kind !== "damage"
    || outcome.source.cardKind !== "Attack" || outcome.source.label !== "Attack" || outcome.changes.length !== 1
    || outcome.changes[0].kind !== "DAMAGE_APPLIED" || outcome.changes[0].playerId !== choice.targetId
    || outcome.changes[0].amount !== 1) return false;
  const effects = snapshot!.publicCardEffects.filter((effect) => effect.effectId === "kirin_bow_damage_about_to_apply"
    && effect.rootEventId === hit.rootEventId && effect.rootResolutionId === hit.rootResolutionId);
  const target = candidate.players.find((player) => player.id === choice.targetId);
  if (!target || effects.length > 1) return false;
  const stillEquipped = target.equipmentCards.some((card) => card.id === choice.mount.id);
  if (!effects.length) return stillEquipped;
  const effect = effects[0], material = effect.materials[0], card = effect.cards[0];
  if (stillEquipped || effect.semantics !== "PROVEN" || effect.effectClass !== "EFFECT"
    || effect.activationOwnerId !== current.meId || effect.targetId !== choice.targetId
    || effect.source?.kind !== "equipment" || effect.source.providerId !== "kirin_bow_damage_about_to_apply"
    || effect.outcome !== "MOUNT_DISCARDED_DAMAGE_CONTINUES" || effect.materials.length !== 1 || effect.cards.length !== 1
    || material?.cardId !== choice.mount.id || material.ownerId !== choice.targetId
    || material.fromZone !== "EQUIPMENT" || material.toZone !== "DISCARD"
    || card?.id !== choice.mount.id || card.kind !== choice.mount.kind || card.suit !== choice.mount.suit
    || card.rank !== choice.mount.rank) return false;
  const discards = facts.filter((fact) => fact.eventId === effect.eventId && fact.category === "EFFECT_APPLIED"
    && fact.rootEventId === hit.rootEventId && fact.resolutionId === hit.rootResolutionId
    && fact.identity.interactionId === choice.scene.interactionId && fact.identity.rootFrameId === choice.scene.rootFrameId
    && fact.actorId === current.meId && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === choice.targetId
    && fact.committedOutcome?.source.kind === "equipment" && fact.committedOutcome.source.label === "Kirin Bow"
    && fact.committedOutcome.changes.length === 1 && fact.committedOutcome.changes[0].kind === "CARD_DISCARDED"
    && fact.committedOutcome.changes[0].playerId === choice.targetId && fact.committedOutcome.changes[0].amount === 1
    && fact.committedOutcome.changes[0].fromZone === "EQUIPMENT" && fact.committedOutcome.changes[0].toZone === "DISCARD");
  return discards.length === 1 && discards[0].order < damages[0].order;
}

/** Only a physical Dodge of the current single-target Attack can open this choice. */
function localAxeChoice(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response"
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return null;
  const action = room.currentAction;
  if (action?.kind !== "trigger" || action.actorId !== room.meId || action.triggerEvent !== "attack_dodged"
    || !action.legalActions.includes("trigger") || !action.legalActions.includes("decline_trigger")
    || action.triggerOptions?.length !== 1) return null;
  const source = room.players.find((player) => player.id === room.meId && player.alive && player.seat === room.turnSeat);
  if (!source) return null;
  // The trigger can have no snapshot interaction identity. The server's typed
  // Dodge proof, rather than an inferred scene, identifies the exact root.
  const dodges = room.presentationSnapshot?.attackDodgeResponses?.filter((proof) => proof.semantics === "PROVEN"
    && proof.counterRelation === "BLOCKS_TARGET_EFFECT" && proof.rootCardKind === "Attack" && proof.responseCardKind === "Dodge"
    && proof.rootSourceId === source.id && proof.targetId !== source.id && proof.responseActorId === proof.targetId
    && Boolean(proof.interactionId && proof.rootFrameId && proof.rootEventId && proof.rootResolutionId && proof.responseEventId)
    && proof.responseResolutionId === proof.rootResolutionId && proof.turnSeatAtCommit === source.seat
    && !proof.entourage && proof.responsePhysicalCardKind === undefined && proof.responsePlayedAs === undefined
    && proof.responseConversionEffectId === undefined) ?? [];
  if (dodges.length !== 1) return null;
  const dodge = dodges[0];
  const target = room.players.find((player) => player.id === dodge.targetId && player.alive);
  const options = action.triggerOptions?.filter((option) => option.effectId === "rock_cleaving_axe_attack_dodged") ?? [];
  const selection = options[0]?.selection;
  if (!source?.equipmentCards.some((card) => card.kind === "RockCleavingAxe") || !target || options.length !== 1
    || selection?.type !== "cards" || selection.min !== 2 || selection.max !== 2
    || selection.eligibleCardIds.length < 2 || new Set(selection.eligibleCardIds).size !== selection.eligibleCardIds.length) return null;
  const cards = [...room.myHand.map((card) => ({ card, zone: "HAND" as const })),
    ...source.equipmentCards.map((card) => ({ card, zone: "EQUIPMENT" as const }))];
  if (new Set(cards.map(({ card }) => card.id)).size !== cards.length
    || !selection.eligibleCardIds.every((id) => cards.some(({ card }) => card.id === id))) return null;
  const roots = room.timeline.filter((event) => event.id === dodge.rootEventId);
  const responses = room.timeline.filter((event) => event.id === dodge.responseEventId);
  const root = roots[0], response = responses[0];
  if (roots.length !== 1 || root.type !== "card" || root.action !== "play" || root.card.kind !== "Attack"
    || root.playedAs !== undefined || root.presentation === false || root.resolutionId !== dodge.rootResolutionId
    || responses.length !== 1 || response.type !== "card" || response.action !== "play" || response.card.kind !== "Dodge"
    || response.presentation === false || response.actorId !== target.id || response.resolutionId !== dodge.rootResolutionId) return null;
  return { source, target, dodge, cards, eligible: selection.eligibleCardIds };
}

export function isLocalAxePostHint(current: Room | null, candidate: Room): boolean {
  return Boolean(current && localAxeChoice(current) && candidate.code === current.code && candidate.status === "playing"
    && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

export function isLocalAxePending(current: Room | null, candidate: Room): boolean {
  return Boolean(current && localAxeChoice(current) && candidate.code === current.code && candidate.meId === current.meId
    && candidate.status === "playing" && candidate.phase === "resolving" && candidate.currentAction?.kind === "none"
    && candidate.actionRevision && candidate.actionRevision !== current.actionRevision);
}

export function isLocalAxeSuccessor(current: Room | null, candidate: Room, intent: LocalAxeReadIntent): boolean {
  const choice = localAxeChoice(current);
  if (!current || !choice || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision || candidate.turnSeat !== choice.source.seat
    || !["play", "play-struck"].includes(candidate.phase ?? "") || candidate.currentAction?.kind !== "turn"
    || candidate.currentAction.actorId !== choice.source.id) return false;
  const snapshot = candidate.presentationSnapshot;
  const dodges = snapshot?.attackDodgeResponses?.filter((proof) => proof.semantics === "PROVEN"
    && proof.rootEventId === choice.dodge.rootEventId && proof.rootResolutionId === choice.dodge.rootResolutionId
    && proof.responseEventId === choice.dodge.responseEventId && proof.interactionId === choice.dodge.interactionId
    && proof.rootFrameId === choice.dodge.rootFrameId && proof.rootSourceId === choice.source.id
    && proof.targetId === choice.target.id && proof.responseActorId === choice.target.id
    && proof.counterRelation === "BLOCKS_TARGET_EFFECT" && proof.rootCardKind === "Attack" && proof.responseCardKind === "Dodge"
    && !proof.entourage && proof.responsePhysicalCardKind === undefined && proof.responsePlayedAs === undefined
    && proof.responseConversionEffectId === undefined) ?? [];
  if (dodges.length !== 1) return false;
  const effects = snapshot!.publicCardEffects.filter((effect) => effect.effectId === "rock_cleaving_axe_attack_dodged"
    && effect.rootEventId === choice.dodge.rootEventId && effect.rootResolutionId === choice.dodge.rootResolutionId);
  const hits = snapshot!.attackHitSettlements.filter((hit) => hit.rootEventId === choice.dodge.rootEventId
    && hit.rootResolutionId === choice.dodge.rootResolutionId && hit.sourceId === choice.source.id && hit.targetId === choice.target.id);
  if (intent.kind === "decline") return effects.length === 0 && hits.length === 0;
  if (!effects.length || intent.cardIds.length !== 2 || new Set(intent.cardIds).size !== 2) return false;
  if (effects.length !== 1 || hits.length !== 1 || hits[0].semantics !== "PROVEN" || hits[0].outcome !== "ATTACK_DAMAGE_APPLIED") return false;
  const effect = effects[0];
  if (effect.semantics !== "PROVEN" || effect.effectClass !== "COST" || effect.activationOwnerId !== choice.source.id
    || effect.targetId !== choice.target.id || effect.source?.kind !== "equipment"
    || effect.source.providerId !== "rock_cleaving_axe_attack_dodged" || effect.outcome !== "FORCED_HIT"
    || effect.materials.length !== 2 || effect.cards.length !== 2 || new Set(effect.materials.map((material) => material.cardId)).size !== 2
    || !effect.materials.every((material) => intent.cardIds.includes(material.cardId))
    || !effect.materials.every((material, index) => {
      const original = choice.cards.find(({ card }) => card.id === material.cardId);
      const shown = effect.cards[index];
      return original && choice.eligible.includes(material.cardId) && material.ownerId === choice.source.id
        && material.fromZone === original.zone && material.toZone === "DISCARD" && shown?.id === original.card.id
        && shown.kind === original.card.kind && shown.suit === original.card.suit && shown.rank === original.card.rank;
    })) return false;
  const facts = [...snapshot!.publicEventFacts, ...(snapshot!.retainedPublicEventFacts ?? [])];
  const damages = facts.filter((fact) => fact.eventId === hits[0].eventId && fact.category === "DAMAGE_APPLIED"
    && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.rootEventId === choice.dodge.rootEventId
    && fact.resolutionId === choice.dodge.rootResolutionId && fact.identity.interactionId === choice.dodge.interactionId
    && fact.identity.rootFrameId === choice.dodge.rootFrameId && fact.actorId === choice.source.id
    && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === choice.target.id
    && fact.committedOutcome?.semantics === "PROVEN" && fact.committedOutcome.visibility === "PUBLIC"
    && fact.committedOutcome.source.kind === "damage" && fact.committedOutcome.source.cardKind === "Attack"
    && fact.committedOutcome.changes.length === 1 && fact.committedOutcome.changes[0].kind === "DAMAGE_APPLIED"
    && fact.committedOutcome.changes[0].playerId === choice.target.id && fact.committedOutcome.changes[0].amount === 1);
  return damages.length === 1;
}

/** A terminal public result must belong to the current Harvest root and pool. */
export function localBumperHarvestFinalHoldIdentity(room: Room | null): string | null {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response") return null;
  // The canonical owner also requires an all-Human roster or a wholly
  // controlled Test roster. The public projection cannot prove every Test
  // seat shares the host credential, so retain the legacy path for that case.
  if (room.isTestRoom !== false || room.isTestController !== false || !Array.isArray(room.players) || !Array.isArray(room.timeline)
    || !room.players.some((player) => player.id === room.meId)
    || room.players.some((player) => player.isBot !== false || player.isTestPlayer !== false)) return null;
  const pending = room.pendingHarvest;
  const snapshot = room.presentationSnapshot;
  const progress = snapshot?.bumperHarvestProgress;
  if (!pending?.complete || !pending.revealEventId || !pending.revealed.length
    || !room.players.some((player) => player.id === pending.sourceId && player.alive && player.seat === room.turnSeat)
    || !Number.isSafeInteger(pending.countdownUntil)
    || pending.countdownUntil <= 0 || !progress || progress.semantics !== "PROVEN"
    || progress.sourceId !== pending.sourceId || progress.currentParticipantId !== null
    || progress.activeFrameId !== progress.rootFrameId || !progress.rootEventId
    || !progress.rootResolutionId || !progress.interactionId || !progress.rootFrameId
    || progress.participants.some((participant) => participant.status !== "RESOLVED" && participant.status !== "NO_LONGER_APPLICABLE")) return null;
  const settlements = snapshot?.bumperHarvestSettlements?.filter((settlement) =>
    settlement.semantics === "PROVEN" && settlement.rootEventId === progress.rootEventId
    && settlement.rootResolutionId === progress.rootResolutionId && settlement.interactionId === progress.interactionId
    && settlement.rootFrameId === progress.rootFrameId && settlement.sourceId === pending.sourceId
    && Boolean(settlement.eventId) && settlement.participants.length === progress.participants.length
    && settlement.participants.every((participant, index) => {
      const current = progress.participants[index];
      return participant.playerId === current?.playerId && participant.order === current.order
        && participant.status === current.status && participant.outcome === current.outcome;
    })) ?? [];
  if (settlements.length !== 1) return null;
  const reveals = room.timeline.filter((event) => event.id === pending.revealEventId);
  const reveal = reveals[0];
  const matchesReveal = reveals.length === 1 && reveal.type === "cards" && reveal.action === "reveal"
    && reveal.presentation === false && !reveal.privateToPlayerId
    && reveal.resolutionId === progress.rootResolutionId && reveal.cards.length === pending.revealed.length
    && reveal.cards.every((card, index) => {
      const publicCard = pending.revealed[index];
      return card.id === publicCard?.id && card.kind === publicCard.kind
        && card.suit === publicCard.suit && card.rank === publicCard.rank;
    });
  return matchesReveal ? JSON.stringify([room.code, room.meId, pending.revealEventId, pending.countdownUntil,
    progress.rootEventId, progress.rootResolutionId, progress.interactionId, progress.rootFrameId,
    progress.sourceId, settlements[0].eventId]) : null;
}

export function isLocalBumperHarvestFinalHold(room: Room | null): boolean {
  return localBumperHarvestFinalHoldIdentity(room) !== null;
}

/** Keep the clocked read through the exact publicly proven completion. */
export function isLocalBumperHarvestSuccessor(current: Room | null, candidate: Room): boolean {
  if (!current || !isLocalBumperHarvestFinalHold(current) || candidate.code !== current.code
    || candidate.meId !== current.meId || candidate.status !== "playing" || !candidate.actionRevision
    || candidate.actionRevision === current.actionRevision || candidate.pendingHarvest
    || !candidate.phase?.startsWith("play") || candidate.currentAction?.kind !== "turn") return false;
  const progress = current.presentationSnapshot?.bumperHarvestProgress;
  const original = current.presentationSnapshot?.bumperHarvestSettlements.find((settlement) =>
    settlement.rootEventId === progress?.rootEventId && settlement.rootResolutionId === progress?.rootResolutionId
    && settlement.interactionId === progress?.interactionId && settlement.rootFrameId === progress?.rootFrameId
    && settlement.sourceId === progress?.sourceId);
  const matches = candidate.presentationSnapshot?.bumperHarvestSettlements?.filter((settlement) =>
    settlement.semantics === "PROVEN" && settlement.eventId === original?.eventId && settlement.rootEventId === progress?.rootEventId
    && settlement.rootResolutionId === progress?.rootResolutionId && settlement.interactionId === progress?.interactionId
    && settlement.rootFrameId === progress?.rootFrameId && settlement.sourceId === progress?.sourceId) ?? [];
  return matches.length === 1;
}

function isLocalHumanOrTestGuoJia(room: Room) {
  return room.players.some((player) => player.id === room.meId && player.hero === "guo-jia" && !player.isBot);
}

/** The server's current action owns the choice and the viewer-private deck slice. */
function localZhugeStargazing(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.isMyAction || !room.isMyTurn
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return null;
  const player = room.players.find((entry) => entry.id === room.meId && entry.hero === "zhuge-liang" && entry.alive && entry.seat === room.turnSeat);
  const action = room.currentAction;
  if (!player || !action || action.actorId !== player.id) return null;
  if (action.kind === "trigger" && action.triggerEvent === "turn_start" && action.legalActions.includes("trigger")
    && action.triggerOptions?.some((option) => option.effectId === "zhuge_liang_stargazing")) return "choice" as const;
  const reorder = action.deckReorder;
  if (action.kind === "deck_reorder" && action.legalActions.includes("trigger") && reorder
    && reorder.minTop === 0 && reorder.maxTop === reorder.cards.length && reorder.cards.length === Math.min(5, room.players.length)
    && reorder.cards.length > 0 && new Set(reorder.cards.map((card) => card.id)).size === reorder.cards.length
    && reorder.cards.every((card) => Boolean(card.id))) return "reorder" as const;
  return null;
}

export function isLocalStargazingPostHint(current: Room | null, candidate: Room, action: string, provider: unknown): boolean {
  const window = localZhugeStargazing(current);
  if (!current || !window || candidate.code !== current.code || candidate.status !== "playing"
    || !(candidate.meId === current.meId || current.isTestController && candidate.isTestController)) return false;
  return window === "reorder" ? action === "trigger" && provider === "private_deck_reorder"
    : action === "trigger" && provider === "zhuge_liang_stargazing"
      || action === "decline_trigger" && provider === undefined && current.currentAction?.legalActions.includes("decline_trigger") === true;
}

export function isLocalStargazingSuccessor(current: Room | null, candidate: Room): boolean {
  const window = localZhugeStargazing(current);
  if (!current || !window || candidate.code !== current.code || candidate.meId !== current.meId
    || candidate.status !== "playing" || candidate.turnSeat !== current.turnSeat
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision) return false;
  if (window === "choice" && localZhugeStargazing(candidate) === "reorder") return true;
  return candidate.isMyTurn && ["draw", "play", "play-struck"].includes(candidate.phase ?? "")
    && candidate.currentAction?.kind === "turn" && candidate.currentAction.actorId === current.meId;
}

function localGuoJiaJudgement(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || !isLocalHumanOrTestGuoJia(room)) return null;
  const action = room.currentAction;
  if (action?.kind !== "trigger" || action.actorId !== room.meId || action.triggerEvent !== "judgement_effective"
    || !action.legalActions.includes("trigger")
    || !action.triggerOptions?.some((option) => option.effectId === "guo_jia_jealousy_of_god")) return null;
  const matches = room.presentationSnapshot?.publicJudgementPresentations?.filter((fact) =>
    fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.status === "FINAL"
    && fact.targetId === room.meId && fact.judgingPlayerId === room.meId
    && Boolean(fact.resolutionId && fact.effectiveCard?.id)
    && fact.eventId === action.presentation?.readyAfterEventId) ?? [];
  return matches.length === 1 ? matches[0] : null;
}

function localGuoJiaArrival(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || !isLocalHumanOrTestGuoJia(room)
    || !Number.isSafeInteger(room.serverNow)) return null;
  const now = room.serverNow as number;
  const matches = (room.timeline ?? []).flatMap((event) => {
    if (event.type !== "card" || event.action !== "gain" || event.presentation !== false
      || !("privateToPlayerId" in event) || event.privateToPlayerId !== room.meId) return [];
    const proof = event.privateHandTransfer;
    if (!proof || proof.semantics !== "PRIVATE_PROVEN" || proof.transferId !== event.id
      || proof.sourceZone !== "judgement" || proof.sourcePlayerId !== room.meId || proof.recipientId !== room.meId
      || proof.destinationZone !== "hand" || proof.cardId !== event.card.id
      || !proof.rootEventId || !proof.rootResolutionId
      || !privateProofWindowContains({ lower: now, upper: now }, proof.committedAt, proof.revealUntil, PRIVATE_HAND_REVEAL_DURATION_MS)
      || now >= proof.revealUntil) return [];
    const sameCard = (card: { id: string; kind: string; suit: string; rank: string }) =>
      card.id === event.card.id && card.kind === event.card.kind && card.suit === event.card.suit && card.rank === event.card.rank;
    if (!room.myHand.some(sameCard)) return [];
    const final = room.presentationSnapshot?.publicJudgementPresentations?.filter((fact) =>
      fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.status === "FINAL"
      && fact.targetId === room.meId && fact.judgingPlayerId === room.meId
      && fact.eventId === proof.rootEventId && fact.resolutionId === proof.rootResolutionId && sameCard(fact.effectiveCard)) ?? [];
    return final.length === 1 ? [{ proof, final: final[0] }] : [];
  });
  return matches.length === 1 ? matches[0] : null;
}

/** A committed physical Attack and its public damage identify the Legacy scope. */
function localGuoJiaLegacyDamage(room: Room | null, binding?: { rootEventId?: string; interactionId?: string; frameId?: string }) {
  if (!localReadEnabled() || room?.status !== "playing"
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)
    || !room.players.some((player) => player.id === room.meId && player.alive)) return null;
  const snapshot = room.presentationSnapshot;
  if (!snapshot) return null;
  const facts = [...(snapshot.publicEventFacts ?? []), ...(snapshot.retainedPublicEventFacts ?? [])];
  const matches = facts.filter((fact) => {
    if (binding && (fact.rootEventId !== binding.rootEventId || fact.identity?.interactionId !== binding.interactionId
      || fact.identity?.rootFrameId !== binding.frameId)) return false;
    const outcome = fact.committedOutcome, change = outcome?.changes[0];
    const target = room.players.find((player) => player.id === fact.affectedPlayerIds[0] && player.hero === "guo-jia" && player.alive && (player.hp ?? 0) > 0);
    const source = room.players.find((player) => player.id === fact.actorId && player.alive);
    if (fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.category !== "DAMAGE_APPLIED"
      || !target || !source || source.id === target.id || fact.affectedPlayerIds.length !== 1 || !fact.rootEventId
      || !fact.identity?.interactionId || !fact.identity.rootFrameId || fact.frameId !== fact.identity.rootFrameId
      || outcome?.semantics !== "PROVEN" || outcome.visibility !== "PUBLIC" || outcome.eventId !== fact.eventId
      || outcome.rootEventId !== fact.rootEventId || outcome.identity.interactionId !== fact.identity.interactionId
      || outcome.identity.rootFrameId !== fact.identity.rootFrameId || outcome.source.kind !== "damage"
      || outcome.source.cardKind !== "Attack" || outcome.source.label !== "Attack" || outcome.changes.length !== 1
      || change?.kind !== "DAMAGE_APPLIED" || change.playerId !== target.id || change.amount !== 1) return false;
    const roots = (room.timelineHistory ?? room.timeline).filter((event) => event.id === fact.rootEventId);
    const root = roots[0];
    return roots.length === 1 && root.type === "card" && root.action === "play" && root.presentation !== false
      && !root.privateToPlayerId && root.playedAs === undefined && root.card.kind === "Attack"
      && Boolean(root.resolutionId) && (!fact.resolutionId || fact.resolutionId === root.resolutionId);
  });
  const scene = snapshot.interaction ?? room.presentationV2?.interactionScene;
  const scoped = matches.length <= 1 || binding ? matches : matches.filter((fact) => scene?.semantics === "PROVEN"
    ? fact.identity.interactionId === scene.interactionId && fact.identity.rootFrameId === scene.rootFrameId
    : fact.eventId === snapshot.retainedPublicEvent?.eventId);
  if (scoped.length !== 1) return null;
  const fact = scoped[0];
  return { fact, sourceId: fact.actorId!, targetId: fact.affectedPlayerIds[0] };
}

/** The viewer's private distribution is bound to the public damage by exact causal IDs. */
function localGuoJiaLegacyArrival(room: Room | null) {
  if (!room || !Number.isSafeInteger(room.serverNow)) return null;
  const matches = room.timeline.flatMap((event) => {
    if (event.type !== "card" || event.action !== "gain" || event.presentation !== false || event.privateToPlayerId !== room.meId) return [];
    const proof = event.privateHandTransfer;
    if (!proof || proof.semantics !== "PRIVATE_PROVEN" || proof.transferId !== event.id || proof.cardId !== event.card.id
      || proof.recipientId !== room.meId || proof.sourceZone !== "distribution" || proof.destinationZone !== "hand"
      || !proof.rootEventId || !proof.interactionId || !proof.frameId
      || !privateProofWindowContains({ lower: room.serverNow!, upper: room.serverNow! }, proof.committedAt, proof.revealUntil, PRIVATE_HAND_REVEAL_DURATION_MS)
      || room.serverNow! >= proof.revealUntil
      || !room.myHand.some((card) => card.id === event.card.id && card.kind === event.card.kind
        && card.suit === event.card.suit && card.rank === event.card.rank)) return [];
    const damage = localGuoJiaLegacyDamage(room, proof);
    if (!damage || proof.sourcePlayerId !== damage.targetId
      || proof.rootResolutionId !== undefined && proof.rootResolutionId !== damage.fact.resolutionId) return [];
    return [proof];
  });
  return matches.length > 0 ? matches : null;
}

function localGuoJiaLegacyWindow(room: Room | null) {
  const damage = localGuoJiaLegacyDamage(room);
  if (!room || !damage || room.phase !== "response" || room.currentAction?.actorId !== damage.targetId) return null;
  const scene = room.presentationSnapshot?.interaction ?? room.presentationV2?.interactionScene;
  if (!scene || scene.semantics !== "PROVEN" || scene.stage !== "DAMAGE"
    || scene.interactionId !== damage.fact.identity.interactionId || scene.rootFrameId !== damage.fact.identity.rootFrameId
    || scene.activeFrameId !== scene.rootFrameId || scene.sourceId !== damage.sourceId || scene.activeSourceId !== damage.sourceId
    || scene.activeResolverId !== damage.targetId || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== damage.targetId) return null;
  const action = room.currentAction;
  if (action.kind === "trigger" && action.triggerEvent === "damage_suffered") {
    if (room.meId === damage.targetId && (!action.legalActions.includes("trigger")
      || !action.triggerOptions?.some((option) => option.effectId === "guo_jia_legacy"))) return null;
    return { ...damage, kind: "choice" as const };
  }
  if (action.kind === "card_distribution") {
    if (room.meId === damage.targetId && (!action.legalActions.includes("trigger") || action.distribution?.cards.length !== 2)) return null;
    return { ...damage, kind: "distribution" as const };
  }
  return null;
}

export function isLocalGuoJiaLegacyPostHint(current: Room | null, candidate: Room, action: string, provider: unknown): boolean {
  const window = localGuoJiaLegacyWindow(current);
  if (!current || !window || current.meId !== window.targetId || candidate.code !== current.code || candidate.status !== "playing"
    || !(candidate.meId === current.meId || current.isTestController && candidate.isTestController)) return false;
  const legal = current.currentAction?.legalActions ?? [];
  if (window.kind === "distribution") return action === "trigger" && provider === "private_card_distribution" && legal.includes("trigger");
  return action === "trigger" && provider === "guo_jia_legacy" && legal.includes("trigger")
    || action === "decline_trigger" && provider === undefined && legal.includes("decline_trigger");
}

export function isLocalGuoJiaLegacySuccessor(current: Room | null, candidate: Room): boolean {
  const window = localGuoJiaLegacyWindow(current);
  const next = window && localGuoJiaLegacyDamage(candidate, {
    rootEventId: window.fact.rootEventId, interactionId: window.fact.identity.interactionId, frameId: window.fact.identity.rootFrameId,
  });
  return Boolean(current && window && next && candidate.code === current.code && candidate.meId === current.meId
    && candidate.status === "playing" && candidate.actionRevision && candidate.actionRevision !== current.actionRevision
    && ["play", "play-struck"].includes(candidate.phase ?? "") && candidate.currentAction?.kind === "turn"
    && candidate.currentAction.actorId === window.sourceId && next.sourceId === window.sourceId && next.targetId === window.targetId
    && next.fact.eventId === window.fact.eventId && next.fact.rootEventId === window.fact.rootEventId
    && next.fact.identity.interactionId === window.fact.identity.interactionId
    && next.fact.identity.rootFrameId === window.fact.identity.rootFrameId);
}

/** A trigger POST is a hint; the current viewer's clocked GET owns the private arrival. */
export function isLocalGuoJiaPostHint(current: Room | null, candidate: Room): boolean {
  return Boolean(localGuoJiaJudgement(current) && current && candidate.code === current.code
    && candidate.status === "playing" && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

export function isLocalGuoJiaSuccessor(current: Room | null, candidate: Room): boolean {
  const judgement = localGuoJiaJudgement(current);
  const arrival = localGuoJiaArrival(candidate);
  return Boolean(current && judgement && arrival && candidate.code === current.code && candidate.meId === current.meId
    && candidate.actionRevision && candidate.actionRevision !== current.actionRevision
    && arrival.proof.rootEventId === judgement.eventId && arrival.proof.rootResolutionId === judgement.resolutionId
    && arrival.proof.cardId === judgement.effectiveCard.id);
}

// Cavalry is supported only for the server-proven, single physical Attack root.
// The judging player is the source, while the Attack target remains distinct.
function localCavalryScope(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response"
    || !room.actionRevision || !room.publicPresentationTurn || !Number.isSafeInteger(room.publicPresentationTurn.epoch)
    || room.players.some((player) => player.isBot || player.isTestPlayer && (!room.isTestRoom || !room.isTestController))) return null;
  const snapshot = room.presentationSnapshot, scene = snapshot?.interaction, identity = snapshot?.identity;
  if (!scene || !identity || scene.semantics !== "PROVEN" || !scene.interactionId || !scene.rootFrameId
    || scene.activeFrameId !== scene.rootFrameId || scene.continuity?.relation !== "ROOT_FRAME"
    || scene.interactionId !== identity.interactionId || scene.checkpointId !== identity.checkpointId
    || scene.presentationRevision !== identity.presentationRevision || !Array.isArray(scene.targetIds) || scene.targetIds.length !== 1
    || !Array.isArray(scene.activeTargetIds)) return null;
  const sourceId = scene.sourceId, targetId = scene.targetIds[0];
  const source = room.players.find((player) => player.id === sourceId && player.alive && player.hero === "ma-chao");
  const target = room.players.find((player) => player.id === targetId && player.alive);
  if (!source || !target || source.id === target.id || source.seat !== room.turnSeat
    || scene.activeSourceId !== source.id || scene.effect !== "card") return null;
  return { scene, identity, sourceId: source.id, targetId };
}

function localCavalryAttack(room: Room | null) {
  const scope = localCavalryScope(room);
  if (!room || !scope) return null;
  const { scene, identity, sourceId, targetId } = scope;
  const root = room.presentationSnapshot?.rootAction;
  if (scene.stage !== "ATTACK_RESPONSE" || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== targetId
    || root?.semantics !== "PROVEN" || root.action !== "ATTACK" || !("physicalCardKind" in root)
    || root.physicalCardKind !== "Attack" || root.playedAs !== undefined || root.physicalActorId && root.physicalActorId !== sourceId
    || root.sourceId !== sourceId || root.targetId !== targetId || root.interactionId !== scene.interactionId
    || root.rootFrameId !== scene.rootFrameId || root.activeFrameId !== scene.rootFrameId
    || root.checkpointId !== identity.checkpointId || root.presentationRevision !== identity.presentationRevision) return null;
  const events = room.timeline.filter((event) => event.id === root.rootEventId);
  const event = events[0];
  if (events.length !== 1 || event.type !== "card" || event.action !== "play" || event.presentation === false
    || event.privateToPlayerId || event.playedAs !== undefined || event.card.kind !== "Attack"
    || !event.resolutionId || !event.card.id) return null;
  return { ...scope, rootEventId: event.id, resolutionId: event.resolutionId, cardId: event.card.id };
}

function localCavalryPrompt(room: Room | null) {
  const attack = localCavalryAttack(room), action = room?.currentAction;
  return room && attack && room.meId === attack.sourceId && room.isMyAction
    && attack.scene.decisionActorId === room.meId && attack.scene.activeResolverId === attack.targetId
    && action?.version === 3 && action.kind === "trigger" && action.actorId === room.meId
    && action.triggerEvent === "attack_targeted" && action.legalActions.includes("trigger")
    && action.legalActions.includes("decline_trigger") && action.triggerOptions?.length === 1
    && action.triggerOptions[0].effectId === "ma_chao_cavalry" && action.triggerOptions[0].selection === null
    && Boolean(action.presentation?.readyAfterEventId) ? attack : null;
}

function localCavalryJudgement(room: Room | null) {
  const scope = localCavalryScope(room);
  if (!room || !scope) return null;
  const { scene, sourceId } = scope;
  if (scene.stage !== "JUDGEMENT" || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== sourceId
    || !scene.decisionActorId || scene.activeResolverId !== scene.decisionActorId
    || !room.players.some((player) => player.id === scene.decisionActorId && player.alive && player.hero === "simayi")) return null;
  const facts = room.presentationSnapshot?.publicJudgementPresentations?.filter((fact) =>
    fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.phase === "ORIGINAL" && fact.status === "PROVISIONAL"
    && fact.purpose === "cavalry" && fact.continuationKind === "attack_targeted"
    && fact.targetId === sourceId && fact.judgingPlayerId === sourceId && fact.eventId === fact.judgementId
    && fact.causal?.interactionId === scene.interactionId && fact.causal.frameId === scene.rootFrameId
    && !fact.causal.parentFrameId && Boolean(fact.resolutionId && fact.originatingAction)
    && fact.originatingAction?.resolutionId === fact.resolutionId) ?? [];
  if (facts.length !== 1) return null;
  const fact = facts[0], rootEventId = fact.originatingAction!.eventId;
  const events = room.timeline.filter((event) => event.id === rootEventId);
  const event = events[0];
  if (events.length !== 1 || event.type !== "card" || event.action !== "play" || event.presentation === false
    || event.privateToPlayerId || event.playedAs !== undefined || event.card.kind !== "Attack"
    || !event.card.id || event.resolutionId !== fact.resolutionId) return null;
  const action = room.currentAction;
  const ownChoice = room.meId === scene.decisionActorId && room.isMyAction && action?.version === 3
    && action.kind === "trigger" && action.actorId === room.meId && action.triggerEvent === "judgement_revealed"
    && action.legalActions.includes("trigger") && action.legalActions.includes("decline_trigger")
    && action.triggerOptions?.length === 1 && action.triggerOptions[0].effectId === "sima_yi_guicai"
    && action.triggerOptions[0].selection?.type === "cards" && action.triggerOptions[0].selection.min === 1
    && action.triggerOptions[0].selection.max === 1 && action.presentation?.readyAfterEventId === fact.judgementId
    && action.presentation.resolutionId === fact.resolutionId;
  if (room.meId !== sourceId && !ownChoice) return null;
  return { ...scope, rootEventId, resolutionId: fact.resolutionId!, cardId: event.card.id, fact, ownChoice };
}

export function isLocalCavalryRead(room: Room | null): boolean {
  return Boolean(localCavalryPrompt(room) || localCavalryJudgement(room));
}

export function isLocalCavalryPostHint(current: Room | null, candidate: Room, action: string, provider: unknown,
  cardId: unknown, cardIds: unknown): boolean {
  if (!current || candidate.code !== current.code || candidate.status !== "playing"
    || candidate.meId !== current.meId && !(current.isTestController && candidate.isTestController)) return false;
  const attack = localCavalryPrompt(current);
  if (attack) return cardId === undefined && cardIds === undefined
    && (action === "trigger" && provider === "ma_chao_cavalry" || action === "decline_trigger" && provider === undefined);
  const judgement = localCavalryJudgement(current), selection = current.currentAction?.triggerOptions?.[0]?.selection;
  if (!judgement?.ownChoice || selection?.type !== "cards") return false;
  if (action === "decline_trigger") return provider === undefined && cardId === undefined && cardIds === undefined;
  const selected = typeof cardId === "string" && cardIds === undefined ? cardId
    : cardId === undefined && Array.isArray(cardIds) && cardIds.length === 1 && typeof cardIds[0] === "string" ? cardIds[0] : null;
  return action === "trigger" && provider === "sima_yi_guicai" && Boolean(selected
    && selection.eligibleCardIds.includes(selected) && current.myHand.some((card) => card.id === selected));
}

function localCavalrySameRead(current: Room, candidate: Room): boolean {
  return candidate.code === current.code && candidate.meId === current.meId && candidate.status === "playing"
    && Boolean(candidate.actionRevision && candidate.actionRevision !== current.actionRevision)
    && Number.isSafeInteger(current.publicPresentationTurn?.epoch)
    && candidate.publicPresentationTurn?.epoch === current.publicPresentationTurn?.epoch;
}

/** A private checkpoint can withhold publication while the existing clocked read settles. */
export function isLocalCavalryPending(current: Room | null, candidate: Room): boolean {
  return Boolean(current && isLocalCavalryRead(current) && localCavalrySameRead(current, candidate)
    && candidate.phase === "resolving" && candidate.currentAction?.kind === "none");
}

/** Publish only a public Judgement or resumed Dodge for the original physical Attack. */
export function isLocalCavalrySuccessor(current: Room | null, candidate: Room): boolean {
  if (!current || !localCavalrySameRead(current, candidate)) return false;
  const attack = localCavalryPrompt(current), judgement = localCavalryJudgement(current);
  const origin = attack ?? judgement;
  if (!origin) return false;
  const nextJudgement = localCavalryJudgement(candidate);
  const sameRoot = (next: NonNullable<ReturnType<typeof localCavalryJudgement>>) =>
    next.sourceId === origin.sourceId && next.targetId === origin.targetId && next.rootEventId === origin.rootEventId
    && next.resolutionId === origin.resolutionId && next.cardId === origin.cardId
    && next.scene.interactionId === origin.scene.interactionId && next.scene.rootFrameId === origin.scene.rootFrameId;
  if (nextJudgement && sameRoot(nextJudgement)) {
    return Boolean(attack && !judgement && nextJudgement.scene.presentationRevision! > origin.scene.presentationRevision!);
  }
  if (attack) {
    const resumed = localCavalryAttack(candidate), action = candidate.currentAction;
    if (resumed && action?.kind === "response" && action.requirement === "dodge" && action.actorId === origin.targetId
      && resumed.rootEventId === origin.rootEventId && resumed.cardId === origin.cardId
      && resumed.resolutionId === origin.resolutionId && resumed.scene.interactionId === origin.scene.interactionId
      && resumed.scene.rootFrameId === origin.scene.rootFrameId && resumed.sourceId === origin.sourceId
      && resumed.targetId === origin.targetId) return true;
  }
  const roots = candidate.timeline.filter((event) => event.id === origin.rootEventId);
  const root = roots[0];
  if (roots.length !== 1 || root.type !== "card" || root.action !== "play" || root.presentation === false
    || root.privateToPlayerId || root.playedAs !== undefined || root.card.kind !== "Attack"
    || root.card.id !== origin.cardId || root.resolutionId !== origin.resolutionId) return false;
  const facts = candidate.presentationSnapshot?.publicJudgementPresentations?.filter((fact) =>
    fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.purpose === "cavalry"
    && fact.continuationKind === "attack_targeted" && fact.targetId === origin.sourceId
    && fact.judgingPlayerId === origin.sourceId && fact.originatingAction?.eventId === origin.rootEventId
    && fact.originatingAction.resolutionId === origin.resolutionId && fact.resolutionId === origin.resolutionId
    && fact.causal?.interactionId === origin.scene.interactionId && fact.causal.frameId === origin.scene.rootFrameId
    && !fact.causal.parentFrameId && (!judgement || fact.judgementId === judgement.fact.judgementId)) ?? [];
  const finals = facts.filter((fact) => fact.status === "FINAL");
  if (finals.length !== 1) return false;
  const final = finals[0];
  if (final.phase === "ORIGINAL") return facts.length === 1 && final.eventId === final.judgementId && !final.replacement;
  const replacement = final.replacement;
  const originals = facts.filter((fact) => fact.phase === "ORIGINAL" && fact.status === "PROVISIONAL"
    && fact.eventId === final.judgementId && fact.originalCard.id === final.originalCard.id);
  if (facts.length !== 2 || originals.length !== 1 || !replacement || replacement.eventId !== final.eventId
    || replacement.effectId !== "sima_yi_guicai" || replacement.fromZone !== "HAND" || replacement.toZone !== "JUDGEMENT"
    || replacement.actorId !== replacement.materialOwnerId || replacement.physicalCardId !== final.effectiveCard.id) return false;
  return !judgement?.ownChoice || Boolean(replacement.actorId === current.meId
    && current.myHand.some((card) => card.id === replacement.physicalCardId)
    && !candidate.myHand.some((card) => card.id === replacement.physicalCardId));
}

function localLightningJudgement(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing"
    || !room.players.some((player) => player.id === room.meId && player.hero === "simayi" && !player.isBot)) return null;
  const action = room.currentAction;
  if (action?.kind !== "trigger" || action.actorId !== room.meId || action.triggerEvent !== "judgement_revealed"
    || !action.legalActions.some((choice) => choice === "trigger" || choice === "decline_trigger")
    || !action.triggerOptions?.some((option) => option.effectId === "sima_yi_guicai")) return null;
  const matches = room.presentationSnapshot?.publicJudgementPresentations?.filter((fact) =>
    fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.status === "PROVISIONAL"
    && fact.phase === "ORIGINAL" && fact.purpose === "lightning" && fact.continuationKind === "delayed"
    && fact.sourceCard?.kind === "Lightning" && Boolean(fact.sourceCard.id && fact.resolutionId
      && fact.causal?.interactionId && fact.causal.frameId)
    && fact.targetId === fact.judgingPlayerId && fact.targetId !== room.meId
    && room.players.some((player) => player.id === fact.targetId && !player.isBot && player.hero !== "guo-jia")
    && fact.eventId === fact.judgementId && fact.eventId === action.presentation?.readyAfterEventId
    && fact.resolutionId === action.presentation?.resolutionId) ?? [];
  return matches.length === 1 ? matches[0] : null;
}

function isLocalLightningDamageResult(current: Room, candidate: Room): boolean {
  const judgement = localLightningJudgement(current);
  const causal = judgement?.causal;
  if (!judgement || !causal || !current.actionRevision || candidate.code !== current.code || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || candidate.phase !== "draw" || candidate.currentAction?.kind !== "turn"
    || candidate.currentAction.actorId !== judgement.targetId) return false;
  const finals = candidate.presentationSnapshot?.publicJudgementPresentations?.filter((fact) =>
    fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.status === "FINAL"
    && fact.judgementId === judgement.judgementId && fact.targetId === judgement.targetId
    && fact.judgingPlayerId === judgement.judgingPlayerId && fact.purpose === "lightning" && fact.continuationKind === "delayed"
    && fact.sourceCard?.kind === "Lightning" && fact.sourceCard.id === judgement.sourceCard?.id
    && fact.resolutionId === judgement.resolutionId && fact.causal?.interactionId === causal.interactionId
    && fact.causal.frameId === causal.frameId && fact.judgementStatus === "satisfied") ?? [];
  if (finals.length !== 1) return false;
  const final = finals[0];
  if (final.phase === "ORIGINAL") {
    if (final.eventId !== judgement.eventId || final.replacement) return false;
  } else if (final.phase === "REPLACEMENT") {
    const replacement = final.replacement;
    if (!replacement || replacement.eventId !== final.eventId || replacement.actorId !== current.meId
      || replacement.materialOwnerId !== current.meId || replacement.physicalCardId !== final.effectiveCard.id
      || replacement.effectId !== "sima_yi_guicai" || replacement.fromZone !== "HAND" || replacement.toZone !== "JUDGEMENT") return false;
  } else return false;
  const damages = candidate.presentationSnapshot?.retainedPublicEventFacts?.filter((fact) =>
    fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "DAMAGE_APPLIED"
    && fact.rootEventId === final.eventId && fact.resolutionId === judgement.resolutionId
    && fact.identity?.interactionId === causal.interactionId && fact.identity.rootFrameId === causal.frameId
    && fact.frameId === causal.frameId && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === judgement.targetId) ?? [];
  if (damages.length !== 1) return false;
  const damage = damages[0];
  const outcome = damage.committedOutcome;
  return Boolean(outcome && outcome.semantics === "PROVEN" && outcome.visibility === "PUBLIC"
    && outcome.eventId === damage.eventId && outcome.rootEventId === final.eventId
    && outcome.frameId === causal.frameId && outcome.identity?.interactionId === causal.interactionId
    && outcome.identity.rootFrameId === causal.frameId && outcome.source?.kind === "damage" && outcome.source.label === "Lightning"
    && Array.isArray(outcome.changes) && outcome.changes.length === 1 && outcome.changes[0].kind === "DAMAGE_APPLIED"
    && outcome.changes[0].playerId === judgement.targetId && outcome.changes[0].amount === 3);
}

/** A POST view can only hint; the original viewer's fresh GET owns the result and clock. */
export function isLocalLightningPostHint(current: Room | null, candidate: Room): boolean {
  return Boolean(current && (candidate.meId === current.meId || current.isTestController && candidate.isTestController)
    && isLocalLightningDamageResult(current, candidate));
}

export function isLocalLightningSuccessor(current: Room | null, candidate: Room): boolean {
  return Boolean(current && candidate.meId === current.meId && isLocalLightningDamageResult(current, candidate));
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

function isLocalJijiangDodgeWindow(room: Room | null): room is Room {
  if (!localReadEnabled() || room?.status !== "playing") return false;
  const snapshot = room.presentationSnapshot;
  const root = snapshot?.rootAction;
  const action = room.currentAction;
  if (action?.kind !== "response" || action.requirement !== "dodge" || action.actorId !== room.meId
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

export function isLocalJijiangDodge(room: Room | null): boolean {
  const action = room?.currentAction;
  return isLocalJijiangDodgeWindow(room) && action?.kind === "response" && action.legalActions.includes("respond")
    && Boolean(action.options?.some((option) => option.providerId === "card" && option.satisfies === "dodge"
      && !option.playedAs && option.selection?.eligibleCardIds.length));
}

function isLocalJijiangDodgeDecline(room: Room | null): room is Room {
  return isLocalJijiangDodgeWindow(room) && Boolean(room.currentAction?.legalActions.includes("decline_response"));
}

function isLocalJijiangDamageResult(current: Room, candidate: Room): boolean {
  const root = current.presentationSnapshot?.rootAction;
  const fact = candidate.presentationSnapshot?.retainedPublicEvent;
  const outcome = fact?.committedOutcome;
  if (!root || !current.actionRevision || candidate.code !== current.code || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || candidate.currentAction?.kind !== "turn" || candidate.currentAction.actorId !== root.sourceId
    || !fact || fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.category !== "DAMAGE_APPLIED"
    || !fact.eventId || fact.eventId === root.rootEventId || fact.rootEventId !== root.rootEventId
    || fact.actorId !== root.sourceId || !Array.isArray(fact.affectedPlayerIds) || fact.affectedPlayerIds.length !== 1 || fact.affectedPlayerIds[0] !== root.targetId
    || fact.identity?.interactionId !== root.interactionId || fact.identity?.rootFrameId !== root.rootFrameId
    || fact.frameId !== root.rootFrameId || !outcome || outcome.semantics !== "PROVEN" || outcome.visibility !== "PUBLIC"
    || outcome.eventId !== fact.eventId || outcome.rootEventId !== root.rootEventId
    || outcome.identity?.interactionId !== root.interactionId || outcome.identity?.rootFrameId !== root.rootFrameId
    || outcome.source?.kind !== "damage" || outcome.source.cardKind !== "Attack" || outcome.source.label !== "Attack"
    || !Array.isArray(outcome.changes) || outcome.changes.length !== 1) return false;
  const change = outcome.changes[0];
  return change.kind === "DAMAGE_APPLIED" && change.playerId === root.targetId && change.amount === 1;
}

/** The POST only hints at a committed result. The target's fresh GET owns publication. */
export function isLocalJijiangDamagePostHint(current: Room | null, candidate: Room): boolean {
  return isLocalJijiangDodgeDecline(current)
    && (candidate.meId === current.meId || Boolean(current.isTestController && candidate.isTestController))
    && isLocalJijiangDamageResult(current, candidate);
}

export function isLocalJijiangDamageSuccessor(current: Room | null, candidate: Room): boolean {
  return isLocalJijiangDodgeDecline(current) && candidate.meId === current.meId
    && isLocalJijiangDamageResult(current, candidate);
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

/** Only an ordinary, publicly proven Attack against this viewer can select the local armor flow. */
function localEightTrigramsRoot(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing"
    || !room.players.some((player) => player.id === room.meId && !player.isBot)) return null;
  const action = room.currentAction;
  const snapshot = room.presentationSnapshot;
  const root = snapshot?.rootAction;
  if (action?.kind !== "response" || action.requirement !== "dodge" || action.actorId !== room.meId
    || !action.legalActions.some((value) => value === "respond" || value === "decline_response")
    || root?.semantics !== "PROVEN" || root.action !== "ATTACK" || !("physicalCardKind" in root)
    || root.physicalCardKind !== "Attack" || root.playedAs !== undefined || root.targetId !== room.meId
    || !root.sourceId || root.sourceId === root.targetId || root.physicalActorId && root.physicalActorId !== root.sourceId
    || !root.rootEventId || !root.interactionId || !root.rootFrameId
    || root.interactionId !== snapshot?.identity?.interactionId || root.checkpointId !== snapshot?.identity?.checkpointId) return null;
  const events = room.timeline.filter((event) => event.id === root.rootEventId);
  const event = events[0];
  if (events.length !== 1 || event.type !== "card" || event.action !== "play" || event.presentation === false
    || event.privateToPlayerId || event.playedAs !== undefined || event.card.kind !== "Attack" || !event.resolutionId) return null;
  return { root, resolutionId: event.resolutionId };
}

function localEightTrigramsJudgement(room: Room, attack: NonNullable<ReturnType<typeof localEightTrigramsRoot>>) {
  const { root, resolutionId } = attack;
  const snapshot = room.presentationSnapshot;
  const judgements = snapshot?.publicJudgementPresentations?.filter((fact) => fact.semantics === "PROVEN"
    && fact.visibility === "PUBLIC" && fact.status === "FINAL" && fact.purpose === "eight_trigrams"
    && fact.continuationKind === "response" && fact.targetId === root.targetId && fact.judgingPlayerId === root.targetId
    && fact.originatingAction?.eventId === root.rootEventId && fact.originatingAction.resolutionId === resolutionId
    && fact.causal?.interactionId === root.interactionId && fact.causal.frameId === root.rootFrameId
    && Boolean(fact.eventId && fact.effectiveCard?.id)) ?? [];
  if (judgements.length !== 1) return null;
  const judgement = judgements[0];
  const effects = snapshot?.publicCardEffects.filter((effect) => effect.semantics === "PROVEN"
    && effect.effectId === "eight_trigrams_dodge" && effect.effectClass === "JUDGEMENT"
    && effect.eventId === judgement.eventId && effect.activationOwnerId === root.targetId && effect.targetId === root.targetId
    && effect.rootEventId === root.rootEventId && effect.rootResolutionId === resolutionId
    && effect.materials.length === 1 && effect.materials[0].cardId === judgement.effectiveCard.id
    && effect.cards.length === 1 && effect.cards[0].id === judgement.effectiveCard.id
    && effect.cards[0].kind === judgement.effectiveCard.kind && effect.cards[0].suit === judgement.effectiveCard.suit
    && effect.cards[0].rank === judgement.effectiveCard.rank) ?? [];
  if (effects.length !== 1) return null;
  const effect = effects[0];
  if (judgement.judgementStatus === "satisfied" && effect.resultingCardKind === "Dodge"
    && effect.outcome === "JUDGEMENT_SUCCEEDED_AS_DODGE") return "satisfied" as const;
  if (judgement.judgementStatus === "unsatisfied" && effect.resultingCardKind === undefined
    && effect.outcome === "JUDGEMENT_FAILED") return "unsatisfied" as const;
  return null;
}

export function isLocalEightTrigramsWindow(room: Room | null): boolean {
  const attack = localEightTrigramsRoot(room);
  if (!room || !attack) return false;
  const action = room.currentAction;
  return Boolean(action?.legalActions.includes("respond") && action.options?.some((option) =>
    option.providerId === "eight_trigrams_dodge" && option.satisfies === "dodge"))
    || localEightTrigramsJudgement(room, attack) === "unsatisfied";
}

/** The POST is a hint; only the current viewer's authorized clocked GET can publish the judgement. */
export function isLocalEightTrigramsPostHint(current: Room | null, candidate: Room): boolean {
  return Boolean(current && isLocalEightTrigramsWindow(current)
    && current.currentAction?.options?.some((option) => option.providerId === "eight_trigrams_dodge")
    && candidate.code === current.code && candidate.status === "playing"
    && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

export function isLocalEightTrigramsResponsePostHint(current: Room | null, candidate: Room): boolean {
  const attack = localEightTrigramsRoot(current);
  return Boolean(current && attack && localEightTrigramsJudgement(current, attack) === "unsatisfied"
    && candidate.code === current.code && candidate.status === "playing"
    && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

export function isLocalEightTrigramsSuccessor(current: Room | null, candidate: Room): boolean {
  const attack = localEightTrigramsRoot(current);
  if (!current || !attack || !isLocalEightTrigramsPostHint(current, candidate) || candidate.meId !== current.meId
    || !current.currentAction?.options?.some((option) => option.providerId === "eight_trigrams_dodge")
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision) return false;
  const outcome = localEightTrigramsJudgement(candidate, attack);
  if (outcome === "satisfied") return candidate.currentAction?.kind === "turn" && candidate.currentAction.actorId === attack.root.sourceId;
  const next = localEightTrigramsRoot(candidate);
  return outcome === "unsatisfied" && Boolean(next && next.root.rootEventId === attack.root.rootEventId
    && next.root.interactionId === attack.root.interactionId && next.root.rootFrameId === attack.root.rootFrameId
    && next.root.sourceId === attack.root.sourceId && next.root.targetId === attack.root.targetId
    && next.resolutionId === attack.resolutionId);
}

/** After a failed judgement, a physical Dodge or a proven hit uses the same clocked read barrier. */
export function isLocalEightTrigramsResponseSuccessor(current: Room | null, candidate: Room): boolean {
  const attack = localEightTrigramsRoot(current);
  if (!current || !attack || localEightTrigramsJudgement(current, attack) !== "unsatisfied"
    || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || candidate.currentAction?.kind !== "turn" || candidate.currentAction.actorId !== attack.root.sourceId) return false;
  const { root, resolutionId } = attack;
  const dodges = candidate.presentationSnapshot?.attackDodgeResponses?.filter((proof) => proof.rootEventId === root.rootEventId) ?? [];
  const dodge = dodges[0];
  if (dodges.length === 1 && dodge.semantics === "PROVEN" && dodge.counterRelation === "BLOCKS_TARGET_EFFECT"
    && dodge.interactionId === root.interactionId && dodge.rootFrameId === root.rootFrameId && dodge.rootResolutionId === resolutionId
    && dodge.rootSourceId === root.sourceId && dodge.targetId === root.targetId && dodge.responseActorId === root.targetId
    && dodge.rootCardKind === "Attack" && dodge.responseCardKind === "Dodge" && !dodge.entourage
    && dodge.responsePhysicalCardKind === undefined && dodge.responsePlayedAs === undefined && dodge.responseConversionEffectId === undefined
    && Boolean(dodge.responseEventId) && dodge.responseResolutionId === resolutionId) return true;
  const hits = candidate.presentationSnapshot?.attackHitSettlements.filter((proof) => proof.rootEventId === root.rootEventId) ?? [];
  const hit = hits[0];
  return hits.length === 1 && hit.semantics === "PROVEN" && hit.outcome === "ATTACK_DAMAGE_APPLIED"
    && Boolean(hit.eventId) && hit.rootResolutionId === resolutionId && hit.sourceId === root.sourceId && hit.targetId === root.targetId;
}

/** A candidate for a scoped read, including the first read before ownership is known. */
function localDyingSharedWindow(room: Room | null) {
  if (room?.status !== "playing" || room.phase !== "dying" || room.pending?.kind !== "dying"
    || !room.meId || !room.players.some((player) => player.id === room.meId)) return null;
  const window = normalizePublicSharedWindow(
    room.presentationV2?.sharedResponseWindow ?? room.presentationSnapshot?.sharedResponseWindow,
  );
  const action = room.currentAction;
  const dying = room.pendingDying;
  if (!window || window.mode !== "DYING_PEACH" || window.requesterId !== window.targetId
    || action?.version !== 3 || action.kind !== "dying" || action.deadline !== window.deadline
    || action.sharedWindow?.windowId !== window.windowId || (action.actorId !== null && action.actorId !== room.meId)
    || !dying || dying.targetId !== window.targetId || dying.deadline !== window.deadline) return null;
  return window;
}

export function isLocalDyingWindowRead(room: Room | null): boolean {
  return localReadEnabled() && Boolean(localDyingSharedWindow(room));
}

/** A successful private submission is a hint until the scoped GET confirms it. */
export function isLocalDyingPostHint(current: Room, candidate: Room, action: string): boolean {
  const window = localDyingSharedWindow(current);
  const decision = current.currentAction;
  return Boolean(localReadEnabled() && window?.expiryOwner === "canonical_server_v1" && window.stage === "COLLECTING"
    && decision?.actorId === current.meId && !decision.sharedWindow?.locked
    && (action === "respond" || action === "skip_rescue")
    && decision.legalActions.includes(action)
    && candidate.code === current.code && candidate.status === "playing"
    && (candidate.meId === current.meId || current.isTestController && candidate.isTestController));
}

/** Only a fresh, paired, server-marked window can retire its own timer mutation. */
export function ownsCanonicalDyingExpiry(options: {
  expected: PublicSharedResponseWindow;
  freshRoom: Room | null;
  clockRoom: Room | null;
  session: RoomSessionView;
  clock: { lower: number; generation: number } | null | undefined;
}): boolean {
  const { expected, freshRoom, clockRoom, session, clock } = options;
  if (!localReadEnabled() || !session.active || !session.instance || !session.viewerId || !clock
    || !Number.isFinite(clock.lower) || !freshRoom || freshRoom !== clockRoom
    || freshRoom.code !== session.roomCode || freshRoom.meId !== session.viewerId) return false;
  const window = localDyingSharedWindow(freshRoom);
  return Boolean(window?.expiryOwner === "canonical_server_v1" && window.stage === "COLLECTING"
    && expected.semantics === "PROVEN" && expected.mode === "DYING_PEACH" && expected.stage === "COLLECTING"
    && window.windowId === expected.windowId && window.deadline === expected.deadline
    && window.openedAt === expected.openedAt && window.requesterId === expected.requesterId
    && window.targetId === expected.targetId);
}

export function isBorrowedSwordAttackProvider(provider: string): boolean {
  return ["card", "guan_yu_red_card_attack", "zhao_yun_dodge_as_attack", "serpent_spear_attack"].includes(provider);
}

/** The protected Borrowed Sword choice is bound to its public root and exact viewer. */
function localBorrowedSwordDecision(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response"
    || !room.isMyAction || !room.actionRevision || !room.publicPresentationTurn
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return null;
  const pending = room.pendingBorrowedSword, action = room.currentAction;
  const snapshot = room.presentationSnapshot, scene = snapshot?.interaction, identity = snapshot?.identity;
  const chain = snapshot?.reactionChain, root = chain?.rootCard, link = chain?.publicEventLinks?.root;
  if (!pending || !action || action.version !== 3 || !identity || !scene || !chain || !root || !link
    || chain.semantics !== "PROVEN" || chain.rootEffectState !== "ACTIVE" || root.cardKind !== "BorrowedSword"
    || !pending.weaponId || root.sourceId !== pending.sourceId || root.targetId !== pending.holderId
    || root.interactionId !== identity.interactionId || chain.interactionId !== identity.interactionId
    || root.frameId !== scene.rootFrameId || chain.frameId !== scene.rootFrameId
    || scene.semantics !== "PROVEN" || scene.interactionId !== identity.interactionId
    || scene.checkpointId !== identity.checkpointId || scene.presentationRevision !== identity.presentationRevision
    || scene.decisionActorId !== room.meId || scene.activeResolverId !== room.meId
    || pending.actorId !== room.meId || action.actorId !== room.meId
    || !room.players.some((player) => player.id === room.meId && player.alive)
    || !room.players.some((player) => player.id === pending.sourceId && player.alive)
    || !room.players.some((player) => player.id === pending.holderId && player.alive)) return null;
  const events = room.timeline.filter((event) => event.id === link.eventId);
  const event = events[0];
  if (events.length !== 1 || event.type !== "card" || event.action !== "play" || event.presentation === false
    || event.privateToPlayerId || event.card.kind !== "BorrowedSword" || event.resolutionId !== link.resolutionId) return null;
  if (pending.stage === "choose_target") {
    if (pending.sourceId !== room.meId || pending.targetId !== pending.holderId || action.kind !== "borrowed_sword"
      || !action.legalActions.includes("choose_borrowed_sword_target") || scene.stage !== "SEQUENTIAL_CHOICE"
      || scene.continuity.relation !== "ROOT_FRAME" || scene.activeFrameId !== scene.rootFrameId
      || scene.sourceId !== pending.sourceId || scene.effect !== "Borrowed Sword"
      || scene.activeSourceId !== pending.sourceId || scene.activeTargetIds.length !== 1
      || scene.activeTargetIds[0] !== pending.holderId) return null;
  } else {
    if (pending.stage !== "force_attack" || pending.holderId !== room.meId || action.kind !== "response" || action.requirement !== "attack"
      || !action.legalActions.includes("decline_response") || scene.stage !== "FORCED_ACTION"
      || scene.effect !== "borrowed_sword_attack" || scene.continuity.relation !== "CHILD_FRAME"
      || !scene.activeFrameId || scene.activeFrameId === scene.rootFrameId || scene.parentFrameId !== scene.rootFrameId
      || !scene.rootOrigin || scene.rootOrigin.frameId !== scene.rootFrameId || scene.rootOrigin.sourceId !== pending.sourceId
      || scene.rootOrigin.effect !== "Borrowed Sword" || scene.rootOrigin.targetIds.length !== 1
      || scene.rootOrigin.targetIds[0] !== pending.holderId || scene.activeSourceId !== pending.holderId
      || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== pending.targetId
      || !room.players.some((player) => player.id === pending.targetId && player.alive)) return null;
  }
  return { pending, action };
}

export function isLocalBorrowedSwordRead(room: Room | null): boolean {
  return Boolean(localBorrowedSwordDecision(room));
}

export function isLocalBorrowedSwordPostHint(
  current: Room | null, candidate: Room, action: string, extra: Record<string, unknown>,
): boolean {
  const decision = localBorrowedSwordDecision(current);
  if (!current || !decision || candidate.code !== current.code || candidate.status !== "playing"
    || (candidate.meId !== current.meId && !(current.isTestController && candidate.isTestController))) return false;
  if (decision.pending.stage === "choose_target") {
    return action === "choose_borrowed_sword_target" && typeof extra.targetId === "string"
      && decision.pending.eligibleTargetIds.includes(extra.targetId);
  }
  if (action === "decline_response") return extra.providerId === undefined && extra.cardId === undefined && extra.cardIds === undefined;
  if (action !== "respond" || !decision.action.legalActions.includes("respond") || typeof extra.providerId !== "string"
    || !isBorrowedSwordAttackProvider(extra.providerId)) return false;
  const option = decision.action.options?.find((entry) => entry.providerId === extra.providerId && entry.satisfies === "attack");
  const selection = option?.selection;
  const ids = Array.isArray(extra.cardIds) ? extra.cardIds : typeof extra.cardId === "string" ? [extra.cardId] : [];
  return Boolean(selection?.type === "cards" && ids.length >= selection.min && ids.length <= selection.max
    && new Set(ids).size === ids.length && ids.every((id) => typeof id === "string" && selection.eligibleCardIds.includes(id)
      && current.myHand.some((card) => card.id === id && (extra.providerId !== "card" || card.kind === "Attack"))));
}

/** Retain only a committed result of the selected decision. The POST body is never authority. */
export function isLocalBorrowedSwordSuccessor(
  current: Room | null, candidate: Room, intent: LocalBorrowedSwordReadIntent, revision: string,
): boolean {
  const decision = localBorrowedSwordDecision(current);
  const before = current?.presentationSnapshot, scene = before?.interaction, identity = before?.identity;
  const link = before?.reactionChain?.publicEventLinks?.root, after = candidate.presentationSnapshot;
  if (!current || !decision || !scene || !identity || !link || !after || !Array.isArray(after.publicEventFacts)
    || current.actionRevision !== revision
    || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === revision
    || candidate.publicPresentationTurn?.epoch !== current.publicPresentationTurn?.epoch) return false;

  const { pending } = decision;
  if (intent.kind === "choose" && (pending.stage !== "choose_target" || !pending.eligibleTargetIds.includes(intent.targetId))
    || intent.kind === "decline" && pending.stage !== "force_attack"
    || intent.kind === "attack" && !isLocalBorrowedSwordPostHint(current, current, "respond",
      { providerId: intent.providerId, cardIds: intent.cardIds })) return false;
  const roots = current.timeline.filter((event) => event.id === link.eventId);
  const nextRoots = candidate.timeline.filter((event) => event.id === link.eventId);
  const root = roots[0], nextRoot = nextRoots[0];
  if (roots.length !== 1 || nextRoots.length !== 1 || root.type !== "card" || nextRoot.type !== "card"
    || root.action !== "play" || nextRoot.action !== "play" || root.presentation === false || nextRoot.presentation === false
    || root.privateToPlayerId || nextRoot.privateToPlayerId || root.resolutionId !== link.resolutionId
    || nextRoot.resolutionId !== link.resolutionId || root.card.kind !== "BorrowedSword"
    || nextRoot.card.id !== root.card.id || nextRoot.card.kind !== root.card.kind
    || nextRoot.card.suit !== root.card.suit || nextRoot.card.rank !== root.card.rank) return false;

  const weapons = current.players.find((player) => player.id === pending.holderId)?.equipmentCards
    .filter((card) => card.id === pending.weaponId) ?? [];
  const weapon = weapons[0];
  if (weapons.length !== 1 || cardDefinition(weapon.kind).equipmentSlot !== "weapon") return false;
  const sameWeapon = (card: typeof weapon) => card.id === weapon.id && card.kind === weapon.kind
    && card.suit === weapon.suit && card.rank === weapon.rank;
  const facts = [...after.publicEventFacts, ...(after.retainedPublicEventFacts ?? [])];
  const factEventMatches = (fact: (typeof facts)[number]) => {
    const events = candidate.timeline.filter((event) => event.id === fact.eventId);
    const event = events[0];
    return events.length === 1 && event.type === "message" && event.presentation !== false
      && !event.privateToPlayerId && event.actorId === fact.actorId && event.publicSequence === fact.order
      && (fact.resolutionId === undefined || event.resolutionId === fact.resolutionId);
  };
  const sameRoot = (fact: (typeof facts)[number]) => fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
    && fact.identity.interactionId === identity.interactionId && fact.identity.rootFrameId === scene.rootFrameId
    && fact.rootEventId === link.eventId && fact.actorId === pending.sourceId;

  if (intent.kind === "choose" && pending.stage === "choose_target"
    && pending.eligibleTargetIds.includes(intent.targetId)) {
    const next = after.interaction, nextIdentity = after.identity, chain = after.reactionChain;
    const choice = candidate.pendingBorrowedSword;
    if (choice?.stage === "force_attack" && choice.sourceId === pending.sourceId && choice.holderId === pending.holderId
      && choice.actorId === pending.holderId && choice.targetId === intent.targetId && choice.weaponId === pending.weaponId
      && next && nextIdentity && chain && next.semantics === "PROVEN" && next.stage === "FORCED_ACTION"
      && next.interactionId === identity.interactionId
      && next.effect === "borrowed_sword_attack" && next.continuity.relation === "CHILD_FRAME"
      && next.rootFrameId === scene.rootFrameId && next.parentFrameId === scene.rootFrameId
      && next.activeFrameId && next.activeFrameId !== scene.rootFrameId && next.rootOrigin?.frameId === scene.rootFrameId
      && next.rootOrigin.sourceId === pending.sourceId && next.rootOrigin.effect === "Borrowed Sword"
      && next.rootOrigin.targetIds.length === 1 && next.rootOrigin.targetIds[0] === pending.holderId
      && next.decisionActorId === pending.holderId && next.activeResolverId === pending.holderId
      && next.activeSourceId === pending.holderId && next.activeTargetIds.length === 1 && next.activeTargetIds[0] === intent.targetId
      && nextIdentity.interactionId === identity.interactionId && nextIdentity.presentationRevision === identity.presentationRevision + 1
      && next.checkpointId === nextIdentity.checkpointId && next.presentationRevision === nextIdentity.presentationRevision
      && chain.semantics === "PROVEN" && chain.rootEffectState === "ACTIVE" && chain.interactionId === identity.interactionId
      && chain.frameId === scene.rootFrameId && chain.rootCard?.frameId === scene.rootFrameId
      && chain.rootCard?.interactionId === identity.interactionId && chain.rootCard?.cardKind === "BorrowedSword"
      && chain.rootCard?.sourceId === pending.sourceId && chain.rootCard?.targetId === pending.holderId
      && chain.publicEventLinks?.root.eventId === link.eventId
      && chain.publicEventLinks?.root.resolutionId === link.resolutionId
      && candidate.players.find((player) => player.id === pending.holderId)?.equipmentCards.some(sameWeapon)) {
      const choices = facts.filter((fact) => sameRoot(fact) && fact.category === "EFFECT_APPLIED"
        && fact.effect?.kind === "target_choice" && fact.effect.label === "Borrowed Sword"
        && fact.frameId === next.activeFrameId && fact.parentFrameId === scene.rootFrameId
        && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === intent.targetId
        && fact.identity.checkpointId === nextIdentity.checkpointId
        && fact.identity.presentationRevision === nextIdentity.presentationRevision && factEventMatches(fact));
      if (choices.length === 1) return true;
    }
  }

  if (intent.kind === "decline" || intent.kind === "choose") {
    const transfers = facts.filter((fact) => sameRoot(fact) && fact.category === "CARD_TRANSFERRED"
      && fact.frameId === scene.activeFrameId && fact.parentFrameId === (scene.parentFrameId ?? undefined)
      && fact.resolutionId === link.resolutionId && fact.identity.checkpointId === identity.checkpointId
      && fact.identity.presentationRevision === identity.presentationRevision
      && fact.effect?.kind === "equipment_to_hand" && fact.affectedPlayerIds.length === 1
      && fact.affectedPlayerIds[0] === pending.holderId && fact.committedOutcome?.source.kind === "equipment"
      && fact.committedOutcome.changes.length === 1 && fact.committedOutcome.changes[0].kind === "CARD_TRANSFERRED"
      && fact.committedOutcome.changes[0].fromPlayerId === pending.holderId
      && fact.committedOutcome.changes[0].toPlayerId === pending.sourceId
      && fact.committedOutcome.changes[0].amount === 1 && fact.committedOutcome.changes[0].fromZone === "EQUIPMENT"
      && fact.committedOutcome.changes[0].toZone === "HAND" && factEventMatches(fact));
    if (transfers.length !== 1 || candidate.pendingBorrowedSword
      || candidate.players.some((player) => player.equipmentCards.some((card) => card.id === weapon.id))) return false;
    if (current.meId !== pending.sourceId) return true;
    const receipts = candidate.timeline.filter((event) => event.type === "card" && event.action === "gain"
      && event.presentation === false && event.privateToPlayerId === current.meId && sameWeapon(event.card)
      && event.privateHandTransfer?.semantics === "PRIVATE_PROVEN" && event.privateHandTransfer.transferId === event.id
      && event.privateHandTransfer.cardId === weapon.id && event.privateHandTransfer.recipientId === current.meId
      && event.privateHandTransfer.sourceZone === "equipment" && event.privateHandTransfer.sourcePlayerId === pending.holderId
      && event.privateHandTransfer.destinationZone === "hand" && event.privateHandTransfer.interactionId === identity.interactionId
      && event.privateHandTransfer.frameId === scene.activeFrameId);
    return receipts.length === 1 && candidate.myHand.filter(sameWeapon).length === 1;
  }

  return pending.stage === "force_attack" && intent.kind === "attack"
    && isProvenBorrowedSwordAttackFollowUp(current, candidate, { providerId: intent.providerId, cardIds: intent.cardIds });
}

function localComposureOwner(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || !room.actionRevision
    || !Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    || room.players.some((player) => player.isBot || player.isTestPlayer && (!room.isTestRoom || !room.isTestController))) return null;
  const owners = room.players.filter((player) => player.id === room.meId && player.alive && player.hero === "lü-meng");
  return owners.length === 1 && owners[0].seat === room.turnSeat && Number.isSafeInteger(owners[0].hp)
    && owners[0].hp! > 0 && room.myHand.length > owners[0].hp! ? owners[0] : null;
}

/** The turn may request a bound read. Only the offered trigger proves Composure eligibility. */
export function isLocalComposureTurnRead(room: Room | null): boolean {
  const owner = localComposureOwner(room), action = room?.currentAction;
  return Boolean(room && owner && (room.phase === "play" || room.phase === "play-struck") && room.isMyTurn && room.isMyAction
    && room.pending === null && action?.version === 3 && action.kind === "turn" && action.actorId === owner.id
    && action.legalActions.includes("end_turn"));
}

export function isLocalComposureRead(room: Room | null): boolean {
  const owner = localComposureOwner(room), action = room?.currentAction;
  return Boolean(room && owner && room.phase === "response" && room.isMyAction && room.isMyTurn
    && room.pending?.kind === "trigger" && action?.version === 3 && action.kind === "trigger" && action.actorId === owner.id
    && Number.isSafeInteger(action.deadline) && action.deadline >= 0
    && action.triggerEvent === "discard_phase" && action.legalActions.includes("trigger")
    && action.legalActions.includes("decline_trigger") && action.declineAction === "decline_trigger"
    && action.triggerOptions?.length === 1 && action.triggerOptions[0].effectId === "lu_meng_keji"
    && action.triggerOptions[0].selection === null && action.triggerOptions[0].allowDecline !== false
    && action.presentation?.readyAfterEventId);
}

export function localComposurePostIntent(room: Room | null, action: string, extra: Record<string, unknown>): LocalComposureReadIntent | null {
  if (action === "end_turn" && !Object.keys(extra).length && isLocalComposureTurnRead(room)) return "open";
  if (!isLocalComposureRead(room)) return null;
  if (action === "start_response_timer" && !Object.keys(extra).length && room?.currentAction?.deadline === 0) return "arm";
  if (action === "trigger" && extra.providerId === "lu_meng_keji" && Object.keys(extra).length === 1) return "apply";
  if (action === "decline_trigger" && !Object.keys(extra).length) return "decline";
  return null;
}

/** Accept only the unchanged Hand and the actual offered, discard, or next-turn projection. */
export function isLocalComposureSuccessor(current: Room | null, candidate: Room, intent: LocalComposureReadIntent): boolean {
  const owner = localComposureOwner(current), epoch = current?.publicPresentationTurn?.epoch;
  if (!current || !owner || epoch === undefined || candidate.code !== current.code || candidate.meId !== current.meId
    || candidate.status !== "playing" || !candidate.actionRevision
    || (intent === "arm" ? candidate.actionRevision !== current.actionRevision : candidate.actionRevision === current.actionRevision)
    || candidate.players.filter((player) => player.id === owner.id && player.seat === owner.seat
      && player.alive && player.hero === owner.hero).length !== 1
    || candidate.players.some((player) => player.isBot || player.isTestPlayer && (!candidate.isTestRoom || !candidate.isTestController))
    || candidate.myHand.length !== current.myHand.length || new Set(current.myHand.map((card) => card.id)).size !== current.myHand.length
    || !current.myHand.every((card) => candidate.myHand.filter((next) => next.id === card.id && next.kind === card.kind
      && next.suit === card.suit && next.rank === card.rank).length === 1)) return false;
  if (intent === "open" ? !isLocalComposureTurnRead(current) : !isLocalComposureRead(current)) return false;
  const nextEpoch = candidate.publicPresentationTurn?.epoch;
  if (nextEpoch === epoch && candidate.turnSeat === owner.seat) {
    if (intent === "open") return isLocalComposureRead(candidate) || isLocalOrdinaryDiscardRead(candidate);
    if (intent === "arm") {
      // The server excludes the deadline from the action revision when arming.
      const before = current.currentAction, after = candidate.currentAction;
      return isLocalComposureRead(candidate) && before?.deadline === 0 && Boolean(after && after.deadline > 0
        && before.presentation?.readyAfterEventId === after.presentation?.readyAfterEventId
        && before.presentation?.resolutionId === after.presentation?.resolutionId
        && candidate.players.find((player) => player.id === owner.id)?.hp === owner.hp);
    }
    if (intent === "decline") return isLocalOrdinaryDiscardRead(candidate);
    return (candidate.phase === "resolving" && candidate.pending === null && !candidate.isMyAction && !candidate.isMyTurn
      && candidate.currentAction?.kind === "none" && candidate.currentAction.actorId === null
      && candidate.currentAction.legalActions.length === 0)
      || (candidate.phase === "response" && candidate.pending?.kind === "trigger" && !candidate.isMyAction
        && candidate.currentAction?.kind === "trigger" && candidate.currentAction.actorId !== null
        && candidate.currentAction.actorId !== current.meId && candidate.currentAction.legalActions.length === 0);
  }
  if (intent !== "apply" || nextEpoch !== epoch + 1 || candidate.isMyTurn || candidate.isMyAction
    || !["draw", "play", "play-struck", "response", "resolving"].includes(candidate.phase ?? "")) return false;
  const alive = current.players.filter((player) => player.alive && player.id !== owner.id).sort((a, b) => a.seat - b.seat);
  const next = alive.find((player) => player.seat > owner.seat) ?? alive[0];
  return Boolean(next && candidate.turnSeat === next.seat
    && candidate.players.some((player) => player.id === next.id && player.seat === next.seat && player.alive));
}

type GanglieDamage = {
  rootId: string; resolutionId: string; damageId: string; interactionId: string; frameId: string;
  sourceId: string; targetId: string; cardId: string; suit: string; rank: string;
};

// Jianxiong can recover only the single physical, unconverted Attack that
// caused this nonlethal damage. The public root and damage own the binding.
type JianxiongDamage = {
  rootId: string; resolutionId: string; damageId: string; interactionId: string; frameId: string;
  sourceId: string; targetId: string; sourceSeat: number; cardId: string; suit: string; rank: string;
};

function localJianxiongDamage(room: Room, binding?: JianxiongDamage): JianxiongDamage | null {
  const facts = uniquePublicFacts(room);
  if (!facts) return null;
  const scene = room.presentationSnapshot?.interaction;
  const interactionId = binding?.interactionId ?? scene?.interactionId;
  const frameId = binding?.frameId ?? scene?.rootFrameId;
  if (!interactionId || !frameId) return null;
  const matches = facts.filter(fact => {
    const outcome = fact.committedOutcome, change = outcome?.changes[0];
    const source = room.players.find(player => player.id === fact.actorId && player.alive);
    const target = room.players.find(player => player.id === fact.affectedPlayerIds[0]
      && player.id === room.meId && player.hero === "cao-cao" && player.alive && (player.hp ?? 0) > 0);
    return fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "DAMAGE_APPLIED"
      && fact.identity.interactionId === interactionId && fact.identity.rootFrameId === frameId
      && fact.frameId === frameId && !fact.parentFrameId && Boolean(fact.rootEventId)
      && (!binding || fact.rootEventId === binding.rootId && fact.eventId === binding.damageId)
      && source && target && source.id !== target.id && source.seat === room.turnSeat
      && fact.affectedPlayerIds.length === 1 && outcome?.semantics === "PROVEN" && outcome.visibility === "PUBLIC"
      && outcome.eventId === fact.eventId && outcome.rootEventId === fact.rootEventId && outcome.frameId === frameId
      && !outcome.parentFrameId && outcome.identity.interactionId === interactionId && outcome.identity.rootFrameId === frameId
      && outcome.actorId === source.id && outcome.source.kind === "damage" && outcome.source.cardKind === "Attack"
      && outcome.source.label === "Attack" && outcome.changes.length === 1 && change?.kind === "DAMAGE_APPLIED"
      && change.playerId === target.id && change.amount === 1;
  });
  if (matches.length !== 1) return null;
  const fact = matches[0];
  const roots = (room.timelineHistory ?? room.timeline).filter(event => event.id === fact.rootEventId);
  const root = roots[0], rootFact = root?.publicFact;
  const rootIdentity = rootFact?.committedIdentity;
  const source = room.players.find(player => player.id === fact.actorId);
  if (roots.length !== 1 || !source || root.type !== "card" || root.action !== "play" || root.presentation === false
    || root.privateToPlayerId || root.playedAs !== undefined || root.publicCardEffects?.length || root.card.kind !== "Attack"
    || !root.resolutionId || fact.resolutionId && fact.resolutionId !== root.resolutionId
    || rootFact?.semantics !== "PROVEN" || rootFact.visibility !== "PUBLIC" || rootFact.category !== "CARD_PLAYED"
    || rootFact.rootEventId !== root.id || rootFact.actorId !== source.id
    || rootFact.affectedPlayerIds?.length !== 1 || rootFact.affectedPlayerIds?.[0] !== room.meId
    || rootFact.interactionId !== interactionId || rootFact.frameId !== frameId
    || rootIdentity?.interactionId !== interactionId || rootIdentity.rootFrameId !== frameId) return null;
  const result: JianxiongDamage = { rootId: root.id, resolutionId: root.resolutionId, damageId: fact.eventId,
    interactionId, frameId, sourceId: source.id, targetId: room.meId, sourceSeat: source.seat,
    cardId: root.card.id, suit: root.card.suit, rank: root.card.rank };
  return !binding || Object.keys(result).every(key => result[key as keyof JianxiongDamage] === binding[key as keyof JianxiongDamage])
    ? result : null;
}

function localJianxiongWindow(room: Room | null): JianxiongDamage | null {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.isMyAction
    || !room.actionRevision || !Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    || room.players.some(player => player.isBot || player.isTestPlayer && (!room.isTestRoom || !room.isTestController))) return null;
  const action = room.currentAction, scene = room.presentationSnapshot?.interaction, option = action?.triggerOptions?.[0];
  if (room.pending?.kind !== "trigger" || action?.version !== 3 || action.kind !== "trigger"
    || action.actorId !== room.meId || action.triggerEvent !== "damage_suffered"
    || !action.legalActions.includes("trigger") || !action.legalActions.includes("decline_trigger")
    || action.triggerOptions?.length !== 1 || option?.effectId !== "cao_cao_jianxiong"
    || option.selection !== null || option.allowDecline === false || scene?.semantics !== "PROVEN"
    || scene.stage !== "DAMAGE" || !scene.rootFrameId || scene.activeFrameId !== scene.rootFrameId || scene.parentFrameId !== null
    || !action.presentation?.readyAfterEventId) return null;
  const damage = localJianxiongDamage(room);
  if (!damage || scene.activeSourceId !== damage.sourceId || scene.activeResolverId !== damage.targetId
    || scene.decisionActorId !== damage.targetId || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== damage.targetId
    || action.presentation.resolutionId !== damage.resolutionId) return null;
  const notices = (room.timelineHistory ?? room.timeline).filter(event => event.id === action.presentation?.readyAfterEventId
    && event.type === "message" && event.presentation !== false && !event.privateToPlayerId);
  return notices.length === 1 ? damage : null;
}

export function isLocalJianxiongRead(room: Room | null): boolean {
  return Boolean(localJianxiongWindow(room));
}

export function localJianxiongPostIntent(room: Room | null, action: string, extra: Record<string, unknown>): "apply" | "decline" | null {
  if (!room || !localJianxiongWindow(room)) return null;
  if (action === "trigger" && extra.providerId === "cao_cao_jianxiong" && Object.keys(extra).length === 1) return "apply";
  if (action === "decline_trigger" && Object.keys(extra).length === 0) return "decline";
  return null;
}

/** The POST is a hint only. The selected viewer's fresh GET supplies the outcome. */
export function isLocalJianxiongSuccessor(current: Room | null, candidate: Room, intent: "apply" | "decline"): boolean {
  const before = localJianxiongWindow(current);
  if (!current || !before || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !["play", "play-struck"].includes(candidate.phase ?? "") || candidate.turnSeat !== before.sourceSeat
    || candidate.publicPresentationTurn?.epoch !== current.publicPresentationTurn?.epoch || !candidate.actionRevision
    || candidate.actionRevision === current.actionRevision
    || candidate.players.some(player => player.isBot || player.isTestPlayer && (!candidate.isTestRoom || !candidate.isTestController))
    || candidate.currentAction?.triggerOptions?.some(option => option.effectId === "cao_cao_jianxiong")
    || !localJianxiongDamage(candidate, before)) return false;
  const owner = current.players.find(player => player.id === current.meId);
  const nextOwner = candidate.players.find(player => player.id === current.meId && player.alive && player.hero === "cao-cao");
  if (!owner || !nextOwner || nextOwner.seat !== owner.seat || nextOwner.hp !== owner.hp) return false;
  const sameCard = (card: Room["myHand"][number], expected: Room["myHand"][number]) => card.id === expected.id
    && card.kind === expected.kind && card.suit === expected.suit && card.rank === expected.rank;
  const oldHand = current.myHand, hand = candidate.myHand;
  if (new Set(oldHand.map(card => card.id)).size !== oldHand.length || new Set(hand.map(card => card.id)).size !== hand.length
    || !oldHand.every(card => hand.filter(next => sameCard(next, card)).length === 1)
    || oldHand.some(card => card.id === before.cardId)) return false;
  const facts = uniquePublicFacts(candidate);
  if (!facts) return false;
  const outcomes = facts.filter(fact => fact.category === "SKILL_USED" && fact.effect?.kind === "gain_damage_cards"
    && fact.rootEventId === before.rootId && fact.identity.interactionId === before.interactionId
    && fact.frameId === before.frameId);
  const arrivals = (candidate.timelineHistory ?? candidate.timeline).filter(event => event.type === "card" && event.action === "gain"
    && event.presentation === false && event.privateToPlayerId === current.meId
    && event.privateHandTransfer?.sourceZone === "damage_cards" && event.privateHandTransfer.rootEventId === before.rootId
    && event.privateHandTransfer.interactionId === before.interactionId && event.privateHandTransfer.frameId === before.frameId);
  if (intent === "decline") return hand.length === oldHand.length && outcomes.length === 0 && arrivals.length === 0;
  if (hand.length !== oldHand.length + 1 || outcomes.length !== 1 || arrivals.length !== 1) return false;
  const fact = outcomes[0], outcome = fact.committedOutcome, change = outcome?.changes[0];
  if (fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.actorId !== current.meId || fact.parentFrameId
    || fact.affectedPlayerIds.length !== 1 || fact.affectedPlayerIds[0] !== current.meId || fact.label !== "Treachery"
    || fact.effect?.kind !== "gain_damage_cards" || fact.identity.rootFrameId !== before.frameId
    || outcome?.semantics !== "PROVEN" || outcome.visibility !== "PUBLIC" || outcome.eventId !== fact.eventId
    || outcome.rootEventId !== before.rootId || outcome.frameId !== before.frameId || outcome.parentFrameId
    || outcome.identity.interactionId !== before.interactionId || outcome.identity.rootFrameId !== before.frameId
    || outcome.actorId !== current.meId || outcome.source.label !== "Treachery" || outcome.changes.length !== 1
    || change?.kind !== "CARD_GAINED" || change.playerId !== current.meId || change.amount !== 1
    || change.fromZone !== "DISCARD" || change.toZone !== "HAND") return false;
  const notices = (candidate.timelineHistory ?? candidate.timeline).filter(event => event.id === fact.eventId
    && event.type === "message" && event.presentation !== false && !event.privateToPlayerId);
  const arrival = arrivals[0];
  // Retained presentation facts may omit effectId. Bind the typed public
  // notice itself to the projected outcome rather than guessing from copy.
  const noticeFact = notices[0]?.publicFact;
  if (notices.length !== 1 || noticeFact?.semantics !== "PROVEN" || noticeFact.visibility !== "PUBLIC"
    || noticeFact.category !== "SKILL_USED" || noticeFact.effect?.kind !== "gain_damage_cards"
    || noticeFact.effect.effectId !== "cao_cao_jianxiong" || noticeFact.actorId !== current.meId
    || noticeFact.rootEventId !== before.rootId || noticeFact.frameId !== before.frameId
    || noticeFact.interactionId !== before.interactionId || arrival.type !== "card") return false;
  const receipt = arrival.privateHandTransfer;
  return Boolean(receipt?.semantics === "PRIVATE_PROVEN" && receipt.transferId === arrival.id && receipt.cardId === before.cardId
    && receipt.recipientId === current.meId && receipt.sourcePlayerId === before.sourceId && receipt.destinationZone === "hand"
    && receipt.rootResolutionId === before.resolutionId && Number.isSafeInteger(receipt.committedAt)
    && receipt.revealUntil === receipt.committedAt + PRIVATE_HAND_REVEAL_DURATION_MS
    && arrival.card.id === before.cardId && arrival.card.kind === "Attack" && arrival.card.suit === before.suit
    && arrival.card.rank === before.rank && hand.filter(card => sameCard(card, arrival.card)).length === 1);
}

/** A single physical Attack and its committed damage establish the root of this reaction. */
function localGanglieDamage(room: Room, binding?: GanglieDamage): GanglieDamage | null {
  const facts = uniquePublicFacts(room);
  if (!facts) return null;
  const scene = room.presentationSnapshot?.interaction;
  const interactionId = binding?.interactionId ?? scene?.interactionId;
  const frameId = binding?.frameId ?? scene?.rootFrameId;
  if (!interactionId || !frameId) return null;
  const matches = facts.filter((fact) => {
    const outcome = fact.committedOutcome, change = outcome?.changes[0];
    const source = room.players.find((player) => player.id === fact.actorId && player.alive);
    const target = room.players.find((player) => player.id === fact.affectedPlayerIds[0]
      && player.hero === "xiahou-dun" && player.alive);
    return fact.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "DAMAGE_APPLIED"
      && fact.identity.interactionId === interactionId && fact.identity.rootFrameId === frameId
      && fact.frameId === frameId && !fact.parentFrameId && Boolean(fact.rootEventId)
      && (!binding || fact.rootEventId === binding.rootId && fact.eventId === binding.damageId)
      && source && target && source.id !== target.id && source.seat === room.turnSeat
      && fact.affectedPlayerIds.length === 1 && outcome?.semantics === "PROVEN" && outcome.visibility === "PUBLIC"
      && outcome.eventId === fact.eventId && outcome.rootEventId === fact.rootEventId && outcome.frameId === frameId
      && !outcome.parentFrameId && outcome.identity.interactionId === interactionId && outcome.identity.rootFrameId === frameId
      && outcome.actorId === source.id && outcome.source.kind === "damage" && outcome.source.cardKind === "Attack"
      && outcome.source.label === "Attack" && outcome.changes.length === 1 && change?.kind === "DAMAGE_APPLIED"
      && change.playerId === target.id && change.amount === 1;
  });
  if (matches.length !== 1) return null;
  const fact = matches[0];
  const roots = (room.timelineHistory ?? room.timeline).filter((event) => event.id === fact.rootEventId);
  const root = roots[0];
  if (roots.length !== 1 || root.type !== "card" || root.action !== "play" || root.presentation === false
    || root.privateToPlayerId || root.playedAs !== undefined || root.publicCardEffects?.length
    || root.card.kind !== "Attack" || !root.resolutionId || fact.resolutionId && fact.resolutionId !== root.resolutionId) return null;
  const result: GanglieDamage = {
    rootId: root.id, resolutionId: root.resolutionId, damageId: fact.eventId, interactionId, frameId,
    sourceId: fact.actorId!, targetId: fact.affectedPlayerIds[0], cardId: root.card.id, suit: root.card.suit, rank: root.card.rank,
  };
  return !binding || Object.keys(result).every((key) => result[key as keyof GanglieDamage] === binding[key as keyof GanglieDamage])
    ? result : null;
}

function localGanglieJudgement(room: Room, damage: GanglieDamage) {
  const judgements = room.presentationSnapshot?.publicJudgementPresentations ?? [];
  const finals = judgements.filter((judgement) => judgement.purpose === "ganglie" && judgement.status === "FINAL"
    && judgement.originatingAction?.eventId === damage.rootId && judgement.resolutionId === damage.resolutionId);
  if (finals.length !== 1) return null;
  const judgement = finals[0], causal = judgement.causal;
  if (judgement.semantics !== "PROVEN" || judgement.visibility !== "PUBLIC" || judgement.targetId !== damage.targetId
    || judgement.judgingPlayerId !== damage.targetId || judgement.continuationKind !== "damage_suffered"
    || judgement.judgementStatus !== "satisfied" || !["♠", "♣", "♦"].includes(judgement.effectiveCard.suit)
    || judgement.originatingAction?.resolutionId !== damage.resolutionId
    || causal?.interactionId !== damage.interactionId || causal.frameId !== damage.frameId || causal.parentFrameId) return null;
  const timeline = room.timelineHistory ?? room.timeline;
  const matchesFace = (event: typeof timeline[number], id: string, face: typeof judgement.originalCard) =>
    event.id === id && event.type === "card" && event.action === "reveal" && event.judgement === true
    && event.presentation !== false && !event.privateToPlayerId && event.resolutionId === damage.resolutionId
    && event.card.id === face.id && event.card.kind === face.kind && event.card.suit === face.suit && event.card.rank === face.rank;
  // The protected Judgement writer can omit a separately proven activation
  // notice. Its typed final reveal still binds the exact root and causal frame.
  if (timeline.filter((event) => matchesFace(event, judgement.judgementId, judgement.originalCard)).length !== 1
    || timeline.filter((event) => matchesFace(event, judgement.eventId, judgement.effectiveCard)).length !== 1) return null;
  if (!judgement.activationEventId) return judgement;
  const notices = timeline.filter((event) => {
    const fact = event.publicFact, identity = fact?.committedIdentity;
    return event.id === judgement.activationEventId && event.type === "message" && event.effectNotice === true
      && event.presentation !== false && !event.privateToPlayerId && fact?.semantics === "PROVEN" && fact.visibility === "PUBLIC"
      && fact.category === "SKILL_USED" && fact.actorId === damage.targetId && fact.rootEventId === damage.rootId
      && fact.frameId === damage.frameId && !fact.parentFrameId && fact.effect?.effectId === "xiahou_dun_ganglie"
      && identity?.interactionId === damage.interactionId && identity.rootFrameId === damage.frameId;
  });
  return notices.length === 1 ? judgement : null;
}

function localGanglieWindow(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.isMyAction
    || !room.actionRevision || !Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    || room.players.some((player) => player.isBot || player.isTestPlayer && (!room.isTestRoom || !room.isTestController))) return null;
  const action = room.currentAction, scene = room.presentationSnapshot?.interaction, option = action?.triggerOptions?.[0];
  if (room.pending?.kind !== "trigger" || action?.version !== 3 || action.kind !== "trigger"
    || action.actorId !== room.meId || action.triggerEvent !== "damage_suffered" || !action.legalActions.includes("trigger")
    || !Number.isSafeInteger(action.deadline) || action.deadline < 0 || action.triggerOptions?.length !== 1
    || option?.effectId !== "xiahou_dun_ganglie" || scene?.semantics !== "PROVEN" || scene.stage !== "DAMAGE"
    || !scene.rootFrameId || scene.activeFrameId !== scene.rootFrameId || scene.parentFrameId !== null) return null;
  const damage = localGanglieDamage(room);
  if (!damage || scene.interactionId !== damage.interactionId || scene.rootFrameId !== damage.frameId
    || action.presentation?.resolutionId !== damage.resolutionId || !action.presentation.readyAfterEventId) return null;
  const owner = room.players.find((player) => player.id === room.meId && player.alive);
  if (!owner || (owner.hp ?? 0) <= 0) return null;
  if (room.meId === damage.targetId && option.selection === null && option.allowDecline !== false
    && scene.activeSourceId === damage.sourceId && scene.activeResolverId === damage.targetId
    && scene.decisionActorId === damage.targetId && scene.activeTargetIds.length === 1
    && scene.activeTargetIds[0] === damage.targetId) return { kind: "offer" as const, damage };
  const selection = option.selection;
  if (room.meId !== damage.sourceId || !room.isMyTurn || option.allowDecline !== false
    || selection?.type !== "choice" || !selection.choices.some((choice) => choice.id === "take_damage")
    || new Set(selection.choices.map((choice) => choice.id)).size !== selection.choices.length
    || selection.choices.some((choice) => choice.id !== "take_damage" && choice.id !== "discard_two")
    || selection.choices.some((choice) => choice.id === "discard_two") && selection.cardCountByChoice?.discard_two !== 2
    || scene.activeSourceId !== damage.targetId || scene.activeResolverId !== damage.sourceId
    || scene.decisionActorId !== damage.sourceId || scene.activeTargetIds.length !== 1
    || scene.activeTargetIds[0] !== damage.sourceId || !localGanglieJudgement(room, damage)) return null;
  const notices = (room.timelineHistory ?? room.timeline).filter((event) => event.id === action.presentation?.readyAfterEventId
    && event.type === "message" && event.presentation !== false && !event.privateToPlayerId
    && event.finalResult === true && event.actorId === damage.targetId && event.resolutionId === damage.resolutionId);
  return notices.length === 1 ? { kind: "choice" as const, damage } : null;
}

export function isLocalGanglieRead(room: Room | null): boolean {
  return Boolean(localGanglieWindow(room));
}

export function localGangliePostIntent(room: Room | null, action: string, extra: Record<string, unknown>): LocalGanglieReadIntent | null {
  const window = localGanglieWindow(room);
  if (!window || !room) return null;
  if (action === "start_response_timer" && !Object.keys(extra).length && room.currentAction?.deadline === 0) return "arm";
  if (action !== "trigger" || extra.providerId !== "xiahou_dun_ganglie") return null;
  if (window.kind === "offer" && Object.keys(extra).length === 1) return "judge";
  if (window.kind === "choice" && extra.choice === "take_damage" && Object.keys(extra).length === 2) return "take_damage";
  return null;
}

/** A POST never supplies the result. Only the same viewer's fresh, clocked GET may publish it. */
export function isLocalGanglieSuccessor(current: Room | null, candidate: Room, intent: LocalGanglieReadIntent): boolean {
  const before = localGanglieWindow(current);
  if (!current || !before || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.publicPresentationTurn?.epoch !== current.publicPresentationTurn?.epoch
    || candidate.turnSeat !== current.turnSeat
    || candidate.players.some((player) => player.isBot || player.isTestPlayer && (!candidate.isTestRoom || !candidate.isTestController))
    || candidate.myHand.length !== current.myHand.length || new Set(current.myHand.map((card) => card.id)).size !== current.myHand.length
    || !current.myHand.every((card) => candidate.myHand.filter((next) => next.id === card.id && next.kind === card.kind
      && next.suit === card.suit && next.rank === card.rank).length === 1)) return false;
  const damage = localGanglieDamage(candidate, before.damage);
  if (!damage) return false;
  const owner = current.players.find((player) => player.id === current.meId);
  const nextOwner = candidate.players.find((player) => player.id === current.meId && player.alive
    && player.seat === owner?.seat && player.hero === owner.hero);
  if (!owner || !nextOwner) return false;
  if (intent === "arm") {
    const after = localGanglieWindow(candidate);
    return Boolean(after?.kind === before.kind && current.currentAction?.deadline === 0
      && candidate.currentAction && candidate.currentAction.deadline > 0 && candidate.actionRevision === current.actionRevision
      && candidate.currentAction.presentation?.readyAfterEventId === current.currentAction?.presentation?.readyAfterEventId
      && nextOwner.hp === owner.hp);
  }
  if (candidate.actionRevision === current.actionRevision) return false;
  if (intent === "judge") {
    const scene = candidate.presentationSnapshot?.interaction, action = candidate.currentAction;
    const judgement = localGanglieJudgement(candidate, damage);
    const notices = (candidate.timelineHistory ?? candidate.timeline).filter((event) =>
      event.id === action?.presentation?.readyAfterEventId && event.type === "message" && event.finalResult === true
      && event.actorId === damage.targetId && event.resolutionId === damage.resolutionId
      && event.presentation !== false && !event.privateToPlayerId);
    return Boolean(before.kind === "offer" && judgement && candidate.phase === "response" && candidate.pending?.kind === "trigger"
      && !candidate.isMyAction && action?.kind === "trigger" && action.actorId === damage.sourceId
      && action.triggerEvent === "damage_suffered" && action.legalActions.length === 0
      && action.presentation?.resolutionId === damage.resolutionId && notices.length === 1
      && scene?.semantics === "PROVEN" && scene.stage === "DAMAGE" && scene.interactionId === damage.interactionId
      && scene.rootFrameId === damage.frameId && scene.activeFrameId === damage.frameId && scene.parentFrameId === null
      && scene.activeSourceId === damage.targetId && scene.activeResolverId === damage.sourceId
      && scene.activeTargetIds.length === 1 && scene.activeTargetIds[0] === damage.sourceId && nextOwner.hp === owner.hp);
  }
  if (before.kind !== "choice" || !Number.isSafeInteger(owner.hp) || (owner.hp ?? 0) <= 0
    || nextOwner.hp !== owner.hp! - 1) return false;
  const facts = uniquePublicFacts(candidate);
  if (!facts) return false;
  const consequences = facts.filter((fact) => {
    const outcome = fact.committedOutcome, change = outcome?.changes[0];
    return fact.eventId !== damage.damageId && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
      && fact.category === "DAMAGE_APPLIED" && fact.rootEventId === damage.rootId && fact.frameId === damage.frameId
      && !fact.parentFrameId && fact.actorId === damage.targetId && fact.affectedPlayerIds.length === 1
      && fact.affectedPlayerIds[0] === damage.sourceId && outcome?.semantics === "PROVEN" && outcome.visibility === "PUBLIC"
      && outcome.eventId === fact.eventId && outcome.rootEventId === damage.rootId && outcome.frameId === damage.frameId
      && outcome.identity.interactionId === damage.interactionId && outcome.identity.rootFrameId === damage.frameId
      && !outcome.parentFrameId && outcome.actorId === damage.targetId && outcome.source.kind === "damage"
      && outcome.source.label === "Stauchness" && outcome.source.cardKind === undefined && outcome.changes.length === 1
      && change?.kind === "DAMAGE_APPLIED" && change.playerId === damage.sourceId && change.amount === 1
      && (candidate.timelineHistory ?? candidate.timeline).filter((event) => event.id === fact.eventId
        && event.type === "message" && event.presentation !== false && !event.privateToPlayerId
        && event.resolutionId === damage.resolutionId && event.publicFact?.category === "DAMAGE_APPLIED"
        && event.publicFact.committedIdentity?.interactionId === damage.interactionId).length === 1;
  });
  if (consequences.length !== 1) return false;
  if (owner.hp === 1) {
    // The public damage fact alone does not identify the rescue window's root.
    // Require the same proven frame and its canonical, viewer-owned window.
    const window = localDyingSharedWindow(candidate), scene = candidate.presentationSnapshot?.interaction;
    return Boolean(nextOwner.hp === 0 && candidate.pendingDying?.sourceId === damage.targetId
      && window?.expiryOwner === "canonical_server_v1" && window.stage === "COLLECTING"
      && window.requesterId === damage.sourceId && window.targetId === damage.sourceId
      && candidate.currentAction?.actorId === damage.sourceId
      && scene?.semantics === "PROVEN" && scene.stage === "DYING"
      && scene.interactionId === damage.interactionId && scene.rootFrameId === damage.frameId
      && scene.activeFrameId === damage.frameId && scene.parentFrameId === null
      && scene.sourceId === damage.sourceId && scene.targetIds.length === 1 && scene.targetIds[0] === damage.targetId
      && scene.activeSourceId === damage.targetId && scene.activeResolverId === null
      && scene.activeTargetIds.length === 1 && scene.activeTargetIds[0] === damage.sourceId);
  }
  return Boolean(["play", "play-struck"].includes(candidate.phase ?? "") && candidate.pending === null
    && candidate.isMyTurn && candidate.isMyAction && candidate.currentAction?.kind === "turn"
    && candidate.currentAction.actorId === damage.sourceId && (nextOwner.hp ?? 0) > 0);
}

/** A source-owned read of one ordinary physical Attack, before its response settles. */
function localPanFengAttack(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "response" || !room.meId
    || !room.actionRevision || !room.isMyTurn || room.isMyAction || !room.publicPresentationTurn
    || room.players.some(player => player.isBot || player.isTestPlayer && !(room.isTestRoom && room.isTestController))) return null;
  const source = room.players.find(player => player.id === room.meId && player.alive && player.hero === "pan-feng"
    && player.seat === room.turnSeat && Number.isSafeInteger(player.hp) && (player.hp ?? 0) > 0);
  const snapshot = room.presentationSnapshot, root = snapshot?.rootAction, scene = snapshot?.interaction;
  const identity = snapshot?.identity, pending = room.pendingAttack, action = room.currentAction;
  if (!source || !root || root.semantics !== "PROVEN" || root.action !== "ATTACK"
    || !("physicalCardKind" in root) || root.physicalCardKind !== "Attack" || root.playedAs !== undefined
    || root.physicalActorId !== undefined && root.physicalActorId !== source.id
    || root.sourceId !== source.id || root.targetId === source.id || !identity
    || root.interactionId !== identity.interactionId || !root.rootFrameId
    || root.checkpointId !== identity.checkpointId || root.presentationRevision !== identity.presentationRevision
    || root.activeFrameId !== root.rootFrameId || scene?.semantics !== "PROVEN" || scene.stage !== "ATTACK_RESPONSE"
    || scene.interactionId !== root.interactionId || scene.rootFrameId !== root.rootFrameId
    || scene.checkpointId !== identity.checkpointId || scene.presentationRevision !== identity.presentationRevision
    || scene.activeFrameId !== root.rootFrameId || scene.parentFrameId !== null || scene.continuity?.relation !== "ROOT_FRAME"
    || scene.sourceId !== source.id || scene.activeSourceId !== source.id || scene.decisionActorId !== root.targetId
    || scene.activeResolverId !== root.targetId || scene.targetIds.length !== 1 || scene.targetIds[0] !== root.targetId
    || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== root.targetId
    || action?.kind !== "response" || action.actorId !== root.targetId || room.pending?.kind !== "response"
    || pending?.sourceId !== source.id || pending.targetId !== root.targetId || !pending.sequenceStartCardId) return null;
  const target = room.players.find(player => player.id === root.targetId && player.alive && Number.isSafeInteger(player.hp)
    && (player.hp ?? 0) > 1 && (player.hp! - 1 < source.hp! || source.hp === 1));
  const roots = (room.timelineHistory ?? room.timeline).filter(event => event.id === root.rootEventId);
  const event = roots[0];
  if (!target || roots.length !== 1 || event.type !== "card" || event.action !== "play" || event.presentation === false
    || event.privateToPlayerId || event.playedAs !== undefined || event.publicCardEffects?.length
    || event.card.kind !== "Attack" || event.card.id !== pending.sequenceStartCardId || !event.resolutionId
    || event.actorId && event.actorId !== source.id) return null;
  return { source, target, root, event };
}

export function isLocalPanFengAxeRead(room: Room | null): boolean {
  return Boolean(localPanFengAttack(room));
}

/** Only an authorized, clocked GET may publish the committed draw and its private receipts. */
export function isLocalPanFengAxeSuccessor(current: Room | null, candidate: Room): boolean {
  const before = localPanFengAttack(current);
  if (!current || !before || before.target.hp! - 1 >= before.source.hp!
    || candidate.code !== current.code || candidate.meId !== current.meId || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || !["play", "play-struck"].includes(candidate.phase ?? "") || candidate.pending !== null
    || !candidate.isMyTurn || !candidate.isMyAction || candidate.turnSeat !== current.turnSeat
    || candidate.isTestRoom !== current.isTestRoom || candidate.isTestController !== current.isTestController
    || candidate.currentAction?.kind !== "turn" || candidate.currentAction.actorId !== current.meId
    || !Number.isSafeInteger(current.publicPresentationTurn?.epoch)
    || candidate.publicPresentationTurn?.epoch !== current.publicPresentationTurn?.epoch
    || candidate.players.some(player => player.isBot || player.isTestPlayer && !(candidate.isTestRoom && candidate.isTestController))) return false;
  const source = candidate.players.find(player => player.id === before.source.id && player.alive && player.hero === "pan-feng"
    && player.seat === before.source.seat && player.hp === before.source.hp);
  const target = candidate.players.find(player => player.id === before.target.id && player.alive && player.seat === before.target.seat
    && player.hp === before.target.hp! - 1);
  const timeline = candidate.timelineHistory ?? candidate.timeline;
  const roots = timeline.filter(event => event.id === before.event.id);
  const root = roots[0], original = before.event.card;
  if (!source || !target || roots.length !== 1 || root.type !== "card" || root.action !== "play" || root.presentation === false
    || root.privateToPlayerId || root.playedAs !== undefined || root.publicCardEffects?.length
    || root.resolutionId !== before.event.resolutionId || root.actorId && root.actorId !== source.id
    || root.card.id !== original.id || root.card.kind !== original.kind || root.card.suit !== original.suit || root.card.rank !== original.rank) return false;
  const facts = uniquePublicFacts(candidate);
  if (!facts) return false;
  const binding = before.root;
  const sameRoot = (fact: typeof facts[number]) => fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
    && fact.rootEventId === root.id && fact.resolutionId === root.resolutionId && fact.frameId === binding.rootFrameId
    && !fact.parentFrameId && fact.identity?.interactionId === binding.interactionId
    && fact.identity.rootFrameId === binding.rootFrameId
    && fact.committedOutcome?.semantics === "PROVEN" && fact.committedOutcome.visibility === "PUBLIC"
    && fact.committedOutcome.eventId === fact.eventId && fact.committedOutcome.rootEventId === root.id
    && fact.committedOutcome.frameId === binding.rootFrameId && !fact.committedOutcome.parentFrameId
    && fact.committedOutcome.identity?.interactionId === binding.interactionId
    && fact.committedOutcome.identity.rootFrameId === binding.rootFrameId
    && fact.committedOutcome.category === fact.category && fact.committedOutcome.actorId === fact.actorId
    && fact.committedOutcome.affectedPlayerIds.length === fact.affectedPlayerIds.length
    && fact.committedOutcome.affectedPlayerIds.every((id, index) => id === fact.affectedPlayerIds[index]);
  const hits = candidate.presentationSnapshot?.attackHitSettlements.filter(hit => hit.semantics === "PROVEN"
    && hit.outcome === "ATTACK_DAMAGE_APPLIED" && hit.rootEventId === root.id && hit.rootResolutionId === root.resolutionId
    && hit.sourceId === source.id && hit.targetId === target.id) ?? [];
  if (hits.length !== 1) return false;
  const damage = facts.filter(fact => sameRoot(fact) && fact.eventId === hits[0].eventId && fact.category === "DAMAGE_APPLIED"
    && fact.actorId === source.id && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === target.id
    && fact.committedOutcome?.source.kind === "damage" && fact.committedOutcome.source.label === "Attack"
    && fact.committedOutcome.source.cardKind === "Attack" && fact.committedOutcome.changes.length === 1
    && fact.committedOutcome.changes[0].kind === "DAMAGE_APPLIED" && fact.committedOutcome.changes[0].playerId === target.id
    && fact.committedOutcome.changes[0].amount === 1);
  const skills = facts.filter(fact => sameRoot(fact) && fact.category === "SKILL_USED" && fact.label === "Axe of Insanity"
    && fact.actorId === source.id && fact.affectedPlayerIds.length === 1 && fact.affectedPlayerIds[0] === source.id
    && fact.effect?.kind === "draw_cards" && fact.committedOutcome?.source.kind === "skill"
    && fact.committedOutcome.source.label === "Axe of Insanity" && fact.committedOutcome.changes.length === 1
    && fact.committedOutcome.changes[0].kind === "CARD_DRAWN" && fact.committedOutcome.changes[0].playerId === source.id
    && fact.committedOutcome.changes[0].amount === 2 && fact.committedOutcome.changes[0].fromZone === "DECK"
    && fact.committedOutcome.changes[0].toZone === "HAND");
  if (damage.length !== 1 || skills.length !== 1 || skills[0].eventId === damage[0].eventId) return false;
  const publicEvents = [damage[0], skills[0]].every(fact => {
    const events = timeline.filter(event => event.id === fact.eventId);
    const event = events[0], proof = event?.publicFact;
    return events.length === 1 && event.type === "message" && event.presentation !== false && !event.privateToPlayerId
      && event.resolutionId === root.resolutionId && proof?.semantics === "PROVEN" && proof.visibility === "PUBLIC"
      && proof.category === fact.category && proof.rootEventId === root.id && proof.actorId === source.id
      && proof.interactionId === binding.interactionId && proof.frameId === binding.rootFrameId;
  });
  if (!publicEvents) return false;
  const arrivals = timeline.filter(event => event.type === "card" && event.privateHandTransfer?.rootEventId === root.id
    && event.privateHandTransfer.rootResolutionId === root.resolutionId);
  if (arrivals.length !== 2) return false;
  const sameCard = (a: typeof original, b: typeof original) =>
    a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
  const drawnIds = new Set<string>();
  let committedAt: number | undefined;
  for (const event of arrivals) {
    if (event.type !== "card" || event.action !== "draw" || event.presentation !== false || event.privateToPlayerId !== source.id
      || event.drawPlayerId !== source.id || !event.privateHandTransfer) return false;
    const proof = event.privateHandTransfer;
    if (proof.semantics !== "PRIVATE_PROVEN" || proof.transferId !== event.id || proof.cardId !== event.card.id
      || proof.recipientId !== source.id || proof.sourceZone !== "deck" || proof.sourcePlayerId !== undefined
      || proof.destinationZone !== "hand" || proof.interactionId !== binding.interactionId || proof.frameId !== binding.rootFrameId
      || !Number.isSafeInteger(proof.committedAt) || proof.committedAt < 0 || committedAt !== undefined && proof.committedAt !== committedAt
      || proof.revealUntil !== proof.committedAt + PRIVATE_HAND_REVEAL_DURATION_MS
      || drawnIds.has(event.card.id) || current.myHand.some(card => card.id === event.card.id)
      || candidate.myHand.filter(card => sameCard(card, event.card)).length !== 1
      || timeline.filter(other => other.id === event.id).length !== 1) return false;
    drawnIds.add(event.card.id);
    committedAt = proof.committedAt;
  }
  return new Set(current.myHand.map(card => card.id)).size === current.myHand.length
    && new Set(candidate.myHand.map(card => card.id)).size === candidate.myHand.length
    && candidate.myHand.length === current.myHand.length + 2
    && current.myHand.every(card => candidate.myHand.filter(next => sameCard(card, next)).length === 1);
}

type PanFengLossScope = { rootId: string; interactionId: string; frameId: string };

/** The shared Dying window does not expose the private HP-loss cause. Bind it
 * through the original public Attack, hit and committed Axe loss instead. */
function localPanFengLossRoot(room: Room, expected?: PanFengLossScope) {
  const snapshot = room.presentationSnapshot, facts = uniquePublicFacts(room);
  if (!snapshot || !facts || !room.meId) return null;
  const losses = facts.filter(fact => fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
    && fact.category === "SKILL_USED" && fact.label === "Axe of Insanity" && fact.actorId === room.meId
    && (!expected || fact.rootEventId === expected.rootId && fact.identity?.interactionId === expected.interactionId
      && fact.frameId === expected.frameId));
  if (losses.length !== 1) return null;
  const loss = losses[0], outcome = loss.committedOutcome, identity = outcome?.identity;
  const rootId = loss.rootEventId, frameId = loss.frameId, interactionId = identity?.interactionId;
  if (!rootId || !frameId || !interactionId || loss.parentFrameId || loss.effect?.kind !== "lose_hp"
    || loss.affectedPlayerIds.length !== 1 || loss.affectedPlayerIds[0] !== room.meId
    || !outcome || outcome.semantics !== "PROVEN" || outcome.visibility !== "PUBLIC"
    || outcome.eventId !== loss.eventId || outcome.rootEventId !== rootId || outcome.frameId !== frameId
    || outcome.parentFrameId || identity?.rootFrameId !== frameId || loss.identity?.rootFrameId !== frameId
    || loss.identity.interactionId !== interactionId || outcome.category !== "SKILL_USED"
    || outcome.actorId !== room.meId || outcome.source.kind !== "skill" || outcome.source.label !== "Axe of Insanity"
    || outcome.changes.length !== 1 || outcome.changes[0].kind !== "HP_LOST_TO_EFFECT"
    || outcome.changes[0].playerId !== room.meId || outcome.changes[0].amount !== 1) return null;
  const timeline = room.timelineHistory ?? room.timeline;
  const roots = timeline.filter(event => event.id === rootId);
  const root = roots[0];
  if (roots.length !== 1 || root.type !== "card" || root.action !== "play" || root.presentation === false
    || root.privateToPlayerId || root.card.kind !== "Attack" || root.playedAs !== undefined
    || root.publicCardEffects?.length || root.actorId && root.actorId !== room.meId || !root.resolutionId) return null;
  const hits = snapshot.attackHitSettlements.filter(hit => hit.semantics === "PROVEN"
    && hit.outcome === "ATTACK_DAMAGE_APPLIED" && hit.rootEventId === rootId
    && hit.rootResolutionId === root.resolutionId && hit.sourceId === room.meId);
  if (hits.length !== 1) return null;
  const hit = hits[0], target = room.players.find(player => player.id === hit.targetId && player.alive);
  if (!target || target.id === room.meId) return null;
  const damages = facts.filter(fact => {
    const result = fact.committedOutcome, change = result?.changes[0];
    return fact.eventId === hit.eventId && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
      && fact.category === "DAMAGE_APPLIED" && fact.rootEventId === rootId && fact.frameId === frameId
      && !fact.parentFrameId && fact.actorId === room.meId && fact.affectedPlayerIds.length === 1
      && fact.affectedPlayerIds[0] === target.id && fact.identity?.interactionId === interactionId
      && fact.identity.rootFrameId === frameId && result?.semantics === "PROVEN" && result.visibility === "PUBLIC"
      && result.eventId === fact.eventId && result.rootEventId === rootId && result.frameId === frameId
      && !result.parentFrameId && result.identity.interactionId === interactionId && result.identity.rootFrameId === frameId
      && result.actorId === room.meId && result.source.kind === "damage" && result.source.label === "Attack"
      && result.source.cardKind === "Attack" && result.changes.length === 1 && change?.kind === "DAMAGE_APPLIED"
      && change.playerId === target.id && change.amount === 1;
  });
  if (damages.length !== 1 || damages[0].eventId === loss.eventId) return null;
  const notices = [damages[0], loss].every(fact => {
    const events = timeline.filter(event => event.id === fact.eventId), event = events[0], proof = event?.publicFact;
    return events.length === 1 && event.type === "message" && event.presentation !== false && !event.privateToPlayerId
      && event.resolutionId === root.resolutionId && proof?.semantics === "PROVEN" && proof.visibility === "PUBLIC"
      && proof.category === fact.category && proof.rootEventId === rootId && proof.actorId === room.meId
      && proof.interactionId === interactionId && proof.frameId === frameId;
  });
  return notices ? { rootId, interactionId, frameId, root, target, damageId: hit.eventId, lossId: loss.eventId } : null;
}

function localPanFengDyingScope(room: Room) {
  const window = localDyingSharedWindow(room), snapshot = room.presentationSnapshot, scene = snapshot?.interaction;
  const source = room.players.find(player => player.id === room.meId && player.alive && player.hero === "pan-feng"
    && player.seat === room.turnSeat && player.hp === 0);
  if (!source || !window || window.expiryOwner !== "canonical_server_v1" || window.stage !== "COLLECTING"
    || window.requesterId !== source.id || window.targetId !== source.id || room.pendingDying?.sourceId !== null
    || room.pendingDying.origin != null || room.pendingDying.recoveryNeeded !== 1
    || !snapshot?.identity || scene?.semantics !== "PROVEN" || scene.stage !== "DYING"
    || !scene.interactionId || !scene.rootFrameId || scene.activeFrameId !== scene.rootFrameId || scene.parentFrameId !== null
    || scene.interactionId !== snapshot.identity.interactionId
    || scene.checkpointId !== snapshot.identity.checkpointId || scene.presentationRevision !== snapshot.identity.presentationRevision
    || scene.continuity.relation !== "ROOT_FRAME" || scene.sourceId !== source.id || scene.targetIds.length !== 1
    || scene.activeSourceId !== null || scene.activeResolverId !== null || scene.decisionActorId !== null
    || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== source.id) return null;
  const facts = uniquePublicFacts(room);
  const losses = facts?.filter(fact => fact.category === "SKILL_USED" && fact.label === "Axe of Insanity"
    && fact.actorId === source.id && fact.identity?.interactionId === scene.interactionId
    && fact.frameId === scene.rootFrameId && Boolean(fact.rootEventId)) ?? [];
  if (losses.length !== 1) return null;
  const root = localPanFengLossRoot(room, { rootId: losses[0].rootEventId!, interactionId: scene.interactionId,
    frameId: scene.rootFrameId });
  return root && root.target.id === scene.targetIds[0] ? { root, window } : null;
}

function localPanFengRescueReceipt(room: Room, root: NonNullable<ReturnType<typeof localPanFengLossRoot>>, windowId?: string) {
  const proofs = room.presentationSnapshot?.sharedResponseContributions?.filter(proof => proof.mode === "DYING_PEACH"
    && proof.requesterId === room.meId && proof.targetId === room.meId && (!windowId || proof.windowId === windowId)) ?? [];
  if (proofs.length !== 1) return null;
  const proof = proofs[0], facts = uniquePublicFacts(room);
  if (!facts || proof.semantics !== "PROVEN" || proof.effectiveKind !== "Peach" || !proof.windowId
    || proof.cardIds.length !== 1) return null;
  const matches = facts.filter(fact => {
    const result = fact.committedOutcome, change = result?.changes[0];
    return fact.eventId === proof.eventId && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
      && fact.category === "CARD_PLAYED" && fact.rootEventId === root.rootId && fact.frameId === root.frameId
      && !fact.parentFrameId && fact.actorId === proof.actorId && fact.affectedPlayerIds.length === 1
      && fact.affectedPlayerIds[0] === room.meId && fact.identity?.interactionId === root.interactionId
      && fact.identity.rootFrameId === root.frameId && result?.semantics === "PROVEN" && result.visibility === "PUBLIC"
      && result.eventId === proof.eventId && result.rootEventId === root.rootId && result.frameId === root.frameId
      && !result.parentFrameId && result.identity.interactionId === root.interactionId && result.identity.rootFrameId === root.frameId
      && result.actorId === proof.actorId && result.changes.length === 1 && change?.kind === "HP_RECOVERED"
      && change.playerId === room.meId && change.amount === 1
      && (result.source.kind === "card" && result.source.label === "Peach"
        || result.source.kind === "skill" && result.source.label === "First Aid");
  });
  const events = (room.timelineHistory ?? room.timeline).filter(event => event.id === proof.eventId);
  const event = events[0];
  if (matches.length !== 1 || events.length !== 1 || event.type !== "card" || event.action !== "play"
    || event.presentation === false || event.privateToPlayerId || event.actorId !== proof.actorId
    || event.card.id !== proof.cardIds[0] || (event.playedAs === "peach" ? matches[0].committedOutcome?.source.label !== "First Aid"
      : event.playedAs !== undefined || event.card.kind !== "Peach" || matches[0].committedOutcome?.source.label !== "Peach")) return null;
  return { proof, event };
}

/** Publish only a scoped GET that proves the same Axe loss, its canonical
 * rescue window and the actual Peach receipt. One resolving read may precede Play. */
export function isLocalPanFengAxeLethalSuccessor(current: Room | null, candidate: Room): boolean {
  if (!localReadEnabled() || !current || current.status !== "playing" || candidate.status !== "playing"
    || candidate.code !== current.code || candidate.meId !== current.meId || !current.meId
    || !current.actionRevision || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || !Number.isSafeInteger(current.publicPresentationTurn?.epoch)
    || candidate.publicPresentationTurn?.epoch !== current.publicPresentationTurn?.epoch
    || candidate.turnSeat !== current.turnSeat || candidate.isTestRoom !== current.isTestRoom
    || candidate.isTestController !== current.isTestController
    || current.players.some(player => player.isBot || player.isTestPlayer && !(current.isTestRoom && current.isTestController))
    || candidate.players.some(player => player.isBot || player.isTestPlayer && !(candidate.isTestRoom && candidate.isTestController))) return false;
  const dying = current.phase === "dying" ? localPanFengDyingScope(current) : null;
  if (!dying && current.phase !== "resolving") return false;
  if (!dying && !current.players.some(player => player.id === current.meId && player.alive && player.hero === "pan-feng"
    && player.seat === current.turnSeat && player.hp === 1)) return false;
  const previousRoot = dying?.root ?? localPanFengLossRoot(current);
  if (!previousRoot) return false;
  const previousReceipt = dying ? null : localPanFengRescueReceipt(current, previousRoot);
  if (!dying && !previousReceipt) return false;
  const root = localPanFengLossRoot(candidate, previousRoot);
  if (!root || root.damageId !== previousRoot.damageId || root.lossId !== previousRoot.lossId
    || root.target.id !== previousRoot.target.id || root.root.resolutionId !== previousRoot.root.resolutionId
    || root.root.card.id !== previousRoot.root.card.id || root.root.card.kind !== previousRoot.root.card.kind
    || root.root.card.suit !== previousRoot.root.card.suit || root.root.card.rank !== previousRoot.root.card.rank) return false;
  const receipt = localPanFengRescueReceipt(candidate, root, dying?.window.windowId ?? previousReceipt!.proof.windowId);
  if (!receipt || previousReceipt && receipt.proof.eventId !== previousReceipt.proof.eventId) return false;
  const source = candidate.players.find(player => player.id === current.meId && player.alive && player.hero === "pan-feng"
    && player.seat === candidate.turnSeat && player.hp === 1);
  const priorTarget = current.players.find(player => player.id === root.target.id);
  if (!source || !priorTarget || root.target.hp !== priorTarget.hp) return false;
  if (candidate.phase === "resolving" ? !dying : !["play", "play-struck"].includes(candidate.phase ?? "")
    || candidate.pending !== null || !candidate.isMyTurn || !candidate.isMyAction
    || candidate.currentAction?.kind !== "turn" || candidate.currentAction.actorId !== current.meId) return false;
  const spent = dying && receipt.proof.actorId === current.meId ? receipt.event.card : null;
  const sameCard = (a: typeof receipt.event.card, b: typeof receipt.event.card) =>
    a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
  if (spent && (spent.kind !== "Peach" || current.myHand.filter(card => sameCard(card, spent)).length !== 1)) return false;
  const held = spent ? current.myHand.filter(card => card.id !== spent.id) : current.myHand;
  return new Set(held.map(card => card.id)).size === held.length && candidate.myHand.length === held.length
    && held.every(card => candidate.myHand.filter(next => sameCard(card, next)).length === 1);
}

/** W09 may leave a paid checkpoint before W12. The public view cannot prove
 * no-rescue here. Keep the original scope without publishing this read. */
export function isLocalPanFengAxeDefeatPending(current: Room | null, candidate: Room): boolean {
  if (!localReadEnabled() || !current || candidate.code !== current.code || candidate.meId !== current.meId
    || candidate.status !== "playing" || candidate.phase !== "resolving" || candidate.turnSeat !== null
    || candidate.pending !== null || candidate.pendingDying !== null || candidate.isMyTurn || candidate.isMyAction
    || candidate.currentAction?.kind !== "none" || candidate.currentAction.actorId !== null
    || candidate.currentAction.legalActions.length !== 0 || !candidate.actionRevision
    || candidate.actionRevision === current.actionRevision || !Number.isSafeInteger(current.publicPresentationTurn?.epoch)
    || candidate.publicPresentationTurn?.epoch !== current.publicPresentationTurn?.epoch
    || candidate.isTestRoom !== current.isTestRoom || candidate.isTestController !== current.isTestController) return false;
  const dying = localPanFengDyingScope(current);
  if (!dying) return false;
  const root = localPanFengLossRoot(candidate, dying.root), before = dying.root;
  if (!root || root.damageId !== before.damageId || root.lossId !== before.lossId
    || root.target.id !== before.target.id || root.root.resolutionId !== before.root.resolutionId
    || root.root.card.id !== before.root.card.id || root.root.card.kind !== before.root.card.kind
    || root.root.card.suit !== before.root.card.suit || root.root.card.rank !== before.root.card.rank
    || candidate.players.length !== current.players.length
    || !current.players.every(old => candidate.players.filter(player => player.id === old.id
      && player.seat === old.seat && player.alive === old.alive && player.hp === old.hp).length === 1)) return false;
  return candidate.myHand.length === current.myHand.length
    && current.myHand.every(card => candidate.myHand.filter(next => next.id === card.id && next.kind === card.kind
      && next.suit === card.suit && next.rank === card.rank).length === 1);
}

/** The acknowledged no-rescue result belongs to the original Axe root. The
 * public proof owns the defeat and next seat; player state only corroborates it. */
export function isLocalPanFengAxeDefeatSuccessor(current: Room | null, candidate: Room): boolean {
  if (!localReadEnabled() || !current || current.status !== "playing" || candidate.status !== "playing"
    || candidate.code !== current.code || candidate.meId !== current.meId || !current.meId
    || !current.actionRevision || !candidate.actionRevision || candidate.actionRevision === current.actionRevision
    || candidate.isTestRoom !== current.isTestRoom || candidate.isTestController !== current.isTestController
    || current.players.some(player => player.isBot || player.isTestPlayer && !(current.isTestRoom && current.isTestController))
    || candidate.players.some(player => player.isBot || player.isTestPlayer && !(candidate.isTestRoom && candidate.isTestController))) return false;
  const dying = localPanFengDyingScope(current), proof = parsePublicPanFengDefeat(candidate.publicPanFengDefeat);
  if (!dying || !proof || proof.defeatedPlayerId !== current.meId || proof.rootEventId !== dying.root.rootId
    || proof.rootResolutionId !== dying.root.root.resolutionId || proof.interactionId !== dying.root.interactionId
    || proof.frameId !== dying.root.frameId || proof.costEventId !== dying.root.lossId
    || proof.turnEpoch !== current.publicPresentationTurn?.epoch || proof.nextTurnEpoch !== candidate.publicPresentationTurn?.epoch
    || candidate.turnSeat !== proof.nextSeat || candidate.phase !== "draw" || candidate.pending !== null
    || candidate.isMyTurn || candidate.isMyAction || candidate.currentAction?.kind !== "turn"
    || candidate.currentAction.actorId !== proof.nextPlayerId || candidate.currentAction.legalActions.length !== 0
    || candidate.myHand.length !== 0) return false;
  const owners = candidate.players.filter(player => player.id === current.meId);
  const next = candidate.players.filter(player => player.id === proof.nextPlayerId && player.seat === proof.nextSeat);
  const targets = candidate.players.filter(player => player.id === dying.root.target.id);
  const oldOwner = current.players.find(player => player.id === current.meId);
  if (owners.length !== 1 || !oldOwner || owners[0].alive || owners[0].hp !== 0 || owners[0].hero !== "pan-feng"
    || owners[0].seat !== oldOwner.seat || next.length !== 1 || !next[0].alive
    || candidate.players.filter(player => player.seat === proof.nextSeat).length !== 1
    || targets.length !== 1 || !targets[0].alive || targets[0].seat !== dying.root.target.seat
    || targets[0].hp !== dying.root.target.hp) return false;
  const roots = (candidate.timelineHistory ?? candidate.timeline).filter(event => event.id === proof.rootEventId);
  const root = roots[0], original = dying.root.root;
  return roots.length === 1 && root.type === "card" && root.action === "play" && root.presentation !== false
    && !root.privateToPlayerId && root.playedAs === undefined && !root.publicCardEffects?.length
    && (!root.actorId || root.actorId === current.meId) && root.resolutionId === proof.rootResolutionId
    && root.card.id === original.card.id && root.card.kind === "Attack" && root.card.suit === original.card.suit
    && root.card.rank === original.card.rank;
}

/** The current viewer's lawful ordinary discard, used only to request a local coherent read. */
export function isLocalOrdinaryDiscardRead(room: Room | null): boolean {
  if (!localReadEnabled() || room?.status !== "playing" || room.phase !== "discard"
    || !room.isMyTurn || !room.isMyAction || !room.actionRevision || !room.publicPresentationTurn
    || room.players.some((player) => player.isBot || player.isTestPlayer && !room.isTestRoom)) return false;
  const viewer = room.players.find((player) => player.id === room.meId);
  const action = room.currentAction;
  return Boolean(viewer?.alive && viewer.seat === room.turnSeat && action?.kind === "turn"
    && action.actorId === viewer.id && action.legalActions.includes("discard_cards"));
}

// Luoshen uses the shared Judgement projection. The private receipt is only
// available to Zhen Ji; Guicai's owner can prove only the public replacement.
function localLuoshenOwner(room: Room | null) {
  if (!localReadEnabled() || room?.status !== "playing" || !room.actionRevision
    || !Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    || room.players.some(p => p.isBot || p.isTestPlayer && !(room.isTestRoom && room.isTestController))) return null;
  const owners = room.players.filter(p => p.alive && p.hero === "zhen-ji" && p.seat === room.turnSeat);
  return owners.length === 1 ? owners[0] : null;
}

function localLuoshenFacts(room: Room, ownerId: string) {
  const events = room.timelineHistory ?? room.timeline;
  return (room.presentationSnapshot?.publicJudgementPresentations ?? []).filter(fact => {
    if (fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.purpose !== "luoshen"
      || fact.continuationKind !== "luoshen" || fact.targetId !== ownerId || fact.judgingPlayerId !== ownerId
      || !fact.originatingAction || !fact.resolutionId || fact.originatingAction.resolutionId !== fact.resolutionId
      || !fact.causal?.interactionId || !fact.causal.frameId || fact.causal.parentFrameId) return false;
    const roots = events.filter(e => e.id === fact.originatingAction!.eventId);
    const reveals = events.filter(e => e.id === fact.eventId);
    const root = roots[0], reveal = reveals[0];
    return roots.length === 1 && root.type === "message" && root.presentation !== false && !root.privateToPlayerId
      && root.actorId === ownerId && root.resolutionId === fact.resolutionId
      && root.message === room.players.find(p => p.id === ownerId)?.name + " uses Godess of Luo River."
      && reveals.length === 1 && reveal.type === "card" && reveal.action === "reveal" && reveal.judgement === true
      && reveal.presentation !== false && !reveal.privateToPlayerId && reveal.resolutionId === fact.resolutionId
      && reveal.card.id === fact.effectiveCard.id && reveal.card.kind === fact.effectiveCard.kind
      && reveal.card.suit === fact.effectiveCard.suit && reveal.card.rank === fact.effectiveCard.rank;
  });
}

function localLuoshenArrival(room: Room, fact: ReturnType<typeof localLuoshenFacts>[number]) {
  if (room.meId !== fact.targetId || fact.status !== "FINAL" || fact.judgementStatus !== "satisfied"
    || !Number.isSafeInteger(room.serverNow)) return false;
  const arrivals = (room.timelineHistory ?? room.timeline).filter(event => {
    const proof = event.type === "card" ? event.privateHandTransfer : undefined;
    return event.type === "card" && event.action === "gain" && event.presentation === false
      && event.privateToPlayerId === room.meId && proof?.semantics === "PRIVATE_PROVEN"
      && proof.transferId === event.id && proof.recipientId === room.meId && proof.sourcePlayerId === room.meId
      && proof.sourceZone === "judgement" && proof.destinationZone === "hand" && proof.cardId === fact.effectiveCard.id
      && proof.rootEventId === fact.eventId && proof.rootResolutionId === fact.resolutionId
      && proof.interactionId === fact.causal?.interactionId && proof.frameId === fact.causal?.frameId
      && Number.isSafeInteger(proof.committedAt) && proof.committedAt >= 0
      && proof.committedAt <= room.serverNow!
      && Number.isSafeInteger(proof.revealUntil) && proof.revealUntil - proof.committedAt === PRIVATE_HAND_REVEAL_DURATION_MS
      && event.card.id === fact.effectiveCard.id && event.card.kind === fact.effectiveCard.kind
      && event.card.suit === fact.effectiveCard.suit && event.card.rank === fact.effectiveCard.rank;
  });
  return arrivals.length === 1 && room.myHand.filter(card => card.id === fact.effectiveCard.id
    && card.kind === fact.effectiveCard.kind && card.suit === fact.effectiveCard.suit && card.rank === fact.effectiveCard.rank).length === 1;
}

function localLuoshenWindow(room: Room | null) {
  const owner = localLuoshenOwner(room);
  if (!room || !owner || room.phase !== "response" || room.pending?.kind !== "trigger") return null;
  const action = room.currentAction, snapshot = room.presentationSnapshot, scene = snapshot?.interaction;
  if (action?.version !== 3 || action.kind !== "trigger" || !action.presentation?.readyAfterEventId
    || !Number.isSafeInteger(action.deadline) || action.deadline < 0) return null;
  const events = room.timelineHistory ?? room.timeline;
  if (room.meId === owner.id && room.isMyTurn && room.isMyAction && action.actorId === owner.id
    && action.triggerEvent === "turn_start" && action.legalActions.includes("trigger")
    && action.legalActions.includes("decline_trigger") && action.declineAction === "decline_trigger"
    && action.triggerOptions?.length === 1 && action.triggerOptions[0].effectId === "zhen_ji_luoshen"
    && action.triggerOptions[0].selection === null && action.triggerOptions[0].allowDecline !== false) {
    const notices = events.filter(e => e.id === action.presentation?.readyAfterEventId && e.type === "message"
      && e.presentation !== false && !e.privateToPlayerId);
    if (notices.length !== 1 || notices[0].type !== "message") return null;
    const notice = notices[0];
    if (notice.message === owner.name + " may use Godess of Luo River.") return { kind: "prompt" as const, owner, previous: null };
    if (notice.message !== owner.name + " may use Godess of Luo River again." || !notice.resolutionId
      || scene?.semantics !== "PROVEN" || scene.stage !== "JUDGEMENT" || scene.sourceId !== owner.id
      || scene.activeFrameId !== scene.rootFrameId || scene.parentFrameId !== null) return null;
    const finals = localLuoshenFacts(room, owner.id).filter(f => f.status === "FINAL" && f.judgementStatus === "satisfied"
      && f.resolutionId === notice.resolutionId && f.causal?.interactionId === scene.interactionId
      && f.causal.frameId === scene.rootFrameId && localLuoshenArrival(room, f));
    return finals.length === 1 ? { kind: "prompt" as const, owner, previous: finals[0] } : null;
  }
  if (!scene || scene.semantics !== "PROVEN" || scene.stage !== "JUDGEMENT" || scene.sourceId !== owner.id
    || scene.activeSourceId !== owner.id || scene.activeTargetIds.length !== 1 || scene.activeTargetIds[0] !== owner.id
    || !scene.rootFrameId || scene.activeFrameId !== scene.rootFrameId || scene.parentFrameId !== null
    || !scene.decisionActorId || scene.activeResolverId !== scene.decisionActorId
    || !room.players.some(p => p.id === scene.decisionActorId && p.alive && p.hero === "simayi")
    || action.actorId !== scene.decisionActorId || action.triggerEvent !== "judgement_revealed") return null;
  const facts = localLuoshenFacts(room, owner.id).filter(f => f.phase === "ORIGINAL" && f.status === "PROVISIONAL"
    && f.eventId === action.presentation?.readyAfterEventId && f.resolutionId === action.presentation.resolutionId
    && f.causal?.interactionId === scene.interactionId && f.causal.frameId === scene.rootFrameId);
  if (facts.length !== 1) return null;
  const ownChoice = room.meId === scene.decisionActorId && room.isMyAction && action.legalActions.includes("trigger")
    && action.legalActions.includes("decline_trigger") && action.triggerOptions?.length === 1
    && action.triggerOptions[0].effectId === "sima_yi_guicai" && action.triggerOptions[0].selection?.type === "cards"
    && action.triggerOptions[0].selection.min === 1 && action.triggerOptions[0].selection.max === 1;
  return room.meId === owner.id || ownChoice
    ? { kind: "judgement" as const, owner, fact: facts[0], ownChoice } : null;
}

function localLuoshenDraw(room: Room | null) {
  const owner = localLuoshenOwner(room), action = room?.currentAction;
  if (!room || !owner || room.meId !== owner.id || room.phase !== "draw" || room.pending !== null
    || !room.isMyTurn || !room.isMyAction || action?.version !== 3 || action.kind !== "turn"
    || action.actorId !== owner.id || !action.legalActions.includes("draw")) return null;
  const failed = localLuoshenFacts(room, owner.id).filter(f => f.status === "FINAL" && f.judgementStatus === "unsatisfied");
  const declines = room.timeline.filter(e => e.type === "message" && e.presentation !== false && !e.privateToPlayerId
    && e.actorId === owner.id && Boolean(e.resolutionId)
    && e.message === owner.name + " declines Godess of Luo River; normal turn processing begins.");
  return failed.length + declines.length === 1 ? owner : null;
}

export function isLocalLuoshenRead(room: Room | null): boolean {
  return Boolean(localLuoshenWindow(room) || localLuoshenDraw(room));
}

export function localLuoshenPostIntent(room: Room | null, action: string, extra: Record<string, unknown>): LocalLuoshenReadIntent | null {
  if (action === "draw" && !Object.keys(extra).length && localLuoshenDraw(room)) return { kind: "draw" };
  const window = localLuoshenWindow(room);
  if (!window || !room || !room.isMyAction) return null;
  if (action === "start_response_timer" && !Object.keys(extra).length && room.currentAction?.deadline === 0) return { kind: "arm" };
  if (window.kind === "prompt") {
    if (action === "trigger" && extra.providerId === "zhen_ji_luoshen" && Object.keys(extra).length === 1) return { kind: "open" };
    return action === "decline_trigger" && !Object.keys(extra).length ? { kind: "decline" } : null;
  }
  if (!window.ownChoice) return null;
  if (action === "decline_trigger" && !Object.keys(extra).length) return { kind: "keep" };
  const selection = room.currentAction?.triggerOptions?.[0]?.selection;
  const cardId = typeof extra.cardId === "string" && extra.cardIds === undefined ? extra.cardId
    : extra.cardId === undefined && Array.isArray(extra.cardIds) && extra.cardIds.length === 1
      && typeof extra.cardIds[0] === "string" ? extra.cardIds[0] : null;
  return action === "trigger" && extra.providerId === "sima_yi_guicai" && Object.keys(extra).length === 2
    && cardId && selection?.type === "cards" && selection.eligibleCardIds.includes(cardId)
    && room.myHand.filter(card => card.id === cardId).length === 1 ? { kind: "replace", cardId } : null;
}

export function isLocalLuoshenPending(current: Room | null, candidate: Room): boolean {
  return Boolean(current && localLuoshenWindow(current) && candidate.code === current.code && candidate.meId === current.meId
    && candidate.status === "playing" && candidate.publicPresentationTurn?.epoch === current.publicPresentationTurn?.epoch
    && candidate.phase === "resolving" && candidate.pending === null && candidate.currentAction?.kind === "none"
    && candidate.currentAction.actorId === null && candidate.currentAction.legalActions.length === 0
    && !candidate.isMyAction && Boolean(candidate.actionRevision));
}

/** A response body is only a hint. Publish the matching public Judgement and
 * owner-only arrival from the same clocked viewer read, never from the POST. */
export function isLocalLuoshenSuccessor(current: Room | null, candidate: Room, intent?: LocalLuoshenReadIntent): boolean {
  const before = localLuoshenWindow(current);
  if (!current || !localLuoshenOwner(candidate) || candidate.code !== current.code || candidate.meId !== current.meId
    || candidate.publicPresentationTurn?.epoch !== current.publicPresentationTurn?.epoch || candidate.turnSeat !== current.turnSeat
    || !candidate.actionRevision) return false;
  const drawing = localLuoshenDraw(current);
  if (drawing) {
    if (intent?.kind !== "draw" || candidate.actionRevision === current.actionRevision || !Number.isSafeInteger(candidate.serverNow)
      || !["play", "play-struck"].includes(candidate.phase ?? "") || candidate.pending !== null
      || !candidate.isMyTurn || !candidate.isMyAction || candidate.currentAction?.kind !== "turn"
      || candidate.currentAction.actorId !== drawing.id) return false;
    const facts = uniquePublicFacts(candidate)?.filter(f => f.semantics === "PROVEN" && f.visibility === "PUBLIC"
      && f.category === "EFFECT_APPLIED" && f.actorId === drawing.id && f.rootEventId === f.eventId
      && f.affectedPlayerIds.length === 1 && f.affectedPlayerIds[0] === drawing.id && f.effect?.kind === "draw_phase"
      && f.committedOutcome?.semantics === "PROVEN" && f.committedOutcome.visibility === "PUBLIC"
      && f.committedOutcome.eventId === f.eventId && f.committedOutcome.rootEventId === f.eventId
      && f.committedOutcome.source.kind === "phase" && f.committedOutcome.source.label === "Draw Phase"
      && f.committedOutcome.changes.length === 1 && f.committedOutcome.changes[0].kind === "CARD_DRAWN"
      && f.committedOutcome.changes[0].playerId === drawing.id && f.committedOutcome.changes[0].fromZone === "DECK"
      && f.committedOutcome.changes[0].toZone === "HAND" && [1, 2].includes(f.committedOutcome.changes[0].amount)
      && (candidate.timelineHistory ?? candidate.timeline).filter(e => e.id === f.eventId && e.type === "message"
        && e.presentation !== false && !e.privateToPlayerId && e.actorId === drawing.id
        && e.publicFact?.category === "EFFECT_APPLIED").length === 1) ?? [];
    if (facts.length !== 1) return false;
    const fact = facts[0], oldIds = new Set((current.timelineHistory ?? current.timeline).map(e => e.id));
    if (oldIds.has(fact.eventId)) return false;
    const arrivals = (candidate.timelineHistory ?? candidate.timeline).filter(e => e.type === "card" && e.action === "draw"
      && e.presentation === false && e.privateToPlayerId === drawing.id && e.privateHandTransfer?.semantics === "PRIVATE_PROVEN"
      && e.privateHandTransfer.transferId === e.id && e.privateHandTransfer.cardId === e.card.id
      && e.privateHandTransfer.recipientId === drawing.id && e.privateHandTransfer.sourceZone === "deck"
      && e.privateHandTransfer.destinationZone === "hand" && e.privateHandTransfer.rootEventId === fact.eventId
      && Number.isSafeInteger(e.privateHandTransfer.committedAt) && e.privateHandTransfer.committedAt >= 0
      && e.privateHandTransfer.committedAt <= candidate.serverNow! && Number.isSafeInteger(e.privateHandTransfer.revealUntil)
      && e.privateHandTransfer.revealUntil - e.privateHandTransfer.committedAt === PRIVATE_HAND_REVEAL_DURATION_MS);
    const ids = new Set(arrivals.flatMap(e => e.type === "card" ? [e.card.id] : []));
    const count = fact.committedOutcome!.changes[0].amount;
    return arrivals.length === count && ids.size === count && candidate.myHand.length === current.myHand.length + count
      && new Set(candidate.myHand.map(c => c.id)).size === candidate.myHand.length
      && current.myHand.every(c => candidate.myHand.filter(n => n.id === c.id && n.kind === c.kind && n.suit === c.suit && n.rank === c.rank).length === 1)
      && arrivals.every(e => e.type === "card" && candidate.myHand.filter(c => c.id === e.card.id && c.kind === e.card.kind
        && c.suit === e.card.suit && c.rank === e.card.rank).length === 1 && !current.myHand.some(c => c.id === e.card.id));
  }
  if (!before) return false;
  if (intent?.kind === "arm") {
    const after = localLuoshenWindow(candidate);
    return Boolean(after?.kind === before.kind && current.currentAction?.deadline === 0 && candidate.currentAction
      && candidate.currentAction.deadline > 0 && candidate.actionRevision === current.actionRevision
      && candidate.currentAction.presentation?.readyAfterEventId === current.currentAction?.presentation?.readyAfterEventId
      && candidate.currentAction.presentation?.resolutionId === current.currentAction?.presentation?.resolutionId);
  }
  if (candidate.actionRevision === current.actionRevision) return false;
  const sameCard = (a: Room["myHand"][number], b: Room["myHand"][number]) =>
    a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
  const sameHand = (removed?: string, added?: { id: string; kind: string; suit: string; rank: string }) =>
    candidate.myHand.length === current.myHand.length - (removed ? 1 : 0) + (added ? 1 : 0)
    && new Set(candidate.myHand.map(card => card.id)).size === candidate.myHand.length
    && current.myHand.filter(card => card.id !== removed).every(card => candidate.myHand.filter(next => sameCard(card, next)).length === 1)
    && (!added || candidate.myHand.filter(card => card.id === added.id && card.kind === added.kind
      && card.suit === added.suit && card.rank === added.rank).length === 1);
  if (before.kind === "prompt" && intent?.kind === "decline") {
    const oldIds = new Set((current.timelineHistory ?? current.timeline).map(e => e.id));
    const notices = (candidate.timelineHistory ?? candidate.timeline).filter(e => !oldIds.has(e.id) && e.type === "message"
      && e.presentation !== false && !e.privateToPlayerId && e.actorId === before.owner.id && Boolean(e.resolutionId)
      && e.message === before.owner.name + " declines Godess of Luo River; normal turn processing begins.");
    return notices.length === 1 && ["draw", "play", "play-struck"].includes(candidate.phase ?? "") && candidate.pending === null
      && candidate.currentAction?.kind === "turn" && candidate.currentAction.actorId === before.owner.id && sameHand();
  }
  if (before.kind === "prompt" && intent && intent.kind !== "open") return false;
  if (before.kind === "judgement" && intent && intent.kind !== "replace" && intent.kind !== "keep") return false;
  const oldIds = new Set((current.timelineHistory ?? current.timeline).map(e => e.id));
  const facts = localLuoshenFacts(candidate, before.owner.id).filter(f => before.kind === "judgement"
    ? f.judgementId === before.fact.judgementId && f.resolutionId === before.fact.resolutionId
      && f.originatingAction?.eventId === before.fact.originatingAction?.eventId
      && f.causal?.interactionId === before.fact.causal?.interactionId && f.causal?.frameId === before.fact.causal?.frameId
    : Boolean(f.originatingAction && !oldIds.has(f.originatingAction.eventId))
      && (!before.previous || f.causal?.interactionId === before.previous.causal?.interactionId
        && f.causal?.frameId === before.previous.causal?.frameId));
  if (new Set(facts.map(f => f.judgementId)).size !== 1) return false;
  const provisional = facts.filter(f => f.status === "PROVISIONAL"), finals = facts.filter(f => f.status === "FINAL");
  if (before.kind === "prompt" && provisional.length === 1 && !finals.length) {
    const next = localLuoshenWindow(candidate);
    return next?.kind === "judgement" && next.fact.eventId === provisional[0].eventId && sameHand();
  }
  if (finals.length !== 1) return false;
  const final = finals[0];
  const removed = intent?.kind === "replace" ? intent.cardId : undefined;
  if (removed && (final.phase !== "REPLACEMENT" || final.replacement?.actorId !== current.meId
    || final.replacement.materialOwnerId !== current.meId || final.replacement.physicalCardId !== removed
    || final.replacement.fromZone !== "HAND" || final.replacement.toZone !== "JUDGEMENT"
    || !current.myHand.some(card => sameCard(card, final.effectiveCard)))) return false;
  if (intent?.kind === "keep" && final.phase !== "ORIGINAL") return false;
  if (before.kind === "judgement" && before.ownChoice && !intent) return false;
  if (final.judgementStatus === "satisfied") {
    if (candidate.meId === before.owner.id) {
      const next = localLuoshenWindow(candidate);
      return localLuoshenArrival(candidate, final) && next?.kind === "prompt" && next.previous?.eventId === final.eventId
        && sameHand(undefined, final.effectiveCard);
    }
    const scene = candidate.presentationSnapshot?.interaction, action = candidate.currentAction;
    const notices = (candidate.timelineHistory ?? candidate.timeline).filter(e => e.id === action?.presentation?.readyAfterEventId
      && e.type === "message" && e.presentation !== false && !e.privateToPlayerId && e.resolutionId === final.resolutionId
      && e.message === before.owner.name + " may use Godess of Luo River again.");
    return candidate.phase === "response" && action?.kind === "trigger" && action.actorId === before.owner.id
      && scene?.semantics === "PROVEN" && scene.sourceId === before.owner.id && scene.interactionId === final.causal?.interactionId
      && scene.rootFrameId === final.causal?.frameId && notices.length === 1 && sameHand(removed);
  }
  return ["draw", "play", "play-struck"].includes(candidate.phase ?? "") && candidate.pending === null
    && candidate.currentAction?.kind === "turn" && candidate.currentAction.actorId === before.owner.id && sameHand(removed);
}

// Fanjian's anonymous choice is authorized by CurrentAction. The public
// settlement proves the transfer and result; only the recipient can check
// the private arrival against their own hand.
function localFanjianScope(room: Room | null): room is Room {
  return Boolean(localReadEnabled() && room?.status === "playing" && room.meId && room.actionRevision
    && Number.isSafeInteger(room.publicPresentationTurn?.epoch)
    && !room.players.some(player => player.isBot || player.isTestPlayer && !(room.isTestRoom && room.isTestController)));
}

function localFanjianOffer(room: Room | null) {
  if (!localFanjianScope(room) || !["play", "play-struck"].includes(room.phase ?? "")
    || room.pending !== null || !room.isMyTurn || !room.isMyAction) return null;
  const source = room.players.find(player => player.id === room.meId && player.hero === "zhou-yu"
    && player.alive && player.seat === room.turnSeat);
  const action = room.currentAction;
  const options = action?.triggerOptions?.filter(option => option.effectId === "zhou_yu_fanjian") ?? [];
  const selection = options[0]?.selection;
  return source && action?.version === 3 && action.kind === "turn" && action.actorId === source.id
    && action.legalActions.includes("trigger") && options.length === 1 && selection?.type === "target"
    && selection.targetIds.length > 0 && new Set(selection.targetIds).size === selection.targetIds.length
    && selection.targetIds.every(id => id !== source.id && room.players.some(player => player.id === id && player.alive))
    ? { source, targetIds: selection.targetIds } : null;
}

function localFanjianWindow(room: Room | null) {
  if (!localFanjianScope(room) || room.phase !== "response" || room.pending?.kind !== "trigger") return null;
  const action = room.currentAction, snapshot = room.presentationSnapshot, scene = snapshot?.interaction;
  const proof = snapshot?.skillEffectAction;
  if (!proof?.interactionId || !proof.rootFrameId || action?.version !== 3 || action.kind !== "trigger"
    || action.triggerEvent !== "hero_choice" || action.actorId !== proof.targetId
    || !Number.isSafeInteger(action.deadline) || action.deadline < 0
    || action.presentation?.readyAfterEventId !== proof.rootEventId
    || scene?.semantics !== "PROVEN" || scene.stage !== "SEQUENTIAL_CHOICE"
    || scene.continuity.relation !== "ROOT_FRAME" || scene.parentFrameId !== null
    || scene.interactionId !== proof.interactionId || scene.rootFrameId !== proof.rootFrameId
    || scene.activeFrameId !== proof.rootFrameId || scene.sourceId !== proof.sourceId
    || scene.activeSourceId !== proof.sourceId || scene.activeTargetIds.length !== 1
    || scene.activeTargetIds[0] !== proof.targetId || scene.decisionActorId !== proof.targetId
    || scene.activeResolverId !== proof.targetId) return null;
  const events = room.timelineHistory ?? room.timeline;
  const candidate = skillEffectActionCandidate({ action: proof, timeline: events, players: room.players });
  const source = room.players.find(player => player.id === proof.sourceId && player.hero === "zhou-yu"
    && player.alive && player.seat === room.turnSeat);
  const target = room.players.find(player => player.id === proof.targetId && player.alive);
  if (!candidate || !source || !target || !candidate.rootEvent.resolutionId
    || action.presentation.resolutionId !== candidate.rootEvent.resolutionId
    || room.meId !== source.id && room.meId !== target.id) return null;
  if (room.meId === target.id) {
    const options = action.triggerOptions ?? [], selection = options[0]?.selection;
    if (!room.isMyAction || !action.legalActions.includes("trigger") || options.length !== 1
      || options[0].effectId !== "zhou_yu_fanjian_choice" || selection?.type !== "choice_and_target_cards"
      || selection.targetId !== source.id || selection.min !== 1 || selection.max !== 1
      || !selection.choices.length || !selection.eligibleKeys.length
      || new Set(selection.choices.map(choice => choice.id)).size !== selection.choices.length
      || new Set(selection.eligibleKeys).size !== selection.eligibleKeys.length) return null;
  } else if (room.isMyAction) return null;
  return { source, target, proof, root: candidate.rootEvent };
}

export function isLocalFanjianRead(room: Room | null): boolean {
  return Boolean(localFanjianOffer(room) || localFanjianWindow(room));
}

export function localFanjianPostIntent(room: Room | null, action: string, extra: Record<string, unknown>): LocalFanjianReadIntent | null {
  const offer = localFanjianOffer(room);
  if (offer && action === "trigger" && extra.providerId === "zhou_yu_fanjian"
    && Object.keys(extra).every(key => key === "providerId" || key === "targetId")
    && typeof extra.targetId === "string" && offer.targetIds.includes(extra.targetId)) {
    return { kind: "open", targetId: extra.targetId };
  }
  const window = localFanjianWindow(room);
  if (!room || !window || room.meId !== window.target.id || !room.isMyAction) return null;
  if (action === "start_response_timer" && !Object.keys(extra).length && room.currentAction?.deadline === 0) return { kind: "arm" };
  const selection = room.currentAction?.triggerOptions?.[0]?.selection;
  return action === "trigger" && extra.providerId === "zhou_yu_fanjian_choice"
    && Object.keys(extra).every(key => ["providerId", "choice", "cardKeys"].includes(key))
    && selection?.type === "choice_and_target_cards" && typeof extra.choice === "string"
    && selection.choices.some(choice => choice.id === extra.choice)
    && Array.isArray(extra.cardKeys) && extra.cardKeys.length === 1 && typeof extra.cardKeys[0] === "string"
    && selection.eligibleKeys.includes(extra.cardKeys[0])
    ? { kind: "choose", choice: extra.choice, cardKey: extra.cardKeys[0] } : null;
}

export function isLocalFanjianPending(current: Room | null, candidate: Room): boolean {
  return Boolean(current && localFanjianWindow(current) && candidate.code === current.code && candidate.meId === current.meId
    && candidate.status === "playing" && candidate.publicPresentationTurn?.epoch === current.publicPresentationTurn?.epoch
    && candidate.phase === "resolving" && candidate.pending === null && candidate.currentAction?.kind === "none"
    && candidate.currentAction.actorId === null && candidate.currentAction.legalActions.length === 0
    && !candidate.isMyAction && Boolean(candidate.actionRevision));
}

/** Accept only the committed, same-turn result. POST data never supplies a
 * public outcome or a private card. The anonymous key is validated against
 * the submitted options; its physical identity comes from the public reveal. */
export function isLocalFanjianSuccessor(current: Room | null, candidate: Room, intent?: LocalFanjianReadIntent): boolean {
  if (!localFanjianScope(current) || !localFanjianScope(candidate) || candidate.code !== current.code
    || candidate.meId !== current.meId || candidate.turnSeat !== current.turnSeat
    || candidate.publicPresentationTurn?.epoch !== current.publicPresentationTurn?.epoch
    || !Number.isSafeInteger(candidate.serverNow) || candidate.serverNow! < 0) return false;
  const sameCard = (a: Room["myHand"][number], b: Room["myHand"][number]) =>
    a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
  const sameHand = (removed?: string, added?: Room["myHand"][number]) =>
    candidate.myHand.length === current.myHand.length - (removed ? 1 : 0) + (added ? 1 : 0)
    && new Set(candidate.myHand.map(card => card.id)).size === candidate.myHand.length
    && current.myHand.filter(card => card.id !== removed).every(card => candidate.myHand.filter(next => sameCard(card, next)).length === 1)
    && (!added || candidate.myHand.filter(card => sameCard(card, added)).length === 1);
  const offer = localFanjianOffer(current), before = localFanjianWindow(current);
  if (offer) {
    const next = localFanjianWindow(candidate);
    return Boolean(intent?.kind === "open" && offer.targetIds.includes(intent.targetId) && next
      && next.source.id === offer.source.id && next.target.id === intent.targetId
      && !(current.timelineHistory ?? current.timeline).some(event => event.id === next.proof.rootEventId)
      && candidate.actionRevision !== current.actionRevision && sameHand());
  }
  if (!before) return false;
  if (intent?.kind === "arm") {
    const next = localFanjianWindow(candidate);
    return Boolean(next && next.proof.rootEventId === before.proof.rootEventId
      && next.proof.interactionId === before.proof.interactionId && next.proof.rootFrameId === before.proof.rootFrameId
      && current.currentAction?.deadline === 0 && candidate.currentAction && candidate.currentAction.deadline > 0
      && candidate.actionRevision === current.actionRevision && sameHand());
  }
  if (current.meId === before.target.id ? intent?.kind !== "choose" : Boolean(intent)) return false;
  if (intent?.kind === "choose") {
    const selection = current.currentAction?.triggerOptions?.[0]?.selection;
    if (selection?.type !== "choice_and_target_cards" || !selection.choices.some(choice => choice.id === intent.choice)
      || !selection.eligibleKeys.includes(intent.cardKey)) return false;
  }
  if (candidate.actionRevision === current.actionRevision || candidate.pending !== null || candidate.phase !== "play"
    || candidate.currentAction?.version !== 3 || candidate.currentAction.kind !== "turn"
    || candidate.currentAction.actorId !== before.source.id || candidate.isMyTurn !== (candidate.meId === before.source.id)
    || candidate.isMyAction !== (candidate.meId === before.source.id)) return false;
  const events = candidate.timelineHistory ?? candidate.timeline;
  const oldIds = new Set((current.timelineHistory ?? current.timeline).map(event => event.id));
  const settlements = candidate.presentationSnapshot?.skillEffectSettlements ?? [];
  const matches = settlements.filter(proof => proof.rootEventId === before.proof.rootEventId
    && proof.sourceId === before.source.id && proof.targetId === before.target.id
    && proof.interactionId === before.proof.interactionId && proof.rootFrameId === before.proof.rootFrameId
    && !oldIds.has(proof.eventId) && !oldIds.has(proof.revealEventId)
    && (intent?.kind !== "choose" || proof.guess === intent.choice));
  if (matches.length !== 1) return false;
  const proof = matches[0];
  const settled = skillEffectSettlementCandidate({ settlements, active: { eventId: proof.eventId, exiting: false },
    timeline: events, players: candidate.players,
    publicAnnouncementTimelineEventIds: events.filter(event => event.presentation !== false && !event.privateToPlayerId).map(event => event.id),
    laterPublicCardPlayEventIds: events.filter(event => (event.type === "card" || event.type === "cards")
      && event.action === "play" && event.presentation !== false && !event.privateToPlayerId).map(event => event.id) });
  if (!settled || settled.rootEvent.resolutionId !== before.root.resolutionId) return false;
  if (proof.damage.outcome !== "NO_DAMAGE") {
    const damageEvents = events.filter(event => event.id === proof.damage.eventId);
    const damageEvent = damageEvents[0], fact = damageEvent?.publicFact;
    if (damageEvents.length !== 1 || !fact || fact.rootEventId !== before.proof.rootEventId) return false;
    if (proof.damage.outcome === "DAMAGE_APPLIED") {
      const outcome = fact.committedOutcome, change = outcome?.changes[0];
      if (outcome?.source.kind !== "damage" || outcome.changes.length !== 1
        || change?.kind !== "DAMAGE_APPLIED" || change.playerId !== before.target.id
        || change.amount !== proof.damage.amount) return false;
    }
  }
  const card = settled.revealEvent.card;
  const source = candidate.players.find(player => player.id === before.source.id);
  const target = candidate.players.find(player => player.id === before.target.id);
  const amount = proof.damage.amount;
  if (!source?.alive || !target?.alive || !Number.isSafeInteger(before.target.hp) || !Number.isSafeInteger(amount)
    || amount < 0 || amount > 1 || before.target.hp! - amount <= 0 || target.hp !== before.target.hp! - amount
    || source.hp !== before.source.hp || source.handCount !== before.source.handCount - 1
    || target.handCount !== before.target.handCount + 1) return false;
  if (candidate.meId === source.id) {
    return current.myHand.filter(held => sameCard(held, card)).length === 1 && sameHand(card.id)
      && !events.some(event => event.type === "card" && event.privateToPlayerId === target.id);
  }
  const arrivals = events.filter(event => {
    if (event.type !== "card" || event.action !== "gain" || event.presentation !== false
      || event.privateToPlayerId !== target.id || !sameCard(event.card, card)) return false;
    const receipt = event.privateHandTransfer;
    return receipt?.semantics === "PRIVATE_PROVEN" && receipt.transferId === event.id
      && receipt.cardId === card.id && receipt.recipientId === target.id && receipt.sourcePlayerId === source.id
      && receipt.sourceZone === "hand" && receipt.destinationZone === "hand"
      && receipt.rootEventId === settled.revealEvent.id && Boolean(settled.revealEvent.resolutionId)
      && receipt.rootResolutionId === settled.revealEvent.resolutionId
      && Number.isSafeInteger(receipt.committedAt) && receipt.committedAt >= 0 && receipt.committedAt <= candidate.serverNow!
      && receipt.revealUntil === receipt.committedAt + PRIVATE_HAND_REVEAL_DURATION_MS;
  });
  return arrivals.length === 1 && !current.myHand.some(held => held.id === card.id) && sameHand(undefined, card);
}

export function localRoomReadCapability(room: Room | null): "v1" | "local-coherent" | undefined {
  if (!localReadEnabled()) return undefined;
  if (room?.status === "lobby" && !room.isTestRoom && !room.isTestController) return "v1";
  if (room?.status !== "playing") return undefined;
  if (isLocalZhihengRead(room) || isLocalDauntlessRead(room) || isLocalFanjianRead(room) || isLocalLuoshenRead(room) || isLocalBetrothmentRead(room) || isLocalRendeRead(room) || isLocalRendeRecipientRead(room) || isLocalCavalryRead(room) || isLocalComposureTurnRead(room) || isLocalComposureRead(room) || isLocalGanglieRead(room) || isLocalPanFengAxeRead(room) || isLocalOrdinaryDiscardRead(room) || isLocalRetaliationRead(room) || isLocalCommittedLossWindow(room) || isLocalTriumphantRead(room) || isLocalJianxiongRead(room) || isLocalSelfSacrificeRead(room) || isLocalProdigalHealerRead(room)
    || isLocalOathNegation(room) || isLocalOathRecoveryRead(room) || isLocalBumperHarvestFinalHold(room) || isLocalDyingWindowRead(room)
    || isLocalBorrowedSwordRead(room)) return "local-coherent";
  if (localZhugeStargazing(room) || localGuoJiaJudgement(room) || localGuoJiaArrival(room) || localGuoJiaLegacyWindow(room) || localGuoJiaLegacyArrival(room) || localLightningJudgement(room) || isLocalEightTrigramsWindow(room)
    || localKirinChoice(room) || localFrostChoice(room) || localAxeChoice(room) || localTargetHandChoice(room) || localYinYangChoice(room) || localGreenDragonChoice(room)
    || isLocalDeflectionRead(room)) return "local-coherent";
  const window = room.presentationV2?.sharedResponseWindow ?? room.presentationSnapshot?.sharedResponseWindow;
  return window?.mode === "INFLUENCING_ATTACK" || isLocalJijiangDodge(room) || isLocalJijiangDodgeDecline(room)
    || isLocalDrawTwoNegation(room) ? "local-coherent" : undefined;
}

import { cardDefinition } from "../../../../../game/cards";
import { STANDARD_HEROES } from "../../../../../game/heroes";
import { applyRecovery, recoveredAmount } from "../../../../../game/match/dying.js";
import { determineMatchOutcome } from "../../../../../game/match/outcome";
import { CARD_KINDS, type Card } from "../../../../../game/model";
import type { DyingPending, RecoveryRecord, RecoveryResume, SharedResponseWindowPending } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { responseDecisionFor, resolveResponseDecision } from "../../../../../game/response-decision";
import type { ResponseContext } from "../../../../../game/responses";
import { STANDARD_ROLE_SETS } from "../../../../../game/role-sets";
import { playersInTurnOrder } from "../../../../../game/rules";
import { sharedResponseForPlayer, sharedResponsePriority } from "../../../../../game/shared-response-strategies";
import { allWindowParticipantsSubmitted, canClaimResponseWindow, orderedWindowIntents, parsePrivateWindowSubmission,
  SHARED_RESPONSE_SETTLEMENT_LEASE_MS, SHARED_RESPONSE_WINDOW_MS } from "../../../../../game/shared-response-window";
import { isCanonicalControl, type CanonicalPlayerRow, type CanonicalSnapshot } from "../contracts";
import { buildCanonicalDefeatPlan, deriveCanonicalDefeatId, type CanonicalDefeatPlan,
  type CanonicalDefeatPlayerChange } from "./defeat";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";
import { borrowedSwordOriginProven } from "./borrowed-sword";
import { isCanonicalTurnEndDying, isCanonicalGanglieDying } from "./dying";
import { isCanonicalSelfSacrificeDying } from "./self-sacrifice";

export type CanonicalRescuePlanInput = {
  windowId: string;
  claimId: string;
  now: number;
  /** Server-generated UUID, kept unchanged when the operation is rebuilt. */
  seed: string;
};

type RescuePlanBase = {
  windowId: string;
  claimId: string;
  expectedPendingJson: string;
};

export type CanonicalRescuePlan = RescuePlanBase & (
  | { kind: "no_winner"; defeat: CanonicalDefeatPlan }
  | {
    kind: "peach";
    actorId: string;
    targetId: string;
    card: Card;
    firstAid: boolean;
    deliverance: boolean;
    recovery: RecoveryRecord;
    resume: Extract<RecoveryResume, { kind: "dying" }>;
    ids: { peach: string; recovery: string; checkpoint: string };
    playerChanges: CanonicalDefeatPlayerChange[];
    deckJson: string | null;
    discardJson: string;
  }
);

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function parse(value: string | null, fallback: unknown): unknown {
  try { return value === null ? fallback : JSON.parse(value); } catch { return undefined; }
}

function isCard(value: unknown): value is Card {
  const card = record(value);
  return Boolean(card && Object.keys(card).length === 4 && typeof card.id === "string" && card.id.length
    && CARD_KINDS.includes(card.kind as Card["kind"]) && ["♥", "♦", "♣", "♠"].includes(String(card.suit))
    && ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].includes(String(card.rank)));
}

function cardList(value: unknown): Card[] | null {
  return Array.isArray(value) && value.every(isCard) ? value : null;
}

function equipmentList(value: unknown): Card[] | null {
  const zone = record(value);
  if (!zone) return null;
  const cards: Card[] = [];
  for (const [slot, card] of Object.entries(zone)) {
    if (!["weapon", "armor", "offensiveHorse", "defensiveHorse"].includes(slot)) return null;
    if (card === null) continue;
    if (!isCard(card) || cardDefinition(card.kind).equipmentSlot !== slot) return null;
    cards.push(card);
  }
  return cards;
}

function playerChange(player: CanonicalPlayerRow, changes: Partial<CanonicalDefeatPlayerChange>): CanonicalDefeatPlayerChange {
  return { playerId: player.id, hp: player.hp, alive: player.alive, handJson: player.hand_json,
    judgementJson: player.judgement_json, equipmentJson: player.equipment_json, ...changes };
}

function same(left: unknown, right: unknown) {
  try { return JSON.stringify(left) === JSON.stringify(right); } catch { return false; }
}

/**
 * Rebuilds a W09 settlement from a current W08 claim and private submissions.
 * This returns server-only data. The caller owns the CAS, logs, causal updates,
 * recovery checkpoints, receipts and acknowledgements.
 */
export function buildCanonicalRescuePlan(snapshot: CanonicalSnapshot, input: CanonicalRescuePlanInput): CanonicalRescuePlan | null {
  const { room, protocol, players } = snapshot;
  if (!input || !deriveCanonicalDefeatId(input.seed, 0) || !deriveCanonicalDefeatId(input.windowId, 0)
    || !deriveCanonicalDefeatId(input.claimId, 0) || !Number.isSafeInteger(input.now) || input.now < 0
    || protocol.kind !== "protected" || !isCanonicalControl(protocol.control) || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || protocol.control.room_uuid !== room.id
    || room.write_protocol !== 1 || room.status !== "playing" || room.phase !== "resolving"
    || room.turn_seat === null || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 0
    || snapshot.work.length || snapshot.scheduler !== null || snapshot.scratchCount
    || !judgementRosterIsHumanOrControlledTest(snapshot) || !room.pending_json) return null;

  const raw = record(parse(room.pending_json, null));
  if (raw?.kind !== "shared_response_window") return null;
  const window = raw as unknown as SharedResponseWindowPending;
  const settlement = record(raw.settlement);
  const dying = window.continuation?.mode === "DYING_PEACH" ? window.continuation.dying : null;
  const turnEndDying = Boolean(dying && isCanonicalTurnEndDying(snapshot, dying));
  const ganglieDying = Boolean(dying && isCanonicalGanglieDying(snapshot, dying));
  const selfSacrificeDying = Boolean(dying && isCanonicalSelfSacrificeDying(snapshot, dying));
  if (window.version !== 1 || window.windowId !== input.windowId || !settlement
    || Object.keys(settlement).sort().join(",") !== "claimId,leaseUntil,state"
    || settlement.state !== "CLAIMED" || settlement.claimId !== input.claimId
    || !Number.isSafeInteger(settlement.leaseUntil) || (settlement.leaseUntil as number) <= input.now
    || !Number.isSafeInteger(window.openedAt) || window.openedAt < 0
    || !Number.isSafeInteger(window.deadline) || window.deadline !== window.openedAt + SHARED_RESPONSE_WINDOW_MS
    || !dying || dying.kind !== "dying" || window.requesterId !== dying.targetId || window.targetId !== dying.targetId
    || !same(window.causal ?? null, dying.causal ?? null)
    || !Number.isSafeInteger(window.round) || window.round < 1 || window.round !== (dying.sharedRescue?.round ?? 0) + 1
    || dying.sharedRescue && (!Number.isSafeInteger(dying.sharedRescue.round) || dying.sharedRescue.round < 1)
    || dying.resumePending || dying.resumeTrigger && !turnEndDying && !ganglieDying || dying.resumeEffect && !selfSacrificeDying
    || dying.origin !== undefined && dying.origin !== "card" && dying.origin !== "borrowed_sword"
    || !(turnEndDying && dying.resumePhase === "resolving")
      && !["play", "play-struck", "draw", "draw-skip-play", "draw-skip-draw", "draw-skip-play-skip-draw", "discard"].includes(dying.resumePhase ?? "")) return null;
  if (dying.origin === "borrowed_sword" && (!dying.borrowedSwordOrigin || dying.borrowedSwordOrigin.holderId !== dying.sourceId
    || dying.borrowedSwordOrigin.borrowerId !== dying.resumePlayerId || dying.borrowedSwordOrigin.targetId !== dying.targetId
    || dying.borrowedSwordOrigin.attackEventId !== dying.rootEventId
    || !borrowedSwordOriginProven(snapshot, dying.borrowedSwordOrigin, dying.causal, "dying"))
    || dying.origin !== "borrowed_sword" && dying.borrowedSwordOrigin) return null;

  const claimedAt = (settlement.leaseUntil as number) - SHARED_RESPONSE_SETTLEMENT_LEASE_MS;
  if (!Number.isSafeInteger(claimedAt) || claimedAt < window.openedAt || claimedAt > input.now) return null;
  const roles = STANDARD_ROLE_SETS[players.length];
  if (!roles || !same([...roles].sort(), players.map(player => player.role).sort()) || determineMatchOutcome([...players])
    || typeof dying.actorId !== "string" || dying.actorId !== "" && !players.some(player => player.id === dying.actorId)
    || !Array.isArray(dying.remainingIds) || new Set(dying.remainingIds).size !== dying.remainingIds.length
    || dying.remainingIds.some(id => !players.some(player => player.id === id))) return null;
  const target = players.find(player => player.id === dying.targetId);
  if (!target || target.alive !== 1 || target.hp === null || !Number.isSafeInteger(target.hp) || target.hp > 0
    || target.max_hp === null || !Number.isSafeInteger(target.max_hp) || target.max_hp < 1
    || !players.some(player => player.seat === room.turn_seat)
    || !players.some(player => player.id === dying.resumePlayerId)
    || dying.sourceId !== null && !players.some(player => player.id === dying.sourceId)
    || players.some(player => ![0, 1].includes(player.alive) || player.id !== target.id && player.alive === 1
      && (player.hp === null || !Number.isSafeInteger(player.hp) || player.hp <= 0))) return null;

  if (dying.causal) {
    const envelope = parseCausalEnvelope(room.causal_envelope_json);
    const frame = envelope?.frames.find(candidate => candidate.frameId === dying.causal?.frameId);
    if (!envelope || !frame || envelope.interactionId !== dying.causal.interactionId
      || envelope.activeFrameId !== frame.frameId || envelope.checkpoint.frameId !== frame.frameId
      || envelope.checkpoint.stage !== "DYING" || frame.current.currentSourceId !== dying.sourceId
      || frame.current.currentEffect !== (dying.hpLossCause ?? (selfSacrificeDying ? "Self Sacrifice" : dying.origin ?? "damage")) || frame.current.resolvingPlayerId !== null
      || !same(frame.current.currentTargetIds, [dying.targetId])) return null;
  }

  const priority = sharedResponsePriority([...players], target.id, "DYING_PEACH", room.turn_seat);
  if (!priority.length || !same(window.eligiblePlayerIds, priority) || !same(window.priorityPlayerIds, priority)) return null;
  const rows = snapshot.submissions;
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.table_kind !== "shared" || row.room_id !== room.id || row.window_id !== window.windowId
      || !priority.includes(row.player_id) || seen.has(row.player_id) || !Number.isSafeInteger(row.created_at)
      || row.created_at < window.openedAt || row.created_at >= window.deadline || row.created_at > claimedAt
      || !parsePrivateWindowSubmission(row.submission_json)) return null;
    seen.add(row.player_id);
  }
  if (!canClaimResponseWindow(window, "response", claimedAt, allWindowParticipantsSubmitted(priority, window.deadline, rows))) return null;

  const deck = cardList(parse(room.deck_json, [])), discard = cardList(parse(room.discard_json, []));
  if (!deck || !discard) return null;
  const hands = new Map<string, Card[]>(), equipment = new Map<string, Card[]>();
  const physical = [...deck, ...discard];
  for (const player of players) {
    const hand = cardList(parse(player.hand_json, [])), judgement = cardList(parse(player.judgement_json, []));
    const equipped = equipmentList(parse(player.equipment_json, {}));
    if (!hand || !judgement || !equipped) return null;
    hands.set(player.id, hand);
    equipment.set(player.id, equipped);
    physical.push(...hand, ...judgement, ...equipped);
  }
  if (new Set(physical.map(card => card.id)).size !== physical.length) return null;

  const base = { windowId: window.windowId, claimId: input.claimId, expectedPendingJson: room.pending_json };
  for (const candidate of orderedWindowIntents(priority, window.deadline, rows)) {
    const actor = players.find(player => player.id === candidate.playerId && player.alive === 1);
    const response = actor ? sharedResponseForPlayer(window, { id: actor.id, hero: actor.hero, alive: true }) : null;
    if (!actor || response?.kind !== "dying") continue;
    const ordered = playersInTurnOrder([...players], actor.seat);
    const context: ResponseContext = {
      hand: hands.get(actor.id)!, equipment: equipment.get(actor.id)!, hero: actor.hero, role: actor.role,
      playerId: actor.id, turnPlayerId: players.find(player => player.seat === room.turn_seat)?.id,
      delegates: ordered.slice(1).filter(player => player.alive === 1).map(player => ({
        id: player.id, hero: player.hero, hand: hands.get(player.id)!, equipment: equipment.get(player.id)!,
      })),
    };
    const { providerId, cardIds } = candidate.submission;
    let decision: ReturnType<typeof responseDecisionFor>, execution: ReturnType<typeof resolveResponseDecision>;
    try {
      decision = responseDecisionFor(response, context);
      const option = decision?.options.find(option => option.providerId === providerId
        && (option.selection === null ? cardIds.length === 0
          : cardIds.length >= option.selection.min && cardIds.length <= option.selection.max
            && cardIds.every(id => option.selection?.eligibleCardIds.includes(id))));
      if (!option) continue;
      execution = resolveResponseDecision(response, context, providerId, { cardIds });
    } catch { return null; }
    if (execution?.status !== "satisfied" || execution.satisfies !== decision?.requirement
      || !execution.consumeCardIds?.length || !same(execution.consumeCardIds, cardIds)) continue;

    // Only the physical Peach and Hua Tuo's actual red-card conversion can
    // settle here. Never skip a valid higher-priority unsupported provider.
    if ((providerId !== "card" && providerId !== "hua_tuo_first_aid") || execution.providerId !== providerId || execution.satisfies !== "peach"
      || execution.playedAs !== "peach" || cardIds.length !== 1) return null;
    const beforeHand = hands.get(actor.id)!;
    const firstAid = providerId === "hua_tuo_first_aid";
    const card = beforeHand.find(candidate => candidate.id === cardIds[0] && (firstAid
      ? actor.hero === "hua-tuo" && actor.seat !== room.turn_seat && candidate.kind !== "Peach" && (candidate.suit === "♥" || candidate.suit === "♦")
      : candidate.kind === "Peach"));
    if (!card) return null;
    const ids = { peach: deriveCanonicalDefeatId(input.seed, 1)!, recovery: deriveCanonicalDefeatId(input.seed, 2)!,
      checkpoint: deriveCanonicalDefeatId(input.seed, 3)! };
    if (Object.values(ids).some(id => id === input.windowId || id === input.claimId)) return null;
    const deliverance = !firstAid && target.hero === "sun-quan" && target.role === "Lord" && target.id !== actor.id
      && STANDARD_HEROES.some(hero => hero.id === actor.hero && hero.faction === "Wu");
    const amount = deliverance ? 2 : 1;
    const nextHp = applyRecovery(target.hp, amount, target.max_hp);
    const recovered = recoveredAmount(target.hp, target.max_hp, amount);
    if (!Number.isSafeInteger(nextHp) || !Number.isSafeInteger(recovered) || recovered <= 0) return null;
    const handJson = JSON.stringify(beforeHand.filter(candidate => candidate.id !== card.id));
    const changes = actor.id === target.id
      ? [playerChange(target, { hp: nextHp, alive: 1, handJson })]
      : [playerChange(actor, { handJson }), playerChange(target, { hp: nextHp, alive: 1 })];
    const resumePending: DyingPending = { ...(dying.origin === "borrowed_sword" || dying.hpLossCause === "pan_feng_axe_of_insanity" || ganglieDying || selfSacrificeDying || turnEndDying ? dying : response), deadline: 0,
      sharedRescue: { round: window.round, responseEventId: ids.peach } };
    return { ...base, kind: "peach", actorId: actor.id, targetId: target.id, card, firstAid, deliverance, ids,
      recovery: { playerId: target.id, amountRecovered: recovered, sourceId: actor.id, reason: "peach_rescue",
        ...(dying.causal ? { causal: dying.causal } : {}) },
      resume: { kind: "dying", pending: resumePending, handLoss: { playerId: actor.id, beforeHand: [...beforeHand] } },
      playerChanges: changes, deckJson: room.deck_json, discardJson: JSON.stringify([...discard, card]) };
  }

  const defeat = buildCanonicalDefeatPlan(snapshot, dying, input.seed, {
    windowId: input.windowId, claimId: input.claimId, now: input.now, expectedPendingJson: room.pending_json,
  });
  return defeat ? { ...base, kind: "no_winner", defeat } : null;
}

import { parsePrivateWindowSubmission } from "../../../../game/shared-response-window";
import { responseDecisionFor, resolveResponseDecision } from "../../../../game/response-decision";
import { cardDefinition, isAttackCard } from "../../../../game/cards";
import type { Card, EquipmentZone } from "../../../../game/model";
import { evaluatePlayTarget, type PlayTargetEligibilityPlayer } from "../../../../game/capabilities/play-target-eligibility";
import { getAttackCardProvider } from "../../../../game/responses";
import { canDeclareAttack, playPhaseAfterAttack } from "../../../../game/rules";
import { canUseUnlimitedAttacks } from "../../../../game/capabilities/attack-use-limit";
import { attackWasUsed, recordAttackForTurn, type TurnHistoryState } from "../../../../game/turn-history";
import type { NegationContinuation, Pending, ResponsePending, SharedResponseWindowPending } from "../../../../game/pending";
import { playersInTurnOrder } from "../../../../game/rules";
import type { ResponseContext } from "../../../../game/responses";
import { sharedResponseForPlayer } from "../../../../game/shared-response-strategies";
import { MAX_AVAILABLE_CLASSIC_PLAYERS, MAX_BOT_SEATS_PER_ROOM, MAX_TEST_BOT_SEATS_PER_ROOM } from "../../../../game/room-availability";
import { STANDARD_ROLE_SETS } from "../../../../game/role-sets";
import { IMPLEMENTED_STANDARD_HEROES } from "../../../../game/heroes";
import { STANDARD_108_DECK } from "../../../../game/standard-deck";
import { testHandPresetCompatibilityError, testHandPresetFor, validateStoredTestHandPreset, validateTestHandPreset } from "../../../../game/test-hand-presets";
import {
  CANONICAL_MAX_COUNTER,
  CANONICAL_MAX_OUTSTANDING,
  type CanonicalBlockReason,
  type CanonicalOperationInput,
  type CanonicalOperationKind,
  type CanonicalPermit,
  type CanonicalPrivateSubmission,
  type CanonicalInitialDealPlayer,
  type CanonicalW05PlayInput,
  type CanonicalW04TransitionInput,
  type CanonicalSnapshot,
} from "./contracts";

const OPERATION_KIND: Record<CanonicalOperationInput["kind"], CanonicalOperationKind> = {
  w01_join: "f1.w01.join",
  w19_ready: "f1.test.w19.ready",
  w02_enable_all_bot: "f1.test.w02.enable_all_bot",
  w02_add_test_seats: "f1.test.w02.add_test_seats",
  w02_add_bot: "f1.w02.add_bot",
  w02_remove_bot: "f1.w02.remove_bot",
  w02_enable_test_room: "f1.test.w02.enable_test_room",
  w02_configure_test_hands: "f1.test.w02.configure_test_hands",
  w07_shared_submission: "f1.test.w07.shared_submission",
  w07_negation_submission: "f1.test.w07.negation_submission",
  w03_start_heroes: "f1.w03.start_heroes",
  w03_choose_hero: "f1.w03.choose_hero",
  w03_initial_deal: "f1.w03.initial_deal",
  w04_transition: "f1.w04.transition",
  w05_play: "f1.w05.play",
};

const compiledPlans = new WeakSet<object>();

export type CanonicalCompiledPlan = {
  readonly permit: CanonicalPermit;
  readonly input: CanonicalOperationInput;
  readonly snapshot: CanonicalSnapshot;
  readonly presetJson: string;
  readonly noEffectReason?: "identical" | "conflict" | "closed";
};

export type CompilePlanResult =
  | { kind: "plan"; plan: CanonicalCompiledPlan }
  | { kind: "blocked"; reason: "unsupported_operation" | "stale_snapshot" | "snapshot_invalid" | "receipt_mismatch" };

function validPermit(permit: CanonicalPermit, snapshot: CanonicalSnapshot, input: CanonicalOperationInput): boolean {
  const mutationPrefix = `${permit.sequence}:`;
  return permit.roomUuid === snapshot.room.id
    && Number.isSafeInteger(permit.sequence) && permit.sequence > 0
    && permit.sequence <= Number.MAX_SAFE_INTEGER
    && typeof permit.mutationId === "string"
    && permit.mutationId.startsWith(mutationPrefix)
    && /^[0-9a-f]{32}$/.test(permit.mutationId.slice(mutationPrefix.length))
    && typeof permit.intentDigest === "string" && /^[0-9a-f]{64}$/.test(permit.intentDigest)
    && permit.operationKind === OPERATION_KIND[input.kind];
}

function parsePending(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

function privateChoice(value: CanonicalPrivateSubmission): CanonicalPrivateSubmission | null {
  const parsed = parsePrivateWindowSubmission(JSON.stringify(value));
  if (!parsed) return null;
  return parsed.kind === "pass"
    ? { kind: "pass" }
    : { kind: "intent", providerId: parsed.providerId, cardIds: [...parsed.cardIds] };
}

function exactPrivateChoice(left: CanonicalPrivateSubmission, right: CanonicalPrivateSubmission): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function cardsFromJson(value: string | null): Card[] | null {
  if (typeof value !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.some((card) => !card || typeof card !== "object" || Array.isArray(card)
      || typeof (card as Record<string, unknown>).id !== "string" || typeof (card as Record<string, unknown>).kind !== "string")) return null;
    return parsed as Card[];
  } catch { return null; }
}

function canonicalCards(value: readonly Card[]): Card[] | null {
  if (!Array.isArray(value) || value.some((card) => !card || typeof card !== "object" || Array.isArray(card)
    || typeof card.id !== "string" || !card.id || typeof card.kind !== "string" || !card.kind)) return null;
  return value as Card[];
}

function cardMultiset(cards: readonly Card[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const card of cards) {
    const key = `${card.id}\u0000${canonicalJson(card)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function sameCardMultiset(left: readonly Card[], right: readonly Card[]): boolean {
  const a = cardMultiset(left);
  const b = cardMultiset(right);
  if (a.size !== b.size) return false;
  return [...a].every(([key, count]) => b.get(key) === count);
}

function sameOrderedCards(left: readonly Card[], right: readonly Card[]): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

function w04PendingMatches(input: CanonicalW04TransitionInput, roomPhase: string | null, pendingJson: string | null) {
  const pending = parsePending(pendingJson);
  const continuation = pending ? pending.continuation as Record<string, unknown> | undefined : undefined;
  if (input.transition === "draw_open") {
    return !pending && roomPhase === input.resumePhase;
  }
  if (input.transition === "draw_settle" || input.transition === "draw_replacement") {
    if (roomPhase === input.resumePhase && !pending) return true;
    return Boolean(roomPhase === "response" && pending?.kind === "trigger" && pending.event === "draw_phase"
      && pending.actorId === input.actorId && continuation?.kind === "draw_phase_event"
      && continuation.playerId === input.actorId && continuation.resumePhase === input.resumePhase
      && Number(continuation.additionalCards ?? 0) === input.additionalCards
        - (input.transition === "draw_settle" ? input.drawModifier?.amount ?? 0 : 0));
  }
  return (roomPhase === "resolving" || roomPhase === "draw")
    && (pendingJson === null || input.expectedPendingJson === pendingJson);
}

function w04TransitionAllowed(snapshot: CanonicalSnapshot, input: CanonicalW04TransitionInput): boolean {
  const { room, players, work, scheduler } = snapshot;
  const actor = players.find((player) => player.id === input.actorId);
  if (!actor || actor.token_hash !== input.tokenHash || actor.room_id !== room.id || actor.alive !== 1
    || room.status !== "playing" || room.write_protocol !== 1
    || input.expectedTurnEpoch !== room.turn_epoch || input.expectedTurnSeat !== room.turn_seat
    || input.expectedPhase !== room.phase || input.expectedPendingJson !== room.pending_json
    || input.expectedDeckJson !== room.deck_json || input.expectedDiscardJson !== room.discard_json
    || input.expectedLogJson !== room.log_json || input.expectedSkillStateJson !== room.skill_state_json
    || input.expectedCausalEnvelopeJson !== room.causal_envelope_json
    || !Number.isSafeInteger(input.expectedTurnEpoch) || input.expectedTurnEpoch < 0
    || !Number.isSafeInteger(input.turnEpochIncrement) || ![0, 1].includes(input.turnEpochIncrement)
    || !Number.isSafeInteger(input.additionalCards) || input.additionalCards < -1 || input.additionalCards > 1
    || input.turnSeat === null || !Number.isSafeInteger(input.turnSeat)
    || !["draw_open", "draw_settle", "draw_replacement", "turn_start"].includes(input.transition)
    || typeof input.resumePhase !== "string" || !input.resumePhase.startsWith("draw")
    || !Array.isArray(input.log) || input.log.some((entry) => typeof entry !== "string")
    || !canonicalCards(input.deck) || !canonicalCards(input.discard) || !canonicalCards(input.drawnCards)
    || !Array.isArray(input.playerChanges) || !Array.isArray(input.transfers)) return false;
  const seatActor = players.find((player) => player.seat === input.turnSeat && player.alive === 1);
  if (!seatActor || seatActor.id !== actor.id) return false;
  let runtimeValid = false;
  if (input.runtimeFence) {
    const fence = input.runtimeFence;
    const currentWork = work.find((row) => row.decision_id === fence.decisionId);
    runtimeValid = actor.controller_type === "bot" && actor.is_test_player === 0
      && fence.decisionId.length > 0 && /^[0-9a-f-]{36}$/i.test(fence.workLeaseToken)
      && /^[0-9a-f-]{36}$/i.test(fence.roomLeaseToken) && Number.isSafeInteger(fence.now) && fence.now >= 0
      && Boolean(currentWork && currentWork.room_id === room.id && currentWork.bot_id === actor.id
        && currentWork.action_revision === fence.actionRevision && currentWork.status === "claimed"
        && currentWork.budget_reserved === 1 && currentWork.lease_token === fence.workLeaseToken
        && currentWork.lease_until !== null && currentWork.lease_until > fence.now)
      && Boolean(scheduler && scheduler.room_id === room.id && scheduler.lease_token === fence.roomLeaseToken
        && scheduler.lease_until > fence.now);
  } else if (input.transition === "turn_start") {
    // This is a server-owned phase transition. It may target a Bot seat before
    // that Bot has a queued decision/lease; the exact room and actor snapshot
    // remain fenced by the canonical scope and batch.
    runtimeValid = ["human", "test", "bot"].includes(actor.controller_type)
      && actor.is_test_player === (actor.controller_type === "test" ? 1 : 0);
  } else {
    runtimeValid = ["human", "test"].includes(actor.controller_type)
      && actor.is_test_player === (actor.controller_type === "test" ? 1 : 0);
  }
  if (!runtimeValid) return false;
  const oldDeck = cardsFromJson(room.deck_json);
  const oldDiscard = cardsFromJson(room.discard_json);
  if (!oldDeck || !oldDiscard || !w04PendingMatches(input, room.phase, room.pending_json)) return false;

  const playerChangeIds = input.playerChanges.map((change) => change.playerId);
  if (playerChangeIds.some((id) => typeof id !== "string" || !id)
    || new Set(playerChangeIds).size !== playerChangeIds.length
    || input.playerChanges.some((change) => {
      const player = players.find((candidate) => candidate.id === change.playerId);
      return !player || player.room_id !== room.id || typeof change.handJson !== "string" || !cardsFromJson(change.handJson);
    })) return false;

  const unchangedPlayerIds = new Set(players.map((player) => player.id).filter((id) => !playerChangeIds.includes(id)));
  const beforeHands = players.flatMap((player) => cardsFromJson(player.hand_json) ?? []);
  const changedHands = players.map((player) => {
    const change = input.playerChanges.find((candidate) => candidate.playerId === player.id);
    return change ? cardsFromJson(change.handJson) ?? [] : cardsFromJson(player.hand_json) ?? [];
  }).flat();
  if (beforeHands.length !== players.reduce((count, player) => count + (cardsFromJson(player.hand_json)?.length ?? -1000), 0)
    || beforeHands.length !== changedHands.length && input.transition !== "draw_settle" && input.transition !== "draw_replacement") return false;

  if (input.transition === "draw_open") {
    const opened = parsePending(input.pendingJson);
    const continuation = opened?.continuation as Record<string, unknown> | undefined;
    if (room.phase !== input.resumePhase || !input.resumePhase.startsWith("draw") || room.pending_json !== null
      || input.phase !== "response" || input.turnSeat !== room.turn_seat || input.turnEpochIncrement !== 0
      || input.turnStartPublicSequence !== room.turn_start_public_sequence || input.additionalCards < 0
      || input.drawModifier !== null || input.playerChanges.length !== 0 || input.drawnCards.length !== 0 || input.transfers.length !== 0
      || !sameOrderedCards(input.deck, oldDeck) || !sameOrderedCards(input.discard, oldDiscard)
      || input.skillStateJson !== room.skill_state_json || opened?.kind !== "trigger" || opened.event !== "draw_phase"
      || opened.actorId !== actor.id || continuation?.kind !== "draw_phase_event" || continuation.playerId !== actor.id
      || continuation.resumePhase !== input.resumePhase
      || Number(continuation.additionalCards ?? 0) !== input.additionalCards) return false;
    return true;
  }

  if (input.transition === "draw_settle") {
    const oldPending = parsePending(room.pending_json);
    const pendingContinuation = oldPending?.continuation as Record<string, unknown> | undefined;
    const triggered = oldPending?.kind === "trigger" && oldPending.event === "draw_phase";
    if (!(room.phase === input.resumePhase && room.pending_json === null || triggered)
      || room.turn_seat !== actor.seat || input.turnSeat !== room.turn_seat || input.turnEpochIncrement !== 0
      || input.turnStartPublicSequence !== room.turn_start_public_sequence || input.pendingJson !== null || input.transfers.length !== 0
      || (triggered && (oldPending?.actorId !== actor.id || pendingContinuation?.playerId !== actor.id
        || pendingContinuation?.resumePhase !== input.resumePhase))) {
      return false;
    }
    const baseAdditional = triggered ? Number(pendingContinuation?.additionalCards ?? 0) : 0;
    if (!Number.isSafeInteger(baseAdditional) || baseAdditional < 0 || baseAdditional > 1) return false;
    if (input.drawModifier) {
      const expectedModifier = input.drawModifier.effectId === "zhou_yu_yingzi"
        ? actor.hero === "zhou-yu" && input.drawModifier.amount === 1 && input.drawModifier.modifierId === undefined
        : actor.hero === "xu-chu" && input.drawModifier.amount === -1 && input.drawModifier.modifierId === "bared_bodied";
      if (!triggered || !expectedModifier) return false;
    }
    if (input.additionalCards !== baseAdditional + (input.drawModifier?.amount ?? 0)) return false;
    const flags = { skipPlay: input.resumePhase.includes("skip-play"), skipDraw: input.resumePhase.includes("skip-draw") };
    const expectedDrawCount = Math.max(0, 2 + input.additionalCards);
    if (input.phase !== (flags.skipPlay ? "discard" : "play") || flags.skipDraw && input.drawnCards.length !== 0
      || !flags.skipDraw && input.drawnCards.length > expectedDrawCount) {
      return false;
    }
    const oldHand = cardsFromJson(actor.hand_json);
    if (!oldHand) return false;
    const targetChange = input.playerChanges.find((change) => change.playerId === actor.id);
    if (flags.skipDraw || input.drawnCards.length === 0) {
      if (input.playerChanges.length !== 0) return false;
    } else {
      const nextHand = targetChange ? cardsFromJson(targetChange.handJson) : null;
      const expectedHand = [...oldHand, ...input.drawnCards];
      const exactHandJson = Boolean(nextHand && sameOrderedCards(nextHand, expectedHand));
      if (!targetChange || input.playerChanges.length !== 1 || !nextHand || !exactHandJson) {
        return false;
      }
    }
    if (input.drawnCards.some((card) => ![...oldDeck, ...oldDiscard].some((source) => source.id === card.id && canonicalJson(source) === canonicalJson(card)))) {
      return false;
    }
    const oldPool = [...oldDeck, ...oldDiscard];
    const nextPool = [...input.deck, ...input.discard];
    const expectedPool = [...oldPool];
    for (const card of input.drawnCards) {
      const index = expectedPool.findIndex((candidate) => candidate.id === card.id && canonicalJson(candidate) === canonicalJson(card));
      if (index < 0) return false;
      expectedPool.splice(index, 1);
    }
    if (!sameCardMultiset(expectedPool, nextPool)) return false;
    if (unchangedPlayerIds.size !== players.length - input.playerChanges.length) return false;
    return true;
  }

  if (input.transition === "draw_replacement") {
    const pending = parsePending(room.pending_json);
    const continuation = pending?.continuation as Record<string, unknown> | undefined;
    if (room.phase !== "response" || pending?.kind !== "trigger" || pending.event !== "draw_phase"
      || pending.actorId !== actor.id || continuation?.kind !== "draw_phase_event" || continuation.playerId !== actor.id
      || continuation.resumePhase !== input.resumePhase || !Array.isArray(input.transfers)
      || input.transfers.length < 1 || input.transfers.length > 2 || new Set(input.transfers.map((item) => item.sourceId)).size !== input.transfers.length
      || input.drawnCards.length !== 0 || input.drawModifier !== null || input.additionalCards !== Number(continuation.additionalCards ?? 0)
      || input.playerChanges.length !== input.transfers.length + 1 || input.phase !== (input.resumePhase.includes("skip-play") ? "discard" : "play")
      || input.turnSeat !== actor.seat || input.turnEpochIncrement !== 0 || input.pendingJson !== null
      || input.turnStartPublicSequence !== room.turn_start_public_sequence
      || !sameOrderedCards(input.deck, oldDeck) || !sameOrderedCards(input.discard, oldDiscard)
      || input.skillStateJson !== room.skill_state_json) return false;
    const targetHand = cardsFromJson(actor.hand_json);
    if (!targetHand) return false;
    const expectedTargetHand = [...targetHand];
    for (const transfer of input.transfers) {
      const source = players.find((candidate) => candidate.id === transfer.sourceId);
      const sourceHand = source ? cardsFromJson(source.hand_json) : null;
      if (!source || source.id === actor.id || source.alive !== 1 || !sourceHand || !sourceHand.length
        || !drawPhaseEligibleSource(source, actor, sourceHand)
        || typeof transfer.cardId !== "string" || !transfer.cardId) return false;
      const at = sourceHand.findIndex((card) => card.id === transfer.cardId);
      if (at < 0) return false;
      const expectedSourceHand = [...sourceHand];
      const [taken] = expectedSourceHand.splice(at, 1);
      const sourceChange = input.playerChanges.find((change) => change.playerId === source.id);
      const actualSourceHand = sourceChange ? cardsFromJson(sourceChange.handJson) : null;
      if (!actualSourceHand || !sameOrderedCards(actualSourceHand, expectedSourceHand)) return false;
      expectedTargetHand.push(taken);
    }
    const targetChange = input.playerChanges.find((change) => change.playerId === actor.id);
    const actualTargetHand = targetChange ? cardsFromJson(targetChange.handJson) : null;
    if (!actualTargetHand || !sameOrderedCards(actualTargetHand, expectedTargetHand)) return false;
    const allBefore = [...oldDeck, ...oldDiscard, ...beforeHands];
    const allAfter = [...input.deck, ...input.discard, ...changedHands];
    if (!sameCardMultiset(allBefore, allAfter)) return false;
    return true;
  }

  const nextTurnPlayer = players.find((candidate) => candidate.seat === input.turnSeat && candidate.alive === 1);
  if (input.transition === "turn_start") {
    if (!nextTurnPlayer || nextTurnPlayer.id !== actor.id || input.turnEpochIncrement !== 1
      || input.expectedTurnEpoch >= Number.MAX_SAFE_INTEGER
      || input.pendingJson !== null || input.phase !== "draw" || input.playerChanges.length !== 0
      || input.drawnCards.length !== 0 || input.transfers.length !== 0 || input.drawModifier !== null
      || input.additionalCards !== 0 || input.resumePhase !== "draw"
      || !sameOrderedCards(input.deck, oldDeck) || !sameOrderedCards(input.discard, oldDiscard)
      || input.turnStartPublicSequence === null || !Number.isSafeInteger(input.turnStartPublicSequence)
      || !w04PendingMatches(input, room.phase, room.pending_json)) return false;
    return true;
  }
  return false;
}

function drawPhaseEligibleSource(source: CanonicalSnapshot["players"][number], _target: CanonicalSnapshot["players"][number], hand: readonly Card[]) {
  return source.seat >= 0 && hand.length > 0;
}

function responseContextFor(snapshot: CanonicalSnapshot, actorId: string): ResponseContext | null {
  const actor = snapshot.players.find((player) => player.id === actorId);
  if (!actor) return null;
  const handByPlayer = new Map<string, Card[]>();
  const equipmentByPlayer = new Map<string, Card[]>();
  for (const player of snapshot.players) {
    const hand = cardsFromJson(player.hand_json);
    if (!hand) return null;
    let equipment: Card[];
    try {
      const zone: unknown = player.equipment_json === null ? {} : JSON.parse(player.equipment_json);
      if (!zone || typeof zone !== "object" || Array.isArray(zone)) return null;
      const values = Object.values(zone as Record<string, unknown>).filter((card) => card !== null);
      if (values.some((card) => !card || typeof card !== "object" || Array.isArray(card)
        || typeof (card as Record<string, unknown>).id !== "string" || typeof (card as Record<string, unknown>).kind !== "string")) return null;
      equipment = values as Card[];
    } catch { return null; }
    handByPlayer.set(player.id, hand);
    equipmentByPlayer.set(player.id, equipment);
  }
  const ordered = playersInTurnOrder(snapshot.players.map(({ id, seat, hero, alive }) => ({ id, seat, hero, alive })), actor.seat);
  return {
    hand: handByPlayer.get(actor.id) ?? [],
    equipment: equipmentByPlayer.get(actor.id) ?? [],
    hero: actor.hero,
    role: actor.role,
    playerId: actor.id,
    turnPlayerId: snapshot.players.find((player) => player.seat === snapshot.room.turn_seat)?.id,
    delegates: ordered.slice(1).filter((player) => player.alive).map((player) => ({
      id: player.id,
      hero: player.hero,
      hand: handByPlayer.get(player.id) ?? [],
      equipment: equipmentByPlayer.get(player.id) ?? [],
    })),
  };
}

function equipmentZoneFor(player: CanonicalSnapshot["players"][number]): EquipmentZone | null {
  try {
    const parsed: unknown = player.equipment_json === null ? {} : JSON.parse(player.equipment_json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const zone = parsed as Record<string, unknown>;
    const allowed = new Set(["weapon", "armor", "offensiveHorse", "defensiveHorse"]);
    if (Object.keys(zone).some((key) => !allowed.has(key))) return null;
    for (const card of Object.values(zone)) {
      if (card === undefined || card === null) continue;
      if (!card || typeof card !== "object" || Array.isArray(card)
        || typeof (card as Record<string, unknown>).id !== "string"
        || typeof (card as Record<string, unknown>).kind !== "string") return null;
    }
    return zone as EquipmentZone;
  } catch { return null; }
}

function playTargetPlayersFor(snapshot: CanonicalSnapshot): PlayTargetEligibilityPlayer[] | null {
  const result: PlayTargetEligibilityPlayer[] = [];
  for (const player of snapshot.players) {
    const hand = cardsFromJson(player.hand_json);
    const equipment = equipmentZoneFor(player);
    const judgementCards = cardsFromJson(player.judgement_json);
    if (!hand || !equipment || !judgementCards) return null;
    result.push({ id: player.id, seat: player.seat, alive: player.alive, hero: player.hero,
      hp: player.hp, handCount: hand.length, equipment, judgementCards });
  }
  return result;
}

function w05PlayAllowed(snapshot: CanonicalSnapshot,
  input: CanonicalW05PlayInput): boolean {
  const { room, players, work, scheduler } = snapshot;
  const actor = players.find((player) => player.id === input.actorId);
  if (!actor || room.status !== "playing" || room.write_protocol !== 1 || !room.phase?.startsWith("play")
    || room.phase !== input.expectedPhase || room.pending_json !== null || input.expectedPendingJson !== null
    || room.turn_seat !== input.expectedTurnSeat || actor.seat !== room.turn_seat || actor.alive !== 1
    || room.turn_epoch !== input.expectedTurnEpoch || !Number.isSafeInteger(input.expectedTurnEpoch) || input.expectedTurnEpoch < 0
    || actor.token_hash !== input.tokenHash || !/^[0-9a-f]{64}$/.test(input.tokenHash)
    || !Number.isSafeInteger(input.observedAtMs) || input.observedAtMs < 0
    || typeof input.actionRevision !== "string" || input.actionRevision.length < 1 || input.actionRevision.length > 512
    || !["equipment", "peach", "attack"].includes(input.mode)
    || !/^[0-9a-f-]{36}$/i.test(input.cardId) || snapshot.submissions.length !== 0 || snapshot.scratchCount !== 0) return false;
  const hand = cardsFromJson(actor.hand_json);
  const equipment = equipmentZoneFor(actor);
  const discard = cardsFromJson(room.discard_json);
  const nextHand = cardsFromJson(input.handJson);
  const nextDiscard = cardsFromJson(input.discardJson);
  const cardMatches = hand?.filter((card) => card.id === input.cardId) ?? [];
  if (!hand || !equipment || !discard || !nextHand || !nextDiscard || cardMatches.length !== 1) return false;
  const card = cardMatches[0]!;
  const expectedHand = hand.filter((candidate) => candidate.id !== card.id);
  let nextLog: unknown;
  let oldLog: unknown;
  try {
    nextLog = JSON.parse(input.logJson);
    oldLog = room.log_json === null ? [] : JSON.parse(room.log_json);
  } catch { return false; }
  if (!sameOrderedCards(nextHand, expectedHand) || !Array.isArray(nextLog) || !Array.isArray(oldLog)
    || nextLog.length <= oldLog.length || !oldLog.every((entry, index) => nextLog[index] === entry)
    || !input.logJson.includes(card.id)) return false;

  let runtimeValid = false;
  if (input.runtimeFence) {
    const fence = input.runtimeFence;
    const currentWork = work.find((row) => row.decision_id === fence.decisionId);
    runtimeValid = actor.controller_type === "bot" && actor.is_test_player === 0
      && fence.actionRevision === input.actionRevision && /^[0-9a-f-]{36}$/i.test(fence.workLeaseToken)
      && /^[0-9a-f-]{36}$/i.test(fence.roomLeaseToken) && Number.isSafeInteger(fence.now)
      && fence.now >= 0 && fence.now === input.observedAtMs
      && Boolean(currentWork && currentWork.room_id === room.id && currentWork.bot_id === actor.id
        && currentWork.action_revision === input.actionRevision && currentWork.status === "claimed"
        && currentWork.budget_reserved === 1 && currentWork.lease_token === fence.workLeaseToken
        && currentWork.lease_until !== null && currentWork.lease_until > fence.now)
      && Boolean(scheduler && scheduler.room_id === room.id && scheduler.lease_token === fence.roomLeaseToken
        && scheduler.lease_until > fence.now);
  } else {
    runtimeValid = (actor.controller_type === "human" && actor.is_test_player === 0
      || actor.controller_type === "test" && actor.is_test_player === 1)
      && work.every((row) => row.status !== "claimed")
      && (!scheduler || scheduler.lease_until <= input.observedAtMs);
  }
  if (!runtimeValid) return false;

  let expectedDiscard: Card[];
  if (input.mode === "equipment") {
    if (input.targetId !== null || input.attackProviderId !== null || input.phase !== room.phase
      || input.pendingJson !== null || input.skillStateJson !== room.skill_state_json
      || input.hp !== actor.hp || cardDefinition(card.kind).equipmentSlot === undefined) return false;
    const slot = cardDefinition(card.kind).equipmentSlot!;
    const replaced = equipment[slot];
    const expectedEquipment = { ...equipment, [slot]: card };
    const nextEquipment = equipmentZoneFor({ ...actor, equipment_json: input.equipmentJson });
    if (!nextEquipment || canonicalJson(nextEquipment) !== canonicalJson(expectedEquipment)) return false;
    expectedDiscard = replaced ? [...discard, replaced] : [...discard];
  } else if (input.mode === "peach") {
    if (card.kind !== "Peach" || (actor.hp ?? 0) >= (actor.max_hp ?? 0)
      || input.targetId !== null || input.attackProviderId !== null
      || input.phase !== room.phase || input.pendingJson !== null || input.skillStateJson !== room.skill_state_json
      || input.hp !== Math.min(actor.max_hp ?? actor.hp ?? 0, (actor.hp ?? 0) + 1)
      || canonicalJson(equipment) !== canonicalJson(equipmentZoneFor({ ...actor, equipment_json: input.equipmentJson }) ?? null)) return false;
    expectedDiscard = [...discard, card];
  } else {
    if (!input.targetId || input.targetId === actor.id) return false;
    const target = players.find((player) => player.id === input.targetId && player.alive === 1);
    const targetPlayers = playTargetPlayersFor(snapshot);
    const context = responseContextFor(snapshot, actor.id);
    if (!target || !targetPlayers || !context) return false;
    const provider = getAttackCardProvider(context, card.id);
    const providerId = isAttackCard(card) ? null : provider?.providerId ?? null;
    if (input.attackProviderId !== providerId || (!isAttackCard(card) && !provider)
      || isAttackCard(card) && input.attackProviderId !== null
      || !canDeclareAttack({ hero: actor.hero, alive: actor.alive, equipment: Object.values(equipment).filter((value): value is Card => Boolean(value)) }, room.phase)) return false;
    const targetResult = evaluatePlayTarget(targetPlayers, actor.id, target.id,
      { mode: "card", cardId: card.id, effectiveKind: "Attack" });
    if (!targetResult.eligible) return false;
    let oldSkillState: TurnHistoryState;
    try {
      const parsed: unknown = room.skill_state_json === null ? {} : JSON.parse(room.skill_state_json);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
      oldSkillState = parsed as TurnHistoryState;
    } catch { return false; }
    const attackLimitContext = { hero: actor.hero,
      equipment: Object.values(equipment).filter((value): value is Card => Boolean(value)) };
    if (attackWasUsed(oldSkillState, actor.id) && !canUseUnlimitedAttacks(attackLimitContext)) return false;
    const expectedSkillState = JSON.stringify(recordAttackForTurn(oldSkillState, actor.id, actor.id));
    if (input.skillStateJson !== expectedSkillState || input.hp !== actor.hp
      || canonicalJson(equipment) !== canonicalJson(equipmentZoneFor({ ...actor, equipment_json: input.equipmentJson }) ?? null)) return false;
    const pending = parsePending(input.pendingJson);
    if (pending) {
      const continuation = pending.continuation as Record<string, unknown> | undefined;
      const requirement = pending.requirement as Record<string, unknown> | undefined;
      const damageCards = continuation?.damageCards;
      if (input.phase !== "response" || pending.kind !== "response" || pending.actorId !== target.id
        || requirement?.kind !== "dodge" || requirement.sourceId !== actor.id || requirement.targetId !== target.id
        || continuation?.kind !== "attack" || continuation.sourceId !== actor.id || continuation.targetId !== target.id
        || continuation.resumePhase !== playPhaseAfterAttack({ hero: actor.hero,
          equipment: Object.values(equipment).filter((value): value is Card => Boolean(value)) })
        || continuation.resumePlayerId !== actor.id || !Array.isArray(damageCards) || damageCards.length !== 1
        || canonicalJson(damageCards[0]) !== canonicalJson(card)) return false;
    } else if (input.phase !== playPhaseAfterAttack({ hero: actor.hero,
      equipment: Object.values(equipment).filter((value): value is Card => Boolean(value)) })) return false;
    expectedDiscard = [...discard, card];
  }
  return input.discardJson === JSON.stringify(expectedDiscard)
    && sameOrderedCards(nextDiscard, expectedDiscard)
    && typeof input.phase === "string" && input.phase.length > 0;
}

function responseForCanonicalSubmission(pending: Record<string, unknown>, actor: CanonicalSnapshot["players"][number]): Pending | null {
  if (pending.kind === "shared_response_window") {
    return sharedResponseForPlayer(pending as unknown as SharedResponseWindowPending,
      { id: actor.id, hero: actor.hero, alive: actor.alive === 1 });
  }
  if (pending.kind !== "negation_window") return null;
  const continuation = pending.continuation as NegationContinuation | undefined;
  if (!continuation || continuation.kind !== "negation" || typeof continuation.sourceId !== "string"
    || typeof continuation.effectTargetId !== "string") return null;
  const response: ResponsePending = {
    kind: "response", actorId: actor.id,
    requirement: { kind: "negate", sourceId: continuation.latestNegationPlayerId ?? continuation.sourceId,
      targetId: continuation.effectTargetId },
    reason: "Canonical local fixed response test",
    ...(typeof pending.deadline === "number" ? { deadline: pending.deadline } : {}),
    continuation,
  };
  return response;
}

function genuineBotLobbyMode(snapshot: CanonicalSnapshot, actorId: string, tokenHash: string): "normal" | "all_bot" | null {
  const { room, players } = snapshot;
  const host = players.find((player) => player.id === room.host_player_id);
  if (!host || host.id !== actorId || host.token_hash !== tokenHash) return null;
  if (room.test_room === 0 && host.seat >= 0 && host.controller_type === "human" && host.is_test_player === 0) {
    return "normal";
  }
  const seated = players.filter((player) => player.seat >= 0);
  if (room.test_room === 1 && host.seat < 0 && host.controller_type === "test" && host.is_test_player === 1
    && seated.length <= 4 && seated.every((player) => player.controller_type === "bot" && player.is_test_player === 0)) {
    return "all_bot";
  }
  return null;
}

function submissionAllowed(snapshot: CanonicalSnapshot, input: Extract<CanonicalOperationInput,
  { kind: "w07_shared_submission" | "w07_negation_submission" }>): boolean {
  if (!Number.isSafeInteger(input.authorizedAt) || input.authorizedAt < 0
    || !Number.isSafeInteger(input.now) || input.now < input.authorizedAt
    || input.windowId.length < 1 || input.windowId.length > 128) return false;
  const pending = parsePending(snapshot.room.pending_json);
  const expectedKind = input.kind === "w07_shared_submission" ? "shared_response_window" : "negation_window";
  const eligibleKey = input.kind === "w07_shared_submission" ? "eligiblePlayerIds" : "seatOrderPlayerIds";
  const expectedPhase = input.kind === "w07_shared_submission" ? ["response", "dying"] : ["response"];
  const player = snapshot.players.find((row) => row.id === input.actorId);
  const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
  if (!pending || !player || player.alive !== 1 || !control || snapshot.room.status !== "playing" || !expectedPhase.includes(snapshot.room.phase ?? "")
    || pending.kind !== expectedKind || pending.windowId !== input.windowId || pending.settlement != null
    || !Number.isSafeInteger(pending.deadline) || (pending.deadline as number) <= input.authorizedAt
    || !Array.isArray(pending[eligibleKey]) || !(pending[eligibleKey] as unknown[]).includes(input.actorId)
    || input.kind === "w07_negation_submission" && player.alive !== 1
    || typeof player.token_hash !== "string" || !input.tokenHash || player.token_hash !== input.tokenHash) return false;
  const response = responseForCanonicalSubmission(pending, player);
  if (!response) return false;
  const choice = privateChoice(input.choice);
  if (!choice || choice.kind !== input.choice.kind) return false;
  if (choice.kind === "intent") {
    const context = responseContextFor(snapshot, input.actorId);
    if (!context) return false;
    const decision = responseDecisionFor(response, context);
    const option = decision?.options.find((candidate) => candidate.providerId === choice.providerId
      && (candidate.selection === null ? choice.cardIds.length === 0
        : choice.cardIds.length >= candidate.selection.min && choice.cardIds.length <= candidate.selection.max
          && choice.cardIds.every((id) => candidate.selection?.eligibleCardIds.includes(id))));
    if (!option) return false;
    const execution = resolveResponseDecision(response, context, choice.providerId, { cardIds: choice.cardIds });
    if (execution?.status !== "satisfied" || execution.satisfies !== decision?.requirement
      || JSON.stringify(execution.consumeCardIds ?? []) !== JSON.stringify(choice.cardIds)) return false;
  }
  return true;
}

function hostControlledTestRoster(snapshot: CanonicalSnapshot, actorId: string, tokenHash: string): boolean {
  const { room, players } = snapshot;
  const host = players.find((player) => player.id === actorId);
  const seated = players.filter((player) => player.seat >= 0);
  const limit = Math.min(room.max_players, MAX_AVAILABLE_CLASSIC_PLAYERS);
  return Boolean(host && host.id === room.host_player_id && host.token_hash === tokenHash
    && host.seat >= 0 && host.controller_type === "human" && host.is_test_player === 0
    && players.length === seated.length && seated.length >= 4 && seated.length <= limit
    && seated.every((player) => player.id === host.id
      ? player.token_hash === tokenHash && player.controller_type === "human" && player.is_test_player === 0
      : player.seat < limit && player.token_hash === tokenHash && player.is_test_player === 1
        && player.controller_type === "test"));
}

function testPresetRosterAllowed(snapshot: CanonicalSnapshot, actorId: string, tokenHash: string): boolean {
  const { room, players, work, scheduler } = snapshot;
  if (room.status !== "lobby" || room.test_room !== 1 || room.pending_json !== null || room.turn_seat !== null
    || work.length !== 0 || scheduler !== null) return false;
  const host = players.find((player) => player.id === actorId && player.id === room.host_player_id
    && player.token_hash === tokenHash);
  if (!host) return false;
  const seated = players.filter((player) => player.seat >= 0);
  const nonseated = players.filter((player) => player.seat < 0);
  const normalTestRoster = host.seat >= 0 && host.controller_type === "human" && host.is_test_player === 0
    && players.length === seated.length && seated.length >= 4
    && seated.length <= Math.min(room.max_players, MAX_AVAILABLE_CLASSIC_PLAYERS)
    && seated.every((player) => player.id === host.id
      ? player.token_hash === tokenHash && player.controller_type === "human" && player.is_test_player === 0
      : player.token_hash === tokenHash && player.is_test_player === 1 && player.controller_type === "test");
  const allBotRoster = host.seat === -1 && host.controller_type === "test" && host.is_test_player === 1
    && nonseated.length === 1 && nonseated[0]?.id === host.id && players.length === seated.length + 1
    && seated.length <= 4 && seated.every((player) => player.controller_type === "bot" && player.is_test_player === 0);
  return normalTestRoster || allBotRoster;
}

async function heroSelectionActionRevision(snapshot: CanonicalSnapshot, actorId: string): Promise<string> {
  const hash = async (value: string) => {
    const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  const players = [...snapshot.players].sort((left, right) => left.seat - right.seat || left.id.localeCompare(right.id));
  const [pending, skill, hand, heroes] = await Promise.all([
    hash(""),
    hash(snapshot.room.skill_state_json ?? ""),
    hash(players.map((player) => `${player.id}:${player.hand_json ?? "[]"}`).join("|")),
    hash(players.filter((player) => player.seat >= 0).map((player) => `${player.id}:${player.hero ?? ""}`).join("|")),
  ]);
  return [snapshot.room.status, snapshot.room.phase ?? "", snapshot.room.turn_epoch ?? 0, actorId,
    pending, skill, hand, heroes].join("|");
}

function selectedHeroOptions(player: CanonicalSnapshot["players"][number]): string[] | null {
  if (typeof player.hero_options_json !== "string") return null;
  try {
    const raw: unknown = JSON.parse(player.hero_options_json);
    if (!Array.isArray(raw) || raw.length === 0 || raw.some((option) => !option || typeof option !== "object"
      || Array.isArray(option) || typeof (option as Record<string, unknown>).id !== "string")) return null;
    const ids = raw.map((option) => (option as Record<string, unknown>).id as string);
    return new Set(ids).size === ids.length ? ids : null;
  } catch { return null; }
}

function validInitialDealCards(players: readonly CanonicalInitialDealPlayer[], deck: readonly Card[]): boolean {
  const expected = new Map<string, number>();
  for (const card of STANDARD_108_DECK) {
    const key = `${card.kind}|${card.suit}|${card.rank}`;
    expected.set(key, (expected.get(key) ?? 0) + 1);
  }
  const observed = new Map<string, number>();
  const ids = new Set<string>();
  for (const card of [...players.flatMap((player) => [...player.hand]), ...deck]) {
    if (!card || typeof card !== "object" || !/^[0-9a-f-]{36}$/i.test(card.id)
      || typeof card.kind !== "string" || typeof card.suit !== "string" || typeof card.rank !== "string"
      || ids.has(card.id)) return false;
    ids.add(card.id);
    const key = `${card.kind}|${card.suit}|${card.rank}`;
    if (!expected.has(key)) return false;
    observed.set(key, (observed.get(key) ?? 0) + 1);
  }
  return ids.size === STANDARD_108_DECK.length && observed.size === expected.size
    && [...expected].every(([key, count]) => observed.get(key) === count);
}

function initialDealLogMatches(snapshot: CanonicalSnapshot, players: readonly CanonicalInitialDealPlayer[], log: readonly string[]): boolean {
  const lord = players.find((player) => player.role === "Lord");
  const lordName = snapshot.players.find((player) => player.id === lord?.playerId)?.name;
  if (!lord || !lordName || log[0] !== `${lordName} begins the match.`) return false;
  const recipientByCard = new Map<string, string>();
  for (const player of players) for (const card of player.hand) recipientByCard.set(card.id, player.playerId);
  const observed = new Map<string, string>();
  for (const entry of log) {
    if (typeof entry !== "string" || !entry.startsWith("@card:")) continue;
    let value: unknown;
    try { value = JSON.parse(entry.slice(6)); } catch { return false; }
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const event = value as Record<string, unknown>;
    if (event.action !== "draw" || event.initialDeal !== true) continue;
    const transfer = event.privateHandTransfer;
    if (typeof event.privateToPlayerId !== "string" || typeof event.drawPlayerId !== "string"
      || !transfer || typeof transfer !== "object" || Array.isArray(transfer)) return false;
    const proof = transfer as Record<string, unknown>;
    const card = event.card as Record<string, unknown> | undefined;
    if (!card || typeof card.id !== "string" || event.privateToPlayerId !== event.drawPlayerId
      || recipientByCard.get(card.id) !== event.privateToPlayerId || proof.semantics !== "PRIVATE_PROVEN"
      || proof.cardId !== card.id || proof.recipientId !== event.privateToPlayerId
      || proof.sourceZone !== "deck" || proof.destinationZone !== "hand") return false;
    if (observed.has(card.id)) return false;
    observed.set(card.id, event.privateToPlayerId);
  }
  return observed.size === recipientByCard.size
    && [...recipientByCard].every(([cardId, playerId]) => observed.get(cardId) === playerId);
}

function initialDealAllowed(snapshot: CanonicalSnapshot,
  input: Extract<CanonicalOperationInput, { kind: "w03_initial_deal" }>): boolean {
  const { room, players, work, scheduler } = snapshot;
  const seated = players.filter((player) => player.seat >= 0).sort((left, right) => left.seat - right.seat);
  const actor = players.find((player) => player.id === input.actorId);
  const lord = seated.find((player) => player.role === "Lord");
  const roles = STANDARD_ROLE_SETS[seated.length];
  const assignedRoles = seated.map((player) => player.role).sort().join("\u0000");
  const expectedRoles = roles ? [...roles].sort().join("\u0000") : "";
  const heroById = new Map(IMPLEMENTED_STANDARD_HEROES.map((hero) => [hero.id, hero]));
  const selected = seated.map((player) => player.hero);
  const seats = new Set(seated.map((player) => player.seat));
  const outputByPlayer = new Map(input.players.map((player) => [player.playerId, player]));
  const isBotActor = Boolean(actor && actor.controller_type === "bot" && actor.is_test_player === 0);
  let runtimeValid = false;
  if (input.runtimeFence) {
    const fence = input.runtimeFence;
    const workRow = work.find((row) => row.decision_id === fence.decisionId);
    runtimeValid = Boolean(actor && isBotActor && actor.token_hash === input.tokenHash
      && /^[0-9a-f-]{36}$/i.test(fence.workLeaseToken) && /^[0-9a-f-]{36}$/i.test(fence.roomLeaseToken)
      && typeof fence.actionRevision === "string" && fence.actionRevision.length > 0 && fence.actionRevision.length <= 512
      && Number.isSafeInteger(fence.now) && fence.now >= 0
      && workRow && workRow.room_id === room.id && workRow.bot_id === actor.id
      && workRow.action_revision === fence.actionRevision && workRow.status === "claimed"
      && workRow.budget_reserved === 1 && workRow.lease_token === fence.workLeaseToken
      && workRow.lease_until !== null && workRow.lease_until > fence.now
      && snapshot.scheduler?.room_id === room.id && snapshot.scheduler.lease_token === fence.roomLeaseToken
      && snapshot.scheduler.lease_until > fence.now);
  } else {
    runtimeValid = Boolean(actor && actor.token_hash === input.tokenHash && actor.seat >= 0
      && (actor.controller_type === "human" && actor.is_test_player === 0
        || actor.controller_type === "test" && actor.is_test_player === 1)
      && work.every((row) => row.status !== "claimed")
      && (!scheduler || scheduler.lease_until <= Date.now()));
  }
  const rolesAndHeroes = seated.length >= 4 && seated.length <= Math.min(room.max_players, MAX_AVAILABLE_CLASSIC_PLAYERS)
    && seated.every((player, index) => player.seat === index && player.role !== null && player.hero !== null
      && heroById.has(player.hero) && selectedHeroOptions(player)?.includes(player.hero))
    && assignedRoles === expectedRoles && new Set(selected).size === seated.length;
  const outputRosterMatches = input.players.length === seated.length
    && input.players.every((output, index) => {
      const player = seated[index];
      const hero = player?.hero ? heroById.get(player.hero) : undefined;
      const maxHp = hero?.hp ?? -1;
      const hp = maxHp + (player?.role === "Lord" ? 1 : 0);
      return Boolean(player && output.playerId === player.id && output.seat === player.seat
        && output.role === player.role && output.heroId === player.hero
        && output.hp === hp && output.maxHp === hp && output.hand.length === 4);
    }) && outputByPlayer.size === seated.length;
  let presetHands: Record<number, string[]> = {};
  if (room.test_room === 1) {
    let stored: unknown = testHandPresetFor("random");
    try { if (room.test_hand_preset_json !== null) stored = JSON.parse(room.test_hand_preset_json); }
    catch { return false; }
    if (stored && typeof stored === "object" && !Array.isArray(stored)
      && "serverSmokeFixture" in stored) return false;
    const validated = validateStoredTestHandPreset(stored, seats);
    if (!validated.preset || validated.error || testHandPresetCompatibilityError(validated.preset.id, seats)) return false;
    presetHands = validated.preset.handsBySeat;
  } else if (room.test_hand_preset_json !== null) return false;
  const presetMatches = input.players.every((output) => {
    const counts = new Map<string, number>();
    for (const card of output.hand) counts.set(card.kind, (counts.get(card.kind) ?? 0) + 1);
    const required = presetHands[output.seat] ?? [];
    return required.every((kind) => (counts.get(kind) ?? 0) > 0
      && required.filter((candidate) => candidate === kind).length <= (counts.get(kind) ?? 0));
  });
  const pending = parsePending(input.pendingJson);
  const turnStartValid = input.turnSeat === lord?.seat
    && (input.turnStartPublicSequence === null || Number.isSafeInteger(input.turnStartPublicSequence))
    && (input.phase === "draw" && input.pendingJson === null
      || input.phase === "response" && pending?.kind === "trigger" && pending.event === "turn_start"
        && pending.actorId === lord?.id && pending.continuation && typeof pending.continuation === "object"
        && (pending.continuation as Record<string, unknown>).kind === "turn_start_event"
        && (pending.continuation as Record<string, unknown>).playerId === lord?.id);
  const expectedRoom = room.status === "heroes" && room.turn_epoch === input.expectedTurnEpoch
    && room.phase === input.expectedPhase && room.pending_json === input.expectedPendingJson
    && room.deck_json === input.expectedDeckJson && room.discard_json === input.expectedDiscardJson
    && room.log_json === input.expectedLogJson && room.skill_state_json === input.expectedSkillStateJson
    && room.causal_envelope_json === input.expectedCausalEnvelopeJson
    && room.test_hand_preset_json === input.expectedTestHandPresetJson
    && room.test_hand_config_revision === input.expectedTestHandConfigRevision
    && room.turn_seat === input.expectedTurnSeat
    && room.turn_start_public_sequence === input.expectedTurnStartPublicSequence
    && room.turn_epoch === 0 && room.phase === null && room.pending_json === null
    && room.turn_seat === null && room.deck_json === null && room.discard_json === null
    && room.log_json === null && room.skill_state_json === null && room.causal_envelope_json === null
    && snapshot.submissions.length === 0 && snapshot.scratchCount === 0;
  return Boolean(room.write_protocol === 1 && expectedRoom && actor && actor.seat >= 0 && runtimeValid
    && rolesAndHeroes && lord && outputRosterMatches && presetMatches && turnStartValid
    && /^initial-deal:[0-9a-f-]{36}$/i.test(input.claim) && input.expectedTurnEpoch === 0
    && input.expectedPhase === null && input.expectedPendingJson === null && input.expectedTurnSeat === null
    && input.expectedTurnStartPublicSequence === null && input.expectedDeckJson === null
    && input.expectedDiscardJson === null && input.expectedLogJson === null && input.expectedSkillStateJson === null
    && input.expectedCausalEnvelopeJson === null && validInitialDealCards(input.players, input.deck)
    && initialDealLogMatches(snapshot, input.players, input.log) && Array.isArray(input.log)
    && input.log.length > 0 && input.log.every((entry) => typeof entry === "string")
    && Array.isArray(input.deck));
}

async function operationAllowed(snapshot: CanonicalSnapshot, permit: CanonicalPermit, input: CanonicalOperationInput): Promise<
  | { ok: true; noEffectReason?: "identical" | "conflict" | "closed" }
  | { ok: false; reason: Extract<CanonicalBlockReason, "unsupported_operation" | "stale_snapshot" | "snapshot_invalid" | "receipt_mismatch"> }> {
  const { room, players, work, scheduler, protocol } = snapshot;
  const control = protocol.kind === "protected" ? protocol.control : null;
  const sequenceBeforeAttempt = permit.sequence - 1;
  if (!control || control.lifecycle !== "active" || control.scheduler_initialized !== 1 || snapshot.scratchCount !== 0
    || (control.reserved_high !== sequenceBeforeAttempt && control.reserved_high !== permit.sequence)
    || control.reserved_high - control.acked_through < 0
    || control.reserved_high - control.acked_through > CANONICAL_MAX_OUTSTANDING
    || control.scheduling_revision < 0 || control.projection_revision < 0
    || control.scheduling_revision > CANONICAL_MAX_COUNTER || control.projection_revision > CANONICAL_MAX_COUNTER) {
    return { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w03_start_heroes") {
    const seated = players.filter((player) => player.seat >= 0).sort((left, right) => left.seat - right.seat);
    const actor = players.find((player) => player.id === input.actorId);
    const assignedIds = input.assignments.map((assignment) => assignment.playerId);
    const expectedRoles = STANDARD_ROLE_SETS[seated.length];
    const roleCounts = (roles: readonly string[]) => [...roles].sort().join("\u0000");
    const heroById = new Map(IMPLEMENTED_STANDARD_HEROES.map((hero) => [hero.id, hero]));
    const assignmentsMatch = seated.length === input.assignments.length
      && seated.every((player, index) => player.id === input.assignments[index]?.playerId)
      && new Set(assignedIds).size === seated.length
      && expectedRoles !== undefined && roleCounts(input.assignments.map((assignment) => assignment.role)) === roleCounts(expectedRoles);
    const optionsValid = input.assignments.every((assignment) => {
      const ids = assignment.heroOptionIds;
      const distinct = new Set(ids);
      if (ids.length !== distinct.size || ids.some((id) => !heroById.has(id))) return false;
      if (room.test_room === 1) return true;
      if (assignment.role === "Lord") return ids.some((id) => ["cao-cao", "liu-bei", "sun-quan"].includes(id));
      return ids.every((id) => !["cao-cao", "liu-bei", "sun-quan"].includes(id));
    });
    const allBotRoster = room.test_room === 1 && actor?.id === room.host_player_id
      && actor.seat < 0 && actor.controller_type === "test" && actor.is_test_player === 1
      && seated.length === MAX_TEST_BOT_SEATS_PER_ROOM
      && seated.every((player) => player.controller_type === "bot" && player.is_test_player === 0);
    const testRoster = room.test_room === 1 && (allBotRoster || hostControlledTestRoster(snapshot, input.actorId, input.tokenHash));
    const ordinaryHost = room.test_room === 0 && actor?.id === room.host_player_id
      && actor.token_hash === input.tokenHash && actor.seat >= 0
      && actor.controller_type === "human" && actor.is_test_player === 0;
    const seatLimit = Math.min(room.max_players, MAX_AVAILABLE_CLASSIC_PLAYERS);
    const seatedValid = seated.length >= 4 && seated.length <= seatLimit
      && seated.every((player, index) => player.seat === index);
    let presetValid = true;
    if (room.test_room === 1) {
      if (!testPresetRosterAllowed(snapshot, input.actorId, input.tokenHash)) presetValid = false;
      else {
        let stored: unknown = testHandPresetFor("random");
        try { if (room.test_hand_preset_json) stored = JSON.parse(room.test_hand_preset_json); } catch { presetValid = false; }
        const preset = validateTestHandPreset(stored, new Set(seated.map((player) => player.seat)));
        presetValid = presetValid && Boolean(preset.preset) && !preset.error
          && !testHandPresetCompatibilityError(preset.preset!.id, new Set(seated.map((player) => player.seat)));
      }
    }
    const botDemoRoster = input.activeRoomCutoff !== null && room.test_room === 0
      && seated.some((player) => player.controller_type === "bot" && player.is_test_player === 0);
    if (room.status !== "lobby" || room.pending_json !== null || room.turn_seat !== null
      || actor?.id !== room.host_player_id || actor.token_hash !== input.tokenHash
      || !(ordinaryHost || allBotRoster || room.test_room === 1 && testRoster)
      || !seatedValid || !assignmentsMatch || !optionsValid || !presetValid
      || input.activeRoomCutoff !== null && (!Number.isSafeInteger(input.activeRoomCutoff)
        || input.activeRoomCutoff < 0 || !botDemoRoster)) {
      return { ok: false, reason: "stale_snapshot" };
    }
    return { ok: true };
  }
  if (input.kind === "w03_choose_hero") {
    const seatedBySeat = players.filter((player) => player.seat >= 0).sort((left, right) => left.seat - right.seat);
    const selectionOrder = [...seatedBySeat].sort((left, right) =>
      (left.role === "Lord" ? 0 : 1) - (right.role === "Lord" ? 0 : 1) || left.seat - right.seat);
    const selector = selectionOrder.find((player) => !player.hero);
    const actor = players.find((player) => player.id === input.actorId);
    const options = actor ? selectedHeroOptions(actor) : null;
    const selected = seatedBySeat.flatMap((player) => player.hero ? [player.hero] : []);
    const live = input.runtimeFence;
    const actionRevision = await heroSelectionActionRevision(snapshot, input.actorId);
    const commonState = room.status === "heroes" && room.phase === null && room.turn_seat === null
      && room.turn_epoch === 0 && room.pending_json === null && room.deck_json === null
      && room.discard_json === null && room.log_json === null && room.skill_state_json === null
      && room.causal_envelope_json === null && snapshot.submissions.length === 0
      && snapshot.scratchCount === 0 && seatedBySeat.length >= 4 && seatedBySeat.length <= Math.min(room.max_players, MAX_AVAILABLE_CLASSIC_PLAYERS)
      && seatedBySeat.every((player, index) => player.seat === index && Boolean(player.role))
      && selected.length === new Set(selected).size;
    let runtimeValid = false;
    if (actor && live === null) {
      runtimeValid = actor.controller_type !== "bot" && actor.token_hash === input.tokenHash;
    } else if (actor && live) {
      const work = snapshot.work.find((row) => row.decision_id === live.decisionId);
      runtimeValid = actor.controller_type === "bot" && actor.is_test_player === 0
        && actor.token_hash === input.tokenHash && live.decisionId.length > 0
        && live.actionRevision === input.expectedRevision && live.actionRevision === actionRevision
        && /^[0-9a-f-]{36}$/i.test(live.workLeaseToken) && /^[0-9a-f-]{36}$/i.test(live.roomLeaseToken)
        && Number.isSafeInteger(live.now) && live.now >= 0
        && Boolean(work && work.room_id === room.id && work.bot_id === actor.id
          && work.action_revision === actionRevision && work.status === "claimed" && work.budget_reserved === 1
          && work.lease_token === live.workLeaseToken && work.lease_until !== null && work.lease_until > live.now)
        && Boolean(snapshot.scheduler && snapshot.scheduler.room_id === room.id
          && snapshot.scheduler.lease_token === live.roomLeaseToken && snapshot.scheduler.lease_until > live.now);
    }
    if (!commonState) return { ok: false, reason: "stale_snapshot" };
    if (!actor || !selector || selector.id !== actor.id || actor.hero !== null || !options
      || !options.includes(input.heroId) || !IMPLEMENTED_STANDARD_HEROES.some((hero) => hero.id === input.heroId)
      || selected.includes(input.heroId)) return { ok: false, reason: "receipt_mismatch" };
    if (!runtimeValid || input.expectedRevision !== actionRevision) return { ok: false, reason: "unsupported_operation" };
    return { ok: true };
  }
  if (input.kind === "w03_initial_deal") {
    return initialDealAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w04_transition") {
    return w04TransitionAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_play") {
    return w05PlayAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w01_join") {
    const limit = Math.min(room.max_players, MAX_AVAILABLE_CLASSIC_PLAYERS);
    const occupied = new Set(players.filter((player) => player.seat >= 0).map((player) => player.seat));
    let firstAvailable = 0;
    while (firstAvailable < limit && occupied.has(firstAvailable)) firstAvailable += 1;
    if (room.status !== "lobby" || room.pending_json !== null || room.turn_seat !== null || room.test_room !== 0
      || players.length >= limit || input.seat !== firstAvailable || input.seat < 0 || input.seat >= limit
      || !/^[0-9a-f-]{36}$/i.test(input.playerId) || !input.playerName || input.playerName.length > 24
      || !/^[0-9a-f]{64}$/.test(input.tokenHash) || !Number.isSafeInteger(input.connectedAt) || input.connectedAt < 0
      || players.some((player) => player.id === input.playerId || player.token_hash === input.tokenHash
        || player.seat === input.seat)) return { ok: false, reason: "stale_snapshot" };
    return { ok: true };
  }
  if (input.kind === "w19_ready") {
    const actor = players.find((row) => row.id === input.actorId);
    const firstControlled = players.filter((row) => row.token_hash === input.tokenHash && row.seat >= 0)
      .sort((left, right) => left.seat - right.seat || left.id.localeCompare(right.id))[0];
    if (room.status !== "lobby" || room.pending_json !== null || room.turn_seat !== null || !actor
      || !input.tokenHash || actor.token_hash !== input.tokenHash || actor.seat < 0
      || !firstControlled || firstControlled.id !== actor.id
      || typeof input.ready !== "boolean") return { ok: false, reason: "stale_snapshot" };
    return actor.ready === Number(input.ready) ? { ok: true, noEffectReason: "identical" } : { ok: true };
  }
  if (input.kind === "w02_enable_all_bot") {
    const actor = players.find((row) => row.id === input.actorId);
    if (room.status !== "lobby" || room.test_room !== 0 || room.pending_json !== null || room.turn_seat !== null
      || !actor || actor.id !== room.host_player_id || !input.tokenHash || actor.token_hash !== input.tokenHash
      || actor.seat < 0 || actor.controller_type !== "human" || actor.is_test_player !== 0
      || players.length !== 1 || players.filter((row) => row.seat >= 0).length !== 1
      || work.length !== 0 || scheduler !== null) {
      return { ok: false, reason: "stale_snapshot" };
    }
    return { ok: true };
  }
  if (input.kind === "w02_add_test_seats") {
    const host = players.find((row) => row.id === input.actorId);
    const occupied = new Set(players.filter((row) => row.seat >= 0).map((row) => row.seat));
    const limit = Math.min(room.max_players, MAX_AVAILABLE_CLASSIC_PLAYERS);
    const availableSeats = Math.max(0, limit - occupied.size);
    const requestedIds = new Set<string>();
    const requestedSeats = new Set<number>();
    let nextAvailable = 0;
    const hasInvalidPlan = input.requestedSeats.length > 6
      || input.requestedSeats.some((requested) => {
        while (nextAvailable < limit && occupied.has(nextAvailable)) nextAvailable += 1;
        const expectedSeat = nextAvailable;
        nextAvailable += 1;
        const invalid = requested.seat !== expectedSeat || requested.seat < 0 || requested.seat >= limit
          || requested.name !== `Test Player ${requested.seat + 1}`
          || !/^[0-9a-f-]{36}$/i.test(requested.id) || requestedIds.has(requested.id)
          || requestedSeats.has(requested.seat) || players.some((player) => player.id === requested.id);
        requestedIds.add(requested.id);
        requestedSeats.add(requested.seat);
        return invalid;
      });
    if (room.status !== "lobby" || room.pending_json !== null || room.turn_seat !== null
      || !host || host.id !== room.host_player_id || host.token_hash !== input.tokenHash
      || host.seat < 0 || host.controller_type !== "human" || host.is_test_player !== 0
      || players.some((player) => player.controller_type === "bot") || work.length !== 0 || scheduler !== null
      || occupied.size > limit || input.requestedSeats.length > availableSeats || hasInvalidPlan
      || !Number.isSafeInteger(input.connectedAt) || input.connectedAt < 0
      || !/^[0-9a-f]{64}$/.test(input.tokenHash)) return { ok: false, reason: "stale_snapshot" };
    return input.requestedSeats.length === 0 ? { ok: true, noEffectReason: "identical" } : { ok: true };
  }
  if (input.kind === "w02_add_bot") {
    const mode = genuineBotLobbyMode(snapshot, input.actorId, input.hostTokenHash);
    const seated = players.filter((player) => player.seat >= 0);
    const occupied = new Set(seated.map((player) => player.seat));
    const botCount = seated.filter((player) => player.controller_type === "bot" && player.is_test_player === 0).length;
    const seatLimit = mode === "all_bot" ? MAX_TEST_BOT_SEATS_PER_ROOM : Math.min(room.max_players, MAX_AVAILABLE_CLASSIC_PLAYERS);
    const botLimit = mode === "all_bot" ? MAX_TEST_BOT_SEATS_PER_ROOM : MAX_BOT_SEATS_PER_ROOM;
    let firstAvailable = 0;
    while (firstAvailable < seatLimit && occupied.has(firstAvailable)) firstAvailable += 1;
    if (room.status !== "lobby" || room.pending_json !== null || room.turn_seat !== null || !mode
      || room.write_protocol !== 1 || players.length >= room.max_players
      || seated.some((player) => player.is_test_player === 1)
      || work.length !== 0 || scheduler !== null || snapshot.submissions.length !== 0
      || botCount >= botLimit || input.seat !== firstAvailable || input.seat < 0 || input.seat >= seatLimit
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input.requestId)
      || !/^[0-9a-f-]{36}$/i.test(input.botId) || players.some((player) => player.id === input.botId)
      || !input.hostTokenHash || !/^[0-9a-f]{64}$/.test(input.hostTokenHash)
      || input.botName !== `BOT ${input.seat + 1}` || input.botTokenHash !== `bot:no-login:${input.botId}`
      || players.some((player) => player.controller_request_id === input.requestId)
      || !Number.isSafeInteger(input.connectedAt) || input.connectedAt < 0) return { ok: false, reason: "stale_snapshot" };
    return { ok: true };
  }
  if (input.kind === "w02_remove_bot") {
    const mode = genuineBotLobbyMode(snapshot, input.actorId, input.tokenHash);
    const target = players.find((player) => player.id === input.botId);
    if (room.status !== "lobby" || room.pending_json !== null || room.turn_seat !== null || !mode
      || room.write_protocol !== 1 || !target || target.room_id !== room.id || target.seat < 0
      || target.controller_type !== "bot" || target.is_test_player !== 0
      || target.token_hash !== `bot:no-login:${target.id}` || target.id === input.actorId
      || work.length !== 0 || scheduler !== null || snapshot.submissions.length !== 0
      || typeof input.botId !== "string" || input.botId.length > 80) return { ok: false, reason: "stale_snapshot" };
    return { ok: true };
  }
  if (input.kind === "w02_enable_test_room") {
    if (room.status !== "lobby" || room.test_room !== 0 || room.pending_json !== null || room.turn_seat !== null
      || !hostControlledTestRoster(snapshot, input.actorId, input.tokenHash)
      || work.length !== 0 || scheduler !== null) return { ok: false, reason: "stale_snapshot" };
    return { ok: true };
  }
  if (input.kind === "w02_configure_test_hands") {
    const seats = new Set(players.filter((player) => player.seat >= 0).map((player) => player.seat));
    const validated = validateTestHandPreset(input.preset, seats);
    if (!testPresetRosterAllowed(snapshot, input.actorId, input.tokenHash)
      || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0
      || input.expectedRevision !== room.test_hand_config_revision
      || room.test_hand_config_revision >= Number.MAX_SAFE_INTEGER
      || !validated.preset || validated.error) return { ok: false, reason: "stale_snapshot" };
    return { ok: true };
  }
  if (!submissionAllowed(snapshot, input)) return { ok: false, reason: "stale_snapshot" };
  const kind = input.kind === "w07_shared_submission" ? "shared" : "negation";
  const sameKey = snapshot.submissions.filter((row) => row.table_kind === kind
    && row.window_id === input.windowId && row.player_id === input.actorId);
  if (kind === "negation" && sameKey.some((row) => row.room_id !== room.id)) {
    return { ok: false, reason: "snapshot_invalid" };
  }
  const prior = sameKey.find((row) => row.room_id === room.id);
  if (!prior) {
    const pending = parsePending(room.pending_json);
    return pending && Number.isSafeInteger(pending.deadline) && input.now >= (pending.deadline as number)
      ? { ok: true, noEffectReason: "closed" }
      : { ok: true };
  }
  const parsedPrior = parsePrivateWindowSubmission(prior.submission_json);
  const choice = privateChoice(input.choice);
  if (!parsedPrior || !choice) return { ok: false, reason: "snapshot_invalid" };
  return { ok: true, noEffectReason: exactPrivateChoice(parsedPrior, choice) ? "identical" : "conflict" };
}

function canonicalJson(value: unknown, ancestors = new Set<object>()): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Canonical intent cannot contain a non-finite number.");
    return JSON.stringify(value);
  }
  if (typeof value !== "object") throw new TypeError("Canonical intent must contain only JSON values.");
  if (ancestors.has(value)) throw new TypeError("Canonical intent cannot contain a cycle.");
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getOwnPropertySymbols(value).length) throw new TypeError("Canonical intent array has symbol fields.");
      const entries: string[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) throw new TypeError("Canonical intent cannot contain sparse arrays.");
        entries.push(canonicalJson(value[index], ancestors));
      }
      if (Object.keys(value).some((key) => !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)) {
        throw new TypeError("Canonical intent array has non-index fields.");
      }
      return `[${entries.join(",")}]`;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Canonical intent objects must be plain records.");
    if (Object.getOwnPropertySymbols(value).length) throw new TypeError("Canonical intent object has symbol fields.");
    const record = value as Record<string, unknown>;
    const fields = Object.keys(record).sort().map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(record, key);
      if (!descriptor || !("value" in descriptor)) throw new TypeError("Canonical intent cannot contain accessor fields.");
      return `${JSON.stringify(key)}:${canonicalJson(descriptor.value, ancestors)}`;
    });
    return `{${fields.join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}

function digestSnapshot(snapshot: CanonicalSnapshot, permit: CanonicalPermit): unknown {
  const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
  if (!control || (control.reserved_high !== permit.sequence - 1 && control.reserved_high !== permit.sequence)) {
    throw new TypeError("Canonical permit sequence does not match the current control fence.");
  }
  const controlFence = omitFields(control, ["reserved_high"]);
  return {
    control: { ...controlFence, reserved_high_before_attempt: permit.sequence - 1 },
    room: omitFields(snapshot.room, ["code"]),
    players: snapshot.players.map((player) => omitFields(player, ["token_hash"])),
    submissions: [...snapshot.submissions].sort((left, right) => left.table_kind.localeCompare(right.table_kind)
      || left.room_id.localeCompare(right.room_id) || left.window_id.localeCompare(right.window_id)
      || left.player_id.localeCompare(right.player_id)),
    work: snapshot.work.map((row) => omitFields(row, ["lease_token"])),
    scheduler: snapshot.scheduler ? omitFields(snapshot.scheduler, ["lease_token"]) : null,
    scratchCount: snapshot.scratchCount,
  };
}

function normalizedInput(input: CanonicalOperationInput): unknown {
  if (input.kind === "w03_start_heroes") return {
    actorId: input.actorId, tokenHash: input.tokenHash, claim: input.claim,
    assignments: input.assignments.map(({ playerId, role, heroOptionIds }) => ({
      playerId, role, heroOptionIds: [...heroOptionIds],
    })), activeRoomCutoff: input.activeRoomCutoff,
  };
  if (input.kind === "w03_choose_hero") return {
    actorId: input.actorId, tokenHash: input.tokenHash, heroId: input.heroId,
    expectedRevision: input.expectedRevision, runtimeFence: input.runtimeFence,
  };
  if (input.kind === "w03_initial_deal") return {
    actorId: input.actorId, tokenHash: input.tokenHash, claim: input.claim,
    expectedTurnEpoch: input.expectedTurnEpoch, expectedPhase: input.expectedPhase,
    expectedPendingJson: input.expectedPendingJson, expectedDeckJson: input.expectedDeckJson,
    expectedDiscardJson: input.expectedDiscardJson, expectedLogJson: input.expectedLogJson,
    expectedSkillStateJson: input.expectedSkillStateJson,
    expectedCausalEnvelopeJson: input.expectedCausalEnvelopeJson,
    expectedTestHandPresetJson: input.expectedTestHandPresetJson,
    expectedTestHandConfigRevision: input.expectedTestHandConfigRevision,
    expectedTurnSeat: input.expectedTurnSeat,
    expectedTurnStartPublicSequence: input.expectedTurnStartPublicSequence,
    turnSeat: input.turnSeat, phase: input.phase, pendingJson: input.pendingJson,
    deck: [...input.deck], log: [...input.log], skillStateJson: input.skillStateJson,
    turnStartPublicSequence: input.turnStartPublicSequence,
    players: input.players.map((player) => ({ ...player, hand: [...player.hand] })),
    runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null,
  };
  if (input.kind === "w04_transition") return {
    transition: input.transition, actorId: input.actorId, resumePhase: input.resumePhase,
    additionalCards: input.additionalCards, drawModifier: input.drawModifier,
    expectedTurnSeat: input.expectedTurnSeat, expectedTurnEpoch: input.expectedTurnEpoch,
    expectedPhase: input.expectedPhase, expectedPendingJson: input.expectedPendingJson,
    expectedDeckJson: input.expectedDeckJson, expectedDiscardJson: input.expectedDiscardJson,
    expectedLogJson: input.expectedLogJson, expectedSkillStateJson: input.expectedSkillStateJson,
    expectedCausalEnvelopeJson: input.expectedCausalEnvelopeJson, turnSeat: input.turnSeat,
    turnEpochIncrement: input.turnEpochIncrement, turnStartPublicSequence: input.turnStartPublicSequence,
    phase: input.phase, pendingJson: input.pendingJson, deck: [...input.deck], discard: [...input.discard],
    log: [...input.log], skillStateJson: input.skillStateJson,
    playerChanges: input.playerChanges.map((change) => ({ ...change })),
    drawnCards: [...input.drawnCards], transfers: input.transfers.map((transfer) => ({ ...transfer })),
    runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null,
  };
  if (input.kind === "w05_play") return {
    mode: input.mode, actorId: input.actorId, tokenHash: input.tokenHash, actionRevision: input.actionRevision,
    expectedTurnSeat: input.expectedTurnSeat, expectedTurnEpoch: input.expectedTurnEpoch,
    expectedPhase: input.expectedPhase, expectedPendingJson: input.expectedPendingJson,
    cardId: input.cardId, targetId: input.targetId, attackProviderId: input.attackProviderId, observedAtMs: input.observedAtMs,
    phase: input.phase, pendingJson: input.pendingJson, discardJson: input.discardJson,
    logJson: input.logJson, skillStateJson: input.skillStateJson, causalEnvelopeJson: input.causalEnvelopeJson,
    handJson: input.handJson, equipmentJson: input.equipmentJson, hp: input.hp,
    runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null,
  };
  if (input.kind === "w01_join") return {
    playerId: input.playerId, playerName: input.playerName, tokenHash: input.tokenHash, seat: input.seat, connectedAt: input.connectedAt,
  };
  if (input.kind === "w02_add_bot") return {
    actorId: input.actorId, hostTokenHash: input.hostTokenHash, requestId: input.requestId,
    botId: input.botId, botName: input.botName, botTokenHash: input.botTokenHash,
    seat: input.seat, connectedAt: input.connectedAt,
  };
  if (input.kind === "w02_remove_bot") return { actorId: input.actorId, tokenHash: input.tokenHash, botId: input.botId };
  if (input.kind === "w19_ready") return { ready: input.ready };
  if (input.kind === "w02_enable_all_bot") return { testHandPreset: "random" };
  if (input.kind === "w02_add_test_seats") return {
    actorId: input.actorId, tokenHash: input.tokenHash,
    requestedSeats: input.requestedSeats.map(({ id, name, seat }) => ({ id, name, seat })), connectedAt: input.connectedAt,
  };
  if (input.kind === "w02_enable_test_room") return { actorId: input.actorId, tokenHash: input.tokenHash };
  if (input.kind === "w02_configure_test_hands") return {
    actorId: input.actorId, tokenHash: input.tokenHash, expectedRevision: input.expectedRevision, preset: input.preset,
  };
  if (input.kind === "w07_shared_submission" || input.kind === "w07_negation_submission") return {
    windowId: input.windowId,
    choice: privateChoice(input.choice),
    authorizedAt: input.authorizedAt,
    now: input.now,
  };
  return null;
}

function lengthPrefixed(fields: readonly string[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks = fields.map((field) => {
    const bytes = encoder.encode(field);
    const prefix = encoder.encode(`${bytes.length}:`);
    const chunk = new Uint8Array(prefix.length + bytes.length);
    chunk.set(prefix);
    chunk.set(bytes, prefix.length);
    return chunk;
  });
  const output = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return output;
}

function omitFields<T extends object, K extends keyof T>(value: T, fields: readonly K[]): Omit<T, K> {
  const result = { ...value };
  for (const field of fields) delete (result as Partial<T>)[field];
  return result as Omit<T, K>;
}

export async function canonicalIntentDigest(snapshot: CanonicalSnapshot, permit: CanonicalPermit,
  input: CanonicalOperationInput): Promise<string> {
  const fields = [
    "wtk-f1-intent-v1",
    OPERATION_KIND[input.kind],
    snapshot.room.id,
    String(permit.sequence),
    permit.mutationId,
    canonicalJson(normalizedInput(input)),
    canonicalJson(input.kind === "w01_join"
      ? { kind: "join", playerId: input.playerId }
      : { kind: "member", playerId: input.actorId }),
    canonicalJson(digestSnapshot(snapshot, permit)),
  ];
  const bytes = lengthPrefixed(fields);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

/** The plan can only be made after exact primary-snapshot auth and fixed operation compilation. */
export async function compileCanonicalPlan(snapshot: CanonicalSnapshot, permit: CanonicalPermit,
  input: CanonicalOperationInput): Promise<CompilePlanResult> {
  if (!(input.kind in OPERATION_KIND)) return { kind: "blocked", reason: "unsupported_operation" };
  if (!validPermit(permit, snapshot, input)) return { kind: "blocked", reason: "receipt_mismatch" };
  const admissibility = await operationAllowed(snapshot, permit, input);
  if (!admissibility.ok) return { kind: "blocked", reason: admissibility.reason };
  const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
  const effect = !admissibility.noEffectReason;
  if (effect && (!control || control.scheduling_revision >= CANONICAL_MAX_COUNTER
    || control.projection_revision >= CANONICAL_MAX_COUNTER)) {
    return { kind: "blocked", reason: "stale_snapshot" };
  }
  const digest = await canonicalIntentDigest(snapshot, permit, input);
  if (digest !== permit.intentDigest) return { kind: "blocked", reason: "receipt_mismatch" };
  const normalizedInput = input.kind === "w03_start_heroes"
    ? { ...input, assignments: input.assignments.map((assignment) => ({
      ...assignment, heroOptionIds: [...assignment.heroOptionIds],
    })) }
    : input.kind === "w03_choose_hero"
      ? { ...input, runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null }
    : input.kind === "w03_initial_deal"
      ? { ...input, deck: [...input.deck], log: [...input.log],
        players: input.players.map((player) => ({ ...player, hand: [...player.hand] })),
        runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null }
    : input.kind === "w04_transition"
      ? { ...input, deck: [...input.deck], discard: [...input.discard], log: [...input.log],
        playerChanges: input.playerChanges.map((change) => ({ ...change })),
        drawnCards: [...input.drawnCards], transfers: input.transfers.map((transfer) => ({ ...transfer })),
        drawModifier: input.drawModifier ? { ...input.drawModifier } : null,
        runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null }
    : input.kind === "w05_play"
      ? { ...input, runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null }
    : input.kind === "w07_shared_submission" || input.kind === "w07_negation_submission"
    ? { ...input, choice: privateChoice(input.choice)! }
    : input.kind === "w02_add_test_seats"
      ? { ...input, requestedSeats: input.requestedSeats.map((seat) => ({ ...seat })) }
      : input.kind === "w02_configure_test_hands"
        ? { ...input, preset: { id: input.preset.id, handsBySeat: Object.fromEntries(
          Object.entries(input.preset.handsBySeat).map(([seat, cards]) => [seat, [...cards]])) } }
        : { ...input };
  const preset = input.kind === "w02_configure_test_hands" ? input.preset : testHandPresetFor("random");
  const plan = Object.freeze({
    permit: Object.freeze({ ...permit }),
    input: Object.freeze(normalizedInput),
    snapshot,
    presetJson: JSON.stringify(preset),
    ...(admissibility.noEffectReason ? { noEffectReason: admissibility.noEffectReason } : {}),
  });
  compiledPlans.add(plan);
  return { kind: "plan", plan };
}

export function isCompiledCanonicalPlan(value: CanonicalCompiledPlan): boolean {
  return typeof value === "object" && value !== null && compiledPlans.has(value);
}

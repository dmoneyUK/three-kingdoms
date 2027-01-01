import { readCanonicalRecovery } from "./operations/recovery";
import { readCanonicalEquipmentPlay } from "./operations/equipment-settlement";
import { readCanonicalOathWindow, readCanonicalOathHandLoss } from "./operations/oath";
import { resolvePassiveAttackModifiers } from "../../../../game/capabilities/passive";
import { appendSequencedLogRecord } from "../../../../game/public-log-sequence";
import { applySuccessfulNegation } from "../../../../game/decisions/negation";
import { PRIVATE_HAND_REVEAL_DURATION_MS } from "../../../../game/private-hand.js";
import { advanceCausalSemanticCheckpoint } from "../../causal-envelope";
import { SHARED_RESPONSE_SETTLEMENT_LEASE_MS, SHARED_RESPONSE_WINDOW_MS, parsePrivateWindowSubmission } from "../../../../game/shared-response-window";
import { responseDecisionFor, resolveResponseDecision } from "../../../../game/response-decision";
import { cardDefinition, isAttackCard } from "../../../../game/cards";
import { bindCanonicalIdleExpiry } from "./operations/lifecycle";
import { readCanonicalYinYang } from "./operations/yin-yang-swords";
import { DEFLECTION_PROVIDER, readCanonicalDeflectionChoice, readCanonicalDeflectedAttack } from "./operations/deflection";
import { readCanonicalCavalryResponse, readCanonicalCavalryTarget } from "./operations/judgement-extra";
import { getTriggeredEffects } from "../../../../game/capabilities/triggers";
import { canTargetCharacter } from "../../../../game/capabilities/targeting";
import { resolveDamageModifiers } from "../../../../game/capabilities/damage-modifiers";
import { applyDamage, isDying } from "../../../../game/match/dying.js";
import type { Card, EquipmentZone } from "../../../../game/model";
import { evaluatePlayTarget, type PlayTargetEligibilityPlayer } from "../../../../game/capabilities/play-target-eligibility";
import { getAttackCardProvider } from "../../../../game/responses";
import { canDeclareAttack, effectiveDistanceBetween, playPhaseAfterAttack } from "../../../../game/rules";
import { canUseUnlimitedAttacks } from "../../../../game/capabilities/attack-use-limit";
import { attackWasUsed, recordAttackForTurn, type TurnHistoryState } from "../../../../game/turn-history";
import type { NegationContinuation, NegationWindowPending, Pending, ResponsePending, SharedResponseWindowPending } from "../../../../game/pending";
import { nextAliveSeat, playersInTurnOrder } from "../../../../game/rules";
import { parseCausalEnvelope } from "../../../../game/presentation-causality";
import type { ResponseContext } from "../../../../game/responses";
import { sharedResponseForPlayer, sharedResponsePriority } from "../../../../game/shared-response-strategies";
import { MAX_AVAILABLE_CLASSIC_PLAYERS, MAX_BOT_SEATS_PER_ROOM, MAX_TEST_BOT_SEATS_PER_ROOM } from "../../../../game/room-availability";
import { STANDARD_ROLE_SETS } from "../../../../game/role-sets";
import { heroGender, IMPLEMENTED_STANDARD_HEROES } from "../../../../game/heroes";
import { STANDARD_108_DECK } from "../../../../game/standard-deck";
import { testHandPresetCompatibilityError, testHandPresetFor, validateStoredTestHandPreset, validateTestHandPreset } from "../../../../game/test-hand-presets";
import {
  CANONICAL_PROTOCOL_VERSION,
  CANONICAL_MAX_COUNTER,
  CANONICAL_MAX_OUTSTANDING,
  type CanonicalBlockReason,
  type CanonicalOperationInput,
  type CanonicalOperationKind,
  type CanonicalPhaseResumeInput,
  type CanonicalPaidHandLossAuthority,
  type CanonicalPaidHandLossRestoreInput,
  type CanonicalPermit,
  type CanonicalPrivateSubmission,
  type CanonicalSubmissionRow,
  type CanonicalInitialDealPlayer,
  type CanonicalW05InfluencingAttackInput,
  type CanonicalW08WindowClaimInput,
  type CanonicalW09WindowSettleInput,
  type CanonicalW05PlayInput,
  type CanonicalJijiangDamageInput,
  type CanonicalW05StratagemContinueInput,
  type CanonicalW05StratagemRootInput,
  type CanonicalW04TransitionInput,
  type CanonicalSnapshot,
} from "./contracts";

import { paidCheckpointHeldCardIds, readPaidCheckpoint, readPaidHandLossResume, type PaidCheckpoint } from "./paid-checkpoint";
import { judgementRosterIsHumanOrControlledTest, canonicalJudgementRecordAllowed, canonicalJudgementDestinationAllowed, canonicalJudgementResumeAllowed, readCanonicalDelayedJudgementWindow, readCanonicalDelayedPlacementWindow, readCanonicalEightTrigramsResolution } from "./operations/judgement-checkpoint";
import { readCanonicalHarvestWindow } from "./operations/choices";
import { readCanonicalTargetWindow, readCanonicalBorrowedSwordWindow } from "./operations/target-choice";
import { readCanonicalBorrowedSword } from "./operations/borrowed-sword";
import { isCanonicalPaidReactionWait } from "./operations/paid-reactions";
import { readCanonicalDyingWindow } from "./operations/dying";
import { canonicalClaimMaterialIsCurrent, canonicalWindowPhysicalZonesAreUnique, readCanonicalEntourageWindow } from "./operations/window-settle";
export { readPaidCheckpoint, suspendPaidCheckpoint } from "./paid-checkpoint";

const OPERATION_KIND: Record<CanonicalOperationInput["kind"], CanonicalOperationKind> = {
  w14_idle_expiry: "f1.w14.idle_expiry",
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
  w05_borrowed_sword: "f1.w05.play",
  w05_play: "f1.w05.play",
  w11_ordinary_damage: "f1.w11.ordinary_damage",
  w12_dying: "f1.w12.dying",
  w12_continue: "f1.w12.continue",
  w11_jijiang_damage: "f1.w11.damage",
  w11_yin_yang_damage: "f1.w11.damage",
  w11_kirin: "f1.w11.kirin",
  w11_frost: "f1.w11.frost",
  w11_axe: "f1.w11.axe",
  w05_deflection_choice: "f1.w05.play",
  w05_yin_yang_choice: "f1.w05.yin_yang_choice",
  w11_green_dragon: "f1.w11.green_dragon",
  w05_influencing_attack: "f1.w05.play",
  w05_fanjian: "f1.w05.play",
  w05_lust: "f1.w05.play",
  w05_rende: "f1.w05.play",
  w05_betrothment: "f1.w05.play",
  w05_zhiheng: "f1.w05.play",
  w05_self_sacrifice: "f1.w05.play",
  w05_prodigal_healer: "f1.w05.play",
  w08_window_claim: "f1.w08.window_claim",
  w09_window_settle: "f1.w09.window_settle",
  w09_harvest_step: "f1.w09.harvest_step",
  w09_target_hand: "f1.w09.target_hand",
  w09_target_card: "f1.w09.target_card",
  w09_private_choice: "f1.w09.private_choice",
  w05_stratagem_root: "f1.w05.play",
  w05_stratagem_continue: "f1.w05.play",
  w06_recovery: "f1.w06.recovery",
  w13_turn_reaction: "f1.w13.turn_reaction",
  w06_paid_hand_loss_restore: "f1.w06.paid_hand_loss_restore",
  w10_judgement_record: "f1.w10.judgement_record",
  w10_judgement_step: "f1.w10.judgement_step",
  w10_judgement_destination: "f1.w10.judgement_destination",
  w10_judgement_resume: "f1.w10.judgement_resume",
  phase_resume: "f1.phase_resume",
};

function operationKindFor(input: CanonicalOperationInput): CanonicalOperationKind {
  if (input.kind === "w11_kirin" && input.stage === "resume") return "f1.w11.kirin_resume";
  if (input.kind === "w11_axe" && input.stage === "resume") return "f1.w11.axe_resume";
  if (input.kind === "w11_frost" && input.stage === "resume") return "f1.w11.frost_resume";
  if (input.kind === "w04_transition" && ["discard_open", "discard_commit", "handoff_wait", "handoff_due", "handoff_advance"].includes(input.transition))
    return ("f1.w13." + input.transition) as CanonicalPermit["operationKind"];
  return input.kind === "w04_transition" && input.transition === "turn_end"
    ? "f1.w13.turn_end" : OPERATION_KIND[input.kind];
}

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
    && permit.operationKind === operationKindFor(input);
}

function parsePending(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

function paidCheckpointOwnershipIsDisjoint(snapshot: CanonicalSnapshot, checkpoint: PaidCheckpoint): boolean {
  const held = paidCheckpointHeldCardIds(checkpoint);
  if (!held) return false;
  const ids = new Set(held);
  const collect = (zone: readonly Card[] | null) => zone !== null && zone.every((card) => {
    if (!card.id || ids.has(card.id)) return false;
    ids.add(card.id);
    return true;
  });
  if (!collect(cardsFromJson(snapshot.room.deck_json ?? "[]")) || !collect(cardsFromJson(snapshot.room.discard_json ?? "[]"))) return false;
  for (const player of snapshot.players) {
    const equipment = equipmentZoneFor(player);
    if (!equipment || !collect(Object.values(equipment).filter(Boolean)) || !collect(cardsFromJson(player.hand_json ?? "[]"))
      || !collect(cardsFromJson(player.judgement_json ?? "[]"))) return false;
  }
  return true;
}

/** Classify only the paid equipment/Second Wind resume selected by the contract. */
export function bindCanonicalPhaseResume(snapshot: CanonicalSnapshot): CanonicalPhaseResumeInput | null {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.status !== "playing" || !judgementRosterIsHumanOrControlledTest(snapshot)
    || snapshot.scratchCount !== 0 || snapshot.submissions.length !== 0 || snapshot.work.length !== 0
    || snapshot.scheduler !== null || room.turn_seat === null) return null;
  const parsed = readPaidCheckpoint(room);
  if (!parsed || parsed.checkpoint.stage !== "phase_resume") return null;
  const checkpoint = parsed.checkpoint;
  const { task } = checkpoint;
  if ((task.phase !== "play" && task.phase !== "play-struck") || !task.playerId
    || !checkpoint.paidEventId || checkpoint.rootEventId !== checkpoint.paidEventId) return null;
  const actor = players.find((player) => player.id === task.playerId);
  if (!actor || actor.room_id !== room.id || actor.seat !== room.turn_seat || actor.alive !== 1
    || actor.hero !== "lu-xun" || !(actor.controller_type === "human" && actor.is_test_player === 0
      || actor.controller_type === "test" && actor.is_test_player === 1)) return null;
  let events: Record<string, unknown>[];
  try {
    const log: unknown = JSON.parse(room.log_json ?? "[]");
    if (!Array.isArray(log)) return null;
    events = log.flatMap((entry: unknown) => {
      if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
      try { const event: unknown = JSON.parse(entry.slice(6)); return event && typeof event === "object" ? [event as Record<string, unknown>] : []; }
      catch { return []; }
    }).filter((event) => event.id === checkpoint.paidEventId);
  } catch { return null; }
  const event = events[0];
  const equipment = equipmentZoneFor(actor);
  if (events.length !== 1 || !event || event.player !== actor.name || !equipment
    || !paidCheckpointOwnershipIsDisjoint(snapshot, checkpoint)) return null;
  const equipped = event.action === "equip" && Object.values(equipment).filter(Boolean).some((card) =>
    canonicalJson(card) === canonicalJson(event.card ?? null));
  const fact = event.publicFact as { semantics?: unknown; visibility?: unknown; committedOutcome?: { changes?: { kind?: unknown; playerId?: unknown; amount?: unknown }[] } } | undefined;
  const recovered = event.action === "play" && (event.card as Card | undefined)?.kind === "Peach"
    && fact?.semantics === "PROVEN" && fact.visibility === "PUBLIC"
    && fact.committedOutcome?.changes?.some(change => change.kind === "HP_RECOVERED" && change.playerId === actor.id && change.amount === 1)
    && cardsFromJson(room.discard_json)?.some(card => canonicalJson(card) === canonicalJson(event.card));
  if (!equipped && !recovered) return null;
  return { kind: "phase_resume", actorId: actor.id, checkpointId: checkpoint.id,
    paidEventId: checkpoint.paidEventId, expectedPendingJson: parsed.pendingJson,
    expectedSchedulingRevision: protocol.control.scheduling_revision,
    expectedProjectionRevision: protocol.control.projection_revision, turnEpoch: room.turn_epoch,
    turnSeat: room.turn_seat, phase: task.phase };
}

/** Freeze the private successor and the old row identity before a writer allocates a permit. */
export function bindPaidHandLossRestore(snapshot: CanonicalSnapshot, authority: CanonicalPaidHandLossAuthority) {
  const { room, protocol } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.room_uuid !== room.id
    || protocol.control.protocol !== CANONICAL_PROTOCOL_VERSION || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.status !== "playing"
    || !Number.isSafeInteger(authority.expectedSchedulingRevision) || authority.expectedSchedulingRevision < 0
    || protocol.control.scheduling_revision !== authority.expectedSchedulingRevision
    || protocol.control.scheduling_revision >= CANONICAL_MAX_COUNTER
    || protocol.control.projection_revision >= CANONICAL_MAX_COUNTER
    || room.pending_json !== authority.expectedPendingJson) return null;
  if (!judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  const trigger = readPaidHandLossResume(room);
  if (!trigger || trigger.actorId !== authority.actorId || !/^[0-9a-f]{64}$/.test(authority.tokenHash)) return null;
  const actor = snapshot.players.find((player) => player.id === trigger.actorId);
  if (!actor || actor.room_id !== room.id || actor.token_hash !== authority.tokenHash || actor.seat < 0 || actor.alive !== 1
    || !(actor.controller_type === "human" && actor.is_test_player === 0
      || room.test_room === 1 && actor.controller_type === "test" && actor.is_test_player === 1)) return null;
  const hand = cardsFromJson(actor.hand_json);
  const equipment = equipmentZoneFor(actor);
  if (!hand || hand.length || !equipment || !getTriggeredEffects({
    event: "hand_lost", sourceId: actor.id, sourceEquipment: Object.values(equipment).filter(Boolean), sourceHand: hand,
    lostCards: trigger.continuation.lostCards, playerId: actor.id, hero: actor.hero,
  }, trigger.resolvedEffectIds).some((option) => option.effectId === "lu_xun_second_wind")) return null;
  const { canonicalResume } = trigger.continuation;
  if (!paidCheckpointOwnershipIsDisjoint(snapshot, canonicalResume)) return null;
  return {
    actorId: actor.id, expectedPendingJson: authority.expectedPendingJson,
    expectedSchedulingRevision: authority.expectedSchedulingRevision, nextPhase: "resolving" as const,
    nextPendingJson: JSON.stringify(canonicalResume),
  };
}

async function paidHandLossRestoreAllowed(snapshot: CanonicalSnapshot, input: CanonicalPaidHandLossRestoreInput): Promise<boolean> {
  const { room, players } = snapshot;
  if (!bindPaidHandLossRestore(snapshot, input) || input.expectedLogJson !== room.log_json
    || !validLogJson(input.logJson) || input.logJson === room.log_json) return false;
  const pending = parsePending(room.pending_json);
  if (!pending) return false;
  const semanticPending = JSON.stringify(omitFields(pending, ["deadline"]));
  const [pendingHash, skillHash, handHash] = await Promise.all([
    sha256Text(semanticPending), sha256Text(room.skill_state_json ?? ""),
    sha256Text(players.map((player) => `${player.id}:${player.hand_json ?? "[]"}`).join("|")),
  ]);
  if (input.actionRevision !== [room.status, room.phase, room.turn_epoch, input.actorId, pendingHash, skillHash, handHash].join("|")) return false;
  const unchangedSupply = input.deckJson === room.deck_json && input.discardJson === room.discard_json;
  if (input.choice === "decline") return input.handJson === null && unchangedSupply;
  if (input.choice !== "apply") return false;
  const deck = cardsFromJson(room.deck_json ?? "[]");
  const discard = cardsFromJson(room.discard_json ?? "[]");
  if (!deck || !discard) return false;
  if (!deck.length && !discard.length) return input.handJson === null && unchangedSupply;
  const hand = cardsFromJson(input.handJson);
  const nextDeck = cardsFromJson(input.deckJson);
  if (!hand || hand.length !== 1 || !nextDeck) return false;
  if (deck.length) return sameOrderedCards(hand, deck.slice(0, 1)) && sameOrderedCards(nextDeck, deck.slice(1))
    && input.discardJson === room.discard_json;
  return input.discardJson === "[]" && sameCardMultiset(discard, [...hand, ...nextDeck]);
}

function validLogJson(json: string): boolean {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) && value.length > 0 && value.every((line) => typeof line === "string");
  } catch { return false; }
}

async function sha256Text(value: string): Promise<string> {
  const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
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

export function sameOrderedCards(left: readonly Card[], right: readonly Card[]): boolean {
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

/** The selected Jijiang Attack is already paid by W09. Only its original
 * target's single physical Dodge may finish this direct, non-nested response. */
type JijiangResponseFence = Pick<CanonicalW05PlayInput, "actorId" | "tokenHash" | "actionRevision"
  | "expectedTurnSeat" | "expectedTurnEpoch" | "expectedPendingJson" | "observedAtMs">;

function jijiangResponseOwner(snapshot: CanonicalSnapshot, input: JijiangResponseFence, yinYang = false) {
  const { room, players, work, scheduler } = snapshot;
  const actor = players.find(player => player.id === input.actorId);
  if (!actor || room.status !== "playing" || room.write_protocol !== 1 || room.phase !== "response"
    || !room.pending_json || input.expectedPendingJson !== room.pending_json
    || room.turn_seat !== input.expectedTurnSeat || room.turn_epoch !== input.expectedTurnEpoch
    || !Number.isSafeInteger(input.expectedTurnEpoch) || input.expectedTurnEpoch < 0
    || actor.alive !== 1 || actor.token_hash !== input.tokenHash || !/^[0-9a-f]{64}$/.test(input.tokenHash)
    || !["human", "test"].includes(actor.controller_type)
    || actor.is_test_player !== (actor.controller_type === "test" ? 1 : 0)
    || actor.controller_type === "test" && room.test_room !== 1
    || !Number.isSafeInteger(input.observedAtMs) || input.observedAtMs < 0
    || typeof input.actionRevision !== "string" || !input.actionRevision.length || input.actionRevision.length > 512
    || work.some(row => row.status === "claimed") || scheduler && scheduler.lease_until > input.observedAtMs
    || snapshot.submissions.length || snapshot.scratchCount) return null;
  const pending = parsePending(room.pending_json);
  const continuation = pending?.continuation as Record<string, unknown> | undefined;
  const requirement = pending?.requirement as Record<string, unknown> | undefined;
  const source = players.find(player => player.id === continuation?.sourceId);
  const causal = pending?.causal as Record<string, unknown> | undefined;
  const continuationCausal = continuation?.causal as Record<string, unknown> | undefined;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(item => item.frameId === envelope.activeFrameId);
  if (!source || source.id === actor.id || source.seat !== room.turn_seat || source.alive !== 1
    || (yinYang ? !Object.values(equipmentZoneFor(source) ?? {}).some(card => card?.kind === "YinYangSwords")
      || !heroGender(source.hero) || !heroGender(actor.hero) || heroGender(source.hero) === heroGender(actor.hero)
      : source.hero !== "liu-bei" || source.role !== "Lord") || pending?.kind !== "response" || pending.actorId !== actor.id
    || !["human", "test"].includes(source.controller_type)
    || source.is_test_player !== (source.controller_type === "test" ? 1 : 0)
    || source.controller_type === "test" && room.test_room !== 1
    || pending.delegation !== undefined || requirement?.kind !== "dodge" || requirement.sourceId !== source.id
    || requirement.targetId !== actor.id || (requirement.count ?? 1) !== 1 || continuation?.kind !== "attack"
    || continuation.origin !== (yinYang ? "card" : "triggered") || continuation.sourceId !== source.id || continuation.targetId !== actor.id
    || continuation.resumePlayerId !== source.id || continuation.requiredDodgeCount !== 1
    || typeof continuation.rootEventId !== "string" || !continuation.rootEventId
    || typeof continuation.sequenceStartCardId !== "string" || continuation.physicalCardId !== continuation.sequenceStartCardId
    || !Array.isArray(continuation.damageCards) || continuation.damageCards.length !== 1
    || continuation.damageCards[0]?.id !== continuation.sequenceStartCardId || continuation.damageCards[0]?.kind !== "Attack"
    || !envelope || !frame || envelope.frames.length !== 1 || frame.stage !== "ATTACK_RESPONSE"
    || frame.origin.originEffect !== (yinYang ? "card" : "triggered") || frame.origin.originSourceId !== source.id
    || canonicalJson(frame.origin.originalTargetIds) !== canonicalJson([actor.id])
    || frame.current.currentSourceId !== source.id || frame.current.resolvingPlayerId !== actor.id
    || canonicalJson(frame.current.currentTargetIds) !== canonicalJson([actor.id])
    || causal?.interactionId !== envelope.interactionId || causal?.frameId !== frame.frameId
    || continuationCausal?.interactionId !== envelope.interactionId || continuationCausal?.frameId !== frame.frameId) return null;
  const rootCard = continuation.damageCards[0] as Card;
  const discard = cardsFromJson(room.discard_json);
  if (!discard || discard.filter(card => card.id === rootCard.id && canonicalJson(card) === canonicalJson(rootCard)).length !== 1) return null;
  if (yinYang) {
    let entries: unknown;
    try { entries = JSON.parse(room.log_json ?? "[]"); } catch { return null; }
    if (!Array.isArray(entries)) return null;
    const records = entries.flatMap((entry: unknown): Record<string, unknown>[] => {
      if (typeof entry !== "string" || !["@card:", "@event:"].some(prefix => entry.startsWith(prefix))) return [];
      try { return [JSON.parse(entry.slice(entry.indexOf(":") + 1)) as Record<string, unknown>]; } catch { return []; }
    });
    const roots = records.filter(event => event.id === continuation.rootEventId);
    const root = roots[0];
    if (roots.length !== 1 || root.action !== "play" || root.player !== source.name || root.target !== actor.name
      || canonicalJson(root.card ?? null) !== canonicalJson(rootCard)) return null;
    const choices = records.filter(event => {
      const effects = event.publicCardEffects;
      const fact = event.publicFact as Record<string, unknown> | undefined;
      const effect = fact?.effect as Record<string, unknown> | undefined;
      return Array.isArray(effects) && effects.some((item: Record<string, unknown>) =>
        item.effectId === "yin_yang_swords_attack_targeted" && item.rootEventId === continuation.rootEventId
        && item.activationOwnerId === source.id && item.targetId === actor.id && item.outcome === "TARGET_DISCARDED")
        || fact?.semantics === "PROVEN" && fact.rootEventId === continuation.rootEventId
          && fact.interactionId === envelope.interactionId && fact.frameId === frame.frameId
          && fact.actorId === actor.id && effect?.effectId === "yin_yang_swords_attack_targeted"
          && effect.kind === "attacker_draw";
    });
    if (choices.length !== 1) return null;
  }
  return { actor, source, continuation, envelope, frame, rootCard };
}

function w05JijiangDodgeAllowed(snapshot: CanonicalSnapshot, input: CanonicalW05PlayInput): boolean {
  const owner = jijiangResponseOwner(snapshot, input, input.mode === "yin_yang_dodge");
  if (!owner || input.expectedPhase !== "response" || input.runtimeFence !== null
    || input.targetId !== null || input.attackProviderId !== null) return false;
  const { actor, source, continuation, envelope, frame, rootCard } = owner;
  const { room } = snapshot;
  const hand = cardsFromJson(actor.hand_json), discard = cardsFromJson(room.discard_json);
  const nextHand = cardsFromJson(input.handJson), nextDiscard = cardsFromJson(input.discardJson);
  const equipment = equipmentZoneFor(actor), nextEquipment = equipmentZoneFor({ ...actor, equipment_json: input.equipmentJson });
  if (!hand || !discard || !nextHand || !nextDiscard || !equipment || !nextEquipment
    || !sameOrderedCards([hand.find(card => card.id === input.cardId)!].filter(Boolean),
      hand.filter(card => card.id === input.cardId))) return false;
  const matches = hand.filter(card => card.id === input.cardId);
  if (matches.length !== 1 || matches[0].kind !== "Dodge" || input.hp !== actor.hp
    || canonicalJson(equipment) !== canonicalJson(nextEquipment)
    || !sameOrderedCards(nextHand, hand.filter(card => card.id !== input.cardId))
    || !sameOrderedCards(nextDiscard, [...discard, matches[0]])
    || !discard.some(card => canonicalJson(card) === canonicalJson(rootCard))
    || input.phase !== continuation.resumePhase || !["play", "play-struck"].includes(input.phase)
    || input.pendingJson !== null || input.causalEnvelopeJson !== null || input.skillStateJson !== room.skill_state_json) return false;
  let oldLog: unknown, nextLog: unknown;
  try { oldLog = room.log_json === null ? [] : JSON.parse(room.log_json); nextLog = JSON.parse(input.logJson); }
  catch { return false; }
  if (!Array.isArray(oldLog) || !Array.isArray(nextLog) || nextLog.length !== Math.min(oldLog.length + 2, 200)
    || canonicalJson(nextLog.slice(0, -2)) !== canonicalJson(oldLog.slice(-198))) return false;
  const records = (entries: unknown[]) => entries.flatMap(entry => {
    if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
    try { return [JSON.parse(entry.slice(6)) as Record<string, unknown>]; } catch { return []; }
  });
  const roots = records(oldLog).filter(event => event.id === continuation.rootEventId);
  const root = roots[0];
  const contribution = root?.sharedResponseContribution as Record<string, unknown> | undefined;
  const fact = root?.publicFact as Record<string, unknown> | undefined;
  const dodge = records(nextLog.slice(-2));
  const responseProof = dodge[0]?.attackDodgeResponse as Record<string, unknown> | undefined;
  return roots.length === 1 && root.action === "play" && root.presentation !== false
    && canonicalJson(root.card ?? null) === canonicalJson(rootCard)
    && (input.mode === "yin_yang_dodge" || contribution?.mode === "INFLUENCING_ATTACK" && contribution.requesterId === source.id
      && contribution.targetId === actor.id && contribution.eventId === continuation.rootEventId
      && fact?.semantics === "PROVEN" && fact.interactionId === envelope.interactionId && fact.frameId === frame.frameId)
    && dodge.length === 1 && dodge[0].action === "play" && dodge[0].player === actor.name
    && canonicalJson(dodge[0].card ?? null) === canonicalJson(matches[0])
    && responseProof?.semantics === "PROVEN" && responseProof.rootEventId === continuation.rootEventId
    && responseProof.rootResolutionId === root.resolutionId && responseProof.responseActorId === actor.id
    && responseProof.interactionId === envelope.interactionId && responseProof.rootFrameId === frame.frameId;
}

/** Only the ordinary, non-triggering, non-dying hit of an already paid Jijiang root. */
function jijiangDamageAllowed(snapshot: CanonicalSnapshot, input: CanonicalJijiangDamageInput): boolean {
  const owner = jijiangResponseOwner(snapshot, input, input.kind === "w11_yin_yang_damage");
  if (!owner) return false;
  const { actor, source, continuation, envelope, frame, rootCard } = owner;
  const { room } = snapshot;
  const actorEquipment = equipmentZoneFor(actor), sourceEquipment = equipmentZoneFor(source);
  const actorHand = cardsFromJson(actor.hand_json), sourceHand = cardsFromJson(source.hand_json);
  const discard = cardsFromJson(room.discard_json);
  const yinYang = input.kind === "w11_yin_yang_damage";
  if (!actorEquipment || !sourceEquipment || !actorHand || !sourceHand || !discard
    || !yinYang && (Object.values(actorEquipment).some(Boolean) || Object.values(sourceEquipment).some(Boolean))
    || actor.hp === null || actor.hp <= 1 || !["play", "play-struck"].includes(input.phase)
    || input.phase !== continuation.resumePhase || continuation.resumePlayerId !== source.id) return false;
  const sourceEquipmentCards = Object.values(sourceEquipment).filter((v): v is Card => Boolean(v));
  const actorEquipmentCards = Object.values(actorEquipment).filter((v): v is Card => Boolean(v));
  let skillState: TurnHistoryState;
  try {
    const value: unknown = room.skill_state_json === null ? {} : JSON.parse(room.skill_state_json);
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    skillState = value as TurnHistoryState;
  } catch { return false; }
  const amount = resolveDamageModifiers({ sourceId: source.id, sourceHero: source.hero, cause: "attack", baseAmount: 1, turnState: skillState });
  const hp = applyDamage(actor.hp, amount);
  if (amount !== 1 || isDying(hp) || input.hp !== hp
    || getTriggeredEffects({ event: "damage_about_to_apply", sourceId: source.id,
      sourceEquipment: sourceEquipmentCards, sourceHand, targetId: actor.id, targetHand: actorHand, targetEquipment: actorEquipmentCards }).length
    || getTriggeredEffects({ event: "damage_suffered", sourceId: source.id, sourceHero: source.hero,
      sourceHp: source.hp ?? 0, sourceMaxHp: source.max_hp ?? source.hp ?? 0, sourceEquipment: sourceEquipmentCards,
      sourceHand, sourceJudgement: cardsFromJson(source.judgement_json) ?? [], targetId: actor.id,
      targetHp: hp, targetHand: actorHand, targetEquipment: actorEquipmentCards, targetHero: actor.hero,
      damageAmount: amount, damageCards: [rootCard], recoverableDamageCardIds: [rootCard.id],
      damageCause: "attack", ...(skillState.turnPlayerId ? { turnPlayerId: skillState.turnPlayerId } : {}),
      playPhase: true, skillState, ...(continuation.physicalSuit ? { physicalSuit: continuation.physicalSuit as Card["suit"] } : {}) }).length) return false;
  let oldLog: unknown, nextLog: unknown;
  try { oldLog = room.log_json === null ? [] : JSON.parse(room.log_json); nextLog = JSON.parse(input.logJson); }
  catch { return false; }
  if (!Array.isArray(oldLog) || !Array.isArray(nextLog) || nextLog.length !== Math.min(oldLog.length + 1, 200)
    || canonicalJson(nextLog.slice(0, -1)) !== canonicalJson(oldLog.slice(-199))) return false;
  const roots = oldLog.flatMap((entry: unknown): Record<string, unknown>[] => {
    if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
    try {
      const event = JSON.parse(entry.slice(6)) as Record<string, unknown>;
      return event.id === continuation.rootEventId ? [event] : [];
    } catch { return []; }
  });
  const paidRoot = roots[0];
  const contribution = paidRoot?.sharedResponseContribution as Record<string, unknown> | undefined;
  const rootFact = paidRoot?.publicFact as Record<string, unknown> | undefined;
  if (roots.length !== 1 || paidRoot.action !== "play" || paidRoot.presentation === false
    || canonicalJson(paidRoot.card ?? null) !== canonicalJson(rootCard)
    || (yinYang ? paidRoot.player !== source.name || paidRoot.target !== actor.name
      : contribution?.mode !== "INFLUENCING_ATTACK" || contribution.requesterId !== source.id
        || contribution.targetId !== actor.id || contribution.eventId !== continuation.rootEventId
        || rootFact?.semantics !== "PROVEN" || rootFact.interactionId !== envelope.interactionId
        || rootFact.frameId !== frame.frameId)) return false;
  const last = nextLog.at(-1);
  if (typeof last !== "string" || !last.startsWith("@event:")) return false;
  let event: Record<string, unknown>;
  try { event = JSON.parse(last.slice(7)); } catch { return false; }
  const fact = event.publicFact as Record<string, unknown> | undefined;
  const outcome = fact?.committedOutcome as Record<string, unknown> | undefined;
  const root = outcome?.source as Record<string, unknown> | undefined;
  const changes = outcome?.changes;
  const effect = fact?.effect as Record<string, unknown> | undefined;
  return typeof event.id === "string" && event.message === `${actor.name} takes ${amount} damage.`
    && fact?.semantics === "PROVEN" && fact.visibility === "PUBLIC" && fact.category === "DAMAGE_APPLIED"
    && fact.rootEventId === continuation.rootEventId && fact.actorId === source.id
    && fact.interactionId === envelope.interactionId && fact.frameId === frame.frameId
    && canonicalJson(fact.affectedPlayerIds ?? null) === canonicalJson([actor.id])
    && fact.amount === amount && effect?.kind === "damage_applied" && root?.kind === "damage"
    && root.label === "Attack" && root.cardKind === "Attack"
    && canonicalJson(changes ?? null) === canonicalJson([{ kind: "DAMAGE_APPLIED", playerId: actor.id, amount }]);
}

function w05BorrowedDodgeAllowed(snapshot: CanonicalSnapshot, input: CanonicalW05PlayInput): boolean {
  const read = readCanonicalBorrowedSword(snapshot, "attack");
  const { room } = snapshot;
  if (!read || !read.attack || read.target?.id !== input.actorId || read.target.token_hash !== input.tokenHash
    || !/^[0-9a-f]{64}$/.test(input.tokenHash) || input.expectedPhase !== "response"
    || input.expectedPendingJson !== room.pending_json || input.expectedTurnSeat !== room.turn_seat
    || input.expectedTurnEpoch !== room.turn_epoch || !Number.isSafeInteger(input.observedAtMs) || input.observedAtMs < 0
    || typeof input.actionRevision !== "string" || !input.actionRevision.length || input.actionRevision.length > 512
    || input.runtimeFence !== null || input.targetId !== null || input.attackProviderId !== null
    || input.hp !== read.target.hp || input.phase !== read.attack.resumePhase || !["play", "play-struck"].includes(input.phase)
    || input.pendingJson !== null || input.causalEnvelopeJson !== null || input.skillStateJson !== room.skill_state_json) return false;
  const hand = cardsFromJson(read.target.hand_json), discard = cardsFromJson(room.discard_json);
  const nextHand = cardsFromJson(input.handJson), nextDiscard = cardsFromJson(input.discardJson);
  const equipment = equipmentZoneFor(read.target), nextEquipment = equipmentZoneFor({ ...read.target, equipment_json: input.equipmentJson });
  if (!hand || !discard || !nextHand || !nextDiscard || !equipment || !nextEquipment) return false;
  const matches = hand.filter(c => c.id === input.cardId), rootCard = read.attack.damageCards?.[0];
  if (matches.length !== 1 || matches[0].kind !== "Dodge" || !rootCard
    || canonicalJson(equipment) !== canonicalJson(nextEquipment)
    || !sameOrderedCards(nextHand, hand.filter(c => c.id !== input.cardId))
    || !sameOrderedCards(nextDiscard, [...discard, matches[0]])) return false;
  let oldLog: unknown, nextLog: unknown;
  try { oldLog = JSON.parse(room.log_json ?? "[]"); nextLog = JSON.parse(input.logJson); } catch { return false; }
  if (!Array.isArray(oldLog) || !Array.isArray(nextLog) || nextLog.length !== Math.min(oldLog.length + 2, 200)
    || canonicalJson(nextLog.slice(0, -2)) !== canonicalJson(oldLog.slice(-198))) return false;
  const records = (entries: unknown[]) => entries.flatMap(entry => {
    if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
    try { return [JSON.parse(entry.slice(6)) as Record<string, unknown>]; } catch { return []; }
  });
  const roots = oldLog.flatMap(entry => {
    if (typeof entry !== "string" || !/^@(card|cards):/.test(entry)) return [];
    try { const e = JSON.parse(entry.slice(entry.indexOf(":") + 1)) as Record<string, unknown>;
      return e.id === read.attack!.rootEventId ? [e] : []; } catch { return []; }
  });
  const dodge = records(nextLog.slice(-2)), proof = dodge[0]?.attackDodgeResponse as Record<string, unknown> | undefined;
  return roots.length === 1 && roots[0].action === "play" && roots[0].player === read.holder.name
    && roots[0].target === read.target.name && roots[0].resolutionId === read.attack.resolutionId
    && dodge.length === 1 && dodge[0].action === "play" && dodge[0].player === read.target.name
    && canonicalJson(dodge[0].card ?? null) === canonicalJson(matches[0])
    && proof?.semantics === "PROVEN" && proof.rootEventId === read.attack.rootEventId
    && proof.rootResolutionId === roots[0].resolutionId && proof.responseActorId === read.target.id
    && proof.rootSourceId === read.holder.id && proof.targetId === read.target.id
    && proof.rootCardKind === "Attack" && proof.responseCardKind === "Dodge"
    && proof.interactionId === read.env.interactionId && proof.rootFrameId === read.frame.frameId;
}

function w05OrdinaryDodgeAllowed(snapshot: CanonicalSnapshot, input: CanonicalW05PlayInput): boolean {
  if (input.mode === "ordinary_dodge" && readCanonicalBorrowedSword(snapshot, "attack")) return w05BorrowedDodgeAllowed(snapshot, input);
  const deflected = input.mode === "ordinary_dodge" ? readCanonicalDeflectedAttack(snapshot) : null;
  const { room, players, work, scheduler } = snapshot;
  const actor = players.find(player => player.id === input.actorId);
  if (!actor || room.status !== "playing" || room.write_protocol !== 1 || room.phase !== "response"
    || input.expectedPhase !== room.phase || !room.pending_json || input.expectedPendingJson !== room.pending_json
    || room.turn_seat !== input.expectedTurnSeat || room.turn_epoch !== input.expectedTurnEpoch
    || !Number.isSafeInteger(input.expectedTurnEpoch) || input.expectedTurnEpoch < 0
    || actor.alive !== 1 || actor.token_hash !== input.tokenHash || !/^[0-9a-f]{64}$/.test(input.tokenHash)
    || !["human", "test"].includes(actor.controller_type)
    || actor.is_test_player !== (actor.controller_type === "test" ? 1 : 0)
    || actor.controller_type === "test" && room.test_room !== 1
    || !Number.isSafeInteger(input.observedAtMs) || input.observedAtMs < 0
    || typeof input.actionRevision !== "string" || !input.actionRevision.length || input.actionRevision.length > 512
    || input.runtimeFence !== null || input.targetId !== null || input.attackProviderId !== null
    || work.some(row => row.status === "claimed") || scheduler && scheduler.lease_until > input.observedAtMs
    || snapshot.submissions.length || snapshot.scratchCount) return false;
  const pending = parsePending(room.pending_json);
  const continuation = pending?.continuation as Record<string, unknown> | undefined;
  const requirement = pending?.requirement as Record<string, unknown> | undefined;
  const source = players.find(player => player.id === continuation?.sourceId);
  const causal = pending?.causal as Record<string, unknown> | undefined;
  const continuationCausal = continuation?.causal as Record<string, unknown> | undefined;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(item => item.frameId === envelope.activeFrameId);
  const cavalry = input.mode === "cavalry_dodge" && readCanonicalCavalryResponse(snapshot);
  if (input.mode === "cavalry_dodge" && !cavalry) return false;
  if (!source || source.id === actor.id || source.seat !== room.turn_seat || source.alive !== 1
    || pending?.kind !== "response" || pending.actorId !== actor.id
    || (!cavalry && !deflected && (!readCanonicalEightTrigramsResolution(snapshot) || !Array.isArray(pending.disabledProviderIds)
      || pending.disabledProviderIds.length !== 1 || pending.disabledProviderIds[0] !== "eight_trigrams_dodge"))
    || pending.delegation !== undefined || ((cavalry || deflected) && Boolean(pending.disabledProviderIds?.length))
    || requirement?.kind !== "dodge" || requirement.sourceId !== source.id
    || requirement.targetId !== actor.id || (requirement.count ?? 1) !== 1 || continuation?.kind !== "attack"
    || continuation.origin !== "card" || continuation.sourceId !== source.id || continuation.targetId !== actor.id
    || continuation.resumePlayerId !== source.id || continuation.requiredDodgeCount !== 1
    || typeof continuation.rootEventId !== "string" || !continuation.rootEventId
    || typeof continuation.sequenceStartCardId !== "string" || continuation.physicalCardId !== continuation.sequenceStartCardId
    || !Array.isArray(continuation.damageCards) || continuation.damageCards.length !== 1
    || continuation.damageCards[0]?.id !== continuation.sequenceStartCardId || continuation.damageCards[0]?.kind !== "Attack"
    || !envelope || !frame || envelope.frames.length !== 1 || frame.stage !== "ATTACK_RESPONSE"
    || frame.origin.originEffect !== "card" || frame.origin.originSourceId !== source.id
    || canonicalJson(frame.origin.originalTargetIds) !== canonicalJson([deflected?.original.id ?? actor.id])
    || frame.current.currentSourceId !== source.id || frame.current.resolvingPlayerId !== actor.id
    || causal?.interactionId !== envelope.interactionId || causal?.frameId !== frame.frameId
    || continuationCausal?.interactionId !== envelope.interactionId || continuationCausal?.frameId !== frame.frameId) return false;
  const hand = cardsFromJson(actor.hand_json), discard = cardsFromJson(room.discard_json);
  const nextHand = cardsFromJson(input.handJson), nextDiscard = cardsFromJson(input.discardJson);
  const equipment = equipmentZoneFor(actor), nextEquipment = equipmentZoneFor({ ...actor, equipment_json: input.equipmentJson });
  if (!hand || !discard || !nextHand || !nextDiscard || !equipment || !nextEquipment
    || !sameOrderedCards([hand.find(card => card.id === input.cardId)!].filter(Boolean),
      hand.filter(card => card.id === input.cardId))) return false;
  const matches = hand.filter(card => card.id === input.cardId);
  const rootCard = continuation.damageCards[0] as Card;
  if (matches.length !== 1 || matches[0].kind !== "Dodge" || input.hp !== actor.hp
    || canonicalJson(equipment) !== canonicalJson(nextEquipment)
    || !sameOrderedCards(nextHand, hand.filter(card => card.id !== input.cardId))
    || !sameOrderedCards(nextDiscard, [...discard, matches[0]])
    || !discard.some(card => canonicalJson(card) === canonicalJson(rootCard))
    || input.phase !== continuation.resumePhase || !["play", "play-struck"].includes(input.phase)
    || input.pendingJson !== null || input.causalEnvelopeJson !== null || input.skillStateJson !== room.skill_state_json) return false;
  let oldLog: unknown, nextLog: unknown;
  try { oldLog = room.log_json === null ? [] : JSON.parse(room.log_json); nextLog = JSON.parse(input.logJson); }
  catch { return false; }
  if (!Array.isArray(oldLog) || !Array.isArray(nextLog) || nextLog.length !== Math.min(oldLog.length + 2, 200)
    || canonicalJson(nextLog.slice(0, -2)) !== canonicalJson(oldLog.slice(-198))) return false;
  const records = (entries: unknown[]) => entries.flatMap(entry => {
    if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
    try { return [JSON.parse(entry.slice(6)) as Record<string, unknown>]; } catch { return []; }
  });
  const roots = records(oldLog).filter(event => event.id === continuation.rootEventId);
  const root = roots[0];
  const dodge = records(nextLog.slice(-2));
  const responseProof = dodge[0]?.attackDodgeResponse as Record<string, unknown> | undefined;
  return roots.length === 1 && root.action === "play" && root.presentation !== false
    && !root.playedAs && root.privateToPlayerId === undefined
    && canonicalJson(root.card ?? null) === canonicalJson(rootCard)
    && dodge.length === 1 && dodge[0].action === "play" && dodge[0].player === actor.name
    && canonicalJson(dodge[0].card ?? null) === canonicalJson(matches[0])
    && responseProof?.semantics === "PROVEN" && responseProof.rootEventId === continuation.rootEventId
    && responseProof.rootResolutionId === root.resolutionId && responseProof.responseActorId === actor.id
    && responseProof.rootSourceId === source.id && responseProof.targetId === actor.id
    && responseProof.rootCardKind === "Attack" && responseProof.responseCardKind === "Dodge"
    && responseProof.interactionId === envelope.interactionId && responseProof.rootFrameId === frame.frameId;
}

function w05PlayAllowed(snapshot: CanonicalSnapshot,
  input: CanonicalW05PlayInput): boolean {
  if (input.mode === "jijiang_dodge" || input.mode === "yin_yang_dodge") return w05JijiangDodgeAllowed(snapshot, input);
  if (input.mode === "ordinary_dodge" || input.mode === "cavalry_dodge") return w05OrdinaryDodgeAllowed(snapshot, input);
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
    if (input.targetId !== null || input.attackProviderId !== null || input.skillStateJson !== room.skill_state_json
      || input.hp !== actor.hp || cardDefinition(card.kind).equipmentSlot === undefined) return false;
    const slot = cardDefinition(card.kind).equipmentSlot!;
    const replaced = equipment[slot];
    const expectedEquipment = { ...equipment, [slot]: card };
    const nextEquipment = equipmentZoneFor({ ...actor, equipment_json: input.equipmentJson });
    if (!nextEquipment || canonicalJson(nextEquipment) !== canonicalJson(expectedEquipment)) return false;
    const equipmentProof = readCanonicalEquipmentPlay({ ...snapshot,
      room: { ...room, phase: input.phase, pending_json: input.pendingJson, log_json: input.logJson,
        discard_json: input.discardJson, causal_envelope_json: input.causalEnvelopeJson },
      players: players.map(player => player.id === actor.id
        ? { ...player, hand_json: input.handJson, equipment_json: input.equipmentJson } : player),
    }, actor.id, card, replaced);
    if (!equipmentProof || equipmentProof.index < oldLog.length) return false;
    if (input.pendingJson !== null || input.phase !== room.phase) {
      const suspendedRoom = { ...room, phase: "response", pending_json: input.pendingJson };
      const projected = { ...snapshot, room: suspendedRoom, players: players.map(player => player.id === actor.id
        ? { ...player, hand_json: input.handJson, equipment_json: input.equipmentJson } : player) };
      const paid = parsePending(input.pendingJson);
      const paidContinuation = paid?.continuation && typeof paid.continuation === "object"
        && !Array.isArray(paid.continuation) ? paid.continuation as Record<string, unknown> : null;
      const equipmentWait = Boolean(replaced && actor.hero === "sun-shangxiang" && input.runtimeFence === null
        && input.phase === "response" && isCanonicalPaidReactionWait(projected)
        && paid?.actorId === actor.id && paidContinuation
        && canonicalJson(paidContinuation.loss ?? null) === canonicalJson({ playerId: actor.id, lostCards: [replaced], reason: "replacement" })
        && canonicalJson(paidContinuation.remaining ?? null) === "[]"
        && canonicalJson(paidContinuation.resume ?? null) === canonicalJson({ kind: "phase", phase: room.phase, playerId: actor.id })
        && typeof paid?.readyAfterEventId === "string" && nextLog.some((entry: unknown) => {
          if (typeof entry !== "string" || !entry.startsWith("@event:")) return false;
          try { const event = JSON.parse(entry.slice(7)) as Record<string, unknown>;
            return event.id === paid.readyAfterEventId && event.message === `${actor.name} may use Daredevil.`; }
          catch { return false; }
        }));
      if (!equipmentWait) {
      if (room.test_room !== 1 || actor.hero !== "lu-xun" || input.runtimeFence !== null
        || hand.length !== 1 || nextHand.length !== 0 || replaced || input.phase !== "response"
        || !["play", "play-struck"].includes(room.phase ?? "") || !input.pendingJson) return false;
      const suspendedRoom = { ...room, phase: "response", pending_json: input.pendingJson };
      const trigger = readPaidHandLossResume(suspendedRoom);
      const checkpoint = trigger?.continuation.canonicalResume;
      if (!trigger || !checkpoint || checkpoint.stage !== "phase_resume" || checkpoint.task.phase !== room.phase
        || checkpoint.task.playerId !== actor.id || !checkpoint.rootEventId
        || checkpoint.rootEventId !== checkpoint.paidEventId || trigger.actorId !== actor.id
        || trigger.continuation.resumePhase !== "resolving"
        || !sameOrderedCards(trigger.continuation.lostCards, hand)
        || !getTriggeredEffects({ event: "hand_lost", sourceId: actor.id, sourceHand: nextHand,
          sourceEquipment: Object.values(nextEquipment).filter((value): value is Card => Boolean(value)),
          lostCards: hand, playerId: actor.id, hero: actor.hero }).some((option) => option.effectId === "lu_xun_second_wind")) return false;
      const paidEvents = nextLog.flatMap((entry: unknown) => {
        if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
        try { return [JSON.parse(entry.slice(6)) as Record<string, unknown>]; } catch { return []; }
      }).filter((event) => event.id === checkpoint.rootEventId);
      const paid = paidEvents[0];
      if (paidEvents.length !== 1 || paid?.action !== "equip" || paid.player !== actor.name
        || canonicalJson(paid.card ?? null) !== canonicalJson(card)
        || !paidCheckpointOwnershipIsDisjoint({ ...snapshot, room: suspendedRoom,
          players: players.map((player) => player.id === actor.id
            ? { ...player, hand_json: input.handJson, equipment_json: input.equipmentJson } : player) }, checkpoint)) return false;
      }
    }
    expectedDiscard = replaced ? [...discard, replaced] : [...discard];
  } else if (input.mode === "peach") {
    if (card.kind !== "Peach" || (actor.hp ?? 0) >= (actor.max_hp ?? 0)
      || input.targetId !== null || input.attackProviderId !== null
      || input.skillStateJson !== room.skill_state_json
      || input.hp !== Math.min(actor.max_hp ?? actor.hp ?? 0, (actor.hp ?? 0) + 1)
      || canonicalJson(equipment) !== canonicalJson(equipmentZoneFor({ ...actor, equipment_json: input.equipmentJson }) ?? null)) return false;
    if (input.phase !== room.phase || input.pendingJson !== null) {
      if (input.runtimeFence || !input.pendingJson || !["resolving", "response"].includes(input.phase)) return false;
      const projectedRoom = { ...room, phase: input.phase, pending_json: input.pendingJson,
        log_json: input.logJson, discard_json: input.discardJson, causal_envelope_json: input.causalEnvelopeJson };
      const loss = input.phase === "response" ? readPaidHandLossResume(projectedRoom) : null;
      const checkpoint = loss?.continuation.canonicalResume
        ?? (input.phase === "resolving" ? readPaidCheckpoint(projectedRoom)?.checkpoint : null);
      if (!checkpoint || checkpoint.stage !== "recovery" || checkpoint.rootEventId !== checkpoint.paidEventId
        || !checkpoint.paidEventId || checkpoint.task.records.length !== 1 || checkpoint.task.resolvedEffectIds.length
        || checkpoint.task.resume.kind !== "phase" || checkpoint.task.resume.phase !== room.phase
        || checkpoint.task.resume.playerId !== actor.id) return false;
      const recovery = checkpoint.task.records[0]!;
      if (recovery.playerId !== actor.id || recovery.sourceId !== actor.id || recovery.reason !== "peach"
        || recovery.amountRecovered !== input.hp! - (actor.hp ?? 0) || recovery.publicOutcomeEventId !== checkpoint.paidEventId) return false;
      if (loss && (loss.actorId !== actor.id || actor.hero !== "lu-xun" || !sameOrderedCards(loss.continuation.lostCards, hand))) return false;
      const events = (nextLog as unknown[]).flatMap(entry => {
        if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
        try { const event = JSON.parse(entry.slice(6)) as Record<string, unknown>; return event.id === checkpoint.paidEventId ? [event] : []; }
        catch { return []; }
      });
      if (events.length !== 1 || events[0]!.action !== "play" || events[0]!.player !== actor.name
        || canonicalJson(events[0]!.card ?? null) !== canonicalJson(card)) return false;
      const resumedRoom = { ...projectedRoom, phase: "resolving", pending_json: JSON.stringify(checkpoint) };
      const projected = { ...snapshot, room: resumedRoom, players: players.map(p => p.id === actor.id
        ? { ...p, hand_json: input.handJson, hp: input.hp } : p) };
      if (!readCanonicalRecovery(projected)) return false;
    }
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
    if (pending?.kind === "trigger" && pending.event === "attack_targeted") {
      const projected = { ...snapshot, room: { ...room, phase: input.phase, pending_json: input.pendingJson,
        discard_json: input.discardJson, log_json: input.logJson, causal_envelope_json: input.causalEnvelopeJson },
        players: players.map(p => p.id === actor.id ? { ...p, hand_json: input.handJson } : p) };
      const bound = readCanonicalYinYang(projected);
      const cavalry = bound ? null : readCanonicalCavalryTarget(projected);
      const deflection = bound || cavalry ? null : readCanonicalDeflectionChoice(projected);
      const proof = bound ?? cavalry ?? deflection;
      if (!proof || proof.source.id !== actor.id || proof.target.id !== target.id
        || proof.attack.sequenceStartCardId !== card.id
        || input.attackProviderId !== null || card.kind !== "Attack") return false;
      const targetEquipment = equipmentZoneFor(target);
      const redirectRange = targetEquipment?.weapon ? cardDefinition(targetEquipment.weapon.kind).attackRange ?? 1 : 1;
      const redirectTargets = deflection ? targetPlayers.filter(candidate => candidate.alive && candidate.id !== actor.id
        && candidate.id !== target.id && effectiveDistanceBetween(targetPlayers, target.id, candidate.id,
          player => Object.values(player.equipment).filter((value): value is Card => Boolean(value))) <= redirectRange
        && canTargetCharacter({ sourceId: actor.id, targetId: candidate.id, targetHero: candidate.hero,
          targetHandCount: candidate.handCount, cardKind: "Attack" })).map(candidate => candidate.id) : undefined;
      const options = getTriggeredEffects({ event: "attack_targeted", sourceId: actor.id, hero: actor.hero,
        sourceEquipment: Object.values(equipment).filter((v): v is Card => Boolean(v)), sourceHand: expectedHand,
        targetId: target.id, targetHero: target.hero, targetHand: cardsFromJson(target.hand_json) ?? [],
        targetEquipment: Object.values(targetEquipment ?? {}).filter((v): v is Card => Boolean(v)), targetIds: redirectTargets,
        sourceGender: heroGender(actor.hero), targetGender: heroGender(target.hero) });
      if (options.length !== 1 || options[0]?.effectId !== (deflection ? DEFLECTION_PROVIDER : cavalry ? "ma_chao_cavalry" : "yin_yang_swords_attack_targeted")
        || deflection && Object.values(equipment).some(Boolean)) return false;
    } else if (pending) {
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

function w05StratagemRootAllowed(snapshot: CanonicalSnapshot, input: CanonicalW05StratagemRootInput): boolean {
  const { room, players, work, scheduler } = snapshot;
  const actor = players.find((player) => player.id === input.actorId);
  const retiredNegationRows = snapshot.retiredNegationSubmissions ?? [];
  const inputRetiredRows = input.retiredNegationRows;
  if (!Array.isArray(inputRetiredRows) || retiredNegationRows.length > 6
    || inputRetiredRows.length !== retiredNegationRows.length) return false;
  const rowKey = (row: CanonicalSubmissionRow) => canonicalJson({
    table_kind: row.table_kind, room_id: row.room_id, window_id: row.window_id,
    player_id: row.player_id, submission_json: row.submission_json, created_at: row.created_at,
  });
  const observedRowKeys = retiredNegationRows.map(rowKey).sort();
  const suppliedRowKeys = inputRetiredRows.map(rowKey).sort();
  if (canonicalJson(suppliedRowKeys) !== canonicalJson(observedRowKeys)) return false;
  const retiredWindowIds = new Set<string>();
  const retiredPlayerIds = new Set<string>();
  for (const row of inputRetiredRows) {
    if (row.table_kind !== "negation" || row.room_id !== room.id || !row.window_id || !row.player_id
      || typeof row.submission_json !== "string" || !Number.isSafeInteger(row.created_at) || row.created_at < 0
      || !players.some((player) => player.room_id === room.id && player.id === row.player_id)
      || retiredPlayerIds.has(row.player_id)) return false;
    retiredWindowIds.add(row.window_id);
    retiredPlayerIds.add(row.player_id);
  }
  if (retiredWindowIds.size > 1) return false;
  if (inputRetiredRows.length > 0) {
    const newPending = parsePending(input.pendingJson);
    const newWindowId = newPending?.kind === "negation_window" && typeof newPending.windowId === "string"
      ? newPending.windowId : null;
    if (newWindowId && retiredWindowIds.has(newWindowId)) return false;
  }
  if (!actor || room.status !== "playing" || room.write_protocol !== 1
    || room.phase !== input.expectedPhase || !room.phase?.startsWith("play") || room.pending_json !== null
    || room.turn_seat !== input.expectedTurnSeat || actor.seat !== room.turn_seat || actor.alive !== 1
    || room.turn_epoch !== input.expectedTurnEpoch || actor.token_hash !== input.tokenHash
    || !/^[0-9a-f]{64}$/.test(input.tokenHash) || snapshot.submissions.length !== 0 || snapshot.scratchCount !== 0
    || input.expectedPendingJson !== null || !Number.isSafeInteger(input.observedAtMs) || input.observedAtMs < 0
    || input.expectedTurnEpoch < 0 || input.actionRevision.length < 1 || input.actionRevision.length > 512
    || !input.targetId || !["discard", "held", "judgement"].includes(input.destination)) return false;
  const hand = cardsFromJson(actor.hand_json);
  const deck = cardsFromJson(room.deck_json);
  const discard = cardsFromJson(room.discard_json);
  const judgement = cardsFromJson(actor.judgement_json);
  const nextHand = cardsFromJson(input.handJson);
  const nextDeck = cardsFromJson(input.deckJson);
  const nextDiscard = cardsFromJson(input.discardJson);
  const nextJudgement = cardsFromJson(input.judgementJson);
  const matches = hand?.filter((card) => card.id === input.physicalCard.id) ?? [];
  if (!hand || !deck || !discard || !judgement || !nextHand || !nextDeck || !nextDiscard || !nextJudgement
    || matches.length !== 1 || canonicalJson(matches[0]) !== canonicalJson(input.physicalCard)
    || input.effectiveCard.id !== input.physicalCard.id || input.effectiveCard.suit !== input.physicalCard.suit
    || input.effectiveCard.rank !== input.physicalCard.rank
    || !sameOrderedCards(nextHand, hand.filter((card) => card.id !== input.physicalCard.id))) return false;
  // A last-card Oath must carry the actual suspended window, never an open
  // Negation window that bypasses Second Wind.
  const oathLossRequired = input.effectKind === "oath" && actor.hero === "lu-xun" && hand.length === 1;
  const oathLoss = oathLossRequired ? readCanonicalOathHandLoss({ ...snapshot, submissions: [],
    room: { ...room, phase: input.phase, pending_json: input.pendingJson, deck_json: input.deckJson,
      discard_json: input.discardJson, log_json: input.logJson, causal_envelope_json: input.causalEnvelopeJson },
    players: players.map(p => p.id === actor.id ? { ...p, hand_json: input.handJson } : p) }) : null;
  if (oathLossRequired && (!oathLoss || oathLoss.actor.id !== actor.id
    || !sameOrderedCards([oathLoss.lost], hand))) return false;
  const cardByEffect: Record<CanonicalW05StratagemRootInput["effectKind"], readonly string[]> = {
    draw_two: ["DrawTwo"], oath: ["Oath"], harvest: ["BumperHarvest"], borrowed_sword: ["BorrowedSword"],
    dismantle: ["Dismantle"], steal: ["Steal"], duel: ["Duel"], group: ["BarbarianInvasion", "RainingArrows"],
    overindulgence: ["Overindulgence"], lightning: ["Lightning"], rations_depleted: ["RationsDepleted"],
  };
  const converted = input.effectKind === "overindulgence" && actor.hero === "daqiao"
    && input.effectiveCard.kind === "Overindulgence";
  if (!Object.hasOwn(cardByEffect, input.effectKind) || !cardByEffect[input.effectKind].includes(input.effectiveCard.kind)
    || input.physicalCard.kind !== input.effectiveCard.kind && !converted
    || converted && input.physicalCard.suit !== "♦") return false;
  if (input.effectKind === "lightning" && judgement.some((card) => card.kind === "Lightning")) return false;
  if (input.effectKind === "group") {
    const targets = playersInTurnOrder(players.map((player) => ({ id: player.id, seat: player.seat,
      hero: player.hero, alive: player.alive === 1 })), actor.seat).filter((player) => player.id !== actor.id);
    if (!targets.length || input.targetId !== targets[0]!.id) return false;
  } else if (["draw_two", "oath", "harvest", "lightning"].includes(input.effectKind)) {
    if (input.targetId !== actor.id) return false;
  } else {
    const targetPlayers = playTargetPlayersFor(snapshot);
    if (!targetPlayers || !evaluatePlayTarget(targetPlayers, actor.id, input.targetId,
      { mode: "card", cardId: input.physicalCard.id, effectiveKind: input.effectiveCard.kind }).eligible) return false;
  }
  let runtimeValid = false;
  if (input.runtimeFence) {
    const fence = input.runtimeFence;
    const currentWork = work.find((row) => row.decision_id === fence.decisionId);
    runtimeValid = actor.controller_type === "bot" && actor.is_test_player === 0
      && fence.actionRevision === input.actionRevision && fence.now === input.observedAtMs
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

  let oldLog: unknown; let nextLog: unknown;
  try { oldLog = room.log_json === null ? [] : JSON.parse(room.log_json); nextLog = JSON.parse(input.logJson); }
  catch { return false; }
  if (!Array.isArray(oldLog) || !Array.isArray(nextLog) || nextLog.length <= oldLog.length
    || !oldLog.every((entry, index) => nextLog[index] === entry) || !input.logJson.includes(input.physicalCard.id)) return false;

  const suppliedPending = parsePending(input.pendingJson);
  const pending = oathLoss?.window ?? suppliedPending;
  const trigger = pending?.kind === "trigger" && pending.event === "stratagem_used"
    ? pending.continuation as Record<string, unknown> | undefined : undefined;
  const triggerEffect = trigger?.effect && typeof trigger.effect === "object"
    ? trigger.effect as Record<string, unknown> : undefined;
  const cultivationAvailable = pending?.kind === "trigger" && pending.event === "stratagem_used"
    && getTriggeredEffects({
      event: "stratagem_used", sourceId: actor.id, sourceEquipment: [],
      sourceHand: cardsFromJson(actor.hand_json) ?? [], playerId: actor.id, hero: actor.hero,
      effectiveCard: input.effectiveCard,
    }).some((option) => option.effectId === "huang_yueying_cultivation");
  const expectedHarvestChooserIds = input.effectKind === "harvest"
    ? playersInTurnOrder(players.map((player) => ({ id: player.id, seat: player.seat,
      hero: player.hero, alive: player.alive === 1 })), actor.seat).filter((player) => player.alive).map((player) => player.id)
    : [];
  const harvestTriggerEffectMatches = (() => {
    if (input.effectKind !== "harvest" || triggerEffect?.kind !== "harvest"
      || !Array.isArray(triggerEffect.chooserIds)
      || canonicalJson(triggerEffect.chooserIds) !== canonicalJson(expectedHarvestChooserIds)
      || typeof triggerEffect.rootEventId !== "string" || !triggerEffect.rootEventId
      || typeof triggerEffect.rootResolutionId !== "string" || !triggerEffect.rootResolutionId
      || triggerEffect.rootCardId !== input.effectiveCard.id
      || canonicalJson(triggerEffect) !== canonicalJson({ kind: "harvest", chooserIds: expectedHarvestChooserIds,
        rootEventId: triggerEffect.rootEventId, rootResolutionId: triggerEffect.rootResolutionId,
        rootCardId: input.effectiveCard.id })) return false;
    const roots = nextLog.flatMap((entry) => {
      if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
      try {
        const value: unknown = JSON.parse(entry.slice("@card:".length));
        return value && typeof value === "object" && !Array.isArray(value)
          ? [value as Record<string, unknown>] : [];
      } catch { return []; }
    }).filter((event) => event.id === triggerEffect.rootEventId);
    if (roots.length !== 1) return false;
    const [root] = roots;
    const rootProof = root.bumperHarvestRoot && typeof root.bumperHarvestRoot === "object" && !Array.isArray(root.bumperHarvestRoot)
      ? root.bumperHarvestRoot as Record<string, unknown> : null;
    return root.player === actor.name && root.target === "All living players" && root.action === "play"
      && root.presentation === true && root.resolutionId === triggerEffect.rootResolutionId
      && canonicalJson(root.card) === canonicalJson(input.effectiveCard)
      && canonicalJson(rootProof) === canonicalJson({ semantics: "PROVEN", sourceId: actor.id,
        cardId: input.effectiveCard.id });
  })();
  const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value)
    && typeof value === "object" && !Array.isArray(value);
  const hasOnlyKeys = (value: unknown, keys: readonly string[]) => isRecord(value)
    && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
  const hasOnlyAllowedKeys = (value: unknown, keys: readonly string[]) => isRecord(value)
    && Object.keys(value).every((key) => keys.includes(key));
  const rootCardEvents = nextLog.flatMap((entry) => {
    if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
    try {
      const value: unknown = JSON.parse(entry.slice("@card:".length));
      return isRecord(value) ? [value] : [];
    } catch { return []; }
  }).filter((event) => event.player === actor.name && event.action === "play" && event.presentation === true
    && isRecord(event.card) && event.card.id === input.effectiveCard.id
    && typeof event.id === "string" && event.id.length > 0
    && typeof event.resolutionId === "string" && event.resolutionId.length > 0);
  const causalRootMatches = (pendingCausal: unknown, continuationCausal: unknown, stage: "DUEL_EXCHANGE" | "GROUP_RESOLUTION",
    effectName: string, originalTargetIds: string[], currentTargetIds: string[], resolvingPlayerId: string) => {
    if (!isRecord(pendingCausal) || !isRecord(continuationCausal)
      || canonicalJson(pendingCausal) !== canonicalJson(continuationCausal)
      || typeof pendingCausal.interactionId !== "string" || !pendingCausal.interactionId
      || typeof pendingCausal.frameId !== "string" || !pendingCausal.frameId) return false;
    let envelope: unknown;
    try { envelope = input.causalEnvelopeJson ? JSON.parse(input.causalEnvelopeJson) : null; }
    catch { return false; }
    if (!isRecord(envelope) || envelope.version !== 1 || envelope.interactionId !== pendingCausal.interactionId
      || envelope.activeFrameId !== pendingCausal.frameId || !Array.isArray(envelope.frames) || envelope.frames.length !== 1
      || !isRecord(envelope.checkpoint) || envelope.checkpoint.frameId !== pendingCausal.frameId
      || envelope.checkpoint.stage !== stage || !Number.isSafeInteger(envelope.presentationRevision)) return false;
    const frame = envelope.frames[0];
    return isRecord(frame) && frame.frameId === pendingCausal.frameId && frame.parentFrameId === null
      && frame.stage === stage && isRecord(frame.origin) && frame.origin.originSourceId === actor.id
      && frame.origin.originEffect === effectName && canonicalJson(frame.origin.originalTargetIds) === canonicalJson(originalTargetIds)
      && isRecord(frame.current) && frame.current.currentSourceId === actor.id && frame.current.currentEffect === effectName
      && canonicalJson(frame.current.currentTargetIds) === canonicalJson(currentTargetIds)
      && frame.current.resolvingPlayerId === resolvingPlayerId;
  };
  const rootEventFor = (targetName: string) => {
    const matches = rootCardEvents.filter((event) => event.target === targetName
      && canonicalJson(event.card) === canonicalJson(input.effectiveCard));
    return matches.length === 1 ? matches[0]! : null;
  };
  const targetPlayer = players.find((player) => player.id === input.targetId && player.alive === 1);
  const duelTriggerEffectMatches = (() => {
    if (!hasOnlyKeys(triggerEffect, ["kind", "pending"]) || triggerEffect.kind !== "duel") return false;
    const pendingDuel = triggerEffect.pending;
    if (!isRecord(pendingDuel) || !hasOnlyKeys(pendingDuel,
      ["kind", "actorId", "causal", "requirement", "reason", "deadline", "continuation", "readyAfterEventId"])) return false;
    const duel = pendingDuel.continuation;
    const root = targetPlayer ? rootEventFor(targetPlayer.name) : null;
    if (!root || !hasOnlyAllowedKeys(duel, ["kind", "sourceId", "targetId", "opponentId", "resumePhase", "causal",
      "attackResponseCount", "rootEventId", "requiredAttackCount", "damageCards", "wushuangPlayerId"])) return false;
    const wushuangPlayerId = actor.hero === "lü-bu" ? actor.id : targetPlayer.hero === "lü-bu" ? targetPlayer.id : undefined;
    const requiredAttackCount = wushuangPlayerId && input.targetId !== wushuangPlayerId ? 2 : 1;
    const expectedContinuation = { kind: "duel", sourceId: actor.id, targetId: input.targetId, opponentId: actor.id,
      resumePhase: room.phase, causal: duel.causal, attackResponseCount: 0, rootEventId: root.id, requiredAttackCount,
      damageCards: [input.effectiveCard], ...(wushuangPlayerId ? { wushuangPlayerId } : {}) };
    return pendingDuel.kind === "response" && pendingDuel.actorId === input.targetId
      && canonicalJson(pendingDuel.requirement) === canonicalJson({ kind: "attack", sourceId: actor.id,
        actorId: input.targetId, count: requiredAttackCount, context: "duel" })
      && pendingDuel.reason === "Respond to Duel: select Attack or take 1 damage"
      && Number.isSafeInteger(pendingDuel.deadline)
      && (pendingDuel.deadline === 0 || (pendingDuel.deadline as number) > input.observedAtMs)
      && pendingDuel.readyAfterEventId === root.id
      && canonicalJson(duel) === canonicalJson(expectedContinuation)
      && causalRootMatches(pendingDuel.causal, duel.causal, "DUEL_EXCHANGE", "duel",
        [input.targetId, actor.id], [input.targetId, actor.id], input.targetId);
  })();
  const groupTriggerEffectMatches = (() => {
    if (!hasOnlyKeys(triggerEffect, ["kind", "pending"]) || triggerEffect.kind !== "group") return false;
    const pendingGroup = triggerEffect.pending;
    if (!isRecord(pendingGroup) || !hasOnlyKeys(pendingGroup,
      ["kind", "actorId", "causal", "requirement", "reason", "deadline", "resolutionId", "continuation", "readyAfterEventId"])) return false;
    const continuation = pendingGroup.continuation;
    if (!isRecord(continuation) || !hasOnlyKeys(continuation,
      ["kind", "cardKind", "sourceId", "remainingIds", "requiredKind", "resumePhase", "heldCards", "damageCards",
        "causal", "sequenceStartCardId", "rootEventId", "resolutionId", "participantProgress"])) return false;
    const expectedTargets = playersInTurnOrder(players.map((player) => ({ id: player.id, seat: player.seat,
      hero: player.hero, alive: player.alive === 1 })), actor.seat).filter((player) => player.id !== actor.id).map((player) => player.id);
    const target = expectedTargets[0];
    const root = rootEventFor("All other players");
    const requiredKind = input.effectiveCard.kind === "BarbarianInvasion" ? "Attack"
      : input.effectiveCard.kind === "RainingArrows" ? "Dodge" : null;
    const progress = continuation.participantProgress;
    const expectedProgress = isRecord(progress) ? {
      version: 1, interactionId: progress.interactionId, groupFrameId: progress.groupFrameId,
      resolutionSemantics: "GROUP",
      participants: expectedTargets.map((playerId, index) => ({ playerId, status: index === 0 ? "CURRENT" : "PENDING" })),
    } : null;
    const expectedCausal = continuation.causal;
    return Boolean(root && requiredKind && target && input.targetId === target && pendingGroup.kind === "response"
      && pendingGroup.actorId === target
      && canonicalJson(pendingGroup.requirement) === canonicalJson({ kind: requiredKind === "Attack" ? "attack" : "dodge",
        sourceId: actor.id, actorId: target, ...(requiredKind === "Attack" ? { context: "barbarian_invasion" } : {}) })
      && pendingGroup.reason === `Respond to ${input.effectiveCard.kind === "BarbarianInvasion" ? "Barbarian Invasion" : "Raining Arrows"}: select ${requiredKind} or take 1 damage`
      && Number.isSafeInteger(pendingGroup.deadline)
      && (pendingGroup.deadline === 0 || (pendingGroup.deadline as number) > input.observedAtMs)
      && pendingGroup.resolutionId === root.resolutionId && pendingGroup.readyAfterEventId === root.id
      && continuation.kind === "group" && continuation.cardKind === input.effectiveCard.kind
      && continuation.sourceId === actor.id && canonicalJson(continuation.remainingIds) === canonicalJson(expectedTargets.slice(1))
      && continuation.requiredKind === requiredKind && continuation.resumePhase === room.phase
      && canonicalJson(continuation.heldCards) === canonicalJson([input.effectiveCard])
      && canonicalJson(continuation.damageCards) === canonicalJson([input.effectiveCard])
      && continuation.sequenceStartCardId === input.effectiveCard.id && continuation.rootEventId === root.id
      && continuation.resolutionId === root.resolutionId && isRecord(expectedProgress)
      && expectedProgress.interactionId === expectedCausal?.interactionId && expectedProgress.groupFrameId === expectedCausal?.frameId
      && canonicalJson(progress) === canonicalJson(expectedProgress)
      && causalRootMatches(pendingGroup.causal, continuation.causal, "GROUP_RESOLUTION", input.effectiveCard.kind,
        expectedTargets, [target], target));
  })();
  const exactEffect = (expected: Record<string, unknown>) => Boolean(triggerEffect
    && canonicalJson(triggerEffect) === canonicalJson(expected));
  const triggerEffectMatches = (() => {
    switch (input.effectKind) {
      case "harvest": return harvestTriggerEffectMatches;
      case "lightning": return exactEffect({ kind: "lightning", targetId: input.targetId, cardId: input.effectiveCard.id });
      case "draw_two": return exactEffect({ kind: "draw_two", cardId: input.effectiveCard.id });
      case "oath": return exactEffect({ kind: "oath" });
      case "borrowed_sword":
      case "dismantle":
      case "steal": return exactEffect({ kind: input.effectKind, targetId: input.targetId });
      case "overindulgence":
      case "rations_depleted": return exactEffect({ kind: input.effectKind, targetId: input.targetId, cardId: input.effectiveCard.id });
      case "duel": return duelTriggerEffectMatches;
      case "group": return groupTriggerEffectMatches;
      default: return false;
    }
  })();
  const negation = pending?.kind === "negation_window"
    ? pending.continuation as Record<string, unknown> | undefined : undefined;
  const negationEffect = negation?.effect as Record<string, unknown> | undefined;
  const negationRootKind = negationEffect?.kind === "harvest_target" ? "harvest" : negationEffect?.kind;
  const groupPending = negationEffect?.kind === "group" && negationEffect.pending && typeof negationEffect.pending === "object"
    ? negationEffect.pending as Record<string, unknown> : null;
  const groupContinuation = groupPending?.continuation && typeof groupPending.continuation === "object"
    ? groupPending.continuation as Record<string, unknown> : null;
  const groupHeldCards = Array.isArray(groupContinuation?.heldCards) ? groupContinuation.heldCards as Card[] : [];
  const expectedGroupTargets = playersInTurnOrder(players.map((player) => ({ id: player.id, seat: player.seat,
    hero: player.hero, alive: player.alive === 1 })), actor.seat).filter((player) => player.id !== actor.id).map((player) => player.id);
  const participantProgress = groupContinuation?.participantProgress && typeof groupContinuation.participantProgress === "object"
    && !Array.isArray(groupContinuation.participantProgress)
    ? groupContinuation.participantProgress as Record<string, unknown> : null;
  const groupParticipants = Array.isArray(participantProgress?.participants) ? participantProgress.participants : null;
  const groupParticipantIds = Array.isArray(groupParticipants)
    ? groupParticipants.map((participant) => participant && typeof participant === "object"
      ? (participant as Record<string, unknown>).playerId : null) : null;
  const groupParticipantStatuses = Array.isArray(groupParticipants)
    ? groupParticipants.map((participant) => participant && typeof participant === "object"
      ? (participant as Record<string, unknown>).status : null) : null;
  const groupRemainingIds = Array.isArray(groupContinuation?.remainingIds) ? groupContinuation.remainingIds : null;
  const groupRootMatches = Boolean(groupPending?.kind === "response" && groupPending.actorId === input.targetId
    && groupContinuation?.kind === "group" && groupContinuation.sourceId === actor.id
    && groupContinuation.cardKind === input.effectiveCard.kind
    && (input.effectiveCard.kind === "BarbarianInvasion" ? groupContinuation.requiredKind === "Attack"
      : groupContinuation.requiredKind === "Dodge")
    && canonicalJson(groupParticipantIds) === canonicalJson(expectedGroupTargets)
    && canonicalJson(groupParticipantStatuses) === canonicalJson(expectedGroupTargets.map((_, index) => index === 0 ? "CURRENT" : "PENDING"))
    && canonicalJson(groupRemainingIds) === canonicalJson(expectedGroupTargets.slice(1))
    && groupContinuation.sequenceStartCardId === input.effectiveCard.id
    && typeof groupContinuation.rootEventId === "string" && groupContinuation.rootEventId.length > 0
    && groupHeldCards.filter((card) => canonicalJson(card) === canonicalJson(input.effectiveCard)).length === 1);
  const triggerMatches = Boolean(cultivationAvailable && pending?.actorId === actor.id
    && trigger?.kind === "stratagem_used_event" && trigger.sourceId === actor.id
    && trigger.physicalCardId === input.physicalCard.id && trigger.effectTargetId === input.targetId
    && canonicalJson(trigger.effectiveCard) === canonicalJson(input.effectiveCard)
    && trigger.resume === canonicalCultivationResume(input.effectKind)
    && trigger.physicalCardWasDiscarded === !canonicalCultivationHoldsRoot(input.effectKind)
    && trigger.resumePhase === room.phase && triggerEffectMatches);
  const lightningCultivationTrigger = input.effectKind === "lightning" && triggerMatches
    && cardDefinition(input.effectiveCard.kind).category === "stratagem"
    && trigger?.physicalCardWasDiscarded === false && trigger.resume === "direct" && trigger.resumePhase === room.phase
    && triggerEffect?.targetId === input.targetId && triggerEffect.cardId === input.effectiveCard.id;
  const negationRootMatches = Boolean((negation?.rootCardId === input.effectiveCard.id
    && negation.rootCardKind === input.effectiveCard.kind) || (input.effectKind === "group" && groupRootMatches));
  const negationMatches = Boolean(negation?.kind === "negation" && negation.sourceId === actor.id
    && negation.effectTargetId === input.targetId && negationRootKind === input.effectKind && negationRootMatches);
  const noContinuationAllowed = input.pendingJson === null && (input.effectKind === "lightning" && input.destination === "judgement"
    || input.effectKind === "harvest" && input.destination === "discard");
  if (input.pendingJson === null ? !noContinuationAllowed : !triggerMatches && !negationMatches) return false;
  const harvestEffect = negationEffect?.kind === "harvest_target"
    ? negationEffect.pending as Record<string, unknown> | undefined : undefined;
  const harvestRevealed = Array.isArray(harvestEffect?.revealed) ? harvestEffect.revealed : [];
  const harvestHeldByTrigger = input.effectKind === "harvest" && triggerMatches;
  const harvestHeldByChoice = input.effectKind === "harvest" && negationMatches && harvestRevealed.length > 0;
  const harvestHasNoChoice = input.effectKind === "harvest" && input.pendingJson === null && deck.length === 0 && discard.length === 0;
  const destinationMatchesEffect = input.effectKind === "lightning"
    ? (input.destination === "judgement" && input.pendingJson === null) || (input.destination === "held" && lightningCultivationTrigger)
    : input.effectKind === "harvest"
      ? (input.destination === "held" && (harvestHeldByTrigger || harvestHeldByChoice))
        || (input.destination === "discard" && harvestHasNoChoice)
      : ["dismantle", "steal", "group", "borrowed_sword"].includes(input.effectKind)
        ? input.destination === "held"
        : input.destination === "discard";
  if (!destinationMatchesEffect) return false;
  if (input.effectKind === "lightning" && input.destination === "judgement") {
    return input.pendingJson === null && input.phase === room.phase
      && sameOrderedCards(nextDeck, deck) && sameOrderedCards(nextDiscard, discard)
      && sameOrderedCards(nextJudgement, [...judgement, input.effectiveCard]);
  }
  if (!sameOrderedCards(nextJudgement, judgement)) return false;
  if (input.effectKind === "harvest") {
    if (harvestRevealed.length > 0) {
      const revealedCards = cardsFromJson(JSON.stringify(harvestRevealed));
      if (!revealedCards || !sameCardMultiset([...deck, ...discard], [...nextDeck, ...nextDiscard, ...revealedCards])) return false;
    } else if ((input.destination === "held" && !harvestHeldByTrigger) || !sameOrderedCards(nextDeck, deck)) return false;
  } else if (!sameOrderedCards(nextDeck, deck)) return false;

  const held = (() => {
    if (!pending || !input.pendingJson) return false;
    const seen = new Set<object>();
    const visit = (value: unknown): boolean => {
      if (!value || typeof value !== "object") return false;
      if (seen.has(value as object)) return false;
      seen.add(value as object);
      if (Array.isArray(value)) return value.some(visit);
      const record = value as Record<string, unknown>;
      if (Array.isArray(record.heldCards) && record.heldCards.some((card) => canonicalJson(card) === canonicalJson(input.effectiveCard))) return true;
      if (record.kind === "stratagem_used_event" && record.physicalCardId === input.physicalCard.id
        && record.physicalCardWasDiscarded === false
        && canonicalJson(record.effectiveCard) === canonicalJson(input.effectiveCard)
        && canonicalCultivationHoldsRoot(input.effectKind)) return true;
      return Object.values(record).some(visit);
    };
    return visit(pending);
  })();
  const rootInDiscard = nextDiscard.filter((card) => card.id === input.effectiveCard.id
    && canonicalJson(card) === canonicalJson(input.effectiveCard)).length;
  const rootInJudgement = nextJudgement.filter((card) => card.id === input.effectiveCard.id
    && canonicalJson(card) === canonicalJson(input.effectiveCard)).length;
  if (input.destination === "held") {
    if (!held || rootInDiscard !== 0 || rootInJudgement !== 0 || !sameOrderedCards(nextDiscard, discard)) return false;
  } else if (input.destination === "discard") {
    if (held || rootInJudgement !== 0 || rootInDiscard !== 1
      || !sameOrderedCards(nextDiscard, [...discard, input.effectiveCard])) return false;
  } else return false;
  if (negationMatches && input.phase !== "response" || triggerMatches && input.phase !== "response") return false;
  return typeof input.phase === "string" && input.phase.length > 0;
}

const cultivationNegationCardKinds = {
  draw_two: "DrawTwo", oath: "Oath", borrowed_sword: "BorrowedSword", dismantle: "Dismantle",
  steal: "Steal", duel: "Duel", overindulgence: "Overindulgence", rations_depleted: "RationsDepleted",
} as const;

function isCanonicalCultivationNegation(kind: unknown): kind is keyof typeof cultivationNegationCardKinds {
  return typeof kind === "string" && Object.hasOwn(cultivationNegationCardKinds, kind);
}

export function canonicalCultivationResume(kind: unknown): "direct" | "negation" | null {
  if (kind === "group" || kind === "lightning" || kind === "harvest") return "direct";
  return isCanonicalCultivationNegation(kind) ? "negation" : null;
}

export function canonicalCultivationHoldsRoot(kind: unknown): boolean {
  return kind === "dismantle" || kind === "steal" || kind === "borrowed_sword" || canonicalCultivationResume(kind) === "direct";
}

function stratagemRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function cultivationLogExtends(oldLog: unknown[], newLog: unknown[], harvestRoot?: {
  eventId: unknown; resolutionId: unknown; sourceId: string; card: Card; interactionId: unknown; rootFrameId: unknown;
}): boolean {
  if (newLog.length <= oldLog.length || newLog.some((entry) => typeof entry !== "string")) return false;
  let enrichedRoots = 0;
  const unchanged = oldLog.every((entry, index) => {
    if (entry === newLog[index]) return true;
    if (!harvestRoot || typeof entry !== "string" || !entry.startsWith("@card:")) return false;
    const candidate = newLog[index];
    if (typeof candidate !== "string" || !candidate.startsWith("@card:")) return false;
    const root = parsePending(entry.slice(6));
    const nextRoot = parsePending(candidate.slice(6));
    const proof = { semantics: "PROVEN", sourceId: harvestRoot.sourceId, cardId: harvestRoot.card.id };
    if (!root || !nextRoot || root.id !== harvestRoot.eventId || root.resolutionId !== harvestRoot.resolutionId
      || root.action !== "play" || root.presentation !== true
      || canonicalJson(root.card ?? null) !== canonicalJson(harvestRoot.card)
      || canonicalJson(root.bumperHarvestRoot ?? null) !== canonicalJson(proof)) return false;
    enrichedRoots += 1;
    return canonicalJson(nextRoot) === canonicalJson({ ...root, bumperHarvestRoot: {
      ...proof, interactionId: harvestRoot.interactionId, rootFrameId: harvestRoot.rootFrameId,
    } });
  });
  return unchanged && enrichedRoots === (harvestRoot ? 1 : 0);
}

function w05StratagemContinueAllowed(snapshot: CanonicalSnapshot, input: CanonicalW05StratagemContinueInput): boolean {
  const { room, players, work, scheduler } = snapshot;
  const actor = players.find((player) => player.id === input.actorId);
  const oldPending = parsePending(room.pending_json);
  const oldContinuation = stratagemRecord(oldPending?.continuation);
  const effect = stratagemRecord(oldContinuation?.effect);
  const effectiveCard = stratagemRecord(oldContinuation?.effectiveCard) as Card | null;
  const nextPending = parsePending(input.pendingJson);
  const nextContinuation = stratagemRecord(nextPending?.continuation);
  const oldHand = cardsFromJson(actor?.hand_json ?? null);
  const oldDeck = cardsFromJson(room.deck_json);
  const oldDiscard = cardsFromJson(room.discard_json);
  const oldJudgement = cardsFromJson(actor?.judgement_json ?? null);
  const nextHand = cardsFromJson(input.handJson);
  const nextDeck = cardsFromJson(input.deckJson);
  const nextDiscard = cardsFromJson(input.discardJson);
  const nextJudgement = cardsFromJson(input.judgementJson);
  let oldLog: unknown;
  let newLog: unknown;
  try { oldLog = room.log_json === null ? [] : JSON.parse(room.log_json); newLog = JSON.parse(input.logJson); }
  catch { return false; }
  const kind = effect?.kind;
  const resume = canonicalCultivationResume(kind);
  const held = canonicalCultivationHoldsRoot(kind);
  const resumePhase = oldContinuation?.resumePhase;
  if (!actor || room.status !== "playing" || room.write_protocol !== 1 || room.phase !== "response"
    || room.turn_seat !== input.expectedTurnSeat || actor.seat !== room.turn_seat || actor.alive !== 1
    || room.turn_epoch !== input.expectedTurnEpoch || actor.token_hash !== input.tokenHash
    || !/^[0-9a-f]{64}$/.test(input.tokenHash) || !Number.isSafeInteger(input.observedAtMs) || input.observedAtMs < 0
    || input.expectedPhase !== "response" || input.expectedPendingJson !== room.pending_json || !room.pending_json
    || room.pending_json.length > 100_000 || !input.actionRevision || input.actionRevision.length > 512
    || !["apply", "decline"].includes(input.choice) || snapshot.submissions.length !== 0 || snapshot.scratchCount !== 0
    || (snapshot.retiredNegationSubmissions ?? []).length !== 0
    || !oldHand || !oldDeck || !oldDiscard || !oldJudgement || !nextHand || !nextDeck || !nextDiscard || !nextJudgement
    || !Array.isArray(oldLog) || !Array.isArray(newLog) || input.skillStateJson !== room.skill_state_json
    || !effect || !effectiveCard || typeof effectiveCard.id !== "string" || !effectiveCard.id
    || !oldContinuation || oldPending?.kind !== "trigger" || oldPending.event !== "stratagem_used"
    || oldPending.actorId !== actor.id || oldContinuation.kind !== "stratagem_used_event"
    || oldContinuation.sourceId !== actor.id || !resume || oldContinuation.resume !== resume
    || typeof resumePhase !== "string" || !resumePhase.startsWith("play")
    || oldContinuation.physicalCardWasDiscarded !== !held || oldContinuation.physicalCardId !== effectiveCard.id
    || cardDefinition(effectiveCard.kind)?.category !== "stratagem"
    || !actor.hero || !getTriggeredEffects({ event: "stratagem_used", sourceId: actor.id, sourceEquipment: [],
      sourceHand: oldHand, playerId: actor.id, hero: actor.hero, effectiveCard })
      .some((option) => option.effectId === "huang_yueying_cultivation")) return false;

  let runtimeValid = false;
  if (input.runtimeFence) {
    const fence = input.runtimeFence;
    const currentWork = work.find((row) => row.decision_id === fence.decisionId);
    runtimeValid = actor.controller_type === "bot" && actor.is_test_player === 0
      && fence.actionRevision === input.actionRevision && fence.now === input.observedAtMs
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


  const rootId = effectiveCard.id;
  if (oldDeck.some((card) => card.id === rootId) || players.some((player) => {
    try {
      const hand = cardsFromJson(player.hand_json);
      const judgement = cardsFromJson(player.judgement_json);
      const equipment = stratagemRecord(player.equipment_json === null ? {} : JSON.parse(player.equipment_json));
      return !hand || !judgement || !equipment || [...hand, ...judgement].some((card) => card.id === rootId)
        || Object.values(equipment).some((card) => stratagemRecord(card)?.id === rootId);
    } catch { return true; }
  }) || !sameOrderedCards(oldDiscard.filter((card) => card.id === rootId), held ? [] : [effectiveCard])) return false;

  const orderedPlayers = playersInTurnOrder(players.map((player) => ({ id: player.id, seat: player.seat,
    hero: player.hero, alive: player.alive === 1 })), actor.seat);
  const target = orderedPlayers.find((player) => player.id === oldContinuation.effectTargetId);
  if (!target) return false;

  // The delayed root remains available to its deferred placement after an empty-deck draw.
  const retainedDiscard = kind === "overindulgence" || kind === "rations_depleted" ? [effectiveCard] : [];
  const drawDiscard = retainedDiscard.length ? oldDiscard.filter((card) => card.id !== rootId) : oldDiscard;
  const supplySize = oldDeck.length + drawDiscard.length;
  const optionalDrawCount = input.choice === "apply" && supplySize > 0 ? 1 : 0;
  if (nextHand.length !== oldHand.length + optionalDrawCount
    || !sameOrderedCards(nextHand.slice(0, oldHand.length), oldHand)) return false;
  const withdrawn = nextHand.slice(oldHand.length);
  let playedToJudgement = false;
  let discardAddition: Card[] = [];
  let harvestRoot: Parameters<typeof cultivationLogExtends>[2];
  let startSeat = actor.seat;
  let nextTargetId = target.id;
  let needsWindow = true;
  const nextEnvelope = parseCausalEnvelope(input.causalEnvelopeJson);

  if (kind === "lightning") {
    if (effectiveCard.kind !== "Lightning" || target.id !== actor.id || effect.targetId !== actor.id
      || effect.cardId !== rootId || oldJudgement.some((card) => card.kind === "Lightning")
      || nextEnvelope?.checkpoint.stage !== "JUDGEMENT" || nextEnvelope.frames.length !== 1
      || nextEnvelope.frames[0]?.origin.originSourceId !== actor.id
      || nextEnvelope.frames[0]?.current.currentSourceId !== actor.id
      || nextEnvelope.frames[0]?.current.resolvingPlayerId !== actor.id
      || canonicalJson(nextEnvelope.frames[0]?.current.currentTargetIds ?? null) !== canonicalJson([actor.id])) return false;
    needsWindow = false;
    playedToJudgement = true;
  } else if (kind === "harvest") {
    const choosers = orderedPlayers.map((player) => player.id);
    if (effectiveCard.kind !== "BumperHarvest" || target.id !== actor.id || effect.rootCardId !== rootId
      || typeof effect.rootEventId !== "string" || !effect.rootEventId || typeof effect.rootResolutionId !== "string"
      || !effect.rootResolutionId || canonicalJson(effect.chooserIds ?? null) !== canonicalJson(choosers)) return false;
    const revealCount = Math.min(choosers.length, supplySize - optionalDrawCount);
    needsWindow = revealCount > 0;
    if (!needsWindow) {
      if (input.causalEnvelopeJson !== room.causal_envelope_json) return false;
      discardAddition = [effectiveCard];
    }
    else {
      const nextEffect = stratagemRecord(nextContinuation?.effect);
      const harvest = stratagemRecord(nextEffect?.pending);
      const progress = stratagemRecord(harvest?.participantProgress);
      const causal = stratagemRecord(harvest?.causal);
      const negationCausal = stratagemRecord(nextContinuation?.causal);
      if (!harvest || !progress || !causal || !negationCausal || nextEffect?.kind !== "harvest_target"
        || !Array.isArray(harvest.revealed)) return false;
      const revealed = cardsFromJson(JSON.stringify(harvest.revealed));
      const participants = choosers.slice(0, revealCount);
      if (!revealed || revealed.length !== revealCount || harvest.kind !== "harvest" || harvest.sourceId !== actor.id
        || harvest.actorId !== participants[0] || harvest.resumePhase !== resumePhase
        || canonicalJson(harvest.remainingIds ?? null) !== canonicalJson(participants.slice(1))
        || canonicalJson(harvest.availableIds ?? null) !== canonicalJson(revealed.map((card) => card.id))
        || canonicalJson(harvest.choices ?? null) !== "[]"
        || canonicalJson(harvest.heldCards ?? null) !== canonicalJson([effectiveCard])
        || progress.version !== 2 || progress.rootEventId !== effect.rootEventId
        || progress.rootResolutionId !== effect.rootResolutionId || progress.rootCardId !== rootId
        || progress.currentParticipantId !== participants[0]
        || typeof causal.interactionId !== "string" || !causal.interactionId || typeof causal.frameId !== "string" || !causal.frameId
        || progress.interactionId !== causal.interactionId || progress.rootFrameId !== causal.frameId
        || negationCausal.interactionId !== causal.interactionId || negationCausal.parentFrameId !== causal.frameId
        || !nextEnvelope?.frames.some((frame) => frame.frameId === negationCausal.frameId && frame.parentFrameId === causal.frameId)
        || canonicalJson(progress.participants ?? null) !== canonicalJson(participants.map((playerId, index) => ({
          playerId, status: index === 0 ? "CURRENT" : "PENDING",
        })))
        || nextContinuation?.rootCardId !== rootId || nextContinuation.rootCardKind !== effectiveCard.kind
        || nextContinuation.rootEventId !== effect.rootEventId || nextContinuation.rootResolutionId !== effect.rootResolutionId) return false;
      nextTargetId = participants[0]!;
      startSeat = orderedPlayers[0]!.seat;
      withdrawn.push(...revealed);
      harvestRoot = { eventId: effect.rootEventId, resolutionId: effect.rootResolutionId, sourceId: actor.id,
        card: effectiveCard, interactionId: causal.interactionId, rootFrameId: causal.frameId };
    }
  } else {
    if (canonicalJson(nextContinuation?.effect ?? null) !== canonicalJson(effect)) return false;
    const savedResponse = stratagemRecord(effect.pending);
    const savedContinuation = stratagemRecord(savedResponse?.continuation);
    if (kind === "group") {
      if (!["BarbarianInvasion", "RainingArrows"].includes(effectiveCard.kind) || savedResponse?.kind !== "response"
        || savedResponse.actorId !== target.id || target.id !== orderedPlayers[1]?.id
        || savedContinuation?.kind !== "group" || savedContinuation.sourceId !== actor.id
        || savedContinuation.cardKind !== effectiveCard.kind || savedContinuation.resumePhase !== resumePhase
        || canonicalJson(savedContinuation.heldCards ?? null) !== canonicalJson([effectiveCard])
        || !savedContinuation.causal || canonicalJson(savedContinuation.causal) !== canonicalJson(nextContinuation?.causal ?? null)) return false;
    } else {
      if (!isCanonicalCultivationNegation(kind) || effectiveCard.kind !== cultivationNegationCardKinds[kind]
        || nextContinuation?.rootCardId !== rootId || nextContinuation.rootCardKind !== effectiveCard.kind) return false;
      if (kind === "draw_two" || kind === "oath") {
        if (target.id !== actor.id || kind === "draw_two" && effect.cardId !== rootId) return false;
      } else if (kind === "duel") {
        if (savedResponse?.kind !== "response" || savedResponse.actorId !== target.id
          || savedContinuation?.kind !== "duel" || savedContinuation.sourceId !== actor.id || savedContinuation.targetId !== target.id
          || !savedContinuation.causal || canonicalJson(savedContinuation.causal) !== canonicalJson(nextContinuation.causal ?? null)) return false;
      } else if (effect.targetId !== target.id || retainedDiscard.length && effect.cardId !== rootId) return false;
    }
  }

  if (!cultivationLogExtends(oldLog, newLog, harvestRoot)
    || !sameOrderedCards(nextJudgement, playedToJudgement ? [...oldJudgement, effectiveCard] : oldJudgement)) return false;
  // Draws drain the exact top of a nonempty deck before an optional reshuffle.
  // A reshuffled remainder may permute only the original draw-eligible discard.
  if (withdrawn.length <= oldDeck.length) {
    if (!sameOrderedCards([...withdrawn, ...nextDeck], oldDeck)
      || !sameOrderedCards(nextDiscard, [...oldDiscard, ...discardAddition])) return false;
  } else if (!sameOrderedCards(withdrawn.slice(0, oldDeck.length), oldDeck)
    || !sameCardMultiset([...withdrawn.slice(oldDeck.length), ...nextDeck], drawDiscard)
    || !sameOrderedCards(nextDiscard, [...retainedDiscard, ...discardAddition])) return false;

  if (!needsWindow) return input.phase === resumePhase && input.pendingJson === null;
  const causal = stratagemRecord(nextContinuation?.causal);
  const frame = nextEnvelope?.frames.find((candidate) => candidate.frameId === nextEnvelope.activeFrameId);
  return input.phase === "response" && nextPending?.kind === "negation_window" && nextContinuation?.kind === "negation"
    && typeof nextPending.windowId === "string" && nextPending.windowId.length > 0
    && Number.isSafeInteger(nextPending.openedAt) && Number.isSafeInteger(nextPending.deadline)
    && (nextPending.openedAt as number) <= input.observedAtMs && (nextPending.deadline as number) > input.observedAtMs
    && nextPending.startSeat === startSeat && nextPending.settlement === undefined
    && nextContinuation.sourceId === actor.id && nextContinuation.effectTargetId === nextTargetId
    && nextContinuation.resumePhase === resumePhase && nextContinuation.negated === false
    && nextContinuation.chainDepth === 0 && canonicalJson(nextContinuation.remainingIds ?? null) === "[]"
    && (held ? canonicalJson(nextContinuation.heldCards ?? null) === canonicalJson([effectiveCard])
      : nextContinuation.heldCards === undefined)
    && causal !== null && nextEnvelope?.interactionId === causal.interactionId
    && nextEnvelope?.activeFrameId === causal.frameId && nextEnvelope?.checkpoint.frameId === causal.frameId
    && nextEnvelope?.checkpoint.stage === "NEGATION" && frame?.current.currentSourceId === actor.id
    && canonicalJson(frame.current.currentTargetIds) === canonicalJson([nextTargetId])
    && canonicalJson(nextPending.causal ?? null) === canonicalJson(nextContinuation.causal ?? null)
    && canonicalJson(nextPending.seatOrderPlayerIds ?? null) === canonicalJson(orderedPlayers.map((player) => player.id));
}

function w05InfluencingAttackAllowed(snapshot: CanonicalSnapshot,
  input: CanonicalW05InfluencingAttackInput): boolean {
  const { room, players, work, scheduler } = snapshot;
  const actor = players.find((player) => player.id === input.actorId);
  const target = players.find((player) => player.id === input.targetId && player.alive === 1);
  const ordered = actor ? playersInTurnOrder(players, actor.seat) : [];
  const priority = actor ? sharedResponsePriority(players, actor.id, "INFLUENCING_ATTACK") : [];
  if (!actor || actor.hero !== "liu-bei" || actor.role !== "Lord" || !target
    || room.status !== "playing" || room.write_protocol !== 1
    || room.phase !== input.expectedPhase || !room.phase?.startsWith("play") || room.pending_json !== null
    || input.expectedPendingJson !== null || room.turn_seat !== input.expectedTurnSeat || actor.seat !== room.turn_seat
    || actor.alive !== 1 || room.turn_epoch !== input.expectedTurnEpoch || !Number.isSafeInteger(input.expectedTurnEpoch)
    || input.expectedTurnEpoch < 0 || actor.token_hash !== input.tokenHash || !/^[0-9a-f]{64}$/.test(input.tokenHash)
    || !Number.isSafeInteger(input.observedAtMs) || input.observedAtMs < 0
    || typeof input.actionRevision !== "string" || input.actionRevision.length < 1 || input.actionRevision.length > 512
    || !/^[0-9a-f-]{36}$/i.test(input.targetId) || actor.id === target.id
    || input.phase !== "response" || input.skillStateJson !== room.skill_state_json
    || snapshot.submissions.length !== 0 || snapshot.scratchCount !== 0
    || work.some((row) => row.status === "claimed")
    || scheduler !== null && scheduler.lease_until > input.observedAtMs
    || !["human", "test"].includes(actor.controller_type)
    || actor.is_test_player !== (actor.controller_type === "test" ? 1 : 0)
    || priority.length === 0 || priority.some((id) => !ordered.some((player) => player.id === id))) return false;

  const targetPlayers = playTargetPlayersFor(snapshot);
  const equipment = equipmentZoneFor(actor);
  let skillState: TurnHistoryState;
  try {
    const parsed: unknown = room.skill_state_json === null ? {} : JSON.parse(room.skill_state_json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    skillState = parsed as TurnHistoryState;
  } catch { return false; }
  const attackEquipment = equipment ? Object.values(equipment).filter((card): card is Card => Boolean(card)) : null;
  if (!targetPlayers || !equipment || !attackEquipment
    || !canDeclareAttack({ hero: actor.hero, alive: actor.alive, equipment: attackEquipment }, room.phase)
    || attackWasUsed(skillState, actor.id) && !canUseUnlimitedAttacks({ hero: actor.hero, equipment: attackEquipment })
    || !evaluatePlayTarget(targetPlayers, actor.id, target.id,
      { mode: "card", cardId: "influencing_attack", effectiveKind: "Attack" }).eligible) return false;

  const envelope = parseCausalEnvelope(input.causalEnvelopeJson);
  const frame = envelope?.frames.find((candidate) => candidate.frameId === envelope.activeFrameId);
  if (!envelope || !frame || envelope.frames.length !== 1 || envelope.presentationRevision !== 0
    || envelope.checkpoint.frameId !== frame.frameId || envelope.checkpoint.stage !== "FORCED_ACTION"
    || frame.stage !== "FORCED_ACTION" || frame.parentFrameId !== null
    || frame.origin.originSourceId !== actor.id || frame.origin.originEffect !== "influencing_attack"
    || canonicalJson(frame.origin.originalTargetIds) !== canonicalJson([target.id])
    || frame.current.currentSourceId !== actor.id || frame.current.currentEffect !== "influencing_attack"
    || canonicalJson(frame.current.currentTargetIds) !== canonicalJson([target.id])
    || frame.current.resolvingPlayerId !== null) return false;
  const causal = { interactionId: envelope.interactionId, frameId: frame.frameId };

  const pending = parsePending(input.pendingJson);
  const continuation = pending?.continuation as Record<string, unknown> | undefined;
  const response = continuation?.response as Record<string, unknown> | undefined;
  const requirement = response?.requirement as Record<string, unknown> | undefined;
  const responseContinuation = response?.continuation as Record<string, unknown> | undefined;
  if (pending?.kind !== "shared_response_window" || pending.version !== 1 || pending.requesterId !== actor.id
    || pending.targetId !== target.id || pending.round !== 1 || pending.settlement !== undefined
    || pending.openedAt !== input.observedAtMs || pending.deadline !== input.observedAtMs + SHARED_RESPONSE_WINDOW_MS
    || !/^[0-9a-f-]{36}$/i.test(pending.windowId)
    || canonicalJson(pending.eligiblePlayerIds) !== canonicalJson(priority)
    || canonicalJson(pending.priorityPlayerIds) !== canonicalJson(priority)
    || continuation?.mode !== "INFLUENCING_ATTACK"
    || canonicalJson(pending.causal ?? null) !== canonicalJson(causal)
    || response?.kind !== "response" || response.actorId !== actor.id || response.reason !== "Influencing Attack"
    || requirement?.kind !== "attack" || requirement.sourceId !== actor.id || requirement.actorId !== actor.id
    || responseContinuation?.kind !== "influencing_attack" || responseContinuation.sourceId !== actor.id
    || responseContinuation.targetId !== target.id || responseContinuation.resumePhase !== "play"
    || responseContinuation.sequenceStartCardId !== `influencing-${actor.id}-${target.id}`
    || responseContinuation.origin !== "triggered"
    || canonicalJson(response.causal ?? null) !== canonicalJson(causal)
    || canonicalJson(responseContinuation.causal ?? null) !== canonicalJson(causal)) return false;

  let oldLog: unknown;
  let nextLog: unknown;
  try {
    oldLog = room.log_json === null ? [] : JSON.parse(room.log_json);
    nextLog = JSON.parse(input.logJson);
  } catch { return false; }
  if (!Array.isArray(oldLog) || !Array.isArray(nextLog) || nextLog.length !== Math.min(oldLog.length + 1, 200)
    || canonicalJson(nextLog.slice(0, -1)) !== canonicalJson(oldLog.slice(-199))) return false;
  const entry = nextLog.at(-1);
  if (typeof entry !== "string" || !entry.startsWith("@event:")) return false;
  let event: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(entry.slice(7));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    event = parsed as Record<string, unknown>;
  } catch { return false; }
  const fact = event.publicFact as Record<string, unknown> | undefined;
  const factEffect = fact?.effect as Record<string, unknown> | undefined;
  const privateFields = new Set(["token", "tokenHash", "privateHandTransfer", "privateToPlayerId", "cardId", "cardIds"]);
  const containsPrivateField = (value: unknown): boolean => {
    if (!value || typeof value !== "object") return false;
    if (Array.isArray(value)) return value.some(containsPrivateField);
    return Object.entries(value).some(([key, nested]) => privateFields.has(key) || containsPrivateField(nested));
  };
  return typeof event.id === "string" && /^[0-9a-f-]{36}$/i.test(event.id)
    && event.message === `${actor.name} (Liu Bei) used Influencing.` && event.actorId === actor.id
    && event.importance === "essential" && !containsPrivateField(event)
    && fact?.semantics === "PROVEN" && fact.visibility === "PUBLIC"
    && fact.interactionId === envelope.interactionId && fact.frameId === frame.frameId
    && fact.category === "SKILL_USED" && fact.actorId === actor.id
    && canonicalJson(fact.affectedPlayerIds) === canonicalJson([target.id])
    && fact.label === "Influencing" && factEffect?.kind === "influencing_invocation";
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
  // Only these windows have a protected settlement path in this scope.
  const continuation = pending.continuation as Record<string, unknown> | undefined;
  const effect = continuation?.effect as Record<string, unknown> | undefined;
  if (input.kind === "w07_shared_submission" && continuation?.mode !== "INFLUENCING_ATTACK"
    && !(continuation?.mode === "ENTOURAGE_DODGE" && readCanonicalEntourageWindow(snapshot, pending))
    && !(continuation?.mode === "DYING_PEACH" && readCanonicalDyingWindow(snapshot))
    || input.kind === "w07_negation_submission" && effect?.kind !== "draw_two"
      && !readCanonicalOathWindow(snapshot, continuation as unknown as NegationContinuation)
      && !readCanonicalHarvestWindow(snapshot, continuation as unknown as NegationContinuation)
      && !readCanonicalTargetWindow(snapshot, continuation as unknown as NegationContinuation)
      && !readCanonicalBorrowedSwordWindow(snapshot, continuation as unknown as NegationContinuation)
      && !(effect?.kind === "judgement" && readCanonicalDelayedJudgementWindow(snapshot, continuation as unknown as NegationContinuation))
      && !readCanonicalDelayedPlacementWindow(snapshot, continuation as unknown as NegationContinuation)
    || snapshot.work.length !== 0 || snapshot.scheduler !== null) return false;
  const response = responseForCanonicalSubmission(pending, player);
  if (!response) return false;
  const choice = privateChoice(input.choice);
  if (!choice || choice.kind !== input.choice.kind) return false;
  if (choice.kind === "intent") {
    // The winning last-card Negation is suspended by the W09 settlement,
    // after the actual private submission and before the reopened window.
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

type CanonicalWindowPending = Record<string, unknown> & {
  kind: "shared_response_window" | "negation_window";
  windowId: string;
  openedAt: number;
  deadline: number;
  settlement?: unknown;
};

function canonicalWindowForClaim(snapshot: CanonicalSnapshot, input: CanonicalW08WindowClaimInput, allowWaiting = false): {
  pending: CanonicalWindowPending;
  tableKind: CanonicalSubmissionRow["table_kind"];
  participantIds: string[];
  order: string[];
  rows: CanonicalSubmissionRow[];
} | null {
  if (!Number.isSafeInteger(input.now) || input.now < 0
    || input.now > Number.MAX_SAFE_INTEGER - SHARED_RESPONSE_SETTLEMENT_LEASE_MS
    || input.leaseUntil !== input.now + SHARED_RESPONSE_SETTLEMENT_LEASE_MS
    || !/^[0-9a-f-]{36}$/i.test(input.claimId) || !/^[0-9a-f-]{36}$/i.test(input.windowId)) return null;
  const raw = parsePending(snapshot.room.pending_json);
  const pending = raw as CanonicalWindowPending | null;
  const shared = pending?.kind === "shared_response_window";
  const negation = pending?.kind === "negation_window";
  const continuation = pending?.continuation as Record<string, unknown> | undefined;
  const effect = continuation?.effect as Record<string, unknown> | undefined;
  if (shared && continuation?.mode !== "INFLUENCING_ATTACK"
    && !(continuation?.mode === "ENTOURAGE_DODGE" && readCanonicalEntourageWindow(snapshot, pending))
    && !(continuation?.mode === "DYING_PEACH" && readCanonicalDyingWindow(snapshot)) || negation && effect?.kind !== "draw_two"
    && !readCanonicalOathWindow(snapshot, continuation as unknown as NegationContinuation)
      && !readCanonicalHarvestWindow(snapshot, continuation as unknown as NegationContinuation)
    && !readCanonicalTargetWindow(snapshot, continuation as unknown as NegationContinuation)
    && !readCanonicalBorrowedSwordWindow(snapshot, continuation as unknown as NegationContinuation)
    && !(effect?.kind === "judgement" && readCanonicalDelayedJudgementWindow(snapshot, continuation as unknown as NegationContinuation))
      && !readCanonicalDelayedPlacementWindow(snapshot, continuation as unknown as NegationContinuation)
    || snapshot.work.length !== 0 || snapshot.scheduler !== null) return null;
  if (!pending || (!shared && !negation) || pending.windowId !== input.windowId || pending.settlement != null
    || snapshot.room.status !== "playing" || snapshot.room.write_protocol !== 1
    || !(shared ? ["response", "dying"].includes(snapshot.room.phase ?? "") : snapshot.room.phase === "response")
    || !Number.isSafeInteger(pending.openedAt) || !Number.isSafeInteger(pending.deadline)
    || pending.openedAt > input.now || pending.deadline <= pending.openedAt
    || !Array.isArray(shared ? pending.eligiblePlayerIds : pending.seatOrderPlayerIds)) return null;
  const declared = (shared ? pending.eligiblePlayerIds : pending.seatOrderPlayerIds) as unknown[];
  if (!declared.length || declared.length > snapshot.players.length || declared.some((id) => typeof id !== "string" || !id)
    || new Set(declared).size !== declared.length) return null;
  const participantIds = declared as string[];
  if (snapshot.protocol.kind !== "protected" || snapshot.protocol.control.lifecycle !== "active"
    || snapshot.protocol.control.scheduler_initialized !== 1 || snapshot.scratchCount !== 0
    || shared && !canonicalWindowPhysicalZonesAreUnique(snapshot)) return null;
  if (shared) {
    const priority = typeof pending.requesterId === "string"
      ? continuation?.mode === "DYING_PEACH"
        ? sharedResponsePriority(snapshot.players, pending.requesterId, "DYING_PEACH", snapshot.room.turn_seat ?? undefined)
        : sharedResponsePriority(snapshot.players, pending.requesterId,
          continuation?.mode === "ENTOURAGE_DODGE" ? "ENTOURAGE_DODGE" : "INFLUENCING_ATTACK") : [];
    if (canonicalJson(participantIds) !== canonicalJson(priority)
      || canonicalJson(pending.priorityPlayerIds) !== canonicalJson(priority)) return null;
  } else {
    if (!Number.isSafeInteger(pending.startSeat)) return null;
    const seated = snapshot.players.filter(player => player.seat >= 0 && player.alive === 1).sort((a,b) => a.seat-b.seat);
    const exact = seated.findIndex(player => player.seat === pending.startSeat);
    const following = seated.findIndex(player => player.seat > (pending.startSeat as number));
    const start = exact >= 0 ? exact : following >= 0 ? following : 0;
    const order = [...seated.slice(start), ...seated.slice(0,start)].map(player => player.id);
    if (canonicalJson(participantIds) !== canonicalJson(order)) return null;
  }
  if (participantIds.some((id) => !snapshot.players.some((player) => player.id === id && player.seat >= 0 && player.alive === 1))) return null;
  const rows = snapshot.submissions.filter((row) => row.table_kind === (shared ? "shared" : "negation")
    && row.room_id === snapshot.room.id && row.window_id === input.windowId);
  if (snapshot.submissions.some((row) => row.table_kind !== (shared ? "shared" : "negation")
    || row.room_id !== snapshot.room.id || row.window_id !== input.windowId)) return null;
  const byPlayer = new Map<string, CanonicalSubmissionRow>();
  for (const row of rows) {
    if (!participantIds.includes(row.player_id) || byPlayer.has(row.player_id)
      || !Number.isSafeInteger(row.created_at) || row.created_at < pending.openedAt
      || row.created_at >= pending.deadline || row.created_at > input.now
      || !parsePrivateWindowSubmission(row.submission_json)) return null;
    byPlayer.set(row.player_id, row);
  }
  // The shared policy checks the living participant set; Negation requires a
  // nonempty captured order and every captured participant to have submitted.
  const readyIds = shared ? participantIds.filter((id) => snapshot.players.some((player) => player.id === id && player.alive === 1))
    : participantIds;
  if (!allowWaiting && pending.deadline > input.now && (readyIds.length === 0 || readyIds.some((id) => !byPlayer.has(id)))) return null;
  const workActive = snapshot.work.some((row) => row.status === "claimed" || row.status === "pending"
    || row.status === "running");
  if (workActive || snapshot.scheduler?.lease_token !== null && snapshot.scheduler !== null
    && snapshot.scheduler.lease_until > input.now) return null;
  return { pending, tableKind: shared ? "shared" : "negation", participantIds,
    order: (shared ? pending.priorityPlayerIds : pending.seatOrderPlayerIds) as string[], rows };
}

function canonicalWindowWinner(snapshot: CanonicalSnapshot, window: NonNullable<ReturnType<typeof canonicalWindowForClaim>>) {
  for (const playerId of window.order) {
    const row = window.rows.find((candidate) => candidate.player_id === playerId);
    const saved = row ? parsePrivateWindowSubmission(row.submission_json) : null;
    if (!saved || saved.kind !== "intent") continue;
    const actor = snapshot.players.find((candidate) => candidate.id === playerId && candidate.alive === 1);
    const response = actor ? responseForCanonicalSubmission(window.pending, actor) : null;
    const context = actor ? responseContextFor(snapshot, actor.id) : null;
    if (!actor || !response || !context) continue;
    const decision = responseDecisionFor(response, context);
    const option = decision?.options.find((candidate) => candidate.providerId === saved.providerId
      && (candidate.selection === null ? saved.cardIds.length === 0
        : saved.cardIds.length >= candidate.selection.min && saved.cardIds.length <= candidate.selection.max
          && saved.cardIds.every((id) => candidate.selection?.eligibleCardIds.includes(id))));
    if (!option) continue;
    const execution = resolveResponseDecision(response, context, saved.providerId, { cardIds: saved.cardIds });
    if (execution?.status !== "satisfied" || !execution.consumeCardIds?.length
      || execution.consumeCardIds.length !== saved.cardIds.length
      || execution.consumeCardIds.some((id, index) => id !== saved.cardIds[index])) continue;
    return { playerId: actor.id, providerId: saved.providerId, cardIds: [...saved.cardIds], pending: response, execution };
  }
  return null;
}

function derivedWindowEventId(claimId: string, mask: number): string {
  const last = Number.parseInt(claimId.at(-1) ?? "0", 16);
  return `${claimId.slice(0, -1)}${(last ^ mask).toString(16)}`;
}

function claimedW09Window(snapshot: CanonicalSnapshot, windowId: string, claimId: string, now: number) {
  if (!Number.isSafeInteger(now) || now < 0 || now > Number.MAX_SAFE_INTEGER - SHARED_RESPONSE_SETTLEMENT_LEASE_MS
    || !/^[0-9a-f-]{36}$/i.test(windowId) || !/^[0-9a-f-]{36}$/i.test(claimId)
    || snapshot.scratchCount !== 0 || snapshot.room.status !== "playing" || snapshot.room.phase !== "resolving") return null;
  const pending = parsePending(snapshot.room.pending_json) as CanonicalWindowPending | null;
  const settlement = pending?.settlement as Record<string, unknown> | undefined;
  if (!pending || pending.windowId !== windowId || settlement?.state !== "CLAIMED"
    || settlement.claimId !== claimId || !Number.isSafeInteger(settlement.leaseUntil)
    || (settlement.leaseUntil as number) <= now || Object.keys(settlement).sort().join(",") !== "claimId,leaseUntil,state") return null;
  const openPending = { ...pending };
  delete openPending.settlement;
  const openSnapshot: CanonicalSnapshot = { ...snapshot,
    room: { ...snapshot.room, phase: (openPending.continuation as Record<string, unknown> | undefined)?.mode === "DYING_PEACH" ? "dying" : "response", pending_json: JSON.stringify(openPending) } };
  const claimProbe: CanonicalW08WindowClaimInput = { kind: "w08_window_claim", windowId, claimId, now,
    leaseUntil: now + SHARED_RESPONSE_SETTLEMENT_LEASE_MS, claimedPendingJson: "" };
  const window = canonicalWindowForClaim(openSnapshot, claimProbe);
  if (!window || !canonicalClaimMaterialIsCurrent(snapshot, { ...window, openedAt: pending.openedAt, deadline: pending.deadline },
    settlement.leaseUntil as number, now, SHARED_RESPONSE_SETTLEMENT_LEASE_MS)) return null;
  return { pending, openSnapshot, window };
}

function sharedInfluencingWinnerOperation(snapshot: CanonicalSnapshot, context: NonNullable<ReturnType<typeof claimedW09Window>>,
  windowId: string, claimId: string, now: number): CanonicalW09WindowSettleInput | null {
  const { pending, openSnapshot, window } = context;
  if (pending.kind !== "shared_response_window") return null;
  const domain = pending.continuation as Record<string, unknown> | undefined;
  const domainResponse = domain?.response as Record<string, unknown> | undefined;
  const domainAttack = domainResponse?.continuation as Record<string, unknown> | undefined;
  if (domain?.mode !== "INFLUENCING_ATTACK" || domainResponse?.kind !== "response"
    || domainAttack?.kind !== "influencing_attack" || domainAttack.sourceId !== pending.requesterId
    || domainAttack.targetId !== pending.targetId) return null;

  const winner = canonicalWindowWinner(openSnapshot, window);
  if (!winner) return null;
  // Keep this first canonical settlement slice deliberately narrow. The real
  // response resolver has already selected the exact legal intent; only a
  // single physical Attack is lowered here. Other response providers remain
  // fail-closed until their own typed effect proofs are in this contract.
  if (winner.providerId !== "card" || winner.execution.providerId !== "card"
    || winner.execution.satisfies !== "attack" || winner.execution.playedAs !== undefined
    || winner.cardIds.length !== 1 || winner.execution.consumeCardIds?.length !== 1
    || winner.execution.consumeCardIds[0] !== winner.cardIds[0]) return null;
  const actor = openSnapshot.players.find((player) => player.id === winner.playerId && player.alive === 1);
  const source = openSnapshot.players.find((player) => player.id === pending.requesterId && player.alive === 1);
  const target = openSnapshot.players.find((player) => player.id === pending.targetId && player.alive === 1);
  const hand = actor ? cardsFromJson(actor.hand_json) : null;
  const oldDiscard = cardsFromJson(snapshot.room.discard_json);
  const deck = cardsFromJson(snapshot.room.deck_json);
  const sourceEquipment = source ? equipmentZoneFor(source) : null;
  const targetEquipment = target ? equipmentZoneFor(target) : null;
  const selected = hand?.find((card) => card.id === winner.cardIds[0]);
  if (!actor || !source || !target || !hand || !oldDiscard || !deck || !sourceEquipment || !targetEquipment
    || !selected || !isAttackCard(selected)) return null;

  // These are the only registered attack_targeted trigger capabilities. The
  // canonical W09 leaf does not yet carry their nested user choices, so refuse
  // to consume a paid Attack when one would open that additional obligation.
  const sourceEquipmentCards = Object.values(sourceEquipment).filter((card): card is Card => Boolean(card));
  const targetEquipmentCards = Object.values(targetEquipment).filter((card): card is Card => Boolean(card));
  if (source.hero === "ma-chao" || target.hero === "daqiao"
    || sourceEquipmentCards.some((card) => card.kind === "YinYangSwords")
    || resolvePassiveAttackModifiers({ targetEquipment: targetEquipmentCards,
      sourceEquipment: sourceEquipmentCards, attack: selected })?.prevented) return null;
  const currentTriggers = getTriggeredEffects({ event: "attack_targeted", sourceId: source.id,
    hero: source.hero, sourceEquipment: sourceEquipmentCards, sourceHand: cardsFromJson(source.hand_json) ?? [],
    targetId: target.id, targetHero: target.hero, targetHand: cardsFromJson(target.hand_json) ?? [],
    targetEquipment: targetEquipmentCards });
  if (currentTriggers.length > 0) return null;

  let priorSkillState: TurnHistoryState;
  try {
    const parsed: unknown = snapshot.room.skill_state_json === null ? {} : JSON.parse(snapshot.room.skill_state_json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    priorSkillState = parsed as TurnHistoryState;
  } catch { return null; }
  const skillState = snapshot.room.turn_seat === source.seat
    ? JSON.stringify(recordAttackForTurn(priorSkillState, source.id, source.id))
    : snapshot.room.skill_state_json;

  const barrierEventId = derivedWindowEventId(claimId, 1);
  const interactionId = derivedWindowEventId(claimId, 2);
  const frameId = derivedWindowEventId(claimId, 3);
  const checkpointId = derivedWindowEventId(claimId, 4);
  let oldLog: unknown;
  try { oldLog = snapshot.room.log_json === null ? [] : JSON.parse(snapshot.room.log_json); } catch { return null; }
  if (!Array.isArray(oldLog) || oldLog.some((entry) => typeof entry !== "string")) return null;
  for (const entry of oldLog as string[]) {
    if (!/^@(event|card|cards|history):/.test(entry)) continue;
    try {
      const record: unknown = JSON.parse(entry.slice(entry.indexOf(":") + 1));
      if (record && typeof record === "object" && !Array.isArray(record)
        && [(record as Record<string, unknown>).id].some((id) => id === claimId || id === barrierEventId)) return null;
    } catch { return null; }
  }
  const causal = { interactionId, frameId };
  const causalEnvelope = { version: 1 as const, interactionId,
    frames: [{ frameId, parentFrameId: null, stage: "ATTACK_RESPONSE" as const,
      origin: { originSourceId: source.id, originEffect: "triggered", originalTargetIds: [target.id] },
      current: { currentSourceId: source.id, currentEffect: "triggered", currentTargetIds: [target.id], resolvingPlayerId: target.id } }],
    activeFrameId: frameId, checkpoint: { checkpointId, frameId, stage: "ATTACK_RESPONSE" as const },
    presentationRevision: 0 };
  const resumePhase = playPhaseAfterAttack({ hero: source.hero, equipment: sourceEquipmentCards });
  const ignoresArmor = sourceEquipmentCards.some((card) => card.kind === "BlueSteelSword");
  const dodgeCount = source.hero === "lü-bu" ? 2 : 1;
  const message = `${actor.name} provided Attack for ${source.name} using Influencing against ${target.name}.`;
  const contribution = { semantics: "PROVEN" as const, eventId: claimId, windowId,
    mode: "INFLUENCING_ATTACK" as const, actorId: actor.id, requesterId: source.id, targetId: target.id,
    cardIds: [selected.id], effectiveKind: "Attack" as const, message };
  const committedIdentity = { interactionId, rootFrameId: frameId, checkpointId, presentationRevision: 0 };
  const publicFact = { semantics: "PROVEN" as const, visibility: "PUBLIC" as const, interactionId, frameId,
    category: "CARD_PLAYED" as const, rootEventId: claimId, actorId: actor.id, affectedPlayerIds: [target.id],
    label: "Attack", outcomeLabel: message, effect: { kind: "card_play", label: "Attack" }, committedIdentity };
  const playedEvent = { id: claimId, player: actor.name, target: target.name, card: selected, action: "play",
    presentation: true, resolutionId: claimId, importance: "essential", actorId: actor.id,
    sharedResponseContribution: contribution, publicFact };
  const withAttack = appendSequencedLogRecord(oldLog as string[], "@card:", playedEvent);
  const nextLog = appendSequencedLogRecord(withAttack, "@event:", { id: barrierEventId,
    message: `${target.name} must respond to ${source.name}'s Influencing Attack.`, resolutionId: claimId,
    importance: "informational" });
  const responsePending: ResponsePending = { kind: "response", actorId: target.id,
    requirement: { kind: "dodge", sourceId: source.id, targetId: target.id, count: dodgeCount,
      attack: { cardId: selected.id, suit: selected.suit, ignoresArmor } },
    reason: "Respond to Attack: play Dodge or use an eligible Dodge alternative, or skip and take 1 damage",
    deadline: 0, readyAfterEventId: barrierEventId, causal,
    continuation: { kind: "attack", sourceId: source.id, targetId: target.id, resumePhase,
      resumePlayerId: source.id, sequenceStartCardId: selected.id, rootEventId: claimId, origin: "triggered",
      damageCards: [selected], requiredDodgeCount: dodgeCount, causal,
      ...(ignoresArmor ? { ignoresArmor: true } : {}), physicalCardId: selected.id, physicalSuit: selected.suit } };
  return { kind: "w09_window_settle", windowId, claimId, now, transitionKind: "shared_attack_winner",
    phase: "response", pendingJson: JSON.stringify(responsePending), deckJson: snapshot.room.deck_json,
    discardJson: JSON.stringify([...oldDiscard, selected]), logJson: JSON.stringify(nextLog),
    skillStateJson: skillState, causalEnvelopeJson: JSON.stringify(causalEnvelope),
    playerChanges: [{ playerId: actor.id, handJson: JSON.stringify(hand.filter((card) => card.id !== selected.id)) }] };
}

export async function buildCanonicalW09SharedWindowSettleInput(snapshot: CanonicalSnapshot, windowId: string,
  claimId: string, now: number): Promise<CanonicalW09WindowSettleInput | null> {
  const context = claimedW09Window(snapshot, windowId, claimId, now);
  if (!context || context.pending.kind !== "shared_response_window") return null;
  if ((context.pending.continuation as Record<string, unknown> | undefined)?.mode === "DYING_PEACH") {
    const { buildCanonicalSharedDyingSettlement } = await import("../route");
    return buildCanonicalSharedDyingSettlement(snapshot, windowId, claimId, now);
  }
  const domain = context.pending.continuation as Record<string, unknown> | undefined;
  if (domain?.mode === "ENTOURAGE_DODGE") {
    const { buildCanonicalEntourageSettlement } = await import("../route");
    return buildCanonicalEntourageSettlement(snapshot, windowId, claimId, now,
      canonicalWindowWinner(context.openSnapshot, context.window));
  }
  const response = domain?.response as Record<string, unknown> | undefined;
  const attack = response?.continuation as Record<string, unknown> | undefined;
  if (domain?.mode !== "INFLUENCING_ATTACK" || response?.kind !== "response"
    || attack?.kind !== "influencing_attack" || attack.sourceId !== context.pending.requesterId
    || attack.targetId !== context.pending.targetId) return null;
  const winner = canonicalWindowWinner(context.openSnapshot, context.window);
  if (winner) return sharedInfluencingWinnerOperation(snapshot, context, windowId, claimId, now);
  const currentLog = snapshot.room.log_json === null ? [] : (() => {
    try { return JSON.parse(snapshot.room.log_json) as unknown; } catch { return null; }
  })();
  if (!Array.isArray(currentLog) || currentLog.some((entry) => typeof entry !== "string")) return null;
  const barrier = derivedWindowEventId(claimId, 1);
  if ((currentLog as string[]).some((entry) => {
    if (!/^@(event|card|cards|history):/.test(entry)) return false;
    try { const value: unknown = JSON.parse(entry.slice(entry.indexOf(":") + 1));
      return Boolean(value && typeof value === "object" && !Array.isArray(value)
        && [(value as Record<string, unknown>).id].some((id) => id === claimId || id === barrier));
    } catch { return true; }
  })) return null;
  const noWinnerLog = appendSequencedLogRecord(currentLog as string[], "@event:", {
    id: claimId, message: "No Attack was provided with Influencing.", importance: "informational",
  });
  return { kind: "w09_window_settle", windowId, claimId, now, transitionKind: "shared_no_winner",
    phase: "play", pendingJson: null, deckJson: snapshot.room.deck_json, discardJson: snapshot.room.discard_json,
    logJson: JSON.stringify(noWinnerLog), skillStateJson: snapshot.room.skill_state_json,
    causalEnvelopeJson: snapshot.room.causal_envelope_json, playerChanges: [] };
}

const CANONICAL_NEGATION_WINDOW_MS = 8_000;

function negationEffectLabel(continuation: NegationContinuation): string {
  return continuation.effect.kind === "harvest" || continuation.effect.kind === "harvest_target"
    ? "BumperHarvest" : continuation.cardName;
}

function canonicalNegationWindowEnvelope(envelope: ReturnType<typeof parseCausalEnvelope>, continuation: NegationContinuation,
  resolvingPlayerId: string | null, checkpointId: string) {
  const causal = continuation.causal;
  if (!envelope || !causal || envelope.interactionId !== causal.interactionId || envelope.activeFrameId !== causal.frameId
    || !envelope.frames.some((frame) => frame.frameId === causal.frameId)) return null;
  const advanced = advanceCausalSemanticCheckpoint(envelope, causal.frameId, { stage: "NEGATION",
    current: { currentSourceId: continuation.sourceId, currentEffect: negationEffectLabel(continuation),
      currentTargetIds: [continuation.effectTargetId], resolvingPlayerId } });
  return advanced ? { ...advanced, checkpoint: { ...advanced.checkpoint, checkpointId } } : null;
}

export function canonicalNegationWinnerWait(snapshot: CanonicalSnapshot, windowId: string, claimId: string, now: number): boolean {
  if (snapshot.protocol.kind !== "protected" || snapshot.room.status !== "playing" || snapshot.room.phase !== "response"
    || !Number.isSafeInteger(now) || now < 0) return false;
  const pending = parsePending(snapshot.room.pending_json) as NegationWindowPending | null;
  const continuation = pending?.continuation;
  const actor = continuation?.latestNegationPlayerId
    ? snapshot.players.find((player) => player.id === continuation.latestNegationPlayerId && player.alive === 1) : null;
  const hand = actor ? cardsFromJson(actor.hand_json) : null;
  const discard = cardsFromJson(snapshot.room.discard_json);
  const envelope = parseCausalEnvelope(snapshot.room.causal_envelope_json);
  const causal = continuation?.causal;
  if (!pending || pending.kind !== "negation_window" || pending.windowId !== derivedWindowEventId(claimId, 3)
    || pending.openedAt > now || pending.deadline !== pending.openedAt + CANONICAL_NEGATION_WINDOW_MS
    || pending.settlement !== undefined || !continuation || continuation.kind !== "negation"
    || continuation.effect.kind !== "draw_two" || continuation.negated !== true
    || continuation.cardName !== cardDefinition("DrawTwo").name || continuation.chainDepth !== undefined && continuation.chainDepth < 1
    || !actor || !hand || !discard || typeof continuation.latestNegationCardId !== "string"
    || hand.some((card) => card.id === continuation.latestNegationCardId)
    || discard.filter((card) => card.id === continuation.latestNegationCardId).length !== 1
    || !causal || !envelope || envelope.interactionId !== causal.interactionId || envelope.activeFrameId !== causal.frameId
    || envelope.checkpoint.frameId !== causal.frameId || envelope.checkpoint.stage !== "NEGATION") return false;
  const frame = envelope.frames.find((candidate) => candidate.frameId === causal.frameId);
  if (!frame || frame.stage !== "NEGATION" || frame.current.resolvingPlayerId !== null
    || frame.current.currentSourceId !== continuation.sourceId
    || canonicalJson(frame.current.currentTargetIds) !== canonicalJson([continuation.effectTargetId])) return false;
  const alive = snapshot.players.filter((player) => player.seat >= 0 && player.alive === 1);
  if (!alive.some((player) => player.seat === pending.startSeat)) return false;
  const expectedOrder = playersInTurnOrder(alive, pending.startSeat).map((player) => player.id);
  if (canonicalJson(pending.seatOrderPlayerIds) !== canonicalJson(expectedOrder)) return false;
  const log = snapshot.room.log_json === null ? [] : (() => {
    try { return JSON.parse(snapshot.room.log_json) as unknown; } catch { return null; }
  })();
  if (!Array.isArray(log)) return false;
  return log.some((entry) => {
    if (typeof entry !== "string" || !entry.startsWith("@event:")) return false;
    try {
      const event: unknown = JSON.parse(entry.slice(7));
      if (!event || typeof event !== "object" || Array.isArray(event)) return false;
      const value = event as Record<string, unknown>;
      const factValue = value.publicFact;
      const fact = factValue && typeof factValue === "object" && !Array.isArray(factValue)
        ? factValue as Record<string, unknown> : null;
      const effectValue = fact?.effect;
      const effect = effectValue && typeof effectValue === "object" && !Array.isArray(effectValue)
        ? effectValue as Record<string, unknown> : null;
      return value.id === claimId && value.actorId === actor.id
        && fact !== null && fact.semantics === "PROVEN" && fact.visibility === "PUBLIC"
        && fact.category === "EFFECT_CANCELLED" && fact.actorId === actor.id
        && fact.interactionId === causal.interactionId && fact.frameId === causal.frameId
        && effect !== null && effect.kind === "cancel_effect" && effect.label === continuation.cardName;
    } catch { return false; }
  });
}

function buildCanonicalW09NegationWinnerSettleInput(snapshot: CanonicalSnapshot,
  context: NonNullable<ReturnType<typeof claimedW09Window>>, windowId: string, claimId: string, now: number): CanonicalW09WindowSettleInput | null {
  if (context.pending.kind !== "negation_window") return null;
  const continuation = context.pending.continuation as NegationContinuation | undefined;
  const oath = continuation ? readCanonicalOathWindow(snapshot, continuation) : null;
  const harvest = continuation ? readCanonicalHarvestWindow(snapshot, continuation) : null;
  const targetChoice = continuation ? readCanonicalTargetWindow(snapshot, continuation) ?? readCanonicalBorrowedSwordWindow(snapshot, continuation) : null;
  if (!continuation || continuation.kind !== "negation"
    || continuation.effect.kind !== "draw_two" && continuation.effect.kind !== "judgement"
      && !readCanonicalDelayedPlacementWindow(snapshot, continuation) && !oath && !harvest && !targetChoice) return null;
  const sourceCardId = oath?.root.id ?? harvest?.held.id ?? targetChoice?.root.id ?? ("cardId" in continuation.effect ? continuation.effect.cardId : null);
  const winner = canonicalWindowWinner(context.openSnapshot, context.window);
  const delayed = continuation?.effect.kind === "judgement" ? readCanonicalDelayedJudgementWindow(snapshot, continuation) : null;
  if ((continuation.effect.kind === "judgement" && !delayed)
    || continuation.effect.kind === "draw_two" && continuation.cardName !== cardDefinition("DrawTwo").name || typeof continuation.sourceId !== "string"
    || continuation.effectTargetId !== continuation.sourceId
      && !readCanonicalDelayedPlacementWindow(snapshot, continuation) && !harvest && !targetChoice || typeof sourceCardId !== "string"
    || continuation.negated !== false && continuation.negated !== true || !winner || winner.providerId !== "negation_card"
    || winner.execution.providerId !== "negation_card" || winner.execution.satisfies !== "negate"
    || winner.cardIds.length !== 1 || winner.execution.consumeCardIds?.length !== 1
    || winner.execution.consumeCardIds[0] !== winner.cardIds[0] || !harvest && !targetChoice && continuation.heldCards?.length) return null;
  const actor = context.openSnapshot.players.find((player) => player.id === winner.playerId && player.alive === 1);
  const hand = actor ? cardsFromJson(actor.hand_json) : null;
  const deck = cardsFromJson(snapshot.room.deck_json);
  const discard = cardsFromJson(snapshot.room.discard_json);
  const selected = hand?.find((card) => card.id === winner.cardIds[0]);

  if (!actor || !hand || !deck || !discard || !selected || selected.kind !== "Negation"
    || hand.filter((card) => card.id === selected.id).length !== 1
    || deck.some((card) => card.id === selected.id) || discard.some((card) => card.id === selected.id)
    || (!delayed && !harvest && !targetChoice && discard.filter((card) => card.id === sourceCardId).length !== 1)) return null;
  const oldLog = snapshot.room.log_json === null ? [] : (() => {
    try { return JSON.parse(snapshot.room.log_json) as unknown; } catch { return null; }
  })();
  const cardEventId = derivedWindowEventId(claimId, 1);
  const historyEventId = derivedWindowEventId(claimId, 2);
  const nextWindowId = derivedWindowEventId(claimId, 3);
  const winnerCheckpointId = derivedWindowEventId(claimId, 4);
  const reopenedCheckpointId = derivedWindowEventId(claimId, 5);
  const eventIds = [claimId, cardEventId, historyEventId,
    ...(oath && actor?.hero === "lu-xun" && hand?.length === 1 ? [derivedWindowEventId(claimId, 6)] : [])];
  if (!Array.isArray(oldLog) || oldLog.some((entry) => typeof entry !== "string")
    || new Set([...eventIds, nextWindowId, winnerCheckpointId, reopenedCheckpointId]).size !== eventIds.length + 3
    || nextWindowId === windowId
    || (oldLog as string[]).some((entry) => {
      if (!/^@(event|card|cards|history):/.test(entry)) return false;
      try {
        const value: unknown = JSON.parse(entry.slice(entry.indexOf(":") + 1));
        return Boolean(value && typeof value === "object" && !Array.isArray(value)
          && eventIds.includes(String((value as Record<string, unknown>).id ?? "")));
      } catch { return true; }
    })) return null;

  const envelope = parseCausalEnvelope(snapshot.room.causal_envelope_json);
  const winnerEnvelope = canonicalNegationWindowEnvelope(envelope, continuation, actor.id, winnerCheckpointId);
  const causal = continuation.causal;
  if (!winnerEnvelope || !causal) return null;
  const frame = winnerEnvelope.frames.find((candidate) => candidate.frameId === causal.frameId);
  if (!frame || frame.stage !== "NEGATION" || frame.current.resolvingPlayerId !== actor.id) return null;
  const appliedNegation = applySuccessfulNegation(continuation, { id: actor.id, name: actor.name }, [selected], winnerEnvelope, cardEventId);
  // The protected W09 batch puts the winning Negation directly in discard.
  // Only the Harvest root remains held across the reopened window.
  const transitioned = harvest || targetChoice
    ? { ...appliedNegation, heldCards: [harvest?.held ?? targetChoice!.root] } : appliedNegation;
  if (transitioned.negated === continuation.negated || transitioned.latestNegationPlayerId !== actor.id
    || transitioned.latestNegationCardId !== selected.id) return null;
  const nextEnvelope = canonicalNegationWindowEnvelope(winnerEnvelope, transitioned, null, reopenedCheckpointId);
  if (!nextEnvelope) return null;
  const startSeat = nextAliveSeat(context.openSnapshot.players, actor.seat);
  const seatOrderPlayerIds = playersInTurnOrder(context.openSnapshot.players, startSeat).map((player) => player.id);
  if (!seatOrderPlayerIds.length || !Number.isSafeInteger(now)
    || now > Number.MAX_SAFE_INTEGER - CANONICAL_NEGATION_WINDOW_MS) return null;
  const nextPending: NegationWindowPending = { kind: "negation_window", windowId: nextWindowId,
    openedAt: now, deadline: now + CANONICAL_NEGATION_WINDOW_MS, startSeat, seatOrderPlayerIds,
    continuation: { ...transitioned, remainingIds: [] }, ...(transitioned.causal ? { causal: transitioned.causal } : {}) };
  const roots = winnerEnvelope.frames.filter((candidate) => candidate.parentFrameId === null);
  const committedIdentity = roots.length === 1 ? { interactionId: winnerEnvelope.interactionId,
    rootFrameId: roots[0]!.frameId, checkpointId: winnerEnvelope.checkpoint.checkpointId,
    presentationRevision: winnerEnvelope.presentationRevision } : undefined;
  const cardPublicFact = { semantics: "PROVEN" as const, visibility: "PUBLIC" as const,
    interactionId: causal.interactionId, frameId: causal.frameId, category: "CARD_PLAYED" as const,
    ...(continuation.rootEventId ? { rootEventId: continuation.rootEventId } : {}), actorId: actor.id,
    affectedPlayerIds: [actor.id], label: "Negation", effect: { kind: "card_play", label: "Negation" },
    ...(committedIdentity ? { committedIdentity } : {}) };
  const counterFact = { semantics: "PROVEN" as const, visibility: "PUBLIC" as const,
    interactionId: causal.interactionId, frameId: causal.frameId,
    category: continuation.negated ? "EFFECT_RESTORED" as const : "EFFECT_CANCELLED" as const,
    ...(continuation.rootEventId ? { rootEventId: continuation.rootEventId } : {}), actorId: actor.id,
    affectedPlayerIds: [continuation.effectTargetId], label: "Negation",
    effect: { kind: continuation.negated ? "restore_effect" : "cancel_effect", label: continuation.cardName },
    ...(committedIdentity ? { committedIdentity } : {}) };
  let nextLog = appendSequencedLogRecord(oldLog as string[], "@card:", { id: cardEventId, player: actor.name,
    target: actor.name, card: selected, action: "play", presentation: true,
    resolutionId: continuation.rootResolutionId ?? continuation.resolutionId ?? claimId,
    importance: "essential", actorId: actor.id, publicFact: cardPublicFact });
  const negationAction = "plays Negation";
  const counterMessage = `${actor.name} ${negationAction} ${continuation.negated ? "to restore" : "to cancel"} ${continuation.cardName}'s effect.`;
  nextLog = appendSequencedLogRecord(nextLog, "@event:", { id: claimId, message: counterMessage,
    resolutionId: continuation.rootResolutionId ?? continuation.resolutionId ?? claimId,
    importance: "essential", finalResult: true, actorId: actor.id, publicFact: counterFact });
  nextLog = appendSequencedLogRecord(nextLog, "@history:", { id: historyEventId,
    message: `New Negation window opens for ${transitioned.responseTarget ?? transitioned.cardName}.`, presentation: false });
  return { kind: "w09_window_settle", windowId, claimId, now, transitionKind: "negation_winner",
    phase: "response", pendingJson: JSON.stringify(nextPending), deckJson: snapshot.room.deck_json,
    discardJson: JSON.stringify([...discard, selected]), logJson: JSON.stringify(nextLog),
    skillStateJson: snapshot.room.skill_state_json, causalEnvelopeJson: JSON.stringify(nextEnvelope),
    playerChanges: [{ playerId: actor.id, handJson: JSON.stringify(hand.filter((card) => card.id !== selected.id)) }] };
}

function canonicalDrawTwoCards(deck: Card[], discard: Card[], claimId: string) {
  let nextDeck = [...deck];
  let nextDiscard = [...discard];
  let shuffled = false;
  const drawn: Card[] = [];
  let seed = 0x811c9dc5;
  for (const character of claimId) seed = Math.imul(seed ^ character.charCodeAt(0), 0x01000193) >>> 0;
  if (seed === 0) seed = 0x9e3779b9;
  while (drawn.length < 2) {
    if (nextDeck.length === 0) {
      if (nextDiscard.length === 0) break;
      nextDeck = [...nextDiscard];
      nextDiscard = [];
      shuffled = true;
      for (let index = nextDeck.length - 1; index > 0; index -= 1) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        seed >>>= 0;
        const selected = seed % (index + 1);
        [nextDeck[index], nextDeck[selected]] = [nextDeck[selected]!, nextDeck[index]!];
      }
    }
    const card = nextDeck.shift();
    if (card) drawn.push(card);
  }
  return { deck: nextDeck, discard: nextDiscard, drawn, shuffled };
}

export function buildCanonicalW09NegationNoWinnerSettleInput(snapshot: CanonicalSnapshot, windowId: string,
  claimId: string, now: number): CanonicalW09WindowSettleInput | null {
  const context = claimedW09Window(snapshot, windowId, claimId, now);
  if (!context || context.pending.kind !== "negation_window"
    || canonicalWindowWinner(context.openSnapshot, context.window) !== null) return null;
  const continuation = context.pending.continuation as NegationContinuation | undefined;
  if (!continuation || continuation.kind !== "negation" || continuation.effect?.kind !== "draw_two"
    || continuation.negated !== false && continuation.negated !== true || continuation.resumePhase !== "play"
    || typeof continuation.sourceId !== "string" || continuation.effectTargetId !== continuation.sourceId
    || typeof continuation.effect.cardId !== "string" || !continuation.effect.cardId
    || continuation.cardName !== cardDefinition("DrawTwo").name
    || continuation.rootCardId !== undefined && continuation.rootCardId !== continuation.effect.cardId
    || continuation.rootCardKind !== undefined && continuation.rootCardKind !== "DrawTwo") return null;
  const source = context.openSnapshot.players.find((player) => player.id === continuation.sourceId && player.alive === 1);
  const hand = source ? cardsFromJson(source.hand_json) : null;
  const deck = cardsFromJson(snapshot.room.deck_json);
  const discard = cardsFromJson(snapshot.room.discard_json);
  if (!source || !hand || !deck || !discard || discard.filter((card) => card.id === continuation.effect.cardId).length !== 1) return null;
  const cancelled = continuation.negated === true;
  const draw = cancelled ? { deck: [...deck], discard: [...discard], drawn: [] as Card[], shuffled: false }
    : canonicalDrawTwoCards(deck, discard, claimId);
  const oldLog = snapshot.room.log_json === null ? [] : (() => {
    try { return JSON.parse(snapshot.room.log_json) as unknown; } catch { return null; }
  })();
  if (!Array.isArray(oldLog) || oldLog.some((entry) => typeof entry !== "string")) return null;
  const generatedIds = [claimId, ...draw.drawn.map((_, index) => derivedWindowEventId(claimId, 8 + index)),
    ...(draw.shuffled ? [derivedWindowEventId(claimId, 7)] : [])];
  if (new Set(generatedIds).size !== generatedIds.length || (oldLog as string[]).some((entry) => {
    if (!/^@(event|card|cards|history):/.test(entry)) return false;
    try {
      const parsed: unknown = JSON.parse(entry.slice(entry.indexOf(":") + 1));
      return Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed)
        && generatedIds.includes(String((parsed as Record<string, unknown>).id ?? "")));
    } catch { return true; }
  })) return null;

  let nextLog = oldLog as string[];
  if (draw.shuffled) nextLog = appendSequencedLogRecord(nextLog, "@history:", {
    id: derivedWindowEventId(claimId, 7), message: "The discard pile is shuffled into a new draw deck.", presentation: false,
  });
  for (const [index, card] of draw.drawn.entries()) {
    const eventId = derivedWindowEventId(claimId, 8 + index);
    nextLog = appendSequencedLogRecord(nextLog, "@card:", {
      id: eventId, player: source.name, target: source.name, card, action: "draw", presentation: false,
      privateToPlayerId: source.id, drawPlayerId: source.id,
      privateHandTransfer: {
        semantics: "PRIVATE_PROVEN", transferId: eventId, cardId: card.id, recipientId: source.id,
        sourceZone: "deck", destinationZone: "hand", committedAt: now,
        revealUntil: now + PRIVATE_HAND_REVEAL_DURATION_MS,
        ...(continuation.rootEventId ? { rootEventId: continuation.rootEventId } : {}),
        ...(continuation.rootResolutionId ? { rootResolutionId: continuation.rootResolutionId } : {}),
      },
    });
  }
  // Publish only a result tied to the actual paid DrawTwo root and its
  // persisted causal frame. Drawn card identities remain in private receipts.
  const envelope = parseCausalEnvelope(snapshot.room.causal_envelope_json);
  const causal = continuation.causal;
  const frame = envelope?.frames.find((candidate) => candidate.frameId === causal?.frameId);
  const roots = envelope?.frames.filter((candidate) => candidate.parentFrameId == null) ?? [];
  const matchingRoots = (oldLog as string[]).flatMap((entry) => {
    if (!entry.startsWith("@card:")) return [];
    try {
      const event: unknown = JSON.parse(entry.slice("@card:".length));
      if (!event || typeof event !== "object" || Array.isArray(event)) return [];
      const root = event as Record<string, unknown>;
      const card = root.card as Partial<Card> | undefined;
      return root.id === continuation.rootEventId && root.resolutionId === continuation.rootResolutionId
        && root.action === "play" && root.presentation === true && root.player === source.name
        && root.target === source.name && card?.id === continuation.effect.cardId && card.kind === "DrawTwo"
        ? [root] : [];
    } catch { return []; }
  });
  const provenDraw = !cancelled && draw.drawn.length > 0 && Boolean(continuation.rootEventId
    && continuation.rootResolutionId && causal && envelope && frame && roots.length === 1
    && matchingRoots.length === 1 && envelope.interactionId === causal.interactionId
    && envelope.activeFrameId === causal.frameId && frame.stage === "NEGATION"
    && (frame.parentFrameId ?? undefined) === (causal.parentFrameId ?? undefined)
    && frame.current.currentSourceId === source.id && frame.current.currentEffect === continuation.cardName
    && canonicalJson(frame.current.currentTargetIds) === canonicalJson([source.id]));
  const drawFact = provenDraw && envelope && causal && roots[0] ? {
    semantics: "PROVEN" as const, visibility: "PUBLIC" as const,
    interactionId: causal.interactionId, frameId: causal.frameId,
    ...(causal.parentFrameId ? { parentFrameId: causal.parentFrameId } : {}),
    category: "EFFECT_APPLIED" as const, rootEventId: continuation.rootEventId,
    actorId: source.id, affectedPlayerIds: [source.id], label: continuation.cardName,
    effect: { kind: "draw", label: continuation.cardName },
    committedIdentity: { interactionId: envelope.interactionId, rootFrameId: roots[0].frameId,
      checkpointId: envelope.checkpoint.checkpointId, presentationRevision: envelope.presentationRevision },
    committedOutcome: { source: { kind: "card", label: continuation.cardName },
      changes: [{ kind: "CARD_DRAWN", playerId: source.id, amount: draw.drawn.length, fromZone: "DECK", toZone: "HAND" }] },
    amount: draw.drawn.length, outcomeLabel: `drew ${draw.drawn.length} card${draw.drawn.length === 1 ? "" : "s"}`,
  } : undefined;
  nextLog = appendSequencedLogRecord(nextLog, "@event:", cancelled ? {
    id: claimId, message: `${continuation.cardName}'s effect on ${source.name} is cancelled by Negation.`,
    importance: "essential", finalResult: true, actorId: continuation.latestNegationPlayerId ?? source.id,
    affectedPlayerIds: [source.id], rootEventId: continuation.rootEventId,
    effect: { kind: "cancel_effect", label: continuation.cardName },
  } : { id: claimId, message: "DrawTwo resolves after Negation.", importance: "essential", finalResult: true,
    actorId: source.id, affectedPlayerIds: [source.id], rootEventId: continuation.rootEventId,
    ...(drawFact ? { resolutionId: continuation.rootResolutionId, effectNotice: true, publicFact: drawFact } : {}),
    effect: { kind: "draw", label: "DrawTwo", amount: draw.drawn.length } });
  return { kind: "w09_window_settle", windowId, claimId, now, transitionKind: "negation_no_winner",
    phase: "play", pendingJson: null, deckJson: JSON.stringify(draw.deck), discardJson: JSON.stringify(draw.discard),
    logJson: JSON.stringify(nextLog), skillStateJson: snapshot.room.skill_state_json,
    causalEnvelopeJson: cancelled ? snapshot.room.causal_envelope_json : null,
    playerChanges: cancelled ? [] : [{ playerId: source.id, handJson: JSON.stringify([...hand, ...draw.drawn]) }] };
}

export async function buildCanonicalW09NegationSettleInput(snapshot: CanonicalSnapshot, windowId: string,
  claimId: string, now: number): Promise<CanonicalW09WindowSettleInput | null> {
  const context = claimedW09Window(snapshot, windowId, claimId, now);
  if (!context || context.pending.kind !== "negation_window") return null;
  const winner = canonicalWindowWinner(context.openSnapshot, context.window);
  if (winner) {
    const result = buildCanonicalW09NegationWinnerSettleInput(snapshot, context, windowId, claimId, now);
    const continuation = context.pending.continuation as NegationContinuation;
    const actor = snapshot.players.find(p => p.id === winner.playerId);
    const before = actor ? cardsFromJson(actor.hand_json) : null;
    if (!result || continuation.effect.kind !== "oath" || actor?.hero !== "lu-xun" || before?.length !== 1) return result;
    const after = cardsFromJson(result.playerChanges[0]?.handJson ?? null);
    const window = parsePending(result.pendingJson);
    if (!after || after.length || window?.kind !== "negation_window") return null;
    const { suspendCanonicalOathWindowForHandLoss } = await import("../route");
    const suspended = suspendCanonicalOathWindowForHandLoss(actor as unknown as Parameters<typeof suspendCanonicalOathWindowForHandLoss>[0], before, after,
      snapshot.room.turn_seat!, window, JSON.parse(result.logJson), derivedWindowEventId(claimId, 6));
    return suspended ? { ...result, pendingJson: JSON.stringify(suspended.pending), logJson: JSON.stringify(suspended.log) } : null;
  }
  const continuation = context.pending.continuation as NegationContinuation;
  if (readCanonicalOathWindow(snapshot, continuation)) {
    const { buildCanonicalOathNegationSettlement } = await import("../route");
    return buildCanonicalOathNegationSettlement(snapshot, continuation, windowId, claimId, now);
  }
  if (readCanonicalHarvestWindow(snapshot, continuation)) {
    const { buildCanonicalHarvestNegationSettlement } = await import("../route");
    return buildCanonicalHarvestNegationSettlement(snapshot, continuation, windowId, claimId, now);
  }
  if (readCanonicalBorrowedSwordWindow(snapshot, continuation)) {
    const { buildCanonicalBorrowedSwordNegation } = await import("../route");
    return buildCanonicalBorrowedSwordNegation(snapshot, continuation, windowId, claimId, now);
  }
  if (readCanonicalTargetWindow(snapshot, continuation)) {
    const { buildCanonicalTargetNegationSettlement } = await import("../route");
    return buildCanonicalTargetNegationSettlement(snapshot, continuation, windowId, claimId, now);
  }
  if (readCanonicalDelayedPlacementWindow(snapshot, continuation)) {
    const { buildCanonicalDelayedPlacementSettlement } = await import("../route");
    return buildCanonicalDelayedPlacementSettlement(snapshot, continuation, windowId, claimId, now);
  }
  if (continuation.effect.kind === "judgement") {
    const { buildCanonicalDelayedJudgementSettlement } = await import("../route");
    return buildCanonicalDelayedJudgementSettlement(snapshot, continuation, windowId, claimId, now);
  }
  return buildCanonicalW09NegationNoWinnerSettleInput(snapshot, windowId, claimId, now);
}

function canonicalClaimedWindowJson(snapshot: CanonicalSnapshot, input: CanonicalW08WindowClaimInput): string | null {
  const window = canonicalWindowForClaim(snapshot, input);
  if (!window) return null;
  // The claim is public coordination state only. The winner, provider and
  // physical card IDs remain in the existing private submission table and
  // are revalidated from a fresh coherent snapshot by W09.
  const claimed = JSON.stringify({ ...window.pending,
    settlement: { state: "CLAIMED" as const, claimId: input.claimId, leaseUntil: input.leaseUntil } });
  return claimed === input.claimedPendingJson ? claimed : null;
}

function w08WindowClaimAllowed(snapshot: CanonicalSnapshot, input: CanonicalW08WindowClaimInput): boolean {
  return canonicalClaimedWindowJson(snapshot, input) !== null && snapshot.scratchCount === 0;
}

async function w09WindowSettleAllowed(snapshot: CanonicalSnapshot, input: CanonicalW09WindowSettleInput): Promise<boolean> {
  const context = claimedW09Window(snapshot, input.windowId, input.claimId, input.now);
  if (!context) return false;
  const { pending, openSnapshot, window } = context;
  if (pending.kind === "shared_response_window") {
    if (["DYING_PEACH", "ENTOURAGE_DODGE"].includes(String((pending.continuation as Record<string, unknown> | undefined)?.mode))) {
      const expected = await buildCanonicalW09SharedWindowSettleInput(snapshot, input.windowId, input.claimId, input.now);
      return expected !== null && canonicalJson(input) === canonicalJson(expected);
    }
    const winner = canonicalWindowWinner(openSnapshot, window);
    const expected = winner
      ? sharedInfluencingWinnerOperation(snapshot, context, input.windowId, input.claimId, input.now)
      : await buildCanonicalW09SharedWindowSettleInput(snapshot, input.windowId, input.claimId, input.now);
    return expected !== null && canonicalJson(input) === canonicalJson(expected);
  }
  if (pending.kind === "negation_window") {
    const expected = await buildCanonicalW09NegationSettleInput(snapshot, input.windowId, input.claimId, input.now);
    return expected !== null && canonicalJson(input) === canonicalJson(expected);
  }
  return false;
}

export function readCanonicalResponseWindow(snapshot: CanonicalSnapshot, now: number, claimId: string) {
  const pending = parsePending(snapshot.room.pending_json);
  if (!pending || typeof pending.windowId !== "string" || !Number.isSafeInteger(pending.deadline)) return null;
  const kind = pending.kind === "shared_response_window" ? "shared" : pending.kind === "negation_window" ? "negation" : null;
  if (!kind) return null;
  const input: CanonicalW08WindowClaimInput = { kind: "w08_window_claim", windowId: pending.windowId, claimId,
    now, leaseUntil: now + SHARED_RESPONSE_SETTLEMENT_LEASE_MS, claimedPendingJson: "" };
  const window = canonicalWindowForClaim(snapshot, input, true);
  if (!window) return null;
  return { kind, windowId: pending.windowId, deadlineAt: pending.deadline as number,
    allSubmitted: window.participantIds.length > 0 && window.rows.length === window.participantIds.length };
}

export function buildCanonicalW08WindowClaim(snapshot: CanonicalSnapshot, windowId: string, claimId: string, now: number): CanonicalW08WindowClaimInput | null {
  const pending = parsePending(snapshot.room.pending_json);
  if (!pending || pending.windowId !== windowId) return null;
  const input: CanonicalW08WindowClaimInput = { kind: "w08_window_claim", windowId, claimId, now,
    leaseUntil: now + SHARED_RESPONSE_SETTLEMENT_LEASE_MS, claimedPendingJson: "" };
  input.claimedPendingJson = JSON.stringify({ ...pending, settlement: { state: "CLAIMED", claimId, leaseUntil: input.leaseUntil } });
  return w08WindowClaimAllowed(snapshot, input) ? input : null;
}

export function readCanonicalClaimedWindow(snapshot: CanonicalSnapshot, windowId: string, claimId: string, now: number) {
  const context = claimedW09Window(snapshot, windowId, claimId, now);
  if (!context) return null;
  const settlement = context.pending.settlement as { leaseUntil: number };
  return { kind: context.pending.kind === "shared_response_window" ? "shared" as const : "negation" as const,
    deadlineAt: context.window.pending.deadline, leaseUntil: settlement.leaseUntil };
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
  const players = [...snapshot.players].sort((left, right) => left.seat - right.seat || left.id.localeCompare(right.id));
  const [pending, skill, hand, heroes] = await Promise.all([
    sha256Text(""),
    sha256Text(snapshot.room.skill_state_json ?? ""),
    sha256Text(players.map((player) => `${player.id}:${player.hand_json ?? "[]"}`).join("|")),
    sha256Text(players.filter((player) => player.seat >= 0).map((player) => `${player.id}:${player.hero ?? ""}`).join("|")),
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
  if (input.kind === "w14_idle_expiry") {
    const bound = bindCanonicalIdleExpiry(snapshot, input.actorId, input.tokenHash, input.now, input.eventId);
    return bound && canonicalJson(bound) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "phase_resume") {
    const bound = bindCanonicalPhaseResume(snapshot);
    return bound && canonicalJson(bound) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w10_judgement_record") return canonicalJudgementRecordAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  if (input.kind === "w09_private_choice") {
    const { buildCanonicalPrivateChoice } = await import("../route");
    const expected = buildCanonicalPrivateChoice(snapshot, input.step, input.actorId, input.tokenHash,
      input.seed, input.now, input.assignments, input.topIds ?? [], input.bottomIds ?? [], input.targetCardKey ?? null, input.guess ?? null);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w09_harvest_step") {
    const { buildCanonicalHarvestStep } = await import("../route");
    const expected = buildCanonicalHarvestStep(snapshot, input.step, input.actorId, input.tokenHash,
      input.cardId, input.seed, input.observedAtMs);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w09_target_card") {
    const { buildCanonicalTargetCardChoice } = await import("../route");
    const expected = buildCanonicalTargetCardChoice(snapshot, input.actorId, input.tokenHash,
      input.zone, input.cardId, input.seed, input.observedAtMs);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w09_target_hand") {
    const { buildCanonicalTargetHandChoice } = await import("../route");
    const expected = buildCanonicalTargetHandChoice(snapshot, input.actorId, input.tokenHash,
      input.handIndex, input.seed, input.observedAtMs);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w10_judgement_step") {
    const { buildCanonicalDelayedJudgementStep } = await import("../route");
    const expected = buildCanonicalDelayedJudgementStep(snapshot, { step: input.step, actorId: input.actorId,
      tokenHash: input.tokenHash, seed: input.seed, now: input.now, cardId: input.cardId });
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w10_judgement_destination") return canonicalJudgementDestinationAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  if (input.kind === "w10_judgement_resume") {
    if (input.step === "cavalry_final" || input.step === "ganglie_final") {
      const { buildCanonicalJudgementStep } = await import("../route");
      const expected = buildCanonicalJudgementStep(snapshot);
      return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
    }
    if (input.step === "purpose") {
      const { buildCanonicalJudgementPurpose } = await import("../route");
      const expected = buildCanonicalJudgementPurpose(snapshot, input.purposeNow);
      return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
    }
    return canonicalJudgementResumeAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_prodigal_healer") {
    const { buildCanonicalProdigalHealer } = await import("../route");
    const expected = buildCanonicalProdigalHealer(snapshot, input.actorId, input.tokenHash, input.targetId,
      input.cardId, input.actionRevision, input.seed, input.observedAtMs);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_self_sacrifice") {
    const { buildCanonicalSelfSacrifice } = await import("../route");
    const expected = buildCanonicalSelfSacrifice(snapshot, input.actorId, input.tokenHash,
      input.actionRevision, input.seed, input.observedAtMs);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_zhiheng") {
    const { buildCanonicalZhiheng } = await import("../route");
    const expected = buildCanonicalZhiheng(snapshot, input.actorId, input.tokenHash, input.cardIds,
      input.actionRevision, input.seed, input.observedAtMs, permit);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_rende") {
    const { buildCanonicalRende } = await import("../route");
    const expected = buildCanonicalRende(snapshot, input.actorId, input.tokenHash, input.targetId, input.cardIds,
      input.actionRevision, input.seed, input.observedAtMs);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_betrothment") {
    const { buildCanonicalBetrothment } = await import("../route");
    const expected = buildCanonicalBetrothment(snapshot, input.actorId, input.tokenHash, input.targetId, input.cardIds,
      input.actionRevision, input.seed, input.observedAtMs);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_lust") {
    const { buildCanonicalLust } = await import("../route");
    const expected = buildCanonicalLust(snapshot, input.actorId, input.tokenHash, input.targetId,
      input.secondTargetId, input.cardId, input.actionRevision, input.seed, input.observedAtMs);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_fanjian") {
    const { buildCanonicalFanjianOpen } = await import("../route");
    const expected = buildCanonicalFanjianOpen(snapshot, input.actorId, input.tokenHash, input.targetId,
      input.actionRevision, input.seed, input.observedAtMs);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_influencing_attack") {
    if (input.mode === "ENTOURAGE_DODGE") {
      const pending = parsePending(input.pendingJson);
      const domain = pending?.continuation as Record<string, unknown> | undefined;
      const invocation = domain?.invocation as Record<string, unknown> | undefined;
      if (typeof pending?.windowId !== "string" || typeof invocation?.invocationEventId !== "string") return { ok: false, reason: "stale_snapshot" };
      const { buildCanonicalEntourageOpen } = await import("../route");
      const expected = buildCanonicalEntourageOpen(snapshot, { actorId: input.actorId, tokenHash: input.tokenHash,
        actionRevision: input.actionRevision, observedAtMs: input.observedAtMs,
        windowId: pending.windowId, invocationEventId: invocation.invocationEventId });
      return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
    }
    return w05InfluencingAttackAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w08_window_claim") return w08WindowClaimAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  if (input.kind === "w09_window_settle") return await w09WindowSettleAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  if (input.kind === "w06_paid_hand_loss_restore") {
    return await paidHandLossRestoreAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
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
    if (input.handoff) {
      const { canonicalSimpleTurnTransitionAllowed } = await import("../route");
      return canonicalSimpleTurnTransitionAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
    }
    if (input.transition === "turn_end" || input.transition === "turn_start"
      && parsePending(room.pending_json)?.kind === "turn_end_checkpoint") {
      const { canonicalSimpleTurnTransitionAllowed } = await import("../route");
      return canonicalSimpleTurnTransitionAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
    }
    return w04TransitionAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_borrowed_sword") {
    const { buildCanonicalBorrowedSword } = await import("../route");
    const expected = buildCanonicalBorrowedSword(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_deflection_choice") {
    const { buildCanonicalDeflection } = await import("../route");
    const expected = buildCanonicalDeflection(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_yin_yang_choice") {
    const { buildCanonicalYinYang } = await import("../route");
    const expected = buildCanonicalYinYang(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w11_green_dragon") {
    const { buildCanonicalGreenDragon } = await import("../route");
    const expected = buildCanonicalGreenDragon(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w11_axe") {
    const { buildCanonicalAxe } = await import("../route");
    const expected = buildCanonicalAxe(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w13_turn_reaction") {
    const { buildCanonicalTurnReaction, actionRevisionFor } = await import("../route");
    if (input.stage === "arm_composure"
      && await actionRevisionFor(snapshot.room, snapshot.players, input.actorId) !== input.actionRevision) {
      return { ok: false, reason: "stale_snapshot" };
    }
    const expected = buildCanonicalTurnReaction(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w06_recovery") {
    const { buildCanonicalRecovery } = await import("../route");
    const expected = buildCanonicalRecovery(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w11_ordinary_damage" || input.kind === "w12_dying" || input.kind === "w12_continue") {
    const { buildCanonicalDying } = await import("../route");
    const expected = buildCanonicalDying(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w11_frost") {
    const { buildCanonicalFrostSword } = await import("../route");
    const expected = buildCanonicalFrostSword(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w11_kirin") {
    const { buildCanonicalKirin } = await import("../route");
    const expected = buildCanonicalKirin(snapshot, input);
    return expected && canonicalJson(expected) === canonicalJson(input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w11_jijiang_damage" || input.kind === "w11_yin_yang_damage") return jijiangDamageAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  if (input.kind === "w05_play") {
    return w05PlayAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_stratagem_root") {
    return w05StratagemRootAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
  }
  if (input.kind === "w05_stratagem_continue") {
    return w05StratagemContinueAllowed(snapshot, input) ? { ok: true } : { ok: false, reason: "stale_snapshot" };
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
  if (input.kind === "w14_idle_expiry") return { ...input };
  if (input.kind === "w13_turn_reaction" || input.kind === "w06_recovery" || input.kind === "w11_ordinary_damage" || input.kind === "w12_dying" || input.kind === "w12_continue" || input.kind === "w09_private_choice" || input.kind === "w11_green_dragon" || input.kind === "w05_deflection_choice" || input.kind === "w05_yin_yang_choice" || input.kind === "w11_yin_yang_damage" || input.kind === "w05_influencing_attack" || input.kind === "w05_fanjian" || input.kind === "w05_lust" || input.kind === "w05_rende" || input.kind === "w05_prodigal_healer" || input.kind === "w05_betrothment" || input.kind === "w05_zhiheng" || input.kind === "w05_self_sacrifice" || input.kind === "w08_window_claim" || input.kind === "w11_jijiang_damage" || input.kind === "w11_kirin" || input.kind === "w09_harvest_step" || input.kind === "w11_frost" || input.kind === "w11_axe" || input.kind === "w09_target_hand" || input.kind === "w09_target_card") return { ...input };
  if (input.kind === "w09_window_settle") return { ...input, playerChanges: input.playerChanges.map(change => ({ ...change })) };
  if (input.kind === "w06_paid_hand_loss_restore" || input.kind === "w10_judgement_record") return omitFields(input, ["tokenHash"]);
  if (input.kind === "w10_judgement_step") return omitFields(input, ["tokenHash"]);
  if (input.kind === "w10_judgement_resume") return { ...input, playerChanges: input.playerChanges.map(change => ({ ...change })) };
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
    ...(input.handoff ? { handoff: { ...input.handoff, cardIds: [...input.handoff.cardIds] } } : {}),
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
  if (input.kind === "w05_stratagem_root") return {
    effectKind: input.effectKind, destination: input.destination,
    actorId: input.actorId, tokenHash: input.tokenHash, actionRevision: input.actionRevision,
    expectedTurnSeat: input.expectedTurnSeat, expectedTurnEpoch: input.expectedTurnEpoch,
    expectedPhase: input.expectedPhase, expectedPendingJson: input.expectedPendingJson,
    physicalCard: { ...input.physicalCard }, effectiveCard: { ...input.effectiveCard }, targetId: input.targetId,
    observedAtMs: input.observedAtMs, phase: input.phase, pendingJson: input.pendingJson,
    deckJson: input.deckJson, discardJson: input.discardJson, logJson: input.logJson,
    skillStateJson: input.skillStateJson, causalEnvelopeJson: input.causalEnvelopeJson,
    handJson: input.handJson, judgementJson: input.judgementJson,
    retiredNegationRows: input.retiredNegationRows.map((row) => ({ ...row })),
    runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null,
  };
  if (input.kind === "w05_borrowed_sword") return { ...input };
  if (input.kind === "w05_stratagem_continue") return {
    actorId: input.actorId, tokenHash: input.tokenHash, actionRevision: input.actionRevision,
    expectedTurnSeat: input.expectedTurnSeat, expectedTurnEpoch: input.expectedTurnEpoch,
    expectedPhase: input.expectedPhase, expectedPendingJson: input.expectedPendingJson,
    observedAtMs: input.observedAtMs, choice: input.choice, phase: input.phase, pendingJson: input.pendingJson,
    deckJson: input.deckJson, discardJson: input.discardJson, logJson: input.logJson,
    skillStateJson: input.skillStateJson, causalEnvelopeJson: input.causalEnvelopeJson,
    handJson: input.handJson, judgementJson: input.judgementJson,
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
    actorId: input.actorId,
    tokenHash: input.tokenHash,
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
    operationKindFor(input),
    snapshot.room.id,
    String(permit.sequence),
    permit.mutationId,
    canonicalJson(normalizedInput(input)),
    canonicalJson(input.kind === "w01_join"
      ? { kind: "join", playerId: input.playerId }
      : input.kind === "w08_window_claim" || input.kind === "w09_window_settle"
        ? { kind: "server_window", windowId: input.windowId, claimId: input.claimId }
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
      ? { ...input, ...(input.handoff ? { handoff: { ...input.handoff, cardIds: [...input.handoff.cardIds] } } : {}),
        deck: [...input.deck], discard: [...input.discard], log: [...input.log],
        playerChanges: input.playerChanges.map((change) => ({ ...change })),
        drawnCards: [...input.drawnCards], transfers: input.transfers.map((transfer) => ({ ...transfer })),
        drawModifier: input.drawModifier ? { ...input.drawModifier } : null,
        runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null }
    : input.kind === "w05_play"
      ? { ...input, runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null }
    : input.kind === "w05_stratagem_root"
      ? { ...input, physicalCard: { ...input.physicalCard }, effectiveCard: { ...input.effectiveCard },
        runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null }
    : input.kind === "w05_stratagem_continue"
      ? { ...input, runtimeFence: input.runtimeFence ? { ...input.runtimeFence } : null }
    : input.kind === "w09_window_settle" ? { ...input, playerChanges: input.playerChanges.map(change => ({ ...change })) }
    : input.kind === "w10_judgement_resume" ? { ...input, playerChanges: input.playerChanges.map(change => ({ ...change })) }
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

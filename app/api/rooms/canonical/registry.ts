import { parsePrivateWindowSubmission } from "../../../../game/shared-response-window";
import { responseDecisionFor, resolveResponseDecision } from "../../../../game/response-decision";
import type { Card } from "../../../../game/model";
import type { NegationContinuation, Pending, ResponsePending, SharedResponseWindowPending } from "../../../../game/pending";
import { playersInTurnOrder } from "../../../../game/rules";
import type { ResponseContext } from "../../../../game/responses";
import { sharedResponseForPlayer } from "../../../../game/shared-response-strategies";
import { MAX_AVAILABLE_CLASSIC_PLAYERS, MAX_BOT_SEATS_PER_ROOM, MAX_TEST_BOT_SEATS_PER_ROOM } from "../../../../game/room-availability";
import { testHandPresetFor, validateTestHandPreset } from "../../../../game/test-hand-presets";
import {
  CANONICAL_MAX_COUNTER,
  CANONICAL_MAX_OUTSTANDING,
  type CanonicalBlockReason,
  type CanonicalOperationInput,
  type CanonicalOperationKind,
  type CanonicalPermit,
  type CanonicalPrivateSubmission,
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

function operationAllowed(snapshot: CanonicalSnapshot, permit: CanonicalPermit, input: CanonicalOperationInput):
  | { ok: true; noEffectReason?: "identical" | "conflict" | "closed" }
  | { ok: false; reason: Extract<CanonicalBlockReason, "unsupported_operation" | "stale_snapshot" | "snapshot_invalid" | "receipt_mismatch"> } {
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
  return {
    windowId: input.windowId,
    choice: privateChoice(input.choice),
    authorizedAt: input.authorizedAt,
    now: input.now,
  };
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
  const admissibility = operationAllowed(snapshot, permit, input);
  if (!admissibility.ok) return { kind: "blocked", reason: admissibility.reason };
  const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
  const effect = !admissibility.noEffectReason;
  if (effect && (!control || control.scheduling_revision >= CANONICAL_MAX_COUNTER
    || control.projection_revision >= CANONICAL_MAX_COUNTER)) {
    return { kind: "blocked", reason: "stale_snapshot" };
  }
  const digest = await canonicalIntentDigest(snapshot, permit, input);
  if (digest !== permit.intentDigest) return { kind: "blocked", reason: "receipt_mismatch" };
  const normalizedInput = input.kind === "w07_shared_submission" || input.kind === "w07_negation_submission"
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

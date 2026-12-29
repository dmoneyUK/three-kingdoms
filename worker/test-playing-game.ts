import { makeDeck } from "../game/cards";
import { STANDARD_HEROES } from "../game/heroes";
import { CARD_KINDS, type Card, type CardKind, type CardSuit, type EquipmentZone, type GamePhase } from "../game/model";

type SeedPlayer = {
  name?: string;
  role?: "Lord" | "Loyalist" | "Rebel" | "Renegade";
  hero?: string;
  hp?: number;
  maxHp?: number;
  alive?: boolean;
  hand?: Card[];
  equipment?: EquipmentZone;
  judgement?: Card[];
};

export type SeedPlayingGameInput = {
  players?: SeedPlayer[];
  testController?: boolean;
  /** Local-only integration fixture: four genuine Bot seats plus a non-seated Test Mode controller. */
  botRuntime?: boolean;
  turnSeat?: number;
  phase?: Extract<GamePhase, "draw" | "play" | "discard" | "resolving">;
  deck?: Card[];
  discard?: Card[];
  /** Local-only runtime boundary fixtures; Worker endpoint is capability-gated. */
  runtimeTest?: {
    schedulerLeaseOffsetMs?: number;
    timerHandoffMs?: number;
    checkpoint?: "defeat_handoff" | "peach_recovery" | "turn_end" | "unknown_resolving" | "negation_window";
    queueSendFailures?: number;
    /** Local integration-only Queue delivery fence; does not change scheduler limits. */
    testDeliveryBudget?: number;
    /** Local-only pre-complete barrier installed before the fixture's first automatic Queue wake. */
    completionPause?: { expectedResultKind: "committed_or_stale"; expectedNextKind: "timer" };
  };
};

type FixturePlayer = Required<Pick<SeedPlayer, "name" | "role" | "hero" | "hp" | "maxHp" | "alive" | "hand" | "equipment" | "judgement">>;

const DEFAULT_ROLES: SeedPlayer["role"][] = ["Lord", "Loyalist", "Rebel", "Renegade"];
const DEFAULT_HEROES = ["guan-yu", "simayi", "zhao-yun", "xiahou-dun"];
const STANDARD_ROLE_SETS: Record<number, readonly Exclude<SeedPlayer["role"], undefined>[]> = {
  4: ["Lord", "Loyalist", "Rebel", "Renegade"],
  5: ["Lord", "Loyalist", "Rebel", "Rebel", "Renegade"],
  6: ["Lord", "Loyalist", "Rebel", "Rebel", "Rebel", "Renegade"],
  7: ["Lord", "Loyalist", "Loyalist", "Rebel", "Rebel", "Rebel", "Renegade"],
  8: ["Lord", "Loyalist", "Loyalist", "Rebel", "Rebel", "Rebel", "Rebel", "Renegade"],
};
const SUITS = new Set<CardSuit>(["♥", "♦", "♣", "♠"]);
const RANKS = new Set(["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]);
const KINDS = new Set<string>(CARD_KINDS);

function fixtureError(message: string): never {
  throw new Error(message);
}

function validCard(value: unknown, label: string): Card {
  if (!value || typeof value !== "object") fixtureError(`${label} must be a card object.`);
  const card = value as Partial<Card>;
  if (typeof card.id !== "string" || !card.id) fixtureError(`${label}.id is required.`);
  if (typeof card.kind !== "string" || !KINDS.has(card.kind)) fixtureError(`${label}.kind is not a Standard card kind.`);
  if (typeof card.suit !== "string" || !SUITS.has(card.suit as CardSuit)) fixtureError(`${label}.suit is invalid.`);
  if (typeof card.rank !== "string" || !RANKS.has(card.rank)) fixtureError(`${label}.rank is invalid.`);
  return { id: card.id, kind: card.kind as CardKind, suit: card.suit as CardSuit, rank: card.rank as Card["rank"] };
}

function validCards(value: unknown, label: string): Card[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fixtureError(`${label} must be an array.`);
  return value.map((card, index) => validCard(card, `${label}[${index}]`));
}

function validEquipment(value: unknown, label: string): EquipmentZone {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) fixtureError(`${label} must be an equipment object.`);
  const input = value as Record<string, unknown>;
  const equipment: EquipmentZone = {};
  for (const slot of ["weapon", "armor", "offensiveHorse", "defensiveHorse"] as const) {
    if (input[slot] !== undefined) equipment[slot] = validCard(input[slot], `${label}.${slot}`);
  }
  return equipment;
}

function normalizePlayer(input: SeedPlayer | undefined, index: number): FixturePlayer {
  const hero = input?.hero ?? DEFAULT_HEROES[index];
  const definition = STANDARD_HEROES.find((candidate) => candidate.id === hero);
  if (!definition) fixtureError(`players[${index}].hero must be a Standard hero.`);
  const role = input?.role ?? DEFAULT_ROLES[index];
  if (!role || !["Lord", "Loyalist", "Rebel", "Renegade"].includes(role)) fixtureError(`players[${index}].role is invalid.`);
  const maxHp = input?.maxHp ?? definition.hp + (role === "Lord" ? 1 : 0);
  const hp = input?.hp ?? maxHp;
  if (!Number.isInteger(maxHp) || maxHp < 0 || !Number.isInteger(hp) || hp < 0 || hp > maxHp) fixtureError(`players[${index}] HP is invalid.`);
  const alive = input?.alive ?? true;
  if (!alive && hp !== 0) fixtureError(`players[${index}] must have 0 HP when marked eliminated.`);
  return {
    name: input?.name?.trim() || `Fixture Player ${index + 1}`,
    role,
    hero,
    hp,
    maxHp,
    alive,
    hand: validCards(input?.hand, `players[${index}].hand`),
    equipment: validEquipment(input?.equipment, `players[${index}].equipment`),
    judgement: validCards(input?.judgement, `players[${index}].judgement`),
  };
}

function uniqueCards(players: FixturePlayer[], deck: Card[], discard: Card[]) {
  const all = [
    ...players.flatMap((player) => [...player.hand, ...Object.values(player.equipment), ...player.judgement]),
    ...deck,
    ...discard,
  ];
  const ids = new Set<string>();
  for (const card of all) {
    if (ids.has(card.id)) fixtureError(`Card ${card.id} appears in more than one fixture zone.`);
    ids.add(card.id);
  }
}

function token() {
  return crypto.randomUUID().replaceAll("-", "");
}

async function tokenHash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function roomCode() {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 5).toUpperCase();
}

const MAX_ROOM_CODE_ATTEMPTS = 16;

function isRoomCodeConflict(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).includes("UNIQUE constraint failed: rooms.code");
}

function isCanonicalRoomInsertBlocked(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /(?:^|:\s*)canonical_rooms_insert_blocked(?=:|$)/.test(message);
}

export async function seedPlayingGame(db: D1Database, input: SeedPlayingGameInput = {}) {
  const playerInputs = input.players ?? DEFAULT_HEROES.map((hero, index) => ({ hero, role: DEFAULT_ROLES[index] }));
  const expectedRoles = STANDARD_ROLE_SETS[playerInputs.length];
  if (!expectedRoles) fixtureError("seedPlayingGame requires between four and eight players.");
  const players = playerInputs.map(normalizePlayer);
  const botRuntime = input.botRuntime === true;
  if (botRuntime && players.length !== 4) fixtureError("botRuntime fixtures require exactly four genuine Bot seats.");
  if (players.map((player) => player.role).sort().join("|") !== [...expectedRoles].sort().join("|")) {
    fixtureError(`seedPlayingGame requires a Standard ${players.length}-player role set.`);
  }
  const turnSeat = input.turnSeat ?? 0;
  if (!Number.isInteger(turnSeat) || turnSeat < 0 || turnSeat >= players.length) fixtureError("turnSeat must identify one fixture player.");
  const runtimeTest = input.runtimeTest;
  if (runtimeTest && !botRuntime) fixtureError("runtimeTest fixtures require four genuine Bot seats.");
  const schedulerLeaseOffsetMs = runtimeTest?.schedulerLeaseOffsetMs;
  if (schedulerLeaseOffsetMs !== undefined && (!Number.isSafeInteger(schedulerLeaseOffsetMs) || schedulerLeaseOffsetMs < -1_000 || schedulerLeaseOffsetMs > 8_000)) {
    fixtureError("runtimeTest.schedulerLeaseOffsetMs must be between -1000 and 8000ms.");
  }
  const timerHandoffMs = runtimeTest?.timerHandoffMs;
  if (timerHandoffMs !== undefined && (!Number.isSafeInteger(timerHandoffMs) || timerHandoffMs < 250 || timerHandoffMs > 8_000
    || !Array.isArray(input.discard) || input.discard.length < 1)) {
    fixtureError("A timer handoff fixture needs a 250–8000ms deadline and at least one preexisting discard card.");
  }
  const checkpointKind = runtimeTest?.checkpoint;
  if (checkpointKind !== undefined && !["defeat_handoff", "peach_recovery", "turn_end", "unknown_resolving", "negation_window"].includes(checkpointKind)) {
    fixtureError("runtimeTest.checkpoint is not a supported canonical checkpoint fixture.");
  }
  if (checkpointKind && (timerHandoffMs !== undefined || input.phase !== undefined && input.phase !== "resolving")) {
    fixtureError("A canonical checkpoint fixture must be the room's only resolving continuation.");
  }
  if (runtimeTest?.queueSendFailures !== undefined && runtimeTest.queueSendFailures !== 1) {
    fixtureError("runtimeTest.queueSendFailures may inject one failure only.");
  }
  if (runtimeTest?.testDeliveryBudget !== undefined
    && (!Number.isSafeInteger(runtimeTest.testDeliveryBudget) || runtimeTest.testDeliveryBudget < 1 || runtimeTest.testDeliveryBudget > 64)) {
    fixtureError("runtimeTest.testDeliveryBudget must be between 1 and 64 local Queue deliveries.");
  }
  if (runtimeTest?.completionPause !== undefined
    && (runtimeTest.completionPause.expectedResultKind !== "committed_or_stale"
      || runtimeTest.completionPause.expectedNextKind !== "timer")) {
    fixtureError("runtimeTest.completionPause supports only the deterministic committed timer-successor boundary.");
  }
  const phase = checkpointKind === "negation_window" ? "response"
    : timerHandoffMs === undefined && !checkpointKind ? input.phase ?? "play" : "resolving";
  const deck = input.deck === undefined ? makeDeck() : validCards(input.deck, "deck");
  const discard = validCards(input.discard, "discard");
  if (timerHandoffMs !== undefined && discard.length === 0) fixtureError("A timer handoff needs a preexisting discard card.");
  uniqueCards(players, deck, discard);

  const roomId = crypto.randomUUID();
  const createdAt = Date.now();
  const credentials = await Promise.all(players.map(async (player) => {
    const playerId = crypto.randomUUID();
    const playerToken = token();
    return { ...player, id: playerId, token: playerToken, tokenHash: await tokenHash(playerToken), seat: players.indexOf(player) };
  }));
  const host = credentials[0];
  const controller = botRuntime
    ? { id: crypto.randomUUID(), token: token(), tokenHash: "" }
    : null;
  if (controller) controller.tokenHash = await tokenHash(controller.token);
  const hostPlayerId = controller?.id ?? host.id;
  const pendingJson = timerHandoffMs !== undefined ? JSON.stringify({
    kind: "discard_turn_handoff", version: 1, state: "waiting", eventId: crypto.randomUUID(),
    // The canonical handoff stores turn_seat as the already-selected next
    // seat; actorId identifies the player whose discard was just committed.
    actorId: credentials[(turnSeat + players.length - 1) % players.length].id, cardCount: 1, nextTurnSeat: turnSeat,
    deadline: createdAt + timerHandoffMs,
  }) : checkpointKind === "defeat_handoff" ? (() => {
    const target = credentials[turnSeat];
    if (target.alive || target.hp !== 0) fixtureError("A defeat handoff checkpoint requires a dead current turn owner.");
    const nextAlive = Array.from({ length: credentials.length - 1 }, (_, offset) => (turnSeat + offset + 1) % credentials.length)
      .find((seat) => credentials[seat]?.alive);
    if (nextAlive === undefined) fixtureError("A defeat handoff checkpoint requires another living player.");
    return JSON.stringify({
      kind: "defeat_handoff", version: 1, id: crypto.randomUUID(), targetId: target.id,
      resumePlayerId: target.id, expectedTurnSeat: turnSeat, expectedTurnEpoch: 0,
      expectedPhase: "resolving", expectedPendingJson: JSON.stringify({ kind: "dying", targetId: target.id,
        resumePlayerId: target.id, resumePhase: "draw" }), nextTurnSeat: nextAlive,
    });
  })() : checkpointKind === "peach_recovery" ? JSON.stringify({
    kind: "recovery_checkpoint", version: 1, id: crypto.randomUUID(), effect: "peach",
    records: [{ playerId: credentials[turnSeat].id, amountRecovered: 1,
      sourceId: credentials[turnSeat].id, reason: "peach" }],
    resume: { kind: "phase", phase: "play", playerId: credentials[turnSeat].id },
  }) : checkpointKind === "turn_end" ? JSON.stringify({
    kind: "turn_end_checkpoint", version: 1, id: crypto.randomUUID(),
    continuation: { kind: "turn_end_event", endingPlayerId: credentials[turnSeat].id,
      endingSeat: turnSeat, stage: "activation", resolvedEffectIds: [] },
  }) : checkpointKind === "unknown_resolving" ? JSON.stringify({
    kind: "unknown_resolving_checkpoint", version: 1, id: crypto.randomUUID(),
  }) : checkpointKind === "negation_window" ? JSON.stringify({
    kind: "negation_window", windowId: crypto.randomUUID(), openedAt: createdAt, deadline: createdAt + 8_000,
    startSeat: turnSeat, seatOrderPlayerIds: credentials.map(({ id }) => id),
    continuation: { kind: "negation", sourceId: credentials[turnSeat].id, remainingIds: [], negated: false,
      cardName: "Dismantle", effectTargetId: credentials[(turnSeat + 1) % credentials.length].id,
      resumePhase: "play", effect: { kind: "dismantle", targetId: credentials[(turnSeat + 1) % credentials.length].id } },
  }) : null;
  for (let attempt = 0; attempt < MAX_ROOM_CODE_ATTEMPTS; attempt += 1) {
    const code = roomCode();
    const statements = [
      db.prepare("INSERT INTO rooms (id, code, host_player_id, status, max_players, created_at, turn_seat, phase, deck_json, discard_json, log_json, pending_json, skill_state_json, last_activity_at, test_room) VALUES (?, ?, ?, 'playing', ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?)")
        .bind(roomId, code, hostPlayerId, players.length, createdAt, turnSeat, phase, JSON.stringify(deck), JSON.stringify(discard), pendingJson,
          JSON.stringify({ turnPlayerId: credentials[turnSeat].id }), createdAt, botRuntime ? 1 : 0),
      ...(schedulerLeaseOffsetMs === undefined ? [] : [db.prepare(`INSERT INTO bot_room_scheduler
        (room_id, lease_token, lease_until, actions_reserved, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)`)
        .bind(roomId, crypto.randomUUID(), createdAt + schedulerLeaseOffsetMs, createdAt, createdAt)]),
      ...credentials.map((player) => db.prepare("INSERT INTO players (id, room_id, name, token_hash, seat, role, ready, hero, hp, max_hp, hero_options_json, hand_json, judgement_json, equipment_json, alive, connected_at, is_test_player, controller_type) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?)")
        .bind(player.id, roomId, player.name, botRuntime ? player.tokenHash : input.testController ? host.tokenHash : player.tokenHash, player.seat, player.role, player.hero, player.hp, player.maxHp, JSON.stringify(player.hand), JSON.stringify(player.judgement), JSON.stringify(player.equipment), player.alive ? 1 : 0, createdAt, !botRuntime && input.testController && player.id !== host.id ? 1 : 0, botRuntime ? "bot" : "human")),
      ...(controller ? [db.prepare("INSERT INTO players (id, room_id, name, token_hash, seat, ready, hero_options_json, hand_json, judgement_json, equipment_json, alive, is_test_player, controller_type, connected_at) VALUES (?, ?, ?, ?, -1, 1, '[]', '[]', '[]', '{}', 0, 1, 'test', ?)")
        .bind(controller.id, roomId, "Headless Test Controller", controller.tokenHash, createdAt)] : []),
    ];
    try {
      await db.batch(statements);
      return {
        code,
        roomId,
        ...(controller ? { token: controller.token, testControllerId: controller.id } : {}),
        players: credentials.map(({ id, name, seat, role, hero, token: playerToken }) => ({ id, name, seat, role, hero,
          ...(!botRuntime ? { token: input.testController ? host.token : playerToken } : {}) })),
      };
    } catch (error) {
      if (attempt === MAX_ROOM_CODE_ATTEMPTS - 1) throw error;
      if (isRoomCodeConflict(error)) continue;
      if (!isCanonicalRoomInsertBlocked(error)) throw error;
      // The protected-room insert guard runs before the unique code constraint.
      const collision = await db.prepare("SELECT 1 AS present FROM rooms WHERE code = ? AND id <> ? LIMIT 1")
        .bind(code, roomId).first<{ present: number }>();
      if (!collision) throw error;
    }
  }
  throw new Error("Could not allocate a unique test fixture room code.");
}

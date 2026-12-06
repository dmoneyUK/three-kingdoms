/**
 * Server-owned continuation messages for the Bot progression transport.
 *
 * The Cloudflare Queue adapter maps `availableAt` to Queue's integer-second
 * delay; the in-memory transport remains the injectable local contract used
 * by fault-injection tests. Messages contain only durable room/actor/revision
 * identity; never put cards, roles, tokens or projections on this boundary.
 */

export type BotPacingKind =
  | "draw"
  | "response"
  | "hero_selection"
  | "card"
  | "skill"
  | "peach_rescue"
  | "discard"
  | "end_turn";

type PacingRange = readonly [minimumMs: number, maximumMs: number];

/** D62 pacing ranges, quantized by sampleBotDelayMs for Queue. */
export const BOT_PACING_RANGES_MS: Readonly<Record<BotPacingKind, PacingRange>> = Object.freeze({
  draw: [300, 800],
  response: [800, 2_000],
  hero_selection: [1_000, 1_000],
  card: [1_500, 3_500],
  skill: [1_500, 4_000],
  peach_rescue: [1_000, 3_000],
  discard: [1_000, 2_500],
  end_turn: [800, 1_800],
});

const PACING_KINDS = new Set<BotPacingKind>(Object.keys(BOT_PACING_RANGES_MS) as BotPacingKind[]);

function normalizedRandom(random: number) {
  if (!Number.isFinite(random)) return 0;
  return Math.max(0, Math.min(0.999999, random));
}

/**
 * Sample once per action revision.  Queue delayed delivery accepts whole
 * seconds, so sub-second proposals round up to one second instead of being
 * silently treated as an immediate wake.  Retries must reuse the persisted
 * availableAt value and must not call this function again.
 */
export function sampleBotDelayMs(kind: BotPacingKind, random = Math.random) {
  const [minimumMs, maximumMs] = BOT_PACING_RANGES_MS[kind];
  const sampled = minimumMs + (maximumMs - minimumMs) * normalizedRandom(random());
  return Math.max(1_000, Math.round(sampled / 1_000) * 1_000);
}

export function queueDelaySeconds(availableAt: number, now: number) {
  if (!Number.isFinite(availableAt) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((availableAt - now) / 1_000));
}

export type BotContinuationEvent = {
  version: 1;
  roomId: string;
  roomCode: string;
  botId: string;
  actionRevision: string;
  decisionId: string;
  availableAt: number;
  pacingKind: BotPacingKind;
};

export type BotContinuationDelivery = BotContinuationEvent;

export function botContinuationKey(event: Pick<BotContinuationEvent, "roomId" | "botId" | "actionRevision">) {
  return `${event.roomId}:${event.botId}:${event.actionRevision}`;
}

export function isBotContinuationEvent(value: unknown): value is BotContinuationEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const event = value as Record<string, unknown>;
  return event.version === 1
    && typeof event.roomId === "string" && event.roomId.trim().length > 0 && event.roomId.length <= 80
    && typeof event.roomCode === "string" && /^[A-Z0-9]{1,5}$/.test(event.roomCode)
    && typeof event.botId === "string" && event.botId.trim().length > 0 && event.botId.length <= 80
    && typeof event.actionRevision === "string" && event.actionRevision.trim().length > 0 && event.actionRevision.length <= 512
    && typeof event.decisionId === "string" && event.decisionId.trim().length > 0 && event.decisionId.length <= 80
    && typeof event.availableAt === "number" && Number.isSafeInteger(event.availableAt) && event.availableAt >= 0
    && typeof event.pacingKind === "string" && PACING_KINDS.has(event.pacingKind as BotPacingKind);
}

export function createBotContinuationEvent(input: Omit<BotContinuationEvent, "version">): BotContinuationEvent {
  const event: BotContinuationEvent = { version: 1, ...input };
  if (!isBotContinuationEvent(event)) throw new Error("Invalid Bot continuation event.");
  return event;
}

export interface BotContinuationTransport {
  /** Publish is at-least-once: duplicate logical deliveries must be harmless. */
  publish(event: BotContinuationEvent): Promise<void>;
}

/**
 * Local Queue-shaped transport.  `receiveDue` intentionally does not remove a
 * message; callers acknowledge only after canonical execution and the next
 * durable handoff are complete.  This models duplicate delivery without a
 * Cloudflare binding or a hidden timer.
 */
export class InMemoryBotContinuationTransport implements BotContinuationTransport {
  private readonly messages = new Map<string, BotContinuationEvent>();

  constructor(private readonly failPublish?: (event: BotContinuationEvent) => boolean) {}

  async publish(event: BotContinuationEvent) {
    if (!isBotContinuationEvent(event)) throw new Error("Invalid Bot continuation event.");
    if (this.failPublish?.(event)) throw new Error("bot_continuation_publish_failed");
    const key = botContinuationKey(event);
    if (!this.messages.has(key)) this.messages.set(key, { ...event });
  }

  receiveDue(now: number) {
    return [...this.messages.values()]
      .filter((event) => event.availableAt <= now)
      .sort((left, right) => left.availableAt - right.availableAt || botContinuationKey(left).localeCompare(botContinuationKey(right)))
      .map((event) => ({ ...event }));
  }

  acknowledge(event: Pick<BotContinuationEvent, "roomId" | "botId" | "actionRevision">) {
    return this.messages.delete(botContinuationKey(event));
  }

  pending() {
    return [...this.messages.values()].map((event) => ({ ...event }));
  }
}

type ContinuationDatabase = Pick<D1Database, "prepare">;
type DurableBotWork = {
  decision_id: string;
  bot_id: string;
  action_revision: string;
  status: string;
  available_at: number;
};

const SETTLED_WORK = new Set(["consumed", "waiting_for_human", "unsupported", "stale", "failed"]);

export type PersistedContinuationResult =
  | { status: "published"; event: BotContinuationEvent; inserted: boolean }
  | { status: "already_settled"; event: null; inserted: false }
  | { status: "missing"; event: null; inserted: false };

/**
 * Persist the next action before publishing it.  There is intentionally no
 * claim of an atomic D1/Queue transaction: if publish throws, the pending
 * `bot_work` row remains the recovery proof and the predecessor delivery must
 * not be acknowledged.  A retry reuses its stored decision/due time.
 */
export async function persistAndPublishBotContinuation(
  db: ContinuationDatabase,
  event: BotContinuationEvent,
  transport: BotContinuationTransport,
): Promise<PersistedContinuationResult> {
  const inserted = await db.prepare(`INSERT OR IGNORE INTO bot_work
    (decision_id, room_id, bot_id, action_revision, status, attempts, available_at, budget_reserved, created_at, updated_at)
    SELECT ?, ?, ?, ?, 'pending', 0, ?, 0, ?, ?
    WHERE EXISTS (SELECT 1 FROM rooms WHERE id = ? AND code = ? AND status IN ('heroes','playing'))
      AND EXISTS (SELECT 1 FROM players WHERE room_id = ? AND id = ? AND controller_type = 'bot' AND is_test_player = 0)`)
    .bind(event.decisionId, event.roomId, event.botId, event.actionRevision, event.availableAt, event.availableAt, event.availableAt,
      event.roomId, event.roomCode, event.roomId, event.botId)
    .run();
  const durable = await db.prepare(`SELECT decision_id, bot_id, action_revision, status, available_at
    FROM bot_work WHERE room_id = ? AND bot_id = ? AND action_revision = ?`)
    .bind(event.roomId, event.botId, event.actionRevision)
    .first<DurableBotWork>();
  if (!durable) return { status: "missing", event: null, inserted: false };
  if (SETTLED_WORK.has(durable.status)) return { status: "already_settled", event: null, inserted: false };

  const durableEvent = createBotContinuationEvent({
    roomId: event.roomId,
    roomCode: event.roomCode,
    botId: durable.bot_id,
    actionRevision: durable.action_revision,
    decisionId: durable.decision_id,
    availableAt: durable.available_at,
    pacingKind: event.pacingKind,
  });
  await transport.publish(durableEvent);
  return { status: "published", event: durableEvent, inserted: (inserted.meta.changes ?? 0) > 0 };
}

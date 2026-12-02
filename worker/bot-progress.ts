import {
  botContinuationKey,
  createBotContinuationEvent,
  isBotContinuationEvent,
  queueDelaySeconds,
  type BotContinuationEvent,
  type BotContinuationTransport,
} from "./bot-continuation-transport";

/** A room-scoped wake carries no private game data. D1 remains authoritative. */
export type BotRoomWakeMessage = {
  version: 1;
  kind: "room_wake";
  roomCode: string;
  availableAt: number;
};

export type BotProgressQueueMessage = BotContinuationEvent | BotRoomWakeMessage;

export function isBotRoomWakeMessage(value: unknown): value is BotRoomWakeMessage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const message = value as Record<string, unknown>;
  return message.version === 1
    && message.kind === "room_wake"
    && typeof message.roomCode === "string"
    && /^[A-Z0-9]{1,5}$/.test(message.roomCode)
    && typeof message.availableAt === "number"
    && Number.isSafeInteger(message.availableAt)
    && message.availableAt >= 0;
}

export function isBotProgressQueueMessage(value: unknown): value is BotProgressQueueMessage {
  return isBotContinuationEvent(value) || isBotRoomWakeMessage(value);
}

export interface BotQueueBinding {
  send(message: BotProgressQueueMessage, options?: { delaySeconds?: number }): Promise<void>;
}

/** A timer-only room wake carries no actor or private game state. */
export interface BotRoomWakeTransport {
  publish(roomCode: string, availableAt: number): Promise<void>;
}

/**
 * A Queue continuation identifies the room revision that needs attention; its
 * actor is only a wake hint.  The legal responder must be re-read from the
 * authoritative room snapshot because a shared response window can move to a
 * different Bot while the message is delayed or redelivered.
 */
export function authoritativeBotActor(
  eligibleBotIds: readonly string[],
  deliveredBotId?: string | null,
): string | null {
  if (deliveredBotId && eligibleBotIds.includes(deliveredBotId)) return deliveredBotId;
  return eligibleBotIds[0] ?? null;
}

export interface BotProgressStub {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface BotProgressNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): BotProgressStub;
}

export interface BotProgressRecovery {
  /** Arm the independent room wake before a canonical D1 mutation. */
  arm(roomCode: string, availableAt: number): Promise<void>;
  /** Remove a fallback wake after a terminal or human-owned state is proven. */
  clear(roomCode: string): Promise<void>;
}

function roomProgressRequest(path: "/arm" | "/clear", body: Record<string, unknown>) {
  return new Request(`https://bot-progress.invalid${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * Adapter used by the Worker and by the Durable Object. The namespace name is
 * the opaque room code, so an alarm is isolated to one room without exposing
 * player or card state in object storage or Queue messages.
 */
export function createBotProgressRecovery(namespace: BotProgressNamespace): BotProgressRecovery {
  async function call(roomCode: string, path: "/arm" | "/clear", body: Record<string, unknown>) {
    const id = namespace.idFromName(roomCode);
    const response = await namespace.get(id).fetch(roomProgressRequest(path, body));
    if (!response.ok) throw new Error(`bot_progress_${path.slice(1)}_failed`);
  }

  return {
    arm: (roomCode, availableAt) => call(roomCode, "/arm", { roomCode, availableAt }),
    clear: (roomCode) => call(roomCode, "/clear", { roomCode }),
  };
}

/** Queue producer adapter. Queue delivery is at-least-once; D1/CAS fences duplicates. */
export function createBotQueueTransport(queue: BotQueueBinding, clock: () => number = () => Date.now()): BotContinuationTransport {
  return {
    async publish(event) {
      if (!isBotContinuationEvent(event)) throw new Error("Invalid Bot continuation event.");
      await queue.send(event, { delaySeconds: queueDelaySeconds(event.availableAt, clock()) });
    },
  };
}

/** Queue adapter for canonical timer/deadline checkpoints with no Bot actor. */
export function createBotRoomWakeTransport(queue: BotQueueBinding, clock: () => number = () => Date.now()): BotRoomWakeTransport {
  return {
    async publish(roomCode, availableAt) {
      const message = createRoomWakeMessage(roomCode, availableAt);
      await queue.send(message, { delaySeconds: queueDelaySeconds(availableAt, clock()) });
    },
  };
}

/**
 * The Durable Object alarm and direct Queue publish may both wake the same
 * revision. Keeping this helper explicit makes the idempotency boundary easy
 * to test: no message is acknowledged until D1's unique revision row fences
 * the canonical action.
 */
export function createRoomWakeMessage(roomCode: string, availableAt: number): BotRoomWakeMessage {
  const message: BotRoomWakeMessage = { version: 1, kind: "room_wake", roomCode, availableAt };
  if (!isBotRoomWakeMessage(message)) throw new Error("Invalid Bot room wake message.");
  return message;
}

export function sameContinuationRevision(left: Pick<BotContinuationEvent, "roomId" | "botId" | "actionRevision">, right: Pick<BotContinuationEvent, "roomId" | "botId" | "actionRevision">) {
  return botContinuationKey(left) === botContinuationKey(right);
}

// Keep the constructor imported in this module's public graph so malformed
// boundary messages cannot be created by an adapter without validation.
export { createBotContinuationEvent };

import { createRoomWakeMessage, isBotRoomWakeMessage, type BotProgressQueueMessage } from "./bot-progress";

type StorageLike = {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  setAlarm(scheduledTime: number): Promise<void>;
  deleteAlarm(): Promise<void>;
};

export type BotProgressDurableObjectState = { storage: StorageLike };

export type BotProgressDurableObjectEnv = {
  BOT_CONTINUATIONS: {
    send(message: BotProgressQueueMessage): Promise<void>;
  };
};

type StoredWake = { roomCode: string; availableAt: number };

function readArmRequest(value: unknown): StoredWake | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const roomCode = typeof body.roomCode === "string" ? body.roomCode.toUpperCase() : "";
  const availableAt = body.availableAt;
  if (!/^[A-Z0-9]{1,5}$/.test(roomCode) || typeof availableAt !== "number"
    || !Number.isSafeInteger(availableAt) || availableAt < 0) return null;
  return { roomCode, availableAt };
}

function readRoomCode(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const roomCode = typeof (value as Record<string, unknown>).roomCode === "string"
    ? String((value as Record<string, unknown>).roomCode).toUpperCase()
    : "";
  return /^[A-Z0-9]{1,5}$/.test(roomCode) ? roomCode : null;
}

/**
 * One SQLite-backed Durable Object per room. Its alarm is deliberately armed
 * before a canonical game mutation, so a Worker dying after D1 commit but
 * before Queue publish still has an independent at-least-once wake source.
 */
export class BotProgressAlarm {
  constructor(
    private readonly state: BotProgressDurableObjectState,
    private readonly env: BotProgressDurableObjectEnv,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    let body: unknown = null;
    try { body = await request.json(); } catch { /* fail closed below */ }

    if (path === "/arm" && request.method === "POST") {
      const next = readArmRequest(body);
      if (!next) return Response.json({ error: "Invalid room wake." }, { status: 400 });
      const current = await this.state.storage.get<StoredWake>("wake");
      // Never shorten an already scheduled fallback. A direct Queue message
      // may be earlier; the alarm is only the independent recovery path.
      const stored = current && current.availableAt > next.availableAt ? current : next;
      await this.state.storage.put("wake", stored);
      await this.state.storage.setAlarm(Math.max(Date.now(), stored.availableAt));
      return Response.json({ armed: true, availableAt: stored.availableAt });
    }

    if (path === "/clear" && request.method === "POST") {
      const roomCode = readRoomCode(body);
      if (!roomCode) return Response.json({ error: "Invalid room wake." }, { status: 400 });
      await this.state.storage.delete("wake");
      await this.state.storage.deleteAlarm();
      return Response.json({ cleared: true });
    }

    return Response.json({ error: "Not found." }, { status: 404 });
  }

  async alarm(): Promise<void> {
    const wake = await this.state.storage.get<StoredWake>("wake");
    if (!wake) return;
    const message = createRoomWakeMessage(wake.roomCode, wake.availableAt);
    if (!isBotRoomWakeMessage(message)) throw new Error("Invalid Bot room wake message.");
    // Throwing preserves the stored wake and asks Cloudflare to retry the
    // alarm with exponential backoff. Delete only after Queue accepts it.
    await this.env.BOT_CONTINUATIONS.send(message);
    await this.state.storage.delete("wake");
  }
}

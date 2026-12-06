import { AsyncLocalStorage } from "node:async_hooks";
import type { BotProgressRecovery, BotRoomIdentity } from "./bot-progress";

type D1Statement = D1PreparedStatement;
type Guard = {
  identity: BotRoomIdentity;
  recovery: BotProgressRecovery;
  mutationId: string;
  expiresAt: number;
  prepared: Promise<void> | null;
};

const currentGuard = new AsyncLocalStorage<Guard>();
const preparedQueries = new WeakMap<object, string>();

export type BotD1AccessStats = {
  roundTrips: number;
  readRoundTrips: number;
  writeRoundTrips: number;
  batchRoundTrips: number;
  statements: number;
  readStatements: number;
  writeStatements: number;
  unknownStatements: number;
};

const currentD1AccessStats = new AsyncLocalStorage<BotD1AccessStats>();

export function withBotD1AccessStats<T>(stats: BotD1AccessStats, work: () => Promise<T>): Promise<T> {
  return currentD1AccessStats.run(stats, work);
}

export function createBotD1AccessStats(): BotD1AccessStats {
  return { roundTrips: 0, readRoundTrips: 0, writeRoundTrips: 0, batchRoundTrips: 0,
    statements: 0, readStatements: 0, writeStatements: 0, unknownStatements: 0 };
}

function readOrWrite(sql: string): "read" | "write" | "unknown" {
  if (!sql.trim()) return "unknown";
  return isWriteQuery(sql) ? "write" : "read";
}

function recordD1Access(sql: string, batch = false) {
  const stats = currentD1AccessStats.getStore();
  if (!stats) return;
  const classification = readOrWrite(sql);
  stats.roundTrips += 1;
  stats.statements += 1;
  if (classification === "read") { stats.readRoundTrips += 1; stats.readStatements += 1; }
  else if (classification === "write") { stats.writeRoundTrips += 1; stats.writeStatements += 1; }
  else stats.unknownStatements += 1;
  if (batch) stats.batchRoundTrips += 1;
}

function recordD1BatchAccess(statements: D1Statement[]) {
  const stats = currentD1AccessStats.getStore();
  if (!stats) return;
  stats.roundTrips += 1;
  stats.batchRoundTrips += 1;
  stats.statements += statements.length;
  for (const statement of statements) {
    const classification = readOrWrite(preparedQueries.get(statement) ?? "");
    if (classification === "read") stats.readStatements += 1;
    else if (classification === "write") stats.writeStatements += 1;
    else stats.unknownStatements += 1;
  }
  // A D1 batch is one API roundtrip even when it contains both reads and writes.
  if (statements.every((statement) => readOrWrite(preparedQueries.get(statement) ?? "") === "read")) stats.readRoundTrips += 1;
  else stats.writeRoundTrips += 1;
}

/** Count a raw Worker D1 access that intentionally bypasses the route wrapper. */
export function recordBotD1Access(sql: string) {
  recordD1Access(sql);
}

export function recordBotD1BatchAccess(sql: readonly string[]) {
  const stats = currentD1AccessStats.getStore();
  if (!stats) return;
  stats.roundTrips += 1;
  stats.readRoundTrips += 1;
  stats.batchRoundTrips += 1;
  stats.statements += sql.length;
  for (const statement of sql) {
    const classification = readOrWrite(statement);
    if (classification === "read") stats.readStatements += 1;
    else if (classification === "write") stats.writeStatements += 1;
    else stats.unknownStatements += 1;
  }
}

export class BotMutationPrepareError extends Error {
  constructor() {
    super("bot_mutation_prepare_failed");
    this.name = "BotMutationPrepareError";
  }
}

function isWriteQuery(sql: string) {
  const normalized = sql.replace(/^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*/g, "").trimStart();
  if (/^(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|VACUUM|REINDEX)\b/i.test(normalized)) return true;
  return /^WITH\b[\s\S]*\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(normalized);
}

async function prepareMutation() {
  const guard = currentGuard.getStore();
  if (!guard) return;
  guard.prepared ??= guard.recovery.prepareMutation(guard.identity, guard.mutationId, guard.expiresAt)
    .catch(() => { throw new BotMutationPrepareError(); });
  await guard.prepared;
}

/** Keep one durable intent across all writes in a single authenticated request. */
export async function withBotMutationGuard<T>(
  identity: BotRoomIdentity | null,
  recovery: BotProgressRecovery | null,
  work: () => Promise<T>,
): Promise<T> {
  if (!identity || !recovery) return work();
  const active = currentGuard.getStore();
  if (active?.identity.roomId === identity.roomId && active.identity.roomCode === identity.roomCode) {
    // A nested canonical route shares the outer authenticated mutation intent.
    // The parent remains responsible for finishing it after every nested write.
    return work();
  }
  const guard: Guard = {
    identity,
    recovery,
    mutationId: crypto.randomUUID(),
    expiresAt: Date.now() + 10_000,
    prepared: null,
  };
  return currentGuard.run(guard, async () => {
    try {
      return await work();
    } finally {
      if (guard.prepared) {
        try {
          await guard.prepared;
          await recovery.finishMutation(identity, guard.mutationId);
        } catch {
          // The prepare alarm remains the recovery obligation if a post-commit
          // finish call fails. Do not turn a committed user action into a
          // misleading retry response.
          console.warn(JSON.stringify({ event: "bot_mutation_finish_deferred", roomId: identity.roomId }));
        }
      }
    }
  });
}

function wrapStatement(statement: D1Statement, sql: string): D1Statement {
  preparedQueries.set(statement, sql);
  return new Proxy(statement, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === "bind" && typeof value === "function") {
        return (...parameters: unknown[]) => wrapStatement(Reflect.apply(value, target, parameters), sql);
      }
      if (["run", "all", "first", "raw"].includes(String(property)) && typeof value === "function") {
        return async (...arguments_: unknown[]) => {
          recordD1Access(sql);
          if (isWriteQuery(sql)) await prepareMutation();
          return await Reflect.apply(value, target, arguments_);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** Wrap the route's D1 access so intent is durable immediately before writes. */
export function botMutationGuardedDatabase(database: D1Database): D1Database {
  return new Proxy(database, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === "prepare" && typeof value === "function") {
        return (sql: string) => wrapStatement(Reflect.apply(value, target, [sql]), sql);
      }
      if (property === "batch" && typeof value === "function") {
        return async (statements: D1Statement[]) => {
          recordD1BatchAccess(statements);
          if (statements.some((statement) => isWriteQuery(preparedQueries.get(statement) ?? ""))) await prepareMutation();
          return await Reflect.apply(value, target, [statements]);
        };
      }
      if (property === "exec" && typeof value === "function") {
        return async (sql: string) => {
          recordD1Access(sql);
          if (isWriteQuery(sql)) await prepareMutation();
          return await Reflect.apply(value, target, [sql]);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

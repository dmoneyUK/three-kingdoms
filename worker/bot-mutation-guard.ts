import { AsyncLocalStorage } from "node:async_hooks";
import type { BotProgressRecovery, BotRoomIdentity } from "./bot-progress";

type D1Statement = D1PreparedStatement;
type OwnedMutationIntent = { mutationId: string; expiresAt: number };
type Guard = {
  identity: BotRoomIdentity;
  recovery: BotProgressRecovery;
  intents: OwnedMutationIntent[];
  preparePromise: Promise<OwnedMutationIntent> | null;
  writesStarted: boolean;
  writeMayHaveCompletedAfterExpiry: boolean;
  now: () => number;
  uuid: () => string;
};

type LocalMutationWritePause = {
  entered: boolean;
  released: boolean;
  timer: ReturnType<typeof setTimeout>;
};

const currentGuard = new AsyncLocalStorage<Guard>();
const preparedQueries = new WeakMap<object, string>();
const localTurnBoundaryPauses = new Map<string, LocalMutationWritePause>();

const TURN_BOUNDARY_WRITE_PREFIX = "UPDATE rooms SET phase = ?, pending_json = ?, log_json = ?, discard_json = ?, deck_json = ?";

/** Capability-gated Worker tests may pause after this canonical write commits. */
export function armLocalTurnBoundaryMutationPause(roomId: string) {
  if (localTurnBoundaryPauses.has(roomId)) return false;
  localTurnBoundaryPauses.set(roomId, {
    entered: false,
    released: false,
    timer: setTimeout(() => releaseLocalTurnBoundaryMutationPause(roomId), 25_000),
  });
  return true;
}

export function localTurnBoundaryMutationPauseStatus(roomId: string) {
  const pause = localTurnBoundaryPauses.get(roomId);
  return pause ? { armed: true, entered: pause.entered, released: pause.released } : { armed: false, entered: false, released: false };
}

export function releaseLocalTurnBoundaryMutationPause(roomId: string) {
  const pause = localTurnBoundaryPauses.get(roomId);
  if (!pause) return false;
  pause.released = true;
  clearTimeout(pause.timer);
  if (!pause.entered) localTurnBoundaryPauses.delete(roomId);
  return true;
}

export function clearLocalTurnBoundaryMutationPauses() {
  for (const roomId of localTurnBoundaryPauses.keys()) releaseLocalTurnBoundaryMutationPause(roomId);
}

async function waitAtLocalTurnBoundaryMutationPause(sql: string) {
  const guard = currentGuard.getStore();
  if (!guard || !sql.trimStart().startsWith(TURN_BOUNDARY_WRITE_PREFIX)) return;
  const pause = localTurnBoundaryPauses.get(guard.identity.roomId);
  if (!pause || pause.entered) return;
  pause.entered = true;
  // Use a local flag rather than resolving a promise from another Worker
  // request: Miniflare may cancel that request context when one resolves it.
  try {
    while (!pause.released) await new Promise<void>((resolve) => setTimeout(resolve, 5));
  } finally {
    if (localTurnBoundaryPauses.get(guard.identity.roomId) === pause) localTurnBoundaryPauses.delete(guard.identity.roomId);
  }
}

export type BotD1AwaitKind = "read" | "write" | "batch_read" | "batch_write" | "batch_unknown";
export type BotD1AwaitEvidence = {
  startWallMs: number;
  startMonoMs: number;
  elapsedMs: number;
  clockStable: boolean;
  active: boolean;
  inFlight: number;
  uncovered: number;
  omitted: number;
  spans: { kind: BotD1AwaitKind; startMs: number; endMs: number }[];
};

export type BotD1AccessStats = {
  roundTrips: number;
  readRoundTrips: number;
  writeRoundTrips: number;
  batchRoundTrips: number;
  statements: number;
  readStatements: number;
  writeStatements: number;
  unknownStatements: number;
  awaitEvidence?: BotD1AwaitEvidence;
};

const MAX_LOCAL_D1_AWAIT_SPANS = 96;

/** Enabled only for an explicitly opted-in local diagnostic dispatch. */
export function startLocalBotD1AwaitEvidence(stats: BotD1AccessStats | undefined) {
  if (!stats) return;
  stats.awaitEvidence = { startWallMs: Date.now(), startMonoMs: performance.now(), elapsedMs: 0,
    clockStable: true, active: true, inFlight: 0, uncovered: 0, omitted: 0, spans: [] };
}

export function finishLocalBotD1AwaitEvidence(stats: BotD1AccessStats | undefined) {
  const evidence = stats?.awaitEvidence;
  if (!evidence) return;
  evidence.active = false;
  evidence.elapsedMs = Math.max(0, Math.round(performance.now() - evidence.startMonoMs));
  if (Math.abs(Date.now() - evidence.startWallMs - evidence.elapsedMs) > 25) evidence.clockStable = false;
}

/** Time only the D1 promise, excluding mutation-intent and test-pause work. */
function localTimedD1Call<T>(kind: BotD1AwaitKind | D1Statement[], call: () => Promise<T>): Promise<T> {
  const evidence = currentD1AccessStats.getStore()?.awaitEvidence;
  if (!evidence?.active) return call();
  const classification = typeof kind === "string" ? kind : localBatchKind(kind);
  evidence.inFlight += 1;
  const startMs = Math.max(0, Math.round(performance.now() - evidence.startMonoMs));
  return (async () => {
    try { return await call(); }
    finally {
      evidence.inFlight -= 1;
      if (evidence.active) {
        const endMs = Math.max(startMs, Math.round(performance.now() - evidence.startMonoMs));
        if (Math.abs(Date.now() - evidence.startWallMs - endMs) > 25) evidence.clockStable = false;
        if (evidence.spans.length < MAX_LOCAL_D1_AWAIT_SPANS) evidence.spans.push({ kind: classification, startMs, endMs });
        else evidence.omitted += 1;
      }
    }
  })();
}

function localBatchKind(statements: D1Statement[]): BotD1AwaitKind {
  const kinds = statements.map((statement) => readOrWrite(preparedQueries.get(statement) ?? ""));
  if (kinds.includes("unknown")) return "batch_unknown";
  return kinds.includes("write") ? "batch_write" : "batch_read";
}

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
  const evidence = currentD1AccessStats.getStore()?.awaitEvidence;
  if (evidence?.active) evidence.uncovered += 1;
  recordD1Access(sql);
}

export function recordBotD1BatchAccess(sql: readonly string[]) {
  const stats = currentD1AccessStats.getStore();
  if (!stats) return;
  if (stats.awaitEvidence?.active) stats.awaitEvidence.uncovered += 1;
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

const MUTATION_INTENT_TTL_MS = 10_000;
const MUTATION_INTENT_RENEW_BEFORE_MS = 1_000;

async function prepareMutation(): Promise<OwnedMutationIntent | null> {
  const guard = currentGuard.getStore();
  if (!guard) return null;
  const reusable = () => {
    const latest = guard.intents.at(-1);
    return latest && latest.expiresAt > guard.now() + MUTATION_INTENT_RENEW_BEFORE_MS ? latest : null;
  };
  const current = reusable();
  if (current) return current;
  if (guard.preparePromise) {
    try { await guard.preparePromise; }
    catch { throw new BotMutationPrepareError(); }
    const shared = reusable();
    if (shared) return shared;
  }
  const intent = { mutationId: guard.uuid(), expiresAt: guard.now() + MUTATION_INTENT_TTL_MS };
  const acquisition = (async () => {
    try { await guard.recovery.prepareMutation(guard.identity, intent.mutationId, intent.expiresAt); }
    catch { throw new BotMutationPrepareError(); }
    guard.intents.push(intent);
    return intent;
  })();
  guard.preparePromise = acquisition;
  try { return await acquisition; }
  finally { if (guard.preparePromise === acquisition) guard.preparePromise = null; }
}

async function finishMutationGuard(guard: Guard) {
  const requestEndedAt = guard.now();
  const intentExpiredAtRequestEnd = guard.intents.some((intent) => intent.expiresAt <= requestEndedAt);
  let finishFailed = false;
  for (const intent of guard.intents) {
    try { await guard.recovery.finishMutation(guard.identity, intent.mutationId); }
    catch { finishFailed = true; }
  }
  if (!guard.writesStarted || !guard.writeMayHaveCompletedAfterExpiry && !intentExpiredAtRequestEnd && !finishFailed) {
    if (finishFailed) console.warn(JSON.stringify({ event: "bot_mutation_finish_deferred", errorCode: "finish_mutation_failed" }));
    return;
  }

  // A write may have committed after DO expiry cleanup removed its original
  // intent. A new prepare/finish pair records a final fenced reconciliation
  // wake for this known authenticated request.
  const wakeIntent = { mutationId: guard.uuid(), expiresAt: guard.now() + MUTATION_INTENT_TTL_MS };
  try {
    await guard.recovery.prepareMutation(guard.identity, wakeIntent.mutationId, wakeIntent.expiresAt);
    await guard.recovery.finishMutation(guard.identity, wakeIntent.mutationId);
  } catch {
    console.warn(JSON.stringify({ event: "bot_mutation_late_write_wake_deferred", errorCode: "recovery_intent_failed" }));
  }
}

async function prepareLiveWriteIntent(): Promise<OwnedMutationIntent | null> {
  const guard = currentGuard.getStore();
  if (!guard) return null;
  let intent = await prepareMutation();
  // Time may advance while a concurrent acquisition is shared. Never enter a
  // D1 write with an intent inside its one-second safety margin.
  if (!intent || intent.expiresAt <= guard.now() + MUTATION_INTENT_RENEW_BEFORE_MS) intent = await prepareMutation();
  if (!intent || intent.expiresAt <= guard.now()) throw new BotMutationPrepareError();
  return intent;
}

/** Keep one durable intent across all writes in a single authenticated request. */
export async function withBotMutationGuard<T>(
  identity: BotRoomIdentity | null,
  recovery: BotProgressRecovery | null,
  work: () => Promise<T>,
  options: { now?: () => number; uuid?: () => string } = {},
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
    intents: [],
    preparePromise: null,
    writesStarted: false,
    writeMayHaveCompletedAfterExpiry: false,
    now: options.now ?? (() => Date.now()),
    uuid: options.uuid ?? (() => crypto.randomUUID()),
  };
  return currentGuard.run(guard, async () => {
    try {
      return await work();
    } finally {
      await finishMutationGuard(guard);
    }
  });
}

function wrapStatement(statement: D1Statement, sql: string): D1Statement {
  preparedQueries.set(statement, sql);
  const wrapped = new Proxy(statement, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === "bind" && typeof value === "function") {
        return (...parameters: unknown[]) => wrapStatement(Reflect.apply(value, target, parameters), sql);
      }
      if (["run", "all", "first", "raw"].includes(String(property)) && typeof value === "function") {
        return async (...arguments_: unknown[]) => {
          recordD1Access(sql);
          if (!isWriteQuery(sql)) return await localTimedD1Call("read", () => Reflect.apply(value, target, arguments_));
          const intent = await prepareLiveWriteIntent();
          guardStartedWrite();
          try {
            const result = await localTimedD1Call("write", () => Reflect.apply(value, target, arguments_));
            await waitAtLocalTurnBoundaryMutationPause(sql);
            guardFinishedWrite(intent);
            return result;
          } catch (error) {
            guardFinishedWrite(intent);
            throw error;
          }
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  preparedQueries.set(wrapped, sql);
  return wrapped;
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
          if (!statements.some((statement) => isWriteQuery(preparedQueries.get(statement) ?? ""))) {
            return await localTimedD1Call(statements, () => Reflect.apply(value, target, [statements]));
          }
          const intent = await prepareLiveWriteIntent();
          guardStartedWrite();
          try {
            const result = await localTimedD1Call(statements, () => Reflect.apply(value, target, [statements]));
            await waitAtLocalTurnBoundaryMutationPause(statements.map((statement) => preparedQueries.get(statement) ?? "").join("\n"));
            guardFinishedWrite(intent);
            return result;
          } catch (error) {
            guardFinishedWrite(intent);
            throw error;
          }
        };
      }
      if (property === "exec" && typeof value === "function") {
        return async (sql: string) => {
          recordD1Access(sql);
          if (!isWriteQuery(sql)) return await localTimedD1Call("read", () => Reflect.apply(value, target, [sql]));
          const intent = await prepareLiveWriteIntent();
          guardStartedWrite();
          try {
            const result = await localTimedD1Call("write", () => Reflect.apply(value, target, [sql]));
            await waitAtLocalTurnBoundaryMutationPause(sql);
            guardFinishedWrite(intent);
            return result;
          } catch (error) {
            guardFinishedWrite(intent);
            throw error;
          }
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

function guardStartedWrite() {
  const guard = currentGuard.getStore();
  if (guard) guard.writesStarted = true;
}

function guardFinishedWrite(intent: OwnedMutationIntent | null) {
  const guard = currentGuard.getStore();
  if (guard && intent && guard.now() >= intent.expiresAt) guard.writeMayHaveCompletedAfterExpiry = true;
}

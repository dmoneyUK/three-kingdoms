import { isSafeCounter, type CanonicalAckWitness, type CanonicalBootstrapInput, type CanonicalOperationInput,
  type CanonicalOutcome, type CanonicalPaidHandLossRestoreInput, type CanonicalPermit, type CanonicalSealEntry, type CanonicalSnapshot } from "./contracts";
import { compileCanonicalPlan, canonicalIntentDigest } from "./registry";
import { readCanonicalSnapshot } from "./room-snapshot";
import { createCanonicalPermitTransport } from "../../../../worker/canonical-permits";
import { BotProgressHttpError, type BotProgressNamespace } from "../../../../worker/bot-progress";
import { CanonicalPermitStore, type CanonicalLookup, type CanonicalStoreResult } from "./permit-store";

type LocalPermitRegistry = Map<string, Map<number, CanonicalPermit>>;
const localPermitRegistries = new WeakMap<object, LocalPermitRegistry>();

export type CanonicalRegistration =
  | { kind: "registered"; permit: CanonicalPermit; snapshot: CanonicalSnapshot }
  | { kind: "outcome"; outcome: CanonicalOutcome }
  | { kind: "blocked"; code: "schema_unavailable" | "room_missing" | "snapshot_invalid" | "stale_snapshot" | "attempt_unavailable" | "transaction_ambiguous" };

function registryFor(database: D1Database): LocalPermitRegistry {
  const key = database as unknown as object;
  const found = localPermitRegistries.get(key);
  if (found) return found;
  const created: LocalPermitRegistry = new Map();
  localPermitRegistries.set(key, created);
  return created;
}

function remember(database: D1Database, permit: CanonicalPermit): void {
  const registry = registryFor(database);
  let room = registry.get(permit.roomUuid);
  if (!room) { room = new Map(); registry.set(permit.roomUuid, room); }
  room.set(permit.sequence, permit);
}

function expectedOperationSnapshot(snapshot: CanonicalSnapshot): boolean {
  const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
  return Boolean(control && control.lifecycle === "active" && control.scheduler_initialized === 1
    && snapshot.scratchCount === 0 && control.reserved_high - control.acked_through < 32
    && isSafeCounter(control.reserved_high) && control.reserved_high < Number.MAX_SAFE_INTEGER);
}

function safeMutationId(sequence: number): string {
  return `${sequence}:${globalThis.crypto.randomUUID().replaceAll("-", "").toLowerCase()}`;
}

export async function bootstrapCanonicalTestLobby(store: CanonicalPermitStore,
  input: CanonicalBootstrapInput): Promise<CanonicalStoreResult> {
  if (!Number.isSafeInteger(input.now) || input.now < 0 || !Number.isInteger(input.maxPlayers)
    || input.maxPlayers < 2 || input.maxPlayers > 7 || !input.roomUuid || !input.roomCode
    || !input.hostId || !input.hostName || !input.tokenHash) return { kind: "blocked", code: "receipt_mismatch" };
  return store.bootstrap(input);
}

export async function initializeCanonicalLocalTestLatch(store: CanonicalPermitStore,
  roomUuid: string, roomCode: string): Promise<CanonicalStoreResult> {
  return store.initializeLocalTestLatch(roomUuid, roomCode);
}

/** Reserve exactly the next fixed-kind permit. The local sequence allocator is test scaffolding only. */
export async function registerCanonicalOperation(database: D1Database, roomUuid: string, roomCode: string,
  input: CanonicalOperationInput): Promise<CanonicalRegistration> {
  const store = new CanonicalPermitStore(database);
  if (!(await store.checkSchema())) return { kind: "blocked", code: "schema_unavailable" };
  const read = await readCanonicalSnapshot(database, roomUuid, roomCode);
  if (read.kind === "missing") return { kind: "blocked", code: "room_missing" };
  if (read.kind === "blocked") return { kind: "blocked", code: read.reason === "schema_unavailable" ? "schema_unavailable" : "snapshot_invalid" };
  const snapshot = read.snapshot;
  if (!expectedOperationSnapshot(snapshot) || snapshot.protocol.kind !== "protected") {
    return { kind: "blocked", code: "stale_snapshot" };
  }
  const sequence = snapshot.protocol.control.reserved_high + 1;
  if (!isSafeCounter(sequence) || sequence <= 0) return { kind: "blocked", code: "attempt_unavailable" };
  const permit: CanonicalPermit = {
    roomUuid,
    sequence,
    mutationId: safeMutationId(sequence),
    intentDigest: "0".repeat(64),
    operationKind: input.kind === "w01_join" ? "f1.w01.join"
      : input.kind === "w19_ready" ? "f1.test.w19.ready"
      : input.kind === "w02_enable_all_bot" ? "f1.test.w02.enable_all_bot"
        : input.kind === "w02_add_test_seats" ? "f1.test.w02.add_test_seats"
          : input.kind === "w02_add_bot" ? "f1.w02.add_bot"
          : input.kind === "w02_remove_bot" ? "f1.w02.remove_bot"
          : input.kind === "w02_enable_test_room" ? "f1.test.w02.enable_test_room"
            : input.kind === "w02_configure_test_hands" ? "f1.test.w02.configure_test_hands"
                : input.kind === "w07_shared_submission" ? "f1.test.w07.shared_submission"
                : input.kind === "w07_negation_submission" ? "f1.test.w07.negation_submission"
                : input.kind === "w03_start_heroes" ? "f1.w03.start_heroes"
                : input.kind === "w03_choose_hero" ? "f1.w03.choose_hero"
                  : input.kind === "w03_initial_deal" ? "f1.w03.initial_deal"
                    : input.kind === "w05_play" || input.kind === "w05_stratagem_root" || input.kind === "w05_stratagem_continue" ? "f1.w05.play"
                      : input.kind === "w06_paid_hand_loss_restore" ? "f1.w06.paid_hand_loss_restore"
                        : input.kind === "phase_resume" ? "f1.phase_resume" : "f1.w04.transition",
  };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);
  const preflight = await compileCanonicalPlan(snapshot, permit, input);
  if (preflight.kind !== "plan") return {
    kind: "blocked",
    code: preflight.reason === "receipt_mismatch" || preflight.reason === "unsupported_operation"
      ? "stale_snapshot" : preflight.reason,
  };
  const registered = await store.register(permit);
  if (registered.kind !== "ok") {
    if (registered.kind === "outcome") return { kind: "outcome", outcome: registered.outcome };
    return { kind: "blocked", code: registered.code };
  }
  remember(database, permit);
  const afterRegistration = await readCanonicalSnapshot(database, roomUuid, roomCode);
  if (afterRegistration.kind !== "snapshot") {
    return { kind: "outcome", outcome: { kind: "unknown", permit } };
  }
  return { kind: "registered", permit, snapshot: afterRegistration.snapshot };
}

export async function executeRegisteredCanonicalOperation(store: CanonicalPermitStore,
  permit: CanonicalPermit, snapshot: CanonicalSnapshot, input: CanonicalOperationInput): Promise<CanonicalStoreResult> {
  const compiled = await compileCanonicalPlan(snapshot, permit, input);
  if (compiled.kind !== "plan") return { kind: "blocked", code: compiled.reason };
  return store.apply(compiled.plan);
}

export async function executeCanonicalOperation(database: D1Database, roomUuid: string, roomCode: string,
  input: CanonicalOperationInput): Promise<CanonicalStoreResult> {
  const store = new CanonicalPermitStore(database);
  const registered = await registerCanonicalOperation(database, roomUuid, roomCode, input);
  if (registered.kind === "outcome") return { kind: "outcome", outcome: registered.outcome };
  if (registered.kind === "blocked") return { kind: "blocked", code: registered.code };
  return executeRegisteredCanonicalOperation(store, registered.permit, registered.snapshot, input);
}

/** Use the room DO for the permit and require its separate coverage before acknowledging success. */
export async function executeCanonicalPaidHandLossRestore(database: Parameters<typeof readCanonicalSnapshot>[0],
  namespace: BotProgressNamespace | undefined,
  identity: { roomId: string; roomCode: string }, input: CanonicalPaidHandLossRestoreInput): Promise<200 | 409 | 503> {
  if (!namespace) return 503;
  const transport = createCanonicalPermitTransport(namespace);
  const store = new CanonicalPermitStore(database);
  try {
    await transport.initialize(identity);
    const { permit } = await transport.allocate(identity, input);
    if (permit.operationKind !== "f1.w06.paid_hand_loss_restore") return 503;
    const read = await readCanonicalSnapshot(database, identity.roomId, identity.roomCode);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected") return 503;
    const applied = await executeRegisteredCanonicalOperation(store, permit, read.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") {
      return applied.kind === "blocked" && String(applied.code) === "stale_snapshot" ? 409 : 503;
    }
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed"
      || receipt.permit.roomUuid !== identity.roomId || receipt.permit.sequence !== permit.sequence
      || receipt.permit.mutationId !== permit.mutationId || receipt.permit.intentDigest !== permit.intentDigest
      || receipt.permit.operationKind !== permit.operationKind || receipt.permit.committedS !== applied.outcome.s
      || receipt.permit.committedP !== applied.outcome.p || receipt.permit.effectId !== applied.outcome.effectId
      || receipt.permit.effectId !== `f1:${permit.mutationId}`) return 503;
    if ((await transport.reconcile(identity)).state !== "ready") return 503;
    const covered = await transport.coverAndAck(identity);
    return covered.state === "ready" && covered.confirmedAckThrough >= permit.sequence ? 200 : 503;
  } catch (error) {
    return error instanceof BotProgressHttpError && error.status === 409 ? 409 : 503;
  }
}

export function clearCanonicalLocalTestCapabilities(database?: D1Database): void {
  if (database) localPermitRegistries.delete(database as unknown as object);
}

/** Local-only test seal uses the exact permit identities recorded by this Worker process. */
export async function sealCanonicalLocalTestPrefix(database: D1Database, roomUuid: string, roomCode: string,
  revokeRegistered: boolean): Promise<CanonicalStoreResult> {
  const store = new CanonicalPermitStore(database);
  const read = await readCanonicalSnapshot(database, roomUuid, roomCode);
  if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected") {
    return { kind: "blocked", code: read.kind === "blocked" ? read.reason : "snapshot_invalid" };
  }
  const control = read.snapshot.protocol.control;
  const local = registryFor(database).get(roomUuid);
  const entries: CanonicalSealEntry[] = [];
  for (let sequence = control.sealed_through + 1; sequence <= control.reserved_high; sequence += 1) {
    const permit = local?.get(sequence);
    if (!permit) return { kind: "blocked", code: "receipt_mismatch" };
    const current = await store.lookup(roomUuid, sequence);
    if (current.kind !== "permit") return { kind: "blocked", code: current.kind === "blocked" ? current.code : "receipt_mismatch" };
    entries.push({ permit, revoked: revokeRegistered && current.permit.state === "registered" });
  }
  if (!entries.length) return { kind: "blocked", code: "receipt_mismatch" };
  return store.seal(control, entries);
}

/** Local-only ACK witness is built from same-process issued permits and exact current D1 rows. */
export async function acknowledgeCanonicalLocalTestPrefix(database: D1Database, roomUuid: string,
  through: number): Promise<CanonicalStoreResult> {
  const store = new CanonicalPermitStore(database);
  const registry = registryFor(database).get(roomUuid);
  const permits: CanonicalPermit[] = [];
  const oldControl = await store.lookup(roomUuid, through);
  if (oldControl.kind !== "missing_permit" && oldControl.kind !== "permit") {
    return { kind: "blocked", code: oldControl.kind === "blocked" ? oldControl.code : "receipt_mismatch" };
  }
  const control = oldControl.control;
  const oldAck = control.acked_through;
  if (through <= oldAck || through > control.sealed_through) return { kind: "blocked", code: "receipt_mismatch" };
  for (let sequence = oldAck + 1; sequence <= through; sequence += 1) {
    const permit = registry?.get(sequence);
    const current = await store.lookup(roomUuid, sequence);
    if (!permit || current.kind !== "permit" || current.permit.mutationId !== permit.mutationId
      || current.permit.intentDigest !== permit.intentDigest || current.permit.operationKind !== permit.operationKind) {
      return { kind: "blocked", code: current.kind === "blocked" ? current.code : "receipt_mismatch" };
    }
    permits.push(permit);
  }
  const witness: CanonicalAckWitness = {
    roomUuid,
    oldAck,
    through,
    coveredS: control.scheduling_revision,
    permits,
  };
  return store.acknowledge(witness, control.reserved_high);
}

export function canonicalTestResult(result: CanonicalStoreResult): Record<string, unknown> {
  if (result.kind === "outcome") return { kind: result.outcome.kind };
  if (result.kind === "blocked") return { kind: "blocked", errorCode: result.code,
    ...(result.detail ? { detail: result.detail } : {}) };
  return { kind: "ok", ...(result.control ? {
    schedulingRevision: result.control.scheduling_revision,
    projectionRevision: result.control.projection_revision,
    reservedHigh: result.control.reserved_high,
    sealedThrough: result.control.sealed_through,
    ackedThrough: result.control.acked_through,
  } : {}) };
}

export function lookupCanonicalTestResult(result: CanonicalLookup): Record<string, unknown> {
  if (result.kind === "permit") return { kind: result.permit.state };
  if (result.kind === "missing_permit") return { kind: result.control.acked_through >= result.control.reserved_high ? "retired_unknown" : "missing" };
  return { kind: result.kind === "blocked" ? "blocked" : "missing_room", ...(result.kind === "blocked" ? { code: result.code } : {}) };
}

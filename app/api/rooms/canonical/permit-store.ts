import type {
  CanonicalAckWitness,
  CanonicalBootstrapInput,
  CanonicalControlRow,
  CanonicalOutcome,
  CanonicalPermit,
  CanonicalPermitRow,
  CanonicalSealEntry,
} from "./contracts";
import { isCanonicalControl, isSafeCounter } from "./contracts";
import {
  ackCanonicalStatements,
  bootstrapCanonicalStatements,
  canonicalOperationStatements,
  initializeLocalTestLatchStatements,
  lookupCanonicalPermitSql,
  registerCanonicalPermitStatements,
  sealCanonicalStatements,
} from "./sql";
import { isCompiledCanonicalPlan, type CanonicalCompiledPlan } from "./registry";
import { validateCanonicalSchema } from "./protocol";

const localJoinCommitResponseLosses = new Map<string, () => void>();
const localInitialDealCommitResponseLosses = new Map<string, () => void>();
const localW05PlayCommitResponseLosses = new Map<string, () => void | Promise<void>>();
const localW06CommitResponseLosses = new Map<string, () => void>();

export function armLocalCanonicalW06CommitResponseLoss(roomUuid: string, onResponseLost: () => void): boolean {
  if (!roomUuid || localW06CommitResponseLosses.has(roomUuid)) return false;
  localW06CommitResponseLosses.set(roomUuid, onResponseLost);
  return true;
}

/** Arms only the trusted local Worker test seam to lose one committed W01 D1 response. */
export function armLocalCanonicalJoinCommitResponseLoss(roomUuid: string, onResponseLost: () => void): boolean {
  if (!roomUuid || localJoinCommitResponseLosses.has(roomUuid)) return false;
  localJoinCommitResponseLosses.set(roomUuid, onResponseLost);
  return true;
}

/** Arms only the trusted local Worker test seam to lose one committed W03 deal D1 response. */
export function armLocalCanonicalInitialDealCommitResponseLoss(roomUuid: string, onResponseLost: () => void): boolean {
  if (!roomUuid || localInitialDealCommitResponseLosses.has(roomUuid)) return false;
  localInitialDealCommitResponseLosses.set(roomUuid, onResponseLost);
  return true;
}

/** Arms only the trusted local Worker test seam to lose one committed W05 D1 response. */
export function armLocalCanonicalW05PlayCommitResponseLoss(roomUuid: string, onResponseLost: () => void | Promise<void>): boolean {
  if (!roomUuid || localW05PlayCommitResponseLosses.has(roomUuid)) return false;
  localW05PlayCommitResponseLosses.set(roomUuid, onResponseLost);
  return true;
}

export function clearLocalCanonicalJoinCommitResponseLoss(roomUuid?: string): void {
  if (roomUuid) {
    localJoinCommitResponseLosses.delete(roomUuid);
    localInitialDealCommitResponseLosses.delete(roomUuid);
    localW05PlayCommitResponseLosses.delete(roomUuid);
    localW06CommitResponseLosses.delete(roomUuid);
  } else {
    localJoinCommitResponseLosses.clear();
    localInitialDealCommitResponseLosses.clear();
    localW05PlayCommitResponseLosses.clear();
    localW06CommitResponseLosses.clear();
  }
}

type PermitDbRow = {
  room_uuid: string;
  sequence: number;
  mutation_id: string;
  intent_digest: string;
  operation_kind: CanonicalPermit["operationKind"];
  state: CanonicalPermitRow["state"];
  effect_id: string | null;
  reason: CanonicalPermitRow["reason"];
  committed_s: number | null;
  committed_p: number | null;
};

type ControlDbRow = CanonicalControlRow & { scratch_count?: number; permit_count?: number };
export type CanonicalPermitDatabase = Pick<D1Database, "prepare" | "batch">;

export type CanonicalLookup =
  | { kind: "missing_room" }
  | { kind: "missing_permit"; control: CanonicalControlRow }
  | { kind: "permit"; control: CanonicalControlRow; permit: CanonicalPermitRow }
  | { kind: "blocked"; code: "schema_unavailable" | "snapshot_invalid" | "receipt_mismatch" | "transaction_ambiguous" };

export type CanonicalStoreResult =
  | { kind: "ok"; control?: CanonicalControlRow; permit?: CanonicalPermitRow }
  | { kind: "outcome"; outcome: CanonicalOutcome }
  | { kind: "blocked"; code: "schema_unavailable" | "snapshot_invalid" | "receipt_mismatch" | "transaction_ambiguous"; detail?: string };

function resultRows<T>(result: D1Result<T> | undefined): T[] { return result?.results ?? []; }

function permitRow(value: PermitDbRow | undefined): CanonicalPermitRow | null {
  if (!value || !Number.isSafeInteger(value.sequence) || value.sequence < 1
    || !["registered", "committed", "no_effect", "sealed_uncommitted"].includes(value.state)
    || !new RegExp(`^${value.sequence}:[0-9a-f]{32}$`).test(value.mutation_id)
    || !/^[0-9a-f]{64}$/.test(value.intent_digest)
    || !["f1.w14.idle_expiry", "f1.w01.join", "f1.test.w19.ready", "f1.test.w02.enable_all_bot", "f1.test.w02.add_test_seats", "f1.w02.add_bot", "f1.w02.remove_bot",
      "f1.test.w02.enable_test_room", "f1.test.w02.configure_test_hands", "f1.test.w07.shared_submission", "f1.test.w07.negation_submission", "f1.w03.start_heroes", "f1.w03.choose_hero", "f1.w03.initial_deal", "f1.w04.transition", "f1.w13.turn_end", "f1.w13.discard_open", "f1.w13.discard_commit", "f1.w13.handoff_wait", "f1.w13.handoff_due", "f1.w13.handoff_advance", "f1.w05.play", "f1.w11.damage", "f1.w11.kirin", "f1.w11.kirin_resume", "f1.w06.paid_hand_loss_restore", "f1.w10.judgement_record", "f1.w10.judgement_step", "f1.w10.judgement_destination", "f1.w10.judgement_resume", "f1.phase_resume", "f1.w08.window_claim", "f1.w09.window_settle", "f1.w09.harvest_step", "f1.w11.frost", "f1.w11.frost_resume", "f1.w11.axe", "f1.w11.axe_resume", "f1.w09.target_hand", "f1.w09.target_card", "f1.w05.yin_yang_choice", "f1.w11.green_dragon", "f1.w09.private_choice",
      "f1.w11.ordinary_damage", "f1.w12.dying", "f1.w12.continue", "f1.w06.recovery", "f1.w13.turn_reaction"]
      .includes(value.operation_kind)) return null;
  const row: CanonicalPermitRow = {
    roomUuid: value.room_uuid,
    sequence: value.sequence,
    mutationId: value.mutation_id,
    intentDigest: value.intent_digest,
    operationKind: value.operation_kind,
    state: value.state,
    effectId: value.effect_id,
    reason: value.reason,
    committedS: value.committed_s,
    committedP: value.committed_p,
  };
  if ((row.state === "registered" || row.state === "sealed_uncommitted")
    && (row.effectId !== null || row.reason !== null || row.committedS !== null || row.committedP !== null)) return null;
  if (row.state === "committed" && (!row.effectId || row.effectId !== `f1:${row.mutationId}` || row.reason !== null
    || !isSafeCounter(row.committedS) || !isSafeCounter(row.committedP))) return null;
  if (row.state === "no_effect" && (row.effectId !== null
    || !["identical", "conflict", "closed", "stale", "denied", "cancelled"].includes(row.reason ?? "")
    || !isSafeCounter(row.committedS) || !isSafeCounter(row.committedP))) return null;
  return row;
}

function samePermit(left: CanonicalPermit, right: CanonicalPermit): boolean {
  return left.roomUuid === right.roomUuid && left.sequence === right.sequence
    && left.mutationId === right.mutationId && left.intentDigest === right.intentDigest
    && left.operationKind === right.operationKind;
}

function controlRow(value: ControlDbRow | undefined): CanonicalControlRow | null {
  if (!value || typeof value.room_uuid !== "string" || value.protocol !== 1) return null;
  const row: CanonicalControlRow = {
    room_uuid: value.room_uuid,
    protocol: value.protocol,
    lifecycle: value.lifecycle,
    scheduler_initialized: value.scheduler_initialized,
    scheduling_revision: value.scheduling_revision,
    projection_revision: value.projection_revision,
    reserved_high: value.reserved_high,
    sealed_through: value.sealed_through,
    acked_through: value.acked_through,
  };
  return isCanonicalControl(row) ? row : null;
}

function resultForPermit(permit: CanonicalPermit, row: CanonicalPermitRow | null): CanonicalStoreResult {
  if (!row || !samePermit(permit, row)) return { kind: "blocked", code: "receipt_mismatch" };
  if (row.state === "registered") return { kind: "outcome", outcome: { kind: "unknown", permit } };
  if (row.state === "sealed_uncommitted") return { kind: "outcome", outcome: { kind: "sealed_uncommitted", permit } };
  if (row.state === "committed" && row.committedS !== null && row.committedP !== null && row.effectId) {
    return { kind: "outcome", outcome: { kind: "committed", permit, s: row.committedS, p: row.committedP, effectId: row.effectId } };
  }
  if (row.state === "no_effect" && row.committedS !== null && row.committedP !== null && row.reason) {
    return { kind: "outcome", outcome: { kind: "no_effect", permit, s: row.committedS, p: row.committedP, reason: row.reason } };
  }
  return { kind: "blocked", code: "receipt_mismatch" };
}

/** Fixed D1 transaction adapter for the inactive canonical core. It accepts only compiled fixed-kind plans. */
export class CanonicalPermitStore {
  constructor(private readonly database: CanonicalPermitDatabase,
    private readonly localAfterWrite?: (boundary: "registered" | "acknowledged") => Promise<void>) {}

  async checkSchema(): Promise<boolean> {
    return (await validateCanonicalSchema(this.database as D1Database)).kind === "valid";
  }

  async bootstrap(input: CanonicalBootstrapInput): Promise<CanonicalStoreResult> {
    if (!(await this.checkSchema())) return { kind: "blocked", code: "schema_unavailable" };
    try {
      const results = await this.database.batch(bootstrapCanonicalStatements(input)
        .map(({ sql, values }) => this.database.prepare(sql).bind(...values)));
      const receipt = resultRows(results.at(-1) as D1Result<{
        id: string; code: string; host_player_id: string; write_protocol: number; status: string; pending_json: string | null;
        host_id: string; host_name: string; host_token_hash: string; host_seat: number; host_ready: number;
        host_alive: number; host_is_test_player: number; host_controller_type: string;
        turn_seat: number | null; protocol: number; lifecycle: string; scheduler_initialized: number;
        scheduling_revision: number; projection_revision: number; reserved_high: number; sealed_through: number;
        acked_through: number; player_count: number; scratch_count: number;
      }> | undefined)[0];
      const failures = [
        !receipt && "receipt_missing",
        receipt && receipt.id !== input.roomUuid && "room_id",
        receipt && receipt.code !== input.roomCode && "room_code",
        receipt && receipt.host_player_id !== input.hostId && "host_id",
        receipt && receipt.write_protocol !== 1 && "write_protocol",
        receipt && receipt.status !== "lobby" && "status",
        receipt && receipt.pending_json !== null && "pending",
        receipt && receipt.turn_seat !== null && "turn_seat",
        receipt && receipt.protocol !== 1 && "protocol",
        receipt && receipt.lifecycle !== "active" && "lifecycle",
        receipt && receipt.scheduler_initialized !== 0 && "scheduler_latch",
        receipt && receipt.scheduling_revision !== 1 && "scheduling_revision",
        receipt && receipt.projection_revision !== 1 && "projection_revision",
        receipt && receipt.reserved_high !== 0 && "reserved_high",
        receipt && receipt.sealed_through !== 0 && "sealed_through",
        receipt && receipt.acked_through !== 0 && "acked_through",
        receipt && receipt.player_count !== 1 && "player_count",
        receipt && receipt.scratch_count !== 0 && "scratch_count",
        receipt && receipt.host_id !== input.hostId && "host_row_id",
        receipt && receipt.host_name !== input.hostName && "host_name",
        receipt && receipt.host_token_hash !== input.tokenHash && "host_token_hash",
        receipt && receipt.host_seat !== 0 && "host_seat",
        receipt && receipt.host_ready !== 0 && "host_ready",
        receipt && receipt.host_alive !== 1 && "host_alive",
        receipt && receipt.host_is_test_player !== 0 && "host_test_player",
        receipt && receipt.host_controller_type !== "human" && "host_controller_type",
      ].filter((value): value is string => typeof value === "string");
      if (failures.length) return { kind: "blocked", code: "receipt_mismatch", detail: failures.join(",") };
      return { kind: "ok", control: {
        room_uuid: input.roomUuid, protocol: 1, lifecycle: "active", scheduler_initialized: 0,
        scheduling_revision: 1, projection_revision: 1, reserved_high: 0, sealed_through: 0, acked_through: 0,
      } };
    } catch {
      return { kind: "blocked", code: "transaction_ambiguous" };
    }
  }

  /** Performs only the guarded D1 latch transaction; DO durability is owned by the caller. */
  async initializeSchedulerLatch(roomUuid: string, roomCode: string): Promise<CanonicalStoreResult> {
    if (!(await this.checkSchema())) return { kind: "blocked", code: "schema_unavailable" };
    try {
      const results = await this.database.batch(initializeLocalTestLatchStatements(roomUuid, roomCode)
        .map(({ sql, values }) => this.database.prepare(sql).bind(...values)));
      const row = resultRows(results.at(-1) as D1Result<ControlDbRow> | undefined)[0];
      const control = controlRow(row);
      if (!control || control.lifecycle !== "active" || control.scheduler_initialized !== 1
        || control.scheduling_revision !== 1 || control.projection_revision !== 1
        || control.reserved_high !== 0 || control.sealed_through !== 0 || control.acked_through !== 0) {
        return { kind: "blocked", code: "receipt_mismatch" };
      }
      return { kind: "ok", control };
    } catch {
      return { kind: "blocked", code: "transaction_ambiguous" };
    }
  }

  /** Local-only test seam; it does not establish or emulate Durable Object persistence. */
  async initializeLocalTestLatch(roomUuid: string, roomCode: string): Promise<CanonicalStoreResult> {
    return await this.initializeSchedulerLatch(roomUuid, roomCode);
  }

  async lookup(roomUuid: string, sequence: number): Promise<CanonicalLookup> {
    if (!Number.isSafeInteger(sequence) || sequence < 1) return { kind: "blocked", code: "receipt_mismatch" };
    if (!(await this.checkSchema())) return { kind: "blocked", code: "schema_unavailable" };
    try {
      const statements = lookupCanonicalPermitSql(roomUuid, sequence);
      const results = await this.database.batch(statements.map(({ sql, values }) => this.database.prepare(sql).bind(...values)));
      const room = resultRows(results[0] as D1Result<{ id: string; write_protocol: number }> | undefined)[0];
      if (!room) return { kind: "missing_room" };
      if (room.id !== roomUuid || room.write_protocol !== 1) return { kind: "blocked", code: "receipt_mismatch" };
      const control = controlRow(resultRows(results[0] as D1Result<ControlDbRow> | undefined)[0]);
      if (!control || control.lifecycle !== "active" || control.scheduler_initialized !== 1) {
        return { kind: "blocked", code: "receipt_mismatch" };
      }
      const rawPermit = resultRows(results[1] as D1Result<PermitDbRow> | undefined)[0];
      const row = permitRow(rawPermit);
      if (rawPermit && !row) return { kind: "blocked", code: "receipt_mismatch" };
      const scratch = resultRows(results[2] as D1Result<{ count: number }> | undefined)[0]?.count;
      if (!Number.isSafeInteger(scratch) || scratch !== 0) return { kind: "blocked", code: "transaction_ambiguous" };
      if (sequence <= control.acked_through) {
        return row ? { kind: "blocked", code: "receipt_mismatch" } : { kind: "missing_permit", control };
      }
      if (sequence > control.reserved_high) {
        return row ? { kind: "blocked", code: "receipt_mismatch" } : { kind: "missing_permit", control };
      }
      if (row) return { kind: "permit", control, permit: row };
      return { kind: "blocked", code: "receipt_mismatch" };
    } catch {
      return { kind: "blocked", code: "transaction_ambiguous" };
    }
  }

  async register(permit: CanonicalPermit): Promise<CanonicalStoreResult> {
    if (!Number.isSafeInteger(permit.sequence) || permit.sequence < 1
      || !new RegExp(`^${permit.sequence}:[0-9a-f]{32}$`).test(permit.mutationId)
      || !/^[0-9a-f]{64}$/.test(permit.intentDigest)) return { kind: "blocked", code: "receipt_mismatch" };
    if (!(await this.checkSchema())) return { kind: "blocked", code: "schema_unavailable" };
    try {
      const statements = registerCanonicalPermitStatements(permit);
      const results = await this.database.batch(statements.map(({ sql, values }) => this.database.prepare(sql).bind(...values)));
      const row = permitRow(resultRows(results.at(-1) as D1Result<PermitDbRow & ControlDbRow> | undefined)[0]);
      const control = controlRow(resultRows(results.at(-1) as D1Result<PermitDbRow & ControlDbRow> | undefined)[0]);
      if (!row || !control || row.state !== "registered" || !samePermit(permit, row)
        || control.reserved_high !== permit.sequence || (resultRows(results.at(-1) as D1Result<ControlDbRow & { scratch_count: number }> | undefined)[0]?.scratch_count ?? -1) !== 0) {
        return { kind: "blocked", code: "receipt_mismatch" };
      }
      if (permit.operationKind === "f1.w06.paid_hand_loss_restore") await this.localAfterWrite?.("registered");
      return { kind: "ok", control, permit: row };
    } catch {
      const observed = await this.lookup(permit.roomUuid, permit.sequence);
      if (observed.kind === "permit") return resultForPermit(permit, observed.permit);
      return observed.kind === "blocked" ? observed : { kind: "outcome", outcome: { kind: "unknown", permit } };
    }
  }

  async apply(plan: CanonicalCompiledPlan): Promise<CanonicalStoreResult> {
    if (!isCompiledCanonicalPlan(plan)) return { kind: "blocked", code: "receipt_mismatch" };
    if (!(await this.checkSchema())) return { kind: "blocked", code: "schema_unavailable" };
    try {
      const statements = canonicalOperationStatements(plan.snapshot, plan.permit, plan.input, plan.presetJson, plan.noEffectReason);
      const results = await this.database.batch(statements.map(({ sql, values }) => this.database.prepare(sql).bind(...values)));
      const onResponseLost = plan.permit.operationKind === "f1.w01.join"
        ? localJoinCommitResponseLosses.get(plan.permit.roomUuid)
        : plan.permit.operationKind === "f1.w03.initial_deal"
          ? localInitialDealCommitResponseLosses.get(plan.permit.roomUuid)
          : plan.permit.operationKind === "f1.w05.play"
            ? localW05PlayCommitResponseLosses.get(plan.permit.roomUuid)
            : plan.permit.operationKind === "f1.w06.paid_hand_loss_restore"
              ? localW06CommitResponseLosses.get(plan.permit.roomUuid) : undefined;
      if (onResponseLost) {
        localJoinCommitResponseLosses.delete(plan.permit.roomUuid);
        localInitialDealCommitResponseLosses.delete(plan.permit.roomUuid);
        localW05PlayCommitResponseLosses.delete(plan.permit.roomUuid);
        localW06CommitResponseLosses.delete(plan.permit.roomUuid);
        await onResponseLost();
        throw new Error("local_test_d1_batch_response_lost_after_commit");
      }
      const row = permitRow(resultRows(results.at(-1) as D1Result<PermitDbRow> | undefined)[0]);
      return resultForPermit(plan.permit, row);
    } catch {
      const observed = await this.lookup(plan.permit.roomUuid, plan.permit.sequence);
      if (observed.kind === "permit") return resultForPermit(plan.permit, observed.permit);
      return observed.kind === "blocked" ? observed : { kind: "outcome", outcome: { kind: "unknown", permit: plan.permit } };
    }
  }

  async seal(control: CanonicalControlRow, entries: readonly CanonicalSealEntry[]): Promise<CanonicalStoreResult> {
    if (!(await this.checkSchema())) return { kind: "blocked", code: "schema_unavailable" };
    try {
      const statements = sealCanonicalStatements(control, entries);
      const results = await this.database.batch(statements.map(({ sql, values }) => this.database.prepare(sql).bind(...values)));
      const rows = resultRows(results.at(-1) as D1Result<PermitDbRow> | undefined);
      const finalControl = controlRow(resultRows(results.at(-2) as D1Result<ControlDbRow> | undefined)[0]);
      const through = entries.at(-1)?.permit.sequence;
      if (!finalControl || through === undefined || finalControl.sealed_through !== through
        || finalControl.reserved_high !== through || rows.length !== entries.length
        || rows.some((row, index) => row.sequence !== entries[index].permit.sequence
          || row.mutation_id !== entries[index].permit.mutationId || row.intent_digest !== entries[index].permit.intentDigest
          || row.operation_kind !== entries[index].permit.operationKind
          || !["committed", "no_effect", "sealed_uncommitted"].includes(row.state))) {
        return { kind: "blocked", code: "receipt_mismatch" };
      }
      return { kind: "ok", control: finalControl };
    } catch {
      return { kind: "blocked", code: "transaction_ambiguous" };
    }
  }

  async acknowledge(witness: CanonicalAckWitness, currentHigh: number): Promise<CanonicalStoreResult> {
    if (!(await this.checkSchema())) return { kind: "blocked", code: "schema_unavailable" };
    try {
      const statements = ackCanonicalStatements(witness, currentHigh);
      const results = await this.database.batch(statements.map(({ sql, values }) => this.database.prepare(sql).bind(...values)));
      const row = resultRows(results.at(-1) as D1Result<ControlDbRow & { permit_count: number; scratch_count: number }> | undefined)[0];
      const control = controlRow(row);
      if (!control || control.acked_through !== witness.through || row.permit_count !== 0 || row.scratch_count !== 0) {
        return { kind: "blocked", code: "receipt_mismatch" };
      }
      if (witness.permits.length === 1 && witness.permits[0]?.operationKind === "f1.w06.paid_hand_loss_restore")
        await this.localAfterWrite?.("acknowledged");
      return { kind: "ok", control };
    } catch {
      const observed = await this.lookup(witness.roomUuid, witness.through);
      if (observed.kind === "missing_permit" && observed.control.acked_through === witness.through) {
        return { kind: "ok", control: observed.control };
      }
      return observed.kind === "blocked" ? observed : { kind: "blocked", code: "transaction_ambiguous" };
    }
  }
}

export function canonicalOutcomeForPermit(permit: CanonicalPermit, row: CanonicalPermitRow | null): CanonicalOutcome {
  const result = resultForPermit(permit, row);
  return result.kind === "outcome" ? result.outcome : { kind: "blocked", code: result.kind === "blocked" ? result.code : "receipt_mismatch" };
}

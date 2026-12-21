import {
  BotProgressHttpError,
  type BotProgressNamespace,
  type BotRoomIdentity,
  type ServerContinuationTicket,
  type CanonicalPermitRuntimeSummary,
  type CanonicalPermitTransportBinding,
} from "./bot-progress";
import type { CanonicalOperationInput, CanonicalPermit, CanonicalPermitRow } from "../app/api/rooms/canonical/contracts";
import type { Card } from "../game/model";
import { SHARED_RESPONSE_SETTLEMENT_LEASE_MS } from "../game/shared-response-window";
import { isTestHandPresetId, STANDARD_PRESET_CARD_KINDS } from "../game/test-hand-presets";
import { IMPLEMENTED_STANDARD_HEROES } from "../game/heroes";

export const CANONICAL_PERMIT_STORAGE_KEY = "canonical-f1-v1";
export const CANONICAL_PERMIT_RECOVERY_MS = [1_000, 2_000, 5_000] as const;
export const CANONICAL_PERMIT_MAX_ATTEMPTS = CANONICAL_PERMIT_RECOVERY_MS.length + 1;

const CANONICAL_OPERATION_KINDS: ReadonlySet<CanonicalPermit["operationKind"]> = new Set([
  "f1.w01.join", "f1.test.w19.ready", "f1.test.w02.enable_all_bot", "f1.test.w02.add_test_seats",
  "f1.w02.add_bot", "f1.w02.remove_bot", "f1.test.w02.enable_test_room", "f1.test.w02.configure_test_hands",
  "f1.test.w07.shared_submission", "f1.test.w07.negation_submission", "f1.w03.start_heroes",
  "f1.w03.choose_hero", "f1.w03.initial_deal", "f1.w04.transition", "f1.w05.play",
  "f1.w08.window_claim", "f1.w09.window_settle",
]);

export type CanonicalPermitEntry = {
  permit: CanonicalPermit;
  expiresAt: number;
  disposition: "allocated" | "registered" | "revoked" | "terminal";
};

export type CanonicalPermitDescriptor = {
  kind: "no_obligation_lobby" | "w03_hero_selection" | "w03_initial_deal" | "w04_turn_progress" | "w05_play"
    | "w07_response_window" | "w08_window_claim" | "w09_window_settle";
  schedulingRevision: number;
  projectionRevision: number;
  /** Public W07 identity used only to arm and consume its bounded deadline wake. */
  windowId?: string;
  deadlineAt?: number | null;
  /** Exact newly opened window timer carried alongside its W05/W09 receipt identity. */
  windowDeadline?: { windowId: string; deadlineAt: number } | null;
  /** Public exact lease identity for a committed W08 claim or W09 result. */
  claimId?: string;
  leaseUntil?: number;
};

export type CanonicalContinuationWake =
  | { kind: "shared_window_claim" | "negation_window_claim"; windowId: string; claimId: string;
      dueAt: number; coveredS: number; operationNow: number }
  | { kind: "shared_window_settle" | "negation_window_settle"; windowId: string; claimId: string;
      dueAt: number; coveredS: number; operationNow: number };

export type CanonicalContinuationAttempt = {
  ordinal: number;
  startedAt: number;
  completedAt: number | null;
  outcome: "pending" | "accepted" | "rejected" | "unknown";
};

export type CanonicalContinuationRun = {
  token: string;
  claimedAt: number;
  watchdogAt: number;
  claimedOrdinal: number;
  descriptor: CanonicalContinuationWake;
  issuedS: number;
  claimId: string;
  operationNow: number;
};

export type CanonicalPermitGrant = {
  kind: "registered";
  permit: CanonicalPermit;
  summary: CanonicalPermitRuntimeSummary;
};

export type StoredCanonicalPermitState = {
  version: 1;
  roomUuid: string;
  roomCode: string;
  initState: "awaiting_latch" | "ready" | "blocked";
  generation: number;
  allocatedHigh: number;
  coveredThrough: number;
  confirmedAckThrough: number;
  coveredS: number;
  entries: CanonicalPermitEntry[];
  descriptor: CanonicalPermitDescriptor;
  /** Durable workless server continuation transport; stored with the F1 permit owner. */
  transportGeneration: number;
  retiredGeneration: number;
  transportState: "idle" | "scheduled" | "issued" | "running" | "blocked";
  ticketId: string | null;
  issuedCoveredS: number | null;
  ticketKind: "server" | null;
  nextWake: CanonicalContinuationWake | null;
  run: CanonicalContinuationRun | null;
  sendAttempts: CanonicalContinuationAttempt[];
  retryDue: number | null;
  issuedAt: number | null;
  finalGraceUntil: number | null;
  ackPending: { through: number; coveredS: number } | null;
  recoveryDue: number | null;
  failures: number;
  blocked: boolean;
};

function safeCounter(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function validCanonicalPermitDescriptor(value: unknown): value is CanonicalPermitDescriptor {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const descriptor = value as Record<string, unknown>;
  const baseKeys = ["kind", "schedulingRevision", "projectionRevision"];
  const hasW07Deadline = exactKeys(descriptor, [...baseKeys, "windowId", "deadlineAt"]);
  const hasW05WindowDeadline = exactKeys(descriptor, [...baseKeys, "windowDeadline"]);
  const hasW08Claim = exactKeys(descriptor, [...baseKeys, "windowId", "claimId", "leaseUntil"]);
  const hasW09Settle = exactKeys(descriptor, [...baseKeys, "windowId", "claimId"]);
  const hasW09WindowDeadline = exactKeys(descriptor, [...baseKeys, "windowId", "claimId", "windowDeadline"]);
  if (!exactKeys(descriptor, baseKeys) && !hasW07Deadline && !hasW05WindowDeadline
    && !hasW08Claim && !hasW09Settle && !hasW09WindowDeadline) return false;
  if (!["no_obligation_lobby", "w03_hero_selection", "w03_initial_deal", "w04_turn_progress", "w05_play",
    "w07_response_window", "w08_window_claim", "w09_window_settle"].includes(String(descriptor.kind))
    || !safeCounter(descriptor.schedulingRevision) || !safeCounter(descriptor.projectionRevision)) return false;
  if (hasW07Deadline) return descriptor.kind === "w07_response_window"
    && typeof descriptor.windowId === "string" && descriptor.windowId.length > 0 && descriptor.windowId.length <= 128
    && (descriptor.deadlineAt === null || safeCounter(descriptor.deadlineAt));
  if (hasW05WindowDeadline) return descriptor.kind === "w05_play" && validCanonicalWindowDeadline(descriptor.windowDeadline);
  if (hasW08Claim) return descriptor.kind === "w08_window_claim"
    && typeof descriptor.windowId === "string" && /^[0-9a-f-]{36}$/i.test(descriptor.windowId)
    && typeof descriptor.claimId === "string" && /^[0-9a-f-]{36}$/i.test(descriptor.claimId)
    && safeCounter(descriptor.leaseUntil);
  if (hasW09WindowDeadline) return descriptor.kind === "w09_window_settle"
    && typeof descriptor.windowId === "string" && /^[0-9a-f-]{36}$/i.test(descriptor.windowId)
    && typeof descriptor.claimId === "string" && /^[0-9a-f-]{36}$/i.test(descriptor.claimId)
    && validCanonicalWindowDeadline(descriptor.windowDeadline);
  if (hasW09Settle) return descriptor.kind === "w09_window_settle"
    && typeof descriptor.windowId === "string" && /^[0-9a-f-]{36}$/i.test(descriptor.windowId)
    && typeof descriptor.claimId === "string" && /^[0-9a-f-]{36}$/i.test(descriptor.claimId);
  return true; // Accept the prior v1 descriptor shape during rolling restarts.
}

function validCanonicalWindowDeadline(value: unknown): value is { windowId: string; deadlineAt: number } | null {
  if (value === null) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const deadline = value as Record<string, unknown>;
  return exactKeys(deadline, ["windowId", "deadlineAt"])
    && typeof deadline.windowId === "string" && deadline.windowId.length > 0 && deadline.windowId.length <= 128
    && safeCounter(deadline.deadlineAt);
}

export function canonicalPermitRecord(value: unknown, identity: BotRoomIdentity): StoredCanonicalPermitState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const rawRecord = value as Record<string, unknown>;
  const legacyKeys = ["version", "roomUuid", "roomCode", "initState", "generation", "allocatedHigh",
    "coveredThrough", "confirmedAckThrough", "coveredS", "entries", "descriptor", "ackPending", "recoveryDue", "failures", "blocked"];
  const recordKeys = ["version", "roomUuid", "roomCode", "initState", "generation", "allocatedHigh",
    "coveredThrough", "confirmedAckThrough", "coveredS", "entries", "descriptor", "transportGeneration",
    "retiredGeneration", "transportState", "ticketId", "issuedCoveredS", "ticketKind", "nextWake", "run",
    "sendAttempts", "retryDue", "issuedAt", "finalGraceUntil", "ackPending", "recoveryDue", "failures", "blocked"];
  // Existing F1 owners predate the additive transport fields. Preserve their
  // exact v1 shape and hydrate only the inert idle defaults on read.
  const record = exactKeys(rawRecord, legacyKeys) ? { ...rawRecord,
    transportGeneration: 0, retiredGeneration: 0, transportState: "idle", ticketId: null,
    issuedCoveredS: null, ticketKind: null, nextWake: null, run: null, sendAttempts: [],
    retryDue: null, issuedAt: null, finalGraceUntil: null,
  } : rawRecord;
  if (!exactKeys(record, recordKeys)
    || record.version !== 1 || record.roomUuid !== identity.roomId || record.roomCode !== identity.roomCode
    || !["awaiting_latch", "ready", "blocked"].includes(String(record.initState))
    || record.blocked !== (record.initState === "blocked")
    || !safeCounter(record.generation) || record.generation < 1
    || !safeCounter(record.allocatedHigh) || !safeCounter(record.coveredThrough)
    || !safeCounter(record.confirmedAckThrough) || !safeCounter(record.coveredS)
    || record.confirmedAckThrough > record.coveredThrough || record.coveredThrough > record.allocatedHigh
    || !Array.isArray(record.entries) || record.entries.length > 32
    || !validCanonicalPermitDescriptor(record.descriptor)
    || !safeCounter(record.transportGeneration) || !safeCounter(record.retiredGeneration)
    || record.retiredGeneration > record.transportGeneration
    || !["idle", "scheduled", "issued", "running", "blocked"].includes(String(record.transportState))
    || record.ticketId !== null && (typeof record.ticketId !== "string" || !/^[0-9a-f-]{36}$/i.test(record.ticketId))
    || record.issuedCoveredS !== null && !safeCounter(record.issuedCoveredS)
    || record.ticketKind !== null && record.ticketKind !== "server"
    || !validContinuationWake(record.nextWake)
    || !validContinuationRun(record.run)
    || !validContinuationAttempts(record.sendAttempts)
    || record.retryDue !== null && !safeCounter(record.retryDue)
    || record.issuedAt !== null && !safeCounter(record.issuedAt)
    || record.finalGraceUntil !== null && !safeCounter(record.finalGraceUntil)
    || record.ackPending !== null && (!record.ackPending || typeof record.ackPending !== "object" || Array.isArray(record.ackPending))
    || record.recoveryDue !== null && !safeCounter(record.recoveryDue)
    || !safeCounter(record.failures) || record.failures > CANONICAL_PERMIT_MAX_ATTEMPTS
    || typeof record.blocked !== "boolean") return null;

  const transportState = record.transportState;
  if (transportState === "idle" && (record.ticketId !== null || record.issuedCoveredS !== null || record.ticketKind !== null
    || record.nextWake !== null || record.run !== null || (record.sendAttempts as unknown[]).length !== 0
    || record.retryDue !== null || record.issuedAt !== null || record.finalGraceUntil !== null)) return null;
  if (transportState === "scheduled" && (record.ticketId !== null || record.issuedCoveredS !== null || record.ticketKind !== null
    || record.nextWake === null || record.run !== null || (record.sendAttempts as unknown[]).length !== 0
    || record.retryDue !== null || record.issuedAt !== null || record.finalGraceUntil !== null)) return null;
  if (transportState === "issued"
    && (record.ticketId === null || record.issuedCoveredS === null || record.ticketKind !== "server" || record.nextWake === null
      || record.retryDue !== null && record.finalGraceUntil !== null
      || (record.sendAttempts as unknown[]).length < 1 || record.issuedAt === null)) return null;
  if (transportState === "running"
    && (record.ticketId === null || record.issuedCoveredS === null || record.ticketKind !== "server" || record.nextWake !== null
      || record.retryDue !== null || record.finalGraceUntil !== null
      || (record.sendAttempts as unknown[]).length < 1 || record.issuedAt === null)) return null;
  if (transportState === "issued" && record.run !== null || transportState === "running" && record.run === null) return null;
  if (transportState === "blocked" && record.blocked !== true) return null;

  const entries = record.entries as unknown[];
  if (entries.length !== record.allocatedHigh - record.confirmedAckThrough) return null;
  const mutationIds = new Set<string>();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] as Record<string, unknown> | null;
    const permit = entry?.permit as Record<string, unknown> | undefined;
    const expectedSequence = record.confirmedAckThrough + index + 1;
    if (!entry || !exactKeys(entry, ["permit", "expiresAt", "disposition"]) || !permit
      || !exactKeys(permit, ["roomUuid", "sequence", "mutationId", "intentDigest", "operationKind"])
      || permit.roomUuid !== identity.roomId || permit.sequence !== expectedSequence
      || !new RegExp(`^${expectedSequence}:[0-9a-f]{32}$`).test(String(permit.mutationId))
      || mutationIds.has(String(permit.mutationId))
      || !/^[0-9a-f]{64}$/.test(String(permit.intentDigest))
      || !CANONICAL_OPERATION_KINDS.has(permit.operationKind as CanonicalPermit["operationKind"])
      || !safeCounter(entry.expiresAt)
      || !["allocated", "registered", "revoked", "terminal"].includes(String(entry.disposition))) return null;
    mutationIds.add(String(permit.mutationId));
  }
  if (record.initState === "awaiting_latch" && (record.allocatedHigh !== 0 || record.entries.length !== 0
    || record.coveredThrough !== 0 || record.confirmedAckThrough !== 0 || record.ackPending !== null)) return null;
  const ackPending = record.ackPending as Record<string, unknown> | null;
  if (ackPending && (!exactKeys(ackPending, ["through", "coveredS"])
    || !safeCounter(ackPending.through) || ackPending.through !== record.coveredThrough
    || ackPending.through <= record.confirmedAckThrough || !safeCounter(ackPending.coveredS)
    || ackPending.coveredS !== record.coveredS)) return null;
  if ((record.descriptor as Record<string, unknown>).schedulingRevision !== record.coveredS) return null;
  return record as unknown as StoredCanonicalPermitState;
}

export function canonicalPermitNextAlarmAt(record: StoredCanonicalPermitState, now = 0): number | null {
  const deadlines = record.entries.filter((entry) => entry.disposition === "allocated" || entry.disposition === "registered")
    .filter((entry) => entry.expiresAt > now || record.recoveryDue === null)
    .map((entry) => Math.max(now, entry.expiresAt));
  if (record.recoveryDue !== null) deadlines.push(record.recoveryDue);
  // A wake is an Alarm input only until it is durably issued. Once Queue
  // owns the ticket, retry/grace/run deadlines become the sole watchdogs; the
  // original dueAt must not create a zero-delay Alarm loop.
  if (record.transportState === "scheduled" && record.nextWake) deadlines.push(record.nextWake.dueAt);
  if (record.retryDue !== null) deadlines.push(record.retryDue);
  if (record.finalGraceUntil !== null) deadlines.push(record.finalGraceUntil);
  if (record.run) deadlines.push(record.run.watchdogAt);
  const w07Deadline = record.descriptor.kind === "w07_response_window" ? record.descriptor.deadlineAt : null;
  if (typeof w07Deadline === "number" && w07Deadline > now) deadlines.push(w07Deadline);
  const openedWindowDeadline = record.descriptor.kind === "w05_play" || record.descriptor.kind === "w09_window_settle"
    ? record.descriptor.windowDeadline : null;
  if (openedWindowDeadline && openedWindowDeadline.deadlineAt > now) deadlines.push(openedWindowDeadline.deadlineAt);
  return deadlines.length ? Math.min(...deadlines) : null;
}

function validContinuationWake(value: unknown): value is CanonicalContinuationWake | null {
  if (value === null) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const wake = value as Record<string, unknown>;
  return exactKeys(wake, ["kind", "windowId", "claimId", "dueAt", "coveredS", "operationNow"])
    && ["shared_window_claim", "negation_window_claim", "shared_window_settle", "negation_window_settle"].includes(String(wake.kind))
    && typeof wake.windowId === "string" && /^[0-9a-f-]{36}$/i.test(wake.windowId)
    && typeof wake.claimId === "string" && /^[0-9a-f-]{36}$/i.test(wake.claimId)
    && safeCounter(wake.dueAt) && safeCounter(wake.coveredS) && wake.coveredS > 0
    && safeCounter(wake.operationNow);
}

function validContinuationRun(value: unknown): value is CanonicalContinuationRun | null {
  if (value === null) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const run = value as Record<string, unknown>;
  return exactKeys(run, ["token", "claimedAt", "watchdogAt", "claimedOrdinal", "descriptor", "issuedS", "claimId", "operationNow"])
    && typeof run.token === "string" && /^[0-9a-f-]{36}$/i.test(run.token)
    && safeCounter(run.claimedAt) && safeCounter(run.watchdogAt) && run.watchdogAt >= run.claimedAt
    && Number.isSafeInteger(run.claimedOrdinal) && (run.claimedOrdinal as number) >= 1 && (run.claimedOrdinal as number) <= 3
    && validContinuationWake(run.descriptor) && run.descriptor !== null
    && safeCounter(run.issuedS) && run.issuedS > 0
    && typeof run.claimId === "string" && /^[0-9a-f-]{36}$/i.test(run.claimId)
    && safeCounter(run.operationNow);
}

function validContinuationAttempts(value: unknown): value is CanonicalContinuationAttempt[] {
  if (!Array.isArray(value) || value.length > 3) return false;
  return value.every((entry, index) => Boolean(entry && typeof entry === "object" && !Array.isArray(entry)
    && exactKeys(entry as Record<string, unknown>, ["ordinal", "startedAt", "completedAt", "outcome"])
    && (entry as CanonicalContinuationAttempt).ordinal === index + 1
    && safeCounter((entry as CanonicalContinuationAttempt).startedAt)
    && ((entry as CanonicalContinuationAttempt).completedAt === null
      || safeCounter((entry as CanonicalContinuationAttempt).completedAt)
        && (entry as CanonicalContinuationAttempt).completedAt! >= (entry as CanonicalContinuationAttempt).startedAt)
    && ["pending", "accepted", "rejected", "unknown"].includes((entry as CanonicalContinuationAttempt).outcome)));
}

export function isCanonicalServerContinuationTicket(value: unknown): value is ServerContinuationTicket {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const ticket = value as Record<string, unknown>;
  return exactKeys(ticket, ["version", "roomId", "roomCode", "generation", "ticketId", "ordinal", "coveredS", "kind"])
    && ticket.version === 3 && ticket.kind === "server"
    && typeof ticket.roomId === "string" && /^[0-9a-f-]{36}$/i.test(ticket.roomId)
    && typeof ticket.roomCode === "string" && /^[A-Z0-9]{1,5}$/.test(ticket.roomCode)
    && Number.isSafeInteger(ticket.generation) && (ticket.generation as number) > 0
    && typeof ticket.ticketId === "string" && /^[0-9a-f-]{36}$/i.test(ticket.ticketId)
    && Number.isSafeInteger(ticket.ordinal) && (ticket.ordinal as number) >= 1 && (ticket.ordinal as number) <= 3
    && Number.isSafeInteger(ticket.coveredS) && (ticket.coveredS as number) > 0;
}

export function canonicalPermitRuntimeSummary(record: StoredCanonicalPermitState,
  alarmAt: number | null): CanonicalPermitRuntimeSummary {
  return { state: record.blocked ? "blocked" : record.initState, generation: record.generation,
    allocatedHigh: record.allocatedHigh, coveredThrough: record.coveredThrough,
    confirmedAckThrough: record.confirmedAckThrough, coveredS: record.coveredS,
    entryCount: record.entries.length, alarmAt };
}

export function canonicalPermitRowIsTerminal(row: CanonicalPermitRow) {
  return row.state === "committed" || row.state === "no_effect" || row.state === "sealed_uncommitted";
}

export function canonicalPermitOperationKind(operation: CanonicalOperationInput): CanonicalPermit["operationKind"] {
  const operationKinds: Record<CanonicalOperationInput["kind"], CanonicalPermit["operationKind"]> = {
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
    w05_play: "f1.w05.play",
    w05_influencing_attack: "f1.w05.play",
    w08_window_claim: "f1.w08.window_claim",
    w09_window_settle: "f1.w09.window_settle",
    w05_stratagem_root: "f1.w05.play",
    w05_stratagem_continue: "f1.w05.play",
  };
  return operationKinds[operation.kind];
}

function validIdentity(identity: BotRoomIdentity) {
  return typeof identity.roomId === "string" && /^[0-9a-f-]{36}$/i.test(identity.roomId)
    && typeof identity.roomCode === "string" && /^[A-Z0-9]{1,5}$/.test(identity.roomCode);
}

function exactRecord(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

function validCredentialHash(value: unknown): value is string {
  return typeof value === "string" && (/^[0-9a-f]{64}$/.test(value)
    || /^bot:no-login:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}

function parsePhysicalCard(value: unknown): Card | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const card = value as Record<string, unknown>;
  if (!exactRecord(card, ["id", "kind", "suit", "rank"])
    || typeof card.id !== "string" || !/^[0-9a-f-]{36}$/i.test(card.id)
    || typeof card.kind !== "string" || !STANDARD_PRESET_CARD_KINDS.includes(card.kind as never)
    || !["♥", "♦", "♣", "♠"].includes(String(card.suit))
    || !["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].includes(String(card.rank))) return null;
  return { id: card.id, kind: card.kind as Card["kind"], suit: card.suit as Card["suit"], rank: card.rank as Card["rank"] };
}

function parseCanonicalTestHandPreset(value: unknown): { id: string; handsBySeat: Record<number, string[]> } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const preset = value as Record<string, unknown>;
  if (!exactRecord(preset, ["id", "handsBySeat"]) || !isTestHandPresetId(preset.id)
    || !preset.handsBySeat || typeof preset.handsBySeat !== "object" || Array.isArray(preset.handsBySeat)) return null;
  const handsBySeat: Record<number, string[]> = {};
  const cardKinds = new Set<string>(STANDARD_PRESET_CARD_KINDS);
  for (const [seatKey, rawCards] of Object.entries(preset.handsBySeat as Record<string, unknown>)) {
    if (!/^[0-5]$/.test(seatKey) || !Array.isArray(rawCards) || rawCards.length > 4
      || rawCards.some((card) => typeof card !== "string" || !cardKinds.has(card))) return null;
    handsBySeat[Number(seatKey)] = [...rawCards] as string[];
  }
  return { id: preset.id, handsBySeat };
}

function parseCanonicalW04Transition(value: Record<string, unknown>): Extract<CanonicalOperationInput, { kind: "w04_transition" }> | null {
  const fields = ["kind", "transition", "actorId", "tokenHash", "expectedTurnSeat", "expectedTurnEpoch",
    "expectedPhase", "expectedPendingJson", "expectedDeckJson", "expectedDiscardJson", "expectedLogJson",
    "expectedSkillStateJson", "expectedCausalEnvelopeJson", "resumePhase", "additionalCards", "drawModifier",
    "turnSeat", "turnEpochIncrement", "turnStartPublicSequence", "phase", "pendingJson", "deck", "discard",
    "log", "skillStateJson", "playerChanges", "drawnCards", "transfers", "runtimeFence"] as const;
  const nullableText = (field: string, max = 100_000) => value[field] === null
    || typeof value[field] === "string" && (value[field] as string).length <= max;
  const nullableSequence = (field: string) => value[field] === null
    || Number.isSafeInteger(value[field]) && (value[field] as number) >= 0;
  if (!exactRecord(value, fields) || value.kind !== "w04_transition"
    || !["draw_open", "draw_settle", "draw_replacement", "turn_start"].includes(String(value.transition))
    || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || !validCredentialHash(value.tokenHash)
    || value.expectedTurnSeat !== null && (!Number.isSafeInteger(value.expectedTurnSeat)
      || (value.expectedTurnSeat as number) < 0 || (value.expectedTurnSeat as number) >= 6)
    || !Number.isSafeInteger(value.expectedTurnEpoch) || (value.expectedTurnEpoch as number) < 0
    || !nullableText("expectedPhase", 80) || !nullableText("expectedPendingJson")
    || !nullableText("expectedDeckJson") || !nullableText("expectedDiscardJson") || !nullableText("expectedLogJson")
    || !nullableText("expectedSkillStateJson") || !nullableText("expectedCausalEnvelopeJson")
    || typeof value.resumePhase !== "string" || value.resumePhase.length > 80 || !value.resumePhase.startsWith("draw")
    || !Number.isSafeInteger(value.additionalCards) || (value.additionalCards as number) < -1
      || (value.additionalCards as number) > 1
    || value.turnSeat === null || !Number.isSafeInteger(value.turnSeat) || (value.turnSeat as number) < 0
      || (value.turnSeat as number) >= 6
    || ![0, 1].includes(value.turnEpochIncrement as number)
    || !nullableSequence("turnStartPublicSequence")
    || typeof value.phase !== "string" || !["draw", "response", "play", "discard", "resolving"].includes(value.phase)
    || !nullableText("pendingJson") || !Array.isArray(value.deck) || value.deck.length > 108
    || !Array.isArray(value.discard) || value.discard.length > 108
    || !Array.isArray(value.drawnCards) || value.drawnCards.length > 108
    || !Array.isArray(value.log) || value.log.length > 200
    || value.log.some((entry) => typeof entry !== "string" || entry.length > 100_000)
    || value.skillStateJson !== null && (typeof value.skillStateJson !== "string" || value.skillStateJson.length > 100_000)
    || value.deck.some((card) => !parsePhysicalCard(card))
    || value.discard.some((card) => !parsePhysicalCard(card))
    || value.drawnCards.some((card) => !parsePhysicalCard(card))
    || !Array.isArray(value.playerChanges) || value.playerChanges.length > 6
    || !Array.isArray(value.transfers) || value.transfers.length > 6) return null;

  const playerIds = new Set<string>();
  const playerChanges: Extract<CanonicalOperationInput, { kind: "w04_transition" }>["playerChanges"][number][] = [];
  for (const raw of value.playerChanges) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const change = raw as Record<string, unknown>;
    if (!exactRecord(change, ["playerId", "handJson"]) || typeof change.playerId !== "string"
      || !/^[0-9a-f-]{36}$/i.test(change.playerId) || playerIds.has(change.playerId)
      || typeof change.handJson !== "string" || change.handJson.length > 100_000) return null;
    let hand: unknown;
    try { hand = JSON.parse(change.handJson); } catch { return null; }
    if (!Array.isArray(hand) || hand.length > 108 || hand.some((card) => !parsePhysicalCard(card))) return null;
    playerIds.add(change.playerId);
    playerChanges.push({ playerId: change.playerId, handJson: change.handJson });
  }

  const transfers: Extract<CanonicalOperationInput, { kind: "w04_transition" }>["transfers"][number][] = [];
  const transferIds = new Set<string>();
  for (const raw of value.transfers) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const transfer = raw as Record<string, unknown>;
    if (!exactRecord(transfer, ["sourceId", "cardId"])
      || typeof transfer.sourceId !== "string" || !/^[0-9a-f-]{36}$/i.test(transfer.sourceId)
      || typeof transfer.cardId !== "string" || !/^[0-9a-f-]{36}$/i.test(transfer.cardId)
      || transferIds.has(transfer.cardId)) return null;
    transferIds.add(transfer.cardId);
    transfers.push({ sourceId: transfer.sourceId, cardId: transfer.cardId });
  }

  let drawModifier: Extract<CanonicalOperationInput, { kind: "w04_transition" }>["drawModifier"] = null;
  if (value.drawModifier !== null) {
    if (!value.drawModifier || typeof value.drawModifier !== "object" || Array.isArray(value.drawModifier)) return null;
    const modifier = value.drawModifier as Record<string, unknown>;
    if (modifier.effectId === "zhou_yu_yingzi" && exactRecord(modifier, ["effectId", "amount"])
      && modifier.amount === 1) {
      drawModifier = { effectId: "zhou_yu_yingzi", amount: 1 };
    } else if (modifier.effectId === "xu_chu_bared_bodied"
      && exactRecord(modifier, ["effectId", "amount", "modifierId"])
      && modifier.amount === -1 && modifier.modifierId === "bared_bodied") {
      drawModifier = { effectId: "xu_chu_bared_bodied", amount: -1, modifierId: "bared_bodied" };
    } else return null;
  }

  let runtimeFence: Extract<CanonicalOperationInput, { kind: "w04_transition" }>["runtimeFence"] = null;
  if (value.runtimeFence !== null) {
    if (!value.runtimeFence || typeof value.runtimeFence !== "object" || Array.isArray(value.runtimeFence)) return null;
    const fence = value.runtimeFence as Record<string, unknown>;
    if (!exactRecord(fence, ["decisionId", "actionRevision", "workLeaseToken", "roomLeaseToken", "now"])
      || typeof fence.decisionId !== "string" || fence.decisionId.length < 1 || fence.decisionId.length > 128
      || typeof fence.actionRevision !== "string" || fence.actionRevision.length < 1 || fence.actionRevision.length > 1024
      || typeof fence.workLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.workLeaseToken)
      || typeof fence.roomLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.roomLeaseToken)
      || !Number.isSafeInteger(fence.now) || (fence.now as number) < 0) return null;
    runtimeFence = { decisionId: fence.decisionId, actionRevision: fence.actionRevision,
      workLeaseToken: fence.workLeaseToken, roomLeaseToken: fence.roomLeaseToken, now: fence.now as number };
  }

  return { kind: "w04_transition", transition: value.transition as Extract<CanonicalOperationInput, { kind: "w04_transition" }>["transition"],
    actorId: value.actorId, tokenHash: value.tokenHash, expectedTurnSeat: value.expectedTurnSeat as number | null,
    expectedTurnEpoch: value.expectedTurnEpoch as number, expectedPhase: value.expectedPhase as string | null,
    expectedPendingJson: value.expectedPendingJson as string | null, expectedDeckJson: value.expectedDeckJson as string | null,
    expectedDiscardJson: value.expectedDiscardJson as string | null, expectedLogJson: value.expectedLogJson as string | null,
    expectedSkillStateJson: value.expectedSkillStateJson as string | null,
    expectedCausalEnvelopeJson: value.expectedCausalEnvelopeJson as string | null, resumePhase: value.resumePhase,
    additionalCards: value.additionalCards as number, drawModifier, turnSeat: value.turnSeat as number,
    turnEpochIncrement: value.turnEpochIncrement as 0 | 1,
    turnStartPublicSequence: value.turnStartPublicSequence as number | null, phase: value.phase,
    pendingJson: value.pendingJson as string | null,
    deck: value.deck.map(parsePhysicalCard) as NonNullable<ReturnType<typeof parsePhysicalCard>>[],
    discard: value.discard.map(parsePhysicalCard) as NonNullable<ReturnType<typeof parsePhysicalCard>>[],
    log: [...value.log] as string[], skillStateJson: value.skillStateJson as string | null,
    playerChanges, drawnCards: value.drawnCards.map(parsePhysicalCard) as NonNullable<ReturnType<typeof parsePhysicalCard>>[],
    transfers, runtimeFence };
}

function parseCanonicalW05Play(value: Record<string, unknown>): Extract<CanonicalOperationInput, { kind: "w05_play" }> | null {
  const fields = ["kind", "mode", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat", "expectedTurnEpoch",
    "expectedPhase", "expectedPendingJson", "cardId", "targetId", "attackProviderId", "observedAtMs", "phase",
    "pendingJson", "discardJson", "logJson", "skillStateJson", "causalEnvelopeJson", "handJson", "equipmentJson",
    "hp", "runtimeFence"] as const;
  const nullableText = (field: string, max = 100_000) => value[field] === null
    || typeof value[field] === "string" && (value[field] as string).length <= max;
  if (!exactRecord(value, fields) || value.kind !== "w05_play"
    || !["equipment", "peach", "attack"].includes(String(value.mode))
    || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || !validCredentialHash(value.tokenHash)
    || typeof value.actionRevision !== "string" || value.actionRevision.length < 1 || value.actionRevision.length > 1024
    || !Number.isSafeInteger(value.expectedTurnSeat) || (value.expectedTurnSeat as number) < 0 || (value.expectedTurnSeat as number) >= 6
    || !Number.isSafeInteger(value.expectedTurnEpoch) || (value.expectedTurnEpoch as number) < 0
    || typeof value.expectedPhase !== "string" || value.expectedPhase.length > 80 || !value.expectedPhase.startsWith("play")
    || value.expectedPendingJson !== null
    || typeof value.cardId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.cardId)
    || value.targetId !== null && (typeof value.targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.targetId))
    || value.attackProviderId !== null && (typeof value.attackProviderId !== "string" || value.attackProviderId.length < 1 || value.attackProviderId.length > 128)
    || !Number.isSafeInteger(value.observedAtMs) || (value.observedAtMs as number) < 0
    || typeof value.phase !== "string" || value.phase.length > 80
    || value.pendingJson !== null && !nullableText("pendingJson")
    || typeof value.discardJson !== "string" || value.discardJson.length > 100_000
    || typeof value.logJson !== "string" || value.logJson.length > 100_000
    || !nullableText("skillStateJson") || !nullableText("causalEnvelopeJson")
    || typeof value.handJson !== "string" || value.handJson.length > 20_000
    || typeof value.equipmentJson !== "string" || value.equipmentJson.length > 20_000
    || value.hp !== null && (!Number.isSafeInteger(value.hp) || (value.hp as number) < 0 || (value.hp as number) > 20)) return null;
  let runtimeFence: Extract<CanonicalOperationInput, { kind: "w05_play" }>["runtimeFence"] = null;
  if (value.runtimeFence !== null) {
    if (!value.runtimeFence || typeof value.runtimeFence !== "object" || Array.isArray(value.runtimeFence)) return null;
    const fence = value.runtimeFence as Record<string, unknown>;
    if (!exactRecord(fence, ["decisionId", "actionRevision", "workLeaseToken", "roomLeaseToken", "now"])
      || typeof fence.decisionId !== "string" || fence.decisionId.length < 1 || fence.decisionId.length > 128
      || fence.actionRevision !== value.actionRevision
      || typeof fence.workLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.workLeaseToken)
      || typeof fence.roomLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.roomLeaseToken)
      || fence.now !== value.observedAtMs) return null;
    runtimeFence = { decisionId: fence.decisionId, actionRevision: fence.actionRevision as string,
      workLeaseToken: fence.workLeaseToken, roomLeaseToken: fence.roomLeaseToken,
      now: fence.now as number };
  }
  return { kind: "w05_play", mode: value.mode as "equipment" | "peach" | "attack", actorId: value.actorId,
    tokenHash: value.tokenHash as string, actionRevision: value.actionRevision, expectedTurnSeat: value.expectedTurnSeat as number,
    expectedTurnEpoch: value.expectedTurnEpoch as number, expectedPhase: value.expectedPhase,
    expectedPendingJson: null, cardId: value.cardId, targetId: value.targetId as string | null,
    attackProviderId: value.attackProviderId as string | null, observedAtMs: value.observedAtMs as number,
    phase: value.phase, pendingJson: value.pendingJson as string | null, discardJson: value.discardJson,
    logJson: value.logJson, skillStateJson: value.skillStateJson as string | null,
    causalEnvelopeJson: value.causalEnvelopeJson as string | null, handJson: value.handJson,
    equipmentJson: value.equipmentJson, hp: value.hp as number | null, runtimeFence };
}

function parseCanonicalW05InfluencingAttack(value: Record<string, unknown>):
  Extract<CanonicalOperationInput, { kind: "w05_influencing_attack" }> | null {
  const fields = ["kind", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat", "expectedTurnEpoch",
    "expectedPhase", "expectedPendingJson", "observedAtMs", "targetId", "phase", "pendingJson", "logJson",
    "skillStateJson", "causalEnvelopeJson"] as const;
  if (!exactRecord(value, fields) || value.kind !== "w05_influencing_attack"
    || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || !validCredentialHash(value.tokenHash)
    || typeof value.actionRevision !== "string" || value.actionRevision.length < 1 || value.actionRevision.length > 512
    || !Number.isSafeInteger(value.expectedTurnSeat) || (value.expectedTurnSeat as number) < 0
    || (value.expectedTurnSeat as number) >= 6
    || !Number.isSafeInteger(value.expectedTurnEpoch) || (value.expectedTurnEpoch as number) < 0
    || typeof value.expectedPhase !== "string" || value.expectedPhase.length < 1 || value.expectedPhase.length > 80
    || !value.expectedPhase.startsWith("play") || value.expectedPendingJson !== null
    || !Number.isSafeInteger(value.observedAtMs) || (value.observedAtMs as number) < 0
    || typeof value.targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.targetId)
    || value.targetId === value.actorId || value.phase !== "response"
    || typeof value.pendingJson !== "string" || value.pendingJson.length < 1 || value.pendingJson.length > 100_000
    || typeof value.logJson !== "string" || value.logJson.length > 100_000
    || value.skillStateJson !== null && (typeof value.skillStateJson !== "string" || value.skillStateJson.length > 100_000)
    || typeof value.causalEnvelopeJson !== "string" || value.causalEnvelopeJson.length < 1
    || value.causalEnvelopeJson.length > 100_000) return null;
  return { kind: "w05_influencing_attack", actorId: value.actorId, tokenHash: value.tokenHash as string,
    actionRevision: value.actionRevision, expectedTurnSeat: value.expectedTurnSeat as number,
    expectedTurnEpoch: value.expectedTurnEpoch as number, expectedPhase: value.expectedPhase,
    expectedPendingJson: null, observedAtMs: value.observedAtMs as number, targetId: value.targetId,
    phase: "response", pendingJson: value.pendingJson, logJson: value.logJson,
    skillStateJson: value.skillStateJson as string | null, causalEnvelopeJson: value.causalEnvelopeJson };
}

function parseCanonicalW05RootCard(value: unknown, allowRationsDepleted: boolean): Card | null {
  const standard = parsePhysicalCard(value);
  if (standard || !allowRationsDepleted || !value || typeof value !== "object" || Array.isArray(value)) return standard;
  const card = value as Record<string, unknown>;
  if (!exactRecord(card, ["id", "kind", "suit", "rank"]) || card.kind !== "RationsDepleted"
    || typeof card.id !== "string" || !/^[0-9a-f-]{36}$/i.test(card.id)
    || !["♥", "♦", "♣", "♠"].includes(String(card.suit))
    || !["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].includes(String(card.rank))) return null;
  return { id: card.id, kind: "RationsDepleted", suit: card.suit as Card["suit"], rank: card.rank as Card["rank"] };
}

function parseCanonicalW05StratagemRoot(value: Record<string, unknown>): Extract<CanonicalOperationInput, { kind: "w05_stratagem_root" }> | null {
  const fields = ["kind", "effectKind", "destination", "actorId", "tokenHash", "actionRevision",
    "expectedTurnSeat", "expectedTurnEpoch", "expectedPhase", "expectedPendingJson", "physicalCard",
    "effectiveCard", "targetId", "observedAtMs", "phase", "pendingJson", "deckJson", "discardJson",
    "logJson", "skillStateJson", "causalEnvelopeJson", "handJson", "judgementJson", "runtimeFence",
    "retiredNegationRows"] as const;
  const nullableText = (field: string, max = 100_000) => value[field] === null
    || typeof value[field] === "string" && (value[field] as string).length <= max;
  const allowRationsDepleted = value.effectKind === "rations_depleted";
  if (!exactRecord(value, fields) || value.kind !== "w05_stratagem_root"
    || !["draw_two", "oath", "harvest", "borrowed_sword", "dismantle", "steal", "duel", "group",
      "overindulgence", "lightning", "rations_depleted"].includes(String(value.effectKind))
    || !["discard", "held", "judgement"].includes(String(value.destination))
    || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || !validCredentialHash(value.tokenHash)
    || typeof value.actionRevision !== "string" || value.actionRevision.length < 1 || value.actionRevision.length > 1024
    || !Number.isSafeInteger(value.expectedTurnSeat) || (value.expectedTurnSeat as number) < 0 || (value.expectedTurnSeat as number) >= 6
    || !Number.isSafeInteger(value.expectedTurnEpoch) || (value.expectedTurnEpoch as number) < 0
    || typeof value.expectedPhase !== "string" || value.expectedPhase.length > 80 || !value.expectedPhase.startsWith("play")
    || value.expectedPendingJson !== null
    || !parseCanonicalW05RootCard(value.physicalCard, allowRationsDepleted)
    || !parseCanonicalW05RootCard(value.effectiveCard, allowRationsDepleted)
    || typeof value.targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.targetId)
    || !Number.isSafeInteger(value.observedAtMs) || (value.observedAtMs as number) < 0
    || typeof value.phase !== "string" || value.phase.length > 80
    || !nullableText("pendingJson") || typeof value.deckJson !== "string" || value.deckJson.length > 100_000
    || typeof value.discardJson !== "string" || value.discardJson.length > 100_000
    || typeof value.logJson !== "string" || value.logJson.length > 100_000
    || !nullableText("skillStateJson") || !nullableText("causalEnvelopeJson")
    || typeof value.handJson !== "string" || value.handJson.length > 20_000
    || typeof value.judgementJson !== "string" || value.judgementJson.length > 20_000
    || !Array.isArray(value.retiredNegationRows) || value.retiredNegationRows.length > 6) return null;
  const retiredNegationRows: Extract<CanonicalOperationInput, { kind: "w05_stratagem_root" }>['retiredNegationRows'][number][] = [];
  const retiredPlayers = new Set<string>();
  let retiredWindowId: string | null = null;
  for (const candidate of value.retiredNegationRows) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
    const row = candidate as Record<string, unknown>;
    if (!exactRecord(row, ["table_kind", "room_id", "window_id", "player_id", "submission_json", "created_at"])
      || row.table_kind !== "negation" || typeof row.room_id !== "string" || !/^[0-9a-f-]{36}$/i.test(row.room_id)
      || typeof row.window_id !== "string" || !/^[0-9a-f-]{36}$/i.test(row.window_id)
      || typeof row.player_id !== "string" || !/^[0-9a-f-]{36}$/i.test(row.player_id)
      || typeof row.submission_json !== "string" || row.submission_json.length < 2 || row.submission_json.length > 4_096
      || !Number.isSafeInteger(row.created_at) || (row.created_at as number) < 0
      || retiredPlayers.has(row.player_id) || retiredWindowId !== null && retiredWindowId !== row.window_id) return null;
    try { JSON.parse(row.submission_json); } catch { return null; }
    retiredWindowId = row.window_id;
    retiredPlayers.add(row.player_id);
    retiredNegationRows.push({ table_kind: "negation", room_id: row.room_id, window_id: row.window_id,
      player_id: row.player_id, submission_json: row.submission_json, created_at: row.created_at as number });
  }
  const parseCardsJson = (field: "deckJson" | "discardJson" | "handJson" | "judgementJson"): Card[] | null => {
    try {
      const raw: unknown = JSON.parse(value[field] as string);
      if (!Array.isArray(raw) || raw.length > 108) return null;
      const cards = raw.map((candidate) => parseCanonicalW05RootCard(candidate, allowRationsDepleted));
      return cards.every(Boolean) ? cards as Card[] : null;
    } catch { return null; }
  };
  if (!parseCardsJson("deckJson") || !parseCardsJson("discardJson")
    || !parseCardsJson("handJson") || !parseCardsJson("judgementJson")) return null;
  let runtimeFence: Extract<CanonicalOperationInput, { kind: "w05_stratagem_root" }>["runtimeFence"] = null;
  if (value.runtimeFence !== null) {
    if (!value.runtimeFence || typeof value.runtimeFence !== "object" || Array.isArray(value.runtimeFence)) return null;
    const fence = value.runtimeFence as Record<string, unknown>;
    if (!exactRecord(fence, ["decisionId", "actionRevision", "workLeaseToken", "roomLeaseToken", "now"])
      || typeof fence.decisionId !== "string" || fence.decisionId.length < 1 || fence.decisionId.length > 128
      || fence.actionRevision !== value.actionRevision
      || typeof fence.workLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.workLeaseToken)
      || typeof fence.roomLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.roomLeaseToken)
      || fence.now !== value.observedAtMs) return null;
    runtimeFence = { decisionId: fence.decisionId, actionRevision: fence.actionRevision as string,
      workLeaseToken: fence.workLeaseToken, roomLeaseToken: fence.roomLeaseToken, now: fence.now as number };
  }
  return { kind: "w05_stratagem_root", effectKind: value.effectKind as Extract<CanonicalOperationInput, { kind: "w05_stratagem_root" }>["effectKind"],
    destination: value.destination as "discard" | "held" | "judgement", actorId: value.actorId,
    tokenHash: value.tokenHash as string, actionRevision: value.actionRevision,
    expectedTurnSeat: value.expectedTurnSeat as number, expectedTurnEpoch: value.expectedTurnEpoch as number,
    expectedPhase: value.expectedPhase, expectedPendingJson: null,
    physicalCard: parseCanonicalW05RootCard(value.physicalCard, allowRationsDepleted)!,
    effectiveCard: parseCanonicalW05RootCard(value.effectiveCard, allowRationsDepleted)!,
    targetId: value.targetId, observedAtMs: value.observedAtMs as number, phase: value.phase,
    pendingJson: value.pendingJson as string | null, deckJson: value.deckJson, discardJson: value.discardJson,
    logJson: value.logJson, skillStateJson: value.skillStateJson as string | null,
    causalEnvelopeJson: value.causalEnvelopeJson as string | null, handJson: value.handJson,
    judgementJson: value.judgementJson, runtimeFence, retiredNegationRows };
}

function parseCanonicalW05StratagemContinue(value: Record<string, unknown>): Extract<CanonicalOperationInput, { kind: "w05_stratagem_continue" }> | null {
  const fields = ["kind", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat", "expectedTurnEpoch",
    "expectedPhase", "expectedPendingJson", "observedAtMs", "choice", "phase", "pendingJson", "deckJson",
    "discardJson", "logJson", "skillStateJson", "causalEnvelopeJson", "handJson", "judgementJson", "runtimeFence"] as const;
  const nullableText = (field: string, max = 100_000) => value[field] === null
    || typeof value[field] === "string" && (value[field] as string).length <= max;
  if (!exactRecord(value, fields) || value.kind !== "w05_stratagem_continue"
    || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || !validCredentialHash(value.tokenHash)
    || typeof value.actionRevision !== "string" || value.actionRevision.length < 1 || value.actionRevision.length > 512
    || !Number.isSafeInteger(value.expectedTurnSeat) || (value.expectedTurnSeat as number) < 0 || (value.expectedTurnSeat as number) >= 6
    || !Number.isSafeInteger(value.expectedTurnEpoch) || (value.expectedTurnEpoch as number) < 0
    || value.expectedPhase !== "response"
    || typeof value.expectedPendingJson !== "string" || value.expectedPendingJson.length < 2 || value.expectedPendingJson.length > 100_000
    || !Number.isSafeInteger(value.observedAtMs) || (value.observedAtMs as number) < 0
    || value.choice !== "apply" && value.choice !== "decline"
    || (value.phase === "response" ? typeof value.pendingJson !== "string" || value.pendingJson.length < 2
      || value.pendingJson.length > 100_000 : typeof value.phase !== "string" || !value.phase.startsWith("play")
      || value.phase.length > 80 || value.pendingJson !== null)
    || typeof value.deckJson !== "string" || value.deckJson.length > 100_000
    || typeof value.discardJson !== "string" || value.discardJson.length > 100_000
    || typeof value.logJson !== "string" || value.logJson.length > 100_000
    || !nullableText("skillStateJson") || !nullableText("causalEnvelopeJson")
    || typeof value.handJson !== "string" || value.handJson.length > 20_000
    || typeof value.judgementJson !== "string" || value.judgementJson.length > 20_000) return null;
  const parseCardsJson = (field: "deckJson" | "discardJson" | "handJson" | "judgementJson", allowsRationsDepleted: boolean): Card[] | null => {
    try {
      const raw: unknown = JSON.parse(value[field] as string);
      if (!Array.isArray(raw) || raw.length > 108) return null;
      const cards = raw.map((candidate) => parseCanonicalW05RootCard(candidate, allowsRationsDepleted));
      return cards.every(Boolean) ? cards as Card[] : null;
    } catch { return null; }
  };
  try {
    const expectedPending = JSON.parse(value.expectedPendingJson) as { continuation?: { effect?: { kind?: unknown } } } | null;
    const pending: unknown = typeof value.pendingJson === "string" ? JSON.parse(value.pendingJson) : null;
    const log: unknown = JSON.parse(value.logJson);
    const allowsRationsDepleted = expectedPending?.continuation?.effect?.kind === "rations_depleted";
    if (!expectedPending || typeof expectedPending !== "object" || Array.isArray(expectedPending)
      || value.phase === "response" && (!pending || typeof pending !== "object" || Array.isArray(pending))
      || !Array.isArray(log) || log.some((entry) => typeof entry !== "string")
      || !parseCardsJson("deckJson", allowsRationsDepleted) || !parseCardsJson("discardJson", allowsRationsDepleted)
      || !parseCardsJson("handJson", allowsRationsDepleted) || !parseCardsJson("judgementJson", allowsRationsDepleted)) return null;
  } catch { return null; }
  let runtimeFence: Extract<CanonicalOperationInput, { kind: "w05_stratagem_continue" }>["runtimeFence"] = null;
  if (value.runtimeFence !== null) {
    if (!value.runtimeFence || typeof value.runtimeFence !== "object" || Array.isArray(value.runtimeFence)) return null;
    const fence = value.runtimeFence as Record<string, unknown>;
    if (!exactRecord(fence, ["decisionId", "actionRevision", "workLeaseToken", "roomLeaseToken", "now"])
      || typeof fence.decisionId !== "string" || fence.decisionId.length < 1 || fence.decisionId.length > 128
      || fence.actionRevision !== value.actionRevision
      || typeof fence.workLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.workLeaseToken)
      || typeof fence.roomLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.roomLeaseToken)
      || fence.now !== value.observedAtMs) return null;
    runtimeFence = { decisionId: fence.decisionId, actionRevision: fence.actionRevision as string,
      workLeaseToken: fence.workLeaseToken, roomLeaseToken: fence.roomLeaseToken, now: fence.now as number };
  }
  return { kind: "w05_stratagem_continue", actorId: value.actorId, tokenHash: value.tokenHash as string,
    actionRevision: value.actionRevision, expectedTurnSeat: value.expectedTurnSeat as number,
    expectedTurnEpoch: value.expectedTurnEpoch as number, expectedPhase: "response",
    expectedPendingJson: value.expectedPendingJson, observedAtMs: value.observedAtMs as number,
    choice: value.choice, phase: value.phase as string, pendingJson: value.pendingJson as string | null,
    deckJson: value.deckJson, discardJson: value.discardJson, logJson: value.logJson,
    skillStateJson: value.skillStateJson as string | null, causalEnvelopeJson: value.causalEnvelopeJson as string | null,
    handJson: value.handJson, judgementJson: value.judgementJson, runtimeFence };
}

/** Accepts only the existing fixed canonical operation inputs; callers never supply SQL or tuple fields. */
export function parseCanonicalOperationInput(value: unknown): CanonicalOperationInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const operation = value as Record<string, unknown>;
  if (operation.kind === "w04_transition") return parseCanonicalW04Transition(operation);
  if (operation.kind === "w05_play") return parseCanonicalW05Play(operation);
  if (operation.kind === "w05_influencing_attack") return parseCanonicalW05InfluencingAttack(operation);
  if (operation.kind === "w08_window_claim") {
    if (!exactRecord(operation, ["kind", "windowId", "claimId", "now", "leaseUntil", "claimedPendingJson"])
      || typeof operation.windowId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.windowId)
      || typeof operation.claimId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.claimId)
      || !Number.isSafeInteger(operation.now) || (operation.now as number) < 0
      || !Number.isSafeInteger(operation.leaseUntil)
      || operation.leaseUntil !== (operation.now as number) + SHARED_RESPONSE_SETTLEMENT_LEASE_MS
      || typeof operation.claimedPendingJson !== "string" || operation.claimedPendingJson.length > 100_000) return null;
    let pending: unknown;
    try { pending = JSON.parse(operation.claimedPendingJson); } catch { return null; }
    if (!pending || typeof pending !== "object" || Array.isArray(pending)
      || (pending as Record<string, unknown>).windowId !== operation.windowId) return null;
    const settlement = (pending as Record<string, unknown>).settlement;
    if (!settlement || typeof settlement !== "object" || Array.isArray(settlement)
      || !exactRecord(settlement as Record<string, unknown>, ["state", "claimId", "leaseUntil"])
      || (settlement as Record<string, unknown>).state !== "CLAIMED"
      || (settlement as Record<string, unknown>).claimId !== operation.claimId
      || (settlement as Record<string, unknown>).leaseUntil !== operation.leaseUntil) return null;
    return { kind: "w08_window_claim", windowId: operation.windowId, claimId: operation.claimId,
      now: operation.now as number, leaseUntil: operation.leaseUntil as number,
      claimedPendingJson: operation.claimedPendingJson };
  }
  if (operation.kind === "w09_window_settle") {
    if (!exactRecord(operation, ["kind", "windowId", "claimId", "now", "transitionKind", "phase", "pendingJson",
      "deckJson", "discardJson", "logJson", "skillStateJson", "causalEnvelopeJson", "playerChanges"])
      || typeof operation.windowId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.windowId)
      || typeof operation.claimId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.claimId)
      || !Number.isSafeInteger(operation.now) || (operation.now as number) < 0
      || !["shared_no_winner", "shared_attack_winner", "negation_no_winner", "negation_winner"].includes(String(operation.transitionKind))
      || (operation.phase !== "play" && operation.phase !== "response")
      || operation.pendingJson !== null && (typeof operation.pendingJson !== "string" || operation.pendingJson.length > 100_000)
      || operation.deckJson !== null && (typeof operation.deckJson !== "string" || operation.deckJson.length > 100_000)
      || operation.discardJson !== null && (typeof operation.discardJson !== "string" || operation.discardJson.length > 100_000)
      || typeof operation.logJson !== "string" || operation.logJson.length > 100_000
      || operation.skillStateJson !== null && (typeof operation.skillStateJson !== "string" || operation.skillStateJson.length > 100_000)
      || operation.causalEnvelopeJson !== null && (typeof operation.causalEnvelopeJson !== "string"
        || operation.causalEnvelopeJson.length > 100_000)
      || !Array.isArray(operation.playerChanges) || operation.playerChanges.length > 6) return null;
    const parseCardsJson = (raw: unknown) => {
      if (raw === null) return true;
      try {
        const parsed: unknown = JSON.parse(raw as string);
        return Array.isArray(parsed) && parsed.length <= 108 && parsed.every((card) => parsePhysicalCard(card));
      } catch { return false; }
    };
    try {
      const log: unknown = JSON.parse(operation.logJson);
      if (!Array.isArray(log) || log.length > 200 || log.some((entry) => typeof entry !== "string")) return null;
      if (operation.pendingJson !== null) {
        const pending: unknown = JSON.parse(operation.pendingJson);
        if (!pending || typeof pending !== "object" || Array.isArray(pending)) return null;
      }
      if (!parseCardsJson(operation.deckJson) || !parseCardsJson(operation.discardJson)) return null;
      if (operation.skillStateJson !== null) {
        const skillState: unknown = JSON.parse(operation.skillStateJson as string);
        if (!skillState || typeof skillState !== "object" || Array.isArray(skillState)) return null;
      }
    } catch { return null; }
    const playerChanges: Extract<CanonicalOperationInput, { kind: "w09_window_settle" }> ["playerChanges"][number][] = [];
    const ids = new Set<string>();
    for (const raw of operation.playerChanges) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const change = raw as Record<string, unknown>;
      if (!exactRecord(change, ["playerId", "handJson"]) || typeof change.playerId !== "string"
        || !/^[0-9a-f-]{36}$/i.test(change.playerId) || ids.has(change.playerId)
        || typeof change.handJson !== "string" || change.handJson.length > 100_000 || !parseCardsJson(change.handJson)) return null;
      ids.add(change.playerId);
      playerChanges.push({ playerId: change.playerId, handJson: change.handJson });
    }
    return { kind: "w09_window_settle", windowId: operation.windowId, claimId: operation.claimId,
      now: operation.now as number, transitionKind: operation.transitionKind as Extract<CanonicalOperationInput,
        { kind: "w09_window_settle" }> ["transitionKind"], phase: operation.phase,
      pendingJson: operation.pendingJson as string | null, deckJson: operation.deckJson as string | null,
      discardJson: operation.discardJson as string | null, logJson: operation.logJson,
      skillStateJson: operation.skillStateJson as string | null,
      causalEnvelopeJson: operation.causalEnvelopeJson as string | null, playerChanges };
  }
  if (operation.kind === "w05_stratagem_root") return parseCanonicalW05StratagemRoot(operation);
  if (operation.kind === "w05_stratagem_continue") return parseCanonicalW05StratagemContinue(operation);
  if (operation.kind === "w03_start_heroes") {
    const heroIds = new Set(IMPLEMENTED_STANDARD_HEROES.map((hero) => hero.id));
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "claim", "assignments", "activeRoomCutoff"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || typeof operation.claim !== "string" || !/^hero-selection:[0-9a-f-]{36}$/i.test(operation.claim)
      || !Array.isArray(operation.assignments) || operation.assignments.length < 4 || operation.assignments.length > 6
      || operation.activeRoomCutoff !== null
        && (!Number.isSafeInteger(operation.activeRoomCutoff) || (operation.activeRoomCutoff as number) < 0)) return null;
    const playerIds = new Set<string>();
    const assignments: { playerId: string; role: string; heroOptionIds: string[] }[] = [];
    for (const raw of operation.assignments) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const assignment = raw as Record<string, unknown>;
      if (!exactRecord(assignment, ["playerId", "role", "heroOptionIds"])
        || typeof assignment.playerId !== "string" || !/^[0-9a-f-]{36}$/i.test(assignment.playerId)
        || playerIds.has(assignment.playerId)
        || typeof assignment.role !== "string" || !["Lord", "Loyalist", "Rebel", "Renegade"].includes(assignment.role)
        || !Array.isArray(assignment.heroOptionIds) || assignment.heroOptionIds.length < 1
        || assignment.heroOptionIds.length > IMPLEMENTED_STANDARD_HEROES.length
        || assignment.heroOptionIds.some((id) => typeof id !== "string" || !heroIds.has(id))) return null;
      playerIds.add(assignment.playerId);
      assignments.push({ playerId: assignment.playerId, role: assignment.role,
        heroOptionIds: [...assignment.heroOptionIds] as string[] });
    }
    return { kind: "w03_start_heroes", actorId: operation.actorId, tokenHash: operation.tokenHash,
      claim: operation.claim, assignments, activeRoomCutoff: operation.activeRoomCutoff as number | null };
  }
  if (operation.kind === "w03_choose_hero") {
    const heroIds = new Set(IMPLEMENTED_STANDARD_HEROES.map((hero) => hero.id));
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "heroId", "expectedRevision", "runtimeFence"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || !validCredentialHash(operation.tokenHash)
      || typeof operation.heroId !== "string" || !heroIds.has(operation.heroId)
      || typeof operation.expectedRevision !== "string" || operation.expectedRevision.length < 1
      || operation.expectedRevision.length > 1024) return null;
    if (operation.runtimeFence === null) return { kind: "w03_choose_hero", actorId: operation.actorId,
      tokenHash: operation.tokenHash, heroId: operation.heroId, expectedRevision: operation.expectedRevision, runtimeFence: null };
    if (!operation.runtimeFence || typeof operation.runtimeFence !== "object" || Array.isArray(operation.runtimeFence)) return null;
    const runtimeFence = operation.runtimeFence as Record<string, unknown>;
    if (!exactRecord(runtimeFence, ["decisionId", "actionRevision", "workLeaseToken", "roomLeaseToken", "now"])
      || typeof runtimeFence.decisionId !== "string" || runtimeFence.decisionId.length < 1 || runtimeFence.decisionId.length > 128
      || runtimeFence.actionRevision !== operation.expectedRevision
      || typeof runtimeFence.workLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(runtimeFence.workLeaseToken)
      || typeof runtimeFence.roomLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(runtimeFence.roomLeaseToken)
      || !Number.isSafeInteger(runtimeFence.now) || (runtimeFence.now as number) < 0) return null;
    return { kind: "w03_choose_hero", actorId: operation.actorId, tokenHash: operation.tokenHash,
      heroId: operation.heroId, expectedRevision: operation.expectedRevision,
      runtimeFence: { decisionId: runtimeFence.decisionId, actionRevision: runtimeFence.actionRevision as string,
        workLeaseToken: runtimeFence.workLeaseToken, roomLeaseToken: runtimeFence.roomLeaseToken,
        now: runtimeFence.now as number } };
  }
  if (operation.kind === "w03_initial_deal") {
    const strings = ["expectedPhase", "expectedPendingJson", "expectedDeckJson", "expectedDiscardJson", "expectedLogJson",
      "expectedSkillStateJson", "expectedCausalEnvelopeJson", "expectedTestHandPresetJson", "phase", "pendingJson", "skillStateJson"];
    const nullableString = (field: string) => operation[field] === null || typeof operation[field] === "string";
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "claim", "expectedTurnEpoch", "expectedPhase",
      "expectedPendingJson", "expectedDeckJson", "expectedDiscardJson", "expectedLogJson", "expectedSkillStateJson",
      "expectedCausalEnvelopeJson", "expectedTestHandPresetJson", "expectedTestHandConfigRevision", "expectedTurnSeat",
      "expectedTurnStartPublicSequence", "turnSeat", "phase", "pendingJson", "deck", "log", "skillStateJson",
      "turnStartPublicSequence", "players", "runtimeFence"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || !validCredentialHash(operation.tokenHash)
      || typeof operation.claim !== "string" || !/^initial-deal:[0-9a-f-]{36}$/i.test(operation.claim)
      || !Number.isSafeInteger(operation.expectedTurnEpoch) || (operation.expectedTurnEpoch as number) < 0
      || !Number.isSafeInteger(operation.expectedTestHandConfigRevision) || (operation.expectedTestHandConfigRevision as number) < 0
      || !["expectedTurnSeat", "expectedTurnStartPublicSequence", "turnStartPublicSequence"].every((field) =>
        operation[field] === null || Number.isSafeInteger(operation[field]) && (operation[field] as number) >= 0)
      || !Number.isSafeInteger(operation.turnSeat) || (operation.turnSeat as number) < 0 || (operation.turnSeat as number) >= 6
      || !strings.every(nullableString)
      || typeof operation.phase !== "string" || !["draw", "response"].includes(operation.phase)
      || operation.pendingJson !== null && (typeof operation.pendingJson !== "string" || operation.pendingJson.length > 100_000)
      || typeof operation.skillStateJson !== "string" || operation.skillStateJson.length > 100_000
      || !Array.isArray(operation.deck) || operation.deck.length < 84 || operation.deck.length > 92
      || operation.deck.length + 24 < 108 || operation.deck.some((card) => !parsePhysicalCard(card))
      || !Array.isArray(operation.log) || operation.log.length < 1 || operation.log.length > 200
      || operation.log.some((entry) => typeof entry !== "string" || entry.length > 100_000)
      || !Array.isArray(operation.players) || operation.players.length < 4 || operation.players.length > 6) return null;
    const players: Extract<CanonicalOperationInput, { kind: "w03_initial_deal" }>["players"][number][] = [];
    const ids = new Set<string>();
    const seats = new Set<number>();
    const heroes = new Set<string>();
    for (const raw of operation.players) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const player = raw as Record<string, unknown>;
      if (!exactRecord(player, ["playerId", "seat", "role", "heroId", "hp", "maxHp", "hand"])
        || typeof player.playerId !== "string" || !/^[0-9a-f-]{36}$/i.test(player.playerId) || ids.has(player.playerId)
        || !Number.isSafeInteger(player.seat) || (player.seat as number) < 0 || (player.seat as number) >= 6 || seats.has(player.seat as number)
        || typeof player.role !== "string" || !["Lord", "Loyalist", "Rebel", "Renegade"].includes(player.role)
        || typeof player.heroId !== "string" || !IMPLEMENTED_STANDARD_HEROES.some((hero) => hero.id === player.heroId) || heroes.has(player.heroId)
        || !Number.isSafeInteger(player.hp) || (player.hp as number) < 1
        || !Number.isSafeInteger(player.maxHp) || (player.maxHp as number) < 1
        || !Array.isArray(player.hand) || player.hand.length !== 4) return null;
      const hand = player.hand.map(parsePhysicalCard);
      if (hand.some((card) => !card)) return null;
      ids.add(player.playerId); seats.add(player.seat as number); heroes.add(player.heroId);
      players.push({ playerId: player.playerId, seat: player.seat as number, role: player.role,
        heroId: player.heroId, hp: player.hp as number, maxHp: player.maxHp as number, hand: hand as Card[] });
    }
    if (seats.size !== players.length || [...seats].some((seat, index) => seat !== index)) return null;
    const deck = operation.deck.map(parsePhysicalCard);
    if (deck.some((card) => !card)) return null;
    const cardIds = [...players.flatMap((player) => player.hand.map((card) => card.id)), ...(deck as Card[]).map((card) => card.id)];
    if (cardIds.length !== 108 || new Set(cardIds).size !== 108) return null;
    let runtimeFence: Extract<CanonicalOperationInput, { kind: "w03_initial_deal" }>["runtimeFence"] = null;
    if (operation.runtimeFence !== null) {
      if (!operation.runtimeFence || typeof operation.runtimeFence !== "object" || Array.isArray(operation.runtimeFence)) return null;
      const fence = operation.runtimeFence as Record<string, unknown>;
      if (!exactRecord(fence, ["decisionId", "actionRevision", "workLeaseToken", "roomLeaseToken", "now"])
        || typeof fence.decisionId !== "string" || fence.decisionId.length < 1 || fence.decisionId.length > 128
        || typeof fence.actionRevision !== "string" || fence.actionRevision.length < 1 || fence.actionRevision.length > 1024
        || typeof fence.workLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.workLeaseToken)
        || typeof fence.roomLeaseToken !== "string" || !/^[0-9a-f-]{36}$/i.test(fence.roomLeaseToken)
        || !Number.isSafeInteger(fence.now) || (fence.now as number) < 0) return null;
      runtimeFence = { decisionId: fence.decisionId, actionRevision: fence.actionRevision,
        workLeaseToken: fence.workLeaseToken, roomLeaseToken: fence.roomLeaseToken, now: fence.now as number };
    }
    return { kind: "w03_initial_deal", actorId: operation.actorId, tokenHash: operation.tokenHash,
      claim: operation.claim, expectedTurnEpoch: operation.expectedTurnEpoch as number,
      expectedPhase: operation.expectedPhase as string | null, expectedPendingJson: operation.expectedPendingJson as string | null,
      expectedDeckJson: operation.expectedDeckJson as string | null, expectedDiscardJson: operation.expectedDiscardJson as string | null,
      expectedLogJson: operation.expectedLogJson as string | null, expectedSkillStateJson: operation.expectedSkillStateJson as string | null,
      expectedCausalEnvelopeJson: operation.expectedCausalEnvelopeJson as string | null,
      expectedTestHandPresetJson: operation.expectedTestHandPresetJson as string | null,
      expectedTestHandConfigRevision: operation.expectedTestHandConfigRevision as number,
      expectedTurnSeat: operation.expectedTurnSeat as number | null,
      expectedTurnStartPublicSequence: operation.expectedTurnStartPublicSequence as number | null,
      turnSeat: operation.turnSeat as number, phase: operation.phase, pendingJson: operation.pendingJson as string | null,
      deck: deck as Card[], log: [...operation.log] as string[], skillStateJson: operation.skillStateJson,
      turnStartPublicSequence: operation.turnStartPublicSequence as number | null, players, runtimeFence };
  }
  if (operation.kind === "w01_join") {
    if (!exactRecord(operation, ["kind", "playerId", "playerName", "tokenHash", "seat", "connectedAt"])
      || typeof operation.playerId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.playerId)
      || typeof operation.playerName !== "string" || operation.playerName.length < 2 || operation.playerName.length > 24
      || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || !Number.isSafeInteger(operation.seat) || (operation.seat as number) < 0 || (operation.seat as number) >= 7
      || !Number.isSafeInteger(operation.connectedAt) || (operation.connectedAt as number) < 0) return null;
    return { kind: "w01_join", playerId: operation.playerId, playerName: operation.playerName,
      tokenHash: operation.tokenHash, seat: operation.seat as number, connectedAt: operation.connectedAt as number };
  }
  if (operation.kind === "w02_add_test_seats") {
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "requestedSeats", "connectedAt"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || !Number.isSafeInteger(operation.connectedAt) || (operation.connectedAt as number) < 0
      || !Array.isArray(operation.requestedSeats) || operation.requestedSeats.length > 6) return null;
    const ids = new Set<string>();
    const seats = new Set<number>();
    const requestedSeats: { id: string; name: string; seat: number }[] = [];
    for (const raw of operation.requestedSeats) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const requested = raw as Record<string, unknown>;
      if (!exactRecord(requested, ["id", "name", "seat"]) || typeof requested.id !== "string"
        || !/^[0-9a-f-]{36}$/i.test(requested.id) || ids.has(requested.id)
        || typeof requested.name !== "string" || requested.name.length < 2 || requested.name.length > 24
        || !Number.isSafeInteger(requested.seat) || (requested.seat as number) < 0 || (requested.seat as number) >= 6
        || seats.has(requested.seat as number)) return null;
      ids.add(requested.id);
      seats.add(requested.seat as number);
      requestedSeats.push({ id: requested.id, name: requested.name, seat: requested.seat as number });
    }
    return { kind: "w02_add_test_seats", actorId: operation.actorId, tokenHash: operation.tokenHash,
      requestedSeats, connectedAt: operation.connectedAt as number };
  }
  if (operation.kind === "w02_add_bot") {
    if (!exactRecord(operation, ["kind", "actorId", "hostTokenHash", "requestId", "botId", "botName", "botTokenHash", "seat", "connectedAt"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.hostTokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.hostTokenHash)
      || typeof operation.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(operation.requestId)
      || typeof operation.botId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(operation.botId)
      || typeof operation.botName !== "string" || !Number.isSafeInteger(operation.seat)
      || (operation.seat as number) < 0 || (operation.seat as number) >= 6
      || operation.botName !== `BOT ${(operation.seat as number) + 1}`
      || typeof operation.botTokenHash !== "string" || operation.botTokenHash !== `bot:no-login:${operation.botId}`
      || !Number.isSafeInteger(operation.connectedAt) || (operation.connectedAt as number) < 0) return null;
    return { kind: "w02_add_bot", actorId: operation.actorId, hostTokenHash: operation.hostTokenHash,
      requestId: operation.requestId, botId: operation.botId, botName: operation.botName,
      botTokenHash: operation.botTokenHash, seat: operation.seat as number, connectedAt: operation.connectedAt as number };
  }
  if (operation.kind === "w02_remove_bot") {
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "botId"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || typeof operation.botId !== "string" || operation.botId.length < 1 || operation.botId.length > 80) return null;
    return { kind: "w02_remove_bot", actorId: operation.actorId, tokenHash: operation.tokenHash, botId: operation.botId };
  }
  if (operation.kind === "w02_configure_test_hands") {
    const preset = parseCanonicalTestHandPreset(operation.preset);
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "expectedRevision", "preset"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || !Number.isSafeInteger(operation.expectedRevision) || (operation.expectedRevision as number) < 0 || !preset) return null;
    return { kind: "w02_configure_test_hands", actorId: operation.actorId, tokenHash: operation.tokenHash,
      expectedRevision: operation.expectedRevision as number, preset };
  }
  if (operation.kind === "w19_ready" || operation.kind === "w02_enable_all_bot"
    || operation.kind === "w02_enable_test_room") {
    const ready = operation.kind === "w19_ready";
    if (!exactRecord(operation, ready ? ["kind", "actorId", "tokenHash", "ready"] : ["kind", "actorId", "tokenHash"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || ready && typeof operation.ready !== "boolean") return null;
    return ready ? { kind: "w19_ready", actorId: operation.actorId, tokenHash: operation.tokenHash, ready: operation.ready as boolean }
      : operation.kind === "w02_enable_all_bot"
        ? { kind: "w02_enable_all_bot", actorId: operation.actorId, tokenHash: operation.tokenHash }
        : { kind: "w02_enable_test_room", actorId: operation.actorId, tokenHash: operation.tokenHash };
  }
  if (operation.kind !== "w07_shared_submission" && operation.kind !== "w07_negation_submission") return null;
  if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "windowId", "choice", "authorizedAt", "now"])
    || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
    || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
    || typeof operation.windowId !== "string" || operation.windowId.length < 1 || operation.windowId.length > 128
    || !Number.isSafeInteger(operation.authorizedAt) || (operation.authorizedAt as number) < 0
    || !Number.isSafeInteger(operation.now) || (operation.now as number) < (operation.authorizedAt as number)
    || !operation.choice || typeof operation.choice !== "object" || Array.isArray(operation.choice)) return null;
  const choice = operation.choice as Record<string, unknown>;
  if (choice.kind === "pass" && exactRecord(choice, ["kind"])) {
    return { kind: operation.kind, actorId: operation.actorId, tokenHash: operation.tokenHash,
      windowId: operation.windowId, choice: { kind: "pass" }, authorizedAt: operation.authorizedAt as number,
      now: operation.now as number };
  }
  if (choice.kind === "intent" && exactRecord(choice, ["kind", "providerId", "cardIds"])
    && typeof choice.providerId === "string" && choice.providerId.length > 0 && choice.providerId.length <= 128
    && Array.isArray(choice.cardIds) && choice.cardIds.length <= 8
    && choice.cardIds.every((cardId) => typeof cardId === "string" && cardId.length > 0 && cardId.length <= 128)) {
    return { kind: operation.kind, actorId: operation.actorId, tokenHash: operation.tokenHash,
      windowId: operation.windowId, choice: { kind: "intent", providerId: choice.providerId,
        cardIds: [...choice.cardIds] as string[] }, authorizedAt: operation.authorizedAt as number,
      now: operation.now as number };
  }
  return null;
}

function internalRequest(path: string, identity: BotRoomIdentity, fields: Record<string, unknown> = {}) {
  return new Request(`https://bot-progress.invalid${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...identity, ...fields }),
  });
}

function runtimeSummary(value: unknown): CanonicalPermitRuntimeSummary | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const summary = value as Record<string, unknown>;
  if (!(["awaiting_latch", "ready", "blocked"].includes(String(summary.state)))
    || !["generation", "allocatedHigh", "coveredThrough", "confirmedAckThrough", "coveredS", "entryCount"]
      .every((key) => Number.isSafeInteger(summary[key]) && (summary[key] as number) >= 0)
    || summary.alarmAt !== null && (!Number.isSafeInteger(summary.alarmAt) || (summary.alarmAt as number) < 0)) return null;
  return summary as CanonicalPermitRuntimeSummary;
}

/** Calls only the per-room DO binding's private protocol; no Worker HTTP route is added. */
export function createCanonicalPermitTransport(namespace: BotProgressNamespace): CanonicalPermitTransportBinding {
  return {
    async initialize(identity) {
      if (!validIdentity(identity)) throw new Error("canonical_permit_invalid_room_identity");
      const response = await namespace.get(namespace.idFromName(identity.roomId))
        .fetch(internalRequest("/canonical/init", identity));
      if (!response.ok) throw new BotProgressHttpError("canonical_init", response.status);
      const summary = runtimeSummary(await response.json());
      if (!summary || summary.state !== "ready") throw new Error("canonical_permit_invalid_init_result");
      return summary;
    },
    async allocate(identity, operation) {
      if (!validIdentity(identity) || !parseCanonicalOperationInput(operation)) {
        throw new Error("canonical_permit_invalid_operation");
      }
      const response = await namespace.get(namespace.idFromName(identity.roomId))
        .fetch(internalRequest("/canonical/allocate", identity, { operation }));
      if (!response.ok) throw new BotProgressHttpError("canonical_allocate", response.status);
      const value: unknown = await response.json();
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("canonical_permit_invalid_grant");
      const body = value as Record<string, unknown>;
      const summary = runtimeSummary(body.summary);
      const permit = body.permit as CanonicalPermit | undefined;
      if (body.kind !== "registered" || !summary || summary.state !== "ready" || !permit
        || permit.roomUuid !== identity.roomId || !Number.isSafeInteger(permit.sequence) || permit.sequence < 1
        || !new RegExp(`^${permit.sequence}:[0-9a-f]{32}$`).test(permit.mutationId)
        || !/^[0-9a-f]{64}$/.test(permit.intentDigest)
        || !["f1.w01.join", "f1.test.w19.ready", "f1.test.w02.enable_all_bot", "f1.test.w02.add_test_seats", "f1.w02.add_bot", "f1.w02.remove_bot",
          "f1.test.w02.enable_test_room", "f1.test.w02.configure_test_hands", "f1.test.w07.shared_submission", "f1.test.w07.negation_submission", "f1.w03.start_heroes", "f1.w03.choose_hero", "f1.w03.initial_deal", "f1.w04.transition", "f1.w05.play",
          "f1.w08.window_claim", "f1.w09.window_settle"]
          .includes(permit.operationKind)) throw new Error("canonical_permit_invalid_grant");
      return { kind: "registered", permit, summary };
    },
    async reconcile(identity) {
      if (!validIdentity(identity)) throw new Error("canonical_permit_invalid_room_identity");
      const response = await namespace.get(namespace.idFromName(identity.roomId))
        .fetch(internalRequest("/canonical/reconcile", identity));
      if (!response.ok) throw new BotProgressHttpError("canonical_reconcile", response.status);
      const summary = runtimeSummary(await response.json());
      if (!summary || summary.state !== "ready") throw new Error("canonical_permit_invalid_reconcile_result");
      return summary;
    },
    async coverAndAck(identity) {
      if (!validIdentity(identity)) throw new Error("canonical_permit_invalid_room_identity");
      const response = await namespace.get(namespace.idFromName(identity.roomId))
        .fetch(internalRequest("/canonical/cover-and-ack", identity));
      if (!response.ok) throw new BotProgressHttpError("canonical_cover_ack", response.status);
      const summary = runtimeSummary(await response.json());
      if (!summary || summary.state !== "ready") throw new Error("canonical_permit_invalid_cover_result");
      return summary;
    },
  };
}

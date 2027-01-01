import type { RecoveryObligation } from "../app/api/rooms/canonical/operations/recovery";
import type { TurnHandoffObligation } from "../app/api/rooms/canonical/operations/turn";
import type { TurnContinueObligation } from "../app/api/rooms/canonical/operations/turn-reactions";
import type { DyingResumeObligation } from "../app/api/rooms/canonical/operations/dying";
import type { AxeResumeObligation } from "../app/api/rooms/canonical/operations/rock-cleaving-axe";
import type { KirinResumeObligation } from "../app/api/rooms/canonical/operations/attack-reactions";
import type { FrostSwordResumeObligation } from "../app/api/rooms/canonical/operations/frost-sword";
import type { JudgementCheckpointObligation } from "../app/api/rooms/canonical/operations/judgement-checkpoint";
import type { HarvestCompletionObligation } from "../app/api/rooms/canonical/operations/choices";
import { SHARED_RESPONSE_SETTLEMENT_LEASE_MS } from "../game/shared-response-window";
import type { PaidPhaseResumeObligation } from "../app/api/rooms/canonical/obligations";
import {
  BotProgressHttpError,
  type BotProgressNamespace,
  type BotRoomIdentity,
  type BotNormalAutomaticDrawObligation,
  type CanonicalPermitRuntimeSummary,
  type CanonicalPermitTransportBinding,
} from "./bot-progress";
import { isSafeCounter, type CanonicalOperationInput, type CanonicalPermit, type CanonicalPermitRow } from "../app/api/rooms/canonical/contracts";
import type { Card } from "../game/model";
import type { BotPacingKind } from "./bot-continuation-transport";
import { isTestHandPresetId, STANDARD_PRESET_CARD_KINDS } from "../game/test-hand-presets";
import { IMPLEMENTED_STANDARD_HEROES } from "../game/heroes";

// D1 limits a string, BLOB, or row to 2,000,000 bytes. Room history is retained
// in full, so validate its UTF-8 size separately from the smaller JSON fields.
const MAX_CANONICAL_ROOM_LOG_BYTES = 2_000_000;
function isCanonicalRoomLogJson(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_CANONICAL_ROOM_LOG_BYTES
    && new TextEncoder().encode(value).byteLength <= MAX_CANONICAL_ROOM_LOG_BYTES;
}
function isNullableCanonicalRoomLogJson(value: unknown): value is string | null {
  return value === null || isCanonicalRoomLogJson(value);
}
function isCanonicalRoomLogLines(value: unknown): value is string[] {
  if (!Array.isArray(value) || value.length > 200) return false;
  let minimumLength = 2;
  for (const line of value) {
    if (typeof line !== "string") return false;
    minimumLength += line.length + 2;
    if (minimumLength > MAX_CANONICAL_ROOM_LOG_BYTES) return false;
  }
  return isCanonicalRoomLogJson(JSON.stringify(value));
}

export const CANONICAL_PERMIT_STORAGE_KEY = "canonical-f1-v1";
export const CANONICAL_PERMIT_RECOVERY_MS = [1_000, 2_000, 5_000] as const;
export const CANONICAL_PERMIT_MAX_ATTEMPTS = CANONICAL_PERMIT_RECOVERY_MS.length + 1;

const CANONICAL_OPERATION_KINDS: ReadonlySet<CanonicalPermit["operationKind"]> = new Set([
  "f1.w14.idle_expiry", "f1.w01.join", "f1.test.w19.ready", "f1.test.w02.enable_all_bot", "f1.test.w02.add_test_seats",
  "f1.w02.add_bot", "f1.w02.remove_bot", "f1.test.w02.enable_test_room", "f1.test.w02.configure_test_hands",
  "f1.test.w07.shared_submission", "f1.test.w07.negation_submission", "f1.w03.start_heroes",
  "f1.w11.kirin", "f1.w11.kirin_resume", "f1.w11.frost", "f1.w11.frost_resume", "f1.w11.axe", "f1.w11.axe_resume",
  "f1.w03.choose_hero", "f1.w03.initial_deal", "f1.w04.transition", "f1.w13.turn_end", "f1.w13.discard_open", "f1.w13.discard_commit", "f1.w13.handoff_wait", "f1.w13.handoff_due", "f1.w13.handoff_advance", "f1.w05.play", "f1.w11.damage", "f1.w06.paid_hand_loss_restore", "f1.w10.judgement_record", "f1.w10.judgement_step", "f1.w10.judgement_destination", "f1.w10.judgement_resume", "f1.phase_resume", "f1.w08.window_claim", "f1.w09.window_settle", "f1.w09.harvest_step", "f1.w09.target_hand", "f1.w09.target_card",
  "f1.w11.ordinary_damage", "f1.w12.dying", "f1.w12.continue",
  "f1.w05.yin_yang_choice",
  "f1.w11.green_dragon",
  "f1.w09.private_choice", "f1.w06.recovery", "f1.w13.turn_reaction",
]);

export type CanonicalPermitEntry = {
  permit: CanonicalPermit;
  expiresAt: number;
  disposition: "allocated" | "registered" | "revoked" | "terminal";
  earlyNegationWindowId?: string;
};

export type CanonicalOathPaymentWitness = { originEventId: string; operationKind: "f1.w05.play" | "f1.w09.window_settle";
  sequence: number; mutationId: string; intentDigest: string };
export type CanonicalOathResultWitness = {
  payment: CanonicalOathPaymentWitness;
  resultEventId: string; windowId: string;
  sequence: number; mutationId: string; intentDigest: string;
};
export type CanonicalTurnEndCostWitness = {
  originEventId: string; rootResolutionId: string; triggerNoticeEventId: string; sourceId: string; targetId: string;
  turnEpoch: number; turnSeat: number; sequence: number; mutationId: string; intentDigest: string;
};
export type CanonicalPermitDescriptor = {
  kind: "w06_recovery" | "w06_recovery_choice" | "w14_finished" | "w13_turn_handoff" | "w13_turn_reaction" | "w12_checkpoint" | "w12_dying" | "w12_finished" | "w07_response_window" | "w08_window_claim" | "w09_window_settle" | "w09_harvest_step" | "w09_target_hand" | "w09_target_card" | "no_obligation_lobby" | "w03_hero_selection" | "w03_initial_deal" | "w04_turn_progress" | "w05_play" | "w11_damage" | "w05_paid_hand_loss" | "w06_phase_resume" | "phase_resume_play" | "w10_judgement_checkpoint" | "w11_kirin_checkpoint" | "w11_frost_checkpoint" | "w11_axe_checkpoint";
  schedulingRevision: number;
  projectionRevision: number;
  /** Retained only for the exact committed Oath/Negation that opened Second Wind. */
  oathPayment?: CanonicalOathPaymentWitness;
  /** Exact W09 successor of the acknowledged Oath payment. */
  oathResult?: CanonicalOathResultWitness;
  /** Exact W13 commitment opening a target-owned Dauntless equipment choice. */
  turnEndCost?: CanonicalTurnEndCostWitness;
};

export type CanonicalPermitGrant = {
  kind: "registered";
  permit: CanonicalPermit;
  summary: CanonicalPermitRuntimeSummary;
};

/** B2 supplies the authoritative Bot classifier; B1 only transports its identity. */
export type CanonicalBotTransportDescriptor = {
  kind: "bot_action"; roomUuid: string; turnEpoch: number; turnSeat: number;
  actorId: string; actionRevision: string; pacingKind: BotPacingKind; observedS: number;
};
export type CanonicalWindowTransportDescriptor = {
  kind: "server_window"; operation: "claim" | "settle"; roomUuid: string; turnEpoch: number; turnSeat: number;
  windowKind: "shared" | "negation"; windowId: string; claimId: string; observedS: number; observedP: number;
  deadlineAt: number; leaseUntil: number | null;
  earlyCause: { sequence: number; mutationId: string; intentDigest: string } | null;
};
export type CanonicalTransportDescriptor = RecoveryObligation | TurnHandoffObligation | TurnContinueObligation | DyingResumeObligation | PaidPhaseResumeObligation | AxeResumeObligation | KirinResumeObligation | FrostSwordResumeObligation | HarvestCompletionObligation | JudgementCheckpointObligation | BotNormalAutomaticDrawObligation | CanonicalBotTransportDescriptor | CanonicalWindowTransportDescriptor;

export type CanonicalServerTransport = {
  transportGeneration: number;
  retiredGeneration: number;
  state: "idle" | "scheduled" | "issued" | "running" | "blocked";
  ticketId: string | null;
  issuedCoveredS: number | null;
  ticketKind: "server" | "bot" | null;
  nextWake: { descriptor: CanonicalTransportDescriptor; dueAt: number } | null;
  run: { token: string; claimedAt: number; watchdogAt: number; claimedOrdinal: number; descriptor: CanonicalTransportDescriptor; issuedS: number } | null;
  sendAttempts: { ordinal: number; startedAt: number; completedAt: number | null; outcome: "pending" | "accepted" | "rejected" | "unknown" }[];
  retryDue: number | null;
  issuedAt: number | null;
  finalGraceUntil: number | null;
};

export function initialCanonicalServerTransport(): CanonicalServerTransport {
  return { transportGeneration: 0, retiredGeneration: 0, state: "idle", ticketId: null,
    issuedCoveredS: null, ticketKind: null, nextWake: null, run: null, sendAttempts: [],
    retryDue: null, issuedAt: null, finalGraceUntil: null };
}

export function validServerTransport(value: unknown, roomUuid: string): value is CanonicalServerTransport {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const uuid = (s: unknown) => typeof s === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s);
  const nullableTime = (n: unknown) => n === null || safeCounter(n);
  if (!exactKeys(v, ["transportGeneration","retiredGeneration","state","ticketId","issuedCoveredS","ticketKind",
    "nextWake","run","sendAttempts","retryDue","issuedAt","finalGraceUntil"])
    || !safeCounter(v.transportGeneration) || !safeCounter(v.retiredGeneration)
    || v.retiredGeneration > v.transportGeneration || !["idle","scheduled","issued","running","blocked"].includes(String(v.state))
    || v.ticketId !== null && !uuid(v.ticketId) || v.issuedCoveredS !== null && (!safeCounter(v.issuedCoveredS) || v.issuedCoveredS < 1)
    || v.ticketKind !== null && v.ticketKind !== "server" && v.ticketKind !== "bot" || !nullableTime(v.retryDue)
    || !nullableTime(v.issuedAt) || !nullableTime(v.finalGraceUntil) || !Array.isArray(v.sendAttempts) || v.sendAttempts.length > 3) return false;
  if (v.nextWake !== null) {
    const w = v.nextWake as Record<string, unknown>;
    if (!w || typeof w !== "object" || Array.isArray(w) || !exactKeys(w, ["descriptor","dueAt"])
      || !safeCounter(w.dueAt)) return false;
    const d = w.descriptor as Record<string, unknown>;
    if (!d || typeof d !== "object" || Array.isArray(d) || d.roomUuid !== roomUuid
      || !safeCounter(d.turnEpoch) || !safeCounter(d.turnSeat) || d.kind !== "server_window" && !uuid(d.actorId)
      || d.kind !== "server_window" && (typeof d.actionRevision !== "string" || !d.actionRevision || d.actionRevision.length > 512)
      || !safeCounter(d.observedS) || d.observedS < 1) return false;
    if (d.kind === "server_window") {
      const cause = d.earlyCause as Record<string, unknown> | null;
      if (!exactKeys(d, ["kind","operation","roomUuid","turnEpoch","turnSeat","windowKind","windowId","claimId","observedS","observedP","deadlineAt","leaseUntil","earlyCause"])
        || !["claim","settle"].includes(String(d.operation)) || !["shared","negation"].includes(String(d.windowKind))
        || !uuid(d.windowId) || !uuid(d.claimId) || !safeCounter(d.observedP) || !safeCounter(d.deadlineAt)
        || (d.operation === "claim" ? d.leaseUntil !== null : !safeCounter(d.leaseUntil))
        || cause !== null && (!cause || !exactKeys(cause, ["sequence","mutationId","intentDigest"])
          || !safeCounter(cause.sequence) || cause.sequence < 1
          || !new RegExp("^" + cause.sequence + ":[0-9a-f]{32}$").test(String(cause.mutationId))
          || !/^[0-9a-f]{64}$/.test(String(cause.intentDigest)) || d.windowKind !== "negation")) return false;
    } else if (d.kind === "bot_action") {
      if (!exactKeys(d, ["kind","roomUuid","turnEpoch","turnSeat","actorId","actionRevision","pacingKind","observedS"])
        || !["draw","response","hero_selection","card","skill","peach_rescue","discard","end_turn"].includes(String(d.pacingKind))) return false;
    } else {
      if (d.kind !== "server_immediate" || typeof d.checkpointRef !== "string" || !/^[0-9a-f]{64}$/.test(d.checkpointRef)) return false;
      const common = ["kind","operation","roomUuid","turnEpoch","turnSeat","actorId","actionRevision","phase","observedS","checkpointRef"];
      if (d.operation === "turn_handoff") {
        if (!exactKeys(d, [...common, "observedP", "eventId", "stage", "deadline"]) || !uuid(d.eventId)
          || !safeCounter(d.observedP) || !safeCounter(d.deadline) || d.deadline < 1 || d.phase !== "resolving"
          || !["checkpoint", "waiting", "advancing"].includes(String(d.stage))) return false;
      } else if (d.operation === "turn_end_continue") {
        if (!exactKeys(d, [...common, "observedP", "checkpointId"]) || !uuid(d.checkpointId)
          || !safeCounter(d.observedP) || d.phase !== "resolving") return false;
      } else if (d.operation === "phase_resume" || d.operation === "dying_continue" || d.operation === "recovery_continue") {
        if (!exactKeys(d, [...common,"observedP","checkpointId","paidEventId"]) || !uuid(d.checkpointId)
          || !uuid(d.paidEventId) || !safeCounter(d.observedP) || (d.operation !== "phase_resume" ? d.phase !== "resolving" : !["play","play-struck"].includes(String(d.phase)))) return false;
      } else if (d.operation === "kirin_resume" || d.operation === "frost_sword_resume" || d.operation === "axe_resume") {
        if (!exactKeys(d, [...common, "observedP", "checkpointId"]) || !uuid(d.checkpointId)
          || !safeCounter(d.observedP) || d.phase !== "resolving") return false;
      } else if (d.operation === "harvest_complete") {
        if (!exactKeys(d, [...common, "observedP", "checkpointId", "completeAt"])
          || !uuid(d.checkpointId) || !safeCounter(d.observedP) || !safeCounter(d.completeAt)
          || d.completeAt < 1 || d.phase !== "response") return false;
      } else if (d.operation === "judgement_checkpoint") {
        if (!exactKeys(d, [...common, "observedP", "checkpointId", "stage"])
          || !uuid(d.checkpointId) || !safeCounter(d.observedP) || d.phase !== "resolving"
          || !["choice_recorded", "destination_committed", "resume_draw", "cavalry_final", "purpose", "ganglie_final"].includes(String(d.stage))) return false;
      } else if (d.operation !== "normal_automatic_draw" || !exactKeys(d, common)
        || !["draw","draw-skip-play","draw-skip-draw","draw-skip-play-skip-draw"].includes(String(d.phase))) return false;
    }
  }
  const sendAttempts = v.sendAttempts as { ordinal: number; startedAt: number; completedAt: number | null; outcome: string }[];
  for (let i = 0; i < sendAttempts.length; i++) {
    const a = v.sendAttempts[i] as Record<string, unknown>;
    if (!a || typeof a !== "object" || !exactKeys(a, ["ordinal","startedAt","completedAt","outcome"])
      || a.ordinal !== i + 1 || !safeCounter(a.startedAt) || !nullableTime(a.completedAt)
      || !["pending","accepted","rejected","unknown"].includes(String(a.outcome))
      || (a.outcome === "pending") !== (a.completedAt === null)) return false;
  }
  if (v.run !== null) {
    const r = v.run as Record<string, unknown>;
    if (!r || typeof r !== "object" || !exactKeys(r, ["token","claimedAt","watchdogAt","claimedOrdinal","descriptor","issuedS"])
      || !uuid(r.token) || !safeCounter(r.claimedAt) || !safeCounter(r.watchdogAt) || !safeCounter(r.issuedS)
      || !safeCounter(r.claimedOrdinal) || r.claimedOrdinal < 1 || r.claimedOrdinal > v.sendAttempts.length
      || r.watchdogAt !== r.claimedAt + 60_000 || r.issuedS !== v.issuedCoveredS
      || JSON.stringify(r.descriptor) !== JSON.stringify((v.nextWake as Record<string, unknown> | null)?.descriptor)
      || (v.sendAttempts[r.claimedOrdinal - 1] as Record<string, unknown>)?.outcome === "rejected") return false;
  }
  if (v.state === "idle") return v.nextWake === null && v.ticketId === null && v.run === null
    && v.issuedCoveredS === null && v.ticketKind === null && !v.sendAttempts.length
    && v.retryDue === null && v.issuedAt === null && v.finalGraceUntil === null
    && v.retiredGeneration === v.transportGeneration;
  if (v.state === "scheduled") return v.nextWake !== null && v.ticketId === null && v.run === null
    && v.issuedCoveredS === null && v.ticketKind === null && !v.sendAttempts.length
    && v.retryDue === null && v.issuedAt === null && v.finalGraceUntil === null
    && v.retiredGeneration === v.transportGeneration;
  if (v.state === "blocked" && v.ticketId === null) return v.run === null && v.retryDue === null
    && v.ticketKind === null && v.issuedCoveredS === null && !v.sendAttempts.length
    && v.issuedAt === null && v.finalGraceUntil === null && v.retiredGeneration === v.transportGeneration;
  const wake = v.nextWake as Record<string, unknown> | null;
  const descriptor = wake?.descriptor as Record<string, unknown> | undefined;
  if (!wake || !descriptor || v.ticketId === null || v.issuedCoveredS !== descriptor.observedS
    || v.ticketKind !== (descriptor.kind === "bot_action" ? "bot" : "server") || v.issuedAt === null || !v.sendAttempts.length
    || v.transportGeneration !== v.retiredGeneration + 1
    || v.sendAttempts.some((a: { completedAt: number | null; startedAt: number }) => a.completedAt !== null && a.completedAt < a.startedAt)
    || v.sendAttempts[0]?.startedAt !== v.issuedAt
    || v.sendAttempts.some((a: { startedAt: number }, i: number) => i > 0 && a.startedAt < sendAttempts[i - 1]!.startedAt)) return false;
  if (v.finalGraceUntil !== null && (v.sendAttempts.length !== 3 || v.finalGraceUntil < (v.issuedAt as number) + 60_000)) return false;
  if (v.state === "blocked") return v.retryDue === null && (v.run === null || v.finalGraceUntil === null);
  if (v.state === "running") return v.run !== null && v.retryDue === null && v.finalGraceUntil === null;
  return v.run === null && v.retryDue !== null && v.retryDue >= (v.issuedAt as number)
    && (v.finalGraceUntil === null || v.retryDue === v.finalGraceUntil);
}

/** Advance only the transport clock. Persist the returned state before sending. */
export function advanceCanonicalTransport(t: CanonicalServerTransport, now: number, uuid: () => string):
  { transport: CanonicalServerTransport; send: boolean } | null {
  if (!safeCounter(now) || now > Number.MAX_SAFE_INTEGER - 60_000) return null;
  if (t.state === "scheduled" && t.nextWake && t.nextWake.dueAt <= now) {
    if (t.transportGeneration >= Number.MAX_SAFE_INTEGER) return { transport: { ...t, state: "blocked" }, send: false };
    return { send: true, transport: { ...t, state: "issued", transportGeneration: t.transportGeneration + 1,
      ticketId: uuid(), ticketKind: t.nextWake.descriptor.kind === "bot_action" ? "bot" : "server",
      issuedCoveredS: t.nextWake.descriptor.observedS, issuedAt: now, retryDue: now + 10_000,
      finalGraceUntil: null, sendAttempts: [{ ordinal: 1, startedAt: now, completedAt: null, outcome: "pending" }] } };
  }
  if (t.state !== "issued" || t.retryDue === null || t.retryDue > now) return null;
  if (t.sendAttempts.length < 3) {
    const ordinal = t.sendAttempts.length + 1;
    return { send: true, transport: { ...t, retryDue: now + 10_000,
      sendAttempts: [...t.sendAttempts, { ordinal, startedAt: now, completedAt: null, outcome: "pending" }] } };
  }
  const possible = t.sendAttempts.filter((a) => a.outcome !== "rejected").map((a) => a.completedAt ?? a.startedAt);
  if (!possible.length) return { transport: { ...t, state: "blocked", retryDue: null, finalGraceUntil: null }, send: false };
  const until = Math.max(t.finalGraceUntil ?? 0, Math.max(...possible) + 60_000);
  if (now >= until) return { transport: { ...t, state: "blocked", retryDue: null }, send: false };
  return { transport: { ...t, finalGraceUntil: until, retryDue: until }, send: false };
}

/** A late receipt can extend final grace, but never changes a newer attempt's watchdog. */
export function recordCanonicalSendResult(t: CanonicalServerTransport,
  ticket: { generation: number; ticketId: string; ordinal: number; coveredS: number; kind: "server" | "bot" },
  completedAt: number, outcome: "accepted" | "rejected" | "unknown"): CanonicalServerTransport | null {
  if ((t.state !== "issued" && t.state !== "running") || t.transportGeneration !== ticket.generation
    || t.ticketId !== ticket.ticketId || t.issuedCoveredS !== ticket.coveredS || t.ticketKind !== ticket.kind
    || !safeCounter(completedAt) || completedAt > Number.MAX_SAFE_INTEGER - 60_000) return null;
  const attempt = t.sendAttempts[ticket.ordinal - 1];
  if (!attempt || attempt.ordinal !== ticket.ordinal || attempt.outcome !== "pending" || completedAt < attempt.startedAt) return null;
  const sendAttempts = t.sendAttempts.map((a) => a.ordinal === ticket.ordinal ? { ...a, completedAt, outcome } : a);
  if (t.state === "running") return { ...t, sendAttempts };
  const current = ticket.ordinal === sendAttempts.length;
  let retryDue = t.retryDue;
  let finalGraceUntil = t.finalGraceUntil;
  if (finalGraceUntil !== null && outcome !== "rejected") {
    finalGraceUntil = Math.max(finalGraceUntil, completedAt + 60_000);
    retryDue = finalGraceUntil;
  } else if (current && finalGraceUntil === null) {
    if (sendAttempts.length === 3) {
      const possible = sendAttempts.filter((a) => a.outcome !== "rejected").map((a) => a.completedAt ?? a.startedAt);
      if (!possible.length) return { ...t, sendAttempts, state: "blocked", retryDue: null, finalGraceUntil: null };
      finalGraceUntil = Math.max(...possible) + 60_000;
      retryDue = finalGraceUntil;
    } else {
      retryDue = completedAt + (outcome === "accepted" ? 10_000 : ticket.ordinal === 1 ? 2_000 : 5_000);
    }
  }
  return { ...t, sendAttempts, retryDue, finalGraceUntil };
}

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
  ackPending: { through: number; coveredS: number } | null;
  recoveryDue: number | null;
  failures: number;
  blocked: boolean;
  serverTransport: CanonicalServerTransport;
};

function safeCounter(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function validOathPaymentWitness(value: unknown, coveredThrough: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const w = value as Record<string, unknown>;
  return exactKeys(w, ["originEventId", "operationKind", "sequence", "mutationId", "intentDigest"])
    && typeof w.originEventId === "string" && w.originEventId.length > 0 && w.originEventId.length <= 128
    && (w.operationKind === "f1.w05.play" || w.operationKind === "f1.w09.window_settle")
    && safeCounter(w.sequence) && w.sequence > 0 && w.sequence === coveredThrough
    && typeof w.mutationId === "string" && new RegExp(`^${w.sequence}:[0-9a-f]{32}$`).test(w.mutationId)
    && typeof w.intentDigest === "string" && /^[0-9a-f]{64}$/.test(w.intentDigest);
}

function validOathResultWitness(value: unknown, coveredThrough: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value) || !safeCounter(coveredThrough) || coveredThrough < 2) return false;
  const w = value as Record<string, unknown>;
  return exactKeys(w, ["payment", "resultEventId", "windowId", "sequence", "mutationId", "intentDigest"])
    && validOathPaymentWitness(w.payment, coveredThrough - 1)
    && typeof w.resultEventId === "string" && w.resultEventId.length > 0 && w.resultEventId.length <= 128
    && typeof w.windowId === "string" && w.windowId.length > 0 && w.windowId.length <= 128
    && w.sequence === coveredThrough && typeof w.mutationId === "string"
    && new RegExp(`^${coveredThrough}:[0-9a-f]{32}$`).test(w.mutationId)
    && typeof w.intentDigest === "string" && /^[0-9a-f]{64}$/.test(w.intentDigest);
}

function validTurnEndCostWitness(value: unknown, coveredThrough: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value) || !safeCounter(coveredThrough) || coveredThrough < 1) return false;
  const w = value as Record<string, unknown>;
  const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
  return exactKeys(w, ["originEventId", "rootResolutionId", "triggerNoticeEventId", "sourceId", "targetId",
    "turnEpoch", "turnSeat", "sequence", "mutationId", "intentDigest"])
    && [w.originEventId, w.rootResolutionId, w.triggerNoticeEventId, w.sourceId, w.targetId].every(uuid)
    && w.sourceId !== w.targetId && safeCounter(w.turnEpoch) && w.turnEpoch > 0
    && safeCounter(w.turnSeat) && w.turnSeat < 6 && w.sequence === coveredThrough
    && typeof w.mutationId === "string" && new RegExp(`^${coveredThrough}:[0-9a-f]{32}$`).test(w.mutationId)
    && typeof w.intentDigest === "string" && /^[0-9a-f]{64}$/.test(w.intentDigest);
}

export function canonicalPermitRecord(value: unknown, identity: BotRoomIdentity): StoredCanonicalPermitState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!exactKeys(record, ["version", "roomUuid", "roomCode", "initState", "generation", "allocatedHigh",
    "coveredThrough", "confirmedAckThrough", "coveredS", "entries", "descriptor", "ackPending", "recoveryDue", "failures", "blocked", "serverTransport"])
    || !validServerTransport(record.serverTransport, identity.roomId)
    || record.version !== 1 || record.roomUuid !== identity.roomId || record.roomCode !== identity.roomCode
    || !["awaiting_latch", "ready", "blocked"].includes(String(record.initState))
    || record.blocked !== (record.initState === "blocked")
    || !safeCounter(record.generation) || record.generation < 1
    || !safeCounter(record.allocatedHigh) || !safeCounter(record.coveredThrough)
    || !safeCounter(record.confirmedAckThrough) || !safeCounter(record.coveredS)
    || record.confirmedAckThrough > record.coveredThrough || record.coveredThrough > record.allocatedHigh
    || !Array.isArray(record.entries) || record.entries.length > 32
    || !record.descriptor || typeof record.descriptor !== "object" || Array.isArray(record.descriptor)
    || !(exactKeys(record.descriptor as Record<string, unknown>, ["kind", "schedulingRevision", "projectionRevision"])
      || exactKeys(record.descriptor as Record<string, unknown>, ["kind", "schedulingRevision", "projectionRevision", "oathPayment"])
        && (record.descriptor as Record<string, unknown>).kind === "w05_paid_hand_loss"
        && validOathPaymentWitness((record.descriptor as Record<string, unknown>).oathPayment, record.coveredThrough)
      || exactKeys(record.descriptor as Record<string, unknown>, ["kind", "schedulingRevision", "projectionRevision", "oathResult"])
        && (record.descriptor as Record<string, unknown>).kind === "w07_response_window"
        && validOathResultWitness((record.descriptor as Record<string, unknown>).oathResult, record.coveredThrough)
      || exactKeys(record.descriptor as Record<string, unknown>, ["kind", "schedulingRevision", "projectionRevision", "turnEndCost"])
        && (record.descriptor as Record<string, unknown>).kind === "w13_turn_reaction"
        && validTurnEndCostWitness((record.descriptor as Record<string, unknown>).turnEndCost, record.coveredThrough))
    || !["w06_recovery", "w06_recovery_choice", "w14_finished", "w13_turn_handoff", "w13_turn_reaction", "w12_checkpoint", "w12_dying", "w12_finished", "w11_kirin_checkpoint", "w11_frost_checkpoint", "w11_axe_checkpoint", "w07_response_window", "w08_window_claim", "w09_window_settle", "w09_harvest_step", "w09_target_hand", "w09_target_card", "no_obligation_lobby", "w03_hero_selection", "w03_initial_deal", "w04_turn_progress", "w05_play", "w11_damage", "w05_paid_hand_loss", "w06_phase_resume", "phase_resume_play", "w10_judgement_checkpoint"]
      .includes(String((record.descriptor as Record<string, unknown>).kind))
    || !safeCounter((record.descriptor as Record<string, unknown>).schedulingRevision)
    || !safeCounter((record.descriptor as Record<string, unknown>).projectionRevision)
    || record.ackPending !== null && (!record.ackPending || typeof record.ackPending !== "object" || Array.isArray(record.ackPending))
    || record.recoveryDue !== null && !safeCounter(record.recoveryDue)
    || !safeCounter(record.failures) || record.failures > CANONICAL_PERMIT_MAX_ATTEMPTS
    || typeof record.blocked !== "boolean") return null;

  const entries = record.entries as unknown[];
  if (entries.length !== record.allocatedHigh - record.confirmedAckThrough) return null;
  const mutationIds = new Set<string>();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] as Record<string, unknown> | null;
    const permit = entry?.permit as Record<string, unknown> | undefined;
    const expectedSequence = record.confirmedAckThrough + index + 1;
    if (!entry || !(exactKeys(entry, ["permit", "expiresAt", "disposition"]) ||
      exactKeys(entry, ["permit", "expiresAt", "disposition", "earlyNegationWindowId"]) && typeof entry.earlyNegationWindowId === "string" && /^[0-9a-f-]{36}$/i.test(entry.earlyNegationWindowId)
        && permit?.operationKind === "f1.test.w07.negation_submission") || !permit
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

export function canonicalPermitNextAlarmAt(record: StoredCanonicalPermitState, now = 0, includeTransport = true): number | null {
  const deadlines = record.entries.filter((entry) => entry.disposition === "allocated" || entry.disposition === "registered")
    .filter((entry) => entry.expiresAt > now || record.recoveryDue === null)
    .map((entry) => Math.max(now, entry.expiresAt));
  if (record.recoveryDue !== null) deadlines.push(record.recoveryDue);
  const transport = includeTransport ? record.serverTransport : null;
  if (transport && !record.blocked && transport.state !== "blocked") {
    if (transport.state === "scheduled" && transport.nextWake && !record.ackPending
      && record.confirmedAckThrough === record.coveredThrough) deadlines.push(transport.nextWake.dueAt);
    if (transport.state === "issued" && transport.retryDue !== null) deadlines.push(transport.retryDue);
    if (transport.state === "running" && transport.run) deadlines.push(transport.run.watchdogAt);
  }
  return deadlines.length ? Math.min(...deadlines) : null;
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
    w14_idle_expiry: "f1.w14.idle_expiry",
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
    w05_borrowed_sword: "f1.w05.play",
    w05_play: "f1.w05.play",
    w11_ordinary_damage: "f1.w11.ordinary_damage",
    w12_dying: "f1.w12.dying",
    w12_continue: "f1.w12.continue",
    w11_jijiang_damage: "f1.w11.damage",
    w11_yin_yang_damage: "f1.w11.damage",
    w11_kirin: "f1.w11.kirin",
    w11_frost: "f1.w11.frost",
    w11_axe: "f1.w11.axe",
    w05_deflection_choice: "f1.w05.play",
    w05_yin_yang_choice: "f1.w05.yin_yang_choice",
    w11_green_dragon: "f1.w11.green_dragon",
    w05_influencing_attack: "f1.w05.play",
    w05_fanjian: "f1.w05.play",
    w05_lust: "f1.w05.play",
    w05_rende: "f1.w05.play",
    w05_betrothment: "f1.w05.play",
    w05_zhiheng: "f1.w05.play",
    w05_self_sacrifice: "f1.w05.play",
    w05_prodigal_healer: "f1.w05.play",
    w08_window_claim: "f1.w08.window_claim",
    w09_window_settle: "f1.w09.window_settle",
    w09_harvest_step: "f1.w09.harvest_step",
    w09_target_hand: "f1.w09.target_hand",
    w09_target_card: "f1.w09.target_card",
    w09_private_choice: "f1.w09.private_choice",
    w05_stratagem_root: "f1.w05.play",
    w05_stratagem_continue: "f1.w05.play",
    w06_recovery: "f1.w06.recovery",
    w13_turn_reaction: "f1.w13.turn_reaction",
    w06_paid_hand_loss_restore: "f1.w06.paid_hand_loss_restore",
    w10_judgement_record: "f1.w10.judgement_record",
    w10_judgement_step: "f1.w10.judgement_step",
    w10_judgement_destination: "f1.w10.judgement_destination",
    w10_judgement_resume: "f1.w10.judgement_resume",
    phase_resume: "f1.phase_resume",
  };
  if (operation.kind === "w11_kirin" && operation.stage === "resume") return "f1.w11.kirin_resume";
  if (operation.kind === "w11_axe" && operation.stage === "resume") return "f1.w11.axe_resume";
  if (operation.kind === "w11_frost" && operation.stage === "resume") return "f1.w11.frost_resume";
  if (operation.kind === "w04_transition" && ["discard_open", "discard_commit", "handoff_wait", "handoff_due", "handoff_advance"].includes(operation.transition))
    return ("f1.w13." + operation.transition) as CanonicalPermit["operationKind"];
  return operation.kind === "w04_transition" && operation.transition === "turn_end"
    ? "f1.w13.turn_end" : operationKinds[operation.kind];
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
  const handoff = value.handoff as Record<string, unknown> | undefined;
  const handoffSteps = ["discard_open", "discard_commit", "handoff_wait", "handoff_due", "handoff_advance"];
  if (handoffSteps.includes(String(value.transition))) {
    const deadOwner = handoff?.deadOwner === true;
    if (!handoff || !exactRecord(handoff, deadOwner ? ["seed", "now", "cardIds", "deadOwner"] : ["seed", "now", "cardIds"])
      || deadOwner && !["handoff_due", "handoff_advance"].includes(String(value.transition))
      || typeof handoff.seed !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(handoff.seed)
      || !safeCounter(handoff.now) || !Array.isArray(handoff.cardIds) || handoff.cardIds.length > 108
      || handoff.cardIds.some(id => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
      || new Set(handoff.cardIds).size !== handoff.cardIds.length
      || (value.transition === "discard_commit" ? !handoff.cardIds.length : handoff.cardIds.length !== 0)) return null;
  }
  if (!exactRecord(value, handoffSteps.includes(String(value.transition)) ? [...fields, "handoff"] : fields) || value.kind !== "w04_transition"
    || !["draw_open", "draw_settle", "draw_replacement", "turn_start", "turn_end", ...handoffSteps].includes(String(value.transition))
    || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || !validCredentialHash(value.tokenHash)
    || value.expectedTurnSeat !== null && (!Number.isSafeInteger(value.expectedTurnSeat)
      || (value.expectedTurnSeat as number) < 0 || (value.expectedTurnSeat as number) >= 6)
    || !Number.isSafeInteger(value.expectedTurnEpoch) || (value.expectedTurnEpoch as number) < 0
    || !nullableText("expectedPhase", 80) || !nullableText("expectedPendingJson")
    || !nullableText("expectedDeckJson") || !nullableText("expectedDiscardJson") || !isNullableCanonicalRoomLogJson(value.expectedLogJson)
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
    || !isCanonicalRoomLogLines(value.log)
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

  return { ...(handoff ? { handoff: { seed: handoff.seed as string, now: handoff.now as number, cardIds: handoff.cardIds as string[],
    ...(handoff.deadOwner === true ? { deadOwner: true as const } : {}) } } : {}), kind: "w04_transition", transition: value.transition as Extract<CanonicalOperationInput, { kind: "w04_transition" }>["transition"],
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

function parseCanonicalW05InfluencingAttack(value: Record<string, unknown>):
  Extract<CanonicalOperationInput, { kind: "w05_influencing_attack" }> | null {
  const fields = ["kind", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat", "expectedTurnEpoch",
    "expectedPhase", "expectedPendingJson", "observedAtMs", "targetId", "phase", "pendingJson", "logJson",
    "skillStateJson", "causalEnvelopeJson", ...(value.mode === undefined ? [] : ["mode"])] as const;
  if (!exactRecord(value, fields) || value.kind !== "w05_influencing_attack"
    || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || !validCredentialHash(value.tokenHash)
    || typeof value.actionRevision !== "string" || value.actionRevision.length < 1 || value.actionRevision.length > 512
    || !Number.isSafeInteger(value.expectedTurnSeat) || (value.expectedTurnSeat as number) < 0
    || (value.expectedTurnSeat as number) >= 6
    || !Number.isSafeInteger(value.expectedTurnEpoch) || (value.expectedTurnEpoch as number) < 0
    || typeof value.expectedPhase !== "string" || value.expectedPhase.length < 1 || value.expectedPhase.length > 80
    || (value.mode === "ENTOURAGE_DODGE"
      ? value.expectedPhase !== "response" || typeof value.expectedPendingJson !== "string"
        || !value.expectedPendingJson.length || value.expectedPendingJson.length > 100_000
      : value.mode !== undefined || !value.expectedPhase.startsWith("play") || value.expectedPendingJson !== null)
    || !Number.isSafeInteger(value.observedAtMs) || (value.observedAtMs as number) < 0
    || typeof value.targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.targetId)
    || value.targetId === value.actorId || value.phase !== "response"
    || typeof value.pendingJson !== "string" || value.pendingJson.length < 1 || value.pendingJson.length > 100_000
    || !isCanonicalRoomLogJson(value.logJson)
    || value.skillStateJson !== null && (typeof value.skillStateJson !== "string" || value.skillStateJson.length > 100_000)
    || typeof value.causalEnvelopeJson !== "string" || value.causalEnvelopeJson.length < 1
    || value.causalEnvelopeJson.length > 100_000) return null;
  return { kind: "w05_influencing_attack", actorId: value.actorId, tokenHash: value.tokenHash as string,
    actionRevision: value.actionRevision, expectedTurnSeat: value.expectedTurnSeat as number,
    expectedTurnEpoch: value.expectedTurnEpoch as number, expectedPhase: value.expectedPhase,
    ...(value.mode === "ENTOURAGE_DODGE" ? { mode: "ENTOURAGE_DODGE" as const } : {}),
    expectedPendingJson: value.expectedPendingJson as string | null, observedAtMs: value.observedAtMs as number, targetId: value.targetId,
    phase: "response", pendingJson: value.pendingJson, logJson: value.logJson,
    skillStateJson: value.skillStateJson as string | null, causalEnvelopeJson: value.causalEnvelopeJson };
}

function parseCanonicalW05Play(value: Record<string, unknown>): Extract<CanonicalOperationInput, { kind: "w05_play" }> | null {
  const fields = ["kind", "mode", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat", "expectedTurnEpoch",
    "expectedPhase", "expectedPendingJson", "cardId", "targetId", "attackProviderId", "observedAtMs", "phase",
    "pendingJson", "discardJson", "logJson", "skillStateJson", "causalEnvelopeJson", "handJson", "equipmentJson",
    "hp", "runtimeFence"] as const;
  const nullableText = (field: string, max = 100_000) => value[field] === null
    || typeof value[field] === "string" && (value[field] as string).length <= max;
  if (!exactRecord(value, fields) || value.kind !== "w05_play"
    || !["equipment", "peach", "attack", "jijiang_dodge", "ordinary_dodge", "yin_yang_dodge", "cavalry_dodge"].includes(String(value.mode))
    || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || !validCredentialHash(value.tokenHash)
    || typeof value.actionRevision !== "string" || value.actionRevision.length < 1 || value.actionRevision.length > 1024
    || !Number.isSafeInteger(value.expectedTurnSeat) || (value.expectedTurnSeat as number) < 0 || (value.expectedTurnSeat as number) >= 6
    || !Number.isSafeInteger(value.expectedTurnEpoch) || (value.expectedTurnEpoch as number) < 0
    || typeof value.expectedPhase !== "string" || value.expectedPhase.length > 80 || !((value.mode === "jijiang_dodge" || value.mode === "ordinary_dodge" || value.mode === "cavalry_dodge") ? value.expectedPhase === "response" : value.expectedPhase.startsWith("play"))
    || ((value.mode === "jijiang_dodge" || value.mode === "ordinary_dodge" || value.mode === "cavalry_dodge") ? typeof value.expectedPendingJson !== "string" || value.expectedPendingJson.length < 1 || value.expectedPendingJson.length > 100_000 : value.expectedPendingJson !== null)
    || typeof value.cardId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.cardId)
    || value.targetId !== null && (typeof value.targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.targetId))
    || value.attackProviderId !== null && (typeof value.attackProviderId !== "string" || value.attackProviderId.length < 1 || value.attackProviderId.length > 128)
    || !Number.isSafeInteger(value.observedAtMs) || (value.observedAtMs as number) < 0
    || typeof value.phase !== "string" || value.phase.length > 80
    || value.pendingJson !== null && !nullableText("pendingJson")
    || typeof value.discardJson !== "string" || value.discardJson.length > 100_000
    || !isCanonicalRoomLogJson(value.logJson)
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
  return { kind: "w05_play", mode: value.mode as Extract<CanonicalOperationInput, { kind: "w05_play" }>["mode"], actorId: value.actorId,
    tokenHash: value.tokenHash as string, actionRevision: value.actionRevision, expectedTurnSeat: value.expectedTurnSeat as number,
    expectedTurnEpoch: value.expectedTurnEpoch as number, expectedPhase: value.expectedPhase,
    expectedPendingJson: value.expectedPendingJson as string | null, cardId: value.cardId, targetId: value.targetId as string | null,
    attackProviderId: value.attackProviderId as string | null, observedAtMs: value.observedAtMs as number,
    phase: value.phase, pendingJson: value.pendingJson as string | null, discardJson: value.discardJson,
    logJson: value.logJson, skillStateJson: value.skillStateJson as string | null,
    causalEnvelopeJson: value.causalEnvelopeJson as string | null, handJson: value.handJson,
    equipmentJson: value.equipmentJson, hp: value.hp as number | null, runtimeFence };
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
    || !isCanonicalRoomLogJson(value.logJson)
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
    || !isCanonicalRoomLogJson(value.logJson)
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

function parseCanonicalPaidHandLossRestore(value: Record<string, unknown>): Extract<CanonicalOperationInput, { kind: "w06_paid_hand_loss_restore" }> | null {
  if (!exactRecord(value, ["kind", "choice", "actorId", "tokenHash", "actionRevision", "expectedPendingJson",
    "expectedSchedulingRevision", "expectedLogJson", "handJson", "deckJson", "discardJson", "logJson"])
    || value.kind !== "w06_paid_hand_loss_restore" || (value.choice !== "apply" && value.choice !== "decline")
    || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || typeof value.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(value.tokenHash)
    || typeof value.actionRevision !== "string" || !value.actionRevision || value.actionRevision.length > 512
    || typeof value.expectedPendingJson !== "string" || !value.expectedPendingJson || value.expectedPendingJson.length > 100_000
    || typeof value.expectedSchedulingRevision !== "number" || !isSafeCounter(value.expectedSchedulingRevision)
    || !isNullableCanonicalRoomLogJson(value.expectedLogJson)
    || (value.handJson !== null && typeof value.handJson !== "string")
    || (value.deckJson !== null && typeof value.deckJson !== "string")
    || (value.discardJson !== null && typeof value.discardJson !== "string") || !isCanonicalRoomLogJson(value.logJson)) return null;
  return { kind: value.kind, choice: value.choice, actorId: value.actorId, tokenHash: value.tokenHash,
    actionRevision: value.actionRevision, expectedPendingJson: value.expectedPendingJson,
    expectedSchedulingRevision: value.expectedSchedulingRevision, expectedLogJson: value.expectedLogJson,
    handJson: value.handJson, deckJson: value.deckJson, discardJson: value.discardJson, logJson: value.logJson };
}

/** Accepts only the existing fixed canonical operation inputs; callers never supply SQL or tuple fields. */
function parseCanonicalJijiangDamage(value: Record<string, unknown>): Extract<CanonicalOperationInput, { kind: "w11_jijiang_damage" }> | null {
  if (!exactRecord(value, ["kind", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat",
    "expectedTurnEpoch", "expectedPendingJson", "observedAtMs", "phase", "hp", "logJson"])
    || value.kind !== "w11_jijiang_damage" || typeof value.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.actorId)
    || !validCredentialHash(value.tokenHash) || typeof value.actionRevision !== "string"
    || value.actionRevision.length < 1 || value.actionRevision.length > 1024
    || !Number.isSafeInteger(value.expectedTurnSeat) || (value.expectedTurnSeat as number) < 0 || (value.expectedTurnSeat as number) >= 6
    || !Number.isSafeInteger(value.expectedTurnEpoch) || (value.expectedTurnEpoch as number) < 1
    || typeof value.expectedPendingJson !== "string" || !value.expectedPendingJson.length || value.expectedPendingJson.length > 100_000
    || !Number.isSafeInteger(value.observedAtMs) || (value.observedAtMs as number) < 0
    || !["play", "play-struck"].includes(String(value.phase))
    || !Number.isSafeInteger(value.hp) || (value.hp as number) < 1 || (value.hp as number) > 20
    || !isCanonicalRoomLogJson(value.logJson)) return null;
  return { kind: "w11_jijiang_damage", actorId: value.actorId, tokenHash: value.tokenHash as string,
    actionRevision: value.actionRevision, expectedTurnSeat: value.expectedTurnSeat as number,
    expectedTurnEpoch: value.expectedTurnEpoch as number, expectedPendingJson: value.expectedPendingJson,
    observedAtMs: value.observedAtMs as number, phase: value.phase as "play" | "play-struck",
    hp: value.hp as number, logJson: value.logJson };
}

export function parseCanonicalOperationInput(value: unknown): CanonicalOperationInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const operation = value as Record<string, unknown>;
  if (operation.kind === "w14_idle_expiry") {
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "now", "eventId", "logJson"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(operation.actorId)
      || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || typeof operation.eventId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(operation.eventId)
      || !safeCounter(operation.now) || !isCanonicalRoomLogJson(operation.logJson)) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w14_idle_expiry" }>;
  }
  if (operation.kind === "w10_judgement_step") {
    const textOrNull = (value: unknown) => value === null || typeof value === "string" && value.length <= 100_000;
    if (!exactRecord(operation, ["kind", "step", "actorId", "tokenHash", "seed", "now", "cardId", "expectedPendingJson",
      "expectedS", "expectedP", "phase", "pendingJson", "deckJson", "discardJson", "logJson", "causalEnvelopeJson", "playerChanges"])
      || !["open", "replace", "keep", "eight_trigrams", "extra_open", "extra_decline", "extra_replace", "extra_keep", "extra_obtain", "extra_skip"].includes(String(operation.step))
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || typeof operation.seed !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.seed)
      || !safeCounter(operation.now) || !safeCounter(operation.expectedS) || !safeCounter(operation.expectedP)
      || (operation.cardId !== null && (typeof operation.cardId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.cardId)))
      || typeof operation.phase !== "string" || !isCanonicalRoomLogJson(operation.logJson)
      || ![operation.expectedPendingJson, operation.pendingJson, operation.deckJson, operation.discardJson, operation.causalEnvelopeJson].every(textOrNull)
      || !Array.isArray(operation.playerChanges) || operation.playerChanges.length > 2
      || operation.playerChanges.some((change: unknown) => {
        if (!change || typeof change !== "object" || Array.isArray(change)) return true;
        const row = change as Record<string, unknown>;
        if (typeof row.playerId !== "string" || !/^[0-9a-f-]{36}$/i.test(row.playerId)
          || Object.keys(row).length !== 2) return true;
        if ("hp" in row) return operation.step === "open" || !Number.isSafeInteger(row.hp) || (row.hp as number) < 1;
        if (!(typeof row.handJson === "string" || typeof row.judgementJson === "string")) return true;
        try {
          const cards: unknown = JSON.parse((row.handJson ?? row.judgementJson) as string);
          return !Array.isArray(cards) || cards.length > 108 || cards.some(card => !parsePhysicalCard(card));
        } catch { return true; }
      })) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w10_judgement_step" }>;
  }
  if (operation.kind === "w10_judgement_record") {
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "expectedPendingJson", "checkpointJson"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || typeof operation.expectedPendingJson !== "string" || typeof operation.checkpointJson !== "string") return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w10_judgement_record" }>;
  }
  if (operation.kind === "w10_judgement_destination" || operation.kind === "w10_judgement_resume") {
    const common = ["kind", "actorId", "expectedPendingJson", "expectedS", "expectedP", "turnEpoch", "turnSeat"];
    const fields = operation.kind === "w10_judgement_destination"
      ? ["checkpointJson", "discardJson", "logJson", "handJson"]
      : ["step", "phase", "pendingJson", "deckJson", "discardJson", "logJson", "causalEnvelopeJson", "playerChanges",
        ...(operation.step === "purpose" ? ["purposeNow"] : [])];
    const nullableText = (item: unknown) => item === null || typeof item === "string";
    if (!exactRecord(operation, [...common, ...fields])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.expectedPendingJson !== "string" || !safeCounter(operation.expectedS)
      || !safeCounter(operation.expectedP) || !safeCounter(operation.turnEpoch) || !safeCounter(operation.turnSeat)
      || !isCanonicalRoomLogJson(operation.logJson) || !nullableText(operation.discardJson)) return null;
    if (operation.kind === "w10_judgement_destination") {
      if (typeof operation.checkpointJson !== "string" || !nullableText(operation.handJson)) return null;
      return operation as unknown as Extract<CanonicalOperationInput, { kind: "w10_judgement_destination" }>;
    }
    if (!["delayed", "resume_draw", "cavalry_final", "purpose", "ganglie_final"].includes(String(operation.step)) || typeof operation.phase !== "string"
      || operation.step === "purpose" && !safeCounter(operation.purposeNow)
      || !nullableText(operation.pendingJson) || !nullableText(operation.deckJson) || !nullableText(operation.causalEnvelopeJson)
      || !Array.isArray(operation.playerChanges) || operation.playerChanges.length > 1
      || operation.playerChanges.some((change: unknown) => {
        if (!change || typeof change !== "object" || Array.isArray(change)) return true;
        const row = change as Record<string, unknown>;
        const keys = Object.keys(row);
        return typeof row.playerId !== "string" || !/^[0-9a-f-]{36}$/i.test(row.playerId)
          || keys.length !== 2 || !keys.every(key => ["playerId", "handJson", "judgementJson"].includes(key))
          || !(typeof row.handJson === "string" || typeof row.judgementJson === "string");
      })) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w10_judgement_resume" }>;
  }
  if (operation.kind === "w04_transition") return parseCanonicalW04Transition(operation);
  if (operation.kind === "w11_kirin") {
    const nullableText = (item: unknown) => item === null || typeof item === "string";
    if (!exactRecord(operation, ["kind", "stage", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat",
      "expectedTurnEpoch", "expectedPendingJson", "observedAtMs", "mountId", "targetId", "ids", "phase",
      "pendingJson", "discardJson", "equipmentJson", "hp", "logJson", "causalEnvelopeJson"])
      || !["open", "apply", "decline", "resume"].includes(String(operation.stage))
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.targetId)
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 1024
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || typeof operation.expectedPendingJson !== "string" || !operation.expectedPendingJson.length || operation.expectedPendingJson.length > 100_000
      || operation.mountId !== null && (typeof operation.mountId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.mountId))
      || !["response", "resolving", "play", "play-struck"].includes(String(operation.phase))
      || !nullableText(operation.pendingJson) || !nullableText(operation.equipmentJson) || !nullableText(operation.causalEnvelopeJson)
      || typeof operation.discardJson !== "string" || !isCanonicalRoomLogJson(operation.logJson)
      || operation.discardJson.length > 100_000
      || operation.hp !== null && (!Number.isSafeInteger(operation.hp) || (operation.hp as number) < 1 || (operation.hp as number) > 20)
      || !operation.ids || typeof operation.ids !== "object" || Array.isArray(operation.ids)
      || !exactRecord(operation.ids as Record<string, unknown>, ["event", "notice", "finish", "checkpoint"])
      || Object.values(operation.ids as Record<string, unknown>).some(id => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
      || new Set(Object.values(operation.ids as Record<string, unknown>)).size !== 4) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w11_kirin" }>;
  }
  if (operation.kind === "w11_frost") {
    const nullableText = (item: unknown) => item === null || typeof item === "string";
    if (!exactRecord(operation, ["kind", "stage", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat",
      "expectedTurnEpoch", "expectedPendingJson", "observedAtMs", "cardKeys", "targetId", "ids", "phase",
      "pendingJson", "discardJson", "handJson", "equipmentJson", "hp", "logJson", "causalEnvelopeJson"])
      || !["open", "apply", "decline", "resume"].includes(String(operation.stage))
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.targetId)
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 1024
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || typeof operation.expectedPendingJson !== "string" || !operation.expectedPendingJson.length || operation.expectedPendingJson.length > 100_000
      || operation.cardKeys !== null && (!Array.isArray(operation.cardKeys) || operation.cardKeys.length !== 2
        || operation.cardKeys.some(key => typeof key !== "string" || !(/^hand:(0|[1-9]\d*)$/.test(key) || /^[0-9a-f-]{36}$/i.test(key)))
        || new Set(operation.cardKeys).size !== 2)
      || !["response", "resolving", "play", "play-struck"].includes(String(operation.phase))
      || !nullableText(operation.pendingJson) || !nullableText(operation.handJson) || !nullableText(operation.equipmentJson) || !nullableText(operation.causalEnvelopeJson)
      || typeof operation.discardJson !== "string" || !isCanonicalRoomLogJson(operation.logJson)
      || operation.discardJson.length > 100_000
      || operation.hp !== null && (!Number.isSafeInteger(operation.hp) || (operation.hp as number) < 1 || (operation.hp as number) > 20)
      || !operation.ids || typeof operation.ids !== "object" || Array.isArray(operation.ids)
      || !exactRecord(operation.ids as Record<string, unknown>, ["event", "notice", "finish", "checkpoint"])
      || Object.values(operation.ids as Record<string, unknown>).some(id => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
      || new Set(Object.values(operation.ids as Record<string, unknown>)).size !== 4) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w11_frost" }>;
  }
  if (operation.kind === "w05_borrowed_sword") {
    if (!exactRecord(operation, ["kind","actorId","tokenHash","actionRevision","expectedTurnSeat","expectedTurnEpoch",
      "expectedPendingJson","observedAtMs","seed","step","targetId","cardId","providerId","cardIds","phase","pendingJson","discardJson",
      "logJson","causalEnvelopeJson","sourceHandJson","holderHandJson","holderEquipmentJson"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 1024
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || typeof operation.seed !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(operation.seed)
      || !["choose","attack","decline"].includes(String(operation.step))
      || (operation.step === "choose" ? typeof operation.targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.targetId) : operation.targetId !== null)
      || (operation.step === "attack" ? typeof operation.cardId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.cardId) : operation.cardId !== null)
      || !Array.isArray(operation.cardIds) || operation.cardIds.length > 2
      || operation.cardIds.some(id => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
      || new Set(operation.cardIds).size !== operation.cardIds.length
      || (operation.step === "attack" ? typeof operation.providerId !== "string"
        || !["card","guan_yu_red_card_attack","zhao_yun_dodge_as_attack","serpent_spear_attack"].includes(operation.providerId)
        || !operation.cardIds.length || operation.cardId !== operation.cardIds[0] : operation.providerId !== null || operation.cardIds.length !== 0)
      || typeof operation.phase !== "string" || !["response","play","play-struck"].includes(operation.phase)
      || operation.pendingJson !== null && typeof operation.pendingJson !== "string"
      || operation.causalEnvelopeJson !== null && typeof operation.causalEnvelopeJson !== "string"
      || !isCanonicalRoomLogJson(operation.logJson) || !operation.logJson.length
      || ["expectedPendingJson","discardJson","sourceHandJson","holderHandJson","holderEquipmentJson"]
        .some(key => typeof operation[key] !== "string" || !(operation[key] as string).length || (operation[key] as string).length > 100_000)
      || typeof operation.pendingJson === "string" && operation.pendingJson.length > 100_000
      || typeof operation.causalEnvelopeJson === "string" && operation.causalEnvelopeJson.length > 100_000) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w05_borrowed_sword" }>;
  }
  if (operation.kind === "w05_deflection_choice") {
    if (!exactRecord(operation, ["kind","actorId","tokenHash","actionRevision","expectedTurnSeat","expectedTurnEpoch",
      "expectedPendingJson","observedAtMs","sourceId","choice","cardId","replacementId","phase","pendingJson",
      "discardJson","targetHandJson","costZone","targetEquipmentJson","logJson","causalEnvelopeJson","ids"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.sourceId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.sourceId) || operation.sourceId === operation.actorId
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 1024
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || !["redirect","decline"].includes(String(operation.choice))
      || (operation.choice === "redirect" ? !["hand","equipment"].includes(String(operation.costZone)) : operation.costZone !== null)
      || (operation.choice === "redirect" ? typeof operation.cardId !== "string" || !operation.cardId.length || operation.cardId.length > 128
        || typeof operation.replacementId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.replacementId)
        || operation.replacementId === operation.actorId || operation.replacementId === operation.sourceId
        : operation.cardId !== null || operation.replacementId !== null)
      || operation.phase !== "response"
      || !isCanonicalRoomLogJson(operation.logJson) || !operation.logJson.length
      || ["expectedPendingJson","pendingJson","discardJson","targetHandJson","targetEquipmentJson","causalEnvelopeJson"]
        .some(key => typeof operation[key] !== "string" || !(operation[key] as string).length || (operation[key] as string).length > 200_000)
      || !operation.ids || typeof operation.ids !== "object" || Array.isArray(operation.ids)
      || !exactRecord(operation.ids as Record<string, unknown>, ["event","notice","checkpoint"])
      || Object.values(operation.ids as Record<string, unknown>).some(id => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
      || new Set(Object.values(operation.ids as Record<string, unknown>)).size !== 3) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w05_deflection_choice" }>;
  }
  if (operation.kind === "w05_yin_yang_choice") {
    if (!exactRecord(operation, ["kind","actorId","tokenHash","actionRevision","expectedTurnSeat","expectedTurnEpoch",
      "expectedPendingJson","observedAtMs","sourceId","choice","cardId","phase","pendingJson","deckJson","discardJson",
      "sourceHandJson","targetHandJson","logJson","causalEnvelopeJson","ids"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.sourceId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.sourceId) || operation.sourceId === operation.actorId
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 1024
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || !["discard","draw"].includes(String(operation.choice))
      || (operation.choice === "discard" ? typeof operation.cardId !== "string" || !operation.cardId.length || operation.cardId.length > 128 : operation.cardId !== null)
      || !["response","play","play-struck"].includes(String(operation.phase))
      || (operation.phase === "response" ? typeof operation.pendingJson !== "string" || typeof operation.causalEnvelopeJson !== "string"
        : operation.pendingJson !== null || operation.causalEnvelopeJson !== null)
      || !isCanonicalRoomLogJson(operation.logJson) || !operation.logJson.length
      || ["expectedPendingJson","deckJson","discardJson","sourceHandJson","targetHandJson"]
        .some(key => typeof operation[key] !== "string" || !(operation[key] as string).length || (operation[key] as string).length > 200_000)
      || !operation.ids || typeof operation.ids !== "object" || Array.isArray(operation.ids)
      || !exactRecord(operation.ids as Record<string, unknown>, ["event","notice","finish"])
      || Object.values(operation.ids as Record<string, unknown>).some(id => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
      || new Set(Object.values(operation.ids as Record<string, unknown>)).size !== 3) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w05_yin_yang_choice" }>;
  }
  if (operation.kind === "w11_green_dragon") {
    const nullableText = (item: unknown) => item === null || typeof item === "string";
    const uuid = (item: unknown) => typeof item === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(item);
    if (!exactRecord(operation, ["kind", "stage", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat",
      "expectedTurnEpoch", "expectedPendingJson", "observedAtMs", "dodgeCardId", "attackCardId", "targetId", "ids", "phase",
      "pendingJson", "discardJson", "handJson", "hp", "logJson", "causalEnvelopeJson"])
      || !["open", "apply", "decline", "hit"].includes(String(operation.stage))
      || !uuid(operation.actorId) || !uuid(operation.targetId) || !validCredentialHash(operation.tokenHash)
      || typeof operation.actionRevision !== "string" || !operation.actionRevision.length || operation.actionRevision.length > 1024
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || typeof operation.expectedPendingJson !== "string" || !operation.expectedPendingJson.length || operation.expectedPendingJson.length > 100_000
      || (operation.stage === "open" ? !uuid(operation.dodgeCardId) : operation.dodgeCardId !== null)
      || (operation.stage === "apply" ? !uuid(operation.attackCardId) : operation.attackCardId !== null)
      || !["response", "play", "play-struck"].includes(String(operation.phase))
      || !nullableText(operation.pendingJson) || !nullableText(operation.handJson) || !nullableText(operation.causalEnvelopeJson)
      || typeof operation.discardJson !== "string" || operation.discardJson.length > 100_000
      || !isCanonicalRoomLogJson(operation.logJson)
      || operation.hp !== null && (!Number.isSafeInteger(operation.hp) || (operation.hp as number) < 1 || (operation.hp as number) > 20)
      || !operation.ids || typeof operation.ids !== "object" || Array.isArray(operation.ids)
      || !exactRecord(operation.ids as Record<string, unknown>, ["event", "notice", "finish", "checkpoint", "frame", "interaction"])
      || Object.values(operation.ids as Record<string, unknown>).some(id => !uuid(id))
      || new Set(Object.values(operation.ids as Record<string, unknown>)).size !== 6) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w11_green_dragon" }>;
  }
  if (operation.kind === "w11_axe") {
    const nullableText = (item: unknown) => item === null || typeof item === "string";
    if (!exactRecord(operation, ["kind", "stage", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat",
      "expectedTurnEpoch", "expectedPendingJson", "observedAtMs", "dodgeCardId", "cardIds", "targetId", "ids", "phase",
      "pendingJson", "discardJson", "handJson", "equipmentJson", "hp", "logJson", "causalEnvelopeJson"])
      || !["open", "apply", "decline", "resume"].includes(String(operation.stage))
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.targetId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.targetId)
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 1024
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || typeof operation.expectedPendingJson !== "string" || !operation.expectedPendingJson.length || operation.expectedPendingJson.length > 100_000
      || (operation.stage === "open" ? typeof operation.dodgeCardId !== "string" || !operation.dodgeCardId.length || operation.dodgeCardId.length > 128 : operation.dodgeCardId !== null)
      || (operation.stage === "apply" ? !Array.isArray(operation.cardIds) || operation.cardIds.length !== 2
        || operation.cardIds.some(id => typeof id !== "string" || !id.length || id.length > 128) || new Set(operation.cardIds).size !== 2 : operation.cardIds !== null)
      || !["response", "resolving", "play", "play-struck"].includes(String(operation.phase))
      || !nullableText(operation.pendingJson) || !nullableText(operation.handJson) || !nullableText(operation.equipmentJson) || !nullableText(operation.causalEnvelopeJson)
      || typeof operation.discardJson !== "string" || !isCanonicalRoomLogJson(operation.logJson)
      || operation.discardJson.length > 100_000
      || operation.hp !== null && (!Number.isSafeInteger(operation.hp) || (operation.hp as number) < 1 || (operation.hp as number) > 20)
      || !operation.ids || typeof operation.ids !== "object" || Array.isArray(operation.ids)
      || !exactRecord(operation.ids as Record<string, unknown>, ["event", "notice", "finish", "checkpoint"])
      || Object.values(operation.ids as Record<string, unknown>).some(id => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
      || new Set(Object.values(operation.ids as Record<string, unknown>)).size !== 4) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w11_axe" }>;
  }
  if (operation.kind === "w13_turn_reaction") {
    const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
    const json = (v: unknown) => v === null || typeof v === "string" && v.length <= 100_000;
    if (!exactRecord(operation, ["kind","stage","actorId","tokenHash","actionRevision","seed","now","effectId","cardId",
      "expectedTurnSeat","expectedTurnEpoch","expectedPhase","expectedPendingJson","turnSeat","turnEpoch","skillStateJson",
      "turnStartPublicSequence","status","phase","pendingJson","deckJson","discardJson","logJson","causalEnvelopeJson","playerChanges"])
      || !uuid(operation.seed) || !uuid(operation.actorId) || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || typeof operation.actionRevision !== "string" || !operation.actionRevision || operation.actionRevision.length > 1024
      || !Number.isSafeInteger(operation.now) || (operation.now as number) < 0
      || !Number.isSafeInteger(operation.expectedTurnSeat) || !Number.isSafeInteger(operation.expectedTurnEpoch)
      || !Number.isSafeInteger(operation.turnSeat) || !Number.isSafeInteger(operation.turnEpoch)
      || operation.turnStartPublicSequence !== null && !Number.isSafeInteger(operation.turnStartPublicSequence)
      || !["play","play-struck","response","resolving"].includes(String(operation.expectedPhase))
      || !json(operation.expectedPendingJson)
      || !["playing","finished"].includes(String(operation.status))
      || !["play","play-struck","dying","response","resolving","discard","finished","draw","draw-skip-play","draw-skip-draw","draw-skip-play-skip-draw"].includes(String(operation.phase))
      || !["open","advance","apply","decline","arm_composure"].includes(String(operation.stage))
      || (operation.stage === "apply" ? typeof operation.effectId !== "string"
        || !["yue_jin_dauntless","diao_chan_beauty_outshining_moon","lu_meng_keji","lady_gan_divine_wisdom","zhuge_liang_stargazing","zhen_ji_luoshen"].includes(operation.effectId)
        || operation.cardId !== null && !uuid(operation.cardId)
        : operation.effectId !== null || operation.cardId !== null)
      || ![operation.skillStateJson,operation.pendingJson,operation.deckJson,operation.discardJson,operation.causalEnvelopeJson].every(json)
      || !isCanonicalRoomLogJson(operation.logJson) || !Array.isArray(operation.playerChanges) || operation.playerChanges.length > 7) return null;
    const changes = operation.playerChanges as Record<string, unknown>[];
    if (changes.some(c => !c || typeof c !== "object" || !exactRecord(c, ["playerId","hp","alive","handJson","judgementJson","equipmentJson"])
      || !uuid(c.playerId) || c.hp !== null && (!Number.isSafeInteger(c.hp) || (c.hp as number) < -20 || (c.hp as number) > 20)
      || c.alive !== 0 && c.alive !== 1 || ![c.handJson,c.judgementJson,c.equipmentJson].every(json))
      || new Set(changes.map(c => c.playerId)).size !== changes.length) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w13_turn_reaction" }>;
  }
  if (operation.kind === "w06_recovery") {
    const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
    const json = (v: unknown) => v === null || typeof v === "string" && v.length <= 100_000;
    if (!exactRecord(operation, ["kind","stage","actorId","tokenHash","actionRevision","seed","now","effectId","targetId",
      "expectedTurnSeat","expectedTurnEpoch","expectedPhase","expectedPendingJson","turnSeat","turnEpoch","skillStateJson",
      "turnStartPublicSequence","status","phase","pendingJson","deckJson","discardJson","logJson","causalEnvelopeJson","playerChanges"])
      || !uuid(operation.seed) || !uuid(operation.actorId) || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || typeof operation.actionRevision !== "string" || !operation.actionRevision || operation.actionRevision.length > 1024
      || !Number.isSafeInteger(operation.now) || (operation.now as number) < 0
      || !Number.isSafeInteger(operation.expectedTurnSeat) || !Number.isSafeInteger(operation.expectedTurnEpoch)
      || !Number.isSafeInteger(operation.turnSeat) || !Number.isSafeInteger(operation.turnEpoch)
      || operation.turnStartPublicSequence !== null && !Number.isSafeInteger(operation.turnStartPublicSequence)
      || !["response","dying","resolving"].includes(String(operation.expectedPhase))
      || typeof operation.expectedPendingJson !== "string" || !json(operation.expectedPendingJson)
      || !["playing","finished"].includes(String(operation.status))
      || !["play","play-struck","dying","response","resolving","discard","finished","draw","draw-skip-play","draw-skip-draw","draw-skip-play-skip-draw"].includes(String(operation.phase))
      || !["advance","apply","decline"].includes(String(operation.stage))
      || (operation.stage === "apply" ? operation.effectId !== "lady_gan_prudence" || !uuid(operation.targetId)
        : operation.effectId !== null || operation.targetId !== null)
      || ![operation.skillStateJson,operation.pendingJson,operation.deckJson,operation.discardJson,operation.causalEnvelopeJson].every(json)
      || !isCanonicalRoomLogJson(operation.logJson) || !Array.isArray(operation.playerChanges) || operation.playerChanges.length > 7) return null;
    const changes = operation.playerChanges as Record<string, unknown>[];
    if (changes.some(c => !c || typeof c !== "object" || !exactRecord(c, ["playerId","hp","alive","handJson","judgementJson","equipmentJson"])
      || !uuid(c.playerId) || c.hp !== null && (!Number.isSafeInteger(c.hp) || (c.hp as number) < -20 || (c.hp as number) > 20)
      || c.alive !== 0 && c.alive !== 1 || ![c.handJson,c.judgementJson,c.equipmentJson].every(json))
      || new Set(changes.map(c => c.playerId)).size !== changes.length) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w06_recovery" }>;
  }
  if (operation.kind === "w11_ordinary_damage" || operation.kind === "w12_dying" || operation.kind === "w12_continue") {
    const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
    const json = (v: unknown) => v === null || typeof v === "string" && v.length <= 100_000;
    if (!exactRecord(operation, ["kind","stage","actorId","tokenHash","actionRevision","seed","now","providerId","cardId",
      "expectedTurnSeat","expectedTurnEpoch","expectedPhase","expectedPendingJson","turnSeat","turnEpoch","skillStateJson",
      "turnStartPublicSequence","status","phase","pendingJson","deckJson","discardJson","logJson","causalEnvelopeJson","playerChanges"])
      || !uuid(operation.seed) || !uuid(operation.actorId) || typeof operation.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(operation.tokenHash)
      || typeof operation.actionRevision !== "string" || !operation.actionRevision || operation.actionRevision.length > 1024
      || !Number.isSafeInteger(operation.now) || (operation.now as number) < 0
      || !Number.isSafeInteger(operation.expectedTurnSeat) || !Number.isSafeInteger(operation.expectedTurnEpoch)
      || !Number.isSafeInteger(operation.turnSeat) || !Number.isSafeInteger(operation.turnEpoch)
      || operation.turnStartPublicSequence !== null && !Number.isSafeInteger(operation.turnStartPublicSequence)
      || !["response","dying","resolving"].includes(String(operation.expectedPhase))
      || typeof operation.expectedPendingJson !== "string" || !json(operation.expectedPendingJson)
      || !["playing","finished"].includes(String(operation.status))
      || !["play","play-struck","dying","response","resolving","discard","finished","draw","draw-skip-play","draw-skip-draw","draw-skip-play-skip-draw"].includes(String(operation.phase))
      || !["damage","peach","decline","continue"].includes(String(operation.stage))
      || (operation.kind === "w11_ordinary_damage") !== (operation.stage === "damage")
      || (operation.kind === "w12_continue") !== (operation.stage === "continue")
      || operation.providerId !== null && typeof operation.providerId !== "string" || operation.cardId !== null && !uuid(operation.cardId)
      || ![operation.skillStateJson,operation.pendingJson,operation.deckJson,operation.discardJson,operation.causalEnvelopeJson].every(json)
      || !isCanonicalRoomLogJson(operation.logJson) || !Array.isArray(operation.playerChanges) || operation.playerChanges.length > 7) return null;
    const changes = operation.playerChanges as Record<string, unknown>[];
    if (changes.some(c => !c || typeof c !== "object" || !exactRecord(c, ["playerId","hp","alive","handJson","judgementJson","equipmentJson"])
      || !uuid(c.playerId) || c.hp !== null && (!Number.isSafeInteger(c.hp) || (c.hp as number) < -20 || (c.hp as number) > 20)
      || c.alive !== 0 && c.alive !== 1 || ![c.handJson,c.judgementJson,c.equipmentJson].every(json))
      || new Set(changes.map(c => c.playerId)).size !== changes.length) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w11_ordinary_damage" | "w12_dying" | "w12_continue" }>;
  }
  if (operation.kind === "w11_jijiang_damage" || operation.kind === "w11_yin_yang_damage") {
    const parsed = parseCanonicalJijiangDamage({ ...operation, kind: "w11_jijiang_damage" });
    return parsed ? { ...parsed, kind: operation.kind } : null;
  }
  if (operation.kind === "w05_play") return parseCanonicalW05Play(operation);
  if (operation.kind === "w05_influencing_attack") return parseCanonicalW05InfluencingAttack(operation);
  if (operation.kind === "w05_prodigal_healer") {
    const fields = ["kind", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat", "expectedTurnEpoch",
      "expectedPhase", "expectedPendingJson", "observedAtMs", "targetId", "cardId", "phase", "pendingJson",
      "logJson", "skillStateJson", "causalEnvelopeJson", "seed", "hp", "handJson", "discardJson"];
    const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
    const text = (v: unknown, max = 100_000) => typeof v === "string" && v.length > 0 && v.length <= max;
    if (!exactRecord(operation, fields) || !uuid(operation.actorId) || !uuid(operation.targetId) || !uuid(operation.cardId)
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 512
      || !Number.isSafeInteger(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) < 0
      || (operation.expectedTurnSeat as number) >= 6 || !Number.isSafeInteger(operation.expectedTurnEpoch)
      || (operation.expectedTurnEpoch as number) < 0 || !["play", "play-struck"].includes(String(operation.expectedPhase))
      || operation.expectedPendingJson !== null || !Number.isSafeInteger(operation.observedAtMs) || (operation.observedAtMs as number) < 0
      || operation.phase !== "resolving" || !text(operation.pendingJson) || !isCanonicalRoomLogJson(operation.logJson)
      || !operation.logJson.length || !text(operation.skillStateJson) || !text(operation.causalEnvelopeJson)
      || typeof operation.seed !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(operation.seed)
      || !Number.isSafeInteger(operation.hp) || (operation.hp as number) < 1 || (operation.hp as number) > 20
      || !text(operation.handJson, 20_000) || !text(operation.discardJson)) return null;
    try {
      const hand: unknown = JSON.parse(operation.handJson as string), discard: unknown = JSON.parse(operation.discardJson as string);
      if (!Array.isArray(hand) || !Array.isArray(discard) || hand.length + discard.length > 108) return null;
      const cards = [...hand, ...discard].map(card => parseCanonicalW05RootCard(card, true));
      if (cards.some(card => !card) || new Set(cards.map(card => card!.id)).size !== cards.length
        || hand.some(card => card.id === operation.cardId) || discard.filter(card => card.id === operation.cardId).length !== 1) return null;
    } catch { return null; }
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w05_prodigal_healer" }>;
  }
  if (operation.kind === "w05_self_sacrifice") {
    const fields = ["kind", "actorId", "tokenHash", "actionRevision", "expectedTurnSeat", "expectedTurnEpoch",
      "expectedPhase", "expectedPendingJson", "observedAtMs", "targetId", "phase", "pendingJson", "logJson",
      "skillStateJson", "causalEnvelopeJson", "seed", "hp"];
    const text = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 100_000;
    if (!exactRecord(operation, fields) || typeof operation.actorId !== "string"
      || !/^[0-9a-f-]{36}$/i.test(operation.actorId) || operation.targetId !== operation.actorId
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 512
      || !Number.isSafeInteger(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) < 0
      || (operation.expectedTurnSeat as number) >= 6 || !Number.isSafeInteger(operation.expectedTurnEpoch)
      || (operation.expectedTurnEpoch as number) < 0 || typeof operation.expectedPhase !== "string"
      || !["play", "play-struck"].includes(operation.expectedPhase) || operation.expectedPendingJson !== null
      || !Number.isSafeInteger(operation.observedAtMs) || (operation.observedAtMs as number) < 0
      || !["resolving", "dying"].includes(String(operation.phase)) || !text(operation.pendingJson)
      || !isCanonicalRoomLogJson(operation.logJson) || !operation.logJson.length
      || operation.skillStateJson !== null && !text(operation.skillStateJson)
      || !text(operation.causalEnvelopeJson) || typeof operation.seed !== "string"
      || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(operation.seed)
      || !Number.isSafeInteger(operation.hp) || (operation.hp as number) < 0 || (operation.hp as number) > 19) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w05_self_sacrifice" }>;
  }
  if (operation.kind === "w05_lust") {
    const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
    const text = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 100_000;
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "actionRevision", "seed", "expectedTurnSeat",
      "expectedTurnEpoch", "expectedPhase", "expectedPendingJson", "observedAtMs", "targetId", "secondTargetId", "cardId",
      "phase", "pendingJson", "logJson", "skillStateJson", "causalEnvelopeJson", "handJson", "equipmentJson", "discardJson"])
      || ![operation.actorId, operation.targetId, operation.secondTargetId, operation.cardId, operation.seed].every(uuid)
      || new Set([operation.actorId, operation.targetId, operation.secondTargetId]).size !== 3
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 512
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || !["play", "play-struck"].includes(String(operation.expectedPhase)) || operation.phase !== "response"
      || operation.expectedPendingJson !== null || !text(operation.pendingJson) || !text(operation.causalEnvelopeJson)
      || !isCanonicalRoomLogJson(operation.logJson) || !text(operation.skillStateJson) || !text(operation.handJson)
      || !text(operation.equipmentJson) || !text(operation.discardJson)) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w05_lust" }>;
  }
  if (operation.kind === "w05_betrothment") {
    const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
    const text = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 100_000;
    const hp = (v: unknown) => safeCounter(v) && (v as number) >= 1 && (v as number) <= 19;
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "actionRevision", "seed", "expectedTurnSeat",
      "expectedTurnEpoch", "expectedPhase", "expectedPendingJson", "observedAtMs", "targetId", "phase", "pendingJson",
      "logJson", "skillStateJson", "causalEnvelopeJson", "cardIds", "sourceHandJson", "sourceHp", "targetHp", "discardJson"])
      || !uuid(operation.actorId) || !uuid(operation.targetId) || operation.actorId === operation.targetId || !uuid(operation.seed)
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 512
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || !["play", "play-struck"].includes(String(operation.expectedPhase)) || operation.phase !== "resolving"
      || operation.expectedPendingJson !== null || !text(operation.pendingJson) || !text(operation.causalEnvelopeJson)
      || !isCanonicalRoomLogJson(operation.logJson) || !text(operation.skillStateJson) || !text(operation.sourceHandJson)
      || !text(operation.discardJson) || !hp(operation.sourceHp) || !hp(operation.targetHp)
      || !Array.isArray(operation.cardIds) || operation.cardIds.length !== 2 || !operation.cardIds.every(uuid)
      || new Set(operation.cardIds).size !== 2) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w05_betrothment" }>;
  }
  if (operation.kind === "w05_zhiheng") {
    const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
    const text = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 100_000;
    if (!exactRecord(operation, ["kind", "actorId", "targetId", "tokenHash", "actionRevision", "seed", "expectedTurnSeat",
      "expectedTurnEpoch", "expectedPhase", "expectedPendingJson", "observedAtMs", "phase", "pendingJson", "logJson",
      "skillStateJson", "causalEnvelopeJson", "cardIds", "handJson", "equipmentJson", "deckJson", "discardJson"])
      || !uuid(operation.actorId) || operation.targetId !== operation.actorId || !uuid(operation.seed)
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 512
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || !["play", "play-struck"].includes(String(operation.expectedPhase)) || operation.phase !== operation.expectedPhase
      || operation.expectedPendingJson !== null || operation.pendingJson !== null || operation.causalEnvelopeJson !== null
      || !isCanonicalRoomLogJson(operation.logJson) || !text(operation.skillStateJson) || !text(operation.handJson)
      || !text(operation.equipmentJson) || !text(operation.deckJson) || !text(operation.discardJson)
      || !Array.isArray(operation.cardIds) || !operation.cardIds.length || operation.cardIds.length > 108
      || !operation.cardIds.every(uuid) || new Set(operation.cardIds).size !== operation.cardIds.length) return null;
    try {
      const zones: unknown[] = [operation.handJson, operation.equipmentJson, operation.deckJson, operation.discardJson]
        .map(value => JSON.parse(value as string));
      if (!Array.isArray(zones[0]) || !zones[1] || typeof zones[1] !== "object" || Array.isArray(zones[1])
        || !Array.isArray(zones[2]) || !Array.isArray(zones[3])) return null;
      const cards = [...zones[0], ...Object.values(zones[1]), ...zones[2], ...zones[3]]
        .filter(card => card !== null).map(card => parseCanonicalW05RootCard(card, true));
      if (cards.length > 108 || cards.some(card => !card) || new Set(cards.map(card => card!.id)).size !== cards.length) return null;
    } catch { return null; }
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w05_zhiheng" }>;
  }
  if (operation.kind === "w05_rende") {
    const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
    const text = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 100_000;
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "actionRevision", "seed", "expectedTurnSeat",
      "expectedTurnEpoch", "expectedPhase", "expectedPendingJson", "observedAtMs", "targetId", "phase", "pendingJson",
      "logJson", "skillStateJson", "causalEnvelopeJson", "cardIds", "sourceHandJson", "sourceHp", "targetHandJson"])
      || !uuid(operation.actorId) || !uuid(operation.targetId) || operation.actorId === operation.targetId || !uuid(operation.seed)
      || !validCredentialHash(operation.tokenHash) || typeof operation.actionRevision !== "string"
      || !operation.actionRevision.length || operation.actionRevision.length > 512
      || !safeCounter(operation.expectedTurnSeat) || (operation.expectedTurnSeat as number) >= 6
      || !safeCounter(operation.expectedTurnEpoch) || !safeCounter(operation.observedAtMs)
      || !["play", "play-struck"].includes(String(operation.expectedPhase)) || operation.phase !== operation.expectedPhase
      || operation.expectedPendingJson !== null || operation.pendingJson !== null || operation.causalEnvelopeJson !== null
      || !isCanonicalRoomLogJson(operation.logJson) || !text(operation.skillStateJson)
      || !text(operation.sourceHandJson) || !text(operation.targetHandJson)
      || !safeCounter(operation.sourceHp) || (operation.sourceHp as number) < 1 || (operation.sourceHp as number) > 19
      || !Array.isArray(operation.cardIds) || !operation.cardIds.length || operation.cardIds.length > 108
      || !operation.cardIds.every(uuid) || new Set(operation.cardIds).size !== operation.cardIds.length) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w05_rende" }>;
  }
  if (operation.kind === "w05_fanjian") {
    const { seed, ...fields } = operation;
    if (typeof seed !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(seed)) return null;
    const parsed = parseCanonicalW05InfluencingAttack({ ...fields, kind: "w05_influencing_attack" });
    return parsed ? { ...parsed, kind: "w05_fanjian", seed } : null;
  }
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
  if (operation.kind === "w09_target_card") {
    const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
    const text = (value: unknown) => typeof value === "string" && value.length <= 100_000;
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "targetId", "zone", "cardId", "seed", "observedAtMs",
      "expectedTurnSeat", "expectedTurnEpoch", "expectedPendingJson", "phase", "deckJson", "discardJson", "logJson",
      "skillStateJson", "causalEnvelopeJson", "sourceHandJson", "targetHandJson", "targetEquipmentJson", "targetJudgementJson", "pendingJson"])
      || !uuid(operation.actorId) || !uuid(operation.targetId) || operation.actorId === operation.targetId
      || !uuid(operation.cardId) || !uuid(operation.seed) || !validCredentialHash(operation.tokenHash)
      || !["equipment", "judgement"].includes(String(operation.zone))
      || !safeCounter(operation.observedAtMs) || !safeCounter(operation.expectedTurnSeat) || !safeCounter(operation.expectedTurnEpoch)
      || !(operation.pendingJson === null && ["play", "play-struck"].includes(String(operation.phase))
        || operation.phase === "response" && text(operation.pendingJson)) || operation.causalEnvelopeJson !== null
      || !isCanonicalRoomLogJson(operation.logJson)
      || ![operation.expectedPendingJson, operation.deckJson, operation.discardJson, operation.sourceHandJson,
        operation.targetHandJson, operation.targetEquipmentJson, operation.targetJudgementJson].every(text)
      || operation.skillStateJson !== null && !text(operation.skillStateJson)) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w09_target_card" }>;
  }
  if (operation.kind === "w09_target_hand") {
    const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
    const text = (value: unknown) => typeof value === "string" && value.length <= 100_000;
    if (!exactRecord(operation, ["kind", "actorId", "tokenHash", "targetId", "handIndex", "seed", "observedAtMs",
      "expectedTurnSeat", "expectedTurnEpoch", "expectedPendingJson", "phase", "deckJson", "discardJson", "logJson",
      "skillStateJson", "causalEnvelopeJson", "sourceHandJson", "targetHandJson"])
      || !uuid(operation.actorId) || !uuid(operation.targetId) || operation.actorId === operation.targetId
      || !uuid(operation.seed) || !validCredentialHash(operation.tokenHash) || !safeCounter(operation.handIndex)
      || !safeCounter(operation.observedAtMs) || !safeCounter(operation.expectedTurnSeat) || !safeCounter(operation.expectedTurnEpoch)
      || !["play", "play-struck"].includes(String(operation.phase)) || operation.causalEnvelopeJson !== null
      || !isCanonicalRoomLogJson(operation.logJson)
      || ![operation.expectedPendingJson, operation.deckJson, operation.discardJson,
        operation.sourceHandJson, operation.targetHandJson].every(text)
      || operation.skillStateJson !== null && !text(operation.skillStateJson)) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w09_target_hand" }>;
  }
  if (operation.kind === "w09_private_choice") {
    const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
    const text = (value: unknown) => typeof value === "string" && value.length <= 100_000;
    const ids = (value: unknown) => Array.isArray(value) && value.length <= 5 && value.every(uuid);
    const stargazing = operation.step === "stargazing_open" || operation.step === "stargazing_decline" || operation.step === "stargazing_order";
    const retaliation = operation.step === "retaliation_apply";
    const lust = operation.step === "lust_attack";
    const fanjianKey = operation.step === "fanjian_combined" || operation.step === "fanjian_card";
    const fanjianGuess = operation.step === "fanjian_combined" || operation.step === "fanjian_suit";
    if (!exactRecord(operation, ["kind", "step", "actorId", "tokenHash", "seed", "now", "assignments",
      ...(stargazing ? ["topIds", "bottomIds"] : []), ...(retaliation || fanjianKey || lust ? ["targetCardKey"] : []), ...(fanjianGuess ? ["guess"] : []), "expectedTurnSeat", "expectedTurnEpoch", "expectedPhase",
      "expectedPendingJson", "phase", "pendingJson", "deckJson", "discardJson", "logJson", "causalEnvelopeJson", "playerChanges"])
      || !["attack_damage", "legacy_open", "legacy_decline", "legacy_assign", "stargazing_open", "stargazing_decline", "stargazing_order",
        "triumphant_recover", "triumphant_draw", "triumphant_decline", "jianxiong_apply", "jianxiong_decline",
        "daredevil_apply", "daredevil_decline", "retaliation_apply", "retaliation_decline", "retaliation_hand_loss_apply", "retaliation_hand_loss_decline", "oath_hand_loss_apply", "oath_hand_loss_decline", "ganglie_discard", "divine_apply", "divine_decline", "fanjian_combined", "fanjian_suit", "fanjian_card", "lust_attack"].includes(String(operation.step))
      || !uuid(operation.actorId) || !uuid(operation.seed) || !validCredentialHash(operation.tokenHash)
      || !safeCounter(operation.now) || !safeCounter(operation.expectedTurnSeat) || !safeCounter(operation.expectedTurnEpoch)
      || operation.expectedPhase !== "response"
      || !["response", "play", "play-struck"].includes(String(operation.phase)) && !((stargazing || operation.step === "divine_apply" || operation.step === "divine_decline") && operation.phase === "draw")
      && !(operation.step === "divine_apply" && operation.phase === "resolving")
      && !((operation.step === "fanjian_combined" || operation.step === "fanjian_card") && operation.phase === "dying")
      || !text(operation.expectedPendingJson) || !text(operation.deckJson) || !text(operation.discardJson) || !isCanonicalRoomLogJson(operation.logJson) || !operation.logJson.length
      || ![operation.pendingJson, operation.causalEnvelopeJson].every(value => value === null || text(value))
      || stargazing && (!ids(operation.topIds) || !ids(operation.bottomIds))
      || lust && !uuid(operation.targetCardKey)
      || fanjianKey && !(typeof operation.targetCardKey === "string" && /^hand:(0|[1-9][0-9]*)$/.test(operation.targetCardKey))
      || fanjianGuess && !["♥", "♦", "♣", "♠"].includes(String(operation.guess))
      || retaliation && !(uuid(operation.targetCardKey) || typeof operation.targetCardKey === "string" && /^hand:(0|[1-9][0-9]*)$/.test(operation.targetCardKey))
      || !Array.isArray(operation.assignments) || operation.assignments.length > 2
      || operation.assignments.some(item => !exactRecord(item, ["cardId", "recipientId"]) || !uuid(item.cardId) || !uuid(item.recipientId))
      || !Array.isArray(operation.playerChanges) || operation.playerChanges.length > 2
      || operation.playerChanges.some(item => {
        const zones = ["equipmentJson", "judgementJson"].filter(key => Object.hasOwn(item, key));
        return !exactRecord(item, ["playerId", "handJson", "hp", ...zones]) || zones.length > 1
          || zones.length > 0 && !retaliation || zones.some(key => !text(item[key]))
          || !uuid(item.playerId) || !text(item.handJson) || item.hp !== null && !safeCounter(item.hp);
      })) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w09_private_choice" }>;
  }
  if (operation.kind === "w09_harvest_step") {
    const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
    const text = (value: unknown) => typeof value === "string" && value.length <= 100_000;
    if (!exactRecord(operation, ["kind", "step", "actorId", "tokenHash", "cardId", "seed", "observedAtMs",
      "expectedTurnSeat", "expectedTurnEpoch", "expectedPendingJson", "phase", "pendingJson", "deckJson",
      "discardJson", "logJson", "skillStateJson", "causalEnvelopeJson", "handJson"])
      || !["choose", "complete"].includes(String(operation.step)) || !uuid(operation.actorId) || !uuid(operation.seed)
      || !safeCounter(operation.observedAtMs) || !safeCounter(operation.expectedTurnSeat) || !safeCounter(operation.expectedTurnEpoch)
      || !text(operation.expectedPendingJson) || !text(operation.phase) || !text(operation.deckJson)
      || !text(operation.discardJson) || !isCanonicalRoomLogJson(operation.logJson) || !operation.logJson.length
      || ![operation.pendingJson, operation.skillStateJson, operation.causalEnvelopeJson, operation.handJson]
        .every(value => value === null || text(value))
      || (operation.step === "choose"
        ? !validCredentialHash(operation.tokenHash) || !uuid(operation.cardId) || !text(operation.handJson)
        : operation.tokenHash !== null || operation.cardId !== null || operation.handJson !== null)) return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "w09_harvest_step" }>;
  }
  if (operation.kind === "w09_window_settle") {
    if (!exactRecord(operation, ["kind", "windowId", "claimId", "now", "transitionKind", "phase", "pendingJson",
      "deckJson", "discardJson", "logJson", "skillStateJson", "causalEnvelopeJson", "playerChanges"])
      || typeof operation.windowId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.windowId)
      || typeof operation.claimId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.claimId)
      || !Number.isSafeInteger(operation.now) || (operation.now as number) < 0
      || !["shared_no_winner", "shared_attack_winner", "shared_dying_peach", "shared_dying_no_winner", "negation_no_winner", "negation_winner"].includes(String(operation.transitionKind))
      || typeof operation.phase !== "string" || !operation.phase || operation.phase.length > 64
      || operation.pendingJson !== null && (typeof operation.pendingJson !== "string" || operation.pendingJson.length > 100_000)
      || operation.deckJson !== null && (typeof operation.deckJson !== "string" || operation.deckJson.length > 100_000)
      || operation.discardJson !== null && (typeof operation.discardJson !== "string" || operation.discardJson.length > 100_000)
      || !isCanonicalRoomLogJson(operation.logJson)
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
    const changedColumns = new Map<string, Set<string>>();
    for (const raw of operation.playerChanges) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const change = raw as Record<string, unknown>;
      if (operation.transitionKind === "shared_dying_peach" || operation.transitionKind === "shared_dying_no_winner") {
        if (operation.transitionKind !== "shared_dying_peach"
          || !exactRecord(change, ["playerId", "hp", "alive", "handJson", "judgementJson", "equipmentJson"])
          || typeof change.playerId !== "string" || !/^[0-9a-f-]{36}$/i.test(change.playerId)
          || changedColumns.has(change.playerId) || !Number.isSafeInteger(change.hp) || (change.hp as number) < 1
          || change.alive !== 1 || !parseCardsJson(change.handJson) || !parseCardsJson(change.judgementJson)
          || typeof change.equipmentJson !== "string" || change.equipmentJson.length > 100_000) return null;
        try {
          const equipment: unknown = JSON.parse(change.equipmentJson);
          if (!equipment || typeof equipment !== "object" || Array.isArray(equipment)
            || Object.entries(equipment).some(([slot, card]) => !["weapon", "armor", "offensiveHorse", "defensiveHorse"].includes(slot)
              || card !== null && !parsePhysicalCard(card))) return null;
        } catch { return null; }
        changedColumns.set(change.playerId, new Set(["dying"]));
        playerChanges.push({ playerId: change.playerId, hp: change.hp as number, alive: 1,
          handJson: change.handJson as string | null, judgementJson: change.judgementJson as string | null,
          equipmentJson: change.equipmentJson });
        continue;
      }
      if ("hp" in change) {
        if (operation.transitionKind !== "negation_no_winner" || !exactRecord(change, ["playerId", "hp"])
          || typeof change.playerId !== "string" || !/^[0-9a-f-]{36}$/i.test(change.playerId)
          || !Number.isSafeInteger(change.hp) || (change.hp as number) < 1) return null;
        const columns = changedColumns.get(change.playerId) ?? new Set<string>();
        if (columns.size && (columns.size !== 1 || !columns.has("judgementJson"))) return null;
        columns.add("hp");
        changedColumns.set(change.playerId, columns);
        playerChanges.push({ playerId: change.playerId, hp: change.hp as number });
        continue;
      }
      if ("equipmentJson" in change) {
        if (operation.transitionKind !== "negation_no_winner" || !exactRecord(change, ["playerId", "equipmentJson"])
          || typeof change.playerId !== "string" || !/^[0-9a-f-]{36}$/i.test(change.playerId)
          || changedColumns.has(change.playerId) || typeof change.equipmentJson !== "string"
          || change.equipmentJson.length > 100_000) return null;
        try {
          const zone: unknown = JSON.parse(change.equipmentJson);
          if (!zone || typeof zone !== "object" || Array.isArray(zone) || Object.entries(zone).some(([slot, c]) =>
            !["weapon","armor","offensiveHorse","defensiveHorse"].includes(slot) || c !== null && !parsePhysicalCard(c))) return null;
        } catch { return null; }
        changedColumns.set(change.playerId, new Set(["equipmentJson"]));
        playerChanges.push({ playerId: change.playerId, equipmentJson: change.equipmentJson });
        continue;
      }
      const column = typeof change.handJson === "string" ? "handJson" : "judgementJson";
      if (!exactRecord(change, ["playerId", column]) || typeof change.playerId !== "string"
        || !/^[0-9a-f-]{36}$/i.test(change.playerId)
        || typeof change[column] !== "string" || (change[column] as string).length > 100_000 || !parseCardsJson(change[column])) return null;
      const columns = changedColumns.get(change.playerId) ?? new Set<string>();
      if (columns.size && (operation.transitionKind !== "negation_no_winner" || column !== "judgementJson"
        || columns.size !== 1 || !columns.has("hp"))) return null;
      columns.add(column);
      changedColumns.set(change.playerId, columns);
      playerChanges.push({ playerId: change.playerId, [column]: change[column] as string });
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
  if (operation.kind === "w06_paid_hand_loss_restore") return parseCanonicalPaidHandLossRestore(operation);
  if (operation.kind === "phase_resume") {
    if (!exactRecord(operation, ["kind", "actorId", "checkpointId", "paidEventId", "expectedPendingJson",
      "expectedSchedulingRevision", "expectedProjectionRevision", "turnEpoch", "turnSeat", "phase"])
      || typeof operation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.actorId)
      || typeof operation.checkpointId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.checkpointId)
      || typeof operation.paidEventId !== "string" || !/^[0-9a-f-]{36}$/i.test(operation.paidEventId)
      || typeof operation.expectedPendingJson !== "string" || !operation.expectedPendingJson
      || operation.expectedPendingJson.length > 100_000 || !isSafeCounter(operation.expectedSchedulingRevision)
      || !isSafeCounter(operation.expectedProjectionRevision) || !isSafeCounter(operation.turnEpoch)
      || !Number.isSafeInteger(operation.turnSeat) || (operation.turnSeat as number) < 0 || (operation.turnSeat as number) >= 6
      || operation.phase !== "play" && operation.phase !== "play-struck") return null;
    return operation as unknown as Extract<CanonicalOperationInput, { kind: "phase_resume" }>;
  }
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
      || !strings.every(nullableString) || !isNullableCanonicalRoomLogJson(operation.expectedLogJson)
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

/** Read-only fence for a committed physical loss whose private trigger is still current. */
export type CanonicalTriggerOriginOwnerFence = {
  schedulingRevision: number; projectionRevision: number; ackedThrough: number;
  oathPayment?: { originEventId: string; operationKind: "f1.w05.play" | "f1.w09.window_settle" };
  oathResult?: { paymentEventId: string; resultEventId: string; windowId: string;
    turnEpoch: number; turnSeat: number; deadlineAt: number };
  turnEndCost?: { originEventId: string; rootResolutionId: string; triggerNoticeEventId: string;
    sourceId: string; targetId: string; turnEpoch: number; turnSeat: number };
  dauntlessEffect?: { schedulingRevision: number; projectionRevision: number };
};

export async function hasCanonicalTriggerOriginOwner(namespace: BotProgressNamespace, identity: BotRoomIdentity,
  fence: CanonicalTriggerOriginOwnerFence): Promise<boolean> {
  if (!validIdentity(identity)) return false;
  try {
    const response = await namespace.get(namespace.idFromName(identity.roomId))
      .fetch(internalRequest("/canonical/trigger-origin-owner", identity, { fence }));
    if (!response.ok) return false;
    const result: unknown = await response.json();
    return Boolean(result && typeof result === "object" && !Array.isArray(result)
      && exactRecord(result as Record<string, unknown>, ["owned"]) && (result as { owned: unknown }).owned === true);
  } catch { return false; }
}

/** Read-only W12-to-next-turn coverage fence for a public defeat proof. */
export async function hasCanonicalPanFengDefeatOwner(namespace: BotProgressNamespace, identity: BotRoomIdentity,
  fence: CanonicalTriggerOriginOwnerFence): Promise<boolean> {
  if (!validIdentity(identity)) return false;
  try {
    const response = await namespace.get(namespace.idFromName(identity.roomId))
      .fetch(internalRequest("/canonical/pan-feng-defeat-owner", identity, { fence }));
    if (!response.ok) return false;
    const result: unknown = await response.json();
    return Boolean(result && typeof result === "object" && !Array.isArray(result)
      && exactRecord(result as Record<string, unknown>, ["owned"]) && (result as { owned: boolean }).owned === true);
  } catch { return false; }
}

export function matchesCanonicalPanFengDefeatOwner(record: StoredCanonicalPermitState, fence: unknown): boolean {
  return record.descriptor.kind === "w04_turn_progress" && matchesCanonicalTriggerOriginOwner(record, fence);
}

export function matchesCanonicalTriggerOriginOwner(record: StoredCanonicalPermitState, fence: unknown): boolean {
  if (!fence || typeof fence !== "object" || Array.isArray(fence)) return false;
  const f = fence as Record<string, unknown>;
  const oath = f.oathPayment;
  const oathFence = oath !== null && typeof oath === "object" && !Array.isArray(oath)
    ? oath as Record<string, unknown> : null;
  const oathWitness = record.descriptor.oathPayment;
  const result = f.oathResult;
  const resultFence = result !== null && typeof result === "object" && !Array.isArray(result)
    ? result as Record<string, unknown> : null;
  const resultWitness = record.descriptor.oathResult;
  const transport = record.serverTransport, wake = transport.nextWake, descriptor = wake?.descriptor;
  const validResultFence = exactRecord(f, ["schedulingRevision", "projectionRevision", "ackedThrough", "oathResult"])
    && Boolean(resultFence && exactRecord(resultFence, ["paymentEventId", "resultEventId", "windowId", "turnEpoch", "turnSeat", "deadlineAt"])
      && safeCounter(resultFence.turnEpoch) && safeCounter(resultFence.turnSeat) && safeCounter(resultFence.deadlineAt) && resultWitness
      && resultWitness.payment.originEventId === resultFence.paymentEventId && resultWitness.resultEventId === resultFence.resultEventId
      && resultWitness.windowId === resultFence.windowId && resultWitness.sequence === f.ackedThrough
      && record.descriptor.kind === "w07_response_window" && transport.state === "scheduled"
      && wake?.dueAt === resultFence.deadlineAt && descriptor?.kind === "server_window"
      && descriptor.operation === "claim" && descriptor.windowKind === "negation"
      && descriptor.roomUuid === record.roomUuid && descriptor.turnEpoch === resultFence.turnEpoch
      && descriptor.turnSeat === resultFence.turnSeat && descriptor.windowId === resultFence.windowId
      && descriptor.deadlineAt === resultFence.deadlineAt && descriptor.observedS === f.schedulingRevision
      && descriptor.observedP === f.projectionRevision && descriptor.leaseUntil === null && descriptor.earlyCause === null);
  const costFence = f.turnEndCost !== null && typeof f.turnEndCost === "object" && !Array.isArray(f.turnEndCost)
    ? f.turnEndCost as Record<string, unknown> : null;
  const costWitness = record.descriptor.turnEndCost;
  const validCostFence = exactRecord(f, ["schedulingRevision", "projectionRevision", "ackedThrough", "turnEndCost"])
    && Boolean(costFence && exactRecord(costFence, ["originEventId", "rootResolutionId", "triggerNoticeEventId",
      "sourceId", "targetId", "turnEpoch", "turnSeat"]) && costWitness
      && costWitness.originEventId === costFence.originEventId && costWitness.rootResolutionId === costFence.rootResolutionId
      && costWitness.triggerNoticeEventId === costFence.triggerNoticeEventId && costWitness.sourceId === costFence.sourceId
      && costWitness.targetId === costFence.targetId && costWitness.turnEpoch === costFence.turnEpoch
      && costWitness.turnSeat === costFence.turnSeat && costWitness.sequence === f.ackedThrough
      && record.descriptor.kind === "w13_turn_reaction");
  const effect = f.dauntlessEffect !== null && typeof f.dauntlessEffect === "object" && !Array.isArray(f.dauntlessEffect)
    ? f.dauntlessEffect as Record<string, unknown> : null;
  // An immutable W13 effect marker is written in the same guarded transaction
  // as its public event. The complete current ACK prefix covers that revision.
  const validEffectFence = exactRecord(f, ["schedulingRevision", "projectionRevision", "ackedThrough", "dauntlessEffect"])
    && Boolean(effect && exactRecord(effect, ["schedulingRevision", "projectionRevision"])
      && safeCounter(effect.schedulingRevision) && effect.schedulingRevision > 0
      && safeCounter(effect.projectionRevision) && effect.projectionRevision > 0
      && safeCounter(f.schedulingRevision) && effect.schedulingRevision <= f.schedulingRevision
      && safeCounter(f.projectionRevision) && effect.projectionRevision <= f.projectionRevision);
  const validFence = exactRecord(f, ["schedulingRevision", "projectionRevision", "ackedThrough"])
    || exactRecord(f, ["schedulingRevision", "projectionRevision", "ackedThrough", "oathPayment"])
      && Boolean(oathFence && exactRecord(oathFence, ["originEventId", "operationKind"]) && oathWitness
        && oathWitness.originEventId === oathFence.originEventId && oathWitness.operationKind === oathFence.operationKind
        && oathWitness.sequence === f.ackedThrough && record.descriptor.kind === "w05_paid_hand_loss")
    || validResultFence || validCostFence || validEffectFence;
  return validFence
    && safeCounter(f.schedulingRevision) && safeCounter(f.projectionRevision) && safeCounter(f.ackedThrough)
    && f.ackedThrough > 0 && record.initState === "ready" && !record.blocked && record.ackPending === null
    && record.allocatedHigh === record.coveredThrough && record.coveredThrough === record.confirmedAckThrough
    && record.confirmedAckThrough === f.ackedThrough && record.coveredS === f.schedulingRevision
    && (validEffectFence || (validCostFence ? record.descriptor.kind === "w13_turn_reaction" : validResultFence ? record.descriptor.kind === "w07_response_window" : oathFence ? record.descriptor.kind === "w05_paid_hand_loss"
      : ["w09_target_card", "w11_damage", "w04_turn_progress"].includes(record.descriptor.kind)))
    && record.descriptor.schedulingRevision === f.schedulingRevision
    && record.descriptor.projectionRevision === f.projectionRevision
    && (validResultFence || validEffectFence || record.serverTransport.state === "idle");
}

/** Calls only the per-room DO binding's private protocol; no Worker HTTP route is added. */
export type CanonicalDyingWindowOwnerFence = {
  turnEpoch: number; turnSeat: number; schedulingRevision: number; projectionRevision: number;
  ackedThrough: number; windowId: string; deadlineAt: number;
};

/** A read-only binding query. Missing, stale or malformed ownership is never proof. */
export async function hasCanonicalDyingWindowOwner(namespace: BotProgressNamespace, identity: BotRoomIdentity,
  fence: CanonicalDyingWindowOwnerFence): Promise<boolean> {
  if (!validIdentity(identity)) return false;
  try {
    const response = await namespace.get(namespace.idFromName(identity.roomId))
      .fetch(internalRequest("/canonical/window-owner", identity, { fence }));
    if (!response.ok) return false;
    const result: unknown = await response.json();
    return Boolean(result && typeof result === "object" && !Array.isArray(result)
      && exactRecord(result as Record<string, unknown>, ["owned"]) && (result as { owned: unknown }).owned === true);
  } catch { return false; }
}

export function matchesCanonicalDyingWindowOwner(record: StoredCanonicalPermitState,
  fence: unknown): boolean {
  if (!fence || typeof fence !== "object" || Array.isArray(fence)) return false;
  const f = fence as Record<string, unknown>;
  if (!exactRecord(f, ["turnEpoch", "turnSeat", "schedulingRevision", "projectionRevision", "ackedThrough", "windowId", "deadlineAt"])
    || !safeCounter(f.turnEpoch) || !safeCounter(f.turnSeat) || !safeCounter(f.schedulingRevision)
    || !safeCounter(f.projectionRevision) || !safeCounter(f.ackedThrough) || !safeCounter(f.deadlineAt)
    || typeof f.windowId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(f.windowId)) return false;
  const t = record.serverTransport, d = t.nextWake?.descriptor;
  return record.initState === "ready" && !record.blocked && record.ackPending === null
    && record.allocatedHigh === record.coveredThrough && record.coveredThrough === record.confirmedAckThrough
    && record.confirmedAckThrough === f.ackedThrough && record.coveredS === f.schedulingRevision
    && record.descriptor.kind === "w07_response_window"
    && record.descriptor.schedulingRevision === f.schedulingRevision && record.descriptor.projectionRevision === f.projectionRevision
    && ["scheduled", "issued", "running"].includes(t.state)
    && d?.kind === "server_window" && d.operation === "claim" && d.windowKind === "shared"
    && d.roomUuid === record.roomUuid && d.turnEpoch === f.turnEpoch && d.turnSeat === f.turnSeat
    && d.windowId === f.windowId && d.deadlineAt === f.deadlineAt
    && d.observedS === f.schedulingRevision && d.observedP === f.projectionRevision
    && d.leaseUntil === null && d.earlyCause === null;
}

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
        || !CANONICAL_OPERATION_KINDS.has(permit.operationKind)) throw new Error("canonical_permit_invalid_grant");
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

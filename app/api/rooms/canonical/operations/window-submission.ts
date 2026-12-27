import type { CanonicalOperationInput, CanonicalOutcome, CanonicalPermit, CanonicalSnapshot } from "../contracts";
import { CanonicalPermitStore } from "../permit-store";
import { executeRegisteredCanonicalOperation } from "../writer";
import { createCanonicalPermitTransport } from "../../../../../worker/canonical-permits";
import { BotProgressHttpError, type BotProgressNamespace } from "../../../../../worker/bot-progress";
import { readCanonicalSnapshot } from "../room-snapshot";

export type CanonicalWindowSubmissionInput = Extract<CanonicalOperationInput,
  { kind: "w07_shared_submission" | "w07_negation_submission" }>;

export type CanonicalWindowSubmissionResult =
  | { kind: "committed"; snapshot: CanonicalSnapshot; permit: CanonicalPermit }
  | { kind: "no_effect"; reason: "identical" | "conflict" | "closed"; snapshot: CanonicalSnapshot; permit: CanonicalPermit }
  | { kind: "blocked"; status: 409 | 503 };

function samePermit(left: CanonicalPermit, right: CanonicalPermit): boolean {
  return left.roomUuid === right.roomUuid && left.sequence === right.sequence
    && left.mutationId === right.mutationId && left.intentDigest === right.intentDigest
    && left.operationKind === right.operationKind;
}

function outcomeForPermit(permit: CanonicalPermit, row: {
  mutationId: string; intentDigest: string; operationKind: CanonicalPermit["operationKind"];
  state: string; committedS: number | null; committedP: number | null;
  effectId: string | null; reason: string | null;
}): CanonicalOutcome | null {
  if (row.mutationId !== permit.mutationId || row.intentDigest !== permit.intentDigest
    || row.operationKind !== permit.operationKind) return null;
  if (row.state === "committed" && row.effectId === `f1:${permit.mutationId}`
    && Number.isSafeInteger(row.committedS) && Number.isSafeInteger(row.committedP)) {
    return { kind: "committed", permit, effectId: row.effectId, s: row.committedS!, p: row.committedP! };
  }
  if (row.state === "no_effect" && ["identical", "conflict", "closed"].includes(row.reason ?? "")
    && Number.isSafeInteger(row.committedS) && Number.isSafeInteger(row.committedP)) {
    return { kind: "no_effect", permit, reason: row.reason as "identical" | "conflict" | "closed",
      s: row.committedS!, p: row.committedP! };
  }
  return null;
}

function authorizedWindowStillCurrent(snapshot: CanonicalSnapshot, input: CanonicalWindowSubmissionInput): boolean {
  if (snapshot.protocol.kind !== "protected" || snapshot.room.write_protocol !== 1 || snapshot.room.status !== "playing") return false;
  const shared = input.kind === "w07_shared_submission";
  if (shared ? !["response", "dying"].includes(snapshot.room.phase ?? "") : snapshot.room.phase !== "response") return false;
  let pending: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(snapshot.room.pending_json ?? "");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    pending = parsed as Record<string, unknown>;
  } catch { return false; }
  const actor = snapshot.players.find((player) => player.id === input.actorId);
  const expectedKind = shared ? "shared_response_window" : "negation_window";
  const eligibilityKey = shared ? "eligiblePlayerIds" : "seatOrderPlayerIds";
  const eligible = pending[eligibilityKey];
  return Boolean(actor && actor.alive === 1 && actor.token_hash === input.tokenHash
    && pending.kind === expectedKind && pending.windowId === input.windowId && pending.settlement == null
    && Number.isSafeInteger(pending.deadline) && (pending.deadline as number) > input.authorizedAt
    && Array.isArray(eligible) && eligible.includes(input.actorId));
}

function sameTerminalOutcome(permit: CanonicalPermit, outcome: CanonicalOutcome): outcome is Extract<CanonicalOutcome,
  { kind: "committed" | "no_effect" }> {
  return (outcome.kind === "committed" || outcome.kind === "no_effect") && samePermit(permit, outcome.permit);
}

/** Writes one private response intent through the fixed W07 permit and D1 batch. */
export async function executeCanonicalWindowSubmission(database: D1Database,
  namespace: BotProgressNamespace | undefined, roomUuid: string, roomCode: string,
  input: CanonicalWindowSubmissionInput,
  matchesRevision: (snapshot: CanonicalSnapshot) => Promise<boolean>): Promise<CanonicalWindowSubmissionResult> {
  if (!namespace) return { kind: "blocked", status: 503 };
  const identity = { roomId: roomUuid, roomCode };
  const store = new CanonicalPermitStore(database);
  const transport = createCanonicalPermitTransport(namespace);
  const readProtected = async () => {
    const read = await readCanonicalSnapshot(database, roomUuid, roomCode);
    return read.kind === "snapshot" && read.snapshot.protocol.kind === "protected" ? read.snapshot : null;
  };
  const readAuthorized = async () => {
    const snapshot = await readProtected();
    return snapshot && await matchesRevision(snapshot) ? snapshot : null;
  };
  const finish = async (permit: CanonicalPermit, outcome: Extract<CanonicalOutcome, { kind: "committed" | "no_effect" }>): Promise<CanonicalWindowSubmissionResult> => {
    const receipt = await store.lookup(roomUuid, permit.sequence);
    if (receipt.kind !== "permit" || !samePermit(permit, receipt.permit)) return { kind: "blocked", status: 503 };
    const exact = outcomeForPermit(permit, receipt.permit);
    if (!exact || !sameTerminalOutcome(permit, exact) || exact.kind !== outcome.kind
      || exact.kind === "committed" && (exact.s !== outcome.s || exact.p !== outcome.p || exact.effectId !== outcome.effectId)
      || exact.kind === "no_effect" && (exact.s !== outcome.s || exact.p !== outcome.p || exact.reason !== outcome.reason)) {
      return { kind: "blocked", status: 503 };
    }
    try {
      const reconciled = await transport.reconcile(identity);
      if (reconciled.state !== "ready") return { kind: "blocked", status: 503 };
      const covered = await transport.coverAndAck(identity);
      if (covered.state !== "ready" || covered.confirmedAckThrough < permit.sequence) return { kind: "blocked", status: 503 };
    } catch { return { kind: "blocked", status: 503 }; }
    const snapshot = await readProtected();
    if (!snapshot) return { kind: "blocked", status: 503 };
    return exact.kind === "committed"
      ? { kind: "committed", snapshot, permit }
      : { kind: "no_effect", reason: exact.reason, snapshot, permit };
  };
  const currentOutcome = async (permit: CanonicalPermit): Promise<CanonicalOutcome | null> => {
    const lookup = await store.lookup(roomUuid, permit.sequence);
    if (lookup.kind !== "permit" || !samePermit(permit, lookup.permit)) return null;
    return outcomeForPermit(permit, lookup.permit);
  };
  const execute = async (permit: CanonicalPermit, operation: CanonicalWindowSubmissionInput): Promise<CanonicalOutcome | null> => {
    const snapshot = await readAuthorized();
    if (!snapshot) return null;
    const applied = await executeRegisteredCanonicalOperation(store, permit, snapshot, operation);
    if (applied.kind === "outcome" && sameTerminalOutcome(permit, applied.outcome)) return applied.outcome;
    return currentOutcome(permit);
  };

  try {
    const initial = await readAuthorized();
    if (!initial) return { kind: "blocked", status: 503 };
    await transport.initialize(identity);
    let operation: CanonicalWindowSubmissionInput = { ...input, choice: input.choice.kind === "pass"
      ? { kind: "pass" } : { kind: "intent", providerId: input.choice.providerId, cardIds: [...input.choice.cardIds] } };
    let permit = (await transport.allocate(identity, operation)).permit;
    let outcome = await execute(permit, operation);
    if (outcome && sameTerminalOutcome(permit, outcome)) return finish(permit, outcome);

    // One replan is allowed only after reconciliation proves the prior permit
    // was sealed without an effect, and the original authenticated window is current.
    const reconciled = await transport.reconcile(identity);
    if (reconciled.state !== "ready") return { kind: "blocked", status: 503 };
    const prior = await store.lookup(roomUuid, permit.sequence);
    if (prior.kind !== "permit" || !samePermit(permit, prior.permit)) return { kind: "blocked", status: 503 };
    outcome = outcomeForPermit(permit, prior.permit);
    if (outcome && sameTerminalOutcome(permit, outcome)) return finish(permit, outcome);
    if (prior.permit.state !== "sealed_uncommitted") {
      return { kind: "blocked", status: 503 };
    }
    const revalidated = await readAuthorized();
    if (!revalidated) return { kind: "blocked", status: 503 };
    if (!authorizedWindowStillCurrent(revalidated, input)) {
      const closed = await transport.coverAndAck(identity);
      return { kind: "blocked", status: closed.state === "ready" ? 409 : 503 };
    }

    operation = { ...operation, now: Math.max(operation.now, Date.now()) };
    try { permit = (await transport.allocate(identity, operation)).permit; }
    catch (error) {
      const closed = await transport.coverAndAck(identity).catch(() => null);
      return { kind: "blocked", status: error instanceof BotProgressHttpError && error.status === 409
        ? closed?.state === "ready" ? 409 : 503 : 503 };
    }
    outcome = await execute(permit, operation);
    if (outcome && sameTerminalOutcome(permit, outcome)) return finish(permit, outcome);
    try {
      await transport.reconcile(identity);
      await transport.coverAndAck(identity);
    } catch { /* The already-reserved permit remains owned by DO recovery. */ }
    return { kind: "blocked", status: 503 };
  } catch (error) {
    return { kind: "blocked", status: error instanceof BotProgressHttpError && error.status === 409 ? 409 : 503 };
  }
}

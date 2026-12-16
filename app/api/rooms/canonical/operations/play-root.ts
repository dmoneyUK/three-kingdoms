import type { CanonicalOperationInput, CanonicalPermit, CanonicalSnapshot, CanonicalW05StratagemContinueInput, CanonicalW05StratagemRootInput } from "../contracts";
import { CanonicalPermitStore } from "../permit-store";
import { executeRegisteredCanonicalOperation } from "../writer";
import { createCanonicalPermitTransport } from "../../../../../worker/canonical-permits";
import { BotProgressHttpError, type BotProgressNamespace } from "../../../../../worker/bot-progress";
import { readCanonicalSnapshot } from "../room-snapshot";

export type CanonicalStratagemRootResult =
  | { kind: "committed"; snapshot: CanonicalSnapshot }
  | { kind: "blocked"; status: 409 | 503 };

/** Atomically commits one paid Stratagem root and the first typed continuation. */
export async function executeCanonicalStratagemRootTransition(database: D1Database,
  namespace: BotProgressNamespace | undefined, roomUuid: string, roomCode: string,
  input: CanonicalW05StratagemRootInput): Promise<CanonicalStratagemRootResult> {
  if (!namespace) return { kind: "blocked", status: 503 };
  const identity = { roomId: roomUuid, roomCode };
  const store = new CanonicalPermitStore(database);
  const transport = createCanonicalPermitTransport(namespace);
  const readProtected = async () => {
    const result = await readCanonicalSnapshot(database, roomUuid, roomCode);
    return result.kind === "snapshot" && result.snapshot.protocol.kind === "protected" ? result.snapshot : null;
  };
  const initial = await readProtected();
  if (!initial) return { kind: "blocked", status: 503 };
  const operation: CanonicalW05StratagemRootInput = {
    ...input,
    retiredNegationRows: [...(initial.retiredNegationSubmissions ?? [])],
  };

  let permit: CanonicalPermit;
  try {
    await transport.initialize(identity);
    permit = (await transport.allocate(identity, operation as CanonicalOperationInput)).permit;
  } catch (error) {
    return { kind: "blocked", status: error instanceof BotProgressHttpError && error.status === 409 ? 409 : 503 };
  }

  const beforeWrite = await readProtected();
  if (!beforeWrite) return { kind: "blocked", status: 503 };
  const applied = await executeRegisteredCanonicalOperation(store, permit, beforeWrite, operation);
  if (applied.kind !== "outcome" || applied.outcome.kind !== "committed"
    || applied.outcome.permit.roomUuid !== permit.roomUuid || applied.outcome.permit.sequence !== permit.sequence
    || applied.outcome.permit.mutationId !== permit.mutationId
    || applied.outcome.permit.intentDigest !== permit.intentDigest
    || applied.outcome.permit.operationKind !== permit.operationKind) {
    return { kind: "blocked", status: applied.kind === "blocked" && applied.code === "stale_snapshot" ? 409 : 503 };
  }
  const receipt = await store.lookup(roomUuid, permit.sequence);
  if (receipt.kind !== "permit" || receipt.permit.mutationId !== permit.mutationId
    || receipt.permit.intentDigest !== permit.intentDigest || receipt.permit.operationKind !== permit.operationKind
    || receipt.permit.state !== "committed" || receipt.permit.committedS !== applied.outcome.s
    || receipt.permit.committedP !== applied.outcome.p) return { kind: "blocked", status: 503 };
  let reconciled;
  try { reconciled = await transport.reconcile(identity); }
  catch { return { kind: "blocked", status: 503 }; }
  if (reconciled.state !== "ready") return { kind: "blocked", status: 503 };
  let covered;
  try { covered = await transport.coverAndAck(identity); }
  catch { return { kind: "blocked", status: 503 }; }
  if (covered.state !== "ready" || covered.confirmedAckThrough < permit.sequence) return { kind: "blocked", status: 503 };
  const snapshot = await readProtected();
  if (!snapshot) return { kind: "blocked", status: 503 };
  return { kind: "committed", snapshot };
}

/** Atomically commits the Cultivation choice and resumes its already-paid protected Stratagem. */
export async function executeCanonicalStratagemContinueTransition(database: D1Database,
  namespace: BotProgressNamespace | undefined, roomUuid: string, roomCode: string,
  operation: CanonicalW05StratagemContinueInput): Promise<CanonicalStratagemRootResult> {
  if (!namespace) return { kind: "blocked", status: 503 };
  const identity = { roomId: roomUuid, roomCode };
  const store = new CanonicalPermitStore(database);
  const transport = createCanonicalPermitTransport(namespace);
  const readProtected = async () => {
    const result = await readCanonicalSnapshot(database, roomUuid, roomCode);
    return result.kind === "snapshot" && result.snapshot.protocol.kind === "protected" ? result.snapshot : null;
  };
  const initial = await readProtected();
  if (!initial) return { kind: "blocked", status: 503 };

  let permit: CanonicalPermit;
  try {
    await transport.initialize(identity);
    permit = (await transport.allocate(identity, operation as CanonicalOperationInput)).permit;
  } catch (error) {
    return { kind: "blocked", status: error instanceof BotProgressHttpError && error.status === 409 ? 409 : 503 };
  }

  const beforeWrite = await readProtected();
  if (!beforeWrite) return { kind: "blocked", status: 503 };
  const applied = await executeRegisteredCanonicalOperation(store, permit, beforeWrite, operation);
  if (applied.kind !== "outcome" || applied.outcome.kind !== "committed"
    || applied.outcome.permit.roomUuid !== permit.roomUuid || applied.outcome.permit.sequence !== permit.sequence
    || applied.outcome.permit.mutationId !== permit.mutationId
    || applied.outcome.permit.intentDigest !== permit.intentDigest
    || applied.outcome.permit.operationKind !== permit.operationKind) {
    return { kind: "blocked", status: applied.kind === "blocked" && applied.code === "stale_snapshot" ? 409 : 503 };
  }
  const receipt = await store.lookup(roomUuid, permit.sequence);
  if (receipt.kind !== "permit" || receipt.permit.mutationId !== permit.mutationId
    || receipt.permit.intentDigest !== permit.intentDigest || receipt.permit.operationKind !== permit.operationKind
    || receipt.permit.state !== "committed" || receipt.permit.committedS !== applied.outcome.s
    || receipt.permit.committedP !== applied.outcome.p) return { kind: "blocked", status: 503 };
  let reconciled;
  try { reconciled = await transport.reconcile(identity); }
  catch { return { kind: "blocked", status: 503 }; }
  if (reconciled.state !== "ready") return { kind: "blocked", status: 503 };
  let covered;
  try { covered = await transport.coverAndAck(identity); }
  catch { return { kind: "blocked", status: 503 }; }
  if (covered.state !== "ready" || covered.confirmedAckThrough < permit.sequence) return { kind: "blocked", status: 503 };
  const snapshot = await readProtected();
  if (!snapshot) return { kind: "blocked", status: 503 };
  return { kind: "committed", snapshot };
}

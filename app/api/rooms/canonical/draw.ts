import type { CanonicalOperationInput, CanonicalPermit, CanonicalSnapshot } from "./contracts";
import { CanonicalPermitStore } from "./permit-store";
import { executeRegisteredCanonicalOperation } from "./writer";
import { createCanonicalPermitTransport } from "../../../../worker/canonical-permits";
import { BotProgressHttpError, type BotProgressNamespace } from "../../../../worker/bot-progress";
import { readCanonicalSnapshot } from "./room-snapshot";

// Fixed first-rejection classes. These are exposed only by the explicitly
// opted-in local test route, never by normal gameplay responses.
export type CanonicalDrawRejection = "namespace" | "initial_snapshot" | "initialize" | "allocate"
  | "before_write" | "apply_stale" | "apply_blocked" | "apply_outcome" | "permit_tuple"
  | "receipt" | "reconcile" | "cover_ack" | "final_read";

export type CanonicalDrawOperationResult =
  | { kind: "committed"; snapshot: CanonicalSnapshot }
  | { kind: "blocked"; status: 409 | 503; reason: CanonicalDrawRejection };

type CanonicalDrawMutation = Extract<CanonicalOperationInput, { kind: "w04_transition" }>;

/** Commits one real W04 room/player transition through the existing permit writer. */
export async function executeCanonicalDrawTransition(database: D1Database,
  namespace: BotProgressNamespace | undefined, roomUuid: string, roomCode: string,
  input: CanonicalDrawMutation): Promise<CanonicalDrawOperationResult> {
  const blocked = (status: 409 | 503, reason: CanonicalDrawRejection): CanonicalDrawOperationResult =>
    ({ kind: "blocked", status, reason });
  const errorStatus = (error: unknown) => error instanceof BotProgressHttpError && error.status === 409 ? 409 : 503;
  if (!namespace) return blocked(503, "namespace");
  const identity = { roomId: roomUuid, roomCode };
  const store = new CanonicalPermitStore(database);
  const transport = createCanonicalPermitTransport(namespace);
  const readProtected = async () => {
    const result = await readCanonicalSnapshot(database, roomUuid, roomCode);
    return result.kind === "snapshot" && result.snapshot.protocol.kind === "protected" ? result.snapshot : null;
  };
  if (!(await readProtected())) return blocked(503, "initial_snapshot");

  let permit: CanonicalPermit;
  try {
    await transport.initialize(identity);
  } catch (error) {
    return blocked(errorStatus(error), "initialize");
  }
  try {
    permit = (await transport.allocate(identity, input)).permit;
  } catch (error) {
    return blocked(errorStatus(error), "allocate");
  }

  const beforeWrite = await readProtected();
  if (!beforeWrite) return blocked(503, "before_write");
  const applied = await executeRegisteredCanonicalOperation(store, permit, beforeWrite, input);
  if (applied.kind !== "outcome") {
    return blocked(applied.kind === "blocked" && applied.code === "stale_snapshot" ? 409 : 503,
      applied.kind === "blocked" && applied.code === "stale_snapshot" ? "apply_stale" : "apply_blocked");
  }
  if (applied.outcome.kind !== "committed") return blocked(503, "apply_outcome");
  if (applied.outcome.permit.roomUuid !== permit.roomUuid || applied.outcome.permit.sequence !== permit.sequence
    || applied.outcome.permit.mutationId !== permit.mutationId || applied.outcome.permit.intentDigest !== permit.intentDigest
    || applied.outcome.permit.operationKind !== permit.operationKind) return blocked(503, "permit_tuple");

  const receipt = await store.lookup(roomUuid, permit.sequence);
  if (receipt.kind !== "permit" || receipt.permit.mutationId !== permit.mutationId
    || receipt.permit.intentDigest !== permit.intentDigest || receipt.permit.operationKind !== permit.operationKind
    || receipt.permit.state !== "committed" || receipt.permit.committedS !== applied.outcome.s
    || receipt.permit.committedP !== applied.outcome.p) return blocked(503, "receipt");

  try {
    const reconciled = await transport.reconcile(identity);
    if (reconciled.state !== "ready") return blocked(503, "reconcile");
  } catch {
    return blocked(503, "reconcile");
  }
  try {
    const covered = await transport.coverAndAck(identity);
    if (covered.state !== "ready" || covered.confirmedAckThrough < permit.sequence) return blocked(503, "cover_ack");
  } catch {
    return blocked(503, "cover_ack");
  }
  const snapshot = await readProtected();
  return snapshot ? { kind: "committed", snapshot } : blocked(503, "final_read");
}

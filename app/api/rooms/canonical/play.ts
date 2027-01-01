import type { CanonicalOperationInput, CanonicalPermit, CanonicalSnapshot } from "./contracts";
import { CanonicalPermitStore } from "./permit-store";
import { executeRegisteredCanonicalOperation } from "./writer";
import { createCanonicalPermitTransport } from "../../../../worker/canonical-permits";
import { BotProgressHttpError, type BotProgressNamespace } from "../../../../worker/bot-progress";
import { readCanonicalSnapshot } from "./room-snapshot";

export type CanonicalPlayOperationResult =
  | { kind: "committed"; snapshot: CanonicalSnapshot }
  | { kind: "blocked"; status: 409 | 503 };

type CanonicalPlayMutation = Extract<CanonicalOperationInput, { kind: "w13_turn_reaction" | "w05_zhiheng" | "w05_lust" | "w05_fanjian" | "w05_rende" | "w05_betrothment" | "w05_prodigal_healer" | "w05_self_sacrifice" | "w05_borrowed_sword" | "w14_idle_expiry" | "w11_ordinary_damage" | "w12_dying" | "w12_continue" | "w05_play" | "w11_jijiang_damage" | "w11_yin_yang_damage" | "w11_kirin" | "w11_frost" | "w11_axe" | "w11_green_dragon" | "w05_yin_yang_choice" | "w05_deflection_choice" | "w09_harvest_step" | "w09_target_hand" | "w09_target_card" | "w09_private_choice" }>;

/** Commits one complete ordinary Play action and its physical effect atomically. */
export async function executeCanonicalPlayTransition(database: D1Database,
  namespace: BotProgressNamespace | undefined, roomUuid: string, roomCode: string,
  input: CanonicalPlayMutation): Promise<CanonicalPlayOperationResult> {
  if (!namespace) return { kind: "blocked", status: 503 };
  const identity = { roomId: roomUuid, roomCode };
  const store = new CanonicalPermitStore(database);
  const transport = createCanonicalPermitTransport(namespace);
  const readProtected = async () => {
    const result = await readCanonicalSnapshot(database, roomUuid, roomCode);
    return result.kind === "snapshot" && result.snapshot.protocol.kind === "protected" ? result.snapshot : null;
  };
  if (!(await readProtected())) return { kind: "blocked", status: 503 };

  let permit: CanonicalPermit;
  try {
    await transport.initialize(identity);
    permit = (await transport.allocate(identity, input)).permit;
  } catch (error) {
    return { kind: "blocked", status: error instanceof BotProgressHttpError && error.status === 409 ? 409 : 503 };
  }

  const beforeWrite = await readProtected();
  if (!beforeWrite) return { kind: "blocked", status: 503 };
  const applied = await executeRegisteredCanonicalOperation(store, permit, beforeWrite, input);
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
    || receipt.permit.committedP !== applied.outcome.p) {
    return { kind: "blocked", status: 503 };
  }
  try {
    const reconciled = await transport.reconcile(identity);
    if (reconciled.state !== "ready") return { kind: "blocked", status: 503 };
    const covered = await transport.coverAndAck(identity);
    if (covered.state !== "ready" || covered.confirmedAckThrough < permit.sequence) return { kind: "blocked", status: 503 };
  } catch {
    return { kind: "blocked", status: 503 };
  }
  const snapshot = await readProtected();
  return snapshot ? { kind: "committed", snapshot } : { kind: "blocked", status: 503 };
}

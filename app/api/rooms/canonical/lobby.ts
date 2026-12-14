import type { CanonicalBootstrapInput, CanonicalOperationInput, CanonicalPermit, CanonicalSnapshot } from "./contracts";
import { CanonicalPermitStore } from "./permit-store";
import { executeRegisteredCanonicalOperation } from "./writer";
import { createCanonicalPermitTransport } from "../../../../worker/canonical-permits";
import { BotProgressHttpError, type BotProgressNamespace } from "../../../../worker/bot-progress";
import { readCanonicalSnapshot } from "./room-snapshot";

export type CanonicalLobbyBootstrapResult = { kind: "created" } | { kind: "blocked"; reason: string };

function exactBootstrapSnapshot(snapshot: Awaited<ReturnType<typeof readCanonicalSnapshot>>, input: CanonicalBootstrapInput): boolean {
  if (snapshot.kind !== "snapshot" || snapshot.snapshot.protocol.kind !== "protected") return false;
  const { room, players, control } = snapshot.snapshot;
  const host = players[0];
  return room.id === input.roomUuid && room.code === input.roomCode && room.host_player_id === input.hostId
    && room.write_protocol === 1 && room.status === "lobby" && room.max_players === input.maxPlayers
    && room.pending_json === null && room.turn_seat === null && room.test_room === 0
    && players.length === 1 && host?.id === input.hostId && host.room_id === input.roomUuid
    && host.name === input.hostName && host.token_hash === input.tokenHash && host.seat === 0
    && host.ready === 0 && host.alive === 1 && host.is_test_player === 0 && host.controller_type === "human"
    && control.lifecycle === "active" && control.scheduler_initialized === 0
    && control.scheduling_revision === 1 && control.projection_revision === 1
    && control.reserved_high === 0 && control.sealed_through === 0 && control.acked_through === 0
    && snapshot.snapshot.work.length === 0 && snapshot.snapshot.scheduler === null && snapshot.snapshot.scratchCount === 0;
}

/** Creates only an explicitly selected local test lobby and verifies the original generated identity. */
export async function bootstrapCanonicalLocalLobby(database: D1Database,
  input: CanonicalBootstrapInput): Promise<CanonicalLobbyBootstrapResult> {
  const result = await new CanonicalPermitStore(database).bootstrap(input);
  if (result.kind === "ok") return { kind: "created" };

  // A batch response can be ambiguous. Resolve only against the in-process
  // UUID, code, host and token hash generated for this request; never retry.
  const observed = await readCanonicalSnapshot(database, input.roomUuid, input.roomCode);
  if (exactBootstrapSnapshot(observed, input)) return { kind: "created" };
  return { kind: "blocked", reason: result.code };
}

export type CanonicalLobbyOperationResult =
  | { kind: "committed" | "no_effect"; snapshot: CanonicalSnapshot }
  | { kind: "blocked"; status: 409 | 503 };

/** Runs a fixed protected lobby operation through the existing durable permit owner and D1 writer. */
export async function executeCanonicalLobbyOperation(database: D1Database,
  namespace: BotProgressNamespace | undefined, roomUuid: string, roomCode: string,
  input: Extract<CanonicalOperationInput, { kind: "w01_join" | "w19_ready" | "w02_enable_all_bot" | "w02_add_test_seats" | "w02_add_bot" | "w02_remove_bot"
    | "w02_enable_test_room" | "w02_configure_test_hands" }>): Promise<CanonicalLobbyOperationResult> {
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
  if (applied.kind !== "outcome") {
    return { kind: "blocked", status: applied.kind === "blocked" && applied.code === "stale_snapshot" ? 409 : 503 };
  }
  const outcome = applied.outcome;
  if (outcome.kind !== "committed" && outcome.kind !== "no_effect") return { kind: "blocked", status: 503 };
  if (outcome.permit.roomUuid !== permit.roomUuid || outcome.permit.sequence !== permit.sequence
    || outcome.permit.mutationId !== permit.mutationId || outcome.permit.intentDigest !== permit.intentDigest
    || outcome.permit.operationKind !== permit.operationKind) return { kind: "blocked", status: 503 };

  const receipt = await store.lookup(roomUuid, permit.sequence);
  if (receipt.kind !== "permit" || receipt.permit.mutationId !== permit.mutationId
    || receipt.permit.intentDigest !== permit.intentDigest || receipt.permit.operationKind !== permit.operationKind
    || receipt.permit.state !== (outcome.kind === "committed" ? "committed" : "no_effect")) {
    return { kind: "blocked", status: 503 };
  }
  try {
    const reconciled = await transport.reconcile(identity);
    if (reconciled.state !== "ready") return { kind: "blocked", status: 503 };
    const covered = await transport.coverAndAck(identity);
    if (covered.state !== "ready" || covered.confirmedAckThrough < permit.sequence) {
      return { kind: "blocked", status: 503 };
    }
  } catch {
    return { kind: "blocked", status: 503 };
  }
  const snapshot = await readProtected();
  if (!snapshot) return { kind: "blocked", status: 503 };
  return { kind: outcome.kind, snapshot };
}

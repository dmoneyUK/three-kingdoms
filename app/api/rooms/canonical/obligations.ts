import { isCanonicalControl, type CanonicalSnapshot } from "./contracts";
import { bindCanonicalPhaseResume } from "./registry";
import type { BotNormalAutomaticDrawObligation } from "../../../../worker/bot-progress";

export type NormalAutomaticDrawClassificationInput = {
  snapshot: CanonicalSnapshot;
  currentAction: {
    actorId: string | null;
    kind: string | null;
    actionRevision: string | null;
    legalActions: readonly string[];
  };
  playingStateIssue: string | null;
  judgementZoneValid: boolean;
  delayedJudgementPresent: boolean;
  hiddenCheckpointPresent: boolean;
  hiddenWindowPresent: boolean;
  heldStatePresent: boolean;
  unresolvedContinuation: boolean;
  unresolvedUpstreamWrite: boolean;
  effectiveDrawPhaseOptions: readonly unknown[] | null;
};

const NORMAL_DRAW_PHASES = new Set([
  "draw",
  "draw-skip-play",
  "draw-skip-draw",
  "draw-skip-play-skip-draw",
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN_HASH = /^[0-9a-f]{64}$/i;
const TERMINAL_WORK = new Set(["consumed", "unsupported", "stale", "failed"]);

function validHostControlledTestRoster(snapshot: CanonicalSnapshot): boolean {
  const { room, players } = snapshot;
  if (room.test_room !== 1 || players.length < 4 || players.length > Math.min(room.max_players, 6)
    || players.some((player) => player.seat < 0) || players.length !== players.filter((player) => player.seat >= 0).length) return false;
  const host = players.find((player) => player.id === room.host_player_id);
  if (!host || host.seat < 0 || host.controller_type !== "human" || host.is_test_player !== 0
    || !TOKEN_HASH.test(host.token_hash)) return false;
  const ordered = [...players].sort((left, right) => left.seat - right.seat);
  if (ordered.some((player, index) => player.seat !== index)) return false;
  return ordered.every((player) => player.room_id === room.id
    && (player.id === host.id
      ? player.controller_type === "human" && player.is_test_player === 0
      : player.controller_type === "test" && player.is_test_player === 1
        && player.name === `Test Player ${player.seat + 1}` && player.token_hash === host.token_hash));
}

/** Pure inactive classifier; the caller supplies actual rule results from one coherent snapshot. */
export async function classifyNormalAutomaticDrawObligation(
  input: NormalAutomaticDrawClassificationInput,
): Promise<BotNormalAutomaticDrawObligation | null> {
  if (!input || typeof input !== "object" || !input.snapshot || typeof input.snapshot !== "object") return null;
  const { snapshot } = input;
  const { room, players } = snapshot;
  const protocol = snapshot.protocol;
  if (!protocol || !room || !Array.isArray(players) || !Array.isArray(snapshot.submissions)
    || !Array.isArray(snapshot.work) || !Number.isSafeInteger(snapshot.scratchCount)) return null;
  const control = protocol.kind === "protected" ? protocol.control : null;
  if (!control || !isCanonicalControl(control)
    || room.write_protocol !== 1 || control.protocol !== 1 || control.lifecycle !== "active"
    || control.scheduler_initialized !== 1 || control.room_uuid !== room.id
    || room.status !== "playing" || typeof room.code !== "string" || room.code.length === 0
    || !UUID.test(room.id) || !NORMAL_DRAW_PHASES.has(room.phase ?? "")
    || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 0
    || typeof room.turn_seat !== "number" || !Number.isSafeInteger(room.turn_seat) || room.turn_seat < 0
    || !Number.isSafeInteger(control.scheduling_revision)
    || control.reserved_high !== control.sealed_through || control.sealed_through !== control.acked_through
    || room.pending_json !== null || room.shared_response_commit_id !== null || room.causal_envelope_json !== null
    || snapshot.submissions.length !== 0 || snapshot.scratchCount !== 0
    || input.playingStateIssue !== null || input.judgementZoneValid !== true
    || input.delayedJudgementPresent !== false || input.hiddenCheckpointPresent !== false
    || input.hiddenWindowPresent !== false || input.heldStatePresent !== false
    || input.unresolvedContinuation !== false || input.unresolvedUpstreamWrite !== false
    || !Array.isArray(input.effectiveDrawPhaseOptions) || input.effectiveDrawPhaseOptions.length !== 0
    || !input.currentAction || input.currentAction.kind !== "turn"
    || !Array.isArray(input.currentAction.legalActions) || !input.currentAction.legalActions.includes("draw")
    || typeof input.currentAction.actionRevision !== "string" || !input.currentAction.actionRevision
    || input.currentAction.actionRevision.length > 512
    || !Number.isSafeInteger(room.max_players) || room.max_players < 4
    || players.length < 4 || players.length > Math.min(room.max_players, 6)
    || players.some((player) => !player || player.room_id !== room.id || typeof player.id !== "string" || !UUID.test(player.id)
      || !Number.isSafeInteger(player.seat) || player.seat < 0 || player.seat >= room.max_players)
    || new Set(players.map((player) => player.id)).size !== players.length
    || new Set(players.map((player) => player.seat)).size !== players.length
    || snapshot.work.some((work) => !work || work.room_id !== room.id || !TERMINAL_WORK.has(work.status))) return null;

  const currentOwners = players.filter((player) => player.seat === room.turn_seat && player.alive === 1 && player.hp !== null && player.hp > 0);
  if (currentOwners.length !== 1) return null;
  const actor = currentOwners[0];
  if (input.currentAction.actorId !== actor.id || actor.seat < 0
    || actor.controller_type === "bot" || actor.is_test_player === 1 && actor.controller_type !== "test") return null;

  if (room.test_room === 0) {
    if (actor.controller_type !== "human" || actor.is_test_player !== 0) return null;
  } else if (room.test_room === 1) {
    if (!validHostControlledTestRoster(snapshot)
      || actor.controller_type === "test" && actor.is_test_player !== 1
      || actor.controller_type === "human" && (actor.id !== room.host_player_id || actor.is_test_player !== 0)
      || actor.controller_type !== "human" && actor.controller_type !== "test") return null;
  } else return null;

  const scheduler = snapshot.scheduler;
  if (scheduler && (scheduler.room_id !== room.id || !Number.isSafeInteger(scheduler.lease_until)
    || scheduler.lease_until !== 0 || scheduler.lease_token !== null)) return null;

  const phase = room.phase as BotNormalAutomaticDrawObligation["phase"];
  const tuple = JSON.stringify([
    "normal_automatic_draw", room.id, room.turn_epoch, room.turn_seat, actor.id,
    input.currentAction.actionRevision, phase,
  ]);
  try {
    if (!globalThis.crypto?.subtle) return null;
    const bytes = new TextEncoder().encode(tuple);
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
    const checkpointRef = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return {
      kind: "server_immediate",
      operation: "normal_automatic_draw",
      roomUuid: room.id,
      turnEpoch: room.turn_epoch,
      turnSeat: room.turn_seat,
      actorId: actor.id,
      actionRevision: input.currentAction.actionRevision,
      phase,
      observedS: control.scheduling_revision,
      checkpointRef,
    };
  } catch {
    return null;
  }
}

/** The sole no-Work continuation admitted by the paid Second Wind proof. */
export type PaidPhaseResumeObligation = {
  kind: "server_immediate";
  operation: "phase_resume";
  roomUuid: string;
  turnEpoch: number;
  turnSeat: number;
  actorId: string;
  actionRevision: string;
  phase: "play" | "play-struck";
  observedS: number;
  observedP: number;
  checkpointId: string;
  paidEventId: string;
  checkpointRef: string;
};

export async function classifyPaidPhaseResume(snapshot: CanonicalSnapshot): Promise<PaidPhaseResumeObligation | null> {
  const input = bindCanonicalPhaseResume(snapshot);
  if (!input || snapshot.protocol.kind !== "protected") return null;
  const { room, players, protocol } = snapshot;
  const sha = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(value))), (byte) => byte.toString(16).padStart(2, "0")).join("");
  // Match the existing private ActionRevision inputs without retaining pending bytes in the scheduler.
  const [pending, skills, hands] = await Promise.all([
    sha(room.pending_json ?? ""), sha(room.skill_state_json ?? ""),
    sha(players.map((player) => `${player.id}:${player.hand_json ?? "[]"}`).join("|")),
  ]);
  const actionRevision = [room.status, room.phase ?? "", room.turn_epoch, input.actorId, pending, skills, hands].join("|");
  const checkpointRef = await sha(JSON.stringify(["phase_resume", room.id, input.checkpointId, input.paidEventId,
    input.turnEpoch, input.turnSeat, input.actorId, actionRevision, input.phase]));
  return { kind: "server_immediate", operation: "phase_resume", roomUuid: room.id,
    turnEpoch: input.turnEpoch, turnSeat: input.turnSeat, actorId: input.actorId, actionRevision,
    phase: input.phase, observedS: protocol.control.scheduling_revision,
    observedP: protocol.control.projection_revision, checkpointId: input.checkpointId,
    paidEventId: input.paidEventId, checkpointRef };
}

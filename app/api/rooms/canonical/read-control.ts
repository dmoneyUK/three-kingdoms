import { isCanonicalControl, type CanonicalControlRow } from "./contracts";
import type { Control, ReadControlRow } from "./types";

const READ_CONTROL_SQL = `SELECT r.id AS room_uuid,r.write_protocol AS room_protocol,c.protocol AS control_protocol,
 c.lifecycle,c.projection_revision,
 CASE WHEN EXISTS(SELECT 1 FROM canonical_tx_step x WHERE x.room_uuid=r.id) THEN 1 ELSE 0 END AS invalid_scope
FROM rooms r LEFT JOIN canonical_room_control c ON c.room_uuid=r.id
WHERE r.code=? AND (? IS NULL OR r.id=?);`;

// Only the full authorized read requests this additional, same-batch evidence.
const READ_CONTROL_EVIDENCE_SQL = `SELECT r.id AS room_uuid,r.write_protocol AS room_protocol,c.protocol AS control_protocol,
 c.room_uuid AS canonical_room_uuid,c.lifecycle,c.scheduler_initialized,c.scheduling_revision,c.projection_revision,
 c.reserved_high,c.sealed_through,c.acked_through,
 CASE WHEN EXISTS(SELECT 1 FROM canonical_tx_step x WHERE x.room_uuid=r.id) THEN 1 ELSE 0 END AS invalid_scope,
 CASE WHEN EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id=r.id) THEN 1 ELSE 0 END AS has_work,
 CASE WHEN EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id=r.id) THEN 1 ELSE 0 END AS has_scheduler,
 CASE WHEN EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id=r.id)
   OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id=r.id)
   THEN 1 ELSE 0 END AS has_submissions
FROM rooms r LEFT JOIN canonical_room_control c ON c.room_uuid=r.id
WHERE r.code=? AND (? IS NULL OR r.id=?);`;

export type CanonicalReadEvidence = {
  control: CanonicalControlRow;
  hasWork: boolean;
  hasScheduler: boolean;
  hasScratch: boolean;
  hasSubmissions: boolean;
};

export function canonicalReadEvidence(rows: readonly ReadControlRow[], roomUuid: string): CanonicalReadEvidence | null {
  if (rows.length !== 1) return null;
  const row = rows[0] as ReadControlRow & Record<string, unknown>;
  if (row.room_uuid !== roomUuid || row.canonical_room_uuid !== roomUuid || row.room_protocol !== 1
    || row.control_protocol !== 1 || row.lifecycle !== "active" || row.invalid_scope !== 0
    || row.has_work !== 0 || row.has_scheduler !== 0
    || (row.has_submissions !== 0 && row.has_submissions !== 1)) return null;
  const control: CanonicalControlRow = {
    room_uuid: roomUuid, protocol: row.control_protocol, lifecycle: row.lifecycle,
    scheduler_initialized: row.scheduler_initialized as number, scheduling_revision: row.scheduling_revision as number,
    projection_revision: row.projection_revision!, reserved_high: row.reserved_high as number,
    sealed_through: row.sealed_through as number, acked_through: row.acked_through as number,
  };
  if (!isCanonicalControl(control) || control.scheduler_initialized !== 1) return null;
  return { control, hasWork: false, hasScheduler: false, hasScratch: false, hasSubmissions: row.has_submissions === 1 };
}

/** Prepare the shared P-only control read for composition into an existing D1 batch. */
export function prepareReadControl(
  database: D1Database,
  input: { code: string; expectedRoomId: string | null },
  includeCanonicalEvidence = false,
): D1PreparedStatement {
  return database.prepare(includeCanonicalEvidence ? READ_CONTROL_EVIDENCE_SQL : READ_CONTROL_SQL).bind(input.code, input.expectedRoomId, input.expectedRoomId);
}

/** Classify only the exact legacy and active protocol-1 control shapes. */
export function validateReadControl(rows: readonly ReadControlRow[]): Control {
  if (rows.length === 0) return { kind: "missing" };
  if (rows.length !== 1) return { kind: "invalid_control" };

  const row = rows[0];
  if (!row || typeof row.room_uuid !== "string" || row.room_uuid.length === 0) {
    return { kind: "invalid_control" };
  }

  if (row.room_protocol === 0) {
    if (row.control_protocol === null && row.lifecycle === null
      && row.projection_revision === null && row.invalid_scope === 0) {
      return { kind: "legacy", roomUuid: row.room_uuid, protocol: 0 };
    }
    return { kind: "invalid_control" };
  }

  if (row.room_protocol !== 1) return { kind: "unsupported" };
  if (row.control_protocol !== 1 || row.lifecycle !== "active"
    || typeof row.projection_revision !== "number"
    || !Number.isSafeInteger(row.projection_revision) || row.projection_revision < 0
    || row.invalid_scope !== 0) {
    return { kind: "invalid_control" };
  }

  return {
    kind: "protected",
    roomUuid: row.room_uuid,
    protocol: 1,
    projectionRevision: row.projection_revision,
  };
}

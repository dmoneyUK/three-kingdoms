import type { Control, ReadControlRow } from "./types";

const READ_CONTROL_SQL = `SELECT r.id AS room_uuid,r.write_protocol AS room_protocol,c.protocol AS control_protocol,
 c.lifecycle,c.projection_revision,
 CASE WHEN EXISTS(SELECT 1 FROM canonical_tx_step x WHERE x.room_uuid=r.id) THEN 1 ELSE 0 END AS invalid_scope
FROM rooms r LEFT JOIN canonical_room_control c ON c.room_uuid=r.id
WHERE r.code=? AND (? IS NULL OR r.id=?);`;

/** Prepare the shared P-only control read for composition into an existing D1 batch. */
export function prepareReadControl(
  database: D1Database,
  input: { code: string; expectedRoomId?: string | null },
): D1PreparedStatement {
  const expectedRoomId = input.expectedRoomId ?? null;
  return database.prepare(READ_CONTROL_SQL).bind(input.code, expectedRoomId, expectedRoomId);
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

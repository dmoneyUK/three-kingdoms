import { isCanonicalControl, type CanonicalBlockReason, type CanonicalControlRow, type CanonicalProtocol, type CanonicalRoomRow } from "./contracts";

/** Only an in-process test entry plus the local capability can admit a protected room. */
export function allowsLocalProtectedLobbyTest(capability: unknown, trustedInvocation: boolean): boolean {
  return capability === "1" && trustedInvocation;
}

const CANONICAL_SCHEMA_OBJECTS: Readonly<Record<string, string>> = {
  canonical_room_control: "table",
  canonical_tx_step: "table",
  canonical_write_permit: "table",
  canonical_one_scope: "index",
  canonical_write_permit_room_mutation_unique: "index",
  canonical_protected_uuid: "view",
  canonical_game_scope: "view",
  canonical_bootstrap_scope: "view",
  canonical_heartbeat_scope: "view",
  canonical_rooms_insert_guard: "trigger",
  canonical_rooms_update_guard: "trigger",
  canonical_rooms_delete_guard: "trigger",
  canonical_players_insert_guard: "trigger",
  canonical_players_update_guard: "trigger",
  canonical_players_delete_guard: "trigger",
  canonical_negation_window_submissions_insert_guard: "trigger",
  canonical_negation_window_submissions_update_guard: "trigger",
  canonical_negation_window_submissions_delete_guard: "trigger",
  canonical_shared_response_window_submissions_insert_guard: "trigger",
  canonical_shared_response_window_submissions_update_guard: "trigger",
  canonical_shared_response_window_submissions_delete_guard: "trigger",
};

type SchemaObjectRow = { type: string; name: string; sql: string | null };
export type CanonicalSchemaResult = { kind: "valid" } | { kind: "blocked"; reason: "schema_unavailable" };

/** Verifies the inactive migration objects and required room protocol column without mutating data. */
export async function validateCanonicalSchema(database: D1Database): Promise<CanonicalSchemaResult> {
  try {
    const names = Object.keys(CANONICAL_SCHEMA_OBJECTS);
    const placeholders = names.map((_, index) => `?${index + 1}`).join(", ");
    const results = await database.batch([
      database.prepare(`SELECT type, name, sql FROM sqlite_master WHERE name IN (${placeholders})`).bind(...names),
      database.prepare("SELECT write_protocol FROM rooms LIMIT 0"),
    ]);
    const rows = results[0]?.results as SchemaObjectRow[] | undefined;
    const found = new Map((rows ?? []).map((row) => [row.name, row]));
    if (found.size !== names.length || names.some((name) => found.get(name)?.type !== CANONICAL_SCHEMA_OBJECTS[name])) {
      return { kind: "blocked", reason: "schema_unavailable" };
    }
    const requiredSqlFragments: Readonly<Record<string, readonly string[]>> = {
      canonical_room_control: ["protocol_check", "outstanding_window_check", "bootstrap_check"],
      canonical_tx_step: ["primary key", "ok_check"],
      canonical_write_permit: ["sequence_check", "intent_digest_check", "terminal_fields_check"],
      canonical_game_scope: ["state='registered'", "sequence<=c.reserved_high"],
      canonical_bootstrap_scope: ["lifecycle='bootstrap'", "value=2"],
      canonical_rooms_insert_guard: ["canonical_bootstrap_scope"],
      canonical_rooms_update_guard: ["canonical_game_scope"],
      canonical_rooms_delete_guard: ["canonical_protected_uuid"],
      canonical_players_insert_guard: ["canonical_game_scope", "canonical_bootstrap_scope"],
      canonical_players_update_guard: ["canonical_game_scope"],
      canonical_players_delete_guard: ["canonical_game_scope"],
      canonical_negation_window_submissions_insert_guard: ["canonical_game_scope"],
      canonical_negation_window_submissions_update_guard: ["canonical_protected_uuid"],
      canonical_negation_window_submissions_delete_guard: ["canonical_game_scope"],
      canonical_shared_response_window_submissions_insert_guard: ["canonical_game_scope"],
      canonical_shared_response_window_submissions_update_guard: ["canonical_protected_uuid"],
      canonical_shared_response_window_submissions_delete_guard: ["canonical_game_scope"],
    };
    for (const [name, fragments] of Object.entries(requiredSqlFragments)) {
      const source = found.get(name)?.sql?.toLowerCase().replaceAll(/\s+/g, " ") ?? "";
      if (!fragments.every((fragment) => source.includes(fragment.toLowerCase()))) {
        return { kind: "blocked", reason: "schema_unavailable" };
      }
    }
    return { kind: "valid" };
  } catch {
    return { kind: "blocked", reason: "schema_unavailable" };
  }
}

/** Resolve the explicit post-migration protocol bit; missing schema never falls back to legacy. */
export function detectCanonicalProtocol(
  room: Pick<CanonicalRoomRow, "write_protocol"> | null,
  control: CanonicalControlRow | null,
): CanonicalProtocol {
  if (!room) return { kind: "missing" };
  if (room.write_protocol === 0) {
    return control === null ? { kind: "legacy" } : { kind: "blocked", reason: "protocol_mismatch" };
  }
  if (room.write_protocol !== 1) return { kind: "blocked", reason: "protocol_mismatch" };
  if (!control) return { kind: "blocked", reason: "control_missing" };
  if (!isCanonicalControl(control) || control.lifecycle !== "active") {
    return { kind: "blocked", reason: "control_invalid" };
  }
  return { kind: "protected", control };
}

export function schemaFailureReason(error: unknown): CanonicalBlockReason {
  const message = error instanceof Error ? error.message : "";
  return /no such column|no such table|has no column/i.test(message) ? "schema_unavailable" : "snapshot_invalid";
}

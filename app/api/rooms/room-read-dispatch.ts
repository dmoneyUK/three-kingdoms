type LegacyRead = Readonly<{ kind: "legacy"; roomUuid: string; protocol: 0 }>;
type UnselectedRead = Readonly<{ kind: "unselected"; roomUuid: string }>;
type TerminalRead = Readonly<{ kind: "missing" | "denied" | "unavailable" }>;
type ProjectedRead<T> = Readonly<{ kind: "projected"; response: T }>;
type LegacyLive<T> = Readonly<{ legacy: () => Promise<T>; read?: never }>;

type SchemaCapability = "protocol_aware" | "legacy_only";
type ScopeWithViewer = Readonly<{
  code: string;
  requestedViewerId: string | null;
  variant: Readonly<{ schemaCapability: SchemaCapability }>;
}>;
type TrustedContext = Readonly<{ schemaCapability: SchemaCapability }>;
type LegacyDatabase = Pick<D1Database, "prepare">;
type ReadInput<Scope extends ScopeWithViewer, Selector> = Omit<Scope, "requestedViewerId"> & (
  | Readonly<{ requestedViewerId: string; selection: "explicit" }>
  | Readonly<{ requestedViewerId: null; selection: "implicit"; selectActionOwner: Selector }>
);
type Controlled<Primitives, Selector, Context, Scope extends ScopeWithViewer, T> = Readonly<{
  createSelector: (primitives: Primitives) => Selector;
  scope: Scope;
  read: (input: ReadInput<Scope, Selector>, selector: Selector) => Promise<UnselectedRead | LegacyRead | TerminalRead | ProjectedRead<T>>;
  context: Context;
}>;

async function revalidateLegacyRoom(database: LegacyDatabase, read: LegacyRead, scope: ScopeWithViewer, context: TrustedContext) {
  const values = [read.roomUuid, scope.code];
  if (context.schemaCapability === "legacy_only") {
    // Only the server's explicitly established pre-schema capability permits this query.
    const row = await database.prepare("SELECT id AS room_uuid FROM rooms WHERE id = ? AND code = ?")
      .bind(...values).first<{ room_uuid: string }>();
    return row ? { roomUuid: row.room_uuid, protocol: 0 } : null;
  }
  if (context.schemaCapability !== "protocol_aware") throw new Error("Invalid schema capability");
  const row = await database.prepare(`SELECT r.id AS room_uuid, r.write_protocol, c.room_uuid AS control_room_uuid
    FROM rooms r LEFT JOIN canonical_room_control c ON c.room_uuid = r.id WHERE r.id = ? AND r.code = ?`)
    .bind(...values).first<{ room_uuid: string; write_protocol: number; control_room_uuid: string | null }>();
  return row ? { roomUuid: row.room_uuid, protocol: row.write_protocol === 0 && row.control_room_uuid === null ? 0 : 1 } : null;
}

/** Bind route-local pure primitives without importing or activating the UX reader. */
export function createRoomReadDispatch<Primitives, Selector, Context extends TrustedContext, T>(
  primitives: Primitives,
  terminal: (status: 403 | 404 | 503) => T,
  getDatabase: () => LegacyDatabase,
  guardLegacy: (read: LegacyRead, selector: Selector, context: Context) => Promise<T>,
  readUnselected: (read: UnselectedRead, context: Context) => Promise<T>,
) {
  function dispatch(deps: LegacyLive<T>): Promise<T>;
  function dispatch<Scope extends ScopeWithViewer>(deps: Controlled<Primitives, Selector, Context, Scope, T>): Promise<T>;
  async function dispatch<Scope extends ScopeWithViewer>(
    deps: LegacyLive<T> | Controlled<Primitives, Selector, Context, Scope, T>,
  ): Promise<T> {
    if (!deps.read) return deps.legacy();
    const capability = deps.context.schemaCapability;
    if ((capability !== "protocol_aware" && capability !== "legacy_only")
      || deps.scope.variant.schemaCapability !== capability) return terminal(503);
    const selector = deps.createSelector(primitives);
    const { requestedViewerId, ...scope } = deps.scope;
    const input = requestedViewerId === null
      ? { ...scope, requestedViewerId: null, selection: "implicit" as const, selectActionOwner: selector }
      : { ...scope, requestedViewerId, selection: "explicit" as const };
    let result: UnselectedRead | LegacyRead | TerminalRead | ProjectedRead<T>;
    try {
      result = await deps.read(input, selector);
    } catch {
      return terminal(503);
    }
    switch (result.kind) {
      case "missing": return terminal(404);
      case "denied": return terminal(403);
      case "unavailable": return terminal(503);
      case "projected": return result.response;
      case "unselected": return result.roomUuid ? readUnselected(result, deps.context) : terminal(503);
      case "legacy": {
        if (result.protocol !== 0 || !result.roomUuid) return terminal(503);
        let current: Awaited<ReturnType<typeof revalidateLegacyRoom>>;
        try {
          current = await revalidateLegacyRoom(getDatabase(), result, deps.scope, deps.context);
        } catch {
          return terminal(503);
        }
        if (!current || current.roomUuid !== result.roomUuid) return terminal(404);
        if (current.protocol !== 0) return terminal(503);
        return guardLegacy(result, selector, deps.context);
      }
    }
  }
  return dispatch;
}

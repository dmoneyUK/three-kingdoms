type ProtectedRead = Readonly<{ kind: "protected"; selection: "resolved" | "deferred_auto" }>;
type LegacyRead = Readonly<{ kind: "legacy"; roomUuid: string; protocol: 0 }>;
type TerminalRead = Readonly<{ kind: "missing" | "denied" | "unavailable" }>;
type LegacyLive<T> = Readonly<{ legacy: () => Promise<T>; read?: never }>;

type ScopeWithViewer = Readonly<{ requestedViewerId: string | null }>;
type ReadInput<Scope extends ScopeWithViewer, Selector> = Omit<Scope, "requestedViewerId"> & (
  | Readonly<{ requestedViewerId: string; selection: "explicit" }>
  | Readonly<{ requestedViewerId: null; selection: "implicit"; selectActionOwner: Selector }>
);
type Controlled<Primitives, Selector, Context, P extends ProtectedRead, Scope extends ScopeWithViewer> = Readonly<{
  createSelector: (primitives: Primitives) => Selector;
  scope: Scope;
  read: (input: ReadInput<Scope, Selector>) => Promise<P | LegacyRead | TerminalRead>;
  context: Context;
}>;

/** Bind route-local pure primitives without importing or activating the UX reader. */
export function createRoomReadDispatch<Primitives, P extends ProtectedRead, Selector, Context, T>(
  primitives: Primitives,
  project: (read: P, selector: Selector, context: Context) => Promise<T>,
  terminal: (status: 403 | 404 | 503) => T,
  revalidateLegacy: (read: LegacyRead, context: Context) => Promise<Readonly<{ roomUuid: string; protocol: number }> | null>,
  guardLegacy: (read: LegacyRead, selector: Selector, context: Context) => Promise<T>,
) {
  function dispatch(deps: LegacyLive<T>): Promise<T>;
  function dispatch<Scope extends ScopeWithViewer>(deps: Controlled<Primitives, Selector, Context, P, Scope>): Promise<T>;
  async function dispatch<Scope extends ScopeWithViewer>(
    deps: LegacyLive<T> | Controlled<Primitives, Selector, Context, P, Scope>,
  ): Promise<T> {
    if (!deps.read) return deps.legacy();
    const selector = deps.createSelector(primitives);
    const { requestedViewerId, ...scope } = deps.scope;
    const input = requestedViewerId === null
      ? { ...scope, requestedViewerId: null, selection: "implicit" as const, selectActionOwner: selector }
      : { ...scope, requestedViewerId, selection: "explicit" as const };
    let result: P | LegacyRead | TerminalRead;
    try {
      result = await deps.read(input);
    } catch {
      return terminal(503);
    }
    switch (result.kind) {
      case "missing": return terminal(404);
      case "denied": return terminal(403);
      case "unavailable": return terminal(503);
      case "protected": return project(result, selector, deps.context);
      case "legacy": {
        if (result.protocol !== 0 || !result.roomUuid) return terminal(503);
        let current: Awaited<ReturnType<typeof revalidateLegacy>>;
        try {
          current = await revalidateLegacy(result, deps.context);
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

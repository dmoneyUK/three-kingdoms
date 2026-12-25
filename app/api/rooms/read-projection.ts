type ProjectionRecord = Record<string, unknown>;

export type ViewerProjectionScope = Readonly<{
  roomUuid: string;
  viewerId: string;
  hostId: string;
  isTestController: boolean;
  controllerOnly: boolean;
  sessionPlayerIds: readonly string[];
}>;

export function createViewerProjectionScope(input: ViewerProjectionScope | null): ViewerProjectionScope | null {
  if (!input || !input.roomUuid || !input.viewerId || !input.hostId
    || typeof input.roomUuid !== "string" || typeof input.viewerId !== "string" || typeof input.hostId !== "string"
    || typeof input.isTestController !== "boolean" || typeof input.controllerOnly !== "boolean"
    || !Array.isArray(input.sessionPlayerIds)
    || input.sessionPlayerIds.some((id) => typeof id !== "string" || !id)) return null;
  const sessionPlayerIds = Object.freeze([...new Set(input.sessionPlayerIds)].sort());
  if (!sessionPlayerIds.includes(input.viewerId)) return null;
  return Object.freeze({ roomUuid: input.roomUuid, viewerId: input.viewerId, hostId: input.hostId,
    isTestController: input.isTestController, controllerOnly: input.controllerOnly, sessionPlayerIds });
}

export type ViewerProjectionOverlay = Readonly<{
  scope: ViewerProjectionScope;
  roomStatus: string;
  actionPlayerId: string | null;
  controlledPlayerIds: readonly string[];
  roster: readonly Readonly<{ playerId: string; seat: number; connectedAt: number }>[];
  latestBotWorkStatus: ReadonlyMap<string, string>;
}>;

export type ViewerProjectionCore = ProjectionRecord & {
  players: ProjectionRecord[];
};

export type ViewerProjectionSplit<T extends ProjectionRecord> =
  | Readonly<{ kind: "bypass"; dto: T }>
  | Readonly<{ kind: "viewer_core"; viewerCore: ViewerProjectionCore; scope: ViewerProjectionScope }>;

export type ViewerProjectionAssembly<T extends ProjectionRecord> =
  | Readonly<{ kind: "assembled"; dto: T }>
  | Readonly<{ kind: "scope_mismatch" }>;

const TOP_LEVEL_FIELDS = new Set([
  "serverNow", "code", "status", "maxPlayers", "isTestController", "isTestRoom", "botDemoEnabled",
  "testHandPreset", "responseCountdownVisibleAt", "actionRevision", "causalEnvelope", "pending",
  "currentAction", "presentationSnapshot", "publicDiscardHandoff", "isHost", "meId", "myRole",
  "myHeroOptions", "turnSeat", "phase", "deckCount", "discardTop", "log", "timeline",
  "publicPresentationTimeline", "publicPresentationTurn", "presentationV2", "privateStealResult",
  "privateStealParticipantResult", "myHand", "isMyTurn", "actionPlayerId", "actionReason", "isMyAction",
  "pendingAttack", "pendingFrostSword", "pendingGreenDragon", "pendingRockCleaving", "pendingDuel",
  "pendingGroup", "pendingNegation", "pendingHarvest", "publicHarvestPool", "pendingTargetCard",
  "pendingBorrowedSword", "pendingDying", "players",
]);

const PLAYER_FIELD_ORDER = [
  "id", "name", "seat", "hero", "generalReady", "ready", "hp", "maxHp", "alive", "connected",
  "handCount", "handCards", "judgementCards", "equipmentCards", "attackRange", "distance", "isHost",
  "isTestPlayer", "isBot", "botStatus", "role",
] as const;

const PLAYER_FIELDS = new Set(PLAYER_FIELD_ORDER);
const CONTROLLED_FIELDS = new Set(["scope", "roomStatus", "actionPlayerId", "controlledPlayerIds", "roster", "latestBotWorkStatus"]);
const ROSTER_FIELDS = new Set(["playerId", "seat", "connectedAt"]);

export function hasPrivateProofCandidate(log: readonly string[]) {
  return log.some((entry) => {
    if (typeof entry !== "string" || !entry.startsWith("@card:")) return false;
    try {
      const value: unknown = JSON.parse(entry.slice(6));
      return isRecord(value) && (Object.hasOwn(value, "privateStealResult")
        || Object.hasOwn(value, "privateStealParticipantResult"));
    } catch {
      // A malformed card record cannot prove that it has no private candidate.
      return true;
    }
  });
}

function isRecord(value: unknown): value is ProjectionRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isJsonSerializable(value: unknown) {
  try {
    return typeof JSON.stringify(value) === "string";
  } catch {
    return false;
  }
}

function hasOnlyFields(value: ProjectionRecord, fields: ReadonlySet<string>) {
  return Object.keys(value).every((key) => fields.has(key));
}

function validOverlay(value: unknown): value is ViewerProjectionOverlay {
  if (!isRecord(value) || !hasOnlyFields(value, CONTROLLED_FIELDS)
    || typeof value.roomStatus !== "string"
    || value.actionPlayerId !== null && typeof value.actionPlayerId !== "string"
    || !Array.isArray(value.controlledPlayerIds)
    || value.controlledPlayerIds.some((playerId) => typeof playerId !== "string")
    || new Set(value.controlledPlayerIds).size !== value.controlledPlayerIds.length
    || !Array.isArray(value.roster)
    || !(value.latestBotWorkStatus instanceof Map)) return false;

  const seen = new Set<string>();
  for (const row of value.roster) {
    if (!isRecord(row) || !hasOnlyFields(row, ROSTER_FIELDS)
      || typeof row.playerId !== "string" || !row.playerId || seen.has(row.playerId)
      || !Number.isSafeInteger(row.seat) || !Number.isFinite(row.connectedAt)) return false;
    seen.add(row.playerId);
  }
  return true;
}

function botStatusFor(player: ProjectionRecord, overlay: ViewerProjectionOverlay) {
  if (player.isBot !== true || overlay.roomStatus === "lobby" || overlay.roomStatus === "finished") return null;
  const latestStatus = overlay.latestBotWorkStatus.get(player.id as string);
  if (latestStatus === "unsupported") return "unsupported";
  if (latestStatus === "failed") return "error";
  if (latestStatus === "pending" || latestStatus === "claimed" || overlay.actionPlayerId === player.id) return "thinking";
  return "waiting_for_human";
}

export function splitViewerProjection<T extends ProjectionRecord>(
  freshDto: T,
  eligible: boolean,
  scope: ViewerProjectionScope | null,
): ViewerProjectionSplit<T> {
  const bypass = (): ViewerProjectionSplit<T> => ({ kind: "bypass", dto: freshDto });
  if (!eligible || !scope || !isRecord(freshDto) || !isJsonSerializable(freshDto)
    || !hasOnlyFields(freshDto, TOP_LEVEL_FIELDS)
    || !Number.isFinite(freshDto.serverNow)
    || !Array.isArray(freshDto.players)) return bypass();

  // A non-null private proof result is never admitted to a viewer core. The
  // route normally bypasses before this seam whenever any proof candidate is
  // present, including candidates that do not become a visible result.
  if (freshDto.privateStealResult != null || freshDto.privateStealParticipantResult != null) return bypass();

  const players: ProjectionRecord[] = [];
  for (const value of freshDto.players) {
    if (!isRecord(value) || !hasOnlyFields(value, PLAYER_FIELDS)
      || typeof value.id !== "string" || !value.id
      || !Number.isSafeInteger(value.seat)
      || typeof value.alive !== "boolean"
      || typeof value.isBot !== "boolean"
      || typeof value.connected !== "boolean"
      || value.botStatus !== null && typeof value.botStatus !== "string") return bypass();
    const playerCore: ProjectionRecord = {};
    for (const [key, field] of Object.entries(value)) {
      if (key !== "connected" && key !== "botStatus") playerCore[key] = field;
    }
    players.push(playerCore);
  }

  const viewerCore: ProjectionRecord = {};
  for (const [key, value] of Object.entries(freshDto)) {
    if (key !== "serverNow" && key !== "players") viewerCore[key] = value;
  }
  viewerCore.players = players;
  return { kind: "viewer_core", viewerCore, scope };
}

export function assembleViewerProjection<T extends ProjectionRecord>(
  split: Extract<ViewerProjectionSplit<T>, { kind: "viewer_core" }>,
  overlay: ViewerProjectionOverlay,
  serverNow: number,
): ViewerProjectionAssembly<T> {
  if (!split || split.kind !== "viewer_core" || !split.scope || !overlay || split.scope !== overlay.scope) return { kind: "scope_mismatch" };
  const { viewerCore, scope } = split;
  if (!isRecord(viewerCore) || !hasOnlyFields(viewerCore, TOP_LEVEL_FIELDS)
    || Object.hasOwn(viewerCore, "serverNow")
    || !Array.isArray(viewerCore.players)
    || !Number.isFinite(serverNow)
    || !validOverlay(overlay)
    || viewerCore.meId !== scope.viewerId || viewerCore.isTestController !== scope.isTestController
    || viewerCore.isHost !== (scope.viewerId === scope.hostId)
    || viewerCore.status !== overlay.roomStatus || viewerCore.actionPlayerId !== overlay.actionPlayerId
    || overlay.controlledPlayerIds.length !== scope.sessionPlayerIds.length
    || !scope.sessionPlayerIds.every((id) => overlay.controlledPlayerIds.includes(id))
    || viewerCore.players.length !== overlay.roster.length) return { kind: "scope_mismatch" };

  const rosterIds = new Set<string>();
  for (let index = 0; index < viewerCore.players.length; index++) {
    const player = viewerCore.players[index];
    const current = overlay.roster[index];
    if (!isRecord(player) || !hasOnlyFields(player, PLAYER_FIELDS)
      || Object.hasOwn(player, "connected") || Object.hasOwn(player, "botStatus")
      || typeof player.id !== "string" || !Number.isSafeInteger(player.seat)
      || typeof player.alive !== "boolean" || typeof player.isBot !== "boolean"
      || !current || player.id !== current.playerId || player.seat !== current.seat
      || rosterIds.has(current.playerId)) return { kind: "scope_mismatch" };
    rosterIds.add(current.playerId);
  }

  const controlled = new Set(overlay.controlledPlayerIds);
  const players = viewerCore.players.map((player, index) => {
    const current = overlay.roster[index];
    const assembled: ProjectionRecord = {};
    for (const key of PLAYER_FIELD_ORDER) {
      if (key === "connected") {
        assembled.connected = controlled.has(current.playerId) || serverNow - current.connectedAt < 90_000;
      } else if (key === "botStatus") {
        assembled.botStatus = botStatusFor(player, overlay);
      } else if (Object.hasOwn(player, key)) {
        assembled[key] = player[key];
      }
    }
    return assembled;
  });

  const dto = { serverNow, ...viewerCore, players } as T;
  return { kind: "assembled", dto };
}

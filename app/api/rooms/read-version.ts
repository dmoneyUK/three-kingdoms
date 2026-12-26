import type { RoomReadSnapshot } from "./read-snapshot";
import type { ViewerCoreCache, ViewerCoreKey } from "./projection-cache";

/** The caller owns the one per-isolate cache. Readers never create one. */
export type ProjectionCacheAccess = Pick<ViewerCoreCache, "get" | "reserve" | "publish" | "abort">;

/** Only current, resolved and explicitly eligible reader metadata can name a core. */
export function viewerCoreKeyForRead(metadata: ProtectedReadMetadata): ViewerCoreKey | null {
  if (metadata.selection !== "resolved" || !metadata.eligible) return null;
  const grant = metadata.currentGrant;
  if (grant.kind !== "member" || grant.visibilityClass !== "seated_private"
    || !metadata.effectiveViewerId || grant.viewerId !== metadata.effectiveViewerId
    || grant.controlledSeatIds.length !== 1 || grant.controlledSeatIds[0] !== grant.viewerId
    || !grant.hostId || metadata.fence.protocol !== 1
    || !Number.isSafeInteger(metadata.fence.projectionRevision) || metadata.fence.projectionRevision < 0) return null;
  return {
    roomUuid: metadata.fence.roomUuid,
    protocol: metadata.fence.protocol,
    projectionRevision: metadata.fence.projectionRevision,
    effectiveViewerId: metadata.effectiveViewerId,
    visibilityScope: JSON.stringify([grant.kind, grant.hostId, grant.controlledSeatIds, grant.viewerId, grant.visibilityClass]),
    projectionSchemaVersion: metadata.projectionSchemaVersion,
    projectionMode: metadata.projectionMode,
    configVariant: metadata.configVariant,
  };
}

export type ReadVariant = Readonly<{
  kind: "ordinary" | "audit" | "observer" | "trace";
  schemaCapability: "protocol_aware" | "legacy_only";
  projectionSchemaVersion: string;
  configVariant: string;
}>;

export type ReadScope = Readonly<{
  code: string;
  expectedRoomId: string | null;
  credentialHash: string;
  requestedViewerId: string | null;
  variant: ReadVariant;
}>;

export type ReadFence = Readonly<{
  roomUuid: string;
  protocol: 1;
  projectionRevision: number;
}>;

export type GrantEnvelope = Readonly<{
  kind: "member" | "test_controller";
  hostId: string;
  controlledSeatIds: readonly string[];
  visibilityClass: "seated_private" | "controller_public";
}>;

export type CurrentGrant = GrantEnvelope & Readonly<{ viewerId: string }>;

export type DeferredAutoGrant = GrantEnvelope & Readonly<{
  kind: "test_controller";
  visibilityClass: "seated_private";
}>;

export type BotWorkStatus =
  | "pending" | "claimed" | "consumed" | "waiting_for_human"
  | "unsupported" | "stale" | "failed";

export type ReadOverlay = Readonly<{
  roster: readonly Readonly<{
    playerId: string;
    seat: number;
    connectedAt: number;
  }>[];
  latestBotWorkStatus: ReadonlyMap<string, BotWorkStatus>;
}>;

export type ProtectedReadBase = Readonly<{
  kind: "protected";
  fence: ReadFence;
  projectionSchemaVersion: string;
  projectionMode: string;
  configVariant: string;
  overlay: ReadOverlay;
}>;

export type ResolvedReadMetadata = ProtectedReadBase & Readonly<{
  selection: "resolved";
  currentGrant: CurrentGrant;
  effectiveViewerId: string;
  eligible: boolean;
}>;

export type DeferredAutoMetadata = ProtectedReadBase & Readonly<{
  selection: "deferred_auto";
  grant: DeferredAutoGrant;
}>;

export type ProtectedReadMetadata = ResolvedReadMetadata | DeferredAutoMetadata;

export type ProjectionActionFacts = Readonly<{
  actualActionPlayerId: string | null;
  heroSelectionPlayerId: string | null;
  projectedActionPlayerId: string | null;
}>;

export type ProjectionActionResult =
  | Readonly<{ kind: "selected"; facts: ProjectionActionFacts }>
  | Readonly<{ kind: "invalid" }>;

export type ProjectionActionInput<TRoom, TPlayer> = Readonly<{
  room: TRoom;
  projectionPlayers: readonly TPlayer[];
  mode: "protected" | "legacy";
}>;

export type ProjectionActionSelector<TRoom, TPlayer> =
  (input: ProjectionActionInput<TRoom, TPlayer>) => ProjectionActionResult;

export type VersionedReadInput<TRoom, TPlayer> =
  | (ReadScope & Readonly<{ requestedViewerId: string; selection: "explicit" }>)
  | (ReadScope & Readonly<{
    requestedViewerId: null;
    selection: "implicit";
    selectActionOwner: ProjectionActionSelector<TRoom, TPlayer>;
  }>);

/**
 * Compare the identity shared by metadata and full-snapshot reads. The tuple is
 * deliberately secret-free and keeps the grant's canonical seat order intact.
 */
export function protectedReadContextMatches(
  metadata: ProtectedReadMetadata,
  snapshot: ProtectedReadMetadata,
  metadataScope: ReadScope,
  snapshotScope: ReadScope,
): boolean {
  const scopeMatches = metadataScope.code === snapshotScope.code
    && metadataScope.expectedRoomId === snapshotScope.expectedRoomId
    && metadataScope.credentialHash === snapshotScope.credentialHash
    && metadataScope.requestedViewerId === snapshotScope.requestedViewerId
    && metadataScope.variant.kind === snapshotScope.variant.kind
    && metadataScope.variant.schemaCapability === snapshotScope.variant.schemaCapability
    && metadataScope.variant.projectionSchemaVersion === snapshotScope.variant.projectionSchemaVersion
    && metadataScope.variant.configVariant === snapshotScope.variant.configVariant;
  const envelope = (value: ProtectedReadMetadata): GrantEnvelope =>
    value.selection === "resolved" ? value.currentGrant : value.grant;
  const hasCanonicalSeatIds = (value: ProtectedReadMetadata) => {
    const ids = envelope(value).controlledSeatIds;
    return ids.every((id, index) => {
      if (typeof id !== "string" || id.length === 0) return false;
      const previousId = ids[index - 1];
      return index === 0 || typeof previousId === "string" && previousId < id;
    });
  };
  const hasCanonicalRoster = (value: ProtectedReadMetadata) => {
    const playerIds = new Set<string>();
    const seats = new Set<number>();
    let previousSeat = Number.NEGATIVE_INFINITY;
    for (const player of value.overlay.roster) {
      if (typeof player.playerId !== "string" || player.playerId.length === 0
        || !Number.isSafeInteger(player.seat) || player.seat < -1
        || playerIds.has(player.playerId) || seats.has(player.seat) || player.seat <= previousSeat) return false;
      playerIds.add(player.playerId);
      seats.add(player.seat);
      previousSeat = player.seat;
    }
    return true;
  };
  const contextTuple = (value: ProtectedReadMetadata) => [
    value.fence.roomUuid,
    value.fence.protocol,
    value.fence.projectionRevision,
    value.projectionSchemaVersion,
    value.projectionMode,
    value.configVariant,
    value.selection,
    value.overlay.roster.map((player) => [player.playerId, player.seat]),
    value.selection === "resolved"
      ? [value.currentGrant.kind, value.currentGrant.hostId, value.currentGrant.controlledSeatIds,
        value.currentGrant.viewerId, value.currentGrant.visibilityClass, value.effectiveViewerId, value.eligible]
      : [value.grant.kind, value.grant.hostId, value.grant.controlledSeatIds, value.grant.visibilityClass],
  ] as const;

  return scopeMatches && hasCanonicalSeatIds(metadata) && hasCanonicalSeatIds(snapshot)
    && hasCanonicalRoster(metadata) && hasCanonicalRoster(snapshot)
    && JSON.stringify(contextTuple(metadata)) === JSON.stringify(contextTuple(snapshot));
}

export type ProtectedRoomSnapshot<TRoom, TPlayer> =
  | (ResolvedReadMetadata & Readonly<{ snapshot: RoomReadSnapshot<TRoom, TPlayer> }>)
  | (ProtectedReadBase & Readonly<{
    selection: "deferred_auto";
    currentGrant: CurrentGrant;
    effectiveViewerId: string;
    eligible: false;
    actionOwner: ProjectionActionFacts;
    snapshot: RoomReadSnapshot<TRoom, TPlayer>;
  }>);

export type UnresolvedProtectedRoomSnapshot<TRoom, TPlayer> = ProtectedReadMetadata & Readonly<{
  snapshot: RoomReadSnapshot<TRoom, TPlayer>;
}>;

export type LegacyRead = Readonly<{ kind: "legacy"; roomUuid: string; protocol: 0 }>;

export type ReadTerminal =
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "denied" }>
  | Readonly<{ kind: "unsupported" }>
  | Readonly<{ kind: "invalid_control" }>;

export type VersionedMetadataResult = ProtectedReadMetadata | LegacyRead | ReadTerminal;
export type VersionedSnapshotResult<TRoom, TPlayer> = UnresolvedProtectedRoomSnapshot<TRoom, TPlayer> | LegacyRead | ReadTerminal;
export type VersionedRoomResult<TRoom, TPlayer> = ProtectedRoomSnapshot<TRoom, TPlayer> | LegacyRead
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "denied" }>
  | Readonly<{ kind: "unavailable";
    reason: "invalid_control" | "unsupported" | "error" | "retry_exhausted" }>;

export type VersionedRoomRow = {
  id: string;
  code: string;
  host_player_id: string;
  status: string;
  test_room: number;
  test_hand_config_revision: number;
};

export type VersionedPlayerIdentity = {
  id: string;
  room_id: string;
  seat: number;
  connected_at: number;
  controller_type: "human" | "bot" | "test";
  is_test_player: 0 | 1;
  credential_match: 0 | 1;
};

export type GrantResolution =
  | { kind: "ok"; grant: CurrentGrant; effectiveViewerId: string; controllerOnly: boolean; sessionPlayerCount: number }
  | { kind: "deferred_auto"; grant: DeferredAutoGrant; controllerOnly: boolean; sessionPlayerCount: number }
  | { kind: "denied" }
  | { kind: "unsupported" };

type ReadRecord = Record<string, unknown>;

export function isReadRecord(value: unknown): value is ReadRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isTestControllerPlayer(
  player: (Pick<VersionedPlayerIdentity, "seat" | "controller_type"> & { is_test_player: number }) | undefined,
): boolean {
  return Boolean(player && player.seat < 0 && player.controller_type === "test" && player.is_test_player === 1);
}

/** Apply the current WP1 viewer selector to one batch's validated roster. */
export function resolveProtectedGrant(
  room: VersionedRoomRow,
  roster: readonly VersionedPlayerIdentity[],
  scope: ReadScope,
): GrantResolution {
  if (scope.credentialHash.length === 0 || scope.requestedViewerId === "") return { kind: "denied" };
  const sessionPlayers = roster.filter((player) => player.credential_match === 1);
  if (sessionPlayers.length === 0) return { kind: "denied" };

  const host = roster.find((player) => player.id === room.host_player_id);
  const controllerOnly = room.test_room === 1 && isTestControllerPlayer(host);
  const hostAuthenticated = sessionPlayers.some((player) => player.id === room.host_player_id);
  const isTestController = hostAuthenticated && (sessionPlayers.length > 1 || controllerOnly);

  if (isTestController) {
    if (sessionPlayers.some((player) => player.id !== room.host_player_id
      && (player.seat < 0 || player.controller_type !== "test" || player.is_test_player !== 1))) {
      return { kind: "denied" };
    }
    const controlledSeatIds = sessionPlayers.filter((player) => player.seat >= 0)
      .map((player) => player.id).sort();
    if (scope.requestedViewerId !== null) {
      if (!controlledSeatIds.includes(scope.requestedViewerId)) return { kind: "denied" };
      return {
        kind: "ok",
        grant: {
          kind: "test_controller", hostId: room.host_player_id, controlledSeatIds,
          viewerId: scope.requestedViewerId, visibilityClass: "seated_private",
        },
        effectiveViewerId: scope.requestedViewerId,
        controllerOnly,
        sessionPlayerCount: sessionPlayers.length,
      };
    }
    if (controllerOnly && controlledSeatIds.length === 0 && sessionPlayers.length === 1) {
      return {
        kind: "ok",
        grant: {
          kind: "test_controller", hostId: room.host_player_id, controlledSeatIds: [],
          viewerId: room.host_player_id, visibilityClass: "controller_public",
        },
        effectiveViewerId: room.host_player_id,
        controllerOnly,
        sessionPlayerCount: sessionPlayers.length,
      };
    }
    // The legacy implicit Test-controller viewer depends on the coherent full
    // projection action owner. Metadata can carry only this current envelope.
    if (controlledSeatIds.length > 1) {
      return {
        kind: "deferred_auto",
        grant: {
          kind: "test_controller", hostId: room.host_player_id, controlledSeatIds,
          visibilityClass: "seated_private",
        },
        controllerOnly,
        sessionPlayerCount: sessionPlayers.length,
      };
    }
    return controlledSeatIds.length > 0 ? { kind: "unsupported" } : { kind: "denied" };
  }

  const effectiveMember = sessionPlayers[0];
  if (!effectiveMember || effectiveMember.seat < 0
    || effectiveMember.controller_type === "test" && effectiveMember.is_test_player === 1
    || (scope.requestedViewerId !== null && scope.requestedViewerId !== effectiveMember.id)) {
    return { kind: "denied" };
  }
  return {
    kind: "ok",
    grant: {
      kind: "member", hostId: room.host_player_id, controlledSeatIds: [effectiveMember.id],
      viewerId: effectiveMember.id, visibilityClass: "seated_private",
    },
    effectiveViewerId: effectiveMember.id,
    controllerOnly,
    sessionPlayerCount: sessionPlayers.length,
  };
}

function readOverlay(
  roster: readonly VersionedPlayerIdentity[],
  workRows: readonly unknown[],
  controllerOnly: boolean,
): ReadOverlay | null {
  const botIds = new Set(roster.filter((player) => player.seat >= 0
    && player.controller_type === "bot" && player.is_test_player === 0).map((player) => player.id));
  const latestBotWorkStatus = new Map<string, BotWorkStatus>();
  for (const value of workRows) {
    if (!isReadRecord(value) || typeof value.bot_id !== "string" || !botIds.has(value.bot_id)
      || latestBotWorkStatus.has(value.bot_id)
      || !["pending", "claimed", "consumed", "waiting_for_human", "unsupported", "stale", "failed"].includes(String(value.status))) {
      return null;
    }
    latestBotWorkStatus.set(value.bot_id, value.status as BotWorkStatus);
  }
  const projectedRoster = controllerOnly ? roster.filter((player) => player.seat >= 0) : roster;
  return {
    roster: projectedRoster.map((player) => ({ playerId: player.id, seat: player.seat, connectedAt: player.connected_at })),
    latestBotWorkStatus,
  };
}

function projectionMode(room: VersionedRoomRow, roster: readonly VersionedPlayerIdentity[], controllerOnly: boolean): string {
  return JSON.stringify([room.test_room, controllerOnly, roster.map((player) => [player.controller_type, player.is_test_player])]);
}

function eligibleForInitialOptimization(
  scope: ReadScope,
  room: VersionedRoomRow,
  roster: readonly VersionedPlayerIdentity[],
  grant: CurrentGrant,
  controllerOnly: boolean,
  sessionPlayerCount: number,
): boolean {
  return scope.variant.kind === "ordinary"
    && scope.variant.schemaCapability === "protocol_aware"
    && scope.credentialHash.length > 0
    && scope.requestedViewerId !== null && scope.requestedViewerId.length > 0
    && scope.requestedViewerId === grant.viewerId
    && grant.kind === "member" && grant.visibilityClass === "seated_private"
    && grant.controlledSeatIds.length === 1 && sessionPlayerCount === 1
    && room.status === "lobby" && room.test_room === 0 && !controllerOnly
    && roster.some((player) => player.id === grant.viewerId
      && player.controller_type === "human" && player.is_test_player === 0)
    && roster.every((player) => player.is_test_player === 0
      && (player.controller_type === "human" || player.controller_type === "bot"));
}

export function protectedMetadata(
  scope: ReadScope,
  fence: ReadFence,
  room: VersionedRoomRow,
  roster: readonly VersionedPlayerIdentity[],
  workRows: readonly unknown[],
  grant: Exclude<GrantResolution, { kind: "denied" | "unsupported" }>,
): ProtectedReadMetadata | ReadTerminal {
  const overlay = readOverlay(roster, workRows, grant.controllerOnly);
  if (!overlay) return { kind: "invalid_control" };
  const base: ProtectedReadBase = {
    kind: "protected",
    fence,
    projectionSchemaVersion: scope.variant.projectionSchemaVersion,
    projectionMode: projectionMode(room, roster, grant.controllerOnly),
    configVariant: scope.variant.configVariant,
    overlay,
  };
  if (grant.kind === "deferred_auto") return { ...base, selection: "deferred_auto", grant: grant.grant };
  return {
    ...base,
    selection: "resolved",
    currentGrant: grant.grant,
    effectiveViewerId: grant.effectiveViewerId,
    eligible: eligibleForInitialOptimization(scope, room, roster, grant.grant, grant.controllerOnly, grant.sessionPlayerCount),
  };
}

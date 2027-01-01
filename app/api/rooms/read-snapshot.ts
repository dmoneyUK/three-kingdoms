import { canonicalReadEvidence, prepareReadControl, validateReadControl, type CanonicalReadEvidence } from "./canonical/read-control";
import type { Control, ReadControlRow } from "./canonical/types";
import {
  assembleViewerProjection,
  createViewerProjectionScope,
  hasPrivateProofCandidate,
  splitViewerProjection,
  type ViewerProjectionCore,
  type ViewerProjectionOverlay,
} from "./read-projection";
import {
  isReadRecord,
  isTestControllerPlayer,
  protectedMetadata,
  protectedReadContextMatches,
  resolveProtectedGrant,
  viewerCoreKeyForRead,
} from "./read-version";
import type {
  LegacyRead,
  ProjectionActionResult,
  ProjectionActionSelector,
  ProjectionCacheAccess,
  ProtectedRoomSnapshot,
  ReadFence,
  ReadScope,
  ReadTerminal,
  ResolvedReadMetadata,
  VersionedMetadataResult,
  VersionedPlayerIdentity,
  VersionedReadInput,
  VersionedRoomResult,
  VersionedRoomRow,
  VersionedSnapshotResult,
} from "./read-version";

export type {
  BotWorkStatus,
  CurrentGrant,
  DeferredAutoGrant,
  DeferredAutoMetadata,
  GrantEnvelope,
  LegacyRead,
  ProjectionActionFacts,
  ProjectionActionInput,
  ProjectionActionResult,
  ProjectionActionSelector,
  ProtectedReadMetadata,
  ProtectedReadBase,
  ProtectedRoomSnapshot,
  ResolvedReadMetadata,
  ReadFence,
  ReadOverlay,
  ReadScope,
  ReadTerminal,
  ReadVariant,
  VersionedMetadataResult,
  VersionedReadInput,
  VersionedRoomResult,
  VersionedSnapshotResult,
} from "./read-version";

export type ActiveWindowSubmissionRow = {
  kind: "shared_response_window" | "negation_window";
  player_id: string;
  submission_json: string;
};

export type RoomReadSnapshot<TRoom, TPlayer> = {
  room: TRoom;
  players: TPlayer[];
  activeWindowSubmissions: ActiveWindowSubmissionRow[];
  canonicalEvidence?: CanonicalReadEvidence;
};


const ROOM_BY_CODE_SQL = `SELECT * FROM rooms
  WHERE code = ? AND (? IS NULL OR id = ?)`;

const PLAYERS_FOR_ROOM_SQL = `SELECT * FROM players
  WHERE room_id = (
    SELECT id FROM rooms WHERE code = ? AND (? IS NULL OR id = ?)
  )
  ORDER BY seat`;

const ACTIVE_WINDOW_SUBMISSIONS_SQL = `SELECT
    'shared_response_window' AS kind,
    submission.player_id,
    submission.submission_json
  FROM rooms
  JOIN shared_response_window_submissions AS submission
    ON submission.room_id = rooms.id
    AND submission.window_id = CASE
      WHEN json_valid(rooms.pending_json) THEN
        CASE
          WHEN json_extract(rooms.pending_json, '$.kind') = 'shared_response_window'
          THEN json_extract(rooms.pending_json, '$.windowId')
        END
    END
  JOIN players AS controller
    ON controller.id = submission.player_id AND controller.room_id = rooms.id
  WHERE rooms.code = ? AND (? IS NULL OR rooms.id = ?)
    AND controller.token_hash = ? AND controller.token_hash <> ''
  UNION ALL
  SELECT
    'negation_window' AS kind,
    submission.player_id,
    submission.submission_json
  FROM rooms
  JOIN negation_window_submissions AS submission
    ON submission.room_id = rooms.id
    AND submission.window_id = CASE
      WHEN json_valid(rooms.pending_json) THEN
        CASE
          WHEN json_extract(rooms.pending_json, '$.kind') = 'negation_window'
          THEN json_extract(rooms.pending_json, '$.windowId')
        END
    END
  JOIN players AS controller
    ON controller.id = submission.player_id AND controller.room_id = rooms.id
  WHERE rooms.code = ? AND (? IS NULL OR rooms.id = ?)
    AND controller.token_hash = ? AND controller.token_hash <> ''`;

const LEGACY_ROOM_UUID_SQL = `SELECT id FROM rooms
  WHERE code = ? AND (? IS NULL OR id = ?)`;

const VERSIONED_ROOM_METADATA_SQL = `SELECT id, code, host_player_id, status, test_room, test_hand_config_revision
  FROM rooms WHERE code = ? AND (? IS NULL OR id = ?)`;

const VERSIONED_PLAYER_METADATA_SQL = `SELECT id, room_id, seat, connected_at, controller_type, is_test_player,
    CASE WHEN token_hash <> '' AND token_hash = ? THEN 1 ELSE 0 END AS credential_match
  FROM players WHERE room_id = (
    SELECT id FROM rooms WHERE code = ? AND (? IS NULL OR id = ?)
  ) ORDER BY seat`;

const LATEST_BOT_WORK_STATUS_SQL = `SELECT bot_id, status FROM (
    SELECT work.bot_id, work.status, ROW_NUMBER() OVER (
      PARTITION BY work.bot_id ORDER BY work.updated_at DESC, work.created_at DESC, work.decision_id DESC
    ) AS work_rank
    FROM bot_work AS work
    JOIN rooms AS current_room ON current_room.id = work.room_id
    JOIN players AS bot ON bot.id = work.bot_id AND bot.room_id = work.room_id
    WHERE current_room.code = ? AND (? IS NULL OR current_room.id = ?)
      AND bot.seat >= 0 AND bot.controller_type = 'bot' AND bot.is_test_player = 0
  ) WHERE work_rank = 1 ORDER BY bot_id`;

/**
 * Read the canonical room/player rows and only this request's current-window
 * submissions in one D1 batch. The credential hash scopes private rows to
 * seats controlled by this request; the projection builder selects only the
 * effective viewer's row after applying the legacy viewer fallback.
 */
export async function loadRoomReadSnapshot<TRoom, TPlayer>(
  database: D1Database,
  input: {
    code: string;
    expectedRoomId?: string | null;
    credentialHash: string;
    canonicalEvidence?: boolean;
    onBatch?: (statementCount: number) => void;
  },
): Promise<RoomReadSnapshot<TRoom, TPlayer> | null> {
  const expectedRoomId = input.expectedRoomId ?? null;
  const submissionsBindings = [
    input.code, expectedRoomId, expectedRoomId, input.credentialHash,
    input.code, expectedRoomId, expectedRoomId, input.credentialHash,
  ] as const;
  const statements = [
    database.prepare(ROOM_BY_CODE_SQL).bind(input.code, expectedRoomId, expectedRoomId),
    database.prepare(PLAYERS_FOR_ROOM_SQL).bind(input.code, expectedRoomId, expectedRoomId),
    database.prepare(ACTIVE_WINDOW_SUBMISSIONS_SQL).bind(...submissionsBindings),
    ...(input.canonicalEvidence ? [prepareReadControl(database, { code: input.code, expectedRoomId }, true)] : []),
  ];
  input.onBatch?.(statements.length);
  const [roomResult, playersResult, submissionResult, controlResult] = await database.batch(statements);
  const room = (roomResult?.results?.[0] ?? null) as TRoom | null;
  if (!room) return null;
  const roomId = (room as { id?: unknown }).id;
  const evidence = input.canonicalEvidence && typeof roomId === "string"
    ? canonicalReadEvidence((controlResult?.results ?? []) as ReadControlRow[], roomId) : null;
  return {
    room,
    players: (playersResult?.results ?? []) as TPlayer[],
    activeWindowSubmissions: (submissionResult?.results ?? []) as ActiveWindowSubmissionRow[],
    ...(evidence ? { canonicalEvidence: evidence } : {}),
  };
}

type ReadControlClassification =
  | { kind: "protected"; room: VersionedRoomRow; fence: ReadFence }
  | LegacyRead
  | ReadTerminal;

function isValidReadScope(scope: ReadScope): boolean {
  return Boolean(scope && typeof scope.code === "string" && scope.code.length > 0
    && typeof scope.credentialHash === "string"
    && (scope.expectedRoomId === null || typeof scope.expectedRoomId === "string" && scope.expectedRoomId.length > 0)
    && (scope.requestedViewerId === null || typeof scope.requestedViewerId === "string")
    && scope.variant && ["ordinary", "audit", "observer", "trace"].includes(scope.variant.kind)
    && ["protocol_aware", "legacy_only"].includes(scope.variant.schemaCapability)
    && typeof scope.variant.projectionSchemaVersion === "string" && scope.variant.projectionSchemaVersion.length > 0
    && typeof scope.variant.configVariant === "string" && scope.variant.configVariant.length > 0);
}

function resultRows<T>(batchResults: readonly unknown[], index: number): T[] | null {
  const result = batchResults[index];
  if (!isReadRecord(result)) return null;
  if (result.success === false) throw new Error("Versioned room read batch failed");
  return Array.isArray(result.results) ? result.results as T[] : null;
}

function versionedRoomRow(value: unknown, scope: ReadScope): VersionedRoomRow | null {
  if (!isReadRecord(value)
    || typeof value.id !== "string" || value.id.length === 0
    || value.code !== scope.code
    || typeof value.host_player_id !== "string" || value.host_player_id.length === 0
    || typeof value.status !== "string"
    || (value.test_room !== 0 && value.test_room !== 1)
    || !Number.isSafeInteger(value.test_hand_config_revision) || Number(value.test_hand_config_revision) < 0
    || (scope.expectedRoomId !== null && value.id !== scope.expectedRoomId)) return null;
  return value as VersionedRoomRow;
}

function classifyReadControl(
  scope: ReadScope,
  controlRows: readonly ReadControlRow[],
  roomRows: readonly unknown[],
): ReadControlClassification {
  const control: Control = validateReadControl(controlRows);
  if (control.kind === "missing") return roomRows.length === 0 ? control : { kind: "invalid_control" };
  if (control.kind === "legacy") {
    const room = roomRows.length === 1 ? versionedRoomRow(roomRows[0], scope) : null;
    return room && room.id === control.roomUuid
      ? { kind: "legacy", roomUuid: control.roomUuid, protocol: 0 } : { kind: "invalid_control" };
  }
  if (control.kind === "protected") {
    const room = roomRows.length === 1 ? versionedRoomRow(roomRows[0], scope) : null;
    if (!room || room.id !== control.roomUuid) return { kind: "invalid_control" };
    return {
      kind: "protected",
      room,
      fence: { roomUuid: control.roomUuid, protocol: 1, projectionRevision: control.projectionRevision },
    };
  }

  const room = roomRows.length === 1 ? versionedRoomRow(roomRows[0], scope) : null;
  return room && controlRows.length === 1 && controlRows[0]?.room_uuid === room.id
    ? control : { kind: "invalid_control" };
}

async function loadLegacyOnlyRead(database: D1Database, scope: ReadScope): Promise<LegacyRead | ReadTerminal> {
  // This path is caller-selected only after server-side schema-capability proof.
  // It intentionally references no protocol column or canonical table.
  const batchResults = await database.batch([
    database.prepare(LEGACY_ROOM_UUID_SQL).bind(scope.code, scope.expectedRoomId, scope.expectedRoomId),
  ]);
  if (batchResults.length !== 1) return { kind: "invalid_control" };
  const rows = resultRows<{ id: string }>(batchResults, 0);
  if (!rows) return { kind: "invalid_control" };
  if (rows.length === 0) return { kind: "missing" };
  if (rows.length !== 1 || typeof rows[0]?.id !== "string" || rows[0].id.length === 0
    || (scope.expectedRoomId !== null && rows[0].id !== scope.expectedRoomId)) return { kind: "invalid_control" };
  return { kind: "legacy", roomUuid: rows[0].id, protocol: 0 };
}

function versionedPlayerIdentity(
  value: unknown,
  roomId: string,
  credentialHash: string,
  fromMetadata: boolean,
): VersionedPlayerIdentity | null {
  if (!isReadRecord(value)
    || typeof value.id !== "string" || value.id.length === 0
    || value.room_id !== roomId
    || !Number.isSafeInteger(value.seat) || Number(value.seat) < -1
    || !Number.isSafeInteger(value.connected_at) || Number(value.connected_at) < 0
    || !["human", "bot", "test"].includes(String(value.controller_type))
    || (value.is_test_player !== 0 && value.is_test_player !== 1)) return null;

  let credentialMatch: 0 | 1;
  if (fromMetadata) {
    if (value.credential_match !== 0 && value.credential_match !== 1) return null;
    credentialMatch = value.credential_match;
  } else {
    if (typeof value.token_hash !== "string") return null;
    credentialMatch = credentialHash.length > 0 && value.token_hash === credentialHash ? 1 : 0;
  }

  return {
    id: value.id,
    room_id: value.room_id,
    seat: Number(value.seat),
    connected_at: Number(value.connected_at),
    controller_type: value.controller_type as VersionedPlayerIdentity["controller_type"],
    is_test_player: value.is_test_player,
    credential_match: credentialMatch,
  };
}

function versionedPlayerRows(
  rows: readonly unknown[],
  roomId: string,
  credentialHash: string,
  fromMetadata: boolean,
): VersionedPlayerIdentity[] | null {
  const players: VersionedPlayerIdentity[] = [];
  const playerIds = new Set<string>();
  const seats = new Set<number>();
  let previousSeat = Number.NEGATIVE_INFINITY;
  for (const row of rows) {
    const player = versionedPlayerIdentity(row, roomId, credentialHash, fromMetadata);
    if (!player || playerIds.has(player.id) || seats.has(player.seat) || player.seat <= previousSeat) return null;
    playerIds.add(player.id);
    seats.add(player.seat);
    previousSeat = player.seat;
    players.push(player);
  }
  return players;
}

/** Load a lightweight versioned read fence and the current authenticated grant in one D1 batch. */
export async function loadVersionedReadMetadata(
  database: D1Database,
  scope: ReadScope,
): Promise<VersionedMetadataResult> {
  if (!isValidReadScope(scope)) return { kind: "invalid_control" };
  if (scope.variant.schemaCapability === "legacy_only") return loadLegacyOnlyRead(database, scope);

  const batchResults = await database.batch([
    prepareReadControl(database, { code: scope.code, expectedRoomId: scope.expectedRoomId }),
    database.prepare(VERSIONED_ROOM_METADATA_SQL).bind(scope.code, scope.expectedRoomId, scope.expectedRoomId),
    database.prepare(VERSIONED_PLAYER_METADATA_SQL).bind(scope.credentialHash,
      scope.code, scope.expectedRoomId, scope.expectedRoomId),
    database.prepare(LATEST_BOT_WORK_STATUS_SQL).bind(scope.code, scope.expectedRoomId, scope.expectedRoomId),
  ]);
  if (batchResults.length !== 4) return { kind: "invalid_control" };
  const controlRows = resultRows<ReadControlRow>(batchResults, 0);
  const roomRows = resultRows<unknown>(batchResults, 1);
  if (!controlRows || !roomRows) return { kind: "invalid_control" };
  const classification = classifyReadControl(scope, controlRows, roomRows);
  if (classification.kind !== "protected") return classification;

  const playerRows = resultRows<unknown>(batchResults, 2);
  const workRows = resultRows<unknown>(batchResults, 3);
  if (!playerRows || !workRows) return { kind: "invalid_control" };
  const roster = versionedPlayerRows(playerRows, classification.room.id, scope.credentialHash, true);
  if (!roster) return { kind: "invalid_control" };
  const grant = resolveProtectedGrant(classification.room, roster, scope);
  if (grant.kind === "denied" || grant.kind === "unsupported") return grant;
  return protectedMetadata(scope, classification.fence, classification.room, roster, workRows, grant);
}

/** Load the full viewer-scoped protected snapshot, its control fence and current Bot overlay in one D1 batch. */
export async function loadVersionedRoomSnapshot<TRoom, TPlayer>(
  database: D1Database,
  scope: ReadScope,
  includeCanonicalEvidence = false,
): Promise<VersionedSnapshotResult<TRoom, TPlayer>> {
  if (!isValidReadScope(scope)) return { kind: "invalid_control" };
  if (scope.variant.schemaCapability === "legacy_only") return loadLegacyOnlyRead(database, scope);

  const expectedRoomId = scope.expectedRoomId;
  const batchResults = await database.batch([
    database.prepare(ROOM_BY_CODE_SQL).bind(scope.code, expectedRoomId, expectedRoomId),
    database.prepare(PLAYERS_FOR_ROOM_SQL).bind(scope.code, expectedRoomId, expectedRoomId),
    database.prepare(ACTIVE_WINDOW_SUBMISSIONS_SQL).bind(
      scope.code, expectedRoomId, expectedRoomId, scope.credentialHash,
      scope.code, expectedRoomId, expectedRoomId, scope.credentialHash,
    ),
    prepareReadControl(database, { code: scope.code, expectedRoomId }, includeCanonicalEvidence),
    database.prepare(LATEST_BOT_WORK_STATUS_SQL).bind(scope.code, expectedRoomId, expectedRoomId),
  ]);
  if (batchResults.length !== 5) return { kind: "invalid_control" };
  const roomRows = resultRows<unknown>(batchResults, 0);
  const controlRows = resultRows<ReadControlRow>(batchResults, 3);
  if (!roomRows || !controlRows) return { kind: "invalid_control" };
  const classification = classifyReadControl(scope, controlRows, roomRows);
  if (classification.kind !== "protected") return classification;

  const playerRows = resultRows<unknown>(batchResults, 1);
  const submissionRows = resultRows<unknown>(batchResults, 2);
  const workRows = resultRows<unknown>(batchResults, 4);
  if (!playerRows || !submissionRows || !workRows) return { kind: "invalid_control" };
  const roster = versionedPlayerRows(playerRows, classification.room.id, scope.credentialHash, false);
  if (!roster) return { kind: "invalid_control" };
  const grant = resolveProtectedGrant(classification.room, roster, scope);
  if (grant.kind === "denied" || grant.kind === "unsupported") return grant;
  const metadata = protectedMetadata(scope, classification.fence, classification.room, roster, workRows, grant);
  if (metadata.kind !== "protected") return metadata;

  const activeWindowSubmissions: ActiveWindowSubmissionRow[] = [];
  const rosterById = new Map(roster.map((player) => [player.id, player]));
  for (const value of submissionRows) {
    if (!isReadRecord(value) || (value.kind !== "shared_response_window" && value.kind !== "negation_window")
      || typeof value.player_id !== "string" || typeof value.submission_json !== "string") return { kind: "invalid_control" };
    const player = rosterById.get(value.player_id);
    if (!player || player.credential_match !== 1) return { kind: "invalid_control" };
    if (grant.grant.visibilityClass !== "seated_private") continue;
    if (grant.kind === "deferred_auto") {
      if (grant.grant.controlledSeatIds.includes(value.player_id)) activeWindowSubmissions.push(value as ActiveWindowSubmissionRow);
    } else if (value.player_id === grant.effectiveViewerId) activeWindowSubmissions.push(value as ActiveWindowSubmissionRow);
  }

  const canonicalEvidence = includeCanonicalEvidence ? canonicalReadEvidence(controlRows, classification.fence.roomUuid) : null;
  return {
    ...metadata,
    snapshot: {
      room: roomRows[0] as TRoom,
      players: playerRows as TPlayer[],
      activeWindowSubmissions,
      ...(canonicalEvidence ? { canonicalEvidence } : {}),
    },
  };
}

function unavailableRead(reason: "invalid_control" | "unsupported" | "error" | "retry_exhausted") {
  return { kind: "unavailable", reason } as const;
}

function mapReadTerminal(result: ReadTerminal | LegacyRead, protectedPinEstablished: boolean): VersionedRoomResult<never, never> {
  switch (result.kind) {
    case "legacy": return protectedPinEstablished ? unavailableRead("invalid_control") : result;
    case "missing": return { kind: "missing" };
    case "denied": return { kind: "denied" };
    case "unsupported": return unavailableRead("unsupported");
    case "invalid_control": return unavailableRead("invalid_control");
  }
}

type VersionedRawPlayerRow = Omit<VersionedPlayerIdentity, "credential_match" | "is_test_player"> & {
  is_test_player: number;
  token_hash: string;
};

/**
 * Compose the existing independent metadata/full D1 batches into one pinned,
 * bounded coherent read. This remains disconnected from the live route.
 */
export async function readVersionedRoom<
  TRoom extends VersionedRoomRow & { phase: string | null; pending_json: string | null },
  TPlayer extends VersionedRawPlayerRow,
>(database: D1Database, input: VersionedReadInput<TRoom, TPlayer>, initialMetadata?: VersionedMetadataResult,
  options: Readonly<{ canonicalEvidence?: boolean }> = {}): Promise<VersionedRoomResult<TRoom, TPlayer>> {
  return readVersionedRoomFromMetadata(database, input, initialMetadata, options);
}

// A supplied first batch must have been read with this request's input by the
// caller below. Subsequent batches always use the same pinned scope and retry.
async function readVersionedRoomFromMetadata<
  TRoom extends VersionedRoomRow & { phase: string | null; pending_json: string | null },
  TPlayer extends VersionedRawPlayerRow,
>(database: D1Database, input: VersionedReadInput<TRoom, TPlayer>, initialMetadata?: VersionedMetadataResult,
  options: Readonly<{ canonicalEvidence?: boolean }> = {}): Promise<VersionedRoomResult<TRoom, TPlayer>> {
  const scope: ReadScope = {
    code: input.code,
    expectedRoomId: input.expectedRoomId,
    credentialHash: input.credentialHash,
    requestedViewerId: input.requestedViewerId,
    variant: input.variant,
  };
  const implicit = input.requestedViewerId === null;
  const selector = implicit && "selectActionOwner" in input && typeof input.selectActionOwner === "function"
    ? input.selectActionOwner : null;
  if (!isValidReadScope(scope) || implicit && !selector) return unavailableRead("invalid_control");

  let pinnedRoomId = scope.expectedRoomId;
  let protectedPinEstablished = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const metadataScope = attempt === 0 ? scope : { ...scope, expectedRoomId: pinnedRoomId };
    let metadata: VersionedMetadataResult;
    try {
      metadata = attempt === 0 && initialMetadata
        ? initialMetadata : await loadVersionedReadMetadata(database, metadataScope);
    } catch {
      return unavailableRead("error");
    }
    if (metadata.kind !== "protected") return mapReadTerminal(metadata, protectedPinEstablished);

    if (pinnedRoomId === null) pinnedRoomId = metadata.fence.roomUuid;
    if (metadata.fence.roomUuid !== pinnedRoomId) return unavailableRead("invalid_control");
    protectedPinEstablished = true;
    const pinnedScope: ReadScope = { ...scope, expectedRoomId: pinnedRoomId };
    let full: VersionedSnapshotResult<TRoom, TPlayer>;
    try {
      full = await loadVersionedRoomSnapshot<TRoom, TPlayer>(database, pinnedScope, options.canonicalEvidence === true);
    } catch {
      return unavailableRead("error");
    }
    if (full.kind !== "protected") return mapReadTerminal(full, true);

    // The initial metadata request may have had no expected UUID. Its positive
    // fence now proves the UUID used to normalize both comparison scopes.
    if (!protectedReadContextMatches(metadata, full, pinnedScope, pinnedScope)) {
      if (attempt === 0) continue;
      return unavailableRead("retry_exhausted");
    }
    if (full.selection === "resolved") return full;
    if (!selector || metadata.selection !== "deferred_auto" || full.selection !== "deferred_auto") {
      return unavailableRead("invalid_control");
    }

    let actionOwner: ProjectionActionResult;
    try {
      const room = full.snapshot.room;
      const allPlayers = full.snapshot.players;
      const controllerOnly = Boolean(room.test_room
        && isTestControllerPlayer(allPlayers.find((player) => player.id === full.grant.hostId)));
      const projectionPlayers = controllerOnly ? allPlayers.filter((player) => player.seat >= 0) : allPlayers;
      actionOwner = selector({ room, projectionPlayers, mode: "protected" });
    } catch {
      return unavailableRead("invalid_control");
    }
    if (actionOwner.kind !== "selected") return unavailableRead("invalid_control");

    const room = full.snapshot.room;
    const allPlayers = full.snapshot.players;
    const controllerOnly = Boolean(room.test_room
      && isTestControllerPlayer(allPlayers.find((player) => player.id === full.grant.hostId)));
    const projectionPlayers = controllerOnly ? allPlayers.filter((player) => player.seat >= 0) : allPlayers;
    const validProjectionId = (id: string | null) => id === null
      || typeof id === "string" && id.length > 0 && projectionPlayers.some((player) => player.id === id);
    const facts = actionOwner.facts;
    if (!facts || !validProjectionId(facts.actualActionPlayerId)
      || !validProjectionId(facts.heroSelectionPlayerId)
      || !validProjectionId(facts.projectedActionPlayerId)
      || facts.projectedActionPlayerId !== (facts.heroSelectionPlayerId ?? facts.actualActionPlayerId)) {
      return unavailableRead("invalid_control");
    }

    const selection = resolveRoomStateViewer({
      allPlayers,
      projectionPlayers,
      credentialHash: scope.credentialHash,
      hostPlayerId: full.grant.hostId,
      controllerOnly: false,
      requestedViewerId: null,
      projectedActionPlayerId: facts.projectedActionPlayerId,
    });
    const effectiveViewerId = selection.me?.id;
    if (!effectiveViewerId || !full.grant.controlledSeatIds.includes(effectiveViewerId)
      || !allPlayers.some((player) => player.id === effectiveViewerId)) return unavailableRead("invalid_control");

    const { grant, ...deferredBase } = full;
    return {
      ...deferredBase,
      selection: "deferred_auto",
      currentGrant: { ...grant, viewerId: effectiveViewerId },
      effectiveViewerId,
      eligible: false,
      actionOwner: facts,
      snapshot: {
        ...full.snapshot,
        activeWindowSubmissions: full.snapshot.activeWindowSubmissions
          .filter((submission) => submission.player_id === effectiveViewerId),
      },
    };
  }
  return unavailableRead("retry_exhausted");
}

type ProjectionRecord = Record<string, unknown>;

function projectionScopeForRead(metadata: ResolvedReadMetadata) {
  if (!viewerCoreKeyForRead(metadata)) return null;
  const grant = metadata.currentGrant;
  return createViewerProjectionScope({
    roomUuid: metadata.fence.roomUuid,
    viewerId: metadata.effectiveViewerId,
    hostId: grant.hostId,
    isTestController: grant.kind === "test_controller",
    controllerOnly: grant.visibilityClass === "controller_public",
    sessionPlayerIds: grant.controlledSeatIds,
  });
}

function projectionOverlayForRead(
  metadata: ResolvedReadMetadata,
  core: ProjectionRecord,
  scope = projectionScopeForRead(metadata),
): ViewerProjectionOverlay | null {
  if (!scope || typeof core.status !== "string"
    || core.actionPlayerId !== null && typeof core.actionPlayerId !== "string") return null;
  return {
    scope,
    roomStatus: core.status,
    actionPlayerId: core.actionPlayerId,
    controlledPlayerIds: metadata.currentGrant.controlledSeatIds,
    roster: metadata.overlay.roster,
    latestBotWorkStatus: metadata.overlay.latestBotWorkStatus,
  };
}

function hasUncacheableProof(log: string | null): boolean {
  if (log === null) return false;
  try {
    const entries: unknown = JSON.parse(log);
    return !Array.isArray(entries) || entries.some((entry) => typeof entry !== "string")
      || log.includes("canonicalPanFengDefeat")
      || log.includes("canonicalOathSecondWindResult")
      || hasPrivateProofCandidate(entries);
  } catch {
    return true;
  }
}

/**
 * Inactive GET composition. The caller must supply the single isolate-local
 * cache and the actual projector. No live route currently invokes this.
 * Each call performs its own authorization read; only completed JSON is shared.
 */
export async function readVersionedViewerProjection<
  TRoom extends VersionedRoomRow & { phase: string | null; pending_json: string | null; log_json: string | null },
  TPlayer extends VersionedRawPlayerRow,
  T extends ProjectionRecord,
>(database: D1Database, input: VersionedReadInput<TRoom, TPlayer>, options: Readonly<{
  cache: ProjectionCacheAccess;
  project: (read: ProtectedRoomSnapshot<TRoom, TPlayer>, serverNow: number) => T | Promise<T>;
  now?: () => number;
  /** Metadata loaded for this request with the same input scope. */
  initialMetadata?: VersionedMetadataResult;
}>): Promise<Readonly<{ kind: "projected"; dto: T }> | Exclude<VersionedRoomResult<TRoom, TPlayer>, { kind: "protected" }>> {
  const selector = input.requestedViewerId === null && "selectActionOwner" in input
    && typeof input.selectActionOwner === "function";
  if (!isValidReadScope(input) || input.requestedViewerId === null && !selector) return unavailableRead("invalid_control");

  let metadata: VersionedMetadataResult;
  try {
    metadata = options.initialMetadata ?? await loadVersionedReadMetadata(database, input);
  } catch {
    return unavailableRead("error");
  }

  const key = metadata.kind === "protected" ? viewerCoreKeyForRead(metadata) : null;
  const selectedEligibleRead = options.initialMetadata !== undefined;
  if (selectedEligibleRead && !key) return unavailableRead("invalid_control");
  if (key && metadata.kind === "protected" && metadata.selection === "resolved") {
    const serialized = options.cache.get(key);
    if (serialized !== null) {
      try {
        const core: unknown = JSON.parse(serialized);
        if (isReadRecord(core) && Array.isArray(core.players)
          && core.privateStealResult == null && core.privateStealParticipantResult == null) {
          const overlay = projectionOverlayForRead(metadata, core);
          if (overlay) {
            const split = { kind: "viewer_core", viewerCore: core as ViewerProjectionCore, scope: overlay.scope } as const;
            // Validate the stored core against the current roster before sampling time.
            if (assembleViewerProjection<T>(split, overlay, 0).kind === "assembled") {
              const assembled = assembleViewerProjection<T>(split, overlay, (options.now ?? Date.now)());
              if (assembled.kind === "assembled") return { kind: "projected", dto: assembled.dto };
            }
          }
        }
      } catch {
        // A malformed entry never replaces a coherent full read.
      }
    }
  }

  // Reuse the just-read metadata. The existing reader pins the UUID, checks
  // the full batch and permits exactly one complete retry on a mismatch.
  let full = await readVersionedRoomFromMetadata(database, input, metadata);
  // This public proof needs the control and permit evidence from the same
  // fenced full batch. Re-read only a room that carries the candidate.
  if (full.kind === "protected" && (full.snapshot.room.log_json?.includes("canonicalPanFengDefeat")
    || full.snapshot.room.log_json?.includes("canonicalOathSecondWindResult"))) {
    full = await readVersionedRoomFromMetadata(database, input, metadata, { canonicalEvidence: true });
  }
  if (full.kind !== "protected") return full;
  const fullKey = full.selection === "resolved" ? viewerCoreKeyForRead(full) : null;
  if (selectedEligibleRead && !fullKey) return unavailableRead("invalid_control");
  const scope = full.selection === "resolved" ? projectionScopeForRead(full) : null;
  const ticket = fullKey && scope && !hasUncacheableProof(full.snapshot.room.log_json)
    ? options.cache.reserve(fullKey) : null;
  try {
    const serverNow = (options.now ?? Date.now)();
    const dto = await options.project(full, serverNow);
    if (ticket && scope && full.selection === "resolved") {
      try {
        const split = splitViewerProjection(dto, true, scope);
        const overlay = projectionOverlayForRead(full, dto, scope);
        if (split.kind === "viewer_core" && overlay) {
          const assembled = assembleViewerProjection<T>(split, overlay, serverNow);
          if (assembled.kind === "assembled" && JSON.stringify(assembled.dto) === JSON.stringify(dto)) {
            // Cache JSON wire values only, preserving the existing omission of
            // undefined properties. No raw rows or timed proof enter U2.
            const value = JSON.parse(JSON.stringify(split.viewerCore)) as Parameters<ProjectionCacheAccess["publish"]>[1];
            options.cache.publish(ticket, value);
          }
        }
      } catch {
        // Serialization or assembly failure leaves the coherent fresh DTO intact.
      }
    }
    return { kind: "projected", dto };
  } catch {
    return unavailableRead("error");
  } finally {
    if (ticket) options.cache.abort(ticket);
  }
}

export function resolveRoomStateViewer<TPlayer extends { id: string; token_hash: string }>(input: {
  allPlayers: readonly TPlayer[];
  projectionPlayers: readonly TPlayer[];
  credentialHash: string;
  hostPlayerId: string;
  controllerOnly: boolean;
  requestedViewerId?: string | null;
  projectedActionPlayerId?: string | null;
}): { sessionPlayers: TPlayer[]; isTestController: boolean; me: TPlayer | undefined } {
  const sessionPlayers = input.allPlayers.filter((player) => player.token_hash === input.credentialHash);
  const isTestController = sessionPlayers.some((player) => player.id === input.hostPlayerId)
    && (sessionPlayers.length > 1 || input.controllerOnly);
  const controlledPlayerIds = new Set(sessionPlayers.map((player) => player.id));
  const controllerFallback = sessionPlayers.find((player) => player.id === input.hostPlayerId) ?? sessionPlayers[0];
  const requestedViewer = input.requestedViewerId
    ? sessionPlayers.find((player) => player.id === input.requestedViewerId) : null;
  const me = isTestController
    ? input.requestedViewerId ? requestedViewer ?? controllerFallback
      : input.projectedActionPlayerId && controlledPlayerIds.has(input.projectedActionPlayerId)
        ? input.projectionPlayers.find((player) => player.id === input.projectedActionPlayerId) ?? controllerFallback
        : controllerFallback
    : sessionPlayers[0];
  return { sessionPlayers, isTestController, me };
}

export function viewerActiveWindowSubmission(
  snapshot: RoomReadSnapshot<unknown, unknown>,
  kind: ActiveWindowSubmissionRow["kind"],
  playerId: string | null | undefined,
): ActiveWindowSubmissionRow | null {
  if (!playerId) return null;
  return snapshot.activeWindowSubmissions.find((row) => row.kind === kind && row.player_id === playerId) ?? null;
}

export type ProjectionActionPrimitives<TRoom, TPlayer, TPending> = Readonly<{
  parseDiscardTurnHandoff: (json: string | null) => object | null;
  parseTurnEndCheckpoint: (json: string | null) => object | null;
  parseRecoveryCheckpoint: (json: string | null) => object | null;
  readPaidCheckpoint: (room: TRoom) => object | null;
  parseDefeatHandoffCheckpoint: (json: string | null) => object | null;
  parseJudgementEffectiveCheckpoint: (json: string | null) => object | null;
  parseBotActionCheckpoint: (json: string | null) => object | null;
  parsePersistedPending: (json: string | null) => TPending | null;
  actionPlayerIdForPending: (room: TRoom, pending: TPending | null, players: TPlayer[]) => string | null;
  nextGeneralSelector: (players: TPlayer[]) => TPlayer | null;
}>;

type RawProjectionPending = Readonly<{ kind: string }>;

const PROJECTION_PENDING_KINDS = new Set([
  "harvest", "target_card", "borrowed_sword", "card_distribution", "deck_reorder",
  "response", "negation_window", "shared_response_window", "trigger", "dying",
]);

const PROJECTION_CHECKPOINT_KINDS = new Set([
  "turn_end_checkpoint", "recovery_checkpoint", "defeat_handoff",
  "judgement_effective_checkpoint", "bot_action_checkpoint", "canonical_paid_checkpoint",
]);

function rawProjectionPending(json: string | null): RawProjectionPending | null | undefined {
  if (json === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(json) as unknown;
  } catch {
    return undefined;
  }
  if (value === null) return null;
  if (!isReadRecord(value) || typeof value.kind !== "string"
    || (!PROJECTION_PENDING_KINDS.has(value.kind)
      && value.kind !== "discard_turn_handoff" && !PROJECTION_CHECKPOINT_KINDS.has(value.kind))) return undefined;
  return { kind: value.kind };
}

function hasNonemptyRosterId<TPlayer extends { id: string }>(players: readonly TPlayer[], id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && players.some((player) => player.id === id);
}

/**
 * Reuse the route's actual pure action-owner primitives without importing or
 * calling the route. Protected mode first rejects unrecognized raw pending
 * state; legacy mode keeps the existing permissive projection behavior.
 */
export function createProjectionActionSelector<
  TRoom extends { status: string; phase: string | null; pending_json: string | null },
  TPlayer extends { id: string },
  TPending,
>(primitives: ProjectionActionPrimitives<TRoom, TPlayer, TPending>): ProjectionActionSelector<TRoom, TPlayer> {
  return ({ room, projectionPlayers, mode }): ProjectionActionResult => {
    const protectedRaw = mode === "protected" ? rawProjectionPending(room.pending_json) : null;
    if (mode === "protected" && protectedRaw === undefined) return { kind: "invalid" };

    let validatedTurnEnd: object | null = null;
    let validatedRecovery: object | null = null;
    let validatedPaid = false;
    let validatedDefeat: object | null = null;
    let validatedJudgement: object | null = null;
    if (mode === "protected" && protectedRaw && PROJECTION_CHECKPOINT_KINDS.has(protectedRaw.kind)) {
      switch (protectedRaw.kind) {
        case "turn_end_checkpoint":
          validatedTurnEnd = primitives.parseTurnEndCheckpoint(room.pending_json);
          if (!validatedTurnEnd) return { kind: "invalid" };
          break;
        case "recovery_checkpoint":
          validatedRecovery = primitives.parseRecoveryCheckpoint(room.pending_json);
          if (!validatedRecovery) return { kind: "invalid" };
          break;
        case "canonical_paid_checkpoint":
          // The route validates the private continuation against the exact room and turn.
          if (room.phase !== "resolving" || !primitives.readPaidCheckpoint(room)) return { kind: "invalid" };
          validatedPaid = true;
          break;
        case "defeat_handoff":
          validatedDefeat = primitives.parseDefeatHandoffCheckpoint(room.pending_json);
          if (!validatedDefeat) return { kind: "invalid" };
          break;
        case "judgement_effective_checkpoint":
          validatedJudgement = primitives.parseJudgementEffectiveCheckpoint(room.pending_json);
          if (!validatedJudgement) return { kind: "invalid" };
          break;
        case "bot_action_checkpoint":
          if (!primitives.parseBotActionCheckpoint(room.pending_json)) return { kind: "invalid" };
          break;
        default:
          return { kind: "invalid" };
      }
    }

    const discardTurnHandoff = validatedPaid ? null : primitives.parseDiscardTurnHandoff(room.pending_json);
    if (mode === "protected" && (protectedRaw?.kind === "discard_turn_handoff") !== Boolean(discardTurnHandoff)) {
      return { kind: "invalid" };
    }
    const pending = discardTurnHandoff || validatedPaid ? null : primitives.parsePersistedPending(room.pending_json);
    if (mode === "protected") {
      const rawKind = protectedRaw?.kind;
      if (rawKind && PROJECTION_PENDING_KINDS.has(rawKind)) {
        if (!isReadRecord(pending) || pending.kind !== rawKind) return { kind: "invalid" };
      } else if (!rawKind && pending !== null) {
        return { kind: "invalid" };
      }
    }

    const resolving = room.phase === "resolving";
    const turnEndInProgress = resolving && (mode === "protected"
      ? Boolean(validatedTurnEnd) : Boolean(primitives.parseTurnEndCheckpoint(room.pending_json)));
    const recoveryInProgress = resolving && (mode === "protected"
      ? Boolean(validatedRecovery) : Boolean(primitives.parseRecoveryCheckpoint(room.pending_json)));
    const defeatHandoffInProgress = resolving && (mode === "protected"
      ? Boolean(validatedDefeat) : Boolean(primitives.parseDefeatHandoffCheckpoint(room.pending_json)));
    const judgementCheckpointInProgress = resolving && (mode === "protected"
      ? Boolean(validatedJudgement) : Boolean(primitives.parseJudgementEffectiveCheckpoint(room.pending_json)));
    const paidCheckpointInProgress = resolving && validatedPaid;
    const internalCheckpointInProgress = turnEndInProgress || recoveryInProgress
      || defeatHandoffInProgress || judgementCheckpointInProgress || paidCheckpointInProgress;
    const actualActionPlayerId = discardTurnHandoff || internalCheckpointInProgress
      ? null : primitives.actionPlayerIdForPending(room, pending, [...projectionPlayers]);

    if (mode === "protected" && !discardTurnHandoff
      && (room.phase === "response" || room.phase === "dying") && isReadRecord(pending)) {
      const ownerField = Object.hasOwn(pending, "actorId") ? "actorId"
        : Object.hasOwn(pending, "targetId") ? "targetId" : null;
      if (ownerField && !hasNonemptyRosterId(projectionPlayers, pending[ownerField])) return { kind: "invalid" };
    }

    const hero = room.status === "heroes" && !paidCheckpointInProgress
      ? primitives.nextGeneralSelector([...projectionPlayers]) : null;
    const heroSelectionPlayerId = hero?.id ?? null;
    const projectedActionPlayerId = heroSelectionPlayerId ?? actualActionPlayerId;
    if (mode === "protected" && [actualActionPlayerId, heroSelectionPlayerId, projectedActionPlayerId]
      .some((id) => id !== null && !hasNonemptyRosterId(projectionPlayers, id))) return { kind: "invalid" };

    return {
      kind: "selected",
      facts: { actualActionPlayerId, heroSelectionPlayerId, projectedActionPlayerId },
    };
  };
}

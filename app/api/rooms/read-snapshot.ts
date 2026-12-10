export type ActiveWindowSubmissionRow = {
  kind: "shared_response_window" | "negation_window";
  player_id: string;
  submission_json: string;
};

export type RoomReadSnapshot<TRoom, TPlayer> = {
  room: TRoom;
  players: TPlayer[];
  activeWindowSubmissions: ActiveWindowSubmissionRow[];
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
    AND controller.token_hash = ?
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
    AND controller.token_hash = ?`;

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
  ];
  input.onBatch?.(statements.length);
  const [roomResult, playersResult, submissionResult] = await database.batch(statements);
  const room = (roomResult?.results?.[0] ?? null) as TRoom | null;
  if (!room) return null;
  return {
    room,
    players: (playersResult?.results ?? []) as TPlayer[],
    activeWindowSubmissions: (submissionResult?.results ?? []) as ActiveWindowSubmissionRow[],
  };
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

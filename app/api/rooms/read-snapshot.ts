type ActiveWindowSubmissionRow = {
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
    AND (? IS NULL OR controller.id = ?)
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
    AND controller.token_hash = ?
    AND (? IS NULL OR controller.id = ?)`;

/**
 * Read the canonical room/player rows and only this request's current-window
 * submissions in one D1 batch. Raw rows remain request-local and are filtered
 * to the effective viewer by the projection builder.
 */
export async function loadRoomReadSnapshot<TRoom, TPlayer>(
  database: D1Database,
  input: {
    code: string;
    expectedRoomId?: string | null;
    credentialHash: string;
    requestedViewerId?: string | null;
  },
): Promise<RoomReadSnapshot<TRoom, TPlayer> | null> {
  const expectedRoomId = input.expectedRoomId ?? null;
  const requestedViewerId = input.requestedViewerId || null;
  const submissionsBindings = [
    input.code, expectedRoomId, expectedRoomId, input.credentialHash, requestedViewerId, requestedViewerId,
    input.code, expectedRoomId, expectedRoomId, input.credentialHash, requestedViewerId, requestedViewerId,
  ] as const;
  const [roomResult, playersResult, submissionResult] = await database.batch([
    database.prepare(ROOM_BY_CODE_SQL).bind(input.code, expectedRoomId, expectedRoomId),
    database.prepare(PLAYERS_FOR_ROOM_SQL).bind(input.code, expectedRoomId, expectedRoomId),
    database.prepare(ACTIVE_WINDOW_SUBMISSIONS_SQL).bind(...submissionsBindings),
  ]);
  const room = (roomResult?.results?.[0] ?? null) as TRoom | null;
  if (!room) return null;
  return {
    room,
    players: (playersResult?.results ?? []) as TPlayer[],
    activeWindowSubmissions: (submissionResult?.results ?? []) as ActiveWindowSubmissionRow[],
  };
}

/**
 * Bounded AI Staging maintenance. This deliberately performs cleanup only:
 * it never dispatches Bot work, advances a room, or resumes a game.
 */

export const STAGING_MAINTENANCE_LIMITS = Object.freeze({
  roomIdleMs: 5 * 60_000,
  liveHumanPresenceMs: 90_000,
  maxRooms: 25,
  maxWork: 50,
  maxSchedulerLeases: 50,
});

function rows(result) {
  return Array.isArray(result?.results) ? result.results : [];
}

function boundedLimit(value, fallback, maximum) {
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, maximum) : fallback;
}

function persistedLog(value) {
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((entry) => typeof entry === "string") ? parsed : [];
  } catch {
    return [];
  }
}

function maintenanceLog(log) {
  const entry = `@history:${JSON.stringify({
    id: crypto.randomUUID(),
    message: "This game closes after five minutes with no game events.",
    presentation: false,
  })}`;
  return JSON.stringify([...log, entry]);
}

/**
 * Release only expired ownership and mark work belonging to a terminal room
 * obsolete. A pending decision in a live room is never touched.
 */
export async function runStagingMaintenance(db, options = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("a D1 database is required");
  const now = Number.isSafeInteger(options.now) ? options.now : Date.now();
  const roomLimit = boundedLimit(options.maxRooms, STAGING_MAINTENANCE_LIMITS.maxRooms, 100);
  const workLimit = boundedLimit(options.maxWork, STAGING_MAINTENANCE_LIMITS.maxWork, 200);
  const schedulerLimit = boundedLimit(options.maxSchedulerLeases, STAGING_MAINTENANCE_LIMITS.maxSchedulerLeases, 200);
  const roomCutoff = now - STAGING_MAINTENANCE_LIMITS.roomIdleMs;
  const humanCutoff = now - STAGING_MAINTENANCE_LIMITS.liveHumanPresenceMs;

  const staleRooms = rows(await db.prepare(`SELECT id, phase, pending_json, log_json
    FROM rooms
    WHERE status = 'playing' AND test_room = 0
      AND COALESCE(last_activity_at, created_at) <= ?
      AND (phase IS NULL OR phase <> 'resolving')
      AND EXISTS (SELECT 1 FROM players AS bot_player
        WHERE bot_player.room_id = rooms.id
          AND bot_player.controller_type = 'bot' AND bot_player.is_test_player = 0)
      AND NOT EXISTS (SELECT 1 FROM players AS human_player
        WHERE human_player.room_id = rooms.id
          AND human_player.controller_type = 'human' AND human_player.is_test_player = 0
          AND human_player.connected_at > ?)
    ORDER BY COALESCE(last_activity_at, created_at), id
    LIMIT ?`).bind(roomCutoff, humanCutoff, roomLimit).all());

  let roomsClosed = 0;
  for (const room of staleRooms) {
    const updated = await db.prepare(`UPDATE rooms
      SET status = 'finished', phase = 'finished', pending_json = NULL, log_json = ?
      WHERE id = ? AND status = 'playing' AND test_room = 0
        AND COALESCE(last_activity_at, created_at) <= ?
        AND (phase IS NULL OR phase <> 'resolving')
        AND phase IS ? AND pending_json IS ? AND log_json IS ?`).bind(
      maintenanceLog(persistedLog(room.log_json)), room.id, roomCutoff,
      room.phase, room.pending_json, room.log_json,
    ).run();
    if ((updated?.meta?.changes ?? 0) > 0) roomsClosed += 1;
  }

  const expiredWork = rows(await db.prepare(`SELECT decision_id
    FROM bot_work
    WHERE status = 'claimed' AND lease_until IS NOT NULL AND lease_until <= ?
    ORDER BY lease_until, decision_id LIMIT ?`).bind(now, workLimit).all());
  let workReleased = 0;
  for (const work of expiredWork) {
    const updated = await db.prepare(`UPDATE bot_work
      SET status = 'pending', error_code = 'lease_expired', lease_token = NULL,
        lease_until = NULL, updated_at = ?
      WHERE decision_id = ? AND status = 'claimed' AND lease_until IS NOT NULL AND lease_until <= ?`)
      .bind(now, work.decision_id, now).run();
    if ((updated?.meta?.changes ?? 0) > 0) workReleased += 1;
  }

  const terminalWork = rows(await db.prepare(`SELECT decision_id
    FROM bot_work
    WHERE status IN ('pending', 'claimed')
      AND EXISTS (SELECT 1 FROM rooms WHERE rooms.id = bot_work.room_id AND rooms.status = 'finished')
    ORDER BY updated_at, decision_id LIMIT ?`).bind(workLimit).all());
  let workObsoleted = 0;
  for (const work of terminalWork) {
    const updated = await db.prepare(`UPDATE bot_work
      SET status = 'stale', error_code = 'room_finished', lease_token = NULL,
        lease_until = NULL, updated_at = ?
      WHERE decision_id = ? AND status IN ('pending', 'claimed')
        AND EXISTS (SELECT 1 FROM rooms WHERE rooms.id = bot_work.room_id AND rooms.status = 'finished')`)
      .bind(now, work.decision_id).run();
    if ((updated?.meta?.changes ?? 0) > 0) workObsoleted += 1;
  }

  const expiredSchedulerLeases = rows(await db.prepare(`SELECT room_id
    FROM bot_room_scheduler
    WHERE lease_until > 0
      AND (lease_until <= ? OR EXISTS (SELECT 1 FROM rooms WHERE rooms.id = bot_room_scheduler.room_id AND rooms.status = 'finished'))
    ORDER BY lease_until, room_id LIMIT ?`).bind(now, schedulerLimit).all());
  let schedulerLeasesReleased = 0;
  for (const lease of expiredSchedulerLeases) {
    const updated = await db.prepare(`UPDATE bot_room_scheduler
      SET lease_token = NULL, lease_until = 0, updated_at = ?
      WHERE room_id = ? AND lease_until > 0
        AND (lease_until <= ? OR EXISTS (SELECT 1 FROM rooms WHERE rooms.id = bot_room_scheduler.room_id AND rooms.status = 'finished'))`)
      .bind(now, lease.room_id, now).run();
    if ((updated?.meta?.changes ?? 0) > 0) schedulerLeasesReleased += 1;
  }

  return Object.freeze({
    roomsScanned: staleRooms.length,
    roomsClosed,
    workScanned: expiredWork.length + terminalWork.length,
    workReleased,
    workObsoleted,
    schedulerLeasesScanned: expiredSchedulerLeases.length,
    schedulerLeasesReleased,
  });
}


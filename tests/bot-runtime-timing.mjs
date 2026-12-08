const TIMING_EVENT_NAME = "bot_runtime_timing";
const MAX_TAIL_JSON_RECORD_CHARACTERS = 1_000_000;
const ALLOWED_STAGES = new Set([
  "work_schedule", "alarm_entry", "alarm_retry_entry", "queue_send_start", "queue_send_end", "queue_send_failed", "queue_send_unknown",
  "queue_receive", "claim", "dispatch_start", "dispatch_end", "hero_auth", "hero_auth_nested", "hero_auth_cache",
  "hero_selection_started", "hero_human_commit", "hero_route_reads", "hero_lease_renewal", "hero_decision",
  "hero_canonical_write", "begin_match", "work_consumed", "successor_schedule", "do_completion", "next_schedule",
]);

function percentile(values, fraction) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

function distribution(values) {
  const safe = values.filter((value) => Number.isFinite(value) && value >= 0).map(Math.round);
  return {
    samples: safe.length,
    p50Ms: percentile(safe, 0.50),
    p95Ms: percentile(safe, 0.95),
    p99Ms: percentile(safe, 0.99),
    maxMs: safe.length ? Math.max(...safe) : null,
  };
}

export function parseBotRuntimeTimingLines(text) {
  const events = [];
  for (const line of String(text).split(/\r?\n/)) {
    const opening = line.indexOf("{");
    if (opening < 0) continue;
    try {
      const value = JSON.parse(line.slice(opening));
      if (value?.component === "bot_scheduler" && value.event === TIMING_EVENT_NAME
        && typeof value.roomCode === "string" && /^[A-Z0-9]{1,5}$/i.test(value.roomCode)
        && typeof value.decisionId === "string" && /^[0-9a-f-]{36}$/i.test(value.decisionId)
        && ALLOWED_STAGES.has(value.stage) && Number.isFinite(value.elapsedMs)) {
        const event = {
          component: "bot_scheduler", event: TIMING_EVENT_NAME, roomCode: value.roomCode,
          decisionId: value.decisionId, stage: value.stage, elapsedMs: value.elapsedMs,
        };
        for (const key of ["atMs", "createdAtMs", "availableAtMs", "dueAtMs", "generation", "attempt", "actorSeat", "readCount",
          "d1RoundTrips", "d1ReadRoundTrips", "d1WriteRoundTrips", "d1BatchRoundTrips", "d1Statements", "d1ReadStatements",
          "d1WriteStatements", "d1UnknownStatements"]) {
          if (Number.isSafeInteger(value[key])) event[key] = value[key];
        }
        if (typeof value.heroSelection === "boolean") event.heroSelection = value.heroSelection;
        if (typeof value.roomId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.roomId)) {
          event.roomId = value.roomId.toLowerCase();
        }
        if (typeof value.ticketId === "string" && /^[0-9a-f-]{36}$/i.test(value.ticketId)) event.ticketId = value.ticketId;
        if (typeof value.cacheHit === "boolean") event.cacheHit = value.cacheHit;
        events.push(event);
      }
    } catch { /* Ignore Wrangler prefixes and unrelated Worker output. */ }
  }
  return events;
}

/** Extract only allowlisted timing messages from one `wrangler tail --format=json` record. */
export function parseCloudflareBotRuntimeTimingLine(line) {
  try {
    const record = JSON.parse(String(line));
    if (!Array.isArray(record?.logs)) return [];
    return record.logs.flatMap((entry) => {
      const messages = Array.isArray(entry?.message) ? entry.message : [entry?.message];
      return messages.flatMap((message) => typeof message === "string" ? parseBotRuntimeTimingLines(message) : []);
    });
  } catch {
    return [];
  }
}

/** Collect Wrangler's pretty-printed JSON records across arbitrary stdout chunks. */
export function createCloudflareBotRuntimeTimingCollector() {
  let record = "";
  let depth = 0;
  let inString = false;
  let escaped = false;
  let discardingOversizedRecord = false;
  let completeRecordCount = 0;
  let oversizedRecordCount = 0;

  return {
    push(chunk) {
      const events = [];
      for (const character of String(chunk)) {
        if (depth === 0) {
          if (character !== "{") continue;
          record = character;
          depth = 1;
          inString = false;
          escaped = false;
          continue;
        }

        if (!discardingOversizedRecord) record += character;
        if (inString) {
          if (escaped) escaped = false;
          else if (character === "\\") escaped = true;
          else if (character === "\"") inString = false;
        } else if (character === "\"") inString = true;
        else if (character === "{") depth += 1;
        else if (character === "}") depth -= 1;

        if (!discardingOversizedRecord && record.length > MAX_TAIL_JSON_RECORD_CHARACTERS) {
          oversizedRecordCount += 1;
          discardingOversizedRecord = true;
          record = "";
        }
        if (depth === 0) {
          if (discardingOversizedRecord) {
            discardingOversizedRecord = false;
          } else {
            completeRecordCount += 1;
            events.push(...parseCloudflareBotRuntimeTimingLine(record));
          }
          record = "";
          inString = false;
          escaped = false;
        }
      }
      return events;
    },
    snapshot() {
      return { completeRecordCount, incompleteRecord: depth > 0, oversizedRecordCount };
    },
  };
}

/** Summarize only the server allowlist; these are wall durations, never CPU. */
export function summarizeBotRuntimeTimings(events, { roomId } = {}) {
  const filtered = roomId ? events.filter((event) => event.roomId === roomId.toLowerCase()) : events;
  const uniqueEvents = [];
  const seenEvents = new Set();
  const ordered = [...filtered].sort((left, right) => (left.atMs ?? 0) - (right.atMs ?? 0));
  for (const event of ordered) {
    const key = event.ticketId
      ? [event.roomId ?? "unscoped", event.ticketId, event.generation ?? 0, event.attempt ?? 1,
        event.decisionId, event.stage].join("|")
      : [event.roomId ?? "unscoped", "no-ticket", event.decisionId, event.stage, event.atMs ?? "no-time"].join("|");
    if (seenEvents.has(key)) continue;
    seenEvents.add(key);
    uniqueEvents.push(event);
  }
  const stageValues = new Map();
  const ticketOwners = new Map();
  for (const event of uniqueEvents) {
    const values = stageValues.get(event.stage) ?? [];
    values.push(event.elapsedMs);
    stageValues.set(event.stage, values);
    if (event.ticketId && event.decisionId && event.stage !== "queue_receive") {
      ticketOwners.set(`${event.ticketId}:${event.generation ?? 0}:${event.attempt ?? 1}`, event.decisionId);
    }
  }
  const byDecision = new Map();
  for (const event of uniqueEvents) {
    const decisionId = event.ticketId
      ? ticketOwners.get(`${event.ticketId}:${event.generation ?? 0}:${event.attempt ?? 1}`) ?? event.decisionId
      : event.decisionId;
    const grouped = byDecision.get(decisionId) ?? [];
    grouped.push(event);
    byDecision.set(decisionId, grouped);
  }
  const first = (grouped, stage) => grouped.filter((event) => event.stage === stage)
    .sort((left, right) => (left.atMs ?? 0) - (right.atMs ?? 0))[0];
  const interval = (end, start) => Number.isSafeInteger(end) && Number.isSafeInteger(start) && end >= start ? end - start : null;
  const heroSelections = [];
  for (const grouped of byDecision.values()) {
    const schedule = first(grouped, "work_schedule") ?? first(grouped, "next_schedule");
    const committed = first(grouped, "hero_canonical_write");
    if (!schedule || !committed || schedule.heroSelection === false) continue;
    const alarm = first(grouped, "alarm_entry");
    const send = first(grouped, "queue_send_end");
    const received = first(grouped, "queue_receive");
    const stage = (name) => first(grouped, name)?.elapsedMs ?? null;
    const predecessorCommit = uniqueEvents.filter((event) => event.roomId === schedule.roomId
      && ["hero_selection_started", "hero_human_commit", "hero_canonical_write"].includes(event.stage)
      && Number.isSafeInteger(schedule.createdAtMs) && Number.isSafeInteger(event.atMs)
      && event.atMs <= schedule.createdAtMs)
      .sort((left, right) => (left.atMs ?? 0) - (right.atMs ?? 0)).at(-1);
    const d1At = (name) => {
      const event = first(grouped, name);
      return event ? {
        roundTrips: event.d1RoundTrips ?? null,
        reads: event.d1ReadRoundTrips ?? null,
        writes: event.d1WriteRoundTrips ?? null,
        statements: event.d1Statements ?? null,
      } : null;
    };
    heroSelections.push({
      roomCode: grouped[0]?.roomCode ?? null,
      roomId: grouped[0]?.roomId ?? null,
      seat: committed.actorSeat ?? null,
      createToCanonicalWriteMs: interval(committed.atMs, schedule.createdAtMs),
      priorHeroCommitToEligibilityMs: interval(schedule.createdAtMs, predecessorCommit?.atMs),
      priorHeroCommitStage: predecessorCommit?.stage ?? null,
      intentionalDelayMs: interval(schedule.availableAtMs, schedule.createdAtMs),
      alarmLatenessMs: interval(alarm?.atMs, alarm?.dueAtMs),
      queueTransportWaitMs: interval(received?.atMs, send?.atMs),
      queueSendMs: stage("queue_send_end"),
      claimMs: stage("claim"),
      dispatchMs: stage("dispatch_end"),
      authMs: stage("hero_auth"),
      nestedAuthMs: stage("hero_auth_nested") ?? stage("hero_auth_cache"),
      routeReadsMs: stage("hero_route_reads"),
      decisionMs: stage("hero_decision"),
      canonicalWriteMs: committed.elapsedMs,
      workConsumedMs: stage("work_consumed"),
      successorScheduleMs: stage("successor_schedule"),
      doCompletionMs: stage("do_completion"),
      d1AtDispatchStart: d1At("dispatch_start"),
      d1AtDispatchEnd: d1At("dispatch_end"),
      d1AtNextSchedule: d1At("next_schedule"),
    });
  }
  const incomplete = [...byDecision.entries()].flatMap(([decisionId, grouped]) => {
    const hasSchedule = grouped.some((event) => event.stage === "work_schedule" || event.stage === "next_schedule");
    const hasCanonicalWrite = grouped.some((event) => event.stage === "hero_canonical_write");
    const heroSelection = grouped.some((event) => event.heroSelection === true) || hasCanonicalWrite;
    return heroSelection && hasSchedule !== hasCanonicalWrite ? [{ decisionId, roomId: grouped[0]?.roomId ?? null,
      missing: hasSchedule ? "hero_canonical_write" : "work_schedule" }] : [];
  });
  return {
    measurement: "Worker/D1/Queue wall milliseconds; not CPU",
    roomFilter: roomId?.toLowerCase() ?? null,
    eventCount: uniqueEvents.length,
    heroChoiceCreateToCanonicalWrite: distribution(heroSelections.map((sample) => sample.createToCanonicalWriteMs)),
    heroSelections,
    incomplete,
    intervals: {
      intentionalDelay: distribution(heroSelections.map((sample) => sample.intentionalDelayMs)),
      alarmLateness: distribution(heroSelections.map((sample) => sample.alarmLatenessMs)),
      queueTransportWait: distribution(heroSelections.map((sample) => sample.queueTransportWaitMs)),
    },
    stages: Object.fromEntries([...stageValues].sort(([left], [right]) => left.localeCompare(right))
      .map(([stage, values]) => [stage, distribution(values)])),
  };
}

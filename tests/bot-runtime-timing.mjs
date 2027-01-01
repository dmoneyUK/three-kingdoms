const TIMING_EVENT_NAME = "bot_runtime_timing";
const MAX_TAIL_JSON_RECORD_CHARACTERS = 1_000_000;
const ALLOWED_STAGES = new Set([
  "work_schedule", "alarm_entry", "alarm_retry_entry", "queue_send_start", "queue_send_call", "queue_send_end", "queue_send_failed", "queue_send_unknown",
  "queue_receive", "claim", "dispatch_start", "dispatch_end", "hero_auth", "hero_auth_nested", "hero_auth_cache",
  "hero_selection_started", "hero_human_commit", "hero_route_reads", "hero_lease_renewal", "hero_decision",
  "hero_canonical_write", "begin_match", "work_consumed", "successor_schedule", "do_completion", "next_schedule",
]);
const D1_AWAIT_KINDS = new Set(["read", "write", "batch_read", "batch_write", "batch_unknown"]);

function parseLocalD1Await(value) {
  const bounded = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  if (!value || !bounded(value.startWallMs, Number.MAX_SAFE_INTEGER) || !bounded(value.elapsedMs, 180_000)
    || typeof value.clockStable !== "boolean" || !bounded(value.uncovered, 4096) || !bounded(value.inFlight, 4096)
    || !bounded(value.omitted, 4096) || !Array.isArray(value.spans) || value.spans.length > 96) return null;
  if (value.spans.some((span) => !span || !D1_AWAIT_KINDS.has(span.kind)
    || !bounded(span.startMs, value.elapsedMs) || !bounded(span.endMs, value.elapsedMs) || span.endMs < span.startMs)) return null;
  return { startWallMs: value.startWallMs, elapsedMs: value.elapsedMs, clockStable: value.clockStable,
    uncovered: value.uncovered, inFlight: value.inFlight, omitted: value.omitted,
    spans: value.spans.map(({ kind, startMs, endMs }) => ({ kind, startMs, endMs })) };
}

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

// Wall-clock intervals are clipped to the smoke budget. Unioning first avoids
// counting overlapping requests or concurrent work twice.
function intervalUnion(spans, deadlineMs) {
  const ordered = spans.flatMap(([start, end]) => {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return [];
    const clipped = [Math.max(0, start), Math.min(deadlineMs, end)];
    return clipped[1] > clipped[0] ? [clipped] : [];
  }).sort(([a], [b]) => a - b);
  const union = [];
  for (const [start, end] of ordered) {
    const previous = union.at(-1);
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else union.push([start, end]);
  }
  return union;
}

function unionDuration(spans) {
  return spans.reduce((total, [start, end]) => total + end - start, 0);
}

function unionOverlap(left, right) {
  let i = 0, j = 0, total = 0;
  while (i < left.length && j < right.length) {
    total += Math.max(0, Math.min(left[i][1], right[j][1]) - Math.max(left[i][0], right[j][0]));
    if (left[i][1] <= right[j][1]) i += 1;
    else j += 1;
  }
  return total;
}

function summarizeLocalD1Await(trace, start, end, dispatch) {
  const deadline = trace?.localDeadlineEvidence?.deadlineOffsetMs;
  const observerEntries = trace?.localDeadlineEvidence?.observerSpanEvidence?.entries;
  const observerAvailable = Number.isSafeInteger(deadline) && deadline > 0 && deadline <= end - start
    && Array.isArray(observerEntries) && observerEntries.length <= 64
    && observerEntries.every((entry) => Number.isSafeInteger(entry?.startOffsetMs)
      && Number.isSafeInteger(entry?.endOffsetMs) && entry.startOffsetMs >= 0 && entry.endOffsetMs >= entry.startOffsetMs);
  const observer = observerAvailable
    ? intervalUnion(observerEntries.map(({ startOffsetMs, endOffsetMs }) => [startOffsetMs, endOffsetMs]), deadline) : [];
  const ordered = [...dispatch].sort(([a], [b]) => a.atMs - b.atMs);
  const usable = ordered.flatMap(([a, b], index) => {
    const evidence = b.localD1Await;
    if (!evidence || evidence.startWallMs < a.atMs - 25
      || evidence.startWallMs + evidence.elapsedMs > b.atMs + 25) return [];
    return [{ evidence, ordinal: index + 1 }];
  });
  const entries = usable.slice(-64).map(({ evidence: e, ordinal }) => {
    const relative = e.spans.map(({ startMs, endMs }) => [e.startWallMs - start + startMs, e.startWallMs - start + endMs]);
    const nominal = observerAvailable && e.clockStable ? intervalUnion(relative, deadline) : null;
    const monotonic = intervalUnion(e.spans.map(({ startMs, endMs }) => [startMs, endMs]), e.elapsedMs);
    return {
      ordinal, dispatchElapsedMs: e.elapsedMs, clockStable: e.clockStable,
      coveredSpans: e.spans.length, coveredUnionMs: unionDuration(monotonic),
      uncoveredKnownCalls: e.uncovered, inFlight: e.inFlight, omittedSpans: e.omitted,
      byKind: Object.fromEntries([...D1_AWAIT_KINDS].map((kind) => {
        const spans = e.spans.filter((span) => span.kind === kind);
        return [kind, { count: spans.length, durationMs: distribution(spans.map((span) => span.endMs - span.startMs)) }];
      })),
      longestSpans: [...e.spans].sort((a, b) => (b.endMs - b.startMs) - (a.endMs - a.startMs)).slice(0, 3)
        .map(({ kind, startMs, endMs }) => ({ kind, startMs, durationMs: endMs - startMs })),
      nominalObserverOverlapMs: nominal === null ? null : unionOverlap(nominal, observer),
      verifiedObserverOverlapMs: null,
    };
  });
  return {
    pairedDispatches: ordered.length, usableDispatches: usable.length,
    missingOrInvalidDispatches: ordered.length - usable.length, omittedDecisions: Math.max(0, usable.length - 64),
    clock: "worker_monotonic_spans; cross_process_wall_offset_unverified",
    coverage: "wrapped_d1_promises_only; known_unwrapped_calls_counted; other_direct_access_unknown",
    overlap: "nominal_wall_alignment_only; cross_process_offset_unbounded; not_causation",
    coveredUnionMs: distribution(entries.map((entry) => entry.coveredUnionMs)),
    nominalObserverOverlapMs: distribution(entries.flatMap((entry) => entry.nominalObserverOverlapMs === null
      ? [] : [entry.nominalObserverOverlapMs])),
    entries,
  };
}

function summarizeC07IntervalEvidence(trace, start, end, dispatch, links) {
  const evidence = trace?.localDeadlineEvidence;
  const deadlineMs = evidence?.deadlineOffsetMs;
  const spans = evidence?.observerSpanEvidence;
  if (!Number.isSafeInteger(deadlineMs) || deadlineMs <= 0 || deadlineMs > end - start
    || !Array.isArray(spans?.entries) || spans.entries.length > 64) {
    return { availability: "unavailable", reason: "bounded_observer_intervals_unavailable" };
  }
  const valid = spans.entries.filter((entry) => {
    const a = entry?.startOffsetMs, b = entry?.endOffsetMs;
    return Number.isSafeInteger(a) && Number.isSafeInteger(b) && a >= 0 && b >= a;
  });
  const observer = intervalUnion(valid.map(({ startOffsetMs: a, endOffsetMs: b }) => [a, b]), deadlineMs);
  const dispatchSpans = dispatch.map(([a, b]) => [a.atMs - start, b.atMs - start]);
  const scheduledToReady = [], readyToDispatch = [];
  let invalidAvailability = 0;
  for (const [, schedule, next] of links) {
    const available = schedule.availableAtMs;
    if (!Number.isSafeInteger(available) || available < 0 || available > next.atMs) {
      invalidAvailability += 1;
      continue;
    }
    // Work may already be available when the schedule event is emitted.
    const ready = Math.max(schedule.atMs, available);
    scheduledToReady.push([schedule.atMs - start, ready - start]);
    readyToDispatch.push([ready - start, next.atMs - start]);
  }
  const summarize = (intervals) => {
    const union = intervalUnion(intervals, deadlineMs);
    const duration = unionDuration(union);
    const overlap = observer.length ? unionOverlap(union, observer) : null;
    return { intervals: intervals.length, unionMs: intervals.length ? duration : null,
      retainedObserverOverlapMs: intervals.length ? overlap : null,
      outsideRetainedObserverMs: intervals.length && overlap !== null ? duration - overlap : null };
  };
  return {
    availability: "partial_wall_clock_observation",
    deadlineMs,
    observer: { retained: spans.entries.length, omitted: Number.isSafeInteger(spans.omitted) ? spans.omitted : null,
      invalid: spans.entries.length - valid.length, afterDeadline: valid.filter(({ endOffsetMs }) => endOffsetMs > deadlineMs).length,
      unionWithinDeadlineMs: valid.length ? unionDuration(observer) : null },
    scheduling: { linked: links.length, invalidOrClockInconsistentAvailability: invalidAvailability,
      scheduledToReadyMs: distribution(scheduledToReady.map(([a, b]) => b - a)),
      readyToDispatchMs: distribution(readyToDispatch.map(([a, b]) => b - a)) },
    withinDeadline: { dispatch: summarize(dispatchSpans), scheduledToReady: summarize(scheduledToReady),
      readyToDispatch: summarize(readyToDispatch),
      combined: summarize([...dispatchSpans, ...scheduledToReady, ...readyToDispatch]) },
    limitations: "retained observer intervals only; cross-process clock skew unverified; overlap is not causation; D1 elapsed unavailable",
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
        if (value.stage === "queue_send_call" && Number.isSafeInteger(value.sendCallStartedAtMs) && value.sendCallStartedAtMs >= 0) {
          event.sendCallStartedAtMs = value.sendCallStartedAtMs;
        }
        if (typeof value.heroSelection === "boolean") event.heroSelection = value.heroSelection;
        if (typeof value.roomId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.roomId)) {
          event.roomId = value.roomId.toLowerCase();
        }
        if (typeof value.ticketId === "string" && /^[0-9a-f-]{36}$/i.test(value.ticketId)) event.ticketId = value.ticketId;
        if (typeof value.cacheHit === "boolean") event.cacheHit = value.cacheHit;
        if (value.stage === "dispatch_end") {
          const awaitEvidence = parseLocalD1Await(value.localD1Await);
          if (awaitEvidence) event.localD1Await = awaitEvidence;
        }
        events.push(event);
      }
    } catch { /* Ignore Wrangler prefixes and unrelated Worker output. */ }
  }
  return events;
}

/** Read only the named local C07 failure's existing TAP trace. */
export function parseLocalC07Failure(testOutput) {
  const lines = String(testOutput).split(/\r?\n/);
  const start = lines.findIndex((line) => /^\s*not ok \d+ - C07\/D64 local headless smoke\b/.test(line));
  if (start < 0) return null;
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(?:# Subtest:|not ok \d+ -|ok \d+ -)/.test(line)) break;
    const marker = line.indexOf('{"code":"smoke_deadline"');
    if (marker < 0) continue;
    try {
      const failure = JSON.parse(line.slice(marker));
      const trace = failure.trace;
      if (failure.code === "smoke_deadline" && trace?.profile === "local-sustained") return { trace };
    } catch { /* A truncated trace cannot establish room identity. */ }
  }
  return { trace: null };
}

/**
 * Failure-only local C07 evidence. Identifiers are used in memory for exact
 * joins and never returned. Missing/ambiguous pairs are counted, not estimated.
 */
export function summarizeLocalC07FailureTimings(events, trace) {
  const roomId = trace?.roomId;
  if (typeof roomId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(roomId)) {
    return { availability: "unavailable", reason: "c07_trace_identity_unavailable" };
  }
  const end = Number.isSafeInteger(trace.lastProgressAt) && Number.isSafeInteger(trace.lastProgressAgeMs)
    ? trace.lastProgressAt + trace.lastProgressAgeMs : null;
  const start = Number.isSafeInteger(end) && Number.isSafeInteger(trace.elapsedMs) ? end - trace.elapsedMs : null;
  if (!Number.isSafeInteger(end) || !Number.isSafeInteger(start) || start < 0 || end < start) {
    return { availability: "unavailable", reason: "c07_trace_window_unavailable" };
  }
  const roomEvents = events.filter((event) => event.roomId === roomId.toLowerCase());
  const scoped = roomEvents.filter((event) => Number.isSafeInteger(event.atMs) && event.atMs >= start && event.atMs <= end);
  const unique = [...new Map(scoped.map((event) => [JSON.stringify(event), event])).values()];
  if (unique.length === 0) return { availability: "unavailable", reason: "no_exact_room_events_in_trace_window" };

  const stage = (name) => unique.filter((event) => event.stage === name);
  const timed = (name) => distribution(stage(name).map((event) => event.elapsedMs));
  const sameTicket = (a, b) => typeof a.ticketId === "string" && a.ticketId === b.ticketId
    && Number.isSafeInteger(a.generation) && a.generation === b.generation;
  const sameDecision = (a, b) => sameTicket(a, b) && a.decisionId === b.decisionId;
  const interval = (a, b) => Number.isSafeInteger(a.atMs) && Number.isSafeInteger(b.atMs) && b.atMs >= a.atMs
    ? b.atMs - a.atMs : null;
  // Require uniqueness in both directions; retries and duplicate claims remain unavailable.
  const pair = (left, right, matches) => {
    const candidates = left.map((a) => right.filter((b) => matches(a, b)));
    const uses = new Map();
    for (const list of candidates) for (const b of list) uses.set(b, (uses.get(b) ?? 0) + 1);
    return left.flatMap((a, index) => candidates[index].length === 1 && uses.get(candidates[index][0]) === 1
      ? [[a, candidates[index][0]]] : []);
  };
  const sendStarts = stage("queue_send_start"), sendCalls = stage("queue_send_call"), send = stage("queue_send_end");
  const receive = stage("queue_receive"), claims = stage("claim");
  const starts = stage("dispatch_start"), ends = stage("dispatch_end"), consumed = stage("work_consumed");
  const next = stage("next_schedule"), successors = stage("successor_schedule");
  const sendReceive = pair(send, receive, (a, b) => sameTicket(a, b) && interval(a, b) !== null);
  const receiveClaim = pair(receive, claims, (a, b) => sameTicket(a, b) && b.decisionId === b.ticketId
    && Number.isSafeInteger(b.elapsedMs) && b.elapsedMs >= 0 && b.atMs - b.elapsedMs >= a.atMs);
  const claimDispatch = pair(receiveClaim.map(([, claim]) => claim), starts,
    (a, b) => sameTicket(a, b) && interval(a, b) !== null);
  const dispatch = pair(starts, ends, (a, b) => sameDecision(a, b) && interval(a, b) === b.elapsedMs);

  const sameSchedule = (a, b) => ["createdAtMs", "availableAtMs", "dueAtMs", "actorSeat", "generation"]
    .every((key) => Number.isSafeInteger(a[key]) && a[key] === b[key])
    && a.decisionId !== b.decisionId && interval(b, a) !== null
    // Both events are emitted by the same scheduling call, with the same start clock.
    && Math.abs((a.atMs - a.elapsedMs) - (b.atMs - b.elapsedMs)) <= 2;
  const schedules = pair(successors, next, sameSchedule);
  const linkCandidates = schedules.flatMap(([previous, following]) => {
    const before = consumed.filter((event) => sameDecision(event, previous) && interval(event, previous) !== null);
    const after = starts.filter((event) => event.decisionId === following.decisionId && interval(following, event) !== null);
    return before.length === 1 && after.length === 1 ? [[before[0], previous, after[0]]] : [];
  });
  const linkUses = new Map();
  for (const [before, , after] of linkCandidates) {
    linkUses.set(before, (linkUses.get(before) ?? 0) + 1);
    linkUses.set(after, (linkUses.get(after) ?? 0) + 1);
  }
  const links = linkCandidates.filter(([before, , after]) => linkUses.get(before) === 1 && linkUses.get(after) === 1);
  // Join transport stages by ticket and generation before checking clocks.
  // Retries or ambiguous tickets must not be turned into elapsed durations.
  const sendsByReceive = new Map(pair(send, receive, (a, b) =>
    sameTicket(a, b) && b.decisionId === b.ticketId).map(([a, b]) => [b, a]));
  const receivesByClaim = new Map(pair(receive, claims, (a, b) =>
    sameTicket(a, b) && a.decisionId === a.ticketId && b.decisionId === b.ticketId).map(([a, b]) => [b, a]));
  const claimsByStart = new Map(pair(claims, starts, (a, b) =>
    sameTicket(a, b) && a.decisionId === a.ticketId).map(([a, b]) => [b, a]));
  const observerEvidence = trace?.localDeadlineEvidence;
  const deadlineMs = observerEvidence?.deadlineOffsetMs;
  const observerEntries = observerEvidence?.observerSpanEvidence?.entries;
  const observer = Number.isSafeInteger(deadlineMs) && deadlineMs > 0 && deadlineMs <= end - start
    && Array.isArray(observerEntries) && observerEntries.length <= 64
    ? intervalUnion(observerEntries.flatMap((entry) => {
      const a = entry?.startOffsetMs, b = entry?.endOffsetMs;
      return Number.isSafeInteger(a) && Number.isSafeInteger(b) && a >= 0 && b >= a ? [[a, b]] : [];
    }), deadlineMs) : null;
  const overlap = (a, b) => observer?.length
    ? unionOverlap(intervalUnion([[a - start, b - start]], deadlineMs), observer) : null;
  let invalidReady = 0, missingStages = 0, inconsistentStages = 0;
  let missingSendStart = 0, ambiguousSendStart = 0, inconsistentSendClock = 0;
  const sendStageSpans = { readyToSendStart: [], sendStartToSendEnd: [] };
  let missingCallBoundary = 0, ambiguousCallBoundary = 0, inconsistentCallClock = 0;
  const sendCallSpans = { attemptPossibleToCallStart: [], queueSendAwait: [] };
  const linkedStages = links.flatMap(([, schedule, dispatchStart]) => {
    const available = schedule.availableAtMs;
    if (!Number.isSafeInteger(available) || available < 0 || !Number.isSafeInteger(schedule.atMs)
      || Math.max(schedule.atMs, available) > dispatchStart.atMs) {
      invalidReady += 1;
      return [];
    }
    const ready = Math.max(schedule.atMs, available);
    const claim = claimsByStart.get(dispatchStart);
    const received = claim && receivesByClaim.get(claim);
    const sent = received && sendsByReceive.get(received);
    const base = { readyToDispatchMs: dispatchStart.atMs - ready,
      retainedObserverOverlapMs: overlap(ready, dispatchStart.atMs) };
    if (!claim || !received || !sent) {
      missingStages += 1;
      return [{ ...base, status: "missing_or_ambiguous", stageMs: null, stageObserverOverlapMs: null }];
    }
    const claimStart = claim.atMs - claim.elapsedMs;
    if (!Number.isSafeInteger(claim.elapsedMs) || claim.elapsedMs < 0 || !Number.isSafeInteger(claimStart)
      || ready > sent.atMs || sent.atMs > received.atMs || received.atMs > claimStart
      || claim.atMs > dispatchStart.atMs) {
      inconsistentStages += 1;
      return [{ ...base, status: "inconsistent_clock_or_order", stageMs: null, stageObserverOverlapMs: null }];
    }
    // A send-start marks the earliest possible attempt, not entry into Queue.send.
    // Require a unique event in both directions, including the recorded attempt.
    const matchingStarts = sendStarts.filter((event) => sameDecision(event, sent));
    if (matchingStarts.length === 0) missingSendStart += 1;
    else if (matchingStarts.length !== 1 || send.filter((event) => sameDecision(matchingStarts[0], event)).length !== 1) {
      ambiguousSendStart += 1;
    } else {
      const sentStart = matchingStarts[0];
      if (!Number.isSafeInteger(sentStart.attempt) || sentStart.attempt < 1 || sentStart.attempt !== sent.attempt
        || sentStart.elapsedMs !== 0 || ready > sentStart.atMs || !Number.isSafeInteger(sent.elapsedMs)
        || sent.elapsedMs < 0 || interval(sentStart, sent) !== sent.elapsedMs) {
        inconsistentSendClock += 1;
      } else {
        sendStageSpans.readyToSendStart.push([ready, sentStart.atMs]);
        sendStageSpans.sendStartToSendEnd.push([sentStart.atMs, sent.atMs]);
      }
    }
    // The call event is emitted after the await. Match the exact attempt,
    // never treating the earlier attempt-possible timestamp as RPC entry.
    const attemptStarts = sendStarts.filter((event) => sameDecision(event, sent) && event.attempt === sent.attempt);
    const calls = sendCalls.filter((event) => sameDecision(event, sent) && event.attempt === sent.attempt);
    if (!Number.isSafeInteger(sent.attempt) || sent.attempt < 1 || attemptStarts.length === 0 || calls.length === 0) {
      missingCallBoundary += 1;
    } else if (attemptStarts.length !== 1 || calls.length !== 1) {
      ambiguousCallBoundary += 1;
    } else {
      const possible = attemptStarts[0], call = calls[0], callStart = call.sendCallStartedAtMs;
      if (possible.elapsedMs !== 0 || !Number.isSafeInteger(callStart) || !Number.isSafeInteger(call.elapsedMs)
        || call.elapsedMs < 0 || !Number.isSafeInteger(call.atMs) || call.atMs !== sent.atMs
        || callStart < possible.atMs || call.atMs - callStart !== call.elapsedMs
        || sent.elapsedMs !== sent.atMs - possible.atMs) {
        inconsistentCallClock += 1;
      } else {
        sendCallSpans.attemptPossibleToCallStart.push([possible.atMs, callStart]);
        sendCallSpans.queueSendAwait.push([callStart, call.atMs]);
      }
    }
    const spans = { readyToSendEnd: [ready, sent.atMs], sendEndToReceive: [sent.atMs, received.atMs],
      receiveToClaimStart: [received.atMs, claimStart], claim: [claimStart, claim.atMs],
      claimEndToDispatch: [claim.atMs, dispatchStart.atMs] };
    return [{ ...base, status: "linked",
      stageMs: Object.fromEntries(Object.entries(spans).map(([name, [a, b]]) => [name, b - a])),
      stageObserverOverlapMs: Object.fromEntries(Object.entries(spans).map(([name, [a, b]]) => [name, overlap(a, b)])) }];
  });
  const slowestLinkedStages = [...linkedStages].sort((a, b) => b.readyToDispatchMs - a.readyToDispatchMs).slice(0, 3);
  const linkedStageEvidence = { selection: "slowest_3_ready_to_dispatch", limit: 3, predecessorSuccessorLinks: links.length,
    invalidReady, missingOrAmbiguousStages: missingStages, inconsistentClockOrOrder: inconsistentStages,
    completeStages: linkedStages.length - missingStages - inconsistentStages,
    clock: "cross_process_wall_clock_skew_unverified; send_to_receive_includes_scheduling; claim_to_dispatch_includes_pre_dispatch_work",
    observer: "retained_intervals_within_deadline_only; overlap_is_not_causation",
    sendStages: { complete: sendStageSpans.readyToSendStart.length, missingOrAmbiguousChain: missingStages,
      inconsistentChain: invalidReady + inconsistentStages, missingSendStart, ambiguousSendStart, inconsistentSendClock,
      durationMs: Object.fromEntries(Object.entries(sendStageSpans).map(([name, spans]) =>
        [name, distribution(spans.map(([a, b]) => b - a))])),
      retainedObserverOverlapMs: Object.fromEntries(Object.entries(sendStageSpans).map(([name, spans]) =>
        [name, distribution(spans.map(([a, b]) => overlap(a, b)).filter((value) => value !== null))])),
      limits: "send_start_is_attempt_possible_not_rpc_entry; send_end_to_receive_includes_scheduling; clock_skew_unverified" },
    sendCallStages: { complete: sendCallSpans.queueSendAwait.length, missingOrAmbiguousChain: missingStages,
      missingCallBoundary, ambiguousCallBoundary, inconsistentCallClock,
      durationMs: Object.fromEntries(Object.entries(sendCallSpans).map(([name, spans]) =>
        [name, distribution(spans.map(([a, b]) => b - a))])),
      retainedObserverOverlapMs: Object.fromEntries(Object.entries(sendCallSpans).map(([name, spans]) =>
        [name, distribution(spans.map(([a, b]) => overlap(a, b)).filter((value) => value !== null))])),
      limits: "local_test_only; actual_await_wall_time; missing_or_ambiguous_attempts_not_estimated" },
    entries: slowestLinkedStages.map((entry, index) => ({ rank: index + 1, ...entry })) };
  const d1Keys = ["d1RoundTrips", "d1ReadRoundTrips", "d1WriteRoundTrips", "d1BatchRoundTrips", "d1Statements"];
  const d1Delta = (a, b) => d1Keys.every((key) => Number.isSafeInteger(a[key])
    && Number.isSafeInteger(b[key]) && a[key] >= 0 && b[key] >= a[key] && b[key] < (key === "d1Statements" ? 4096 : 2048))
    ? Object.fromEntries(d1Keys.map((key) => [key, b[key] - a[key]])) : null;
  const d1 = dispatch.flatMap(([a, b]) => {
    const counts = d1Delta(a, b);
    return counts ? [counts] : [];
  });
  // Only a uniquely linked predecessor and schedule can describe this dispatch's
  // preceding gap. A missing link or counter stays null, never zero.
  const linkByStart = new Map(links.map(([before, schedule, after]) => [after, { before, schedule }]));
  const orderedDispatch = [...dispatch].sort(([a], [b]) => a.atMs - b.atMs);
  const linkLimit = 64;
  const dispatchLinks = orderedDispatch.slice(-linkLimit).map(([a, b], index) => {
    const link = linkByStart.get(a);
    return {
      ordinal: orderedDispatch.length - Math.min(orderedDispatch.length, linkLimit) + index + 1,
      startOffsetMs: a.atMs - start, endOffsetMs: b.atMs - start, dispatchElapsedMs: b.elapsedMs,
      predecessorConsumedOffsetMs: link ? link.before.atMs - start : null,
      successorScheduleOffsetMs: link ? link.schedule.atMs - start : null,
      consumedToDispatchMs: link ? interval(link.before, a) : null,
      successorScheduleToDispatchMs: link ? interval(link.schedule, a) : null,
      coveredD1Counts: d1Delta(a, b),
    };
  });
  const countStats = (values) => ({
    samples: values.length, total: values.length ? values.reduce((sum, value) => sum + value, 0) : null,
    p50: percentile(values, 0.50), p95: percentile(values, 0.95), max: values.length ? Math.max(...values) : null,
  });
  const observedStageCounts = Object.fromEntries([...ALLOWED_STAGES].map((name) => [name, stage(name).length]));
  return {
    availability: "partial_observation",
    measurement: "local wall time; send-end to receive includes scheduling; D1 counters are not durations",
    observedStageCounts,
    wallMs: { queueSend: timed("queue_send_end"), dispatch: timed("dispatch_end"), workConsumed: timed("work_consumed"),
      doCompletion: timed("do_completion"), queueClaim: distribution(receiveClaim.map(([, event]) => event.elapsedMs)),
      sendEndToReceive: distribution(sendReceive.map(([a, b]) => interval(a, b))),
      claimToDispatch: distribution(claimDispatch.map(([a, b]) => interval(a, b))),
      consumedToNextDispatch: distribution(links.map(([a, , b]) => interval(a, b))),
      successorScheduleToNextDispatch: distribution(links.map(([, a, b]) => interval(a, b))) },
    coverage: { duplicateRecords: scoped.length - unique.length, sendReceivePairs: sendReceive.length,
      unpairedSends: send.length - sendReceive.length, unpairedReceives: receive.length - sendReceive.length,
      receiveClaimPairs: receiveClaim.length, unpairedClaimsOrOtherClaimEvents: claims.length - receiveClaim.length,
      claimDispatchPairs: claimDispatch.length, dispatchPairs: dispatch.length, unpairedDispatchEnds: ends.length - dispatch.length,
      schedulePairs: schedules.length, predecessorSuccessorLinks: links.length,
      unpairedSuccessorSchedules: successors.length - schedules.length, missingOrAmbiguousLinks: schedules.length - links.length,
      dispatchesWithD1Counters: d1.length, dispatchEndsWithoutUsableD1: ends.length - d1.length,
      unwrappedD1Coverage: "unknown_beyond_known_raw_calls",
      d1ElapsedMs: "see_local_opt_in_d1_await_evidence" },
    dispatchLinkEvidence: { selection: "last_64_by_dispatch_start", limit: linkLimit,
      totalPairedDispatches: orderedDispatch.length, omitted: Math.max(0, orderedDispatch.length - linkLimit),
      pairedDispatchesWithoutPredecessor: orderedDispatch.filter(([a]) => !linkByStart.has(a)).length,
      predecessorLinksWithoutPairedDispatch: links.filter(([, , a]) => !orderedDispatch.some(([s]) => s === a)).length,
      invalidRoomTimestamps: roomEvents.filter((event) => !Number.isSafeInteger(event.atMs)).length,
      outsideTraceWindow: roomEvents.filter((event) => Number.isSafeInteger(event.atMs)
        && (event.atMs < start || event.atMs > end)).length,
      dispatchEndsWithoutConsistentClockPair: ends.filter((b) => starts.some((a) => sameDecision(a, b))
        && !starts.some((a) => sameDecision(a, b) && interval(a, b) === b.elapsedMs)).length,
      clock: "wall_clock_offsets; dispatch_pairs_require_elapsed_agreement; cross_process_skew_unverified",
      entries: dispatchLinks },
    intervalEvidence: summarizeC07IntervalEvidence(trace, start, end, dispatch, links),
    localD1AwaitEvidence: summarizeLocalD1Await(trace, start, end, dispatch),
    linkedStageEvidence,
    d1CounterDeltas: Object.fromEntries(d1Keys.map((key) => [key, countStats(d1.map((sample) => sample[key]))])),
  };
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

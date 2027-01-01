import assert from "node:assert/strict";
import test from "node:test";
import { createCloudflareBotRuntimeTimingCollector, parseBotRuntimeTimingLines, parseCloudflareBotRuntimeTimingLine,
  summarizeBotRuntimeTimings, summarizeLocalC07FailureTimings } from "./bot-runtime-timing.mjs";

const firstDecision = "d713f8a3-55c2-4b45-8f89-8095bd1557c2";
const secondDecision = "ebf24bf4-652e-4ded-8fb7-8f7f7c5547e1";
const ticketId = "00000000-0000-4000-8000-000000000003";

test("C07 local D1 await evidence is decision-scoped, bounded and clock-qualified", () => {
  const roomId = "0a0a0a0a-1111-4111-8111-111111111111";
  const start = 20_000;
  const base = { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId,
    decisionId: firstDecision, ticketId, generation: 1 };
  const records = [
    { ...base, stage: "dispatch_start", atMs: start + 100, elapsedMs: 0 },
    { ...base, stage: "dispatch_end", atMs: start + 160, elapsedMs: 60, localD1Await: {
      startWallMs: start + 101, elapsedMs: 58, clockStable: true, uncovered: 2, inFlight: 0, omitted: 1,
      spans: [{ kind: "read", startMs: 0, endMs: 20, private: "secret" },
        { kind: "batch_write", startMs: 10, endMs: 30 }, { kind: "write", startMs: 40, endMs: 50 }],
    } },
  ];
  const trace = { roomId, lastProgressAt: start + 9000, lastProgressAgeMs: 1000, elapsedMs: 10_000,
    localDeadlineEvidence: { deadlineOffsetMs: 10_000, observerSpanEvidence: {
      entries: [{ startOffsetMs: 110, endOffsetMs: 125 }, { startOffsetMs: 120, endOffsetMs: 145 }],
    } } };
  const parse = (values) => parseBotRuntimeTimingLines(values.map((value) => JSON.stringify(value)).join("\n"));
  const result = summarizeLocalC07FailureTimings(parse(records), trace).localD1AwaitEvidence;
  assert.equal(result.usableDispatches, 1);
  assert.equal(result.entries[0].coveredUnionMs, 40, "overlapping D1 waits are unioned");
  assert.equal(result.entries[0].nominalObserverOverlapMs, 25);
  assert.equal(result.entries[0].verifiedObserverOverlapMs, null);
  assert.equal(result.entries[0].uncoveredKnownCalls, 2);
  assert.equal(result.entries[0].byKind.batch_write.count, 1);
  assert.equal(JSON.stringify(result).includes("secret"), false);
  assert.equal(JSON.stringify(result).includes(roomId), false);
  const unstable = structuredClone(records);
  unstable[1].localD1Await.clockStable = false;
  assert.equal(summarizeLocalC07FailureTimings(parse(unstable), trace).localD1AwaitEvidence.entries[0].nominalObserverOverlapMs, null);
  const invalid = structuredClone(records);
  invalid[1].localD1Await.spans[0].kind = "secret";
  assert.equal(summarizeLocalC07FailureTimings(parse(invalid), trace).localD1AwaitEvidence.missingOrInvalidDispatches, 1);
});

test("C07 failure evidence links only unique ordered ticket stages for the three slowest successors", () => {
  const roomId = "0a0a0a0a-1111-4111-8111-111111111111";
  const events = [100, 300, 200, 400, 500].flatMap((delay, i) => {
    const ready = 11_000 + i * 1_000;
    const oldDecision = `old-decision-${i}`, decision = `new-decision-${i}`;
    const oldTicket = `old-ticket-${i}`, ticket = `new-ticket-${i}`;
    const event = (stage, atMs, decisionId, ticketId, generation, extra = {}) => ({
      roomId, stage, atMs, decisionId, ticketId, generation, elapsedMs: 0, ...extra,
    });
    const schedule = { createdAtMs: ready, availableAtMs: ready, dueAtMs: ready, actorSeat: 1 };
    return [
      event("work_consumed", ready - 20, oldDecision, oldTicket, i + 1),
      event("successor_schedule", ready + 1, oldDecision, oldTicket, i + 1, { ...schedule, elapsedMs: 11 }),
      event("next_schedule", ready, decision, undefined, i + 1, { ...schedule, elapsedMs: 10 }),
      event("queue_send_start", ready + 4, decision, ticket, i + 2, { attempt: 1 }),
      ...(i === 1 ? [event("queue_send_start", ready + 5, decision, ticket, i + 2, { attempt: 2 })] : []),
      event("queue_send_call", ready + 10, decision, ticket, i + 2,
        { elapsedMs: 3, attempt: 1, sendCallStartedAtMs: ready + 7 }),
      event("queue_send_end", ready + 10, decision, ticket, i + 2, { elapsedMs: 6, attempt: 1 }),
      ...(i === 2 ? [event("queue_send_end", ready + 11, decision, ticket, i + 2, { elapsedMs: 7, attempt: 1 })] : []),
      ...(i === 3 ? [] : [event("queue_receive", ready + 30, ticket, ticket, i + 2)]),
      event("claim", ready + (i === 4 ? 25 : 55), ticket, ticket, i + 2, { elapsedMs: 10 }),
      event("dispatch_start", ready + delay, decision, ticket, i + 2),
    ];
  });
  const trace = { roomId, lastProgressAt: 19_000, lastProgressAgeMs: 1_000, elapsedMs: 10_000,
    localDeadlineEvidence: { deadlineOffsetMs: 10_000,
      observerSpanEvidence: { entries: [{ startOffsetMs: 1_002, endOffsetMs: 1_008 },
        { startOffsetMs: 2_050, endOffsetMs: 2_150 }] } } };
  const result = summarizeLocalC07FailureTimings(events, trace).linkedStageEvidence;
  assert.equal(result.predecessorSuccessorLinks, 5);
  assert.equal(result.completeStages, 2);
  assert.equal(result.missingOrAmbiguousStages, 2);
  assert.equal(result.inconsistentClockOrOrder, 1);
  assert.deepEqual(result.entries.map(({ readyToDispatchMs, status }) => [readyToDispatchMs, status]),
    [[499, "inconsistent_clock_or_order"], [399, "missing_or_ambiguous"], [299, "linked"]]);
  assert.deepEqual(result.entries[2].stageMs, {
    readyToSendEnd: 9, sendEndToReceive: 20, receiveToClaimStart: 15, claim: 10, claimEndToDispatch: 245,
  });
  assert.equal(result.entries[2].retainedObserverOverlapMs, 100);
  assert.equal(result.entries[2].stageObserverOverlapMs.claim, 5);
  assert.equal(result.entries[2].stageObserverOverlapMs.claimEndToDispatch, 95);
  assert.equal(result.sendStages.complete, 1);
  assert.equal(result.sendStages.missingOrAmbiguousChain, 2);
  assert.equal(result.sendStages.inconsistentChain, 1);
  assert.equal(result.sendStages.ambiguousSendStart, 1);
  assert.equal(result.sendStages.missingSendStart, 0);
  assert.equal(result.sendStages.inconsistentSendClock, 0);
  assert.equal(result.sendStages.durationMs.readyToSendStart.p50Ms, 3);
  assert.equal(result.sendStages.durationMs.sendStartToSendEnd.p50Ms, 6);
  assert.equal(result.sendStages.retainedObserverOverlapMs.readyToSendStart.p50Ms, 2);
  assert.equal(result.sendStages.retainedObserverOverlapMs.sendStartToSendEnd.p50Ms, 4);
  assert.equal(result.sendCallStages.complete, 2);
  assert.equal(result.sendCallStages.durationMs.attemptPossibleToCallStart.p50Ms, 3);
  assert.equal(result.sendCallStages.durationMs.queueSendAwait.p50Ms, 3);
  const withoutCall = events.filter((event) => !(event.stage === "queue_send_call" && event.ticketId === "new-ticket-1"));
  assert.equal(summarizeLocalC07FailureTimings(withoutCall, trace).linkedStageEvidence.sendCallStages.missingCallBoundary, 1);
  const duplicateCall = events.find((event) => event.stage === "queue_send_call" && event.ticketId === "new-ticket-1");
  assert.equal(summarizeLocalC07FailureTimings([...events, { ...duplicateCall, sendCallStartedAtMs: duplicateCall.sendCallStartedAtMs + 1,
    elapsedMs: 2 }], trace).linkedStageEvidence.sendCallStages.ambiguousCallBoundary, 1);
  const badCall = events.map((event) => event.stage === "queue_send_call" && event.ticketId === "new-ticket-1"
    ? { ...event, elapsedMs: 2 } : event);
  assert.equal(summarizeLocalC07FailureTimings(badCall, trace).linkedStageEvidence.sendCallStages.inconsistentCallClock, 1);
  const withoutStart = events.filter((event) => !(event.stage === "queue_send_start" && event.ticketId === "new-ticket-0"));
  assert.equal(summarizeLocalC07FailureTimings(withoutStart, trace).linkedStageEvidence.sendStages.missingSendStart, 1);
  const badElapsed = events.map((event) => event.stage === "queue_send_end" && event.ticketId === "new-ticket-0"
    ? { ...event, elapsedMs: 5 } : event);
  assert.equal(summarizeLocalC07FailureTimings(badElapsed, trace).linkedStageEvidence.sendStages.inconsistentSendClock, 1);
  assert.equal(JSON.stringify(result).includes("ticket-"), false);
  assert.equal(JSON.stringify(result).includes(roomId), false);
});

test("P04 timing summaries separate scheduled delay, alarm, Queue, claim and canonical wall time", () => {
  const text = [
    `[wrangler:info] {"component":"bot_scheduler","event":"bot_runtime_timing","roomCode":"ABCDE","decisionId":"${firstDecision}","stage":"work_schedule","elapsedMs":1000,"atMs":1000,"createdAtMs":1000,"availableAtMs":2000}`,
    `{"component":"bot_scheduler","event":"bot_runtime_timing","roomCode":"ABCDE","decisionId":"${firstDecision}","stage":"alarm_entry","elapsedMs":50,"atMs":2050,"dueAtMs":2000,"ticketId":"${ticketId}"}`,
    `{"component":"bot_scheduler","event":"bot_runtime_timing","roomCode":"ABCDE","decisionId":"${firstDecision}","stage":"queue_send_end","elapsedMs":3,"atMs":2060,"ticketId":"${ticketId}"}`,
    `{"component":"bot_scheduler","event":"bot_runtime_timing","roomCode":"ABCDE","decisionId":"${ticketId}","stage":"queue_receive","elapsedMs":0,"atMs":2080,"ticketId":"${ticketId}"}`,
    `{"component":"bot_scheduler","event":"bot_runtime_timing","roomCode":"ABCDE","decisionId":"${firstDecision}","stage":"claim","elapsedMs":7,"atMs":2090,"ticketId":"${ticketId}"}`,
    `{"component":"bot_scheduler","event":"bot_runtime_timing","roomCode":"ABCDE","decisionId":"${firstDecision}","stage":"dispatch_end","elapsedMs":450,"atMs":2500,"ticketId":"${ticketId}"}`,
    `{"component":"bot_scheduler","event":"bot_runtime_timing","roomCode":"ABCDE","decisionId":"${firstDecision}","stage":"hero_canonical_write","elapsedMs":5,"atMs":2605,"actorSeat":0,"ticketId":"${ticketId}"}`,
    `{"component":"bot_scheduler","event":"bot_runtime_timing","roomCode":"ABCDE","decisionId":"${secondDecision}","stage":"work_schedule","elapsedMs":1000,"atMs":3000,"createdAtMs":3000,"availableAtMs":4000}`,
    `{"component":"bot_scheduler","event":"bot_runtime_timing","roomCode":"ABCDE","decisionId":"${secondDecision}","stage":"hero_canonical_write","elapsedMs":18,"atMs":6100,"actorSeat":1}`,
    `{"component":"bot_scheduler","event":"bot_decision_context","hand":["private"]}`,
  ].join("\n");
  const events = parseBotRuntimeTimingLines(text);
  const result = summarizeBotRuntimeTimings(events);
  assert.equal(result.eventCount, 9);
  assert.equal(result.measurement, "Worker/D1/Queue wall milliseconds; not CPU");
  assert.deepEqual(result.heroChoiceCreateToCanonicalWrite, { samples: 2, p50Ms: 1605, p95Ms: 3100, p99Ms: 3100, maxMs: 3100 });
  assert.deepEqual(result.intervals.intentionalDelay, { samples: 2, p50Ms: 1000, p95Ms: 1000, p99Ms: 1000, maxMs: 1000 });
  assert.deepEqual(result.intervals.alarmLateness, { samples: 1, p50Ms: 50, p95Ms: 50, p99Ms: 50, maxMs: 50 });
  assert.deepEqual(result.intervals.queueTransportWait, { samples: 1, p50Ms: 20, p95Ms: 20, p99Ms: 20, maxMs: 20 });
  assert.equal(result.heroSelections.length, 2, "duplicate or incomplete stages do not become another hero choice");
  assert.equal(result.heroSelections[0].seat, 0);
  assert.equal(result.heroSelections[0].claimMs, 7);
  assert.equal(result.heroSelections[0].dispatchMs, 450);
  assert.equal(result.stages.dispatch_end.p50Ms, 450);
  assert.equal(JSON.stringify(result).includes("private"), false);
});

test("P04 an incomplete or empty stage trace stays explicit rather than inventing timings", () => {
  const result = summarizeBotRuntimeTimings(parseBotRuntimeTimingLines("not-json\n{}\n{}"));
  assert.equal(result.eventCount, 0);
  assert.deepEqual(result.heroChoiceCreateToCanonicalWrite, { samples: 0, p50Ms: null, p95Ms: null, p99Ms: null, maxMs: null });
  assert.deepEqual(result.heroSelections, []);
  assert.deepEqual(result.stages, {});
});

test("D100-A timing reader retains ambiguous Queue send outcomes", () => {
  const record = { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE",
    decisionId: firstDecision, stage: "queue_send_unknown", elapsedMs: 0, atMs: 20 };
  const [event] = parseBotRuntimeTimingLines(JSON.stringify(record));
  assert.equal(event?.stage, "queue_send_unknown");
});

test("F06 timing evidence isolates interleaved rooms and retains per-ticket D1 access counts", () => {
  const roomA = "0a0a0a0a-1111-4111-8111-111111111111";
  const roomB = "0b0b0b0b-2222-4222-8222-222222222222";
  const records = [roomA, roomB].flatMap((roomId, index) => {
    const decisionId = index === 0 ? firstDecision : secondDecision;
    return [
      { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId,
        decisionId: index === 0 ? "00000000-0000-4000-8000-000000000010" : "00000000-0000-4000-8000-000000000011",
        stage: "hero_human_commit", elapsedMs: 2, atMs: 900 + index, heroSelection: true },
      { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId, decisionId,
        ticketId: index === 0 ? ticketId : "00000000-0000-4000-8000-000000000004", generation: 10 + index, attempt: 1,
        stage: "work_schedule", elapsedMs: 3, atMs: 1_000 + index, createdAtMs: 1_000 + index,
        availableAtMs: 2_000 + index, heroSelection: true },
      { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId, decisionId,
        ticketId: index === 0 ? ticketId : "00000000-0000-4000-8000-000000000004", generation: 10 + index, attempt: 1,
        stage: "dispatch_start", elapsedMs: 0, atMs: 2_999 + index, d1RoundTrips: 5 + index,
        d1ReadRoundTrips: 3 + index, d1WriteRoundTrips: 2, d1Statements: 8 + index },
      { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId, decisionId,
        ticketId: index === 0 ? ticketId : "00000000-0000-4000-8000-000000000004", generation: 10 + index, attempt: 1,
        stage: "dispatch_end", elapsedMs: 12, atMs: 3_000 + index, d1RoundTrips: 9 + index,
        d1ReadRoundTrips: 5 + index, d1WriteRoundTrips: 4, d1Statements: 15 + index },
      { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId, decisionId,
        ticketId: index === 0 ? ticketId : "00000000-0000-4000-8000-000000000004", generation: 10 + index, attempt: 1,
        stage: "hero_canonical_write", elapsedMs: 2, atMs: 3_001 + index },
      { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId, decisionId,
        ticketId: index === 0 ? ticketId : "00000000-0000-4000-8000-000000000004", generation: 10 + index, attempt: 1,
        stage: "work_consumed", elapsedMs: 5, atMs: 3_005 + index, heroSelection: true },
      { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId, decisionId,
        ticketId: index === 0 ? ticketId : "00000000-0000-4000-8000-000000000004", generation: 10 + index, attempt: 1,
        stage: "successor_schedule", elapsedMs: 8, atMs: 3_010 + index, createdAtMs: 3_008 + index,
        availableAtMs: 4_008 + index, heroSelection: true },
      { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId, decisionId,
        ticketId: index === 0 ? ticketId : "00000000-0000-4000-8000-000000000004", generation: 10 + index, attempt: 1,
        stage: "do_completion", elapsedMs: 10, atMs: 3_020 + index, heroSelection: true },
    ];
  });
  const events = parseBotRuntimeTimingLines(records.map((record) => JSON.stringify(record)).join("\n"));
  const retriedStage = { ...events[1], atMs: events[1].atMs + 5, elapsedMs: 900 };
  const filtered = summarizeBotRuntimeTimings([...events, retriedStage, events[0]], { roomId: roomA });
  assert.equal(filtered.eventCount, 8, "an exact duplicate tail event is deduplicated and the overlapping room is excluded");
  assert.equal(filtered.heroSelections.length, 1);
  assert.equal(filtered.heroSelections[0].priorHeroCommitToEligibilityMs, 100);
  assert.equal(filtered.heroSelections[0].priorHeroCommitStage, "hero_human_commit");
  assert.equal(filtered.heroSelections[0].workConsumedMs, 5);
  assert.equal(filtered.heroSelections[0].successorScheduleMs, 8);
  assert.equal(filtered.heroSelections[0].doCompletionMs, 10);
  assert.deepEqual(filtered.heroSelections[0].d1AtDispatchStart,
    { roundTrips: 5, reads: 3, writes: 2, statements: 8 });
  assert.deepEqual(filtered.heroSelections[0].d1AtDispatchEnd,
    { roundTrips: 9, reads: 5, writes: 4, statements: 15 });
  assert.deepEqual(filtered.incomplete, []);
  assert.equal(JSON.stringify(filtered).includes("hand"), false);
});

test("F06 an incomplete D1 or hero trace stays explicit and is never treated as zero", () => {
  const roomId = "0a0a0a0a-1111-4111-8111-111111111111";
  const event = { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId,
    decisionId: firstDecision, stage: "work_schedule", elapsedMs: 3, atMs: 1_000,
    createdAtMs: 1_000, availableAtMs: 2_000, heroSelection: true };
  const result = summarizeBotRuntimeTimings(parseBotRuntimeTimingLines(JSON.stringify(event)), { roomId });
  assert.deepEqual(result.incomplete, [{ decisionId: firstDecision, roomId, missing: "hero_canonical_write" }]);
  assert.equal(result.heroSelections.length, 0);
  assert.equal(result.heroChoiceCreateToCanonicalWrite.samples, 0);
});

test("F06 distinguishes a bootstrap Queue ticket from an issued Hero ticket that has matching scheduled work", () => {
  const roomId = "0a0a0a0a-1111-4111-8111-111111111111";
  const bootstrap = { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId,
    decisionId: firstDecision, ticketId, generation: 1, attempt: 1, stage: "queue_receive", elapsedMs: 0, atMs: 100 };
  const issuedWithWork = { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId,
    decisionId: secondDecision, ticketId: "00000000-0000-4000-8000-000000000004", generation: 2, attempt: 1,
    stage: "work_schedule", elapsedMs: 1, atMs: 200, createdAtMs: 200, availableAtMs: 1_200, heroSelection: true };
  const result = summarizeBotRuntimeTimings(parseBotRuntimeTimingLines([
    JSON.stringify(bootstrap), JSON.stringify(issuedWithWork),
  ].join("\n")), { roomId });
  assert.deepEqual(result.incomplete, [{ decisionId: secondDecision, roomId, missing: "hero_canonical_write" }],
    "a bootstrap ticket with no Bot-work schedule is legitimate; a Hero ticket backed by scheduled work but without a canonical write stays visibly incomplete");
  assert.equal(result.heroSelections.length, 0);
});

test("F06 a final-Hero initialization recovery is not reported as an incomplete Hero choice", () => {
  const roomId = "0a0a0a0a-1111-4111-8111-111111111111";
  const recovery = { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", roomId,
    decisionId: firstDecision, ticketId, generation: 3, attempt: 1, stage: "work_schedule", elapsedMs: 1, atMs: 200,
    createdAtMs: 200, availableAtMs: 1_200, heroSelection: false };
  const dispatch = { ...recovery, stage: "dispatch_start", elapsedMs: 0, atMs: 1_200 };
  const result = summarizeBotRuntimeTimings(parseBotRuntimeTimingLines([
    JSON.stringify(recovery), JSON.stringify(dispatch),
  ].join("\n")), { roomId });
  assert.deepEqual(result.incomplete, [],
    "an all-Heroes-selected recovery ticket is lifecycle work, not a missing Hero canonical write");
  assert.equal(result.heroSelections.length, 0);
});

test("J07 Cloudflare tail extraction keeps only bounded timing fields", () => {
  const record = JSON.stringify({ logs: [{ message: [JSON.stringify({
    component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE", decisionId: firstDecision,
    ticketId, stage: "hero_auth_cache", elapsedMs: 0, atMs: 10, cacheHit: true,
    hand: ["secret card"], role: "Lord", token: "secret", rawSql: "select hidden state",
  })] }] });
  const [event] = parseCloudflareBotRuntimeTimingLine(record);
  assert.equal(event.stage, "hero_auth_cache");
  assert.equal(event.cacheHit, true);
  assert.equal(event.ticketId, ticketId);
  assert.equal("hand" in event, false);
  assert.equal("role" in event, false);
  assert.equal("token" in event, false);
  assert.equal("rawSql" in event, false);
});

test("J07 captures pretty-printed Wrangler tail records split across stdout chunks", () => {
  const event = { component: "bot_scheduler", event: "bot_runtime_timing", roomCode: "ABCDE",
    decisionId: firstDecision, ticketId, stage: "queue_receive", elapsedMs: 0, atMs: 1_800_000_000_000,
    token: "secret", hand: ["private card"] };
  const tailRecord = JSON.stringify({ outcome: "ok", exceptions: [], logs: [{ level: "log", message: [JSON.stringify(event)] }] }, null, 4);
  const collector = createCloudflareBotRuntimeTimingCollector();
  const chunks = [tailRecord.slice(0, 13), tailRecord.slice(13, 97), tailRecord.slice(97)];
  const events = chunks.flatMap((chunk) => collector.push(chunk));
  assert.equal(events.length, 1);
  assert.equal(events[0].stage, "queue_receive");
  assert.equal(events[0].decisionId, firstDecision);
  assert.equal("token" in events[0], false);
  assert.equal("hand" in events[0], false);
  assert.deepEqual(collector.snapshot(), { completeRecordCount: 1, incompleteRecord: false, oversizedRecordCount: 0 });
});

test("J07 bounds buffered Wrangler tail records and resumes at the next JSON object", () => {
  const collector = createCloudflareBotRuntimeTimingCollector();
  const oversized = JSON.stringify({ padding: "x".repeat(1_000_001), nested: { value: 1 } });
  const valid = JSON.stringify({ outcome: "ok", logs: [{ message: [JSON.stringify({ component: "bot_scheduler",
    event: "bot_runtime_timing", roomCode: "ABCDE", decisionId: firstDecision, stage: "claim", elapsedMs: 1 })] }] });
  const events = collector.push(`${oversized}${valid}`);
  assert.equal(events.length, 1);
  assert.equal(events[0].stage, "claim");
  assert.deepEqual(collector.snapshot(), { completeRecordCount: 1, incompleteRecord: false, oversizedRecordCount: 1 });
});

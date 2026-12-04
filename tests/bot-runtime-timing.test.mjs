import assert from "node:assert/strict";
import test from "node:test";
import { createCloudflareBotRuntimeTimingCollector, parseBotRuntimeTimingLines, parseCloudflareBotRuntimeTimingLine,
  summarizeBotRuntimeTimings } from "./bot-runtime-timing.mjs";

const firstDecision = "d713f8a3-55c2-4b45-8f89-8095bd1557c2";
const secondDecision = "ebf24bf4-652e-4ded-8fb7-8f7f7c5547e1";
const ticketId = "00000000-0000-4000-8000-000000000003";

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

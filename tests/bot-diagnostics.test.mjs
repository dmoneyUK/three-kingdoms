import assert from "node:assert/strict";
import test from "node:test";
import { emitBotDecisionDiagnostic, emitBotDiagnostic, emitBotProgressIssueDiagnostic, emitTargetCardIssueDiagnostic,
  sanitizePersistedBotProgressIssueDiagnostic, runBotSchedulerWake } from "../worker/bot-diagnostics.ts";

const decisionId = "d713f8a3-55c2-4b45-8f89-8095bd1557c2";

test("bot diagnostics use a fixed privacy-safe schema and ignore extra secret fields", () => {
  const lines = [];
  emitBotDiagnostic({ enabled: true, wakeSource: "cron", sink: (line) => lines.push(line) }, {
    event: "bot_work_transition",
    roomCode: "pu99v",
    decisionId,
    previousStatus: "claimed",
    nextStatus: "unsupported",
    errorCode: "unsupported_bot_decision",
    attempts: 99,
    elapsedMs: 999_999,
    token: "token-secret",
    myHand: ["hidden-card"],
    role: "hidden-role",
    pending_json: "private-pending",
    exception: "raw exception secret",
  });

  assert.equal(lines.length, 1);
  const line = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(line).sort(), [
    "attempts", "component", "decisionId", "elapsedMs", "errorCode", "event", "level", "nextStatus", "previousStatus", "roomCode", "version", "wakeSource",
  ].sort());
  assert.equal(line.roomCode, "PU99V");
  assert.equal(line.decisionId, decisionId);
  assert.equal(line.attempts, 3);
  assert.equal(line.elapsedMs, 120_000);
  assert.equal(line.level, "warn");
  for (const secret of ["token-secret", "hidden-card", "hidden-role", "private-pending", "raw exception secret"]) {
    assert.equal(lines[0].includes(secret), false);
  }
});

test("scheduler rejection is logged once with a fixed error code and no exception text", async () => {
  const captured = [];
  const outcome = await runBotSchedulerWake({
    enabled: true,
    wakeSource: "postwrite",
    sink: (line, level) => captured.push({ event: JSON.parse(line), level }),
  }, async () => {
    throw new Error("raw response body token=secret myHand=hidden pending_json=private");
  });

  assert.equal(outcome, null);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].level, "error");
  assert.deepEqual(captured[0].event, {
    component: "bot_scheduler",
    version: 1,
    event: "bot_scheduler_error",
    wakeSource: "postwrite",
    level: "error",
    errorCode: "scheduler_rejected",
  });
  assert.equal(JSON.stringify(captured).includes("raw response body"), false);
  assert.equal(JSON.stringify(captured).includes("secret"), false);
});

test("disabled diagnostics and failing log sinks cannot change scheduler outcomes", async () => {
  const lines = [];
  emitBotDiagnostic({ enabled: false, wakeSource: "cron", sink: (line) => lines.push(line) }, {
    event: "bot_scheduler_error",
    errorCode: "scheduler_rejected",
  });
  assert.equal(lines.length, 0);

  const outcome = await runBotSchedulerWake({ enabled: true, wakeSource: "cron", sink: () => { throw new Error("logger failure"); } }, async () => ({
    roomsConsidered: 1,
    roomsLocked: 1,
    steps: 1,
    consumed: 1,
    unsupported: 1,
    stale: 0,
    failed: 0,
    retries: 0,
  }));
  assert.equal(outcome?.consumed, 1);
});

test("successful-action diagnostics obey a per-wake cap", () => {
  const lines = [];
  const context = { enabled: true, wakeSource: "postwrite", maxSuccessfulTransitions: 2, sink: (line) => lines.push(line) };
  for (let index = 0; index < 3; index++) {
    emitBotDiagnostic(context, {
      event: "bot_work_transition",
      roomCode: "CAP01",
      decisionId: `d713f8a3-55c2-4b45-8f89-8095bd1557c${index}`,
      previousStatus: "claimed",
      nextStatus: "consumed",
      attempts: 1,
    });
  }
  assert.equal(lines.length, 2);
});

test("private decision diagnostics emit only the fixed Staging allowlist and correlate by decisionId", () => {
  const lines = [];
  const context = { enabled: true, privateStagingEnabled: true, wakeSource: "cron", scriptVersion: "version-8453", sink: (line) => lines.push(line) };
  const common = { roomCode: "pu99v", decisionId, actionRevision: "playing|response|actor|revision", botSeat: 2, hero: "cao-cao", role: "Lord" };
  emitBotDecisionDiagnostic(context, {
    event: "bot_decision_context", ...common, hp: 4, maxHp: 4, phase: "response", pendingKind: "response",
    hand: [{ cardId: "dodge-only-private-bot-card", canonicalKind: "Dodge", canonicalName: "Dodge", suit: "♥", rank: "6", token: "must-not-escape" }],
    equipment: [], activeSkills: ["Entourage"],
    response: { continuationKind: "attack", requirement: "dodge", requiredCount: 1, attackOrigin: "card", sourceSeat: 0, targetSeat: 2, attackCardKind: "Attack", attackCardSuit: "♦", attackCardRank: "4" },
    hiddenOpponentHand: ["never-log"], sessionToken: "never-log-token",
  });
  emitBotDecisionDiagnostic(context, {
    event: "bot_decision_evaluation", ...common, phase: "response", pendingKind: "response", decisionPath: "bot_step.response",
    options: [{ providerId: "card", satisfies: "dodge", activation: "implicit", selection: { min: 1, max: 1, eligibleCardIds: ["dodge-only-private-bot-card"] } }],
    selectedAction: "respond", cause: "single_physical_dodge_supported", authHeader: "never-log-token",
  });

  assert.equal(lines.length, 2);
  const contextEvent = JSON.parse(lines[0]);
  const evaluation = JSON.parse(lines[1]);
  assert.equal(contextEvent.schemaVersion, 1);
  assert.equal(contextEvent.component, "bot_scheduler");
  assert.equal(contextEvent.scriptVersion, "version-8453");
  assert.equal(Number.isNaN(Date.parse(contextEvent.eventTimeUtc)), false);
  assert.equal(contextEvent.roomCode, "PU99V");
  assert.equal(contextEvent.hand.length, 1);
  assert.equal(contextEvent.hand[0].suit, "♥");
  assert.equal(evaluation.decisionId, contextEvent.decisionId);
  assert.equal(evaluation.options[0].selection.eligibleCardIds.length, 1);
  assert.equal(JSON.stringify(lines).includes("never-log"), false);
});

test("private decision diagnostics fail closed when the Staging gate is off or a log sink throws", () => {
  const lines = [];
  const event = {
    event: "bot_decision_context", roomCode: "PU99V", decisionId, actionRevision: "rev", botSeat: 1,
    hero: "cao-cao", role: "Lord", hp: 4, maxHp: 4, phase: "response", pendingKind: "response",
    hand: [{ cardId: "private-test-card", canonicalKind: "Dodge", canonicalName: "Dodge", suit: "♠", rank: "A" }],
    equipment: [], activeSkills: [],
  };
  emitBotDecisionDiagnostic({ enabled: true, privateStagingEnabled: false, sink: (line) => lines.push(line) }, event);
  emitBotDecisionDiagnostic({ enabled: true, privateStagingEnabled: true, sink: () => { throw new Error("logger failure"); } }, event);
  assert.equal(lines.length, 0);
});

test("safe dispatch failure diagnostics distinguish canonical 5xx without logging private decision state", () => {
  const lines = [];
  emitBotDecisionDiagnostic({ enabled: true, privateStagingEnabled: false, wakeSource: "queue", sink: (line) => lines.push(line) }, {
    event: "bot_dispatch_failure", roomCode: "PU99V", decisionId,
    phase: "response", pendingKind: "shared_response_window", decisionPath: "bot_step.response",
    selectedAction: "decline_response", cause: "dispatch_threw", httpStatus: 500,
    hand: ["private-card"], role: "Lord", token: "private-token",
  });
  assert.equal(lines.length, 1);
  const event = JSON.parse(lines[0]);
  assert.equal(event.event, "bot_dispatch_failure");
  assert.equal(event.httpStatus, 500);
  assert.equal(event.selectedAction, "decline_response");
  assert.equal(event.pendingKind, "shared_response_window");
  assert.equal(event.hand, undefined);
  assert.equal(event.role, undefined);
  assert.equal(event.token, undefined);
  assert.equal(JSON.stringify(event).includes("private"), false);
});

test("Queue runtime failures emit a typed privacy-safe lifecycle diagnostic", () => {
  const lines = [];
  emitBotDiagnostic({ enabled: true, wakeSource: "queue", sink: (line) => lines.push(line) }, {
    event: "bot_progress_failure", roomCode: "c4474", stage: "canonical_commit", code: "canonical_rejected",
    httpStatus: 503,
    token: "must-not-log", hand: ["private-card"], role: "Lord",
  });
  assert.equal(lines.length, 1);
  const event = JSON.parse(lines[0]);
  assert.equal(event.roomCode, "C4474");
  assert.equal(event.stage, "canonical_commit");
  assert.equal(event.errorCode, "canonical_rejected");
  assert.equal(event.httpStatus, 503);
  assert.equal(event.token, undefined);
  assert.equal(event.hand, undefined);
  assert.equal(event.role, undefined);
});

test("P04 runtime timing diagnostics are bounded, deduplicated, and privacy allowlisted", () => {
  const lines = [];
  const context = { enabled: true, wakeSource: "queue", ticketId: "76c12153-d347-41f5-b9b6-67c841d1d35a",
    generation: 7, sink: (line) => lines.push(line) };
  const base = { event: "bot_runtime_timing", roomCode: "ABCDE", decisionId,
    stage: "hero_auth_cache", elapsedMs: 0, atMs: 1_800_000_000_000, readCount: 0, cacheHit: true,
    token: "must-not-log", hand: ["private"], role: "Lord", rawSql: "select secret" };
  emitBotDiagnostic(context, base);
  emitBotDiagnostic(context, base);
  assert.equal(lines.length, 1, "one ticket cannot emit the same stage twice");
  const parsed = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(parsed).sort(), [
    "atMs", "attempt", "cacheHit", "component", "decisionId", "elapsedMs", "event", "generation",
    "level", "readCount", "roomCode", "stage", "ticketId", "version", "wakeSource",
  ].sort());
  assert.equal(parsed.cacheHit, true);
  assert.equal(parsed.readCount, 0);
  assert.equal(parsed.generation, 7);
  assert.equal(JSON.stringify(parsed).includes("must-not-log"), false);
  assert.equal(JSON.stringify(parsed).includes("select secret"), false);

  for (let index = 0; index < 30; index += 1) {
    emitBotDiagnostic(context, { ...base, stage: "dispatch_start", ticketId: crypto.randomUUID(), elapsedMs: index });
  }
  assert.equal(lines.length, 24, "timing output is capped at 24 events per queue diagnostic context");
});

test("D84 Hero lifecycle, consumption, successor, and DO timing stages remain sanitized", () => {
  const lines = [];
  const context = { enabled: true, wakeSource: "postwrite", roomId: "0a0a0a0a-1111-4111-8111-111111111111",
    sink: (line) => lines.push(line) };
  for (const [index, stage] of ["hero_selection_started", "hero_human_commit", "work_consumed", "successor_schedule", "do_completion"].entries()) {
    emitBotDiagnostic(context, { event: "bot_runtime_timing", roomCode: "ABCDE", decisionId: crypto.randomUUID(),
      stage, elapsedMs: index + 1, atMs: 1_800_000_000_000 + index, heroSelection: true,
      privateValue: "must-not-log", token: "must-not-log" });
  }
  assert.equal(lines.length, 5);
  const events = lines.map((line) => JSON.parse(line));
  assert.deepEqual(events.map((event) => event.stage),
    ["hero_selection_started", "hero_human_commit", "work_consumed", "successor_schedule", "do_completion"]);
  assert.ok(events.every((event) => event.roomId === context.roomId && event.heroSelection === true));
  assert.equal(JSON.stringify(events).includes("must-not-log"), false);
});

test("runtime timing diagnostics use Wrangler's searchable console.log channel", () => {
  const originalLog = console.log;
  const originalInfo = console.info;
  const lines = [];
  console.log = (line) => lines.push(line);
  console.info = () => assert.fail("runtime timing must use the console.log search channel");
  try {
    emitBotDiagnostic({ enabled: true, wakeSource: "queue" }, {
      event: "bot_runtime_timing", roomCode: "ABCDE", decisionId,
      stage: "hero_decision", elapsedMs: 12, atMs: 1_800_000_000_000,
    });
  } finally {
    console.log = originalLog;
    console.info = originalInfo;
  }
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).stage, "hero_decision");
});

test("target-card issue diagnostics correlate the lifecycle without logging room, player, card, or private identities", async () => {
  const lines = [];
  const context = { enabled: false, issueDiagnosticsEnabled: true, wakeSource: "queue", scriptVersion: "staging-build-7", sink: (line) => lines.push(line) };
  const facts = {
    roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e",
    actionRevision: "playing|response|2|actor-opaque|pending-revision|hand-revision",
    effect: "burning_bridges",
    actorSeat: 2,
    targetSeat: 3,
  };
  await emitTargetCardIssueDiagnostic(context, facts, {
    stage: "opened", phase: "response", result: "opened",
    candidateCounts: { hand: 4, equipment: 1, judgement: 0 }, canonicalProofPresent: true,
    roomCode: "YCHPA", playerId: "private-player-id", cardId: "secret-card-id", hand: ["hidden-card"], role: "Rebel", token: "secret-token",
  });
  await emitTargetCardIssueDiagnostic(context, facts, {
    stage: "settlement_committed", phase: "response", result: "committed",
    candidateCounts: { hand: 4, equipment: 1, judgement: 0 }, eligibleCandidates: 5,
    selectedZone: "hand", affectedZone: "hand", handCountAfter: 3, equipmentCountAfter: 1,
    judgementCountAfter: 0, paymentCount: 1, discardCount: 2, canonicalProofPresent: true,
  });
  for (const event of [
    { stage: "work_created", phase: "response", workStatus: "pending", result: "scheduled", nextObligation: "bot" },
    { stage: "work_scheduled", workStatus: "pending", result: "scheduled", availableDelayMs: 1000 },
    { stage: "alarm_fired", generation: 2, attempt: 1 },
    { stage: "queue_send_started", generation: 2, attempt: 1 },
    { stage: "queue_published", generation: 2, attempt: 1, result: "scheduled" },
    { stage: "queue_claimed", generation: 2, attempt: 1 },
    { stage: "work_claimed", workStatus: "claimed", leaseValid: true, attempt: 1 },
    { stage: "dispatch_started", phase: "response", workStatus: "claimed" },
    { stage: "decision_evaluated", phase: "response", result: "selected", selectedZone: "hand" },
    { stage: "dispatch_completed", phase: "response", result: "committed" },
    { stage: "work_consumed", workStatus: "consumed", result: "consumed" },
    { stage: "successor_scheduled", phase: "play", nextObligation: "bot", result: "scheduled" },
  ]) await emitTargetCardIssueDiagnostic(context, facts, event);

  assert.equal(lines.length, 14);
  const records = lines.map((line) => JSON.parse(line));
  const [opened, settled] = records;
  assert.equal(opened.event, "target_card_lifecycle");
  assert.equal(opened.result, "opened", "opening the canonical mandatory choice is not proof that Bot Work exists");
  assert.equal(opened.stage, "opened");
  assert.equal(opened.effect, "burning_bridges");
  assert.equal(opened.actorSeat, 2);
  assert.equal(opened.targetSeat, 3);
  assert.deepEqual(opened.candidateCounts, { hand: 4, equipment: 1, judgement: 0 });
  assert.match(opened.gameRef, /^[0-9a-f]{32}$/);
  assert.match(opened.operationRef, /^[0-9a-f]{32}$/);
  assert.equal(settled.gameRef, opened.gameRef);
  assert.equal(settled.operationRef, opened.operationRef);
  assert.equal(settled.handCountAfter, 3);
  assert.equal(settled.discardCount, 2);
  assert.equal(settled.canonicalProofPresent, true);
  assert.deepEqual(records.slice(2).map((record) => record.stage), [
    "work_created", "work_scheduled", "alarm_fired", "queue_send_started", "queue_published", "queue_claimed",
    "work_claimed", "dispatch_started", "decision_evaluated", "dispatch_completed", "work_consumed",
    "successor_scheduled",
  ]);
  for (const record of records) {
    assert.equal(record.gameRef, opened.gameRef);
    assert.equal(record.operationRef, opened.operationRef);
  }
  assert.equal(records.at(-1).nextObligation, "bot");
  for (const secret of [facts.roomId, facts.actionRevision, "YCHPA", "private-player-id", "secret-card-id", "hidden-card", "secret-token", "Rebel"]) {
    assert.equal(JSON.stringify(records).includes(secret), false, `diagnostic leaked ${secret}`);
  }
});

test("target-card issue probes are disabled by default, bounded, and sink failures are harmless", async () => {
  const facts = { roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e", actionRevision: "revision", effect: "steal", actorSeat: 1, targetSeat: 2 };
  const disabled = [];
  await emitTargetCardIssueDiagnostic({ enabled: false, sink: (line) => disabled.push(line) }, facts, { stage: "opened" });
  assert.equal(disabled.length, 0);

  const lines = [];
  const context = { issueDiagnosticsEnabled: true, issueDiagnosticEventsLogged: 0, wakeSource: "queue", sink: (line) => lines.push(line) };
  for (let index = 0; index < 30; index += 1) {
    await emitTargetCardIssueDiagnostic(context, facts, { stage: "runtime_failure", result: "failed", errorCode: "dispatch_failed" });
  }
  assert.equal(lines.length, 24);
  await assert.doesNotReject(() => emitTargetCardIssueDiagnostic({ issueDiagnosticsEnabled: true, sink: () => { throw new Error("log failure"); } }, facts, { stage: "opened" }));
});

test("target-card diagnostics retain the typed Queue claim timeout code", async () => {
  const lines = [];
  await emitTargetCardIssueDiagnostic({ issueDiagnosticsEnabled: true, sink: (line) => lines.push(line) },
    { roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e", actionRevision: "revision", effect: "steal", actorSeat: 1, targetSeat: 2 },
    { stage: "runtime_failure", result: "failed", errorCode: "claim_timeout" });
  assert.equal(JSON.parse(lines[0]).errorCode, "claim_timeout");
});

test("Harvest issue diagnostics expose lifecycle boundaries and redact canonical identifiers", async () => {
  const lines = [];
  const context = { enabled: false, issueDiagnosticsEnabled: true, wakeSource: "queue", scriptVersion: "staging-build-8",
    sink: (line) => lines.push(line) };
  const facts = {
    roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e",
    actionRevision: "playing|response|human-player-id|private-pending-revision",
    interactionId: "private-interaction-id",
    decisionId: "d713f8a3-55c2-4b45-8f89-8095bd1557c2",
    ticketId: "5c7c0214-510f-4b52-942f-b2a8e7d7c331",
    effect: "bumper_harvest",
    actorSeat: 1,
    sourceSeat: 3,
    participantIndex: 3,
    participantCount: 4,
    availableCount: 2,
  };
  await emitBotProgressIssueDiagnostic(context, facts, {
    stage: "harvest_choice_opened", result: "opened", obligation: "bot_action", deadlineState: "choice",
    choiceDeadlineAt: 1_900_000_000_000, candidateCount: 2, nextActorSeat: 1,
    token: "secret-token", roomCode: "YCHPA", pending_json: "private-pending", hand: ["hidden-card"],
  });

  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.schemaVersion, 2);
  assert.equal(record.event, "bot_progress_lifecycle");
  assert.equal(record.stage, "harvest_choice_opened");
  assert.equal(record.actorSeat, 1);
  assert.equal(record.sourceSeat, 3);
  assert.equal(record.participantIndex, 3);
  assert.equal(record.participantCount, 4);
  assert.equal(record.availableCount, 2);
  for (const reference of ["gameRef", "operationRef", "eventKey", "revisionRef", "interactionRef", "decisionRef", "ticketRef"]) {
    assert.match(record[reference], /^[0-9a-f]{32}$/);
  }
  assert.equal(sanitizePersistedBotProgressIssueDiagnostic({ ...record, rawRoomId: facts.roomId, token: "secret-token" }).token, undefined);
  for (const secret of [facts.roomId, facts.actionRevision, facts.interactionId, facts.decisionId, facts.ticketId,
    "YCHPA", "secret-token", "private-pending", "hidden-card", "human-player-id"]) {
    assert.equal(lines[0].includes(secret), false, `Harvest diagnostic leaked ${secret}`);
  }
});

test("D98 canonical dispatch diagnostics preserve the selected action, proof presence, and malformed-result reason", async () => {
  const lines = [];
  const context = { issueDiagnosticsEnabled: true, wakeSource: "queue", sink: (line) => lines.push(line) };
  const facts = {
    roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e",
    actionRevision: "private-revision", decisionId: "d713f8a3-55c2-4b45-8f89-8095bd1557c2",
    ticketId: "5c7c0214-510f-4b52-942f-b2a8e7d7c331", effect: "bumper_harvest", actorSeat: 1,
    sourceSeat: 3, participantIndex: 3, participantCount: 4, availableCount: 2,
  };
  await emitBotProgressIssueDiagnostic(context, facts, {
    stage: "canonical_response", dispatchHttpStatus: 200, dispatchOutcome: "failed",
    canonicalAction: "choose_harvest", canonicalProofPresent: false, blockedReason: "malformed_result",
  });
  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.dispatchHttpStatus, 200);
  assert.equal(record.dispatchOutcome, "failed");
  assert.equal(record.canonicalAction, "choose_harvest");
  assert.equal(record.canonicalProofPresent, false);
  assert.equal(record.blockedReason, "malformed_result");
  assert.equal(JSON.stringify(record).includes("private-revision"), false);
  const unsafe = sanitizePersistedBotProgressIssueDiagnostic({ ...record, canonicalAction: "choose_harvest_secret_card_id" });
  assert.equal(unsafe.canonicalAction, undefined, "unknown action strings cannot pass through the diagnostic sanitizer");
});

test("D99 completion diagnostics retain bounded fence evidence and reject unsafe fields", async () => {
  const lines = [];
  const context = { issueDiagnosticsEnabled: true, wakeSource: "queue", sink: (line) => lines.push(line) };
  const facts = { roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e", actionRevision: "private-revision",
    decisionId: "d713f8a3-55c2-4b45-8f89-8095bd1557c2", ticketId: "5c7c0214-510f-4b52-942f-b2a8e7d7c331",
    effect: "bot_progress" };
  await emitBotProgressIssueDiagnostic(context, facts, {
    stage: "terminal_failure", result: "failed", obligation: "timer", runtimeState: "failed",
    completionDisposition: "rejected", expectedNextKind: "timer", observedPhase: "play",
    expectedObligationKind: "timer", expectedTimerKind: "negation_window",
    observedTimerKind: "shared_response_window", observedTimerPresent: true, timerIdentityMatches: false,
    expectedTimerDueAt: 8_000, observedTimerDueAt: 9_000, snapshotMutationVersion: 2,
    completionMutationVersion: 3, finalMutationVersion: 3, intentCount: 0, reconcileCount: 1,
    completionReason: "timer_changed", errorCode: "canonical_timer_no_progress", critical: true,
    roomId: facts.roomId, role: "Rebel", token: "private-token", pending_json: "private-pending",
  });
  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.completionDisposition, "rejected");
  assert.equal(record.expectedObligationKind, "timer");
  assert.equal(record.expectedTimerKind, "negation_window");
  assert.equal(record.observedTimerKind, "shared_response_window");
  assert.equal(record.observedTimerPresent, true);
  assert.equal(record.timerIdentityMatches, false);
  assert.equal(record.expectedTimerDueAt, 8_000);
  assert.equal(record.observedTimerDueAt, 9_000);
  assert.equal(record.snapshotMutationVersion, 2);
  assert.equal(record.completionReason, "timer_changed");
  assert.equal(record.critical, true);
  const safe = sanitizePersistedBotProgressIssueDiagnostic({ ...record, observedPhase: "secret_phase",
    finalMutationVersion: Number.MAX_SAFE_INTEGER + 1, rawRoomId: facts.roomId, role: "Rebel", token: "secret" });
  assert.equal(safe.observedPhase, undefined);
  assert.equal(safe.finalMutationVersion, undefined);
  assert.equal(safe.rawRoomId, undefined);
  assert.equal(safe.role, undefined);
  assert.equal(JSON.stringify(safe).includes("secret"), false);
});

test("D102 A1 allows only the bounded unverified recovery coverage label", async () => {
  const lines = [];
  const context = { issueDiagnosticsEnabled: true, wakeSource: "queue", sink: (line) => lines.push(line) };
  await emitBotProgressIssueDiagnostic(context, {
    roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e", ticketId: "5c7c0214-510f-4b52-942f-b2a8e7d7c331",
    effect: "bot_progress",
  }, { stage: "recovery_completed", result: "idle", runtimeState: "idle", coverage: "unverified", critical: true });
  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.coverage, "unverified");
  const safe = sanitizePersistedBotProgressIssueDiagnostic({ ...record, coverage: "private_room_state" });
  assert.equal(safe.coverage, undefined);
});

test("D101-A transition diagnostics expose bounded stale-Work counts without raw identities", async () => {
  const lines = [];
  const context = { issueDiagnosticsEnabled: true, wakeSource: "queue", sink: (line) => lines.push(line) };
  const roomId = "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e";
  const actionRevision = "private-room-revision";
  const decisionId = "d713f8a3-55c2-4b45-8f89-8095bd1557c2";
  const ticketId = "5c7c0214-510f-4b52-942f-b2a8e7d7c331";
  await emitBotProgressIssueDiagnostic(context, { roomId, actionRevision, decisionId, ticketId, effect: "bot_progress" }, {
    stage: "transition_work_reconciled", result: "recovered", obligation: "human_action",
    transitionWorkReason: "stale_work_retired", transitionPendingCount: 2, transitionClaimedCount: 1,
    transitionActiveClaimedCount: 0, transitionExpiredClaimedCount: 1, transitionRetiredCount: 3,
    priorObligationRef: "0123456789abcdef0123456789abcdef",
    nextObligationRef: "fedcba9876543210fedcba9876543210",
    rawWorkRows: [{ decisionId, actorId: "private-human-id" }], pending_json: "private-pending",
  });
  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.stage, "transition_work_reconciled");
  assert.equal(record.transitionWorkReason, "stale_work_retired");
  assert.deepEqual([record.transitionPendingCount, record.transitionClaimedCount, record.transitionActiveClaimedCount,
    record.transitionExpiredClaimedCount, record.transitionRetiredCount], [2, 1, 0, 1, 3]);
  assert.match(record.priorObligationRef, /^[0-9a-f]{32}$/);
  assert.match(record.nextObligationRef, /^[0-9a-f]{32}$/);
  for (const secret of [roomId, actionRevision, decisionId, ticketId, "private-human-id", "private-pending"]) {
    assert.equal(lines[0].includes(secret), false, `D101-A transition diagnostic leaked ${secret}`);
  }
  await emitBotProgressIssueDiagnostic(context, { roomId, actionRevision, decisionId, ticketId, effect: "bot_progress" }, {
    stage: "transition_work_reconciled", result: "deferred", obligation: "human_action",
    transitionWorkReason: "work_lease_active", transitionPendingCount: 0, transitionClaimedCount: 1,
    transitionActiveClaimedCount: 1, transitionExpiredClaimedCount: 0, transitionRetiredCount: 0,
    priorObligationRef: "0123456789abcdef0123456789abcdef",
    nextObligationRef: "fedcba9876543210fedcba9876543210",
  });
  assert.equal(JSON.parse(lines[1]).result, "deferred",
    "an active lease is not logged as a stable idle observation");
  const unsafe = sanitizePersistedBotProgressIssueDiagnostic({ ...record, transitionWorkReason: "raw-row-content",
    transitionRetiredCount: 999, nextObligationRef: "private-ref" });
  assert.equal(unsafe.transitionWorkReason, undefined);
  assert.equal(unsafe.transitionRetiredCount, undefined);
  assert.equal(unsafe.nextObligationRef, undefined);
});

test("D99 a failed canonical completion probe records a safe retry disposition", async () => {
  const lines = [];
  const context = { issueDiagnosticsEnabled: true, wakeSource: "queue", sink: (line) => lines.push(line) };
  await emitBotProgressIssueDiagnostic(context, {
    roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e",
    decisionId: "d713f8a3-55c2-4b45-8f89-8095bd1557c2",
    ticketId: "5c7c0214-510f-4b52-942f-b2a8e7d7c331", effect: "bot_progress",
  }, {
    stage: "completion_probe_failed", result: "retry", obligation: "none", runtimeState: "running",
    generation: 2, errorCode: "d1_unavailable", blockedReason: "d1_unavailable", coverage: "retry", critical: true,
    token: "private-token", pending_json: "private-pending",
  });
  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.stage, "completion_probe_failed");
  assert.equal(record.result, "retry");
  assert.equal(record.runtimeState, "running");
  assert.equal(record.coverage, "retry");
  assert.equal(record.errorCode, "d1_unavailable");
  assert.equal(record.critical, true);
  const sanitized = sanitizePersistedBotProgressIssueDiagnostic({ ...record, token: "private-token", pending_json: "private-pending" });
  assert.equal(sanitized.token, undefined);
  assert.equal(sanitized.pending_json, undefined);
  assert.equal(JSON.stringify(sanitized).includes("private-"), false);
});

test("D99 malformed completion evidence records a bounded parser rejection reason", async () => {
  const lines = [];
  const context = { issueDiagnosticsEnabled: true, wakeSource: "queue", sink: (line) => lines.push(line) };
  await emitBotProgressIssueDiagnostic(context, {
    roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e",
    decisionId: "d713f8a3-55c2-4b45-8f89-8095bd1557c2",
    ticketId: "5c7c0214-510f-4b52-942f-b2a8e7d7c331", effect: "bot_progress",
  }, {
    stage: "completion_rejected", result: "rejected", obligation: "invalid", runtimeState: "running",
    generation: 2, errorCode: "invalid_completion", blockedReason: "invalid_completion", coverage: "retry",
    completionDisposition: "rejected", completionValidationCode: "successor_obligation_revision", critical: true,
    rawPending: "private-pending", runToken: "private-token",
  });
  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.stage, "completion_rejected");
  assert.equal(record.completionDisposition, "rejected");
  assert.equal(record.completionValidationCode, "successor_obligation_revision");
  assert.equal(record.errorCode, "invalid_completion");
  assert.equal(record.rawPending, undefined);
  assert.equal(record.runToken, undefined);
  assert.equal(JSON.stringify(record).includes("private-"), false);
  assert.ok(sanitizePersistedBotProgressIssueDiagnostic(record));
});

test("D98 sequential Harvest participants get distinct event keys while retries remain stable", async () => {
  const lines = [];
  const context = { issueDiagnosticsEnabled: true, wakeSource: "postwrite", sink: (line) => lines.push(line) };
  const facts = {
    roomId: "f8c3e228-d77b-41aa-a8d4-ff7c2d74b08e",
    interactionId: "same-harvest-interaction",
    effect: "bumper_harvest",
    sourceSeat: 3,
    participantCount: 4,
    availableCount: 3,
  };
  const opening = (actorSeat, participantIndex, choiceDeadlineAt) => emitBotProgressIssueDiagnostic(context, {
    ...facts, actorSeat, participantIndex,
  }, {
    stage: "harvest_choice_opened", result: "opened", obligation: actorSeat === 0 ? "human_action" : "bot_action",
    deadlineState: "choice", choiceDeadlineAt, nextActorSeat: actorSeat,
  });

  await opening(3, 1, 1_900_000_000_001);
  await opening(0, 2, 1_900_000_000_002);
  await opening(1, 3, 1_900_000_000_003);
  await opening(1, 3, 1_900_000_000_999); // Same transition after a deadline refresh/retry.

  const records = lines.map((line) => JSON.parse(line));
  assert.equal(records.length, 4);
  assert.deepEqual(records.slice(0, 3).map(({ actorSeat, participantIndex }) => [actorSeat, participantIndex]), [[3, 1], [0, 2], [1, 3]]);
  assert.equal(new Set(records.slice(0, 3).map(({ eventKey }) => eventKey)).size, 3,
    "one interaction can open sequential choices for several seats without dedupe collisions");
  assert.equal(records[2].eventKey, records[3].eventKey,
    "re-emitting the same participant opening retains a stable persistence dedupe key");
});

test("oversized or malformed private hand capture emits an explicit incomplete marker", () => {
  const lines = [];
  const hand = Array.from({ length: 109 }, (_, index) => ({ cardId: `private-card-${index}`, canonicalKind: "Dodge", canonicalName: "Dodge", suit: "♠", rank: "A" }));
  emitBotDecisionDiagnostic({ enabled: true, privateStagingEnabled: true, scriptVersion: "version-8453", sink: (line) => lines.push(line) }, {
    event: "bot_decision_context", roomCode: "PU99V", decisionId, actionRevision: "rev", botSeat: 1,
    hero: "cao-cao", role: "Lord", hp: 4, maxHp: 4, phase: "response", pendingKind: "response", hand, equipment: [], activeSkills: [],
  });
  assert.equal(lines.length, 1);
  const event = JSON.parse(lines[0]);
  assert.equal(event.event, "diagnostic_incomplete");
  assert.equal(event.expectedHandCount, 109);
  assert.equal(event.loggedHandCount, 0);
  assert.equal(event.hand, undefined);
});

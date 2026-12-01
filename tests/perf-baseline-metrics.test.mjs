import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregatePerfSamples,
  classifyPlaywrightFailure,
  parsePerfDiagnostics,
  sanitizePlaywrightProcessStatus,
  sanitizePerfSample,
  validatePlaywrightDiscovery,
  summarizePerfValues,
  validatePerfCheckpointManifest,
} from "./browser/perf-baseline-metrics.mjs";

const sha = "871481707b48fddc5edde7c6d71e643a7e831f96";

function traffic({ requests = 0, completed = 0, failed = 0, responseBytes = 0, latencyMs = [], requestBodyBytes = 0 } = {}, method = "get") {
  const statusClass = { success: completed, redirect: 0, clientError: 0, serverError: 0, other: 0 };
  return {
    requests,
    completed,
    failed,
    pending: requests - completed - failed,
    statusClass,
    responseBytes,
    responseBodyRead: completed,
    responseBodyReadFailures: 0,
    latencyMs,
    requestsPerSecond: 0,
    responseBytesPerSecond: 0,
    ...(method === "post" ? { requestBodyBytes, requestBodyRead: requests, requestBodyReadFailures: 0 } : {}),
  };
}

function sample(ordinal, options = {}) {
  const seconds = options.observationSeconds ?? 8;
  const get = traffic(options.get ?? {}, "get");
  const post = traffic(options.post ?? {}, "post");
  get.requestsPerSecond = seconds ? get.requests / seconds : null;
  get.responseBytesPerSecond = seconds ? get.responseBytes / seconds : null;
  post.requestsPerSecond = seconds ? post.requests / seconds : null;
  post.responseBytesPerSecond = seconds ? post.responseBytes / seconds : null;
  return {
    schemaVersion: 1,
    scenarioId: "P01",
    reference: "UX3_FE11R",
    sourceSha: sha,
    ordinal,
    comparable: options.comparable ?? true,
    semanticParity: options.semanticParity ?? true,
    privacyParity: options.privacyParity ?? true,
    observationSeconds: seconds,
    network: { get, post },
    browserActionCounts: { create: 0, draw: 0, playCard: 0, respond: 0, chooseTargetCard: 0 },
    actionToVisibleMs: options.actionToVisibleMs ?? [],
    longTasks: options.longTasks ?? { supported: false, count: null, totalDurationMs: null },
    existingSignals: options.existingSignals ?? {
      publicationTraceAvailable: false,
      acceptedPublications: null,
      rejectedPublications: null,
      reactCommitCount: null,
      geometryReadCount: null,
      resizeObserverCallbackCount: null,
      memoryBytes: null,
    },
    driverActionCount: options.driverActionCount ?? 0,
  };
}

test("PERF metrics preserve zero request and byte counts without dividing by zero", () => {
  const clean = sanitizePerfSample(sample(1, { observationSeconds: 0 }));
  assert.equal(clean.network.get.requests, 0);
  assert.equal(clean.network.post.requestBodyBytes, 0);
  assert.equal(clean.network.get.requestsPerSecond, null);
  assert.deepEqual(summarizePerfValues([0, 0, 0]), {
    availability: "available", observed: 3, expected: 3, min: 0, median: 0, max: 0,
  });
});

test("PERF metrics retain missing measurements and non-comparable status", () => {
  const samples = [1, 2, 3].map((ordinal) => sample(ordinal, {
    comparable: ordinal !== 2,
    get: { requests: 1, completed: 1, responseBytes: 50, latencyMs: [10] },
  }));
  for (const item of samples) item.existingSignals.memoryBytes = null;
  const result = aggregatePerfSamples(samples);
  assert.equal(result.comparable, false);
  assert.equal(result.network.get.requests.median, 1);
  assert.equal(result.existingSignals.memoryBytes.availability, "unavailable");
  assert.equal(result.existingSignals.memoryBytes.observed, 0);
});

test("PERF aggregates exactly three samples with median and range, without p95", () => {
  const result = aggregatePerfSamples([
    sample(1, { get: { requests: 2, completed: 2, responseBytes: 100, latencyMs: [10, 30] }, actionToVisibleMs: [120] }),
    sample(2, { get: { requests: 4, completed: 4, responseBytes: 240, latencyMs: [20, 40] }, actionToVisibleMs: [80] }),
    sample(3, { get: { requests: 6, completed: 6, responseBytes: 360, latencyMs: [30, 50] }, actionToVisibleMs: [100] }),
  ]);
  assert.deepEqual(result.network.get.requests, { availability: "available", observed: 3, expected: 3, min: 2, median: 4, max: 6 });
  assert.deepEqual(result.actionToVisibleMs, { availability: "available", observed: 3, expected: 3, min: 80, median: 100, max: 120 });
  assert.equal(Object.hasOwn(result.network.get.responseLatencyMs, "p95"), false);
});

test("PERF keeps request counts, POST bytes, response bytes, and failed requests separate", () => {
  const clean = sanitizePerfSample(sample(1, {
    get: { requests: 2, completed: 1, failed: 1, responseBytes: 90, latencyMs: [15] },
    post: { requests: 1, completed: 1, requestBodyBytes: 42, responseBytes: 12, latencyMs: [25] },
  }));
  assert.equal(clean.network.get.requests, 2);
  assert.equal(clean.network.get.failed, 1);
  assert.equal(clean.network.post.requestBodyBytes, 42);
  assert.equal(clean.network.post.responseBytes, 12);
  assert.equal(clean.network.post.requests, 1);
});

test("PERF rejects unknown or secret-like fields before output", () => {
  const withUnknownField = sample(1);
  withUnknownField.network.get.requestPayload = "opaque";
  assert.throws(() => sanitizePerfSample(withUnknownField), /unknown or missing field/);

  const withSecretLikeString = sample(1);
  withSecretLikeString.reference = "cloudflare-api-token";
  assert.throws(() => sanitizePerfSample(withSecretLikeString), /unsupported reference/);

  const withInvalidSha = sample(1);
  withInvalidSha.sourceSha = "Bearer hidden-token";
  assert.throws(() => sanitizePerfSample(withInvalidSha), /full commit SHA/);
});

test("PERF rejects non-finite values and inconsistent request denominators", () => {
  const nonFinite = sample(1);
  nonFinite.observationSeconds = Number.NaN;
  assert.throws(() => sanitizePerfSample(nonFinite), /finite nonnegative number/);
  const inconsistent = sample(1);
  inconsistent.network.get.pending += 1;
  assert.throws(() => sanitizePerfSample(inconsistent), /denominator does not reconcile/);
});

test("PERF refuses duplicate, missing, or mixed repetitions", () => {
  assert.throws(() => aggregatePerfSamples([sample(1), sample(2)]), /exactly three/);
  assert.throws(() => aggregatePerfSamples([sample(1), sample(1), sample(3)]), /ordinal/);
  const otherRef = sample(3);
  otherRef.reference = "UX2";
  assert.throws(() => aggregatePerfSamples([sample(1), sample(2), otherRef]), /must match/);
});

test("PERF checkpoint manifest validates historical generation one and recovery generation two", () => {
  const manifest = { version: 1, checkpoint: "PERF-01A", candidateSha: sha, attempt: 1 };
  for (const attempt of [1, 2, 3, 4, 5]) {
    const legacy = validatePerfCheckpointManifest({ ...manifest, attempt });
    const recovery = validatePerfCheckpointManifest({ ...manifest, generation: 2, attempt });
    assert.equal(legacy.generation, 1);
    assert.equal(legacy.attempt, attempt);
    assert.equal(recovery.generation, 2);
    assert.equal(recovery.attempt, attempt);
  }
  for (const attempt of [0, 6, 2.5, "3"]) {
    assert.throws(() => validatePerfCheckpointManifest({ ...manifest, attempt }), /invalid checkpoint/);
    assert.throws(() => validatePerfCheckpointManifest({ ...manifest, generation: 2, attempt }), /invalid checkpoint/);
  }
  assert.throws(() => validatePerfCheckpointManifest({ ...manifest, generation: 3 }), /invalid checkpoint/);
  assert.throws(() => validatePerfCheckpointManifest({ ...manifest, generation: 2, legacyField: true }), /unknown or missing field/);
});

test("PERF Playwright failure classification is allowlisted and never returns captured output", () => {
  const cases = [
    ["Error: listen EADDRINUSE: address already in use; token=secret-value", "webserver_port_in_use"],
    ["Timed out waiting 120000ms from config.webServer; body=private-room", "webserver_timeout"],
    ["Process from config.webServer was not able to start. Exit code: 1; url=/private?token=secret", "webserver_exited"],
    ["First argument must use the object destructuring pattern; Bearer secret-value", "config_load_discovery"],
    ["browserType.launch: Executable doesn't exist at /tmp/private-path; token=secret-value", "browser_launch"],
    ["Unexpected private payload: room=opaque-value token=secret-value", "unknown"],
  ];
  const classified = cases.map(([output, expected]) => {
    const result = classifyPlaywrightFailure(output);
    assert.equal(result, expected);
    return result;
  });
  assert.deepEqual(classified, cases.map(([, expected]) => expected));
  assert.doesNotMatch(JSON.stringify(classified), /secret-value|private-room|opaque-value|token=|Bearer/);
  assert.equal(classifyPlaywrightFailure(null), "unknown");
});

test("PERF Playwright process summaries retain fixed stage, exit code, signal and duration only", () => {
  const failed = sanitizePlaywrightProcessStatus({ stage: "playwright_tests", code: 1, signal: null, durationMs: 9_802.652 });
  const signalled = sanitizePlaywrightProcessStatus({ stage: "playwright_list", code: null, signal: "SIGTERM", durationMs: 12.5 });
  const unknown = sanitizePlaywrightProcessStatus({ stage: "secret stage", code: -1, signal: "secret-signal", durationMs: Number.NaN });
  assert.deepEqual(failed, { stage: "playwright_tests", exitCode: 1, exitSignal: null, durationMs: 9802.652 });
  assert.deepEqual(signalled, { stage: "playwright_list", exitCode: null, exitSignal: "SIGTERM", durationMs: 12.5 });
  assert.deepEqual(unknown, { stage: "unknown", exitCode: null, exitSignal: "OTHER", durationMs: null });
  assert.doesNotMatch(JSON.stringify([failed, signalled, unknown]), /secret stage|secret-signal/);
});

test("PERF discovery preflight requires exactly four scenarios and twelve repeated cases", () => {
  const titles = ["P01", "P02", "P03", "P04"].flatMap((scenarioId) => [1, 2, 3]
    .map((repeat) => `  perf-baseline.spec.mjs:1:1 › ${scenarioId} fixture ${repeat}`));
  const valid = `Listing tests:\n${titles.join("\n")}\nTotal: 12 tests in 1 file`;
  assert.deepEqual(validatePlaywrightDiscovery(valid), { scenarioCount: 4, repeatCaseCount: 12 });
  assert.equal(validatePlaywrightDiscovery(`${valid}\nperf-baseline.spec.mjs:2:1 › P04 unrelated marker`), null);
  assert.equal(validatePlaywrightDiscovery("Listing tests:\nTotal: 0 tests in 0 files"), null);
  assert.equal(validatePlaywrightDiscovery(`${titles.slice(0, 11).join("\n")}\nTotal: 11 tests in 1 file`), null);
  assert.doesNotMatch(JSON.stringify(validatePlaywrightDiscovery(valid)), /P0[1-4]|perf-baseline|fixture/);
});

test("PERF failure diagnostics keep partial sanitized samples and fixed failure context", () => {
  const completed = sample(1, { get: { requests: 1, completed: 1, responseBytes: 12 } });
  const records = [
    {
      type: "progress",
      scenarioId: "P02",
      reference: "UX3_FE11R",
      sourceSha: sha,
      ordinal: 2,
      step: "attack_committed",
      durationMs: 18_245.75,
    },
    { type: "sample", sample: completed },
    {
      type: "failure",
      scenarioId: "P03",
      reference: "UX3_FE11R",
      sourceSha: sha,
      ordinal: 1,
      step: "private_intents_verified",
      category: "browser_test_failed",
      durationMs: 31_500,
    },
  ];

  const parsed = parsePerfDiagnostics(records.map((record) => JSON.stringify(record)).join("\n"), {
    reference: "UX3_FE11R",
    sourceSha: sha,
  });

  assert.deepEqual(parsed.map((record) => record.type), ["progress", "sample", "failure"]);
  assert.equal(parsed[1].sample.scenarioId, "P01");
  assert.equal(parsed[2].step, "private_intents_verified");
  assert.equal(parsed[2].category, "browser_test_failed");
  assert.doesNotMatch(JSON.stringify(parsed), /Bearer secret-value|rawError/i);
});

test("PERF diagnostics preserve fixed warmup stage failures without raw details", () => {
  const records = [
    {
      type: "progress",
      scenarioId: "P01",
      reference: "UX2",
      sourceSha: sha,
      ordinal: 1,
      step: "warmup_navigation",
      durationMs: 81.5,
    },
    {
      type: "failure",
      scenarioId: "P01",
      reference: "UX2",
      sourceSha: sha,
      ordinal: 1,
      step: "warmup_navigation",
      category: "browser_test_failed",
      durationMs: 92.75,
    },
  ];
  const parsed = parsePerfDiagnostics(records.map((record) => JSON.stringify(record)).join("\n"), {
    reference: "UX2",
    sourceSha: sha,
  });
  assert.deepEqual(parsed.map((record) => record.step), ["warmup_navigation", "warmup_navigation"]);
  assert.equal(parsed[1].category, "browser_test_failed");
  assert.doesNotMatch(JSON.stringify(parsed), /token|raw|body|error/i);
});

test("PERF diagnostics accept fixed scenario boundary markers for startup failures", () => {
  const steps = [
    "sample_collection_started", "sample_collection_completed", "attack_card_visible", "attack_card_ready",
    "window_views_verified", "seat_four_intent_recorded", "seat_two_intent_recorded", "target_window_opened",
    "empty_responses_passed", "sample_bodies_wait", "sample_bodies_ready", "sample_long_tasks_read",
    "sample_trace_read", "sample_heap_read", "attack_privacy_checked", "attack_selection_opened",
    "seat_four_intent_returned", "seat_two_intent_returned", "target_action_read", "target_action_verified",
    "sample_bodies_timeout", "attack_confirmation_ready", "seat_four_intent_accepted", "seat_four_intent_rejected",
    "seat_two_intent_accepted", "seat_two_intent_rejected", "source_page_ready", "observer_page_ready",
    "room_navigation_started", "room_navigation_finished", "room_game_shell_ready", "attack_post_accepted",
    "attack_post_rejected", "attack_public_proof", "source_context_starting", "source_context_ready",
    "observer_context_starting", "observer_context_ready",
  ];
  const records = steps.map((step) => ({
    type: "progress",
    scenarioId: "P01",
    reference: "UX2",
    sourceSha: sha,
    ordinal: 1,
    step,
    durationMs: 123.5,
  }));
  const parsed = parsePerfDiagnostics(records.map((record) => JSON.stringify(record)).join("\n"), {
    reference: "UX2",
    sourceSha: sha,
  });
  assert.deepEqual(parsed.map((record) => record.step), steps);
  assert.doesNotMatch(JSON.stringify(parsed), /hidden|token|raw|body/);
});

test("PERF failure diagnostics reject raw errors, unknown fields, and unpinned labels", () => {
  const failure = {
    type: "failure",
    scenarioId: "P04",
    reference: "UX3_FE11R",
    sourceSha: sha,
    ordinal: 3,
    step: "choice_committed",
    category: "browser_test_failed",
    durationMs: 44_000,
  };
  assert.throws(() => parsePerfDiagnostics(JSON.stringify({ ...failure, rawError: "Bearer secret-value" }), {
    reference: "UX3_FE11R",
    sourceSha: sha,
  }), /unknown or missing field/);
  assert.throws(() => parsePerfDiagnostics(JSON.stringify({ ...failure, scenarioId: "private-hand" }), {
    reference: "UX3_FE11R",
    sourceSha: sha,
  }), /invalid scenario/);
  assert.throws(() => parsePerfDiagnostics(JSON.stringify(failure), {
    reference: "UX2",
    sourceSha: sha,
  }), /invalid scenario/);
});

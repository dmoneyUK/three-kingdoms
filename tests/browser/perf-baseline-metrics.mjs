const SHA_PATTERN = /^[0-9a-f]{40}$/;
const SCENARIOS = new Set(["P01", "P02", "P03", "P04"]);
const REFERENCES = new Set(["UX2", "UX3_FE11R", "UX3_CANDIDATE"]);
const CHECKPOINTS = new Set(["PERF-01A", "PERF-01B"]);
const DIAGNOSTIC_STEPS = new Set([
  "scenario_started", "fixture_ready", "lobby_created", "lobby_rejoined", "game_restored", "game_rejoined",
  "viewers_opened", "draw_observed", "attack_committed", "dodge_committed", "observer_opened",
  "shared_window_opened", "private_intents_verified", "public_commit_verified", "chooser_opened",
  "opaque_selection_checked", "rotation_complete", "choice_committed", "observation_complete", "sample_recorded",
  "warmup_seed", "warmup_page_create", "warmup_navigation", "warmup_ready", "warmup_reload",
  "warmup_reload_ready", "warmup_complete", "sample_collection_started", "sample_collection_completed",
  "attack_card_visible", "attack_card_ready", "window_views_verified", "seat_four_intent_recorded",
  "seat_two_intent_recorded", "target_window_opened", "empty_responses_passed", "sample_bodies_wait",
  "sample_bodies_ready", "sample_long_tasks_read", "sample_trace_read", "sample_heap_read",
  "attack_privacy_checked", "attack_selection_opened", "seat_four_intent_returned", "seat_two_intent_returned",
  "target_action_read", "target_action_verified", "sample_bodies_timeout", "attack_confirmation_ready",
  "seat_four_intent_accepted", "seat_four_intent_rejected", "seat_two_intent_accepted", "seat_two_intent_rejected",
  "source_page_ready", "observer_page_ready", "room_navigation_started", "room_navigation_finished",
  "room_game_shell_ready", "attack_post_accepted", "attack_post_rejected", "attack_public_proof",
  "source_context_starting", "source_context_ready", "observer_context_starting", "observer_context_ready",
]);
const DIAGNOSTIC_FAILURE_CATEGORIES = new Set(["browser_test_failed"]);
const PLAYWRIGHT_STAGES = new Set(["playwright_list", "playwright_tests"]);
const PLAYWRIGHT_SIGNALS = new Set([
  "SIGABRT", "SIGBUS", "SIGFPE", "SIGHUP", "SIGILL", "SIGINT", "SIGKILL", "SIGPIPE", "SIGQUIT", "SIGSEGV", "SIGTERM", "SIGTRAP",
]);
const STATUS_KEYS = ["success", "redirect", "clientError", "serverError", "other"];
const ACTION_COUNT_KEYS = ["create", "draw", "playCard", "respond", "chooseTargetCard"];
const SAMPLE_KEYS = [
  "schemaVersion", "scenarioId", "reference", "sourceSha", "ordinal", "comparable",
  "semanticParity", "privacyParity", "observationSeconds", "network", "browserActionCounts", "actionToVisibleMs",
  "longTasks", "existingSignals", "driverActionCount",
];
const NETWORK_KEYS = ["get", "post"];
const TRAFFIC_KEYS = [
  "requests", "completed", "failed", "pending", "statusClass", "responseBytes",
  "responseBodyRead", "responseBodyReadFailures", "latencyMs", "requestsPerSecond", "responseBytesPerSecond",
];
const POST_TRAFFIC_KEYS = [...TRAFFIC_KEYS, "requestBodyBytes", "requestBodyRead", "requestBodyReadFailures"];
const OPTIONAL_SIGNAL_KEYS = [
  "publicationTraceAvailable", "acceptedPublications", "rejectedPublications", "reactCommitCount",
  "geometryReadCount", "resizeObserverCallbackCount", "memoryBytes",
];

function fail(path, reason) {
  throw new TypeError(`${path}: ${reason}`);
}

function exactObject(value, keys, path) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(path, "expected object");
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    fail(path, "unknown or missing field");
  }
}

function nonnegativeNumber(value, path, { integer = false, nullable = false } = {}) {
  if (nullable && value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || (integer && !Number.isInteger(value))) {
    fail(path, "expected finite nonnegative number");
  }
  return value;
}

function boolean(value, path) {
  if (typeof value !== "boolean") fail(path, "expected boolean");
  return value;
}

function validateStatus(status, completed, path) {
  exactObject(status, STATUS_KEYS, path);
  const clean = {};
  for (const key of STATUS_KEYS) clean[key] = nonnegativeNumber(status[key], `${path}.${key}`, { integer: true });
  if (Object.values(clean).reduce((sum, count) => sum + count, 0) !== completed) {
    fail(path, "status denominators must equal completed responses");
  }
  return clean;
}

function validateTraffic(traffic, method, path) {
  exactObject(traffic, method === "post" ? POST_TRAFFIC_KEYS : TRAFFIC_KEYS, path);
  const clean = {};
  for (const field of ["requests", "completed", "failed", "pending", "responseBodyRead", "responseBodyReadFailures"]) {
    clean[field] = nonnegativeNumber(traffic[field], `${path}.${field}`, { integer: true });
  }
  if (clean.requests !== clean.completed + clean.failed + clean.pending) fail(path, "request denominator does not reconcile");
  if (clean.responseBodyRead + clean.responseBodyReadFailures > clean.completed) fail(path, "response body denominator exceeds completed responses");
  clean.statusClass = validateStatus(traffic.statusClass, clean.completed, `${path}.statusClass`);
  clean.responseBytes = nonnegativeNumber(traffic.responseBytes, `${path}.responseBytes`);
  clean.latencyMs = validateNumberArray(traffic.latencyMs, `${path}.latencyMs`);
  clean.requestsPerSecond = nonnegativeNumber(traffic.requestsPerSecond, `${path}.requestsPerSecond`, { nullable: true });
  clean.responseBytesPerSecond = nonnegativeNumber(traffic.responseBytesPerSecond, `${path}.responseBytesPerSecond`, { nullable: true });
  if (method === "post") {
    clean.requestBodyBytes = nonnegativeNumber(traffic.requestBodyBytes, `${path}.requestBodyBytes`);
    clean.requestBodyRead = nonnegativeNumber(traffic.requestBodyRead, `${path}.requestBodyRead`, { integer: true });
    clean.requestBodyReadFailures = nonnegativeNumber(traffic.requestBodyReadFailures, `${path}.requestBodyReadFailures`, { integer: true });
    if (clean.requestBodyRead + clean.requestBodyReadFailures > clean.requests) fail(path, "request body denominator exceeds POST requests");
  }
  return clean;
}

function validateNumberArray(value, path) {
  if (!Array.isArray(value)) fail(path, "expected array");
  return value.map((item, index) => nonnegativeNumber(item, `${path}[${index}]`));
}

export function sanitizePerfSample(value) {
  exactObject(value, SAMPLE_KEYS, "sample");
  if (value.schemaVersion !== 1) fail("sample.schemaVersion", "unsupported schema");
  if (!SCENARIOS.has(value.scenarioId)) fail("sample.scenarioId", "unsupported scenario");
  if (!REFERENCES.has(value.reference)) fail("sample.reference", "unsupported reference");
  if (typeof value.sourceSha !== "string" || !SHA_PATTERN.test(value.sourceSha)) fail("sample.sourceSha", "expected full commit SHA");
  const ordinal = nonnegativeNumber(value.ordinal, "sample.ordinal", { integer: true });
  if (ordinal < 1 || ordinal > 3) fail("sample.ordinal", "expected repetition 1 through 3");
  const clean = {
    schemaVersion: 1,
    scenarioId: value.scenarioId,
    reference: value.reference,
    sourceSha: value.sourceSha,
    ordinal,
    comparable: boolean(value.comparable, "sample.comparable"),
    semanticParity: boolean(value.semanticParity, "sample.semanticParity"),
    privacyParity: boolean(value.privacyParity, "sample.privacyParity"),
    observationSeconds: nonnegativeNumber(value.observationSeconds, "sample.observationSeconds"),
    network: {},
    browserActionCounts: {},
    actionToVisibleMs: validateNumberArray(value.actionToVisibleMs, "sample.actionToVisibleMs"),
    driverActionCount: nonnegativeNumber(value.driverActionCount, "sample.driverActionCount", { integer: true }),
  };
  exactObject(value.network, NETWORK_KEYS, "sample.network");
  clean.network.get = validateTraffic(value.network.get, "get", "sample.network.get");
  clean.network.post = validateTraffic(value.network.post, "post", "sample.network.post");
  exactObject(value.browserActionCounts, ACTION_COUNT_KEYS, "sample.browserActionCounts");
  for (const key of ACTION_COUNT_KEYS) {
    clean.browserActionCounts[key] = nonnegativeNumber(value.browserActionCounts[key], `sample.browserActionCounts.${key}`, { integer: true });
  }

  exactObject(value.longTasks, ["supported", "count", "totalDurationMs"], "sample.longTasks");
  clean.longTasks = {
    supported: boolean(value.longTasks.supported, "sample.longTasks.supported"),
    count: nonnegativeNumber(value.longTasks.count, "sample.longTasks.count", { integer: true, nullable: true }),
    totalDurationMs: nonnegativeNumber(value.longTasks.totalDurationMs, "sample.longTasks.totalDurationMs", { nullable: true }),
  };
  if (clean.longTasks.supported !== (clean.longTasks.count !== null && clean.longTasks.totalDurationMs !== null)) {
    fail("sample.longTasks", "supported flag and values disagree");
  }

  exactObject(value.existingSignals, OPTIONAL_SIGNAL_KEYS, "sample.existingSignals");
  clean.existingSignals = {
    publicationTraceAvailable: boolean(value.existingSignals.publicationTraceAvailable, "sample.existingSignals.publicationTraceAvailable"),
    acceptedPublications: nonnegativeNumber(value.existingSignals.acceptedPublications, "sample.existingSignals.acceptedPublications", { integer: true, nullable: true }),
    rejectedPublications: nonnegativeNumber(value.existingSignals.rejectedPublications, "sample.existingSignals.rejectedPublications", { integer: true, nullable: true }),
    reactCommitCount: nonnegativeNumber(value.existingSignals.reactCommitCount, "sample.existingSignals.reactCommitCount", { integer: true, nullable: true }),
    geometryReadCount: nonnegativeNumber(value.existingSignals.geometryReadCount, "sample.existingSignals.geometryReadCount", { integer: true, nullable: true }),
    resizeObserverCallbackCount: nonnegativeNumber(value.existingSignals.resizeObserverCallbackCount, "sample.existingSignals.resizeObserverCallbackCount", { integer: true, nullable: true }),
    memoryBytes: nonnegativeNumber(value.existingSignals.memoryBytes, "sample.existingSignals.memoryBytes", { nullable: true }),
  };
  if (clean.existingSignals.publicationTraceAvailable !== (clean.existingSignals.acceptedPublications !== null)) {
    fail("sample.existingSignals", "publication trace flag and count disagree");
  }
  return clean;
}

export function validatePerfCheckpointManifest(value) {
  const generation = Object.hasOwn(value ?? {}, "generation") ? value.generation : 1;
  exactObject(value, generation === 1 && !Object.hasOwn(value ?? {}, "generation")
    ? ["attempt", "candidateSha", "checkpoint", "version"]
    : ["attempt", "candidateSha", "checkpoint", "generation", "version"], "manifest");
  if (value.version !== 1
    || generation !== 1 && generation !== 2
    || !CHECKPOINTS.has(value.checkpoint)
    || typeof value.candidateSha !== "string"
    || !SHA_PATTERN.test(value.candidateSha)
    || !Number.isInteger(value.attempt)
    || value.attempt < 1
    || value.attempt > 5) {
    fail("manifest", "invalid checkpoint, candidate SHA, version, or attempt");
  }
  return {
    version: value.version,
    generation,
    checkpoint: value.checkpoint,
    candidateSha: value.candidateSha,
    attempt: value.attempt,
  };
}

export function classifyPlaywrightFailure(output) {
  if (typeof output !== "string") return "unknown";
  const patterns = [
    ["webserver_port_in_use", [/\bEADDRINUSE\b/i, /address already in use/i]],
    ["webserver_timeout", [/timed out waiting.*(?:config\.)?webserver/i, /webserver.*(?:timed out|timeout)/i]],
    ["webserver_exited", [/webserver.*(?:failed to start|not able to start|exited|exit code)/i, /process from config\.webserver.*(?:exited|exit code)/i]],
    ["config_load_discovery", [/no tests found/i, /failed to load.*config/i, /error in config/i, /cannot find module/i, /syntaxerror/i, /first argument must use the object destructuring pattern/i]],
    ["browser_launch", [/failed to launch.*browser/i, /browserType\.launch/i, /executable doesn't exist/i, /could not find.*browser executable/i]],
  ];
  return patterns.find(([, expressions]) => expressions.some((expression) => expression.test(output)))?.[0] ?? "unknown";
}

export function sanitizePlaywrightProcessStatus({ stage, code, signal, durationMs } = {}) {
  return {
    stage: PLAYWRIGHT_STAGES.has(stage) ? stage : "unknown",
    exitCode: Number.isInteger(code) && code >= 0 && code <= 255 ? code : null,
    exitSignal: signal == null ? null : PLAYWRIGHT_SIGNALS.has(signal) ? signal : "OTHER",
    durationMs: typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs >= 0
      ? Number(durationMs.toFixed(3))
      : null,
  };
}

export function validatePlaywrightDiscovery(output) {
  if (typeof output !== "string") return null;
  const listedScenarios = [...output.matchAll(/›\s*(P0[1-4])\b/g)].map((match) => match[1]);
  const total = /^Total:\s*(\d+)\s+tests?\s+in\s+(\d+)\s+files?\s*$/im.exec(output);
  const counts = new Map(["P01", "P02", "P03", "P04"].map((scenarioId) => [scenarioId, 0]));
  for (const scenarioId of listedScenarios) counts.set(scenarioId, (counts.get(scenarioId) ?? 0) + 1);
  if (listedScenarios.length !== 12 || !total || Number(total[1]) !== 12 || Number(total[2]) !== 1
    || [...counts.values()].some((count) => count !== 3)) {
    return null;
  }
  return { scenarioCount: 4, repeatCaseCount: 12 };
}

export function parsePerfDiagnostics(input, { reference, sourceSha } = {}) {
  if (typeof input !== "string") fail("diagnostics", "expected text");
  if (!REFERENCES.has(reference) || typeof sourceSha !== "string" || !SHA_PATTERN.test(sourceSha)) {
    fail("diagnostics", "invalid expected reference or SHA");
  }

  const events = [];
  for (const [index, line] of input.split(/\r?\n/).entries()) {
    if (!line) continue;
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      fail(`diagnostics[${index}]`, "invalid JSON record");
    }

    if (value?.type === "sample") {
      exactObject(value, ["type", "sample"], `diagnostics[${index}]`);
      const sample = sanitizePerfSample(value.sample);
      if (sample.reference !== reference || sample.sourceSha !== sourceSha) {
        fail(`diagnostics[${index}]`, "sample reference or SHA mismatch");
      }
      events.push({ type: "sample", sample });
      continue;
    }

    if (value?.type !== "progress" && value?.type !== "failure") {
      fail(`diagnostics[${index}]`, "unsupported diagnostic type");
    }
    exactObject(value, value.type === "failure"
      ? ["type", "scenarioId", "reference", "sourceSha", "ordinal", "step", "category", "durationMs"]
      : ["type", "scenarioId", "reference", "sourceSha", "ordinal", "step", "durationMs"], `diagnostics[${index}]`);
    if (!SCENARIOS.has(value.scenarioId)
      || value.reference !== reference
      || value.sourceSha !== sourceSha
      || !Number.isInteger(value.ordinal)
      || value.ordinal < 1
      || value.ordinal > 3
      || !DIAGNOSTIC_STEPS.has(value.step)) {
      fail(`diagnostics[${index}]`, "invalid scenario, reference, SHA, repetition, or step");
    }
    const event = {
      type: value.type,
      scenarioId: value.scenarioId,
      reference: value.reference,
      sourceSha: value.sourceSha,
      ordinal: value.ordinal,
      step: value.step,
      durationMs: nonnegativeNumber(value.durationMs, `diagnostics[${index}].durationMs`),
    };
    if (value.type === "failure") {
      if (!DIAGNOSTIC_FAILURE_CATEGORIES.has(value.category)) {
        fail(`diagnostics[${index}].category`, "unsupported failure category");
      }
      event.category = value.category;
    }
    events.push(event);
  }
  return events;
}

function summarize(values) {
  const present = values.filter((value) => typeof value === "number" && Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  if (!present.length) return { availability: "unavailable", observed: 0, expected: values.length, min: null, median: null, max: null };
  const middle = Math.floor(present.length / 2);
  const median = present.length % 2 ? present[middle] : (present[middle - 1] + present[middle]) / 2;
  return {
    availability: present.length === values.length ? "available" : "partial",
    observed: present.length,
    expected: values.length,
    min: present[0],
    median,
    max: present[present.length - 1],
  };
}

export function aggregatePerfSamples(input) {
  if (!Array.isArray(input) || input.length !== 3) throw new TypeError("samples: expected exactly three repetitions");
  const samples = input.map(sanitizePerfSample).sort((a, b) => a.ordinal - b.ordinal);
  const first = samples[0];
  if (samples.some((sample, index) => sample.ordinal !== index + 1
    || sample.scenarioId !== first.scenarioId
    || sample.reference !== first.reference
    || sample.sourceSha !== first.sourceSha)) {
    throw new TypeError("samples: scenario, reference, SHA and ordinal must match");
  }
  const aggregateTraffic = (method) => {
    const perSample = samples.map((sample) => sample.network[method]);
    const fields = ["requests", "completed", "failed", "pending", "responseBytes", "responseBodyRead", "responseBodyReadFailures"];
    if (method === "post") fields.push("requestBodyBytes", "requestBodyRead", "requestBodyReadFailures");
    const result = Object.fromEntries(fields.map((field) => [field, summarize(perSample.map((bucket) => bucket[field]))]));
    result.requestsPerSecond = summarize(perSample.map((bucket) => bucket.requestsPerSecond));
    result.responseBytesPerSecond = summarize(perSample.map((bucket) => bucket.responseBytesPerSecond));
    result.responseLatencyMs = summarize(perSample.flatMap((bucket) => bucket.latencyMs));
    result.statusClass = Object.fromEntries(STATUS_KEYS.map((key) => [key, summarize(perSample.map((bucket) => bucket.statusClass[key]))]));
    return result;
  };
  const publicationSamples = samples.map((sample) => sample.existingSignals.acceptedPublications);
  const actionSamples = samples.flatMap((sample) => sample.actionToVisibleMs);
  const longTaskAvailable = samples.filter((sample) => sample.longTasks.supported);
  const memorySamples = samples.map((sample) => sample.existingSignals.memoryBytes);
  return {
    schemaVersion: 1,
    scenarioId: first.scenarioId,
    reference: first.reference,
    sourceSha: first.sourceSha,
    sampleCount: 3,
    comparable: samples.every((sample) => sample.comparable),
    semanticParity: samples.every((sample) => sample.semanticParity),
    privacyParity: samples.every((sample) => sample.privacyParity),
    observationSeconds: summarize(samples.map((sample) => sample.observationSeconds)),
    network: { get: aggregateTraffic("get"), post: aggregateTraffic("post") },
    browserActionCounts: Object.fromEntries(ACTION_COUNT_KEYS.map((key) => [key, summarize(samples.map((sample) => sample.browserActionCounts[key]))])),
    actionToVisibleMs: summarize(actionSamples),
    actionToVisibleDenominator: actionSamples.length,
    longTasks: {
      availability: longTaskAvailable.length === 3 ? "available" : longTaskAvailable.length === 0 ? "unavailable" : "partial",
      supportedSamples: longTaskAvailable.length,
      expectedSamples: 3,
      count: summarize(samples.map((sample) => sample.longTasks.count)),
      totalDurationMs: summarize(samples.map((sample) => sample.longTasks.totalDurationMs)),
    },
    existingSignals: {
      publicationTraceSamples: samples.filter((sample) => sample.existingSignals.publicationTraceAvailable).length,
      acceptedPublications: summarize(publicationSamples),
      rejectedPublications: summarize(samples.map((sample) => sample.existingSignals.rejectedPublications)),
      reactCommitCount: summarize(samples.map((sample) => sample.existingSignals.reactCommitCount)),
      geometryReadCount: summarize(samples.map((sample) => sample.existingSignals.geometryReadCount)),
      resizeObserverCallbackCount: summarize(samples.map((sample) => sample.existingSignals.resizeObserverCallbackCount)),
      memoryBytes: summarize(memorySamples),
    },
    driverActionCount: summarize(samples.map((sample) => sample.driverActionCount)),
  };
}

export function summarizePerfValues(values) {
  if (!Array.isArray(values)) throw new TypeError("values: expected array");
  return summarize(values.map((value, index) => value === null ? null : nonnegativeNumber(value, `values[${index}]`)));
}

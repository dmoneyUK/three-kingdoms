import { expect, test } from "@playwright/test";
import { appendFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { sanitizePerfSample } from "./perf-baseline-metrics.mjs";

const API = "http://127.0.0.1:3137";
const VIEWPORT = { width: 390, height: 844 };
const BODY_READ_SETTLE_TIMEOUT_MS = 5_000;
const REFERENCE = process.env.UX3_PERF_REFERENCE;
const SOURCE_SHA = process.env.UX3_PERF_SOURCE_SHA;
const CARD = (kind, id, suit = "♠", rank = "7") => ({ id, kind, suit, rank });
const PERF_SCENARIOS = new Set(["P01", "P02", "P03", "P04"]);
const PERF_REFERENCES = new Set(["UX2", "UX3_FE11R", "UX3_CANDIDATE"]);
const PERF_SOURCE_SHA = /^[0-9a-f]{40}$/;
const diagnosticStates = new WeakMap();

function appendDiagnostic(record) {
  const path = process.env.UX3_PERF_DIAGNOSTICS_PATH;
  if (typeof path !== "string" || !path) return;
  appendFileSync(path, `${JSON.stringify(record)}\n`, "utf8");
}

function appendWarmupDiagnostic(type, step, startedAt) {
  if (!PERF_REFERENCES.has(REFERENCE) || typeof SOURCE_SHA !== "string" || !PERF_SOURCE_SHA.test(SOURCE_SHA)) return;
  appendDiagnostic({
    type,
    scenarioId: "P01",
    reference: REFERENCE,
    sourceSha: SOURCE_SHA,
    ordinal: 1,
    step,
    ...(type === "failure" ? { category: "browser_test_failed" } : {}),
    durationMs: Math.max(0, Number((performance.now() - startedAt).toFixed(3))),
  });
}

function writeProgress(state, step) {
  state.step = step;
  appendDiagnostic({
    type: "progress",
    scenarioId: state.scenarioId,
    reference: state.reference,
    sourceSha: state.sourceSha,
    ordinal: state.ordinal,
    step,
    durationMs: Math.max(0, Number((performance.now() - state.startedAt).toFixed(3))),
  });
}

test.beforeEach(({ browserName }, testInfo) => {
  void browserName;
  const scenarioId = /^(P0[1-4])\b/.exec(testInfo.title)?.[1];
  if (!scenarioId || !PERF_SCENARIOS.has(scenarioId)
    || !PERF_REFERENCES.has(REFERENCE)
    || typeof SOURCE_SHA !== "string"
    || !PERF_SOURCE_SHA.test(SOURCE_SHA)) return;
  const state = {
    scenarioId,
    reference: REFERENCE,
    sourceSha: SOURCE_SHA,
    ordinal: testInfo.repeatEachIndex + 1,
    startedAt: performance.now(),
    step: "scenario_started",
  };
  diagnosticStates.set(testInfo, state);
  writeProgress(state, "scenario_started");
});

test.afterEach(({ browserName }, testInfo) => {
  void browserName;
  const state = diagnosticStates.get(testInfo);
  if (!state || testInfo.status === testInfo.expectedStatus || testInfo.status === "skipped") return;
  appendDiagnostic({
    type: "failure",
    scenarioId: state.scenarioId,
    reference: state.reference,
    sourceSha: state.sourceSha,
    ordinal: state.ordinal,
    step: state.step,
    category: "browser_test_failed",
    durationMs: Math.max(0, Number((performance.now() - state.startedAt).toFixed(3))),
  });
});

function recordPerfStep(testInfo, step) {
  const state = diagnosticStates.get(testInfo);
  if (state) writeProgress(state, step);
}

function emptyTraffic(method) {
  return {
    requests: 0,
    completed: 0,
    failed: 0,
    pending: 0,
    statusClass: { success: 0, redirect: 0, clientError: 0, serverError: 0, other: 0 },
    responseBytes: 0,
    responseBodyRead: 0,
    responseBodyReadFailures: 0,
    latencyMs: [],
    requestsPerSecond: null,
    responseBytesPerSecond: null,
    ...(method === "post" ? { requestBodyBytes: 0, requestBodyRead: 0, requestBodyReadFailures: 0 } : {}),
  };
}

function exactRoomRequest(request) {
  try {
    const url = new URL(request.url());
    return url.origin === API && url.pathname === "/api/rooms";
  } catch {
    return false;
  }
}

class BrowserMetricsRecorder {
  constructor() {
    this.pages = new Map();
  }

  async attach(page) {
    const state = {
      get: emptyTraffic("get"),
      post: emptyTraffic("post"),
      requestRecords: new WeakMap(),
      bodyReads: new Set(),
    };
    this.pages.set(page, state);
    await page.addInitScript(() => {
      const sample = { supported: false, count: 0, totalDurationMs: 0 };
      Object.defineProperty(window, "__ux3PerfLongTasks", { value: sample, configurable: false });
      try {
        if (typeof PerformanceObserver !== "function" || !PerformanceObserver.supportedEntryTypes?.includes("longtask")) return;
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            sample.count += 1;
            sample.totalDurationMs += Math.max(0, entry.duration);
          }
        });
        observer.observe({ type: "longtask", buffered: true });
        sample.supported = true;
      } catch {
        sample.supported = false;
      }
    });

    const trackResponseBodyRead = (request, record) => {
      if (record.bodyReadStarted) return;
      record.bodyReadStarted = true;
      const bodyRead = request.response().then((response) => {
        if (!response) throw new Error("response_unavailable");
        return response.body();
      }).then((body) => {
        record.bucket.responseBytes += body.byteLength;
        record.bucket.responseBodyRead += 1;
      }).catch(() => {
        record.bucket.responseBodyReadFailures += 1;
      });
      record.state.bodyReads.add(bodyRead);
      void bodyRead.finally(() => record.state.bodyReads.delete(bodyRead));
    };

    page.on("request", (request) => {
      if (!exactRoomRequest(request)) return;
      const method = request.method().toUpperCase();
      if (method !== "GET" && method !== "POST") return;
      const bucket = state[method.toLowerCase()];
      const record = { bucket, state, startedAt: performance.now(), finished: false, bodyReadStarted: false };
      state.requestRecords.set(request, record);
      bucket.requests += 1;
      if (method === "POST") {
        try {
          const body = request.postDataBuffer();
          if (body === null) bucket.requestBodyReadFailures += 1;
          else {
            bucket.requestBodyRead += 1;
            bucket.requestBodyBytes += body.byteLength;
          }
        } catch {
          bucket.requestBodyReadFailures += 1;
        }
      }
    });

    page.on("response", (response) => {
      const request = response.request();
      const record = state.requestRecords.get(request);
      if (!record || record.finished) return;
      record.finished = true;
      const { bucket } = record;
      bucket.completed += 1;
      bucket.latencyMs.push(Math.max(0, performance.now() - record.startedAt));
      const status = response.status();
      if (status >= 200 && status < 300) bucket.statusClass.success += 1;
      else if (status >= 300 && status < 400) bucket.statusClass.redirect += 1;
      else if (status >= 400 && status < 500) bucket.statusClass.clientError += 1;
      else if (status >= 500 && status < 600) bucket.statusClass.serverError += 1;
      else bucket.statusClass.other += 1;
    });

    page.on("requestfinished", (request) => {
      const record = state.requestRecords.get(request);
      if (record) trackResponseBodyRead(request, record);
    });

    page.on("requestfailed", (request) => {
      const record = state.requestRecords.get(request);
      if (!record || record.finished) return;
      record.finished = true;
      record.bucket.failed += 1;
      record.bucket.latencyMs.push(Math.max(0, performance.now() - record.startedAt));
    });
  }

  async sample({ scenarioId, ordinal, pages, primaryPage, startAt, actionToVisibleMs, browserActionCounts, driverActionCount, onProgress = () => {} }) {
    const pageStates = pages.map((page) => this.pages.get(page)).filter(Boolean);
    onProgress("sample_bodies_wait");
    const pendingBodyReads = pageStates.flatMap((state) => [...state.bodyReads]);
    let bodyReadTimeout;
    const bodyReadsSettled = await Promise.race([
      Promise.all(pendingBodyReads).then(() => true),
      new Promise((resolvePromise) => {
        bodyReadTimeout = setTimeout(() => resolvePromise(false), BODY_READ_SETTLE_TIMEOUT_MS);
      }),
    ]);
    clearTimeout(bodyReadTimeout);
    onProgress(bodyReadsSettled ? "sample_bodies_ready" : "sample_bodies_timeout");
    const observationSeconds = Math.max(0, (performance.now() - startAt) / 1000);
    const network = { get: emptyTraffic("get"), post: emptyTraffic("post") };
    for (const state of pageStates) {
      for (const method of ["get", "post"]) {
        const target = network[method];
        const source = state[method];
        for (const field of ["requests", "completed", "failed", "responseBytes", "responseBodyRead", "responseBodyReadFailures"]) target[field] += source[field];
        for (const key of Object.keys(target.statusClass)) target.statusClass[key] += source.statusClass[key];
        target.latencyMs.push(...source.latencyMs);
        if (method === "post") {
          target.requestBodyBytes += source.requestBodyBytes;
          target.requestBodyRead += source.requestBodyRead;
          target.requestBodyReadFailures += source.requestBodyReadFailures;
        }
      }
    }
    for (const bucket of [network.get, network.post]) {
      bucket.pending = bucket.requests - bucket.completed - bucket.failed;
      bucket.requestsPerSecond = observationSeconds > 0 ? bucket.requests / observationSeconds : null;
      bucket.responseBytesPerSecond = observationSeconds > 0 ? bucket.responseBytes / observationSeconds : null;
    }

    const longTaskValues = await Promise.all(pages.map((page) => page.evaluate(() => window.__ux3PerfLongTasks ?? null)));
    onProgress("sample_long_tasks_read");
    const allLongTaskValuesAvailable = longTaskValues.length > 0 && longTaskValues.every((value) => value?.supported === true);
    const longTasks = allLongTaskValuesAvailable
      ? {
        supported: true,
        count: longTaskValues.reduce((sum, value) => sum + value.count, 0),
        totalDurationMs: longTaskValues.reduce((sum, value) => sum + value.totalDurationMs, 0),
      }
      : { supported: false, count: null, totalDurationMs: null };

    const signalValues = await Promise.all(pages.map((page) => page.evaluate(() => {
      let entries;
      try {
        const raw = sessionStorage.getItem("wtk.game-ux-trace.document.v2");
        const documentValue = raw ? JSON.parse(raw) : null;
        entries = documentValue?.schema === "wtk-game-ux-trace" && Array.isArray(documentValue.entries) ? documentValue.entries : null;
      } catch {
        entries = null;
      }
      return {
        publicationTraceAvailable: entries !== null,
        acceptedPublications: entries === null ? null : entries.filter((entry) => entry?.stage === "room-action-published").length,
      };
    })));
    onProgress("sample_trace_read");
    const allTracesAvailable = signalValues.length > 0 && signalValues.every((value) => value.publicationTraceAvailable);
    const primarySignals = await primaryPage.evaluate(() => {
      const bytes = Number(window.performance?.memory?.usedJSHeapSize);
      return Number.isFinite(bytes) && bytes >= 0 ? bytes : null;
    });
    onProgress("sample_heap_read");
    const existingSignals = {
      publicationTraceAvailable: allTracesAvailable,
      acceptedPublications: allTracesAvailable ? signalValues.reduce((sum, value) => sum + value.acceptedPublications, 0) : null,
      rejectedPublications: null,
      reactCommitCount: null,
      geometryReadCount: null,
      resizeObserverCallbackCount: null,
      memoryBytes: primarySignals,
    };
    return sanitizePerfSample({
      schemaVersion: 1,
      scenarioId,
      reference: REFERENCE,
      sourceSha: SOURCE_SHA,
      ordinal,
      comparable: true,
      semanticParity: true,
      privacyParity: true,
      observationSeconds,
      network,
      browserActionCounts,
      actionToVisibleMs,
      longTasks,
      existingSignals,
      driverActionCount,
    });
  }
}

function repeatOrdinal(testInfo) {
  return testInfo.repeatEachIndex + 1;
}

function startTimer() {
  return performance.now();
}

function recordLatency(latencies, startedAt) {
  latencies.push(Math.max(0, performance.now() - startedAt));
}

function logSample(sample) {
  const safeSample = sanitizePerfSample(sample);
  appendDiagnostic({ type: "sample", sample: safeSample });
  console.log(`UX3_PERF_SAMPLE ${JSON.stringify(safeSample)}`);
}

function trackBrowserActions(page) {
  const counts = { create: 0, draw: 0, playCard: 0, respond: 0, chooseTargetCard: 0 };
  page.on("request", (request) => {
    if (!exactRoomRequest(request) || request.method().toUpperCase() !== "POST") return;
    let action;
    try { action = request.postDataJSON()?.action; } catch { return; }
    const key = action === "play_card" ? "playCard" : action === "choose_target_card" ? "chooseTargetCard" : action;
    if (Object.hasOwn(counts, key)) counts[key] += 1;
  });
  return counts;
}

async function makeContextPage(browser, recorder, viewport = VIEWPORT) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: false });
  const page = await context.newPage();
  await recorder.attach(page);
  return { context, page };
}

async function openRoomPage(page, room, playerIndex = 0, onProgress = () => {}) {
  const viewer = room.players[playerIndex];
  await page.addInitScript(({ code, token, name }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
  }, { code: room.code, token: viewer.token, name: viewer.name });
  onProgress("room_navigation_started");
  await page.goto(`${API}/`);
  onProgress("room_navigation_finished");
  await expect(page.locator(".game-shell")).toBeVisible({ timeout: 15_000 });
  onProgress("room_game_shell_ready");
  return viewer;
}

async function seedPlayingGame(request, data) {
  const response = await request.post(`${API}/__test/seed-playing-game`, { data });
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function roomView(request, room, playerIndex) {
  const viewer = room.players[playerIndex];
  const query = new URLSearchParams({ code: room.code, token: viewer.token });
  const response = await request.get(`${API}/api/rooms?${query}`);
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function postAction(request, room, playerIndex, action, extra = {}) {
  const viewer = room.players[playerIndex];
  const current = await roomView(request, room, playerIndex);
  expect(current.isMyAction).toBe(true);
  expect(current.currentAction?.legalActions).toContain(action);
  const windowId = current.currentAction?.negationWindowId;
  const response = await request.post(`${API}/api/rooms`, {
    data: {
      action,
      code: room.code,
      token: viewer.token,
      ...(windowId ? { context: { windowId } } : {}),
      ...extra,
    },
  });
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function passEmptyResponses(request, room) {
  let actionCount = 0;
  for (let attempt = 0; attempt < room.players.length * 3; attempt += 1) {
    let advanced = false;
    for (let index = 0; index < room.players.length; index += 1) {
      const current = await roomView(request, room, index);
      if (!current.isMyAction || current.currentAction?.kind !== "response") continue;
      if (!current.currentAction.legalActions?.includes("decline_response") || (current.currentAction.options?.length ?? 0) > 0) continue;
      await postAction(request, room, index, "decline_response");
      actionCount += 1;
      advanced = true;
      break;
    }
    if (!advanced) return actionCount;
  }
  throw new Error("PERF fixture did not reach its authorized target-card decision.");
}

async function waitForPublicCard(page, cardId) {
  const display = page.locator(`[data-public-card-display="true"][data-public-card-id="${cardId}"]`);
  await expect(display).toBeVisible({ timeout: 15_000 });
  const eventId = await display.getAttribute("data-public-card-event-id");
  const announcement = page.locator(`[data-public-card-announcement-event-id="${eventId}"]`);
  await expect(announcement).toBeVisible({ timeout: 10_000 });
  return { display, announcement };
}

function expectMeasuredWindow(startAt) {
  expect((performance.now() - startAt) / 1000).toBeLessThanOrEqual(30);
}

const recorder = new BrowserMetricsRecorder();

test.beforeAll(async ({ browser }) => {
  const startedAt = performance.now();
  let step = "warmup_page_create";
  appendWarmupDiagnostic("progress", step, startedAt);
  let context;
  try {
    context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, isMobile: false });
    step = "warmup_seed";
    appendWarmupDiagnostic("progress", step, startedAt);
    const response = await context.request.post(`${API}/__test/seed-playing-game`, {
      data: {
        phase: "play",
        turnSeat: 1,
        players: [
          { name: "PERF WARMUP ONE", role: "Lord", hero: "guan-yu", hp: 4, maxHp: 4, hand: [] },
          { name: "PERF WARMUP TWO", role: "Loyalist", hero: "simayi", hp: 4, maxHp: 4, hand: [] },
          { name: "PERF WARMUP THREE", role: "Rebel", hero: "zhao-yun", hp: 4, maxHp: 4, hand: [] },
          { name: "PERF WARMUP FOUR", role: "Renegade", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [] },
        ],
      },
    });
    if (!response.ok()) throw new Error("seed");
    const room = await response.json();
    const viewer = room.players[0];
    const page = await context.newPage();
    await page.addInitScript(({ code, token, name }) => {
      localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
    }, { code: room.code, token: viewer.token, name: viewer.name });
    step = "warmup_navigation";
    appendWarmupDiagnostic("progress", step, startedAt);
    await page.goto(`${API}/`);
    step = "warmup_ready";
    appendWarmupDiagnostic("progress", step, startedAt);
    await page.waitForSelector(".game-shell", { state: "visible", timeout: 15_000 });
    step = "warmup_reload";
    appendWarmupDiagnostic("progress", step, startedAt);
    await page.reload();
    step = "warmup_reload_ready";
    appendWarmupDiagnostic("progress", step, startedAt);
    await page.waitForSelector(".game-shell", { state: "visible", timeout: 15_000 });
    await page.close();
    step = "warmup_complete";
    appendWarmupDiagnostic("progress", step, startedAt);
  } catch {
    appendWarmupDiagnostic("failure", step, startedAt);
    throw new Error("UX3 performance warmup failed.");
  } finally {
    await context?.close();
  }
});

test("P01 startup and rejoin use one six-seat lobby and one seeded four-seat game", async ({ page, request }, testInfo) => {
  test.setTimeout(45_000);
  await page.setViewportSize(VIEWPORT);
  await recorder.attach(page);
  const browserActionCounts = trackBrowserActions(page);
  const actionToVisibleMs = [];
  const startAt = startTimer();
  const hostName = "PERF P01 HOST";
  await page.goto(`${API}/`);
  await expect(page.getByPlaceholder("Enter your name")).toBeVisible();
  await page.getByPlaceholder("Enter your name").fill(hostName);
  const createResponse = page.waitForResponse((response) => response.url() === `${API}/api/rooms`
    && response.request().method() === "POST"
    && response.request().postDataJSON()?.action === "create");
  const createStarted = performance.now();
  await page.getByRole("button", { name: "Host Game", exact: true }).click();
  const createdResponse = await createResponse;
  expect(createdResponse.status()).toBe(201);
  const created = await createdResponse.json();
  expect(created.room).toMatchObject({ status: "lobby", isHost: true, maxPlayers: 6 });
  expect(created.room.players).toHaveLength(1);
  await expect(page.getByRole("heading", { name: "Waiting room" })).toBeVisible();
  await expect(page.locator(".seat-grid .seat")).toHaveCount(6);
  await expect(page.locator(".room b")).toHaveText(created.room.code);
  recordPerfStep(testInfo, "lobby_created");
  recordLatency(actionToVisibleMs, createStarted);

  const lobbyViewerId = created.room.meId;
  const lobbyCode = created.room.code;
  const rejoinStarted = performance.now();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Waiting room" })).toBeVisible();
  await expect(page.locator(".seat-grid .seat")).toHaveCount(6);
  await expect(page.locator(".room b")).toHaveText(lobbyCode);
  const rejoinedSession = await page.evaluate(() => JSON.parse(localStorage.getItem("three-realms-session") ?? "null"));
  expect(rejoinedSession?.code).toBe(lobbyCode);
  const rejoinedLobby = await roomView(request, { code: lobbyCode, players: [{ token: rejoinedSession.token }] }, 0);
  expect(rejoinedLobby.meId).toBe(lobbyViewerId);
  recordPerfStep(testInfo, "lobby_rejoined");
  recordLatency(actionToVisibleMs, rejoinStarted);

  const room = await seedPlayingGame(request, {
    phase: "play",
    turnSeat: 1,
    players: [
      { name: "PERF P01 LORD", role: "Lord", hero: "guan-yu", hp: 4, maxHp: 4, hand: [] },
      { name: "PERF P01 LOYALIST", role: "Loyalist", hero: "simayi", hp: 4, maxHp: 4, hand: [] },
      { name: "PERF P01 REBEL", role: "Rebel", hero: "zhao-yun", hp: 4, maxHp: 4, hand: [] },
      { name: "PERF P01 RENEGADE", role: "Renegade", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [] },
    ],
  });
  const viewer = room.players[0];
  await page.evaluate((session) => localStorage.setItem("three-realms-session", JSON.stringify(session)), {
    code: room.code,
    token: viewer.token,
    name: viewer.name,
  });
  const restoreStarted = performance.now();
  await page.goto(`${API}/`);
  await expect(page.locator(".game-shell")).toBeVisible();
  await expect(page.locator(`[data-player-anchor="${viewer.id}"]`)).toBeVisible();
  const restoredView = await roomView(request, room, 0);
  expect(restoredView.meId).toBe(viewer.id);
  expect(restoredView.status).toBe("playing");
  recordPerfStep(testInfo, "game_restored");
  recordLatency(actionToVisibleMs, restoreStarted);

  const gameRejoinStarted = performance.now();
  await page.reload();
  await expect(page.locator(".game-shell")).toBeVisible();
  await expect(page.locator(`[data-player-anchor="${viewer.id}"]`)).toBeVisible();
  const rejoinedGame = await roomView(request, room, 0);
  expect(rejoinedGame.meId).toBe(viewer.id);
  expect(rejoinedGame.status).toBe("playing");
  recordPerfStep(testInfo, "game_rejoined");
  recordLatency(actionToVisibleMs, gameRejoinStarted);
  await page.waitForTimeout(8_000);
  expectMeasuredWindow(startAt);
  recordPerfStep(testInfo, "observation_complete");
  recordPerfStep(testInfo, "sample_collection_started");
  const sample = await recorder.sample({
    scenarioId: "P01",
    ordinal: repeatOrdinal(testInfo),
    pages: [page],
    primaryPage: page,
    startAt,
    actionToVisibleMs,
    browserActionCounts,
    driverActionCount: 0,
    onProgress: (step) => recordPerfStep(testInfo, step),
  });
  recordPerfStep(testInfo, "sample_collection_completed");
  logSample(sample);
  recordPerfStep(testInfo, "sample_recorded");
});

test("P02 Draw, Attack, and Dodge preserve actual browser actions and public proof", async ({ browser, request }, testInfo) => {
  test.setTimeout(45_000);
  const attack = CARD("Attack", "h4-visible-private-card-a", "♠", "7");
  const secondDraw = CARD("Dodge", "h4-visible-private-card-b", "♥", "8");
  const defense = CARD("Dodge", "h4-pan-feng-other-secret", "♣", "9");
  const room = await seedPlayingGame(request, {
    phase: "draw",
    turnSeat: 0,
    deck: [attack, secondDraw],
    players: [
      { name: "PERF P02 ATTACKER", role: "Lord", hero: "guan-yu", hp: 4, maxHp: 4, hand: [] },
      { name: "PERF P02 TARGET", role: "Loyalist", hero: "simayi", hp: 4, maxHp: 4, hand: [defense] },
      { name: "PERF P02 OBSERVER", role: "Rebel", hero: "zhao-yun", hp: 4, maxHp: 4, hand: [] },
      { name: "PERF P02 FOURTH", role: "Renegade", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [] },
    ],
  });
  recordPerfStep(testInfo, "fixture_ready");
  const contexts = [];
  const pages = [];
  const browserActions = [];
  const actionToVisibleMs = [];
  const startAt = startTimer();
  try {
    for (const index of [0, 1, 2]) {
      const { context, page } = await makeContextPage(browser, recorder);
      contexts.push(context);
      pages.push(page);
      browserActions.push(trackBrowserActions(page));
      await openRoomPage(page, room, index);
    }
    recordPerfStep(testInfo, "viewers_opened");
    const [attackerPage, targetPage, observerPage] = pages;
    const attacker = room.players[0];
    const target = room.players[1];
    await expect.poll(async () => (await roomView(request, room, 0)).myHand?.map((card) => card.id) ?? [], { timeout: 12_000 })
      .toEqual(expect.arrayContaining([attack.id, secondDraw.id]));
    const afterDraw = await roomView(request, room, 0);
    expect(afterDraw.myHand).toHaveLength(2);
    const drawEvents = afterDraw.timeline.filter((event) => event.publicFact?.committedOutcome?.changes?.some((change) =>
      change.kind === "CARD_DRAWN" && change.playerId === attacker.id && change.amount === 2));
    expect(drawEvents).toHaveLength(1);
    const drawH4 = attackerPage.locator(`[data-public-card-announcement-event-id="${drawEvents[0].id}"]`);
    await expect(drawH4).toBeVisible();
    await expect(drawH4).toContainText("drew 2 cards");
    expect(browserActions[0].draw).toBe(1);
    recordPerfStep(testInfo, "draw_observed");
    const attackCard = attackerPage.locator(`.local-player-dock[data-player-anchor="${attacker.id}"] [data-hand-card-id="${attack.id}"] .game-card`);
    await expect(attackCard).toBeVisible({ timeout: 15_000 });
    recordPerfStep(testInfo, "attack_card_visible");
    await expect(attackCard).toBeEnabled();
    recordPerfStep(testInfo, "attack_card_ready");
    expect(await attackerPage.locator(".game-shell").innerHTML()).not.toContain(defense.id);
    expect(await observerPage.locator(".game-shell").innerHTML()).not.toContain(defense.id);
    recordPerfStep(testInfo, "attack_privacy_checked");
    await attackCard.click();
    await attackerPage.getByRole("button", { name: `Select ${target.name}`, exact: true }).click();
    recordPerfStep(testInfo, "attack_selection_opened");
    const attackConfirm = attackerPage.locator(`.local-player-dock[data-player-anchor="${attacker.id}"] [data-console-surface="local-operation"] button.primary`);
    await expect(attackConfirm).toBeEnabled();
    recordPerfStep(testInfo, "attack_confirmation_ready");
    const attackResponse = attackerPage.waitForResponse((response) => response.url() === `${API}/api/rooms`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "play_card");
    const playStarted = performance.now();
    await attackConfirm.click();
    const attackResult = await attackResponse;
    recordPerfStep(testInfo, attackResult.ok() ? "attack_post_accepted" : "attack_post_rejected");
    expect(attackResult.ok()).toBeTruthy();
    const attackH4 = await waitForPublicCard(attackerPage, attack.id);
    await expect(attackH4.announcement).toContainText("Attack");
    recordPerfStep(testInfo, "attack_public_proof");
    recordPerfStep(testInfo, "attack_committed");
    recordLatency(actionToVisibleMs, playStarted);

    const defenderDock = targetPage.locator(`.local-player-dock[data-player-anchor="${target.id}"]`);
    const dodgeCard = defenderDock.locator(`[data-hand-card-id="${defense.id}"] .game-card`);
    await expect(dodgeCard).toBeEnabled({ timeout: 20_000 });
    const dodgeReady = await roomView(request, room, 1);
    expect(dodgeReady.currentAction?.actorId).toBe(target.id);
    expect(dodgeReady.currentAction?.legalActions).toContain("respond");
    await dodgeCard.click();
    const dodgeConfirm = defenderDock.locator('[data-action-slot="primary"] button.primary');
    await expect(dodgeConfirm).toHaveText("Confirm");
    await expect(dodgeConfirm).toBeEnabled();
    const dodgeResponse = targetPage.waitForResponse((response) => response.url() === `${API}/api/rooms`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "respond");
    const dodgeStarted = performance.now();
    await dodgeConfirm.click();
    expect((await dodgeResponse).ok()).toBeTruthy();
    const dodgeH4 = await waitForPublicCard(targetPage, defense.id);
    await expect(dodgeH4.announcement).toContainText("Dodge");
    recordLatency(actionToVisibleMs, dodgeStarted);
    recordPerfStep(testInfo, "dodge_committed");

    const settled = await roomView(request, room, 1);
    expect(settled.players.find((player) => player.id === target.id)?.hp).toBe(4);
    expect(browserActions[0].playCard).toBe(1);
    expect(browserActions[1].respond).toBe(1);
    expect(browserActions[0].draw).toBe(1);
    await expect(observerPage.locator(".game-shell")).not.toContainText("GAME SCREEN ERROR");
    expect(await observerPage.locator(".game-shell").innerHTML()).not.toContain("perf-p02-hidden-negation");
    await targetPage.waitForTimeout(8_000);
    expectMeasuredWindow(startAt);
    recordPerfStep(testInfo, "observation_complete");
    logSample(await recorder.sample({
      scenarioId: "P02",
      ordinal: repeatOrdinal(testInfo),
      pages,
      primaryPage: attackerPage,
      startAt,
      actionToVisibleMs,
      browserActionCounts: {
        create: browserActions[0].create + browserActions[1].create + browserActions[2].create,
        draw: browserActions[0].draw + browserActions[1].draw + browserActions[2].draw,
        playCard: browserActions[0].playCard + browserActions[1].playCard + browserActions[2].playCard,
        respond: browserActions[0].respond + browserActions[1].respond + browserActions[2].respond,
        chooseTargetCard: browserActions[0].chooseTargetCard + browserActions[1].chooseTargetCard + browserActions[2].chooseTargetCard,
      },
      driverActionCount: 0,
      onProgress: (step) => recordPerfStep(testInfo, step),
    }));
    recordPerfStep(testInfo, "sample_recorded");
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("P03 shared Duel Negation keeps intents private until the first canonical commit", async ({ browser, request }, testInfo) => {
  test.setTimeout(45_000);
  const duel = CARD("Duel", "duel-shared-window-root", "♠", "A");
  const seatTwoNegation = CARD("Negation", "negation-shared-window-seat-two", "♠", "A");
  const seatFourNegation = CARD("Negation", "negation-shared-window-seat-four", "♠", "A");
  const room = await seedPlayingGame(request, {
    phase: "play",
    turnSeat: 0,
    players: [
      { name: "Seat One", role: "Lord", hero: "cao-cao", hp: 4, maxHp: 4, hand: [duel] },
      { name: "Seat Two", role: "Loyalist", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [seatTwoNegation] },
      { name: "Seat Three", role: "Rebel", hero: "zhang-liao", hp: 4, maxHp: 4, hand: [] },
      { name: "Seat Four", role: "Rebel", hero: "simayi", hp: 4, maxHp: 4, hand: [seatFourNegation] },
      { name: "Seat Five", role: "Renegade", hero: "guo-jia", hp: 4, maxHp: 4, hand: [] },
    ],
  });
  recordPerfStep(testInfo, "fixture_ready");
  const { context, page } = await makeContextPage(browser, recorder);
  try {
    const actionToVisibleMs = [];
    const startAt = startTimer();
    await openRoomPage(page, room, 4);
    recordPerfStep(testInfo, "observer_opened");
    const sourceView = await roomView(request, room, 0);
    expect(sourceView.currentAction?.legalActions).toContain("play_card");
    const declared = await request.post(`${API}/api/rooms`, {
      data: { action: "play_card", code: room.code, token: room.players[0].token, cardId: duel.id, targetId: room.players[2].id },
    });
    expect(declared.ok()).toBeTruthy();
    const declaration = await declared.json();
    const firstWindowId = declaration.room.currentAction?.negationWindowId;
    const firstDeadline = declaration.room.currentAction?.deadline;
    expect(firstWindowId).toBeTruthy();
    expect(typeof firstDeadline).toBe("number");
    recordPerfStep(testInfo, "shared_window_opened");
    let driverActionCount = 1;

    const windowViews = await Promise.all(room.players.map((_, index) => roomView(request, room, index)));
    for (const view of windowViews) {
      expect(view.currentAction?.negationWindowId).toBe(firstWindowId);
      expect(view.currentAction?.deadline).toBe(firstDeadline);
      expect(view.pendingNegation?.actorId).toBeNull();
    }
    recordPerfStep(testInfo, "window_views_verified");
    const seatFourIntent = await request.post(`${API}/api/rooms`, {
      data: {
        action: "respond",
        code: room.code,
        token: room.players[3].token,
        providerId: "negation_card",
        cardId: seatFourNegation.id,
        context: { windowId: firstWindowId },
      },
    });
    recordPerfStep(testInfo, "seat_four_intent_returned");
    recordPerfStep(testInfo, seatFourIntent.ok() ? "seat_four_intent_accepted" : "seat_four_intent_rejected");
    expect(seatFourIntent.ok()).toBeTruthy();
    recordPerfStep(testInfo, "seat_four_intent_recorded");
    const seatTwoIntent = await request.post(`${API}/api/rooms`, {
      data: {
        action: "respond",
        code: room.code,
        token: room.players[1].token,
        providerId: "negation_card",
        cardId: seatTwoNegation.id,
        context: { windowId: firstWindowId },
      },
    });
    recordPerfStep(testInfo, "seat_two_intent_returned");
    recordPerfStep(testInfo, seatTwoIntent.ok() ? "seat_two_intent_accepted" : "seat_two_intent_rejected");
    expect(seatTwoIntent.ok()).toBeTruthy();
    recordPerfStep(testInfo, "seat_two_intent_recorded");
    driverActionCount += 2;

    const privateObserver = await roomView(request, room, 4);
    expect(privateObserver.pendingNegation?.submitted).toBe(false);
    expect(JSON.stringify(privateObserver)).not.toContain(seatTwoNegation.id);
    expect(JSON.stringify(privateObserver)).not.toContain(seatFourNegation.id);
    await expect(page.locator(".game-shell")).toHaveAttribute("data-room-action-revision", String(privateObserver.actionRevision), { timeout: 5_000 });
    expect(await page.locator(".game-shell").innerHTML()).not.toContain(seatTwoNegation.id);
    expect(await page.locator(".game-shell").innerHTML()).not.toContain(seatFourNegation.id);
    recordPerfStep(testInfo, "private_intents_verified");

    await expect.poll(async () => {
      const view = await roomView(request, room, 4);
      return view.timeline.some((event) => event.type === "card" && event.card?.id === seatTwoNegation.id);
    }, { timeout: 15_000, intervals: [250, 500, 1_000] }).toBe(true);
    const committedView = await roomView(request, room, 4);
    const duelIndex = committedView.timeline.findIndex((event) => event.type === "card" && event.card?.id === duel.id);
    const negationIndex = committedView.timeline.findIndex((event) => event.type === "card" && event.card?.id === seatTwoNegation.id);
    expect(duelIndex).toBeGreaterThanOrEqual(0);
    expect(negationIndex).toBeGreaterThan(duelIndex);
    expect(committedView.pendingNegation?.latestNegationPlayerId).toBe(room.players[1].id);
    expect(committedView.currentAction?.negationWindowId).not.toBe(firstWindowId);
    expect(committedView.timeline.some((event) => event.card?.id === seatFourNegation.id)).toBe(false);

    const committedH4 = page.locator(`[data-public-card-announcement-event-id="${committedView.timeline[negationIndex].id}"]`);
    await expect(committedH4).toBeVisible({ timeout: 8_000 });
    await expect(committedH4).toContainText("Seat Two");
    await expect(committedH4).toContainText("Negation");
    await expect(page.locator(`[data-public-card-display="true"][data-public-card-id="${seatTwoNegation.id}"]`)).toBeVisible();
    expect(await page.locator(".game-shell").innerHTML()).not.toContain(seatFourNegation.id);
    recordPerfStep(testInfo, "public_commit_verified");
    expectMeasuredWindow(startAt);
    logSample(await recorder.sample({
      scenarioId: "P03",
      ordinal: repeatOrdinal(testInfo),
      pages: [page],
      primaryPage: page,
      startAt,
      actionToVisibleMs,
      browserActionCounts: { create: 0, draw: 0, playCard: 0, respond: 0, chooseTargetCard: 0 },
      driverActionCount,
      onProgress: (step) => recordPerfStep(testInfo, step),
    }));
    recordPerfStep(testInfo, "sample_recorded");
  } finally {
    await context.close();
  }
});

test("P04 private target-card choice keeps opaque keys private through confirmation and rotation", async ({ browser, request }, testInfo) => {
  test.setTimeout(45_000);
  const dismantle = CARD("Dismantle", "dismantle-target-projection-populated", "♠", "A");
  const hidden = [
    CARD("Peach", "peach-target-projection-hidden-a-populated", "♠", "A"),
    CARD("Dodge", "dodge-target-projection-hidden-b-populated", "♠", "A"),
  ];
  const weapon = CARD("SerpentSpear", "serpentspear-target-projection-weapon-populated", "♠", "A");
  const judgement = CARD("Lightning", "lightning-target-projection-judgement-populated", "♠", "A");
  const room = await seedPlayingGame(request, {
    phase: "play",
    turnSeat: 0,
    players: [
      { name: "PERF P04 SOURCE", role: "Lord", hero: "guan-yu", hp: 4, maxHp: 4, hand: [dismantle] },
      { name: "PERF P04 TARGET", role: "Loyalist", hero: "simayi", hp: 4, maxHp: 4, hand: hidden, equipment: { weapon }, judgement: [judgement] },
      { name: "PERF P04 OBSERVER", role: "Rebel", hero: "zhao-yun", hp: 4, maxHp: 4, hand: [] },
      { name: "PERF P04 FOURTH", role: "Renegade", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [] },
    ],
  });
  recordPerfStep(testInfo, "fixture_ready");
  const opened = await request.post(`${API}/api/rooms`, {
    data: {
      action: "play_card",
      code: room.code,
      token: room.players[0].token,
      cardId: dismantle.id,
      targetId: room.players[1].id,
    },
  });
  expect(opened.ok()).toBeTruthy();
  recordPerfStep(testInfo, "target_window_opened");
  const driverActionCount = 1 + await passEmptyResponses(request, room);
  recordPerfStep(testInfo, "empty_responses_passed");
  const pendingView = await roomView(request, room, 0);
  recordPerfStep(testInfo, "target_action_read");
  expect(pendingView.currentAction?.kind).toBe("target_card");
  recordPerfStep(testInfo, "target_action_verified");

  const contexts = [];
  const actionToVisibleMs = [];
  const startAt = startTimer();
  try {
    recordPerfStep(testInfo, "source_context_starting");
    const sourceSetup = await makeContextPage(browser, recorder);
    recordPerfStep(testInfo, "source_context_ready");
    recordPerfStep(testInfo, "observer_context_starting");
    const observerSetup = await makeContextPage(browser, recorder);
    recordPerfStep(testInfo, "observer_context_ready");
    contexts.push(sourceSetup.context, observerSetup.context);
    const sourcePage = sourceSetup.page;
    const observerPage = observerSetup.page;
    const sourceActions = trackBrowserActions(sourcePage);
    const source = await openRoomPage(sourcePage, room, 0, (step) => recordPerfStep(testInfo, step));
    recordPerfStep(testInfo, "source_page_ready");
    await openRoomPage(observerPage, room, 2, (step) => recordPerfStep(testInfo, step));
    recordPerfStep(testInfo, "observer_page_ready");
    recordPerfStep(testInfo, "chooser_opened");
    const actorView = await roomView(request, room, 0);
    const observerView = await roomView(request, room, 2);
    expect(actorView.currentAction).toMatchObject({ kind: "target_card", actorId: source.id });
    expect(actorView.currentAction.targetCardSelection).toMatchObject({
      targetId: room.players[1].id,
      eligibleKeys: ["hand:0", "hand:1", weapon.id, judgement.id],
    });
    expect(JSON.stringify(actorView.currentAction)).not.toContain(hidden[0].id);
    expect(JSON.stringify(actorView.currentAction)).not.toContain(hidden[1].id);
    expect(Object.hasOwn(observerView.currentAction ?? {}, "targetCardSelection")).toBe(false);
    expect(JSON.stringify(observerView.currentAction)).not.toContain("hand:0");
    expect(await sourcePage.locator(".game-shell").innerHTML()).not.toContain(hidden[0].id);
    expect(await sourcePage.locator(".game-shell").innerHTML()).not.toContain(hidden[1].id);
    expect(await observerPage.locator(".game-shell").innerHTML()).not.toContain(hidden[0].id);
    expect(await observerPage.locator(".game-shell").innerHTML()).not.toContain(hidden[1].id);
    recordPerfStep(testInfo, "opaque_selection_checked");

    const dialog = sourcePage.getByRole("dialog", { name: "Burning Bridge target card selection" });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    const handTab = dialog.getByRole("tab", { name: "Hand (2)", exact: true });
    await expect(handTab).toHaveAttribute("aria-selected", "true");
    const handChoice = dialog.getByRole("button", { name: "Choose hidden Hand position 2", exact: true });
    const confirmChoice = dialog.getByRole("button", { name: "Confirm Burning Bridge selection", exact: true });
    await handChoice.click();
    await expect(handChoice).toHaveAttribute("aria-pressed", "true");
    await handChoice.click();
    await expect(handChoice).toHaveAttribute("aria-pressed", "false");
    await expect(confirmChoice).toBeDisabled();
    await handChoice.click();
    await expect(handChoice).toHaveAttribute("aria-pressed", "true");
    await expect(confirmChoice).toBeEnabled();

    for (const viewport of [{ width: 844, height: 390 }, VIEWPORT]) {
      await sourcePage.setViewportSize(viewport);
      await expect(sourcePage.locator(".game-shell")).toBeVisible();
      await expect(dialog).toBeVisible();
      await expect(confirmChoice).toBeEnabled();
    }
    for (const player of room.players) {
      await expect(sourcePage.locator(`[data-player-anchor="${player.id}"]`)).toHaveCount(1);
    }
    recordPerfStep(testInfo, "rotation_complete");
    const beforeSubmit = await roomView(request, room, 0);
    expect(beforeSubmit.currentAction.targetCardSelection.eligibleKeys).toEqual(["hand:0", "hand:1", weapon.id, judgement.id]);
    expect(await observerPage.locator(".game-shell").innerHTML()).not.toContain(hidden[0].id);
    expect(await observerPage.locator(".game-shell").innerHTML()).not.toContain(hidden[1].id);

    const choiceResponse = sourcePage.waitForResponse((response) => response.url() === `${API}/api/rooms`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "choose_target_card");
    const choiceStarted = performance.now();
    await confirmChoice.click();
    const submitted = await choiceResponse;
    expect(submitted.ok()).toBeTruthy();
    expect(submitted.request().postDataJSON()).toMatchObject({
      action: "choose_target_card",
      targetCardZone: "hand",
      targetCardIndex: 1,
    });
    expect(submitted.request().postDataJSON()).not.toHaveProperty("targetCardId");
    await expect(dialog).toHaveCount(0);
    const settledView = await roomView(request, room, 2);
    expect(settledView.currentAction?.kind).not.toBe("target_card");
    expect(settledView.timeline.some((event) => event.card?.id === hidden[1].id)).toBe(true);
    expect(settledView.timeline.some((event) => event.card?.id === hidden[0].id)).toBe(false);
    expect(sourceActions.playCard).toBe(0);
    expect(sourceActions.chooseTargetCard).toBe(1);
    await expect(observerPage.locator(`[data-public-card-display="true"][data-public-card-id="${hidden[1].id}"]`)).toBeVisible({ timeout: 10_000 });
    expect(await observerPage.locator(".game-shell").innerHTML()).not.toContain(hidden[0].id);
    recordPerfStep(testInfo, "choice_committed");
    recordLatency(actionToVisibleMs, choiceStarted);
    await observerPage.waitForTimeout(8_000);
    expectMeasuredWindow(startAt);
    recordPerfStep(testInfo, "observation_complete");
    logSample(await recorder.sample({
      scenarioId: "P04",
      ordinal: repeatOrdinal(testInfo),
      pages: [sourcePage, observerPage],
      primaryPage: sourcePage,
      startAt,
      actionToVisibleMs,
      browserActionCounts: sourceActions,
      driverActionCount,
      onProgress: (step) => recordPerfStep(testInfo, step),
    }));
    recordPerfStep(testInfo, "sample_recorded");
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

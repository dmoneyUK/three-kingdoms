import assert from "node:assert/strict";
import test from "node:test";
import React, { useRef } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { AutomaticNormalDrawController } from "../app/interaction/automatic-normal-draw-controller.tsx";
import {
  useAutomaticResponseTimeoutRefs,
  useAutomaticResponseTimeouts,
} from "../app/interaction/use-automatic-response-timeouts.ts";

import { sampleRoomClock } from "../app/room-session/room-clock.ts";
import { isLocalBumperHarvestSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { RoomSessionStore, useRoomActionClock } from "../app/room-session/room-session-store.ts";
import { useRoomDeadlineWatchers } from "../app/room-session/use-room-entry-session.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function installClock(startAt = 1_000) {
  const previous = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, dateNow: Date.now };
  const originalMonotonic = Object.getOwnPropertyDescriptor(performance, "now");
  let now = startAt;
  let wallOffset = 0;
  let nextId = 1;
  const timers = new Map();
  globalThis.setTimeout = (callback, delay = 0, ...args) => {
    const id = nextId++;
    timers.set(id, { id, callback, args, at: now + Math.max(0, Number(delay) || 0), cleared: false });
    return id;
  };
  globalThis.clearTimeout = (id) => {
    const timer = timers.get(id);
    if (timer) timer.cleared = true;
  };
  Date.now = () => now + wallOffset;
  Object.defineProperty(performance, "now", { configurable: true, value: () => now });

  return {
    get now() { return now; },
    jumpWall(ms) { wallOffset += ms; },
    pending() { return [...timers.values()].filter((timer) => !timer.cleared); },
    async advance(ms) {
      const target = now + ms;
      let steps = 0;
      while (steps++ < 100) {
        const next = [...timers.values()].filter((timer) => !timer.cleared && timer.at <= target)
          .sort((left, right) => left.at - right.at || left.id - right.id)[0];
        if (!next) break;
        now = next.at;
        next.cleared = true;
        await act(async () => {
          next.callback(...next.args);
          await Promise.resolve();
          await Promise.resolve();
        });
      }
      assert.ok(steps < 100, "automatic command timers did not converge");
      now = target;
    },
    async runEvenIfCleared(id) {
      const timer = timers.get(id);
      assert.ok(timer, `timer ${id} exists`);
      await act(async () => {
        timer.callback(...timer.args);
        await Promise.resolve();
        await Promise.resolve();
      });
    },
    restore() {
      globalThis.setTimeout = previous.setTimeout;
      globalThis.clearTimeout = previous.clearTimeout;
      Date.now = previous.dateNow;
      if (originalMonotonic) Object.defineProperty(performance, "now", originalMonotonic);
      else delete performance.now;
    },
  };
}

function drawRoom(overrides = {}) {
  return {
    code: "ROOM-A",
    meId: "player-a",
    status: "playing",
    phase: "draw",
    turnSeat: 0,
    actionRevision: "revision-1",
    isMyTurn: true,
    isMyAction: true,
    serverNow: 1_000,
    currentAction: { actorId: "player-a", kind: "turn", legalActions: ["draw"] },
    ...overrides,
  };
}

function drawProps(overrides = {}) {
  return {
    room: drawRoom(),
    busy: false,
    onAction: async () => true,
    onRefreshRoom: async () => drawRoom({ phase: "play", currentAction: { actorId: "player-a", kind: "turn", legalActions: [] } }),
    presentationDiagnostics: { activeType: null, queuedCount: 0, unseenCount: 0 },
    ...overrides,
  };
}

function mountDrawController(initialProps) {
  let props = initialProps;
  let renderer;
  let closed = false;
  function Probe() { return React.createElement(AutomaticNormalDrawController, props); }
  act(() => { renderer = TestRenderer.create(React.createElement(Probe)); });
  return {
    update(nextProps) {
      act(() => {
        props = nextProps;
        renderer.update(React.createElement(Probe));
      });
    },
    close() {
      if (closed) return;
      closed = true;
      act(() => renderer.unmount());
    },
  };
}

function timeoutInput(overrides = {}) {
  return {
    activeSharedResponseWindow: false,
    responseTimerActive: false,
    triggerResponse: false,
    triggerDeclineAction: false,
    mandatoryChoiceTriggerOption: null,
    busy: false,
    responseDecisionReady: true,
    responseDeadline: 0,
    responseDamageAction: null,
    roomActionPlayerId: "player-a",
    roomActionRevision: "revision-1",
    roomCurrentActionKind: "response",
    canRescue: false,
    presentationBusy: false,
    pendingDyingTargetId: null,
    pendingDyingDeadline: null,
    ...overrides,
  };
}

function mountTimeouts(initialInput, onAction) {
  let input = initialInput;
  let renderer;
  let closed = false;
  function Probe() {
    const refs = useAutomaticResponseTimeoutRefs();
    const onActionRef = useRef(onAction);
    useAutomaticResponseTimeouts({ ...input, ...refs, onActionRef });
    return null;
  }
  act(() => { renderer = TestRenderer.create(React.createElement(Probe)); });
  return {
    update(nextInput) {
      act(() => {
        input = nextInput;
        renderer.update(React.createElement(Probe));
      });
    },
    close() {
      if (closed) return;
      closed = true;
      act(() => renderer.unmount());
    },
  };
}

async function flushPromises() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

test("mounted normal-draw controller waits 100ms and sends one accepted draw before fresh authorization ends", async () => {
  const clock = installClock();
  const actions = [];
  let refreshes = 0;
  const mounted = mountDrawController(drawProps({
    onAction: async (...args) => { actions.push(args); return true; },
    onRefreshRoom: async () => {
      refreshes += 1;
      return drawRoom({ phase: "play", serverNow: clock.now + 1, currentAction: { actorId: "player-a", kind: "turn", legalActions: [] } });
    },
  }));
  try {
    assert.deepEqual(clock.pending().map((timer) => timer.at - clock.now), [100]);
    await clock.advance(99);
    assert.deepEqual(actions, []);
    await clock.advance(1);
    await flushPromises();
    assert.deepEqual(actions, [["draw"]]);
    assert.equal(refreshes, 1, "the draw is followed by one fresh room read");
    assert.deepEqual(clock.pending(), [], "a fresh snapshot without draw authority schedules no retry");
  } finally {
    mounted.close();
    clock.restore();
  }
});

test("a rejected draw retries once only after a fresh same-authorization snapshot", async () => {
  const clock = installClock();
  const actions = [];
  let refreshes = 0;
  const mounted = mountDrawController(drawProps({
    onAction: async (...args) => { actions.push(args); return false; },
    onRefreshRoom: async () => {
      refreshes += 1;
      return refreshes === 1
        ? drawRoom({ serverNow: 1_100 })
        : drawRoom({ phase: "play", serverNow: 1_200, currentAction: { actorId: "player-a", kind: "turn", legalActions: [] } });
    },
  }));
  try {
    await clock.advance(100);
    await flushPromises();
    assert.deepEqual(actions, [["draw"]]);
    assert.deepEqual(clock.pending().map((timer) => timer.at - clock.now), [250]);
    await clock.advance(249);
    assert.deepEqual(actions, [["draw"]]);
    await clock.advance(1);
    await flushPromises();
    assert.deepEqual(actions, [["draw"], ["draw"]]);
    assert.equal(refreshes, 2);
    assert.deepEqual(clock.pending(), [], "the bounded retry cannot loop");
  } finally {
    mounted.close();
    clock.restore();
  }
});

test("a changed fresh authorization is not retried, while a new revision owns a separate timer", async () => {
  const clock = installClock();
  const actions = [];
  const staleMounted = mountDrawController(drawProps({
    onAction: async (...args) => { actions.push(args); return false; },
    onRefreshRoom: async () => drawRoom({ actionRevision: "revision-2", serverNow: 1_100 }),
  }));
  try {
    await clock.advance(100);
    await flushPromises();
    assert.deepEqual(actions, [["draw"]]);
    assert.deepEqual(clock.pending(), [], "changed authorization ends the previous attempt");
  } finally {
    staleMounted.close();
  }

  const currentMounted = mountDrawController(drawProps({
    room: drawRoom({ actionRevision: "revision-2" }),
    onAction: async (...args) => { actions.push(args); return true; },
  }));
  try {
    await clock.advance(100);
    await flushPromises();
    assert.deepEqual(actions, [["draw"], ["draw"]], "the new server revision receives one independent command");
    assert.deepEqual(clock.pending(), []);
  } finally {
    currentMounted.close();
    clock.restore();
  }
});

test("busy defers normal draw and unmount cancels its pending command", async () => {
  const clock = installClock();
  const actions = [];
  const deferred = mountDrawController(drawProps({ busy: true, onAction: async (...args) => { actions.push(args); return true; } }));
  try {
    assert.deepEqual(clock.pending(), []);
    deferred.update(drawProps({ busy: false, onAction: async (...args) => { actions.push(args); return true; } }));
    const pending = clock.pending();
    assert.deepEqual(pending.map((timer) => timer.at - clock.now), [100]);
    deferred.close();
    assert.deepEqual(clock.pending(), []);
    await clock.runEvenIfCleared(pending[0].id);
    assert.deepEqual(actions, [], "a retained stale callback cannot send after unmount");
  } finally {
    clock.restore();
  }
});

test("response timeout preserves start and decline actions and mandatory trigger choice payload", async () => {
  const clock = installClock();
  const actions = [];
  const onAction = async (...args) => { actions.push(args); return true; };
  const response = timeoutInput({ responseTimerActive: true, responseDamageAction: "decline_response" });
  const mounted = mountTimeouts(response, onAction);
  try {
    assert.deepEqual(actions, [["start_response_timer"]]);
    mounted.update({ ...response, responseDeadline: 1_400 });
    assert.deepEqual(clock.pending().map((timer) => timer.at - clock.now), [400]);
    await clock.advance(399);
    assert.deepEqual(actions, [["start_response_timer"]]);
    await clock.advance(1);
    assert.deepEqual(actions, [["start_response_timer"], ["decline_response"]]);
    mounted.close();

    actions.length = 0;
    const trigger = timeoutInput({
      responseTimerActive: true,
      triggerResponse: true,
      mandatoryChoiceTriggerOption: { effectId: "timeout-effect", timeoutChoiceId: "timeout-choice" },
      roomActionRevision: "trigger-revision",
    });
    const triggered = mountTimeouts(trigger, onAction);
    assert.deepEqual(actions, [["start_response_timer"]]);
    triggered.update({ ...trigger, responseDeadline: 1_600 });
    await clock.advance(200);
    assert.deepEqual(actions, [["start_response_timer"], ["trigger", { providerId: "timeout-effect", choice: "timeout-choice" }]]);
    triggered.close();
  } finally {
    mounted.close();
    clock.restore();
  }
});

test("shared response windows suppress automatic response and rescue commands", async () => {
  const clock = installClock();
  const actions = [];
  const mounted = mountTimeouts(timeoutInput({
    activeSharedResponseWindow: true,
    responseTimerActive: true,
    responseDamageAction: "decline_response",
    canRescue: true,
    pendingDyingTargetId: "player-a",
  }), async (...args) => { actions.push(args); return true; });
  try {
    await clock.advance(5_000);
    assert.deepEqual(actions, [], "the shared responder must make its own choice");
    assert.deepEqual(clock.pending(), []);
  } finally {
    mounted.close();
    clock.restore();
  }
});

test("rescue timeout waits through presentation busy, starts once, skips at deadline, and cleans up", async () => {
  const clock = installClock();
  const actions = [];
  const onAction = async (...args) => { actions.push(args); return true; };
  const rescue = timeoutInput({ canRescue: true, presentationBusy: true, pendingDyingTargetId: "player-b", roomActionPlayerId: "player-a" });
  const mounted = mountTimeouts(rescue, onAction);
  try {
    assert.deepEqual(actions, []);
    mounted.update({ ...rescue, presentationBusy: false });
    assert.deepEqual(actions, [["start_rescue_timer"]]);
    mounted.update({ ...rescue, presentationBusy: false, pendingDyingDeadline: 1_500 });
    assert.deepEqual(clock.pending().map((timer) => timer.at - clock.now), [500]);
    await clock.advance(499);
    assert.deepEqual(actions, [["start_rescue_timer"]]);
    await clock.advance(1);
    assert.deepEqual(actions, [["start_rescue_timer"], ["skip_rescue"]]);
    mounted.close();

    actions.length = 0;
    const pending = mountTimeouts(timeoutInput({
      canRescue: true,
      pendingDyingTargetId: "player-c",
      pendingDyingDeadline: 2_000,
    }), onAction);
    const timeout = clock.pending().find((timer) => timer.at === 2_000);
    assert.ok(timeout, "a live rescue deadline owns one timer");
    pending.close();
    assert.deepEqual(clock.pending(), []);
    assert.deepEqual(actions, [], "cleanup prevents an unexpired rescue timeout from firing");
  } finally {
    mounted.close();
    clock.restore();
  }
});

function protectedStore(room) {
  const store = new RoomSessionStore();
  const view = (epoch, instance) => ({
    roomCode: room.code, viewerId: room.meId, active: true, epoch, instance: instance.repeat(64),
  });
  const publish = (room, scope = store.getPairedSnapshot().sessionView) => {
    assert.equal(store.publish(room, scope), true);
  };
  const rebind = (room, epoch, instance) => {
    store.setSession(view(epoch, instance));
    publish(room);
  };
  rebind(room, 1, "a");
  const sample = (serverNow, generation = 0, rtt = 0) => {
    const { epoch, instance, viewerId } = store.getPairedSnapshot().sessionView;
    const now = performance.now();
    store.setClock(sampleRoomClock({ epoch, instance, viewerId, generation }, serverNow, now - rtt, now));
  };
  return { store, sample, publish, rebind };
}

function mountProtected(store, refresh, render) {
  function Adapter() {
    const pair = React.useSyncExternalStore(store.subscribePaired, store.getPairedSnapshot);
    const clock = useRoomActionClock(store, pair.sessionView, refresh);
    return render(pair, clock);
  }
  let renderer;
  act(() => { renderer = TestRenderer.create(React.createElement(Adapter)); });
  return () => act(() => renderer.unmount());
}

function mountProtectedTimeouts(store, refresh, input, onAction) {
  let currentInput;
  function Probe() {
    const refs = useAutomaticResponseTimeoutRefs();
    const onActionRef = useRef(onAction);
    useAutomaticResponseTimeouts({ ...currentInput, ...refs, onActionRef });
    return null;
  }
  return mountProtected(store, refresh, (_, { clock, generation }) => {
    currentInput = { ...input, actionClock: clock, clockGeneration: generation };
    return React.createElement(Probe);
  });
}

test("WP4-E preserves protected response arming without a clock sample and schedules no client expiry", async () => {
  const timers = installClock();
  const room = drawRoom({
    phase: "response",
    currentAction: { actorId: "player-a", kind: "response", deadline: 0, legalActions: ["decline_response"] },
  });
  const { store } = protectedStore(room);
  const actions = [];
  const close = mountProtectedTimeouts(store, async () => false, timeoutInput({
    responseTimerActive: true,
    responseDamageAction: "decline_response",
    responseDeadline: 0,
    roomCurrentActionKind: "response",
  }), async (...args) => { actions.push(args); return true; });
  try {
    assert.deepEqual(actions, [["start_response_timer"]]);
    assert.deepEqual(timers.pending(), [], "an unarmed protected decision has no client expiry timer");
    await timers.advance(5_000);
    assert.deepEqual(actions, [["start_response_timer"]], "clockless presentation cannot choose a response default");
  } finally { close(); timers.restore(); }
});

test("WP4-E preserves protected rescue arming without a clock sample and schedules no client skip", async () => {
  const timers = installClock();
  const room = drawRoom({
    phase: "dying",
    currentAction: { actorId: "player-a", kind: "dying", deadline: 0, legalActions: ["skip_rescue"] },
    pendingDying: { targetId: "player-b", deadline: 0 },
  });
  const { store } = protectedStore(room);
  const actions = [];
  const close = mountProtectedTimeouts(store, async () => false, timeoutInput({
    roomCurrentActionKind: "dying",
    canRescue: true,
    pendingDyingTargetId: "player-b",
    pendingDyingDeadline: null,
  }), async (...args) => { actions.push(args); return true; });
  try {
    assert.deepEqual(actions, [["start_rescue_timer"]]);
    assert.deepEqual(timers.pending(), [], "an unarmed protected rescue has no client skip timer");
    await timers.advance(5_000);
    assert.deepEqual(actions, [["start_rescue_timer"]], "clockless presentation cannot skip rescue");
  } finally { close(); timers.restore(); }
});

test("E01 a protected response uses the lower deadline, recovers once, and drops a stale generation callback", async () => {
  const timers = installClock();
  const deadline = 20_000;
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const document = { visibilityState: "visible" };
  Object.defineProperty(globalThis, "document", { configurable: true, value: document });
  const room = drawRoom({
    phase: "response",
    currentAction: { actorId: "player-a", kind: "response", deadline, legalActions: ["decline_response"] },
  });
  const { store, sample, publish, rebind } = protectedStore(room);
  const commands = [];
  let recoveries = 0;
  const recover = async () => { recoveries += 1; };
  let clockInput;
  function ProtectedTimeout() {
    const refs = useAutomaticResponseTimeoutRefs();
    const onActionRef = useRef(async (action) => { commands.push(action); return true; });
    useAutomaticResponseTimeouts({
      ...timeoutInput({ responseDeadline: deadline, responseTimerActive: true, responseDamageAction: "decline_response" }),
      ...refs, onActionRef, actionClock: clockInput.clock, clockGeneration: clockInput.generation,
    });
    return null;
  }
  const close = mountProtected(store, recover, (_, clock) => {
    clockInput = clock;
    return React.createElement(ProtectedTimeout);
  });
  try {
    assert.equal(recoveries, 1);
    const view = store.getPairedSnapshot().sessionView;
    act(() => store.recoverClock(view, recover));
    assert.equal(recoveries, 1);
    act(() => sample(deadline - 200, 0, 500));
    const oldTimer = timers.pending()[0].id;
    timers.jumpWall(5_000_000);
    await timers.advance(199);
    assert.deepEqual(commands, [], "the earlier upper bound and browser wall time cannot expire the response");
    document.visibilityState = "hidden";
    act(() => store.setClock(null));
    await timers.runEvenIfCleared(oldTimer);
    assert.deepEqual(commands, []);
    assert.equal(recoveries, 1, "a hidden page cannot start clock recovery");
    document.visibilityState = "visible";
    act(() => store.recoverClock(view, recover));
    assert.equal(recoveries, 2);
    act(() => sample(deadline - 1, 1, 500));
    await timers.advance(1);
    assert.deepEqual(commands, ["decline_response"]);
    act(() => sample(deadline, 2));
    await timers.advance(0);
    assert.deepEqual(commands, ["decline_response"]);
    act(() => {
      rebind(room, 2, "b");
      publish({ ...room, actionRevision: "different-decision" });
      sample(deadline, 0);
    });
    await timers.runEvenIfCleared(oldTimer);
    assert.deepEqual(commands, ["decline_response"]);
  } finally {
    close();
    timers.restore();
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else delete globalThis.document;
  }
});

test("E04 protected Draw keeps the local delay and waits for a valid sample without using Room.serverNow", async () => {
  const timers = installClock();
  const room = drawRoom({ serverNow: Number.MAX_SAFE_INTEGER });
  const { store, sample, publish, rebind } = protectedStore(room);
  const requests = [];
  let recoveries = 0;
  const close = mountProtected(store, async () => { recoveries += 1; }, (pair, { clock, generation }) => (
    pair.room ? React.createElement(AutomaticNormalDrawController, drawProps({
      room: pair.room, actionClock: clock, clockGeneration: generation,
      onAction: async (action) => { requests.push(action); return true; },
      onRefreshRoom: async () => {
        const after = { ...room, phase: "play" };
        publish(after);
        sample(90_200, 2);
        return after;
      },
    })) : null
  ));
  try {
    await timers.advance(500);
    assert.equal(recoveries, 1);
    assert.deepEqual(requests, []);
    act(() => sample(90_000, 0));
    const oldTimer = timers.pending()[0].id;
    await timers.advance(99);
    assert.deepEqual(requests, []);
    act(() => { store.setClock(null); rebind(room, 2, "b"); sample(90_100, 0); });
    await timers.runEvenIfCleared(oldTimer);
    assert.deepEqual(requests, []);
    await timers.advance(99);
    assert.deepEqual(requests, []);
    await timers.advance(1);
    await timers.advance(500);
    assert.deepEqual(requests, ["draw"]);
  } finally { close(); timers.restore(); }
});

const deadlineRoom = (kind, deadline) => {
  const base = drawRoom({ phase: "response", currentAction: { kind: "response", actorId: "player-a", deadline, legalActions: [] } });
  if (kind === "harvest") return { ...base, pendingHarvest: { complete: true, countdownUntil: deadline, revealEventId: "harvest-a" } };
  if (kind === "shared") return { ...base, presentationSnapshot: { sharedResponseWindow: {
    semantics: "PROVEN", stage: "COLLECTING", deadline, windowId: "shared-a",
  } } };
  return { ...base, currentAction: { ...base.currentAction, negationWindowId: "negation-a" }, pendingNegation: { deadline } };
};

for (const kind of ["harvest", "shared", "negation"]) {
  test(`E02 protected ${kind} rechecks the accepted window and expires once at its clock deadline`, async () => {
    const timers = installClock();
    const deadline = 40_000;
    const room = deadlineRoom(kind, deadline);
    const { store, sample, publish } = protectedStore(kind === "harvest"
      ? { ...room, pendingHarvest: { ...room.pendingHarvest, complete: false } } : room);
    const send = [];
    const reads = [];
    const fetchRoom = async (options) => {
      reads.push(options);
      const current = store.getSnapshot();
      sample(deadline, reads.length);
      return current;
    };
    const advanceTimers = async () => {
      send.push("advance_timers");
      publish({ ...room, phase: "play", pendingHarvest: null, pendingNegation: null, presentationSnapshot: null });
      return true;
    };
    function Watchers(props) { useRoomDeadlineWatchers(props); return null; }
    const close = mountProtected(store, async () => {}, ({ room, sessionView }, { clock }) => (
      React.createElement(Watchers, { room, sessionView, actionClock: clock, pageVisible: true, fetchRoom, advanceTimers })
    ));
    try {
      act(() => sample(deadline - 100));
      if (kind === "harvest") {
        await timers.advance(100);
        assert.deepEqual(send, [], "chooser expiry cannot pick a card or advance the hold");
        act(() => { publish(room); sample(deadline - 100); });
      }
      timers.jumpWall(10_000_000);
      await timers.advance(99);
      assert.deepEqual(send, []);
      assert.deepEqual(reads, []);
      await timers.advance(1);
      await timers.advance(10_000);
      assert.deepEqual(send, ["advance_timers"]);
      if (kind !== "negation") {
        assert.ok(reads.length > 0);
        assert.ok(reads.every(({ forceFresh }) => forceFresh));
      }
    } finally { close(); timers.restore(); }
  });
}

test("WP5-B2 observes the proven protected Harvest final hold without a timer POST", async () => {
  const timers = installClock();
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true, value: { visibilityState: "visible", body: { dataset: { wtkLocalRoomRead: "v1" } } },
  });
  const deadline = 60_000;
  const card = { id: "public-pool-card", kind: "Dodge", suit: "♥", rank: "7" };
  const participant = { playerId: "player-a", order: 1, status: "RESOLVED", outcome: "CHOSE_CARD" };
  const settlement = {
    semantics: "PROVEN", eventId: "final", rootEventId: "root", rootResolutionId: "resolution",
    interactionId: "interaction", rootFrameId: "frame", sourceId: "player-a", participants: [participant],
  };
  const progress = {
    ...settlement, activeFrameId: "frame", currentParticipantId: null,
    targetIds: ["player-a"], rootCardId: "root-card", checkpointId: "checkpoint", presentationRevision: 1,
  };
  const room = drawRoom({
    phase: "response",
    isTestRoom: false, isTestController: false,
    players: [{ id: "player-a", seat: 0, alive: true, isBot: false, isTestPlayer: false }],
    pendingHarvest: { sourceId: "player-a", actorId: "player-a", revealEventId: "reveal",
      revealed: [card], availableIds: [], choices: [], complete: true, countdownUntil: deadline },
    timeline: [{ type: "cards", id: "reveal", action: "reveal", presentation: false, resolutionId: "resolution", cards: [card] }],
    presentationSnapshot: { bumperHarvestProgress: progress, bumperHarvestSettlements: [settlement] },
  });
  const { store, sample, publish } = protectedStore(room);
  const successor = { ...room, phase: "play", pendingHarvest: null, actionRevision: "revision-2",
    presentationSnapshot: { bumperHarvestProgress: null, bumperHarvestSettlements: [settlement] } };
  const reads = [];
  const sends = [];
  const fetchRoom = async (options) => {
    reads.push(options);
    sample(deadline + (reads.length - 1) * 1_000, reads.length);
    if (reads.length === 2) publish(successor);
    return store.getSnapshot();
  };
  const advanceTimers = async () => { sends.push("advance_timers"); return true; };
  function Watchers(props) { useRoomDeadlineWatchers(props); return null; }
  const close = mountProtected(store, async () => {}, ({ room: current, sessionView }, { clock }) => (
    React.createElement(Watchers, { room: current, sessionView, actionClock: clock, pageVisible: true, fetchRoom, advanceTimers })
  ));
  try {
    assert.equal(isLocalBumperHarvestSuccessor(room, successor), true);
    assert.equal(isLocalBumperHarvestSuccessor(room, { ...successor, presentationSnapshot: {
      ...successor.presentationSnapshot, bumperHarvestSettlements: [{ ...settlement, eventId: "other-final" }],
    } }), false);
    act(() => sample(deadline - 100));
    await timers.advance(100);
    assert.equal(reads.length, 1);
    assert.deepEqual(sends, []);
    await timers.advance(1_000);
    assert.equal(reads.length, 2);
    assert.ok(reads.every(({ forceFresh, viewerId }) => forceFresh && viewerId === "player-a"));
    assert.deepEqual(sends, []);
    assert.equal(store.getSnapshot().phase, "play");
    assert.equal(store.getPairedSnapshot().sessionView.instance, "a".repeat(64));
  } finally {
    close();
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else delete globalThis.document;
    timers.restore();
  }
});

test("WP4-E Negation expiry dedupe is scoped to the instance and keeps an old callback inert", async () => {
  const timers = installClock();
  const deadline = 80_000;
  const room = deadlineRoom("negation", deadline);
  const { store, sample, rebind } = protectedStore(room);
  let advances = 0;
  const advanceTimers = async () => { advances += 1; return true; };
  function Watchers(props) { useRoomDeadlineWatchers(props); return null; }
  const close = mountProtected(store, async () => {}, ({ room: current, sessionView }, { clock }) => (
    React.createElement(Watchers, { room: current, sessionView, actionClock: clock, pageVisible: true, fetchRoom: async () => current, advanceTimers })
  ));
  try {
    act(() => sample(deadline - 20, 0));
    const staleA = timers.pending()[0];
    assert.ok(staleA);
    act(() => sample(deadline - 10, 1));
    assert.ok(timers.pending().some((timer) => timer.id !== staleA.id), "generation change replaces A's timer");
    await timers.advance(10);
    assert.equal(advances, 1, "instance A expires its Negation window");

    act(() => {
      rebind(room, 1, "b");
      sample(deadline - 10, 0);
    });
    await timers.runEvenIfCleared(staleA.id);
    assert.equal(advances, 1, "A's stale callback cannot advance the replacement instance");
    await timers.advance(10);
    assert.equal(advances, 2, "instance B advances its own same-id, same-deadline window");
  } finally { close(); timers.restore(); }
});

test("E02 a protected shared watcher does not advance or retry after its fresh read crosses into another window", async () => {
  const timers = installClock();
  const deadline = 60_000;
  const room = deadlineRoom("shared", deadline);
  const { store, sample, publish } = protectedStore(room);
  let releaseRead;
  let reads = 0;
  let advances = 0;
  const fetchRoom = () => { reads += 1; return new Promise((resolve) => { releaseRead = resolve; }); };
  const advanceTimers = async () => { advances += 1; return true; };
  function Watchers(props) { useRoomDeadlineWatchers(props); return null; }
  const close = mountProtected(store, async () => {}, ({ room, sessionView }, { clock }) => (
    React.createElement(Watchers, { room, sessionView, actionClock: clock, pageVisible: true, fetchRoom, advanceTimers })
  ));
  try {
    act(() => sample(deadline - 10));
    await timers.advance(10);
    assert.equal(reads, 1);
    await act(async () => {
      const next = deadlineRoom("shared", deadline + 120_000);
      next.presentationSnapshot.sharedResponseWindow.windowId = "shared-b";
      publish(next);
      sample(deadline, 1);
      releaseRead(next);
    });
    await timers.advance(30_000);
    assert.equal(reads, 1);
    assert.equal(advances, 0);
  } finally { close(); timers.restore(); }
});

test("E04 protected Draw retries once after a fresh sample authorizes the same decision", async () => {
  const timers = installClock();
  const room = drawRoom();
  const { store, sample, publish } = protectedStore(room);
  const requests = [];
  let reads = 0;
  const onAction = async (action) => { requests.push(action); return requests.length > 1; };
  const onRefreshRoom = async () => {
    reads += 1;
    if (reads === 1) {
      store.setClock(null);
      sample(100_200, 1);
      return room;
    }
    const changed = { ...room, phase: "play" };
    publish(changed);
    sample(100_500, 2);
    return changed;
  };
  act(() => sample(100_000));
  const close = mountProtected(store, onRefreshRoom, (pair, { clock, generation }) => (
    React.createElement(AutomaticNormalDrawController, drawProps({
      room: pair.room, actionClock: clock, clockGeneration: generation, onAction, onRefreshRoom,
    }))
  ));
  try {
    await timers.advance(100);
    assert.deepEqual(requests, ["draw"]);
    assert.equal(reads, 1);
    await timers.advance(249);
    assert.deepEqual(requests, ["draw"]);
    await timers.advance(1);
    await timers.advance(1000);
    assert.deepEqual(requests, ["draw", "draw"]);
    assert.equal(reads, 2);
  } finally { close(); timers.restore(); }
});

test("WP4-E resumes a protected response after a fresh sample in the same generation", async () => {
  const timers = installClock();
  const deadline = 120_100;
  const room = drawRoom({
    phase: "response",
    currentAction: { actorId: "player-a", kind: "response", deadline, legalActions: ["decline_response"] },
  });
  const { store, sample } = protectedStore(room);
  const actions = [];
  let recoveries = 0;
  sample(90_000, 0);
  await timers.advance(30_001);
  const close = mountProtectedTimeouts(store, async () => { recoveries += 1; }, timeoutInput({
    responseTimerActive: true, responseDamageAction: "decline_response", responseDeadline: deadline,
  }), async (action) => { actions.push(action); return true; });
  try {
    assert.equal(recoveries, 1);
    assert.deepEqual(actions, []);
    act(() => sample(120_000, 0));
    await timers.advance(99);
    assert.deepEqual(actions, []);
    await timers.advance(1);
    assert.deepEqual(actions, ["decline_response"]);
    await timers.advance(1000);
    assert.deepEqual(actions, ["decline_response"]);
  } finally { close(); timers.restore(); }
});

test("WP4-E resumes protected Draw after a fresh sample in the same generation", async () => {
  const timers = installClock();
  const room = drawRoom();
  const { store, sample, publish } = protectedStore(room);
  const requests = [];
  let recoveries = 0;
  sample(90_000, 0);
  await timers.advance(30_001);
  const close = mountProtected(store, async () => { recoveries += 1; }, (pair, { clock, generation }) => (
    React.createElement(AutomaticNormalDrawController, drawProps({
      room: pair.room, actionClock: clock, clockGeneration: generation,
      onAction: async (action) => { requests.push(action); return true; },
      onRefreshRoom: async () => {
        const after = { ...room, phase: "play" };
        publish(after);
        sample(120_200, 0);
        return after;
      },
    }))
  ));
  try {
    assert.equal(recoveries, 1);
    act(() => sample(120_000, 0));
    await timers.advance(99);
    assert.deepEqual(requests, []);
    await timers.advance(1);
    assert.deepEqual(requests, ["draw"]);
    await timers.advance(1000);
    assert.deepEqual(requests, ["draw"]);
  } finally { close(); timers.restore(); }
});

import assert from "node:assert/strict";
import test from "node:test";
import React, { useRef } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { AutomaticNormalDrawController } from "../app/interaction/automatic-normal-draw-controller.tsx";
import {
  useAutomaticResponseTimeoutRefs,
  useAutomaticResponseTimeouts,
} from "../app/interaction/use-automatic-response-timeouts.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function installClock(startAt = 1_000) {
  const previous = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, dateNow: Date.now };
  let now = startAt;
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
  Date.now = () => now;

  return {
    get now() { return now; },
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

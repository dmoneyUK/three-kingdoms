import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import {
  PUBLIC_NEGATION_COUNTER_READ_MS,
  PUBLIC_NEGATION_FADE_MS,
  PUBLIC_NEGATION_JOURNEY_READ_MS,
  PUBLIC_NEGATION_SETTLEMENT_CONFIRM_MS,
  selectVisibleNegationReadAction,
  useNegationReadLifecycle,
  useNegationReadState,
} from "../app/presentation/lifecycle/use-negation-read.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function installBrowserFixture({ now = 1_000, reducedMotion = false } = {}) {
  const priorWindow = globalThis.window;
  const priorActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  const originalDateNow = Date.now;
  let currentTime = now;
  let nextTimerId = 1;
  const timers = new Map();
  globalThis.window = {
    setTimeout(callback, delay = 0) {
      const id = nextTimerId++;
      timers.set(id, { id, at: currentTime + Math.max(0, Number(delay) || 0), callback, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const timer = timers.get(id);
      if (timer) timer.cleared = true;
    },
    matchMedia: () => ({ matches: reducedMotion }),
  };
  Date.now = () => currentTime;

  function advanceBy(durationMs) {
    const target = currentTime + durationMs;
    let steps = 0;
    while (steps++ < 100) {
      const next = [...timers.values()]
        .filter((timer) => !timer.cleared && timer.at <= target)
        .sort((left, right) => left.at - right.at || left.id - right.id)[0];
      if (!next) break;
      currentTime = next.at;
      next.cleared = true;
      act(() => next.callback());
    }
    assert.ok(steps < 100, "fake Negation read timers did not converge");
    currentTime = target;
  }

  return {
    timers,
    get now() { return currentTime; },
    advanceBy,
    runEvenIfCleared(id) {
      const timer = timers.get(id);
      assert.ok(timer, "saved timer callback exists");
      act(() => timer.callback());
    },
    pendingTimers() { return [...timers.values()].filter((timer) => !timer.cleared); },
    restore() {
      globalThis.window = priorWindow;
      Date.now = originalDateNow;
      globalThis.IS_REACT_ACT_ENVIRONMENT = priorActEnvironment;
    },
  };
}

function action({ key = "negation-a", rootEventId = "root-a", cardKind = "Slash", eventId = "counter-a", motion = "single-target", responses = [{ eventId: "counter-a" }] } = {}) {
  return {
    key,
    rootEventId,
    cardKind,
    publicCounterRead: eventId ? { eventId, exiting: false } : undefined,
    motion: motion ? { type: motion } : undefined,
    responses,
  };
}

function mountOwner(fixture, props) {
  let observed = null;
  function Owner(currentProps) {
    const [activePublicNegationRead, setActivePublicNegationReadRef] = useNegationReadState();
    observed = activePublicNegationRead;
    useNegationReadLifecycle({
      activePublicNegationRead,
      setActivePublicNegationReadRef,
      publicCardDisplayAction: currentProps.publicCardDisplayAction,
      singleTargetNegationActionKey: currentProps.singleTargetNegationActionKey,
      duelNegationRootEventId: currentProps.duelNegationRootEventId ?? null,
      publicCardDisplayReady: currentProps.publicCardDisplayReady,
      onPublicCounterReadVisible: currentProps.onPublicCounterReadVisible,
      activeNegationReadIdentityMatches: currentProps.identityMatches(activePublicNegationRead),
      activeNegationReadSettled: currentProps.settled(activePublicNegationRead),
    });
    return null;
  }
  let renderer;
  const render = (nextProps) => act(() => {
    const owner = React.createElement(Owner, nextProps);
    const tree = React.createElement(React.StrictMode, null, owner);
    if (renderer) renderer.update(tree);
    else renderer = TestRenderer.create(tree);
  });
  render(props);
  return {
    get state() { return observed; },
    update(nextProps) { render(nextProps); },
    unmount() { act(() => renderer.unmount()); },
  };
}

function propsFor(overrides = {}) {
  return {
    publicCardDisplayAction: action(),
    singleTargetNegationActionKey: "negation-a",
    duelNegationRootEventId: null,
    publicCardDisplayReady: true,
    onPublicCounterReadVisible() {},
    identityMatches: () => true,
    settled: () => false,
    ...overrides,
  };
}

test("visible Negation selection requires the current single-target key or exact Duel root and a response event", () => {
  const singleTarget = action({ key: "current-key" });
  assert.equal(selectVisibleNegationReadAction({
    action: singleTarget,
    singleTargetActionKey: "stale-key",
    duelRootEventId: null,
  }), null);
  assert.equal(selectVisibleNegationReadAction({
    action: singleTarget,
    singleTargetActionKey: "current-key",
    duelRootEventId: null,
  }), singleTarget);

  const duel = action({ key: "duel-public-key", rootEventId: "duel-root", cardKind: "Duel" });
  assert.equal(selectVisibleNegationReadAction({
    action: duel,
    singleTargetActionKey: "current-negation-key",
    duelRootEventId: "other-root",
  }), null);
  assert.equal(selectVisibleNegationReadAction({
    action: duel,
    singleTargetActionKey: "current-negation-key",
    duelRootEventId: "duel-root",
  }), duel);
  assert.equal(selectVisibleNegationReadAction({
    action: action({ eventId: null }),
    singleTargetActionKey: "negation-a",
    duelRootEventId: null,
  }), null);
});

test("mounted owner waits for display readiness, starts once in StrictMode, and captures the exact visible token", () => {
  const fixture = installBrowserFixture();
  try {
    const started = [];
    const instance = mountOwner(fixture, propsFor({
      publicCardDisplayReady: false,
      onPublicCounterReadVisible: (token) => started.push(token),
    }));
    fixture.advanceBy(0);
    assert.equal(instance.state, null);
    assert.deepEqual(started, []);

    instance.update(propsFor({ onPublicCounterReadVisible: (token) => started.push(token) }));
    fixture.advanceBy(0);
    assert.equal(instance.state?.phase, "reading");
    assert.equal(instance.state?.key, "negation-a");
    assert.deepEqual(started, ["negation:negation-a:counter-a"]);
    instance.unmount();
    assert.equal(fixture.pendingTimers().length, 0);
  } finally {
    fixture.restore();
  }
});

test("same-key revised counter proof updates the held public action without starting a second read", () => {
  const fixture = installBrowserFixture();
  try {
    const started = [];
    const onPublicCounterReadVisible = (token) => started.push(token);
    const instance = mountOwner(fixture, propsFor({ onPublicCounterReadVisible }));
    fixture.advanceBy(0);
    const originalExpiry = instance.state.expiresAt;

    instance.update(propsFor({
      publicCardDisplayAction: action({ eventId: "counter-revised", responses: [{ eventId: "counter-revised" }, { eventId: "later" }] }),
      onPublicCounterReadVisible,
    }));
    fixture.advanceBy(0);
    assert.equal(instance.state?.action.publicCounterRead?.eventId, "counter-revised");
    assert.equal(instance.state?.expiresAt, originalExpiry);
    assert.deepEqual(started, ["negation:negation-a:counter-a"]);
    instance.unmount();
  } finally {
    fixture.restore();
  }
});

test("extended read expiry, live reopening, settled hold, and fade retain their original timing", () => {
  const fixture = installBrowserFixture();
  try {
    let settled = false;
    const instance = mountOwner(fixture, propsFor({
      publicCardDisplayAction: action({ responses: [{ eventId: "counter-a" }] }),
      settled: () => settled,
    }));
    fixture.advanceBy(0);
    const expectedDuration = Math.max(PUBLIC_NEGATION_COUNTER_READ_MS,
      2 * PUBLIC_NEGATION_JOURNEY_READ_MS + PUBLIC_NEGATION_SETTLEMENT_CONFIRM_MS + PUBLIC_NEGATION_FADE_MS);
    assert.equal(instance.state.expiresAt, fixture.now + expectedDuration);
    fixture.advanceBy(expectedDuration - 1);
    assert.equal(instance.state?.phase, "reading");
    fixture.advanceBy(1);
    assert.equal(instance.state?.phase, "live");

    settled = true;
    instance.update(propsFor({
      publicCardDisplayAction: action({ responses: [{ eventId: "counter-a" }] }),
      singleTargetNegationActionKey: null,
      settled: () => settled,
    }));
    fixture.advanceBy(0);
    assert.equal(instance.state?.phase, "settlement-pending");
    fixture.advanceBy(PUBLIC_NEGATION_COUNTER_READ_MS - 1);
    assert.equal(instance.state?.phase, "settlement-pending");

    settled = false;
    instance.update(propsFor({
      publicCardDisplayAction: action({ responses: [{ eventId: "counter-a" }] }),
      singleTargetNegationActionKey: null,
      settled: () => settled,
    }));
    fixture.advanceBy(0);
    assert.equal(instance.state?.phase, "live");

    settled = true;
    instance.update(propsFor({
      publicCardDisplayAction: action({ responses: [{ eventId: "counter-a" }] }),
      singleTargetNegationActionKey: null,
      settled: () => settled,
    }));
    fixture.advanceBy(0);
    assert.equal(instance.state?.phase, "settlement-pending");
    fixture.advanceBy(PUBLIC_NEGATION_COUNTER_READ_MS);
    assert.equal(instance.state?.phase, "exiting");
    instance.update(propsFor({
      publicCardDisplayAction: action({ responses: [{ eventId: "counter-a" }] }),
      singleTargetNegationActionKey: null,
      settled: () => settled,
    }));
    fixture.advanceBy(PUBLIC_NEGATION_FADE_MS - 1);
    assert.equal(instance.state?.phase, "exiting");
    fixture.advanceBy(1);
    assert.equal(instance.state, null);
    instance.unmount();
  } finally {
    fixture.restore();
  }
});

test("ordinary counter reads use the base duration and reduced motion clears after the final hold", () => {
  const fixture = installBrowserFixture({ reducedMotion: true });
  try {
    const instance = mountOwner(fixture, propsFor({
      publicCardDisplayAction: action({ motion: null, responses: [] }),
    }));
    fixture.advanceBy(0);
    assert.equal(instance.state?.expiresAt, fixture.now + PUBLIC_NEGATION_COUNTER_READ_MS);
    fixture.advanceBy(PUBLIC_NEGATION_COUNTER_READ_MS);
    assert.equal(instance.state?.phase, "live");
    instance.update(propsFor({
      publicCardDisplayAction: action({ motion: null, responses: [] }),
      singleTargetNegationActionKey: null,
      settled: () => true,
    }));
    fixture.advanceBy(0);
    assert.equal(instance.state?.phase, "settlement-pending");
    fixture.advanceBy(PUBLIC_NEGATION_COUNTER_READ_MS - 1);
    assert.equal(instance.state?.phase, "settlement-pending");
    fixture.advanceBy(1);
    assert.equal(instance.state, null);
    instance.unmount();
  } finally {
    fixture.restore();
  }
});

test("superseded read callbacks cannot clear the new key and unmount cancels its timers", () => {
  const fixture = installBrowserFixture();
  try {
    let currentActionKey = "negation-a";
    const matchesCurrent = (active) => !active || active.key === currentActionKey;
    const first = propsFor({ identityMatches: matchesCurrent });
    const instance = mountOwner(fixture, first);
    fixture.advanceBy(0);
    const staleExpiry = fixture.pendingTimers().find((timer) => timer.at === instance.state.expiresAt)?.id;
    assert.ok(staleExpiry);

    currentActionKey = "negation-b";
    instance.update(propsFor({
      publicCardDisplayAction: action({ key: "negation-b", rootEventId: "root-b", eventId: "counter-b" }),
      singleTargetNegationActionKey: "negation-b",
      identityMatches: matchesCurrent,
    }));
    fixture.advanceBy(0);
    assert.equal(instance.state?.key, "negation-b");
    fixture.runEvenIfCleared(staleExpiry);
    assert.equal(instance.state?.key, "negation-b");

    instance.unmount();
    assert.equal(fixture.pendingTimers().length, 0);
  } finally {
    fixture.restore();
  }
});

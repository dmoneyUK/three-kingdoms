import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { usePrivateHandArrivals } from "../app/presentation/lifecycle/use-private-hand-arrivals.ts";
import { admitPrivateHandArrivals, emptyPrivateHandArrivalState, privateTransferInClockWindow, selectPrivateHandDockCards } from "../app/presentation/lifecycle/private-hand-arrival-model.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function installFakeClock(startAt = 1_000) {
  const originalNow = Date.now;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  let now = startAt;
  let nextId = 1;
  const timers = [];
  Date.now = () => now;
  globalThis.setTimeout = (callback, delay = 0, ...args) => {
    const timer = { id: nextId++, at: now + Math.max(0, Number(delay) || 0), callback, args, cleared: false };
    timers.push(timer);
    return timer.id;
  };
  globalThis.clearTimeout = (id) => {
    const timer = timers.find((candidate) => candidate.id === id);
    if (timer) timer.cleared = true;
  };
  return {
    get now() { return now; },
    elapse(ms) { now += ms; },
    advance(ms) {
      const target = now + ms;
      let count = 0;
      while (count++ < 500) {
        const due = timers.filter((timer) => !timer.cleared && timer.at <= target)
          .sort((left, right) => left.at - right.at || left.id - right.id)[0];
        if (!due) break;
        due.cleared = true;
        now = due.at;
        act(() => due.callback(...due.args));
      }
      assert.ok(count < 500, "fake clock did not converge");
      now = target;
    },
    runRetained(timer) { act(() => timer.callback(...timer.args)); },
    timers,
    restore() {
      Date.now = originalNow;
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    },
  };
}

function renderArrivals({ roomCode = "ROOM-A", viewerId = "viewer-a", hand, pendingCardIds = [], normalDrawCardIds = [], queueBlocked = false, strictMode = false }) {
  let input = { roomCode, viewerId, hand, pendingCardIds, normalDrawCardIds, queueBlocked };
  let latest;
  const retired = [];
  function Probe() {
    latest = usePrivateHandArrivals({
      roomCode: input.roomCode,
      viewerId: input.viewerId,
      hand: input.hand,
      holdMs: 3_000,
      onRetire: (scopeRoom, scopeViewer, transferIds) => retired.push({ scopeRoom, scopeViewer, transferIds: [...transferIds] }),
    });
    const dock = selectPrivateHandDockCards({
      hand: input.hand,
      pendingCardIds: input.pendingCardIds,
      genericReceipts: latest.arrivals,
      normalDrawCardIds: input.normalDrawCardIds,
    });
    return React.createElement("main", null,
      React.createElement("div", { "data-testid": "arrival-stage" }, input.queueBlocked ? null : latest.arrivals.map((receipt) =>
        React.createElement("span", { key: receipt.transferId, "data-stage-transfer-id": receipt.transferId, "data-stage-card-id": receipt.cardId }))),
      React.createElement("div", { "data-testid": "hand-rail" }, dock.map((card) => React.createElement("span", { key: card.id, "data-hand-card-id": card.id }))));
  }
  let root;
  const child = React.createElement(Probe);
  act(() => { root = TestRenderer.create(strictMode ? React.createElement(React.StrictMode, null, child) : child, strictMode ? { unstable_strictMode: true } : undefined); });
  return {
    get current() { return latest; },
    get retired() { return retired; },
    get stageTransferIds() { return root.root.findAll((node) => node.props["data-stage-transfer-id"]).map((node) => node.props["data-stage-transfer-id"]); },
    get dockCardIds() { return root.root.findAll((node) => node.props["data-hand-card-id"]).map((node) => node.props["data-hand-card-id"]); },
    update(overrides) {
      act(() => {
        input = { ...input, ...overrides };
        root.update(strictMode ? React.createElement(React.StrictMode, null, React.createElement(Probe)) : React.createElement(Probe));
      });
    },
    close() { act(() => root.unmount()); },
  };
}

function transfer(transferId, cardId, revealUntil = 30_000) {
  return { transferId, cardId, revealUntil };
}

function card(id) { return { id, kind: "Attack", suit: "heart", rank: 7 }; }

test("protected arrival proof uses both server bounds and retains its first local cap", () => {
  const proof = { transferId: "transfer", cardId: "card", committedAt: 1000, revealUntil: 4000 };
  assert.equal(privateTransferInClockWindow(proof, { lower: 1000, upper: 1100 }), true);
  assert.equal(privateTransferInClockWindow(proof, { lower: 999, upper: 1100 }), false);
  assert.equal(privateTransferInClockWindow(proof, { lower: 3900, upper: 4000 }), false);
  assert.equal(privateTransferInClockWindow({ ...proof, revealUntil: 4001 }, { lower: 1000, upper: 1100 }), false);
  const options = { scopeKey: "scope", transfers: [proof], cards: [card("card")], serverNow: 1100, wallNow: 50,
    clockBounds: { lower: 1000, upper: 1100 } };
  const first = admitPrivateHandArrivals(emptyPrivateHandArrivalState("scope"), options);
  assert.equal(first.receipts[0].proofExpiresAtWallMs, 2950);
  const repeated = admitPrivateHandArrivals(first, { ...options, wallNow: 1000, serverNow: 1200,
    clockBounds: { lower: 1100, upper: 1200 } });
  assert.equal(repeated, first, "repeated proof cannot extend the receipt");
  assert.equal(admitPrivateHandArrivals(emptyPrivateHandArrivalState("scope"), { ...options, clockBounds: null }).receipts.length, 0);
});

test("mounted generic arrival survives identical 1s/2s polling and releases the exact hand card after its first-visible hold", () => {
  const clock = installFakeClock();
  const hand = [card("arrival"), card("ordinary")];
  const controller = renderArrivals({ hand });
  const arrival = transfer("transfer-arrival", "arrival", 40_000);
  try {
    act(() => controller.current.admit([arrival], [hand[0]], 1_000));
    assert.deepEqual(controller.stageTransferIds, ["transfer-arrival"]);
    assert.deepEqual(controller.dockCardIds, ["ordinary"]);
    act(() => controller.current.markVisible("transfer-arrival", "arrival"));

    clock.advance(1_000);
    controller.update({ hand: [...hand] });
    act(() => controller.current.admit([arrival], [hand[0]], 41_000));
    assert.deepEqual(controller.stageTransferIds, ["transfer-arrival"], "the same proof cannot extend its absolute visible deadline");
    assert.deepEqual(controller.dockCardIds, ["ordinary"]);
    clock.advance(1_000);
    controller.update({ hand: [...hand] });
    act(() => controller.current.admit([arrival], [hand[0]], 42_000));
    clock.advance(1_000);

    assert.deepEqual(controller.stageTransferIds, []);
    assert.deepEqual(controller.dockCardIds, ["arrival", "ordinary"], "the exact authoritative Hand set returns without a request or user action");
    assert.deepEqual(controller.retired, [{ scopeRoom: "ROOM-A", scopeViewer: "viewer-a", transferIds: ["transfer-arrival"] }]);
  } finally {
    controller.close();
    clock.restore();
  }
});

test("mounted DrawTwo, Cao Cao gain and Sima Yi retaliation receipts expire independently across close batches", () => {
  const clock = installFakeClock();
  const hand = [card("d2-a"), card("d2-b"), card("caocao"), card("sima"), card("old-ordinary")];
  const controller = renderArrivals({ hand, strictMode: true });
  try {
    act(() => controller.current.admit([
      transfer("drawtwo-transfer-a", "d2-a"), transfer("drawtwo-transfer-b", "d2-b"),
    ], hand.slice(0, 2), 10_000));
    act(() => {
      controller.current.markVisible("drawtwo-transfer-a", "d2-a");
      controller.current.markVisible("drawtwo-transfer-b", "d2-b");
    });
    assert.deepEqual(controller.stageTransferIds.sort(), ["drawtwo-transfer-a", "drawtwo-transfer-b"]);

    clock.advance(900);
    act(() => controller.current.admit([transfer("caocao-damage-card", "caocao")], [hand[2]], 10_900));
    act(() => controller.current.markVisible("caocao-damage-card", "caocao"));
    clock.advance(900);
    act(() => controller.current.admit([transfer("sima-yi-retaliation", "sima")], [hand[3]], 11_800));
    act(() => controller.current.markVisible("sima-yi-retaliation", "sima"));
    assert.deepEqual(controller.dockCardIds, ["old-ordinary"]);

    clock.advance(1_200);
    assert.deepEqual(controller.stageTransferIds.sort(), ["caocao-damage-card", "sima-yi-retaliation"]);
    assert.deepEqual(controller.dockCardIds.sort(), ["d2-a", "d2-b", "old-ordinary"], "DrawTwo cards return as an exact set while later receipts retain their own holds");
    clock.advance(900);
    assert.deepEqual(controller.stageTransferIds, ["sima-yi-retaliation"]);
    assert.deepEqual(controller.dockCardIds.sort(), ["caocao", "d2-a", "d2-b", "old-ordinary"]);
    clock.advance(900);
    assert.deepEqual(controller.stageTransferIds, []);
    assert.deepEqual(controller.dockCardIds.sort(), ["caocao", "d2-a", "d2-b", "old-ordinary", "sima"]);
  } finally {
    controller.close();
    clock.restore();
  }
});

test("blocked public queue and expired normal Draw overlap cannot strand or duplicate authoritative Hand cards", () => {
  const clock = installFakeClock();
  const hand = [card("unseen-gain"), card("normal-draw"), card("already-pending"), card("ordinary")];
  const controller = renderArrivals({ hand, queueBlocked: true, pendingCardIds: ["already-pending"], normalDrawCardIds: ["normal-draw"] });
  try {
    act(() => controller.current.admit([transfer("blocked-gain", "unseen-gain", 3_000)], [hand[0]], 1_000));
    assert.deepEqual(controller.stageTransferIds, [], "a queued public owner prevents generic-stage visibility acknowledgement");
    assert.deepEqual(controller.dockCardIds, ["ordinary"], "only bounded pending, generic and normal Draw IDs are excluded");
    clock.advance(2_000);
    assert.deepEqual(controller.dockCardIds, ["unseen-gain", "ordinary"], "an unshown proof releases at its original translated expiry");
    controller.update({ queueBlocked: false, pendingCardIds: [], normalDrawCardIds: [] });
    assert.deepEqual(controller.stageTransferIds, []);
    assert.deepEqual(controller.dockCardIds.sort(), ["already-pending", "normal-draw", "ordinary", "unseen-gain"]);
  } finally {
    controller.close();
    clock.restore();
  }
});

test("proof rejection retires a pending transfer and rerenders its current Hand card immediately", () => {
  const clock = installFakeClock();
  const hand = [card("rejected-arrival"), card("ordinary")];
  const controller = renderArrivals({ hand, pendingCardIds: ["rejected-arrival"] });
  try {
    assert.deepEqual(controller.dockCardIds, ["ordinary"], "a validated finite pending proof temporarily owns exclusion");
    act(() => controller.current.retireTransfers(["rejected-transfer"]));
    controller.update({ pendingCardIds: [] }); // The injected seen-transfer reader now reflects the hook's retirement callback.
    assert.deepEqual(controller.dockCardIds, ["rejected-arrival", "ordinary"], "rejected proof releases the same Hand snapshot without waiting for a GET");
    assert.deepEqual(controller.retired[0].transferIds, ["rejected-transfer"]);
  } finally {
    controller.close();
    clock.restore();
  }
});

test("hidden-tab wake reconciles elapsed proof expiry without persistent browser storage", () => {
  const clock = installFakeClock();
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const listeners = new Map();
  const fakeTarget = {
    addEventListener(name, listener) { listeners.set(name, listener); },
    removeEventListener(name, listener) { if (listeners.get(name) === listener) listeners.delete(name); },
  };
  globalThis.document = { ...fakeTarget, visibilityState: "hidden" };
  globalThis.window = { ...fakeTarget };
  const hand = [card("hidden-arrival")];
  const controller = renderArrivals({ hand });
  try {
    act(() => controller.current.admit([transfer("hidden-transfer", "hidden-arrival", 2_500)], hand, 1_000));
    clock.elapse(2_000); // A hidden browser can defer its due timeout.
    globalThis.document.visibilityState = "visible";
    act(() => listeners.get("visibilitychange")?.());
    assert.deepEqual(controller.stageTransferIds, []);
    assert.deepEqual(controller.dockCardIds, ["hidden-arrival"]);
    const hookSource = readFileSync(new URL("../app/presentation/lifecycle/use-private-hand-arrivals.ts", import.meta.url), "utf8");
    assert.doesNotMatch(hookSource, /sessionStorage|localStorage/, "the hook requires no persistent browser storage");
    assert.deepEqual(controller.retired[0].transferIds, ["hidden-transfer"]);
  } finally {
    controller.close();
    clock.restore();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test("scope A-to-B-to-A, same-card reacquisition and stale unmount callbacks cannot revive old receipts", () => {
  const clock = installFakeClock();
  const firstHand = [card("same-physical-card")];
  const controller = renderArrivals({ hand: firstHand });
  try {
    act(() => controller.current.admit([transfer("old-transfer", "same-physical-card")], firstHand, 10_000));
    const staleMark = controller.current.markVisible;
    controller.update({ viewerId: "viewer-b", hand: [] });
    assert.deepEqual(controller.stageTransferIds, []);
    controller.update({ viewerId: "viewer-a", hand: firstHand });
    act(() => staleMark("old-transfer", "same-physical-card"));
    assert.deepEqual(controller.stageTransferIds, [], "returning to the same scope key does not revive an old callback");

    act(() => controller.current.admit([transfer("reacquired-transfer", "same-physical-card")], firstHand, 10_000));
    act(() => controller.current.markVisible("reacquired-transfer", "same-physical-card"));
    act(() => staleMark("old-transfer", "same-physical-card"));
    assert.deepEqual(controller.stageTransferIds, ["reacquired-transfer"], "a new transfer owns the same physical card identity");
    const liveTimer = clock.timers.filter((timer) => !timer.cleared).at(-1);
    controller.close();
    if (liveTimer) clock.runRetained(liveTimer);
    assert.ok(controller.retired.some((entry) => entry.transferIds.includes("reacquired-transfer")), "unmount retires the scoped receipt once");
    assert.deepEqual(controller.retired.flatMap((entry) => entry.transferIds).filter((id) => id === "old-transfer"), ["old-transfer"]);
  } finally {
    clock.restore();
  }
});

test("a spent card is removed from the private stage before its hold ends", () => {
  const clock = installFakeClock();
  const hand = [card("spent-card"), card("kept-card")];
  const controller = renderArrivals({ hand });
  try {
    act(() => controller.current.admit([transfer("spent-transfer", "spent-card")], [hand[0]], 10_000));
    act(() => controller.current.markVisible("spent-transfer", "spent-card"));
    controller.update({ hand: [hand[1]] });
    assert.deepEqual(controller.stageTransferIds, [], "the current authoritative Hand immediately removes a spent face");
    assert.deepEqual(controller.dockCardIds, ["kept-card"]);
    clock.advance(3_000);
    assert.deepEqual(controller.dockCardIds, ["kept-card"]);
  } finally {
    controller.close();
    clock.restore();
  }
});

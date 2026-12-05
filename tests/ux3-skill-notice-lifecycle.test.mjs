import assert from "node:assert/strict";
import test from "node:test";
import React, { useState } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { admitDiaoChanEffectNotice, useEffectNoticeQueue } from "../app/presentation/lifecycle/use-effect-notice-queue.ts";
import { useSkillEffectSettlementRead } from "../app/presentation/lifecycle/use-skill-effect-settlement.ts";
import { mergeEffectNoticeQueue } from "../app/effect-notice-queue.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function installFakeClock({ reducedMotion = false } = {}) {
  const previousWindow = globalThis.window;
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  globalThis.window = {
    matchMedia: () => ({ matches: reducedMotion }),
    setTimeout(callback, delay = 0, ...args) {
      const id = nextId++;
      timers.set(id, { id, at: now + Math.max(0, Number(delay) || 0), callback, args, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const timer = timers.get(id);
      if (timer) timer.cleared = true;
    },
  };
  return {
    timers,
    pending() { return [...timers.values()].filter((timer) => !timer.cleared); },
    advance(ms) {
      const target = now + ms;
      let steps = 0;
      while (steps++ < 100) {
        const next = [...timers.values()].filter((timer) => !timer.cleared && timer.at <= target)
          .sort((left, right) => left.at - right.at || left.id - right.id)[0];
        if (!next) break;
        now = next.at;
        next.cleared = true;
        act(() => next.callback(...next.args));
      }
      assert.ok(steps < 100, "fake notice clock did not converge");
      now = target;
    },
    runEvenIfCleared(id) {
      const timer = timers.get(id);
      assert.ok(timer, `timer ${id} exists`);
      act(() => timer.callback(...timer.args));
    },
    restore() { globalThis.window = previousWindow; },
  };
}

const players = [
  { id: "diao", name: "Diao Chan", hero: "diao-chan" },
  { id: "first", name: "First Player", hero: "liu-bei" },
  { id: "second", name: "Second Player", hero: "lü-bu" },
];

function beautyActivation(eventId = "beauty-activate") {
  const proof = {
    semantics: "PROVEN", effectId: "diao_chan_beauty_outshining_moon", notice: "ACTIVATION",
    eventId, rootEventId: eventId, sourceId: "diao",
  };
  return {
    proof,
    event: { id: eventId, type: "message", message: "Diao Chan activated Beauty", publicDiaoChanNotice: {
      semantics: proof.semantics, effectId: proof.effectId, notice: proof.notice, sourceId: proof.sourceId,
    } },
  };
}

function beautyDraw(eventId = "beauty-draw", rootEventId = "beauty-activate") {
  const proof = {
    semantics: "PROVEN", effectId: "diao_chan_beauty_outshining_moon", notice: "DRAWN",
    eventId, rootEventId, sourceId: "diao", drawCount: 1,
  };
  return {
    proof,
    event: { id: eventId, type: "message", message: "Diao Chan drew one card", publicDiaoChanNotice: {
      semantics: proof.semantics, effectId: proof.effectId, notice: proof.notice,
      rootEventId: proof.rootEventId, sourceId: proof.sourceId, drawCount: proof.drawCount,
    } },
  };
}

function admit(event, { timeline = [event], proofs = [], seenEventIds = new Set(), players: playerList = players } = {}) {
  return admitDiaoChanEffectNotice({
    event, timeline, proofs, seenEventIds, players: playerList, publicCardEffects: [],
    roomCode: "ROOM-A", viewerId: "viewer-a", lustFramePresentationBlocked: false,
  });
}

test("Diao Chan admission requires one exact public proof and one timeline identity", () => {
  const { event, proof } = beautyActivation();
  assert.deepEqual(admit(event), { seenEventId: null, notice: null }, "missing proof is not admitted");
  assert.deepEqual(admit(event, { proofs: [proof, proof] }), { seenEventId: null, notice: null }, "duplicate proof is ambiguous");
  assert.deepEqual(admit(event, { timeline: [event, { ...event }], proofs: [proof] }),
    { seenEventId: null, notice: null }, "duplicate timeline identity is rejected");
  assert.deepEqual(admit({ ...event, publicDiaoChanNotice: { ...event.publicDiaoChanNotice, sourceId: "other" } }, { proofs: [proof] }),
    { seenEventId: null, notice: null }, "a proof for another source does not admit the event");
  assert.deepEqual(admit(event, { proofs: [proof], seenEventIds: new Set([event.id]) }),
    { seenEventId: null, notice: null }, "seen events cannot be re-admitted");
});

test("Beauty activation yields to its exact linked draw proof and DRAWN upgrades the same queue identity", () => {
  const activation = beautyActivation();
  const draw = beautyDraw();
  const proofs = [activation.proof, draw.proof];
  const first = admit(activation.event, { timeline: [activation.event, draw.event], proofs });
  assert.equal(first.seenEventId, activation.event.id);
  assert.equal(first.notice, null, "a linked draw suppresses the standalone activation copy");

  const drawn = admit(draw.event, { timeline: [activation.event, draw.event], proofs, seenEventIds: new Set([activation.event.id]) });
  assert.equal(drawn.seenEventId, draw.event.id);
  assert.deepEqual(drawn.notice, {
    roomCode: "ROOM-A", viewerId: "viewer-a", eventId: activation.event.id,
    heading: "BEAUTY", message: "Diao Chan used Beauty and drew 1 card.", segments: [
      { kind: "player", playerId: "diao", text: "Diao Chan" },
      { kind: "text", text: " used Beauty and drew 1 card." },
    ],
    exiting: false, beautyRootEventId: activation.event.id, beautySourceId: "diao",
    beautyProofEventId: draw.event.id, beautyPhase: "DRAWN",
  });
  assert.deepEqual(admit(draw.event, { timeline: [activation.event, draw.event], proofs, seenEventIds: new Set([draw.event.id]) }),
    { seenEventId: null, notice: null }, "a consumed proof cannot enqueue a second notice");
});

test("Lust result copy retains exact public participant names and outcome", () => {
  const event = {
    id: "lust-result", type: "message", message: "Lust ended",
    publicDiaoChanNotice: {
      semantics: "PROVEN", effectId: "diao_chan_lust", notice: "DUEL_RESULT", rootEventId: "lust-root",
      sourceId: "diao", firstParticipantId: "first", secondParticipantId: "second", firstActorId: "first",
      failedPlayerId: "second", damageSourceId: "first", damageAmount: 1, outcome: "DAMAGE_APPLIED",
    },
  };
  const proof = { eventId: event.id, ...event.publicDiaoChanNotice };
  const result = admit(event, { proofs: [proof] });
  assert.equal(result.seenEventId, event.id);
  assert.deepEqual(result.notice, {
    roomCode: "ROOM-A", viewerId: "viewer-a", eventId: event.id,
    heading: "LUST · RESULT", message: "Second Player failed to play Attack; 1 Duel damage from First Player applies.", exiting: false,
  });
});

function notice(eventId, overrides = {}) {
  return {
    roomCode: "ROOM-A", viewerId: "viewer-a", eventId, heading: eventId, message: `message-${eventId}`,
    exiting: false, ...overrides,
  };
}

function mountNoticeQueue({ initial = [], strictMode = false, roomCode = "ROOM-A", viewerId = "viewer-a" } = {}) {
  const clock = installFakeClock();
  let input = { roomCode, viewerId };
  let queue = null;
  let setQueue = null;
  function Probe() {
    const [entries, setter] = useState(initial);
    setQueue = setter;
    queue = entries;
    useEffectNoticeQueue({
      effectNotice: entries[0] ?? null, roomCode: input.roomCode, viewerId: input.viewerId,
      effectNoticeDurationMs: 2400, effectNoticeExitMs: 160, setEffectNotices: setter,
    });
    return React.createElement("output", { "data-event-id": entries[0]?.eventId ?? "", "data-exiting": entries[0]?.exiting ? "true" : "false" });
  }
  const child = React.createElement(Probe);
  const tree = () => strictMode ? React.createElement(React.StrictMode, null, child) : child;
  let renderer;
  act(() => { renderer = TestRenderer.create(tree(), strictMode ? { unstable_strictMode: true } : undefined); });
  return {
    clock,
    get queue() { return queue; },
    setQueue(next) { act(() => setQueue(next)); },
    updateScope(next) { input = { ...input, ...next }; act(() => renderer.update(tree())); },
    close() { act(() => renderer.unmount()); },
  };
}

test("notice timers preserve FIFO, 2240ms exit, 2400ms removal and stale identity guards", () => {
  const first = notice("first");
  const second = notice("second");
  const mounted = mountNoticeQueue({ initial: [first, second] });
  try {
    assert.deepEqual(mounted.clock.pending().map((timer) => timer.at), [2240, 2400]);
    mounted.clock.advance(2239);
    assert.equal(mounted.queue[0].exiting, false);
    mounted.clock.advance(1);
    assert.equal(mounted.queue[0].exiting, true);
    mounted.clock.advance(160);
    assert.deepEqual(mounted.queue.map((entry) => entry.eventId), ["second"]);
    assert.deepEqual(mounted.clock.pending().map((timer) => timer.at), [4640, 4800]);
    const oldExit = mounted.clock.pending()[0].id;
    mounted.setQueue([notice("new-room", { roomCode: "ROOM-B" })]);
    assert.equal(mounted.clock.pending().length, 0, "wrong-scope entries receive no read timers");
    mounted.clock.runEvenIfCleared(oldExit);
    assert.equal(mounted.queue[0].exiting, false, "a stale callback cannot mark a different queue identity exiting");
    mounted.updateScope({ roomCode: "ROOM-A", viewerId: "viewer-b" });
    mounted.setQueue([notice("wrong-viewer")]);
    assert.equal(mounted.clock.pending().length, 0, "another viewer cannot run this notice's lifecycle");
  } finally {
    mounted.close();
    mounted.clock.restore();
  }
});

test("DRAWN updates the Beauty proof identity, restarts timers and rejects callbacks for the old proof", () => {
  const activation = notice("beauty-root", {
    beautyRootEventId: "beauty-root", beautySourceId: "diao", beautyProofEventId: "activation-event", beautyPhase: "ACTIVATION",
  });
  const drawn = notice("beauty-root", {
    heading: "BEAUTY", message: "drawn", beautyRootEventId: "beauty-root", beautySourceId: "diao",
    beautyProofEventId: "draw-event", beautyPhase: "DRAWN",
  });
  const mounted = mountNoticeQueue({ initial: [activation] });
  try {
    const staleExitId = mounted.clock.pending()[0].id;
    mounted.setQueue(mergeEffectNoticeQueue(mounted.queue, [drawn]));
    assert.equal(mounted.queue.length, 1);
    assert.equal(mounted.queue[0].beautyProofEventId, "draw-event");
    assert.deepEqual(mounted.clock.pending().map((timer) => timer.at), [2240, 2400]);
    mounted.clock.runEvenIfCleared(staleExitId);
    assert.equal(mounted.queue[0].exiting, false, "the activation timeout cannot exit its later DRAWN proof");
    mounted.clock.advance(2240);
    assert.equal(mounted.queue[0].exiting, true);
  } finally {
    mounted.close();
    mounted.clock.restore();
  }
});

test("notice effects clean up on unmount and in StrictMode leave one timer pair", () => {
  const mounted = mountNoticeQueue({ initial: [notice("strict")], strictMode: true });
  assert.equal(mounted.clock.pending().length, 2);
  mounted.close();
  assert.equal(mounted.clock.pending().length, 0);
  mounted.clock.restore();
});

function mountSkillSettlement({ reducedMotion = false, strictMode = false } = {}) {
  const clock = installFakeClock({ reducedMotion });
  let setSettlement = null;
  let settlement = null;
  function Probe() {
    const [current, setter] = useState(null);
    setSettlement = setter;
    settlement = current;
    useSkillEffectSettlementRead({
      settlement: current, setSettlement: setter, interactionSettlementMs: 600,
      interactionSettlementReducedMs: 120, interactionSettlementFadeMs: 150,
    });
    return React.createElement("output", { "data-event-id": current?.eventId ?? "", "data-exiting": current?.exiting ? "true" : "false" });
  }
  const child = React.createElement(Probe);
  const tree = () => strictMode ? React.createElement(React.StrictMode, null, child) : child;
  let renderer;
  act(() => { renderer = TestRenderer.create(tree(), strictMode ? { unstable_strictMode: true } : undefined); });
  return {
    clock,
    get settlement() { return settlement; },
    set(value) { act(() => setSettlement(value)); },
    close() { act(() => renderer.unmount()); },
  };
}

test("skill settlement keeps the 600/120/150ms read contract and exiting state", () => {
  for (const [reducedMotion, readDelay] of [[false, 450], [true, 120]]) {
    const mounted = mountSkillSettlement({ reducedMotion, strictMode: true });
    try {
      mounted.set({ eventId: reducedMotion ? "reduced" : "normal", exiting: false });
      assert.deepEqual(mounted.clock.pending().map((timer) => timer.at), [readDelay]);
      mounted.clock.advance(readDelay - 1);
      assert.equal(mounted.settlement.exiting, false);
      mounted.clock.advance(1);
      assert.deepEqual(mounted.settlement, { eventId: reducedMotion ? "reduced" : "normal", exiting: true },
        "read completion preserves the original exiting state instead of clearing it");
      assert.equal(mounted.clock.pending().length, 0);
    } finally {
      mounted.close();
      mounted.clock.restore();
    }
  }
});

test("skill settlement timer is cancelled on unmount", () => {
  const mounted = mountSkillSettlement();
  mounted.set({ eventId: "unmount", exiting: false });
  assert.equal(mounted.clock.pending().length, 1);
  mounted.close();
  assert.equal(mounted.clock.pending().length, 0);
  mounted.clock.restore();
});

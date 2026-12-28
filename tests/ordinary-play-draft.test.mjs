import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { RoomCommandGateway } from "../app/room-session/room-command-gateway.ts";
import {
  createOrdinaryPlayDraftState,
  deriveOrdinaryTargetEligibilityActionAvailable,
  inspectionCardAfterHandChange,
  noticeAfterTargetModeChange,
  ordinaryDiscardDraftContext,
  ordinaryDiscardSelectionComplete,
  ordinaryPlayDraftScopeKey,
  ordinaryPlayDraftValuesForScope,
  ordinaryPlayTargetModeKey,
  ordinaryPlayTargetsAreValid,
  reconcileOrdinaryTargetIdentity,
  reconcileOrdinaryDiscardSelection,
  reduceOrdinaryPlayDraft,
  sameOrdinaryPlayDraftScope,
  toggleOrdinaryPlayTarget,
  toggleOrderedSelection,
  toggleSingleSelection,
} from "../app/interaction/ordinary-play-draft.ts";
import { useOrdinaryPlayDraft } from "../app/interaction/use-ordinary-play-draft.ts";
import { useResponseDraft } from "../app/interaction/use-response-draft.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const gameRoomSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
const hookSource = readFileSync(new URL("../app/interaction/use-ordinary-play-draft.ts", import.meta.url), "utf8");
const responseDraftSource = readFileSync(new URL("../app/interaction/use-response-draft.ts", import.meta.url), "utf8");

test("ordinary discard drafts retain only current cards in the same authorized decision", () => {
  const room = {
    code: "ABCDE", status: "playing", phase: "discard", meId: "p1", isMyTurn: true, isMyAction: true,
    turnSeat: 0, publicPresentationTurn: { epoch: 7 }, actionRevision: "r1",
    currentAction: { kind: "turn", actorId: "p1", legalActions: ["discard_cards"] },
    players: [{ id: "p1", seat: 0, hp: 2 }], myHand: ["a", "b", "c", "d"].map((id) => ({ id })),
  };
  const context = ordinaryDiscardDraftContext(room, 3, "instance-1");
  assert.equal(context.required, 2);
  assert.equal(ordinaryDiscardSelectionComplete(["a", "b"], context), true);
  assert.equal(ordinaryDiscardSelectionComplete(["a", "a"], context), false);
  assert.equal(ordinaryDiscardSelectionComplete(["a", "missing"], context), false);

  const changedHand = ordinaryDiscardDraftContext({ ...room, myHand: ["a", "c", "d", "e"].map((id) => ({ id })) }, 3, "instance-1");
  assert.equal(changedHand.scopeKey, context.scopeKey);
  assert.deepEqual(reconcileOrdinaryDiscardSelection(["a", "b"], changedHand), ["a"]);
  assert.equal(ordinaryDiscardSelectionComplete(["a", "b"], changedHand), false);
  assert.equal(ordinaryDiscardDraftContext({ ...room }, 3, "instance-1").scopeKey, context.scopeKey);
  for (const next of [
    ordinaryDiscardDraftContext({ ...room, actionRevision: "r2" }, 3, "instance-1"),
    ordinaryDiscardDraftContext({ ...room, publicPresentationTurn: { epoch: 8 } }, 3, "instance-1"),
    ordinaryDiscardDraftContext(room, 4, "instance-1"),
    ordinaryDiscardDraftContext(room, 3, "instance-2"),
  ]) assert.notEqual(next.scopeKey, context.scopeKey);
  assert.equal(ordinaryDiscardDraftContext({ ...room, isMyAction: false }, 3, "instance-1"), null);
  assert.equal(ordinaryDiscardDraftContext({ ...room, currentAction: { ...room.currentAction, actorId: "p2" } }, 3, "instance-1"), null);
  assert.equal(ordinaryDiscardDraftContext({ ...room, currentAction: { ...room.currentAction, legalActions: [] } }, 3, "instance-1"), null);
});

function scope(overrides = {}) {
  return {
    roomCode: "ABCDE",
    viewerId: "p1",
    actionRevision: "revision-1",
    turnSeat: 0,
    phase: "play",
    actorId: "p1",
    actionKind: "turn",
    ...overrides,
  };
}

function setDraft(state, field, value, scopeKey = state.scopeKey) {
  return reduceOrdinaryPlayDraft(state, { type: "set", scopeKey, generation: state.generation, field, value });
}

function targetLifecycle(currentScope, overrides = {}) {
  return {
    roomCode: currentScope.roomCode,
    viewerId: currentScope.viewerId,
    actionRevision: currentScope.actionRevision,
    targetEligibilityModeKey: "card:attack:Attack::",
    normalSelectionActive: true,
    eligibleTargetIds: new Set(["p2"]),
    borrowedSwordSelectionActive: false,
    borrowedSwordEligibleTargetIds: [],
    canUseWushengInPlay: true,
    canUseWushengInResponse: true,
    canUseLongdanInPlay: true,
    canUseLongdanInResponse: true,
    clearResponseProvider: () => {},
    ...overrides,
  };
}

function renderDraft(initialScope = scope(), initialLifecycle = null, strictMode = false) {
  let latest;
  let active = { scope: initialScope, handCardIds: ["card-a"], lifecycle: initialLifecycle, currentActionOwnedByViewer: true };
  const closePrivateHandDetails = () => {};
  function Probe() {
    let lifecycleInput = active.lifecycle;
    latest = useOrdinaryPlayDraft({
      scope: active.scope,
      handCardIds: active.handCardIds,
      currentActionOwnedByViewer: active.currentActionOwnedByViewer,
      privateHandDetailsOpen: false,
      closePrivateHandDetails,
      getTargetLifecycleInput: () => lifecycleInput,
    });
    return null;
  }
  let root;
  const probe = React.createElement(Probe);
  const tree = strictMode ? React.createElement(React.StrictMode, null, probe) : probe;
  act(() => { root = TestRenderer.create(tree, strictMode ? { unstable_strictMode: true } : undefined); });
  const update = (overrides) => act(() => {
    active = { ...active, ...overrides };
    root.update(React.createElement(Probe));
  });
  const commitBeforePassiveEffects = (overrides, callback) => act(() => {
    active = { ...active, ...overrides };
    root.unstable_flushSync(() => root.update(React.createElement(Probe)));
    callback();
  });
  const settleEffects = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 2)); });
  return {
    get current() { return latest; },
    update,
    commitBeforePassiveEffects,
    settleEffects,
    close: () => act(() => root.unmount()),
  };
}

function withControlledTimers(run) {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const timers = [];
  let nextId = 1;
  globalThis.setTimeout = (callback, delay = 0, ...args) => {
    const timer = { id: nextId++, callback, delay, args, clearCount: 0, runCount: 0 };
    timers.push(timer);
    return timer.id;
  };
  globalThis.clearTimeout = (id) => {
    const timer = timers.find((candidate) => candidate.id === id);
    if (timer) timer.clearCount++;
  };
  try {
    return run(timers);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
}

function runRetainedTimer(timer) {
  timer.runCount++;
  timer.callback(...timer.args);
}

test("draft scope includes room, viewer, revision, turn, phase, actor and action kind", () => {
  const original = scope();
  const key = ordinaryPlayDraftScopeKey(original);
  assert.equal(sameOrdinaryPlayDraftScope(original, { ...original }), true, "same-decision refresh preserves the draft scope");
  for (const changed of [
    { roomCode: "FGHIJ" },
    { viewerId: "p2" },
    { actionRevision: "revision-2" },
    { turnSeat: 1 },
    { phase: "response" },
    { actorId: "p2" },
    { actionKind: "response" },
  ]) assert.notEqual(ordinaryPlayDraftScopeKey(scope(changed)), key, `${Object.keys(changed)[0]} changes the scope`);

  let state = createOrdinaryPlayDraftState(original);
  state = setDraft(state, "selected", "physical-attack");
  state = reduceOrdinaryPlayDraft(state, {
    type: "reset-scope",
    scopeKey: key,
    scope: original,
    generation: 1,
    value: { ...state.value, selected: "" },
  });
  assert.equal(state.value.selected, "", "a scoped reset clears an uncommitted card selection");
});

test("one reducer owns play, response, inspection and rescue readers without conflating them", () => {
  const originalScope = scope();
  let state = createOrdinaryPlayDraftState(originalScope);
  state = setDraft(state, "selected", "response-card");
  state = setDraft(state, "serpentSelected", (ids) => [...ids, "cost-a", "cost-b"]);
  state = setDraft(state, "wushengMode", "play");
  state = setDraft(state, "longdanMode", "response");
  state = setDraft(state, "inspectOnlyHandCardId", "inspected-card");
  assert.equal(state.value.selected, "response-card");
  assert.deepEqual(state.value.serpentSelected, ["cost-a", "cost-b"]);
  assert.equal(state.value.wushengMode, "play");
  assert.equal(state.value.longdanMode, "response");
  assert.equal(state.value.inspectOnlyHandCardId, "inspected-card");
  assert.equal(inspectionCardAfterHandChange("inspected-card", ["other-card"]), "", "removed physical cards lose read-only inspection focus");
  assert.equal(inspectionCardAfterHandChange("present-card", ["present-card"]), "present-card");

  const nextKey = ordinaryPlayDraftScopeKey(scope({ actionRevision: "revision-2", phase: "response", actionKind: "response" }));
  const staleState = setDraft(state, "selected", "must-be-rejected", nextKey);
  assert.equal(staleState, state, "a stale setter cannot initialise a new scope");
  const nextScope = scope({ actionRevision: "revision-2", phase: "response", actionKind: "response" });
  state = reduceOrdinaryPlayDraft(state, { type: "reset-scope", scopeKey: nextKey, scope: nextScope, generation: 1, value: {
    ...state.value,
    selected: "",
    serpentSelected: [],
    wushengMode: null,
    longdanMode: null,
    targetIds: [],
    borrowedSwordTargetId: "",
    serpentMode: false,
  } });
  state = setDraft(state, "selected", "new-window-card");
  assert.deepEqual(state.value.serpentSelected, [], "a new decision starts without prior costs");
  assert.equal(state.value.wushengMode, null);
  assert.equal(state.value.longdanMode, null);
  assert.equal(state.value.selected, "new-window-card");
});

test("mounted draft preserves same-decision refresh and clears every shared field after a new viewer decision", async () => {
  const controller = renderDraft();
  await controller.settleEffects();
  act(() => {
    controller.current.setSelected("card-a");
    controller.current.setInspectOnlyHandCardId("card-a");
    controller.current.setWushengMode("play");
    controller.current.setLongdanMode("response");
    controller.current.setTargetIds(["p2"]);
    controller.current.setBorrowedSwordTargetId("p2");
    controller.current.setSerpentMode(true);
    controller.current.setSerpentSelected(["cost-b", "cost-a"]);
    controller.current.setLocalPlayTargetNotice({
      roomCode: "ABCDE", viewerId: "p1", actionRevision: "revision-1", modeKey: "card:attack", targetId: "p2", message: "Private local notice",
    });
  });

  controller.update({ scope: scope() });
  assert.equal(controller.current.isCurrentScope(), true, "a same-decision refresh preserves current draft ownership");
  assert.deepEqual(controller.current.serpentSelected, ["cost-b", "cost-a"]);

  controller.update({ scope: scope({ viewerId: "p2", actionRevision: "revision-2", phase: "response", actorId: "p2", actionKind: "response" }) });
  assert.equal(controller.current.isCurrentScope(), true, "the new committed scope is active after synchronous reset");
  assert.equal(controller.current.selected, "", "gameplay selection is empty in the first committed render for the new viewer");
  assert.equal(controller.current.inspectOnlyHandCardId, "", "private inspection is hidden in the first committed render for the new viewer");
  assert.equal(controller.current.serpentSelected.length, 0, "ordered private costs are empty before any timer settles");
  assert.equal(controller.current.localPlayTargetNotice, null, "the previous viewer's notice is hidden before any timer settles");
  await controller.settleEffects();
  assert.equal(controller.current.isCurrentScope(), true);
  assert.equal(controller.current.selected, "");
  assert.equal(controller.current.inspectOnlyHandCardId, "");
  assert.equal(controller.current.wushengMode, null);
  assert.equal(controller.current.longdanMode, null);
  assert.deepEqual(controller.current.targetIds, []);
  assert.equal(controller.current.borrowedSwordTargetId, "");
  assert.equal(controller.current.serpentMode, false);
  assert.deepEqual(controller.current.serpentSelected, []);
  controller.close();
});

test("mounted target lifecycle retains the exact stale-target notice after action revision changes", async () => {
  const originalScope = scope();
  const controller = renderDraft(originalScope, targetLifecycle(originalScope));
  await controller.settleEffects();
  act(() => controller.current.setTargetIds(["p2"]));

  const nextScope = scope({ actionRevision: "revision-2" });
  controller.update({ scope: nextScope, lifecycle: targetLifecycle(nextScope, { eligibleTargetIds: new Set(["p3"]) }) });
  assert.equal(controller.current.isCurrentScope(), true);
  assert.deepEqual(controller.current.targetIds, [], "gameplay targets clear in the first committed render for the new decision");
  assert.equal(controller.current.localPlayTargetNotice?.targetId, "p2", "the exact stale-target notice is available without waiting for a timer");
  await controller.settleEffects();
  assert.deepEqual(controller.current.targetIds, []);
  assert.equal(controller.current.localPlayTargetNotice?.targetId, "p2");
  assert.equal(controller.current.localPlayTargetNotice?.stale, true);
  controller.close();
});

test("opponent decision revisions preserve the viewer's read-only hand inspection", async () => {
  const controller = renderDraft();
  await controller.settleEffects();
  act(() => {
    controller.current.setSelected("card-a");
    controller.current.setInspectOnlyHandCardId("card-a");
  });
  controller.update({
    scope: scope({ actionRevision: "revision-2", actorId: "p2", actionKind: "response" }),
    currentActionOwnedByViewer: false,
  });
  assert.equal(controller.current.inspectOnlyHandCardId, "card-a", "same-viewer opponent inspection is preserved immediately while the card remains in hand");
  await controller.settleEffects();
  assert.equal(controller.current.selected, "", "the prior gameplay draft still resets for the new decision");
  assert.equal(controller.current.inspectOnlyHandCardId, "card-a", "read-only inspection remains outside gameplay authorization");
  controller.close();
});

test("mounted scope generations reject stale setters through A-to-B-to-C and A-to-B-to-A", () => {
  const controller = renderDraft();
  const staleA = controller.current.setSelected;
  controller.update({ scope: scope({ actionRevision: "revision-2" }) });
  const staleB = controller.current.setSelected;
  controller.update({ scope: scope({ actionRevision: "revision-3" }) });
  act(() => {
    staleA("stale-a");
    staleB("stale-b");
  });
  assert.equal(controller.current.selected, "", "setters from A and B cannot mutate C");
  controller.update({ scope: scope() });
  act(() => staleA("stale-after-return"));
  assert.equal(controller.current.selected, "", "returning to A's key does not revive A's callback");
  act(() => controller.current.setSelected("current-a"));
  assert.equal(controller.current.selected, "current-a", "the latest generation accepts its own setter");
  controller.close();
});

test("deferred eligibility cleanup rechecks the latest Borrowed Sword and conversion eligibility", async () => {
  const originalScope = scope();
  let responseProviderClears = 0;
  const valid = targetLifecycle(originalScope, {
    borrowedSwordSelectionActive: true,
    borrowedSwordEligibleTargetIds: ["p2"],
    canUseWushengInResponse: true,
  });
  const controller = renderDraft(originalScope, valid);
  await controller.settleEffects();
  act(() => {
    controller.current.setBorrowedSwordTargetId("p2");
    controller.current.setWushengMode("response");
    controller.current.setSelected("card-a");
    controller.current.setTargetIds(["p2"]);
  });
  controller.update({ lifecycle: { ...valid, borrowedSwordSelectionActive: false, canUseWushengInResponse: false, clearResponseProvider: () => { responseProviderClears++; } } });
  controller.update({ lifecycle: valid });
  await controller.settleEffects();
  assert.equal(controller.current.borrowedSwordTargetId, "p2", "a target restored as eligible is not removed by an old timer");
  assert.equal(controller.current.wushengMode, "response", "a conversion restored as eligible is not cleared by an old timer");
  assert.equal(controller.current.selected, "card-a");
  assert.deepEqual(controller.current.targetIds, ["p2"]);
  assert.equal(responseProviderClears, 0, "an old ineligible response snapshot cannot clear the latest provider");
  controller.close();
});

for (const mode of ["wusheng", "longdan"]) {
  test(`same-key ${mode} response cleanup uses the latest committed lifecycle and provider`, () => {
    withControlledTimers((timers) => {
      const originalScope = scope();
      let providerAClears = 0;
      let providerBClears = 0;
      const eligibilityField = mode === "wusheng" ? "canUseWushengInResponse" : "canUseLongdanInResponse";
      const setMode = mode === "wusheng" ? "setWushengMode" : "setLongdanMode";
      const modeValue = mode === "wusheng" ? "wushengMode" : "longdanMode";
      const validLifecycle = targetLifecycle(originalScope, { targetEligibilityModeKey: "same-target-key" });
      const invalidLifecycleA = {
        ...validLifecycle,
        [eligibilityField]: false,
        clearResponseProvider: () => { providerAClears++; },
      };
      const invalidLifecycleB = {
        ...validLifecycle,
        [eligibilityField]: false,
        clearResponseProvider: () => { providerBClears++; },
      };
      let controller;
      try {
        controller = renderDraft(originalScope, validLifecycle);
        act(() => {
          controller.current[setMode]("response");
          controller.current.setSelected("selected-card");
          controller.current.setTargetIds(["p2"]);
        });
        controller.update({ lifecycle: invalidLifecycleA });
        const originalTimer = timers.find((timer) => timer.delay === 0 && timer.clearCount === 0);
        assert.ok(originalTimer, "the invalid response conversion schedules one zero-delay reset");
        const callback = originalTimer.callback;
        assert.equal(timers.filter((timer) => timer.delay === 0 && timer.clearCount === 0).length, 1);

        controller.update({ lifecycle: invalidLifecycleB });
        assert.equal(originalTimer.clearCount, 0, "same scope, generation and eligibility key keep the original timer pending");
        assert.equal(originalTimer.callback, callback, "the original pending callback is retained");
        assert.equal(timers.filter((timer) => timer.delay === 0).length, 1, "provider identity alone does not schedule a replacement");
        assert.equal(controller.current.isCurrentScope(), true, "the rerender retains the live scope and generation");

        act(() => runRetainedTimer(originalTimer));
        assert.equal(originalTimer.runCount, 1, "the original pending callback actually executes");
        assert.equal(providerAClears, 0, "the scheduling render's provider is not invoked");
        assert.equal(providerBClears, 1, "the latest committed provider is invoked exactly once");
        assert.equal(controller.current[modeValue], null, "the invalid response conversion is cleared");
        assert.equal(controller.current.selected, "", "the converted response card selection is cleared");
        assert.deepEqual(controller.current.targetIds, [], "the converted response targets are cleared");
      } finally {
        controller?.close();
      }
    });
  });
}

test("same-scope invalid-to-valid commit makes a retained cleanup callback harmless", () => {
  withControlledTimers((timers) => {
    const originalScope = scope();
    let providerClears = 0;
    const validLifecycle = targetLifecycle(originalScope, { clearResponseProvider: () => { providerClears++; } });
    const invalidLifecycle = { ...validLifecycle, canUseWushengInResponse: false };
    let controller;
    try {
      controller = renderDraft(originalScope, validLifecycle);
      act(() => {
        controller.current.setWushengMode("response");
        controller.current.setSelected("selected-card");
        controller.current.setTargetIds(["p2"]);
      });
      controller.update({ lifecycle: invalidLifecycle });
      const originalTimer = timers.find((timer) => timer.delay === 0 && timer.clearCount === 0);
      assert.ok(originalTimer, "the invalid lifecycle schedules cleanup");
      const callback = originalTimer.callback;

      controller.commitBeforePassiveEffects({ lifecycle: validLifecycle }, () => runRetainedTimer(originalTimer));
      assert.equal(originalTimer.clearCount, 1, "passive scheduling retires the timer after its retained callback runs");
      assert.equal(originalTimer.callback, callback, "the retained callback is the original scheduled callback");
      assert.equal(originalTimer.runCount, 1, "the callback actually revalidates during the commit-to-passive gap");
      assert.equal(controller.current.isCurrentScope(), true);
      assert.equal(providerClears, 0);
      assert.equal(controller.current.wushengMode, "response", "a valid conversion remains selected");
      assert.equal(controller.current.selected, "selected-card");
      assert.deepEqual(controller.current.targetIds, ["p2"]);
    } finally {
      controller?.close();
    }
  });
});

test("Borrowed Sword retained cleanup callback respects the latest committed eligibility", () => {
  withControlledTimers((timers) => {
    const originalScope = scope();
    const eligible = targetLifecycle(originalScope, {
      borrowedSwordSelectionActive: true,
      borrowedSwordEligibleTargetIds: ["p2"],
    });
    const ineligible = { ...eligible, borrowedSwordSelectionActive: false, borrowedSwordEligibleTargetIds: [] };
    let controller;
    try {
      controller = renderDraft(originalScope, eligible);
      act(() => controller.current.setBorrowedSwordTargetId("p2"));
      controller.update({ lifecycle: ineligible });
      const originalTimer = timers.find((timer) => timer.delay === 0 && timer.clearCount === 0);
      assert.ok(originalTimer, "ineligible Borrowed Sword selection schedules cleanup");

      controller.update({ lifecycle: eligible });
      assert.equal(originalTimer.clearCount, 1);
      act(() => runRetainedTimer(originalTimer));
      assert.equal(originalTimer.runCount, 1);
      assert.equal(controller.current.borrowedSwordTargetId, "p2", "the latest eligible physical target is preserved");
    } finally {
      controller?.close();
    }
  });
});

test("StrictMode effect replay reinitializes the committed target lifecycle", () => {
  withControlledTimers((timers) => {
    const originalScope = scope();
    let providerClears = 0;
    const invalidLifecycle = targetLifecycle(originalScope, {
      canUseLongdanInResponse: false,
      clearResponseProvider: () => { providerClears++; },
    });
    let controller;
    try {
      controller = renderDraft(originalScope, invalidLifecycle, true);
      act(() => controller.current.setLongdanMode("response"));
      const timer = timers.find((candidate) => candidate.delay === 0 && candidate.clearCount === 0);
      assert.ok(timer, "the replayed layout effect restores committed eligibility before passive scheduling");
      act(() => runRetainedTimer(timer));
      assert.equal(providerClears, 1);
      assert.equal(controller.current.longdanMode, null);
    } finally {
      controller?.close();
    }
  });
});

test("A-to-B-to-A scope generations retire the original timer and unmount clears committed lifecycle work", () => {
  withControlledTimers((timers) => {
    const originalScope = scope();
    let responseProviderClears = 0;
    const invalid = targetLifecycle(originalScope, {
      canUseLongdanInResponse: false,
      clearResponseProvider: () => { responseProviderClears++; },
    });
    let controller;
    try {
      controller = renderDraft(originalScope, invalid);
      act(() => controller.current.setLongdanMode("response"));
      const originalTimer = timers.find((timer) => timer.delay === 0 && timer.clearCount === 0);
      assert.ok(originalTimer, "scope A schedules the original response cleanup");

      const scopeB = scope({ actionRevision: "revision-2" });
      controller.update({ scope: scopeB, lifecycle: targetLifecycle(scopeB) });
      controller.update({ scope: originalScope, lifecycle: targetLifecycle(originalScope) });
      act(() => runRetainedTimer(originalTimer));
      assert.equal(originalTimer.runCount, 1);
      assert.equal(responseProviderClears, 0, "an A callback cannot clear a provider after A-to-B-to-A");
      assert.equal(controller.current.longdanMode, null, "returning to A starts with a fresh generation");
      assert.ok(originalTimer.clearCount >= 1, "scope change retires the original pending timer");

      act(() => controller.current.setLongdanMode("response"));
      controller.update({ lifecycle: invalid });
      const unmountTimer = timers.find((timer) => timer !== originalTimer && timer.delay === 0 && timer.clearCount === 0);
      assert.ok(unmountTimer, "the fresh A generation can schedule its own cleanup");
      controller.close();
      controller = null;
      assert.equal(unmountTimer.clearCount, 1, "commit-phase unmount cleanup cancels the pending timer");
      act(() => runRetainedTimer(unmountTimer));
      assert.equal(unmountTimer.runCount, 1, "the retained unmounted callback is explicitly exercised");
      assert.equal(responseProviderClears, 0, "unmounted or stale work cannot clear a response provider");
    } finally {
      controller?.close();
    }
  });
});

test("unmount cancels pending deferred conversion cleanup", async () => {
  const originalScope = scope();
  let responseProviderClears = 0;
  const controller = renderDraft(originalScope, targetLifecycle(originalScope, {
    canUseWushengInResponse: false,
    clearResponseProvider: () => { responseProviderClears++; },
  }));
  act(() => controller.current.setWushengMode("response"));
  controller.close();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(responseProviderClears, 0);
});

test("response scope reset cannot clear a new ordinary draft through stale callbacks", async () => {
  let active = {
    scope: scope(),
    responseScope: {
      roomCode: "ABCDE", viewerId: "p1", actionRevision: "revision-1", turnSeat: 0, phase: "response", actorId: "p1",
      actionKind: "response", responseRequirement: "dodge", windowIdentity: "window-1",
    },
  };
  const option = { providerId: "provider-a", activation: "explicit", label: "Provider A", satisfies: "dodge", selection: null };
  let latest;
  function Probe() {
    const draft = useOrdinaryPlayDraft({
      scope: active.scope,
      handCardIds: ["card-a"],
      currentActionOwnedByViewer: true,
      privateHandDetailsOpen: false,
      closePrivateHandDetails: () => {},
      getTargetLifecycleInput: () => null,
    });
    const responseDraft = useResponseDraft({
      scope: active.responseScope,
      currentAction: { version: 3, kind: "response", actorId: "p1", deadline: 0, reason: "Choose a response", legalActions: ["respond"], requirement: "dodge", options: [option] },
      semanticOptions: [option],
      triggerOptions: [],
      busy: false,
      responseDecisionReady: true,
      genericResponse: true,
      expired: false,
      deadline: 0,
      viewerPresent: true,
      handCardIds: ["card-a"],
      sharedDraft: draft,
      onAction: async () => true,
    });
    latest = { draft, responseDraft };
    return null;
  }
  let root;
  act(() => { root = TestRenderer.create(React.createElement(Probe)); });
  act(() => assert.equal(latest.responseDraft.selectExplicitProvider("provider-a"), true));
  assert.equal(latest.responseDraft.responseProviderId, "provider-a");
  act(() => {
    active = {
      scope: scope({ actionRevision: "revision-2" }),
      responseScope: { ...active.responseScope, actionRevision: "revision-2", windowIdentity: "window-2" },
    };
    root.update(React.createElement(Probe));
  });
  assert.equal(latest.responseDraft.responseProviderId, "", "the prior response provider is masked in the new generation");
  act(() => {
    latest.draft.setSelected("new-card");
    latest.draft.setTargetIds(["p2"]);
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  assert.equal(latest.draft.selected, "new-card", "the old response reset cannot clear the new ordinary selection");
  assert.deepEqual(latest.draft.targetIds, ["p2"]);
  act(() => root.unmount());
});

test("Wusheng and Longdan keep separate play/response modes and clear ordinary selections on mode changes", () => {
  const base = createOrdinaryPlayDraftState(scope());
  const play = setDraft(setDraft(base, "wushengMode", "play"), "longdanMode", "play");
  const response = setDraft(setDraft(base, "wushengMode", "response"), "longdanMode", "response");
  assert.deepEqual([play.value.wushengMode, play.value.longdanMode], ["play", "play"]);
  assert.deepEqual([response.value.wushengMode, response.value.longdanMode], ["response", "response"]);
  assert.equal(ordinaryPlayTargetModeKey({ serpentMode: false, cardId: "dodge", effectiveKind: "Attack", wushengMode: "play", longdanMode: null }), "card:dodge:Attack:play:");
  assert.equal(ordinaryPlayTargetModeKey({ serpentMode: false, cardId: "attack", effectiveKind: "Attack", wushengMode: null, longdanMode: "response" }), "card:attack:Attack::response");
});

test("target eligibility follows CurrentAction and ordered targets revalidate against current eligible IDs", () => {
  assert.equal(deriveOrdinaryTargetEligibilityActionAvailable({ serpentMode: true, cardAvailable: false, ordinaryTurnSerpentAuthorized: true, ordinaryTurnPlayAuthorized: false }), true);
  assert.equal(deriveOrdinaryTargetEligibilityActionAvailable({ serpentMode: true, cardAvailable: true, ordinaryTurnSerpentAuthorized: false, ordinaryTurnPlayAuthorized: true }), false);
  assert.equal(deriveOrdinaryTargetEligibilityActionAvailable({ serpentMode: false, cardAvailable: true, ordinaryTurnSerpentAuthorized: true, ordinaryTurnPlayAuthorized: false }), false);
  assert.equal(deriveOrdinaryTargetEligibilityActionAvailable({ serpentMode: false, cardAvailable: true, ordinaryTurnSerpentAuthorized: false, ordinaryTurnPlayAuthorized: true }), true);
  assert.equal(deriveOrdinaryTargetEligibilityActionAvailable({ serpentMode: false, cardAvailable: false, ordinaryTurnSerpentAuthorized: false, ordinaryTurnPlayAuthorized: true }), false);

  const eligible = new Set(["p2", "p3", "p4", "p5"]);
  let targets = [];
  for (const playerId of ["p2", "p3", "p4"]) targets = toggleOrdinaryPlayTarget({ targetIds: targets, playerId, authorized: true, eligibleTargetIds: eligible, maximumTargets: 3 });
  assert.deepEqual(targets, ["p2", "p3", "p4"], "Halberd target order follows user selection order");
  assert.deepEqual(toggleOrdinaryPlayTarget({ targetIds: targets, playerId: "p5", authorized: true, eligibleTargetIds: eligible, maximumTargets: 3 }), targets, "a fourth target is ignored");
  assert.deepEqual(toggleOrdinaryPlayTarget({ targetIds: targets, playerId: "p3", authorized: true, eligibleTargetIds: eligible, maximumTargets: 3 }), ["p2", "p4"], "retap removes only the selected target and preserves remaining order");
  assert.deepEqual(toggleOrdinaryPlayTarget({ targetIds: targets, playerId: "blocked", authorized: true, eligibleTargetIds: eligible, maximumTargets: 3 }), targets, "an ineligible target cannot enter the draft");
  assert.deepEqual(toggleOrdinaryPlayTarget({ targetIds: [], playerId: "p2", authorized: false, eligibleTargetIds: eligible, maximumTargets: 1 }), [], "authorization is rechecked before draft mutation");
  assert.equal(ordinaryPlayTargetsAreValid(["p2", "p4", "p3"], eligible, 3), true, "the current authoritative set accepts a valid ordered three-target draft");
  assert.equal(ordinaryPlayTargetsAreValid(["p2", "p3", "p4", "p5"], eligible, 3), false, "confirmation rejects more than three targets");
  assert.equal(ordinaryPlayTargetsAreValid(["p2", "p2"], eligible, 3), false, "confirmation rejects duplicates");
  assert.equal(ordinaryPlayTargetsAreValid(["p2", "removed"], eligible, 3), false, "confirmation rejects a target removed from CurrentAction eligibility");
});

test("Serpent costs retain selection order and Borrowed Sword's second target stays reversible", () => {
  let costs = [];
  costs = toggleOrderedSelection(costs, "card-b", 2);
  costs = toggleOrderedSelection(costs, "card-a", 2);
  assert.deepEqual(costs, ["card-b", "card-a"]);
  assert.deepEqual(toggleOrderedSelection(costs, "card-c", 2), costs, "a third material cannot be added");
  assert.deepEqual(toggleOrderedSelection(costs, "card-b", 2), ["card-a"], "retap preserves the other cost and its order");

  assert.equal(toggleSingleSelection("", "second-target"), "second-target");
  assert.equal(toggleSingleSelection("second-target", "second-target"), "", "retap cancels only the uncommitted second target");
  let draft = createOrdinaryPlayDraftState(scope());
  draft = setDraft(draft, "borrowedSwordTargetId", "second-target");
  assert.equal(draft.value.borrowedSwordTargetId, "second-target");
});

test("target identity change reports an invalidated target without leaking across viewers", () => {
  const previous = { roomCode: "ABCDE", viewerId: "p1", actionRevision: "revision-1" };
  const next = { ...previous, actionRevision: "revision-2" };
  const stale = reconcileOrdinaryTargetIdentity({
    previous,
    next,
    targetIds: ["p2", "p3"],
    normalSelectionActive: true,
    eligibleTargetIds: new Set(["p3"]),
  });
  assert.equal(stale.changed, true);
  assert.deepEqual(stale.notice, {
    roomCode: "ABCDE",
    viewerId: "p1",
    actionRevision: "revision-2",
    modeKey: "stale",
    targetId: "p2",
    message: "Target is no longer eligible. Select another target.",
    stale: true,
  });
  assert.deepEqual(reconcileOrdinaryTargetIdentity({ previous, next: previous, targetIds: ["p2"], normalSelectionActive: true, eligibleTargetIds: new Set() }), { changed: false, notice: null });
  assert.deepEqual(reconcileOrdinaryTargetIdentity({ previous, next: { ...next, viewerId: "p2" }, targetIds: ["p2"], normalSelectionActive: true, eligibleTargetIds: new Set() }), { changed: true, notice: null });
  assert.equal(noticeAfterTargetModeChange(stale.notice), stale.notice, "stale-target feedback survives mode changes");
});

test("scope reconciliation preserves only same-viewer stale feedback and current hand inspection", () => {
  const previousScope = scope();
  let previous = createOrdinaryPlayDraftState(previousScope);
  previous = setDraft(previous, "inspectOnlyHandCardId", "card-a");
  previous = setDraft(previous, "localPlayTargetNotice", {
    roomCode: "ABCDE", viewerId: "p1", actionRevision: "revision-1", modeKey: "card:attack", targetId: "p2", message: "Transient local notice",
  });
  const nextScope = scope({ actionRevision: "revision-2", actorId: "p2", actionKind: "response" });
  const preservedInspection = ordinaryPlayDraftValuesForScope({
    previous,
    nextScope,
    currentActionOwnedByViewer: false,
    handCardIds: ["card-a"],
    targetLifecycle: null,
  });
  assert.equal(preservedInspection.inspectOnlyHandCardId, "card-a");
  assert.equal(preservedInspection.localPlayTargetNotice, null, "ordinary non-stale notices do not cross a decision boundary");
  assert.equal(ordinaryPlayDraftValuesForScope({
    previous,
    nextScope: { ...nextScope, viewerId: "p2" },
    currentActionOwnedByViewer: false,
    handCardIds: ["card-a"],
    targetLifecycle: null,
  }).inspectOnlyHandCardId, "", "inspection does not cross viewers");
});

test("GameRoom wires one scoped draft owner into response, trigger, rescue and ordinary Confirm", () => {
  assert.match(gameRoomSource, /useOrdinaryPlayDraft\(/);
  assert.equal(gameRoomSource.match(/useOrdinaryPlayDraft\(/g)?.length, 1, "GameRoom has one shared ordinary draft hook instance");
  assert.match(gameRoomSource, /ordinaryPlayDraftTargetLifecycleInput\s*=\s*\{/);
  assert.match(gameRoomSource, /getTargetLifecycleInput:\s*\(\)\s*=>\s*ordinaryPlayDraftTargetLifecycleInput/);
  for (const field of ["selected", "inspectOnlyHandCardId", "wushengMode", "longdanMode", "targetIds", "borrowedSwordTargetId", "localPlayTargetNotice", "serpentMode", "serpentSelected"]) {
    assert.match(gameRoomSource, new RegExp(`\\b${field}\\s*,`), `${field} remains a shared read alias in GameRoom`);
    assert.doesNotMatch(gameRoomSource, new RegExp(`const \\[\\s*${field}\\s*,?[^\\]]*\\]\\s*=\\s*useState`), `${field} has no parallel inline owner`);
  }
  assert.doesNotMatch(gameRoomSource, /handActionIdentityRef|targetActionIdentityRef|targetEligibilityModeKeyRef/);
  assert.match(hookSource, /const \[state, dispatch\] = useReducer\(reduceOrdinaryPlayDraft/);
  assert.match(hookSource, /generation !== state\.generation/);
  assert.match(hookSource, /ordinaryPlayDraftValuesForScope\(/);
  assert.match(hookSource, /const lifecycle = getTargetLifecycleInput\(\)/);
  assert.match(hookSource, /const committedTargetLifecycleRef = useRef<OrdinaryPlayDraftTargetLifecycleInput \| null>\(null\)/);
  const lifecycleCommitStart = hookSource.indexOf("  useLayoutEffect(() => {");
  const lifecycleCommitEnd = hookSource.indexOf("\n  });", lifecycleCommitStart);
  assert.notEqual(lifecycleCommitStart, -1, "committed lifecycle reconciliation remains in a layout effect");
  assert.notEqual(lifecycleCommitEnd, -1);
  const lifecycleCommitBody = hookSource.slice(lifecycleCommitStart, lifecycleCommitEnd);
  assert.match(lifecycleCommitBody, /const lifecycle = getTargetLifecycleInput\(\)/);
  assert.match(lifecycleCommitBody, /const committedLifecycle = lifecycleMatchesScope\(lifecycle, scope\) \? lifecycle : null/);
  assert.match(lifecycleCommitBody, /committedTargetLifecycleRef\.current = committedLifecycle/);
  assert.match(lifecycleCommitBody, /targetLifecycle: committedLifecycle/, "scope reset uses the same committed lifecycle resolution");
  assert.match(hookSource, /remainsInvalid\(latestState\.value, latestLifecycle\)/);
  const timerBodyStart = hookSource.indexOf("const timer = setTimeout(() => {");
  const timerBodyEnd = hookSource.indexOf("      }, 0);", timerBodyStart);
  assert.notEqual(timerBodyStart, -1, "the existing deferred reset timer remains present");
  assert.notEqual(timerBodyEnd, -1, "the deferred reset callback has a bounded source body");
  const timerBody = hookSource.slice(timerBodyStart, timerBodyEnd);
  assert.match(timerBody, /committedTargetLifecycleRef\.current/);
  assert.doesNotMatch(timerBody, /getTargetLifecycleInput/, "the timer never captures or invokes a render-local getter");
  assert.match(hookSource, /useLayoutEffect\(\(\) => \(\) => \{[\s\S]*committedTargetLifecycleRef\.current = null;[\s\S]*clearDeferredTimers/);
  assert.match(gameRoomSource, /const responseDraft = useResponseDraft\(/, "response cost derivation has its own response controller");
  assert.match(gameRoomSource, /responseSelectedCardIds,\s*responseSelectionComplete,\s*\}\s*= responseDraft/);
  assert.doesNotMatch(gameRoomSource, /const responseSelectedCardIds = responseSelectionMax === 1 \? selected \? \[selected\] : \[\] : serpentSelected/, "response card IDs are no longer derived in GameRoom");
  assert.match(responseDraftSource, /deriveResponseSelectedCardIds\(/);
  assert.match(responseDraftSource, /currentSharedDraft\?\.selected\s*\?\?\s*""/);
  assert.match(responseDraftSource, /currentSharedDraft\?\.serpentSelected\s*\?\?\s*\[\]/, "response cost IDs read the shared FE-12 selection directly");
  assert.match(gameRoomSource, /const triggerSelectedCardIds = triggerSelectionMax === 1 \? \(serpentSelected\.length \? serpentSelected : selected \? \[selected\] : \[\]\) : serpentSelected/);
  assert.match(gameRoomSource, /const card = room\.myHand\.find\(\(item\) => item\.id === selected\)/, "rescue and ordinary play read the same selected physical card");
  assert.match(gameRoomSource, /ordinaryPlayDraft\.isCurrentScope\(\).*ordinaryTurnActionAuthorized\("play_card"\)/s, "Confirm fails closed on stale draft scope");
});

test("the existing command gateway keeps duplicate Confirm and stale 409 commands single-shot", async () => {
  const storageValues = new Map([["three-realms-session", JSON.stringify({ code: "ABCDE", token: "test-token", name: "Player One" })]]);
  const storage = {
    getItem: (key) => storageValues.get(key) ?? null,
    setItem: (key, value) => storageValues.set(key, value),
    removeItem: (key) => storageValues.delete(key),
  };
  const authoritativeRoom = { code: "ABCDE", meId: "p1", status: "playing", players: [{ id: "p1" }] };
  let posts = 0;
  const gateway = new RoomCommandGateway({
    callbacks: { onRoom: () => true },
    fetcher: async (_url, init = {}) => {
      if (init.method === "POST") {
        posts++;
        return Response.json({ error: "The action revision is stale.", stale: true }, { status: 409 });
      }
      return Response.json(authoritativeRoom);
    },
    normalize: (value) => value && typeof value === "object" ? value : null,
    storage: () => storage,
  });
  await gateway.restoreSavedSession();
  const command = { action: "play_card", name: "Player One", code: "ABCDE", room: authoritativeRoom };
  const firstConfirm = gateway.command(command);
  assert.equal(await gateway.command(command), false, "the second in-flight Confirm is rejected before POST");
  assert.equal(await firstConfirm, false, "the stale server response is reported without resubmission");
  assert.equal(posts, 1, "a 409 refreshes state but never replays the gameplay command");
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React, { useState } from "react";
import TestRenderer, { act } from "react-test-renderer";
import {
  responseCostIsValid,
  responseDraftScopeKey,
  responseSelectedCardIds,
  responseSelectionIsComplete,
  responseSubmissionPayload,
  selectedResponseProvider,
} from "../app/interaction/response-draft.ts";
import { useResponseDraft } from "../app/interaction/use-response-draft.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const pageSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");

function scope(overrides = {}) {
  return {
    roomCode: "ABCDE",
    viewerId: "p1",
    actionRevision: "revision-1",
    turnSeat: 0,
    phase: "response",
    actorId: "p1",
    actionKind: "response",
    responseRequirement: "dodge",
    windowIdentity: "",
    ...overrides,
  };
}

function responseOption(providerId, { activation = "explicit", selection = null, playedAs } = {}) {
  return { providerId, satisfies: "dodge", activation, label: providerId, selection, ...(playedAs ? { playedAs } : {}) };
}

function responseAction(options, overrides = {}) {
  return {
    version: 3,
    kind: "response",
    actorId: "p1",
    deadline: 0,
    reason: "Choose a response",
    legalActions: ["respond", "decline_response"],
    requirement: "dodge",
    options,
    ...overrides,
  };
}

function renderResponseDraft(overrides = {}) {
  const actions = [];
  const presentations = [];
  let presentationRollbackCount = 0;
  let resolveAction = null;
  let active = {
    scope: scope(),
    currentAction: responseAction([
      responseOption("physical-dodge", { activation: "implicit", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["dodge-a", "dodge-b"] } }),
      responseOption("provider-a", { selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["dodge-a"] } }),
      responseOption("provider-b", { selection: { type: "cards", min: 2, max: 2, eligibleCardIds: ["dodge-a", "dodge-b"] } }),
    ]),
    semanticOptions: null,
    triggerOptions: [],
    busy: false,
    responseDecisionReady: true,
    genericResponse: true,
    expired: false,
    deadline: 0,
    viewerPresent: true,
    handCardIds: ["dodge-a", "dodge-b", "red-attack"],
    ordinaryScopeCurrent: true,
    onAction: async (action, payload) => {
      actions.push({ action, payload });
      return true;
    },
    preparePresentation: (request) => {
      presentations.push(request);
      return () => { presentationRollbackCount += 1; };
    },
    ...overrides,
  };
  if (!active.semanticOptions) active.semanticOptions = active.currentAction.options ?? [];
  let latest;
  let shared;
  function Probe() {
    const [selected, setSelected] = useState("");
    const [serpentSelected, setSerpentSelected] = useState([]);
    const [targetIds, setTargetIds] = useState([]);
    const [serpentMode, setSerpentMode] = useState(false);
    const [wushengMode, setWushengMode] = useState(null);
    const [longdanMode, setLongdanMode] = useState(null);
    shared = {
      selected,
      setSelected,
      serpentSelected,
      setSerpentSelected,
      targetIds,
      setTargetIds,
      serpentMode,
      setSerpentMode,
      wushengMode,
      setWushengMode,
      longdanMode,
      setLongdanMode,
      isCurrentScope: () => active.ordinaryScopeCurrent,
    };
    latest = useResponseDraft({ ...active, sharedDraft: shared });
    return null;
  }
  let root;
  act(() => { root = TestRenderer.create(React.createElement(Probe)); });
  const update = (next) => act(() => {
    active = { ...active, ...next };
    if (Object.hasOwn(next, "currentAction") && !Object.hasOwn(next, "semanticOptions")) active.semanticOptions = active.currentAction?.options ?? [];
    root.update(React.createElement(Probe));
  });
  const settleEffects = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 4)); });
  const setActionResult = (handler) => { active.onAction = handler; update({}); };
  return {
    get current() { return latest; },
    get shared() { return shared; },
    actions,
    presentations,
    get presentationRollbackCount() { return presentationRollbackCount; },
    update,
    settleEffects,
    setActionResult,
    get resolveAction() { return resolveAction; },
    set resolveAction(value) { resolveAction = value; },
    close: () => act(() => root.unmount()),
  };
}

test("provider choice never guesses between explicit capabilities", () => {
  const options = [
    responseOption("physical", { activation: "implicit", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["dodge"] } }),
    responseOption("empress-dowager", { selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["black-dodge"] } }),
    responseOption("wusheng", { selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["red-attack"] }, playedAs: "dodge" }),
  ];
  assert.equal(selectedResponseProvider(options, "")?.providerId, "physical", "the implicit physical reply stays the default");
  assert.equal(selectedResponseProvider(options, "empress-dowager")?.providerId, "empress-dowager");
  assert.equal(selectedResponseProvider(options, "wusheng")?.providerId, "wusheng");
  assert.equal(selectedResponseProvider(options, "unknown-provider")?.providerId, "physical", "an unknown explicit ID cannot select another explicit capability");
  assert.equal(selectedResponseProvider([options[1], options[2]], "")?.providerId, undefined, "multiple explicit providers are never guessed");
  assert.notEqual(responseDraftScopeKey(scope()), responseDraftScopeKey(scope({ windowIdentity: "new-shared-window" })));
  assert.notEqual(responseDraftScopeKey(scope()), responseDraftScopeKey(scope({ responseRequirement: "peach" })));
});

test("single and ordered multi-card costs stay physical and equipment IDs are rejected", () => {
  const single = responseOption("single", { selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["hand-a", "weapon-id"] } });
  const multi = responseOption("multi", { selection: { type: "cards", min: 2, max: 2, eligibleCardIds: ["dodge-a", "dodge-b"] } });
  const physicalHand = new Set(["hand-a", "dodge-a", "dodge-b"]);
  assert.deepEqual(responseSelectedCardIds(single, "hand-a", ["dodge-b", "dodge-a"]), ["hand-a"]);
  assert.equal(responseCostIsValid(single, ["hand-a"], physicalHand), true);
  assert.equal(responseCostIsValid(single, ["weapon-id"], physicalHand), false, "an equipment identity cannot be submitted as a hidden hand cost");
  assert.deepEqual(responseSelectedCardIds(multi, "hand-a", ["dodge-b", "dodge-a"]), ["dodge-b", "dodge-a"], "Duel and Serpent costs keep selection order");
  assert.equal(responseSelectionIsComplete(multi, "multi", ["dodge-b", "dodge-a"]), true);
  assert.deepEqual(responseSubmissionPayload("multi", ["dodge-b", "dodge-a"]), { providerId: "multi", cardIds: ["dodge-b", "dodge-a"] });
  assert.equal(responseCostIsValid(multi, ["dodge-a", "dodge-a"], physicalHand), false, "one physical card cannot pay twice");
});

test("hook selection resets the shared Wusheng, Longdan, Serpent and target fields; cancel sends no decline", () => {
  const controller = renderResponseDraft();
  assert.equal(controller.current.selectedResponseProvider?.providerId, "physical-dodge");
  act(() => {
    controller.shared.setSelected("dodge-a");
    controller.shared.setSerpentSelected(["red-attack", "dodge-b"]);
    controller.shared.setTargetIds(["p2"]);
    controller.shared.setSerpentMode(true);
    controller.shared.setWushengMode("response");
    controller.shared.setLongdanMode("response");
  });
  act(() => assert.equal(controller.current.selectExplicitProvider("provider-a"), true));
  assert.equal(controller.current.responseProviderId, "provider-a");
  assert.equal(controller.shared.selected, "");
  assert.deepEqual(controller.shared.serpentSelected, []);
  assert.deepEqual(controller.shared.targetIds, []);
  assert.equal(controller.shared.serpentMode, false);
  assert.equal(controller.shared.wushengMode, null);
  assert.equal(controller.shared.longdanMode, null);
  act(() => assert.equal(controller.current.toggleExplicitProvider("provider-a"), true));
  assert.equal(controller.current.responseProviderId, "");
  assert.deepEqual(controller.actions, [], "retapping a provider cancels the local draft without sending decline_response");
  controller.close();
});

test("generic trigger provider selection runs explicit cross-controller cleanup and rejects stale options", () => {
  const trigger = { effectId: "generic-trigger", label: "Generic trigger", selection: { type: "target", targetIds: ["p2"], min: 1, max: 1 } };
  const controller = renderResponseDraft({
    scope: scope({ actionRevision: "trigger-1", phase: "play", actionKind: "trigger" }),
    currentAction: {
      version: 3, kind: "trigger", actorId: "p1", deadline: 0, reason: "Select a target", legalActions: ["trigger", "decline_trigger"], triggerOptions: [trigger],
    },
    semanticOptions: [],
    triggerOptions: [trigger],
    genericResponse: false,
  });
  let crossClears = 0;
  act(() => assert.equal(controller.current.toggleGenericProviderDraft("generic-trigger", ["generic-trigger"], () => { crossClears += 1; }), true));
  assert.equal(controller.current.responseProviderId, "generic-trigger");
  assert.equal(crossClears, 1);
  act(() => assert.equal(controller.current.toggleGenericProviderDraft("removed-provider", ["removed-provider"], () => { crossClears += 1; }), false));
  assert.equal(crossClears, 1, "an option absent from the current action cannot clear another draft");
  act(() => assert.equal(controller.current.toggleGenericProviderDraft("generic-trigger", ["generic-trigger"], () => { crossClears += 1; }), true));
  assert.equal(controller.current.responseProviderId, "");
  assert.equal(controller.actions.length, 0, "provider cancellation is local and never invokes a trigger decline");
  controller.close();
});

test("room, viewer, decision and window identity changes fail closed and reset the provider", async () => {
  const controller = renderResponseDraft();
  act(() => assert.equal(controller.current.selectExplicitProvider("provider-a"), true));
  assert.equal(controller.current.responseProviderId, "provider-a");
  controller.update({ scope: scope({ actionRevision: "revision-1" }) });
  assert.equal(controller.current.responseProviderId, "provider-a", "same-decision refresh preserves selection");
  for (const changed of [
    { roomCode: "FGHIJ" },
    { viewerId: "p2", actorId: "p2" },
    { actionRevision: "revision-2" },
    { responseRequirement: "peach" },
    { windowIdentity: "shared-window-2" },
  ]) {
    if (changed.responseRequirement || changed.windowIdentity) {
      act(() => {
        controller.shared.setSelected("dodge-a");
        controller.shared.setSerpentSelected(["dodge-a", "dodge-b"]);
      });
    }
    const nextScope = scope({ ...changed, ...(changed.viewerId ? { actionRevision: "revision-3" } : {}) });
    const nextAction = responseAction(controller.current.selectedResponseProvider ? [controller.current.selectedResponseProvider] : [], {
      actorId: nextScope.viewerId,
      requirement: nextScope.responseRequirement,
      sharedWindow: changed.windowIdentity ? { windowId: "shared-window-2", locked: false, choice: null } : undefined,
    });
    controller.update({ scope: nextScope, currentAction: nextAction, semanticOptions: nextAction.options, ordinaryScopeCurrent: false });
    assert.equal(controller.current.responseProviderId, "", `${Object.keys(changed)[0]} change masks the prior provider before reset effects`);
    await controller.settleEffects();
    if (changed.responseRequirement || changed.windowIdentity) {
      assert.equal(controller.shared.selected, "", "response identity changes clear shared single-card selection");
      assert.deepEqual(controller.shared.serpentSelected, [], "response identity changes clear shared ordered-card selection");
    }
    controller.update({ ordinaryScopeCurrent: true });
  }
  assert.equal(controller.current.responseProviderId, "");
  controller.close();
});

test("response provider callbacks cannot revive after an A-to-B-to-A scope transition", async () => {
  const controller = renderResponseDraft();
  act(() => assert.equal(controller.current.selectExplicitProvider("provider-a"), true));
  const staleClearProvider = controller.current.clearProvider;
  controller.update({ scope: scope({ actionRevision: "revision-2" }) });
  await controller.settleEffects();
  controller.update({ scope: scope() });
  await controller.settleEffects();
  act(() => assert.equal(controller.current.selectExplicitProvider("provider-a"), true));
  assert.equal(controller.current.responseProviderId, "provider-a");
  act(() => staleClearProvider());
  assert.equal(controller.current.responseProviderId, "provider-a", "the first A generation cannot clear the returned A generation");
  controller.close();
});

test("expired response windows fail closed without posting", async () => {
  const controller = renderResponseDraft({ expired: true });
  assert.equal(await controller.current.submitResponseProvider(controller.current.selectedResponseProvider), false);
  controller.update({ expired: false, deadline: Date.now() - 1 });
  assert.equal(await controller.current.submitResponseProvider(controller.current.selectedResponseProvider), false);
  assert.equal(controller.actions.length, 0);
  controller.close();
});

test("E03 a protected draft keeps an authorized choice without a clock and uses only the lower deadline", async () => {
  const provider = responseOption("free-response");
  let lower = null;
  let current = true;
  const controller = renderResponseDraft({
    currentAction: responseAction([provider], { deadline: 100 }),
    deadline: 100,
    readDeadlineTime: () => lower,
    isCurrentRoomDecision: () => current,
  });
  try {
    act(() => assert.equal(controller.current.selectExplicitProvider(provider.providerId), true));
    assert.equal(await act(() => controller.current.submitResponseProvider(provider)), true);
    lower = 99;
    act(() => assert.equal(controller.current.selectExplicitProvider(provider.providerId), true));
    lower = 100;
    assert.equal(await controller.current.submitResponseProvider(provider), false);
    lower = null;
    current = false;
    assert.equal(await controller.current.submitResponseProvider(provider), false);
    assert.equal(controller.actions.length, 1);
  } finally { controller.close(); }
});

test("response costs become incomplete when the current provider eligibility changes", async () => {
  const original = responseOption("provider-a", { selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["dodge-a"] } });
  const controller = renderResponseDraft({
    currentAction: responseAction([original]),
    semanticOptions: [original],
  });
  act(() => assert.equal(controller.current.selectExplicitProvider("provider-a"), true));
  act(() => controller.shared.setSelected("dodge-a"));
  const revised = responseOption("provider-a", { selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["dodge-b"] } });
  controller.update({ currentAction: responseAction([revised]), semanticOptions: [revised] });
  assert.equal(controller.current.responseSelectionComplete, false);
  assert.equal(await controller.current.submitResponseProvider(), false);
  assert.equal(controller.actions.length, 0, "a stale cost key cannot be submitted after capability eligibility changes");
  controller.close();
});

test("double confirm sends once, preserves private Negation intent, and a 409 is not replayed", async () => {
  const controller = renderResponseDraft({
    currentAction: responseAction([
      responseOption("negation", { selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["negation-card"] } }),
    ], { negationWindowId: "window-1", sharedWindow: { windowId: "window-1", locked: false, choice: null } }),
    semanticOptions: [responseOption("negation", { selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["negation-card"] } })],
    scope: scope({ windowIdentity: "window-1|deadline-1" }),
    handCardIds: ["negation-card"],
  });
  act(() => assert.equal(controller.current.selectExplicitProvider("negation"), true));
  act(() => controller.shared.setSelected("negation-card"));
  controller.setActionResult((action, payload) => {
    controller.actions.push({ action, payload });
    return new Promise((resolve) => { controller.resolveAction = resolve; });
  });
  let first;
  let second;
  await act(async () => {
    first = controller.current.submitResponseProvider();
    second = controller.current.submitResponseProvider();
    await Promise.resolve();
  });
  assert.equal(await second, false, "a second confirmation is dropped while the same decision is pending");
  assert.equal(controller.actions.length, 1);
  assert.deepEqual(controller.actions[0], { action: "respond", payload: { providerId: "negation", cardId: "negation-card" } });
  assert.equal(controller.presentations[0]?.privateSharedWindow, true, "the presentation owner receives the shared Negation privacy fact");
  await act(async () => { controller.resolveAction(false); await first; });
  assert.equal(controller.actions.length, 1, "a rejected/409 submission is never automatically replayed");
  assert.equal(controller.presentationRollbackCount, 1, "a live rejected response rolls back only its own optimistic presentation");
  controller.close();
});

test("late rejection cannot roll back presentation belonging to a newer viewer decision", async () => {
  const controller = renderResponseDraft({
    currentAction: responseAction([responseOption("provider-a", { selection: null })]),
    semanticOptions: [responseOption("provider-a", { selection: null })],
  });
  act(() => assert.equal(controller.current.selectExplicitProvider("provider-a"), true));
  controller.setActionResult((action, payload) => {
    controller.actions.push({ action, payload });
    return new Promise((resolve) => { controller.resolveAction = resolve; });
  });
  let staleSubmit;
  await act(async () => {
    staleSubmit = controller.current.submitResponseProvider();
    await Promise.resolve();
  });
  controller.update({
    scope: scope({ viewerId: "p2", actorId: "p2", actionRevision: "revision-2" }),
    currentAction: responseAction([responseOption("provider-b", { selection: null })], { actorId: "p2" }),
    semanticOptions: [responseOption("provider-b", { selection: null })],
    ordinaryScopeCurrent: true,
  });
  await controller.settleEffects();
  act(() => assert.equal(controller.current.selectExplicitProvider("provider-b"), true));
  await act(async () => { controller.resolveAction(false); await staleSubmit; });
  assert.equal(controller.current.responseProviderId, "provider-b");
  assert.equal(controller.presentations.length, 1);
  assert.equal(controller.presentationRollbackCount, 0, "the stale rejection cannot roll back presentation belonging to a newer decision");
  assert.equal(controller.actions.length, 1);
  controller.close();
});

test("GameRoom delegates provider state, reset, toggle and submit to the response hook", () => {
  assert.match(pageSource, /const responseDraft = useResponseDraft\(/);
  assert.match(pageSource, /responseDraft\.toggleExplicitProvider\(responseOption\.providerId\)/);
  assert.match(pageSource, /responseDraft\.toggleGenericProviderDraft\(/);
  assert.match(pageSource, /responseDraft\.submitResponseProvider\(/);
  assert.match(pageSource, /responseProviderClearRef\.current = responseDraft\.clearProvider/);
  assert.match(pageSource, /responseRequirement:\s*room\.currentAction\?\.requirement\s*\?\?\s*null/);
  assert.match(pageSource, /windowIdentity:\s*\[room\.currentAction\?\.negationWindowId/);
  assert.doesNotMatch(pageSource, /const \[responseProviderId,\s*setResponseProviderId\]\s*=\s*useState/);
  assert.doesNotMatch(pageSource, /const submitResponseProvider\s*=/);
  assert.doesNotMatch(pageSource, /setResponseProviderId\(/);
  assert.match(pageSource, /privateSharedWindow/);
});

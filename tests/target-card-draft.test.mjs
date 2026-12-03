import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import {
  createTargetCardDraftState,
  reduceTargetCardDraft,
  targetCardDraftMeetsMinimum,
  targetCardDraftPayload,
  targetCardDraftScopeKey,
  targetCardDraftSelectionFromKey,
  targetCardDraftSelectionIsEligible,
  targetCardDraftSelectionKey,
} from "../app/interaction/target-card-draft.ts";
import { useTargetCardDraft } from "../app/interaction/use-target-card-draft.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const pageSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const gameRoomSource = pageSource.slice(pageSource.indexOf("export function GameRoom("));
const targetCardPickerSource = readFileSync(new URL("../app/components/game/choices/target-card-picker.tsx", import.meta.url), "utf8");
const gameRoomChoiceViewsSource = readFileSync(new URL("../app/components/game/choices/game-room-choice-views.tsx", import.meta.url), "utf8");
const hookSource = readFileSync(new URL("../app/interaction/use-target-card-draft.ts", import.meta.url), "utf8");

function scope(overrides = {}) {
  return {
    roomCode: "ABCDE",
    viewerId: "p1",
    actionRevision: "revision-1",
    turnSeat: 0,
    phase: "response",
    targetId: "p2",
    actionKind: "target_card",
    actorId: "p1",
    pendingActorId: "p1",
    ...overrides,
  };
}

function target(overrides = {}) {
  return {
    id: "p2",
    alive: true,
    handCount: 2,
    equipmentCardIds: ["weapon-1"],
    judgementCardIds: ["lightning-1"],
    ...overrides,
  };
}

function action(overrides = {}) {
  return {
    version: 3,
    kind: "target_card",
    actorId: "p1",
    deadline: 0,
    reason: "Choose one target card",
    legalActions: ["choose_target_card"],
    targetCardSelection: { targetId: "p2", eligibleKeys: ["hand:0", "hand:1", "weapon-1", "lightning-1"] },
    ...overrides,
  };
}

function renderDraft(overrides = {}) {
  const actions = [];
  let active = {
    scope: scope(),
    currentAction: action(),
    canChooseTargetCard: true,
    busy: false,
    target: target(),
    eligibleKeys: ["hand:0", "hand:1", "weapon-1", "lightning-1"],
    availabilityIdentity: "p2|2|weapon-1|lightning-1",
    eligibilityIdentity: "revision-1|p2|hand:0|hand:1|weapon-1|lightning-1",
    onAction: async (command, payload) => {
      actions.push({ command, payload });
      return true;
    },
    ...overrides,
  };
  let latest;
  function Probe() {
    latest = useTargetCardDraft(active);
    return null;
  }
  let root;
  act(() => { root = TestRenderer.create(React.createElement(Probe)); });
  const update = (next) => act(() => {
    active = { ...active, ...next };
    root.update(React.createElement(Probe));
  });
  const settleEffects = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  return {
    get current() { return latest; },
    actions,
    update,
    settleEffects,
    close: () => act(() => root.unmount()),
  };
}

test("scope changes on room, viewer, revision, turn, phase, target, action kind, and actor", () => {
  const original = targetCardDraftScopeKey(scope());
  for (const change of [
    { roomCode: "FGHIJ" },
    { viewerId: "p3" },
    { actionRevision: "revision-2" },
    { turnSeat: 1 },
    { phase: "play" },
    { targetId: "p3" },
    { actionKind: "response" },
    { actorId: "p3" },
    { pendingActorId: "p3" },
  ]) assert.notEqual(targetCardDraftScopeKey(scope(change)), original, `${Object.keys(change)[0]} changes the scope`);

  let state = createTargetCardDraftState(original);
  state = reduceTargetCardDraft(state, { type: "select", scopeKey: original, selection: { zone: "hand", index: 1 } });
  assert.deepEqual(state.selection, { zone: "hand", index: 1 });
  assert.deepEqual(reduceTargetCardDraft(state, { type: "select", scopeKey: "stale", selection: null }), state);
  assert.equal(reduceTargetCardDraft(state, { type: "reset", scopeKey: "new-scope" }).selection, null);
});

test("opaque hand positions serialize only the authorized index", async () => {
  const draft = renderDraft();
  try {
    act(() => { draft.current.toggleKey("hand:1"); });
    assert.deepEqual(draft.current.selection, { zone: "hand", index: 1 });
    assert.equal(draft.current.selectedKey, "hand:1");
    assert.equal(targetCardDraftSelectionKey(draft.current.selection), "hand:1");
    assert.deepEqual(draft.current.selectedKeys, ["hand:1"]);
    assert.deepEqual(targetCardDraftPayload(draft.current.selection), { targetCardZone: "hand", targetCardIndex: 1 });
    assert.equal(Object.hasOwn(targetCardDraftPayload(draft.current.selection), "targetCardId"), false);
    assert.equal(Object.hasOwn(targetCardDraftPayload(draft.current.selection), "cardId"), false);

    await act(async () => { await draft.current.confirm(); });
    assert.deepEqual(draft.actions, [{ command: "choose_target_card", payload: { targetCardZone: "hand", targetCardIndex: 1 } }]);
  } finally {
    draft.close();
  }
});

test("public equipment and judgement selections require exact eligible zone membership", () => {
  const targetView = target();
  assert.deepEqual(targetCardDraftSelectionFromKey("weapon-1", "p2", targetView, ["weapon-1"]), { zone: "equipment", id: "weapon-1" });
  assert.deepEqual(targetCardDraftSelectionFromKey("lightning-1", "p2", targetView, ["lightning-1"]), { zone: "judgement", id: "lightning-1" });
  assert.equal(targetCardDraftSelectionIsEligible({ zone: "equipment", id: "weapon-1" }, "p2", targetView, ["weapon-1"]), true);
  assert.equal(targetCardDraftSelectionIsEligible({ zone: "equipment", id: "weapon-1" }, "p2", targetView, ["lightning-1"]), false);
  assert.deepEqual(targetCardDraftPayload({ zone: "equipment", id: "weapon-1" }), { targetCardZone: "equipment", targetCardId: "weapon-1" });
  assert.deepEqual(targetCardDraftPayload({ zone: "judgement", id: "lightning-1" }), { targetCardZone: "judgement", targetCardId: "lightning-1" });
  assert.equal(targetCardDraftSelectionFromKey("not-eligible", "p2", targetView, ["weapon-1"]), undefined);
  assert.equal(targetCardDraftSelectionFromKey("weapon-1", "p2", target({ equipmentCardIds: [] }), ["weapon-1"]), undefined);
  assert.equal(targetCardDraftSelectionFromKey("lightning-1", "p2", target({ judgementCardIds: [] }), ["lightning-1"]), undefined);
  assert.equal(targetCardDraftSelectionFromKey("weapon-1", "p3", targetView, ["weapon-1"]), undefined);
  assert.equal(targetCardDraftSelectionFromKey("hand", "p2", targetView, ["hand"]), undefined, "pending choices never identify a hidden hand card by identity or whole-zone key");
});

test("stale hand positions and public keys fail closed when projection or target zones change", async () => {
  assert.equal(targetCardDraftSelectionFromKey("hand:2", "p2", target(), ["hand:2"]), undefined);
  assert.equal(targetCardDraftSelectionFromKey("hand:01", "p2", target(), ["hand:01"]), undefined);
  assert.equal(targetCardDraftSelectionFromKey("hand:9007199254740992", "p2", target({ handCount: Number.MAX_SAFE_INTEGER + 1 }), ["hand:9007199254740992"]), undefined);

  const draft = renderDraft();
  try {
    act(() => { draft.current.toggleKey("hand:1"); });
    draft.update({
      eligibleKeys: ["hand:0", "weapon-1", "lightning-1"],
      eligibilityIdentity: "revision-1|p2|hand:0|weapon-1|lightning-1",
      currentAction: action({ targetCardSelection: { targetId: "p2", eligibleKeys: ["hand:0", "weapon-1", "lightning-1"] } }),
    });
    assert.equal(await draft.current.confirm(), false, "a stale key cannot submit before the cleanup effect runs");
    await draft.settleEffects();
    assert.equal(draft.current.selection, null);

    act(() => { draft.current.toggleKey("weapon-1"); });
    draft.update({
      target: target({ equipmentCardIds: [] }),
      availabilityIdentity: "p2|2|lightning-1",
    });
    assert.equal(await draft.current.confirm(), false, "a removed public card cannot submit");
    await draft.settleEffects();
    assert.equal(draft.current.selection, null);
    assert.equal(draft.actions.length, 0);
  } finally {
    draft.close();
  }
});

test("mandatory empty selection stays disabled while optional empty selection remains an explicit skip boundary", () => {
  assert.equal(targetCardDraftMeetsMinimum(null, 1, "p2", target(), ["hand:0"]), false);
  assert.equal(targetCardDraftMeetsMinimum(null, 0, "p2", target(), ["hand:0"]), true);
  assert.equal(targetCardDraftMeetsMinimum({ zone: "equipment", id: "weapon-1" }, 0, "p2", target(), ["weapon-1"]), true);

  const pendingPickerStart = gameRoomSource.indexOf("{pendingTargetCardUsesUnifiedModal && pendingTargetCardPoolZones.length > 0");
  const pickerStart = gameRoomSource.indexOf("<TargetCardChoiceView", pendingPickerStart);
  const pickerEnd = gameRoomSource.indexOf("      />}", pickerStart);
  const pendingPicker = gameRoomSource.slice(pickerStart, pickerEnd);
  assert.match(pendingPicker, /confirmDisabled: busy \|\| !pendingTargetCardSelectionComplete/);
  assert.doesNotMatch(pendingPicker, /skipAction:/, "mandatory pending target-card choice does not acquire an optional skip control");
  assert.match(gameRoomChoiceViewsSource, /export function TargetCardChoiceView[\s\S]*?<CardPoolPanel \{\.\.\.panelProps\} \/>/);
  assert.doesNotMatch(gameRoomChoiceViewsSource, /skipAction:/);
  assert.match(targetCardPickerSource, /skipAction=\{canDecline \?/ , "optional trigger target-card decisions retain their existing decline/skip path");
});

test("toggle, deselect, reselect, and clear-index adapter preserve one discriminated selection", () => {
  const draft = renderDraft();
  try {
    act(() => { draft.current.toggleKey("hand:0"); });
    assert.deepEqual(draft.current.selection, { zone: "hand", index: 0 });
    act(() => { draft.current.toggleKey("hand:0"); });
    assert.equal(draft.current.selection, null);
    act(() => { draft.current.toggleKey("weapon-1"); });
    assert.deepEqual(draft.current.selection, { zone: "equipment", id: "weapon-1" });
    assert.equal(draft.current.targetCardIndex, null);
    assert.equal(draft.current.targetCardZone, "equipment");
    assert.equal(draft.current.targetCardId, "weapon-1");
    act(() => { draft.current.clearIndex(); });
    assert.deepEqual(draft.current.selection, { zone: "equipment", id: "weapon-1" }, "the legacy index-clear adapter does not erase a public card choice");
    act(() => { draft.current.toggleKey("lightning-1"); });
    assert.deepEqual(draft.current.selection, { zone: "judgement", id: "lightning-1" });
    assert.deepEqual(draft.current.selectedKeys, ["lightning-1"]);
  } finally {
    draft.close();
  }
});

test("submission is single-shot per current scope and rejection permits only a manual retry", async () => {
  let resolveAction;
  const draft = renderDraft({ onAction: async (command, payload) => {
    draft.actions.push({ command, payload });
    return await new Promise((resolve) => { resolveAction = resolve; });
  } });
  try {
    act(() => { draft.current.toggleKey("hand:0"); });
    let first;
    let second;
    act(() => {
      first = draft.current.confirm();
      second = draft.current.confirm();
    });
    assert.equal(draft.actions.length, 1, "double confirm emits one action");
    await act(async () => { resolveAction(true); await first; await second; });
    assert.equal(await draft.current.confirm(), false, "an accepted submission remains locked until the decision scope changes");
    assert.equal(draft.actions.length, 1);
  } finally {
    draft.close();
  }

  const rejected = renderDraft({ onAction: async (command, payload) => {
    rejected.actions.push({ command, payload });
    return false;
  } });
  try {
    act(() => { rejected.current.toggleKey("weapon-1"); });
    await act(async () => { await rejected.current.confirm(); });
    assert.equal(rejected.actions.length, 1);
    await act(async () => { await rejected.current.confirm(); });
    assert.equal(rejected.actions.length, 2, "only an explicit second confirm retries after a rejected request");
  } finally {
    rejected.close();
  }
});

test("a stale request failure cannot clear a newer scope lock or replay the request", async () => {
  let rejectOld;
  let requestCount = 0;
  const draft = renderDraft({ onAction: async () => {
    requestCount += 1;
    if (requestCount === 1) return await new Promise((resolve) => { rejectOld = resolve; });
    return true;
  } });
  try {
    act(() => { draft.current.toggleKey("hand:0"); });
    let oldRequest;
    act(() => { oldRequest = draft.current.confirm(); });
    assert.equal(requestCount, 1);

    const nextScope = scope({ targetId: "p3" });
    const nextTarget = target({ id: "p3", equipmentCardIds: ["weapon-3"], judgementCardIds: [] });
    const nextAction = action({ targetCardSelection: { targetId: "p3", eligibleKeys: ["weapon-3"] } });
    draft.update({
      scope: nextScope,
      target: nextTarget,
      currentAction: nextAction,
      eligibleKeys: ["weapon-3"],
      availabilityIdentity: "p3|2|weapon-3",
      eligibilityIdentity: "revision-1|p3|weapon-3",
    });
    await draft.settleEffects();
    assert.equal(draft.current.selection, null, "target change clears the old choice");
    assert.equal(requestCount, 1, "scope change does not auto replay the old selection");

    act(() => { draft.current.toggleKey("weapon-3"); });
    await act(async () => { await draft.current.confirm(); });
    assert.equal(requestCount, 2);

    await act(async () => { rejectOld(false); await oldRequest; });
    assert.equal(await draft.current.confirm(), false, "the old failure did not clear the accepted newer lock");
    assert.equal(requestCount, 2);
  } finally {
    draft.close();
  }
});

test("viewer, actor, target, action kind, and legal-action changes fail closed", async () => {
  const draft = renderDraft();
  try {
    act(() => { draft.current.toggleKey("hand:0"); });
    draft.update({ scope: scope({ viewerId: "p3" }) });
    assert.equal(draft.current.selection, null, "a new viewer cannot read the prior viewer's pending selection");
    assert.equal(draft.current.toggleKey("hand:0"), false, "a viewer/actor mismatch cannot select");
    await draft.settleEffects();
    assert.equal(draft.current.selection, null);

    draft.update({ scope: scope({ actorId: "p3" }), currentAction: action({ actorId: "p3" }) });
    assert.equal(draft.current.toggleKey("hand:0"), false, "a different action actor cannot select for this viewer");
    draft.update({ scope: scope({ actionKind: "response" }), currentAction: action({ kind: "response" }) });
    assert.equal(draft.current.toggleKey("hand:0"), false, "a non-target-card action cannot select");
    draft.update({ currentAction: action({ legalActions: [] }) });
    assert.equal(draft.current.toggleKey("hand:0"), false, "the action must still authorize choose_target_card");
    assert.equal(draft.actions.length, 0);
  } finally {
    draft.close();
  }
});

test("GameRoom consumes the hook and retires only pending-picker inline owners", () => {
  assert.match(gameRoomSource, /useTargetCardDraft\(/);
  assert.match(gameRoomSource, /onToggle: targetCardDraft\.toggleKey/);
  assert.match(gameRoomSource, /targetCardDraft\.submitKeys\(pendingTargetCardSelectedKeys\)/);
  assert.match(gameRoomSource, /targetCardDraft\.clearIndex\(\)/);
  assert.match(gameRoomSource, /targetCardDraft\.clearSelection\(\)/);
  assert.match(gameRoomSource, /targetCardDraft\.selectedKeys/);
  assert.match(hookSource, /const targetCardIndex = selection\?\.zone === "hand"/);
  assert.match(hookSource, /const targetCardZone = selection\?\.zone/);
  assert.match(hookSource, /const targetCardId = selection && selection\.zone/);
  assert.doesNotMatch(gameRoomSource, /useState<number \| null>\(null\).*targetCardIndex/s);
  assert.doesNotMatch(gameRoomSource, /targetCardSubmissionRef/);
  assert.doesNotMatch(gameRoomSource, /const (?:clearPendingTargetCardSelection|togglePendingTargetCardSelection|confirmPendingTargetCard|submitPendingTargetCardPicker)\s*=/);
  assert.match(gameRoomSource, /targetCardPickerDraftScopeRef/);
  assert.match(gameRoomSource, /targetCardPickerSubmissionRef/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import {
  useCardDetailsCloseCallbacks,
  useCardDetailsReturnFocusRefs,
  useCardDetailsState,
  useHeroDetailsCallbacks,
  useHeroDetailsScopeResetEffect,
  useHeroDetailsState,
  useInvalidCardDetailsSourceEffect,
  useLocalDetailsEscapeEffect,
  useNestedInspectorCardDetailDismissRef,
  useOpenCardDetailsCallback,
  useOpponentInspectionCallbacks,
  useOpponentInspectionState,
} from "../app/interaction/use-local-details-controller.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const pageSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
const controllerSource = readFileSync(new URL("../app/interaction/use-local-details-controller.ts", import.meta.url), "utf8");
const interactionStageSource = readFileSync(new URL("../app/components/game/interaction-stage.tsx", import.meta.url), "utf8");

function installWindow() {
  const originalWindow = globalThis.window;
  const listeners = new Map();
  const timers = new Map();
  const focusCalls = [];
  let nextTimerId = 1;
  globalThis.window = {
    requestAnimationFrame(callback) { callback(); return 1; },
    setTimeout(callback) { const id = nextTimerId++; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type, listener) { if (listeners.get(type) === listener) listeners.delete(type); },
  };
  return {
    listeners,
    timers,
    focusCalls,
    fireWindowTimers() { for (const [id, callback] of [...timers]) { timers.delete(id); callback(); } },
    restore() {
      if (originalWindow === undefined) delete globalThis.window;
      else globalThis.window = originalWindow;
    },
  };
}

function triggerNode(id, environment, connected = true, equipmentId = null) {
  return {
    id,
    isConnected: connected,
    focus(options) { environment.focusCalls.push({ id, options }); },
    closest() { return equipmentId ? { dataset: { equipmentId } } : null; },
  };
}

function createProbe(initialInput) {
  let input = initialInput;
  const latest = { current: null };
  function Probe() {
    const [expandedOpponentId, setExpandedOpponentId] = useOpponentInspectionState();
    const cardState = useCardDetailsState();
    const [infoHero, setInfoHero] = useHeroDetailsState();
    const { cardInfoReturnFocusRef, heroInfoReturnFocusRef } = useCardDetailsReturnFocusRefs();
    const { closeCardDetails, closePrivateHandDetails } = useCardDetailsCloseCallbacks({
      cardInfoReturnFocusRef,
      setInfoCardEquipmentSourceId: cardState.setInfoCardEquipmentSourceId,
      setInfoCardSourceIdentity: cardState.setInfoCardSourceIdentity,
      setInfoCard: cardState.setInfoCard,
    });
    const openCardDetails = useOpenCardDetailsCallback({
      roomCode: input.roomCode,
      viewerId: input.viewerId,
      actionRevision: input.actionRevision,
      currentActionIdentity: input.currentActionIdentity,
      isMyAction: input.isMyAction,
      deckReorderAuthorized: input.deckReorderAuthorized,
      deckReorderCardIds: input.deckReorderCardIds,
      infoCard: cardState.infoCard,
      infoCardContext: cardState.infoCardContext,
      infoCardSourceAvailable: input.infoCardSourceAvailable,
      cardInfoReturnFocusRef,
      heroInfoReturnFocusRef,
      setInfoCardEquipmentSourceId: cardState.setInfoCardEquipmentSourceId,
      setInfoCardSourceIdentity: cardState.setInfoCardSourceIdentity,
      setInfoCardContext: cardState.setInfoCardContext,
      setInfoHero,
      setInfoCard: cardState.setInfoCard,
      closeCardDetails,
    });
    const { closeHeroDetails, openHeroDetails } = useHeroDetailsCallbacks({
      heroInfoReturnFocusRef,
      cardInfoReturnFocusRef,
      infoHero,
      setInfoHero,
      setInfoCardEquipmentSourceId: cardState.setInfoCardEquipmentSourceId,
      setInfoCardSourceIdentity: cardState.setInfoCardSourceIdentity,
      setInfoCard: cardState.setInfoCard,
    });
    const opponent = useOpponentInspectionCallbacks({ expandedOpponentId, setExpandedOpponentId });
    const nestedInspectorCardDetailDismissRef = useNestedInspectorCardDetailDismissRef();
    useInvalidCardDetailsSourceEffect({ infoCardSourceAvailable: input.infoCardSourceAvailable, closeCardDetails });
    useLocalDetailsEscapeEffect({
      visibleInfoCard: input.infoCardSourceAvailable ? cardState.infoCard : null,
      infoHero,
      expandedOpponentId,
      closeCardDetails,
      closeHeroDetails,
      nestedInspectorCardDetailDismissRef,
      closeOpponentInspection: opponent.closeOpponentInspection,
    });
    useHeroDetailsScopeResetEffect({
      roomCode: input.roomCode,
      viewerId: input.viewerId,
      heroInfoReturnFocusRef,
      setInfoHero,
    });
    latest.current = {
      ...cardState,
      expandedOpponentId,
      infoHero,
      cardInfoReturnFocusRef,
      heroInfoReturnFocusRef,
      closeCardDetails,
      closePrivateHandDetails,
      openCardDetails,
      closeHeroDetails,
      openHeroDetails,
      ...opponent,
      nestedInspectorCardDetailDismissRef,
    };
    return null;
  }
  let renderer;
  act(() => { renderer = TestRenderer.create(React.createElement(Probe)); });
  return {
    latest,
    update(nextInput) {
      input = { ...input, ...nextInput };
      act(() => renderer.update(React.createElement(Probe)));
    },
    unmount() { act(() => renderer.unmount()); },
  };
}

function baseInput(overrides = {}) {
  return {
    roomCode: "ROOM-A",
    viewerId: "viewer-a",
    actionRevision: "revision-a",
    currentActionIdentity: { kind: "deck_reorder" },
    isMyAction: true,
    deckReorderAuthorized: true,
    deckReorderCardIds: [{ id: "deck-card" }],
    infoCardSourceAvailable: false,
    ...overrides,
  };
}

test("deck reorder details require the current authorized physical card and same-card toggle closes", () => {
  const environment = installWindow();
  const probe = createProbe(baseInput());
  const card = { id: "deck-card", kind: "Attack", suit: "♠", rank: "A" };
  const trigger = triggerNode("deck-trigger", environment);
  try {
    const originalOpenCallback = probe.latest.current.openCardDetails;
    probe.update({ unrelatedRenderToken: "stable-action" });
    assert.equal(probe.latest.current.openCardDetails, originalOpenCallback,
      "unrelated renders preserve the original action/scope callback identity");
    act(() => probe.latest.current.openCardDetails(card, "private-deck-reorder", trigger));
    assert.equal(probe.latest.current.infoCard?.id, "deck-card");
    assert.deepEqual(probe.latest.current.infoCardSourceIdentity, {
      roomCode: "ROOM-A", viewerId: "viewer-a", actionRevision: "revision-a",
    });

    probe.update({ infoCardSourceAvailable: true });
    act(() => probe.latest.current.openCardDetails(card, "private-deck-reorder", trigger));
    assert.equal(probe.latest.current.infoCard, null, "opening the same current source toggles details closed");
    assert.equal(probe.latest.current.infoCardSourceIdentity, null);

    probe.update({ deckReorderAuthorized: false, actionRevision: "revision-b", currentActionIdentity: { kind: "turn" } });
    act(() => probe.latest.current.openCardDetails(card, "private-deck-reorder", trigger));
    assert.equal(probe.latest.current.infoCard, null, "expired authorization fails closed");

    probe.update({ deckReorderAuthorized: true, deckReorderCardIds: [{ id: "other-card" }] });
    act(() => probe.latest.current.openCardDetails(card, "private-deck-reorder", trigger));
    assert.equal(probe.latest.current.infoCard, null, "a card outside the authorized reorder source cannot open");
  } finally {
    probe.unmount();
    environment.restore();
  }
});

test("lost Hand or Equipment source closes without restoring stale focus; connected triggers restore focus", () => {
  const environment = installWindow();
  const probe = createProbe(baseInput({ infoCardSourceAvailable: true }));
  const card = { id: "hand-card", kind: "Dodge", suit: "♥", rank: "2" };
  const trigger = triggerNode("hand-trigger", environment);
  try {
    act(() => probe.latest.current.openCardDetails(card, "private-hand", trigger));
    assert.equal(probe.latest.current.infoCard?.id, "hand-card");
    probe.update({ infoCardSourceAvailable: false });
    act(() => environment.fireWindowTimers());
    assert.equal(probe.latest.current.infoCard, null, "source loss closes the private preview");
    assert.deepEqual(environment.focusCalls, [], "source loss never restores focus to a stale private control");

    probe.update({ infoCardSourceAvailable: true });
    act(() => probe.latest.current.openCardDetails(card, "private-hand", trigger));
    act(() => probe.latest.current.closeCardDetails());
    assert.deepEqual(environment.focusCalls, [{ id: "hand-trigger", options: { preventScroll: true } }]);

    const removedTrigger = triggerNode("removed-trigger", environment, false);
    act(() => probe.latest.current.openCardDetails(card, "private-hand", removedTrigger));
    act(() => probe.latest.current.closeCardDetails());
    assert.equal(environment.focusCalls.length, 1, "a detached trigger cannot receive focus");

    const equipmentTrigger = triggerNode("equipment-trigger", environment, true, "weapon-source");
    act(() => probe.latest.current.openCardDetails(card, "public-zone", equipmentTrigger));
    assert.equal(probe.latest.current.infoCardEquipmentSourceId, "weapon-source");
    probe.update({ infoCardSourceAvailable: false });
    act(() => environment.fireWindowTimers());
    assert.equal(probe.latest.current.infoCard, null, "lost Equipment membership closes the related card details");
    assert.equal(probe.latest.current.infoCardEquipmentSourceId, null);
  } finally {
    probe.unmount();
    environment.restore();
  }
});

test("nested Inspector Escape precedes closing the public inspection; Hero scope reset clears focus identity", async () => {
  const environment = installWindow();
  const probe = createProbe(baseInput());
  const inspectorTrigger = triggerNode("inspector-trigger", environment);
  const heroTrigger = triggerNode("hero-trigger", environment);
  const hero = { id: "hero-a", name: "Hero", faction: "Wei", hp: 4, ability: "Public" };
  try {
    act(() => probe.latest.current.openOpponentInspection("opponent-a", inspectorTrigger));
    let nestedDismissals = 0;
    probe.latest.current.nestedInspectorCardDetailDismissRef.current = () => { nestedDismissals += 1; return true; };
    const keydown = environment.listeners.get("keydown");
    assert.ok(keydown, "active Inspector installs its Escape listener");
    act(() => keydown({ key: "Escape" }));
    assert.equal(nestedDismissals, 1);
    assert.equal(probe.latest.current.expandedOpponentId, "opponent-a", "nested details dismiss before the Inspector");

    probe.latest.current.nestedInspectorCardDetailDismissRef.current = () => false;
    act(() => environment.listeners.get("keydown")({ key: "Escape" }));
    assert.equal(probe.latest.current.expandedOpponentId, null);
    assert.deepEqual(environment.focusCalls[0], { id: "inspector-trigger", options: { preventScroll: true } });

    act(() => probe.latest.current.openHeroDetails(hero, heroTrigger));
    assert.equal(probe.latest.current.infoHero?.id, "hero-a");
    assert.equal(probe.latest.current.heroInfoReturnFocusRef.current, heroTrigger);
    probe.update({ roomCode: "ROOM-B" });
    assert.equal(probe.latest.current.heroInfoReturnFocusRef.current, null, "scope change drops the old focus identity immediately");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 2)); });
    assert.equal(probe.latest.current.infoHero, null, "scope change retires the previous Hero detail");

    act(() => probe.latest.current.openHeroDetails(hero, heroTrigger));
    probe.update({ viewerId: "viewer-b" });
    assert.equal(probe.latest.current.heroInfoReturnFocusRef.current, null, "viewer change drops the previous viewer focus identity");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 2)); });
    assert.equal(probe.latest.current.infoHero, null, "viewer change retires the previous viewer Hero detail");
  } finally {
    probe.unmount();
    environment.restore();
  }
});

test("GameRoom retains mixed scope reset and source projection while the extracted leaves stay page-independent", () => {
  assert.match(pageSource, /const infoCardSourceAvailable = !infoCard[\s\S]*room\.myHand\.some[\s\S]*equipmentCards\.some/);
  assert.match(pageSource, /const gamePreviewScopeRef = useRef\(\{ roomCode: room\.code, viewerId: room\.meId \}\);[\s\S]*setTriggerSelectedKeys\(\[\]\);[\s\S]*setTriggerChoice\(""\);[\s\S]*triggerChoiceSubmissionRef\.current = "";[\s\S]*opponentInspectionReturnFocusRef\.current = null;[\s\S]*setExpandedOpponentId\(null\)/);
  assert.doesNotMatch(controllerSource, /\bRoom\b|\bCurrentAction\b|from ["'][^"']*page(?:\.tsx)?["']/);
  assert.match(interactionStageSource, /buildDyingHandoffView\(stage\)/);
  assert.match(interactionStageSource, /key=\{inspectPlayer\.id\}/);
  assert.doesNotMatch(interactionStageSource, /from ["'][^"']*page(?:\.tsx)?["']/);
});

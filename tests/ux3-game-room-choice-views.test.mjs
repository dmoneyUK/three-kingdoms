import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CombinedChoiceView,
  EndTurnConfirmationView,
  HarvestChoiceView,
  TargetCardChoiceView,
} from "../app/components/game/choices/game-room-choice-views.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const pageSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const viewSource = readFileSync(new URL("../app/components/game/choices/game-room-choice-views.tsx", import.meta.url), "utf8");
const concealedFaceId = "must-never-render-private-hand-face";
const publicEquipment = { id: "public-frost-sword", kind: "FrostSword", suit: "♣", rank: "5" };
const publicHarvestFace = { id: "public-harvest-attack", kind: "Attack", suit: "♠", rank: "8" };

function harvestPanel(mode = "actor-select", overrides = {}) {
  const common = {
    title: "Bumper Harvest",
    instruction: "Choose one revealed card",
    accessibilityLabel: "Your Bumper Harvest choice",
    rowAccessibilityLabel: "Public revealed Harvest cards",
    choices: [{
      type: "public-card",
      publicCardFace: publicHarvestFace,
      cardName: "Attack",
      state: "available",
      accessibleLabel: "Attack, available",
      statusLabel: "Available",
    }],
    onInfo: () => {},
  };
  return mode === "actor-select"
    ? {
      ...common,
      mode,
      selectionCount: "Choose 1 card",
      confirmDisabled: false,
      onToggle: () => {},
      onConfirm: () => {},
      ...overrides,
    }
    : { ...common, mode, ...overrides };
}

function targetPanel(overrides = {}) {
  return {
    mode: "actor-target-select",
    title: "FROST SWORD",
    instruction: "Choose one card",
    accessibilityLabel: "Frost Sword target card selection",
    publicTarget: { handCount: 3, equipmentCards: [publicEquipment], judgementCards: [] },
    zones: [
      {
        id: "hand",
        title: "HAND 3",
        accessibleName: "Hand",
        choices: [0, 1, 2].map((position) => ({
          type: "concealed-position",
          opaqueKey: "hand:" + position,
          accessibleLabel: "Choose hidden Hand position " + (position + 1),
          position,
          state: position === 1 ? "selected" : "available",
        })),
      },
      {
        id: "equipment",
        title: "EQUIPMENT",
        accessibleName: "Equipment",
        choices: [{
          type: "public-card",
          eligibleKey: publicEquipment.id,
          publicCardFace: publicEquipment,
          cardName: "Frost Sword",
          accessibleLabel: "Equipment: Frost Sword",
          state: "available",
        }],
      },
    ],
    selectionCount: "1 / 2 selected",
    confirmAccessibleLabel: "Confirm Frost Sword selection",
    disabled: false,
    confirmDisabled: false,
    onToggle: () => {},
    onConfirm: () => {},
    onInfo: () => {},
    ...overrides,
  };
}

function combinedProps(overrides = {}) {
  const originalPayload = { providerId: "fanjian", choice: "♠", cardKeys: ["hand:1"] };
  const calls = { suits: [], toggles: [], commands: [] };
  const panelProps = {
    mode: "actor-target-select",
    title: "SOWING DISTRUST",
    instruction: "Choose a suit and one hidden card.",
    accessibilityLabel: "Sowing Distrust combined choice",
    publicTarget: { handCount: 2, equipmentCards: [], judgementCards: [] },
    zones: [{
      id: "hand",
      title: "HAND 2",
      accessibleName: "Hand · 2 cards",
      choices: [0, 1].map((position) => ({
        type: "concealed-position",
        opaqueKey: "hand:" + position,
        accessibleLabel: "Choose hidden Hand position " + (position + 1),
        position,
        state: position === 1 ? "selected" : "available",
      })),
    }],
    handCountHeading: "Hand (2)",
    selectionCount: "",
    confirmAccessibleLabel: "Confirm Sowing Distrust selection",
    disabled: false,
    confirmDisabled: true,
    onToggle: (key) => calls.toggles.push(key),
    onConfirm: () => calls.commands.push(originalPayload),
    onInfo: () => {},
    ...overrides.panelProps,
  };
  return {
    element: React.createElement(CombinedChoiceView, {
      stageKey: "revision-3:fanjian:viewer",
      stageRef: null,
      actorId: "viewer",
      actionRevision: "revision-3",
      top: 120,
      insets: { left: 12, right: 13, width: 300 },
      maxHeight: 410,
      ready: false,
      suitOptions: [{ id: "♠", label: "♠ Spade" }, { id: "♥", label: "♥ Heart" }],
      selectedSuit: "♠",
      onSelectSuit: (suit) => calls.suits.push(suit),
      panelProps,
      ...overrides,
    }),
    calls,
    originalPayload,
  };
}

test("Harvest view retains its single stage root, keys, actor metadata, and read-only mode", () => {
  const actorMarkup = renderToStaticMarkup(React.createElement(HarvestChoiceView, {
    stageKey: "harvest-reveal-7",
    stageRef: null,
    canChoose: true,
    actorId: "viewer",
    actionRevision: 18,
    rootEventId: "harvest-root",
    revealEventId: "harvest-reveal-7",
    accessibilityLabel: "Bumper Harvest revealed cards",
    top: 123,
    insets: { left: 8, right: 9 },
    panelProps: harvestPanel(),
  }));
  assert.ok(actorMarkup.startsWith("<div "), "the extracted view adds no wrapper around the original stage");
  assert.ok(actorMarkup.includes('data-harvest-actor="viewer"'));
  assert.ok(actorMarkup.includes('data-harvest-choice-authorized="true"'));
  assert.ok(actorMarkup.includes('data-harvest-choice-action-revision="18"'));
  assert.ok(actorMarkup.includes('data-harvest-root-event-id="harvest-root"'));
  assert.ok(actorMarkup.includes('data-harvest-panel-top="123"'));
  assert.ok(actorMarkup.includes('class="battlefield-choice-stage game-event-stage harvest-choice-stage"'));
  assert.ok(actorMarkup.includes('style="align-items:start;top:123px;left:8px;right:9px"'));
  assert.ok(actorMarkup.includes('aria-label="Confirm Bumper Harvest choice"'));
  assert.ok(viewSource.includes("key={stageKey}"));

  const readonlyMarkup = renderToStaticMarkup(React.createElement(HarvestChoiceView, {
    stageKey: "harvest-readonly",
    stageRef: null,
    canChoose: false,
    actorId: "viewer",
    accessibilityLabel: "Bumper Harvest public cards",
    top: null,
    insets: null,
    panelProps: harvestPanel("public-readonly"),
  }));
  assert.ok(readonlyMarkup.includes('data-harvest-readonly="true"'));
  assert.ok(readonlyMarkup.includes('data-harvest-choice-authorized="false"'));
  assert.ok(readonlyMarkup.includes('data-choice-mode="public-readonly"'));
  assert.ok(!readonlyMarkup.includes("harvest-card-select"));
  assert.ok(!readonlyMarkup.includes("data-pool-action=\"confirm\""));
});

test("combined Fanjian view keeps concealed positions and blocks commit until the projected gate opens", () => {
  const fixture = combinedProps();
  const html = renderToStaticMarkup(fixture.element);
  assert.ok(html.includes('data-fanjian-combined-choice="true"'));
  assert.ok(html.includes('data-fanjian-choice-actor="viewer"'));
  assert.ok(html.includes('data-fanjian-choice-action-revision="revision-3"'));
  assert.ok(html.includes('data-target-card-pool-ready="false"'));
  assert.ok(html.includes('aria-hidden="true"'));
  assert.ok(html.includes('--fanjian-combined-max-height:410px'));
  assert.equal(html.split("card-pool-panel__target-public-position").length - 1, 2);
  assert.ok(!html.includes(concealedFaceId));
  assert.ok(html.includes('aria-label="Spade"'));
  assert.ok(html.includes('aria-label="Choose hidden Hand position 2"'));
  assert.ok(html.includes('aria-label="Confirm Sowing Distrust selection" disabled=""'));

  let renderer;
  act(() => { renderer = TestRenderer.create(fixture.element); });
  try {
    const suit = renderer.root.find((node) => node.type === "button" && node.props["aria-label"] === "Spade");
    const hiddenPosition = renderer.root.find((node) => node.type === "button" && node.props["aria-label"] === "Choose hidden Hand position 2");
    act(() => { suit.props.onClick(); hiddenPosition.props.onClick(); });
    assert.deepEqual(fixture.calls.suits, ["♠"]);
    assert.deepEqual(fixture.calls.toggles, ["hand:1"]);
    assert.deepEqual(fixture.calls.commands, [], "draft selection does not submit before GameRoom's existing commit gate");

    const enabledElement = React.cloneElement(fixture.element, {
      panelProps: { ...fixture.element.props.panelProps, confirmDisabled: false },
    });
    act(() => { renderer.update(enabledElement); });
    const confirm = renderer.root.find((node) => node.type === "button" && node.props["aria-label"] === "Confirm Sowing Distrust selection");
    assert.equal(confirm.props.disabled, false);
    act(() => { confirm.props.onClick(); });
    assert.equal(fixture.calls.commands.length, 1);
    assert.equal(fixture.calls.commands[0], fixture.originalPayload, "the leaf forwards the original command payload unchanged");
  } finally {
    act(() => renderer.unmount());
  }
});

test("unified target view renders public target facts without hidden identities and forwards one unchanged submit", () => {
  const payload = ["hand:1"];
  const submissions = [];
  const props = {
    "aria-hidden": false,
    "data-target-card-pool-layout": "central",
    stageKey: "revision-8:target-player",
    stageRef: null,
    actorId: "viewer",
    targetId: "target-player",
    actionRevision: "revision-8",
    accessibilityLabel: "Frost Sword target card selection",
    top: 140,
    insets: { left: 20, right: 24, width: 280 },
    rootCardOverlap: true,
    rootEventId: "public-root-event",
    mergeMiss: "target",
    ready: true,
    panelProps: targetPanel({
      onConfirm: () => submissions.push(payload),
    }),
  };
  const element = React.createElement(TargetCardChoiceView, props);
  const html = renderToStaticMarkup(element);
  assert.ok(html.includes('data-target-card-choice-actor="viewer"'));
  assert.ok(html.includes('data-target-card-choice-target="target-player"'));
  assert.ok(html.includes('data-target-card-pool-root-overlap="true"'));
  assert.ok(html.includes('data-target-card-pool-root-event-id="public-root-event"'));
  assert.ok(html.includes('data-target-card-pool-merge-miss="target"'));
  assert.ok(html.includes('data-target-card-pool-ready="true"'));
  assert.ok(html.includes('style="top:140px;left:20px;right:auto;width:280px"'));
  assert.equal(html.split("card-pool-panel__target-public-position").length - 1, 3);
  assert.ok(!html.includes(concealedFaceId));
  assert.ok(html.includes('aria-label="Confirm Frost Sword selection"'));

  let renderer;
  act(() => { renderer = TestRenderer.create(element); });
  try {
    const targetPositions = renderer.root.findAll((node) => node.type === "button" && node.props.className?.includes("card-pool-panel__target-select"));
    assert.equal(targetPositions.length, 3);
    act(() => { renderer.root.find((node) => node.type === "button" && node.props["aria-label"] === "Equipment (1)").props.onClick(); });
    assert.ok(JSON.stringify(renderer.toJSON()).includes("public-frost-sword"));
    const confirm = renderer.root.find((node) => node.type === "button" && node.props["aria-label"] === "Confirm Frost Sword selection");
    act(() => { confirm.props.onClick(); });
    assert.equal(submissions.length, 1);
    assert.equal(submissions[0], payload, "submitKeys receives the existing selected-key payload unchanged");

    const blocked = renderToStaticMarkup(React.createElement(TargetCardChoiceView, {
      ...props,
      panelProps: targetPanel({ disabled: true, confirmDisabled: true }),
    }));
    const disabledButtonMarkup = (label) => {
      const labelOffset = blocked.indexOf('aria-label="' + label + '"');
      const start = blocked.lastIndexOf("<button", labelOffset);
      const end = blocked.indexOf(">", labelOffset);
      assert.ok(start >= 0 && end > start, "the expected button is rendered");
      return blocked.slice(start, end);
    };
    assert.ok(disabledButtonMarkup("Choose hidden Hand position 1").includes('disabled=""'));
    assert.ok(disabledButtonMarkup("Confirm Frost Sword selection").includes('disabled=""'));
  } finally {
    act(() => renderer.unmount());
  }
});

test("End Turn view separates Cancel from Confirm and leaves Escape and authorization in GameRoom", () => {
  const actions = [];
  const html = renderToStaticMarkup(React.createElement(EndTurnConfirmationView, {
    ready: false,
    commitBlockReason: "pending-journey",
    confirmDisabled: true,
    submitting: true,
    cancelButtonRef: null,
    onCancel: () => actions.push("cancel"),
    onConfirmPointerDown: () => actions.push("pointer"),
    onConfirm: () => actions.push("end_turn"),
  }));
  assert.ok(html.includes('data-end-turn-confirmation-ready="false"'));
  assert.ok(html.includes('data-end-turn-confirmation-placement="fixed-foreground"'));
  assert.ok(html.includes('role="dialog" aria-modal="false" aria-labelledby="end-turn-confirmation-title"'));
  assert.ok(html.includes('class="end end-turn-confirmation__cancel" disabled=""'));
  assert.ok(html.includes('data-next-operation-commit-block-reason="pending-journey"'));
  assert.ok(html.includes('class="primary end-turn-confirmation__confirm" data-next-operation-commit-block-reason="pending-journey" disabled=""'));

  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(EndTurnConfirmationView, {
      ready: true,
      confirmDisabled: false,
      submitting: false,
      cancelButtonRef: null,
      onCancel: () => actions.push("cancel"),
      onConfirmPointerDown: () => actions.push("pointer"),
      onConfirm: () => actions.push("end_turn"),
    }));
  });
  try {
    act(() => { renderer.root.find((node) => node.type === "button" && node.children[0] === "Cancel").props.onClick(); });
    assert.deepEqual(actions, ["cancel"], "Cancel sends no command");
    act(() => {
      renderer.root.find((node) => node.type === "button" && node.children[0] === "Confirm End").props.onPointerDown();
      renderer.root.find((node) => node.type === "button" && node.children[0] === "Confirm End").props.onClick();
    });
    assert.deepEqual(actions, ["cancel", "pointer", "end_turn"], "Confirm preserves its one existing submission callback");
  } finally {
    act(() => renderer.unmount());
  }

  const gameRoom = pageSource.slice(pageSource.indexOf("export function GameRoom("));
  assert.ok(gameRoom.includes('if (event.key !== "Escape" || endTurnConfirmation.isSubmissionInFlight) return;'));
  assert.ok(gameRoom.includes("closeEndTurnConfirmation(true);"));
  assert.ok(gameRoom.includes("ordinaryTurnActionAuthorized(\"end_turn\")"));
  assert.ok(gameRoom.includes("runNextOperationCommit(\"end_turn\", nextOperationCommitExpectation"));
});

test("GameRoom keeps the four original guards, sibling order, placement owners, and PACE composition", () => {
  const gameRoom = pageSource.slice(pageSource.indexOf("export function GameRoom("));
  const start = gameRoom.indexOf("{harvestDisplay && <HarvestChoiceView");
  const end = gameRoom.indexOf("{targetCardPickerInModal &&", start);
  assert.ok(start >= 0 && end > start);
  const composition = gameRoom.slice(start, end);
  const order = [
    composition.indexOf("<HarvestChoiceView"),
    composition.indexOf("className=\"play-center\""),
    composition.indexOf("<CombinedChoiceView"),
    composition.indexOf("<TargetCardChoiceView"),
    composition.indexOf("<EndTurnConfirmationView"),
  ];
  assert.ok(order.every((index) => index >= 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(composition.includes("{combinedChoiceTriggerOption && combinedChoiceSelection && combinedChoicePoolTarget && combinedChoicePoolZones.length > 0 && <CombinedChoiceView"));
  assert.ok(composition.includes("{pendingTargetCardUsesUnifiedModal && pendingTargetCardPoolZones.length > 0 && pendingTargetCardSelectableSelection && pendingTargetCardSelectableTarget && pendingTargetCardPublicPool && room.pendingTargetCard && pendingTargetCardActionName && <TargetCardChoiceView"));
  assert.ok(composition.includes("{endTurnConfirmationIsCurrent && <EndTurnConfirmationView"));
  assert.ok(gameRoom.includes("const combinedChoicePlacement = useBattlefieldChoicePlacement("));
  assert.ok(gameRoom.includes("const pendingTargetCardPoolPlacement = useBattlefieldChoicePlacement("));
  assert.ok(gameRoom.includes("const endTurnCommitGate ="));
  assert.ok(composition.includes("submitCombinedChoice(triggerChoice, triggerSelectedKeys)"));
  assert.ok(composition.includes("targetCardDraft.submitKeys(pendingTargetCardSelectedKeys)"));
  assert.ok(composition.includes("aria-hidden={!pendingTargetCardPoolPlacement.ready}"));
  assert.ok(!viewSource.includes("useState("));
  assert.ok(!viewSource.includes("useEffect("));
  assert.ok(!viewSource.includes("document."));
  assert.ok(!viewSource.includes("window."));
  assert.ok(!viewSource.includes("from \"../../../page"));
});

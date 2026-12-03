import assert from "node:assert/strict";
import test from "node:test";
import React, { createRef } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { ConsoleActionExtras, ConsoleActionSlots, ConsoleGuidance } from "../app/components/game/console-view.tsx";
import { readFileSync } from "node:fs";

const consoleViewSource = readFileSync(new URL("../app/components/game/console-view.tsx", import.meta.url), "utf8");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

test("ConsoleGuidance preserves diagnostic attributes, copy order, menu slot, and empty Lust node", () => {
  const markup = renderToStaticMarkup(React.createElement(ConsoleGuidance, {
    decisionKind: "response",
    controlsVisible: true,
    decisionCoherent: true,
    primaryLabel: "Confirm",
    primaryEnabled: false,
    selectionCount: 1,
    localCancelVisible: true,
    authoritativeDeclineAvailable: true,
    sharedNegationWindow: false,
    responsePresentationReady: true,
    responseDecisionReady: false,
    presentationBusy: true,
    presentationBusyCauses: ["timer"],
    ordinaryTurnPlayAuthorized: false,
    activeEventTimerEventId: "event-1",
    activeEventTimerKind: "equipment",
    activeEquipmentJourneyClaimId: "claim-1",
    activeSkillSelectionBusy: false,
    networkBusy: true,
    nextOperationCommitBlockReason: "presentation-pending",
    pendingObligationCount: 2,
    lustLocalSelectionActive: false,
    statusVisible: true,
    statusCopy: { message: "YOUR RESPONSE" },
    instructionVisible: true,
    instructionCopy: { message: "Choose a card." },
    showLustOrder: true,
    lustCopy: null,
    daqiaoDeflectionSelectionActive: false,
    daqiaoDeflectionCardCount: 0,
    daqiaoDeflectionTargetCount: 0,
    showSelectionSummary: true,
    selectionSummary: "1 selected",
    systemMenu: React.createElement("nav", { "data-system-menu-slot": "true" }, "System menu"),
    invalidResponse: true,
  }));

  assert.match(markup, /^<div class="console-guidance" data-console-guidance="true"><div class="console-guidance-row"><div class="decision-status decision-status-active"/);
  assert.match(markup, /data-console-decision-kind="response"/);
  assert.match(markup, /data-console-primary-enabled="false"/);
  assert.match(markup, /data-console-active-event-timer-mode="equipment-arrival"/);
  assert.match(markup, /data-next-operation-pending-obligations="2"/);
  assert.match(markup, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.ok(markup.indexOf("YOUR RESPONSE") < markup.indexOf("Choose a card.") && markup.indexOf("Choose a card.") < markup.indexOf("1 selected"));
  assert.match(markup, /class="lust-order-guidance" data-testid="lust-order-guidance"><\/em>/);
  assert.ok(markup.indexOf("data-system-menu-slot") > markup.indexOf("class=\"decision-status"));
  assert.match(markup, /<p class="error" role="status">Waiting for the latest response state…<\/p>/);
});

test("ConsoleActionExtras keeps per-control order, disabled state, and named callbacks", () => {
  const calls = [];
  let tree;
  act(() => {
    tree = TestRenderer.create(React.createElement(ConsoleActionExtras, {
      inlineChoices: [{
        key: "choice-1", providerId: "provider-1", actionId: "choice-1", providerLabel: "Skill", label: "Choice", disabled: false,
        onClick: () => calls.push("choice"),
      }],
      triggerOptions: [
        { kind: "action", key: "trigger-1", label: "Trigger", disabled: false, onClick: () => calls.push("trigger") },
        { kind: "selection", key: "trigger-2", label: "Select trigger", active: true, description: "Choose trigger", disabled: true, providerId: "trigger-2", onClick: () => calls.push("trigger-selection") },
      ],
      responseOptions: [
        { kind: "action", key: "response-1", label: "Respond", disabled: false, busy: true, onClick: () => calls.push("response") },
        { kind: "selection", key: "response-2", label: "Select response", active: false, description: "Choose response", disabled: false, providerId: "response-2", onClick: () => calls.push("response-selection") },
      ],
      serpentSpear: { label: "Serpent Spear", active: false, disabled: false, title: "Use Serpent Spear", onClick: () => calls.push("serpent") },
    }));
  });
  const buttons = tree.root.findAllByType("button");
  assert.deepEqual(buttons.map((button) => button.children.join("")), ["Choice", "Use Trigger", "Select trigger", "Resolving…", "Select response", "Serpent Spear"]);
  assert.equal(buttons[0].props.type, "button");
  assert.equal(buttons[0].props["data-trigger-choice-action"], "choice-1");
  assert.equal(buttons[2].props.disabled, true);
  assert.equal(buttons[2].props["aria-pressed"], true);
  assert.equal(buttons[3].props.disabled, false);
  assert.equal(buttons[3].props.children, "Resolving…");
  assert.equal(buttons[5].props["data-serpent-spear-control"], "true");
  act(() => buttons[0].props.onClick());
  act(() => buttons[4].props.onClick());
  assert.deepEqual(calls, ["choice", "response-selection"]);
  act(() => tree.unmount());
});

test("ConsoleActionSlots keeps slot order, shared confirmation attributes, End ref, and callback", () => {
  const calls = [];
  const endTurnRef = createRef();
  let tree;
  act(() => {
    tree = TestRenderer.create(React.createElement(ConsoleActionSlots, {
      endTurnRef,
      borrowedSwordCancel: { disabled: false, label: "Cancel", onClick: () => calls.push("cancel") },
      sharedDyingPeach: { sharedDyingPeach: true, disabled: true, label: "Confirm", onClick: () => calls.push("shared-confirm") },
      rescueDecline: { className: "decline-skip", disabled: false, label: "Skip", onClick: () => calls.push("skip") },
      endTurn: {
        disabled: false,
        endTurnBlockReason: "ready",
        nextOperationCommitBlockReason: "presentation-pending",
        label: "End",
        onClick: () => calls.push("end-confirmation"),
      },
    }));
  });
  const buttons = tree.root.findAllByType("button");
  assert.deepEqual(buttons.map((button) => button.children.join("")), ["Cancel", "Confirm", "Skip", "End"]);
  assert.equal(buttons[1].props["data-shared-dying-peach-confirm"], "true");
  assert.equal(buttons[1].props.disabled, true);
  assert.equal(buttons[3].props.className, "end");
  assert.equal(buttons[3].props["data-end-turn-block-reason"], "ready");
  assert.equal(buttons[3].props["data-next-operation-commit-block-reason"], "presentation-pending");
  assert.match(consoleViewSource, /<button ref=\{endTurnRef\} className="end"/, "the End control forwards the external confirmation ref unchanged");
  act(() => buttons[0].props.onClick());
  act(() => buttons[3].props.onClick());
  assert.deepEqual(calls, ["cancel", "end-confirmation"]);
  act(() => tree.unmount());
});

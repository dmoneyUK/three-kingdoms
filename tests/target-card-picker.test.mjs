import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { TargetCardPicker } from "../app/components/game/choices/target-card-picker.tsx";

const gameRoomSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
const pickerSource = readFileSync(new URL("../app/components/game/choices/target-card-picker.tsx", import.meta.url), "utf8");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const equipment = { id: "public-equipment-1", kind: "ZhugeCrossbow", suit: "♣", rank: "A" };
const judgement = { id: "public-judgement-1", kind: "Lightning", suit: "♠", rank: "2" };
const privateHandCardId = "private-hand-card-must-never-render";

function pickerProps(overrides = {}) {
  return {
    option: { label: "Use Burning Bridges" },
    selection: { targetId: "p2", min: 1, max: 2, eligibleKeys: ["hand:0", equipment.id, judgement.id] },
    target: {
      id: "p2", name: "Target", alive: true, handCount: 1,
      equipmentCards: [equipment], judgementCards: [judgement],
      handCards: [{ id: privateHandCardId, kind: "Peach", suit: "♥", rank: "3" }],
    },
    selectedKeys: [equipment.id, "stale-selection"],
    disabled: false,
    canDecline: true,
    showCancel: true,
    allowPublicCardInfo: true,
    error: "",
    onToggle: () => {},
    onUse: () => {},
    onCancel: () => {},
    onDecline: () => {},
    onInfoCard: () => {},
    ...overrides,
  };
}

test("GameRoom wires the extracted picker and retires its old presentation definitions", () => {
  assert.match(gameRoomSource, /from "\.\/choices\/target-card-picker"/);
  assert.match(gameRoomSource, /<TargetCardPicker\b/);
  assert.doesNotMatch(gameRoomSource, /function (?:TargetCardPicker|TriggerTargetCardPool|RetaliationCardPool|publicTargetCardPoolZones)\s*\(/);
  assert.match(pickerSource, /export function TargetCardPicker\s*\(/);
  assert.match(pickerSource, /function TriggerTargetCardPool\s*\(/);
  assert.match(pickerSource, /function RetaliationCardPool\s*\(/);
  assert.match(pickerSource, /function publicTargetCardPoolZones\s*\(/);
  assert.doesNotMatch(pickerSource, /from ["'][^"']*page(?:\.tsx)?["']/);
});

test("the real picker keeps hand choices opaque and preserves public-card selection and decision callbacks", () => {
  const calls = { toggles: [], uses: [], cancels: 0, declines: 0, infos: [] };
  const props = pickerProps({
    onToggle: (key) => calls.toggles.push(key),
    onUse: (keys) => calls.uses.push(keys),
    onCancel: () => { calls.cancels += 1; },
    onDecline: () => { calls.declines += 1; },
    onInfoCard: (card, trigger) => calls.infos.push({ card, trigger }),
  });
  const markup = renderToStaticMarkup(React.createElement(TargetCardPicker, props));

  assert.match(markup, /Hidden hand card 1/);
  assert.doesNotMatch(markup, /private-hand-card-must-never-render|hand:0/);
  assert.match(markup, new RegExp(`data-public-card-picker-item="${equipment.id}"`));
  assert.match(markup, new RegExp(`data-public-card-picker-item="${judgement.id}"`));
  assert.match(markup, /Equipment: Zhuge Crossbow/);
  assert.match(markup, /Judgement: Lightning/);

  let renderer;
  act(() => { renderer = TestRenderer.create(React.createElement(TargetCardPicker, props)); });
  try {
    const buttons = renderer.root.findAll((node) => node.type === "button");
    const handButton = buttons.find((node) => node.props["data-target-card-zone"] === "hand-position");
    const equipmentButton = buttons.find((node) => node.props["data-target-card-zone"] === "equipment");
    const judgementButton = buttons.find((node) => node.props["data-target-card-zone"] === "judgement");
    assert.ok(handButton);
    assert.ok(equipmentButton);
    assert.ok(judgementButton);
    act(() => handButton.props.onClick());
    act(() => equipmentButton.props.onClick());
    act(() => judgementButton.props.onClick());
    assert.deepEqual(calls.toggles, ["hand:0", equipment.id, judgement.id]);

    const infoButton = buttons.find((node) => node.props.className === "target-card-picker-info");
    assert.ok(infoButton);
    const trigger = {};
    act(() => infoButton.props.onClick({ stopPropagation() {}, currentTarget: trigger }));
    assert.equal(calls.infos[0].card, equipment);
    assert.equal(calls.infos[0].trigger, trigger);

    act(() => renderer.root.findByProps({ "aria-label": "Cancel Burning Bridges selection" }).props.onClick());
    act(() => renderer.root.findByProps({ "aria-label": "Skip Burning Bridges" }).props.onClick());
    act(() => renderer.root.findByProps({ "aria-label": "Confirm Burning Bridges selection" }).props.onClick());
    assert.equal(calls.cancels, 1);
    assert.equal(calls.declines, 1);
    assert.deepEqual(calls.uses, [[equipment.id]], "confirm submits only current eligible public identities");
  } finally {
    act(() => renderer.unmount());
  }
});

test("Retaliation's real target pool uses the shared anonymous card-back leaf", () => {
  let renderer;
  const props = pickerProps({
    option: { effectId: "sima_yi_fankui", label: "Retaliation" },
    compact: true,
    selection: { targetId: "p2", min: 1, max: 1, eligibleKeys: ["hand:0"] },
    selectedKeys: [],
  });
  act(() => { renderer = TestRenderer.create(React.createElement(TargetCardPicker, props)); });
  try {
    const concealedBacks = renderer.root.findAll((node) => node.props.className === "concealed-card-back card-pool-panel__target-public-back");
    assert.equal(concealedBacks.length, 1);
    assert.equal(concealedBacks[0].type, "i");
    assert.equal(concealedBacks[0].props["aria-hidden"], "true");
    const handRail = renderer.root.findByProps({ className: "card-pool-panel__target-public-backs" });
    assert.deepEqual({
      width: handRail.props.style["--concealed-card-back-width"],
      height: handRail.props.style["--concealed-card-back-height"],
      gap: handRail.props.style["--concealed-card-back-gap"],
    }, { width: "44px", height: "66px", gap: "3px" });
  } finally {
    act(() => renderer.unmount());
  }
});

test("mandatory picker choices omit Skip while retaining Confirm", () => {
  const html = renderToStaticMarkup(React.createElement(TargetCardPicker, pickerProps({ canDecline: false })));
  assert.doesNotMatch(html, /data-pool-action="skip"|Skip Burning Bridges/);
  assert.match(html, /aria-label="Confirm Burning Bridges selection"/);
});

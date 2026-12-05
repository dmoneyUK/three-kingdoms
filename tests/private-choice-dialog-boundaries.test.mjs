import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React, { useState } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { MandatoryChoiceDialog } from "../app/components/game/choices/mandatory-choice-dialog.tsx";
import { PrivateCardDistributionDialog } from "../app/components/game/choices/private-card-distribution-dialog.tsx";
import { PrivateDeckReorderDialog, insertDeckCard, zoneInsertionIndex } from "../app/components/game/choices/private-deck-reorder-dialog.tsx";

const card = (id, kind = "Attack") => ({ id, kind, suit: "♠", rank: "A" });
const pageSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const gameRoomSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
const deckSource = readFileSync(new URL("../app/components/game/choices/private-deck-reorder-dialog.tsx", import.meta.url), "utf8");
const distributionSource = readFileSync(new URL("../app/components/game/choices/private-card-distribution-dialog.tsx", import.meta.url), "utf8");
const mandatorySource = readFileSync(new URL("../app/components/game/choices/mandatory-choice-dialog.tsx", import.meta.url), "utf8");
const PAGE_IMPORT_PATTERN = /from ["'][^"']*page\.tsx["']/;
const GAME_ROOM_IMPORT_PATTERN = /from ["'](?:[^"']*\/)?game-room(?:\.tsx?)?["']/;
const PRIVATE_CHOICE_DIALOG_DEFINITION_PATTERN = /function PrivateDeckReorderDialog|function PrivateCardDistributionDialog|function MandatoryChoiceDialog/;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function assertNoCompositionRootImports(source) {
  assert.doesNotMatch(source, PAGE_IMPORT_PATTERN);
  assert.doesNotMatch(source, GAME_ROOM_IMPORT_PATTERN);
}

function assertNoPrivateChoiceDialogDefinitions(page, gameRoom) {
  assert.doesNotMatch(`${page}\n${gameRoom}`, PRIVATE_CHOICE_DIALOG_DEFINITION_PATTERN);
}

function installChoiceRenderEnvironment() {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    act: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  let frameId = 0;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.window = {
    innerWidth: 390,
    innerHeight: 844,
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame: (callback) => { callback(0); return ++frameId; },
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  globalThis.document = { addEventListener: () => {}, removeEventListener: () => {} };
  return () => {
    if (previous.window === undefined) delete globalThis.window;
    else globalThis.window = previous.window;
    if (previous.document === undefined) delete globalThis.document;
    else globalThis.document = previous.document;
    if (previous.act === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous.act;
  };
}

test("choice dialogs are imported boundaries; page retains the canonical mandatory-choice export", () => {
  assertNoPrivateChoiceDialogDefinitions(pageSource, gameRoomSource);
  assert.match(gameRoomSource, /from "\.\/choices\/private-deck-reorder-dialog"/);
  assert.match(gameRoomSource, /from "\.\/choices\/private-card-distribution-dialog"/);
  assert.match(pageSource, /export \{ MandatoryChoiceDialog \} from "\.\/components\/game\/choices\/mandatory-choice-dialog"/);
  assert.match(deckSource, /export function PrivateDeckReorderDialog/);
  assert.match(distributionSource, /export function PrivateCardDistributionDialog/);
  assert.match(mandatorySource, /export function MandatoryChoiceDialog/);
  for (const source of [deckSource, distributionSource, mandatorySource]) assertNoCompositionRootImports(source);
});

test("private-choice composition guards reject retired definitions and reverse imports", () => {
  for (const definition of [
    "function PrivateDeckReorderDialog() {}",
    "function PrivateCardDistributionDialog() {}",
    "function MandatoryChoiceDialog() {}",
  ]) {
    assert.throws(() => assertNoPrivateChoiceDialogDefinitions(definition, ""));
    assert.throws(() => assertNoPrivateChoiceDialogDefinitions("", definition));
  }

  for (const source of [
    'import { Page } from "../app/page.tsx";',
    'import { Page } from "../../page.tsx";',
    'import { GameRoom } from "game-room";',
    'import { GameRoom } from "./game-room";',
    'import { GameRoom } from "./game-room.ts";',
    'import { GameRoom } from "../../components/game/game-room.tsx";',
    'import { GameRoom } from "app/components/game/game-room.ts";',
    'import { GameRoom } from "app/components/game/game-room";',
  ]) assert.throws(() => assertNoCompositionRootImports(source));
  assert.doesNotThrow(() => assertNoCompositionRootImports(
    'import { PrivateDeckReorderDialog } from "./choices/private-deck-reorder-dialog";',
  ));
});

test("Stargazing reorder helpers keep physical-card order and insertion geometry", () => {
  const initial = { top: ["a", "b"], bottom: ["c"] };
  assert.deepEqual(insertDeckCard(initial, "a", "bottom", 1), { top: ["b"], bottom: ["c", "a"] });
  assert.deepEqual(insertDeckCard(initial, "a", "top", 2), { top: ["b", "a"], bottom: ["c"] });
  assert.equal(insertDeckCard(initial, "missing", "top", 0), initial);

  const item = (left, width = 40) => ({
    dataset: { deckCardId: `at-${left}` },
    getBoundingClientRect: () => ({ left, width }),
  });
  const row = { querySelectorAll: () => [item(10), item(60), item(110)] };
  assert.equal(zoneInsertionIndex(row, "none", 75), 1);
  assert.equal(zoneInsertionIndex(row, "at-60", 100), 1);
  assert.equal(zoneInsertionIndex(row, "none", 1000), 3);
});

test("Stargazing keyboard reorder submits the preserved top and bottom sequences", async () => {
  const restore = installChoiceRenderEnvironment();
  let renderer;
  const submissions = [];
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(PrivateDeckReorderDialog, {
        cards: [card("a"), card("b")], minTop: 1, maxTop: 2, disabled: false, error: "",
        onCardDetails: () => {}, onSubmit: (top, bottom) => submissions.push({ top, bottom }),
      }));
    });
    const firstCard = renderer.root.findAllByProps({ "data-deck-card-control": "true" })[0];
    await act(async () => firstCard.props.onKeyDown({ key: "ArrowDown", preventDefault: () => {} }));
    const confirm = renderer.root.findByProps({ "data-pool-action": "confirm" });
    assert.equal(confirm.props.disabled, false);
    await act(async () => confirm.props.onClick());
    assert.deepEqual(submissions, [{ top: ["b"], bottom: ["a"] }]);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test("Legacy distribution confirms private assignments by eligible recipient IDs", async () => {
  let renderer;
  const submissions = [];
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(PrivateCardDistributionDialog, {
        cards: [card("a"), card("b", "Dodge")],
        players: [{ id: "p1", hero: "cao-cao" }, { id: "p2", hero: "liu-bei" }],
        disabled: false, error: "", onSubmit: (assignments) => submissions.push(assignments),
      }));
    });
    const selects = renderer.root.findAll((node) => node.type === "select");
    assert.equal(selects.length, 2);
    for (const select of selects) await act(async () => select.props.onChange({ target: { value: "p2" } }));
    const confirm = renderer.root.findByProps({ "data-pool-action": "confirm" });
    assert.equal(confirm.props.disabled, false);
    await act(async () => confirm.props.onClick());
    assert.deepEqual(submissions, [[{ cardId: "a", recipientId: "p2" }, { cardId: "b", recipientId: "p2" }]]);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test("mandatory choice keeps server-provided choices and eligible hand keys", async () => {
  const restore = installChoiceRenderEnvironment();
  let renderer;
  const submissions = [];
  const hand = [card("private-card")];
  const option = { effectId: "mandatory-choice", label: "Choose", description: "Select one.", allowDecline: false };
  const selection = {
    type: "choice",
    choices: [{ id: "discard", label: "Discard" }, { id: "decline", label: "Decline" }],
    eligibleHandKeys: ["hand:0"],
    cardCountByChoice: { discard: 1, decline: 0 },
  };
  function ControlledChoice() {
    const [choice, setChoice] = useState("");
    const [keys, setKeys] = useState([]);
    return React.createElement(MandatoryChoiceDialog, {
      option, selection, hand, selectedChoice: choice, selectedKeys: keys, disabled: false, error: "",
      onChoice: setChoice,
      onToggle: (key) => setKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]),
      onConfirm: (selectedChoice, cardKeys) => submissions.push({ selectedChoice, cardKeys }),
    });
  }
  try {
    await act(async () => { renderer = TestRenderer.create(React.createElement(ControlledChoice)); });
    const discardChoice = renderer.root.findAll((node) => node.type === "button" && node.children.includes("Discard"))[0];
    await act(async () => discardChoice.props.onClick());
    const handCard = renderer.root.findAll((node) => node.type === "button" && node.props["aria-label"] === "Attack A♠")[0];
    assert.ok(handCard);
    await act(async () => handCard.props.onClick());
    const confirm = renderer.root.findByProps({ "data-pool-action": "confirm" });
    assert.equal(confirm.props.disabled, false);
    await act(async () => confirm.props.onClick());
    assert.deepEqual(submissions, [{ selectedChoice: "discard", cardKeys: ["hand:0"] }]);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

/* eslint-disable react/prop-types */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { CardFace } from "../app/card-face.tsx";
import { LocalHandView } from "../app/components/game/local-hand-view.tsx";
import { PlayerBoardView } from "../app/components/game/player-board-view.tsx";
import { EMPTY_MOBILE_SEAT_RING_METRICS } from "../app/layout/mobile-seat-ring.ts";
import { usePlayerBoardMeasurementEffect, usePlayerBoardMeasurementState } from "../app/presentation/layout/use-player-board-measurement.ts";
import { captureHandViewportSnapshot, useHandRailLayout, useHandRailMeasurementState, useHandRailMetricsEffect, useHandSelectedCardRevealEffect, useHandViewportAnchorEffect } from "../app/presentation/layout/use-hand-rail-measurement.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const card = (id, kind = "Attack") => ({ id, kind, suit: "♠", rank: "A" });
const roles = {
  isInteractionSource: false,
  isOriginalTarget: false,
  isActiveTarget: false,
  isCurrentParticipant: false,
  isDecisionActor: false,
  isActiveResolver: false,
  isViewerDecisionActor: false,
};
const sequenceStyleSource = readFileSync(new URL("../app/sequence-overrides.css", import.meta.url), "utf8");

function findHostAncestorWithClass(node, classToken) {
  let ancestor = node.parent;
  while (ancestor) {
    if (typeof ancestor.type === "string"
      && typeof ancestor.props.className === "string"
      && ancestor.props.className.split(/\s+/).includes(classToken)) return ancestor;
    ancestor = ancestor.parent;
  }
  return null;
}

function installBrowserMeasurementMocks({ currentOrder = () => [], selectedHandCardId = () => "" } = {}) {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
  const observers = [];
  const listeners = new Map();
  const removedListeners = [];
  const frames = new Map();
  let nextFrame = 1;
  const shell = {};
  const table = { getBoundingClientRect: () => ({ top: 10, left: 0, right: 390, width: 390, height: 700 }) };
  const seat = { getBoundingClientRect: () => ({ top: 120, left: 0, right: 66, width: 66, height: 72 }) };
  let boardNode = null;
  const rail = {
    clientWidth: 100,
    scrollLeft: 0,
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 100, width: 100, height: 120 }),
    closest: (selector) => selector === ".game-shell" ? shell : null,
    querySelectorAll: (selector) => {
      assert.equal(selector, "[data-hand-card-id]");
      return currentOrder().map((id) => cardNodes.get(id)).filter(Boolean);
    },
    querySelector: (selector) => selector === ".card-slot.single-selected"
      ? cardNodes.get(selectedHandCardId()) ?? null
      : null,
  };
  const cardNodes = new Map();
  const makeCardNode = (id, className) => ({
    className,
    dataset: { handCardId: id },
    getBoundingClientRect: () => {
      const index = currentOrder().indexOf(id);
      const left = index < 0 ? -1000 : index * 25;
      return { top: 0, left, right: left + 50, width: 50, height: 75 };
    },
  });
  const addCardNode = (id, className = "card-slot") => {
    if (!cardNodes.has(id)) cardNodes.set(id, makeCardNode(id, className));
    return cardNodes.get(id);
  };
  class MockResizeObserver {
    constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
  }
  const mockWindow = {
    innerWidth: 390,
    addEventListener: (name, callback) => listeners.set(`${name}:${listeners.size}`, callback),
    removeEventListener: (name, callback) => removedListeners.push([name, callback]),
    requestAnimationFrame: (callback) => { const id = nextFrame++; frames.set(id, callback); return id; },
    cancelAnimationFrame: (id) => frames.delete(id),
    getComputedStyle: (element) => element === rail
      ? { getPropertyValue: (property) => property === "--hand-card-face-width" ? "56px" : "", rowGap: "8px", borderLeftWidth: "1px", borderRightWidth: "1px", paddingLeft: "8px", paddingRight: "8px" }
      : { getPropertyValue: () => "", rowGap: "8px", borderLeftWidth: "1px", borderRightWidth: "1px", paddingLeft: "8px", paddingRight: "8px" },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: mockWindow });
  Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, writable: true, value: MockResizeObserver });
  return {
    observers, listeners, removedListeners, frames, get board() { return boardNode; }, cardNodes, seat, table, rail, shell,
    addCardNode,
    createNodeMock: (element) => {
      if (element.props.className === "player-board") {
        boardNode = {
          getBoundingClientRect: () => ({ top: 120, left: 0, right: 340, width: 340, height: 170 }),
          querySelector: (selector) => { assert.equal(selector, ".opponent-player-card"); return seat; },
          closest: (selector) => selector === ".play-table" ? table : null,
        };
        return boardNode;
      }
      if (element.props.className?.includes("opponent-player-card")) return seat;
      if (element.props.className === "local-hand-rail") return rail;
      if (typeof element.props["data-hand-card-id"] === "string") {
        const id = element.props["data-hand-card-id"];
        if (!cardNodes.has(id)) cardNodes.set(id, makeCardNode(id, element.props.className));
        const node = cardNodes.get(id);
        node.className = element.props.className;
        return node;
      }
      if (element.props.className === "game-shell") return shell;
      return {};
    },
    restore: () => {
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
      else delete globalThis.window;
      if (originalObserver) Object.defineProperty(globalThis, "ResizeObserver", originalObserver);
      else delete globalThis.ResizeObserver;
    },
  };
}

function boardSeat(id, relativeIndex, overrides = {}) {
  return {
    totalPlayers: 4,
    player: { id, name: id, hp: 4, maxHp: 4, alive: true, equipmentCards: [], judgementCards: [], isHost: false, isTestPlayer: false, isPublicLord: false },
    viewerId: "viewer",
    playerHero: null,
    relativeIndex,
    mobileSeatRing: { enabled: false, topCapacity: 0, boardWidth: 0, seatWidth: 0, seatHeight: 0, gap: 0, leftInset: 0, topStep: 0 },
    isTurn: false,
    isSelectedTarget: false,
    isGroupPreview: false,
    interactionRoles: roles,
    targetSelectionActive: true,
    showSeparateInspectAffordance: true,
    targetAttemptEnabled: true,
    targetAttemptDescription: null,
    isInspected: false,
    targetablePlayer: true,
    daqiaoDeflectionTargetMode: false,
    testViewerController: false,
    onTarget: () => {},
    onInspect: () => {},
    onSwitchTestViewer: () => {},
    judgementInFlight: new Set(),
    serpentSelected: [],
    triggerResponse: false,
    triggerSelectionUsesCards: false,
    responseDecisionReady: false,
    triggerCardOption: null,
    onToggleEquipment: () => {},
    ...overrides,
  };
}

function handCard(item, overrides = {}) {
  return {
    item,
    selected: false,
    singleSelected: false,
    multiSelected: false,
    detailsSelected: false,
    inspectFocused: false,
    cardActionDisabled: false,
    skillModeEligible: false,
    inspectionAvailable: false,
    inspectionDetailsSelected: false,
    detailsCard: null,
    marginLeft: 0,
    onSelect: () => {},
    onInspectionToggle: () => {},
    onDetails: () => {},
    ...overrides,
  };
}

test("PlayerBoardView preserves direct seat order and named target callbacks", () => {
  const selectedTargets = [];
  const seats = [
    boardSeat("p2", 1, { onTarget: (trigger) => selectedTargets.push(["p2", trigger]) }),
    boardSeat("p3", 2, { onTarget: (trigger) => selectedTargets.push(["p3", trigger]) }),
    boardSeat("p4", 3, { onTarget: (trigger) => selectedTargets.push(["p4", trigger]) }),
  ];
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(PlayerBoardView, {
      boardRef: null,
      totalPlayers: 4,
      mobileSeatRingEnabled: false,
      mobileSeatRingMetrics: EMPTY_MOBILE_SEAT_RING_METRICS,
      mobileSideSeatCount: 0,
      style: {},
      seats,
    }));
  });
  const board = renderer.root.findByProps({ className: "player-board" });
  assert.equal(board.props["data-player-count"], 4);
  assert.equal(board.props["data-seat-topology"], "top-row");
  assert.deepEqual(renderer.root.findAllByType("article").map((seat) => seat.props["data-player-anchor"]), ["p2", "p3", "p4"]);
  assert.equal(renderer.root.findAllByType("article").length, 3);
  const target = renderer.root.findAll((node) => node.type === "button" && node.props.className?.includes("player-square-target"))[1];
  const trigger = { seat: "p3" };
  act(() => target.props.onClick({ currentTarget: trigger }));
  assert.deepEqual(selectedTargets, [["p3", trigger]]);
  act(() => renderer.unmount());
});

test("Lord badge stays passive in the portrait overlay with TEST, target, and Inspector controls", () => {
  const calls = [];
  const hero = { id: "cao-cao", name: "Cao Cao", faction: "Wei", hp: 4, ability: "", skills: [] };
  const seats = [
    boardSeat("p2", 1, {
      player: { ...boardSeat("p2", 1).player, isHost: true, isPublicLord: true },
      playerHero: hero,
      testViewerController: true,
      isTurn: true,
      isSelectedTarget: true,
      isInspected: true,
      onTarget: (trigger) => calls.push(["target", trigger]),
      onInspect: (trigger) => calls.push(["inspect", trigger]),
      onSwitchTestViewer: (playerId) => calls.push(["switch", playerId]),
    }),
    boardSeat("p3", 2, { player: { ...boardSeat("p3", 2).player, isPublicLord: true } }),
    boardSeat("p4", 3, { playerHero: hero, testViewerController: true }),
  ];
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(PlayerBoardView, {
      boardRef: null,
      totalPlayers: 4,
      mobileSeatRingEnabled: false,
      mobileSeatRingMetrics: EMPTY_MOBILE_SEAT_RING_METRICS,
      mobileSideSeatCount: 0,
      style: {},
      seats,
    }));
  });

  const board = renderer.root.findByProps({ className: "player-board" });
  assert.equal(board.props["data-player-count"], 4);
  assert.equal(board.props["data-seat-topology"], "top-row");
  assert.deepEqual(renderer.root.findAllByType("article").map((seat) => seat.props["data-player-anchor"]), ["p2", "p3", "p4"]);
  const badge = renderer.root.findByProps({ "data-public-lord-badge": "true" });
  assert.equal(renderer.root.findAllByProps({ "data-public-lord-badge": "true" }).length, 1, "a true public Lord with a portrait gets one badge");
  assert.equal(badge.props.role, "img");
  assert.equal(badge.props["aria-label"], "Lord");
  assert.equal(badge.props.viewBox, "0 0 18 18");
  assert.equal(badge.props.tabIndex, undefined, "the badge adds no tab stop");
  assert.equal(badge.props.onClick, undefined, "the badge has no action");
  assert.equal(badge.props.title, undefined, "the badge does not create a tooltip");
  assert.equal(renderer.root.findByProps({ "data-player-anchor": "p3" }).findAllByProps({ "data-public-lord-badge": "true" }).length, 0, "a public Lord without a portrait has no badge");
  assert.equal(renderer.root.findAllByProps({ "data-testid": "test-view-switch-p2" }).length, 1, "the existing host switch remains visible");
  assert.equal(renderer.root.findAllByProps({ "data-testid": "test-view-switch-p4" }).length, 0, "a nonhost without TEST status gets no switch");
  assert.match(renderer.root.findByProps({ "data-player-anchor": "p2" }).props.className, /turn-square/);
  assert.match(renderer.root.findByProps({ "data-player-anchor": "p2" }).props.className, /selected-target/);

  const targetButton = renderer.root.findAllByType("button").find((button) => button.props.className?.includes("opponent-hero-target"));
  const inspectControl = renderer.root.findAllByType("button").find((button) => button.props.className?.includes("opponent-seat-inspect-button"));
  assert.equal(targetButton.props["aria-pressed"], true, "target selection state remains attached to the real target control");
  assert.equal(inspectControl.props["aria-pressed"], true, "the inspected state remains attached to the real Inspector control");
  const trigger = { seat: "p2" };
  act(() => targetButton.props.onClick({ currentTarget: trigger }));
  act(() => inspectControl.props.onClick({ stopPropagation() {}, currentTarget: trigger }));
  act(() => renderer.root.findByProps({ "data-testid": "test-view-switch-p2" }).props.onClick({ stopPropagation() {} }));
  assert.deepEqual(calls, [["target", trigger], ["inspect", trigger], ["switch", "p2"]], "the badge leaves target, Inspect, and TEST switch callbacks intact");

  const badgeRule = sequenceStyleSource.match(/\.game-shell \.player-board \.opponent-hero-overlay \.opponent-lord-badge\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(badgeRule, /position:\s*absolute/);
  assert.match(badgeRule, /pointer-events:\s*none/);
  assert.match(sequenceStyleSource, /@media \(max-width: 650px\)[\s\S]*\.opponent-lord-badge\.has-test-view-switch\s*\{[^}]*top:\s*35px;[^}]*right:\s*3px;[^}]*width:\s*14px;[^}]*height:\s*14px;/, "narrow seats place a test-visible Lord badge below the unchanged switch");
  act(() => renderer.unmount());
});

test("LocalHandView renders only supplied viewer cards and preserves selection, inspection, Details, and scroll callbacks", () => {
  const calls = [];
  const visibleAttack = card("viewer-attack", "Attack");
  const visibleDodge = card("viewer-dodge", "Dodge");
  let scrolledRail;
  let renderer;
  const cards = [
    handCard(visibleAttack, {
      selected: true,
      singleSelected: true,
      onSelect: () => calls.push("select-attack"),
    }),
    handCard(visibleDodge, {
      inspectionAvailable: true,
      inspectFocused: true,
      inspectionDetailsSelected: true,
      detailsCard: visibleDodge,
      onInspectionToggle: () => calls.push("inspect-dodge"),
      onDetails: (trigger) => calls.push(["details-dodge", trigger]),
    }),
  ];
  act(() => {
    renderer = TestRenderer.create(React.createElement(LocalHandView, {
      viewerId: "viewer",
      fiveSeatPhoneAttackMode: true,
      rainingArrowsHasHandDodgeProvider: true,
      railRef: null,
      onRailScroll: (rail) => { scrolledRail = rail; },
      layout: { cardWidth: 68, step: 51, measured: true },
      overflows: true,
      centerSingleCard: false,
      cards,
    }));
  });
  const htmlTree = JSON.stringify(renderer.toJSON());
  assert.match(htmlTree, /viewer-attack/);
  assert.match(htmlTree, /viewer-dodge/);
  assert.doesNotMatch(htmlTree, /other-viewer-secret/);
  assert.equal(renderer.root.findAll((node) => typeof node.props.className === "string" && node.props.className.startsWith("card-slot ")).length, 2);
  const handRankSuitBadges = renderer.root.findAll((node) =>
    typeof node.props.className === "string" && node.props.className.split(/\s+/).includes("card-rank-suit"));
  assert.equal(handRankSuitBadges.length, 2, "each actual Hand face keeps exactly one CardRankSuit leaf");
  assert.ok(handRankSuitBadges.every((badge) => badge.props.className === "corner card-rank-suit"));
  assert.ok(handRankSuitBadges.every((badge) => findHostAncestorWithClass(badge, "game-card")));
  assert.equal(renderer.root.findByProps({ className: "local-hand-section" }).props["data-raining-arrows-dodge-providers"], "available");
  assert.equal(renderer.root.findByProps({ className: "local-hand-rail" }).props.tabIndex, 0);
  assert.equal(renderer.root.findAllByProps({ className: "hand-card-retap-extension" }).length, 1);
  const attackButton = renderer.root.findAllByType("button").find((button) => button.props["aria-label"] === "Deselect Attack");
  act(() => attackButton.props.onClick());
  const inspectionButton = renderer.root.findByProps({ className: "hand-card-inspection-action" });
  const detailsButton = renderer.root.findByProps({ className: "hand-card-details-action" });
  act(() => inspectionButton.props.onClick());
  const trigger = { card: "viewer-dodge" };
  act(() => detailsButton.props.onClick({ currentTarget: trigger }));
  const rail = { viewerId: "viewer" };
  act(() => renderer.root.findByProps({ className: "local-hand-rail" }).props.onScroll({ currentTarget: rail }));
  assert.deepEqual(calls, ["select-attack", "inspect-dodge", ["details-dodge", trigger]]);
  assert.equal(scrolledRail, rail);
  act(() => renderer.unmount());
});

test("full and miniature CardFace mount the same unique physical CardRankSuit leaf", () => {
  const physicalCards = [
    { ...card("physical-face-10-red", "Attack"), rank: "10", suit: "♥" },
    { ...card("physical-face-A-black", "Dodge"), rank: "A", suit: "♠" },
  ];
  for (const physicalCard of physicalCards) {
    for (const density of ["full", "miniature"]) {
      let renderer;
      act(() => {
        renderer = TestRenderer.create(React.createElement(CardFace, { card: physicalCard, density }));
      });
      const badges = renderer.root.findAll((node) =>
        typeof node.props.className === "string" && node.props.className.split(/\s+/).includes("card-rank-suit"));
      assert.equal(badges.length, 1, `${density} renders one physical rank/suit badge`);
      assert.equal(badges[0].props.className, "card-rank-suit");
      assert.ok(findHostAncestorWithClass(badges[0], "played-card"));
      assert.equal(badges[0].children[0], physicalCard.rank);
      assert.equal(badges[0].findByProps({ className: "card-rank-suit-glyph" }).children[0], physicalCard.suit);
      assert.equal(renderer.root.findAll((node) => node.type === "strong").length, density === "full" ? 1 : 0,
        "only the miniature omits category text");
      act(() => renderer.unmount());
    }
  }
});

test("disabled Hand actions remain inspectable without making inspection actionable", () => {
  let selected = false;
  let inspected = false;
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(LocalHandView, {
      viewerId: "viewer",
      fiveSeatPhoneAttackMode: false,
      rainingArrowsHasHandDodgeProvider: false,
      railRef: null,
      onRailScroll: () => {},
      layout: { cardWidth: 56, step: 42, measured: true },
      overflows: false,
      centerSingleCard: true,
      cards: [handCard(card("inspect-only", "Peach"), {
        cardActionDisabled: true,
        inspectionAvailable: true,
        onSelect: () => { selected = true; },
        onInspectionToggle: () => { inspected = true; },
      })],
    }));
  });
  const action = renderer.root.findAllByType("button").find((button) => button.props["aria-label"] === "Select Peach");
  const inspection = renderer.root.findByProps({ className: "hand-card-inspection-action" });
  assert.equal(action.props.disabled, true);
  act(() => action.props.onClick());
  act(() => inspection.props.onClick());
  assert.equal(selected, false);
  assert.equal(inspected, true);
  act(() => renderer.unmount());
});

test("mounted Board measurement owns one subscription and cleans observers on viewport change", () => {
  const browser = installBrowserMeasurementMocks();
  function BoardProbe({ isPhoneViewport }) {
    const measurement = usePlayerBoardMeasurementState();
    usePlayerBoardMeasurementEffect(measurement, isPhoneViewport, "room", "viewer", 5);
    return React.createElement(PlayerBoardView, {
      boardRef: measurement.playerBoardRef,
      totalPlayers: 5,
      mobileSeatRingEnabled: isPhoneViewport,
      mobileSeatRingMetrics: measurement.mobileSeatRingMetrics,
      mobileSideSeatCount: 0,
      style: {},
      seats: [boardSeat("p2", 1), boardSeat("p3", 2), boardSeat("p4", 3), boardSeat("p5", 4)],
    });
  }
  let renderer;
  try {
    act(() => { renderer = TestRenderer.create(React.createElement(BoardProbe, { isPhoneViewport: true }), { createNodeMock: browser.createNodeMock }); });
    assert.equal(browser.observers.length, 1, "one Board measurement hook owns one ResizeObserver");
    assert.equal(browser.observers[0].targets[0], browser.board);
    assert.equal(browser.observers[0].targets[1], browser.seat);
    assert.equal(browser.listeners.size, 1, "the Board subscription owns one resize listener");
    assert.equal(renderer.root.findByProps({ className: "player-board" }).props["data-mobile-top-ring"], "true");
    act(() => { renderer.update(React.createElement(BoardProbe, { isPhoneViewport: false })); });
    assert.equal(browser.observers[0].disconnected, true, "viewport change disconnects the old seat and board observer");
    assert.equal(browser.removedListeners.length, 1, "viewport change removes the matching resize listener");
    act(() => renderer.unmount());
  } finally {
    browser.restore();
  }
});

test("mounted Hand measurement preserves the visible card anchor through reorder and releases its observers", () => {
  let order = Array.from({ length: 8 }, (_, index) => `c${index + 1}`);
  let selectedHandCardId = "";
  let observedLayout;
  let capturedSnapshot;
  const browser = installBrowserMeasurementMocks({ currentOrder: () => order, selectedHandCardId: () => selectedHandCardId });
  function HandProbe({ hand, renderTick = 0 }) {
    const measurement = useHandRailMeasurementState();
    useHandRailMetricsEffect(measurement, "viewer");
    const layout = useHandRailLayout(hand, measurement.handRailWidth, measurement.handCardFaceWidth);
    observedLayout = { ...layout, width: measurement.handRailWidth, faceWidth: measurement.handCardFaceWidth };
    useHandViewportAnchorEffect(measurement, "viewer", layout.handCardKey);
    useHandSelectedCardRevealEffect(measurement, selectedHandCardId, "viewer");
    return React.createElement(LocalHandView, {
      viewerId: "viewer",
      fiveSeatPhoneAttackMode: false,
      rainingArrowsHasHandDodgeProvider: renderTick % 2 === 1,
      railRef: measurement.handRailRef,
      onRailScroll: (rail) => {
        measurement.handViewportSnapshotRef.current = captureHandViewportSnapshot(rail, "viewer");
        capturedSnapshot = measurement.handViewportSnapshotRef.current;
      },
      layout: layout.handCardLayout,
      overflows: layout.handOverflows,
      centerSingleCard: false,
      cards: hand.map((item, index) => handCard(item, { selected: item.id === selectedHandCardId, singleSelected: item.id === selectedHandCardId, marginLeft: index === 0 ? 0 : `${layout.handCardLayout.step - layout.handCardLayout.cardWidth}px` })),
    });
  }
  let renderer;
  try {
    const firstHand = Array.from({ length: 8 }, (_, index) => card(`c${index + 1}`));
    for (const item of firstHand) browser.addCardNode(item.id);
    act(() => { renderer = TestRenderer.create(React.createElement(HandProbe, { hand: firstHand }), { createNodeMock: browser.createNodeMock }); });
    assert.equal(observedLayout.width, 100);
    assert.equal(observedLayout.faceWidth, 56, "computed responsive face width is read from the rendered CSS contract");
    assert.equal(observedLayout.handCardLayout.step, 42, "eight or fewer cards keep the 75 percent overlap floor at the responsive width");
    assert.equal(browser.observers.length, 1);
    assert.deepEqual(browser.observers[0].targets, [browser.rail, browser.shell]);
    const rail = renderer.root.findByProps({ className: "local-hand-rail" });
    act(() => rail.props.onScroll({ currentTarget: browser.rail }));
    assert.equal(capturedSnapshot.anchorId, "c2", `the nearest visible card to the rail centre is the saved anchor; snapshot=${JSON.stringify(capturedSnapshot)} nodes=${[...browser.cardNodes.keys()].join(",")}`);
    order = ["c8", "c1", "c2", "c3", "c4", "c5", "c6", "c7"];
    act(() => { renderer.update(React.createElement(HandProbe, { hand: order.map((id) => card(id)) })); });
    assert.equal(browser.rail.scrollLeft, 25, "the previously centered visible card remains the viewport anchor after reorder");
    selectedHandCardId = "c7";
    act(() => { renderer.update(React.createElement(HandProbe, { hand: order.map((id) => card(id)) })); });
    assert.equal(browser.rail.scrollLeft, 150, "only the newly selected offscreen card is revealed");
    browser.rail.scrollLeft = 37;
    act(() => { renderer.update(React.createElement(HandProbe, { hand: order.map((id) => card(id)), renderTick: 1 })); });
    assert.equal(browser.rail.scrollLeft, 37, "unrelated render changes do not reset the viewer's horizontal pan");
    act(() => renderer.unmount());
    assert.equal(browser.observers[0].disconnected, true, "unmount disconnects the Hand rail and shell observer");
    assert.equal(browser.removedListeners.length, 1, "unmount removes the Hand resize listener");
  } finally {
    browser.restore();
  }
});

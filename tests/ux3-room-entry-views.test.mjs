import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { Brand, Role } from "../app/components/room-entry/entry-brand.tsx";
import { HeroSelection } from "../app/components/room-entry/hero-selection.tsx";
import { HeroDetailsPreview, HeroInfoDialog } from "../app/components/room-entry/hero-details.tsx";
import { WaitingRoom } from "../app/components/room-entry/waiting-room.tsx";
import { heroDefinition, heroName, heroSkillNames } from "../app/components/hero-view-helpers.ts";
import { STANDARD_HEROES } from "../game/heroes.ts";
import { testHandPresetFor } from "../game/test-hand-presets.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const pageSource = read("../app/page.tsx");
const gameRoomSource = read("../app/components/game/game-room.tsx");
const brandSource = read("../app/components/room-entry/entry-brand.tsx");
const waitingSource = read("../app/components/room-entry/waiting-room.tsx");
const selectionSource = read("../app/components/room-entry/hero-selection.tsx");
const detailsSource = read("../app/components/room-entry/hero-details.tsx");
const helperSource = read("../app/components/hero-view-helpers.ts");
const PAGE_IMPORT_PATTERNS = [
  /from ["'][^"']*app\/page(?:\.tsx)?["']/,
  /from ["'](?:\.\.\/)*page(?:\.tsx)?["']/,
];
const GAME_ROOM_IMPORT_PATTERN = /from ["'](?:[^"']*\/)?game-room(?:\.tsx?)?["']/;
const RAW_HOME_ENTRY_ROOM_PROP_PATTERN = /<HeroSelectionView room=\{room\}|<WaitingRoomView room=\{room\}/;

function assertNoCompositionRootImports(source) {
  for (const pattern of PAGE_IMPORT_PATTERNS) assert.doesNotMatch(source, pattern);
  assert.doesNotMatch(source, GAME_ROOM_IMPORT_PATTERN);
}

function assertNoRawHomeEntryRoomProps(source) {
  assert.doesNotMatch(source, RAW_HOME_ENTRY_ROOM_PROP_PATTERN);
}

function findHero(id) {
  const hero = STANDARD_HEROES.find((candidate) => candidate.id === id);
  assert.ok(hero, `fixture hero ${id} exists`);
  return hero;
}

function players(count, { host = true, heroBySeat = {} } = {}) {
  return Array.from({ length: count }, (_, seat) => ({
    id: `p${seat + 1}`,
    name: `Player ${seat + 1}`,
    seat,
    isHost: seat === 0 && host,
    isTestPlayer: false,
    isBot: false,
    botStatus: null,
    generalReady: false,
    hero: heroBySeat[seat] ?? null,
  }));
}

function waitingRoom({ count = 4, maxPlayers = 4, host = true, isTestRoom = false, testHandPreset = null } = {}) {
  return {
    code: "ENTRY1",
    status: "lobby",
    maxPlayers,
    isHost: host,
    isTestRoom,
    botDemoEnabled: false,
    testHandPreset,
    players: players(count, { host }),
  };
}

function waitingProps(room, callbacks = {}) {
  return {
    room,
    busy: false,
    error: "",
    onStart: callbacks.onStart ?? (() => {}),
    onAddTestPlayers: callbacks.onAddTestPlayers ?? (() => {}),
    onAddBot: callbacks.onAddBot ?? (() => {}),
    onRemoveBot: callbacks.onRemoveBot ?? (() => {}),
    onEnableTestRoom: callbacks.onEnableTestRoom ?? (() => {}),
    onConfigureTestHands: callbacks.onConfigureTestHands ?? (() => {}),
    onLeave: callbacks.onLeave ?? (() => {}),
  };
}

function heroRoom({ role = "Rebel", candidates = ["zhang-liao", "zhen-ji", "zhang-fei"], test = false, controller = false, myAction = true, meHero = null } = {}) {
  return {
    code: "HERO1",
    isTestController: controller,
    meId: "p2",
    myRole: role,
    myHeroOptions: candidates.map(findHero),
    players: [
      { id: "p1", name: "Host", seat: 0, hero: "lu-xun", generalReady: true },
      { id: "p2", name: "Viewer", seat: 1, hero: meHero, generalReady: Boolean(meHero) },
    ],
    isMyAction: myAction,
    actionPlayerId: myAction ? "p2" : "p1",
    isTestRoom: test,
  };
}

function withActEnvironment(run) {
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    return run();
  } finally {
    if (previous === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
}

test("G1 leaf views use narrow inputs and preserve direct page compatibility exports", () => {
  assert.match(pageSource, /export \{ WaitingRoom \} from "\.\/components\/room-entry\/waiting-room"/);
  assert.match(pageSource, /export \{ HeroSelection \} from "\.\/components\/room-entry\/hero-selection"/);
  assert.match(pageSource, /export \{ HeroInfoDialog, HeroDetailsPreview \} from "\.\/components\/room-entry\/hero-details"/);
  for (const source of [brandSource, waitingSource, selectionSource, detailsSource, helperSource]) {
    assertNoCompositionRootImports(source);
  }
  const entrySources = [brandSource, waitingSource, selectionSource, detailsSource].join("\n");
  assert.doesNotMatch(entrySources, /RoomSessionStore|RoomCommandGateway|roomSessionStore|roomSessionGateway|fetch\s*\(/, "entry leaves do not become network or session owners");
  assert.doesNotMatch(entrySources, /\bmyHand\b|\bsessionToken\b|\bcurrentAction\b/, "entry leaves receive no private hand, credential, or gameplay-action authority");
  assert.match(waitingSource, /type WaitingRoomData = Readonly<Omit<Pick<Room,[\s\S]*?players: readonly Readonly<Pick<Player,/);
  assert.match(selectionSource, /type HeroSelectionData = Readonly<Omit<Pick<Room,[\s\S]*?myHeroOptions: readonly Hero\[\]/);
  assert.match(pageSource, /<HeroSelectionView room=\{\{[\s\S]*?myHeroOptions: room\.myHeroOptions,[\s\S]*?\}\}/);
  assert.match(pageSource, /<WaitingRoomView room=\{\{[\s\S]*?testHandPreset: room\.testHandPreset,[\s\S]*?\}\}/);
  assertNoRawHomeEntryRoomProps(`${pageSource}\n${gameRoomSource}`);
  assert.match(gameRoomSource, /<HeroDetailsPreviewView hero=\{infoHero\}/, "GameRoom keeps the existing details-preview composition site");
  assert.match(waitingSource, /const key = `\$\{room\.code\}:\$\{room\.isTestRoom \? "test" : "normal"\}:\$\{room\.testHandPreset\?\.revision \?\? 0\}`/);
});

test("G1 Home entry ownership guards reject raw Room props and composition-root imports", () => {
  for (const source of [
    "<HeroSelectionView room={room} />",
    "<WaitingRoomView room={room} />",
  ]) assert.throws(() => assertNoRawHomeEntryRoomProps(source));
  assert.doesNotThrow(() => assertNoRawHomeEntryRoomProps(
    "<HeroSelectionView room={{ code: room.code, myHeroOptions: room.myHeroOptions }} />",
  ));
  assert.doesNotThrow(() => assertNoRawHomeEntryRoomProps(
    "<WaitingRoomView room={{ code: room.code, testHandPreset: room.testHandPreset }} />",
  ));

  for (const source of [
    'import { Room } from "../app/page.tsx";',
    'import { GameRoom } from "game-room.ts";',
    'import { GameRoom } from "./game-room";',
    'import { GameRoom } from "../../components/game/game-room.tsx";',
    'import { GameRoom } from "app/components/game/game-room.ts";',
    'import { GameRoom } from "app/components/game/game-room";',
  ]) assert.throws(() => assertNoCompositionRootImports(source));
  assert.doesNotThrow(() => assertNoCompositionRootImports(
    'import { heroDefinition } from "../hero-view-helpers.ts";',
  ));
});

test("G1 shared Hero helpers preserve existing names, fallback and definition projection", () => {
  assert.equal(heroName("cao-cao"), "Cao Cao");
  assert.equal(heroName(null), "Unknown");
  assert.deepEqual(heroSkillNames({ id: "cao-cao", skills: [{ name: "Ambition", description: "fixture" }] }), ["Ambition"]);
  assert.deepEqual(heroSkillNames({ id: "cao-cao", skills: undefined }), [findHero("cao-cao").skills[0].name]);
  assert.deepEqual(heroSkillNames({ id: "cao-cao", skills: [] }), [], "an explicit empty skill list remains empty");
  assert.deepEqual(heroDefinition("cao-cao"), {
    id: "cao-cao",
    name: "Cao Cao",
    faction: "Wei",
    hp: 4,
    ability: findHero("cao-cao").ability,
    skills: findHero("cao-cao").skills,
    skill: findHero("cao-cao").skills[0].name,
  });
  assert.equal(heroDefinition("missing-hero"), null);
  assert.match(helperSource, /HEROES\.find\(\(candidate\) => candidate\.id === id\)/);
});

test("G1 Brand/Role and waiting-room markup retains host, seat-count and legacy lobby behavior", () => {
  assert.match(renderToStaticMarkup(React.createElement(Brand)), /class="brand"[\s\S]*Three Kingdoms[\s\S]*Classic card game/);
  assert.match(renderToStaticMarkup(React.createElement(Role, { title: "Lord", glyph: "主" })), /class="mini-role"[\s\S]*主[\s\S]*Lord/);

  const three = renderToStaticMarkup(React.createElement(WaitingRoom, waitingProps(waitingRoom({ count: 3 }))));
  assert.match(three, /3 \/ 4 players/);
  assert.equal((three.match(/class="seat filled"/g) ?? []).length, 3);
  assert.match(three, /disabled="">Need 1 more/);

  const four = renderToStaticMarkup(React.createElement(WaitingRoom, waitingProps(waitingRoom({ count: 4 }))));
  assert.match(four, /<button class="gold-button">Start game<\/button>/);

  const six = renderToStaticMarkup(React.createElement(WaitingRoom, waitingProps(waitingRoom({ count: 6, maxPlayers: 6 }))));
  assert.match(six, /6 \/ 6 players/);
  assert.equal((six.match(/class="seat filled"/g) ?? []).length, 6);

  const legacy = renderToStaticMarkup(React.createElement(WaitingRoom, waitingProps(waitingRoom({ count: 7, maxPlayers: 8 }))));
  assert.match(legacy, /7 \/ 6 players/);
  assert.match(legacy, /This legacy lobby has more than six players/);
  assert.equal((legacy.match(/class="seat filled"/g) ?? []).length, 7);
  assert.doesNotMatch(legacy, /Open seat/);
  assert.match(legacy, /<button class="gold-button" disabled="">Start game<\/button>/);

  const nonHostRoom = waitingRoom({ count: 4, host: false });
  const nonHost = renderToStaticMarkup(React.createElement(WaitingRoom, waitingProps(nonHostRoom)));
  assert.match(nonHost, /Waiting for the host to start/);
  assert.doesNotMatch(nonHost, /Start game|Enable Test Game|TEST PLAYERS TO ADD/);

  const enableCalls = [];
  withActEnvironment(() => {
    let renderer;
    act(() => { renderer = TestRenderer.create(React.createElement(WaitingRoom, waitingProps(waitingRoom(), { onEnableTestRoom: () => enableCalls.push("enabled") }))); });
    const enableButton = renderer.root.findAllByType("button").find((button) => button.children.join("").includes("Enable Test Game"));
    assert.ok(enableButton, "only the host's waiting-room view exposes the Test Game command");
    act(() => enableButton.props.onClick());
    assert.deepEqual(enableCalls, ["enabled"]);
    act(() => renderer.unmount());
  });
});

test("G1 TEST waiting controls keep test-player counts and exact preset revision payloads", () => {
  const addCalls = [];
  const room = waitingRoom({ count: 2, isTestRoom: true, testHandPreset: { id: "random", handsBySeat: {}, revision: 17 } });
  withActEnvironment(() => {
    let renderer;
    act(() => { renderer = TestRenderer.create(React.createElement(WaitingRoom, waitingProps(room, { onAddTestPlayers: (count) => addCalls.push(count) }))); });
    const addCount = renderer.root.findByProps({ "aria-label": "Test players to add" });
    assert.equal(addCount.props.value, 2);
    act(() => addCount.props.onChange({ target: { value: "1" } }));
    const addButton = renderer.root.findAllByType("button").find((button) => button.children.join("").includes("Add 1 Test Player"));
    assert.ok(addButton);
    act(() => addButton.props.onClick());
    assert.deepEqual(addCalls, [1]);

    const configureCalls = [];
    const savedRoom = waitingRoom({ count: 4, isTestRoom: true, testHandPreset: { id: "random", handsBySeat: {}, revision: 17 } });
    act(() => renderer.update(React.createElement(WaitingRoom, waitingProps(savedRoom, { onConfigureTestHands: (...args) => configureCalls.push(args) }))));
    const preset = renderer.root.findByProps({ "aria-label": "Preset Hands" });
    act(() => preset.props.onChange({ target: { value: "custom" } }));
    const firstCard = renderer.root.findByProps({ "aria-label": "Player 1 starting card 1" });
    act(() => firstCard.props.onChange({ target: { value: "Attack" } }));
    const saveButton = renderer.root.findAllByType("button").find((button) => button.children.join("").includes("Save Preset"));
    assert.ok(saveButton && !saveButton.props.disabled);
    act(() => saveButton.props.onClick());
    assert.deepEqual(configureCalls, [["custom", { 0: ["Attack"] }, 17]], "the host saves the exact draft and expected server revision");
    act(() => renderer.unmount());
  });
});

test("G1 dirty or incompatible saved presets disable starting and revision changes remount the editor", () => {
  const room = waitingRoom({ count: 4, isTestRoom: true, testHandPreset: { id: "random", handsBySeat: {}, revision: 2 } });
  withActEnvironment(() => {
    let renderer;
    act(() => { renderer = TestRenderer.create(React.createElement(WaitingRoom, waitingProps(room))); });
    act(() => renderer.root.findByProps({ "aria-label": "Preset Hands" }).props.onChange({ target: { value: "custom" } }));
    const dirtyStart = renderer.root.findAllByType("button").find((button) => button.children.join("").includes("Start game"));
    assert.ok(dirtyStart.props.disabled, "an unsaved test preset does not enable Start");

    const incompatible = waitingRoom({ count: 5, maxPlayers: 6, isTestRoom: true, testHandPreset: { ...testHandPresetFor("duel_chain"), revision: 3 } });
    act(() => renderer.update(React.createElement(WaitingRoom, waitingProps(incompatible))));
    const warning = renderer.root.findAll((node) => node.type === "p" && node.props.role === "status").map((node) => node.children.join("")).join(" ");
    assert.match(warning, /exactly four players/);
    const invalidStart = renderer.root.findAllByType("button").find((button) => button.children.join("").includes("Start game"));
    assert.ok(invalidStart.props.disabled, "an incompatible saved preset prevents starting an otherwise startable five-player room");

    act(() => renderer.root.findByProps({ "aria-label": "Preset Hands" }).props.onChange({ target: { value: "custom" } }));
    assert.equal(renderer.root.findByProps({ "aria-label": "Preset Hands" }).props.value, "custom");
    const revised = waitingRoom({ count: 4, isTestRoom: true, testHandPreset: { ...testHandPresetFor("duel_chain"), revision: 4 } });
    act(() => renderer.update(React.createElement(WaitingRoom, waitingProps(revised))));
    assert.equal(renderer.root.findByProps({ "aria-label": "Preset Hands" }).props.value, "duel_chain", "the exact preset revision key remounts local editor state from the new server preset");
    act(() => renderer.unmount());
  });
});

test("G1 normal Lord and non-Lord selection show only the viewer's private candidates", () => {
  const lordCandidates = ["cao-cao", "liu-bei", "sun-quan", "simayi", "xiahou-dun"].map(findHero);
  const lord = heroRoom({ role: "Lord", candidates: lordCandidates.map((hero) => hero.id) });
  const lordHtml = renderToStaticMarkup(React.createElement(HeroSelection, { room: { ...lord, myHeroOptions: lordCandidates }, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  assert.match(lordHtml, /As Lord, choose from five generals/);
  assert.equal((lordHtml.match(/class="hero-choice-wrap/g) ?? []).length, 5);
  for (const hero of lordCandidates) assert.ok(lordHtml.includes(`data-hero-art-id="${hero.id}"`), `${hero.name} is in the viewer's Lord candidates`);
  assert.doesNotMatch(lordHtml, /Lu Xun/, "another player's chosen hero stays private in normal selection");

  const nonLordCandidates = ["zhang-liao", "zhen-ji", "zhang-fei"].map(findHero);
  const nonLord = heroRoom({ role: "Rebel", candidates: nonLordCandidates.map((hero) => hero.id) });
  const nonLordHtml = renderToStaticMarkup(React.createElement(HeroSelection, { room: { ...nonLord, myHeroOptions: nonLordCandidates }, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  assert.match(nonLordHtml, /Your secret role is Rebel/);
  assert.match(nonLordHtml, /Choose one of your three private candidates/);
  assert.equal((nonLordHtml.match(/class="hero-choice-wrap/g) ?? []).length, 3);
  for (const hero of nonLordCandidates) assert.ok(nonLordHtml.includes(`data-hero-art-id="${hero.id}"`));
  assert.doesNotMatch(nonLordHtml, /data-hero-art-id="cao-cao"|Cao Cao/, "the Lord's candidates are not included in a non-Lord view");
});

test("G1 TEST controller can choose a private candidate while a waiting viewer sees no candidate list", () => {
  const chosen = [];
  const room = heroRoom({ role: "Rebel", candidates: ["cao-cao", "zhang-liao"], test: true, controller: true });
  withActEnvironment(() => {
    let renderer;
    act(() => { renderer = TestRenderer.create(React.createElement(HeroSelection, { room, busy: false, error: "", onChoose: (heroId) => chosen.push(heroId), onLeave: () => {} })); });
    const select = renderer.root.findByProps({ "aria-label": "Choose a test hero for Viewer" });
    act(() => select.props.onChange({ target: { value: "zhang-liao" } }));
    const confirm = renderer.root.findAllByType("button").find((button) => button.props.className === "gold-button");
    assert.ok(confirm);
    assert.match(confirm.children.join(""), /Confirm Zhang Liao/);
    act(() => confirm.props.onClick());
    assert.deepEqual(chosen, ["zhang-liao"]);
    act(() => renderer.unmount());
  });

  const waiting = { ...room, isMyAction: false, actionPlayerId: "p1" };
  const waitingHtml = renderToStaticMarkup(React.createElement(HeroSelection, { room: waiting, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  assert.match(waitingHtml, /Waiting for Host to choose/);
  assert.match(waitingHtml, /Your private candidates are ready/);
  assert.doesNotMatch(waitingHtml, /test-hero-picker|hero-choice-grid|Cao Cao|Zhang Liao/);
  const chosenWait = { ...room, isMyAction: true, players: room.players.map((player) => player.id === "p2" ? { ...player, hero: "zhang-liao", generalReady: true } : player) };
  const chosenWaitHtml = renderToStaticMarkup(React.createElement(HeroSelection, { room: chosenWait, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  assert.match(chosenWaitHtml, /Your general is chosen/);
  assert.match(chosenWaitHtml, /Zhang Liao/);
  assert.doesNotMatch(chosenWaitHtml, /data-testid="test-hero-picker"/);
});

test("G1 Hero details preserve outside dismissal, opener focus exception, resize measurement and cleanup", () => {
  const original = {
    window: globalThis.window,
    document: globalThis.document,
    Node: globalThis.Node,
    ResizeObserver: globalThis.ResizeObserver,
    getComputedStyle: globalThis.getComputedStyle,
    actEnvironment: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  const documentAdded = [];
  const documentRemoved = [];
  const windowAdded = [];
  const windowRemoved = [];
  const viewportAdded = [];
  const viewportRemoved = [];
  const observers = [];
  const seatBounds = { bottom: 250 };
  const table = {
    getBoundingClientRect: () => ({ top: 50, bottom: 550, height: 500 }),
    querySelectorAll: (selector) => selector === ".player-board .opponent-player-card[data-player-anchor]" ? [seat] : [],
  };
  const seat = { getBoundingClientRect: () => ({ left: 0, right: 150, bottom: seatBounds.bottom }) };
  const dock = { getBoundingClientRect: () => ({ top: 460 }) };
  const viewport = {
    addEventListener: (name, callback) => viewportAdded.push([name, callback]),
    removeEventListener: (name, callback) => viewportRemoved.push([name, callback]),
  };
  class FakeNode {}
  const inside = new FakeNode();
  const openerTarget = new FakeNode();
  const outside = new FakeNode();
  const opener = { contains: (target) => target === openerTarget };
  let stage;
  let panel;
  let focusCalls = 0;
  let closed = [];
  globalThis.Node = FakeNode;
  globalThis.window = {
    visualViewport: viewport,
    addEventListener: (name, callback) => windowAdded.push([name, callback]),
    removeEventListener: (name, callback) => windowRemoved.push([name, callback]),
  };
  globalThis.document = {
    querySelector: (selector) => selector === ".local-player-dock" ? dock : null,
    addEventListener: (name, callback) => documentAdded.push([name, callback]),
    removeEventListener: (name, callback) => documentRemoved.push([name, callback]),
  };
  globalThis.getComputedStyle = () => ({ top: "20px", bottom: "10px" });
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
  };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const createNodeMock = (element) => {
    const node = {
      className: element.props.className ?? "",
      style: { top: "", bottom: "" },
      closest: (selector) => selector === ".play-table" ? table : null,
      getBoundingClientRect: () => ({ left: 0, right: 150 }),
      contains: (target) => target === inside,
      focus: () => { focusCalls += 1; },
    };
    if (node.className.includes("hero-details-stage")) stage = node;
    if (node.className.includes("hero-details-panel")) panel = node;
    return node;
  };
  try {
    withActEnvironment(() => {
      let renderer;
      act(() => { renderer = TestRenderer.create(React.createElement(HeroDetailsPreview, {
        hero: findHero("huang-yueying"),
        onClose: (restoreFocus) => closed.push(restoreFocus),
        returnFocusTo: opener,
      }), { createNodeMock }); });
      assert.equal(focusCalls, 1, "the same close control receives initial focus without scrolling");
      assert.equal(stage.style.top, "208px");
      assert.equal(stage.style.bottom, "98px");
      assert.equal(observers.length, 1);
      assert.deepEqual(observers[0].targets, [table, dock, seat]);
      assert.equal(windowAdded.filter(([name]) => name === "resize").length, 1);
      assert.equal(viewportAdded.filter(([name]) => name === "resize").length, 1);

      const pointer = documentAdded.find(([name]) => name === "pointerdown")[1];
      pointer({ target: inside });
      pointer({ target: openerTarget });
      assert.deepEqual(closed, [], "inside and opener taps preserve the preview");
      pointer({ target: outside });
      assert.deepEqual(closed, [false], "outside tap dismisses without moving focus");

      seatBounds.bottom = 300;
      act(() => observers[0].callback([]));
      assert.equal(stage.style.top, "258px", "the existing ResizeObserver recomputes the safe stage boundary");

      const closeButton = renderer.root.findByProps({ "aria-label": "Close Huang Yueying details" });
      act(() => closeButton.props.onClick());
      assert.deepEqual(closed, [false, undefined], "the close button uses the default focus-restoring close path");
      act(() => renderer.unmount());
      assert.equal(observers[0].disconnected, true);
      assert.equal(documentRemoved.some(([name, callback]) => name === "pointerdown" && callback === pointer), true);
      assert.equal(windowRemoved.some(([name]) => name === "resize"), true);
      assert.equal(viewportRemoved.some(([name]) => name === "resize"), true);
      assert.ok(panel);
    });
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});

test("G1 pre-game Hero information remains a separate private dialog", () => {
  const hero = findHero("simayi");
  const html = renderToStaticMarkup(React.createElement(HeroInfoDialog, { hero, onClose: () => {} }));
  assert.match(html, /class="card-info-dialog hero-info-dialog" role="dialog" aria-modal="true"/);
  assert.match(html, /Only you can see this information/);
  assert.match(html, /Necromancy/);
});

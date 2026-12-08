import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { OpponentPublicInspector } from "../app/components/game/opponent-public-inspector.tsx";

const pageSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const gameRoomSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
const compositionSource = `${pageSource}\n${gameRoomSource}`;
const inspectorSource = readFileSync(new URL("../app/components/game/opponent-public-inspector.tsx", import.meta.url), "utf8");
const interactionStageSource = readFileSync(new URL("../app/components/game/interaction-stage.tsx", import.meta.url), "utf8");
const privateSentinels = ["PRIVATE-HAND-CARD-IDENTITY", "PRIVATE-HIDDEN-ROLE", "PRIVATE-VIEWER-TOKEN"];
const equipment = { id: "public-equipment-1", kind: "ZhugeCrossbow", suit: "♣", rank: "A" };
const judgement = { id: "public-judgement-1", kind: "Lightning", suit: "♠", rank: "2" };
const publicSkill = { name: "Public Skill", description: "A public skill description." };

function inspectorProps(overrides = {}) {
  return {
    player: {
      id: "opponent-1",
      name: "Public Opponent",
      hero: { id: "liu-bei", name: "Liu Bei", faction: "Shu", hp: 4, ability: "Public ability", skills: [publicSkill] },
      hp: 3,
      maxHp: 4,
      handCount: 1,
      equipmentCards: [equipment],
      judgementCards: [judgement],
      handCards: [{ id: privateSentinels[0], kind: "Peach", suit: "♥", rank: "3" }],
      role: privateSentinels[1],
      viewerToken: privateSentinels[2],
    },
    playerCount: 4,
    ...overrides,
  };
}

function withInspectorEnvironment(run) {
  const originals = {
    actEnvironment: globalThis.IS_REACT_ACT_ENVIRONMENT,
    resizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    return run();
  } finally {
    if (originals.actEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = originals.actEnvironment;
    if (originals.resizeObserver === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = originals.resizeObserver;
    if (originals.requestAnimationFrame === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originals.requestAnimationFrame;
    if (originals.cancelAnimationFrame === undefined) delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = originals.cancelAnimationFrame;
  }
}

test("GameRoom wires the extracted Inspector from its public-only projection", () => {
  assert.match(pageSource, /import \{ InteractionStage \} from "\.\/components\/game\/interaction-stage"/);
  assert.match(pageSource, /export \{ InteractionStage \}/, "page preserves the direct compatibility export");
  assert.match(interactionStageSource, /<OpponentPublicInspector\b[^>]*nestedCardDetailDismissRef=\{nestedCardDetailDismissRef\}/);
  assert.match(gameRoomSource, /inspectPlayer=\{opponentInspectionPresentation\}/);
  assert.match(gameRoomSource, /nestedCardDetailDismissRef=\{nestedInspectorCardDetailDismissRef\}/);
  assert.doesNotMatch(compositionSource, /function OpponentPublicInspector\s*\(/);
  assert.doesNotMatch(compositionSource, /function InteractionStage\s*\(/);
  assert.match(inspectorSource, /export function OpponentPublicInspector\s*\(/);
  assert.doesNotMatch(inspectorSource, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.match(interactionStageSource, /export function InteractionStage\s*\(/);
  assert.doesNotMatch(interactionStageSource, /from ["'][^"']*page(?:\.tsx)?["']/);

  const projection = gameRoomSource.match(/const opponentInspectionPresentation: LocalOpponentInspectionPresentation \| null = inspectionPlayer \? \{([\s\S]*?)\} : null;/);
  assert.ok(projection, "GameRoom builds the Inspector presentation from an identified opponent");
  const projectedKeys = [...projection[1].matchAll(/^\s{4}(\w+):/gm)].map((match) => match[1]);
  assert.deepEqual(projectedKeys, ["id", "name", "hero", "hp", "maxHp", "handCount", "equipmentCards", "judgementCards"]);
  assert.doesNotMatch(projection[1], /handCards|role|token|private/i);
});

test("the actual Inspector renders public details while omitting private hand and role data", () => {
  const html = renderToStaticMarkup(React.createElement(OpponentPublicInspector, inspectorProps({
    judgementInFlight: new Set([judgement.id]),
    equipmentArrivalPendingIds: new Set([equipment.id]),
  })));

  assert.match(html, /Public Opponent opponent inspection/);
  assert.match(html, /Hand · 1/);
  assert.match(html, /Public Skills/);
  assert.match(html, /Public Skill/);
  assert.match(html, /data-inspector-slot="weapon"/);
  assert.match(html, /data-inspector-slot="judgement-1"/);
  assert.equal((html.match(/data-card-face-density="miniature"/g) ?? []).length, 2,
    "actual Inspector equipment and judgement CardFaces use the shared miniature density");
  assert.doesNotMatch(html, /data-card-face-density="full"/,
    "Inspector slots do not render full-size rank/suit marks inside miniature cards");
  assert.match(html, /data-equipment-arrival-pending="true"/);
  assert.match(html, /visibility:hidden/);
  for (const sentinel of privateSentinels) assert.doesNotMatch(html, new RegExp(sentinel));
});

test("public card detail dismissal restores skill context and returns focus to its trigger", () => withInspectorEnvironment(() => {
  const nestedCardDetailDismissRef = { current: null };
  const nodes = [];
  const focusCalls = [];
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(OpponentPublicInspector, inspectorProps({ nestedCardDetailDismissRef })), {
      createNodeMock: (element) => {
        const node = {
          element,
          scrollTop: 0,
          scrollHeight: 0,
          clientHeight: 0,
          parentElement: null,
          closest: () => null,
          focus: (options) => focusCalls.push(options),
          blur() {},
        };
        nodes.push(node);
        return node;
      },
    });
  });

  try {
    assert.equal(typeof nestedCardDetailDismissRef.current, "function");
    assert.equal(nestedCardDetailDismissRef.current(), false, "dismissal reports no detail before one is open");

    const detailsNode = nodes.find((node) => String(node.element.props.className ?? "").split(/\s+/).includes("hero-focus-inspect-details"));
    assert.ok(detailsNode);
    const skillButton = renderer.root.findByProps({ "aria-label": "Show Public Skill description" });
    act(() => skillButton.props.onClick());
    assert.ok(renderer.root.findByProps({ "aria-label": "Public Skill skill details" }));
    const descriptionNode = nodes.find((node) => node.element.props.className === "hero-focus-inspect-skill-description");
    assert.ok(descriptionNode);
    detailsNode.scrollTop = 27;
    descriptionNode.scrollTop = 13;

    const trigger = { focus: (options) => focusCalls.push(options) };
    const equipmentButton = renderer.root.findByProps({ "aria-label": "Explain Zhuge Crossbow" });
    act(() => equipmentButton.props.onClick({ stopPropagation() {}, currentTarget: trigger }));
    assert.ok(renderer.root.findByProps({ "data-inspector-card-detail": "true" }));
    assert.equal(renderer.root.findByProps({ "aria-label": "Zhuge Crossbow public card explanation" }).props["aria-label"], "Zhuge Crossbow public card explanation");
    assert.match(renderer.root.findByProps({ className: "hero-focus-inspect-card-metadata" }).children.join(""), /A♣/);

    let dismissed;
    act(() => { dismissed = nestedCardDetailDismissRef.current(); });
    assert.equal(dismissed, true);
    assert.equal(renderer.root.findAllByProps({ "data-inspector-card-detail": "true" }).length, 0);
    assert.ok(renderer.root.findByProps({ "aria-label": "Public Skill skill details" }), "the prior skill context remains open");
    assert.equal(detailsNode.scrollTop, 27);
    assert.equal(descriptionNode.scrollTop, 13);
    assert.deepEqual(focusCalls, [{ preventScroll: true }]);
    assert.equal(nestedCardDetailDismissRef.current(), false, "a repeated dismissal does not claim to close another detail");
  } finally {
    act(() => renderer.unmount());
  }
}));

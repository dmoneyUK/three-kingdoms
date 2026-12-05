import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useActiveSkillDraftController } from "../app/interaction/active-skill-draft.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const option = (selection = {
  type: "cards",
  min: 1,
  max: 2,
  eligibleCardIds: ["opaque:hand-1", "opaque:equipment-1"],
  targetIds: ["p2", "p3", "p4"],
  targetMin: 2,
  targetMax: 2,
}) => ({ effectId: "skill_effect", label: "Skill", description: "Choose a legal selection.", selection });

function input(overrides = {}) {
  const currentAction = overrides.currentAction ?? {
    version: 3,
    kind: "turn",
    actorId: "p1",
    deadline: 0,
    reason: "Use a skill",
    legalActions: ["trigger"],
  };
  return {
    roomCode: "ROOM-1",
    viewerId: "p1",
    actionRevision: "decision-1",
    phase: "play",
    turnSeat: 0,
    isMyAction: true,
    currentAction,
    options: [option()],
    ...overrides,
  };
}

function renderController(initialInput) {
  let latest;
  let activeInput = initialInput;
  function Probe() {
    latest = useActiveSkillDraftController(activeInput);
    return null;
  }
  let root;
  act(() => {
    root = TestRenderer.create(React.createElement(Probe));
  });
  const settleEffects = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 1)); });
  const update = (nextInput) => act(() => { activeInput = nextInput; root.update(React.createElement(Probe)); });
  return { get current() { return latest; }, update, settleEffects, close: () => act(() => root.unmount()) };
}

test("active skill draft submits only current eligible opaque cards and preserves target order", async () => {
  const controller = renderController(input());
  await controller.settleEffects();
  act(() => assert.equal(controller.current.toggleSkill("skill_effect"), "activated"));
  act(() => {
    controller.current.toggleCard("opaque:hand-1");
    controller.current.toggleCard("not-eligible");
    controller.current.toggleCard("opaque:equipment-1");
    controller.current.toggleCard("opaque:third");
    controller.current.toggleTarget("p3");
    controller.current.toggleTarget("p2");
    controller.current.toggleTarget("not-eligible");
  });

  assert.equal(controller.current.activeSkillStateIsCurrent, true);
  assert.equal(controller.current.activeSkillComplete, true);
  assert.deepEqual(controller.current.activeSkillSubmission, {
    providerId: "skill_effect",
    cardIds: ["opaque:hand-1", "opaque:equipment-1"],
    targetIds: ["p3", "p2"],
  });
  controller.close();
});

test("active skill draft can be cancelled and deselected before submission", async () => {
  const controller = renderController(input({
    options: [option({ type: "target", min: 1, max: 1, targetIds: ["p2"] })],
  }));
  await controller.settleEffects();
  act(() => assert.equal(controller.current.toggleSkill("skill_effect"), "activated"));
  act(() => controller.current.toggleTarget("p2"));
  assert.equal(controller.current.activeSkillComplete, true);
  act(() => controller.current.cancel());
  assert.equal(controller.current.selectedEffectId, "");
  assert.equal(controller.current.activeSkillDraft, null);
  assert.equal(controller.current.activeSkillSubmission, null);
  controller.close();
});

test("changed decision and viewer identities fail closed before reset effects run", async () => {
  for (const changed of [
    { actionRevision: "decision-2" },
    { viewerId: "p2" },
    { roomCode: "ROOM-2" },
  ]) {
    const controller = renderController(input());
    await controller.settleEffects();
    act(() => controller.current.toggleSkill("skill_effect"));
    act(() => controller.current.toggleCard("opaque:hand-1"));

    controller.update(input({ ...changed }));
    let submitted = false;
    assert.equal(controller.current.activeSkillStateIsCurrent, false);
    assert.equal(controller.current.activeSkillSubmission, null);
    assert.equal(await controller.current.confirm({ authorized: true, ready: true, submit: async () => { submitted = true; return true; } }), false);
    assert.equal(submitted, false);
    await controller.settleEffects();
    assert.equal(controller.current.selectedEffectId, "");
    controller.close();
  }
});

test("active skill confirm blocks concurrent duplicates and never retries a rejected submit", async () => {
  const controller = renderController(input({
    options: [option({ type: "target", min: 1, max: 1, targetIds: ["p2"] })],
  }));
  await controller.settleEffects();
  act(() => controller.current.toggleSkill("skill_effect"));
  act(() => controller.current.toggleTarget("p2"));

  let resolveFirst;
  let submissions = 0;
  const submit = () => {
    submissions += 1;
    if (submissions === 1) return new Promise((resolve) => { resolveFirst = resolve; });
    return Promise.resolve(true);
  };
  const request = { authorized: true, ready: true, submit };
  const first = controller.current.confirm(request);
  assert.equal(await controller.current.confirm(request), false);
  assert.equal(submissions, 1);
  resolveFirst(false);
  assert.equal(await first, false);
  assert.equal(submissions, 1, "a rejected submit is not retried automatically");
  assert.equal(await controller.current.confirm({ ...request, authorized: false }), false);
  assert.equal(submissions, 1);
  controller.close();
});

test("active skill activation requires the viewer to own a legal CurrentAction trigger", async () => {
  for (const blocked of [
    input({ isMyAction: false }),
    input({ currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "No trigger", legalActions: [] } }),
    input({ currentAction: { version: 3, kind: "turn", actorId: "p2", deadline: 0, reason: "Other actor", legalActions: ["trigger"] } }),
  ]) {
    const controller = renderController(blocked);
    await controller.settleEffects();
    assert.equal(controller.current.toggleSkill("skill_effect"), "ignored");
    assert.equal(controller.current.selectedEffectId, "");
    controller.close();
  }
});

test("GameRoom delegates the only active skill draft owner without exposing it to public stage", () => {
  const gameRoom = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
  const publicStageView = readFileSync(new URL("../app/components/game/public-stage-view.tsx", import.meta.url), "utf8");
  const source = readFileSync(new URL("../app/interaction/active-skill-draft.ts", import.meta.url), "utf8");
  const publicStageStart = gameRoom.indexOf("<PublicStageView");
  const publicStageEnd = gameRoom.indexOf("/>\n", publicStageStart);
  assert.notEqual(publicStageStart, -1);
  assert.notEqual(publicStageEnd, -1);
  assert.match(gameRoom, /useActiveSkillDraftController\(/);
  assert.doesNotMatch(gameRoom, /setActiveSkillSelectionState|setKingSkillId/);
  assert.match(gameRoom, /activeSkillDraftController\.confirm\(/);
  assert.doesNotMatch(gameRoom.slice(publicStageStart, publicStageEnd), /activeSkill/i);
  assert.doesNotMatch(publicStageView, /activeSkill/i);
  assert.match(source, /actionRevision: string/);
  assert.match(source, /viewerId: string/);
  assert.doesNotMatch(source, /PresentationSnapshot|PublicCardDisplay|endTurnConfirmation|responseTimer/i);
  assert.doesNotMatch(source, /from ["'][^"']*page(?:\.tsx)?["']/);
});

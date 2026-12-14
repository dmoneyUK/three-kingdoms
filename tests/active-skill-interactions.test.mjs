import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { Countdown, GameRoom as GameRoomComponent, GameRoomErrorBoundary, HERO_PASSIVE_SKILL_NAMES, HERO_SKILL_EFFECT_IDS, HERO_SKILL_RESPONSE_IDS } from "../app/page.tsx";
import { RoomSessionStore } from "../app/room-session/room-session-store.ts";
import { gameplayDeclineButtonClassName } from "../app/semantic-action-style.ts";
import { normalizeRoomData } from "../game/room-safety.js";
import { buildPresentationClientView } from "../game/presentation-client.ts";
import { buildGroupScopePreview } from "../game/group-scope-preview.ts";
import { IMPLEMENTED_STANDARD_HEROES } from "../game/heroes.ts";
import { HERO_PASSIVE_SKILL_NAMES as actionCopyPassiveSkills, HERO_SKILL_EFFECT_IDS as actionCopySkillEffects,
  HERO_SKILL_RESPONSE_IDS as actionCopySkillResponses } from "../app/interaction/game-room-action-copy.ts";

const card = (id, kind = "Attack", suit = "♠") => ({ id, kind, suit, rank: "A" });

test("page compatibility exports are the direct action-copy registry bindings", () => {
  assert.equal(HERO_SKILL_EFFECT_IDS, actionCopySkillEffects);
  assert.equal(HERO_PASSIVE_SKILL_NAMES, actionCopyPassiveSkills);
  assert.equal(HERO_SKILL_RESPONSE_IDS, actionCopySkillResponses);
});

function renderGameRoom(props) {
  const roomSessionStore = new RoomSessionStore();
  roomSessionStore.setSession({ roomCode: props.room.code, viewerId: props.room.meId, epoch: 1, active: true });
  roomSessionStore.publish(props.room);
  return React.createElement(GameRoomComponent, { ...props, roomSessionStore, sessionEpoch: 1 });
}

function installRenderEnvironment() {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.window = { addEventListener: () => {}, removeEventListener: () => {}, setInterval, clearInterval, confirm: () => false };
  globalThis.document = { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.localStorage = { removeItem: () => {} };
}

test("implemented Hero skills all have an explicit Local Skills control category", () => {
  const conversionSkills = new Set(["guan-yu:God of War", "zhao-yun:Braveheart"]);
  const roster = new Map(IMPLEMENTED_STANDARD_HEROES.map((hero) => [hero.id, new Set(hero.skills.map((skill) => skill.name))]));

  for (const [registryName, registry] of [
    ["active trigger", HERO_SKILL_EFFECT_IDS],
    ["response", HERO_SKILL_RESPONSE_IDS],
  ]) {
    for (const [heroId, skills] of Object.entries(registry)) {
      assert.ok(roster.has(heroId), `${registryName} registry references non-implemented Hero ${heroId}`);
      for (const [skillName, providerIds] of Object.entries(skills)) {
        assert.ok(roster.get(heroId).has(skillName), `${registryName} registry references unknown skill ${heroId}/${skillName}`);
        assert.ok(providerIds.length > 0, `${registryName} registry has no authority ID for ${heroId}/${skillName}`);
      }
    }
  }
  for (const [heroId, skillNames] of Object.entries(HERO_PASSIVE_SKILL_NAMES)) {
    assert.ok(roster.has(heroId), `passive registry references non-implemented Hero ${heroId}`);
    for (const skillName of skillNames) assert.ok(roster.get(heroId).has(skillName), `passive registry references unknown skill ${heroId}/${skillName}`);
  }

  for (const hero of IMPLEMENTED_STANDARD_HEROES) {
    for (const skill of hero.skills) {
      const key = `${hero.id}:${skill.name}`;
      const categories = [
        (HERO_SKILL_EFFECT_IDS[hero.id]?.[skill.name]?.length ?? 0) > 0 && "active trigger",
        (HERO_SKILL_RESPONSE_IDS[hero.id]?.[skill.name]?.length ?? 0) > 0 && "response",
        HERO_PASSIVE_SKILL_NAMES[hero.id]?.includes(skill.name) && "passive",
        conversionSkills.has(key) && "authoritative card conversion",
      ].filter(Boolean);
      assert.ok(categories.length > 0, `${key} has no Local Skills category`);
      if (HERO_PASSIVE_SKILL_NAMES[hero.id]?.includes(skill.name)) {
        assert.deepEqual(categories, ["passive"], `${key} must not be falsely registered as an actionable local skill`);
      }
    }
  }
});

function activeSkillRoom(skill) {
  const players = [
    { id: "p1", name: "ACTIVE HERO", seat: 0, hero: skill.hero, hp: skill.hero === "sun-shangxiang" ? 3 : 4, maxHp: skill.hero === "sun-shangxiang" ? 3 : 4, alive: true, connected: true, handCount: skill.cardIds.length, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
    { id: "p2", name: "TARGET ONE", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    { id: "p3", name: "TARGET TWO", seat: 2, hero: "sun-quan", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
    ...(skill.extraPlayer ? [{ id: skill.extraPlayer.id, name: skill.extraPlayer.name, seat: 3, hero: "cao-cao", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" }] : []),
  ];
  const selection = skill.selectionType === "target"
    ? { type: "target", targetIds: skill.targetIds, min: skill.targetMin, max: skill.targetMax }
    : { type: "cards", min: skill.min, max: skill.max, eligibleCardIds: skill.cardIds, targetIds: skill.targetIds, targetMin: skill.targetMin, targetMax: skill.targetMax };
  return normalizeRoomData({
    code: `INTERACTION-${skill.effectId}`, status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [], players,
    myHand: skill.cardIds.map((id, index) => card(id, index % 2 ? "Dodge" : "Attack", index % 2 ? "♣" : "♠")), turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play cards or use a hero skill", isMyAction: true,
    actionRevision: "interaction-revision", phase: skill.phase ?? "play",
    currentAction: { version: 3, kind: skill.triggerEvent ? "trigger" : "turn", actorId: "p1", deadline: 0, reason: skill.triggerEvent ? "Choose a trigger" : "Play cards or use a hero skill", legalActions: ["trigger", "decline_trigger"], ...(skill.triggerEvent ? { triggerEvent: skill.triggerEvent } : {}), triggerOptions: [{ effectId: skill.effectId, label: skill.label, selection }] },
  });
}

function normalHalberdTargetRoom() {
  return normalizeRoomData({
    code: "HALBERD-TARGET-UI", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "ATTACKER", seat: 0, hero: "zhang-fei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [{ id: "halberd", kind: "SkyPiercingHalberd", suit: "♠", rank: "Q" }], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "FIRST TARGET", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
      { id: "p3", name: "SECOND TARGET", seat: 2, hero: "sun-quan", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
    ],
    myHand: [card("halberd-attack", "Attack")], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play a card", isMyAction: true,
    actionRevision: "halberd-target-revision", phase: "play", currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play a card", legalActions: ["play_card", "end_turn"], canDeclareAttack: true, playPhaseActions: [{ cardId: "halberd-attack", canPlayAs: "attack" }], playTargetEligibility: [{ mode: "card", cardId: "halberd-attack", effectiveKind: "Attack", eligibleTargetIds: ["p2", "p3"], rejections: [] }] },
  });
}

function normalStealTargetRoom() {
  const steal = card("steal-card", "Steal", "♦");
  const dismantle = card("dismantle-card", "Dismantle", "♣");
  return normalizeRoomData({
    code: "STEAL-TARGET-UI", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "SOURCE", seat: 0, hero: "cao-cao", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "LEGAL TARGET", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [steal, dismantle], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play a card", isMyAction: true,
    actionRevision: "steal-target-revision", phase: "play", currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play a card", legalActions: ["play_card", "end_turn"], playTargetEligibility: [{ mode: "card", cardId: "steal-card", effectiveKind: "Steal", eligibleTargetIds: ["p2"], rejections: [] }, { mode: "card", cardId: "dismantle-card", effectiveKind: "Dismantle", eligibleTargetIds: ["p2"], rejections: [] }] },
  });
}

function normalWushengTargetRoom() {
  return normalizeRoomData({
    code: "WUSHENG-TARGET-UI", status: "playing", maxPlayers: 2, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "GUAN YU", seat: 0, hero: "guan-yu", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "TARGET", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [{ id: "wusheng-card", kind: "Dodge", suit: "♥", rank: "Q" }], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play a card", isMyAction: true,
    actionRevision: "wusheng-target-revision", phase: "play", currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play a card", legalActions: ["play_card"], canDeclareAttack: true, playPhaseActions: [{ cardId: "wusheng-card", canPlayAs: "attack" }], playTargetEligibility: [{ mode: "card", cardId: "wusheng-card", effectiveKind: "Attack", eligibleTargetIds: ["p2"], rejections: [] }] },
  });
}

function normalLongdanTargetRoom() {
  return normalizeRoomData({
    code: "LONGDAN-TARGET-UI", status: "playing", maxPlayers: 2, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "ZHAO YUN", seat: 0, hero: "zhao-yun", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "TARGET", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [{ id: "longdan-card", kind: "Dodge", suit: "♠", rank: "Q" }], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play a card", isMyAction: true,
    actionRevision: "longdan-target-revision", phase: "play", currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play a card", legalActions: ["play_card"], canDeclareAttack: true, playPhaseActions: [{ cardId: "longdan-card", canPlayAs: "attack" }], playTargetEligibility: [{ mode: "card", cardId: "longdan-card", effectiveKind: "Attack", eligibleTargetIds: ["p2"], rejections: [] }] },
  });
}

function serpentTargetRoom() {
  return normalizeRoomData({
    code: "SERPENT-TARGET-UI", status: "playing", maxPlayers: 2, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "ATTACKER", seat: 0, hero: "zhang-fei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 2, equipmentCards: [{ id: "serpent-spear", kind: "SerpentSpear", suit: "♠", rank: "Q" }], judgementCards: [], attackRange: 3, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "TARGET", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [card("serpent-cost-one", "Peach"), card("serpent-cost-two", "Dodge")], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play a card", isMyAction: true,
    actionRevision: "serpent-target-revision", phase: "play", currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play a card", legalActions: ["play_card", "serpent_spear_attack"], canDeclareAttack: true, playPhaseActions: [], playTargetEligibility: [{ mode: "serpent_spear_attack", effectiveKind: "Attack", eligibleTargetIds: ["p2"], rejections: [] }] },
  });
}

function borrowedSwordTargetRoom({ selfTargetOnly = false } = {}) {
  const players = [
    { id: "p1", name: "SOURCE", seat: 0, hero: "cao-cao", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
    { id: "p2", name: "WEAPON HOLDER", seat: 1, hero: "zhang-fei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [{ id: "borrowed-weapon", kind: "GreenDragonBlade", suit: "♠", rank: "Q" }], judgementCards: [], attackRange: 3, distance: 1, isHost: false, role: "Rebel" },
    ...(!selfTargetOnly ? [
      { id: "p3", name: "LEGAL TARGET", seat: 2, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
      { id: "p4", name: "DEFEATED TARGET", seat: 3, hero: "sun-quan", hp: 0, maxHp: 4, alive: false, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ] : []),
  ];
  return normalizeRoomData({
    code: "BORROWED-SWORD-TARGET-UI", status: "playing", maxPlayers: selfTargetOnly ? 2 : 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players,
    myHand: [], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Choose a target for Borrowed Sword", isMyAction: true,
    actionRevision: "borrowed-sword-target-revision", phase: "response", currentAction: { version: 3, kind: "borrowed_sword", actorId: "p1", deadline: 0, reason: "Choose a target for the forced Attack", legalActions: ["choose_borrowed_sword_target"] },
    pendingBorrowedSword: { kind: "borrowed_sword", sourceId: "p1", actorId: "p1", targetId: "p2", holderId: "p2", stage: "choose_target", weaponId: "borrowed-weapon", eligibleTargetIds: [selfTargetOnly ? "p1" : "p3"] },
  });
}

function pendingTargetCardRoom(actionRevision = "target-card-revision", { handCount = 2, cardKind = "Dismantle", withFocusProjection = false, focusTarget = true, eligibleKeys } = {}) {
  const handKeys = Array.from({ length: handCount }, (_, index) => `hand:${index}`);
  const projectedKeys = eligibleKeys ?? [...handKeys, "target-armor", "target-judgement"];
  const activeTargetIds = focusTarget ? ["p2"] : [];
  const interaction = {
    semantics: "PROVEN", interactionId: "target-card-interaction", rootFrameId: "target-card-frame", activeFrameId: "target-card-frame", parentFrameId: null,
    checkpointId: `target-card-checkpoint-${actionRevision}`, presentationRevision: 1, stage: "ATTACK_RESPONSE", sourceId: "p1", effect: cardKind,
    targetIds: ["p2"], currentParticipantId: focusTarget ? "p2" : "p1", decisionActorId: "p1", activeResolverId: "p1", activeSourceId: "p1", activeTargetIds, participantIds: ["p1", "p2"],
    participantRoles: { sourceId: "p1", originalTargetIds: ["p2"], activeTargetIds, currentParticipantId: focusTarget ? "p2" : "p1", decisionActorId: "p1", activeResolverId: "p1", parentParticipantId: null, participantIds: ["p1", "p2"] },
    continuity: { relation: "ROOT_FRAME", parentFrameId: null },
  };
  const presentationSnapshot = {
    identity: { interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: 1 },
    stable: { kind: "CHOICE", interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: 1, decisionActorId: "p1" },
    interaction, decision: { actorId: "p1", stage: "ATTACK_RESPONSE" },
    localControl: { source: "CurrentAction", actionRevision, kind: "target_card", actorId: "p1", entitled: true },
    settlement: null, transitionEvents: [],
  };
  return normalizeRoomData({
    code: "TARGET-CARD-CONTINUATION-UI", status: "playing", maxPlayers: 2, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "SOURCE", seat: 0, hero: "gan-ning", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "TARGET", seat: 1, hero: "liu-bei", hp: 4, maxHp: 4, alive: true, connected: true, handCount, equipmentCards: [{ id: "target-armor", kind: "NioShield", suit: "♣", rank: "2" }], judgementCards: [card("target-judgement", "Lightning", "♥")], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [card("source-card", cardKind)], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Choose a target card", isMyAction: true,
    actionRevision, phase: "response", presentationSnapshot: withFocusProjection ? presentationSnapshot : null, pending: { kind: "target_card" }, currentAction: { version: 3, kind: "target_card", actorId: "p1", deadline: 0, reason: "Choose a target card", legalActions: ["choose_target_card"], ...(withFocusProjection ? { targetCardSelection: { targetId: "p2", eligibleKeys: projectedKeys } } : {}) },
    pendingTargetCard: { kind: "target_card", sourceId: "p1", actorId: "p1", targetId: "p2", cardKind },
  });
}

function triggerRoom({ meId = "p1", hero = "huang-yueying", playerName = "HUANG YUEYING", code = "CULTIVATION-UI", triggerOptions = [{ effectId: "huang_yueying_cultivation", label: "Cultivation", description: "Draw 1 card after using a Stratagem.", selection: null }], pendingNegation = null, currentAction = {} } = {}) {
  const players = [
    { id: "p1", name: playerName, seat: 0, hero, hp: 3, maxHp: 3, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
    { id: "p2", name: "TARGET", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
  ];
  return normalizeRoomData({
    code, status: "playing", maxPlayers: 2, isHost: meId === "p1", isTestController: false, meId, myRole: meId === "p1" ? "Lord" : "Rebel", myHeroOptions: [], players,
    myHand: meId === "p1" ? [card("cultivation-card", "Dismantle")] : [card("target-card", "Peach")], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Cultivation follows the Stratagem use", isMyAction: meId === "p1",
    actionRevision: "cultivation-ui-revision", phase: "response", pendingNegation, currentAction: {
      version: 3, kind: "trigger", actorId: "p1", deadline: 0, reason: "Choose a trigger", legalActions: ["trigger", "decline_trigger"], triggerEvent: "stratagem_used", triggerOptions, ...currentAction,
    },
  });
}

function deflectionRoom({ equipment = false, triggerOptions } = {}) {
  const cost = card(equipment ? "deflection-equipment" : "deflection-hand", equipment ? "NioShield" : "Peach", equipment ? "♣" : "♦");
  const ineligible = card("deflection-ineligible", "Attack", "♠");
  const players = [
    { id: "p1", name: "DA QIAO", seat: 0, hero: "daqiao", hp: 3, maxHp: 3, alive: true, connected: true, handCount: equipment ? 0 : 2, equipmentCards: equipment ? [cost] : [], judgementCards: [], attackRange: 1, distance: 1, isHost: true, role: "Lord" },
    { id: "p2", name: "ATTACKER", seat: 1, hero: "cao-cao", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: false, role: "Rebel" },
    { id: "p3", name: "LEGAL TARGET", seat: 2, hero: "liu-bei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
    { id: "p4", name: "OUT OF WINDOW", seat: 3, hero: "sun-quan", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
  ];
  const selection = { type: "cards", min: 1, max: 1, eligibleCardIds: [cost.id], targetIds: ["p3"], targetMin: 1, targetMax: 1 };
  return normalizeRoomData({
    code: `DEFLECTION-${equipment ? "EQUIPMENT" : "HAND"}`, status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [], players,
    myHand: equipment ? [] : [cost, ineligible], turnSeat: 1, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Da Qiao may use Deflection", isMyAction: true,
    actionRevision: "deflection-ui-revision", phase: "response", currentAction: { version: 3, kind: "trigger", actorId: "p1", deadline: 0, reason: "Da Qiao may use Deflection, or skip", legalActions: ["trigger", "decline_trigger"], triggerEvent: "attack_targeted", triggerOptions: triggerOptions ?? [{ effectId: "daqiao_deflection", label: "Deflection", description: "Discard 1 card to transfer this Attack.", allowDecline: true, selection }] },
  });
}

function retaliationRoom(actionRevision = "retaliation-ui-revision") {
  const players = [
    { id: "p1", name: "SIMA YI", seat: 0, hero: "simayi", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
    { id: "p2", name: "SOURCE", seat: 1, hero: "cao-cao", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
  ];
  return normalizeRoomData({
    code: "RETALIATION-UI", status: "playing", maxPlayers: 2, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [], players,
    myHand: [], turnSeat: 1, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Sima Yi may use Retaliation, or skip", isMyAction: true,
    actionRevision, phase: "response", currentAction: {
      version: 3, kind: "trigger", actorId: "p1", deadline: 0, reason: "Sima Yi may use Retaliation, or skip", legalActions: ["trigger", "decline_trigger"], triggerEvent: "damage_suffered",
      triggerOptions: [{ effectId: "sima_yi_fankui", label: "Retaliation", description: "Obtain one card from the damage source.", allowDecline: true, selection: { type: "target_cards", targetId: "p2", min: 1, max: 1, eligibleKeys: ["hand"] } }],
    },
  });
}

async function gameTree(skill, onAction) {
  const room = activeSkillRoom(skill);
  let actionCalls = [];
  const action = async (...args) => { actionCalls.push(args); onAction?.(args); return true; };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return { renderer, actionCalls };
}

function buttons(renderer, props) { return renderer.root.findAllByType("button").filter((button) => Object.entries(props).every(([key, value]) => button.props[key] === value)); }
function button(renderer, props) { const matches = buttons(renderer, props); assert.equal(matches.length, 1, `expected one button ${JSON.stringify(props)}, got ${matches.length}; buttons=${renderer.root.findAllByType("button").map((entry) => String(entry.props.children)).join(" | ")}`); return matches[0]; }

test("red action class is reserved for the exact voluntary Skip label", () => {
  for (const label of ["Skip", "Skipping…"]) assert.ok(gameplayDeclineButtonClassName(label).includes("wtk-skip-action"));
  for (const label of ["Pass", "TAKE DAMAGE", "End", "Cancel", "Give up Weapon"]) {
    assert.equal(gameplayDeclineButtonClassName(label), "end", `${label} keeps its existing action palette`);
  }
});
function nodeWith(renderer, prop, value) { const matches = renderer.root.findAll((node) => node.props?.[prop] === value); assert.equal(matches.length, 1, `expected one node ${prop}=${value}, got ${matches.length}`); return matches[0]; }
function nodeWithClass(renderer, className) { const matches = renderer.root.findAll((node) => typeof node.type === "string" && node.props?.className?.split(/\s+/).includes(className)); assert.equal(matches.length, 1, `expected one node class=${className}, got ${matches.length}`); return matches[0]; }
function opponentHeroButton(renderer, playerId) {
  const seat = nodeWith(renderer, "data-player-anchor", playerId);
  const matches = seat.findAllByType("button").filter((entry) => entry.props.className?.split(/\s+/).includes("opponent-hero-target"));
  assert.equal(matches.length, 1, `expected one opponent hero control for ${playerId}, got ${matches.length}`);
  return matches[0];
}
function seatAnchorIds(renderer) { return [...new Set(renderer.root.findAll((node) => typeof node.props?.["data-player-anchor"] === "string").map((node) => node.props["data-player-anchor"]))].sort(); }
function handCardButton(renderer, cardId) { return nodeWith(renderer, "data-hand-card-id", cardId).findAllByType("button")[0]; }
function targetButton(renderer, playerId) { return nodeWith(renderer, "data-player-anchor", playerId).findAllByType("button")[0]; }
function text(renderer, value) { return renderer.root.findAll((node) => typeof node.props?.children === "string" && node.props.children === value); }
function buttonsContaining(renderer, value) { return renderer.root.findAllByType("button").filter((node) => String(node.props.children).includes(value)); }
function consoleButtons(renderer) { return nodeWith(renderer, "data-console-surface", "local-operation").findAllByType("button"); }
function consoleButtonsByClass(renderer, className) { return consoleButtons(renderer).filter((node) => node.props.className === className); }
function renderedNodeText(node) { return typeof node === "string" || typeof node === "number" ? String(node) : (node?.children ?? []).map(renderedNodeText).join(""); }
async function verifyResponsePrecommitOwner({ room, ownerLabel, ownerProps, cardId, providerId }) {
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const actionsBeforeSelection = [...actionCalls];
  const ownerButton = () => button(renderer, ownerProps);
  assert.equal(renderedNodeText(ownerButton()), ownerLabel);
  assert.equal(ownerButton().props["aria-pressed"], false);
  await act(async () => { ownerButton().props.onClick(); });
  assert.equal(ownerButton().props["aria-pressed"], true, "the current authoritative provider is visibly active");
  assert.equal(renderedNodeText(ownerButton()), ownerLabel, "activation preserves the stable owner name");
  await act(async () => { handCardButton(renderer, cardId).props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false, "one eligible physical card enables the existing Confirm");
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "the same reversible owner does not add a duplicate Local Cancel");
  await act(async () => { ownerButton().props.onClick(); });
  assert.deepEqual(actionCalls, actionsBeforeSelection, "owner retap only clears the unsubmitted local draft");
  assert.equal(ownerButton().props["aria-pressed"], false);
  assert.equal(handCardButton(renderer, cardId).props["aria-pressed"], false, "owner retap clears the selected physical card");
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true, "owner retap removes stale Confirm readiness");
  await act(async () => { ownerButton().props.onClick(); });
  await act(async () => { handCardButton(renderer, cardId).props.onClick(); });
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls.slice(actionsBeforeSelection.length), [["respond", { providerId, cardId }]], "Confirm submits exactly one unchanged server response payload after mount-time timer setup");
  await act(async () => { renderer.unmount(); });
}
function statusText(renderer) { return renderer.root.findAll((node) => node.props?.role === "status").map(renderedNodeText).join(" "); }
function assertOnlyDeflectionProfile(renderer) {
  const matches = buttonsContaining(renderer, "Deflection");
  assert.equal(matches.length, 1, `expected only the profile Deflection control, got ${matches.map((node) => String(node.props.children)).join(" | ")}`);
  assert.equal(matches[0].props["aria-label"], "Deflection");
}
function recoveryRendered(renderer) { return text(renderer, "GAME SCREEN ERROR").length > 0 || text(renderer, "Previous game data is no longer compatible.").length > 0; }

function groupScopeRoom(cardKind, { actionRevision = `${cardKind}-scope-1`, presentationSnapshot = null } = {}) {
  return normalizeRoomData({
    code: `GROUP-SCOPE-${cardKind}`, status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "SOURCE", seat: 0, hero: "cao-cao", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "WOUNDED", seat: 1, hero: "liu-bei", hp: 2, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
      { id: "p3", name: "FULL", seat: 2, hero: "sun-quan", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
      { id: "p4", name: "DEFEATED", seat: 3, hero: "zhang-fei", hp: 0, maxHp: 4, alive: false, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [card(`${cardKind}-card`, cardKind)], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play a card", isMyAction: true,
    actionRevision, phase: "play", presentationSnapshot, currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play a card", legalActions: ["play_card"] },
  });
}

function groupPresentationView() {
  return {
    ...buildPresentationClientView(null, "p1"),
    hasInteraction: true,
    interactionId: "real-group",
    checkpointId: "real-checkpoint",
    presentationRevision: 1,
    stage: "AWAITING_RESPONSE",
    effect: "GROUP",
    sourceId: "p1",
    originalTargetIds: ["p2", "p3"],
    activeTargetIds: ["p2"],
    currentParticipantId: "p2",
    decisionActorId: "p2",
    activeResolverId: null,
    participantIds: ["p2", "p3"],
    groupParticipantProgress: [],
    groupSettlements: [],
    continuity: { relation: "ROOT_FRAME", parentFrameId: null },
    parentFrameId: null,
    stableKind: "DECISION",
    isLocalDecisionActor: false,
    hasLocalControl: false,
    localActionRevision: null,
  };
}

function duelResponseRoom({ meId = "p2", actorId = "p2", actionRevision = "duel-response-1", presentationSnapshot } = {}) {
  const otherId = actorId === "p1" ? "p2" : "p1";
  const attack = card("duel-response-attack", "Attack");
  const interaction = {
    semantics: "PROVEN", interactionId: "duel-interaction", rootFrameId: "duel-frame", activeFrameId: "duel-frame", parentFrameId: null,
    checkpointId: `duel-checkpoint-${actionRevision}`, presentationRevision: actorId === "p2" ? 1 : 2, stage: "DUEL_EXCHANGE", sourceId: "p1", effect: "duel",
    targetIds: ["p2", "p1"], currentParticipantId: actorId, decisionActorId: actorId, activeResolverId: actorId, activeSourceId: "p1", activeTargetIds: [actorId, otherId], participantIds: [],
    participantRoles: { sourceId: "p1", originalTargetIds: ["p2", "p1"], activeTargetIds: [actorId, otherId], currentParticipantId: actorId, decisionActorId: actorId, activeResolverId: actorId, parentParticipantId: null, participantIds: [] },
    continuity: { relation: "ROOT_FRAME", parentFrameId: null },
  };
  const snapshot = presentationSnapshot ?? {
    identity: { interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: interaction.presentationRevision },
    stable: { kind: "CHOICE", interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: interaction.presentationRevision, decisionActorId: actorId },
    interaction,
    decision: { actorId, stage: "DUEL_EXCHANGE" },
    localControl: { source: "CurrentAction", actionRevision, kind: "response", actorId, entitled: meId === actorId },
    settlement: null, transitionEvents: [],
  };
  return normalizeRoomData({
    code: `DUEL-RESPONSE-${meId}-${actorId}-${actionRevision}`, status: "playing", maxPlayers: 2, isHost: meId === "p1", isTestController: true, meId, myRole: meId === "p1" ? "Lord" : "Rebel", myHeroOptions: [],
    players: [
      { id: "p1", name: "SOURCE", seat: 0, hero: "cao-cao", hp: 4, maxHp: 4, alive: true, connected: true, handCount: meId === "p1" ? 1 : 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "DUELIST", seat: 1, hero: "liu-bei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: meId === "p2" ? 1 : 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: meId === actorId ? [attack] : [], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: actorId, actionReason: "Respond to Duel: select Attack or take 1 damage", isMyAction: meId === actorId,
    actionRevision, phase: "response", presentationSnapshot: snapshot, pendingDuel: { sourceId: "p1", targetId: "p2", actorId, opponentId: otherId },
    currentAction: { version: 3, kind: "response", actorId, deadline: 0, reason: "Respond to Duel: select Attack or take 1 damage", legalActions: ["respond", "decline_response"], declineAction: "decline_response", requirement: "attack", ...(meId === actorId ? { options: [{ providerId: "card", satisfies: "attack", label: "Attack", description: "Play Attack", activation: "implicit", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: [attack.id] } }] } : {}) },
  });
}

function conversionResponseRoom({ hero, providerId, label, cardId, kind, suit, actionRevision }) {
  const responseCard = card(cardId, kind, suit);
  const room = duelResponseRoom({ actionRevision });
  return normalizeRoomData({
    ...room,
    myHand: [responseCard],
    players: room.players.map((player) => player.id === room.meId
      ? { ...player, hero, handCount: 1 }
      : player),
    currentAction: {
      ...room.currentAction,
      options: [
        { providerId: "card", satisfies: "attack", label: "Attack", description: "Play Attack", activation: "implicit", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: [] } },
        { providerId, satisfies: "attack", label, description: label, activation: "explicit", playedAs: "attack", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: [cardId] } },
      ],
    },
  });
}

function judgementReplacementRoom({ meId = "p2", actorId = "p2", actionRevision = "judgement-reveal-1", triggerEvent = "judgement_revealed", includeReveal = true } = {}) {
  const revealed = card("judgement-revealed", "Dodge", "♠");
  const replacement = card("judgement-replacement", "Peach", "♥");
  const interaction = {
    semantics: "PROVEN", interactionId: "judgement-interaction", rootFrameId: "judgement-frame", activeFrameId: "judgement-frame", parentFrameId: null,
    checkpointId: `judgement-checkpoint-${actionRevision}`, presentationRevision: actorId === "p2" ? 1 : 2, stage: "JUDGEMENT", sourceId: "p1", effect: "Overindulgence",
    targetIds: ["p1"], currentParticipantId: "p1", decisionActorId: actorId, activeResolverId: actorId, activeSourceId: "p1", activeTargetIds: ["p1"], participantIds: [],
    participantRoles: { sourceId: "p1", originalTargetIds: ["p1"], activeTargetIds: ["p1"], currentParticipantId: "p1", decisionActorId: actorId, activeResolverId: actorId, parentParticipantId: null, participantIds: [] },
    continuity: { relation: "ROOT_FRAME", parentFrameId: null },
  };
  const snapshot = {
    identity: { interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: interaction.presentationRevision },
    stable: { kind: "CHOICE", interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: interaction.presentationRevision, decisionActorId: actorId },
    interaction,
    decision: { actorId, stage: "JUDGEMENT" },
    localControl: { source: "CurrentAction", actionRevision, kind: "trigger", actorId, entitled: meId === actorId },
    settlement: null, transitionEvents: [],
  };
  return normalizeRoomData({
    code: `JUDGEMENT-${meId}-${actorId}-${actionRevision}`, status: "playing", maxPlayers: 2, isHost: meId === "p1", isTestController: true, meId, myRole: meId === "p1" ? "Lord" : "Rebel", myHeroOptions: [],
    players: [
      { id: "p1", name: "SUBJECT", seat: 0, hero: "guo-jia", hp: 3, maxHp: 4, alive: true, connected: true, handCount: meId === "p1" ? 1 : 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "SIMA YI", seat: 1, hero: "simayi", hp: 3, maxHp: 3, alive: true, connected: true, handCount: meId === "p2" ? 1 : 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: meId === "p2" ? [replacement] : [], turnSeat: 0, deckCount: 20, discardTop: null,
    log: [], timeline: includeReveal ? [{ id: "judgement-reveal-event", type: "card", player: "SUBJECT", target: "SUBJECT", card: revealed, action: "reveal", judgement: true, resolutionId: "judgement-resolution" }] : [],
    isMyTurn: false, actionPlayerId: actorId, actionReason: `${actorId === "p2" ? "Sima Yi may replace the Judgement" : "Subject resolves the Judgement"}`, isMyAction: meId === actorId,
    actionRevision, phase: "response", presentationSnapshot: snapshot, pending: { kind: "trigger" },
    currentAction: { version: 3, kind: "trigger", actorId, deadline: 0, reason: `${actorId === "p2" ? "Sima Yi may replace the Judgement, or decline" : "Resolve the Judgement"}`, legalActions: actorId === meId ? ["trigger", "decline_trigger"] : [], triggerEvent, ...(actorId === "p2" && meId === actorId ? { triggerOptions: [{ effectId: "sima_yi_guicai", label: "Necromancy", description: "Replace the revealed Judgement card.", allowDecline: true, selection: { type: "cards", min: 1, max: 1, eligibleCardIds: [replacement.id] } }] } : {}), presentation: { readyAfterEventId: includeReveal ? "judgement-reveal-event" : null, resolutionId: "judgement-resolution" } },
  });
}

function negationReactionRoom({ meId = "p2", actorId = "p2", actionRevision = "negation-response-1", presentationSnapshot } = {}) {
  const negation = card("negation-private", "Negation", "♣");
  const interaction = {
    semantics: "PROVEN", interactionId: "negation-interaction", rootFrameId: "negation-frame", activeFrameId: "negation-frame", parentFrameId: null,
    checkpointId: `negation-checkpoint-${actionRevision}`, presentationRevision: actorId === "p2" ? 1 : 2, stage: "NEGATION", sourceId: "p1", effect: "Dismantle",
    targetIds: ["p3"], currentParticipantId: "p3", decisionActorId: actorId, activeResolverId: actorId, activeSourceId: "p1", activeTargetIds: ["p3"], participantIds: [],
    participantRoles: { sourceId: "p1", originalTargetIds: ["p3"], activeTargetIds: ["p3"], currentParticipantId: "p3", decisionActorId: actorId, activeResolverId: actorId, parentParticipantId: null, participantIds: [] },
    continuity: { relation: "ROOT_FRAME", parentFrameId: null },
  };
  const snapshot = presentationSnapshot ?? {
    identity: { interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: interaction.presentationRevision },
    stable: { kind: "CHOICE", interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: interaction.presentationRevision, decisionActorId: actorId },
    interaction, decision: { actorId, stage: "NEGATION" },
    localControl: { source: "CurrentAction", actionRevision, kind: "response", actorId, entitled: meId === actorId }, settlement: null, transitionEvents: [],
  };
  return normalizeRoomData({
    code: `NEGATION-${meId}-${actorId}-${actionRevision}`, status: "playing", maxPlayers: 3, isHost: meId === "p1", isTestController: true, meId, myRole: meId === "p1" ? "Lord" : "Rebel", myHeroOptions: [],
    players: [
      { id: "p1", name: "SOURCE", seat: 0, hero: "cao-cao", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "RESPONDER", seat: 1, hero: "simayi", hp: 3, maxHp: 3, alive: true, connected: true, handCount: meId === "p2" ? 1 : 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
      { id: "p3", name: "TARGET", seat: 2, hero: "liu-bei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
    ],
    myHand: meId === actorId ? [negation] : [], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: actorId, actionReason: "legacy Negation owner", isMyAction: meId === actorId,
    actionRevision, phase: "response", presentationSnapshot: snapshot, pendingNegation: { sourceId: "p1", actorId, effectTargetId: "p3", cardName: "Dismantle", latestNegationPlayerId: "forged-provider", latestNegationCardId: "forged-card", chainDepth: 99, negated: false },
    currentAction: { version: 3, kind: "response", actorId, deadline: 0, reason: "Play Negation", legalActions: meId === actorId ? ["respond", "decline_response"] : [], declineAction: "decline_response", requirement: "negate", ...(meId === actorId ? { options: [{ providerId: "negation_card", satisfies: "negate", label: "Negation", description: "Play Negation", activation: "implicit", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: [negation.id] } }] } : {}) },
  });
}

function dyingRescueRoom({ meId = "p3", actorId = "p3", actionRevision = "dying-rescue-1", continuity = "ROOT_FRAME", parentFrameId = null } = {}) {
  const peach = card("dying-peach", "Peach", "♥");
  const interaction = {
    semantics: "PROVEN", interactionId: "dying-interaction", rootFrameId: "attack-frame", activeFrameId: "dying-frame", parentFrameId,
    checkpointId: `dying-checkpoint-${actionRevision}`, presentationRevision: actorId === "p3" ? 1 : 2, stage: "DYING", sourceId: "p1", effect: "Attack",
    targetIds: ["p2"], currentParticipantId: "p2", decisionActorId: actorId, activeResolverId: actorId, activeSourceId: "p1", activeTargetIds: ["p2"], participantIds: ["p1", "p2", "p3"],
    participantRoles: { sourceId: "p1", originalTargetIds: ["p2"], activeTargetIds: ["p2"], currentParticipantId: "p2", decisionActorId: actorId, activeResolverId: actorId, parentParticipantId: null, participantIds: ["p1", "p2", "p3"] },
    continuity: { relation: continuity, parentFrameId },
  };
  const snapshot = {
    identity: { interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: interaction.presentationRevision },
    stable: { kind: "CHOICE", interactionId: interaction.interactionId, checkpointId: interaction.checkpointId, presentationRevision: interaction.presentationRevision, decisionActorId: actorId },
    interaction, decision: { actorId, stage: "DYING" },
    localControl: { source: "CurrentAction", actionRevision, kind: "dying", actorId, entitled: meId === actorId }, settlement: null, transitionEvents: [],
  };
  return normalizeRoomData({
    code: `DYING-${meId}-${actorId}-${actionRevision}`, status: "playing", maxPlayers: 3, isHost: meId === "p1", isTestController: true, meId, myRole: meId === "p1" ? "Lord" : "Rebel", myHeroOptions: [],
    players: [
      { id: "p1", name: "SOURCE", seat: 0, hero: "cao-cao", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "DYING TARGET", seat: 1, hero: "liu-bei", hp: 0, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
      { id: "p3", name: "RESCUER", seat: 2, hero: "sun-quan", hp: 4, maxHp: 4, alive: true, connected: true, handCount: meId === actorId ? 1 : 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
    ],
    myHand: meId === actorId ? [peach] : [], turnSeat: 0, deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: actorId, actionReason: "Choose Peach or skip rescue", isMyAction: meId === actorId,
    actionRevision, phase: "dying", presentationSnapshot: snapshot, pendingDying: { kind: "dying", sourceId: "p1", targetId: "p2", origin: "Attack", recoveryNeeded: 1, deadline: Date.now() + 60_000 },
    currentAction: { version: 3, kind: "dying", actorId, deadline: 0, reason: "Choose Peach or skip rescue", legalActions: meId === actorId ? ["give_peach", "skip_rescue"] : [], declineAction: "skip_rescue", requirement: "peach", ...(meId === actorId ? { options: [{ providerId: "card", satisfies: "peach", label: "Peach", description: "Give Peach to the dying player.", activation: "implicit", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: [peach.id] } }] } : {}) },
  });
}

installRenderEnvironment();

test("normal deferred multi-target selection is local until ordered Confirm", async () => {
  const room = normalHalberdTargetRoom();
  const actionCalls = [];
  const { renderer } = await (async () => {
    let mounted;
    await act(async () => { mounted = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    return { renderer: mounted };
  })();
  assert.equal(consoleButtonsByClass(renderer, "primary").length, 1, "ordinary turn exposes one footer primary");
  assert.equal(consoleButtons(renderer).filter((node) => node.props.children === "End").length, 1, "ordinary turn retains independent End");
  assert.equal(consoleButtons(renderer).filter((node) => node.props.children === "Confirm").length, 0, "ordinary turn does not expose a response Confirm");
  await act(async () => { handCardButton(renderer, "halberd-attack").props.onClick(); });
  assert.equal(handCardButton(renderer, "halberd-attack").props["aria-pressed"], true);
  assert.equal(handCardButton(renderer, "halberd-attack").props["aria-label"], "Deselect Attack");
  await act(async () => { handCardButton(renderer, "halberd-attack").props.onClick(); });
  assert.equal(handCardButton(renderer, "halberd-attack").props["aria-pressed"], false, "retapping a selected physical card clears its local selection");
  assert.equal(handCardButton(renderer, "halberd-attack").props["aria-label"], "Select Attack");
  assert.equal(actionCalls.length, 0, "select and deselect remain local");
  await act(async () => { handCardButton(renderer, "halberd-attack").props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select FIRST TARGET" }).props.onClick(); });
  assert.equal(actionCalls.length, 0, "normal seat selection remains local");
  await act(async () => { button(renderer, { "aria-label": "Select FIRST TARGET" }).props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false, "deselecting before Confirm is local");
  assert.equal(actionCalls.length, 0);
  await act(async () => { button(renderer, { "aria-label": "Select FIRST TARGET" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select SECOND TARGET" }).props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "ordinary Hand-card target selection has no redundant Cancel");
  assert.equal(nodeWith(renderer, "data-console-local-cancel", "false").props["data-console-local-cancel"], "false", "ordinary Play guidance does not advertise LOCAL CANCEL");
  await act(async () => { handCardButton(renderer, "halberd-attack").props.onClick(); });
  assert.equal(actionCalls.length, 0, "retapping the selected card sends no action");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false);
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), false);
  assert.equal(handCardButton(renderer, "halberd-attack").props.className.includes("selected"), false, "same-card retap clears the card selection");
  assert.equal(button(renderer, { children: "Play" }).props.disabled, true, "retapping resets Play readiness");
  await act(async () => { handCardButton(renderer, "halberd-attack").props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select FIRST TARGET" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select SECOND TARGET" }).props.onClick(); });
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["play_card", { cardId: "halberd-attack", playAs: "attack", targetId: "p2", targetIds: ["p2", "p3"] }]);
  await act(async () => { renderer.unmount(); });
});

test("ordinary target Stratagem has no Cancel and same-card retap clears target before authorized Confirm", async () => {
  const room = normalStealTargetRoom();
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  const cancelSurface = nodeWith(renderer, "data-console-surface", "local-operation");
  await act(async () => { handCardButton(renderer, "steal-card").props.onClick(); });
  assert.equal(cancelSurface.props["data-ordinary-play-target-selection"], "true");
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "ordinary target-card selection has no Cancel button");
  assert.equal(renderer.root.findAll((node) => node.props?.["data-local-target-selection"] === "true").length, 0, "ordinary target-card selection has no Cancel guidance");
  await act(async () => { targetButton(renderer, "p2").props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), true);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  assert.equal(actionCalls.length, 0, "selecting the card and target remains a local draft");

  await act(async () => { handCardButton(renderer, "dismantle-card").props.onClick(); });
  assert.equal(handCardButton(renderer, "steal-card").props["aria-pressed"], false, "selecting another physical card replaces the previous selection");
  assert.equal(handCardButton(renderer, "dismantle-card").props["aria-pressed"], true);
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false, "selecting another card clears the old target draft");
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true, "switching cards resets Confirm readiness");
  assert.equal(actionCalls.length, 0, "switching the selected card sends no gameplay action");

  await act(async () => { handCardButton(renderer, "dismantle-card").props.onClick(); });
  assert.equal(handCardButton(renderer, "dismantle-card").props["aria-pressed"], false, "retapping the selected physical card deselects it");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false, "retapping clears its target draft");
  assert.equal(button(renderer, { children: "Play" }).props.disabled, true, "retapping resets Play readiness");
  assert.equal(actionCalls.length, 0, "retapping sends no gameplay action");

  await act(async () => { handCardButton(renderer, "steal-card").props.onClick(); });
  await act(async () => { targetButton(renderer, "p2").props.onClick(); });
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls, [["play_card", { cardId: "steal-card", targetId: "p2" }]], "only the server-authorized Confirm submits the card");
  await act(async () => { renderer.unmount(); });
});

test("End Turn opens the in-battlefield confirmation and preserves legal action authority", async () => {
  const room = normalHalberdTargetRoom();
  const actionCalls = [];
  let browserConfirmCalls = 0;
  let renderer;
  globalThis.window.confirm = () => { browserConfirmCalls += 1; return true; };
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const endTurn = button(renderer, { children: "End" });
  assert.equal(endTurn.props.disabled, false, "the authoritative End Turn action remains available");
  assert.ok(!endTurn.props.className.includes("wtk-skip-action"), "End Turn keeps its existing red-button meaning");
  await act(async () => { endTurn.props.onClick(); });
  const stage = nodeWithClass(renderer, "end-turn-confirmation-stage");
  assert.equal(renderedNodeText(stage).includes("End your Play Phase?"), true);
  assert.equal(stage.props["data-end-turn-confirmation-ready"], "true", "the authorized confirmation is mounted immediately without measurement");
  assert.equal(stage.props["data-end-turn-confirmation-placement"], "fixed-foreground");
  assert.equal(stage.props["aria-hidden"], undefined, "an authorized confirmation is not hidden behind a layout-ready gate");
  assert.equal(browserConfirmCalls, 0, "End Turn no longer opens a browser confirmation");
  assert.equal(actionCalls.length, 0, "opening the confirmation does not submit end_turn");
  const confirmEnd = button(renderer, { children: "Confirm End" });
  assert.equal(confirmEnd.props.disabled, false, "currentAction-authorized confirmation is immediately actionable");
  const previousRequestAnimationFrame = globalThis.window.requestAnimationFrame;
  globalThis.window.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0);
  await act(async () => { button(renderer, { children: "Cancel" }).props.onClick(); });
  globalThis.window.requestAnimationFrame = previousRequestAnimationFrame;
  assert.equal(renderer.root.findAll((node) => node.type === "div" && node.props?.["data-end-turn-confirmation"] === "true").length, 0, "Cancel closes the in-battlefield confirmation");
  assert.equal(actionCalls.length, 0, "Cancel sends no gameplay action");
  assert.equal(browserConfirmCalls, 0);
  await act(async () => { button(renderer, { children: "End" }).props.onClick(); });
  await act(async () => { button(renderer, { children: "Confirm End" }).props.onClick(); await Promise.resolve(); });
  assert.deepEqual(actionCalls, [["end_turn"]], "the second confirmation sends exactly one authorized end_turn request");
  await act(async () => { renderer.unmount(); });
  globalThis.window.confirm = () => false;
});

test("Wusheng keeps its stable name and same-skill retap clears card and target without acting", async () => {
  const room = normalWushengTargetRoom();
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { button(renderer, { "aria-label": "God of War" }).props.onClick(); });
  assert.equal(renderedNodeText(button(renderer, { "aria-label": "God of War" })), "God of War");
  assert.equal(button(renderer, { "aria-label": "God of War" }).props["aria-pressed"], true);
  await act(async () => { handCardButton(renderer, "wusheng-card").props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET" }).props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false, "one authoritative Confirm is enabled after the legal conversion inputs are selected");
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "the same reversible draft has no duplicate Local Cancel");
  await act(async () => { button(renderer, { "aria-label": "God of War" }).props.onClick(); });
  assert.equal(actionCalls.length, 0);
  assert.equal(button(renderer, { "aria-label": "God of War" }).props["aria-pressed"], false);
  assert.equal(handCardButton(renderer, "wusheng-card").props.className.includes("selected"), false);
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false);
  assert.equal(button(renderer, { children: "Play" }).props.disabled, true, "cleared draft does not leave a stale playable card");
  await act(async () => { button(renderer, { "aria-label": "God of War" }).props.onClick(); });
  await act(async () => { handCardButton(renderer, "wusheng-card").props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET" }).props.onClick(); });
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls, [["play_card", { cardId: "wusheng-card", playAs: "attack", targetId: "p2" }],], "Confirm keeps the original physical card and server-projected Attack conversion");
  await act(async () => { renderer.unmount(); });
});

test("Longdan Play keeps its stable name, toggles locally, and confirms the real Dodge as Attack", async () => {
  const room = normalLongdanTargetRoom();
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const owner = () => button(renderer, { "aria-label": "Braveheart" });
  await act(async () => { owner().props.onClick(); });
  assert.equal(renderedNodeText(owner()), "Braveheart");
  assert.equal(owner().props["aria-pressed"], true);
  await act(async () => { handCardButton(renderer, "longdan-card").props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET" }).props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0);
  await act(async () => { owner().props.onClick(); });
  assert.equal(actionCalls.length, 0, "retap clears a local selection without submitting");
  assert.equal(owner().props["aria-pressed"], false);
  assert.equal(handCardButton(renderer, "longdan-card").props["aria-pressed"], false);
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false);
  await act(async () => { owner().props.onClick(); });
  await act(async () => { handCardButton(renderer, "longdan-card").props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET" }).props.onClick(); });
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls, [["play_card", { cardId: "longdan-card", playAs: "attack", targetId: "p2" }]], "Confirm preserves Longdan's original server-authorized conversion payload");
  await act(async () => { renderer.unmount(); });
});

test("Wusheng Response retap clears its eligible card and Confirm submits once", async () => {
  await verifyResponsePrecommitOwner({
    room: conversionResponseRoom({ hero: "guan-yu", providerId: "guan_yu_red_card_attack", label: "Use God of War", cardId: "wusheng-response-red", kind: "Peach", suit: "♥", actionRevision: "wusheng-response" }),
    ownerLabel: "God of War", ownerProps: { "aria-label": "God of War" }, cardId: "wusheng-response-red", providerId: "guan_yu_red_card_attack",
  });
});

test("Longdan Response retap clears its eligible card and Confirm submits once", async () => {
  await verifyResponsePrecommitOwner({
    room: conversionResponseRoom({ hero: "zhao-yun", providerId: "zhao_yun_dodge_as_attack", label: "Use Braveheart", cardId: "longdan-response-dodge", kind: "Dodge", suit: "♠", actionRevision: "longdan-response" }),
    ownerLabel: "Braveheart", ownerProps: { "aria-label": "Braveheart" }, cardId: "longdan-response-dodge", providerId: "zhao_yun_dodge_as_attack",
  });
});

test("generic selectable Response uses the same stable retap and Confirm policy", async () => {
  await verifyResponsePrecommitOwner({
    room: conversionResponseRoom({ hero: "liu-bei", providerId: "future_response_cost", label: "Use Future Response", cardId: "future-response-card", kind: "Peach", suit: "♥", actionRevision: "generic-response" }),
    ownerLabel: "Future Response", ownerProps: { children: "Future Response" }, cardId: "future-response-card", providerId: "future_response_cost",
  });
});

test("Serpent Spear stays named, retap clears its draft, and Confirm preserves the server action", async () => {
  const room = serpentTargetRoom();
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const modeButton = button(renderer, { "data-serpent-spear-control": "true" });
  assert.equal(renderedNodeText(modeButton), "Serpent Spear");
  assert.equal(modeButton.props["aria-label"], "Serpent Spear");
  assert.equal(modeButton.props["aria-pressed"], false);
  await act(async () => { modeButton.props.onClick(); });
  assert.equal(renderedNodeText(button(renderer, { "data-serpent-spear-control": "true" })), "Serpent Spear");
  assert.equal(button(renderer, { "data-serpent-spear-control": "true" }).props["aria-label"], "Serpent Spear");
  assert.equal(button(renderer, { "data-serpent-spear-control": "true" }).props["aria-pressed"], true);
  await act(async () => { handCardButton(renderer, "serpent-cost-one").props.onClick(); });
  await act(async () => { handCardButton(renderer, "serpent-cost-two").props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET" }).props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false, "two physical costs and the eligible target enable the existing Confirm");
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "the active weapon itself owns the local exit");
  await act(async () => { button(renderer, { "data-serpent-spear-control": "true" }).props.onClick(); });
  assert.equal(actionCalls.length, 0, "retapping the weapon is local and sends no action");
  assert.equal(button(renderer, { "data-serpent-spear-control": "true" }).props.className.includes("active"), false);
  assert.equal(button(renderer, { "data-serpent-spear-control": "true" }).props["aria-pressed"], false);
  assert.equal(handCardButton(renderer, "serpent-cost-one").props.className.includes("selected"), false);
  assert.equal(handCardButton(renderer, "serpent-cost-two").props.className.includes("selected"), false);
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false);
  await act(async () => { button(renderer, { "data-serpent-spear-control": "true" }).props.onClick(); });
  await act(async () => { handCardButton(renderer, "serpent-cost-one").props.onClick(); });
  await act(async () => { handCardButton(renderer, "serpent-cost-two").props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET" }).props.onClick(); });
  await act(async () => { await button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls, [["serpent_spear_attack", { cardIds: ["serpent-cost-one", "serpent-cost-two"], targetId: "p2" }]], "Confirm retains the exact two-card weapon action and eligible target");
  await act(async () => { renderer.unmount(); });
});

test("Serpent Spear response option keeps the full projected weapon name", async () => {
  const roomWithoutProvider = duelResponseRoom();
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: roomWithoutProvider, onRecover: () => {} }, React.createElement(renderGameRoom, { room: roomWithoutProvider, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findAllByType("button").filter((node) => renderedNodeText(node).includes("Serpent Spear")).length, 0, "the response label is not invented when CurrentAction omits the provider");
  await act(async () => { renderer.unmount(); });

  const responseCards = [card("spear-response-peach", "Peach"), card("spear-response-dodge", "Dodge")];
  const room = duelResponseRoom();
  room.myHand = responseCards;
  room.players = room.players.map((player) => player.id === room.meId
    ? { ...player, handCount: responseCards.length, equipmentCards: [card("spear-response-equipment", "SerpentSpear")] }
    : player);
  room.currentAction = {
    ...room.currentAction,
    options: [
      ...(room.currentAction.options ?? []),
      { providerId: "serpent_spear_attack", satisfies: "attack", label: "Use Serpent Spear", description: "Use Serpent Spear", activation: "explicit", selection: { type: "cards", min: 2, max: 2, eligibleCardIds: responseCards.map((item) => item.id) } },
    ],
  };
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const spearProviderButton = button(renderer, { children: "Serpent Spear" });
  assert.match(spearProviderButton.props.className, /serpent-control/);
  await act(async () => { spearProviderButton.props.onClick(); });
  const activeSpearProviderButton = button(renderer, { children: "Serpent Spear" });
  assert.match(activeSpearProviderButton.props.className, /active/);
  assert.equal(activeSpearProviderButton.props["aria-pressed"], true);
  assert.equal(activeSpearProviderButton.props["aria-label"], "Serpent Spear");
  await act(async () => { handCardButton(renderer, "spear-response-peach").props.onClick(); });
  await act(async () => { handCardButton(renderer, "spear-response-dodge").props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "the named provider is the only reversible exit");
  await act(async () => { activeSpearProviderButton.props.onClick(); });
  assert.equal(button(renderer, { children: "Serpent Spear" }).props["aria-pressed"], false);
  assert.equal(handCardButton(renderer, "spear-response-peach").props.className.includes("selected"), false);
  assert.equal(handCardButton(renderer, "spear-response-dodge").props.className.includes("selected"), false);
  await act(async () => { renderer.unmount(); });
});

test("Borrowed Sword target selection stays local until Confirm and preserves the action contract", async () => {
  const room = borrowedSwordTargetRoom();
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const presentationBefore = { kind: renderer.root.findByType("main").props["data-presentation-kind"], interaction: renderer.root.findByType("main").props["data-presentation-has-interaction"], local: renderer.root.findByType("main").props["data-presentation-local-control"] };
  assert.equal(targetButton(renderer, "p3").props.disabled, false, "server-projected eligible target is selectable");
  assert.equal(targetButton(renderer, "p2").props.disabled, true, "the weapon holder is not a legal forced-Attack target");
  assert.equal(targetButton(renderer, "p4").props.disabled, true, "defeated target remains unavailable");
  assert.equal(nodeWithClass(renderer, "local-hero-card").props.className.includes("targetable-target"), false,
    "the Dock is not selectable unless the server projection includes the viewer");
  assert.equal(buttonsContaining(renderer, "Skip").length, 0, "the server exposes no separate skip for this action");
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true);
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "local Cancel is hidden until a local selection exists");
  await act(async () => { targetButton(renderer, "p3").props.onClick(); });
  assert.equal(actionCalls.length, 0, "Borrowed Sword target click is local");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), true, "local target is amber-selected");
  assert.equal(buttonsContaining(renderer, "Cancel").length, 1, "local Cancel follows the console model after local input");
  assert.deepEqual({ kind: renderer.root.findByType("main").props["data-presentation-kind"], interaction: renderer.root.findByType("main").props["data-presentation-has-interaction"], local: renderer.root.findByType("main").props["data-presentation-local-control"] }, presentationBefore, "local selection does not change public presentation attributes");
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  await act(async () => { button(renderer, { children: "Cancel" }).props.onClick(); });
  assert.equal(actionCalls.length, 0, "Borrowed Sword Cancel sends no action");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), false);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true);
  await act(async () => { targetButton(renderer, "p3").props.onClick(); });
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls, [["choose_borrowed_sword_target", { targetId: "p3" }]], "Confirm preserves the existing action and payload exactly");
  await act(async () => { renderer.unmount(); });
});

test("Borrowed Sword lets the legal viewer Dock target be selected in a two-player continuation", async () => {
  const room = borrowedSwordTargetRoom({ selfTargetOnly: true });
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  const localHero = nodeWithClass(renderer, "local-hero-card");
  assert.equal(localHero.props["aria-label"], "Select SOURCE");
  assert.equal(localHero.props.className.includes("targetable-target"), true,
    "the Dock is selectable only because eligibleTargetIds contains the viewer");
  assert.equal(localHero.props["aria-pressed"], false);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true);

  await act(async () => { localHero.props.onClick(); });
  assert.equal(actionCalls.length, 0, "local Dock selection does not send an action");
  assert.equal(nodeWithClass(renderer, "local-hero-card").props["aria-pressed"], true);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);

  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls, [["choose_borrowed_sword_target", { targetId: "p1" }]],
    "Confirm submits the existing continuation with the exact projected viewer ID");
  await act(async () => { renderer.unmount(); });
});

test("Borrowed Sword local target clears when the authoritative revision changes", async () => {
  const room = borrowedSwordTargetRoom();
  const action = async () => true;
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { targetButton(renderer, "p3").props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), true);
  const revisedRoom = { ...room, actionRevision: "borrowed-sword-target-revision-2" };
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: revisedRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: revisedRoom, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), false, "stale revision clears the local target");
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true);
  await act(async () => { renderer.unmount(); });
});

test("pending Dismantle shared choice keeps opaque selection local until Confirm and retap deselect", async () => {
  const room = pendingTargetCardRoom("target-card-revision", { withFocusProjection: true });
  const actionCalls = [];
  const action = async (...args) => { actionCalls.push(args); return true; };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const mainBefore = { kind: renderer.root.findByType("main").props["data-presentation-kind"], interaction: renderer.root.findByType("main").props["data-presentation-has-interaction"], local: renderer.root.findByType("main").props["data-presentation-local-control"] };
  const publicRolesBefore = nodeWith(renderer, "data-player-anchor", "p2").props["data-interaction-roles"];
  const stage = nodeWithClass(renderer, "card-pool-target-stage");
  assert.equal(stage.props.role, "region", "the shared card pool stays nonmodal");
  assert.equal(stage.props["aria-label"], "Burning Bridge target card selection");
  assert.equal(nodeWithClass(renderer, "card-pool-panel--actor-target-select").props["aria-label"], "Burning Bridge target card selection");
  assert.equal(renderer.root.findAll((node) => node.props?.role === "dialog").length, 0, "target selection no longer creates a fullscreen dialog");
  assert.equal(button(renderer, { "aria-label": "Choose hidden Hand position 1" }).props["aria-pressed"], false);
  assert.equal(button(renderer, { "aria-label": "Confirm Burning Bridge selection" }).props.disabled, true, "the shared Confirm waits for an eligible selection");
  assert.equal(buttons(renderer, { children: "Cancel" }).length, 0, "mandatory discard has no Cancel control");
  assert.equal(consoleButtonsByClass(renderer, "primary").length, 0, "shared-pool submission is not duplicated in the Local Dock");
  await act(async () => { button(renderer, { "aria-label": "Choose hidden Hand position 1" }).props.onClick(); });
  assert.equal(actionCalls.length, 0, "private hand-card selection sends no action");
  assert.equal(button(renderer, { "aria-label": "Choose hidden Hand position 1" }).props["aria-pressed"], true);
  assert.deepEqual({ kind: renderer.root.findByType("main").props["data-presentation-kind"], interaction: renderer.root.findByType("main").props["data-presentation-has-interaction"], local: renderer.root.findByType("main").props["data-presentation-local-control"] }, mainBefore, "local private selection does not alter public presentation attributes");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props["data-interaction-roles"], publicRolesBefore, "private card selection does not change public seat roles");
  assert.equal(button(renderer, { "aria-label": "Confirm Burning Bridge selection" }).props.disabled, false);
  await act(async () => { button(renderer, { "aria-label": "Judgement (1)" }).props.onClick(); });
  assert.equal(text(renderer, "Selection retained · HAND 2").length, 1, "tab changes retain a legal private selection");
  assert.equal(button(renderer, { "aria-label": "Judgement: Lightning" }).props["aria-pressed"], false);
  await act(async () => { button(renderer, { "aria-label": "Hand (2)" }).props.onClick(); });
  assert.equal(button(renderer, { "aria-label": "Choose hidden Hand position 1" }).props["aria-pressed"], true, "returning to the Hand tab preserves its local selection");
  await act(async () => { button(renderer, { "aria-label": "Choose hidden Hand position 1" }).props.onClick(); });
  assert.equal(actionCalls.length, 0, "retap deselect sends no gameplay or decline action");
  assert.equal(button(renderer, { "aria-label": "Choose hidden Hand position 1" }).props["aria-pressed"], false, "retap clears the opaque card selection");
  assert.equal(button(renderer, { "aria-label": "Confirm Burning Bridge selection" }).props.disabled, true);
  await act(async () => { button(renderer, { "aria-label": "Equipment (1)" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Equipment: Nio Shield" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Confirm Burning Bridge selection" }).props.onClick(); });
  assert.deepEqual(actionCalls, [["choose_target_card", { targetCardZone: "equipment", targetCardId: "target-armor" }]], "Confirm preserves the existing action and payload exactly once");
  await act(async () => { renderer.unmount(); });
});

for (const cardKind of ["Steal", "Dismantle"]) {
test(`${cardKind} pending card choice uses the nonmodal shared pool without Cancel or duplicate Local Dock controls`, async () => {
    const room = pendingTargetCardRoom("target-card-focus", { cardKind, withFocusProjection: true });
    const actionName = cardKind === "Dismantle" ? "Burning Bridge" : cardKind;
    const title = cardKind === "Dismantle" ? "BURNING BRIDGES · SOURCE → TARGET" : "STEAL · SOURCE → TARGET";
    const instruction = "Choose one card";
    const confirmAccessibleLabel = `Confirm ${actionName} selection`;
    const actionCalls = [];
    let renderer;
    await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    const stage = nodeWithClass(renderer, "card-pool-target-stage");
    assert.equal(stage.props.role, "region", "the proven external choice uses the shared nonmodal stage");
    assert.equal(stage.props["aria-label"], `${actionName} target card selection`);
    const sharedPanel = nodeWithClass(renderer, "card-pool-panel--actor-target-select");
    assert.equal(sharedPanel.findAll((node) => node.props?.className?.split(/\s+/).includes("card-pool-panel__target-public-zone-title")).length, 0, "actor tabs are the only visible zone labels in both Steal and Burning Bridge");
    assert.equal(nodeWithClass(renderer, "card-pool-panel__target-public-hand").props["aria-label"], "Hand: 2 face-down cards", "removing the duplicate visual label preserves the semantic public count");
    const emptySelectionMessage = nodeWithClass(renderer, "card-pool-panel__selected-zone");
    assert.match(emptySelectionMessage.props.className, /\bis-empty\b/, "an empty status row is marked for zero-height layout");
    assert.equal(emptySelectionMessage.props["aria-hidden"], "true");
    assert.equal(renderedNodeText(nodeWithClass(renderer, "card-pool-panel__title")), title);
    assert.equal(renderedNodeText(nodeWithClass(renderer, "card-pool-panel__instruction")), instruction);
    assert.equal(renderer.root.findAll((node) => node.props?.role === "dialog").length, 0);
    assert.equal(renderer.root.findAll((node) => node.props?.["data-hero-focus-mode"] === "SELECTABLE DETAIL").length, 0, "the choice is not duplicated in Hero Focus");
    const hiddenHandChoice = button(renderer, { "aria-label": "Choose hidden Hand position 1" });
    assert.equal(hiddenHandChoice.props["data-target-card-zone"], undefined, "hidden choices expose no physical zone-card identity");
    assert.equal(hiddenHandChoice.props["aria-pressed"], false);
    assert.equal(button(renderer, { "aria-label": confirmAccessibleLabel }).props.disabled, true, "Confirm waits for one eligible selection");
    assert.equal(buttons(renderer, { children: "Confirm" }).length, 1, "the pool owns exactly one shared Confirm");
    assert.equal(consoleButtons(renderer).filter((node) => node.props.children === "Cancel").length, 0, "no duplicate footer Cancel is rendered");
    assert.equal(buttons(renderer, { children: "Cancel" }).length, 0, "mandatory card choice has no Cancel button");
    const mainBefore = { kind: renderer.root.findByType("main").props["data-presentation-kind"], interaction: renderer.root.findByType("main").props["data-presentation-has-interaction"], local: renderer.root.findByType("main").props["data-presentation-local-control"] };

    await act(async () => { button(renderer, { "aria-label": "Choose hidden Hand position 1" }).props.onClick(); });
    assert.equal(actionCalls.length, 0, "hidden-position selection remains local");
    assert.equal(button(renderer, { "aria-label": "Choose hidden Hand position 1" }).props["aria-pressed"], true);
    assert.equal(button(renderer, { "aria-label": confirmAccessibleLabel }).props.disabled, false);
    assert.deepEqual({ kind: renderer.root.findByType("main").props["data-presentation-kind"], interaction: renderer.root.findByType("main").props["data-presentation-has-interaction"], local: renderer.root.findByType("main").props["data-presentation-local-control"] }, mainBefore, "private choice does not mutate public presentation");

    await act(async () => { button(renderer, { "aria-label": "Equipment (1)" }).props.onClick(); });
    assert.equal(text(renderer, "Selection retained · HAND 2").length, 1, "changing zones preserves the legal private selection");
    assert.equal(button(renderer, { "aria-label": "Equipment: Nio Shield" }).props["aria-pressed"], false);
    await act(async () => { button(renderer, { "aria-label": "Equipment: Nio Shield" }).props.onClick(); });
    assert.equal(button(renderer, { "aria-label": "Equipment: Nio Shield" }).props["aria-pressed"], true, "a new legal choice replaces the prior one-card selection");
    assert.equal(actionCalls.length, 0, "tab and card selection remain local until Confirm");
    await act(async () => { button(renderer, { "aria-label": confirmAccessibleLabel }).props.onClick(); });
    assert.deepEqual(actionCalls, [["choose_target_card", { targetCardZone: "equipment", targetCardId: "target-armor" }]], "shared-pool action keeps the existing public-card payload exactly once");
    assert.equal(text(renderer, "target-armor").length, 0, "physical object IDs are not rendered as player-facing text");
    await act(async () => { renderer.unmount(); });
});
}

test("pending target-card routing requires valid CurrentAction authority but not Stage Hero Focus", async () => {
  const cases = [
    { room: pendingTargetCardRoom(), selectable: false, label: "missing target-card projection" },
    { room: pendingTargetCardRoom("target-card-unfocused", { withFocusProjection: true, focusTarget: false }), selectable: true, label: "valid authority without external Hero Focus" },
    { room: pendingTargetCardRoom("target-card-invalid-key", { withFocusProjection: true, eligibleKeys: ["hand:99"] }), selectable: false, label: "invalid eligible position" },
  ];
  for (const { room, selectable, label } of cases) {
    let renderer;
    await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    assert.equal(renderer.root.findAll((node) => typeof node.type === "string" && node.props?.className?.split(/\s+/).includes("card-pool-target-stage")).length, selectable ? 1 : 0, `${label}: only valid server-projected eligibility reaches the shared choice stage`);
    assert.equal(renderer.root.findAll((node) => node.props?.className?.includes("table-hidden-card-picker")).length, 0, `${label}: no unrelated legacy picker is restored as fallback`);
    assert.equal(renderer.root.findAll((node) => node.props?.["data-hero-focus-mode"] === "SELECTABLE DETAIL").length, 0, `${label}: selection does not fall back to Hero Focus`);
    if (!selectable) assert.equal(renderer.root.findAll((node) => node.props?.["aria-label"]?.startsWith("Choose hidden Hand position")).length, 0, `${label}: missing/invalid authority fails closed`);
    await act(async () => { renderer.unmount(); });
  }
});

test("target-card trigger picker adds local Cancel while preserving Skip and opaque keys", async () => {
  const room = triggerRoom({ triggerOptions: [{ effectId: "future_target_cards", label: "Future Target Cards", selection: { type: "target_cards", targetId: "p2", min: 1, max: 2, eligibleKeys: ["hand:0", "not-eligible"] } }] });
  const actionCalls = [];
  const action = async (...args) => { actionCalls.push(args); return true; };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const actionCountBeforeSelection = actionCalls.length;
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "an empty mandatory picker does not present Cancel as if the trigger could be declined");
  assert.equal(buttonsContaining(renderer, "Skip").length, 1, "Skip remains the separate authoritative action");
  assert.equal(consoleButtonsByClass(renderer, "primary").length, 0, "trigger-owned target-card submission is not duplicated in the footer");
  assert.equal(button(renderer, { "aria-label": "Confirm Future Target Cards selection" }).props.disabled, true);
  await act(async () => { button(renderer, { "aria-label": "Hidden hand card 1" }).props.onClick(); });
  assert.equal(actionCalls.length, actionCountBeforeSelection, "target-card trigger selection sends no action");
  assert.equal(button(renderer, { "aria-label": "Hidden hand card 1" }).props["aria-pressed"], true);
  assert.equal(buttonsContaining(renderer, "Cancel").length, 1, "a selected modal choice exposes one local clearing action");
  await act(async () => { button(renderer, { children: "Cancel" }).props.onClick(); });
  assert.equal(actionCalls.length, actionCountBeforeSelection, "modal Cancel does not decline the trigger");
  assert.equal(button(renderer, { "aria-label": "Hidden hand card 1" }).props["aria-pressed"], false, "modal Cancel resets the full local attempt");
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "the local clearing action disappears when nothing is selected");
  await act(async () => { button(renderer, { "aria-label": "Hidden hand card 1" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Confirm Future Target Cards selection" }).props.onClick(); });
  assert.deepEqual(actionCalls.filter(([actionName]) => actionName === "trigger"), [["trigger", { providerId: "future_target_cards", cardKeys: ["hand:0"] }]], "Confirm preserves the semantic trigger payload exactly once");
  assert.equal(renderer.root.findAll((node) => typeof node.props?.children === "string" && node.props.children.includes("hand:0")).length, 0, "opaque key is not rendered as public text");
  await act(async () => { renderer.unmount(); });
});

test("pending target-card selection clears when authoritative availability changes", async () => {
  const room = pendingTargetCardRoom("target-card-revision", { withFocusProjection: true });
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { button(renderer, { "aria-label": "Choose hidden Hand position 2" }).props.onClick(); });
  assert.equal(button(renderer, { "aria-label": "Choose hidden Hand position 2" }).props["aria-pressed"], true);
  const changed = pendingTargetCardRoom(room.actionRevision, { handCount: 1, withFocusProjection: true });
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: changed, onRecover: () => {} }, React.createElement(renderGameRoom, { room: changed, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(button(renderer, { "aria-label": "Choose hidden Hand position 1" }).props["aria-pressed"], false, "availability change clears stale opaque selection");
  assert.equal(button(renderer, { "aria-label": "Confirm Burning Bridge selection" }).props.disabled, true);
  await act(async () => { renderer.unmount(); });
});

test("generic selectable trigger keeps its name and retap clears target without replacing Skip", async () => {
  const room = { ...triggerRoom({ triggerOptions: [{ effectId: "future_target", label: "Future Target", selection: { type: "target", targetIds: ["p2"], min: 1, max: 1 } }] }), isMyTurn: true };
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const actionsBeforeSelection = [...actionCalls];
  assert.equal(consoleButtonsByClass(renderer, "primary").length, 0, "a stale isMyTurn flag cannot expose a turn footer primary during a trigger");
  assert.equal(consoleButtons(renderer).filter((node) => node.props.children === "End").length, 0, "trigger owns the footer instead of stale End");
  await act(async () => { button(renderer, { children: "Future Target" }).props.onClick(); });
  assert.equal(button(renderer, { children: "Future Target" }).props["aria-pressed"], true, "provider selection uses a stable named pressed control");
  await act(async () => { button(renderer, { "aria-label": "Select TARGET" }).props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false, "the selected legal target enables the existing Confirm");
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "the named provider owns the only local exit");
  await act(async () => { button(renderer, { children: "Future Target" }).props.onClick(); });
  assert.deepEqual(actionCalls, actionsBeforeSelection, "provider retap does not submit or decline");
  assert.equal(button(renderer, { children: "Future Target" }).props["aria-pressed"], false, "provider returns to idle");
  assert.equal(button(renderer, { children: "Future Target" }).props.disabled, false, "the trigger can restart after retap");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false);
  assert.equal(consoleButtonsByClass(renderer, "primary").length, 0, "retap removes stale Confirm");
  assert.equal(button(renderer, { children: "Skip" }).props.disabled, false, "Skip remains authoritative and separate");
  assert.ok(button(renderer, { children: "Skip" }).props.className.includes("wtk-skip-action"));
  await act(async () => { renderer.unmount(); });
});

const activeSkills = [
  { hero: "liu-bei", effectId: "liu_bei_rende", label: "Benevolence", skill: "Benevolence", cardIds: ["rende-card"], targetIds: ["p2"], min: 1, max: 2, targetMin: 1, targetMax: 1 },
  { hero: "gan-ning", effectId: "gan_ning_qixi", label: "Ambushment", skill: "Ambushment", cardIds: ["qixi-black"], targetIds: ["p2"], min: 1, max: 1, targetMin: 1, targetMax: 1 },
  { hero: "diao-chan", effectId: "diao_chan_lust", label: "Lust", skill: "Lust", cardIds: ["lust-card"], targetIds: ["p2", "p3"], min: 1, max: 1, targetMin: 2, targetMax: 2 },
  { hero: "hua-tuo", effectId: "hua_tuo_prodigal_healer", label: "Prodigal Healer", skill: "Prodigal Healer", cardIds: ["hua-card"], targetIds: ["p2"], min: 1, max: 1, targetMin: 1, targetMax: 1 },
  { hero: "sun-shangxiang", effectId: "sun_shangxiang_betrothment", label: "Betrothment", skill: "Betrothment", cardIds: ["sun-card-a", "sun-card-b"], targetIds: ["p2"], min: 2, max: 2, targetMin: 1, targetMax: 1 },
];

for (const skill of activeSkills) {
  test(`${skill.label} survives click, selection, owner retap, re-entry, and submission`, async () => {
    const { renderer, actionCalls } = await gameTree(skill);
    const skillButton = () => button(renderer, { "aria-label": skill.skill });
    const useButton = () => button(renderer, { children: "Confirm" });

    await act(async () => { skillButton().props.onClick(); });
    assert.equal(recoveryRendered(renderer), false, `${skill.label} must survive activation rerender`);
    assert.equal(useButton().props.disabled, true, `${skill.label} cannot submit empty selection`);
    assert.equal(handCardButton(renderer, skill.cardIds[0]).props.disabled, false, `${skill.label} card is selectable`);
    for (const targetId of skill.targetIds) assert.equal(targetButton(renderer, targetId).props.disabled, false, `${skill.label} target ${targetId} is selectable`);

    await act(async () => { skillButton().props.onClick(); });
    assert.equal(recoveryRendered(renderer), false, `${skill.label} cancel must not crash`);
    await act(async () => { skillButton().props.onClick(); });
    assert.equal(useButton().props.disabled, true, `${skill.label} re-entry resets empty selection`);

    for (const cardId of skill.cardIds) await act(async () => { handCardButton(renderer, cardId).props.onClick(); });
    for (const targetId of skill.targetIds) await act(async () => { targetButton(renderer, targetId).props.onClick(); });
    assert.equal(useButton().props.disabled, false, `${skill.label} enables only after required selection`);
    if (skill.effectId === "diao_chan_lust") {
      const decisionStatus = nodeWith(renderer, "data-lust-local-selection", "true");
      assert.match(renderedNodeText(decisionStatus), /Select 1 card and 2 Duel participants\./, "Diao Chan Lust gives the local selection instruction");
      assert.match(renderedNodeText(decisionStatus), /Attack order: TARGET ONE first → TARGET TWO second\./, "Diao Chan Lust keeps the ordered actors inside the main guidance");
      assert.equal(nodeWith(renderer, "data-testid", "lust-order-guidance").parent, decisionStatus, "Lust order is inside the main decision status");
      assert.doesNotMatch(renderedNodeText(decisionStatus), /YOUR DECISION|LOCAL CANCEL|Change your selection/, "Lust guidance omits redundant headings and cancel text");
      assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "Lust selection has no redundant Cancel button");
    }
    const actionCountBeforeRetap = actionCalls.length;
    if (skill.effectId !== "diao_chan_lust") assert.equal(buttonsContaining(renderer, "Cancel").length, 0, `${skill.label} has no duplicate Local Cancel while its stable skill tile can exit the draft`);
    await act(async () => { skillButton().props.onClick(); });
    assert.equal(actionCalls.length, actionCountBeforeRetap, `${skill.label} owner retap sends no action`);
    assert.equal(button(renderer, { "aria-label": skill.skill }).props["aria-pressed"], false, `${skill.label} owner retap exits the active local skill flow`);
    for (const cardId of skill.cardIds) assert.equal(handCardButton(renderer, cardId).props.className.includes("selected"), false, `${skill.label} owner retap clears the selected card`);
    for (const targetId of skill.targetIds) assert.equal(nodeWith(renderer, "data-player-anchor", targetId).props.className.includes("selected-target"), false, `${skill.label} owner retap clears the selected target`);
    await act(async () => { skillButton().props.onClick(); });
    for (const cardId of skill.cardIds) await act(async () => { handCardButton(renderer, cardId).props.onClick(); });
    for (const targetId of skill.targetIds) await act(async () => { targetButton(renderer, targetId).props.onClick(); });
    assert.equal(useButton().props.disabled, false, `${skill.label} can restart after complete Cancel`);
    await act(async () => { useButton().props.onClick(); });

    assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: skill.effectId, cardIds: skill.cardIds, ...(skill.targetIds.length > 1 ? { targetIds: skill.targetIds } : { targetId: skill.targetIds[0] }) }]);
    assert.equal(recoveryRendered(renderer), false, `${skill.label} submission must not activate recovery UI`);
    await act(async () => { renderer.unmount(); });
  });
}

test("Zhang Liao Assault uses generic target controls during the Draw Phase", async () => {
  const skill = { hero: "zhang-liao", effectId: "zhang_liao_assault", label: "Assault", skill: "Assault", cardIds: [], targetIds: ["p2", "p3"], targetMin: 1, targetMax: 2, selectionType: "target", phase: "draw", triggerEvent: "draw_phase", extraPlayer: { id: "p4", name: "INVALID TARGET" } };
  const { renderer, actionCalls } = await gameTree(skill);
  const skillButton = () => button(renderer, { "aria-label": "Assault" });
  const useButton = () => button(renderer, { children: "Confirm" });
  const inspectionPanels = () => renderer.root.findAll((node) => typeof node.props.className === "string"
    && node.props.className.split(/\s+/).includes("opponent-inspection-panel"));

  assert.equal(opponentHeroButton(renderer, "p2").props.disabled, false, "inactive Assault preserves inspection controls");
  await act(async () => { opponentHeroButton(renderer, "p2").props.onClick(); });
  assert.equal(inspectionPanels().length, 1, "inactive opponent hero click opens the nonmodal Inspector");
  assert.equal(inspectionPanels()[0].props["aria-label"], "TARGET ONE opponent inspection");
  await act(async () => { opponentHeroButton(renderer, "p2").props.onClick(); });
  assert.equal(inspectionPanels().length, 0, "tapping the inspected Hero closes the Inspector");

  await act(async () => { skillButton().props.onClick(); });
  assert.equal(skillButton().props["data-precommit-owner"], "Assault", "selectable Hero skills expose their stable owner identity");
  assert.match(skillButton().props.title, /Tap again to cancel this selection\./, "the active owner explains its local retap exit");
  assert.equal(button(renderer, { "aria-label": "Select TARGET ONE" }).props.disabled, false);
  assert.equal(button(renderer, { "aria-label": "Select TARGET TWO" }).props.disabled, false);
  assert.equal(button(renderer, { "aria-label": "Select INVALID TARGET" }).props.disabled, true, "non-eligible targets remain disabled");
  assert.equal(inspectionPanels().length, 0, "target mode does not open inspection");

  await act(async () => { button(renderer, { "aria-label": "Select TARGET ONE" }).props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), true);
  assert.equal(useButton().props.disabled, false, "one Assault target enables submission");
  const actionCountBeforeOwnerRetap = actionCalls.length;
  await act(async () => { skillButton().props.onClick(); });
  assert.equal(skillButton().props["aria-pressed"], false, "the stable skill owner exits its reversible target draft");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false, "owner retap clears the local target");
  assert.equal(buttonsContaining(renderer, "Cancel").length, 0, "the reversible owner has no duplicate Local Cancel");
  assert.equal(renderer.root.findAllByProps({ children: "Confirm" }).length, 0, "owner retap removes the stale Confirm");
  assert.equal(actionCalls.length, actionCountBeforeOwnerRetap, "owner retap does not submit a gameplay action");

  await act(async () => { skillButton().props.onClick(); });
  assert.equal(useButton().props.disabled, true, "re-entering the skill starts with an empty target draft");
  await act(async () => { button(renderer, { "aria-label": "Select TARGET ONE" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET TWO" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET ONE" }).props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false, "same-target retap removes only that target");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), true, "removing one target preserves the other ordered target");
  assert.equal(useButton().props.disabled, false, "the remaining legal target still satisfies Assault's minimum");
  await act(async () => { button(renderer, { "aria-label": "Select TARGET ONE" }).props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), true);
  assert.equal(button(renderer, { "aria-label": "Select INVALID TARGET" }).props.disabled, true);
  assert.doesNotMatch(statusText(renderer), /Lust order/, "Zhang Liao Assault never renders Diao Chan Lust guidance");
  assert.equal(useButton().props.disabled, false, "two Assault targets keep Confirm enabled");
  await act(async () => { useButton().props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: "zhang_liao_assault", targetIds: ["p3", "p2"] }], "retapping one target preserves the remaining target's order");

  await act(async () => { renderer.unmount(); });
});

test("Quick Test projected Zhang Liao seat keeps Assault Confirm available", async () => {
  const skill = { hero: "zhang-liao", effectId: "zhang_liao_assault", label: "Assault", skill: "Assault", cardIds: [], targetIds: ["p2", "p3"], targetMin: 1, targetMax: 2, selectionType: "target", phase: "draw", triggerEvent: "draw_phase" };
  const room = activeSkillRoom(skill);
  assert.equal(room.isTestController, true, "the mounted regression uses the shared Quick Test controller");
  assert.equal(room.meId, "p1", "the projected controller seat is Zhang Liao");
  assert.equal(room.isMyAction, true, "the projected Zhang Liao seat owns the current decision");
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const assault = button(renderer, { "aria-label": "Assault" });
  assert.equal(assault.props.disabled, false);
  await act(async () => { assault.props.onClick(); });
  await act(async () => { targetButton(renderer, "p2").props.onClick(); });
  await act(async () => { targetButton(renderer, "p3").props.onClick(); });
  nodeWith(renderer, "data-console-surface", "local-operation");
  const consoleDecision = nodeWith(renderer, "data-console-primary", "Confirm");
  assert.equal(consoleDecision.props["data-console-primary-enabled"], "true");
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: "zhang_liao_assault", targetIds: ["p2", "p3"] }]);
  await act(async () => { renderer.unmount(); });
});

test("Zhang Liao Assault keeps Confirm visible when a late presentation is still settling", async () => {
  const skill = { hero: "zhang-liao", effectId: "zhang_liao_assault", label: "Assault", skill: "Assault", cardIds: [], targetIds: ["p2", "p3"], targetMin: 1, targetMax: 2, selectionType: "target", phase: "draw", triggerEvent: "draw_phase" };
  const room = activeSkillRoom(skill);
  const actionCalls = [];
  const useButton = (tree) => button(tree, { children: "Confirm" });
  const action = async (...args) => { actionCalls.push(args); return true; };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { button(renderer, { "aria-label": "Assault" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET ONE" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select TARGET TWO" }).props.onClick(); });
  const actionCountBeforeLatePresentation = actionCalls.length;

  const lateCard = { type: "card", id: "late-assault-presentation", player: "ACTIVE HERO", target: "TARGET ONE", action: "play", card: card("late-assault-card", "Attack") };
  const lateRoom = normalizeRoomData({ ...room, timeline: [lateCard] });
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: lateRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: lateRoom, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  assert.equal(useButton(renderer).props.disabled, false, "a late presentation cannot hide or disable Assault Confirm");
  assert.equal(actionCalls.length, actionCountBeforeLatePresentation, "a late presentation has not emitted a gameplay action");
  await act(async () => { renderer.unmount(); });
});

test("Cultivation trigger has a routed skill control, generic prompt, and continuation-safe UI", async () => {
    const room = triggerRoom();
    let actionCalls = [];
    const onAction = async (...args) => { actionCalls.push(args); return true; };
    let renderer;
    await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction, onLeave: () => {} }))); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    const cultivation = button(renderer, { "aria-label": "Cultivation" });
    assert.equal(cultivation.props.disabled, false, "Cultivation exposes a Skills-panel control");
    assert.equal(renderer.root.findAllByType("strong").filter((node) => renderedNodeText(node) === "Use Cultivation: Draw 1 card after using a Stratagem, or Skip.").length, 1, "Cultivation uses the trigger-specific prompt");
    assert.equal(button(renderer, { children: "Skip" }).props.disabled, false, "Cultivation keeps the optional skip action");
    await act(async () => { cultivation.props.onClick(); });
    assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: "huang_yueying_cultivation" }]);

    let skipRenderer;
    const skipRoom = triggerRoom();
    await act(async () => { skipRenderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: skipRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: skipRoom, busy: false, error: "", onAction, onLeave: () => {} }))); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await act(async () => { button(skipRenderer, { children: "Skip" }).props.onClick(); });
    assert.deepEqual(actionCalls.at(-1), ["decline_trigger"]);

    const opponentRoom = triggerRoom({ meId: "p2", triggerOptions: [] });
    let opponentRenderer;
    await act(async () => { opponentRenderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: opponentRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: opponentRoom, busy: false, error: "", onAction, onLeave: () => {} }))); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    assert.equal(opponentRenderer.root.findAllByType("strong").filter((node) => renderedNodeText(node) === "No action needed.").length, 1, "absent public proof keeps the non-actor Local Dock neutral");
    assert.equal(renderedNodeText(opponentRenderer.root).includes("Waiting for the target to answer the attacker"), false, "the Attack fallback prompt is absent");
    assert.equal(renderedNodeText(opponentRenderer.root).includes("Use Cultivation"), false, "Cultivation remains private");
    assert.equal(opponentRoom.actionPlayerId, "p1");
    assert.equal(opponentRoom.currentAction.actorId, "p1");

    const continuationRoom = normalizeRoomData({ ...room, isMyAction: false, actionPlayerId: "p2", currentAction: { version: 3, kind: "response", actorId: "p2", deadline: 0, reason: "Negation window", requirement: "negate", legalActions: ["respond", "decline_response"], options: [], triggerOptions: [] }, pendingNegation: { kind: "negation", actorId: "p2", responseTarget: "Stratagem's effect on TARGET", cardName: "Stratagem" }, phase: "response" });
    await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: continuationRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: continuationRoom, busy: false, error: "", onAction, onLeave: () => {} }))); });
    assert.equal(renderer.root.findAll((node) => node.props?.["data-public-activity-chip"] === "true").length, 0,
      "an unproven continuation has no public status plaque or live announcement");
    assert.equal(renderer.root.findAll((node) => typeof node.props?.children === "string" && node.props.children.includes("Negation window")).length, 0, "a non-actor does not get a duplicate or CurrentAction-derived waiting message");
    await act(async () => { renderer.unmount(); skipRenderer.unmount(); opponentRenderer.unmount(); });
});

test("Diao Chan Beauty uses exactly one routed profile control and remains disabled when unavailable", async () => {
  const beautyOption = { effectId: "diao_chan_beauty_outshining_moon", label: "Beauty Outshining the Moon", selection: null };
  const room = triggerRoom({ hero: "diao-chan", playerName: "DIAO CHAN", code: "BEAUTY-UI", triggerOptions: [beautyOption], currentAction: { triggerEvent: "turn_end" } });
  const actionCalls = [];
  const onAction = async (...args) => { actionCalls.push(args); return true; };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  const beautyButtons = renderer.root.findAllByType("button").filter((node) => node.props["aria-label"] === "Beauty Outshining the Moon");
  assert.equal(beautyButtons.length, 1, "Beauty has only one rendered control");
  assert.equal(beautyButtons[0].props["aria-label"], "Beauty Outshining the Moon");
  assert.equal(beautyButtons[0].props.disabled, false, "Beauty is enabled during its turn-end trigger");
  assert.equal(buttonsContaining(renderer, "Use Beauty Outshining the Moon").length, 0, "Beauty is not duplicated in generic trigger controls");
  assert.equal(button(renderer, { children: "Skip" }).props.disabled, false, "optional Beauty keeps Skip available");
  await act(async () => { beautyButtons[0].props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: "diao_chan_beauty_outshining_moon" }]);

  const unavailableRoom = triggerRoom({ hero: "diao-chan", playerName: "DIAO CHAN", code: "BEAUTY-UI-INACTIVE", triggerOptions: [], currentAction: { triggerEvent: "turn_end" } });
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: unavailableRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: unavailableRoom, busy: false, error: "", onAction, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const inactiveBeauty = button(renderer, { "aria-label": "Beauty Outshining the Moon" });
  assert.equal(inactiveBeauty.props.disabled, true, "Beauty remains visible but disabled when unavailable");
  await act(async () => { renderer.unmount(); });
});

test("an unmapped future trigger remains available through generic trigger controls", async () => {
  const room = triggerRoom({ triggerOptions: [{ effectId: "future_trigger", label: "Future Trigger", selection: null }] });
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const future = button(renderer, { children: "Use Future Trigger" });
  assert.equal(future.props.disabled, false);
  await act(async () => { future.props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: "future_trigger" }]);
  await act(async () => { renderer.unmount(); });
});

test("an unmapped attack_targeted trigger stays generic beside mapped Da Qiao Deflection", async () => {
  const room = deflectionRoom({ triggerOptions: [
    { effectId: "daqiao_deflection", label: "Deflection", description: "Discard 1 card to transfer this Attack.", allowDecline: true, selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["deflection-hand"], targetIds: ["p3"], targetMin: 1, targetMax: 1 } },
    { effectId: "future_attack_targeted", label: "Future Attack Trigger", description: "Synthetic unmapped attack-targeted provider." },
  ] });
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  assertOnlyDeflectionProfile(renderer);
  assert.equal(button(renderer, { "aria-label": "Deflection" }).props.disabled, false);
  const future = button(renderer, { children: "Use Future Attack Trigger" });
  assert.equal(future.props.disabled, false);
  assert.equal(buttonsContaining(renderer, "Future Attack Trigger").length, 1, "the unmapped attack_targeted provider uses the generic trigger control");
  await act(async () => { future.props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: "future_attack_targeted" }]);
  assertOnlyDeflectionProfile(renderer);
  await act(async () => { renderer.unmount(); });
});

test("Da Qiao Deflection is one mounted hero control with shared card/target selection", async () => {
  const room = deflectionRoom();
  const actionCalls = [];
  const action = async (...args) => { actionCalls.push(args); return true; };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  assert.equal(recoveryRendered(renderer), false);
  assertOnlyDeflectionProfile(renderer);
  const profileButton = button(renderer, { "aria-label": "Deflection" });
  assert.equal(profileButton.props.disabled, false);
  assert.equal(button(renderer, { children: "Skip" }).props.disabled, false);
  assert.ok(button(renderer, { children: "Skip" }).props.className.includes("wtk-skip-action"));
  assert.equal(renderer.root.findAllByProps({ children: "Confirm" }).length, 0);
  assert.equal(renderer.root.findAllByProps({ "aria-label": "Select ATTACKER as Deflection target" }).length, 0);
  assert.equal(renderer.root.findAllByProps({ "aria-label": "Select LEGAL TARGET as Deflection target" }).length, 0);

  await act(async () => { profileButton.props.onClick(); });
  assert.equal(recoveryRendered(renderer), false);
  assertOnlyDeflectionProfile(renderer);
  const guidance = () => renderer.root.findAllByProps({ "data-testid": "deflection-selection-guidance" })[0];
  const guidanceText = () => renderer.root.findAll((node) => node.props?.["data-daqiao-selection"])
    .map((node) => node.children.join(""))
    .join(" ");
  assert.ok(guidance());
  assert.match(guidanceText(), /Discard card: 0\/1/);
  assert.match(guidanceText(), /Transfer target: 0\/1/);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true, "Confirm is disabled before selecting a cost and target");
  assert.equal(handCardButton(renderer, "deflection-hand").props.disabled, false);
  assert.equal(handCardButton(renderer, "deflection-ineligible").props.disabled, true, "unprojected cards remain disabled");
  assert.equal(button(renderer, { "aria-label": "ATTACKER, not an eligible Deflection target" }).props.disabled, true);
  assert.equal(button(renderer, { "aria-label": "Select LEGAL TARGET as Deflection target" }).props.disabled, false);
  assert.equal(button(renderer, { "aria-label": "OUT OF WINDOW, not an eligible Deflection target" }).props.disabled, true);
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props["data-deflection-targetable"], "true");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p4").props["data-deflection-targetable"], undefined);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true);

  await act(async () => { handCardButton(renderer, "deflection-hand").props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true, "Confirm stays disabled with only the cost selected");
  assert.match(guidanceText(), /Discard card: 1\/1/);
  assert.match(guidanceText(), /Transfer target: 0\/1/);
  await act(async () => { button(renderer, { "aria-label": "Select LEGAL TARGET as Deflection target" }).props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), true);
  assertOnlyDeflectionProfile(renderer);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  assert.equal(renderer.root.findAllByType("strong").some((node) => node.children.join("") === "Ready to redirect Attack"), true);
  assert.equal(renderer.root.findAllByProps({ "data-local-ui-mode": "INSPECT" }).length, 0, "choosing a target does not open inspection");
  await act(async () => { button(renderer, { "aria-label": "Deselect LEGAL TARGET as Deflection target" }).props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), false);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true);
  await act(async () => { button(renderer, { "aria-label": "Select LEGAL TARGET as Deflection target" }).props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  const actionCountBeforeRetap = actionCalls.length;
  await act(async () => { button(renderer, { "aria-label": "Deflection" }).props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props.className.includes("selected-target"), false, "owner retap clears the local target");
  assert.equal(handCardButton(renderer, "deflection-hand").props.className.includes("selected"), false, "owner retap clears the local cost card");
  assert.equal(actionCalls.length, actionCountBeforeRetap, "owner retap does not submit or decline the trigger");
  await act(async () => { button(renderer, { "aria-label": "Deflection" }).props.onClick(); });
  await act(async () => { handCardButton(renderer, "deflection-hand").props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select LEGAL TARGET as Deflection target" }).props.onClick(); });
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: "daqiao_deflection", cardIds: ["deflection-hand"], targetId: "p3" }]);
  assert.equal(recoveryRendered(renderer), false);

  await act(async () => { renderer.unmount(); });
});

test("Sima Yi Retaliation activates before opening target-card selection", async () => {
  const room = retaliationRoom();
  const actionCalls = [];
  const action = async (...args) => { actionCalls.push(args); return true; };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  const skillButton = () => button(renderer, { "aria-label": "Retaliation" });
  const picker = () => renderer.root.findAll((node) => node.type === "div" && node.props["aria-label"] === "Retaliation target card selection");
  assert.equal(skillButton().props.disabled, false);
  assert.equal(skillButton().props["aria-pressed"], false);
  assert.equal(picker().length, 0, "Retaliation does not open its picker before activation");
  assert.equal(button(renderer, { children: "Skip" }).props.disabled, false);
  assert.ok(button(renderer, { children: "Skip" }).props.className.includes("wtk-skip-action"));
  assert.equal(actionCalls.filter(([actionName]) => actionName === "trigger").length, 0, "Retaliation does not submit before activation");

  await act(async () => { skillButton().props.onClick(); });
  assert.equal(skillButton().props["aria-pressed"], true);
  assert.equal(picker().length, 1, "activating Retaliation opens the picker");
  assert.equal(actionCalls.filter(([actionName]) => actionName === "trigger").length, 0, "activation does not submit the trigger");
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  assert.ok(button(renderer, { children: "Skip" }).props.className.includes("wtk-card-pool-action--skip"));
  assert.ok(button(renderer, { "aria-label": "Confirm Retaliation selection" }).props.className.includes("card-pool-decision-footer__confirm"));
  assert.equal(button(renderer, { "aria-label": "Confirm Retaliation selection" }).props.children, "Confirm");
  const eligibleCard = button(renderer, { "aria-label": "Choose one random Hand card, 1 cards" });
  assert.equal(eligibleCard.props["aria-pressed"], false);
  await act(async () => { eligibleCard.props.onClick(); });
  assert.equal(button(renderer, { "aria-label": "Confirm Retaliation selection" }).props.disabled, false);

  await act(async () => { skillButton().props.onClick(); });
  assert.equal(picker().length, 0, "clicking active Retaliation cancels the picker");
  await act(async () => { skillButton().props.onClick(); });
  assert.equal(picker().length, 1);
  assert.equal(button(renderer, { "aria-label": "Choose one random Hand card, 1 cards" }).props["aria-pressed"], false, "re-entry clears selected zones");

  await act(async () => { button(renderer, { "aria-label": "Choose one random Hand card, 1 cards" }).props.onClick(); });
  const revisedRoom = retaliationRoom("retaliation-ui-revision-2");
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: revisedRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: revisedRoom, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(picker().length, 0, "a new action revision clears active Retaliation");
  await act(async () => { skillButton().props.onClick(); });
  assert.equal(button(renderer, { "aria-label": "Choose one random Hand card, 1 cards" }).props["aria-pressed"], false, "a new action revision clears stale selection");
  await act(async () => { button(renderer, { "aria-label": "Choose one random Hand card, 1 cards" }).props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Confirm Retaliation selection" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: "sima_yi_fankui", cardKeys: ["hand"] }]);

  const skipRendererRoom = retaliationRoom("retaliation-ui-skip");
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: skipRendererRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: skipRendererRoom, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { button(renderer, { children: "Skip" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["decline_trigger"]);
  assert.equal(picker().length, 0, "Skip does not open Retaliation selection");
  await act(async () => { renderer.unmount(); });
});

test("Da Qiao Deflection can select projected Equipment and resets stale selection state", async () => {
  const room = deflectionRoom({ equipment: true });
  const actionCalls = [];
  const action = async (...args) => { actionCalls.push(args); return true; };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { button(renderer, { "aria-label": "Deflection" }).props.onClick(); });
  const equipmentButton = nodeWith(renderer, "data-equipment-id", "deflection-equipment").findAllByType("button").find((entry) => entry.props.className.includes("local-zone-card-button"));
  assert.ok(equipmentButton, "the projected Equipment card is mounted as a selectable cost");
  assert.equal(equipmentButton.props.disabled, false);
  assert.equal(renderer.root.findAllByProps({ "data-hand-card-id": "deflection-equipment" }).length, 0);
  await act(async () => { equipmentButton.props.onClick(); });
  await act(async () => { button(renderer, { "aria-label": "Select LEGAL TARGET as Deflection target" }).props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  await act(async () => { button(renderer, { "aria-label": "Deflection" }).props.onClick(); });
  assert.equal(renderer.root.findAllByProps({ children: "Confirm" }).length, 0, "cancelling clears the shared selection mode");
  await act(async () => { button(renderer, { "aria-label": "Deflection" }).props.onClick(); });
  assertOnlyDeflectionProfile(renderer);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true, "re-entry starts with no stale cost or target");
  await act(async () => { button(renderer, { children: "Skip" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["decline_trigger"]);
  assert.equal(recoveryRendered(renderer), false);

  const reloaded = normalizeRoomData({ ...room, actionRevision: "deflection-ui-revision-2" });
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: reloaded, onRecover: () => {} }, React.createElement(renderGameRoom, { room: reloaded, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findAllByProps({ children: "Confirm" }).length, 0, "a new action revision cannot reuse the old selection");
  await act(async () => { button(renderer, { "aria-label": "Deflection" }).props.onClick(); });
  assertOnlyDeflectionProfile(renderer);
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true);
  await act(async () => { renderer.unmount(); });
});

test("group card scope preview is local, rule-derived, and does not become target selection", async () => {
  const actionCalls = [];
  const action = async (...args) => { actionCalls.push(args); return false; };
  let room = groupScopeRoom("Oath");
  let renderer;
  const render = async (nextRoom, busy = false, presentationView) => {
    room = nextRoom;
    await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, presentationView, busy, error: "", onAction: action, onLeave: () => {} }))); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  };
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  await act(async () => { handCardButton(renderer, "Oath-card").props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p1").props["data-local-group-preview"], "true", "Oath includes the wounded local player");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props["data-local-group-preview"], "true", "Oath includes wounded opponents");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props["data-local-group-preview"], undefined, "Oath excludes full-health players");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p4").props["data-local-group-preview"], undefined, "Oath excludes defeated players");
  assert.equal(nodeWith(renderer, "data-group-scope-preview", "Oath").props.children.join(""), "PREVIEW · WOUNDED CHARACTERS");
  assert.equal(opponentHeroButton(renderer, "p2").props.disabled, false, "scope decoration does not create a target control");
  await act(async () => { opponentHeroButton(renderer, "p2").props.onClick(); });
  assert.equal(actionCalls.length, 0, "selecting or inspecting preview scope sends no action");
  await act(async () => { handCardButton(renderer, "Oath-card").props.onClick(); });
  assert.equal(renderer.root.findAllByProps({ "data-group-scope-preview": "Oath" }).length, 0, "deselect clears local scope preview");

  await render(groupScopeRoom("BumperHarvest"));
  await act(async () => { handCardButton(renderer, "BumperHarvest-card").props.onClick(); });
  assert.deepEqual(["p1", "p2", "p3"].map((id) => nodeWith(renderer, "data-player-anchor", id).props["data-local-group-preview"]), ["true", "true", "true"], "Bumper Harvest previews every living player in turn order");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p4").props["data-local-group-preview"], undefined);

  await render(groupScopeRoom("BarbarianInvasion"), false, groupPresentationView());
  await act(async () => { handCardButton(renderer, "BarbarianInvasion-card").props.onClick(); });
  assert.equal(nodeWith(renderer, "data-player-anchor", "p1").props["data-local-group-preview"], undefined, "group attacks exclude their source");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props["data-local-group-preview"], "true");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p3").props["data-local-group-preview"], "true");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("interaction-seat-current-participant"), true, "public interaction semantics remain independently visible");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("local-group-preview"), true, "local preview can overlap without replacing public semantics");
  assert.equal(button(renderer, { children: "Play" }).props.disabled, false);
  await act(async () => { button(renderer, { children: "Play" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["play_card", { cardId: "BarbarianInvasion-card" }], "group play payload contains no invented target IDs");

  await render(groupScopeRoom("RainingArrows", { actionRevision: "raining-stale" }));
  await act(async () => { handCardButton(renderer, "RainingArrows-card").props.onClick(); });
  assert.equal(renderer.root.findAllByProps({ "data-group-scope-preview": "RainingArrows" }).length, 1);
  const stale = normalizeRoomData({ ...room, actionRevision: "raining-response", phase: "response", isMyTurn: false, isMyAction: false, currentAction: { version: 3, kind: "response", actorId: "p2", deadline: 0, reason: "Respond", legalActions: ["respond"] }, myHand: [] });
  await render(stale);
  assert.equal(renderer.root.findAllByProps({ "data-group-scope-preview": "RainingArrows" }).length, 0, "new authoritative action state clears the local preview");

  await render(groupScopeRoom("RainingArrows"), true);
  await act(async () => { handCardButton(renderer, "RainingArrows-card").props.onClick(); });
  assert.equal(renderer.root.findAllByProps({ "data-group-scope-preview": "RainingArrows" }).length, 0, "busy presentation suppresses a stale local preview");
  await act(async () => { renderer.unmount(); });
});

test("group scope preview helper uses only public living-state and turn order", () => {
  const players = [
    { id: "p1", seat: 2, alive: true, hp: 2, maxHp: 4 },
    { id: "p2", seat: 3, alive: true, hp: 4, maxHp: 4 },
    { id: "p3", seat: 0, alive: false, hp: 0, maxHp: 4 },
    { id: "p4", seat: 1, alive: true, hp: 1, maxHp: 4 },
  ];
  assert.deepEqual(buildGroupScopePreview({ cardKind: "BumperHarvest", sourceId: "p1", turnSeat: 2, players, playAuthorized: true }).affectedPlayerIds, ["p1", "p2", "p4"]);
  assert.deepEqual(buildGroupScopePreview({ cardKind: "RainingArrows", sourceId: "p1", turnSeat: 2, players, playAuthorized: true }).affectedPlayerIds, ["p2", "p4"]);
  assert.deepEqual(buildGroupScopePreview({ cardKind: "Oath", sourceId: "p1", turnSeat: 2, players, playAuthorized: true }).affectedPlayerIds, ["p1", "p4"]);
  assert.equal(buildGroupScopePreview({ cardKind: "Oath", sourceId: "p1", turnSeat: 2, players, playAuthorized: false }).active, false);
});

test("mounted Duel response follows CurrentAction while the retired public stage stays absent", async () => {
  const room = duelResponseRoom();
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.deepEqual(seatAnchorIds(renderer), ["p1", "p2"], "Duel focus uses the existing stable seat anchors");
  assert.equal(renderer.root.findAllByProps({ "data-public-card-display": "true" }).length, 0, "the fixture has no public physical root event to display");
  assert.equal(renderer.root.findAllByProps({ className: "interaction-stage" }).length, 0, "the oversized Duel stage is retired");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("interaction-seat-decision-actor"), true);
  assert.equal(buttonsContaining(renderer, "Skip").length, 1, "the acting Duel seat receives one authoritative Skip");
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true, "Confirm waits for the local Attack selection");
  await act(async () => { handCardButton(renderer, "duel-response-attack").props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("selected-target"), false, "local card selection cannot overwrite public seat semantics");
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls.filter(([name]) => name === "respond").at(-1), ["respond", { providerId: "card", cardId: "duel-response-attack" }], "the response console preserves the semantic protocol payload");
  await act(async () => { renderer.unmount(); });
});

test("mounted Duel response keeps private controls and public focus viewer-equal", async () => {
  const room = duelResponseRoom({ meId: "p1", actorId: "p2" });
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findAllByProps({ "data-public-card-display": "true" }).length, 0, "an observer does not receive an unproven Duel CardFace");
  assert.equal(buttonsContaining(renderer, "Confirm").length, 0, "a non-actor cannot see private response controls");
  assert.equal(buttonsContaining(renderer, "Skip").length, 0, "a non-actor cannot submit the authoritative decline");
  assert.equal(renderer.root.findAllByProps({ "data-hand-card-id": "duel-response-attack" }).length, 0, "the response hand remains private to the acting viewer");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("interaction-seat-decision-actor"), true);
  await act(async () => { renderer.unmount(); });
});

test("mounted Duel response keeps legal cards unselectable while an authoritative request is busy", async () => {
  const room = duelResponseRoom();
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: true, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(handCardButton(renderer, "duel-response-attack").props.disabled, true, "the response card cannot race a busy deadline/action update");
  assert.equal(consoleButtonsByClass(renderer, "primary")[0].props.disabled, true);
  await act(async () => { renderer.unmount(); });
});

test("mounted Duel response clears local selection when the server revision hands off", async () => {
  let room = duelResponseRoom();
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { handCardButton(renderer, "duel-response-attack").props.onClick(); });
  assert.equal(handCardButton(renderer, "duel-response-attack").props.className.includes("selected"), true);
  room = duelResponseRoom({ actorId: "p1", actionRevision: "duel-response-2" });
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.deepEqual(seatAnchorIds(renderer), ["p1", "p2"], "responder handoff keeps seat order and count stable");
  assert.equal(renderer.root.findAllByProps({ "data-public-card-display": "true" }).length, 0, "the prior public card presenter remains fail-closed after handoff");
  assert.equal(buttonsContaining(renderer, "Confirm").length, 0, "the previous local Confirm is removed after handoff");
  assert.equal(buttonsContaining(renderer, "Skip").length, 0, "the previous local Skip is removed after handoff");
  await act(async () => { renderer.unmount(); });
});

test("mounted Duel semantics ignore legacy action owner and turn fields", async () => {
  const base = duelResponseRoom();
  const room = { ...base, actionPlayerId: "p1", actionReason: "legacy owner", turnSeat: 1, isMyTurn: true };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findAllByProps({ "data-public-card-display": "true" }).length, 0, "legacy owner fields cannot create a public Duel card without its proven event");
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true, "CurrentAction still owns the local response console");
  assert.equal(buttonsContaining(renderer, "Skip").length, 1);
  await act(async () => { renderer.unmount(); });
});

test("GameRoom does not calculate a Duel next responder on the client", () => {
  const source = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /nextDuel(?:Response|Responder)|pendingDuel\.opponentId\s*[?:].*actorId/, "Duel alternation remains a server Pending/continuation concern");
});

test("mounted Negation window fails closed without public card proof while response selection stays local", async () => {
  const room = negationReactionRoom();
  const actionCalls = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findAllByProps({ "data-public-card-display": "true" }).length, 0, "a missing public physical root event cannot create a card display");
  assert.equal(renderer.root.findAllByProps({ "data-reaction-chain": "proven" }).length, 0, "the retired reaction panel is absent");
  assert.equal(JSON.stringify(renderer.toJSON()).includes("forged-provider"), false, "legacy pending fields cannot create public presentation data");
  await act(async () => { handCardButton(renderer, "negation-private").props.onClick(); });
  assert.equal(actionCalls.some(([actionName]) => actionName === "respond"), false, "selecting Negation is local");
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["respond", { providerId: "negation_card", cardId: "negation-private" }]);
  await act(async () => { renderer.unmount(); });
});

test("mounted Negation keeps unproven public cards hidden, private controls scoped, and stale selection cleared", async () => {
  const actorRoom = negationReactionRoom();
  const observerRoom = negationReactionRoom({ meId: "p1", actorId: "p2" });
  let actor;
  let observer;
  await act(async () => { actor = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: actorRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: actorRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { observer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: observerRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: observerRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(actor.root.findAllByProps({ "data-public-card-display": "true" }).length, 0, "the actor fixture has no public committed root event");
  assert.equal(observer.root.findAllByProps({ "data-public-card-display": "true" }).length, 0, "the observer sees the same fail-closed public projection");
  assert.equal(actor.root.findAllByProps({ "data-reaction-chain": "proven" }).length, 0, "the retired reaction panel is absent");
  assert.equal(observer.root.findAllByProps({ "data-reaction-chain": "proven" }).length, 0, "the retired reaction panel is absent for observers too");
  assert.equal(observer.root.findAllByProps({ "data-hand-card-id": "negation-private" }).length, 0);
  assert.equal(buttonsContaining(observer, "Confirm").length, 0);
  assert.equal(buttonsContaining(observer, "Skip").length, 0);
  await act(async () => { handCardButton(actor, "negation-private").props.onClick(); });
  assert.equal(button(actor, { children: "Confirm" }).props.disabled, false);
  const nextRoom = negationReactionRoom({ actorId: "p1", actionRevision: "negation-response-2" });
  await act(async () => { actor.update(React.createElement(GameRoomErrorBoundary, { room: nextRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: nextRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(actor.root.findAllByProps({ "data-hand-card-id": "negation-private" }).length, 0, "revision/actor change clears the private card selection");
  assert.equal(buttonsContaining(actor, "Confirm").length, 0);
  await act(async () => { actor.unmount(); observer.unmount(); });
});

test("mounted Dying handoff keeps the dying player focused while Peach stays local until submit", async () => {
  const actionCalls = [];
  const actorRoom = dyingRescueRoom();
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: actorRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: actorRoom, busy: false, error: "", onAction: async (...args) => { actionCalls.push(args); return true; }, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  const handoff = renderer.root.findByProps({ "data-dying-handoff": "proven" });
  assert.equal(handoff.props["data-dying-player-id"], "p2");
  assert.equal(handoff.props["data-dying-decision-actor-id"], "p3");
  assert.equal(renderer.root.findAllByProps({ "data-hero-focus": "true" }).length, 0, "the compact handoff avoids restoring the old Hero Focus panel");
  assert.equal(renderer.root.findByProps({ "data-stage": "DYING" }).findAllByType("button").length, 0, "public Dying stage has no rescue controls");
  assert.equal(button(renderer, { children: "Peach" }).props.disabled, true, "Peach requires a local card selection");
  assert.equal(buttonsContaining(renderer, "Skip").length, 1);

  await act(async () => { handCardButton(renderer, "dying-peach").props.onClick(); });
  assert.equal(actionCalls.length, 0, "selecting Peach is local preview only");
  assert.equal(button(renderer, { children: "Peach" }).props.disabled, false);
  await act(async () => { button(renderer, { children: "Peach" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["give_peach", { cardId: "dying-peach" }]);
  await act(async () => { button(renderer, { children: "Skip" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["skip_rescue"]);
  await act(async () => { renderer.unmount(); });
});

test("mounted GameRoom exposes semantic transition hooks without animation or private promotion", async () => {
  const initial = dyingRescueRoom();
  const rest = { ...initial, presentationSnapshot: null };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: rest, onRecover: () => {} }, React.createElement(renderGameRoom, { room: rest, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: initial, onRecover: () => {} }, React.createElement(renderGameRoom, { room: initial, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  assert.equal(renderer.root.findByType("main").props["data-presentation-transition"], "INTERACTION_TRANSITION");
  assert.equal(renderer.root.findByProps({ "data-stage": "DYING" }).props["data-presentation-transition"], "INTERACTION_TRANSITION");

  const privateOnly = { ...initial, presentationSnapshot: { ...initial.presentationSnapshot, localControl: { ...initial.presentationSnapshot.localControl, actorId: "p1", actionRevision: "private-only", entitled: false } } };
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: privateOnly, onRecover: () => {} }, React.createElement(renderGameRoom, { room: privateOnly, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  assert.equal(renderer.root.findByType("main").props["data-presentation-transition"], "NONE");

  const content = { ...dyingRescueRoom({ actionRevision: "dying-rescue-2" }), code: initial.code };
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: content, onRecover: () => {} }, React.createElement(renderGameRoom, { room: content, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  assert.equal(renderer.root.findByType("main").props["data-presentation-transition"], "CONTENT_UPDATE");
  await act(async () => { renderer.unmount(); });
});

test("mounted Dying scene is viewer-equal, preserves child context, and hides rescue privacy from non-actors", async () => {
  const actorRoom = dyingRescueRoom({ continuity: "CHILD_FRAME", parentFrameId: "duel-frame" });
  const observerRoom = dyingRescueRoom({ meId: "p1", actorId: "p3", continuity: "CHILD_FRAME", parentFrameId: "duel-frame" });
  let actor;
  let observer;
  await act(async () => { actor = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: actorRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: actorRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { observer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: observerRoom, onRecover: () => {} }, React.createElement(renderGameRoom, { room: observerRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(actor.root.findByProps({ "data-dying-handoff": "proven" }).props["data-dying-continuity"], "CHILD_FRAME");
  assert.equal(actor.root.findByProps({ "data-dying-handoff": "proven" }).props["data-dying-parent-frame-id"], "duel-frame");
  assert.equal(actor.root.findByProps({ "data-dying-handoff": "proven" }).props["data-dying-player-id"], "p2");
  assert.equal(observer.root.findByProps({ "data-dying-handoff": "proven" }).props["data-dying-decision-actor-id"], "p3");
  assert.equal(observer.root.findByProps({ "data-dying-handoff": "proven" }).props["data-dying-player-id"], "p2");
  assert.equal(observer.root.findAllByProps({ "data-hand-card-id": "dying-peach" }).length, 0);
  assert.equal(buttonsContaining(observer, "Peach").length, 0);
  assert.equal(buttonsContaining(observer, "Skip").length, 0);
  assert.deepEqual(seatAnchorIds(actor), seatAnchorIds(observer));
  await act(async () => { actor.unmount(); observer.unmount(); });
});

test("mounted Dying handoff follows the server actor revision and ignores legacy focus fields", async () => {
  const initial = dyingRescueRoom();
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: initial, onRecover: () => {} }, React.createElement(renderGameRoom, { room: initial, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { handCardButton(renderer, "dying-peach").props.onClick(); });
  const handedOff = dyingRescueRoom({ actorId: "p1", actionRevision: "dying-rescue-2", meId: "p3" });
  const legacyMutated = { ...handedOff, actionPlayerId: "p3", actionReason: "legacy owner", turnSeat: 2, isMyTurn: true, players: handedOff.players.map((player) => player.id === "p2" ? { ...player, hp: 4 } : player), timeline: [{ id: "legacy-dying", type: "message", player: "legacy", target: "legacy", message: "legacy" }] };
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: legacyMutated, onRecover: () => {} }, React.createElement(renderGameRoom, { room: legacyMutated, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findByProps({ "data-dying-handoff": "proven" }).props["data-dying-decision-actor-id"], "p1");
  assert.equal(renderer.root.findByProps({ "data-dying-handoff": "proven" }).props["data-dying-player-id"], "p2");
  assert.equal(renderer.root.findAllByProps({ "data-hand-card-id": "dying-peach" }).length, 0, "actor handoff removes the stale private card");
  assert.equal(buttonsContaining(renderer, "Peach").length, 0);
  assert.equal(buttonsContaining(renderer, "Skip").length, 0);
  assert.deepEqual(seatAnchorIds(renderer), ["p1", "p2", "p3"]);
  await act(async () => { renderer.unmount(); });
});

test("mounted Judgement replacement keeps subject focus public and replacement controls local", async () => {
  let room = judgementReplacementRoom();
  const actionCalls = [];
  let renderer;
  const action = async (...args) => { actionCalls.push(args); return true; };
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findByType("main").props["data-presentation-has-interaction"], "true", "the server-projected Judgement stage remains available without the old central panel");
  assert.equal(renderer.root.findAllByProps({ className: "interaction-stage" }).length, 0, "Judgement does not restore the oversized generic stage");
  assert.equal(nodeWith(renderer, "data-player-anchor", "p2").props.className.includes("interaction-seat-decision-actor"), true);
  assert.equal(button(renderer, { "aria-label": "Necromancy" }).props.disabled, false);
  assert.equal(buttonsContaining(renderer, "Skip").length, 1);
  assert.equal(buttonsContaining(renderer, "Confirm").length, 0, "replacement selection is not submitted on skill activation");
  await act(async () => { button(renderer, { "aria-label": "Necromancy" }).props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, true);
  assert.equal(actionCalls.filter(([actionName]) => actionName === "trigger").length, 0, "activating replacement remains local");
  await act(async () => { handCardButton(renderer, "judgement-replacement").props.onClick(); });
  assert.equal(button(renderer, { children: "Confirm" }).props.disabled, false);
  await act(async () => { button(renderer, { children: "Confirm" }).props.onClick(); });
  assert.deepEqual(actionCalls.at(-1), ["trigger", { providerId: "sima_yi_guicai", cardIds: ["judgement-replacement"] }]);

  room = judgementReplacementRoom({ actorId: "p1", actionRevision: "judgement-effective-2", triggerEvent: "judgement_effective" });
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: action, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findByType("main").props["data-presentation-has-interaction"], "true");
  assert.equal(button(renderer, { "aria-label": "Necromancy" }).props.disabled, true, "the old replacement provider is disabled after the authoritative actor changes");
  assert.equal(buttonsContaining(renderer, "Confirm").length, 0);
  assert.equal(buttonsContaining(renderer, "Skip").length, 0);
  await act(async () => { renderer.unmount(); });
});

test("mounted Judgement keeps public focus viewer-equal without leaking replacement identity", async () => {
  const room = judgementReplacementRoom({ meId: "p1", actorId: "p2" });
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room, onRecover: () => {} }, React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findAllByProps({ "data-hero-focus": "true" }).length, 0, "the viewer's hero is not duplicated centrally when no unique external source is available");
  assert.equal(renderer.root.findAllByProps({ "data-hand-card-id": "judgement-replacement" }).length, 0, "replacement candidates remain private to Sima Yi");
  assert.equal(buttonsContaining(renderer, "Necromancy").length, 0);
  assert.equal(buttonsContaining(renderer, "Confirm").length, 0);
  assert.equal(buttonsContaining(renderer, "Skip").length, 0);
  const rendered = JSON.stringify(renderer.toJSON());
  assert.equal(rendered.includes("judgement-replacement"), false);
  assert.equal(room.timeline.some((event) => event.type === "card" && event.action === "reveal" && event.card.id === "judgement-revealed"), true, "the server-authorized public reveal remains in the viewer projection");
  await act(async () => { renderer.unmount(); });
});

test("mounted Judgement focus and controls ignore legacy owners and require an authorized reveal event", async () => {
  const legacy = { ...judgementReplacementRoom(), actionPlayerId: "p1", actionReason: "legacy owner", turnSeat: 1, isMyTurn: true };
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameRoomErrorBoundary, { room: legacy, onRecover: () => {} }, React.createElement(renderGameRoom, { room: legacy, busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(button(renderer, { "aria-label": "Necromancy" }).props.disabled, false);
  assert.equal(renderer.root.findByType("main").props["data-presentation-has-interaction"], "true");
  await act(async () => { renderer.update(React.createElement(GameRoomErrorBoundary, { room: judgementReplacementRoom({ includeReveal: false }), onRecover: () => {} }, React.createElement(renderGameRoom, { room: judgementReplacementRoom({ includeReveal: false }), busy: false, error: "", onAction: async () => true, onLeave: () => {} }))); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(renderer.root.findAllByProps({ "data-stage": "JUDGEMENT" }).length, 0, "Judgement semantics remain server-projected without restoring the retired central panel");
  const renderedDodgeCards = renderer.root.findAll((node) => typeof node.props.className === "string"
    && node.props.className.split(/\s+/u).includes("played-card")
    && node.props.className.split(/\s+/u).includes("dodge"));
  assert.equal(renderedDodgeCards.length, 0, "no Dodge card face is rendered without the server reveal event");
  await act(async () => { renderer.unmount(); });
});


test("suppressed presentation countdown keeps its clock while response owns the visible timer", async () => {
  let renderer;
  const render = (response) => React.createElement(React.Fragment, null,
    React.createElement(Countdown, { key: "event", durationMs: 1200, label: "Cards close in", compactEvent: true, suppressed: response }),
    response ? React.createElement(Countdown, { key: "response", durationMs: 0, deadline: Date.now() + 30000, responseTimer: true }) : null);
  await act(async () => { renderer = TestRenderer.create(render(true)); });
  assert.equal(renderer.root.findAllByProps({ role: "timer" }).length, 1);
  assert.match(renderer.root.findByProps({ role: "timer" }).props["aria-label"], /^Response Time /);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
  await act(async () => { renderer.update(render(false)); });
  const eventTimer = renderer.root.findByProps({ role: "timer" });
  assert.match(eventTimer.props["aria-label"], /^Cards close in 1 seconds$/);
  await act(async () => { renderer.unmount(); });
});

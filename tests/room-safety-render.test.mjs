import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildActiveSkillSubmission, buildDecisionPresentation, calculateHandCardStep, GameRoom, HERO_ART_BY_ID, HERO_SKILL_EFFECT_IDS, HERO_SKILL_RESPONSE_IDS, hpDisplay, HeroDetailsPreview, HeroInfoDialog, HeroPortrait, HeroSelection, InteractionStage, MandatoryChoiceDialog, normalizeActiveCardSkillSelection, WaitingRoom } from "../app/page.tsx";
import { RoomSessionStore } from "../app/room-session/room-session-store.ts";
import { CardPoolDecisionFooter, CardPoolPanel } from "../app/card-pool-panel.tsx";
import { buildConsoleDecisionDisplay } from "../game/console-decision.ts";
import { IMPLEMENTED_STANDARD_HERO_IDS, STANDARD_HEROES } from "../game/heroes.ts";
import { buildPresentationClientView } from "../game/presentation-client.ts";
import { normalizeRoomData } from "../game/room-safety.js";
import { BUILD_SHA } from "../app/build-info.ts";

const card = (id, kind = "Attack") => ({ id, kind, suit: "♠", rank: "A" });
const gameRoomSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
const gameRoomChoiceViewsSource = readFileSync(new URL("../app/components/game/choices/game-room-choice-views.tsx", import.meta.url), "utf8");
const gameSystemControlsSource = readFileSync(new URL("../app/components/game/game-system-controls.tsx", import.meta.url), "utf8");
const heroSelectionSource = readFileSync(new URL("../app/components/room-entry/hero-selection.tsx", import.meta.url), "utf8");
const heroDetailsSource = readFileSync(new URL("../app/components/room-entry/hero-details.tsx", import.meta.url), "utf8");
const consoleViewSource = readFileSync(new URL("../app/components/game/console-view.tsx", import.meta.url), "utf8");
const consoleControllerSource = readFileSync(new URL("../app/interaction/console-controller.ts", import.meta.url), "utf8");
const activeSkillDraftSource = readFileSync(new URL("../app/interaction/active-skill-draft.ts", import.meta.url), "utf8");
const privateDeckReorderSource = readFileSync(new URL("../app/components/game/choices/private-deck-reorder-dialog.tsx", import.meta.url), "utf8");
const privateCardDistributionSource = readFileSync(new URL("../app/components/game/choices/private-card-distribution-dialog.tsx", import.meta.url), "utf8");
const publicCardDisplaySource = readFileSync(new URL("../app/public-card-display.tsx", import.meta.url), "utf8");
const judgementZoneViewSource = readFileSync(new URL("../app/components/game/zones/judgement-transition-view.tsx", import.meta.url), "utf8");
const discardZoneViewSource = readFileSync(new URL("../app/components/game/zones/discard-transition-view.tsx", import.meta.url), "utf8");
const handRevealZoneViewSource = readFileSync(new URL("../app/components/game/zones/hand-reveal-transition-view.tsx", import.meta.url), "utf8");
const opponentPlayerCardSource = readFileSync(new URL("../app/components/game/opponent-player-card.tsx", import.meta.url), "utf8");
const localHandViewSource = readFileSync(new URL("../app/components/game/local-hand-view.tsx", import.meta.url), "utf8");
const playerBoardViewSource = readFileSync(new URL("../app/components/game/player-board-view.tsx", import.meta.url), "utf8");
const handMeasurementSource = readFileSync(new URL("../app/presentation/layout/use-hand-rail-measurement.ts", import.meta.url), "utf8");
const boardMeasurementSource = readFileSync(new URL("../app/presentation/layout/use-player-board-measurement.ts", import.meta.url), "utf8");
const localPlayerDockSource = readFileSync(new URL("../app/components/game/local-player-dock.tsx", import.meta.url), "utf8");
const heroPortraitSource = readFileSync(new URL("../app/components/game/hero-portrait.tsx", import.meta.url), "utf8");
const globalStyleSource = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const sequenceStyleSource = readFileSync(new URL("../app/sequence-overrides.css", import.meta.url), "utf8");

function renderGameRoom(props) {
  const roomSessionStore = new RoomSessionStore();
  roomSessionStore.setSession({ roomCode: props.room.code, viewerId: props.room.meId, epoch: 1, active: true });
  roomSessionStore.publish(props.room);
  return React.createElement(GameRoom, { ...props, roomSessionStore, sessionEpoch: 1 });
}

function localDecisionStatusMarkup(html) {
  const start = html.indexOf('<div class="decision-status');
  const end = html.indexOf('<div class="stage-system-menu"', start);
  assert.ok(start >= 0 && end > start, "rendered Local Dock includes its decision guidance before the System Menu");
  return html.slice(start, end);
}

function assertNoTransientBusyGuidance(html) {
  assert.doesNotMatch(localDecisionStatusMarkup(html), /Resolving…|Skipping…/);
}

test("game messages start minimized while retaining the fold control", () => {
  assert.match(gameRoomSource, /const \[messagesCollapsed, setMessagesCollapsed\] = useState\(true\)/);
  assert.match(gameSystemControlsSource, /aria-label=\{messagesCollapsed \? "Expand game messages" : "Collapse game messages"\}/);
});

test("shared card-pool footer uses same-sized semantic Skip and Confirm actions", () => {
  const markup = renderToStaticMarkup(React.createElement(CardPoolDecisionFooter, {
    selectionCount: "1 / 1 selected",
    confirmAction: { accessibleLabel: "Confirm Retaliation selection", disabled: false, onClick: () => {} },
    skipAction: { accessibleLabel: "Skip Retaliation", disabled: false, onClick: () => {} },
    cancelAction: { accessibleLabel: "Cancel Retaliation selection", disabled: false, onClick: () => {} },
    className: "target-card-picker-actions",
  }));
  assert.match(markup, /data-pool-action-footer="true"/);
  assert.match(markup, /data-action-count="2"/);
  assert.match(markup, /wtk-card-pool-action--skip/);
  assert.match(markup, /wtk-card-pool-action--confirm/);
  assert.match(markup, /data-pool-action="skip"[^>]*aria-label="Skip Retaliation"[^>]*>Skip<\/button>/);
  assert.match(markup, /data-pool-action="confirm"[^>]*aria-label="Confirm Retaliation selection"[^>]*>Confirm<\/button>/);
  assert.match(markup, /aria-label="Cancel Retaliation selection"[^>]*>Cancel<\/button>/);
  assert.match(sequenceStyleSource, /--wtk-card-pool-action-width:\s*96px/);
  assert.match(sequenceStyleSource, /--wtk-card-pool-action-height:\s*44px/);
  assert.match(sequenceStyleSource, /--wtk-card-pool-action-font-size:\s*10px/);
  assert.match(sequenceStyleSource, /\.card-pool-decision-footer__pair\[data-action-count="2"\]\s*\{\s*grid-template-columns:\s*repeat\(2,\s*var\(--wtk-card-pool-action-width\)\)/);
  assert.match(sequenceStyleSource, /\.card-pool-decision-footer__button\s*\{[^}]*width:\s*var\(--wtk-card-pool-action-width\);[^}]*height:\s*var\(--wtk-card-pool-action-height\);/s);
  assert.match(sequenceStyleSource, /@media \(max-width: 380px\) \{\s*\.game-shell \.card-pool-decision-footer \{\s*--wtk-card-pool-action-width:\s*88px/s);
  assert.match(sequenceStyleSource, /\.game-shell \.wtk-card-pool-action--confirm\s*\{\s*background:\s*#be9b53/);
  assert.match(sequenceStyleSource, /\.game-shell \.wtk-card-pool-action--skip\s*\{\s*background:\s*#8b302a/);
});

test("shared pool actions do not relabel specialized non-pool controls", () => {
  assert.match(consoleControllerSource, /const responseDeclineLabel = facts\.borrowedSwordForcedChoiceActive \? "Give up Weapon"[\s\S]*?facts\.sharedNegationWindow \? "Pass" : "Skip";/);
  assert.match(gameRoomChoiceViewsSource, /end-turn-confirmation__confirm/);
  assert.match(gameRoomChoiceViewsSource, />Confirm End<\/button>/);
  const stargazingSource = privateDeckReorderSource;
  assert.equal((stargazingSource.match(/<CardPoolDecisionFooter/g) ?? []).length, 1);
  assert.match(stargazingSource, /confirmAction=\{\{\s*accessibleLabel: "CONFIRM",\s*disabled: disabled \|\| !complete,\s*onClick: \(\) => onSubmit\(arrangement.top, arrangement.bottom\)/);
  assert.doesNotMatch(stargazingSource, /skipAction=|cancelAction=/);
  assert.match(stargazingSource, /top: cards\.map\(\(card\) => card\.id\), bottom: \[\]/);
  assert.doesNotMatch(stargazingSource, /unassigned|REVEALED CARDS|COMPLETE STARGAZING|deck-reorder-menu-toggle|deck-reorder-progress/);
  assert.match(gameRoomSource, /turnConversionPrecommitControls\?\.primaryLabel/);
  assert.match(gameRoomSource, /turnConversionPrecommitControls\?\.primaryEnabled/);
  assert.match(consoleViewSource, /data-serpent-spear-control="true"[^\n]*aria-label=\{serpentSpear\.label\}[^\n]*aria-pressed=\{serpentSpear\.active\}/);
  assert.doesNotMatch(gameRoomSource, /serpentMode \? "Form Attack"|serpentMode \? "Normal"/);
  const endTurnStart = gameRoomChoiceViewsSource.indexOf('data-end-turn-confirmation="true"');
  const endTurnEnd = gameRoomChoiceViewsSource.indexOf("</BattlefieldChoiceStage>", endTurnStart);
  assert.ok(endTurnStart >= 0 && endTurnEnd > endTurnStart, "End Turn keeps its own confirmation stage");
  assert.doesNotMatch(gameRoomChoiceViewsSource.slice(endTurnStart, endTurnEnd), /CardPoolDecisionFooter/);
});

test("authorized End confirmation uses the fixed battlefield foreground without placement readiness", () => {
  const start = gameRoomSource.indexOf("const endTurnConfirmationAuthorized");
  const end = gameRoomSource.indexOf("const consoleSelection", start);
  assert.ok(start >= 0 && end > start, "the End confirmation authority block is present");
  const endConfirmationSource = gameRoomSource.slice(start, end);
  assert.doesNotMatch(endConfirmationSource, /endTurnConfirmationPlacement|placement-not-ready/);
  assert.match(gameRoomChoiceViewsSource, /data-end-turn-confirmation-placement="fixed-foreground"/);
  assert.match(sequenceStyleSource, /\.game-shell \.play-table > \.battlefield-choice-stage \{[^}]*top:\s*50%;/s);
  assert.match(sequenceStyleSource, /\.game-shell \.play-table > \.end-turn-confirmation-stage \{\s*visibility:\s*visible;\s*z-index:\s*40;/);
  assert.doesNotMatch(sequenceStyleSource, /end-turn-confirmation-stage\[data-end-turn-confirmation-ready="false"\]\s*\{\s*visibility:\s*hidden/);
});

test("Harvest actor pools use the shared footer while public pools stay action-free", () => {
  const publicChoice = {
    type: "public-card",
    publicCardFace: card("harvest-face"),
    cardName: "Attack",
    state: "available",
    accessibleLabel: "Attack, available",
    statusLabel: "Available",
  };
  const common = {
    title: "Bumper Harvest",
    instruction: "Choose one revealed card",
    accessibilityLabel: "Bumper Harvest cards",
    rowAccessibilityLabel: "Public Harvest cards",
    choices: [publicChoice],
    onInfo: () => {},
  };
  const actor = renderToStaticMarkup(React.createElement(CardPoolPanel, {
    ...common, mode: "actor-select", selectionCount: "Choose 1 card", confirmDisabled: false, onToggle: () => {}, onConfirm: () => {},
  }));
  assert.match(actor, /data-pool-action-footer="true"/);
  assert.match(actor, /aria-label="Confirm Bumper Harvest choice"[^>]*>Confirm<\/button>/);
  assert.doesNotMatch(actor, />Skip<\/button>/);

  const readOnly = renderToStaticMarkup(React.createElement(CardPoolPanel, { ...common, mode: "public-readonly" }));
  assert.match(readOnly, /data-choice-mode="public-readonly"/);
  assert.doesNotMatch(readOnly, /data-pool-action-footer|data-pool-action=/, "read-only public cards expose no choice actions");

  const fanjian = renderToStaticMarkup(React.createElement(CardPoolPanel, {
    title: "SOWING DISTRUST", instruction: "Choose a suit and one hidden card.", accessibilityLabel: "Sowing Distrust choice",
    mode: "actor-target-select", publicTarget: { handCount: 5, equipmentCards: [], judgementCards: [] },
    zones: [{ id: "hand", title: "HAND 5", accessibleName: "Hand", choices: Array.from({ length: 5 }, (_, position) => ({
      type: "concealed-position", opaqueKey: `hand:${position}`, accessibleLabel: `Hidden Hand position ${position + 1}`,
      position, state: "available",
    })) }],
    selectionControls: React.createElement("div", { className: "fanjian-combined-controls" }, "Suit choice"),
    scrollHint: "Swipe to see all", handCountHeading: "Hand (5)", selectionCount: "0 / 1 selected",
    confirmAccessibleLabel: "Confirm Sowing Distrust selection", disabled: false, confirmDisabled: true,
    onToggle: () => {}, onConfirm: () => {}, onInfo: () => {},
  }));
  assert.equal((fanjian.match(/class="card-pool-panel__target-public-position/g) ?? []).length, 5, "all five concealed positions remain present");
  assert.match(fanjian, /data-hand-scrollable="true"/);
  assert.match(fanjian, /data-pool-action-footer="true"/);
  assert.match(fanjian, /aria-label="Confirm Sowing Distrust selection"[^>]*disabled=""[^>]*>Confirm<\/button>/);
  assert.doesNotMatch(fanjian, /data-pool-action="skip"/, "the shared footer does not invent an optional Skip");
});

test("target card pools preserve five hidden hand positions and paired legal actions", () => {
  const pool = renderToStaticMarkup(React.createElement(CardPoolPanel, {
    title: "RETALIATION", instruction: "Choose 1 card to obtain", accessibilityLabel: "Retaliation target card selection",
    mode: "actor-target-select", publicTarget: { handCount: 5, equipmentCards: [], judgementCards: [] },
    zones: [{ id: "hand", title: "HAND 5", accessibleName: "Hand", choices: Array.from({ length: 5 }, (_, position) => ({
      type: "concealed-position", opaqueKey: `hand:${position}`, accessibleLabel: `Hidden Hand position ${position + 1}`,
      position, state: "available",
    })) }],
    selectionCount: "0 / 1 selected", confirmAccessibleLabel: "Confirm Retaliation selection", disabled: false, confirmDisabled: false,
    skipAction: { accessibleLabel: "Skip Retaliation", disabled: false, onClick: () => {} },
    onToggle: () => {}, onConfirm: () => {}, onInfo: () => {},
  }));
  assert.equal((pool.match(/class="card-pool-panel__target-public-position/g) ?? []).length, 5);
  assert.match(pool, /data-hand-scrollable="true"/);
  assert.match(pool, /data-action-count="2"/);
  assert.match(pool, /data-pool-action="skip"[^>]*aria-label="Skip Retaliation"[^>]*>Skip<\/button>/);
  assert.match(pool, /data-pool-action="confirm"[^>]*aria-label="Confirm Retaliation selection"[^>]*>Confirm<\/button>/);
});

test("shared target tabs and public faces follow authorized zones while retaining mixed selections", () => {
  const eligibleEquipment = card("eligible-weapon", "FrostSword");
  const pool = renderToStaticMarkup(React.createElement(CardPoolPanel, {
    title: "FROST SWORD", instruction: "Choose 2 cards to discard", accessibilityLabel: "Frost Sword target card selection",
    mode: "actor-target-select",
    publicTarget: { handCount: 2, equipmentCards: [eligibleEquipment, card("unavailable-armor", "NioShield")], judgementCards: [card("lightning", "Lightning")] },
    zones: [
      { id: "hand", title: "HAND 2", accessibleName: "Hand", choices: [
        { type: "concealed-position", opaqueKey: "hand:0", accessibleLabel: "Hidden Hand position 1", position: 0, state: "selected" },
        { type: "concealed-position", opaqueKey: "hand:1", accessibleLabel: "Hidden Hand position 2", position: 1, state: "available" },
      ] },
      { id: "equipment", title: "EQUIPMENT", accessibleName: "Equipment", choices: [
        { type: "public-card", eligibleKey: "eligible-weapon", publicCardFace: eligibleEquipment, cardName: "Frost Sword", accessibleLabel: "Equipment: Frost Sword", state: "selected" },
      ] },
    ],
    selectionCount: "2 / 2 selected", confirmAccessibleLabel: "Confirm Frost Sword selection", disabled: false, confirmDisabled: false,
    skipAction: { accessibleLabel: "Skip Frost Sword", disabled: false, onClick: () => {} },
    onToggle: () => {}, onConfirm: () => {}, onInfo: () => {},
  }));
  assert.deepEqual([...pool.matchAll(/role="tab"[^>]*aria-label="([^"]+)"/g)].map((match) => match[1]), ["Hand (2)", "Equipment (1)"]);
  assert.match(pool, /Selection retained · EQUIPMENT/);
  assert.match(pool, /2 \/ 2 selected/);

  const equipmentPool = renderToStaticMarkup(React.createElement(CardPoolPanel, {
    title: "FROST SWORD", instruction: "Choose 2 cards to discard", accessibilityLabel: "Frost Sword target card selection",
    mode: "actor-target-select",
    publicTarget: { handCount: 0, equipmentCards: [eligibleEquipment, card("unavailable-armor", "NioShield")], judgementCards: [card("lightning", "Lightning")] },
    zones: [{ id: "equipment", title: "EQUIPMENT", accessibleName: "Equipment", choices: [
      { type: "public-card", eligibleKey: "eligible-weapon", publicCardFace: eligibleEquipment, cardName: "Frost Sword", accessibleLabel: "Equipment: Frost Sword", state: "available" },
    ] }],
    selectionCount: "0 / 2 selected", confirmAccessibleLabel: "Confirm Frost Sword selection", disabled: false, confirmDisabled: true,
    onToggle: () => {}, onConfirm: () => {}, onInfo: () => {},
  }));
  assert.deepEqual([...equipmentPool.matchAll(/role="tab"[^>]*aria-label="([^"]+)"/g)].map((match) => match[1]), [], "a single populated zone does not add redundant tabs");
  assert.match(equipmentPool, /data-public-card-id="eligible-weapon"/);
  assert.doesNotMatch(equipmentPool, /data-public-card-id="(?:unavailable-armor|lightning)"/);
});

test("pre-game Hero information remains separate from the compact active-game preview", () => {
  const hero = STANDARD_HEROES.find((candidate) => candidate.id === "huang-yueying");
  assert.ok(hero);
  const preview = renderToStaticMarkup(React.createElement(HeroDetailsPreview, { hero, onClose: () => {} }));

  assert.match(preview, /role="dialog" aria-modal="false" aria-labelledby="hero-details-title"/);
  assert.match(preview, /id="hero-details-title">Huang Yueying<\/h2>/);
  assert.match(preview, /aria-label="Huang Yueying portrait"/);
  assert.match(preview, /aria-label="Close Huang Yueying details"/);
  assert.equal((preview.match(/class="hero-details-skill"/g) ?? []).length, hero.skills.length);
  for (const skill of hero.skills) {
    assert.ok(preview.includes(skill.name), `the real ${skill.name} label remains present`);
    assert.ok(preview.includes(skill.description.slice(0, 36)), `the real ${skill.name} rules remain present`);
  }
  assert.doesNotMatch(preview, /HERO DETAILS|HP\s*4\/4|<span>Shu<\/span>/);

  const pregame = renderToStaticMarkup(React.createElement(HeroInfoDialog, { hero: { ...hero, hp: 4 }, onClose: () => {} }));
  assert.match(pregame, /class="card-info-dialog hero-info-dialog" role="dialog" aria-modal="true"/);
  assert.match(pregame, /HERO INFORMATION/);
  assert.match(pregame, /Cultivation/);
  assert.match(pregame, /Wizardry/);
});

const presentationPlayers = [
  { id: "p1", name: "Lü Bu", seat: 0 },
  { id: "p2", name: "Zhao Yun", seat: 1 },
];
const presentationRoom = (overrides = {}) => ({
  players: presentationPlayers, meId: "p1", turnSeat: 0, phase: "play", status: "playing",
  actionPlayerId: "p1", actionReason: "Play cards", isMyAction: true,
  pendingTargetCard: null,
  currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards", legalActions: ["play_card"] },
  ...overrides,
});

const responsiveTopologyRoom = ({ playerCount = 4, handSize = 4 } = {}) => normalizeRoomData({
  code: `UI11-${playerCount}-${handSize}`,
  status: "playing",
  maxPlayers: playerCount,
  isHost: true,
  isTestController: true,
  meId: "p1",
  myRole: "Lord",
  myHeroOptions: [],
  players: ["cao-cao", "liu-bei", "zhang-fei", "sun-quan", "zhao-yun", "gan-ning", "huang-yueying", "xiahou-dun", "guo-jia", "zhuge-liang"].slice(0, playerCount).map((hero, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1} with a long name`,
    seat: index,
    hero,
    hp: 4,
    maxHp: 4,
    alive: true,
    connected: true,
    handCount: index === 0 ? handSize : 2,
    equipmentCards: [],
    judgementCards: [],
    attackRange: 1,
    distance: index === 0 ? null : 1,
    isHost: index === 0,
    role: index === 0 ? "Lord" : "Rebel",
  })),
  myHand: Array.from({ length: handSize }, (_, index) => card(`ui11-hand-${index + 1}`, "Attack")),
  turnSeat: 0,
  phase: "play",
  deckCount: 40,
  discardTop: null,
  log: [],
  timeline: [],
  isMyTurn: true,
  actionPlayerId: "p1",
  actionReason: "Play cards",
  isMyAction: true,
  currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards", legalActions: ["play_card"] },
});

test("shared decision presentation keeps turn ownership, action ownership, privacy, and revisions distinct", () => {
  const normal = buildDecisionPresentation(presentationRoom());
  assert.equal(normal.primaryStatus, "Lü Bu's turn");
  assert.equal(normal.supportingInstruction, "Play Phase");
  assert.equal(normal.isDecision, false);

  const otherTurn = buildDecisionPresentation(presentationRoom({ meId: "p2", isMyAction: false, actionPlayerId: "p1" }));
  assert.equal(otherTurn.primaryStatus, "Lü Bu's turn");
  assert.equal(otherTurn.isWaiting, false);

  const response = (actorId, isMyAction, revision = "r1") => buildDecisionPresentation(presentationRoom({ actionPlayerId: actorId, actionReason: "Respond to Attack: play Dodge or use an eligible Dodge alternative, or skip and take 1 damage", isMyAction, actionRevision: revision, currentAction: { version: 3, kind: "response", actorId, deadline: 0, reason: "Respond to Attack", legalActions: ["respond", "decline_response"], requirement: "dodge" } }));
  const ownResponse = response("p1", true);
  assert.deepEqual({ primary: ownResponse.primaryStatus, action: ownResponse.actionOwner, active: ownResponse.isViewerRequiredActor }, { primary: "Dodge the Attack", action: "Lü Bu", active: true });
  const waitingResponse = response("p2", false);
  assert.match(waitingResponse.primaryStatus, /^WAITING FOR ZHAO YUN$/);
  assert.equal(waitingResponse.isViewerRequiredActor, false);
  assert.notEqual(response("p1", true, "r2").supportingInstruction, undefined, "a new action revision still has one presentation model");

  const trigger = buildDecisionPresentation(presentationRoom({ phase: "response", actionReason: "Zhao Yun may use Cultivation, or skip", actionPlayerId: "p2", isMyAction: false, currentAction: { version: 3, kind: "trigger", actorId: "p2", deadline: 0, reason: "Zhao Yun may use Cultivation, or skip", legalActions: ["trigger", "decline_trigger"], triggerOptions: [{ effectId: "cultivation", label: "Cultivation" }] } }));
  assert.equal(trigger.primaryStatus, "WAITING FOR ZHAO YUN");
  assert.equal(trigger.actionOwner, "Zhao Yun");
  const rescue = buildDecisionPresentation(presentationRoom({ phase: "dying", actionReason: "Decide whether to give Peach to Lü Bu", currentAction: { version: 3, kind: "dying", actorId: "p1", deadline: 0, reason: "Decide whether to give Peach to Lü Bu", legalActions: ["give_peach", "skip_rescue"], requirement: "peach" } }));
  assert.equal(rescue.primaryStatus, "Play Peach");
  const negate = buildDecisionPresentation(presentationRoom({ phase: "response", actionReason: "Play Negation to cancel Harvest's effect, or pass", currentAction: { version: 3, kind: "response", actorId: "p1", deadline: 0, reason: "Play Negation to cancel Harvest's effect, or pass", legalActions: ["respond", "decline_response"], requirement: "negate" } }));
  assert.equal(negate.primaryStatus, "Play Negation");
  const target = buildDecisionPresentation(presentationRoom({ phase: "response", currentAction: { version: 3, kind: "target_card", actorId: "p1", deadline: 0, reason: "Choose 1 current card", legalActions: ["choose_target_card"] } }));
  assert.equal(target.primaryStatus, "Choose a target card");
  const resolving = buildDecisionPresentation(presentationRoom({ phase: "resolving", currentAction: { version: 3, kind: "none", actorId: null, deadline: 0, reason: "Applying the result", legalActions: [] } }));
  assert.equal(resolving.primaryStatus, "No action needed.");
  assert.equal(resolving.isResolving, true);

  const uxRoom = normalizeRoomData({
    code: "UX1", status: "playing", maxPlayers: 2, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: presentationPlayers.map((player, index) => ({ ...player, hero: index ? "zhao-yun" : "lü-bu", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: index ? 1 : null, isHost: index === 0, role: index ? "Rebel" : "Lord" })),
    myHand: [], turnSeat: 0, phase: "play", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play cards", isMyAction: true,
    currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards", legalActions: ["play_card"] },
    presentationSnapshot: {
      identity: { interactionId: "interaction-ui", checkpointId: "checkpoint-ui", presentationRevision: 1 },
      stable: { kind: "CHOICE", interactionId: "interaction-ui", checkpointId: "checkpoint-ui", presentationRevision: 1, decisionActorId: "p1" },
      interaction: { semantics: "PROVEN", interactionId: "interaction-ui", rootFrameId: "root-ui", activeFrameId: "frame-ui", parentFrameId: null, checkpointId: "checkpoint-ui", presentationRevision: 1, stage: "ATTACK_RESPONSE", sourceId: "p2", effect: "Attack", targetIds: ["p1"], currentParticipantId: "p1", decisionActorId: "p1", activeResolverId: "p1", activeSourceId: "p2", activeTargetIds: ["p1"], participantIds: ["p1", "p2"], participantRoles: { sourceId: "p2", originalTargetIds: ["p1"], activeTargetIds: ["p1"], currentParticipantId: "p1", decisionActorId: "p1", activeResolverId: "p1", parentParticipantId: null, participantIds: ["p1", "p2"] }, continuity: { relation: "ROOT_FRAME", parentFrameId: null } },
      decision: { actorId: "p1", stage: "ATTACK_RESPONSE" },
      localControl: { source: "CurrentAction", actionRevision: "ui-action", kind: "turn", actorId: "p1", entitled: true },
      settlement: null,
      transitionEvents: [],
    },
  });
  const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room: uxRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.ok(html.includes(`data-build-sha="${BUILD_SHA}"`), "the game screen exposes the exact build SHA used for its client bundle");
  assert.match(html, /GitHub Actions SHA/);
  assert.match(html, /Download UX trace/);
  assert.doesNotMatch(html, /Start Attack\/Dodge trace|Stop Attack\/Dodge trace|Copy UX trace/);
  assert.equal((html.match(/class="decision-status/g) ?? []).length, 1, "one primary status area is rendered");
  assert.equal((html.match(/class="interaction-stage"/g) ?? []).length, 0, "ordinary combat does not render the retired Interaction Stage");

  const botHtml = renderToStaticMarkup(React.createElement(renderGameRoom, {
    room: { ...uxRoom, players: uxRoom.players.map((player) => player.id === "p2" ? { ...player, isBot: true, botStatus: "unsupported" } : player) },
    busy: false, error: "", onAction: async () => true, onLeave: () => {},
  }));
  assert.match(botHtml, /data-testid="bot-status-p2"/);
  assert.match(botHtml, /data-bot-status="unsupported"/);
  assert.match(botHtml, /aria-label="Bot unsupported"/);
  assert.match(botHtml, /BOT · UNSUPPORTED/);
  assert.equal((html.match(/data-public-card-display="true"/g) ?? []).length, 0, "an interaction without a committed physical root event does not invent a public CardFace");
  assert.equal((html.match(/data-player-anchor="/g) ?? []).length, 2, "retiring the Stage preserves both physical player anchors");
  assert.equal((html.match(/class="local-player-dock/g) ?? []).length, 1, "retiring the Stage keeps one local dock");
  assert.equal((html.match(/data-console-surface="local-operation"/g) ?? []).length, 1, "retiring the Stage keeps one footer console");
  assert.doesNotMatch(html, /aria-label="Interaction Stage"/, "legacy combat panel semantics are absent");
  assert.doesNotMatch(html, /data-reaction-node=|data-group-composition=|data-hero-focus-player-id=/, "legacy reaction and participant compositions are absent");
  assert.match(html, /data-presentation-kind="CHOICE"/);
  assert.match(html, /data-presentation-has-interaction="true"/);
  assert.match(html, /data-presentation-local-control="true"/);
  assert.match(html, /<section class="local-player-dock[^"]*interaction-seat-original-target[^"]*interaction-seat-active-target[^"]*interaction-seat-current-participant[^"]*interaction-seat-decision-actor[^"]*interaction-seat-active-resolver[^"]*interaction-seat-viewer-decision[^"]*"[^>]*data-player-anchor="p1"/, "local target-owned decision roles project onto the existing local dock");
  assert.match(html, /data-interaction-original-target="true"[^>]*data-interaction-active-target="true"[^>]*data-interaction-current-participant="true"[^>]*data-interaction-decision-actor="true"[^>]*data-interaction-active-resolver="true"[^>]*data-interaction-viewer-decision="true"/, "local dock exposes the same semantic role data");
  assert.doesNotMatch(html, /<section class="local-player-dock[^"]*selected-target/, "public active-target semantics do not mutate local gameplay selection");
  assert.match(html, /class="local-hand"[^>]*data-card-origin-anchor="p1"/);
  assert.match(html, /class="local-status-panel"[\s\S]*class="hero-skill-button/);
  assert.match(html, /class="local-equipment-panel"[\s\S]*class="local-equipment-slot/);
  const semanticSeatSnapshot = {
    ...uxRoom.presentationSnapshot,
    stable: { ...uxRoom.presentationSnapshot.stable, decisionActorId: "p2" },
    interaction: { ...uxRoom.presentationSnapshot.interaction, sourceId: "p2", targetIds: ["p2"], currentParticipantId: "p2", decisionActorId: "p2", activeResolverId: "p2", activeTargetIds: ["p2"], participantRoles: { ...uxRoom.presentationSnapshot.interaction.participantRoles, sourceId: "p2", originalTargetIds: ["p2"], activeTargetIds: ["p2"], currentParticipantId: "p2", decisionActorId: "p2", activeResolverId: "p2" } },
    decision: { actorId: "p2", stage: "ATTACK_RESPONSE" },
    localControl: { ...uxRoom.presentationSnapshot.localControl, actorId: "p2", entitled: false },
  };
  const semanticSeatHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: { ...uxRoom, presentationSnapshot: semanticSeatSnapshot }, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(semanticSeatHtml, /class="[^"]*player-square[^"]*interaction-seat-source[^"]*"[^>]*data-player-anchor="p2"/);
  assert.match(semanticSeatHtml, /class="[^"]*player-square[^"]*interaction-seat-original-target[^"]*"[^>]*data-player-anchor="p2"/);
  assert.match(semanticSeatHtml, /class="[^"]*player-square[^"]*interaction-seat-active-target[^"]*"[^>]*data-player-anchor="p2"/);
  assert.match(semanticSeatHtml, /class="[^"]*player-square[^"]*interaction-seat-current-participant[^"]*"[^>]*data-player-anchor="p2"/);
  assert.match(semanticSeatHtml, /class="[^"]*player-square[^"]*interaction-seat-decision-actor[^"]*"[^>]*data-player-anchor="p2"/);
  assert.match(semanticSeatHtml, /class="[^"]*player-square[^"]*interaction-seat-active-resolver[^"]*"[^>]*data-player-anchor="p2"/);
  assert.doesNotMatch(semanticSeatHtml, /class="[^"]*player-square[^"]*selected-target[^"]*"[^>]*data-player-anchor="p2"/, "semantic active-target highlighting does not select a gameplay target");
  assert.match(opponentPlayerCardSource, /isSelectedTarget \? "selected-target" : ""/);
  assert.match(opponentPlayerCardSource, /interactionRoles\.isActiveTarget \? "interaction-seat-active-target" : ""/);
  const localSourceOwnedSnapshot = {
    ...uxRoom.presentationSnapshot,
    stable: { ...uxRoom.presentationSnapshot.stable, decisionActorId: "p1" },
    interaction: { ...uxRoom.presentationSnapshot.interaction, sourceId: "p1", targetIds: ["p2"], currentParticipantId: "p2", decisionActorId: "p1", activeResolverId: "p2", activeTargetIds: ["p2"], participantRoles: { ...uxRoom.presentationSnapshot.interaction.participantRoles, sourceId: "p1", originalTargetIds: ["p2"], activeTargetIds: ["p2"], currentParticipantId: "p2", decisionActorId: "p1", activeResolverId: "p2" } },
    decision: { actorId: "p1", stage: "ATTACK_RESPONSE" },
    localControl: { ...uxRoom.presentationSnapshot.localControl, actorId: "p1", entitled: true },
  };
  const localSourceOwnedHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: { ...uxRoom, presentationSnapshot: localSourceOwnedSnapshot }, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(localSourceOwnedHtml, /<section class="local-player-dock[^"]*interaction-seat-source[^"]*interaction-seat-decision-actor[^"]*interaction-seat-viewer-decision[^"]*"[^>]*data-player-anchor="p1"/, "local source-owned decision preserves source, decision, and viewer roles");
  assert.match(localSourceOwnedHtml, /class="[^"]*player-square[^"]*interaction-seat-original-target[^"]*interaction-seat-active-target[^"]*interaction-seat-current-participant[^"]*interaction-seat-active-resolver[^"]*"[^>]*data-player-anchor="p2"/, "remote target keeps active target, participant, and resolver roles");
  const localSpecialSnapshot = {
    ...uxRoom.presentationSnapshot,
    stable: { ...uxRoom.presentationSnapshot.stable, kind: "SPECIAL", decisionActorId: null },
    interaction: { ...uxRoom.presentationSnapshot.interaction, currentParticipantId: "p1", decisionActorId: null, activeResolverId: "p2", activeTargetIds: ["p1"], participantRoles: { ...uxRoom.presentationSnapshot.interaction.participantRoles, currentParticipantId: "p1", decisionActorId: null, activeResolverId: "p2", activeTargetIds: ["p1"] } },
    decision: null,
    localControl: { ...uxRoom.presentationSnapshot.localControl, actorId: null, entitled: false },
  };
  const localSpecialHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: { ...uxRoom, presentationSnapshot: localSpecialSnapshot }, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(localSpecialHtml, /<section class="local-player-dock[^"]*interaction-seat-active-target[^"]*interaction-seat-current-participant[^"]*"[^>]*data-player-anchor="p1"/, "local active target/current roles remain public without a decision actor");
  assert.doesNotMatch(localSpecialHtml, /<section class="local-player-dock[^"]*interaction-seat-decision-actor/, "SPECIAL does not invent a local decision role");
  const localOverlapSnapshot = {
    ...uxRoom.presentationSnapshot,
    stable: { ...uxRoom.presentationSnapshot.stable, decisionActorId: "p1" },
    interaction: { ...uxRoom.presentationSnapshot.interaction, sourceId: "p1", targetIds: ["p1"], currentParticipantId: "p1", decisionActorId: "p1", activeResolverId: "p1", activeTargetIds: ["p1"], participantRoles: { ...uxRoom.presentationSnapshot.interaction.participantRoles, sourceId: "p1", originalTargetIds: ["p1"], activeTargetIds: ["p1"], currentParticipantId: "p1", decisionActorId: "p1", activeResolverId: "p1" } },
    decision: { actorId: "p1", stage: "ATTACK_RESPONSE" },
    localControl: { ...uxRoom.presentationSnapshot.localControl, actorId: "p1", entitled: true },
  };
  const localOverlapHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: { ...uxRoom, presentationSnapshot: localOverlapSnapshot }, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(localOverlapHtml, /<section class="local-player-dock[^"]*interaction-seat-source[^"]*interaction-seat-original-target[^"]*interaction-seat-active-target[^"]*interaction-seat-current-participant[^"]*interaction-seat-decision-actor[^"]*interaction-seat-active-resolver[^"]*interaction-seat-viewer-decision[^"]*"[^>]*data-player-anchor="p1"/, "local overlapping roles remain simultaneous");
  const legacyMismatchHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: { ...uxRoom, actionPlayerId: "p2", actionReason: "legacy owner", isMyAction: false, currentAction: { ...uxRoom.currentAction, actorId: "p2", reason: "legacy action" } }, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(legacyMismatchHtml, /<small>DECISION OWNER<\/small><b>Lü Bu · YOU<\/b>/, "active status ownership comes from PresentationClientView");
  assert.doesNotMatch(legacyMismatchHtml, /<small>DECISION OWNER<\/small><b>Zhao Yun/, "legacy action owner cannot replace the public decision actor");
  assert.match(html, /YOUR DECISION/);
  assert.match(html, /Lü Bu/);
  const restHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: { ...uxRoom, presentationSnapshot: null }, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.equal((restHtml.match(/class="interaction-stage"/g) ?? []).length, 0, "REST renders no Interaction Stage");
  assert.equal((restHtml.match(/data-player-anchor="/g) ?? []).length, 2, "REST hides semantic focus without collapsing topology");
  assert.equal((restHtml.match(/class="local-player-dock/g) ?? []).length, 1, "REST retains one local dock");
  assert.match(restHtml, /<section class="local-player-dock\s*"[^>]*data-player-anchor="p1"/, "REST retains the local player surface");
  assert.doesNotMatch(restHtml, /<section class="local-player-dock[^"]*interaction-seat-/, "REST local surface has no semantic role classes");
  assert.doesNotMatch(restHtml, /data-interaction-(?:roles|source|original-target|active-target|current-participant|decision-actor|active-resolver|viewer-decision)=/, "REST local surface has no semantic role data");
  const localDock = (markup) => markup.match(/<section class="local-player-dock[^>]*data-player-anchor="p1"[^>]*>/)?.[0] ?? "";
  assert.equal(localDock(legacyMismatchHtml), localDock(html), "legacy room fields cannot change local semantic roles");
});

test("authorized Steal and Burning Bridges choices override stale Settlement wording only for their actor", () => {
  const staleSettlementView = {
    hasInteraction: true, stage: "SETTLEMENT", stableKind: "SETTLEMENT", sourceId: "p1",
    currentParticipantId: null, decisionActorId: null, activeResolverId: null,
    isLocalDecisionActor: false, hasLocalControl: false,
  };
  for (const [cardKind, operation] of [["Steal", "take"], ["Dismantle", "discard"]]) {
    const currentAction = { version: 3, kind: "target_card", actorId: "p1", deadline: 0, reason: "Choose one current card", legalActions: ["choose_target_card"] };
    const pendingTargetCard = { sourceId: "p1", actorId: "p1", targetId: "p2", cardKind };
    const actor = buildDecisionPresentation(presentationRoom({ phase: "response", isMyAction: false, currentAction, pendingTargetCard }), staleSettlementView);
    assert.equal(actor.primaryStatus, `Choose one card to ${operation} from Zhao Yun`);
    assert.equal(actor.supportingInstruction, `Choose one card to ${operation} from Zhao Yun`);
    assert.equal(actor.isViewerRequiredActor, true);
    assert.equal(actor.isWaiting, false);

    const spectator = buildDecisionPresentation(presentationRoom({
      meId: "p2", isMyAction: false, actionPlayerId: "p1", phase: "response", currentAction, pendingTargetCard,
    }), staleSettlementView);
    assert.equal(spectator.primaryStatus, "Settlement");
    assert.equal(spectator.isViewerRequiredActor, false);
  }
  const unauthorized = buildDecisionPresentation(presentationRoom({
    phase: "response",
    currentAction: { version: 3, kind: "target_card", actorId: "p1", deadline: 0, reason: "Choose one current card", legalActions: [] },
    pendingTargetCard: { sourceId: "p1", actorId: "p1", targetId: "p2", cardKind: "Steal" },
  }), staleSettlementView);
  assert.equal(unauthorized.primaryStatus, "Settlement");
});

test("local operation console composes one authority-first decision display", () => {
  const display = (facts) => buildConsoleDecisionDisplay({ instruction: "Make the current choice", viewerIsDecisionActor: true, authoritativeDecision: true, busy: false, ...facts });
  assert.equal(display({ kind: "turn", primaryCandidates: [{ id: "play", label: "Play", enabled: true, priority: 40 }] }).primary.label, "Play");
  assert.equal(display({ kind: "response", primaryCandidates: [{ id: "confirm", label: "Confirm", enabled: true, priority: 60 }], authoritativeDecline: { label: "Skip", enabled: true } }).authoritativeDecline.label, "Skip");
  assert.equal(display({ kind: "rescue", primaryCandidates: [{ id: "peach", label: "Peach", enabled: false, priority: 60 }], authoritativeDecline: { label: "Skip", enabled: true } }).primary.enabled, false);
  assert.equal(display({ kind: "trigger", primaryCandidates: [{ id: "provider-confirm", label: "Confirm", enabled: true, priority: 70 }], localCancel: { visible: true, enabled: true }, authoritativeDecline: { label: "Skip", enabled: true } }).localCancel.visible, true);
  assert.equal(display({ kind: "active-skill", primaryCandidates: [{ id: "skill-confirm", label: "Confirm", enabled: true, priority: 70 }] }).primary.id, "skill-confirm");
  assert.equal(display({ kind: "target", selection: { active: true, hasInput: true, count: 1, min: 1, max: 1, summary: "1 target selected" }, primaryCandidates: [{ id: "target-confirm", label: "Confirm", enabled: true, priority: 70 }] }).selectionCount, 1);
  assert.equal(display({ kind: "borrowed-sword", primaryCandidates: [{ id: "borrowed-confirm", label: "Confirm", enabled: true, priority: 80 }] }).primary.label, "Confirm");
  assert.equal(display({ kind: "target-card", primaryCandidates: [{ id: "card-confirm", label: "Discard selected", enabled: true, priority: 80 }] }).primary.label, "Discard selected");
  assert.equal(display({ kind: "discard", primaryCandidates: [{ id: "discard", label: "Discard 2 selected", enabled: true, priority: 60 }] }).primary.label, "Discard 2 selected");
  assert.equal(display({ kind: "duel", primaryCandidates: [{ id: "duel-response", label: "Confirm", enabled: true, priority: 60 }] }).primary.label, "Confirm");
  assert.equal(display({ kind: "judgement", primaryCandidates: [{ id: "negate", label: "Confirm", enabled: true, priority: 60 }] }).primary.label, "Confirm");

  const waiting = buildConsoleDecisionDisplay({ kind: "response", instruction: "Waiting for the other seat", viewerIsDecisionActor: false, authoritativeDecision: true, busy: false, primaryCandidates: [{ id: "stale", label: "Confirm", enabled: true, priority: 100 }], authoritativeDecline: { label: "Skip", enabled: true } });
  assert.equal(waiting.primary, null, "a public or stale role cannot grant a local primary");
  assert.equal(waiting.authoritativeDecline, null, "a public or stale role cannot grant Skip");

  const contradiction = display({ kind: "special", primaryCandidates: [{ id: "play", label: "Play", enabled: true, priority: 50 }, { id: "confirm", label: "Confirm", enabled: true, priority: 50 }] });
  assert.equal(contradiction.coherent, false, "unresolved equal-priority legacy primaries fail closed");
  assert.equal(contradiction.primary, null);
  assert.equal(display({ kind: "trigger", busy: true, primaryCandidates: [{ id: "confirm", label: "Confirm", enabled: true, priority: 70 }] }).primary.enabled, false);
  const sourceOwned = display({ kind: "special", primaryCandidates: [{ id: "source-trigger", label: "Confirm", enabled: true, priority: 70 }], secondaryControls: ["Provider"] });
  assert.deepEqual(sourceOwned.secondaryControls, ["Provider"], "decision actor and active resolver remain composition facts, not legality inputs");
  const localSelection = display({ kind: "target", selection: { active: true, hasInput: false, count: 0, min: 1, max: 1, summary: "Select 1 target" }, primaryCandidates: [{ id: "confirm", label: "Confirm", enabled: false, priority: 70 }] });
  assert.equal(localSelection.selectionSummary, "Select 1 target");
  assert.equal(localSelection.localCancel.visible, false, "unsubmitted local selection has no Cancel");
  const rest = buildConsoleDecisionDisplay({ kind: "rest", instruction: "No interaction", viewerIsDecisionActor: false, authoritativeDecision: false, busy: false });
  assert.equal(rest.controlsVisible, false);
  assert.equal(rest.primary, null);
});

test("Legacy distribution keeps private cards static and labels recipients by hero", () => {
  assert.match(privateCardDistributionSource, /function PrivateCardDistributionDialog[\s\S]*Choose a hero[\s\S]*players\.map\(\(player\) => <option value=\{player\.id\} key=\{player\.id\}>\{heroName\(player\.hero\)\}<\/option>/);
  assert.match(privateCardDistributionSource, /<div className="legacy-distribution-card"[\s\S]*<CardFace card=\{card\} \/>/, "Legacy uses the real CardFace artwork");
  assert.match(globalStyleSource, /\.legacy-distribution-card \.played-card\{animation:none;opacity:1;transform:none\}/, "Legacy cards do not use the temporary fade/flight animation");
  assert.doesNotMatch(privateCardDistributionSource, /<option value=\{player\.id\} key=\{player\.id\}>\{player\.name\}<\/option>/, "Legacy does not expose player names in recipient choices");
  assert.match(privateCardDistributionSource, /function PrivateCardDistributionDialog[\s\S]*<CardPoolDecisionFooter[^>]*selectionCount=\{`\$\{assignedCount\} \/ \$\{cards\.length\} assigned`\}[^>]*confirmAction=\{\{ accessibleLabel: "Confirm card distribution"/);
});

test("retired public combat stage is absent while the proven Dying handoff remains", () => {
  const createSnapshot = (stage = "ATTACK_RESPONSE", decisionActorId = "B") => ({
    identity: { interactionId: "stage-interaction", checkpointId: "stage-checkpoint", presentationRevision: 2 },
    stable: { kind: "CHOICE", interactionId: "stage-interaction", checkpointId: "stage-checkpoint", presentationRevision: 2, decisionActorId },
    interaction: {
      semantics: "PROVEN", interactionId: "stage-interaction", rootFrameId: "stage-root", activeFrameId: "stage-frame", parentFrameId: null,
      checkpointId: "stage-checkpoint", presentationRevision: 2, stage, effect: "Attack", sourceId: "A", targetIds: ["B"],
      currentParticipantId: "B", decisionActorId, activeResolverId: "A", activeSourceId: "A", activeTargetIds: ["B"], participantIds: ["A", "B"],
      participantRoles: { sourceId: "A", originalTargetIds: ["B"], activeTargetIds: ["B"], currentParticipantId: "B", decisionActorId, activeResolverId: "A", parentParticipantId: null, participantIds: ["A", "B"] },
      continuity: { relation: "ROOT_FRAME", parentFrameId: null },
    },
    decision: decisionActorId ? { actorId: decisionActorId, stage } : null,
    localControl: { source: "CurrentAction", actionRevision: "stage-action", kind: "response", actorId: decisionActorId, entitled: true },
    settlement: null,
    transitionEvents: [],
  });
  const names = { A: "Ma Chao", B: "Zhao Yun", C: "Cao Cao" };
  const renderStage = (snapshot, viewerId = "B", transitionKind = "NONE") => renderToStaticMarkup(React.createElement(InteractionStage, {
    view: buildPresentationClientView(snapshot, viewerId),
    transitionKind,
    resolvePlayerName: (playerId) => names[playerId] ?? null,
  }));

  assert.equal(renderStage(createSnapshot()), "", "Attack response semantics do not render the retired large panel");
  assert.equal(renderStage(createSnapshot("NEGATION")), "", "Negation semantics do not render a reaction-chain panel");
  assert.equal(renderStage(createSnapshot("GROUP_RESOLUTION", "C"), "C"), "", "group semantics do not render the retired participant composition");

  const dyingHtml = renderStage(createSnapshot("DYING"));
  assert.match(dyingHtml, /aria-label="Dying rescue handoff"/);
  assert.match(dyingHtml, /data-dying-handoff="proven"[^>]*data-dying-player-id="B"[^>]*data-dying-decision-actor-id="B"/);
  assert.match(dyingHtml, /Zhao Yun/);
  assert.doesNotMatch(dyingHtml, /hero-focus-player-id|data-reaction-node|<button|data-hand|data-card|legalActions|providers/i);
  assert.match(globalStyleSource, /\.dying-handoff-compact\{/);
});

test("retired Interaction Stage transition visuals stay absent", () => {
  const snapshot = {
    identity: { interactionId: "visual-interaction", checkpointId: "visual-checkpoint", presentationRevision: 4 },
    stable: { kind: "CHOICE", interactionId: "visual-interaction", checkpointId: "visual-checkpoint", presentationRevision: 4, decisionActorId: "p1" },
    interaction: {
      semantics: "PROVEN", interactionId: "visual-interaction", rootFrameId: "visual-root", activeFrameId: "visual-frame", parentFrameId: null,
      checkpointId: "visual-checkpoint", presentationRevision: 4, stage: "ATTACK_RESPONSE", effect: "Attack", sourceId: "p2", targetIds: ["p1"],
      currentParticipantId: "p1", decisionActorId: "p1", activeResolverId: "p1", activeSourceId: "p2", activeTargetIds: ["p1"], participantIds: ["p1", "p2"],
      participantRoles: { sourceId: "p2", originalTargetIds: ["p1"], activeTargetIds: ["p1"], currentParticipantId: "p1", decisionActorId: "p1", activeResolverId: "p1", parentParticipantId: null, participantIds: ["p1", "p2"] },
      continuity: { relation: "ROOT_FRAME", parentFrameId: null },
    },
    decision: { actorId: "p1", stage: "ATTACK_RESPONSE" },
    localControl: { source: "CurrentAction", actionRevision: "visual-action", kind: "response", actorId: "p1", entitled: true },
    settlement: null,
    transitionEvents: [],
  };
  const renderStage = (transitionKind, viewerId = "p1") => renderToStaticMarkup(React.createElement(InteractionStage, {
    view: buildPresentationClientView(snapshot, viewerId),
    transitionKind,
    resolvePlayerName: (playerId) => playerId === "p1" ? "Lü Bu" : "Zhao Yun",
  }));

  for (const transitionKind of ["NONE", "CONTENT_UPDATE", "FOCUS_UPDATE", "FRAME_TRANSITION", "INTERACTION_TRANSITION"]) {
    assert.equal(renderStage(transitionKind), "", `${transitionKind} does not revive the retired combat stage`);
    assert.equal(renderStage(transitionKind, "p2"), "", `${transitionKind} remains absent for every viewer`);
  }
  assert.doesNotMatch(globalStyleSource, /\.interaction-stage\[data-presentation-transition=/, "the retired stage has no transition animation selectors");
  assert.doesNotMatch(globalStyleSource, /@keyframes presentation(?:ContentRefresh|FocusEmphasis|FocusPanelEmphasis|FrameEmphasis|InteractionEmphasis)/, "the retired stage has no orphaned transition keyframes");
  assert.match(globalStyleSource, /\.public-card-display/ , "the static public card presenter owns the replacement display styles");
});

test("waiting room starts without lobby readiness controls", () => {
  const room = normalizeRoomData({
    code: "WAIT1", status: "lobby", maxPlayers: 4, isHost: true, meId: "p1", players: [
      { id: "p1", name: "HOST", seat: 0, isHost: true, ready: false },
      { id: "p2", name: "ALICE", seat: 1, isHost: false, ready: false },
      { id: "p3", name: "BOB", seat: 2, isHost: false, ready: false },
      { id: "p4", name: "CAROL", seat: 3, isHost: false, ready: false },
    ],
  });
  const html = renderToStaticMarkup(React.createElement(WaitingRoom, { room, busy: false, error: "", onStart: () => {}, onAddTestPlayers: () => {}, onAddBot: () => {}, onRemoveBot: () => {}, onEnableTestRoom: () => {}, onConfigureTestHands: () => {}, onLeave: () => {} }));
  assert.match(html, />Start game<\/button>/);
  assert.doesNotMatch(html, />Ready<\/button>/);
  assert.doesNotMatch(html, /NOT READY|ready<\/span>|everybody is ready/i);
  assert.doesNotMatch(gameRoomSource, /set_ready/);
});

test("AI Staging bot lobby controls are host-only and hidden in default or Test Game mode", () => {
  const makeRoom = ({ isHost, botDemoEnabled, isTestRoom = false }) => normalizeRoomData({
    code: "BOT01", status: "lobby", maxPlayers: 4, isHost, isTestRoom, botDemoEnabled, meId: isHost ? "host" : "visitor",
    players: [
      { id: "host", name: "Host", seat: 0, isHost: true },
      { id: "bot-1", name: "BOT 1", seat: 1, isBot: true },
    ],
  });
  const props = { busy: false, error: "", onStart: () => {}, onAddTestPlayers: () => {}, onAddBot: () => {}, onRemoveBot: () => {}, onEnableTestRoom: () => {}, onConfigureTestHands: () => {}, onLeave: () => {} };
  const hostHtml = renderToStaticMarkup(React.createElement(WaitingRoom, { ...props, room: makeRoom({ isHost: true, botDemoEnabled: true }) }));
  assert.match(hostHtml, />\+ Bot<\/button>/);
  assert.match(hostHtml, /aria-label="Remove bot BOT 1"/);
  assert.match(hostHtml, /BOT<\/small>/);
  assert.doesNotMatch(hostHtml, /Add \d+ Test Player|Enable Test Game/);

  const visitorHtml = renderToStaticMarkup(React.createElement(WaitingRoom, { ...props, room: makeRoom({ isHost: false, botDemoEnabled: true }) }));
  assert.doesNotMatch(visitorHtml, /\+ Bot|Remove bot/);
  assert.match(visitorHtml, /BOT<\/small>/, "the public bot label is visible to a nonhost viewer");

  const defaultHtml = renderToStaticMarkup(React.createElement(WaitingRoom, { ...props, room: makeRoom({ isHost: true, botDemoEnabled: false }) }));
  assert.doesNotMatch(defaultHtml, /\+ Bot|Remove bot/);
  const testGameHtml = renderToStaticMarkup(React.createElement(WaitingRoom, { ...props, room: makeRoom({ isHost: true, botDemoEnabled: true, isTestRoom: true }) }));
  assert.doesNotMatch(testGameHtml, /\+ Bot|Remove bot/);
});

test("waiting room preserves every existing player in an over-capacity legacy lobby and disables starting", () => {
  const room = normalizeRoomData({
    code: "LEGAC6", status: "lobby", maxPlayers: 8, isHost: true, meId: "legacy-0",
    players: Array.from({ length: 7 }, (_, seat) => ({
      id: `legacy-${seat}`, name: `Legacy Player ${seat + 1}`, seat, isHost: seat === 0, isTestPlayer: false,
    })),
  });
  const html = renderToStaticMarkup(React.createElement(WaitingRoom, { room, busy: false, error: "", onStart: () => {}, onAddTestPlayers: () => {}, onAddBot: () => {}, onRemoveBot: () => {}, onEnableTestRoom: () => {}, onConfigureTestHands: () => {}, onLeave: () => {} }));
  assert.match(html, /4–6 players have joined/);
  assert.match(html, /This legacy lobby has more than six players/);
  assert.match(html, /7 \/ 6 players/);
  assert.equal((html.match(/class="seat filled"/g) ?? []).length, 7, "every actual legacy participant remains visible");
  assert.doesNotMatch(html, /Open seat/, "the disabled 7th/8th availability is not presented as an open choice");
  assert.match(html, /<button class="gold-button" disabled="">Start game<\/button>/);
});

test("hero selection shows the effective viewer's private role", () => {
  const room = {
    code: "ROLE1", isTestController: true, meId: "p2", myRole: "Rebel", myHeroOptions: STANDARD_HEROES.slice(0, 3),
    players: [{ id: "p1", name: "PLAYER 1", hero: null, generalReady: false }, { id: "p2", name: "PLAYER 2", hero: null, generalReady: false }],
    isMyAction: true, actionPlayerId: "p2",
  };
  const html = renderToStaticMarkup(React.createElement(HeroSelection, { room, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  assert.match(html, /YOUR SECRET ROLE/);
  assert.match(html, />Rebel<\/strong>/);
  assert.match(html, /aria-label="Your secret role is Rebel"/);
  assert.equal((html.match(/class="hero-choice-wrap/g) ?? []).length, 3, "each private candidate has a card wrapper");
  assert.equal((html.match(/class="hero-info-button"/g) ?? []).length, 3, "each private candidate has an information control");
  assert.match(html, /aria-label="View Cao Cao information"/);
  assert.match(html, /data-hero-art-id="cao-cao"/);
  assert.match(html, /data-hero-art-id="simayi"/);
  assert.match(html, /data-hero-art-id="xiahou-dun"/);
  for (const asset of ["hero-cao-cao.jpg", "hero-liu-bei.jpg", "hero-sun-quan.jpg", "hero-sima-yi.jpg", "hero-xiahou-dun.jpg", "hero-zhang-liao.avif", "hero-zhang-liao.jpg", "hero-zhang-fei.jpg", "hero-zhen-ji.jpg", "hero-xu-chu.jpg", "hero-guo-jia.jpg", "hero-yue-jin.jpg", "hero-ma-chao.jpg", "hero-daqiao.jpg", "hero-zhuge-liang.jpg", "hero-zhao-yun.jpg", "hero-guan-yu.jpg", "hero-gan-ning.jpg", "hero-huang-gai.jpg", "hero-lv-meng.jpg", "hero-lady-gan.jpg", "hero-huang-yueying.jpg", "hero-zhou-yu.jpg", "hero-diao-chan.jpg", "hero-lv-bu.jpg", "hero-hua-tuo.jpg", "hero-sun-shangxiang.jpg", "hero-lu-xun.jpg", "hero-pan-feng.jpg", "hero-hua-xiong.jpg"]) {
    assert.ok(existsSync(new URL(`../public/${asset}`, import.meta.url)), `${asset} is checked in`);
  }
  assert.match(heroSelectionSource, /const \[infoHero, setInfoHero\] = useState<Hero \| null>\(null\)/);
  assert.match(heroSelectionSource, /className=\{`hero-choice-wrap \$\{effectiveSelected === hero\.id \? "selected" : ""\}`\}/);
  assert.match(heroSelectionSource, /onClick=\{\(\) => setInfoHero\(hero\)\}/);
  assert.match(gameRoomSource, /\{infoHero && me && <HeroDetailsPreviewView hero=\{infoHero\}/);
  const artHeroes = ["cao-cao", "liu-bei", "sun-quan", "simayi", "xiahou-dun"].map((id) => STANDARD_HEROES.find((hero) => hero.id === id));
  assert.ok(artHeroes.every(Boolean));
  const zhangLiao = STANDARD_HEROES.find((hero) => hero.id === "zhang-liao");
  const zhouYu = STANDARD_HEROES.find((hero) => hero.id === "zhou-yu");
  assert.ok(zhangLiao && zhouYu);
  const zhangLiaoHtml = renderToStaticMarkup(React.createElement(HeroSelection, { room: { ...room, myHeroOptions: [zhangLiao] }, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  const zhouYuHtml = renderToStaticMarkup(React.createElement(HeroSelection, { room: { ...room, myHeroOptions: [zhouYu] }, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  assert.match(heroPortraitSource, /"zhang-liao": "\/hero-zhang-liao\.jpg"/);
  assert.match(zhangLiaoHtml, /data-hero-art-id="zhang-liao"/);
  const zhangFei = STANDARD_HEROES.find((hero) => hero.id === "zhang-fei");
  const zhenJi = STANDARD_HEROES.find((hero) => hero.id === "zhen-ji");
  assert.ok(zhangFei && zhenJi);
  const zhangFeiHtml = renderToStaticMarkup(React.createElement(HeroSelection, { room: { ...room, myHeroOptions: [zhangFei] }, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  const zhenJiHtml = renderToStaticMarkup(React.createElement(HeroSelection, { room: { ...room, myHeroOptions: [zhenJi] }, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  assert.match(zhangFeiHtml, /data-hero-art-id="zhang-fei"/);
  assert.match(zhenJiHtml, /data-hero-art-id="zhen-ji"/);
  assert.match(zhouYuHtml, /class="hero-art-image" data-hero-art-id="zhou-yu" src="\/hero-zhou-yu\.jpg"/, "Zhou Yu uses the supplied portrait");
  const lordHtml = renderToStaticMarkup(React.createElement(HeroSelection, { room: { ...room, myRole: "Lord", myHeroOptions: artHeroes }, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
  assert.match(lordHtml, /class="hero-choice-grid hero-choice-grid-5"/);
  assert.equal((lordHtml.match(/class="hero-choice-wrap/g) ?? []).length, 5, "Lord receives five portrait candidate cards");
  for (const id of ["cao-cao", "liu-bei", "sun-quan", "simayi", "xiahou-dun"]) assert.match(lordHtml, new RegExp(`data-hero-art-id="${id}"`));
  assert.match(globalStyleSource, /\.hero-monogram > \.hero-art-image\s*\{[^}]*position: absolute;[^}]*inset: 0;/, "selection artwork fills the portrait container");
  assert.match(globalStyleSource, /@media \(max-width: 520px\)[\s\S]*?\.hero-choice-grid,[\s\S]*?grid-template-columns: repeat\(6, minmax\(0, 1fr\)\)/, "mobile hero selection keeps three card tracks");
  assert.match(globalStyleSource, /\.hero-choice-grid-5 > \.hero-choice-wrap:nth-child\(4\)\s*\{\s*grid-column: 2 \/ span 2;/, "Lord's fourth card starts the centred second row");
  assert.match(globalStyleSource, /\.hero-choice-grid-5 > \.hero-choice-wrap:nth-child\(5\)\s*\{\s*grid-column: 4 \/ span 2;/, "Lord's fifth card completes the centred second row");
  assert.match(globalStyleSource, /@media \(max-width: 900px\)[\s\S]*?\.hero-choice-wrap\s*\{\s*grid-column: span 2;\s*aspect-ratio: 2 \/ 3;\s*min-height: clamp\(184px, 48\.5vw, 210px\)/, "tablet hero cards use a compact portrait proportion with content-safe height");
  assert.match(globalStyleSource, /@media \(max-width: 900px\)[\s\S]*?\.hero-choice\s*\{\s*display: grid;\s*grid-template-rows: minmax\(clamp\(108px, 29vw, 124px\), 1fr\) auto auto auto;\s*align-content: start;\s*align-items: stretch;/, "hero card layout gives the portrait a growing track before compact metadata");
  assert.match(globalStyleSource, /\.hero-choice-grid,[\s\S]*?width: min\(100%, 392px\)/, "mobile hero grid uses the available viewport width");
  assert.match(globalStyleSource, /@media \(max-width: 520px\)[\s\S]*?\.hero-choice-wrap\s*\{\s*aspect-ratio: 2 \/ 3;/, "mobile hero cards use the normal portrait proportion");
  assert.match(globalStyleSource, /@media \(max-width: 520px\)[\s\S]*?\.hero-monogram\s*\{\s*flex: none;\s*height: auto;\s*margin: 14px 0 3px;/, "mobile hero artwork participates in the content-first card layout");
  assert.match(globalStyleSource, /@media \(max-width: 520px\)[\s\S]*?\.hero-confirm\s*\{\s*width: min\(100%, 392px\);\s*max-width: none;/, "mobile confirmation aligns with the hero grid");
  assert.match(globalStyleSource, /@media \(max-width: 900px\)[\s\S]*?\.hero-confirm\s*\{\s*width: min\(100%, 440px\);\s*max-width: none;/, "tablet confirmation aligns with the tablet hero grid");
  assert.doesNotMatch(globalStyleSource, /@media \(max-width: 520px\)[\s\S]*?\.hero-monogram\s*\{[^}]*height: 54px;/, "mobile hero artwork has no 54px bottleneck");
  assert.match(globalStyleSource, /\.hero-choice \.hero-monogram > \.hero-art-image\s*\{[^}]*object-fit: cover;[^}]*object-position: center top;/, "selection artwork uses selection-scoped cover framing");
  assert.doesNotMatch(globalStyleSource, /\.hero-choice \.hero-monogram > \.hero-art-image\s*\{[^}]*object-fit: contain;/, "selection artwork does not retain the side-bar framing");
  assert.doesNotMatch(globalStyleSource, /\.hero-choice i\s*\{[^}]*margin-top: auto;/, "selection state follows skills without an empty flex tail");
  assert.match(globalStyleSource, /\.hero-shell\s*\{\s*min-height: 100dvh;/, "selection page uses the dynamic mobile viewport height");
  assert.match(lordHtml, /class="hero-choice [^"]*"[\s\S]*?<\/button><button type="button" class="hero-info-button"/, "information controls remain sibling buttons rather than nested controls");
  assert.doesNotMatch(globalStyleSource, /\.hero-choice-grid\s*\{\s*grid-template-columns: repeat\(2/, "mobile hero selection does not regress to two flexible columns");
});

test("every implemented Standard hero is audited through the shared portrait renderer", () => {
  const implementedIds = [...IMPLEMENTED_STANDARD_HERO_IDS];
  const mappedIds = Object.keys(HERO_ART_BY_ID);
  const standardIds = new Set(STANDARD_HEROES.map((hero) => hero.id));
  const expectedNewArtwork = {
    "zhuge-liang": "/hero-zhuge-liang.jpg",
    "zhang-liao": "/hero-zhang-liao.jpg",
    "xiahou-dun": "/hero-xiahou-dun.jpg",
    "xu-chu": "/hero-xu-chu.jpg",
    "guo-jia": "/hero-guo-jia.jpg",
    "zhen-ji": "/hero-zhen-ji.jpg",
    "yue-jin": "/hero-yue-jin.jpg",
    daqiao: "/hero-daqiao.jpg",
    "zhao-yun": "/hero-zhao-yun.jpg",
    "guan-yu": "/hero-guan-yu.jpg",
    "zhang-fei": "/hero-zhang-fei.jpg",
    "gan-ning": "/hero-gan-ning.jpg",
    "huang-gai": "/hero-huang-gai.jpg",
    "lü-meng": "/hero-lv-meng.jpg",
    "lady-gan": "/hero-lady-gan.jpg",
    "huang-yueying": "/hero-huang-yueying.jpg",
    "zhou-yu": "/hero-zhou-yu.jpg",
    simayi: "/hero-sima-yi.jpg",
    "diao-chan": "/hero-diao-chan.jpg",
    "lü-bu": "/hero-lv-bu.jpg",
    "hua-tuo": "/hero-hua-tuo.jpg",
    huaxiong: "/hero-hua-xiong.jpg",
    "sun-shangxiang": "/hero-sun-shangxiang.jpg",
    "lu-xun": "/hero-lu-xun.jpg",
    "pan-feng": "/hero-pan-feng.jpg",
  };
  for (const [id, asset] of Object.entries(expectedNewArtwork)) {
    assert.equal(HERO_ART_BY_ID[id], asset, `${id} uses the supplied hero artwork`);
    const hero = STANDARD_HEROES.find((candidate) => candidate.id === id);
    assert.ok(hero);
    const html = renderToStaticMarkup(React.createElement(HeroSelection, { room: { code: `ART-${id}`, myHeroOptions: [hero], players: [{ id: "p1", name: "TEST", hero: null, generalReady: false }], isTestController: true, meId: "p1", myRole: "Rebel", isMyAction: true, actionPlayerId: "p1" }, busy: false, error: "", onChoose: () => {}, onLeave: () => {} }));
    assert.match(html, new RegExp(`data-hero-art-id="${id}"`), `${id} renders in hero selection`);
  }
  assert.ok(mappedIds.every((id) => standardIds.has(id)), "art mapping must not point at non-Standard heroes");
  for (const id of mappedIds) {
    assert.ok(existsSync(new URL(`../public/${HERO_ART_BY_ID[id].replace(/^\//, "")}`, import.meta.url)), `${id} artwork is checked in`);
  }

  const unmappedIds = implementedIds.filter((id) => !HERO_ART_BY_ID[id]);
  for (const id of implementedIds) {
    const hero = STANDARD_HEROES.find((candidate) => candidate.id === id);
    assert.ok(hero, `${id} is in the Standard roster`);
    const html = renderToStaticMarkup(React.createElement(HeroPortrait, { hero }));
    assert.match(html, new RegExp(`data-hero-art-id="${id}"`));
    if (HERO_ART_BY_ID[id]) {
      assert.match(html, /class="hero-art-image"/);
    } else {
      assert.match(html, /class="hero-art-fallback"/, `${id} keeps the intentional initials fallback until approved artwork exists`);
    }
  }
  assert.deepEqual(unmappedIds, []);
});

test("hand cards keep at least 75% face width between adjacent cards", () => {
  assert.equal(calculateHandCardStep(320, 1), 68, "one card keeps its physical width");
  assert.equal(calculateHandCardStep(320, 2), 68, "two cards never spread beyond adjacent physical cards");
  assert.equal(calculateHandCardStep(320, 3), 68, "three cards never spread beyond adjacent physical cards");
  assert.equal(calculateHandCardStep(320, 10), 51, "large hands never hide more than one quarter of an unselected face");
  assert.equal(calculateHandCardStep(90, 2), 51, "a tight rail keeps the 75% minimum and overflows instead of overstacking");
  assert.equal(calculateHandCardStep(90, 3), 51, "three tight cards keep the same proportional overlap floor");
  assert.equal(calculateHandCardStep(440, 11), 51, "a crowded eleven-card 440px hand respects the approved minimum step");
  assert.ok(68 + 10 * calculateHandCardStep(440, 11) > 440, "the crowded hand scrolls rather than shrinking spacing below its minimum");
  assert.equal(calculateHandCardStep(320, 8, 56), 42, "a responsive 56px face uses a proportional 75% overlap floor");
  assert.ok(calculateHandCardStep(400, 8, 56) >= 56 * 0.75, "natural responsive spacing never drops below the proportional floor");
  assert.match(handMeasurementSource, /const handCardKey = hand\.map\(\(item\) => item\.id\)\.join\("\\|"\)/, "the measured Hand layout keys actual card IDs and order");
  assert.match(handMeasurementSource, /\[handRailWidth, handCardFaceWidth, handCardKey\]/, "layout recomputes after viewport, face width, card identity, order, or count changes");
  assert.match(handMeasurementSource, /getPropertyValue\("--hand-card-face-width"\)/, "responsive face width comes from the rendered CSS contract");
  assert.match(handMeasurementSource, /calculateHandCardStep\(handRailWidth, handCardKey \? handCardKey\.split\("\\|"\) : \[\], handCardFaceWidth\)/);
  assert.match(localHandViewSource, /marginLeft,/, "overlap uses the measured physical face width");
});

test("UI-11 keeps one local dock and stable opponent anchors across supported player counts", () => {
  for (const playerCount of [2, 3, 4, 5, 6, 8, 10]) {
    const room = responsiveTopologyRoom({ playerCount });
    assert.ok(room, `${playerCount}-player fixture normalizes`);
    const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
    const boardStart = html.indexOf('<div class="player-board"');
    const dockStart = html.indexOf('<section class="local-player-dock');
    assert.ok(boardStart >= 0 && dockStart > boardStart, `${playerCount}-player markup has a board before the dock`);
    const boardHtml = html.slice(boardStart, dockStart);
    assert.equal((boardHtml.match(/data-player-anchor="p\d+"/g) ?? []).length, playerCount - 1, `${playerCount}-player board has exactly N-1 opponent anchors`);
    assert.doesNotMatch(boardHtml, /data-player-anchor="p1"/, `${playerCount}-player board never duplicates the local anchor`);
    assert.equal((html.match(/data-player-anchor="/g) ?? []).length, playerCount, `${playerCount}-player room has exactly N visible player anchors`);
    assert.equal((html.match(/data-player-anchor="p1"/g) ?? []).length, 1, `${playerCount}-player room has one local anchor`);
    assert.equal((html.match(/class="local-player-dock/g) ?? []).length, 1, `${playerCount}-player room has one local dock`);
    assert.equal((html.match(/data-console-surface="local-operation"/g) ?? []).length, 1, `${playerCount}-player room has one local console`);
    assert.equal((html.match(/class="player-square opponent-player-card/g) ?? []).length, playerCount - 1, `${playerCount}-player room renders all opponents once`);
    assert.match(html, new RegExp(`data-player-count="${playerCount}"`));
    assert.match(html, new RegExp(`data-seat-topology="${playerCount >= 5 ? "side-column" : "top-row"}"`));
    assert.doesNotMatch(html, /class="player-square player-square-0/);
  }

  assert.match(sequenceStyleSource, /player-board\[data-seat-topology="side-column"\]/, "5-10-player topology is an explicit presentation contract");
  for (const [playerCount, rows] of [[5, 2], [6, 3], [8, 4], [10, 5]]) {
    assert.match(sequenceStyleSource, new RegExp(`data-player-count="${playerCount}"[\\s\\S]*--seat-row-count: ${rows}`), `${playerCount}-player topology declares its side-column row budget`);
  }
  assert.match(sequenceStyleSource, /\.game-shell \.play-table\s*\{[^}]*--target-pool-side-seat-width: clamp\(74px, 13vw, 86px\);/, "desktop seats use the shared measured width");
  assert.match(sequenceStyleSource, /\.game-shell \.play-table\[data-seat-topology="side-column"\]\s*\{[^}]*--side-safe-thumb-width: var\(--target-pool-side-seat-width\);[^}]*--side-safe-edge: calc\([^\n]*var\(--side-safe-thumb-width\)/, "desktop seat sizing reserves the same shared width in the Interaction Safe Zone");
  assert.match(sequenceStyleSource, /@media \(max-width: 650px\)\s*\{\s*\.game-shell \.play-table\s*\{[^}]*--target-pool-side-seat-width: clamp\(56px, 15\.5vw, 74px\);/, "mobile seats use the bounded responsive width shared with the safe-zone geometry");
  assert.match(sequenceStyleSource, /\.game-shell \.player-board\[data-seat-topology="side-column"\] > \.opponent-player-card\s*\{[^}]*width: var\(--side-safe-thumb-width\);[^}]*height: min\(128px, 100%\);[^}]*min-height: 0;/, "side seats use the width included in safe-zone geometry");
});

test("UX3-ROLE-REVEAL-01 shows only allowed public roles for defeated or finished opponents", () => {
  const makeRoom = ({ playerCount = 4, viewerId = "p1", status = "playing", roles = {}, alive = {}, hosts = {}, heroes = {}, myRole = roles[viewerId] ?? null } = {}) => {
    const base = responsiveTopologyRoom({ playerCount });
    assert.ok(base, `${playerCount}-player source fixture normalizes`);
    const room = normalizeRoomData({
      ...base,
      code: `LORD-${playerCount}-${viewerId}-${status}`,
      status,
      meId: viewerId,
      myRole,
      isMyTurn: true,
      isMyAction: true,
      actionPlayerId: viewerId,
      currentAction: { ...base.currentAction, actorId: viewerId },
      players: base.players.map((player) => ({
        ...player,
        role: Object.hasOwn(roles, player.id) ? roles[player.id] : null,
        alive: Object.hasOwn(alive, player.id) ? alive[player.id] : player.alive,
        isHost: Object.hasOwn(hosts, player.id) ? hosts[player.id] : player.isHost,
        hero: Object.hasOwn(heroes, player.id) ? heroes[player.id] : player.hero,
      })),
    });
    assert.ok(room, `${playerCount}-player public-role fixture normalizes`);
    return room;
  };
  const render = (room) => renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  const seat = (html, playerId) => {
    const anchor = html.indexOf(`data-player-anchor="${playerId}"`);
    assert.ok(anchor >= 0, `${playerId} has a rendered anchor`);
    const start = html.lastIndexOf("<article", anchor);
    const end = html.indexOf("</article>", anchor);
    assert.ok(start >= 0 && end > anchor, `${playerId} anchor belongs to one opponent article`);
    return html.slice(start, end + "</article>".length);
  };
  const badges = (markup) => (markup.match(/data-public-lord-badge="true"/g) ?? []).length;
  const roleLabel = (markup) => markup.match(/<span[^>]*class="opponent-public-role"[^>]*>([^<]+)<\/span>/)?.[1] ?? null;
  const assertRoleLabel = (markup, expected) => {
    assert.equal(roleLabel(markup), expected);
    if (expected) assert.match(markup, new RegExp(`aria-label="Public role: ${expected}"`));
  };
  const assertBadge = (markup, playerId) => {
    const lordSeat = seat(markup, playerId);
    assert.equal(badges(lordSeat), 1, `${playerId} has exactly one badge on the correct opponent anchor`);
    const badgeMarkup = lordSeat.match(/<svg[^>]*class="opponent-lord-badge[^"]*"[^>]*data-public-lord-badge="true"[^>]*role="img"[^>]*aria-label="Lord"[^>]*viewBox="0 0 18 18"[^>]*>[\s\S]*?<\/svg>/)?.[0] ?? "";
    assert.ok(badgeMarkup, "badge has the fixed SVG and accessible contract");
    assert.doesNotMatch(badgeMarkup, /<title|title=/, "the static accessible badge does not add a tooltip");
  };

  for (const playerCount of [4, 5, 6, 7, 8, 9, 10]) {
    const room = makeRoom({ playerCount, roles: { p1: "Lord", p2: "Lord" } });
    const html = render(room);
    const boardStart = html.indexOf('<div class="player-board"');
    const dockStart = html.indexOf('<section class="local-player-dock');
    const boardHtml = html.slice(boardStart, dockStart);
    assert.equal(badges(boardHtml), 1, `${playerCount}-player standard or legacy started room renders only the remote Lord`);
    assertBadge(html, "p2");
    assert.doesNotMatch(boardHtml, /data-player-anchor="p1"/, "the viewer's own Lord role is not duplicated onto an opponent seat");
  }

  const hostPrivacy = render(makeRoom({
    roles: { p1: "Rebel", p3: "Lord" },
    hosts: { p1: false, p2: true, p3: false },
    heroes: { p2: "liu-bei", p3: "liu-bei" },
    viewerId: "p1",
  }));
  assert.equal(badges(seat(hostPrivacy, "p2")), 0, "a non-Lord host with no public Lord fact gets no inferred badge");
  assertBadge(hostPrivacy, "p3");
  assert.match(seat(hostPrivacy, "p2"), /data-hero-id="liu-bei"/);
  assert.match(seat(hostPrivacy, "p3"), /data-hero-id="liu-bei"/);
  assert.doesNotMatch(seat(hostPrivacy, "p2"), /Lord|Loyalist|Rebel|Spy|data-role=/, "a non-Lord public seat exposes no role string or private sentinel");
  assertRoleLabel(seat(hostPrivacy, "p3"), null);

  const livingRoom = render(makeRoom({
    roles: { p1: "Rebel", p2: "Lord", p3: "Spy", p4: "Renegade" },
    alive: { p2: true, p3: true, p4: true },
  }));
  assertRoleLabel(seat(livingRoom, "p2"), null);
  assertBadge(livingRoom, "p2");
  assertRoleLabel(seat(livingRoom, "p3"), null);
  assertRoleLabel(seat(livingRoom, "p4"), null);

  const dyingAliveRoom = makeRoom({ roles: { p2: "Rebel" }, alive: { p2: true } });
  const dyingZeroHpRoom = normalizeRoomData({
    ...dyingAliveRoom,
    phase: "dying",
    players: dyingAliveRoom.players.map((player) => player.id === "p2" ? { ...player, hp: 0, alive: true } : player),
  });
  assert.ok(dyingZeroHpRoom);
  assertRoleLabel(seat(render(dyingZeroHpRoom), "p2"), null);

  const defeatedRoom = render(makeRoom({
    roles: { p1: "Rebel", p2: "Spy", p3: "Lord", p4: null },
    alive: { p1: true, p2: false, p3: false, p4: true },
    viewerId: "p1",
  }));
  assert.equal(badges(seat(defeatedRoom, "p2")), 0, "a defeated non-Lord public role stays unmarked");
  assertRoleLabel(seat(defeatedRoom, "p2"), "Spy");
  assertBadge(defeatedRoom, "p3");
  assertRoleLabel(seat(defeatedRoom, "p3"), "Lord");
  assert.equal(badges(seat(defeatedRoom, "p4")), 0, "a null role remains unmarked");
  assertRoleLabel(seat(defeatedRoom, "p4"), null);

  const finishedRoom = render(makeRoom({
    playerCount: 5,
    status: "finished",
    roles: { p1: "Lord", p2: "Lord", p3: "Loyalist", p4: "Rebel", p5: "Spy" },
    alive: { p2: true, p3: true, p4: true, p5: true },
    viewerId: "p1",
  }));
  for (const [playerId, role] of [["p2", "Lord"], ["p3", "Loyalist"], ["p4", "Rebel"], ["p5", "Spy"]]) {
    assertRoleLabel(seat(finishedRoom, playerId), role);
  }
  assertBadge(finishedRoom, "p2");

  const finishedInvalidRoom = render(makeRoom({
    playerCount: 5,
    status: "finished",
    roles: { p1: "Lord", p2: "unknown", p3: null, p4: "Renegade", p5: "Spy" },
    alive: { p2: true, p3: true, p4: true, p5: true },
    viewerId: "p1",
  }));
  for (const playerId of ["p2", "p3", "p4"]) assertRoleLabel(seat(finishedInvalidRoom, playerId), null);
  assertRoleLabel(seat(finishedInvalidRoom, "p5"), "Spy");

  const viewerOne = makeRoom({ roles: { p1: "Rebel", p2: "Lord" }, viewerId: "p1", myRole: "Rebel" });
  const viewerOneHtml = render(viewerOne);
  assertBadge(viewerOneHtml, "p2");
  const switchedRoom = makeRoom({ roles: { p1: null, p2: "Lord" }, viewerId: "p2", myRole: "Lord" });
  const switchedHtml = render(switchedRoom);
  assert.equal(switchedRoom.meId, "p2");
  assert.equal(switchedRoom.myRole, "Lord");
  assert.equal(switchedRoom.currentAction.actorId, "p2");
  assert.equal(switchedRoom.actionPlayerId, "p2");
  const switchedBoardStart = switchedHtml.indexOf('<div class="player-board"');
  const switchedDockStart = switchedHtml.indexOf('<section class="local-player-dock');
  const switchedBoard = switchedHtml.slice(switchedBoardStart, switchedDockStart);
  assert.equal(badges(switchedBoard), 0, "switching to the Lord removes the former opponent badge instead of leaving stale seat identity");
  assert.doesNotMatch(switchedBoard, /data-player-anchor="p2"/);
  assert.match(switchedHtml, /class="local-hero-role" aria-label="Role: Lord">Lord<\/span>/, "the switched viewer retains their own private role in the Local Dock");

  const seatProjection = gameRoomSource.match(/totalPlayers: room\.players\.length,\s*player: \{([\s\S]*?)\},\s*viewerId:/)?.[1] ?? "";
  assert.match(seatProjection, /isPublicLord:\s*player\.role === "Lord"/, "GameRoom reduces only the public Lord fact to a boolean");
  assert.match(seatProjection, /displayRole:/, "GameRoom passes a derived display role");
  assert.doesNotMatch(seatProjection, /\brole\s*:\s*player\.role\b/, "the opponent projection never forwards raw Player.role");
  assert.match(opponentPlayerCardSource, /export type OpponentPlayerPresentation = Pick<Player,[^\n]+& \{ isPublicLord: boolean; displayRole: PublicRoleDisplay \| null \}/, "the leaf accepts a closed display-role value, not Player.role");
  assert.doesNotMatch(opponentPlayerCardSource, /player\.role/, "the seat leaf cannot inspect raw role values");
});

test("UI-11 preserves hand rail and one footer console for one, five, and ten cards", () => {
  for (const handSize of [1, 5, 10]) {
    const room = responsiveTopologyRoom({ playerCount: 4, handSize });
    const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
    assert.equal((html.match(/data-hand-card-id="/g) ?? []).length, handSize, `${handSize}-card hand preserves each physical card`);
    assert.equal((html.match(/class="local-hand-section"/g) ?? []).length, 1);
    assert.equal((html.match(/class="local-hand-rail"/g) ?? []).length, 1);
    assert.equal((html.match(/data-console-surface="local-operation"/g) ?? []).length, 1, `${handSize}-card hand keeps one footer console`);
    assert.ok(html.indexOf('class="local-hand-section"') < html.indexOf('data-console-surface="local-operation"'), `${handSize}-card hand remains before the console in the dock`);
  }
  assert.match(sequenceStyleSource, /local-hand-section[\s\S]*height: var\(--hand-panel-height\)[\s\S]*overflow: visible/);
  assert.match(sequenceStyleSource, /\.local-player-dock \.console-guidance\s*\{[^}]*grid-area: guidance;/);
  assert.match(sequenceStyleSource, /\.local-player-dock \.turn-controls > \[data-action-extras="true"\]\s*\{[^}]*display: flex;[^}]*flex-wrap: wrap;/);
  assert.match(sequenceStyleSource, /@media \(max-width: 480px\)[\s\S]*turn-controls[\s\S]*min-height: 48px/);
});

test("the local player dock replaces the self battlefield square and follows Quick Test perspective", () => {
  const players = [
    { id: "p1", name: "HOST", seat: 0, hero: "cao-cao", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 2, equipmentCards: [card("weapon", "BlueSteelSword"), card("armor", "NioShield"), card("offensive-horse", "RedHare"), card("defensive-horse", "Shadowrunner")], judgementCards: [card("lightning", "Lightning"), card("overindulgence", "Overindulgence")], attackRange: 2, distance: null, isHost: true, role: "Lord" },
    { id: "p2", name: "ALICE", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 4, equipmentCards: [card("opponent-weapon", "BlueSteelSword")], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    { id: "p3", name: "BOB", seat: 2, hero: "zhang-fei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 4, equipmentCards: [], judgementCards: [card("opponent-judgement", "Lightning")], attackRange: 1, distance: 1, isHost: false, role: "Loyalist" },
    { id: "p4", name: "CAROL", seat: 3, hero: "xiahou-dun", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 4, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
  ];
  const payload = {
    code: "DOCK1", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [], players,
    myHand: [card("private-hand", "Peach"), card("private-attack", "Attack"), card("private-dodge", "Dodge"), card("private-dismantle", "Dismantle")], turnSeat: 0, phase: "play", deckCount: 40, discardTop: card("visible-discard", "Dismantle"), log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play cards", isMyAction: true,
    currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards", legalActions: ["play_card"], canDeclareAttack: true, playPhaseActions: [] },
  };
  const room = normalizeRoomData(payload);
  assert.ok(room);
  const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.equal((html.match(/class="player-square opponent-player-card/g) ?? []).length, 3, "a four-player board renders only the three opponents");
  assert.equal((html.match(/data-player-anchor="/g) ?? []).length, 4, "every visible player has one authoritative DOM anchor");
  assert.match(html, /class="local-player-dock\s*"[^>]*data-player-anchor="p1"/);
  assert.match(html, /class="player-square[^>]*data-player-anchor="p2"/);
  assert.match(html, /class="player-square[^>]*data-player-anchor="p3"/);
  assert.match(html, /class="opponent-equipment-indicator" data-slot="weapon" data-equipment-id="opponent-weapon" data-card-kind="BlueSteelSword" role="img" aria-label="Weapon equipped: Blue Steel Sword"/);
  assert.match(html, /class="opponent-hero-overlay"[\s\S]*class="opponent-player-name" aria-label="ALICE" title="ALICE">ALICE<\/span>/, "the only miniature identity is the real player name over the portrait");
  assert.doesNotMatch(html, /class="opponent-hero-name"|class="player-hp opponent-hp-badge"|class="player-hearts"|class="opponent-player-name-strip"/, "miniature Hero names, duplicate HP and the old exterior name row are absent");
  assert.match(html, /class="opponent-status-equipment-strip"[\s\S]*class="opponent-hp-chip" aria-label="HP 3 of 4">HP 3\/4<\/span>[\s\S]*class="opponent-equipment-summary" role="group" aria-label="Public Equipment" data-slot-count="1"[\s\S]*data-slot="weapon"[^>]*>/, "authoritative HP precedes real public Equipment in one lower band");
  assert.doesNotMatch(html, /class="opponent-hand-footer"|class="player-hand-count"/);
  assert.match(html, /class="opponent-equipment-indicator"[^>]*title="Weapon: Blue Steel Sword"/);
  assert.match(html, /class="opponent-judgement-indicator" data-judgement-id="opponent-judgement" data-card-kind="Lightning"[^>]*role="img"/, "the public Judgement indicator preserves the true card identity");
  assert.match(html, /class="local-hand"[^>]*data-card-origin-anchor="p1"/);
  assert.match(html, /class="play-center" aria-hidden="true"><div class="draw-stack" data-draw-anchor="true"><\/div><div class="discard-stack" data-discard-anchor="true"><\/div><\/div>/, "card-flight anchors contain no visible pile content");
  assert.doesNotMatch(html, /class="player-square player-square-0/);
  assert.match(html, /class="local-player-dock\s*"/);
  assert.match(html, /data-hero-id="cao-cao"/);
  assert.match(html, /class="player-square-portrait opponent-hero-portrait" data-hero-id="liu-bei"[\s\S]*data-hero-art-id="liu-bei"/);
  assert.match(html, /data-hero-art-id="xiahou-dun"/);
  assert.match(html, /aria-label="Inspect ALICE"/, "opponent Hero cards are inspectable when no target is active");
  assert.doesNotMatch(html, /class="hero-card-info-button" aria-label="Inspect ALICE"/);
  assert.match(sequenceStyleSource, /\.opponent-hero-card \{[\s\S]*aspect-ratio: 2 \/ 3;/, "opponent hero portraits remain 2:3");
  assert.match(sequenceStyleSource, /\.opponent-hero-portrait \{[\s\S]*height: 100% !important;/, "opponent artwork fills the hero region");
  assert.match(sequenceStyleSource, /\.opponent-hero-portrait \.hero-art-image \{[^}]*object-fit: cover; object-position: center top;/, "opponent artwork uses cover framing");
  assert.doesNotMatch(globalStyleSource, /\.player-square-target \.player-square-portrait \{[^}]*height: clamp\(44px, 8vw, 92px\)/, "opponent portraits do not regress to the shallow mobile rule");
  assert.match(opponentPlayerCardSource, /<HeroPortrait hero=\{playerHero\} \/>/, "opponents use the shared HeroPortrait renderer");
  assert.match(html, /class="local-hero-card"[\s\S]*class="local-hero-portrait"[^>]*data-hero-id="cao-cao"[\s\S]*<\/button><div class="local-hero-identity-footer" aria-label="Your role and health"><span class="local-hero-role" aria-label="Role: Lord">Lord<\/span><span class="local-hero-hp" aria-label="HP 4 of 4">HP 4\/4<\/span><\/div>/, "local identity footer follows the genuine portrait and keeps role before numeric HP");
  assert.doesNotMatch(html, /class="local-hero-overlay"|class="local-hero-hearts"/, "local artwork has no identity overlay or heart markers");
  assert.equal(hpDisplay(5), "♥♥♥♥♥");
  assert.equal(hpDisplay(4), "♥♥♥♥");
  assert.equal(hpDisplay(1), "♥");
  assert.equal(hpDisplay(0), "0 HP");
  for (const [current, max] of [[5, 5], [4, 5], [1, 5], [4, 4], [3, 4]]) {
    const hpRoom = normalizeRoomData({ ...payload, code: `DOCK-HP-${current}-${max}`, players: players.map((player) => player.id === "p1" ? { ...player, hp: current, maxHp: max } : player) });
    assert.ok(hpRoom);
    const hpHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: hpRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
    assert.match(hpHtml, new RegExp(`class="local-hero-identity-footer"[\\s\\S]*class="local-hero-hp" aria-label="HP ${current} of ${max}">HP ${current}/${max}<\\/span>`), `${current}/${max} renders the authoritative numeric HP in the external footer`);
    assert.doesNotMatch(hpHtml, /class="local-hero-hearts"/, "numeric HP does not duplicate decorative hearts");
  }
  assert.match(html, /class="local-status-panel"[\s\S]*class="hero-skills local-hero-skills"[\s\S]*>Treachery<\/button>[\s\S]*>Entourage<\/button>/, "local skills move into the flexible top panel");
  assert.doesNotMatch(html, /class="local-status-panel"[\s\S]*local-status-hp|class="local-status-panel"[\s\S]*local-status-hearts|class="local-status-panel"[\s\S]*local-status-role/);
  assert.equal((html.match(/class="hero-skill-button/g) ?? []).length, 2, "Cao Cao exposes one button per metadata skill");
  assert.match(html, />Treachery<\/button>[\s\S]*>Entourage<\/button>/);
  assert.doesNotMatch(html, />Skill<\/button>/, "known hero skills never fall back to a generic label");
  assert.doesNotMatch(html, /local-dock-meta/);
  assert.equal((html.match(/class="local-equipment-slot"/g) ?? []).length, 4);
  assert.match(html, /data-slot="defensiveHorse"[^>]*aria-label="\+1 Horse slot"/);
  assert.match(html, /data-slot="offensiveHorse"[^>]*aria-label="-1 Horse slot"/);
  assert.equal((html.match(/class="local-dock-zones"/g) ?? []).length, 1);
  assert.equal((html.match(/class="local-equipment-panel"/g) ?? []).length, 1);
  assert.equal((html.match(/class="local-judgement-panel"/g) ?? []).length, 0, "persistent Judgement has no independent Dock panel");
  assert.equal((html.match(/class="local-judgement-cards local-judgement-overlay"/g) ?? []).length, 1, "local Judgement is overlaid on the Hero");
  assert.match(html, /class="local-hero-anchor"[\s\S]*?class="local-hero-card"[\s\S]*?<\/button><div class="local-hero-identity-footer"[\s\S]*?<\/div>[\s\S]*?class="local-judgement-cards local-judgement-overlay"/, "identity footer and persistent Judgement stay outside the Hero button in the existing anchor");
  assert.equal((html.match(/data-judgement-id="lightning"/g) ?? []).length, 1, "the local physical Judgement card renders once");
  assert.equal((html.match(/data-judgement-id="overindulgence"/g) ?? []).length, 1, "the second local physical Judgement card renders once");
  assert.equal((html.match(/class="local-judgement-cards local-judgement-overlay[\s\S]*?class="local-judgement-card-slot"/g) ?? []).length, 1, "the overlay contains its existing physical-card slots");
  assert.doesNotMatch(html, /class="local-zone-panel"/);
  const emptyRoom = normalizeRoomData({ ...payload, code: "DOCK-EMPTY", players: players.map((player) => player.id === "p1" ? { ...player, equipmentCards: [], judgementCards: [] } : player) });
  assert.ok(emptyRoom);
  const emptyHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: emptyRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.equal((emptyHtml.match(/class="local-zone-empty-label"/g) ?? []).length, 4, "empty equipment slots retain all four labels");
  assert.doesNotMatch(emptyHtml, />\+<\/span>/, "empty equipment slots do not render a plus placeholder");
  assert.equal((emptyHtml.match(/class="local-judgement-cards local-judgement-overlay"/g) ?? []).length, 0, "an empty local Judgement zone consumes no overlay");
  const equipmentOrder = ["weapon", "armor", "defensiveHorse", "offensiveHorse"].map((slot) => html.indexOf(`data-slot="${slot}"`));
  assert.deepEqual(equipmentOrder, [...equipmentOrder].sort((a, b) => a - b), "equipment uses Weapon, Armour, +1 Horse, -1 Horse order");
  assert.match(sequenceStyleSource, /\.local-dock-zones\s*\{[\s\S]*align-items: stretch/);
  assert.equal((html.match(/class="local-status-panel"/g) ?? []).length, 1);
  assert.match(html, /data-slot="weapon"[^>]*aria-label="Weapon slot"/);
  assert.match(html, /data-slot="armor"[^>]*aria-label="Armour slot"/);
  assert.match(html, /class="local-judgement-cards local-judgement-overlay"[^>]*data-judgement-layout="pending"/);
  assert.equal((html.match(/class="local-judgement-card-slot"/g) ?? []).length, 2, "Judgement renders only its two actual cards");
  assert.match(localPlayerDockSource, /const judgementCardLayout = useMemo[\s\S]*Math\.max\(12, naturalStep\)/, "Judgement spacing overlaps dynamically");
  assert.doesNotMatch(sequenceStyleSource, /local-judgement-stack \.local-zone-card:nth-child/);
  assert.match(html, /aria-label="View Blue Steel Sword details"/); assert.match(html, /aria-label="Explain Lightning"/);
  assert.match(html, /data-equipment-id="weapon"[\s\S]*class="played-card bluesteelsword black-suit/);
  assert.match(html, /data-judgement-id="lightning"[\s\S]*class="played-card lightning black-suit/);
  assert.match(html, /class="opponent-public-zones"[\s\S]*class="player-hero-card opponent-hero-card"[\s\S]*class="opponent-player-name" aria-label="ALICE" title="ALICE">ALICE<\/span>[\s\S]*class="opponent-status-equipment-strip"[\s\S]*class="opponent-hp-chip" aria-label="HP 3 of 4">HP 3\/4<\/span>[\s\S]*class="opponent-equipment-summary" role="group" aria-label="Public Equipment" data-slot-count="1"[\s\S]*class="opponent-equipment-indicator" data-slot="weapon" data-equipment-id="opponent-weapon"/, "player name overlays the portrait and HP leads the single equipment band");
  assert.equal((html.match(/class="opponent-equipment-indicator"/g) ?? []).length, 1, "only the occupied public opponent equipment slot renders an indicator");
  assert.equal((html.match(/class="opponent-equipment-slot is-occupied"/g) ?? []).length, 1, "only the real public Equipment card marks a slot occupied");
  assert.equal((html.match(/class="opponent-equipment-slot is-empty"/g) ?? []).length, 11, "all remaining public Equipment positions stay reserved as neutral empty slots");
  assert.equal((html.match(/class="opponent-equipment-summary"/g) ?? []).length, 3, "each opponent reserves the same row height even when no public slot is occupied");
  assert.equal((html.match(/data-slot-count="0"/g) ?? []).length, 2, "empty rows expose no fake equipment glyphs");
  assert.match(html, /class="opponent-judgement-status" data-judgement-owner-id="p3"[\s\S]*data-judgement-id="opponent-judgement"/, "the real owner carries the Judgement marker inside the status bar");
  assert.doesNotMatch(html, /class="opponent-judgement-zone"|class="mini-zone-card judgement-mini"/, "no detached full-card Judgement rail remains on opponent Seats");
  assert.doesNotMatch(html, /class="opponent-card-zones"/, "the old portrait-overlay zone wrapper is removed");
  assert.match(localPlayerDockSource, /const renderZoneCard[\s\S]*<CardFace card=\{card\}/, "local zones reuse the shared card artwork renderer");
  assert.match(html, /class="local-hand"/); assert.match(html, /class="local-hand-rail"/);
  assert.equal((html.match(/class="local-hand-section"/g) ?? []).length, 1, "the hand is a distinct dock layout region");
  assert.equal((html.match(/class="turn-controls"/g) ?? []).length, 1, "the action row is a distinct dock layout region");
  assert.doesNotMatch(html, /local-dock-content|local-dock-actions/, "hand and actions are not hidden inside a generic content wrapper");
  const railStart = html.indexOf('class="local-hand-rail"');
  assert.ok(railStart >= 0, "the local hand has a bounded rail presentation");
  assert.equal((html.match(/class="card-slot/g) ?? []).length, 4, "the rail has one slot per physical hand card");
  assert.equal((html.match(/data-hand-card-id="/g) ?? []).length, 4, "the compact rail keeps exactly four physical hand cards");
  assert.equal((html.match(/class="hand-card-visual"/g) ?? []).length, 4, "each physical hand card owns one shared visual wrapper");
  assert.equal((html.match(/class="card-info-button"/g) ?? []).length, 0, "physical hand cards do not carry tiny overlapping information controls");
  assert.doesNotMatch(gameRoomSource, /data-hand-card-id=\{item\.id\}[\s\S]*className="card-info-button"/);
  assert.match(localHandViewSource, /detailsCard && <button type="button" className="hand-card-details-action" data-testid="hand-card-details-action"[\s\S]*onDetails\(event\.currentTarget\)/, "the selected or inspect-focused physical card owns its attached Details action");
  assert.match(gameRoomSource, /onDetails: \(trigger\) => \{ if \(detailsCard\) openCardDetails\(detailsCard, "private-hand", trigger\); \}/, "GameRoom keeps private-card Details authority");
  assert.match(localHandViewSource, /inspectionAvailable && <button type="button" className="hand-card-inspection-action"[\s\S]*onClick=\{onInspectionToggle\}/, "read-only inspection uses a separate action-free control");
  assert.match(gameRoomSource, /onInspectionToggle: \(\) => \{[\s\S]*setInspectOnlyHandCardId\(item\.id\)/, "GameRoom owns private Hand inspection state");
  const handVisualStart = localHandViewSource.indexOf('<div className="hand-card-visual">');
  const handVisualEnd = localHandViewSource.indexOf("\n            </div>", handVisualStart);
  const handVisualSource = localHandViewSource.slice(handVisualStart, handVisualEnd);
  assert.ok(handVisualStart >= 0 && handVisualEnd > handVisualStart, "the Hand CardFace visual wrapper is present");
  const actionControlStart = handVisualSource.indexOf("<button aria-pressed={selected}");
  const inspectionControlStart = handVisualSource.indexOf("{inspectionAvailable && <button");
  const detailsControlStart = handVisualSource.indexOf("{detailsCard && <button");
  assert.ok(actionControlStart >= 0 && actionControlStart < inspectionControlStart && inspectionControlStart < detailsControlStart, "action, inspection and Details controls remain separate siblings in the visual wrapper");
  assert.match(localHandViewSource, /detailsSelected \? "details-selected"/, "the selected card is framed and lifted with its Details action");
  assert.doesNotMatch(html, /class="play-hand"/, "the legacy private play-hand renderer is removed");
  assert.match(html, /class="local-hand"[\s\S]*class="local-hand-rail"/);
  assert.ok(html.indexOf('class="local-hand"') < html.indexOf('class="turn-controls"'), "the hand precedes contextual controls in the DOM");
  assert.match(gameRoomSource, /const multiSelectMode = room\.phase === "discard"/);
  assert.match(gameRoomSource, /const actionDetailsSelected = selectedHandDetailsCard\?\.id === item\.id;[\s\S]*const detailsCard = actionDetailsSelected \? selectedHandDetailsCard : inspectionDetailsSelected \? item : null;/, "multi-select action details remain tied to the actual selected card while inspection focus stays separate");
  assert.match(gameRoomSource, /const singleSelected = !multiSelectMode && isSelected/);
  assert.match(localHandViewSource, /singleSelected \? "single-selected"/);
  assert.doesNotMatch(gameRoomSource, /local-selected-card-preview|selectedPreviewCard/);
  assert.match(localHandViewSource, /key={`rail-\$\{item\.id\}`}/);
  assert.doesNotMatch(html, /data-discard-kind=/, "permanent Discard identity is no longer rendered into the battlefield");
  assert.match(html, /title="After you take damage, you may obtain the card that caused damage on you\."/);
  assert.doesNotMatch(html, /private-opponent-card/);
  assert.doesNotMatch(gameRoomSource, /function TableResolutionSequence|player-played-cards|table-played-card/, "the retired centre/settled-card renderer has no production owner");
  assert.doesNotMatch(gameRoomSource, /function PublicEquipmentCardTransition/, "equipment has no duplicate physical-transition renderer");
  assert.match(gameRoomSource, /from "\.\/zones\/judgement-transition-view"/);
  assert.doesNotMatch(gameRoomSource, /function PublicJudgementCardTransition/);
  assert.match(judgementZoneViewSource, /export function PublicJudgementCardTransition/);
  assert.match(gameRoomSource, /from "\.\/zones\/discard-transition-view"/);
  assert.match(gameRoomSource, /from "\.\/zones\/hand-reveal-transition-view"/);
  assert.doesNotMatch(gameRoomSource, /function (?:PublicDiscardCardTransition|PublicHandRevealCardTransition)/);
  assert.match(discardZoneViewSource, /export function PublicDiscardCardTransition/);
  assert.match(handRevealZoneViewSource, /export function PublicHandRevealCardTransition/);
  assert.match(handRevealZoneViewSource, /claimStart\(currentInputsRef\.current\.route\)/);
  assert.doesNotMatch(gameRoomSource, /tablePresentationVisible|displayedSequenceEvents/);
  assert.doesNotMatch(publicCardDisplaySource, /static-fallback|public-card-display-static-card/, "public CardFace display fails closed without a typed Journey owner");
  assert.doesNotMatch(globalStyleSource, /player-played-cards|table-played-card|public-card-display-static-card|activeCardJourney|sequenceCardsToDiscard/);
  assert.doesNotMatch(sequenceStyleSource, /player-played-cards|table-played-card|sequenceCardToOwner|sequenceCardsToDiscard/);
  assert.doesNotMatch(sequenceStyleSource, /equipment-flight|--equipment-[xy]/, "the retired equipment-only flight animation and coordinates are deleted");
  assert.match(sequenceStyleSource, /\.active-table-reveal\.judgement-flight/);
  assert.match(sequenceStyleSource, /\.active-table-reveal\.direct-discard/);
  assert.match(sequenceStyleSource, /\.active-table-reveal\.public-hand-transfer/);
  const sharedPanelChrome = sequenceStyleSource.match(/\.local-dock-identity,\s*\.local-dock-zones,\s*\.local-status-panel,\s*\.local-equipment-panel,\s*\.local-hand-section,\s*\.local-player-dock \.console-guidance,\s*\.local-player-dock \.turn-controls\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(sharedPanelChrome, /border: 1px solid #765f3c99;/);
  assert.match(sharedPanelChrome, /background: #0e120dcc;/);
  assert.match(sequenceStyleSource, /\.game-shell\s*\{[^}]*--hand-card-face-width: 68px;[^}]*--hand-card-face-height: 102px;/, "Harvest and Hand share the current full CardFace dimensions");
  assert.match(sequenceStyleSource, /\.local-player-dock\s*\{[\s\S]*--hand-panel-height: 108px[\s\S]*--hand-peek-height: var\(--hand-card-face-height\)[\s\S]*--hand-card-height: var\(--hand-card-face-height\)[\s\S]*--hand-top-inset: 4px[\s\S]*--selected-rise: 48px[\s\S]*--hand-bottom-gutter: 10px/);
  assert.match(sequenceStyleSource, /\.local-hand-rail \.card-slot \{[^}]*flex: 0 0 var\(--hand-card-face-width\); width: var\(--hand-card-face-width\);/);
  assert.match(sequenceStyleSource, /\.game-shell \.harvest-card-choice \{[^}]*flex: 0 0 var\(--hand-card-face-width\);[^}]*width: var\(--hand-card-face-width\);[^}]*height: var\(--hand-card-face-height\);/);
  assert.match(sequenceStyleSource, /hand-top-inset - selected-rise \+ hand-card-height[\s\S]*hand-panel-height - hand-bottom-gutter/);
  const compactDockRule = [...sequenceStyleSource.matchAll(/@media \(max-width: 480px\) \{([\s\S]*?)\n\}/g)]
    .map(([, mediaRules]) => mediaRules.match(/\.local-player-dock\s*\{([^}]*)\}/)?.[1])
    .find(Boolean) ?? "";
  assert.match(compactDockRule, /--top-panel-height: 58px;[^}]*grid-template-columns: 96px minmax\(0, 1fr\);[^}]*grid-template-rows: auto var\(--top-panel-height\) var\(--hand-panel-height\) minmax\(48px, auto\);/);
  const compactHeroAnchorRule = [...sequenceStyleSource.matchAll(/@media \(max-width: 480px\) \{([\s\S]*?)\n\}/g)]
    .map(([, mediaRules]) => mediaRules.match(/\.local-hero-anchor\s*\{([^}]*)\}/)?.[1])
    .find(Boolean) ?? "";
  assert.match(compactHeroAnchorRule, /width: min\(100%, 88px\);[^}]*max-width: 88px;/);
  assert.match(sequenceStyleSource, /--top-panel-height: 124px[\s\S]*--zone-card-width: clamp\(28px, 7\.6vw, 34px\)/);
  const dockZonesRule = sequenceStyleSource.match(/\.local-dock-zones\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(dockZonesRule, /grid-template-columns: minmax\(0, 1fr\) max-content;/, "Skills and Equipment keep the two-track top row");
  assert.match(dockZonesRule, /height: var\(--top-panel-height\)/);
  assert.doesNotMatch(sequenceStyleSource, /--judgement-panel-width|\.local-judgement-panel/, "the independent Judgement track is removed");
  assert.match(sequenceStyleSource, /\.local-hero-anchor\s*\{[^}]*position: relative;[^}]*overflow: visible;/);
  assert.match(sequenceStyleSource, /\.local-judgement-overlay\s*\{[^}]*position: absolute;[^}]*pointer-events: none;/);
  assert.match(sequenceStyleSource, /\.local-judgement-card-slot \.local-zone-card\s*\{\s*pointer-events: auto;/, "only the card controls receive pointer input over the portrait");
  assert.match(localPlayerDockSource, /judgementCardLayout\.step - judgementCardWidth/);
  assert.match(localPlayerDockSource, /hiddenCardIds\.has\(card\.id\)/, "in-flight Judgement cards retain their existing hidden-card behavior");
  assert.doesNotMatch(localPlayerDockSource, /judgementCardLayout\.step - 34/);
  assert.match(sequenceStyleSource, /\.local-hand-section\s*\{[\s\S]*height: var\(--hand-panel-height\)[\s\S]*padding: var\(--hand-top-inset\) 4px var\(--hand-bottom-gutter\)/);
  const handViewportRule = sequenceStyleSource.match(/^\.local-hand-rail\s*\{([^}]*)\}/m)?.[1] ?? "";
  assert.match(handViewportRule, /top: calc\(-1 \* var\(--hand-lift-clearance\)\)/);
  assert.match(handViewportRule, /height: calc\(var\(--hand-peek-height\) \+ var\(--hand-lift-clearance\)\)/);
  assert.match(handViewportRule, /padding: var\(--hand-lift-clearance\) 0 0/);
  assert.match(handViewportRule, /overflow-x: auto; overflow-y: hidden/);
  assert.match(handViewportRule, /pointer-events: auto/, "iOS native scrolling can hit the actual overflow scrollport");
  assert.match(sequenceStyleSource, /\.local-hand-section:has\(\.card-slot\.single-selected, \.card-slot\.multi-selected, \.card-slot\.details-selected, \.card-slot\.inspect-focused\)\s*\{\s*z-index: 80;\s*\}/, "the selected Hand section forms a paint plane above the Skill layer");
  assert.match(sequenceStyleSource, /\.local-hand-section:has\(\.card-slot\.single-selected, \.card-slot\.multi-selected, \.card-slot\.details-selected, \.card-slot\.inspect-focused\) \.local-hand\s*\{\s*z-index: auto;\s*\}/, "selected cards are not trapped by the local Hand stacking context");
  assert.match(sequenceStyleSource, /\.local-hand-section:has\(\.card-slot\.single-selected, \.card-slot\.multi-selected, \.card-slot\.details-selected, \.card-slot\.inspect-focused\) \.local-hand-rail\s*\{\s*z-index: 80;\s*pointer-events: none;\s*\}/, "the selected-state scrollport becomes the visual plane above Skills and passes through empty-area hits");
  assert.match(sequenceStyleSource, /\.local-hand-rail \.card-slot\s*\{[^}]*pointer-events: auto;\s*\}/, "real Hand card slots remain interactive within the raised scrollport");
  assert.match(dockZonesRule, /pointer-events: none/, "transparent Skills/Equipment panel space passes pointer hits through");
  assert.match(sequenceStyleSource, /\.local-dock-zones \.hero-skill-button \{ position: relative; z-index: 70; pointer-events: auto; \}/, "real Skill buttons remain independently hit-testable in the uncovered area");
  assert.match(sequenceStyleSource, /\.local-dock-zones \.local-zone-card-button,\s*\.local-dock-zones \.zone-info-button \{ z-index: 70; pointer-events: auto; \}/, "real Equipment and info controls remain independently hit-testable in the uncovered area");
  assert.match(heroDetailsSource, /new ResizeObserver\(measureSafeStage\)/, "Hero details retains its seat/dock measurement observer in its extracted view");
  assert.match(heroDetailsSource, /visualViewport\?\.addEventListener\("resize", measureSafeStage\)/);
  assert.match(handMeasurementSource, /new ResizeObserver\(updateMetrics\)/, "the independent Hand measurement hook retains its observer");
  assert.match(handMeasurementSource, /handRailWidth[\s\S]*calculateHandCardStep/);
  assert.match(gameRoomSource, /usePlayerBoardMeasurementEffect\(playerBoardMeasurement, isPhoneViewport, room\.code, room\.meId, room\.players\.length\)/, "GameRoom owns one independent Board measurement subscription");
  assert.match(boardMeasurementSource, /return subscribeMobileSeatRingMeasurements\(/, "the Board measurement hook retains observer cleanup ownership");
  assert.match(playerBoardViewSource, /seats\.map\(\(seat\) => <OpponentPlayerCard key=\{`square-\$\{seat\.player\.id\}`\} \{\.\.\.seat\} \/>\)/, "the extracted Board renders the same direct keyed seat children");
  assert.match(gameRoomSource, /player: \{\s*id: player\.id,[\s\S]*equipmentCards: player\.equipmentCards,[\s\S]*isTestPlayer: player\.isTestPlayer,[\s\S]*isPublicLord: player\.role === "Lord",[\s\S]*displayRole: \(player\.alive === false \|\| room\.status === "finished"\)[\s\S]*\? player\.role\s*:\s*null,\s*\}/, "GameRoom passes explicit public seat facts plus only the approved nullable display role");
  assert.doesNotMatch(sequenceStyleSource, /margin-left: -38px|margin-left: -34px/);
  assert.match(html, /class="hand-card-visual"[\s\S]*class="game-card/);
  assert.doesNotMatch(html, /class="card-info-button"/);
  assert.match(sequenceStyleSource, /\.local-hand-rail \.card-slot\.single-selected \.hand-card-visual,\s*\.local-hand-rail \.card-slot\.multi-selected \.hand-card-visual,\s*\.local-hand-rail \.card-slot\.details-selected \.hand-card-visual,\s*\.local-hand-rail \.card-slot\.inspect-focused \.hand-card-visual\s*\{[^}]*transform: translateY\(calc\(-1 \* var\(--selected-rise\)\)\)/, "single, multi, Details and read-only inspection share the full wrapper lift");
  assert.match(sequenceStyleSource, /\.local-hand-rail \.hand-card-inspection-action\s*\{[^}]*width: 100%; height: var\(--hand-card-height\)[^}]*touch-action: pan-x/, "read-only inspection covers the disabled CardFace while preserving horizontal touch scrolling");
  assert.match(sequenceStyleSource, /\.card-slot\.inspect-focused \.game-card\s*\{\s*transform: translateY\(calc\(0px - var\(--selected-face-rise\)\)\)/, "inspection focus raises the disabled face without changing its native action state");
  const heroSkillEligibleRule = globalStyleSource.match(/\.game-card\.hero-skill-eligible\{([^}]*)\}/)?.[1] ?? "";
  assert.match(heroSkillEligibleRule, /border-color:/, "hero-skill-eligible keeps its eligibility styling");
  assert.doesNotMatch(heroSkillEligibleRule, /transform\s*:/, "eligibility must not move every hand card");
  assert.match(sequenceStyleSource, /\.local-hand-rail \.card-slot\.multi-selected \.game-card\.selected\s*\{[^}]*transform: translateY\(calc\(0px - var\(--selected-face-rise\)\)\)/, "every selected multi-card face receives the shared face lift");
  assert.doesNotMatch(sequenceStyleSource, /\.local-hand-rail \.card-slot\.multi-selected \.hand-card-visual\s*\{[^}]*transform:\s*none/, "multi-select must not cancel the shared wrapper lift");
  assert.match(sequenceStyleSource, /\.local-hand-rail \.hand-card-details-action\s*\{[^}]*width: 44px; min-width: 44px; height: 44px; min-height: 44px;/, "the attached Details hit area remains at least 44 by 44 CSS pixels");
  assert.match(sequenceStyleSource, /\.local-hand-rail \.hand-card-details-action\s*\{[^}]*top: calc\(var\(--hand-card-height\) - 44px\)/, "the DETAILS hit target starts at the CardFace's lower interior edge");
  assert.match(sequenceStyleSource, /\.card-slot\.details-selected \.hand-card-details-action\s*\{\s*transform: translateY\(calc\(0px - var\(--selected-face-rise\)\)\)/, "DETAILS follows the selected card's face movement");
  assert.match(sequenceStyleSource, /:is\(\.played-card, \.game-card\)\s*\{[^}]*container-type: inline-size;/, "every physical card owns a width-relative sizing container");
  assert.match(sequenceStyleSource, /:is\(\.played-card, \.game-card\) > \.card-rank-suit\s*\{[^}]*flex-direction: column;[^}]*width: 25cqi;[^}]*height: 33\.333cqi;[^}]*font: 700 11\.667cqi\/\.95 Arial, sans-serif;/, "Hand, Harvest and other physical faces share the central reveal's proportional vertical badge");
  assert.match(sequenceStyleSource, /:is\(\.played-card, \.game-card\) > \.card-rank-suit\s*\{[^}]*position: absolute;[^}]*left: 0;[^}]*top: 0;[^}]*right: auto;[^}]*bottom: auto;[^}]*transform: none;[^}]*translate: none;/, "every physical CardFace uses one untransformed upper-left rank and suit anchor");
  assert.doesNotMatch(sequenceStyleSource, /\.played-card\[data-card-face-density="miniature"\]\s*>\s*\.card-rank-suit\s*\{[^}]*--card-mark-(?:rank|suit|width):/, "miniature faces do not override the shared proportional badge geometry");
  assert.match(sequenceStyleSource, /\.local-hand-section\s*\{[\s\S]*z-index: 50/);
  assert.match(sequenceStyleSource, /\.local-player-dock \.turn-controls\s*\{[\s\S]*z-index: 100/);
  assert.match(globalStyleSource, /\.player-square\{[\s\S]*aspect-ratio:2 \/ 3[\s\S]*width:100%[\s\S]*@media\(max-width:700px\)[\s\S]*\.player-square\{width:clamp\(92px,26vw,112px\)/);
  assert.doesNotMatch(globalStyleSource, /Final mobile player panels/);
  assert.doesNotMatch(sequenceStyleSource, /margin-left: -38px|margin-left: -34px/);
  assert.match(sequenceStyleSource, /\.local-player-dock \.turn-controls\s*\{[\s\S]*min-height: 65px[\s\S]*padding: 7px 8px/);
  assert.match(sequenceStyleSource, /\.local-player-dock \.turn-controls button\s*\{[\s\S]*min-width: 78px/);
  assert.match(sequenceStyleSource, /\.opponent-hero-overlay[\s\S]*\.player-hp[\s\S]*\.player-hearts/);
  assert.match(globalStyleSource, /\.mini-equipment-card \.mini-equipment-button > \.played-card[\s\S]*width: 100%[\s\S]*height: 100%/);
  assert.match(sequenceStyleSource, /@media \(max-width: 360px\)[\s\S]*grid-template-columns: 64px minmax\(0, 1fr\)/);
  assert.match(sequenceStyleSource, /\.local-hero-anchor\s*\{[^}]*width: min\(100%, 72px\)[^}]*max-width: 72px/);
  assert.match(sequenceStyleSource, /\.local-hero-card\s*\{[\s\S]*width: 100%[\s\S]*height: auto[\s\S]*aspect-ratio: 2 \/ 3/);
  assert.match(sequenceStyleSource, /\.local-hero-identity-footer\s*\{[\s\S]*display: grid[\s\S]*width: 100%/);
  assert.match(sequenceStyleSource, /\.local-hero-role,[\s\S]*\.local-hero-hp\s*\{[\s\S]*background: #0b100de8[\s\S]*text-align: center/);
  assert.match(sequenceStyleSource, /\.local-status-panel\s*\{[\s\S]*align-items: stretch[\s\S]*overflow: visible/);
  assert.match(sequenceStyleSource, /\.local-hero-skills\s*\{[\s\S]*flex-direction: column/);
  assert.match(sequenceStyleSource, /\.player-board \{ grid-template-rows: minmax\(100px, 1fr\) auto minmax\(70px, \.35fr\); \}/, "mobile board gives less unused space below the side opponents");
  assert.match(sequenceStyleSource, /\.player-hero-card \.player-square-target \{ padding-inline: 0; padding-right: 0; \}/, "mobile opponent names can use the width reserved from the desktop info button");
  assert.match(sequenceStyleSource, /\.player-square-target strong \{ display: block; width: calc\(100% \+ 4px\); max-width: calc\(100% \+ 4px\); font-size: clamp\(9px, 2\.75vw, 11px\);/, "mobile opponent names get responsive width and sizing before ellipsis");
  assert.match(sequenceStyleSource, /--top-seat-y: clamp\([\s\S]*--side-seat-y: clamp\([\s\S]*--opponent-seat-x: clamp\(/, "opponent seats use shared responsive position variables");
  assert.match(sequenceStyleSource, /player-square-1 \{[\s\S]*left: var\(--opponent-seat-x\);[\s\S]*top: var\(--side-seat-y\)/, "left opponent uses the shared side seat");
  assert.match(sequenceStyleSource, /player-square-2 \{[\s\S]*left: 50%;[\s\S]*top: var\(--top-seat-y\)/, "top opponent remains centred");
  assert.match(sequenceStyleSource, /player-square-3 \{[\s\S]*right: var\(--opponent-seat-x\);[\s\S]*top: var\(--side-seat-y\)/, "right opponent mirrors the left seat");
  assert.match(sequenceStyleSource, /\.game-shell \.play-center \{[\s\S]*top: clamp\(290px, 66%, 520px\)/, "nonvisual discard flights keep their lower-middle anchor");
  assert.match(sequenceStyleSource, /\.game-shell \.play-center > \.draw-stack,[\s\S]*?\.game-shell \.play-center > \.discard-stack \{[^}]*width: 1px;[^}]*height: 1px;[^}]*opacity: 0;[^}]*pointer-events: none;/, "Deck/Discard geometry targets are tiny, invisible and noninteractive");
  assert.match(opponentPlayerCardSource, /className="opponent-equipment-summary"[\s\S]*\{equipmentSummary\}/, "opponent equipment is summarized by its public slots");
  assert.match(opponentPlayerCardSource, /className="opponent-equipment-slot is-empty" data-slot=\{key\} data-player-equipment-slot-owner=\{player\.id\} data-occupied="false" aria-hidden="true"/, "empty public Equipment positions keep a real owner-slot anchor without rendering fake equipped art");
  assert.match(opponentPlayerCardSource, /className="opponent-equipment-indicator" data-slot=\{key\} data-equipment-id=\{equipment\.id\} data-card-kind=\{equipment\.kind\} role="img"/, "equipment indicators retain the projected physical card identity and slot");
  assert.match(opponentPlayerCardSource, /function OpponentEquipmentGlyph/, "each equipment slot has its own compact visual glyph");
  assert.match(sequenceStyleSource, /UX2 §10\.8\.2\.2 H2-G1[\s\S]*?\.game-shell \.player-board \.opponent-status-equipment-strip\s*\{[\s\S]*?flex: 0 0 20px[\s\S]*?data-seat-topology="side-column"[\s\S]*?\.opponent-status-equipment-strip\s*\{[\s\S]*?flex-basis: 18px/, "the final seat rules use a compact shared HP/equipment band at both top and side seats");
  assert.match(sequenceStyleSource, /\.opponent-seat-inspect-button\s*\{[\s\S]*?height: 44px[\s\S]*?background: transparent[\s\S]*?pointer-events: auto/, "target selection keeps a transparent 44px name-band Inspector hit target without a painted icon");
  assert.match(sequenceStyleSource, /\.opponent-hero-card\.is-targeting-with-seat-inspector \.opponent-hero-target\s*\{[\s\S]*?inset: 0 0 var\(--opponent-seat-inspect-portrait-reserve, 24px\)/, "legal portrait target ends before the independent Inspector hit region");
  assert.match(sequenceStyleSource, /\.opponent-player-card\s*\{\s*--opponent-seat-inspect-portrait-reserve: 26px/, "side-column Inspect geometry accounts for its measured 18px status band");
  assert.match(sequenceStyleSource, /\.opponent-judgement-status[\s\S]*\.opponent-judgement-indicators[\s\S]*display: flex/, "Judgement markers use the shared status band");
  assert.match(sequenceStyleSource, /@container opponent-status \(max-width: 82px\)[\s\S]*\.opponent-judgement-overflow \{ display: grid; \}/, "narrow Seats retain a bounded count summary");
  assert.match(gameRoomSource, /const \[expandedOpponentId, setExpandedOpponentId\] = useOpponentInspectionState\(\)/, "GameRoom calls the local Inspector state hook at its original state slot");
  assert.match(opponentPlayerCardSource, /targetSelectionActive \? onTarget\(trigger\) : onInspect\(trigger\)/, "target selection takes priority over inspection while inspection retains its opener for focus return");
  // Inspect placement, projected public details, and concealed-hand redaction are behavior-tested in tests/browser/opponent-inspect-hero-focus.spec.mjs.
  // The seat Hero-info click behavior is also tested in tests/browser/opponent-inspect-hero-focus.spec.mjs.
  assert.match(sequenceStyleSource, /\.opponent-inspection-card \{[\s\S]*aspect-ratio: 2 \/ 3;/, "expanded public cards preserve aspect ratio");
  assert.match(sequenceStyleSource, /\.opponent-inspection-card-row \{[\s\S]*flex-wrap: wrap;/, "expanded public cards wrap instead of overlapping");

  const switched = normalizeRoomData({ ...payload, code: "DOCK2", meId: "p3", myRole: "Loyalist", myHand: [card("switched-hand", "Dodge")], actionPlayerId: "p3", currentAction: { ...payload.currentAction, actorId: "p3" } });
  assert.ok(switched);
  const switchedHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: switched, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.equal((switchedHtml.match(/class="player-square opponent-player-card/g) ?? []).length, 3, "switching the controlled seat keeps three opponents on the board");
  assert.match(switchedHtml, /data-hero-id="zhang-fei"/);
  assert.match(switchedHtml, /class="local-hero-identity-footer"[\s\S]*class="local-hero-role" aria-label="Role: Loyalist">Loyalist<\/span>/, "TEST SWITCH updates the private role footer for the controlled viewer");
  assert.match(switchedHtml, /Dodge/);
});

test("Zhou Yu renders Sowing Distrust from its projected semantic capability", () => {
  assert.deepEqual(HERO_SKILL_EFFECT_IDS["zhou-yu"], {
    Heroic: ["zhou_yu_yingzi"],
    "Sowing Distrust": ["zhou_yu_fanjian"],
  });

  const fanjianOption = {
    effectId: "zhou_yu_fanjian",
    label: "Sowing Distrust",
    selection: { type: "target", targetIds: ["p2"], min: 1, max: 1 },
  };
  const payload = {
    code: "FANJIAN-UI", status: "playing", maxPlayers: 4, isHost: true, isTestController: true,
    meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "ZHOU YU", seat: 0, hero: "zhou-yu", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "OPPONENT", seat: 1, hero: "sun-quan", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 2, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [card("zhou-yu-hand", "Attack")], turnSeat: 0, phase: "play", deckCount: 20, discardTop: null,
    log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play cards", isMyAction: true,
    currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards", legalActions: ["play_card", "trigger"], triggerOptions: [fanjianOption] },
    pendingAttack: null, pendingGreenDragon: null, pendingRockCleaving: null, pendingFrostSword: null, pendingDuel: null,
    pendingGroup: null, pendingNegation: null, pendingHarvest: null, pendingTargetCard: null, pendingBorrowedSword: null, pendingDying: null,
  };
  const room = normalizeRoomData(payload);
  assert.ok(room);
  const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(html, />Heroic<\/button>/, "metadata-backed Heroic remains rendered");
  const fanjianButton = html.match(/<button[^>]*aria-label="Sowing Distrust"[^>]*>Sowing Distrust<\/button>/)?.[0];
  assert.ok(fanjianButton, "metadata-backed Sowing Distrust is rendered");
  assert.doesNotMatch(fanjianButton, /disabled=""/, "Sowing Distrust is enabled when zhou_yu_fanjian is projected");
  assert.match(html, /data-player-anchor="p2"/, "the projected eligible opponent is rendered");
  assert.match(gameRoomSource, /activeSkillTargetMode && activeSkillTargetIds\.includes\(player\.id\)/, "activated semantic target skills make projected opponents selectable across phases");
  assert.match(gameRoomSource, /activeSkillDraftController\.toggleTarget\(playerId\)/,
    "GameRoom delegates target selection to the active skill draft owner");
  assert.match(activeSkillDraftSource, /togglePrecommitDraftTarget\(state, activeSkillScope, targetId, activeSkillTargetIds, activeSkillTargetMax\)/,
    "the active skill controller uses the shared scoped toggle with projected eligibility");
  assert.match(gameRoomSource, /onAction\("trigger", submission\)/, "active skills use the generic trigger action");
  assert.match(activeSkillDraftSource, /const targetIds = state\.targetIds\.filter\(\(id\) => selection\.targetIds\.includes\(id\)\)/,
    "the active skill submission preserves the selected order while filtering to projected target IDs");
  assert.match(activeSkillDraftSource, /return \{ providerId: effectId, cardIds, \.\.\.\(targetIds\.length > 1 \? \{ targetIds \}/,
    "the generic trigger payload carries the provider and ordered target selection");

  const unavailableRoom = normalizeRoomData({ ...payload, code: "FANJIAN-UI-OFF", currentAction: { ...payload.currentAction, triggerOptions: [] } });
  assert.ok(unavailableRoom);
  const unavailableHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: unavailableRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  const unavailableButton = unavailableHtml.match(/<button[^>]*aria-label="Sowing Distrust"[^>]*>Sowing Distrust<\/button>/)?.[0];
  assert.ok(unavailableButton, "Sowing Distrust remains visible when unavailable");
  assert.match(unavailableButton, /disabled=""/, "Sowing Distrust is disabled without its projected capability");
});

test("normalized malformed and unknown response states render safely", () => {
  const room = normalizeRoomData({
    code: "SAFE1", status: "playing", maxPlayers: 4, isHost: true, isTestController: false, meId: "p1", myRole: "Lord", myHeroOptions: null,
    players: [{ id: "p1", name: "ME", seat: 0, hero: "simayi", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 1, equipmentCards: null, judgementCards: [null, { ...card("played-heart", "Dodge"), suit: "♥", rank: "2" }, { ...card("played-diamond", "Peach"), suit: "♦", rank: "3" }, { ...card("played-spade", "Dodge"), suit: "♠", rank: "4" }, { ...card("played-club", "Peach"), suit: "♣", rank: "5" }], attackRange: 1, distance: null, isHost: true, role: "Lord" }, null],
    myHand: [card("hand"), { ...card("red-hand"), suit: "♥" }], turnSeat: 0, phase: "play", deckCount: 40, discardTop: null, log: null,
    timeline: [null, { type: "card", card: null }, { type: "message", message: "Safe" }],
    pendingAttack: null, pendingGreenDragon: { kind: "green_dragon", sourceId: "p1" }, pendingRockCleaving: null, pendingFrostSword: null, pendingDuel: null,
    pendingGroup: null, pendingNegation: null, pendingHarvest: { kind: "harvest", revealed: [null, card("revealed")], choices: null }, pendingTargetCard: null, pendingDying: null,
  });
  assert.ok(room);
  const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(html, /aria-label="System menu"/);
  assert.doesNotMatch(html, /class="game-exit"/);
  assert.match(html, /class="local-player-dock\s*"/);
  assert.match(html, /aria-label="Explain Sima Yi"/);
  assert.doesNotMatch(html, />Necromancy<\/em>/);
  const heroInfoHtml = renderToStaticMarkup(React.createElement(HeroInfoDialog, { hero: { id: "simayi", name: "Sima Yi", faction: "Wei", hp: 3, skills: [{ name: "Retaliation", description: "After you take damage, you may obtain 1 card from the character that inflicted the damage." }, { name: "Necromancy", description: "After a Judgement card is flipped, you may discard 1 card from your hand. The discarded card then becomes the new Judgement card." }], ability: "After you take damage, you may obtain 1 card from the character that inflicted the damage." }, onClose: () => {} }));
  assert.match(heroInfoHtml, />Retaliation<\/strong>/);
  assert.match(heroInfoHtml, />Necromancy<\/strong>/);
  assert.match(heroInfoHtml, /After a Judgement card is flipped/);
  const ganglieInfoHtml = renderToStaticMarkup(React.createElement(HeroInfoDialog, { hero: { id: "xiahou-dun", name: "Xiahou Dun", faction: "Wei", hp: 4, skill: "Stauchness", ability: "After you take damage, you may enter Judgement phase, if the Judgement card does not belong to [Heart], the source of damage must choose between: ①discard 2 hand cards; ②take 1 damage from you." }, onClose: () => {} }));
  assert.match(ganglieInfoHtml, />Stauchness<\/strong>/);
  assert.match(ganglieInfoHtml, /source of damage must choose between/);
  assert.match(ganglieInfoHtml, /①discard 2 hand cards/);
  const choiceSelection = { type: "choice", choices: [{ id: "discard_two", label: "Discard exactly 2 cards from your hand" }, { id: "take_damage", label: "Take 1 damage from Xiahou Dun" }], eligibleHandKeys: ["hand:0", "hand:1"], cardCountByChoice: { discard_two: 2 } };
  const ganglieHand = [{ ...card("ganglie-dodge", "Dodge"), suit: "♠", rank: "7" }, { ...card("ganglie-peach", "Peach"), suit: "♥", rank: "Q" }];
  const ganglieChoiceHtml = renderToStaticMarkup(React.createElement(MandatoryChoiceDialog, { option: { effectId: "xiahou_dun_ganglie", label: "Stauchness", description: "The Judgement is not a Heart. Choose one: discard exactly 2 cards from your hand, or take 1 damage from Xiahou Dun. Equipment and Judgement Zone cards cannot be discarded for this choice.", allowDecline: false, selection: choiceSelection }, selection: choiceSelection, hand: ganglieHand, selectedChoice: "", selectedKeys: [], disabled: false, error: "", onChoice: () => {}, onToggle: () => {}, onConfirm: () => {} }));
  assert.match(ganglieChoiceHtml, /class="battlefield-choice-stage game-event-stage harvest-choice-stage stauchness-choice-stage"/);
  assert.match(ganglieChoiceHtml, />STAUCHNESS<\/b>/);
  assert.match(ganglieChoiceHtml, />Choose one\.<\/span>/);
  assert.doesNotMatch(ganglieChoiceHtml, /The Judgement is not a Heart|Equipment and Judgement Zone cards cannot/);
  assert.match(ganglieChoiceHtml, />Discard 2 Hand cards<\/button>/);
  assert.match(ganglieChoiceHtml, /Take 1 damage from Xiahou Dun/);
  assert.match(ganglieChoiceHtml, /aria-label="Confirm Stauchness choice"[^>]*>Confirm<\/button>/);
  assert.doesNotMatch(ganglieChoiceHtml, />Confirm choice<\/button>|>Skip<\/button>|>Cancel<\/button>/);
  assert.doesNotMatch(ganglieChoiceHtml, /Hand cards only\.|Swipe to see all hand cards|stauchness-choice-card-row/);
  const takeDamageOnlySelection = { type: "choice", choices: [{ id: "take_damage", label: "Take 1 damage from Xiahou Dun" }], eligibleHandKeys: [] };
  const takeDamageOnlyHtml = renderToStaticMarkup(React.createElement(MandatoryChoiceDialog, {
    option: { effectId: "xiahou_dun_ganglie", label: "Stauchness", description: "The Judgement is not a Heart. Choose one.", allowDecline: false, selection: takeDamageOnlySelection },
    selection: takeDamageOnlySelection, hand: [], selectedChoice: "", selectedKeys: [], disabled: false, error: "", onChoice: () => {}, onToggle: () => {}, onConfirm: () => {},
  }));
  assert.match(takeDamageOnlyHtml, />Take 1 damage from Xiahou Dun<\/button>/);
  assert.doesNotMatch(takeDamageOnlyHtml, /Discard 2 Hand cards/);
  assert.match(takeDamageOnlyHtml, /aria-label="Confirm Stauchness choice"[^>]*disabled[^>]*>Confirm<\/button>/);
  const ganglieDiscardChoiceHtml = renderToStaticMarkup(React.createElement(MandatoryChoiceDialog, {
    option: { effectId: "xiahou_dun_ganglie", label: "Stauchness", description: "The Judgement is not a Heart. Choose one: discard exactly 2 cards from your hand, or take 1 damage from Xiahou Dun. Equipment and Judgement Zone cards cannot be discarded for this choice.", allowDecline: false, selection: choiceSelection }, selection: choiceSelection, hand: ganglieHand, selectedChoice: "discard_two", selectedKeys: ["hand:0", "hand:1"], disabled: false, error: "",
    onChoice: () => {}, onToggle: () => {}, onConfirm: () => {},
  }));
  assert.doesNotMatch(ganglieDiscardChoiceHtml, /stauchness-choice-card-row|Hand cards only\.|Swipe to see all hand cards/);
  assert.doesNotMatch(ganglieDiscardChoiceHtml, />Dodge<|>Peach<|ganglie-dodge|ganglie-peach/,
    "the Stauchness dialog does not duplicate or expose private Hand faces");
  assert.match(ganglieDiscardChoiceHtml, /2 \/ 2 selected/);
  assert.match(ganglieDiscardChoiceHtml, /aria-label="Confirm Stauchness card choice"[^>]*>Confirm<\/button>/);
  assert.doesNotMatch(ganglieDiscardChoiceHtml, /Hidden hand card|concealed-card|>\?<\/span>/);
  assert.match(html, /Attack/);
  assert.match(html, /class="game-card attack black-suit/);
  assert.match(html, /class="game-card attack red-suit/);
  assert.equal((html.match(/class="local-zone-card red-suit/g) ?? []).length, 2);
  assert.equal((html.match(/class="local-zone-card black-suit/g) ?? []).length, 2);
  assert.doesNotMatch(html, /Cannot read properties of null/);
  const waitingRoom = normalizeRoomData({
    code: "SAFE2", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [{ id: "p1", name: "ME", seat: 0, hero: "zhang-fei", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" }],
    myHand: [], turnSeat: 0, phase: "response", deckCount: 0, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Waiting", isMyAction: true,
    pendingAttack: null, pendingGreenDragon: null, pendingRockCleaving: null, pendingFrostSword: null, pendingDuel: null, pendingGroup: null, pendingNegation: null, pendingHarvest: null, pendingTargetCard: null, pendingDying: null,
  });
  assert.ok(waitingRoom);
  const waitingHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: waitingRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(waitingHtml, /class="play-center" aria-hidden="true"><div class="draw-stack" data-draw-anchor="true"><\/div><div class="discard-stack" data-discard-anchor="true"><\/div><\/div>/, "an empty discard pile retains only its nonvisual flight anchor");
  assert.doesNotMatch(waitingHtml, /Skip · take 1 damage/);
  assert.match(waitingHtml, /Waiting for the latest response state/);

  const longdanPlayRoom = normalizeRoomData({
    code: "SAFE-LONGDAN-PLAY", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [{ id: "p1", name: "ME", seat: 0, hero: "zhao-yun", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 2, equipmentCards: [card("weapon", "BlueSteelSword")], judgementCards: [], attackRange: 2, distance: null, isHost: true, role: "Lord" }],
    myHand: [card("longdan-dodge", "Dodge"), card("longdan-attack", "Attack")], turnSeat: 0, phase: "play", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play cards", isMyAction: true,
    currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards", legalActions: ["play_card"], canDeclareAttack: true, playPhaseActions: [{ cardId: "longdan-dodge", canPlayAs: "attack" }] },
  });
  const longdanPlayHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: longdanPlayRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(longdanPlayHtml, />Braveheart<\/button>/);
  assert.match(longdanPlayHtml, /class="game-card dodge black-suit/);

  const longdanResponseRoom = normalizeRoomData({
    code: "SAFE-LONGDAN-RESPONSE", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [{ id: "p1", name: "ME", seat: 0, hero: "zhao-yun", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 2, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" }],
    myHand: [card("longdan-response-attack", "Attack"), card("longdan-response-dodge", "Dodge")], turnSeat: null, phase: "response", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Dodge or take damage", isMyAction: true,
    pending: { kind: "response" }, currentAction: { version: 3, kind: "response", actorId: "p1", deadline: 0, reason: "Dodge or take damage", legalActions: ["respond", "decline_response"], requirement: "dodge", options: [{ providerId: "card", satisfies: "dodge", activation: "implicit", label: "Play Dodge", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["longdan-response-dodge"] } }, { providerId: "zhao_yun_attack_as_dodge", satisfies: "dodge", activation: "explicit", label: "Use Braveheart as Dodge", playedAs: "dodge", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["longdan-response-attack"] } }] },
  });
  const longdanResponseHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: longdanResponseRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(longdanResponseHtml, />Braveheart<\/button>/);
  assert.doesNotMatch(longdanResponseHtml, /Use Braveheart as Dodge/);
  assert.match(longdanResponseHtml, />Confirm<\/button>/, "response providers use one generic confirmation control");
  assert.match(longdanResponseHtml, />Skip<\/button>/, "response decline remains available");
  assert.doesNotMatch(longdanResponseHtml, />Play Dodge<\/button>/, "the physical response is selected from the hand");

  const zhenResponseRoom = normalizeRoomData({
    code: "SAFE-ZHEN-RESPONSE", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [{ id: "p1", name: "ME", seat: 0, hero: "zhen-ji", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 2, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" }],
    myHand: [{ ...card("zhen-black", "Dodge"), suit: "♠" }, { ...card("zhen-red", "Dodge"), suit: "♥" }], turnSeat: null, phase: "response", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Dodge or take damage", isMyAction: true,
    pending: { kind: "response" }, currentAction: { version: 3, kind: "response", actorId: "p1", deadline: 0, reason: "Dodge or take damage", legalActions: ["respond", "decline_response"], requirement: "dodge", options: [{ providerId: "card", satisfies: "dodge", activation: "implicit", label: "Play Dodge", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["zhen-black", "zhen-red"] } }, { providerId: "zhen_ji_black_card_dodge", satisfies: "dodge", activation: "explicit", label: "Use Empress Dowager as Dodge", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["zhen-black"] } }] },
  });
  const zhenResponseHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: zhenResponseRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  const empressButton = zhenResponseHtml.match(/<button[^>]*aria-label="Empress Dowager"[^>]*>Empress Dowager<\/button>/)?.[0];
  assert.ok(empressButton, "Empress Dowager remains visible in the Skills panel");
  assert.doesNotMatch(empressButton, /disabled=""/, "Empress Dowager is enabled from its projected response option");
  assert.match(zhenResponseHtml, />Confirm<\/button>/, "Zhen Ji's response waits for a card selection before confirming");
  assert.match(zhenResponseHtml, />Skip<\/button>/, "Zhen Ji can decline the Dodge response");
  assert.doesNotMatch(zhenResponseHtml, /Use Empress Dowager as Dodge|>Play Dodge<\/button>/, "provider activation is not duplicated in the response footer");
  assert.deepEqual(HERO_SKILL_RESPONSE_IDS["cao-cao"].Entourage, ["cao_cao_hujia"]);
  assert.deepEqual(HERO_SKILL_RESPONSE_IDS["liu-bei"].Influencing, ["liu_bei_jijiang"]);
  assert.deepEqual(HERO_SKILL_RESPONSE_IDS["guan-yu"]["God of War"], ["guan_yu_red_card_attack"]);
  assert.deepEqual(HERO_SKILL_RESPONSE_IDS["zhao-yun"].Braveheart, ["zhao_yun_dodge_as_attack", "zhao_yun_attack_as_dodge"]);
  assert.deepEqual(HERO_SKILL_RESPONSE_IDS["zhen-ji"]["Empress Dowager"], ["zhen_ji_black_card_dodge"]);
  assert.match(gameRoomSource, /responseDraft\.toggleExplicitProvider\(responseOption\.providerId\)/);

  const luoshenPayload = {
    code: "SAFE-LUOSHEN-BUSY", status: "playing", maxPlayers: 4, isHost: false, isTestController: true, meId: "p1", myRole: "Rebel", myHeroOptions: [],
    players: [{ id: "p1", name: "Zhen Ji", seat: 0, hero: "zhen-ji", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: false, role: "Rebel" }],
    myHand: [], turnSeat: 0, phase: "response", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Choose whether to use Godess of Luo River", isMyAction: true,
    pending: { kind: "trigger" }, currentAction: { version: 3, kind: "trigger", actorId: "p1", deadline: 0, reason: "Choose whether to use Godess of Luo River", legalActions: ["trigger", "decline_trigger"], triggerEvent: "turn_start", triggerOptions: [{ effectId: "zhen_ji_luoshen", label: "Godess of Luo River", selection: null }], declineAction: "decline_trigger" },
    pendingAttack: null, pendingGreenDragon: null, pendingRockCleaving: null, pendingFrostSword: null, pendingDuel: null, pendingGroup: null, pendingNegation: null, pendingHarvest: null, pendingTargetCard: null, pendingBorrowedSword: null, pendingDying: null,
  };
  const luoshenRoom = normalizeRoomData(luoshenPayload);
  const luoshenReadyHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: luoshenRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  const luoshenButton = luoshenReadyHtml.match(/<button[^>]*aria-label="Godess of Luo River"[^>]*>Godess of Luo River<\/button>/)?.[0];
  assert.ok(luoshenButton, "Godess of Luo River remains in the Skills panel");
  assert.doesNotMatch(luoshenButton, /disabled=""/, "a legal turn trigger enables its Skills panel button");
  assert.doesNotMatch(luoshenReadyHtml, />Use Godess of Luo River<\/button>/);
  assert.match(luoshenReadyHtml, />Skip<\/button>/);
  const luoshenBusyHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: luoshenRoom, busy: true, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(luoshenBusyHtml, /<button[^>]*disabled=""[^>]*>Godess of Luo River<\/button>/);
  assert.match(luoshenBusyHtml, /<button[^>]*disabled=""[^>]*>Skip<\/button>/);
  assertNoTransientBusyGuidance(luoshenBusyHtml);

  const pickerRoom = normalizeRoomData({
    code: "SAFE-PICKER", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "ME", seat: 0, hero: "zhang-fei", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "TARGET", seat: 1, hero: "guan-yu", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 4, equipmentCards: [card("armor", "NioShield")], judgementCards: [card("lightning", "Lightning")], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [], turnSeat: null, phase: "response", deckCount: 0, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p1", actionReason: "Use Frost Sword", isMyAction: true,
    pending: { kind: "trigger" }, currentAction: { version: 3, kind: "trigger", actorId: "p1", deadline: 0, reason: "Use Frost Sword", legalActions: ["trigger", "decline_trigger"], triggerEvent: "damage_about_to_apply", triggerOptions: [{ effectId: "frost_sword_damage_about_to_apply", label: "Use Frost Sword", selection: { type: "target_cards", targetId: "p2", min: 2, max: 2, eligibleKeys: ["hand:3", "hand:0", "hand:1", "hand:2", "armor"] } }], declineAction: "decline_trigger" },
    pendingAttack: null, pendingGreenDragon: null, pendingRockCleaving: null, pendingFrostSword: null, pendingDuel: null, pendingGroup: null, pendingNegation: null, pendingHarvest: null, pendingTargetCard: null, pendingBorrowedSword: null, pendingDying: null,
  });
  const pickerHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: pickerRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(pickerHtml, /data-trigger-target-pool="true"[^>]*data-target-card-pool-layout="central"/);
  assert.match(pickerHtml, /card-pool-panel--compact-density/, "Frost opts into the existing shared compact pool density");
  assert.match(pickerHtml, /card-pool-panel--compact-control-surfaces/, "only the Frost pool opts into the reduced painted tab and action surfaces");
  assert.match(pickerHtml, /card-pool-decision-footer--compact-control-surfaces/);
  assert.match(globalStyleSource, /public-card-effect-frame-title\.is-compact-single-line\{[^}]*font-size:clamp\(10px,3vw,12px\)[^}]*white-space:nowrap[^}]*overflow-wrap:normal/);
  assert.match(pickerHtml, /class="card-pool-panel__title">FROST SWORD<\/b>/);
  assert.match(pickerHtml, /class="card-pool-panel__instruction">Choose 2 cards to discard<\/span>/);
  assert.deepEqual([...pickerHtml.matchAll(/role="tab"[^>]*aria-label="([^"]+)"/g)].map((match) => match[1]), ["Hand (4), 0 selected", "Equipment (1), 0 selected"], "only server-authorized populated zones become tabs and stable multi-select tabs expose their counts");
  assert.equal((pickerHtml.match(/aria-label="Choose hidden Hand position \d+"/g) ?? []).length, 4, "opaque Hand positions retain their original server indices");
  assert.doesNotMatch(pickerHtml, /data-public-card-id="armor"/, "inactive Equipment is not duplicated below the Hand row");
  assert.doesNotMatch(pickerHtml, /data-public-card-id="lightning"|Judgement \(/, "Frost Sword does not expose a Judgement choice");
  assert.match(pickerHtml, /Use Frost Sword, or Skip\./, "the trigger Console does not duplicate the Use prefix");
  assert.doesNotMatch(pickerHtml, /target-card-picker-overlay|target-card-picker-panel--zones|card-pool-decision-footer__cancel/);
  assert.match(pickerHtml, /aria-label="Confirm Frost Sword selection"[^>]*disabled=""[^>]*>Confirm<\/button>/);
  assert.match(pickerHtml, /aria-label="Skip Frost Sword"[^>]*>Skip<\/button>/);

  const selectedCompactFrostHtml = renderToStaticMarkup(React.createElement(CardPoolPanel, {
    mode: "actor-target-select",
    title: "FROST SWORD",
    instruction: "Choose 2 cards to discard",
    accessibilityLabel: "Frost Sword target card selection",
    publicTarget: { handCount: 1, equipmentCards: [card("compact-armor", "NioShield")], judgementCards: [] },
    zones: [
      { id: "hand", title: "HAND 1", accessibleName: "Hand, 1 card", choices: [{ type: "concealed-position", opaqueKey: "hand:0", accessibleLabel: "Hidden Hand position 1", position: 0, state: "selected" }] },
      { id: "equipment", title: "EQUIPMENT", accessibleName: "Equipment", choices: [{ type: "public-card", eligibleKey: "compact-armor", publicCardFace: card("compact-armor", "NioShield"), cardName: "Nio Shield", accessibleLabel: "Equipment: Nio Shield", state: "selected" }] },
    ],
    compactDensity: true,
    compactControlSurfaces: true,
    compactSelectionCount: "2/2",
    stableMultiSelectTabs: true,
    selectionCount: "2 / 2 selected",
    confirmAccessibleLabel: "Confirm Frost Sword selection",
    skipAction: { accessibleLabel: "Skip Frost Sword", disabled: false, onClick: () => {} },
    disabled: false,
    confirmDisabled: false,
    onToggle: () => {},
    onConfirm: () => {},
    onInfo: () => {},
  }));
  assert.match(selectedCompactFrostHtml, /card-pool-panel--compact-density/, "selected Hand and Equipment remain in the shared compact pool");
  assert.match(selectedCompactFrostHtml, /card-pool-panel--compact-control-surfaces/);
  assert.match(selectedCompactFrostHtml, /aria-label="2 \/ 2 selected"[^>]*>2\/2<\/span>/, "the visual count is explicit while its accessible label stays complete");
  assert.match(selectedCompactFrostHtml, /aria-label="Hand \(1\), 1 selected"/);
  assert.match(selectedCompactFrostHtml, /aria-label="Equipment \(1\), 1 selected"/);
  assert.match(selectedCompactFrostHtml, /data-pool-action="skip"[^>]*>Skip<\/button>/);
  assert.match(selectedCompactFrostHtml, /data-pool-action="confirm"[^>]*>Confirm<\/button>/);
  assert.match(selectedCompactFrostHtml, /card-pool-decision-footer--compact-density/);
  assert.match(selectedCompactFrostHtml, /card-pool-decision-footer--compact-control-surfaces/);
  assert.match(sequenceStyleSource, /card-pool-panel--compact-density \.card-pool-panel__tabs--stable-multi-select \{\s*width: max-content;[^}]*max-width: 100%;/);
  assert.match(sequenceStyleSource, /card-pool-panel--compact-density \.card-pool-panel__tab--stable-multi-select \{[^}]*min-width: 44px;[^}]*min-height: 44px;/s);
  assert.match(sequenceStyleSource, /card-pool-decision-footer--compact-density \.card-pool-decision-footer__pair\[data-action-count="2"\] \{\s*grid-template-columns: repeat\(2, 72px\)/);
  assert.match(sequenceStyleSource, /card-pool-panel--compact-control-surfaces \.card-pool-panel__tab--stable-multi-select \{\s*position: relative;\s*isolation: isolate;/);
  assert.match(sequenceStyleSource, /card-pool-panel--compact-control-surfaces \.card-pool-panel__tab--stable-multi-select::before \{[^}]*inset: 8px 2px;[^}]*pointer-events: none;/s);
  assert.match(sequenceStyleSource, /card-pool-decision-footer--compact-control-surfaces \.card-pool-decision-footer__button::before \{[^}]*inset: 8px 6px;[^}]*pointer-events: none;/s);
  assert.match(sequenceStyleSource, /card-pool-panel--compact-density \.card-pool-panel__tab--stable-multi-select \{[^}]*min-height: 44px;/s,
    "smaller painted tabs preserve the existing full touch target");

  const invalidFrostRoom = {
    ...pickerRoom,
    currentAction: { ...pickerRoom.currentAction, triggerOptions: [{ effectId: "frost_sword_damage_about_to_apply", label: "Use Frost Sword", selection: { type: "target_cards", targetId: "p2", min: 2, max: 2, eligibleKeys: ["hand:0", "not-public"] } }] },
  };
  const invalidFrostHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: invalidFrostRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.doesNotMatch(invalidFrostHtml, /target-card-picker-overlay|target-card-picker-panel--zones|data-trigger-target-pool="true"/, "unsupported Frost Sword proof fails closed instead of restoring the legacy picker");
  const kirinEquipment = [card("mount-a", "FerganaSteed"), card("unrelated-armor", "NioShield"), card("mount-b", "Shadowrunner")];
  const kirinRoom = {
    ...pickerRoom,
    players: pickerRoom.players.map((player) => player.id === "p2"
      ? { ...player, handCount: 3, equipmentCards: kirinEquipment, judgementCards: [card("unrelated-judgement", "Lightning")] }
      : player),
    actionReason: "Use Kirin Bow",
    currentAction: {
      ...pickerRoom.currentAction,
      reason: "Use Kirin Bow",
      triggerOptions: [{ effectId: "kirin_bow_damage_about_to_apply", label: "Use Kirin Bow", selection: { type: "target_cards", targetId: "p2", min: 1, max: 1, eligibleKeys: ["mount-a", "mount-b"] } }],
    },
  };
  const kirinHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: kirinRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(kirinHtml, /data-trigger-target-pool="true"[^>]*data-target-card-pool-layout="central"/);
  assert.match(kirinHtml, /class="[^"]*card-pool-panel--actor-target-select/);
  assert.match(kirinHtml, /class="card-pool-panel__title">KIRIN BOW<\/b>/);
  assert.match(kirinHtml, /class="card-pool-panel__instruction">Choose 1 Mount to discard<\/span>/);
  assert.match(kirinHtml, /data-public-card-id="mount-a"/);
  assert.match(kirinHtml, /data-public-card-id="mount-b"/);
  assert.doesNotMatch(kirinHtml, /compact-control-surfaces/, "Kirin Bow keeps its previously accepted control appearance");
  assert.doesNotMatch(kirinHtml, /data-public-card-id="(?:unrelated-armor|unrelated-judgement)"/);
  assert.deepEqual([...kirinHtml.matchAll(/data-target-card-public-zone="([^"]+)"/g)].map((match) => match[1]), ["equipment"], "the scoped picker has one populated equipment area and no Hand/Judgement zone");
  assert.doesNotMatch(kirinHtml, /target-card-picker-overlay|target-card-picker-panel--zones|card-pool-decision-footer__cancel/);
  assert.match(kirinHtml, /aria-label="Confirm Kirin Bow selection"[^>]*>Confirm<\/button>/);
  assert.match(kirinHtml, /aria-label="Skip Kirin Bow"[^>]*>Skip<\/button>/);
  assert.doesNotMatch(kirinHtml, />Use Kirin Bow<\/button>/, "Kirin Bow keeps its context outside the shared visible action label");

  const invalidKirinRoom = {
    ...kirinRoom,
    currentAction: { ...kirinRoom.currentAction, triggerOptions: [{ effectId: "kirin_bow_damage_about_to_apply", label: "Use Kirin Bow", selection: { type: "target_cards", targetId: "p2", min: 1, max: 1, eligibleKeys: ["hand:0"] } }] },
  };
  const invalidKirinHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: invalidKirinRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.doesNotMatch(invalidKirinHtml, /target-card-picker-overlay|target-card-picker-panel--zones|data-trigger-target-pool="true"/, "inconsistent Kirin authority fails closed without restoring the legacy picker");
  const pickerBusyHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: pickerRoom, busy: true, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(pickerBusyHtml, /<button[^>]*disabled=""[^>]*>Skip<\/button>/);
  assert.match(pickerBusyHtml, /<button[^>]*aria-label="Confirm Frost Sword selection"[^>]*disabled=""[^>]*>Confirm<\/button>/);
  assertNoTransientBusyGuidance(pickerBusyHtml);

  const choicePayload = {
    code: "SAFE-CHOICE", status: "playing", maxPlayers: 4, isHost: false, isTestController: true, meId: "p2", myRole: "Rebel", myHeroOptions: [],
    players: [
      { id: "p1", name: "ATTACKER", seat: 0, hero: "zhang-fei", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "TARGET", seat: 1, hero: "zhen-ji", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 2, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [card("target-hand-0"), card("target-hand-1")], turnSeat: 0, phase: "response", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: false, actionPlayerId: "p2", actionReason: "Choose how to resolve Yin-Yang Swords", isMyAction: true,
    pending: { kind: "trigger" }, currentAction: { version: 3, kind: "trigger", actorId: "p2", deadline: 0, reason: "Choose how to resolve Yin-Yang Swords", legalActions: ["trigger"], triggerEvent: "attack_targeted", triggerOptions: [{ effectId: "yin_yang_swords_attack_targeted", label: "Yin-Yang Swords", allowDecline: false, timeoutChoiceId: "draw", selection: { type: "choice", choices: [{ id: "discard", label: "Discard 1 hand card" }, { id: "draw", label: "Allow attacker to draw 1 card" }], eligibleHandKeys: ["hand:0", "hand:1"] } }] },
    pendingAttack: null, pendingGreenDragon: null, pendingRockCleaving: null, pendingFrostSword: null, pendingDuel: null, pendingGroup: null, pendingNegation: null, pendingHarvest: null, pendingTargetCard: null, pendingBorrowedSword: null, pendingDying: null,
  };
  const choiceRoom = normalizeRoomData(choicePayload);
  const choiceHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: choiceRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(choiceHtml, /class="target-card-picker-panel choice-trigger-panel/);
  assert.match(choiceHtml, /YIN-YANG SWORDS/);
  assert.match(choiceHtml, /Discard 1 hand card/);
  assert.match(choiceHtml, /Allow attacker to draw 1 card/);
  assert.doesNotMatch(choiceHtml, /aria-label="Hidden hand card \d+"/, "hand cards stay hidden until discard is chosen");
  assert.doesNotMatch(choiceHtml, />Yin-Yang Swords<\/button>/, "mandatory choices open without a trigger activation button");
  assert.doesNotMatch(choiceHtml, /Skip/, "mandatory Yin-Yang choice has no Skip action");
  const choiceBusyHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: choiceRoom, busy: true, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(choiceBusyHtml, /<button[^>]*disabled=""[^>]*>Confirm choice<\/button>/);
  assertNoTransientBusyGuidance(choiceBusyHtml);

  const triumphantPayload = normalizeRoomData({ ...choicePayload, meId: "p1", myRole: "Lord", actionPlayerId: "p1", actionReason: "Triumphant", isMyAction: true, currentAction: { ...choicePayload.currentAction, actorId: "p1", reason: "Triumphant", legalActions: ["trigger", "decline_trigger"], triggerOptions: [{ effectId: "hua_xiong_triumphant", label: "Triumphant", allowDecline: true, selection: { type: "choice", choices: [{ id: "recover", label: "Recover 1 HP" }, { id: "draw", label: "Draw 1 card" }], eligibleHandKeys: [] } }], declineAction: "decline_trigger" } });
  const triumphantHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: triumphantPayload, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(triumphantHtml, /Recover 1 HP/);
  assert.match(triumphantHtml, /Draw 1 card/);
  assert.match(triumphantHtml, />Skip<\/button>/);
  assert.doesNotMatch(triumphantHtml, /Keep hand — attacker draws 1 card/);

  const discardChoiceHtml = renderToStaticMarkup(React.createElement(MandatoryChoiceDialog, {
    option: choicePayload.currentAction.triggerOptions[0], selection: choicePayload.currentAction.triggerOptions[0].selection, selectedChoice: "discard", selectedKeys: [], disabled: false, error: "",
    hand: choicePayload.myHand,
    onChoice: () => {}, onToggle: () => {}, onConfirm: () => {},
  }));
  assert.equal((discardChoiceHtml.match(/aria-label="Attack [A-Z0-9]+[♠♥♦♣]"/g) ?? []).length, 2, "mandatory discard choice exposes the actor's private hand cards");
  assert.doesNotMatch(discardChoiceHtml, /Hidden hand card|concealed-card|>\?<\/span>/, "mandatory own-hand choices do not use concealed card backs");
  assert.match(discardChoiceHtml, /aria-label="Confirm Yin-Yang Swords card choice"[^>]*>Confirm<\/button>/);
  assert.doesNotMatch(discardChoiceHtml, />Confirm choice<\/button>/, "actual card selection uses the shared concise Confirm label");

  const noHandRoom = normalizeRoomData({
    ...choicePayload,
    code: "SAFE-CHOICE-NO-HAND",
    players: choicePayload.players.map((player) => player.id === "p2" ? { ...player, handCount: 0 } : player),
    myHand: [],
    currentAction: { ...choicePayload.currentAction, triggerOptions: [{ ...choicePayload.currentAction.triggerOptions[0], selection: { type: "choice", choices: [{ id: "draw", label: "Allow attacker to draw 1 card" }], eligibleHandKeys: [] } }] },
  });
  const noHandHtml = renderToStaticMarkup(React.createElement(renderGameRoom, { room: noHandRoom, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(noHandHtml, /Allow attacker to draw 1 card/);
  assert.doesNotMatch(noHandHtml, /Discard 1 hand card/);
  assert.doesNotMatch(noHandHtml, /Hidden hand card/);
});

test("the implemented Standard hero cards expose their printed English skill metadata", () => {
  const expected = {
    "cao-cao": ["Treachery", "Entourage"],
    simayi: ["Retaliation", "Necromancy"],
    "xiahou-dun": ["Stauchness"],
    "zhang-liao": ["Assault"],
    "xu-chu": ["Bared Bodied"],
    "guo-jia": ["Jealousy of God", "Legacy"],
    "zhen-ji": ["Empress Dowager", "Godess of Luo River"],
    "yue-jin": ["Dauntless"],
    "liu-bei": ["Benevolence", "Influencing"],
    "guan-yu": ["God of War"],
    "zhang-fei": ["Battle Cry"],
    "zhuge-liang": ["Stargazing", "Empty Fortress Strategem"],
    "zhao-yun": ["Braveheart"],
    "ma-chao": ["Horse Riding", "Cavalry"],
    "huang-yueying": ["Cultivation", "Wizardry"],
    "lady-gan": ["Divine Wisdom", "Prudence"],
    "sun-quan": ["Equilibrium", "Deliverance"],
    "gan-ning": ["Ambushment"],
    "lü-meng": ["Composure"],
    "huang-gai": ["Self Sacrifice"],
    "zhou-yu": ["Heroic", "Sowing Distrust"],
    daqiao: ["Captivating", "Deflection"],
    "lu-xun": ["Modesty", "Second Wind"],
    "sun-shangxiang": ["Betrothment", "Daredevil"],
    "hua-tuo": ["First Aid", "Prodigal Healer"],
    "lü-bu": ["Unrivaled"],
    "diao-chan": ["Lust", "Beauty Outshining the Moon"],
    huaxiong: ["Triumphant"],
    "gongsun-zan": ["Militia"],
    "pan-feng": ["Axe of Insanity"],
  };
  for (const [id, names] of Object.entries(expected)) {
    const hero = STANDARD_HEROES.find((candidate) => candidate.id === id);
    assert.ok(hero, `${id} is in the Standard roster`);
    assert.deepEqual(hero.skills.map((skill) => skill.name), names);
    assert.ok(hero.skills.every((skill) => skill.description && !skill.description.includes("metadata pending")), `${id} has printed skill descriptions`);
  }
  const luXun = STANDARD_HEROES.find((hero) => hero.id === "lu-xun");
  assert.deepEqual(luXun?.skills, [
    { name: "Modesty", description: "Passive: You cannot be targeted by [Steal] and [Overindulgence]." },
    { name: "Second Wind", description: "You may draw 1 card when you lose your last hand card." },
  ]);
});

test("a normalized Negation response retains its legal controls", () => {
  const room = normalizeRoomData({
    code: "SAFE3", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [{ id: "p1", name: "ME", seat: 0, hero: "zhang-fei", hp: 3, maxHp: 3, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" }],
    myHand: [card("negation", "Negation")], turnSeat: 0, phase: "response", deckCount: 0, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play Negation or pass", isMyAction: true,
    pendingAttack: null, pendingGreenDragon: null, pendingRockCleaving: null, pendingFrostSword: null, pendingDuel: null, pendingGroup: null,
    pending: { kind: "negation" }, currentAction: { version: 1, kind: "negation", actorId: "p1", deadline: 0, reason: "Play Negation or pass", legalActions: ["respond", "decline_response"] },
    pendingNegation: { kind: "negation", sourceId: "p1", actorId: "p1", effectTargetId: "p1", cardName: "Something Out of Nothing", responseTarget: "Something Out of Nothing's effect on ME", negated: false, deadline: 0 },
    pendingHarvest: null, pendingTargetCard: null, pendingDying: null,
  });
  assert.ok(room?.pendingNegation, "the normalizer must keep a valid public Negation DTO");
  const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(html, /Play Negation/);
  assert.match(html, />Skip<\/button>/);
  assert.doesNotMatch(html, /Waiting for the latest response state/);
});

test("Qixi active-skill activation has a safe empty-selection render contract", () => {
  const selection = normalizeActiveCardSkillSelection({ type: "cards", min: 1, max: 1, eligibleCardIds: ["qixi-black"], targetIds: ["p2"] });
  assert.deepEqual(selection, { min: 1, max: 1, eligibleCardIds: ["qixi-black"], targetIds: ["p2"], targetMin: 1, targetMax: 1 });
  assert.ok(selection);
  assert.deepEqual(buildActiveSkillSubmission("gan_ning_qixi", selection, { revision: "qixi-revision", effectId: "gan_ning_qixi", cardIds: [], targetIds: [] }), { providerId: "gan_ning_qixi", cardIds: [] }, "the zero-selection intermediate state is safe");
  assert.deepEqual(buildActiveSkillSubmission("gan_ning_qixi", selection, { revision: "qixi-revision", effectId: "gan_ning_qixi", cardIds: ["qixi-black"], targetIds: ["p2"] }), { providerId: "gan_ning_qixi", cardIds: ["qixi-black"], targetId: "p2" });

  const room = normalizeRoomData({
    code: "QIXUI", status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "GAN NING", seat: 0, hero: "gan-ning", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "TARGET", seat: 1, hero: "liu-bei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [{ id: "target-weapon", kind: "BlueSteelSword", suit: "♠", rank: "Q" }], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [{ id: "qixi-black", kind: "BorrowedSword", suit: "♣", rank: "K" }], turnSeat: 0, phase: "play", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play cards or finish the Play Phase", isMyAction: true,
    currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards or finish the Play Phase", legalActions: ["trigger"], triggerOptions: [{ effectId: "gan_ning_qixi", label: "Ambushment", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["qixi-black"], targetIds: ["p2"] } }] },
  });
  assert.ok(room);
  const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
  assert.match(html, /aria-label="Ambushment"[^>]*>/, "Ambushment is rendered from the semantic option");
  assert.match(html, /data-hand-card-id="qixi-black"[\s\S]*class="game-card borrowedsword black-suit/, "the legal black hand card is rendered");
  assert.match(html, /data-player-anchor="p2"[\s\S]*aria-label="Inspect TARGET"/, "the legal opponent is rendered for targeting after activation");
  assert.doesNotMatch(html, /Use Ambushment/, "the inactive skill does not render its submit control before activation");
});

test("every card-and-target active hero skill has a valid empty-selection UI contract", () => {
  const activeSkills = [
    { hero: "liu-bei", skill: "Benevolence", effectId: "liu_bei_rende", label: "Benevolence", cardIds: ["rende-card"], targetIds: ["p2"], min: 1, max: 2, targetMin: 1, targetMax: 1 },
    { hero: "gan-ning", skill: "Ambushment", effectId: "gan_ning_qixi", label: "Ambushment", cardIds: ["qixi-card"], targetIds: ["p2"], min: 1, max: 1, targetMin: 1, targetMax: 1 },
    { hero: "diao-chan", skill: "Lust", effectId: "diao_chan_lust", label: "Lust", cardIds: ["lust-card"], targetIds: ["p2", "p3"], min: 1, max: 1, targetMin: 2, targetMax: 2 },
    { hero: "hua-tuo", skill: "Prodigal Healer", effectId: "hua_tuo_prodigal_healer", label: "Prodigal Healer", cardIds: ["hua-card"], targetIds: ["p2"], min: 1, max: 1, targetMin: 1, targetMax: 1 },
    { hero: "sun-shangxiang", skill: "Betrothment", effectId: "sun_shangxiang_betrothment", label: "Betrothment", cardIds: ["sun-card-a", "sun-card-b"], targetIds: ["p2"], min: 2, max: 2, targetMin: 1, targetMax: 1 },
  ];

  for (const activeSkill of activeSkills) {
    const selection = normalizeActiveCardSkillSelection({
      type: "cards", min: activeSkill.min, max: activeSkill.max,
      eligibleCardIds: activeSkill.cardIds, targetIds: activeSkill.targetIds,
      targetMin: activeSkill.targetMin, targetMax: activeSkill.targetMax,
    });
    assert.ok(selection, `${activeSkill.effectId} has a normalized selection`);
    assert.deepEqual(buildActiveSkillSubmission(activeSkill.effectId, selection, { revision: "empty", effectId: activeSkill.effectId, cardIds: [], targetIds: [] }), { providerId: activeSkill.effectId, cardIds: [] }, `${activeSkill.effectId} does not require a card or target during activation`);

    const room = normalizeRoomData({
      code: `ACTIVE-${activeSkill.effectId}`, status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
      players: [
        { id: "p1", name: "ACTIVE HERO", seat: 0, hero: activeSkill.hero, hp: 4, maxHp: 4, alive: true, connected: true, handCount: activeSkill.cardIds.length, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
        { id: "p2", name: "TARGET ONE", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
        { id: "p3", name: "TARGET TWO", seat: 2, hero: "sun-quan", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
      ],
      myHand: activeSkill.cardIds.map((id, index) => card(id, index % 2 ? "Dodge" : "Attack")), turnSeat: 0, phase: "play", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play cards or use a hero skill", isMyAction: true,
      currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards or use a hero skill", legalActions: ["trigger"], triggerOptions: [{ effectId: activeSkill.effectId, label: activeSkill.label, selection: { type: "cards", min: activeSkill.min, max: activeSkill.max, eligibleCardIds: activeSkill.cardIds, targetIds: activeSkill.targetIds, targetMin: activeSkill.targetMin, targetMax: activeSkill.targetMax } }] },
    });
    assert.ok(room, `${activeSkill.effectId} room normalizes`);
    const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
    assert.match(html, new RegExp(`aria-label="${activeSkill.skill}"`), `${activeSkill.effectId} skill button renders`);
    assert.match(html, new RegExp(`data-hand-card-id="${activeSkill.cardIds[0]}"`), `${activeSkill.effectId} eligible card renders`);
    assert.match(html, /data-player-anchor="p2"/, `${activeSkill.effectId} target board renders`);
    assert.doesNotMatch(html, /GAME SCREEN ERROR|Previous game data is no longer compatible/, `${activeSkill.effectId} does not render recovery UI`);
  }

  assert.match(gameRoomSource, /const activeEventBlocksActions = presentationEventBlocksActions\(activeEvent, queuedPublicH4EventIds\)/,
    "only validated queued H4 messages receive the shared non-blocking presentation rule");
  assert.match(gameRoomSource, /activeEvent: Boolean\(activeEventBlocksActions && !activeEquipmentArrivalEventId\)/,
    "a committed Equipment arrival remains exempt while other public event animations remain busy");
  assert.match(gameRoomSource, /const presentationBusy = Object\.values\(presentationBusyCauses\)\.some\(Boolean\)/,
    "all explicit presentation busy causes still compose into one status");
  assert.match(activeSkillDraftSource, /const activeSkillDraft = precommitDraftForScope\(selectionState, activeSkillScope\)/,
    "active-skill draft is consumed only inside its complete current scope");
  assert.match(activeSkillDraftSource, /const activeSkillSelectedTargetIds = activeSkillDraft[\s\S]*?activeSkillDraft\.targetIds\.filter\(\(id\) => activeSkillTargetIds\.includes\(id\)\)/,
    "active target drafts remain restricted to the projected eligible target IDs");

  for (const conversion of [
    { hero: "guan-yu", skill: "God of War", cardId: "wusheng-card", canPlayAs: "attack" },
    { hero: "zhao-yun", skill: "Braveheart", cardId: "longdan-card", canPlayAs: "attack" },
  ]) {
    const room = normalizeRoomData({
      code: `CONVERSION-${conversion.hero}`, status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
      players: [{ id: "p1", name: "CONVERSION HERO", seat: 0, hero: conversion.hero, hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" }, { id: "p2", name: "TARGET", seat: 1, hero: "liu-bei", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" }],
      myHand: [card(conversion.cardId, "Dodge")], turnSeat: 0, phase: "play", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play cards", isMyAction: true,
      currentAction: { version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards", legalActions: ["play_card"], canDeclareAttack: true, playPhaseActions: [{ cardId: conversion.cardId, canPlayAs: conversion.canPlayAs }] },
    });
    const html = renderToStaticMarkup(React.createElement(renderGameRoom, { room, busy: false, error: "", onAction: async () => true, onLeave: () => {} }));
    assert.match(html, new RegExp(`aria-label="${conversion.skill}"`), `${conversion.hero} conversion skill renders`);
    assert.match(html, new RegExp(`data-hand-card-id="${conversion.cardId}"`), `${conversion.hero} conversion card renders`);
    assert.doesNotMatch(html, /GAME SCREEN ERROR|Previous game data is no longer compatible/);
  }
});

test("play-target CurrentAction normalization keeps bounded verdicts only during legal play turns", () => {
  const payload = {
    code: "TARGET-VIEW", status: "playing", maxPlayers: 2, isHost: true, isTestController: true, meId: "p1", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "p1", name: "ACTOR", seat: 0, hero: "cao-cao", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "p2", name: "NEAR", seat: 1, hero: "liu-bei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 1, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    ],
    myHand: [card("private-target-card", "Attack")], turnSeat: 0, phase: "play", deckCount: 20, discardTop: null, log: [], timeline: [], isMyTurn: true, actionPlayerId: "p1", actionReason: "Play cards", isMyAction: true,
    currentAction: {
      version: 3, kind: "turn", actorId: "p1", deadline: 0, reason: "Play cards", legalActions: ["play_card"],
      playTargetEligibility: [
        { mode: "card", cardId: "private-target-card", effectiveKind: "Attack", eligibleTargetIds: ["p2", "p2", ""], rejections: [
          { targetId: "p3", code: "OUT_OF_RANGE", distance: 2, range: 1 },
          { targetId: "p4", code: "OUT_OF_RANGE", distance: 2 },
          { targetId: "p2", code: "TARGET_RESTRICTED" },
          { targetId: "p5", code: "UNKNOWN_CODE" },
        ] },
        { mode: "serpent_spear_attack", effectiveKind: "Attack", eligibleTargetIds: ["p2"], rejections: [] },
      ],
    },
  };
  const room = normalizeRoomData(payload);
  assert.ok(room);
  assert.deepEqual(room.currentAction.playTargetEligibility, [
    { mode: "card", cardId: "private-target-card", effectiveKind: "Attack", eligibleTargetIds: ["p2"], rejections: [{ targetId: "p3", code: "OUT_OF_RANGE", distance: 2, range: 1 }] },
    { mode: "serpent_spear_attack", effectiveKind: "Attack", eligibleTargetIds: ["p2"], rejections: [] },
  ]);

  const responseRoom = normalizeRoomData({
    ...payload,
    currentAction: { ...payload.currentAction, kind: "response", legalActions: ["respond"] },
  });
  assert.ok(responseRoom);
  assert.equal(responseRoom.currentAction.playTargetEligibility, undefined, "a stale play-target map is dropped outside a legal play turn");
});


test("absent public activity renders no plaque or live region", async () => {
  const { PublicActivityChip } = await import("../app/public-activity-chip.tsx");
  assert.equal(renderToStaticMarkup(React.createElement(PublicActivityChip, { status: { kind: "none", text: "" }, roomId: "ROOM", viewerId: "p1", seatLayoutKey: "" })), "");
});

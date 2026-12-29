import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as page from "../app/page.tsx";
import * as gameRoom from "../app/components/game/game-room.tsx";
import * as interactionStage from "../app/components/game/interaction-stage.tsx";
import * as systemControls from "../app/components/game/game-system-controls.tsx";
import * as gameRoomErrorBoundary from "../app/components/game/game-room-error-boundary.tsx";
import * as waitingRoom from "../app/components/room-entry/waiting-room.tsx";
import * as heroSelection from "../app/components/room-entry/hero-selection.tsx";
import * as heroDetails from "../app/components/room-entry/hero-details.tsx";
import * as handRailMeasurement from "../app/presentation/layout/use-hand-rail-measurement.ts";
import * as mandatoryChoice from "../app/components/game/choices/mandatory-choice-dialog.tsx";
import * as heroSkillProofs from "../app/presentation/proofs/hero-skill-proofs.ts";
import * as equipmentProofs from "../app/presentation/proofs/equipment-proofs.ts";
import * as consoleController from "../app/interaction/console-controller.ts";
import * as gameRoomActionCopy from "../app/interaction/game-room-action-copy.ts";
import * as heroPortrait from "../app/components/game/hero-portrait.tsx";
import * as localPlayerDock from "../app/components/game/local-player-dock.tsx";
import * as opponentPlayerCard from "../app/components/game/opponent-player-card.tsx";
import * as activeSkillDraft from "../app/interaction/active-skill-draft.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("page compatibility exports are the same canonical runtime bindings", () => {
  const canonicalAliases = [
    ["GameRoom", page.GameRoom, gameRoom.GameRoom],
    ["presentationViewKey", page.presentationViewKey, gameRoom.presentationViewKey],
    ["InteractionStage", page.InteractionStage, interactionStage.InteractionStage],
    ["Countdown", page.Countdown, systemControls.Countdown],
    ["GameRoomErrorBoundary", page.GameRoomErrorBoundary, gameRoomErrorBoundary.GameRoomErrorBoundary],
    ["WaitingRoom", page.WaitingRoom, waitingRoom.WaitingRoom],
    ["HeroSelection", page.HeroSelection, heroSelection.HeroSelection],
    ["HeroInfoDialog", page.HeroInfoDialog, heroDetails.HeroInfoDialog],
    ["HeroDetailsPreview", page.HeroDetailsPreview, heroDetails.HeroDetailsPreview],
    ["calculateHandCardStep", page.calculateHandCardStep, handRailMeasurement.calculateHandCardStep],
    ["MandatoryChoiceDialog", page.MandatoryChoiceDialog, mandatoryChoice.MandatoryChoiceDialog],
    ["verifiedStauchnessCostFrameForEvent", page.verifiedStauchnessCostFrameForEvent, heroSkillProofs.verifiedStauchnessCostFrameForEvent],
    ["verifiedRockCleavingAxeCostFrameForEvent", page.verifiedRockCleavingAxeCostFrameForEvent, equipmentProofs.verifiedRockCleavingAxeCostFrameForEvent],
    ["buildConsoleVerifiedCopies", page.buildConsoleVerifiedCopies, consoleController.buildConsoleVerifiedCopies],
    ["buildDecisionPresentation", page.buildDecisionPresentation, consoleController.buildDecisionPresentation],
    ["HERO_PASSIVE_SKILL_NAMES", page.HERO_PASSIVE_SKILL_NAMES, gameRoomActionCopy.HERO_PASSIVE_SKILL_NAMES],
    ["HERO_SKILL_EFFECT_IDS", page.HERO_SKILL_EFFECT_IDS, gameRoomActionCopy.HERO_SKILL_EFFECT_IDS],
    ["HERO_SKILL_RESPONSE_IDS", page.HERO_SKILL_RESPONSE_IDS, gameRoomActionCopy.HERO_SKILL_RESPONSE_IDS],
    ["HERO_ART_BY_ID", page.HERO_ART_BY_ID, heroPortrait.HERO_ART_BY_ID],
    ["HeroPortrait", page.HeroPortrait, heroPortrait.HeroPortrait],
    ["LocalPlayerDock", page.LocalPlayerDock, localPlayerDock.LocalPlayerDock],
    ["projectSideColumnSeat", page.projectSideColumnSeat, opponentPlayerCard.projectSideColumnSeat],
    ["buildActiveSkillSubmission", page.buildActiveSkillSubmission, activeSkillDraft.buildActiveSkillSubmission],
    ["normalizeActiveCardSkillSelection", page.normalizeActiveCardSkillSelection, activeSkillDraft.normalizeActiveCardSkillSelection],
  ];

  for (const [name, pageBinding, canonicalBinding] of canonicalAliases) {
    assert.ok(Object.is(pageBinding, canonicalBinding), `${name} remains the canonical direct binding`);
  }
  assert.equal(typeof page.hpDisplay, "function", "hpDisplay remains a page-owned public helper");
  assert.equal(page.hpDisplay(0), "0 HP");
  assert.equal(page.hpDisplay(3), "♥♥♥");
});

test("Home renders the imported canonical GameRoom behind the existing boundary with a protected instance key", () => {
  const pageSource = read("../app/page.tsx");
  const gameRoomSource = read("../app/components/game/game-room.tsx");
  const home = pageSource.slice(pageSource.indexOf("export default function Home()"));

  assert.match(pageSource, /^import \{ GameRoom \} from "\.\/components\/game\/game-room";$/m);
  assert.match(pageSource, /^export \{ GameRoom \};$/m);
  assert.match(pageSource, /^export \{ presentationViewKey \} from "\.\/components\/game\/game-room";$/m);
  assert.match(home, /const presentationTurnKey = \[room\.code, room\.meId, room\.publicPresentationTurn\?\.epoch \?\? 0, room\.publicPresentationTurn\?\.retireAll \? "finished" : "active"\]\.join\(":"\)/);
  assert.match(home, /const gameRoomKey = sessionView\.instance === null \? presentationTurnKey\s*: JSON\.stringify\(\[sessionView\.instance, sessionView\.epoch, presentationTurnKey\]\)/);
  assert.match(home, /<GameRoomErrorBoundary key=\{gameRoomKey\} room=\{room\} onRecover=\{retryGameScreen\} onLeave=\{leave\}><GameRoom room=\{room\} roomSessionStore=\{roomSessionStore\} sessionEpoch=\{sessionView\.epoch\} sessionInstance=\{sessionView\.instance\} publicTargetTransportReady=\{publicTargetTransportReady\} presentationView=\{presentationView \?\? buildPresentationClientView\(null, null\)\} busy=\{busy \|\| connectionInterrupted\} busyAction=\{busyAction\} error=\{error\} onAction=\{send\} onRefreshRoom=\{\(\) => fetchRoom\(\{ viewerId: sessionView\.viewerId \?\? room\.meId, forceFresh: true, reason: "game-screen-refresh" \}\)\} onLeave=\{leave\} onPublicCounterReadVisible=\{notePublicCounterReadVisible\} onSwitchTestViewer=\{switchTestViewer\} onDownloadServerDiagnostics=\{downloadServerDiagnostics\} \/>/);
  assert.doesNotMatch(pageSource, /(?:export\s+)?function GameRoom\s*\(/, "page retains an import and re-export rather than a second implementation");
  assert.doesNotMatch(gameRoomSource, /from ["'][^"']*(?:^|\/)page(?:\.tsx)?["']/,
    "the canonical GameRoom module does not depend on the route module");
  assert.equal(page.GameRoom, gameRoom.GameRoom, "the route's compatibility export is the rendered canonical component");
});

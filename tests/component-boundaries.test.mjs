import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../app/page.tsx");
const gameRoom = read("../app/components/game/game-room.tsx");
const compositionSources = `${page}\n${gameRoom}`;
const display = read("../app/public-card-display.tsx");
const announcement = read("../app/presentation/announcement/public-card-announcement.tsx");
const publicStageView = read("../app/components/game/public-stage-view.tsx");
const opponent = read("../app/components/game/opponent-player-card.tsx");
const dock = read("../app/components/game/local-player-dock.tsx");
const h4 = read("../app/components/game/public-h4-text.tsx");
const extracted = [opponent, dock, h4].join("\n");
const attackDodgeJourney = read("../app/presentation/journeys/attack-dodge-card-journey.tsx");
const singleTargetJourney = read("../app/presentation/journeys/single-target-card-journey.tsx");
const duelJourney = read("../app/presentation/journeys/duel-card-journey.tsx");
const journeyRuntimeContract = read("../app/presentation/journeys/runtime-contract.ts");
const heroSkillProofs = read("../app/presentation/proofs/hero-skill-proofs.ts");
const equipmentProofs = read("../app/presentation/proofs/equipment-proofs.ts");
const attackDodgeProjection = read("../app/presentation/projection/attack-dodge.ts");
const duelProjection = read("../app/presentation/projection/duel.ts");
const negationProjection = read("../app/presentation/projection/negation.ts");
const negationReadLifecycle = read("../app/presentation/lifecycle/use-negation-read.ts");
const groupHarvestProjection = read("../app/presentation/projection/group-harvest.ts");
const acquisitionProjection = read("../app/presentation/projection/acquisition.ts");
const privateAcquisitionProjection = read("../app/presentation/projection/private-acquisition.ts");
const settlementCandidatesProjection = read("../app/presentation/projection/settlement-candidates.ts");
const effectFramesProjection = read("../app/presentation/projection/effect-frames.ts");
const publicActionProjection = read("../app/presentation/projection/public-action.ts");
const publicStageModel = read("../app/presentation/projection/public-stage-model.ts");
const consoleController = read("../app/interaction/console-controller.ts");
const consoleView = read("../app/components/game/console-view.tsx");
const systemControls = read("../app/components/game/game-system-controls.tsx");
const gameErrorBoundary = read("../app/components/game/game-room-error-boundary.tsx");
const paceDiagnostics = read("../app/presentation/diagnostics/pace-journey-diagnostics.ts");
const publicPresentationTrace = read("../app/presentation/diagnostics/use-public-presentation-trace.ts");
const publicEventQueueLifecycle = read("../app/presentation/lifecycle/use-public-event-queue.ts");
const localDetailsController = read("../app/interaction/use-local-details-controller.ts");
const interactionStage = read("../app/components/game/interaction-stage.tsx");
const judgementRuntime = read("../app/presentation/projection/judgement-runtime.ts");
const settlementComposition = read("../app/presentation/projection/settlement-composition.ts");
const completeJudgementReplacement = read("../app/presentation/lifecycle/complete-judgement-replacement.ts");
const gameRoomActionCopy = read("../app/interaction/game-room-action-copy.ts");
const publicPresentationTraceModel = read("../app/presentation/diagnostics/public-presentation-trace-model.ts");
const gameRoomChoiceViews = read("../app/components/game/choices/game-room-choice-views.tsx");
const PAGE_IMPORT_PATTERN = /from ["'][^"']*page(?:\.tsx)?["']/;
const GAME_ROOM_IMPORT_PATTERN = /from ["'](?:[^"']*\/)?game-room(?:\.tsx?)?["']/;
const RETIRED_COMPONENT_DEFINITION_PATTERN = /(?:function|const)\s+(?:OpponentPlayerCard|OpponentEquipmentGlyph|useLocalPlayerDockLayout|LocalPlayerDockView|HeroPortrait)\b|type\s+(?:OpponentPlayerCardProps|LocalPlayerDockProps)\b|export const HERO_ART_BY_ID\b/;

function assertNoCompositionRootImports(source, message = "leaf modules cannot import page or GameRoom") {
  assert.doesNotMatch(source, PAGE_IMPORT_PATTERN, message);
  assert.doesNotMatch(source, GAME_ROOM_IMPORT_PATTERN, message);
}

function assertNoRetiredComponentDefinitions(pageSource, gameRoomSource) {
  assert.doesNotMatch(`${pageSource}\n${gameRoomSource}`, RETIRED_COMPONENT_DEFINITION_PATTERN);
}

test("FE06 leaf components have one extracted definition and no composition-root dependency", () => {
  assert.match(opponent, /export function OpponentPlayerCard\b/);
  assert.match(dock, /export function LocalPlayerDock\b/);
  assert.match(dock, /function LocalPlayerDockView\b/);
  assert.match(dock, /function useLocalPlayerDockLayout\b/);
  assert.match(h4, /export function PublicH4Text\b/);
  assertNoRetiredComponentDefinitions(page, gameRoom);
  assert.doesNotMatch(display, /function PublicH4Text\b/);
  assertNoCompositionRootImports(extracted);
});

test("composition-boundary guards reject retired definitions and reverse imports", () => {
  for (const definition of [
    "function OpponentPlayerCard() {}",
    "const OpponentEquipmentGlyph = () => null",
    "function useLocalPlayerDockLayout() {}",
    "function LocalPlayerDockView() {}",
    "function HeroPortrait() {}",
    "type OpponentPlayerCardProps = {}",
    "type LocalPlayerDockProps = {}",
    "export const HERO_ART_BY_ID = {};",
  ]) {
    assert.throws(() => assertNoRetiredComponentDefinitions(definition, ""));
    assert.throws(() => assertNoRetiredComponentDefinitions("", definition));
  }

  for (const source of [
    'import { Page } from "../app/page.tsx";',
    'import { Page } from "../../page";',
    'import { GameRoom } from "game-room";',
    'import { GameRoom } from "./game-room";',
    'import { GameRoom } from "./game-room.ts";',
    'import { GameRoom } from "../../components/game/game-room.tsx";',
    'import { GameRoom } from "app/components/game/game-room.ts";',
    'import { GameRoom } from "app/components/game/game-room";',
  ]) assert.throws(() => assertNoCompositionRootImports(source));
  assert.doesNotThrow(() => assertNoCompositionRootImports(
    'import { heroDefinition } from "../hero-view-helpers.ts";',
  ));
});

test("FE06 shared component contracts and preserved exports stay single-sourced", () => {
  const slots = read("../app/components/game/equipment-slots.ts");
  const playerTypes = read("../app/components/game/player-types.ts");
  const heroPortrait = read("../app/components/game/hero-portrait.tsx");
  const suitStyle = read("../app/components/game/card-suit-style.ts");

  assert.equal((slots.match(/export const LOCAL_EQUIPMENT_SLOTS\s*=/g) ?? []).length, 1);
  assert.match(opponent, /LOCAL_EQUIPMENT_SLOTS/);
  assert.match(dock, /LOCAL_EQUIPMENT_SLOTS/);
  assert.match(playerTypes, /export type Hero\b/);
  assert.match(playerTypes, /export type Player\b/);
  assert.match(heroPortrait, /export const HERO_ART_BY_ID\b/);
  assert.match(suitStyle, /export function suitColorClass\b/);
  assert.match(page, /export \{ HERO_ART_BY_ID, HeroPortrait \} from ["']\.\/components\/game\/hero-portrait["']/);
  assert.match(page, /export \{ LocalPlayerDock \} from ["']\.\/components\/game\/local-player-dock["']/);
  assert.match(display, /export \{ PublicH4Text \} from ["']\.\/components\/game\/public-h4-text["']/);
});

test("FE10 public card journeys have independent family modules and one router", () => {
  const families = [attackDodgeJourney, singleTargetJourney, duelJourney];
  assert.match(attackDodgeJourney, /export function AttackDodgeCardJourney\b/);
  assert.match(singleTargetJourney, /export function SingleTargetCardJourney\b/);
  assert.match(duelJourney, /export function DuelCardJourney\b/);
  assert.match(attackDodgeJourney, /data-public-card-renderer-kind="attack-dodge-journey"/);
  assert.match(singleTargetJourney, /data-public-card-renderer-kind="single-target-journey"/);
  assert.match(duelJourney, /data-public-card-renderer-kind="duel-journey"/);
  assert.doesNotMatch(display, /function (?:AttackDodgeCardJourney|SingleTargetCardJourney|DuelCardJourney)\b/);
  assert.match(display, /<AttackDodgeCardJourney services=\{attackDodgeJourneyServices\}/);
  assert.match(display, /const attackDodgeJourneyServices = useMemo<PublicCardJourneyServices>/);
  assert.match(display, /hasPaintedLargePublicCard: \(eventId, size, effectFrame, identity, onFailure\) =>/);
  assert.match(display, /currentAction\?\.publicCardEffectFrame\?\.eventId === eventId/);
  assert.match(display, /<SingleTargetCardJourney services=\{publicCardJourneyServices\}/);
  assert.match(display, /<DuelCardJourney services=\{publicCardJourneyServices\}/);
  assert.match(display, /function PublicJourneyCard\b/);
  assert.match(announcement, /export function PublicCardAnnouncement\b/);
  assert.match(display, /PublicCardAnnouncement[\s\S]*?from "\.\/presentation\/announcement\/public-card-announcement"/);
  assert.doesNotMatch(display, /function PublicCardAnnouncement\b/);
  assert.doesNotMatch(announcement, /from ["'][^"']*public-card-display["']/,
    "the shared H4 renderer has no runtime import back to its router");
  for (const family of families) {
    assert.match(family, /import type \{ PublicCardJourneyServices \} from "\.\/runtime-contract"/);
    assert.doesNotMatch(family, /from ["'][^"']*public-card-display["']/,
      "family modules have no runtime import back to the router");
    assert.doesNotMatch(family, /function (?:PublicJourneyCard|PublicCardAnnouncement)\b/,
      "shared physical-card and H4 owners are not duplicated");
  }
  assert.match(journeyRuntimeContract, /export type \{ PublicCardJourneyServices \} from ["']\.\.\/\.\.\/public-card-display["']/);
});

test("FE11 public stage view composes existing layers without owning layout or state", () => {
  assert.match(publicStageView, /export type PublicStageViewProps\s*=/);
  assert.match(publicStageView, /export function PublicStageView\b/);
  const renderBody = publicStageView.slice(publicStageView.indexOf("return <>"));
  const layerOrder = [
    "PublicCardDisplay",
    "PublicDiscardAnnouncementLayer",
    "PublicInteractionAnnouncementLayer",
    "PublicSkillEventAnnouncementLayer",
    "PublicActivityChip",
  ].map((layer) => renderBody.indexOf(`<${layer}`));
  assert.ok(layerOrder.every((index) => index >= 0));
  assert.deepEqual(layerOrder, [...layerOrder].sort((left, right) => left - right),
    "public layers keep their existing foreground/render order");
  for (const layer of [
    "PublicCardDisplay",
    "PublicDiscardAnnouncementLayer",
    "PublicInteractionAnnouncementLayer",
    "PublicSkillEventAnnouncementLayer",
    "PublicActivityChip",
  ]) {
    assert.match(publicStageView, new RegExp(`<${layer}\\b`));
    assert.doesNotMatch(page, new RegExp(`<${layer}\\b`), `${layer} stays inside the extracted stage boundary`);
  }
  assert.doesNotMatch(gameRoom, /<(?:PublicCardDisplay|PublicDiscardAnnouncementLayer|PublicInteractionAnnouncementLayer|PublicSkillEventAnnouncementLayer|PublicActivityChip)\b/);
  assert.match(gameRoom, /<PublicStageLayoutProvider\b[\s\S]*?<PublicStageView\b/);
  assert.doesNotMatch(publicStageView, /<(?:div|section|main|aside|span|article)\b|use(?:State|Effect|LayoutEffect)\s*\(/,
    "the composition adds no DOM wrapper, state, or effects");
});

test("FE-18D1 projections are pure leaves composed by GameRoom and retain canonical selector/proof owners", () => {
  for (const projection of [attackDodgeProjection, duelProjection]) {
    assertNoCompositionRootImports(projection);
    assert.doesNotMatch(projection, /\b(?:document\.|globalThis\.window|localStorage|sessionStorage|Date\.now|setTimeout|setInterval)\b/);
    assert.doesNotMatch(projection, /import\s+type\s*\{[^}]*\bRoom\b/s,
      "projection boundaries do not accept the whole Room bag");
  }
  assert.match(attackDodgeProjection, /attackDodgeResponseEventMatchesProof/);
  assert.match(attackDodgeProjection, /isEntourageDodgeFor/);
  assert.match(attackDodgeProjection, /selectAttackDodgeResponseCandidate/);
  assert.match(duelProjection, /eventCards/);
  assert.match(duelProjection, /diaoChanNoticeMatchesEvent/);
  assert.match(gameRoom, /projectAttackDodgeResponseDisplay\(/);
  assert.doesNotMatch(gameRoom, /projectAttackDodgeResponseCandidates\(|projectAttackDodgeResponseDisplaySelection\(/,
    "GameRoom consumes the combined Attack/Dodge projection result in one composition seam");
  assert.match(gameRoom, /projectDuelExchangeDisplayCandidate\(/);
  assert.match(gameRoom, /projectLustDuelExchangeDisplayCandidate\(/);
  assert.match(gameRoom, /attackDodgeResponseEvaluations:\s*attackDodgeSelectionProjection\.evaluations/);
  assert.match(gameRoom, /const duelExchangeDisplayCandidate = projectDuelExchangeDisplayCandidate/);
});

test("FE-18D2 projections keep proof, public privacy and live lifecycle owners at the GameRoom seam", () => {
  for (const projection of [negationProjection, groupHarvestProjection]) {
    assertNoCompositionRootImports(projection);
    assert.doesNotMatch(projection, /\b(?:document\.|globalThis\.window|localStorage|sessionStorage|Date\.now|setTimeout|setInterval)\b/);
    assert.doesNotMatch(projection, /import\s+type\s*\{[^}]*\bRoom\b/s,
      "D2 projection functions receive exact snapshots, not the Room bag");
  }
  assert.match(gameRoom, /const publicProjectionTimeline = room\.timeline\.filter/);
  assert.match(gameRoom, /!\("privateToPlayerId" in event && typeof event\.privateToPlayerId === "string"\)/);
  assert.match(gameRoom, /!\("privateHandTransfer" in event && event\.privateHandTransfer !== undefined\)/);
  assert.match(gameRoom, /!\("drawPlayerId" in event && event\.drawPlayerId !== undefined\)/);
  assert.match(gameRoom, /const negationAmbushmentRootProof =[\s\S]*?verifiedAmbushmentConversionFrameForEvent/);
  assert.match(gameRoom, /const negationCaptivatingRootProof =[\s\S]*?verifiedCaptivatingConversionFrameForEvent/);
  assert.doesNotMatch(negationProjection, /verified(?:Ambushment|Captivating)ConversionFrameForEvent/,
    "W1 remains the canonical conversion-proof owner");
  for (const functionName of [
    "projectSingleTargetNegationProofCandidates", "projectDuelNegationProofCandidate",
    "projectSingleTargetNegationSettlement", "projectSingleTargetNegationResponses",
    "projectProvenDuelNegationSettlement", "buildSingleTargetNegationPublicAction",
    "buildDuelNegationPublicAction", "projectOathSimultaneousRootCandidate",
    "projectBumperHarvestRootCandidate", "projectHarvestEffectRecipient",
    "projectHalberdOrderedRootCandidate", "projectGroupTargetBranchCandidate",
    "projectGroupSettlementCandidate", "projectBumperHarvestSettlementCandidate",
  ]) {
    assert.match(gameRoom, new RegExp(functionName + "\\("), functionName + " is composed by GameRoom");
  }
  assert.match(negationReadLifecycle, /export type ActivePublicNegationRead\s*=/,
    "the held-read identity type has one F4 lifecycle owner");
  assert.match(negationReadLifecycle, /export function useNegationReadState\(/,
    "the held-read state stays in its authorized lifecycle module");
  assert.match(negationReadLifecycle, /export function useNegationReadLifecycle\(/,
    "the visible read timer/effect owner stays in the F4 lifecycle module");
  assert.match(gameRoom, /const \[activePublicNegationRead, setActivePublicNegationReadRef\] = useNegationReadState\(/,
    "GameRoom retains the held public read at its existing state slot");
  assert.match(gameRoom, /useNegationReadLifecycle\(\{/,
    "GameRoom composes the lifecycle with current proof-backed inputs");
  assert.match(gameRoom, /selectDuelPublicStageOwner\(/,
    "the existing Duel public-stage owner remains canonical");
  assert.match(gameRoom, /publicProjectionTimeline/);
  assert.doesNotMatch(negationProjection + groupHarvestProjection,
    /activePublicNegationRead|selectDuelPublicStageOwner|counterReadExitingRef|setHeld/);
});

test("FE-18G3C queue lifecycle is a narrow leaf and leaves mixed ingress ownership in GameRoom", () => {
  assertNoCompositionRootImports(publicEventQueueLifecycle);
  assert.match(publicEventQueueLifecycle, /Pick<Room,[\s\S]*?"pendingTargetCard"[\s\S]*?"players"[\s\S]*?"timeline"/,
    "the self-target helper accepts only its exact pending fields, players and timeline");
  assert.match(publicEventQueueLifecycle, /coalescePresentationQueue\(/);
  assert.match(publicEventQueueLifecycle, /coalesceLinkedJudgementActivationQueue\(/);
  assert.doesNotMatch(publicEventQueueLifecycle, /\b(?:seenEvents|optimisticallyPresentedCards|pendingGroupSettlementEventIds)\b|\bonAction\b|\bfetch\s*\(/,
    "fresh/seen, optimistic physical-card and Group proof ownership stay with their existing GameRoom families");
  assert.match(publicEventQueueLifecycle, /setProcessedTimelineKey/,
    "the existing processed timeline key remains queue state with its original initializer at the call site");
  const visibleFilter = gameRoom.slice(gameRoom.indexOf("const visible = fresh.filter"), gameRoom.indexOf("admitVisiblePublicEventQueue(", gameRoom.indexOf("const visible = fresh.filter")));
  assert.match(visibleFilter, /optimisticallyPresentedCards\.current\.delete\(event\.card\.id\)/);
  assert.match(visibleFilter, /event\.cards\.map\(\(card\) => optimisticallyPresentedCards\.current\.delete\(card\.id\)\)/);
  assert.equal((gameRoom.match(/admitVisiblePublicEventQueue\(/g) ?? []).length, 1,
    "GameRoom keeps one queue admission call after its unchanged cross-family proof/fresh-event filter");
});

test("FE-18D4 effect-frame projection consumes canonical proofs and leaves lifecycle and action ownership in GameRoom", () => {
  assertNoCompositionRootImports(effectFramesProjection);
  assert.doesNotMatch(effectFramesProjection, /\b(?:document\.|globalThis\.window|localStorage|sessionStorage|Date\.now|setTimeout|setInterval)\b/);
  assert.doesNotMatch(effectFramesProjection, /\buse(?:State|Effect|LayoutEffect|Memo|Ref)\s*\(/);
  assert.match(effectFramesProjection, /from ["'][^"']*proofs\/hero-skill-proofs["']/);
  assert.match(effectFramesProjection, /from ["'][^"']*proofs\/equipment-proofs["']/);
  assert.match(effectFramesProjection, /verifiedSerpentSpearAttackFrameForEvent/);
  assert.match(effectFramesProjection, /createPublicCardEffectFrameView/);
  assert.match(gameRoom, /projectPublicEffectFrameCandidates\(/);
  assert.match(gameRoom, /projectPublicEffectFrameActions\(/);
  assert.match(gameRoom, /projectRootSerpentSpearFrames\(/);
  assert.match(gameRoom, /projectSerpentSpearGroupResponseDisplayAction\(/);
  assert.match(gameRoom, /projectSelectedActionEffectFrames\(/);
  assert.match(gameRoom, /const prodigalHealerAnnouncementLifecycle\s*=/,
    "Prodigal lifecycle state remains composed by GameRoom");
  assert.match(gameRoom, /resolveCanonicalPublicDiscardPresentation\(/,
    "canonical same-event discard owner stays at the existing page composition seam");
  assert.match(gameRoom, /selectPostAcquisitionPublicAction\(/,
    "GameRoom composes the selected public action through the D5 leaf");
});

test("FE-18D5 public action projection is a pure leaf and leaves cursor, canonical selectors and PACE in GameRoom", () => {
  assert.doesNotMatch(publicActionProjection, /from ["'][^"']*\/projection\//,
    "D5 consumes immutable GameRoom values without projection-to-projection imports");
  assert.doesNotMatch(publicActionProjection, /\b(?:Room|GameRoom)\b|\b(?:document\.|window\.|Date\.now|setTimeout|setInterval|localStorage|sessionStorage)\b/);
  assert.match(publicActionProjection, /export function selectPreAcquisitionPublicAction\b/);
  assert.match(publicActionProjection, /export function selectPostAcquisitionPublicAction\b/);
  assert.match(publicActionProjection, /singleTargetNegationOwnsRoot/);
  assert.match(gameRoom, /selectPreAcquisitionPublicAction\(/);
  assert.match(gameRoom, /buildPreAcquisitionPublicAction\(/);
  assert.match(gameRoom, /nonHeroLivePublicCardActionBeforeAcquisition\s*\?\?\s*cardAcquisitionDisplayAction\(/,
    "the canonical D3 acquisition owner remains the middle nullish stage");
  assert.match(gameRoom, /preAcquisitionOrCardAcquisitionAction\s*\?\?\s*selectPostAcquisitionPublicAction\(/,
    "post-acquisition action construction remains lazy behind both earlier stages");
  assert.doesNotMatch(compositionSources, /function selectNonHeroLivePublicCardAction\b/);
  assert.match(gameRoom, /const publicH4PresentationCursor = activeEvent \?\? eventQueue\[0\] \?\? null/);
  assert.match(gameRoom, /resolveCanonicalPublicDiscardPresentation\(/,
    "canonical Discard/H4 action ownership remains in GameRoom");
  assert.match(gameRoom, /derivePublicForegroundArbitration\(/,
    "the PACE foreground arbiter remains in its existing owner");
  assert.match(gameRoom, /selectPublicStageH4Owner\(/,
    "GameRoom composes H4 selection through the D6 stage projection");
  assert.match(publicStageModel, /selectPublicH4AnnouncementOwner\(/,
    "the D6 stage projection delegates to the canonical H4 announcement selector");
});

test("FE-18G3E6 choice views are typed leaves that preserve GameRoom state and layout ownership", () => {
  for (const viewName of ["HarvestChoiceView", "CombinedChoiceView", "TargetCardChoiceView", "EndTurnConfirmationView"]) {
    assert.match(gameRoomChoiceViews, new RegExp("export function " + viewName + "\\b"));
    assert.doesNotMatch(gameRoomChoiceViews, new RegExp("function " + viewName + "\\b[^]*?from [\"'][^\"']*page(?:\\.tsx)?[\"']"));
  }
  assertNoCompositionRootImports(gameRoomChoiceViews);
  assert.match(gameRoomChoiceViews, /export type HarvestChoiceViewProps/);
  assert.match(gameRoomChoiceViews, /export type CombinedChoiceViewProps/);
  assert.match(gameRoomChoiceViews, /export type TargetCardChoiceViewProps/);
  assert.match(gameRoomChoiceViews, /export type EndTurnConfirmationViewProps/);
  assert.match(gameRoomChoiceViews, /CardPoolPanelProps/);
  assert.match(gameRoomChoiceViews, /key=\{stageKey\}/);
  assert.doesNotMatch(gameRoomChoiceViews, /use(?:State|Effect|LayoutEffect|Ref)\s*\(|\bdocument\.|\bwindow\./);
  assert.doesNotMatch(gameRoomChoiceViews, /\b(?:Room|CurrentAction|handCards|privateHand)\b/,
    "choice leaves receive only projected display props and callbacks");
  assert.match(gameRoom, /from ["']\.\/choices\/game-room-choice-views["']/);
  assert.match(gameRoom, /const combinedChoicePlacement = useBattlefieldChoicePlacement\(/);
  assert.match(gameRoom, /const pendingTargetCardPoolPlacement = useBattlefieldChoicePlacement\(/);
});

test("FE-18D3 settlement/acquisition projections stay pure leaves with viewer-private data at the composition seam", () => {
  const projections = [acquisitionProjection, privateAcquisitionProjection, settlementCandidatesProjection];
  for (const projection of projections) {
    assertNoCompositionRootImports(projection);
    assert.doesNotMatch(projection, /\b(?:document\.|globalThis\.window|localStorage|sessionStorage|Date\.now|setTimeout|setInterval)\b/);
    assert.doesNotMatch(projection, /import\s+type\s*\{[^}]*\bRoom\b/s,
      "D3 projection functions receive exact snapshots, not the Room bag");
  }
  assert.doesNotMatch(acquisitionProjection, /PrivateStealParticipantResult|privateParticipant|privateResultScope/,
    "public acquisition candidates cannot read viewer-private participant results");
  assert.match(privateAcquisitionProjection, /ViewerScopedPrivateAcquisitionNarration/);
  assert.match(privateAcquisitionProjection, /sessionEpoch/);
  assert.match(privateAcquisitionProjection, /participantMatchesCurrentScope/);
  assert.match(settlementCandidatesProjection, /verifiedSerpentSpearAttackFrameForEvent/,
    "the existing canonical W1 Serpent proof remains the Attack Hit proof owner");
  assert.match(settlementCandidatesProjection, /publicCardPlayProvesEffectiveKind/,
    "Dismantle conversions retain the canonical effective-card proof owner");
  for (const name of [
    "freshCardAcquisitionSettlements", "cardAcquisitionSettlementCandidate", "cardAcquisitionDisplayAction",
    "privateAcquisitionParticipantBeforeExpiry", "currentPrivateAcquisitionParticipantResult", "cardAcquisitionNarration",
    "projectSkillEffectActionCandidate", "projectSkillEffectSettlementCandidate", "projectDismantleSettlementCandidate",
    "projectAttackHitSettlementCandidate", "projectFanjianSettlementNarration",
  ]) assert.match(gameRoom, new RegExp(`${name}\\(`), `${name} is composed by GameRoom`);
  assert.match(gameRoom, /privateAcquisitionPreExpiry \? readPrivateProofClock\s*\?[^;]*?: room\.serverNow \?\? Date\.now\(\) : null/,
    "the fallback clock remains lazy until the original pre-clock guards pass");
  assert.match(gameRoom, /scopedRetaliationSettlementNarration\.scope\.sessionEpoch === sessionEpoch/,
    "viewer-private narration is unwrapped only at the matching room/viewer/session composition seam");
  assert.doesNotMatch(compositionSources, /function cardAcquisitionSettlementEventMatches|function freshCardAcquisitionSettlements|function currentPrivateAcquisitionParticipantResult|function cardAcquisitionDisplayAction|function cardAcquisitionNarration/,
    "D3 proof and selection functions have a single module owner");
});

test("FE-18E1 Console decisions and copy have one narrow pure controller owner", () => {
  assertNoCompositionRootImports(consoleController);
  assert.doesNotMatch(consoleController, /\b(?:useState|useEffect|useRef|useCallback|onAction|fetch)\b/);
  assert.doesNotMatch(consoleController, /\bRoom\b/, "the controller receives narrow player, CurrentAction, and presentation facts");
  for (const name of [
    "buildDecisionPresentation", "buildConsoleVerifiedCopies", "selectConsoleKind",
    "selectConsoleSelection", "selectConsolePrimaryCandidates", "selectConsoleResponseDecline",
    "selectConsoleInstruction", "selectEndTurnConfirmationAuthorizationReason",
  ]) assert.match(consoleController, new RegExp(`export function ${name}\\b`), `${name} has one controller owner`);
  assert.match(page, /export \{ buildConsoleVerifiedCopies, buildDecisionPresentation \} from "\.\/interaction\/console-controller"/,
    "page compatibility exports remain a direct controller re-export");
  assert.match(gameRoom, /buildConsoleDecisionDisplay\(/,
    "the established canonical Console arbitration remains the final display owner");
  assert.match(gameRoom, /viewerNegationAcknowledgement\(/,
    "the current-window private acknowledgement remains with its canonical owner");
  assert.doesNotMatch(compositionSources, /export function buildDecisionPresentation|export function buildConsoleVerifiedCopies|function decisionLabel\(|function decisionInstruction\(/,
    "GameRoom has no duplicate Console decision/copy implementation");
});

test("FE-18E2 Console view owns only explicit presentation and action slots", () => {
  for (const name of ["ConsoleGuidance", "ConsoleActionExtras", "ConsoleActionSlots"]) {
    assert.match(consoleView, new RegExp(`export function ${name}\\b`), `${name} has one view owner`);
  }
  assertNoCompositionRootImports(consoleView);
  assert.doesNotMatch(consoleView, /\b(?:useState|useEffect|useLayoutEffect|useRef|useCallback|useMemo|onAction|fetch)\b/,
    "the extracted view has no hook, network or command owner");
  assert.match(consoleView, /ref=\{endTurnRef\}/, "End retains its externally owned focus ref");
  assert.match(gameRoom, /<ConsoleGuidance[\s\S]*?systemMenu=\{<GameSystemMenu/,
    "GameRoom composes the extracted system menu through the explicit guidance slot");
  assert.match(gameRoom, /<ConsoleActionExtras\s+inlineChoices=\{consoleInlineChoiceControls\}[\s\S]*?serpentSpear=\{consoleSerpentSpearControl\}/);
  assert.match(gameRoom, /<ConsoleActionSlots\s+borrowedSwordCancel=\{consoleActionSlotControls\.borrowedSwordCancel\}[\s\S]*?endTurn=\{consoleActionSlotControls\.endTurn\}/,
    "each action control is passed through a named, typed prop");
  assert.match(gameRoom, /nextOperationGateReaderRef\.current\("end_turn", nextOperationCommitExpectation\)/,
    "End keeps its click-time PACE gate in GameRoom");
});

test("FE-18G3A system diagnostics have narrow component, PACE and DOM-trace owners", () => {
  for (const name of ["Countdown", "PrivateDrawCountdown", "TraceDownloadControl", "GameSystemMenu", "StageSystemCluster"]) {
    assert.match(systemControls, new RegExp(`export function ${name}\\b`), `${name} has one system-controls owner`);
    assert.doesNotMatch(compositionSources, new RegExp(`(?:export )?function ${name}\\b`), `${name} is not duplicated in page.tsx`);
  }
  assert.match(systemControls, /durationMs=\{durationMs\}/,
    "PrivateDrawCountdown receives the existing cadence as an explicit primitive");
  assert.match(gameRoom, /<PrivateDrawCountdown[\s\S]*?durationMs=\{UI_TIMING\.privateDraw\}/,
    "GameRoom retains the canonical private draw cadence");
  assert.match(page, /export \{ Countdown \} from "\.\/components\/game\/game-system-controls"/);
  assert.match(page, /export \{ GameRoomErrorBoundary \} from "\.\/components\/game\/game-room-error-boundary"/);
  assert.match(gameErrorBoundary, /export class GameRoomErrorBoundary/);
  assert.match(gameErrorBoundary, /TraceDownloadControl/);
  for (const source of [systemControls, gameErrorBoundary, paceDiagnostics, publicPresentationTrace]) {
    assertNoCompositionRootImports(source, "the diagnostic leaf modules do not depend on either composition root");
  }
  assert.match(paceDiagnostics, /export function derivePaceJourneyDiagnostics/);
  assert.doesNotMatch(paceDiagnostics, /deriveNextOperationCommitGate|commitNextOperationIfReady|fetch\s*\(/,
    "PACE trace derivation stays observational and cannot authorize or submit actions");
  assert.match(gameRoom, /deriveNextOperationCommitGate\(/,
    "the existing PACE gate remains in GameRoom");
  assert.match(gameRoom, /const publicRootTraceLastSampleRef = usePublicPresentationTraceSampleRef\(\)/,
    "the sample ref remains at its original early hook slot");
  assert.match(gameRoom, /usePublicPresentationTrace\(attackDodgeTraceSnapshotJson, room\.code, publicRootTraceLastSampleRef\)/,
    "the original late trace effect receives only its serialized snapshot, room code and original ref");
  assert.match(publicPresentationTrace, /window\.setInterval\(measureDom, 500\)/);
  assert.match(publicPresentationTrace, /const trackedSelector = \[/,
    "the DOM trace keeps its selector allowlist");
  assert.match(publicPresentationTrace, /kind: "hand-rail-bounds-only"/,
    "Hand diagnostics remain bounds-only");
  assert.match(publicPresentationTrace, /JSON\.parse\(snapshotJson\)/);
});

test("FE-18G3E5 diagnostic trace model is public-only and remains behind the GameRoom gate", () => {
  assert.match(publicPresentationTraceModel, /export function buildRoomTraceSection\b/);
  assert.match(publicPresentationTraceModel, /export function buildAttackDodgePresentationTraceSection\b/);
  assert.match(publicPresentationTraceModel, /export function buildProofEvaluationTraceSection\b/);
  assert.match(publicPresentationTraceModel, /export function buildPublicCardDisplayTraceSection\b/);
  assert.match(publicPresentationTraceModel, /export function buildPublicPresentationTraceHoldSection\b/);
  assert.match(publicPresentationTraceModel, /export function assemblePublicPresentationTraceSnapshot\b/);
  assert.doesNotMatch(publicPresentationTraceModel, /^\s*import\b/m,
    "the snapshot builders remain pure and do not acquire runtime or broad domain dependencies");
  assert.doesNotMatch(publicPresentationTraceModel,
    /\bRoom\b|\bPlayer\s*\[\]|\b(?:document|window|Date|fetch|setTimeout|setInterval|localStorage|sessionStorage)\b|use(?:State|Effect|LayoutEffect|Memo|Ref)\s*\(|\b(?:privateHand|hiddenRole)\b/,
    "the builders accept narrow public values without runtime or private context");
  assert.match(publicPresentationTraceModel, /export type PublicPresentationTraceSnapshotSections = Readonly<\{\s*room:[\s\S]*?currentAction:[\s\S]*?pendingAttack:[\s\S]*?presentation:[\s\S]*?proofEvaluation:[\s\S]*?publicCardDisplay:[\s\S]*?hold:/,
    "the snapshot assembler accepts the named trace sections rather than a general context object");
  assert.match(publicPresentationTraceModel, /export type PublicCardDisplayTraceInput = Readonly<\{[\s\S]*?foregroundArbitration: PublicPresentationPaceTrace/,
    "the public-card section receives the existing PACE trace as a named subsection");
  assertNoCompositionRootImports(publicPresentationTraceModel);
  assert.match(gameRoom, /import \{[^}]*\bassemblePublicPresentationTraceSnapshot\b[^}]*\} from "\.\.\/\.\.\/presentation\/diagnostics\/public-presentation-trace-model"/,
    "GameRoom composes the extracted model directly");
  assert.match(gameRoom, /const recentAttackDodgeTimeline = attackDodgeUxTraceActive \?[\s\S]*?slice\(-8\)/,
    "the original last-eight trace window remains active-gated");
  assert.match(gameRoom, /attackDodgeResponseEvaluations\.filter\([\s\S]*?slice\(-12\)/,
    "the original last-twelve proof window remains in GameRoom");
  assert.match(gameRoom, /const attackDodgeTraceSnapshot = attackDodgeTraceRelevant \? \(\(\) => \{/,
    "all snapshot projection is lazily gated by the existing relevance check");
  assert.match(gameRoom, /const publicPlayerSeats = new Map<string, number>\(\);\s*for \(const player of room\.players\)\s*\{\s*if \(!publicPlayerSeats\.has\(player\.id\)\) publicPlayerSeats\.set\(player\.id, player\.seat\);/,
    "public ID-to-seat projection preserves the original first matching player semantics");
  assert.match(gameRoom, /const attackDodgeTraceSnapshotJson = attackDodgeTraceSnapshot \? JSON\.stringify\(attackDodgeTraceSnapshot\) : null/,
    "JSON serialization stays in GameRoom");
  assert.match(gameRoom, /usePublicPresentationTrace\(attackDodgeTraceSnapshotJson, room\.code, publicRootTraceLastSampleRef\)/,
    "the sample ref, room code and existing trace hook call remain unchanged");
  assert.doesNotMatch(publicPresentationTraceModel, /JSON\.stringify|usePublicPresentationTrace|data-pace-/,
    "the model adds no serializer, sampler or DOM trace records");
});

test("FE-18G3E3 local details and InteractionStage stay in page-independent leaf modules", () => {
  assert.match(gameRoom, /useOpponentInspectionState\(\)/,
    "GameRoom calls the extracted presentation-state hook at its original slot");
  assert.match(gameRoom, /useCardDetailsState\(\)/);
  assert.match(gameRoom, /useHeroDetailsState\(\)/);
  assert.doesNotMatch(compositionSources, /(?:export )?function InteractionStage\s*\(/,
    "InteractionStage has no duplicate page implementation");
  assert.match(page, /import \{ InteractionStage \} from "\.\/components\/game\/interaction-stage"/);
  assert.match(page, /export \{ InteractionStage \}/,
    "the direct page compatibility binding is retained");
  assert.match(interactionStage, /export function InteractionStage\s*\(/);
  assert.match(interactionStage, /buildDyingHandoffView\(stage\)/,
    "the proven dying handoff stays in the moved view");
  for (const source of [localDetailsController, interactionStage]) {
    assertNoCompositionRootImports(source, "new leaf modules cannot depend on either composition root");
  }
  assert.doesNotMatch(localDetailsController, /\bRoom\b|\bCurrentAction\b/,
    "local details receives no broad Room or CurrentAction owner");
  assert.match(gameRoom, /const gamePreviewScopeRef = useRef\(\{ roomCode: room\.code, viewerId: room\.meId \}\)/,
    "mixed scope cleanup remains at the GameRoom composition seam");
  assert.match(gameRoom, /setTriggerSelectedKeys\(\[\]\);[\s\S]*setTriggerChoice\(""\);[\s\S]*triggerChoiceSubmissionRef\.current = ""/,
    "scope reset continues to clear the interleaved trigger drafts and submission refs");
});

test("FE18B1 hero skill proofs have one pure module owner", () => {
  const movedProofs = [
    "verifiedProdigalHealerCostFrameForEvent", "verifiedDivineWisdomCostFrameForEvent",
    "verifiedDauntlessCostFrameForEvent", "verifiedDauntlessEquipmentEffectFrameForEvent",
    "verifiedBetrothmentCostFrameForEvent", "verifiedEquilibriumCostFrameForEvent",
    "verifiedBraveheartDodgeResponseFrameForEvent", "verifiedEmpressDowagerDodgeResponseFrameForEvent",
    "verifiedAttackConversionFrameForEvent", "verifiedAmbushmentConversionFrameForEvent",
    "verifiedCaptivatingConversionFrameForEvent", "verifiedFirstAidConversionFrameForEvent",
    "verifiedNecromancyJudgementFrameForEvent", "verifiedStauchnessCostFrameForEvent",
    "verifiedLustCostFrameForEvent", "lustPublicCardEffectFrame",
  ];
  assertNoCompositionRootImports(heroSkillProofs, "the proof module cannot depend on either composition root");
  assert.match(page, /from "\.\/presentation\/proofs\/hero-skill-proofs"/);
  assert.match(page, /export \{ verifiedStauchnessCostFrameForEvent \}/,
    "the established page export is a direct binding re-export");
  for (const name of movedProofs) {
    assert.match(heroSkillProofs, new RegExp(`export function ${name}\\b`), `${name} is implemented in the proof module`);
    assert.doesNotMatch(compositionSources, new RegExp(`function ${name}\\b`), `${name} has no duplicate page implementation`);
  }
  assert.match(judgementRuntime, /export function publicNecromancyJudgementFrameForCursor\b/,
    "Necromancy selection is owned by the narrow projection module");
  assert.doesNotMatch(compositionSources, /function publicNecromancyJudgementFrameFor(?:Room|GameRoom)\b/);
  assert.doesNotMatch(heroSkillProofs, /SerpentSpear|serpent_spear_attack/,
    "FE-18B1 does not absorb the equipment proof assigned to B2");
  assert.doesNotMatch(heroSkillProofs, /GameRoom|setTimeout|setInterval|requestAnimationFrame/,
    "proof validation adds no runtime or timer owner");
});

test("FE-18G3E4 selectors, retirement and action copy have one narrow module owner", () => {
  for (const [source, names] of [
    [judgementRuntime, ["publicJudgementReplacementRevealIdentity", "publicJudgementReplacementTimerIdentity", "publicJudgementReplacementRuntime", "publicJudgementPresentationForCursor"]],
    [settlementComposition, ["canonicalPublicDiscardPresentationForMaterials", "retaliationSettlementH4IsActive", "targetCardSettlementPresentation", "sharedContributionDisplayAction"]],
    [gameRoomActionCopy, ["conciseActionLabel", "stablePrecommitOwnerLabel", "playTargetRejectionCopy", "targetCardActionName", "entourageAttackBlockMessage"]],
    [completeJudgementReplacement, ["completePublicCardRevealAndRetireReplacement"]],
  ]) for (const name of names) {
    assert.match(source, new RegExp(`export function ${name}\\b`), `${name} has one module owner`);
    assert.doesNotMatch(compositionSources, new RegExp(`function ${name}\\b`), `${name} is not duplicated in GameRoom`);
  }
  for (const name of ["HERO_SKILL_EFFECT_IDS", "HERO_PASSIVE_SKILL_NAMES", "HERO_SKILL_RESPONSE_IDS", "LOCAL_DOCK_INLINE_TRIGGER_CHOICE_EFFECT_IDS", "SERPENT_SPEAR_LABEL"]) {
    assert.match(gameRoomActionCopy, new RegExp(`export const ${name}\\b`), `${name} is owned by action copy`);
  }
  assert.match(page, /export \{ HERO_PASSIVE_SKILL_NAMES, HERO_SKILL_EFFECT_IDS, HERO_SKILL_RESPONSE_IDS \} from "\.\/interaction\/game-room-action-copy"/,
    "the existing public page bindings remain direct exports");
  assert.doesNotMatch(settlementComposition, /\bRoom\b|presentationSnapshot/,
    "settlement composition consumes only its narrow typed projection");
  assert.doesNotMatch(judgementRuntime, /\bRoom\b|GameRoom/,
    "Judgement selection receives explicit event/projection inputs rather than GameRoom context");
  assert.doesNotMatch(completeJudgementReplacement, /use(?:Effect|State|Ref)|setTimeout|setInterval|requestAnimationFrame/,
    "replacement completion adds no hook, timer or renderer owner");
  assert.doesNotMatch(gameRoomActionCopy, /CurrentAction|canUseAction|privateResponseGuidanceForRoom/,
    "action copy does not absorb authorization or private-response guidance");
});

test("FE18B2 equipment proofs have one pure module owner and preserve page compatibility", () => {
  const movedProofs = [
    "verifiedSerpentSpearAttackFrameForEvent", "publicSerpentSpearAttackFrame",
    "verifiedRockCleavingAxeCostFrameForEvent", "verifiedKirinBowEffectFrameForEvent",
    "verifiedFrostSwordEffectFrameForEvent", "verifiedYinYangSwordsEffectFrameForEvent",
    "verifiedGreenDragonBladeEffectFrameForEvent",
  ];
  assertNoCompositionRootImports(equipmentProofs, "equipment proof leaves cannot import either composition root");
  assert.match(page, /from "\.\/presentation\/proofs\/equipment-proofs"/);
  assert.match(page, /export \{ verifiedRockCleavingAxeCostFrameForEvent \};/,
    "the existing Axe proof export remains a direct compatibility re-export");
  for (const name of movedProofs) {
    assert.match(equipmentProofs, new RegExp(`export function ${name}\\b`), `${name} is implemented in the equipment module`);
    assert.doesNotMatch(compositionSources, new RegExp(`function ${name}\\b`), `${name} has no duplicate page implementation`);
  }
  assert.match(equipmentProofs, /type VerifiedSerpentSpearAttackFrameProof\b/);
  assert.match(equipmentProofs, /type VerifiedRockCleavingAxeCostFrameProof\b/);
  assert.match(equipmentProofs, /type VerifiedKirinBowEffectFrameProof\b/);
  assert.match(equipmentProofs, /type VerifiedFrostSwordEffectFrameProof\b/);
  assert.match(equipmentProofs, /type VerifiedYinYangSwordsEffectFrameProof\b/);
  assert.match(equipmentProofs, /type VerifiedGreenDragonBladeEffectFrameProof\b/);
  for (const name of ["KirinBowAttackHitCandidate", "kirinBowEffectFrameActions", "freshKirinBowEffectEventId"]) {
    assert.match(effectFramesProjection, new RegExp(`export (?:type|function) ${name}\\b`), `${name} has one D4 projection owner`);
    assert.doesNotMatch(compositionSources, new RegExp(`(?:type|function) ${name}\\b`), `${name} has no duplicate page definition`);
    assert.doesNotMatch(equipmentProofs, new RegExp(`(?:type|function) ${name}\\b`), `${name} is not absorbed by B2`);
  }
  assert.doesNotMatch(equipmentProofs, /GameRoom|setTimeout|setInterval|requestAnimationFrame/,
    "equipment proof validation adds no component, timer or lifecycle owner");
});

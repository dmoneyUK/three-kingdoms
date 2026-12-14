import assert from "node:assert/strict";
import { measuredPublicCorridorWidth, publicCorridorWidth } from "../app/public-corridor.ts";
import { fixedLowerActivityEdge, shouldRetainPublicActivityPlacement } from "../app/public-activity-chip.tsx";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { publicCardAnnouncementCopy, publicCardCommittedFactCopy, publicCardMotionForCommittedCard, PublicCardDisplay, PublicDismantleCardFaceH4, PublicH4Text, PublicInteractionAnnouncementLayer, publicCardAnnouncement, publicCardJourneyOwnershipIdentity, shouldDirectParkPublicJourney } from "../app/public-card-display.tsx";
import {
  publicAnnouncementMeasurementOption,
  publicCardAnnouncementCopyKey,
  resolvePublicCardAnnouncementRenderCopy,
} from "../app/presentation/announcement/public-card-announcement.tsx";
import {
  canClearPublicJourneyOwnership,
  publicAnnouncementEventCopyKey,
  publicAnnouncementGeometryIdentity,
  publicAnnouncementGeometryKey,
  selectPublicAnnouncementCandidate,
  transitionPublicAnnouncementCopyLifecycle,
} from "../game/public-announcement.ts";
import { duelExchangeAttackNarration, duelNegationRootCursorNarration, duelNegationRootH4Narration, duelPublicCursorNarration, selectDuelPublicStageOwner } from "../game/duel-public-stage-owner.ts";
import {
  compactLustDuelAttackMessage,
  compactLustDuelOrderMessage,
  compactLustDuelResultMessage,
} from "../app/lust-public-copy.ts";

test("unowned committed physical roots use the shared Journey and restored roots stay parked", () => {
  const action = { rootEventId: "committed-root", cardFace: { id: "peach-1", kind: "Peach", rank: 1, suit: "♥" } };
  assert.deepEqual(publicCardMotionForCommittedCard(action, "ROOM", new Set()), {
    type: "single-target",
    scopeKey: "ROOM:public-physical-card:committed-root",
    freshEventIds: ["committed-root"],
  });
  assert.deepEqual(publicCardMotionForCommittedCard(action, "ROOM", new Set(["committed-root"]))?.freshEventIds, []);
  assert.equal(publicCardMotionForCommittedCard({ rootEventId: "text-only" }, "ROOM", new Set()), null);
  const existingMotion = { type: "duel", scopeKey: "existing", freshEventIds: [] };
  assert.equal(publicCardMotionForCommittedCard({ ...action, motion: existingMotion }, "ROOM", new Set()), existingMotion);
  assert.equal(publicCardMotionForCommittedCard(action, "ROOM", new Set(), true), null);
});

test("phone direct parking requires a proven author target and an ordinary root or response", () => {
  const ordinary = { cardFace: { kind: "Attack" }, motion: { type: "single-target" } };
  assert.equal(shouldDirectParkPublicJourney(ordinary, "root", true, true), true);
  assert.equal(shouldDirectParkPublicJourney(ordinary, "response", true, true), true);
  assert.equal(shouldDirectParkPublicJourney(ordinary, "root", false, true), false);
  assert.equal(shouldDirectParkPublicJourney(ordinary, "deflection", true, true), false);
  assert.equal(shouldDirectParkPublicJourney(ordinary, "root", true, false), false);
  assert.equal(shouldDirectParkPublicJourney({ ...ordinary, cardFace: { kind: "BumperHarvest" } }, "root", true, true), false);
  assert.equal(shouldDirectParkPublicJourney({ ...ordinary, publicCardEffectFrame: {} }, "root", true, true), false);
  assert.equal(shouldDirectParkPublicJourney({ ...ordinary, motion: { type: "lust-cost" } }, "root", true, true), false);
});

test("PAC placement survives only a safe same-room, viewer, status and scene remeasure", () => {
  const scene = { scopeId: "root-1", interactionId: "interaction-1", eventId: "event-1", cardId: "card-1" };
  const base = {
    previousVisible: true,
    previousRoomId: "ROOM",
    roomId: "ROOM",
    previousViewerId: "viewer-1",
    viewerId: "viewer-1",
    status: "Waiting for player 2",
    previousScene: scene,
    currentScene: scene,
    previousRectMatchesCurrentSize: true,
    geometrySafe: true,
  };
  assert.equal(shouldRetainPublicActivityPlacement(base), true);
  assert.equal(shouldRetainPublicActivityPlacement({ ...base, previousScene: null }), false);
  assert.equal(shouldRetainPublicActivityPlacement({ ...base, currentScene: null }), false);
  assert.equal(shouldRetainPublicActivityPlacement({ ...base, viewerId: "viewer-2" }), false);
  assert.equal(shouldRetainPublicActivityPlacement({ ...base, roomId: "OTHER" }), false);
  assert.equal(shouldRetainPublicActivityPlacement({ ...base, status: "A newer public status" }), true);
  assert.equal(shouldRetainPublicActivityPlacement({ ...base, status: " " }), false);
  assert.equal(shouldRetainPublicActivityPlacement({
    ...base,
    currentScene: { ...scene, eventId: "event-2", cardId: "card-2" },
  }), false);
  assert.equal(shouldRetainPublicActivityPlacement({
    ...base,
    currentScene: { ...scene, interactionId: "interaction-2" },
  }), false);
  assert.equal(shouldRetainPublicActivityPlacement({ ...base, geometrySafe: false }), false);
  assert.equal(shouldRetainPublicActivityPlacement({ ...base, previousVisible: false }), false);
});

test("H4 candidate measurement confines text DOM changes to its marked copy", () => {
  const source = readFileSync(new URL("../app/presentation/announcement/public-card-announcement.tsx", import.meta.url), "utf8");
  const mutationHelperStart = source.indexOf("function setAnnouncementMessageTextOnMeasurementClone(");
  const measurementHelperStart = source.indexOf("function measureAnnouncementCopy(", mutationHelperStart);
  const h4RendererStart = source.indexOf("function PublicCardAnnouncement(", measurementHelperStart);
  const h4RendererEnd = source.length;
  assert.ok(mutationHelperStart >= 0 && measurementHelperStart > mutationHelperStart && h4RendererStart > measurementHelperStart && h4RendererEnd > h4RendererStart);

  const mutationHelper = source.slice(mutationHelperStart, measurementHelperStart);
  const h4Renderer = source.slice(h4RendererStart, h4RendererEnd);
  assert.match(mutationHelper, /element\.closest\("\[data-h4-measurement-copy='true'\]"\)/);
  assert.match(source.slice(measurementHelperStart, h4RendererStart), /measurementCopy\.dataset\.h4MeasurementCopy = "true"/);
  assert.match(h4Renderer, /measureAnnouncementCopy\(/);
  assert.doesNotMatch(h4Renderer, /(?:\.replaceChildren\(|(?:textElement|supportElement)\.textContent\s*=)/);
});

test("the selected response copy is consumed by the real H4 render and measurement paths", async () => {
  const { publicH4Copy } = await import("../game/public-h4-copy.ts");
  const responseMessage = "Defender played [8♥ Dodge] against Attacker's [7♠ Attack].";
  const response = publicH4Copy([{ id: "defender", name: "Defender" }, " played [8♥ Dodge] against ",
    { id: "attacker", name: "Attacker" }, "'s [7♠ Attack]."]);
  const narration = publicH4Copy([{ id: "defender", name: "Defender" }, " played [Dodge] against ",
    { id: "attacker", name: "Attacker" }, "'s [Attack]."]);
  const responseEvidence = {
    selectedEventId: "response-event",
    responseEventId: "response-event",
    settlementEventId: "response-event",
    counterReadEventId: null,
    actorMatches: true,
    facePresent: true,
    faceKindMatches: true,
    faceValid: true,
    formatterBranch: "attack-dodge-exact",
    markerMatches: true,
  };
  const base = {
    eventId: "response-event",
    message: response.message,
    segments: response.segments,
    presentationNarration: {
      eventId: "response-event",
      latestCommittedEventId: "response-event",
      phase: "ACTIVE",
      rootEffectState: "BLOCKED",
      checkpointId: "checkpoint-public",
      headline: narration.message,
      headlineSegments: narration.segments,
      compactHeadline: narration.message,
      accessibleLabel: narration.message,
      supportingMessage: "The response resolved.",
    },
    resolvedResponseCopy: {
      eventId: "response-event",
      message: response.message,
      segments: response.segments,
      compactMessage: response.message,
      accessibleLabel: response.message,
    },
    responseCopyEvidence: responseEvidence,
  };
  const selected = resolvePublicCardAnnouncementRenderCopy(base);
  assert.equal(selected.message, responseMessage);
  assert.equal(selected.segments.map((segment) => segment.text).join(""), responseMessage);
  assert.equal(selected.compactMessage, responseMessage);
  assert.equal(selected.accessibleLabel, responseMessage);
  assert.equal(selected.supporting, "The response resolved.");
  assert.equal(selected.phase, "ACTIVE");
  assert.equal(selected.rootEffectState, "BLOCKED");
  assert.equal(selected.latestCommittedEventId, "response-event");
  assert.deepEqual(selected.responseCopyEvidence, responseEvidence);
  assert.equal(selected.copySource, "resolved-response");
  assert.equal(selected.responseCopyStatus, "matched");
  assert.notEqual(selected.narrationMessageFingerprint, selected.inputMessageFingerprint,
    "the raw kind-only narration remains distinguishable from the selected physical-face candidate");
  const updatedNarration = "Defender played [Dodge] against Attacker's [Attack] (updated narration).";
  const sameEventUpdate = resolvePublicCardAnnouncementRenderCopy({
    ...base,
    presentationNarration: { ...base.presentationNarration, headline: updatedNarration,
      compactHeadline: updatedNarration, accessibleLabel: updatedNarration },
  });
  assert.equal(sameEventUpdate.message, responseMessage,
    "a same-event narration refresh cannot replace the proof-selected response");
  assert.equal(sameEventUpdate.accessibleLabel, responseMessage);
  assert.equal(sameEventUpdate.supporting, "The response resolved.");

  const measurementOption = publicAnnouncementMeasurementOption(selected);
  assert.equal(measurementOption.message, responseMessage);
  assert.equal(measurementOption.supporting, selected.supporting);
  assert.deepEqual(measurementOption.segments, selected.segments);
  assert.equal(measurementOption.dismantleCardFace, undefined);

  const staleMarker = resolvePublicCardAnnouncementRenderCopy({
    ...base,
    resolvedResponseCopy: { ...base.resolvedResponseCopy, eventId: "another-event" },
  });
  assert.equal(staleMarker.message, narration.message);
  assert.equal(staleMarker.responseCopyStatus, "event-mismatch");
  const newerNarration = resolvePublicCardAnnouncementRenderCopy({
    ...base,
    presentationNarration: { ...base.presentationNarration, latestCommittedEventId: "later-event" },
  });
  assert.equal(newerNarration.message, narration.message);
  assert.equal(newerNarration.responseCopyStatus, "newer-narration");
  const laterEventNarration = "Defender's response has resolved.";
  const laterEvent = resolvePublicCardAnnouncementRenderCopy({
    ...base,
    eventId: "later-event",
    presentationNarration: { ...base.presentationNarration, eventId: "later-event",
      latestCommittedEventId: "later-event", phase: "FINAL", headline: laterEventNarration,
      compactHeadline: laterEventNarration, accessibleLabel: laterEventNarration },
  });
  assert.equal(laterEvent.message, laterEventNarration);
  assert.equal(laterEvent.accessibleLabel, laterEventNarration,
    "a later event keeps its own body and accessible label");
  assert.equal(laterEvent.responseCopyStatus, "event-mismatch");
  const specialOwner = resolvePublicCardAnnouncementRenderCopy({
    ...base,
    dismantleCardFace: { settlementEventId: "response-event", message: "special owner" },
  });
  assert.equal(specialOwner.message, narration.message);
  assert.equal(specialOwner.responseCopyStatus, "special-owner");

  const source = readFileSync(new URL("../app/presentation/announcement/public-card-announcement.tsx", import.meta.url), "utf8");
  const rendererStart = source.indexOf("export function PublicCardAnnouncement(");
  assert.ok(rendererStart >= 0);
  const renderer = source.slice(rendererStart);
  assert.match(renderer, /const initialDisplayedCopy = resolvePublicCardAnnouncementRenderCopy\(/,
    "the mounted initial H4 state uses the same production copy resolver");
  assert.match(renderer, /const incomingDisplayedCopy = resolvePublicCardAnnouncementRenderCopy\(currentInputs\)/,
    "the update and placement path uses the same production copy resolver");
  assert.match(renderer, /const announcementOptions = \[publicAnnouncementMeasurementOption\(incomingDisplayedCopy\)\]/,
    "the measured option is built by the production projection from the resolver-selected copy");
  assert.match(renderer, /measureAnnouncementCopy\([\s\S]*?option\.message,[\s\S]*?option\.supporting,[\s\S]*?option\.dismantleCardFace,[\s\S]*?option\.segments/,
    "measurement consumes the actual option text, segments, and special-card owner");
  assert.match(renderer, /aria-label=\{displayedCopy\.accessibleLabel \?\? displayedCopy\.message\}[\s\S]*?<PublicH4Text message=\{displayedCopy\.message\} segments=\{displayedCopy\.segments\}/,
    "the actual React H4 renders the selected text, segments, and matching accessible label");
  assert.match(renderer, /data-public-card-copy-selected-event-id=\{isAttackDodgeUxTraceActive\(\)/,
    "first-divergence event IDs appear only while the existing opt-in trace is active");
  assert.doesNotMatch(renderer, /data-public-card-copy-(?:physical|private)-card-id/,
    "the diagnostic surface never writes private physical card IDs");
});

test("passive REVEAL H4 keeps its own anchor above passive card faces", () => {
  const source = readFileSync(new URL("../app/presentation/announcement/public-card-announcement.tsx", import.meta.url), "utf8");
  const start = source.indexOf("function PublicCardAnnouncement(");
  const end = source.length;
  const renderer = source.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(renderer, /const passiveStationaryReveal = phase === "reveal";/);
  assert.match(renderer, /protectFirstParkedMiniature && !passiveStationaryReveal/,
    "parked passive CardFaces do not enter the reveal H4 obstacle set");
  assert.match(renderer, /if \(!passiveStationaryReveal\) for \(const slot of upperHistoryAnchor\?\.slots \?\? \[\]\)/,
    "passive card slots remain H4 anchors but are not collision obstacles");
  assert.match(renderer, /const centerCardStillOccupiesStage = !passiveStationaryReveal && keepCenterAnchorClear/,
    "a stationary revealed CardFace or Frame cannot push or hide H4");
});

test("PublicCardAnnouncement has one extracted owner and keeps its actual callers", () => {
  const display = readFileSync(new URL("../app/public-card-display.tsx", import.meta.url), "utf8");
  const announcement = readFileSync(new URL("../app/presentation/announcement/public-card-announcement.tsx", import.meta.url), "utf8");
  assert.match(display, /import\s*\{[\s\S]*?\bPublicCardAnnouncement\b[\s\S]*?\}\s*from "\.\/presentation\/announcement\/public-card-announcement"/);
  assert.match(announcement, /export function PublicCardAnnouncement\s*\(/);
  assert.doesNotMatch(display, /(?:export\s+)?function PublicCardAnnouncement\s*\(/,
    "the router must not retain a second H4 delivery owner");
  assert.equal((display.match(/<PublicCardAnnouncement\b/g) ?? []).length, 3,
    "the three existing event layers keep their actual H4 caller");
  assert.match(display, /const publicCardJourneyServices = \{[\s\S]*?\bPublicCardAnnouncement,/,
    "the journey service contract keeps the same announcement owner");
  assert.doesNotMatch(announcement, /from ["'][^"']*public-card-display["']/,
    "the extracted renderer must not import the router and create a runtime cycle");
  assert.equal((announcement.match(/function measureAnnouncementCopy\s*\(/g) ?? []).length, 1);
  assert.doesNotMatch(display, /function measureAnnouncementCopy\s*\(/,
    "measurement remains owned by the extracted announcement renderer");
  const component = announcement.slice(announcement.indexOf("export function PublicCardAnnouncement("));
  assert.match(component, /const placementGeneration = \+\+placementGenerationRef\.current;/);
  assert.match(component, /if \(placementGeneration !== placementGenerationRef\.current\) return;/,
    "stale placement callbacks remain generation-gated");
  assert.match(component, /if \(placementGeneration === placementGenerationRef\.current\) placementGenerationRef\.current \+= 1;/,
    "cleanup retires the active generation");
  assert.match(component, /if \(previous\.message === next\.message[\s\S]*?return;/,
    "duplicate delivery of identical copy remains idempotent");
  assert.match(component, /if \(frame\) return;[\s\S]*?window\.requestAnimationFrame/,
    "placement work remains coalesced to one animation frame");
  assert.match(component, /window\.addEventListener\("resize", onResize\);[\s\S]*?window\.removeEventListener\("resize", onResize\);/);
  assert.match(component, /setDelivery\("VISIBLE", currentEventCopyKey\)/);
  assert.match(component, /setDelivery\("PENDING_PLACEMENT", currentEventCopyKey\)/);
  assert.match(component, /transitionPublicAnnouncementCopyLifecycle\(/);
  assert.match(component, /publicVisibleHoldFrameMatchesElement\(pendingVisibleHoldPolicy/,
    "visible-hold retention still requires the same proven physical cards and frame");
  assert.match(component, /measureAnnouncementCopy\(/,
    "the extracted owner keeps the existing single H4 measurement path");
  assert.match(component, /data-public-card-announcement-superseded-event-key/,
    "a newer event still interrupts and retires the previous delivery");
});

test("PublicCardDisplay fails closed instead of falling back to a static card", () => {
  const publicAction = {
    key: "text-only-action",
    rootEventId: "text-only-event",
    sourceId: "source",
    targetId: null,
    cardFace: { id: "unowned-card", kind: "Peach", rank: 1, suit: "♥" },
    cardKind: "Peach",
    cardLabel: "PEACH",
    ariaLabel: "Source used Peach",
  };
  for (const motion of [undefined, { type: "future-unhandled" }]) {
    const html = renderToStaticMarkup(React.createElement(PublicCardDisplay, {
      action: { ...publicAction, ...(motion ? { motion } : {}) },
      enabled: true,
      sourceName: "Source",
      targetName: null,
      compactPlayerNamesById: {},
      roomCode: "ROOM",
      viewerId: "viewer",
      viewerSeat: 1,
    }));
    assert.equal(html, "");
  }
});

test("public width uses equal gutters for two seats on each side", () => {
  const table = { left: 0, right: 390, width: 390 };
  const band = { top: 200, bottom: 280 };
  const sides = [
    { left: 8, right: 82, width: 74, top: 210, bottom: 260 },
    { left: 10, right: 86, width: 76, top: 265, bottom: 310 },
    { left: 306, right: 382, width: 76, top: 210, bottom: 260 },
    { left: 304, right: 380, width: 76, top: 265, bottom: 310 },
  ];
  assert.equal(measuredPublicCorridorWidth(table, sides, { left: 320, right: 382, width: 62, top: 210, bottom: 250 }, 340, band), 206);
  assert.equal(measuredPublicCorridorWidth(table, sides, null, 340, { top: 100, bottom: 150 }), 340);
});

test("6/8-seat side-column footprints constrain only their intersecting caption band", () => {
  const table = { left: 0, right: 440, width: 440 };
  const band = { top: 240, bottom: 330 };
  const sixSeatSides = [
    { left: 10, right: 86, width: 76, top: 245, bottom: 320 },
    { left: 354, right: 430, width: 76, top: 245, bottom: 320 },
  ];
  const eightSeatSides = [
    { left: 10, right: 86, width: 76, top: 245, bottom: 285 },
    { left: 18, right: 94, width: 76, top: 270, bottom: 310 },
    { left: 26, right: 102, width: 76, top: 295, bottom: 335 },
    { left: 338, right: 414, width: 76, top: 245, bottom: 285 },
    { left: 346, right: 422, width: 76, top: 270, bottom: 310 },
    { left: 354, right: 430, width: 76, top: 295, bottom: 335 },
  ];
  assert.equal(measuredPublicCorridorWidth(table, sixSeatSides, null, 340, band), 256);
  assert.equal(measuredPublicCorridorWidth(table, eightSeatSides, null, 340, band), 224);
});

test("PAC excludes the countdown from its width while H4 retains its intersecting timer reservation", () => {
  const prior = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ right: "14px", visibility: "visible" });
  const cluster = { getBoundingClientRect: () => ({ top: 620, bottom: 680, height: 60 }) };
  const zone = { getBoundingClientRect: () => ({ right: 437 }), querySelector: () => cluster };
  const table = { getBoundingClientRect: () => ({ left: 0, right: 440, width: 440 }), querySelectorAll: () => [], querySelector: () => zone };
  try {
    const h4Band = { top: 300, bottom: 390 };
    const widthWithoutTimer = publicCorridorWidth({ ...table, querySelector: () => ({ ...zone, querySelector: () => null }) }, h4Band);
    const widthWithReservedTimer = publicCorridorWidth(table, h4Band);
    assert.equal(widthWithoutTimer, 340);
    assert.equal(widthWithReservedTimer, widthWithoutTimer);
    const occupiedBand = { top: 630, bottom: 670 };
    assert.ok(publicCorridorWidth(table, occupiedBand) < 340, "H4 still reserves an intersecting countdown footprint");
    assert.equal(publicCorridorWidth(table, occupiedBand, 340, { reserveTimer: false }), 340, "PAC keeps its full centered width");
  } finally { globalThis.getComputedStyle = prior; }
});

test("440px centered PAC fits beside a compact far-right countdown", () => {
  const table = { left: 0, right: 440, width: 440 };
  const pacWidth = measuredPublicCorridorWidth(table, [], null, 340);
  const pac = { left: (440 - pacWidth) / 2, right: (440 + pacWidth) / 2 };
  const timer = { left: 393, right: 433, width: 40 };
  assert.equal(pacWidth, 340);
  assert.ok(pac.right + 2 <= timer.left, "the compact far-right clock clears PAC's collision gutter");
  assert.ok(timer.right <= table.right - 4, "the clock stays inside the table edge");

  const css = readFileSync(new URL("../app/sequence-overrides.css", import.meta.url), "utf8");
  assert.match(css, /\.game-shell \.interaction-safe-zone > \.stage-system-cluster > \.visible-countdown-response,[\s\S]*?width: 40px;[\s\S]*?height: 38px;/);
  assert.match(css, /@media \(max-width: 437px\)[\s\S]*?data-seat-topology="top-row"[\s\S]*?bottom: 82px;/);
  assert.match(css, /data-seat-topology="side-column"[\s\S]*?bottom: 82px;/);
  assert.match(css, /\.game-shell \.play-table > \.public-activity-chip \{[\s\S]*?width: min\(340px, calc\(100% - 16px\)\);/);
  assert.match(css, /\.game-shell \.play-table > \.public-activity-chip > strong \{\s*max-width: 100%;/);
});

test("Steal/Dismantle PAC lower edge follows the table while the measured timer stays in its side lane", () => {
  assert.equal(fixedLowerActivityEdge(474, 894), 466);
  assert.equal(fixedLowerActivityEdge(474, 450), 442);
  assert.equal(fixedLowerActivityEdge(474, 894, 492), 492);
  assert.equal(fixedLowerActivityEdge(474, 450, 492), 450);
});

const action = (overrides = {}) => ({
  key: "test-action",
  rootEventId: "root-event",
  sourceId: "source",
  targetId: "target",
  cardLabel: "ATTACK",
  ariaLabel: "Source played Attack targeting Target",
  ...overrides,
});
const dismantleIdentity = { rootEventId: "root-event", rootResolutionId: "dismantle-root-resolution", sourceId: "source", targetId: "target" };

test("same-event proven conversion copy outranks its generic root narration but yields to newer facts", () => {
  const conversionNotice = "Source used Ambushment AS Burning Bridges on Target.";
  const genericRootHeadline = "Source played Dodge targeting Target.";
  const frame = { effectClass: "CONVERSION", eventId: "root-event", accessibleLabel: "Verified Ambushment conversion." };
  const rootNarration = {
    eventId: "root-event", headline: genericRootHeadline, compactHeadline: genericRootHeadline,
    accessibleLabel: genericRootHeadline,
  };
  const conversionAction = action({
    cardKind: "Dismantle",
    publicNotice: conversionNotice,
    publicCardEffectFrame: frame,
    publicInteractionNarration: rootNarration,
  });
  const copyFor = (candidate, eventId = "root-event") => publicCardAnnouncementCopy(
    candidate, genericRootHeadline, "Source", "source", "Source", "Target", {}, eventId,
  );

  const sameEvent = copyFor(conversionAction);
  assert.equal(sameEvent.message, conversionNotice);
  assert.equal(sameEvent.accessibleLabel, frame.accessibleLabel);

  const laterHeadline = "Source dealt 1 damage to Target.";
  const laterFact = { ...rootNarration, eventId: "damage-event", headline: laterHeadline,
    compactHeadline: laterHeadline, accessibleLabel: laterHeadline };
  assert.equal(copyFor({ ...conversionAction, publicInteractionNarration: laterFact }).message, laterHeadline,
    "a later committed interaction fact owns H4 over the older conversion root");

  assert.equal(copyFor({ ...conversionAction, publicCardEffectFrame: undefined }).message, genericRootHeadline,
    "without the validated conversion frame, retain the generic root narration");
  assert.equal(copyFor({ ...conversionAction, publicCardEffectFrame: { ...frame, eventId: "different-event" } }).message, genericRootHeadline,
    "a conversion frame for another event cannot replace this event's narration");

  const nonRootHeadline = "Responder played Dodge against Source's Attack.";
  const nonRootNarration = { ...rootNarration, eventId: "response-event", headline: nonRootHeadline,
    compactHeadline: nonRootHeadline, accessibleLabel: nonRootHeadline };
  const nonRootConversion = copyFor({
    ...conversionAction,
    publicCardEffectFrame: { ...frame, eventId: "response-event" },
    publicInteractionNarration: nonRootNarration,
  }, "response-event");
  assert.equal(nonRootConversion.message, nonRootHeadline,
    "a conversion frame attached to a response event cannot claim the root effect copy");

  const normalAttack = action({ cardKind: "Attack", cardLabel: "ATTACK", publicNotice: undefined,
    publicCardEffectFrame: undefined, publicInteractionNarration: undefined });
  const normalAttackCopy = copyFor(normalAttack);
  assert.equal(normalAttackCopy.message, publicCardAnnouncement(
    normalAttack, genericRootHeadline, "Source", "Source", "Target",
  ), "ordinary Attack H4 retains the established generic copy");

  const sameEventNegationWindow = publicCardCommittedFactCopy({
    ...conversionAction,
    publicNegationNarration: {
      rootLabel: "Dodge", eventId: "root-event", latestCommittedEventId: "root-event", checkpointId: "checkpoint-root",
      phase: "WINDOW_OPEN", rootEffectState: "ACTIVE",
      headline: genericRootHeadline, compactHeadline: genericRootHeadline, supportingMessage: "", compactSupportingMessage: "",
      accessibleLabel: genericRootHeadline,
    },
  }, sameEvent);
  assert.equal(sameEventNegationWindow.message, conversionNotice,
    "the Negation window's same-event root narration must not erase a proven conversion");

  const committedNegationHeadline = "Responder's Negation cancelled Burning Bridges on Target.";
  const committedNegationSegments = [
    { kind: "player", playerId: "responder-id", text: "Responder" },
    { kind: "text", text: "'s Negation cancelled Burning Bridges on " },
    { kind: "player", playerId: "target-id", text: "Target" },
    { kind: "text", text: "." },
  ];
  const committedNegation = publicCardCommittedFactCopy({
    ...conversionAction,
    publicNegationNarration: {
      rootLabel: "Dodge", eventId: "negation-event", latestCommittedEventId: "negation-event", checkpointId: "checkpoint-negation",
      phase: "WINDOW_OPEN", rootEffectState: "BLOCKED",
      headline: committedNegationHeadline, compactHeadline: committedNegationHeadline,
      headlineSegments: committedNegationSegments,
      supportingMessage: "", compactSupportingMessage: "", accessibleLabel: committedNegationHeadline,
    },
  }, sameEvent);
  assert.equal(committedNegation.message, committedNegationHeadline,
    "a later committed Negation fact still supersedes the conversion root");
  assert.deepEqual(committedNegation.segments, committedNegationSegments,
    "the Negation copy owner preserves only segments that exactly match its winning headline");
  assert.equal(renderToStaticMarkup(React.createElement(PublicH4Text, {
    message: committedNegation.message, segments: committedNegation.segments,
  })).match(/class="message-player-name public-h4-player"/g)?.length, 2);

  const rootBurningBridgesHeadline = "Same Name played Burning Bridges targeting Same Name.";
  const rootBurningBridgesSegments = [
    { kind: "player", playerId: "actor-id", text: "Same Name" },
    { kind: "text", text: " played Burning Bridges targeting " },
    { kind: "player", playerId: "target-id", text: "Same Name" },
    { kind: "text", text: "." },
  ];
  const rootBurningBridges = publicCardCommittedFactCopy(action({
    cardKind: "Dismantle", rootEventId: "burning-root", sourceId: "actor-id", targetId: "target-id",
    publicNegationNarration: {
      rootLabel: "Burning Bridges", eventId: "burning-root", latestCommittedEventId: "burning-root",
      checkpointId: "checkpoint-root", phase: "WINDOW_OPEN", rootEffectState: "ACTIVE",
      headline: rootBurningBridgesHeadline, headlineSegments: rootBurningBridgesSegments,
      compactHeadline: rootBurningBridgesHeadline, supportingMessage: "", compactSupportingMessage: "",
      accessibleLabel: rootBurningBridgesHeadline,
    },
  }), { message: "Source played Burning Bridge targeting Target.", compactMessage: "Source: Burning Bridge" });
  const rootBurningBridgesHtml = renderToStaticMarkup(React.createElement("b", {
    "aria-label": rootBurningBridges.accessibleLabel,
  }, React.createElement(PublicH4Text, {
    message: rootBurningBridges.message, segments: rootBurningBridges.segments,
  })));
  assert.equal((rootBurningBridgesHtml.match(/class="message-player-name public-h4-player"/g) ?? []).length, 2,
    "the Negation-owned root Burning Bridges H4 keeps both distinct proven player identities");
  assert.match(rootBurningBridgesHtml, /data-player-id="actor-id" data-public-player-id="actor-id"/);
  assert.match(rootBurningBridgesHtml, /data-player-id="target-id" data-public-player-id="target-id"/);
  assert.ok(rootBurningBridgesHtml.includes(`aria-label="${rootBurningBridgesHeadline}"`));
  assert.equal(rootBurningBridges.segments.map((part) => part.text).join(""), rootBurningBridges.message);

  assert.equal(publicCardCommittedFactCopy({
    ...conversionAction,
    publicNegationNarration: {
      rootLabel: "Duel", eventId: "negation-event", latestCommittedEventId: "negation-event", checkpointId: "checkpoint-negation",
      phase: "WINDOW_OPEN", rootEffectState: "BLOCKED", headline: committedNegationHeadline,
      headlineSegments: [{ kind: "player", playerId: "wrong", text: "Not the responder" }],
      compactHeadline: committedNegationHeadline, supportingMessage: "", compactSupportingMessage: "", accessibleLabel: committedNegationHeadline,
    },
  }, sameEvent).segments, undefined, "mismatched verified text fails closed");
});

test("committed outcomes from existing and synthetic providers use the same H4 layer", () => {
  for (const [eventId, headline] of [
    ["retaliation", "Test Player 2 used Retaliation and obtained one card."],
    ["stauchness", "Test Player 2 used Stauchness."],
    ["synthetic", "Test Player 2 used a new skill and resolved a public effect."],
  ]) {
    const narration = { eventId, rootEventId: "root", interactionId: "interaction", rootFrameId: "frame",
      actorId: "p2", headline, compactHeadline: headline, accessibleLabel: headline };
    const html = renderToStaticMarkup(React.createElement(PublicInteractionAnnouncementLayer, { narration, roomCode: "ROOM", viewerId: "p1" }));
    assert.match(html, new RegExp(`data-public-interaction-event-id="${eventId}"`));
    assert.match(html, /data-public-card-announcement-delivery="COMMITTED"/);
    assert.ok(html.includes(headline));
  }
});

function duelStageFacts({ stage = "NEGATION", revision = 6, checkpointId = "negation-6", responseCount = 0 } = {}) {
  const responseEventIds = Array.from({ length: responseCount }, (_, index) => "negation-" + (index + 1));
  const responseActorIds = Array.from({ length: responseCount }, (_, index) => index % 2 === 0 ? "p2" : "p1");
  const rootEventId = "duel-root";
  const identity = { interactionId: "duel-i1", checkpointId, presentationRevision: revision };
  const interaction = {
    semantics: "PROVEN", interactionId: identity.interactionId, rootFrameId: "duel-frame", activeFrameId: "duel-frame",
    checkpointId, presentationRevision: revision, stage, sourceId: "p1", targetIds: ["p2", "p1"],
    currentParticipantId: "p2", participantIds: ["p1", "p2"],
  };
  const negationProof = stage === "NEGATION" ? {
    semantics: "PROVEN", interactionId: identity.interactionId, rootFrameId: "duel-frame", checkpointId,
    presentationRevision: revision, rootEventId, publicEventId: responseEventIds.at(-1) ?? rootEventId,
    sourceId: "p1", targetId: "p2", responseEventIds, responseActorIds,
  } : null;
  return { identity, interaction, rootEventId, knownPlayerIds: ["p1", "p2", "p3"], negationProof, settlementProof: null, exchangeProof: null };
}

test("Duel H4 owner follows the proven stage across root and linked Negation responses", () => {
  for (const responseCount of [0, 1, 2, 3]) {
    const selected = selectDuelPublicStageOwner(duelStageFacts({ responseCount }));
    assert.equal(selected.stageOwner, "NEGATION");
    assert.equal(selected.announcement, "NEGATION_OPEN");
    assert.equal(selected.semanticCopyIdentity, [
      "duel-i1", "duel-frame", "negation-6", "6", "NEGATION",
      responseCount ? "negation-" + responseCount : "duel-root",
    ].join(":"));
  }
});

test("Duel uses proven original targets when group participants are empty", () => {
  const base = duelStageFacts({ responseCount: 1 });
  const current = { ...base, interaction: { ...base.interaction, participantIds: [] }, negationProof: { ...base.negationProof, responseActorIds: ["p3"] } };
  assert.equal(selectDuelPublicStageOwner(current).stageOwner, "NEGATION");
  assert.equal(selectDuelPublicStageOwner({ ...current, negationProof: { ...current.negationProof, responseActorIds: ["unknown"] } }).stageOwner, null);
  assert.equal(selectDuelPublicStageOwner({ ...current, interaction: { ...current.interaction, targetIds: ["p1"] } }).stageOwner, null);
});

test("Duel H4 stage ownership is viewer-independent and rejects stale or unrelated Negation proof", () => {
  const current = duelStageFacts({ responseCount: 2 });
  const selected = selectDuelPublicStageOwner(current);
  assert.deepEqual(selectDuelPublicStageOwner({ ...current }), selected);

  assert.equal(selectDuelPublicStageOwner({
    ...current,
    identity: { ...current.identity, checkpointId: "negation-7", presentationRevision: 7 },
    interaction: { ...current.interaction, checkpointId: "negation-7", presentationRevision: 7 },
  }).stageOwner, null);
  assert.equal(selectDuelPublicStageOwner({ ...current, negationProof: null }).stageOwner, null);
  assert.equal(selectDuelPublicStageOwner({
    ...current,
    negationProof: { ...current.negationProof, rootEventId: "unrelated-duel" },
  }).stageOwner, null);
  assert.equal(selectDuelPublicStageOwner({
    ...current,
    negationProof: { ...current.negationProof, responseActorIds: ["p9", "p1"] },
  }).stageOwner, null);
  assert.equal(selectDuelPublicStageOwner({
    ...current,
    settlementProof: {
      semantics: "PROVEN", outcome: "ROOT_CANCELLED", interactionId: "duel-i1", rootFrameId: "duel-frame",
      checkpointId: "negation-6", presentationRevision: 6, eventId: "cancel-event", rootEventId: "duel-root",
      rootCardKind: "Duel", sourceId: "p1", targetId: "p2",
    },
  }).stageOwner, null);
});

test("proven Duel settlement may own final copy, but proven exchange retires H4", () => {
  const exchange = {
    semantics: "PROVEN", interactionId: "duel-i1", rootFrameId: "duel-frame", checkpointId: "exchange-7",
    presentationRevision: 7, rootEventId: "duel-root", sourceId: "p1", targetId: "p2", currentParticipantId: "p1",
    decisionActorId: "p1", responseEventIds: ["attack-1"], responseActorIds: ["p1"],
  };
  const settlementProof = {
    semantics: "PROVEN", outcome: "ROOT_RESTORED", interactionId: "duel-i1", rootFrameId: "duel-frame",
    checkpointId: "negation-6", presentationRevision: 6, eventId: "settled-6", rootEventId: "duel-root",
    rootCardKind: "Duel", sourceId: "p1", targetId: "p2",
  };
  const settlementBase = duelStageFacts({ stage: "SETTLEMENT", revision: 7, checkpointId: "settlement-7" });
  const settlementState = {
    ...settlementBase,
    interaction: { ...settlementBase.interaction, currentParticipantId: null },
    settlementProof,
  };
  const finalOwner = selectDuelPublicStageOwner(settlementState);
  assert.equal(finalOwner.stageOwner, "NEGATION_SETTLEMENT");
  assert.equal(finalOwner.announcement, "NEGATION_FINAL");

  const exchangeBase = duelStageFacts({ stage: "DUEL_EXCHANGE", revision: 7, checkpointId: "exchange-7" });
  const exchangeState = {
    ...exchangeBase,
    interaction: { ...exchangeBase.interaction, currentParticipantId: "p1" },
    settlementProof,
    exchangeProof: exchange,
  };
  const exchangeOwner = selectDuelPublicStageOwner(exchangeState);
  assert.equal(exchangeOwner.stageOwner, "DUEL_EXCHANGE");
  assert.equal(exchangeOwner.announcement, null);
  assert.match(exchangeOwner.semanticCopyIdentity, /DUEL_EXCHANGE:attack-1$/);
  assert.equal(selectDuelPublicStageOwner({ ...exchangeState, settlementProof: null }).announcement, null);
  assert.equal(selectDuelPublicStageOwner({
    ...exchangeState,
    settlementProof: { ...settlementProof, outcome: "ROOT_CANCELLED" },
  }).stageOwner, null);
});

test("Duel Attack narration requires the latest response and next actor on the same proven checkpoint", () => {
  const identity = { interactionId: "duel-i1", checkpointId: "exchange-8", presentationRevision: 8 };
  const interaction = {
    semantics: "PROVEN", interactionId: "duel-i1", rootFrameId: "duel-frame", activeFrameId: "duel-frame",
    checkpointId: "exchange-8", presentationRevision: 8, stage: "DUEL_EXCHANGE", sourceId: "p1",
    currentParticipantId: "p1", decisionActorId: "p1", targetIds: ["p1", "p2"], participantIds: [],
  };
  const response = {
    semantics: "PROVEN", relation: "DUEL_EXCHANGE", interactionId: "duel-i1", rootFrameId: "duel-frame",
    rootEventId: "duel-root", rootResolutionId: "resolution-1", responseEventId: "attack-1",
    responseResolutionId: "resolution-1", ordinal: 1, sourceId: "p2", targetId: "p1",
    decisionActorId: "p2", responseActorId: "p2", responseCardKind: "Attack",
  };
  const exchange = {
    semantics: "PROVEN", interactionId: "duel-i1", rootFrameId: "duel-frame", rootEventId: "duel-root",
    rootResolutionId: "resolution-1", sourceId: "p1", targetId: "p2", checkpointId: "exchange-8",
    presentationRevision: 8, responseCount: 1, currentParticipantId: "p1", decisionActorId: "p1", responses: [response],
  };
  const input = {
    stageOwner: "DUEL_EXCHANGE", identity, interaction, rootEventId: "duel-root", exchange,
    players: [{ id: "p1", name: "Test Player 1" }, { id: "p2", name: "Test Player 2" }],
  };

  assert.deepEqual(duelExchangeAttackNarration(input), {
    eventId: "attack-1", actorId: "p2", decisionActorId: "p2", targetId: "p1", ordinal: 1,
    message: "Test Player 2 played [Attack] in the Duel against Test Player 1.",
    compactMessage: "Test Player 2 played [Attack] in the Duel against Test Player 1.",
  });
  assert.equal(duelExchangeAttackNarration({
    ...input,
    interaction: { ...interaction, targetIds: ["p1"] },
  }), null);
  assert.equal(duelExchangeAttackNarration({ ...input, exchange: { ...exchange, responses: [], responseCount: 0 } }), null);
  assert.equal(duelExchangeAttackNarration({
    ...input,
    identity: { ...identity, checkpointId: "exchange-9", presentationRevision: 9 },
    interaction: { ...interaction, checkpointId: "exchange-9", presentationRevision: 9 },
  }), null);
  assert.equal(duelExchangeAttackNarration({
    ...input,
    interaction: { ...interaction, currentParticipantId: "p2", decisionActorId: "p2" },
  }), null);
  assert.equal(duelExchangeAttackNarration({ ...input, stageOwner: null }), null);
  assert.equal(duelExchangeAttackNarration({
    ...input,
    players: [{ id: "p1", name: "Test Player 1" }],
  }), null);
});

test("Duel H4 is selected from the exact committed root or response cursor", () => {
  const identity = { interactionId: "duel-i1", checkpointId: "exchange-8", presentationRevision: 8 };
  const interaction = {
    semantics: "PROVEN", interactionId: "duel-i1", rootFrameId: "duel-frame", activeFrameId: "duel-frame",
    checkpointId: "exchange-8", presentationRevision: 8, stage: "DUEL_EXCHANGE", sourceId: "p1",
    currentParticipantId: "p2", decisionActorId: "p2", targetIds: ["p1", "p2"], participantIds: [],
  };
  const root = { eventId: "duel-root", resolutionId: "duel-resolution", sourceId: "p1", targetId: "p2" };
  const responses = [
    {
      semantics: "PROVEN", relation: "DUEL_EXCHANGE", interactionId: "duel-i1", rootFrameId: "duel-frame",
      rootEventId: "duel-root", rootResolutionId: "duel-resolution", responseEventId: "attack-1",
      responseResolutionId: "duel-resolution", ordinal: 1, sourceId: "p2", targetId: "p1",
      decisionActorId: "p2", responseActorId: "p2", responseCardKind: "Attack",
      cardFaces: [{ id: "attack-eight", kind: "Attack", rank: "8", suit: "♣" }], serpentSpearFrame: false,
    },
    {
      semantics: "PROVEN", relation: "DUEL_EXCHANGE", interactionId: "duel-i1", rootFrameId: "duel-frame",
      rootEventId: "duel-root", rootResolutionId: "duel-resolution", responseEventId: "attack-2",
      responseResolutionId: "duel-resolution", ordinal: 2, sourceId: "p1", targetId: "p2",
      decisionActorId: "p1", responseActorId: "p1", responseCardKind: "Attack",
      cardFaces: [{ id: "attack-ten", kind: "Attack", rank: "10", suit: "♦" }], serpentSpearFrame: false,
    },
  ];
  const exchange = {
    semantics: "PROVEN", interactionId: "duel-i1", rootFrameId: "duel-frame", checkpointId: "exchange-8",
    presentationRevision: 8, root, responses, responseCount: responses.length,
  };
  const fact = (eventId, actorId, label) => ({
    semantics: "PROVEN", visibility: "PUBLIC", eventId, resolutionId: "duel-resolution", order: eventId === "duel-root" ? 1 : eventId === "attack-1" ? 2 : 3,
    frameId: "duel-frame", rootEventId: "duel-root", category: "CARD_PLAYED", actorId, label,
    effect: { kind: "card_play", label }, identity: { ...identity, rootFrameId: "duel-frame" },
  });
  const base = {
    stageOwner: "DUEL_EXCHANGE", identity, interaction, factCount: 1, exchange,
    rootCard: { id: "duel-face", kind: "Duel", rank: "A", suit: "♠" },
    players: [
      { id: "p1", name: "BOT 2" }, { id: "p2", name: "BOT 4" }, { id: "provider", name: "BOT 8" },
    ],
  };

  const zeroResponseCopy = duelPublicCursorNarration({
    ...base,
    exchange: { ...exchange, responses: [], responseCount: 0 },
    cursorEventId: "duel-root",
    fact: fact("duel-root", "p1", "Duel"),
  });
  assert.equal(zeroResponseCopy?.headline, "BOT 2 played [A♠ Duel] targeting BOT 4.",
    "the committed Duel root remains announced before any response exists");

  const rootCopy = duelPublicCursorNarration({
    ...base, cursorEventId: "duel-root", fact: fact("duel-root", "p1", "Duel"),
  });
  assert.equal(rootCopy?.headline, "BOT 2 played [A♠ Duel] targeting BOT 4.");
  assert.deepEqual(rootCopy?.headlineSegments.filter((segment) => segment.kind === "player").map((segment) => segment.playerId), ["p1", "p2"]);

  const firstResponseCopy = duelPublicCursorNarration({
    ...base, cursorEventId: "attack-1", fact: fact("attack-1", "p2", "Attack"),
  });
  assert.equal(firstResponseCopy?.headline, "BOT 4 played [8♣ Attack] in the Duel against BOT 2.");
  assert.deepEqual(firstResponseCopy?.headlineSegments.filter((segment) => segment.kind === "player").map((segment) => segment.playerId), ["p2", "p1"]);

  const olderRootAfterResponses = duelPublicCursorNarration({
    ...base, cursorEventId: "duel-root", fact: fact("duel-root", "p1", "Duel"),
  });
  assert.equal(olderRootAfterResponses?.headline, "BOT 2 played [A♠ Duel] targeting BOT 4.",
    "a queued root keeps its own physical face and proven target after later responses commit");
  const secondResponseCopy = duelPublicCursorNarration({
    ...base, cursorEventId: "attack-2", fact: fact("attack-2", "p1", "Attack"),
  });
  assert.equal(secondResponseCopy?.headline, "BOT 2 played [10♦ Attack] in the Duel against BOT 4.");

  const convertedContributionCopy = duelPublicCursorNarration({
    ...base,
    exchange: {
      ...exchange,
      responses: [{
        ...responses[0], responseActorId: "provider", playedAs: "attack", serpentSpearFrame: true,
        cardFaces: [
          { id: "serpent-peach", kind: "Peach", rank: "Q", suit: "♥" },
          { id: "serpent-dodge", kind: "Dodge", rank: "J", suit: "♣" },
        ],
      }],
      responseCount: 1,
    },
    cursorEventId: "attack-1",
    fact: fact("attack-1", "provider", "Attack"),
  });
  assert.equal(convertedContributionCopy?.headline,
    "BOT 8 used [Serpent Spear] to provide [Attack] for BOT 4 in the Duel against BOT 2 with [Q♥ Peach] and [J♣ Dodge].",
    "a proved delegated conversion identifies its actual provider, decision actor, target, and material faces");

  const stale = duelPublicCursorNarration({ ...base, cursorEventId: "stale-event", fact: fact("attack-2", "p1", "Attack") });
  assert.equal(stale, null);
  const wrongActor = duelPublicCursorNarration({
    ...base, cursorEventId: "attack-1", fact: fact("attack-1", "p1", "Attack"),
  });
  assert.equal(wrongActor?.headline, "A public card was played.");
  assert.doesNotMatch(wrongActor?.headline ?? "", /Duel|BOT 2|BOT 4|8♣/);
  const wrongResolution = duelPublicCursorNarration({
    ...base,
    cursorEventId: "attack-1",
    fact: { ...fact("attack-1", "p2", "Attack"), resolutionId: "different-resolution" },
  });
  assert.equal(wrongResolution?.headline, "A public card was played.",
    "a mismatched committed resolution cannot borrow the Duel target or response face");
  const wrongCheckpoint = duelPublicCursorNarration({
    ...base,
    cursorEventId: "attack-1",
    fact: { ...fact("attack-1", "p2", "Attack"), identity: { ...identity, checkpointId: "old-checkpoint", rootFrameId: "duel-frame" } },
  });
  assert.equal(wrongCheckpoint, null,
    "a stale committed checkpoint cannot enter the current exchange copy owner");
  const wrongOrdinal = duelPublicCursorNarration({
    ...base,
    exchange: { ...exchange, responses: responses.map((response, index) => index === 0 ? { ...response, ordinal: 2 } : response) },
    cursorEventId: "attack-1", fact: fact("attack-1", "p2", "Attack"),
  });
  assert.equal(wrongOrdinal, null);
});

test("opening Duel H4 keeps its proven target while the Negation window is open", () => {
  const identity = { interactionId: "duel-negation-i1", checkpointId: "duel-negation-3", presentationRevision: 3 };
  const interaction = {
    semantics: "PROVEN", interactionId: "duel-negation-i1", rootFrameId: "duel-negation-frame",
    activeFrameId: "duel-negation-frame", checkpointId: "duel-negation-3", presentationRevision: 3,
    stage: "NEGATION", sourceId: "owner", currentParticipantId: "target",
    targetIds: ["target", "owner"], participantIds: ["owner", "target"],
  };
  const root = {
    semantics: "PROVEN", interactionId: "duel-negation-i1", rootFrameId: "duel-negation-frame",
    checkpointId: "duel-negation-3", presentationRevision: 3, eventId: "committed-duel-root",
    resolutionId: "duel-negation-resolution", sourceId: "owner", targetId: "target",
    card: { id: "public-duel-face", kind: "Duel", rank: "A", suit: "♣" },
  };
  const fact = {
    semantics: "PROVEN", visibility: "PUBLIC", eventId: root.eventId, rootEventId: root.eventId,
    resolutionId: root.resolutionId, order: 12, frameId: root.rootFrameId, category: "CARD_PLAYED",
    actorId: "owner", label: "Duel", effect: { kind: "card_play", label: "Duel" },
    identity: { interactionId: root.interactionId, rootFrameId: root.rootFrameId,
      checkpointId: root.checkpointId, presentationRevision: root.presentationRevision },
  };
  const input = {
    identity, interaction, cursorEventId: root.eventId, fact, factCount: 1, root,
    players: [{ id: "owner", name: "PAC DUEL OWNER" }, { id: "target", name: "PAC DUEL TARGET" }],
  };

  const narration = duelNegationRootCursorNarration(input);
  assert.equal(narration?.headline, "PAC DUEL OWNER played [A♣ Duel] targeting PAC DUEL TARGET.");
  assert.deepEqual(narration?.headlineSegments.filter((segment) => segment.kind === "player").map((segment) => segment.playerId), ["owner", "target"]);
  assert.equal(duelNegationRootCursorNarration({ ...input, cursorEventId: "another-event" }), null);
  assert.equal(duelNegationRootCursorNarration({ ...input, interaction: { ...interaction, sourceId: "other" } }), null);

  const genericNegationNarration = {
    rootLabel: "[A♣ Duel]", eventId: root.eventId, publicSequence: fact.order,
    latestCommittedEventId: root.eventId, checkpointId: identity.checkpointId,
    phase: "WINDOW_OPEN", rootEffectState: "ACTIVE",
    headline: "PAC DUEL OWNER played [A♣ Duel].", compactHeadline: "PAC DUEL OWNER played [A♣ Duel].",
    supportingMessage: "Negation can cancel this Duel.", compactSupportingMessage: "Negation can cancel this Duel.",
    accessibleLabel: "PAC DUEL OWNER played [A♣ Duel].",
  };
  const routedNegationNarration = duelNegationRootH4Narration({
    stageOwner: "NEGATION", identity, interaction, rootEventId: root.eventId,
    rootNarration: narration, negationNarration: genericNegationNarration,
  });
  assert.equal(routedNegationNarration?.headline, narration.headline,
    "the verified root copy replaces only the generic NEGATION headline in the same H4 owner");
  assert.equal(routedNegationNarration?.supportingMessage, genericNegationNarration.supportingMessage,
    "the existing open-window support remains attached to the same H4");
  assert.equal(resolvePublicCardAnnouncementRenderCopy({
    eventId: root.eventId, message: genericNegationNarration.headline,
    negationNarration: routedNegationNarration,
  }).message, narration.headline, "the production NEGATION renderer selects the proof-bound root copy");
  assert.equal(duelNegationRootH4Narration({
    stageOwner: "DUEL_EXCHANGE", identity, interaction, rootEventId: root.eventId,
    rootNarration: narration, negationNarration: genericNegationNarration,
  }), genericNegationNarration, "a later stage cannot reuse the opening root override");
  assert.equal(duelNegationRootH4Narration({
    stageOwner: "NEGATION", identity, interaction, rootEventId: root.eventId,
    rootNarration: { ...narration, rootFrameId: "stale-frame" }, negationNarration: genericNegationNarration,
  }), genericNegationNarration, "a mismatched frame preserves the safe generic fallback");
});

test("public announcement arbitration uses unique committed checkpoints and retires older Hero copy", () => {
  const attack = { id: "attack-root", name: "Attack" };
  const oldHero = { id: "hero-cost", name: "Hero cost" };
  const nonHero = { id: "active-response", name: "Current response" };
  const timeline = ["hero-cost", "attack-root", "active-response"];

  assert.equal(selectPublicAnnouncementCandidate([
    { value: oldHero, rootEventId: "hero-cost", checkpointEventId: "hero-cost", priority: 1, supersedeOnNewerPublicPlay: true },
    { value: attack, rootEventId: "attack-root", checkpointEventId: "attack-root", priority: 2 },
  ], timeline, ["attack-root"]), attack);

  assert.equal(selectPublicAnnouncementCandidate([
    { value: oldHero, rootEventId: "hero-cost", checkpointEventId: "hero-cost", priority: 1, supersedeOnNewerPublicPlay: true },
  ], timeline, ["attack-root"]), null);

  assert.equal(selectPublicAnnouncementCandidate([
    { value: nonHero, rootEventId: "attack-root", checkpointEventId: "active-response", priority: 2 },
    { value: attack, rootEventId: "attack-root", checkpointEventId: "attack-root", priority: 9 },
  ], timeline), nonHero);

  assert.equal(selectPublicAnnouncementCandidate([
    { value: attack, rootEventId: "missing-root", checkpointEventId: "attack-root", priority: 1 },
    { value: oldHero, rootEventId: "hero-cost", checkpointEventId: "hero-cost", priority: 1 },
  ], [...timeline, "hero-cost"]), null);
});

test("a Fanjian result remains readable until a later unique public card play", () => {
  const result = { id: "fanjian-result" };
  const timeline = ["fanjian-root", "fanjian-reveal", "fanjian-result", "fanjian-damage"];
  const candidate = {
    value: result,
    rootEventId: "fanjian-root",
    checkpointEventId: "fanjian-damage",
    priority: 0,
    supersedeOnNewerPublicPlay: true,
  };

  assert.equal(selectPublicAnnouncementCandidate([candidate], timeline), result,
    "the public result remains current without a later committed card play");
  assert.equal(selectPublicAnnouncementCandidate([candidate], [...timeline, "informational-note"]), result,
    "informational messages do not retire the result");
  assert.equal(selectPublicAnnouncementCandidate([candidate], [...timeline, "attack-root"], ["attack-root"]), null,
    "a unique later public Attack or Steal root retires the old result");
  assert.equal(selectPublicAnnouncementCandidate([candidate], [...timeline, "attack-root", "attack-root"], ["attack-root"]), result,
    "ambiguous duplicate event identity cannot be used as chronology proof");
});

test("announcement copy identity is viewer-independent while geometry identity is viewer-scoped", () => {
  const identity = {
    roomCode: "ROOM",
    rootEventId: "root",
    checkpointEventId: "response-1",
    proofEventId: "response-1",
    actorId: "player-2",
    actionClass: "single-target",
  };
  assert.equal(publicAnnouncementEventCopyKey(identity), publicAnnouncementEventCopyKey(identity));
  assert.notEqual(publicAnnouncementGeometryKey("ROOM", "player-1"), publicAnnouncementGeometryKey("ROOM", "player-2"));
  assert.notEqual(publicAnnouncementEventCopyKey(identity), publicAnnouncementEventCopyKey({ ...identity, checkpointEventId: "response-2", proofEventId: "response-2" }));

  const authoritativeNegation = {
    ...identity,
    presentationStage: "NEGATION",
    serverRevision: 6,
    semanticOwner: "NEGATION",
    interactionId: "duel-interaction",
    rootFrameId: "duel-frame",
    authoritativeCheckpointId: "negation-checkpoint-6",
    latestPublicEventId: "negation-response-2",
  };
  assert.notEqual(publicAnnouncementEventCopyKey(authoritativeNegation), publicAnnouncementEventCopyKey({
    ...authoritativeNegation,
    presentationStage: "DUEL_EXCHANGE",
    semanticOwner: "DUEL_EXCHANGE",
  }));
  assert.notEqual(publicAnnouncementEventCopyKey(authoritativeNegation), publicAnnouncementEventCopyKey({
    ...authoritativeNegation,
    serverRevision: 7,
    authoritativeCheckpointId: "duel-exchange-checkpoint-7",
    latestPublicEventId: "duel-attack-1",
  }));
  assert.notEqual(publicAnnouncementEventCopyKey(authoritativeNegation), publicAnnouncementEventCopyKey({
    ...authoritativeNegation,
    latestPublicEventId: "negation-settlement-final",
  }));
});

test("same-event public copy revisions invalidate announcement delivery identity", () => {
  const base = {
    rootEventId: "same-root",
    interactionId: "same-interaction",
    cardKind: "Duel",
    publicAnnouncementIdentity: {
      latestPublicEventId: "same-event",
      checkpointId: "same-checkpoint",
      latestPublicActorId: "actor",
      serverRevision: 4,
      presentationStage: "DUEL_EXCHANGE",
      semanticOwner: "DUEL_EXCHANGE",
      interactionId: "same-interaction",
      rootFrameId: "same-frame",
    },
  };
  const first = publicCardAnnouncementCopyKey(base, "same-event", "actor", "ROOM");
  const refreshed = publicCardAnnouncementCopyKey({
    ...base,
    publicAnnouncementIdentity: { ...base.publicAnnouncementIdentity, serverRevision: 5 },
  }, "same-event", "actor", "ROOM");
  assert.notEqual(first, refreshed,
    "a revised public copy at the same event gets a new delivery key");
  assert.equal(publicCardAnnouncementCopyKey(base, "same-event", "actor", "ROOM"), first,
    "the same event revision remains stable across an unchanged refresh");
});

test("measured announcement geometry identity is stable per viewer and invalidates on layout changes", () => {
  const base = {
    viewerKey: publicAnnouncementGeometryKey("ROOM", "viewer-1"),
    layoutRevision: "viewer-1:0:144:384:768",
    viewport: { left: 0, top: 0, right: 390, bottom: 844 },
    table: { left: 8, top: 148, right: 382, bottom: 780 },
    seats: [
      { anchorId: "viewer-2", rect: { left: 12, top: 160, right: 128, bottom: 272 } },
      { anchorId: "viewer-1", rect: { left: 140, top: 160, right: 250, bottom: 272 } },
    ],
    anchor: { left: 164, top: 404, right: 226, bottom: 496 },
    protectedRects: [
      { kind: "visible-countdown", identity: "", rect: { left: 300, top: 712, right: 370, bottom: 760 } },
    ],
  };
  const identity = publicAnnouncementGeometryIdentity(base);
  assert.equal(publicAnnouncementGeometryIdentity({ ...base, seats: [...base.seats].reverse() }), identity);
  assert.notEqual(publicAnnouncementGeometryIdentity({
    ...base,
    viewerKey: publicAnnouncementGeometryKey("ROOM", "viewer-2"),
  }), identity);
  assert.notEqual(publicAnnouncementGeometryIdentity({
    ...base,
    layoutRevision: "viewer-1:0:144:384:720",
  }), identity);
  assert.notEqual(publicAnnouncementGeometryIdentity({
    ...base,
    viewport: { ...base.viewport, bottom: 700 },
  }), identity);
  assert.notEqual(publicAnnouncementGeometryIdentity({
    ...base,
    viewport: { left: 0, top: 0, right: 844, bottom: 390 },
  }), identity, "a refresh after rotation must remeasure in the new viewport geometry");
  assert.notEqual(publicAnnouncementGeometryIdentity({
    ...base,
    protectedRects: [{ ...base.protectedRects[0], rect: { ...base.protectedRects[0].rect, top: 690 } }],
  }), identity);
});

test("announcement copy lifecycle advances UNSEEN to ACTIVE to READING to RETIRED without regression", () => {
  let state = { eventCopyKey: "", stage: "UNSEEN" };
  state = transitionPublicAnnouncementCopyLifecycle(state, { eventCopyKey: "root:response-1", stage: "ACTIVE" });
  assert.deepEqual(state, { eventCopyKey: "root:response-1", stage: "ACTIVE" });
  state = transitionPublicAnnouncementCopyLifecycle(state, { eventCopyKey: "root:response-1", stage: "READING" });
  assert.deepEqual(state, { eventCopyKey: "root:response-1", stage: "READING" });
  state = transitionPublicAnnouncementCopyLifecycle(state, { eventCopyKey: "root:response-1", stage: "ACTIVE" });
  assert.deepEqual(state, { eventCopyKey: "root:response-1", stage: "READING" });
  state = transitionPublicAnnouncementCopyLifecycle(state, null);
  assert.deepEqual(state, { eventCopyKey: "root:response-1", stage: "RETIRED" });
  state = transitionPublicAnnouncementCopyLifecycle(state, { eventCopyKey: "root:response-2", stage: "ACTIVE" });
  assert.deepEqual(state, { eventCopyKey: "root:response-2", stage: "ACTIVE" },
    "a newer public event interrupts the retired event and starts its own copy lifecycle");
});

test("stale ownership cleanup cannot clear a newer viewer or scope generation", () => {
  const current = { roomCode: "ROOM", viewerId: "viewer-2", actionKey: "root", scopeGeneration: "root:viewer-2" };
  assert.equal(canClearPublicJourneyOwnership(current, { ...current, viewerId: "viewer-1", scopeGeneration: "root:viewer-1" }), false);
  assert.equal(canClearPublicJourneyOwnership(current, { ...current, scopeGeneration: "older-generation" }), false);
  assert.equal(canClearPublicJourneyOwnership(current, current), true);
});

test("T3 single-target root ownership survives Negation, target choice, and settlement wrappers", () => {
  const root = action({
    key: "negation-read:root",
    cardKind: "Steal",
    cardFace: { id: "physical-steal-card", kind: "Steal", suit: "♠", rank: "7" },
    motion: { type: "single-target", scopeKey: "room:root-event", freshEventIds: ["root-event"] },
  });
  const settlement = {
    ...root,
    key: "steal-settlement:root-event:settlement-event",
    motion: { type: "single-target", scopeKey: "room:root-event", freshEventIds: [] },
    settlement: { eventId: "settlement-event", outcome: "STEAL_RESOLVED", exiting: false },
  };

  const owner = publicCardJourneyOwnershipIdentity(root, "ROOM");
  assert.equal(publicCardJourneyOwnershipIdentity(settlement, "ROOM"), owner);
  assert.notEqual(publicCardJourneyOwnershipIdentity({ ...settlement, rootEventId: "next-root" }, "ROOM"), owner);
  assert.notEqual(publicCardJourneyOwnershipIdentity({ ...settlement, cardFace: { ...root.cardFace, id: "other-physical-card" } }, "ROOM"), owner);
  assert.notEqual(publicCardJourneyOwnershipIdentity({ ...settlement, sourceId: "other-author" }, "ROOM"), owner);
});

test("LUST compact copy preserves full player identities and follows the proven actor id", () => {
  const first = { id: "participant-3", name: "Test Player 3" };
  const second = { id: "participant-4", name: "Test Player 4" };
  assert.equal(compactLustDuelOrderMessage(first, second, first), "Test Player 3 first\nTest Player 4 second");
  assert.equal(compactLustDuelOrderMessage(first, second, second), "Test Player 3 second\nTest Player 4 first");
  assert.equal(compactLustDuelOrderMessage(
    { id: "one", name: "玩家姓名特别特别特别长测试乙甲乙丙丁" },
    { id: "two", name: "測試玩家4號辛壬癸甲乙丙丁戊" },
    { id: "one", name: "玩家姓名特别特别特别长测试乙甲乙丙丁" },
  ), "玩家姓名特别特别特别长测试乙甲乙丙丁 first\n測試玩家4號辛壬癸甲乙丙丁戊 second");
  assert.equal(compactLustDuelOrderMessage(first, second, { id: "unproven", name: "Unknown" }), null);
  assert.equal(compactLustDuelAttackMessage("玩家姓名特别特别特别长测试乙", "Test Player 4"), "玩家姓名特别特别特别长测试乙 attacks Test Player 4");
  assert.equal(compactLustDuelResultMessage("玩家姓名特别特别特别长测试乙", "Test Player 4", 1), "Duel: 玩家姓名特别特别特别长测试乙 failed Attack; 1 damage from Test Player 4.");
});

test("public battle announcements keep proof-backed event meaning in concise copy", () => {
  assert.equal(publicCardAnnouncement(
    action({ cardKind: "Attack" }), "Source played Attack targeting Target", "Source", "Source", "Target",
  ), "Source played [Attack] on Target.");

  assert.equal(publicCardAnnouncement(
    action({ cardKind: "Duel", cardLabel: "DUEL" }), "Source played Duel targeting Target", "Source", "Source", "Target",
  ), "Source played [Duel] on Target.");

  assert.equal(publicCardAnnouncement(
    action({ settlement: { eventId: "dodge-event", outcome: "ATTACK_BLOCKED_BY_DODGE", exiting: false } }),
    "Target played Dodge against Source's Attack", "Target", "Source", "Target",
  ), "Target played [Dodge] against Source's [Attack].");

  assert.equal(publicCardAnnouncement(
    action({ cardLabel: "NEGATION" }), "Counter played Negation to counter Duel", "Counter", "Source", "Target",
  ), "A public effect resolved.");

  assert.equal(publicCardAnnouncement(
    action({ cardKind: "Dismantle", cardLabel: "BURNING BRIDGE", settlement: { eventId: "settlement", outcome: "DISMANTLE_RESOLVED", exiting: false } }),
    "Source played Burning Bridge targeting Target", "Source", "Source", "Target",
  ), "Source resolved [Burning Bridges] on Target.");

  assert.equal(publicCardAnnouncement(
    action({ cardLabel: "STEAL", settlement: {
      eventId: "steal-hand", outcome: "STEAL_RESOLVED", exiting: false,
      targetCardMovement: { sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: "hand", destinationOwnerId: "source" },
    } }),
    "Source played Steal targeting Target", "Source", "Source", "Target",
  ), "Source took 1 hidden card from Target (Hand).");

  assert.equal(publicCardAnnouncement(
    action({ cardLabel: "STEAL", settlement: {
      eventId: "steal-equipment", outcome: "STEAL_RESOLVED", exiting: false,
      targetCardMovement: {
        sourceZone: "equipment", affectedCardOwnerId: "target", destinationZone: "hand", destinationOwnerId: "source",
        affectedCardFace: { id: "public-equipment", kind: "ZhugeCrossbow", suit: "♦", rank: "A" },
      },
    } }),
    "Source played Steal targeting Target", "Source", "Source", "Target",
  ), "Source took [A♦ Zhuge Crossbow] from Target (Equipment).");

  assert.equal(publicCardAnnouncement(
    action({ cardLabel: "STEAL", settlement: {
      eventId: "steal-judgement", outcome: "STEAL_RESOLVED", exiting: false,
      targetCardMovement: {
        sourceZone: "judgement", affectedCardOwnerId: null, destinationZone: "hand", destinationOwnerId: "source",
        affectedCardFace: { id: "public-judgement", kind: "Lightning", suit: "♣", rank: "K" },
      },
    } }),
    "Source played Steal targeting Target", "Source", "Source", "Target",
  ), "Source took [K♣ Lightning] from Target (Judgement).");

  assert.equal(publicCardAnnouncement(
    action({ cardLabel: "STEAL", settlement: {
      eventId: "steal-mismatched-judgement", outcome: "STEAL_RESOLVED", exiting: false,
      targetCardMovement: {
        sourceZone: "judgement", affectedCardOwnerId: "target", destinationZone: "hand", destinationOwnerId: "source",
        affectedCardFace: { id: "unproven-judgement", kind: "Lightning", suit: "♣", rank: "K" },
      },
    } }),
    "Source played Steal targeting Target", "Source", "Source", "Target",
  ), "Source resolved a card on Target.");

  assert.equal(publicCardAnnouncement(
    action({ cardLabel: "STEAL", settlement: {
      eventId: "steal-mismatched-hand", outcome: "STEAL_RESOLVED", exiting: false,
      targetCardMovement: {
        sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: "hand", destinationOwnerId: "source",
        affectedCardFace: { id: "must-stay-private", kind: "Peach", suit: "♥", rank: "7" },
      },
    } }),
    "Source played Steal targeting Target", "Source", "Source", "Target",
  ), "Source resolved a card on Target.");

  assert.equal(publicCardAnnouncement(
    action({ cardLabel: "STEAL", settlement: { eventId: "cancelled-steal", outcome: "ROOT_CANCELLED", exiting: false } }),
    "Source played Steal targeting Target", "Counter", "Source", "Target",
  ), "Counter's [Negation] cancelled Source's a card on Target.");

  assert.equal(publicCardAnnouncement(
    action({ cardKind: "Dismantle", cardLabel: "BURNING BRIDGE", settlement: {
      ...dismantleIdentity, eventId: "dismantle-hand", outcome: "DISMANTLE_RESOLVED", exiting: false,
      targetCardMovement: {
        sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: "discard", destinationOwnerId: null,
        affectedCardFace: { id: "discarded-card", kind: "Peach", suit: "♥", rank: "3" },
      },
    } }),
    "Source played Burning Bridge targeting Target", "Source", "Source", "Target",
  ), "Source discarded [3♥ Peach] from Target (Hand).");

  for (const [zone, cardFace, ownerId] of [
    ["equipment", { id: "discarded-equipment", kind: "NioShield", suit: "♠", rank: "2" }, "target"],
    ["judgement", { id: "discarded-judgement", kind: "Lightning", suit: "♦", rank: "A" }, null],
  ]) {
    assert.equal(publicCardAnnouncement(
      action({ cardKind: "Dismantle", cardLabel: "BURNING BRIDGE", settlement: {
        ...dismantleIdentity, eventId: `dismantle-${zone}`, outcome: "DISMANTLE_RESOLVED", exiting: false,
        targetCardMovement: {
          sourceZone: zone, affectedCardOwnerId: ownerId, destinationZone: "discard", destinationOwnerId: null,
          affectedCardFace: cardFace,
        },
      } }),
      "Source played Burning Bridge targeting Target", "Source", "Source", "Target",
    ), `Source discarded ${zone === "equipment" ? "[2♠ Nio Shield]" : "[A♦ Lightning]"} from Target (${zone === "judgement" ? "Judgement" : "Equipment"}).`);
  }

  assert.equal(publicCardAnnouncement(
    action({ cardKind: "RainingArrows", cardLabel: "RAINING ARROWS", publicResolvedCount: { count: 4, noun: "targets" },
      ariaLabel: "Source played [Raining Arrows]. 4 targets resolved.",
      settlement: { eventId: "settlement", outcome: "GROUP_RESOLVED", exiting: false } }),
    "Source played Raining Arrows. 4 targets resolved.", "Source", "Source", null,
  ), "Source played [Raining Arrows]. 4 targets resolved.");

  assert.equal(publicCardAnnouncement(
    action({ cardKind: undefined, cardLabel: "SOWING DISTRUST",
      ariaLabel: "Source used Sowing Distrust on Target; suits matched.",
      settlement: { eventId: "settlement", outcome: "SUITS_MATCHED", exiting: false } }),
    "Source used Sowing Distrust targeting Target. Resolved: suits matched", "Source", "Source", "Target",
  ), "Source used Sowing Distrust on Target; suits matched.");

  assert.equal(publicCardAnnouncement(
    action(), "Target used Deflection, discarding Dodge and redirecting Attack to Third.", "Target", "Source", "Third",
  ), "A public effect resolved.");
});

test("Bumper Harvest announcement fails closed without a proven narration", () => {
  const harvestAction = action({
    targetId: null,
    cardFace: { id: "harvest-root", kind: "BumperHarvest" },
    cardLabel: "BUMPER HARVEST",
    ariaLabel: "JD played Bumper Harvest.",
    phaseNotice: "NEGATION MAY BE PLAYED",
    motion: { type: "negation", scopeKey: "room:harvest", freshEventIds: ["root-event"] },
    harvestEffectRecipient: { participantId: "chooser-3", participantName: "Test Player 3" },
  });
  assert.equal(publicCardAnnouncement(
    harvestAction, harvestAction.ariaLabel, "JD", "JD", null,
  ), "JD played [Bumper Harvest].");
  assert.equal(publicCardAnnouncement(
    { ...harvestAction, harvestEffectRecipient: { participantId: "source", participantName: "JD" } },
    harvestAction.ariaLabel, "JD", "JD", null,
  ), "JD played [Bumper Harvest].");

  const unprovenHarvest = { ...harvestAction, harvestEffectRecipient: undefined };
  assert.equal(publicCardAnnouncement(
    unprovenHarvest, unprovenHarvest.ariaLabel, "JD", "JD", null,
  ), "JD played [Bumper Harvest].");

  const firstNegation = {
    ...harvestAction,
    responses: [{ eventId: "negation-event", ordinal: 1, actorId: "responder-4", actorName: "Test Player 4" }],
  };
  assert.equal(publicCardAnnouncement(
    firstNegation,
    "Test Player 4 played Negation to counter Bumper Harvest's effect on Test Player 3",
    "Test Player 4", "JD", null,
  ), "JD played [Bumper Harvest].");
  assert.equal(publicCardAnnouncement(
    { ...firstNegation, harvestEffectRecipient: undefined },
    "Test Player 4 played Negation to counter Bumper Harvest's effect on Test Player 3",
    "Test Player 4", "JD", null,
  ), "JD played [Bumper Harvest].");

  const counterNotice = "Test Player 2 played Negation to counter Negation 1";
  assert.equal(publicCardAnnouncement(
    { ...firstNegation, responses: [firstNegation.responses[0], { eventId: "counter-event", ordinal: 2, actorId: "responder-2", actorName: "Test Player 2" }] },
    counterNotice, "Test Player 2", "JD", null,
  ), "JD played [Bumper Harvest].");
  const committedCounterCopy = "Test Player 2 counters Test Player 4's Negation. Test Player 3's pick is restored.";
  const committedNarration = {
    rootLabel: "Bumper Harvest", eventId: "counter-settlement", latestCommittedEventId: "counter-settlement",
    checkpointId: "checkpoint-counter", phase: "FINAL", rootEffectState: "ACTIVE",
    headline: committedCounterCopy, compactHeadline: committedCounterCopy, supportingMessage: "",
    compactSupportingMessage: "", accessibleLabel: committedCounterCopy,
  };
  const renderedCopy = publicCardCommittedFactCopy({ ...firstNegation, publicNegationNarration: committedNarration }, {
    message: counterNotice, compactMessage: counterNotice,
  });
  assert.deepEqual(renderedCopy, {
    message: committedCounterCopy, compactMessage: committedCounterCopy, accessibleLabel: committedCounterCopy,
  });
  assert.equal(publicCardAnnouncement({ ...firstNegation, settlement: { eventId: "settled", outcome: "ROOT_CANCELLED", exiting: false } }, "", "Test Player 4", "JD", null), "JD played [Bumper Harvest].");
});

test("Duel H4 copy contains committed facts only", () => {
  const rootFact = "King played [Duel] on Test Player 4.";
  assert.deepEqual(publicCardCommittedFactCopy(
    action({ phaseNotice: "NEGATION MAY BE PLAYED" }),
    { message: rootFact, compactMessage: "King: [Duel] on Test Player 4" },
  ), { message: rootFact, compactMessage: "King: [Duel] on Test Player 4" });

  for (const headline of [
    "Test Player 2's [Negation] cancelled King’s [Duel] effect on Test Player 4.",
    "Test Player 3's [Negation] restored King’s [Duel] effect on Test Player 4.",
  ]) {
    const narration = {
      rootLabel: "Duel",
      eventId: "committed-negation",
      latestCommittedEventId: "committed-negation",
      checkpointId: "checkpoint-2",
      phase: "WINDOW_OPEN",
      rootEffectState: headline.includes("restored") ? "ACTIVE" : "BLOCKED",
      headline,
      compactHeadline: headline,
      supportingMessage: "",
      compactSupportingMessage: "",
      accessibleLabel: headline,
    };
    const copy = publicCardCommittedFactCopy(action({ phaseNotice: "NEGATION RESPONSE", publicNegationNarration: narration }), {
      message: rootFact,
      compactMessage: "King: Duel on Test Player 4",
    });
    assert.deepEqual(copy, { message: headline, compactMessage: headline, accessibleLabel: headline });
  }
});

test("Dismantle H4 uses event-matched public discard facts; hidden Steal Hand identity stays private", () => {
  const makeAction = (overrides = {}) => action({
    cardKind: "Dismantle",
    cardLabel: "BURNING BRIDGE",
    cardFace: { id: "dismantle-root", kind: "Dismantle", suit: "♠", rank: "4" },
    ariaLabel: "Source played Burning Bridge targeting Target",
    settlement: {
      ...dismantleIdentity,
      eventId: "dismantle-settlement",
      outcome: "DISMANTLE_RESOLVED",
      exiting: false,
      targetCardMovement: {
        sourceZone: "hand",
        affectedCardOwnerId: "target",
        destinationZone: "discard",
        destinationOwnerId: null,
        affectedCardFace: { id: "discarded-peach", kind: "Peach", suit: "♥", rank: "3" },
      },
    },
    publicNoticeEventId: "dismantle-settlement",
    ...overrides,
  });

  const copy = publicCardAnnouncement(makeAction(), "Source played Burning Bridge targeting Target", "Source", "Source", "Target");
  assert.equal(copy, "Source discarded [3♥ Peach] from Target (Hand).");

  const mismatched = publicCardAnnouncement(makeAction({ publicNoticeEventId: "different-event" }), "Source played Burning Bridge targeting Target", "Source", "Source", "Target");
  assert.equal(mismatched, "Source resolved [Burning Bridges] on Target.");

  const hiddenSteal = publicCardAnnouncement(makeAction({
    cardKind: "Steal",
    cardLabel: "STEAL",
    cardFace: { id: "steal-root", kind: "Steal", suit: "♣", rank: "7" },
    publicNoticeEventId: undefined,
    settlement: {
      eventId: "steal-settlement",
      outcome: "STEAL_RESOLVED",
      exiting: false,
      targetCardMovement: {
        sourceZone: "hand",
        affectedCardOwnerId: "target",
        destinationZone: "hand",
        destinationOwnerId: "source",
        affectedCardFace: { id: "secret-hand-card", kind: "Peach", suit: "♥", rank: "3" },
      },
    },
  }), "Source played Steal targeting Target", "Source", "Source", "Target");
  assert.equal(hiddenSteal, "Source resolved [Steal] on Target.");
  assert.doesNotMatch(hiddenSteal, /secret-hand-card|Peach|♥3/);
});

test("public announcement typography is readable and never truncates its verified sentence", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const overrides = readFileSync(new URL("../app/sequence-overrides.css", import.meta.url), "utf8");
  const page = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
  const choiceStage = readFileSync(new URL("../app/battlefield-choice-stage.tsx", import.meta.url), "utf8");
  const announcement = css.match(/\.public-card-display-journey-copy\{([^}]+)\}/)?.[1] ?? "";
  const text = css.match(/^\.public-card-display-journey-copy>b\{([^}]+)\}/m)?.[1] ?? "";
  assert.match(announcement, /520px/);
  assert.match(announcement, /z-index:38/);
  assert.match(announcement, /pointer-events:none/, "H4 stays informational and passes pointer input through");
  assert.match(text, /font:600 15px\/1\.2 Arial,sans-serif/);
  assert.match(text, /letter-spacing:\.01em/);
  assert.doesNotMatch(text, /line-clamp|overflow:hidden/);
  assert.match(css, /\.public-card-display-journey\[data-public-card-motion="lust-cost"\]>.public-card-display-journey-copy>b,\.public-card-display-journey\[data-public-card-motion="lust-duel"\]>.public-card-display-journey-copy>b\{white-space:pre-line\}/);
  assert.match(css, /\.public-card-display-journey\[data-public-card-motion="lust-cost"\][^}]*overflow:visible[^}]*-webkit-line-clamp:unset/);
  assert.doesNotMatch(css, /data-public-card-announcement-long-names/);
  assert.match(overrides, /\.game-shell \.public-card-display-journey\.is-harvest-pool-active > \.public-card-display-journey-copy \{\s*z-index: 38;/);
  assert.match(overrides, /\.public-card-display-journey\[data-public-card-kind="Dismantle"\] > \.public-card-display-journey-copy[\s\S]*?z-index: 38;/);
  assert.match(overrides, /\.game-shell \.play-table:has\(> \.public-card-display-journey > \.public-card-journey-card\.is-current\[data-public-card-journey-phase="reveal"\]\):not\(:has\(> \.battlefield-choice-stage\)\):not\(:has\(> \.card-pool-target-stage\)\):not\(:has\(> \.end-turn-confirmation-stage\)\) > \.public-activity-chip \{\s*z-index: 35;/,
    "during a passive reveal, PAC sits above the journey stack unless an interactive stage is present");
  const pac = overrides.match(/\.game-shell \.play-table > \.public-activity-chip \{([^}]+)\}/)?.[1] ?? "";
  assert.match(pac, /pointer-events:\s*none/, "PAC remains informational and passes pointer input through");
  assert.match(overrides, /\.card-pool-target-stage\[data-choice-mode="actor-target-select"\]:not\(\[data-target-card-pool-ready="true"\]\)[\s\S]*?visibility: hidden !important;[\s\S]*?pointer-events: none !important;/);
  assert.match(page, /aria-hidden=\{!pendingTargetCardPoolPlacement\.ready\}/);
  assert.match(page, /data-target-card-pool-layout="central"/);
  assert.match(choiceStage, /readiness\.placementKey === placementKey && readiness\.ready/);
  assert.match(overrides, /\.public-dismantle-card-suit-rank\.is-red \{ color: #a51d18; \}/);
  assert.match(overrides, /\.public-dismantle-card-suit-rank\.is-black \{ color: #171914; \}/);
  assert.match(overrides, /\.public-dismantle-card-name \{[\s\S]*?font-weight: 800;/);
  assert.doesNotMatch(css, /public-card-display-journey-copy\.is-condensed/);
});


test("mobile H4 width preserves real narrow corridors and desktop geometry", async () => {
  const { publicH4WidthLimit } = await import("../game/public-h4-copy.ts");
  assert.equal(publicH4WidthLimit(440, 424, 424), 340);
  assert.equal(publicH4WidthLimit(390, 374, 374), 340);
  assert.equal(publicH4WidthLimit(320, 304, 304), 288);
  assert.equal(publicH4WidthLimit(440, 220, 424), 220);
  assert.equal(publicH4WidthLimit(900, 884, 884), 520);
});

test("typed H4 names preserve exact text and accessible narration, without guessing substrings", async () => {
  const { publicH4Copy, matchingPublicH4Segments } = await import("../game/public-h4-copy.ts");
  const { PublicSkillEventAnnouncementLayer } = await import("../app/public-card-display.tsx");
  const copy = publicH4Copy([{ id: "proven-player", name: "Attack the very long player name" }, " used Beauty and drew 1 card."]);
  assert.equal(copy.segments.map((part) => part.text).join(""), copy.message);
  assert.equal(matchingPublicH4Segments("A different event", copy.segments), undefined);
  const html = renderToStaticMarkup(React.createElement(PublicSkillEventAnnouncementLayer, {
    announcement: { semantics: "PROVEN", kind: "SKILL_OUTCOME", eventId: "event", rootEventId: "root",
      sourceId: "proven-player", proofEventId: "event", phase: "DRAWN", heading: "BEAUTY", exiting: false, ...copy },
    roomCode: "ROOM", viewerId: "observer",
  }));
  assert.match(html, /class="message-player-name public-h4-player" data-player-id="proven-player" data-public-player-id="proven-player"/);
  assert.ok(html.includes(`aria-label="${copy.message}"`));
  const plain = publicCardAnnouncementCopy({ sourceId: "p1", targetId: null, rootEventId: "legacy", cardLabel: "Attack" },
    "A card named Attack does something.", null, "p1", "Attack", null, {});
  assert.equal(plain.segments, undefined, "legacy prose is not parsed for a name that happens to match card text");
});

test("a direct exact-root opening H4 uses one physical face token across copy and player segments", () => {
  const physicalFace = { id: "root-attack-card", kind: "Attack", rank: "Q", suit: "♦" };
  const exactRoot = publicCardAnnouncementCopy(action({
    rootEventId: "root-event",
    sourceId: "source-id",
    targetId: "target-id",
    cardKind: "Attack",
    cardFace: physicalFace,
  }), "", "Source", "source-id", "Source", "Target", {}, "root-event");

  assert.equal(exactRoot.message, "Source played [Q♦ Attack] on Target.");
  assert.equal(exactRoot.compactMessage, undefined, "the normal compact surface reuses the exact opening message");
  assert.equal(exactRoot.accessibleLabel, exactRoot.message);
  assert.deepEqual(exactRoot.segments, [
    { kind: "player", playerId: "source-id", text: "Source" },
    { kind: "text", text: " played " },
    { kind: "text", text: "[Q♦ Attack]" },
    { kind: "text", text: " on " },
    { kind: "player", playerId: "target-id", text: "Target" },
    { kind: "text", text: "." },
  ]);
  assert.equal(exactRoot.segments.map((segment) => segment.text).join(""), exactRoot.message);

  const settledRoot = publicCardAnnouncement({
    rootEventId: "root-event",
    sourceId: "source-id",
    cardKind: "DrawTwo",
    cardFace: { id: "root-draw-two", kind: "DrawTwo", rank: "Q", suit: "♣" },
    publicResolvedCount: { count: 2, noun: "cards" },
    settlement: { eventId: "root-event", outcome: "GROUP_RESOLVED", exiting: false },
  }, "", "Source", "Source", null, null, "root-event");
  assert.equal(settledRoot, "Source played [Something Out of Nothing]. 2 cards resolved.",
    "the H4 settlement sentence retains its established kind-only wording");

  const staleRoot = publicCardAnnouncementCopy({
    sourceId: "source-id", targetId: "target-id", rootEventId: "older-root",
    cardKind: "Attack", cardFace: physicalFace,
  }, "", "Source", "source-id", "Source", "Target", {}, "newer-event");
  assert.equal(staleRoot.message, "Source played [Attack] on Target.");
  assert.doesNotMatch(staleRoot.message, /Q♦/);

  const mismatchedEffectiveKind = publicCardAnnouncementCopy({
    sourceId: "source-id", targetId: "target-id", rootEventId: "root-event",
    cardKind: "Dodge", cardFace: physicalFace,
  }, "", "Source", "source-id", "Source", "Target", {}, "root-event");
  assert.equal(mismatchedEffectiveKind.message, "Source played [Dodge] on Target.");
});

test("exact root CardFace repairs only matching kind-only opening narration and Duel notice", async () => {
  const { publicH4CardKindReference, publicH4Copy } = await import("../game/public-h4-copy.ts");
  const rootEventId = "root-event";
  const source = { id: "source-id", name: "Source" };
  const target = { id: "target-id", name: "Target" };
  const attackFace = { id: "root-attack", kind: "Attack", rank: "Q", suit: "♦" };
  const attackHeadline = publicH4Copy([
    source, " played ", publicH4CardKindReference("Attack"), " targeting ", target, ".",
  ]);
  const attackNarration = {
    eventId: rootEventId, rootEventId, actorId: source.id,
    headline: attackHeadline.message, headlineSegments: attackHeadline.segments,
    compactHeadline: attackHeadline.message, accessibleLabel: attackHeadline.message,
  };
  const attackCopy = publicCardAnnouncementCopy(action({
    rootEventId, sourceId: source.id, targetId: target.id, cardKind: "Attack", cardFace: attackFace,
    publicInteractionNarration: attackNarration,
  }), attackHeadline.message, source.name, source.id, source.name, target.name, {}, rootEventId);
  assert.equal(attackCopy.message, "Source played [Q♦ Attack] targeting Target.");
  assert.equal(attackCopy.compactMessage, attackCopy.message);
  assert.equal(attackCopy.accessibleLabel, attackCopy.message);
  assert.equal(attackCopy.segments.map((segment) => segment.text).join(""), attackCopy.message);
  assert.deepEqual(attackCopy.segments.filter((segment) => segment.kind === "player").map((segment) => segment.playerId),
    [source.id, target.id]);

  const duelFace = { id: "root-duel", kind: "Duel", rank: "A", suit: "♣" };
  const duelCopy = publicCardAnnouncementCopy(action({
    rootEventId, sourceId: source.id, targetId: target.id, cardKind: "Duel", cardFace: duelFace,
    motion: { type: "duel", scopeKey: "room:duel" },
    publicNoticeEventId: rootEventId,
    publicNotice: "Source played [Duel].",
  }), "Source played [Duel].", source.name, source.id, source.name, target.name, {}, rootEventId);
  assert.equal(duelCopy.message, "Source played [A♣ Duel] targeting Target.");
  assert.equal(duelCopy.compactMessage, duelCopy.message);
  assert.equal(duelCopy.accessibleLabel, duelCopy.message);
  assert.equal(duelCopy.segments.map((segment) => segment.text).join(""), duelCopy.message);
  assert.deepEqual(duelCopy.segments.filter((segment) => segment.kind === "player").map((segment) => segment.playerId),
    [source.id, target.id]);

  const duelWithoutRosterTarget = publicCardAnnouncementCopy(action({
    rootEventId, sourceId: source.id, targetId: target.id, cardKind: "Duel", cardFace: duelFace,
    motion: { type: "duel", scopeKey: "room:duel" }, publicNoticeEventId: rootEventId,
    publicNotice: "Source played [Duel].",
  }), "Source played [Duel].", source.name, source.id, source.name, null, {}, rootEventId);
  assert.equal(duelWithoutRosterTarget.message, "Source played [A♣ Duel].",
    "without the roster-backed target name the repair must not infer a target");

  const equipmentFace = { id: "root-weapon", kind: "ZhugeCrossbow", rank: "A", suit: "♣" };
  const equipmentHeadline = publicH4Copy([source, " equipped ", publicH4CardKindReference("ZhugeCrossbow"), "."]);
  const equipmentCopy = publicCardAnnouncementCopy(action({
    rootEventId, sourceId: source.id, targetId: null, cardKind: "ZhugeCrossbow", cardFace: equipmentFace,
    publicInteractionNarration: {
      eventId: rootEventId, rootEventId, actorId: source.id,
      headline: equipmentHeadline.message, headlineSegments: equipmentHeadline.segments,
      compactHeadline: equipmentHeadline.message, accessibleLabel: equipmentHeadline.message,
    },
  }), equipmentHeadline.message, source.name, source.id, source.name, null, {}, rootEventId);
  assert.equal(equipmentCopy.message, "Source equipped [A♣ Zhuge Crossbow].");

  const negationFace = { id: "root-negation", kind: "Negation", rank: "2", suit: "♣" };
  const negationHeadline = publicH4Copy([source, " played ", publicH4CardKindReference("Negation"), "."]);
  const committedNegationCopy = publicCardCommittedFactCopy(action({
    rootEventId, sourceId: source.id, targetId: null, cardKind: "Negation", cardFace: negationFace,
    publicNegationNarration: {
      rootLabel: "Negation", eventId: rootEventId, phase: "WINDOW_OPEN", rootEffectState: "ACTIVE",
      headline: negationHeadline.message, headlineSegments: negationHeadline.segments,
      compactHeadline: negationHeadline.message, supportingMessage: "", compactSupportingMessage: "",
      accessibleLabel: negationHeadline.message,
    },
  }), { message: negationHeadline.message, segments: negationHeadline.segments });
  assert.equal(committedNegationCopy.message, "Source played [2♣ Negation].");

  const settled = publicCardAnnouncementCopy(action({
    rootEventId, sourceId: source.id, targetId: target.id, cardKind: "Attack", cardFace: attackFace,
    settlement: { eventId: rootEventId, outcome: "GROUP_RESOLVED", exiting: false },
    publicInteractionNarration: attackNarration,
  }), attackHeadline.message, source.name, source.id, source.name, target.name, {}, rootEventId);
  assert.equal(settled.message, attackHeadline.message, "settlement narration retains kind-only established copy");

  const skillNotice = "Source used a Duel skill with [Duel].";
  const skillCopy = publicCardAnnouncementCopy(action({
    rootEventId, sourceId: source.id, targetId: target.id, cardKind: "Duel", cardFace: duelFace,
    publicNoticeEventId: rootEventId, publicNotice: skillNotice,
    motion: { type: "duel", scopeKey: "room:skill" },
  }), skillNotice, source.name, source.id, source.name, target.name, {}, rootEventId);
  assert.equal(skillCopy.message, skillNotice, "non-generic skill copy is never rewritten");
});

test("exact Dodge and Negation response H4 is bound to the current public response event", async () => {
  const { publicH4CardFaceReference, publicH4CardKindReference, publicH4Copy } = await import("../game/public-h4-copy.ts");
  const attacker = { id: "attacker", name: "Attacker" };
  const defender = { id: "defender", name: "Defender" };
  const target = { id: "target", name: "Target" };
  const dodgeFace = { id: "dodge-response", kind: "Dodge", rank: "8", suit: "♥" };
  const attackFace = { id: "attack-root-face", kind: "Attack", rank: "7", suit: "♠" };
  const genericDodge = publicH4Copy([
    defender, " played ", publicH4CardKindReference("Dodge"), " against ", attacker, "'s ", publicH4CardKindReference("Attack"), ".",
  ]);
  const exactDodge = publicH4Copy([
    defender, " played ", publicH4CardFaceReference(dodgeFace), " against ", attacker, "'s ",
    publicH4CardFaceReference(attackFace), " on ", target, ".",
  ]);
  const dodgeAction = {
    rootEventId: "attack-root", sourceId: attacker.id, targetId: target.id, cardKind: "Attack",
    cardFace: attackFace,
    motion: { type: "attack-dodge", scopeKey: "ROOM:attack", rootFresh: false, responseFresh: true, deflectionFresh: false },
    settlement: { eventId: "dodge-event", outcome: "ATTACK_BLOCKED_BY_DODGE" },
    response: { eventId: "dodge-event", actorId: defender.id, actorName: defender.name, cardFace: dodgeFace,
      semanticAction: "DODGE", ariaLabel: `${defender.name} played [Dodge] against ${attacker.name}'s [Attack] on ${target.name}` },
    publicInteractionNarration: { eventId: "dodge-event", rootEventId: "attack-root", actorId: defender.id,
      headline: genericDodge.message, headlineSegments: genericDodge.segments,
      compactHeadline: genericDodge.message, accessibleLabel: genericDodge.message },
    publicNegationNarration: { rootLabel: "Attack", eventId: "attack-root", phase: "WINDOW_OPEN", rootEffectState: "ACTIVE",
      headline: "Attacker played [Attack].", compactHeadline: "Attacker played [Attack].",
      supportingMessage: "", compactSupportingMessage: "", accessibleLabel: "Attacker played [Attack]." },
  };
  const dodgeCopy = publicCardAnnouncementCopy(dodgeAction, dodgeAction.response.ariaLabel,
    defender.name, defender.id, attacker.name, target.name, {}, "dodge-event");
  const committedDodgeCopy = publicCardCommittedFactCopy(dodgeAction, dodgeCopy);
  assert.equal(committedDodgeCopy.message, exactDodge.message);
  assert.equal(committedDodgeCopy.compactMessage, exactDodge.message);
  assert.equal(committedDodgeCopy.accessibleLabel, exactDodge.message);
  assert.deepEqual(committedDodgeCopy.segments, exactDodge.segments);
  assert.equal(committedDodgeCopy.segments.map((part) => part.text).join(""), committedDodgeCopy.message);
  const staleDodge = publicCardAnnouncementCopy(dodgeAction, dodgeAction.response.ariaLabel,
    defender.name, defender.id, attacker.name, target.name, {}, "different-event");
  assert.equal(staleDodge.message, genericDodge.message);
  assert.doesNotMatch(staleDodge.message, /8♥ Dodge/);
  const wrongActorDodge = publicCardAnnouncementCopy(dodgeAction, dodgeAction.response.ariaLabel,
    attacker.name, attacker.id, attacker.name, target.name, {}, "dodge-event");
  assert.doesNotMatch(wrongActorDodge.message, /8♥ Dodge/);
  const specialSettlement = publicCardAnnouncementCopy({
    ...dodgeAction,
    settlement: { ...dodgeAction.settlement, publicOutcomeMessage: "A special response owner controls this outcome." },
  }, dodgeAction.response.ariaLabel, defender.name, defender.id, attacker.name, target.name, {}, "dodge-event");
  assert.equal(specialSettlement.message, "A special response owner controls this outcome.",
    "an explicit settlement owner is preserved over the exact response formatter");

  const negator = { id: "negator", name: "Negator" };
  const drawer = { id: "drawer", name: "Drawer" };
  const negationFace = { id: "negation-response", kind: "Negation", rank: "2", suit: "♣" };
  const drawTwoFace = { id: "draw-two-root-face", kind: "DrawTwo", rank: "Q", suit: "♦" };
  const exactNegation = publicH4Copy([
    negator, " played ", publicH4CardFaceReference(negationFace), " to counter ", drawer, "'s ",
    publicH4CardFaceReference(drawTwoFace), ".",
  ]);
  const response = { eventId: "negation-event", ordinal: 1, actorId: negator.id, actorName: negator.name,
    cardFace: negationFace, ariaLabel: exactNegation.message, publicNotice: exactNegation.message,
    publicNoticeSegments: exactNegation.segments, publicNoticeCompact: exactNegation.message };
  const rootOpening = publicH4Copy([drawer, " played ", publicH4CardKindReference("DrawTwo"), " on ", drawer, "."]);
  const rootMessage = rootOpening.message;
  const negationAction = {
    rootEventId: "draw-two-root", sourceId: drawer.id, targetId: drawer.id, cardKind: "DrawTwo",
    cardFace: drawTwoFace,
    motion: { type: "negation", scopeKey: "ROOM:draw-two" },
    publicCounterRead: { eventId: response.eventId, exiting: false }, responses: [response],
    publicNegationNarration: { rootLabel: "Something Out of Nothing", eventId: response.eventId, phase: "FINAL",
      rootEffectState: "BLOCKED", headline: "The DrawTwo effect was cancelled by a counter.",
      compactHeadline: "The DrawTwo effect was cancelled by a counter.",
      latestCommittedEventId: response.eventId,
      supportingMessage: "", compactSupportingMessage: "", accessibleLabel: "The DrawTwo effect was cancelled by a counter." },
  };
  const negationCopy = publicCardAnnouncementCopy(negationAction, response.ariaLabel,
    negator.name, negator.id, drawer.name, drawer.name, {}, response.eventId);
  const committedNegationCopy = publicCardCommittedFactCopy(negationAction, negationCopy);
  assert.equal(committedNegationCopy.message, exactNegation.message);
  assert.equal(committedNegationCopy.compactMessage, exactNegation.message);
  assert.equal(committedNegationCopy.accessibleLabel, exactNegation.message);
  assert.equal(committedNegationCopy.segments.map((part) => part.text).join(""), exactNegation.message);
  assert.deepEqual(committedNegationCopy.segments, exactNegation.segments);

  const staleRootNarration = publicCardCommittedFactCopy({
    ...negationAction,
    publicNegationNarration: { ...negationAction.publicNegationNarration, eventId: "stale-root" },
  }, negationCopy);
  assert.equal(staleRootNarration.message, exactNegation.message,
    "a root narration from another event is not combined with the exact response");
  const settledRootNarration = publicCardCommittedFactCopy({
    ...negationAction,
    publicNegationNarration: { ...negationAction.publicNegationNarration, phase: "FINAL" },
  }, negationCopy);
  assert.equal(settledRootNarration.message, exactNegation.message,
    "a completed root narration does not replace the live response H4");
  const staleNegation = publicCardAnnouncementCopy({ ...negationAction,
    publicCounterRead: { eventId: "other-negation", exiting: false } }, response.ariaLabel,
  negator.name, negator.id, drawer.name, drawer.name, {}, response.eventId);
  assert.doesNotMatch(staleNegation.message, /2♣ Negation/);
  const wrongActorNegation = publicCardAnnouncementCopy(negationAction, rootMessage,
    drawer.name, drawer.id, drawer.name, drawer.name, {}, response.eventId);
  assert.doesNotMatch(wrongActorNegation.message, /2♣ Negation/);
  const duplicateNegation = publicCardAnnouncementCopy({ ...negationAction, responses: [response, response] }, response.ariaLabel,
    negator.name, negator.id, drawer.name, drawer.name, {}, response.eventId);
  assert.doesNotMatch(duplicateNegation.message, /2♣ Negation/);
  const invalidFaceNegation = publicCardAnnouncementCopy({
    ...negationAction,
    responses: [{ ...response, cardFace: { ...negationFace, rank: "invalid" },
      ariaLabel: "Negator played [Negation] to counter Something Out of Nothing.",
      publicNotice: "Negator played [Negation] to counter Something Out of Nothing.",
      publicNoticeSegments: undefined, publicNoticeCompact: "Negator played [Negation] to counter Something Out of Nothing." }],
  }, "Negator played [Negation] to counter Something Out of Nothing.", negator.name, negator.id,
  drawer.name, drawer.name, {}, response.eventId);
  assert.doesNotMatch(invalidFaceNegation.message, /2♣ Negation/,
    "an invalid hidden response face cannot leak through a physical-face formatter");
});

test("Dismantle authentic settlement keeps its card face and verified actor/target H4 spans", () => {
  const dismantleAction = action({
    cardKind: "Dismantle",
    cardLabel: "BURNING BRIDGE",
    publicNoticeEventId: "dismantle-result",
    settlement: {
      ...dismantleIdentity,
      eventId: "dismantle-result",
      outcome: "DISMANTLE_RESOLVED",
      exiting: false,
      targetCardMovement: {
        sourceZone: "hand",
        affectedCardOwnerId: "target",
        destinationZone: "discard",
        destinationOwnerId: null,
        affectedCardFace: { id: "actual-discarded-card", kind: "Peach", suit: "♥", rank: "3" },
      },
    },
  });
  const copy = publicCardAnnouncementCopy(dismantleAction, "Source played Burning Bridge targeting Target", "Source", "source", "Same Name", "Same Name", {}, "dismantle-result");
  const face = copy.dismantleCardFace;
  assert.ok(face, "the authentic public settlement still owns the inset card face");
  assert.equal(face.cardId, "actual-discarded-card");
  assert.equal(face.message, "Same Name discarded [3♥ Peach] from Same Name (Hand).");
  assert.deepEqual(face.prefixSegments?.filter((part) => part.kind === "player").map((part) => part.playerId), ["source"]);
  assert.deepEqual(face.suffixSegments?.filter((part) => part.kind === "player").map((part) => part.playerId), ["target"]);
  assert.equal(face.prefix + "[3♥ Peach]" + face.suffix, face.message);
  const prefixHtml = renderToStaticMarkup(React.createElement(PublicH4Text, { message: face.prefix, segments: face.prefixSegments }));
  const suffixHtml = renderToStaticMarkup(React.createElement(PublicH4Text, { message: face.suffix, segments: face.suffixSegments }));
  assert.match(prefixHtml, /data-player-id="source" data-public-player-id="source"/);
  assert.match(suffixHtml, /data-player-id="target" data-public-player-id="target"/);
  const completeH4 = renderToStaticMarkup(React.createElement("b", { "aria-label": face.message },
    React.createElement(PublicDismantleCardFaceH4, { copy: face })));
  assert.equal((completeH4.match(/class="message-player-name public-h4-player"/g) ?? []).length, 2,
    "the actual composed Dismantle H4 renders actor and target as verified spans");
  assert.match(completeH4, /data-settlement-event-id="dismantle-result" data-card-id="actual-discarded-card" aria-hidden="true"/);
  assert.ok(completeH4.includes(`aria-label="${face.message}"`));
  assert.ok(completeH4.includes("[3♥ Peach]"));
  assert.equal(face.prefix + "[3♥ Peach]" + face.suffix, face.message,
    "styled fragments and the authentic mini-face preserve the exact accessible sentence");

  const wrongSettlementActor = publicCardAnnouncementCopy({
    ...dismantleAction,
    settlement: { ...dismantleAction.settlement, sourceId: "unrelated-actor" },
  }, "Source played Burning Bridge targeting Target", "Source", "source", "Source", "Target", {}, "dismantle-result");
  assert.equal(wrongSettlementActor.dismantleCardFace, undefined, "an actor mismatch cannot claim the special settlement/card rendering owner");
});

test("generic committed H4 forwards producer-verified player fragments to the shared renderer", async () => {
  const segments = [
    { kind: "player", playerId: "actor-id", text: "Same Name" },
    { kind: "text", text: " played Burning Bridges targeting " },
    { kind: "player", playerId: "target-id", text: "Same Name" },
    { kind: "text", text: "." },
  ];
  const headline = segments.map((part) => part.text).join("");
  const narration = { eventId: "event", rootEventId: "root", interactionId: "interaction", rootFrameId: "frame",
    headline, headlineSegments: segments, compactHeadline: headline, accessibleLabel: headline };
  const copy = publicCardAnnouncementCopy({ sourceId: "actor-id", targetId: "target-id", rootEventId: "root", cardLabel: "Burning Bridges",
    publicInteractionNarration: narration }, headline, "Same Name", "actor-id", "Same Name", "Same Name", {}, "event");
  assert.equal(copy.message, headline);
  assert.equal(copy.accessibleLabel, headline);
  assert.deepEqual(copy.segments, segments);
  assert.equal(copy.segments.map((part) => part.text).join(""), copy.message);
  const html = renderToStaticMarkup(React.createElement(PublicInteractionAnnouncementLayer, {
    narration: { ...narration, actorId: "actor-id" }, roomCode: "ROOM", viewerId: "observer",
  }));
  assert.equal((html.match(/class="message-player-name public-h4-player"/g) ?? []).length, 2);
  assert.match(html, /data-player-id="actor-id" data-public-player-id="actor-id"/);
  assert.match(html, /data-player-id="target-id" data-public-player-id="target-id"/);
  assert.ok(html.includes(`aria-label="${headline}"`));
  const blockedMessage = "Same Name's [Attack] on Same Name was blocked by Helper's [Dodge].";
  const blockedCopy = publicCardAnnouncementCopy({
    sourceId: "actor-id", targetId: "target-id", rootEventId: "root", cardLabel: "Attack",
    settlement: { outcome: "ATTACK_BLOCKED_BY_DODGE", eventId: "response", publicOutcomeMessage: blockedMessage },
    response: { actorId: "helper-id", actorName: "Helper" },
  }, blockedMessage, "Helper", "helper-id", "Same Name", "Same Name", {}, "response");
  assert.equal(blockedCopy.message, blockedMessage);
  assert.deepEqual(blockedCopy.segments.filter((part) => part.kind === "player").map((part) => part.playerId), ["actor-id", "target-id", "helper-id"]);
  const mismatched = publicCardAnnouncementCopy({ sourceId: "actor-id", targetId: "target-id", rootEventId: "root", cardLabel: "Burning Bridges",
    publicInteractionNarration: { ...narration, headline: "Changed copy." } }, headline, "Same Name", "actor-id", "Same Name", "Same Name", {}, "event");
  assert.deepEqual(mismatched.segments, segments, "the renderer still applies its exact-message guard before highlighting");
  const { matchingPublicH4Segments } = await import("../game/public-h4-copy.ts");
  assert.equal(matchingPublicH4Segments(mismatched.message, mismatched.segments), undefined);
});

test("Axe cost copy is built once by the shared canonical discard Action factory", async () => {
  const { verifiedRockCleavingAxeCostFrameForEvent } = await import("../app/page.tsx");
  const { resolveCanonicalPublicDiscardPresentation } = await import("../app/public-discard-presentation-owner.ts");
  const { publicDiscardSettlementCopy } = await import("../app/public-discard-settlement.ts");
  const actor = { id: "a", name: "ACTOR" }, target = { id: "b", name: "TARGET" };
  const cards = [{ id: "cost1", kind: "Peach", rank: "A", suit: "♥" }, { id: "cost2", kind: "Dodge", rank: "2", suit: "♣" }];
  const effect = { semantics: "PROVEN", eventId: "cost", effectId: "rock_cleaving_axe_attack_dodged", effectClass: "COST",
    activationOwnerId: "a", targetId: "b", outcome: "FORCED_HIT", rootEventId: "attack", rootResolutionId: "root-resolution",
    cards, materials: cards.map((card) => ({ cardId: card.id, ownerId: "a", fromZone: "HAND", toZone: "DISCARD" })) };
  const cost = { id: "cost", type: "cards", action: "play", resolutionId: "cost-resolution", cards,
    player: "ACTOR", target: "TARGET", publicCardEffects: [effect] };
  const root = { id: "attack", type: "card", action: "play", resolutionId: "root-resolution",
    card: { id: "attack-card", kind: "Attack", suit: "♠", rank: "7" }, player: "ACTOR", target: "TARGET" };
  const proof = verifiedRockCleavingAxeCostFrameForEvent([root, cost], [effect], [actor, target], "cost");
  assert.ok(proof);
  assert.equal("h4Copy" in proof, false, "proof validation does not create a competing H4 copy");
  const settlement = {
    semantics: "PROVEN", visibility: "PUBLIC", eventId: "cost", order: 3, rootEventId: "attack",
    resolutionId: "root-resolution", interactionId: "interaction", frameId: "frame", activationOwnerId: "a",
    affectedPlayerIds: ["a"], source: { kind: "equipment", label: "RockCleavingAxe" }, mode: "cost",
    materials: cards.map((card) => ({ card, physicalCardId: card.id, ownerId: "a", fromZone: "HAND", toZone: "DISCARD" })),
    presentation: "eligible",
  };
  const canonicalCopy = publicDiscardSettlementCopy({ settlement, players: [actor, target] });
  assert.equal(canonicalCopy?.headline, "ACTOR used [Rock Cleaving Axe] and discarded 2 cards: [A♥ Peach] · [2♣ Dodge].");
  assert.doesNotMatch(canonicalCopy?.headline ?? "", /took damage|hit|damage applied|damage resolution/i);
  const ownerNamesById = { a: actor.name, b: target.name };
  const seed = { effect, key: "axe-cost", sourceId: "a", targetId: "b", cardLabel: "ROCK CLEAVING AXE · TWO CARD COST",
    visualTitle: "ROCK CLEAVING AXE · FORCE HIT", motionScopeKey: "axe-cost", freshEventIds: ["cost"], ownerNamesById };
  const selected = resolveCanonicalPublicDiscardPresentation({
    cursorEventId: "cost", heroActions: [], effectFrameSeeds: [seed], timelineEventIds: ["cost"], effects: [effect],
    presentationsByEvent: new Map([["cost", { settlement, copy: canonicalCopy }]]),
    journeySeenEventIds: new Set(), presentedTransitionEventIds: new Set(),
  });
  const canonicalAction = selected.actionOwner;
  assert.ok(canonicalAction);
  const copy = publicCardAnnouncementCopy(canonicalAction, "", "ACTOR", "a", "ACTOR", "TARGET", {}, "cost");
  assert.equal(copy.message, canonicalCopy.headline);
  assert.equal(copy.accessibleLabel, canonicalCopy.accessibleLabel);
  assert.ok(canonicalAction.publicCardEffectFrame.accessibleLabel.endsWith(canonicalCopy.accessibleLabel));
  assert.equal(copy.segments.map((part) => part.text).join(""), copy.message);
  assert.equal(verifiedRockCleavingAxeCostFrameForEvent([root, cost], [{ ...effect, targetId: "wrong" }], [actor, target], "cost"), null);
  assert.equal(verifiedRockCleavingAxeCostFrameForEvent([root, { ...cost, cards: [cards[0]] }], [effect], [actor, target], "cost"), null);
});

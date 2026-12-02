import assert from "node:assert/strict";
import test from "node:test";
import {
  commitNextOperationIfReady,
  completeNextOperationJourneyReport,
  shouldBlockPublicCardRootAction,
  createNextOperationJourneyClaim,
  createNextOperationJourneyClaimsForAction,
  deriveNextOperationCommitGate,
  freshPublicCardJourneyEventIds,
  nextOperationCommitExpectationMatches,
  nextOperationForegroundEventObligations,
  pendingNextOperationJourneyClaims,
  pendingNextOperationJourneyClaimsForAction,
  reconcileNextOperationJourneyReports,
  shouldContinuePendingTurnJourneyDuringTargetPreview,
  shouldTemporarilyBlockRootAction,
} from "../app/interaction/next-operation-commit-gate.ts";

const scope = { roomCode: "ABCDE", viewerId: "viewer-a", sessionEpoch: 4 };

function obligation(overrides = {}) {
  return {
    ...scope,
    rootEventId: "root-1",
    eventId: "event-1",
    generation: "generation-1",
    claimId: "claim-1",
    kind: "event-read",
    ...overrides,
  };
}

function gate(overrides = {}) {
  return deriveNextOperationCommitGate({
    scope,
    currentActionKind: "turn",
    authorized: true,
    networkBusy: false,
    sessionScopeMatches: true,
    obligations: [],
    ...overrides,
  });
}

test("authorized voluntary turn commits wait for exact current scoped obligations", () => {
  const pending = obligation();
  assert.deepEqual(gate({ obligations: [pending] }), {
    allowed: false,
    reason: "current-operation-presentation-pending",
    pendingObligationCount: 1,
  });
  assert.equal(gate({ obligations: [pending, { ...pending, eventId: "event-2", claimId: "claim-2" }] }).pendingObligationCount, 2);
  assert.equal(gate({ obligations: [{ ...pending, viewerId: "viewer-b" }] }).allowed, true);
  assert.equal(gate({ obligations: [{ ...pending, sessionEpoch: scope.sessionEpoch - 1 }] }).allowed, true);
});

test("legal turn target preparation does not pause a still-pending current journey", () => {
  const validPreparation = {
    targetPreviewActive: true,
    currentAction: { kind: "turn" },
    turnActionAuthorized: true,
    triggerActionAuthorized: false,
    hasPendingJourneyClaim: true,
  };
  assert.equal(shouldContinuePendingTurnJourneyDuringTargetPreview(validPreparation), true);
  assert.equal(shouldContinuePendingTurnJourneyDuringTargetPreview({ ...validPreparation, targetPreviewActive: false }), false);
  assert.equal(shouldContinuePendingTurnJourneyDuringTargetPreview({ ...validPreparation, currentAction: { kind: "response" } }), false);
  assert.equal(shouldContinuePendingTurnJourneyDuringTargetPreview({ ...validPreparation, currentAction: null }), false);
  assert.equal(shouldContinuePendingTurnJourneyDuringTargetPreview({ ...validPreparation, turnActionAuthorized: false }), false);
  assert.equal(shouldContinuePendingTurnJourneyDuringTargetPreview({ ...validPreparation, turnActionAuthorized: false, triggerActionAuthorized: true }), true);
  assert.equal(shouldContinuePendingTurnJourneyDuringTargetPreview({ ...validPreparation, hasPendingJourneyClaim: false }), false);
});

test("root public action blocking preserves existing preview exclusions around the pending turn journey", () => {
  const preparation = {
    targetPreviewActive: true,
    keepPendingTurnJourneyRunning: true,
    opponentInspectionActive: false,
    targetCardPickerInModal: false,
    skillEffectActionCandidate: false,
    expandedOpponent: false,
    groupScopePreviewActive: false,
  };
  assert.equal(shouldTemporarilyBlockRootAction(preparation), false);
  assert.equal(shouldTemporarilyBlockRootAction({ ...preparation, keepPendingTurnJourneyRunning: false }), true);
  assert.equal(shouldTemporarilyBlockRootAction({ ...preparation, opponentInspectionActive: true }), true);
  assert.equal(shouldTemporarilyBlockRootAction({ ...preparation, targetCardPickerInModal: true }), true);
  assert.equal(shouldTemporarilyBlockRootAction({ ...preparation, targetCardPickerInModal: true, skillEffectActionCandidate: true }), false);
  assert.equal(shouldTemporarilyBlockRootAction({ ...preparation, expandedOpponent: true }), true);
  assert.equal(shouldTemporarilyBlockRootAction({ ...preparation, groupScopePreviewActive: true }), true);
});

test("public root journey remains active only for a pending authorized turn preview", () => {
  const action = {
    key: "root-journey",
    rootEventId: "root-event",
    motion: { type: "single-target", scopeKey: "scope-1", freshEventIds: ["root-event"] },
  };
  const preparation = {
    scope,
    action,
    reports: [],
    targetPreviewActive: true,
    currentAction: { kind: "turn" },
    turnActionAuthorized: true,
    triggerActionAuthorized: false,
    opponentInspectionActive: false,
    targetCardPickerInModal: false,
    skillEffectActionCandidate: false,
    expandedOpponent: false,
    groupScopePreviewActive: false,
  };
  assert.equal(shouldBlockPublicCardRootAction(preparation), false);
  assert.equal(shouldBlockPublicCardRootAction({ ...preparation, currentAction: { kind: "response" } }), true);
  assert.equal(shouldBlockPublicCardRootAction({ ...preparation, action: null }), true);
  assert.equal(shouldBlockPublicCardRootAction({ ...preparation, opponentInspectionActive: true }), true);
});

test("mandatory response and trigger continuations bypass pacing while preserving authorization and network busy", () => {
  assert.equal(gate({ currentActionKind: "response", obligations: [obligation()] }).allowed, true);
  assert.equal(gate({ currentActionKind: "trigger", obligations: [obligation()] }).allowed, true);
  assert.equal(gate({ authorized: false, obligations: [obligation()] }).reason, "not-authorized");
  assert.equal(gate({ networkBusy: true, obligations: [obligation()] }).reason, "gameplay-request-busy");
});

test("foreground event obligations include only new public physical events and proven H4 results", () => {
  const events = [
    { id: "play-1", type: "card", resolutionId: "root-1", publicSequence: 12 },
    { id: "h4-1", type: "message", resolutionId: "root-1", publicSequence: 13 },
    { id: "ordinary-message", type: "message" },
    { id: "private-message", type: "message", privateToPlayerId: "viewer-a" },
    { id: "passive-card", type: "card", presentation: false },
  ];
  const obligations = nextOperationForegroundEventObligations({
    scope,
    events,
    committedH4EventIds: new Set(["h4-1"]),
    presentedEventIds: new Set(["play-1"]),
  });
  assert.deepEqual(obligations.map(({ eventId, rootEventId, kind }) => ({ eventId, rootEventId, kind })), [
    { eventId: "h4-1", rootEventId: "root-1", kind: "event-read" },
  ]);
});

test("journey claims are generation scoped and only exact live park reports complete them", () => {
  const action = {
    key: "action-v1",
    rootEventId: "root-1",
    motion: { type: "single-target", scopeKey: "scope-1", freshEventIds: ["root-1"] },
  };
  const [eventId] = freshPublicCardJourneyEventIds(action);
  const claim = createNextOperationJourneyClaim({ ...scope, action, eventId });
  assert.deepEqual(createNextOperationJourneyClaimsForAction({ scope, action }), [claim]);
  assert.deepEqual(pendingNextOperationJourneyClaimsForAction({ scope, action, reports: [] }), [claim]);
  const differentGeneration = createNextOperationJourneyClaim({
    ...scope,
    sessionEpoch: scope.sessionEpoch + 1,
    action: { ...action, key: "new-action" },
    eventId,
  });
  assert.notEqual(claim.generation, differentGeneration.generation);
  const sameSessionDifferentAction = createNextOperationJourneyClaim({
    ...scope,
    action: { ...action, key: "reopened-action" },
    eventId,
  });
  assert.notEqual(claim.generation, sameSessionDifferentAction.generation, "a reopened lifecycle cannot inherit an earlier park callback");

  let reports = reconcileNextOperationJourneyReports({ existing: [], liveClaims: [claim], retainedEventIds: new Set(), freshClaims: [claim] });
  assert.deepEqual(pendingNextOperationJourneyClaims({ currentClaims: [claim], freshClaims: [claim], reports }).map((item) => item.eventId), ["root-1"]);
  reports = completeNextOperationJourneyReport({ existing: reports, currentClaims: [claim], report: differentGeneration });
  assert.equal(pendingNextOperationJourneyClaims({ currentClaims: [claim], freshClaims: [claim], reports }).length, 1, "stale scope cannot unlock the active generation");
  reports = completeNextOperationJourneyReport({ existing: reports, currentClaims: [claim], report: claim });
  assert.equal(pendingNextOperationJourneyClaims({ currentClaims: [claim], freshClaims: [claim], reports }).length, 0);
  assert.deepEqual(pendingNextOperationJourneyClaimsForAction({ scope, action, reports }), []);
});

test("zone journey arrival accepts only its exact fresh transition event", () => {
  const action = {
    key: "equipment-action",
    rootEventId: "root-equipment",
    motion: { type: "zone-transition", scopeKey: "equipment-route", freshEventIds: ["other-event"] },
    zoneTransition: { eventId: "equipment-event", claimId: "equipment-claim" },
  };
  assert.deepEqual(freshPublicCardJourneyEventIds(action), []);
  assert.deepEqual(freshPublicCardJourneyEventIds({
    ...action,
    motion: { ...action.motion, freshEventIds: ["other-event", "equipment-event"] },
  }), ["equipment-event"]);
});

test("the submission guard leaves drafts untouched when blocked and calls the mutation only after readiness", async () => {
  let draft = ["selected-card"];
  let posts = 0;
  const blocked = await commitNextOperationIfReady(
    () => gate({ obligations: [obligation()] }),
    () => { posts += 1; draft = []; },
  );
  assert.equal(blocked.committed, false);
  assert.deepEqual(draft, ["selected-card"]);
  assert.equal(posts, 0);

  const ready = await commitNextOperationIfReady(
    () => gate(),
    () => { posts += 1; draft = []; return "accepted"; },
  );
  assert.equal(ready.committed, true);
  assert.equal(ready.value, "accepted");
  assert.deepEqual(draft, []);
  assert.equal(posts, 1);
});

test("stale callback expectations reject A to B to A and newer decision callbacks", () => {
  const firstA = { scope, actionRevision: "r1", currentActionKey: "turn-a" };
  const secondA = { scope: { ...scope, sessionEpoch: scope.sessionEpoch + 2 }, actionRevision: "r1", currentActionKey: "turn-a" };
  assert.equal(nextOperationCommitExpectationMatches(firstA, secondA), false);
  assert.equal(nextOperationCommitExpectationMatches(firstA, { ...firstA, actionRevision: "r2" }), false);
  assert.equal(nextOperationCommitExpectationMatches(firstA, { ...firstA, currentActionKey: "new-trigger" }), false);
  assert.equal(nextOperationCommitExpectationMatches(firstA, firstA), true);
});

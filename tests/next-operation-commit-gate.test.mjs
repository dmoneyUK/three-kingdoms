import assert from "node:assert/strict";
import test from "node:test";
import {
  commitNextOperationIfReady,
  completeNextOperationJourneyReport,
  createNextOperationJourneyClaim,
  createNextOperationJourneyClaimsForAction,
  derivePublicForegroundArbitration,
  deriveNextOperationCommitGate,
  freshPublicCardJourneyEventIds,
  nextOperationJourneyActivationForIdentity,
  nextOperationCommitExpectationMatches,
  nextOperationForegroundEventObligations,
  nextOperationJourneyParkLedgerForScope,
  pendingNextOperationJourneyClaims,
  pendingNextOperationJourneyClaimsForAction,
  reconcileNextOperationJourneyReports,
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

test("current required Journey outranks co-occurring authorized turn target and Inspector previews", () => {
  const action = {
    key: "root-journey",
    rootEventId: "root-event",
    motion: { type: "single-target", scopeKey: "scope-1", freshEventIds: ["root-event"] },
  };
  const preparation = derivePublicForegroundArbitration({
    scope,
    action,
    reports: [],
    activationGeneration: "owner-1",
    currentAction: { kind: "turn" },
    turnActionAuthorized: true,
    triggerActionAuthorized: false,
    targetPreviewActive: true,
    opponentInspectionRequested: true,
    targetCardPickerInModal: false,
    skillEffectActionCandidate: false,
    expandedOpponent: true,
    groupScopePreviewActive: true,
  });
  assert.equal(preparation.pendingJourneyClaims.length, 1);
  assert.equal(preparation.currentJourneyHasPriority, true);
  assert.equal(preparation.deferCentralInspector, true);
  assert.equal(preparation.rootActionTemporarilyBlocked, false);
  assert.equal(preparation.blockerReason, "current-required-journey");
});

test("foreground arbitration fails closed for stale or unauthorized journeys and retains mandatory picker priority", () => {
  const action = {
    key: "root-journey",
    rootEventId: "root-event",
    motion: { type: "single-target", scopeKey: "scope-1", freshEventIds: ["root-event"] },
  };
  const current = {
    scope, action, reports: [], activationGeneration: "owner-1",
    currentAction: { kind: "turn" }, turnActionAuthorized: true, triggerActionAuthorized: false,
    targetPreviewActive: true, opponentInspectionRequested: true,
    targetCardPickerInModal: false, skillEffectActionCandidate: false,
    expandedOpponent: true, groupScopePreviewActive: true,
  };
  const expandedInspector = derivePublicForegroundArbitration({ ...current, opponentInspectionRequested: false });
  assert.equal(expandedInspector.deferCentralInspector, true);
  assert.equal(expandedInspector.rootActionTemporarilyBlocked, false);
  const expandedOnlyBlock = derivePublicForegroundArbitration({
    ...current, action: null, targetPreviewActive: false, opponentInspectionRequested: false,
  });
  assert.equal(expandedOnlyBlock.blockerReason, "expanded-opponent");
  const arrived = { claim: derivePublicForegroundArbitration(current).pendingJourneyClaims[0], arrived: true };
  const completed = derivePublicForegroundArbitration({ ...current, reports: [arrived] });
  assert.equal(completed.currentJourneyHasPriority, false);
  assert.equal(completed.deferCentralInspector, false);
  assert.equal(completed.rootActionTemporarilyBlocked, true);
  assert.equal(completed.blockerReason, "next-target-preview");

  const unauthorized = derivePublicForegroundArbitration({ ...current, turnActionAuthorized: false });
  assert.equal(unauthorized.currentJourneyHasPriority, false);
  assert.equal(unauthorized.rootActionTemporarilyBlocked, true);
  assert.equal(unauthorized.deferCentralInspector, false);

  const mandatoryPicker = derivePublicForegroundArbitration({ ...current, targetCardPickerInModal: true });
  assert.equal(mandatoryPicker.currentJourneyHasPriority, true);
  assert.equal(mandatoryPicker.rootActionTemporarilyBlocked, true);
  assert.equal(mandatoryPicker.deferCentralInspector, true);
  assert.equal(mandatoryPicker.blockerReason, "mandatory-target-card-picker");

  const mandatoryResponse = derivePublicForegroundArbitration({ ...current, currentAction: { kind: "response" } });
  assert.equal(mandatoryResponse.currentJourneyHasPriority, false);
  assert.equal(mandatoryResponse.deferCentralInspector, false);
  assert.equal(mandatoryResponse.rootActionTemporarilyBlocked, true);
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
  reports = completeNextOperationJourneyReport({ existing: reports, currentClaims: [claim], report: differentGeneration, ownerAccepted: true });
  assert.equal(pendingNextOperationJourneyClaims({ currentClaims: [claim], freshClaims: [claim], reports }).length, 1, "stale scope cannot unlock the active generation");
  reports = completeNextOperationJourneyReport({ existing: reports, currentClaims: [claim], report: claim, ownerAccepted: false });
  assert.equal(pendingNextOperationJourneyClaims({ currentClaims: [claim], freshClaims: [claim], reports }).length, 1, "a rejected renderer park cannot complete the claim");
  reports = completeNextOperationJourneyReport({ existing: reports, currentClaims: [claim], report: claim, ownerAccepted: true });
  assert.equal(pendingNextOperationJourneyClaims({ currentClaims: [claim], freshClaims: [claim], reports }).length, 0);
  assert.deepEqual(pendingNextOperationJourneyClaimsForAction({ scope, action, reports }), []);

  const firstA = createNextOperationJourneyClaim({ ...scope, action, eventId, activationGeneration: "activation-1" });
  const duringB = createNextOperationJourneyClaim({ ...scope, action: { ...action, key: "action-b" }, eventId, activationGeneration: "activation-2" });
  const secondA = createNextOperationJourneyClaim({ ...scope, action, eventId, activationGeneration: "activation-3" });
  assert.notEqual(firstA.generation, duringB.generation);
  assert.notEqual(firstA.generation, secondA.generation, "reopening A after B cannot reuse the earlier callback generation");
  const restartedReports = reconcileNextOperationJourneyReports({ existing: [], liveClaims: [secondA], retainedEventIds: new Set(), freshClaims: [secondA] });
  const staleAfterABA = completeNextOperationJourneyReport({ existing: restartedReports, currentClaims: [secondA], report: firstA, ownerAccepted: true });
  assert.equal(pendingNextOperationJourneyClaims({ currentClaims: [secondA], freshClaims: [secondA], reports: staleAfterABA }).length, 1);
});

test("journey activation and duplicate-park ledgers advance across A to B to A scopes", () => {
  let activation = { identity: "A", generation: 1 };
  activation = nextOperationJourneyActivationForIdentity(activation, "B");
  activation = nextOperationJourneyActivationForIdentity(activation, "A");
  assert.deepEqual(activation, { identity: "A", generation: 3 });

  const existing = { scopeKey: "room-a/viewer-a/1", claimKeys: new Set(["claim-a"]) };
  assert.equal(nextOperationJourneyParkLedgerForScope(existing, existing.scopeKey), existing);
  const scoped = nextOperationJourneyParkLedgerForScope(existing, "room-b/viewer-a/1");
  assert.deepEqual([...scoped.claimKeys], []);
  assert.equal(scoped.scopeKey, "room-b/viewer-a/1");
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

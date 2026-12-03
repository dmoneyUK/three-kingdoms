import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import {
  publicJudgementPresentationForCursor,
  publicJudgementReplacementRuntime,
  publicJudgementReplacementTimerIdentity,
} from "../app/presentation/projection/judgement-runtime.ts";
import { completePublicCardRevealAndRetireReplacement } from "../app/presentation/lifecycle/complete-judgement-replacement.ts";
import { useActivePublicEventTimer } from "../app/presentation/lifecycle/use-public-event-queue.ts";
import {
  canonicalPublicDiscardPresentationForMaterials,
  retaliationSettlementH4IsActive,
  sharedContributionDisplayAction,
  targetCardSettlementPresentation,
} from "../app/presentation/projection/settlement-composition.ts";
import {
  conciseActionLabel,
  entourageAttackBlockMessage,
  playTargetRejectionCopy,
  stablePrecommitOwnerLabel,
  targetCardActionName,
} from "../app/interaction/game-room-action-copy.ts";

function necromancyFixture() {
  const owner = { id: "sima", name: "Sima Yi", hero: "simayi" };
  const target = { id: "judge", name: "Judge", hero: "xiahou-dun" };
  const originalCard = { id: "original-judgement", kind: "Attack", rank: "2", suit: "♥" };
  const replacementCard = { id: "replacement-judgement", kind: "Dodge", rank: "7", suit: "♠" };
  const original = {
    id: "original-event", type: "card", action: "reveal", judgement: true, presentation: true,
    resolutionId: "judgement-resolution", publicSequence: 10, card: originalCard,
  };
  const eventId = "replacement-event";
  const rawEffect = {
    semantics: "PROVEN", eventId, effectId: "sima_yi_guicai", effectClass: "JUDGEMENT",
    activationOwnerId: owner.id, targetId: target.id, outcome: "REPLACED_JUDGEMENT",
    rootEventId: original.id, rootResolutionId: original.resolutionId,
    interactionId: "judgement-interaction", rootFrameId: "judgement-frame",
    materials: [{ cardId: replacementCard.id, ownerId: owner.id, fromZone: "HAND", toZone: "JUDGEMENT" }],
  };
  const replacementEvent = {
    id: eventId, type: "card", action: "reveal", judgement: true, presentation: true,
    resolutionId: original.resolutionId, publicSequence: 11, player: owner.name, target: target.name,
    card: replacementCard, publicCardEffects: [rawEffect],
  };
  const effect = { ...rawEffect, cards: [replacementCard] };
  const presentation = {
    semantics: "PROVEN", visibility: "PUBLIC", judgementId: original.id, eventId,
    order: 11, phase: "REPLACEMENT", status: "FINAL", targetId: target.id,
    judgingPlayerId: target.id, purpose: "ganglie", continuationKind: "damage_suffered",
    resolutionId: original.resolutionId,
    causal: { interactionId: rawEffect.interactionId, frameId: rawEffect.rootFrameId },
    originalCard, effectiveCard: replacementCard, judgementStatus: "satisfied",
    replacement: {
      eventId, actorId: owner.id, materialOwnerId: owner.id, physicalCardId: replacementCard.id,
      fromZone: "HAND", toZone: "JUDGEMENT", effectId: "sima_yi_guicai",
    },
    copy: { message: "Sima Yi replaced the Judgement.", segments: [] },
  };
  return { owner, target, original, replacementEvent, originalCard, replacementCard, effect, effects: [effect], presentation, judgements: [presentation], timeline: [original, replacementEvent], players: [owner, target] };
}

function necromancyInput(fixture, overrides = {}) {
  return {
    roomCode: "ROOM-1", viewerId: "viewer-1", timeline: fixture.timeline,
    effects: fixture.effects, judgements: fixture.judgements, players: fixture.players,
    cursorEventId: fixture.replacementEvent.id, seenCardJourneyEventIds: new Set(),
    activeEventId: fixture.replacementEvent.id,
    ...overrides,
  };
}

test("Necromancy runtime keeps canonical event/effect identity and selects only the exact replacement cursor", () => {
  const fixture = necromancyFixture();
  const runtime = publicJudgementReplacementRuntime(necromancyInput(fixture));
  assert.equal(runtime.frame.candidate?.replacementEvent, fixture.replacementEvent);
  assert.equal(runtime.frame.candidate?.originalEvent, fixture.original);
  assert.equal(runtime.frame.candidate?.effect, fixture.effect);
  assert.equal(runtime.frame.action?.rootEventId, fixture.replacementEvent.id);
  assert.equal(runtime.frame.action?.cardFace, fixture.replacementCard);
  assert.deepEqual(runtime.revealContext.replacementReveal, {
    eventId: fixture.replacementEvent.id, physicalCardId: fixture.replacementCard.id,
  });
  assert.equal(runtime.frame.action.visibleHoldPolicy.identity.viewerId, "viewer-1");
  assert.deepEqual(runtime.frame.action.motion.freshEventIds, [fixture.replacementEvent.id]);

  const seen = publicJudgementReplacementRuntime(necromancyInput(fixture, { seenCardJourneyEventIds: new Set([fixture.replacementEvent.id]) }));
  assert.deepEqual(seen.frame.action.motion.freshEventIds, []);
  const wrongCursor = publicJudgementReplacementRuntime(necromancyInput(fixture, { cursorEventId: "other-event" }));
  assert.equal(wrongCursor.frame.candidate, null);
  assert.equal(wrongCursor.frame.action, null);
  assert.equal(wrongCursor.revealContext.replacementReveal, null);
  assert.equal(wrongCursor.activeTimerIdentity, "");
});

test("Necromancy selection fails closed on wrong physical card or committed root resolution", () => {
  const fixture = necromancyFixture();
  const wrongPhysical = { ...fixture.effect, cards: [{ ...fixture.replacementCard, id: "different-card" }] };
  const wrongPhysicalEvent = fixture.replacementEvent;
  const physicalMismatch = publicJudgementReplacementRuntime(necromancyInput({
    ...fixture, effects: [wrongPhysical], timeline: [fixture.original, wrongPhysicalEvent],
  }));
  assert.equal(physicalMismatch.frame.candidate, null);
  assert.equal(physicalMismatch.frame.action, null);

  const wrongRoot = { ...fixture.original, resolutionId: "different-resolution" };
  const rootMismatch = publicJudgementReplacementRuntime(necromancyInput({ ...fixture, timeline: [wrongRoot, fixture.replacementEvent] }));
  assert.equal(rootMismatch.frame.candidate, null);
  assert.equal(rootMismatch.frame.action, null);
});

test("replacement timer identity requires the exact verified active replacement and action", () => {
  const fixture = necromancyFixture();
  const runtime = publicJudgementReplacementRuntime(necromancyInput(fixture));
  const identity = {
    activeEventId: fixture.replacementEvent.id,
    candidate: runtime.frame.candidate,
    action: runtime.frame.action,
    roomCode: "ROOM-1",
    viewerId: "viewer-1",
  };
  assert.equal(publicJudgementReplacementTimerIdentity(identity), `${fixture.replacementEvent.id}|${fixture.replacementCard.id}|ROOM-1|viewer-1`);
  assert.equal(publicJudgementReplacementTimerIdentity({ ...identity, activeEventId: "ordinary-card-event" }), "");
  assert.equal(publicJudgementReplacementTimerIdentity({ ...identity, action: null }), "");
});

test("verified replacement stays exempt from the ordinary active-event timer fallback", () => {
  const previousSetTimeout = globalThis.setTimeout;
  const previousClearTimeout = globalThis.clearTimeout;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  const fallbackDuration = 32123;
  let fallbackTimersScheduled = 0;
  let timerReplacementKey = "";
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay === fallbackDuration) fallbackTimersScheduled += 1;
    return previousSetTimeout(callback, delay, ...args);
  };

  function TimerProbe() {
    useActivePublicEventTimer({
      activeEventTimerEventId: "replacement-event",
      activeEventTimerKind: "card:reveal:Dodge",
      activeEventTimerIdentity: "replacement-event|card:reveal:Dodge",
      activeEventDisplayDuration: fallbackDuration,
      activeEquipmentJourneyClaimId: "",
      activeJudgementReplacementKey: timerReplacementKey,
      activeJudgementTransitionKey: "",
      activePublicDiscardTransitionKey: "",
      activePublicHandRevealTransitionKey: "",
      presentationTimerDiagnosticContextRef: { current: {} },
      setQueuedPublicH4Facts: () => {},
      setPresentedEventIds: () => {},
      setActiveEvent: () => {},
    });
    return null;
  }

  let renderer;
  try {
    timerReplacementKey = "replacement-event|replacement-card|ROOM-1|viewer-1";
    act(() => { renderer = TestRenderer.create(React.createElement(TimerProbe)); });
    assert.equal(fallbackTimersScheduled, 0, "an exact verified replacement key prevents an ordinary timeout from being scheduled");
    act(() => renderer.unmount());
    renderer = undefined;

    timerReplacementKey = "";
    act(() => { renderer = TestRenderer.create(React.createElement(TimerProbe)); });
    assert.equal(fallbackTimersScheduled, 1, "without verified replacement ownership the normal active-event timer remains available");
    act(() => renderer.unmount());
    renderer = undefined;
  } finally {
    if (renderer) act(() => renderer.unmount());
    globalThis.setTimeout = previousSetTimeout;
    globalThis.clearTimeout = previousClearTimeout;
    if (previousActEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});

test("cursor-based Judgement selection preserves exact event and sequence fallback", () => {
  const first = { eventId: "j-1", order: 3, semantics: "PROVEN", visibility: "PUBLIC", judgementId: "j-1", phase: "ORIGINAL", status: "FINAL" };
  const second = { eventId: "j-2", order: 8, semantics: "PROVEN", visibility: "PUBLIC", judgementId: "j-2", phase: "ORIGINAL", status: "FINAL" };
  const timeline = [{ id: "j-1", publicSequence: 3 }, { id: "cursor", publicSequence: 6 }, { id: "j-2", publicSequence: 8 }];
  assert.equal(publicJudgementPresentationForCursor({ timeline, presentations: [first, second], cursorEventId: "j-2" }), second);
  assert.equal(publicJudgementPresentationForCursor({ timeline, presentations: [first, second], cursorEventId: "cursor" }), first);
  assert.equal(publicJudgementPresentationForCursor({ timeline, presentations: [first, second] }), second);
});

test("replacement completion records once, retires H4 in the specified order and caps history", () => {
  const event = { id: "replacement-event", type: "card", action: "reveal", presentation: true, publicSequence: 11,
    card: { id: "replacement-card", kind: "Dodge", rank: "7", suit: "♠" } };
  const calls = [];
  let completions = [];
  let h4 = new Map([[event.id, { eventId: event.id }]]);
  let presented = new Set();
  let active = event;
  let queue = [event, { ...event, id: "later-event" }];
  const apply = (name, update, value) => { calls.push(name); return typeof update === "function" ? update(value) : update; };
  const input = {
    context: { roomCode: "ROOM-1", viewerId: "viewer-1", timeline: [event],
      replacementReveal: { eventId: event.id, physicalCardId: event.card.id } },
    sourceEventId: event.id, physicalCardId: event.card.id,
    setCompletedPublicCardReveals: (update) => { completions = apply("completion", update, completions); },
    setQueuedPublicH4Facts: (update) => { h4 = apply("h4", update, h4); },
    setPresentedEventIds: (update) => { presented = apply("presented", update, presented); },
    setActiveEvent: (update) => { active = apply("active", update, active); },
    setEventQueue: (update) => { queue = apply("queue", update, queue); },
  };
  completePublicCardRevealAndRetireReplacement(input);
  assert.deepEqual(calls, ["completion", "h4", "presented", "active", "queue"]);
  assert.deepEqual(completions, [{ owner: "PublicCardDisplay", roomCode: "ROOM-1", viewerId: "viewer-1",
    sourceEventId: event.id, physicalCardId: event.card.id }]);
  assert.equal(h4.has(event.id), false);
  assert.equal(presented.has(event.id), true);
  assert.equal(active, null);
  assert.deepEqual(queue.map(({ id }) => id), ["later-event"]);

  calls.length = 0;
  const priorCompletions = completions;
  completePublicCardRevealAndRetireReplacement(input);
  assert.equal(completions, priorCompletions, "duplicate completion returns the original capped record array");

  const oldEntries = Array.from({ length: 500 }, (_, index) => ({ owner: "PublicCardDisplay", roomCode: "OLD", viewerId: "viewer-1",
    sourceEventId: `old-${index}`, physicalCardId: `card-${index}` }));
  let capped = oldEntries;
  completePublicCardRevealAndRetireReplacement({ ...input, setCompletedPublicCardReveals: (update) => { capped = update(capped); },
    setQueuedPublicH4Facts: () => {}, setPresentedEventIds: () => {}, setActiveEvent: () => {}, setEventQueue: () => {},
    context: { ...input.context, replacementReveal: null } });
  assert.equal(capped.length, 500);
  assert.equal(capped[0].sourceEventId, "old-1");
  assert.equal(capped.at(-1).sourceEventId, event.id);
});

test("replacement completion rejects an absent or mismatched committed physical-card proof", () => {
  const event = { id: "replacement-event", type: "card", action: "reveal", presentation: true, publicSequence: 11,
    card: { id: "replacement-card", kind: "Dodge", rank: "7", suit: "♠" } };
  let calls = 0;
  const setter = () => { calls += 1; };
  completePublicCardRevealAndRetireReplacement({
    context: { roomCode: "ROOM-1", viewerId: "viewer-1", timeline: [event], replacementReveal: { eventId: event.id, physicalCardId: event.card.id } },
    sourceEventId: event.id, physicalCardId: "wrong-card", setCompletedPublicCardReveals: setter,
    setQueuedPublicH4Facts: setter, setPresentedEventIds: setter, setActiveEvent: setter, setEventQueue: setter,
  });
  assert.equal(calls, 0);
});

test("canonical discard composition matches the entire ordered physical-card set and preserves object identity", () => {
  const presentation = {
    settlement: { semantics: "PROVEN", visibility: "PUBLIC", eventId: "discard-event", order: 8,
      materials: [{ physicalCardId: "card-1" }, { physicalCardId: "card-2" }], presentation: "eligible" },
    copy: { eventId: "discard-event", order: 8, cards: [], headline: "Discarded two cards.", accessibleLabel: "Discarded two cards." },
  };
  const map = new Map([["discard-event", presentation]]);
  assert.equal(canonicalPublicDiscardPresentationForMaterials(map, "discard-event", ["card-1", "card-2"]), presentation);
  assert.equal(canonicalPublicDiscardPresentationForMaterials(map, "discard-event", ["card-2", "card-1"]), null);
  assert.equal(canonicalPublicDiscardPresentationForMaterials(map, "discard-event", []), null);
  assert.equal(canonicalPublicDiscardPresentationForMaterials(map, "missing", ["card-1"]), null);
});

test("retaliation H4 and target-card settlement composition retain exact owner and null fallthrough", () => {
  const candidate = { action: { eventId: "retaliation-event", acquisitionKind: "RETALIATION" } };
  const active = { eventId: "retaliation-event" };
  const narration = { eventId: "retaliation-event" };
  const h4Owner = { eventId: "retaliation-event", owner: "PublicCardDisplay" };
  assert.equal(retaliationSettlementH4IsActive(candidate, active, false, narration, h4Owner), true);
  assert.equal(retaliationSettlementH4IsActive(candidate, active, true, narration, h4Owner), false);
  assert.equal(retaliationSettlementH4IsActive(candidate, { eventId: "other" }, false, narration, h4Owner), false);
  assert.equal(retaliationSettlementH4IsActive(candidate, active, false, narration, { ...h4Owner, owner: "Other" }), false);

  const dismantle = { eventId: "dismantle" };
  const acquisition = { eventId: "acquisition" };
  const retaliation = targetCardSettlementPresentation(true, null, dismantle, acquisition, candidate);
  assert.deepEqual(retaliation, { outcome: "RETALIATION_RESOLVED", eventId: "retaliation-event", active: acquisition });
  const display = { settlement: { outcome: "STEAL_RESOLVED", eventId: "steal-event" } };
  assert.deepEqual(targetCardSettlementPresentation(false, display, dismantle, acquisition, candidate),
    { outcome: "STEAL_RESOLVED", eventId: "steal-event", active: acquisition });
  assert.deepEqual(targetCardSettlementPresentation(false, null, dismantle, acquisition, null),
    { outcome: null, eventId: null, active: null });
});

function sharedContributionFixture() {
  const card = { id: "helper-dodge", kind: "Dodge", rank: "4", suit: "♣" };
  const contribution = { semantics: "PROVEN", eventId: "shared-event", windowId: "response-window",
    mode: "ENTOURAGE_DODGE", actorId: "helper", requesterId: "source", targetId: "source",
    cardIds: [card.id], effectiveKind: "Dodge", message: "Helper played Dodge for Source." };
  const event = { id: contribution.eventId, type: "card", action: "play", actorId: "helper", player: "Helper",
    target: "Source", presentation: true, publicSequence: 20, card, sharedResponseContribution: contribution };
  return {
    roomCode: "ROOM-1", timeline: [event], sharedResponseContributionProofs: [contribution],
    attackDodgeResponseProofs: [], publicCardEffectProofs: [],
    publicPlayers: [{ id: "helper", name: "Helper", hero: "cao-cao" }, { id: "source", name: "Source", hero: "liu-bei" }],
    currentEventFact: null, seenEventIds: new Set(), selectedPublicDisplayAction: null,
    currentPublicNarration: null, preserveDueJudgementReplacement: false,
  };
}

test("shared response selects the exact committed contribution and preserves null fallthrough", () => {
  const input = sharedContributionFixture();
  const action = sharedContributionDisplayAction(input);
  assert.equal(action.rootEventId, "shared-event");
  assert.equal(action.sourceId, "helper");
  assert.equal(action.targetId, "source");
  assert.equal(action.cardFace, input.timeline[0].card);
  assert.deepEqual(action.motion.freshEventIds, ["shared-event"]);
  assert.equal(action.cardLabel, "DODGE");

  assert.deepEqual(sharedContributionDisplayAction({ ...input, seenEventIds: new Set(["shared-event"]) }).motion.freshEventIds, []);
  assert.equal(sharedContributionDisplayAction({ ...input, preserveDueJudgementReplacement: true }), null);
  assert.equal(sharedContributionDisplayAction({ ...input, sharedResponseContributionProofs: [{ ...input.sharedResponseContributionProofs[0], actorId: "wrong" }] }), null);
  assert.equal(sharedContributionDisplayAction({ ...input, attackDodgeResponseProofs: [{ responseEventId: "shared-event" }] }), null);
  assert.equal(sharedContributionDisplayAction({ ...input, currentEventFact: { eventId: "later-h4", order: 21 } }), null);
  assert.equal(sharedContributionDisplayAction({ ...input, timeline: [...input.timeline, {
    id: "later-play", type: "card", action: "play", presentation: true, publicSequence: 21,
    card: { id: "later-card", kind: "Attack", rank: "A", suit: "♠" },
  }] }), null);
});

test("action-copy extraction preserves every label, rejection, target name and Entourage copy", () => {
  assert.equal(conciseActionLabel("Play Attack"), "Attack");
  assert.equal(conciseActionLabel("Play Dodge"), "Dodge");
  assert.equal(conciseActionLabel("Play Negation"), "Negate");
  assert.equal(conciseActionLabel("Use Serpent Spear"), "Serpent Spear");
  assert.equal(conciseActionLabel("Custom action"), "Custom action");
  assert.equal(stablePrecommitOwnerLabel("Use Serpent Spear"), "Serpent Spear");
  assert.equal(stablePrecommitOwnerLabel("Use a custom action"), "a custom action");
  assert.equal(targetCardActionName("Dismantle"), "Burning Bridge");
  assert.equal(targetCardActionName("Steal"), "Steal");

  const target = { id: "p2", name: "Target Player" };
  const copyCases = [
    ["Attack", { code: "OUT_OF_RANGE", distance: 3, range: 1 }, "Cannot attack Target Player — distance 3; Attack range 1."],
    ["Dismantle", { code: "OUT_OF_RANGE", distance: 3, range: 1 }, "Cannot use Burning Bridges on Target Player — distance 3; Burning Bridges range 1."],
    ["Dismantle", { code: "NO_TARGETABLE_CARDS" }, "Cannot use Burning Bridges on Target Player — no removable cards are available."],
    ["Overindulgence", { code: "DUPLICATE_DELAYED_CARD" }, "Cannot use Overindulgence on Target Player — that card is already in their Judgement Zone."],
    ["Duel", { code: "TARGET_RESTRICTED" }, "Cannot target Target Player with Duel because of a target restriction."],
    ["Steal", { code: "ACTION_UNAVAILABLE" }, "Target selection for Steal is unavailable right now."],
    ["Attack", { code: "OTHER" }, "Cannot target Target Player with Attack right now."],
  ];
  for (const [kind, rejection, expected] of copyCases) {
    const copy = playTargetRejectionCopy(kind, target, rejection);
    assert.equal(copy.message, expected);
    if (expected.includes("Target Player")) assert.deepEqual(copy.segments.filter((part) => part.kind === "player").map((part) => part.playerId), ["p2"]);
  }
  assert.equal(playTargetRejectionCopy("Attack", target, undefined).message,
    "Target eligibility is unavailable. Refresh the game state before choosing.");

  const invocation = {
    semantics: "PROVEN", providerId: "cao_cao_hujia", invocationEventId: "help-event",
    requesterId: "requester", requesterHeroId: "cao-cao", requesterRole: "Lord",
    rootEventId: "attack-root", rootCardId: "attack-card", rootResolutionId: "attack-resolution",
    sourceId: "attacker", interactionId: "interaction", rootFrameId: "frame",
    committedIdentity: { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 1 },
    helperActorId: "helper", helperHeroId: "zhen-ji", responseEventId: "dodge-event", responseCardId: "dodge-card",
  };
  const proof = { entourage: invocation, interactionId: "interaction", rootFrameId: "frame", rootEventId: "attack-root",
    rootResolutionId: "attack-resolution", rootSourceId: "attacker", targetId: "requester", responseActorId: "helper", responseEventId: "dodge-event" };
  assert.equal(entourageAttackBlockMessage(proof, [
    { id: "attacker", name: "Attacker" }, { id: "requester", name: "Requester" }, { id: "helper", name: "Helper" },
  ]), "Attacker's [Attack] on Requester was blocked by Helper's [Dodge].");
  assert.equal(entourageAttackBlockMessage({ ...proof, rootEventId: "wrong-root" }, []), undefined);
});

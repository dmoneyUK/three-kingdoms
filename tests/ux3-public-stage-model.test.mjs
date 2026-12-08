import assert from "node:assert/strict";
import test from "node:test";
import {
  derivePublicStageInteractionNarration,
  hasDedicatedPublicCardZoneOwner,
  narratablePublicStageFacts,
  publicBeautyNotice,
  publicBeautyNoticeEligible,
  publicCardDisplayOwnsStage,
  publicCardDisplayReadiness,
  publicDisplayOwnedResponseHistory,
  publicEffectFrameOwnership,
  publicStageDiscardCandidate,
  selectLivePublicJudgementH4,
  selectPublicStageCurrentFact,
  selectPublicStageH4Owner,
} from "../app/presentation/projection/public-stage-model.ts";

const fact = (eventId, order, overrides = {}) => ({
  semantics: "PROVEN",
  visibility: "PUBLIC",
  eventId,
  order,
  rootEventId: "root-event",
  resolutionId: "resolution-1",
  frameId: "frame-1",
  parentFrameId: null,
  category: "DAMAGE_APPLIED",
  actorId: "actor-1",
  affectedPlayerIds: ["target-1"],
  identity: {
    interactionId: "interaction-1",
    rootFrameId: "frame-1",
    checkpointId: `checkpoint-${eventId}`,
    presentationRevision: order,
  },
  ...overrides,
});

const publicJudgement = (eventId, order, overrides = {}) => ({
  semantics: "PROVEN", visibility: "PUBLIC", judgementId: eventId, eventId, order,
  phase: "ORIGINAL", status: "FINAL", judgingPlayerId: "judge",
  copy: { message: "The Judgement is not a Heart.", segments: [] }, ...overrides,
});

test("T5 live Judgement H4 follows only the latest already-presented semantic frontier", () => {
  const judgement = publicJudgement("judgement-event", 10);
  const draw = fact("draw-result", 20, { category: "CARD_DRAWN" });
  const timeline = [
    { id: judgement.eventId, type: "card", action: "reveal", publicSequence: 10 },
    { id: draw.eventId, type: "message", publicSequence: 20 },
    { id: "future-equip", type: "card", action: "equip", publicSequence: 30 },
  ];

  assert.equal(selectLivePublicJudgementH4({
    candidate: judgement, timeline, cursor: null,
    presentedEventIds: new Set(["judgement-event", "draw-result"]), semanticFacts: [draw],
  }), null, "a real later committed public Draw retires the old passive Judgement H4");
  assert.equal(selectLivePublicJudgementH4({
    candidate: judgement, timeline, cursor: { id: "judgement-event", publicSequence: 10 }, cursorIsActive: true,
    presentedEventIds: new Set(), semanticFacts: [draw],
  }), judgement, "an exact active original reveal can paint before a newer server fact is presented");
  assert.equal(selectLivePublicJudgementH4({
    candidate: judgement, timeline, cursor: { id: "future-equip", publicSequence: 30 }, cursorIsActive: true,
    presentedEventIds: new Set(["judgement-event"]), semanticFacts: [draw],
  }), null, "a newer active semantic card event blocks the stale Judgement even if its narration is temporarily null");
  assert.equal(selectLivePublicJudgementH4({
    candidate: judgement, timeline, cursor: null,
    presentedEventIds: new Set(["judgement-event", "future-equip"]), semanticFacts: [],
  }), null, "consuming a newer Equipment event cannot let the old Judgement return after the cursor clears");
});

test("T5 ignores unrelated heartbeat/private draw rows and fails closed on ambiguous public order", () => {
  const judgement = publicJudgement("judgement-event", 10);
  const timeline = [
    { id: judgement.eventId, type: "card", action: "reveal", publicSequence: 10 },
    { id: "heartbeat", type: "message", publicSequence: 20 },
    { id: "private-draw", type: "card", action: "draw", publicSequence: 30, privateToPlayerId: "viewer" },
  ];
  assert.equal(selectLivePublicJudgementH4({
    candidate: judgement, timeline, cursor: null,
    presentedEventIds: new Set(timeline.map((event) => event.id)), semanticFacts: [],
  }), judgement, "a non-semantic heartbeat and private physical draw do not supersede the proven public H4");

  const conflicting = [...timeline, { id: "conflicting-public-event", type: "card", action: "play", publicSequence: 10 }];
  assert.equal(selectLivePublicJudgementH4({
    candidate: judgement, timeline: conflicting, cursor: null,
    presentedEventIds: new Set(conflicting.map((event) => event.id)), semanticFacts: [],
  }), null, "conflicting public sequence order fails closed instead of guessing a frontier");
  assert.equal(selectLivePublicJudgementH4({
    candidate: judgement, timeline, cursor: { id: "judgement-event", publicSequence: 11 }, cursorIsActive: true,
    presentedEventIds: new Set(["judgement-event"]), semanticFacts: [],
  }), null, "a cursor sequence conflicting with the actual Judgement event fails closed");
});

const publicCardAction = {
  key: "public-action",
  rootEventId: "root-event",
  sourceId: "actor-1",
  targetId: "target-1",
  cardFace: { id: "public-attack-face", kind: "Attack", suit: "♥", rank: "A" },
  cardKind: "Attack",
  cardLabel: "Attack",
  ariaLabel: "Actor played Attack",
  interactionId: "interaction-1",
  rootFrameId: "frame-1",
  motion: { type: "single-target", scopeKey: "journey" },
};

test("FE-18D6 selects only the committed fact at the exact public cursor", () => {
  const root = fact("root-event", 1, { category: "CARD_PLAYED", actorId: "actor-1" });
  const result = fact("result-event", 2);
  const future = fact("future-event", 3);
  const facts = narratablePublicStageFacts({
    publicFacts: [root, result, future],
    retainedFacts: [],
    queuedFacts: [result],
  });
  assert.deepEqual(facts.map(({ eventId }) => eventId), ["root-event", "result-event", "future-event"]);

  const selected = selectPublicStageCurrentFact({
    facts,
    cursor: { id: "result-event", publicSequence: 2 },
    interactionStage: "ATTACK_RESPONSE",
    timelineEventIds: ["root-event", "result-event", "future-event"],
    laterPublicPlayEventIds: [],
  });
  assert.equal(selected.isExactCursorFact, true);
  assert.equal(selected.currentInteractionFact?.eventId, "result-event");
  assert.equal(selected.currentInteractionFact?.actorId, "actor-1");

  const earlierCursor = selectPublicStageCurrentFact({
    facts,
    cursor: { id: "cursor-before-result", publicSequence: 1 },
    interactionStage: "ATTACK_RESPONSE",
    timelineEventIds: ["root-event", "cursor-before-result", "result-event", "future-event"],
    laterPublicPlayEventIds: [],
  });
  assert.equal(earlierCursor.currentInteractionFact?.eventId, "root-event");

  const negationStage = selectPublicStageCurrentFact({
    facts,
    cursor: { id: "result-event", publicSequence: 2 },
    interactionStage: "NEGATION",
    timelineEventIds: ["root-event", "result-event", "future-event"],
    laterPublicPlayEventIds: [],
  });
  assert.equal(negationStage.currentInteractionFact, null);
});

test("FE-18D6 retains only the server-identified public fact when no cursor is active", () => {
  const retained = fact("retained-result", 6, {
    rootEventId: "retained-root",
    identity: {
      interactionId: "retained-interaction",
      rootFrameId: "retained-frame",
      checkpointId: "retained-checkpoint",
      presentationRevision: 9,
    },
  });
  const retainedSelection = selectPublicStageCurrentFact({
    facts: [],
    cursor: null,
    interactionStage: "ATTACK_RESPONSE",
    retainedPublicEvent: retained,
    timelineEventIds: ["retained-root", "retained-result"],
    laterPublicPlayEventIds: [],
  });
  assert.equal(retainedSelection.currentInteractionFact?.eventId, "retained-result");
  assert.equal(retainedSelection.currentInteractionFact?.identity.interactionId, "retained-interaction");
  assert.equal(retainedSelection.currentInteractionFact?.identity.rootFrameId, "retained-frame");

  const activeCursorDoesNotFallbackToRetainedHistory = selectPublicStageCurrentFact({
    facts: [],
    cursor: { id: "active-event-without-fact" },
    interactionStage: "ATTACK_RESPONSE",
    retainedPublicEvent: retained,
    timelineEventIds: ["retained-root", "retained-result", "active-event-without-fact"],
    laterPublicPlayEventIds: [],
  });
  assert.equal(activeCursorDoesNotFallbackToRetainedHistory.currentInteractionFact, null);
});

test("FE-18D6 public narration uses current actor and exact public card-face reference", () => {
  const root = fact("root-event", 1, {
    category: "CARD_PLAYED",
    label: "Attack",
    effect: { kind: "card_play", label: "Attack" },
    actorId: "actor-1",
    affectedPlayerIds: [],
  });
  const snapshot = {
    identity: { interactionId: "interaction-1", checkpointId: "checkpoint-root-event", presentationRevision: 1 },
    interaction: {
      semantics: "PROVEN",
      interactionId: "interaction-1",
      rootFrameId: "frame-1",
      checkpointId: "checkpoint-root-event",
      presentationRevision: 1,
      stage: "ATTACK_RESPONSE",
    },
    stable: { kind: "INTERACTION" },
    publicEventFacts: [root],
    retainedPublicEventFacts: [],
    publicCardEffects: [],
  };
  const narration = derivePublicStageInteractionNarration({
    snapshot,
    players: [{ id: "actor-1", name: "Zhao Yun", seat: 1, alive: true }],
    currentFact: root,
    retaliationSettlementOwnsCurrentFact: false,
    committedPublicFacts: [],
    faceReferencesByEventId: { "root-event": "[Attack · A♥]" },
  });
  assert.equal(narration?.eventId, "root-event");
  assert.equal(narration?.actorId, "actor-1");
  assert.equal(narration?.headline, "Zhao Yun played [Attack · A♥].");
});

test("Duel cursor copy takes priority only for the exact committed fact", () => {
  const root = fact("duel-root", 1, {
    category: "CARD_PLAYED",
    label: "Duel",
    effect: { kind: "card_play", label: "Duel" },
    rootEventId: "duel-root",
    resolutionId: "duel-resolution",
    frameId: "frame-1",
    actorId: "actor-1",
    affectedPlayerIds: ["actor-1", "target-1"],
  });
  const duelCopy = {
    eventId: "duel-root",
    rootEventId: "duel-root",
    interactionId: "interaction-1",
    rootFrameId: "frame-1",
    actorId: "actor-1",
    headline: "Zhao Yun played [A♠ Duel] targeting Cao Cao.",
    headlineSegments: [{ kind: "text", text: "Zhao Yun played [A♠ Duel] targeting Cao Cao." }],
    compactHeadline: "Zhao Yun played [A♠ Duel] targeting Cao Cao.",
    accessibleLabel: "Zhao Yun played [A♠ Duel] targeting Cao Cao.",
  };
  const common = {
    snapshot: null,
    players: [{ id: "actor-1", name: "Zhao Yun" }],
    retaliationSettlementOwnsCurrentFact: false,
    committedPublicFacts: [],
    faceReferencesByEventId: { "duel-root": "[A♠ Duel]" },
    duelCursorNarration: duelCopy,
  };
  assert.equal(derivePublicStageInteractionNarration({ ...common, currentFact: root }), duelCopy);
  assert.notEqual(derivePublicStageInteractionNarration({
    ...common,
    currentFact: { ...root, eventId: "later-event", rootEventId: "duel-root" },
  }), duelCopy, "a stale Duel copy cannot replace a different cursor event");
});

test("the proven Duel root can supply its exact H4 while NEGATION suppresses generic stage narration", () => {
  const root = fact("duel-root", 1, {
    category: "CARD_PLAYED",
    label: "Duel",
    effect: { kind: "card_play", label: "Duel" },
    rootEventId: "duel-root",
    resolutionId: "duel-resolution",
    actorId: "actor-1",
  });
  const duelCopy = {
    eventId: "duel-root",
    rootEventId: "duel-root",
    interactionId: "interaction-1",
    rootFrameId: "frame-1",
    actorId: "actor-1",
    headline: "Zhao Yun played [A♠ Duel] targeting Cao Cao.",
    headlineSegments: [{ kind: "text", text: "Zhao Yun played [A♠ Duel] targeting Cao Cao." }],
    compactHeadline: "Zhao Yun played [A♠ Duel] targeting Cao Cao.",
    accessibleLabel: "Zhao Yun played [A♠ Duel] targeting Cao Cao.",
  };
  const selected = selectPublicStageCurrentFact({
    facts: [root],
    cursor: { id: root.eventId, publicSequence: root.order },
    interactionStage: "NEGATION",
    timelineEventIds: [root.eventId],
    laterPublicPlayEventIds: [],
  });
  assert.equal(selected.currentInteractionFact, null, "generic Negation-stage narration stays suppressed");
  assert.equal(selected.factAtCursor, root, "the exact committed fact remains available to its proof-bound owner");

  const narration = derivePublicStageInteractionNarration({
    snapshot: null,
    players: [{ id: "actor-1", name: "Zhao Yun" }],
    currentFact: selected.factAtCursor,
    duelCursorNarration: duelCopy,
    retaliationSettlementOwnsCurrentFact: false,
    committedPublicFacts: [],
    faceReferencesByEventId: {},
  });
  assert.equal(narration, duelCopy);
  assert.notEqual(derivePublicStageInteractionNarration({
    snapshot: null,
    players: [{ id: "actor-1", name: "Zhao Yun" }],
    currentFact: { ...root, eventId: "stale-event" },
    duelCursorNarration: duelCopy,
    retaliationSettlementOwnsCurrentFact: false,
    committedPublicFacts: [],
    faceReferencesByEventId: {},
  }), duelCopy, "a different Negation cursor cannot consume the Duel root copy");
});

test("FE-18D6 dedicated-zone and discard candidates preserve exact public ownership", () => {
  assert.equal(hasDedicatedPublicCardZoneOwner({
    cardId: "equipment-1",
    equipmentCardId: "equipment-1",
    publicJudgementCardIds: new Set(),
    discardCardIds: [],
  }), true);
  assert.equal(hasDedicatedPublicCardZoneOwner({
    cardId: "unowned-card",
    equipmentCardId: "equipment-1",
    publicJudgementCardIds: new Set(["judgement-1"]),
    discardCardIds: ["discard-1"],
  }), false);
  assert.deepEqual(publicStageDiscardCandidate({
    announcement: { eventId: "discard-event", order: 4, cards: [{ id: "discard-card" }] },
    presentedEventIds: new Set(),
    superseded: false,
  }), { eventId: "discard-event", order: 4, materialIds: ["discard-card"] });
  assert.equal(publicStageDiscardCandidate({
    announcement: { eventId: "discard-event", order: 4 },
    presentedEventIds: new Set(["discard-event"]),
    superseded: false,
  }), null);
});

test("FE-18D6 display readiness and canonical H4 owner keep blocked/ready priority", () => {
  const blocked = publicCardDisplayReadiness({
    action: publicCardAction,
    sourceName: "Zhao Yun",
    targetName: "Cao Cao",
    rootActionBlocked: true,
  });
  assert.deepEqual(blocked, { enabled: false, ready: false });
  const ready = publicCardDisplayReadiness({
    action: publicCardAction,
    sourceName: "Zhao Yun",
    targetName: "Cao Cao",
    rootActionBlocked: false,
  });
  assert.deepEqual(ready, { enabled: true, ready: true });

  const current = fact("result-event", 2);
  assert.equal(publicCardAction.sourceId, current.actorId);
  assert.equal(publicCardAction.cardFace.id, "public-attack-face");
  const displayOwner = selectPublicStageH4Owner({
    fact: current,
    factIsActive: true,
    cardDisplay: { enabled: ready.enabled, rootEventId: "root-event", interactionId: "interaction-1", rootFrameId: "frame-1" },
  });
  assert.deepEqual(displayOwner, {
    owner: { eventId: "result-event", owner: "PublicCardDisplay" },
    suppressDuplicatePublicCardAnnouncement: false,
  });

  const announcementOwner = selectPublicStageH4Owner({
    fact: current,
    factIsActive: true,
    cardDisplay: { enabled: blocked.enabled, rootEventId: "root-event", interactionId: "interaction-1", rootFrameId: "frame-1" },
  });
  assert.deepEqual(announcementOwner, {
    owner: { eventId: "result-event", owner: "PublicInteractionAnnouncementLayer" },
    suppressDuplicatePublicCardAnnouncement: true,
  }, "the canonical interaction H4 suppresses the competing card announcement even when their event IDs differ");

  const staleJudgementOwner = selectPublicStageH4Owner({
    judgement: { presentation: publicJudgement("old-judgement", 1), isActive: false, replacementFrameMatches: false },
    cardDisplay: { enabled: true, rootEventId: "new-dodge-root", interactionId: "new-interaction", rootFrameId: "new-frame" },
    interactionEventId: "new-dodge-response",
  });
  assert.deepEqual(staleJudgementOwner, {
    owner: { eventId: "old-judgement", owner: "PublicInteractionAnnouncementLayer" },
    suppressDuplicatePublicCardAnnouncement: true,
  }, "a retained Judgement owner cannot leave a distinct current CardDisplay H4 visible beside it");
});

test("FE-18D6 public Beauty notice strips viewer and private-console data", () => {
  const notice = publicBeautyNotice({
    eventId: "beauty-event",
    heading: "Beauty",
    message: "Diao Chan drew a card.",
    exiting: false,
    beautyRootEventId: "beauty-root",
    beautySourceId: "diao-chan",
    beautyProofEventId: "draw-event",
    beautyPhase: "DRAWN",
    roomCode: "private-room",
    viewerId: "private-viewer",
    privateConsoleMessage: "viewer-only response guidance",
  }, 8);
  assert.equal(notice?.eventId, "beauty-event");
  assert.equal(notice?.publicSequence, 8);
  assert.equal("roomCode" in notice, false);
  assert.equal("viewerId" in notice, false);
  assert.equal("privateConsoleMessage" in notice, false);
  assert.equal(publicBeautyNoticeEligible({
    notice,
    scopeMatches: false,
    cardDisplayOwnsPresentation: false,
    interactionNarration: null,
  }), false);
  assert.equal(publicBeautyNoticeEligible({
    notice,
    scopeMatches: true,
    cardDisplayOwnsPresentation: true,
    interactionNarration: null,
  }), false);
});

test("FE-18D6 effect frames and public display ownership keep existing public owner precedence", () => {
  const interactionNarration = { eventId: "result-event", rootEventId: "root-event" };
  const action = {
    ...publicCardAction,
    publicCardEffectFrame: { eventId: "frame-event", activationEventId: "activation-event" },
    settlement: { eventId: "settlement-event" },
  };
  const noticeOwned = publicEffectFrameOwnership({
    displayReady: true,
    action,
    interactionNarration,
    effectNoticeEventId: "settlement-event",
    acquisitionSettlements: [],
  });
  assert.equal(noticeOwned, true);
  assert.equal(publicCardDisplayOwnsStage({ ready: false, action, sourceName: "Zhao Yun", targetName: "Cao Cao" }), true);
});

test("FE-18D6 response history requires the current viewer's actual owner report and exact card IDs", () => {
  const action = {
    ...publicCardAction,
    motion: { type: "duel", scopeKey: "duel-journey" },
    responseHistory: [
      { eventId: "response-1", ordinal: 1, cardFace: { id: "public-response-1", kind: "Attack" } },
      { eventId: "response-2", ordinal: 2, cardFace: { id: "private-or-unowned-face", kind: "Dodge" } },
      { eventId: "response-3", ordinal: 3, cardFace: { id: "public-response-3", kind: "Negation" } },
    ],
  };
  const expected = { roomCode: "room-1", viewerId: "viewer-1", actionKey: "action-1", scopeGeneration: "generation-1" };
  const ownership = {
    ...expected,
    ready: true,
    eventIds: new Set(["response-1", "response-2", "response-3"]),
    cardIds: new Set(["public-response-1", "public-response-3"]),
  };
  assert.deepEqual(publicDisplayOwnedResponseHistory({ action, ownership, expected }).map(({ eventId }) => eventId), ["response-1", "response-3"]);
  assert.deepEqual(publicDisplayOwnedResponseHistory({ action, ownership: { ...ownership, viewerId: "viewer-2" }, expected }), []);
  assert.deepEqual(publicDisplayOwnedResponseHistory({ action, ownership: { ...ownership, scopeGeneration: "stale-generation" }, expected }), []);
  assert.deepEqual(publicDisplayOwnedResponseHistory({ action, ownership: { ...ownership, ready: false }, expected }), []);
});

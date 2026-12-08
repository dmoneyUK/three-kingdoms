import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPreAcquisitionPublicAction,
  selectPostAcquisitionPublicAction,
  selectPreAcquisitionPublicAction,
  singleTargetNegationOwnsRoot,
} from "../app/presentation/projection/public-action.ts";

const card = (id, kind = "Attack") => ({ id, kind, suit: "♥", rank: "A" });
const action = (key, rootEventId = `${key}-root`) => ({
  key,
  rootEventId,
  sourceId: `${key}-source`,
  targetId: `${key}-target`,
  cardLabel: key,
  ariaLabel: key,
});

const preInput = () => ({
  heldNegationAction: null,
  serpentGroupResponseAction: null,
  lustDuel: null,
  groupSettlement: null,
  bumperHarvestSettlement: null,
  oathRoot: null,
  bumperHarvestRoot: null,
  halberdRoot: null,
  groupTargetBranch: null,
  skillEffectAction: null,
  skillEffectSettlement: null,
  dismantleSettlement: null,
  harvestPublicNarration: null,
  harvestEffectRecipient: null,
  groupTargetNegationNarration: null,
});

const postInput = () => ({
  attackHit: null,
  duelNegationAction: null,
  duelExchange: null,
  duelStageOwner: null,
  singleTargetOwnsRoot: false,
  singleTargetAction: null,
  rootAction: null,
  rootCardFace: null,
  attackDodgeOwnsCurrentRoot: false,
  attackDodge: null,
  fallbackNegationCandidate: false,
  selfTarget: null,
  roomCode: "room-1",
  seenEventIds: new Set(),
  pendingAttackDodgeEventIds: new Set(),
  attackHitSerpentFrame: null,
  duelExchangeAttackCopy: null,
  duelExchangeAttackFaceCopy: null,
  rootActionKey: "",
  rootActionName: null,
  rootActionPhysicalActorName: undefined,
  rootActionSourceName: undefined,
  rootActionTargetName: undefined,
  rootActionHasSharedNotice: false,
  rootActionSharedNotice: undefined,
  rootActionSerpentFrame: null,
  rootActionAttackResponseNotice: undefined,
  attackDodgeSerpentFrame: null,
  attackDodgeSerpentProofPresent: false,
  attackDodgeRootSerpentPhysicalCard: undefined,
  attackDodgeBlockMessage: undefined,
  attackDodgeSettlementExiting: false,
  attackDodgeRootSourceName: undefined,
  attackDodgeTargetName: undefined,
  attackDodgeResponseActorName: undefined,
});

const preOwners = [
  ["heldNegationAction", "existing-action"],
  ["serpentGroupResponseAction", "existing-action"],
  ["lustDuel", "lust-duel"],
  ["groupSettlement", "group-settlement"],
  ["bumperHarvestSettlement", "harvest-settlement"],
  ["oathRoot", "oath-root"],
  ["bumperHarvestRoot", "harvest-root"],
  ["halberdRoot", "halberd-root"],
  ["groupTargetBranch", "group-target-root"],
  ["skillEffectAction", "skill-action"],
  ["skillEffectSettlement", "skill-settlement"],
  ["dismantleSettlement", "dismantle-settlement"],
];

test("FE-18D5 pre-acquisition owners keep exact priority under competing candidates", () => {
  for (let index = 0; index < preOwners.length; index += 1) {
    const input = preInput();
    const [owner, expectedKind] = preOwners[index];
    const selected = owner.endsWith("Action") ? action(owner) : { owner };
    input[owner] = selected;
    for (const [lowerOwner] of preOwners.slice(index + 1)) input[lowerOwner] = { owner: lowerOwner };
    const result = selectPreAcquisitionPublicAction(input);
    assert.equal(result?.kind, expectedKind, `${owner} keeps its D22.22 position`);
    assert.equal(result?.kind === "existing-action" ? result.action : result?.candidate, selected);
  }
  assert.equal(selectPreAcquisitionPublicAction(preInput()), null);
});

test("FE-18D5 selection returns before reading lower-priority candidate inputs", () => {
  const input = preInput();
  input.heldNegationAction = action("held-negation");
  Object.defineProperty(input, "serpentGroupResponseAction", {
    get() { throw new Error("lower-priority candidate was read"); },
  });
  assert.equal(selectPreAcquisitionPublicAction(input).action, input.heldNegationAction);

  const post = postInput();
  post.attackHit = hitCandidate();
  Object.defineProperty(post, "duelExchange", {
    get() { throw new Error("lower-priority candidate was read"); },
  });
  assert.equal(selectPostAcquisitionPublicAction(post).key, "attack-hit-settlement:attack-root:hit");
});

test("FE-18D5 selected pre-action construction retains the proven group face, owner and settlement", () => {
  const rootFace = card("group-card", "BarbarianInvasion");
  const candidate = {
    settlement: {
      semantics: "PROVEN",
      eventId: "group-settled",
      rootEventId: "group-root",
      rootResolutionId: "group-resolution",
      interactionId: "group-interaction",
      groupFrameId: "group-frame",
      sourceId: "source",
      cardKind: "BarbarianInvasion",
    },
    rootEvent: { id: "group-root", type: "card", card: rootFace },
    source: { id: "source", name: "Zhou Yu" },
    targets: [{ playerId: "a" }, { playerId: "b" }],
    exiting: false,
  };
  const input = { ...preInput(), groupSettlement: candidate };
  const plan = selectPreAcquisitionPublicAction(input);
  const result = buildPreAcquisitionPublicAction(plan, {
    roomCode: "room-1",
    seenEventIds: new Set(),
    players: [],
    lustPublicCardEffectFrame: null,
  });
  assert.equal(result.key, "group:group-interaction:group-frame:group-root");
  assert.equal(result.cardFace, rootFace);
  assert.deepEqual(result.publicResolvedCount, { count: 2, noun: "targets" });
  assert.deepEqual(result.settlement, { eventId: "group-settled", outcome: "GROUP_RESOLVED", exiting: false });
  assert.deepEqual(result.motion, {
    type: "group-root",
    scopeKey: "room-1:group-interaction:group-frame:group-root",
    freshEventIds: [],
  });
});

test("FE-18D5 Lust action keeps canonical ordered copy, committed cost face and selected frame", () => {
  const costFace = card("lust-cost", "Peach");
  const frame = { eventId: "lust-cost", effectId: "diao_chan_lust" };
  const candidate = {
    exchange: {
      interactionId: "lust-interaction",
      rootFrameId: "lust-frame",
      root: {
        activationEventId: "lust-activation",
        costEventId: "lust-cost-event",
        ownerId: "diao-chan",
      },
      settlement: null,
    },
    costFrame: {
      costCard: costFace,
      firstParticipant: { id: "a", name: "A" },
      secondParticipant: { id: "b", name: "B" },
      firstActor: { id: "b", name: "B" },
    },
    responses: [],
    settlementCopy: null,
  };
  const plan = selectPreAcquisitionPublicAction({ ...preInput(), lustDuel: candidate });
  const result = buildPreAcquisitionPublicAction(plan, {
    roomCode: "room-1",
    seenEventIds: new Set(),
    players: [],
    lustPublicCardEffectFrame: frame,
  });
  assert.equal(result.key, "lust-duel:lust-interaction:lust-frame:lust-activation:lust-cost-event");
  assert.equal(result.cardFace, costFace);
  assert.equal(result.ariaLabel, "Diao Chan used Lust: A vs. B · B attacks first.");
  assert.equal(result.lustCostFrame.message, "A second\nB first");
  assert.equal(result.publicCardEffectFrame, frame);
  assert.deepEqual(result.motion.freshEventIds, ["lust-cost-event"]);
});

test("FE-18D5 remaining pre-acquisition constructors preserve their candidate identities and copy", () => {
  const rootFace = card("root-face", "RainingArrows");
  const build = (overrides, options = {}) => buildPreAcquisitionPublicAction(
    selectPreAcquisitionPublicAction({ ...preInput(), ...overrides }),
    {
      roomCode: "room-1",
      seenEventIds: new Set(["root-face", "history-1"]),
      players: [],
      lustPublicCardEffectFrame: null,
      ...options,
    },
  );
  const existing = action("held");
  assert.equal(build({ heldNegationAction: existing }), existing);

  const harvestSettlement = build({
    bumperHarvestSettlement: {
      settlement: { interactionId: "harvest", rootFrameId: "harvest-frame", eventId: "harvest-done", sourceId: "a" },
      rootEvent: { id: "harvest-root", card: card("harvest-face", "BumperHarvest") },
      source: { id: "a", name: "A" },
      targets: [{ playerId: "b" }],
      exiting: true,
    },
  });
  assert.equal(harvestSettlement.cardKind, "BumperHarvest");
  assert.deepEqual(harvestSettlement.publicResolvedCount, { count: 1, noun: "choices" });
  assert.deepEqual(harvestSettlement.settlement, {
    eventId: "harvest-done", outcome: "BUMPER_HARVEST_RESOLVED", exiting: true,
  });

  const oathResponse = { eventId: "oath-response", actorId: "b", actorName: "B", ariaLabel: "B played Negation" };
  const oath = build({
    oathRoot: {
      scope: { interactionId: "oath", rootFrameId: "oath-frame", sourceId: "a" },
      rootEvent: { id: "oath-root", card: card("oath-face", "Oath") },
      source: { id: "a", name: "A" },
      responses: [oathResponse],
    },
  });
  assert.equal(oath.cardFace.id, "oath-face");
  assert.equal(oath.phaseNotice, "NEGATION RESPONSE");
  assert.equal(oath.responses[0], oathResponse);
  assert.deepEqual(oath.motion.freshEventIds, ["oath-root", "oath-response"]);

  const narration = { eventId: "harvest-root", phase: "WINDOW_OPEN", headline: "Harvest" };
  const recipient = { participantId: "b", participantName: "B" };
  const harvestRoot = build({
    bumperHarvestRoot: {
      progress: { interactionId: "harvest", rootFrameId: "harvest-frame", checkpointId: "checkpoint", sourceId: "a" },
      rootEvent: { id: "harvest-root", card: card("harvest-face", "BumperHarvest") },
      source: { id: "a", name: "A" },
      responses: [{ eventId: "response-1", actorId: "b", actorName: "B", ariaLabel: "response" }],
      publicResponseHistory: [{ eventId: "history-1", actorId: "b", actorName: "B", ariaLabel: "history" }],
      isNegationScene: true,
      currentParticipantIsProven: true,
      negationProofIsValid: true,
    },
    harvestPublicNarration: narration,
    harvestEffectRecipient: recipient,
  });
  assert.equal(harvestRoot.publicNegationNarration, narration);
  assert.equal(harvestRoot.harvestEffectRecipient, recipient);
  assert.equal(harvestRoot.phaseNotice, "NEGATION RESPONSE");
  assert.equal(harvestRoot.responses.length, 1);
  assert.equal(harvestRoot.responseHistory.length, 1);
  assert.deepEqual(harvestRoot.motion.freshEventIds, ["harvest-root", "response-1"]);

  const halberd = build({
    halberdRoot: {
      rootProof: { interactionId: "halberd", groupFrameId: "halberd-frame", rootEventId: "halberd-root", sourceId: "a" },
      rootEvent: { id: "halberd-root", card: card("halberd-face") },
      source: { id: "a", name: "A" },
    },
  });
  assert.equal(halberd.key, "halberd-ordered-attack:halberd:halberd-frame:halberd-root");
  assert.equal(halberd.cardFace.id, "halberd-face");

  const groupResponse = { eventId: "group-response", actorId: "b", actorName: "B", ariaLabel: "response" };
  const groupHistory = { eventId: "history-1", actorId: "b", actorName: "B", ariaLabel: "history" };
  const groupRoot = build({
    groupTargetBranch: {
      group: { interactionId: "arrows", groupFrameId: "arrows-frame", checkpointId: "arrows-checkpoint", presentationRevision: 9, cardKind: "RainingArrows" },
      rootEvent: { id: "arrows-root", card: rootFace },
      source: { id: "a", name: "A" },
      groupTargetEffectScope: {},
      responses: [groupResponse],
      responseHistory: [groupHistory],
    },
    groupTargetNegationNarration: narration,
  });
  assert.equal(groupRoot.publicNegationNarration, narration);
  assert.equal(groupRoot.cardFace, rootFace);
  assert.equal(groupRoot.responses[0], groupResponse);
  assert.equal(groupRoot.responseHistory[0], groupHistory);
  assert.equal(groupRoot.phaseNotice, "NEGATION RESPONSE");
  assert.deepEqual(groupRoot.motion.freshEventIds, ["arrows-root", "group-response"]);

  const skillAction = build({
    skillEffectAction: {
      action: { effectId: "zhou_yu_fanjian", rootEventId: "skill-root", sourceId: "a", targetId: "b" },
      source: { id: "a", name: "A" },
      target: { id: "b", name: "B" },
    },
  });
  assert.equal(skillAction.key, "effect:zhou_yu_fanjian:skill-root:a:b");
  assert.match(skillAction.ariaLabel, /A used Sowing Distrust targeting B/);

  const skillSettlement = build({
    skillEffectSettlement: {
      action: { effectId: "zhou_yu_fanjian", rootEventId: "skill-root", eventId: "skill-done", sourceId: "a", targetId: "b", outcome: "SUITS_MATCHED" },
      source: { id: "a", name: "A" },
      target: { id: "b", name: "B" },
      exiting: true,
    },
  });
  assert.deepEqual(skillSettlement.settlement, { eventId: "skill-done", outcome: "SUITS_MATCHED", exiting: true });
  assert.match(skillSettlement.ariaLabel, /Resolved: suits matched/);

  const dismantleFace = card("dismantle-root", "Dismantle");
  const dismantle = build({
    dismantleSettlement: {
      action: {
        rootEventId: "dismantle-root",
        eventId: "dismantle-done",
        rootResolutionId: "resolution",
        rootInteractionId: "interaction",
        rootFrameId: "frame",
        sourceId: "a",
        targetId: "b",
        outcome: "DISMANTLE_RESOLVED",
        sourceZone: "equipment",
        affectedCardOwnerId: "b",
        destinationZone: "discard",
        destinationOwnerId: null,
        affectedCardFace: card("moved-card", "Peach"),
      },
      rootEvent: { id: "dismantle-root", card: dismantleFace },
      source: { id: "a", name: "A" },
      target: { id: "b", name: "B" },
      exiting: false,
    },
  });
  assert.equal(dismantle.cardFace, dismantleFace);
  assert.equal(dismantle.cardLabel, "BURNING BRIDGE");
  assert.deepEqual(dismantle.settlement.targetCardMovement, {
    sourceZone: "equipment",
    affectedCardOwnerId: "b",
    destinationZone: "discard",
    destinationOwnerId: null,
    affectedCardFace: { id: "moved-card", kind: "Peach", suit: "♥", rank: "A" },
  });
});

const hitCandidate = () => ({
  action: { eventId: "hit", rootEventId: "attack-root", sourceId: "a", targetId: "b", outcome: "ATTACK_DAMAGE_APPLIED" },
  rootEvent: { type: "card", id: "attack-root", card: card("attack-root-card") },
  source: { id: "a", name: "A" },
  target: { id: "b", name: "B" },
  serpentSpearProof: null,
  exiting: false,
});

const duelCandidate = () => ({
  exchange: {
    interactionId: "duel-interaction",
    rootFrameId: "duel-frame",
    checkpointId: "duel-checkpoint",
    presentationRevision: 7,
    root: { eventId: "duel-root", sourceId: "a", targetId: "b" },
  },
  rootEvent: { id: "duel-root", card: card("duel-face", "Duel") },
  source: { id: "a", name: "A" },
  target: { id: "b", name: "B" },
  negationResponses: [],
  responses: [],
});

const dodgeCandidate = () => ({
  proof: {
    interactionId: "attack-interaction",
    rootFrameId: "attack-frame",
    rootEventId: "attack-root",
    rootSourceId: "a",
    targetId: "b",
    responseEventId: "dodge-event",
    responseActorId: "b",
  },
  rootEvent: { type: "card", card: card("attack-root-face") },
  responseEvent: { card: card("dodge-face", "Dodge") },
});

test("FE-18D5 post-acquisition owners preserve Attack Hit, Duel, Negation, root, Dodge and self priority", () => {
  const hit = hitCandidate();
  const duelNegation = action("duel-negation");
  const duel = duelCandidate();
  const negation = action("single-negation");
  const root = {
    interactionId: "root-interaction",
    rootFrameId: "root-frame",
    rootEventId: "ordinary-root",
    sourceId: "a",
    targetId: "b",
    physicalActorId: "a",
    action: "ATTACK",
    cardKind: "Attack",
  };
  const dodge = dodgeCandidate();
  const self = {
    action: { rootEventId: "self-root", resolutionId: "self-resolution", sourceId: "a", targetId: "a" },
    event: { card: card("peach", "Peach") },
    source: { id: "a", name: "A" },
  };
  const scenarios = [
    [{ attackHit: hit, duelNegationAction: duelNegation, duelExchange: duel, singleTargetOwnsRoot: true, singleTargetAction: negation, rootAction: root, rootCardFace: card("ordinary-face"), attackDodge: dodge, selfTarget: self }, "attack-hit-settlement:attack-root:hit"],
    [{ duelNegationAction: duelNegation, singleTargetOwnsRoot: true, singleTargetAction: negation, rootAction: root, rootCardFace: card("ordinary-face"), attackDodge: dodge, selfTarget: self }, "duel-negation"],
    [{ duelExchange: duel, duelStageOwner: "DUEL_EXCHANGE", singleTargetOwnsRoot: true, singleTargetAction: negation, rootAction: root, rootCardFace: card("ordinary-face"), attackDodge: dodge, selfTarget: self }, "duel:duel-interaction:duel-frame:duel-root:a:b"],
    [{ singleTargetOwnsRoot: true, singleTargetAction: negation, rootAction: root, rootCardFace: card("ordinary-face"), attackDodge: dodge, selfTarget: self }, "single-negation"],
    [{ rootAction: root, rootCardFace: card("ordinary-face"), rootActionKey: "canonical-root-key", rootActionName: "Attack", rootActionSourceName: "A", rootActionPhysicalActorName: "A", attackDodge: dodge, selfTarget: self }, "canonical-root-key"],
    [{ attackDodge: dodge, attackDodgeRootSourceName: "A", attackDodgeTargetName: "B", attackDodgeResponseActorName: "B", fallbackNegationCandidate: true, singleTargetAction: negation, selfTarget: self }, "attack-interaction:attack-frame:attack-root:dodge-event"],
    [{ fallbackNegationCandidate: true, singleTargetAction: negation, selfTarget: self }, "single-negation"],
    [{ selfTarget: self }, "self:self-root:self-resolution:a"],
  ];
  for (const [overrides, expectedKey] of scenarios) {
    const result = selectPostAcquisitionPublicAction({ ...postInput(), ...overrides });
    assert.equal(result?.key, expectedKey);
  }
});

test("FE-18D5 Duel Negation yields only when a validated exchange candidate exists", () => {
  const negation = action("duel-negation");
  const result = selectPostAcquisitionPublicAction({
    ...postInput(),
    duelNegationAction: negation,
    duelExchange: duelCandidate(),
    duelStageOwner: "NEGATION_FINAL",
    singleTargetOwnsRoot: true,
    singleTargetAction: action("single-negation"),
  });
  assert.equal(result.key, "single-negation");
});

test("FE-18D5 an ordinary-root match with no physical face returns null without weaker fallthrough", () => {
  const result = selectPostAcquisitionPublicAction({
    ...postInput(),
    rootAction: {
      interactionId: "ordinary-interaction",
      rootFrameId: "ordinary-frame",
      rootEventId: "ordinary-root",
      sourceId: "a",
      targetId: "b",
      physicalActorId: "a",
      action: "ATTACK",
      cardKind: "Attack",
    },
    rootCardFace: null,
    attackDodge: dodgeCandidate(),
    fallbackNegationCandidate: true,
    singleTargetAction: action("weaker-negation"),
    selfTarget: {
      action: { rootEventId: "self-root", resolutionId: "self-resolution", sourceId: "a", targetId: "a" },
      event: { card: card("peach", "Peach") },
      source: { id: "a", name: "A" },
    },
  });
  assert.equal(result, null);
});

test("FE-18D5 ordinary-root owner retains root key, physical face, copy and motion identity", () => {
  const face = card("physical-attack");
  const result = selectPostAcquisitionPublicAction({
    ...postInput(),
    rootAction: {
      interactionId: "ordinary-interaction",
      rootFrameId: "ordinary-frame",
      rootEventId: "ordinary-root",
      sourceId: "a",
      targetId: "b",
      physicalActorId: "b",
      action: "ATTACK",
      cardKind: "Attack",
    },
    rootCardFace: face,
    rootActionKey: "canonical-root-key",
    rootActionName: "Attack",
    rootActionPhysicalActorName: "B",
    rootActionSourceName: "A",
    rootActionTargetName: "B",
    rootActionHasSharedNotice: true,
    rootActionSharedNotice: "shared proof copy",
    rootActionAttackResponseNotice: "A played [Attack] on you. [Dodge] or Skip.",
    pendingAttackDodgeEventIds: new Set(["ordinary-root"]),
  });
  assert.equal(result.key, "canonical-root-key");
  assert.equal(result.cardFace, face);
  assert.equal(result.physicalActorName, "B");
  assert.equal(result.publicNotice, "A played [Attack] on you. [Dodge] or Skip.",
    "the existing later Dodge-response notice keeps its spread precedence");
  assert.deepEqual(result.motion, {
    type: "attack-dodge",
    scopeKey: "room-1:ordinary-root",
    rootFresh: true,
    responseFresh: false,
    deflectionFresh: false,
  });
  const sharedCopyResult = selectPostAcquisitionPublicAction({
    ...postInput(),
    rootAction: {
      interactionId: "ordinary-interaction",
      rootFrameId: "ordinary-frame",
      rootEventId: "ordinary-root",
      sourceId: "a",
      targetId: "b",
      physicalActorId: "b",
      action: "ATTACK",
      cardKind: "Attack",
    },
    rootCardFace: face,
    rootActionKey: "canonical-root-key",
    rootActionName: "Attack",
    rootActionHasSharedNotice: true,
    rootActionSharedNotice: "shared proof copy",
  });
  assert.equal(sharedCopyResult.publicNotice, "shared proof copy");
});

test("FE-18D5 Attack Hit and Duel builders keep physical CardFaces, committed order and public copy", () => {
  const physicalSource = card("serpent-material");
  const attackFrame = {
    accessibleLabel: "Serpent Spear Attack",
    publicNotice: "Attack conversion",
    publicNoticeSegments: [{ kind: "text", text: "Attack conversion" }],
    publicNoticeCompact: "Serpent Spear",
    frame: { eventId: "attack-hit", effectId: "serpent_spear_attack" },
  };
  const hit = selectPostAcquisitionPublicAction({
    ...postInput(),
    attackHit: { ...hitCandidate(), serpentSpearProof: { sourceCards: [physicalSource] } },
    attackHitSerpentFrame: attackFrame,
    pendingAttackDodgeEventIds: new Set(["attack-root"]),
  });
  assert.equal(hit.cardFace, physicalSource);
  assert.equal(hit.publicNotice, "Attack conversion");
  assert.equal(hit.publicCardEffectFrame, attackFrame.frame);
  assert.equal(hit.settlement.outcome, "ATTACK_DAMAGE_APPLIED");
  assert.equal(hit.motion.rootFresh, true);

  const duelFace = card("duel-physical", "Duel");
  const negationFace = card("duel-negation", "Negation");
  const responseFace = card("duel-response", "Peach");
  const duel = duelCandidate();
  duel.rootEvent.card = duelFace;
  duel.negationResponses = [{
    response: { responseEventId: "negation-event", ordinal: 1, responseActorId: "c" },
    responseEvent: { card: negationFace },
    responseActor: { id: "c", name: "C" },
  }];
  duel.responses = [{
    response: { responseEventId: "attack-event", ordinal: 1, responseActorId: "b" },
    responseEvent: { type: "card", playedAs: "attack", card: responseFace },
    responseActor: { id: "b", name: "B" },
    decisionActor: { id: "b", name: "B" },
    responseTarget: { id: "a", name: "A" },
    cardFaces: [responseFace],
  }];
  const duelAction = selectPostAcquisitionPublicAction({
    ...postInput(),
    duelExchange: duel,
    duelStageOwner: "DUEL_EXCHANGE",
    duelExchangeAttackCopy: { message: "Duel Attack copy", compactMessage: "Compact", eventId: "attack-event", actorId: "b" },
    duelExchangeAttackFaceCopy: {
      message: "Verified physical face",
      segments: [{ kind: "text", text: "Verified physical face" }],
    },
  });
  assert.equal(duelAction.cardFace, duelFace);
  assert.equal(duelAction.suppressAnnouncement, false);
  assert.equal(duelAction.publicNotice, "Verified physical face");
  assert.equal(duelAction.publicNoticeCompact, "Verified physical face");
  assert.equal(duelAction.publicNoticeEventId, "attack-event");
  assert.equal(duelAction.responses[0].cardFace, negationFace);
  assert.equal(duelAction.responses[1].cardFace, responseFace);
  assert.equal(duelAction.responses[1].ordinal, 2);
  assert.equal(duelAction.responses[1].semanticLabel, "AS ATTACK");
  assert.equal(duelAction.responses[1].targetName, "A");
  assert.equal(duelAction.responses[1].ariaLabel, "B played [Attack] in the Duel against A");
});

test("FE-18D5 Attack/Dodge action binds the proven source face and real response card", () => {
  const sourceFace = card("source-material", "Peach");
  const dodgeFace = card("physical-dodge", "Attack");
  const frame = {
    accessibleLabel: "Proven converted Attack",
    publicNotice: "Converted Attack",
    publicNoticeCompact: "Converted",
    frame: { eventId: "attack-root", effectId: "zhao_yun_attack" },
  };
  const result = selectPostAcquisitionPublicAction({
    ...postInput(),
    attackDodge: {
      ...dodgeCandidate(),
      proof: {
        ...dodgeCandidate().proof,
        responsePhysicalCardKind: "Attack",
        responsePlayedAs: "dodge",
      },
      rootEvent: { type: "card", card: card("effective-root", "Attack") },
      responseEvent: { card: dodgeFace },
    },
    attackDodgeSerpentFrame: frame,
    attackDodgeSerpentProofPresent: true,
    attackDodgeRootSerpentPhysicalCard: sourceFace,
    attackDodgeRootSourceName: "A",
    attackDodgeTargetName: "B",
    attackDodgeResponseActorName: "B",
    attackDodgeBlockMessage: "A's Attack on B was blocked by B's Dodge.",
    attackDodgeSettlementExiting: true,
    pendingAttackDodgeEventIds: new Set(["attack-root", "dodge-event"]),
  });
  assert.equal(result.cardFace, sourceFace);
  assert.equal(result.publicCardEffectFrame, frame.frame);
  assert.equal(result.response.cardFace, dodgeFace);
  assert.equal(result.response.semanticLabel, "AS DODGE");
  assert.equal(result.settlement.publicOutcomeMessage, "A's Attack on B was blocked by B's Dodge.");
  assert.equal(result.settlement.exiting, true);
  assert.equal(result.motion.responseFresh, true);
});

test("FE-18D5 single-target ownership stays bound to the selected root", () => {
  const candidate = { root: { cardKind: "Dismantle" }, rootEvent: { id: "root-a" } };
  assert.equal(singleTargetNegationOwnsRoot({ useJourney: false, candidate, rootAction: null }), false);
  assert.equal(singleTargetNegationOwnsRoot({ useJourney: true, candidate, rootAction: null }), true);
  assert.equal(singleTargetNegationOwnsRoot({
    useJourney: true,
    candidate,
    rootAction: { rootEventId: "root-b" },
  }), false);
  assert.equal(singleTargetNegationOwnsRoot({
    useJourney: true,
    candidate,
    rootAction: { rootEventId: "root-a" },
  }), true);
});

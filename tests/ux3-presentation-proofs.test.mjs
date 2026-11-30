import assert from "node:assert/strict";
import test from "node:test";
import {
  diaoChanNoticeMatchesEvent,
  verifiedAttackConversionFrameForEvent,
  verifiedLustCostFrameForEvent,
  verifiedNecromancyJudgementFrameForEvent,
  verifiedProdigalHealerCostFrameForEvent,
  verifiedStauchnessCostFrameForEvent,
} from "../app/presentation/proofs/hero-skill-proofs.ts";

const owner = { id: "hua", name: "Hua Tuo", hero: "hua-tuo" };

function stauchnessFixture() {
  const activationOwner = { id: "xiahou", name: "Xiahou Dun", hero: "xiahou-dun" };
  const materialOwner = { id: "source", name: "Source", hero: "guan-yu" };
  const cards = [
    { id: "cost-a", kind: "Attack", suit: "♠", rank: "8" },
    { id: "cost-b", kind: "Peach", suit: "♥", rank: "Q" },
  ];
  const effect = {
    semantics: "PROVEN", eventId: "stauchness-cost", effectId: "xiahou_dun_ganglie", effectClass: "COST",
    activationOwnerId: activationOwner.id, targetId: materialOwner.id, outcome: "SOURCE_DISCARDED_TWO",
    rootEventId: "damage-root", rootResolutionId: "damage-resolution", cards,
    materials: cards.map((card) => ({ cardId: card.id, ownerId: materialOwner.id, fromZone: "HAND", toZone: "DISCARD" })),
  };
  const rawEffect = structuredClone(effect);
  const costEvent = {
    id: effect.eventId, type: "cards", action: "discard", resolutionId: "cost-resolution",
    cards, player: materialOwner.name, target: materialOwner.name, publicCardEffects: [rawEffect],
  };
  const rootEvent = {
    id: "damage-root", type: "card", action: "play", resolutionId: "damage-resolution",
    card: { id: "attack-root-card", kind: "Attack", suit: "♦", rank: "4" },
    player: materialOwner.name, target: activationOwner.name,
  };
  return { activationOwner, materialOwner, cards, effect, rawEffect, costEvent, rootEvent,
    timeline: [rootEvent, costEvent], effects: [effect], players: [activationOwner, materialOwner], eventId: costEvent.id };
}

function attackConversionFixture() {
  const guanYu = { id: "guan", name: "Guan Yu", hero: "guan-yu" };
  const victim = { id: "victim", name: "Victim", hero: "sun-quan" };
  const physicalCard = { id: "physical-red-peach", kind: "Peach", suit: "♥", rank: "7" };
  const effect = {
    semantics: "PROVEN", eventId: "converted-attack", effectId: "guan_yu_red_card_attack", effectClass: "CONVERSION",
    activationOwnerId: guanYu.id, targetId: victim.id, resultingCardKind: "Attack", outcome: "AS_ATTACK",
    cards: [physicalCard], materials: [{ cardId: physicalCard.id, ownerId: guanYu.id, fromZone: "HAND", toZone: "DISCARD" }],
  };
  const rawEffect = structuredClone(effect);
  const event = {
    id: effect.eventId, type: "card", action: "play", playedAs: "attack", presentation: true,
    player: guanYu.name, target: victim.name, card: physicalCard, publicCardEffects: [rawEffect],
  };
  const spec = {
    effectId: "guan_yu_red_card_attack", hero: "guan-yu", skillName: "God of War",
    title: "GOD OF WAR · AS ATTACK",
    titleParts: { skillName: "GOD OF WAR", effectLabel: "AS ATTACK" }, sourceKind: "RED_NON_ATTACK",
  };
  return { guanYu, victim, physicalCard, effect, rawEffect, event, spec,
    timeline: [event], effects: [effect], players: [guanYu, victim], eventId: event.id };
}

function prodigalFixture() {
  const healer = { ...owner };
  const patient = { id: "patient", name: "Patient", hero: "sun-quan" };
  const card = { id: "prodigal-card", kind: "Dodge", suit: "♣", rank: "3" };
  const effect = {
    semantics: "PROVEN", eventId: "prodigal-cost", effectId: "hua_tuo_prodigal_healer", effectClass: "COST",
    activationOwnerId: healer.id, targetId: patient.id, outcome: "RECOVERY_APPLIED", cards: [card],
    materials: [{ cardId: card.id, ownerId: healer.id, fromZone: "HAND", toZone: "DISCARD" }],
  };
  const rawEffect = structuredClone(effect);
  const event = {
    id: effect.eventId, type: "card", action: "discard", resolutionId: "prodigal-resolution",
    card, player: healer.name, target: patient.name, publicCardEffects: [rawEffect],
  };
  return { healer, patient, card, effect, event, timeline: [event], effects: [effect], players: [healer, patient], eventId: event.id };
}

test("Stauchness keeps exact ordered public materials and rejects mismatched proof links", () => {
  const fixture = stauchnessFixture();
  const proof = verifiedStauchnessCostFrameForEvent(fixture.timeline, fixture.effects, fixture.players, fixture.eventId);
  assert.ok(proof);
  assert.deepEqual(proof, {
    costEvent: fixture.costEvent,
    effect: fixture.effect,
    rootEvent: fixture.rootEvent,
    costCards: fixture.cards,
    activationOwner: fixture.activationOwner,
    materialOwner: fixture.materialOwner,
  });

  const withFixture = (edit) => {
    const next = stauchnessFixture();
    edit(next);
    return verifiedStauchnessCostFrameForEvent(next.timeline, next.effects, next.players, next.eventId);
  };
  assert.equal(withFixture((next) => { next.eventId = "other-event"; }), null, "event identity mismatch fails closed");
  assert.equal(withFixture((next) => { next.players[0] = { ...next.activationOwner, hero: "guan-yu" }; }), null,
    "activation actor must resolve to the proved hero");
  assert.equal(withFixture((next) => { next.costEvent.target = "Other Target"; }), null,
    "public target copy must agree with the proof target");
  assert.equal(withFixture((next) => { next.timeline = [next.costEvent]; }), null, "missing root event fails closed");
  assert.equal(withFixture((next) => { next.rootEvent.resolutionId = "other-resolution"; }), null,
    "root resolution mismatch fails closed");
  assert.equal(withFixture((next) => { next.effect.cards[0] = { ...next.cards[0], id: "other-card" }; }), null,
    "physical card identity mismatch fails closed");
  assert.equal(withFixture((next) => { next.effect.materials.reverse(); }), null,
    "ordered material sequence cannot be rearranged");
  assert.equal(withFixture((next) => { next.effects.push(next.effect); }), null,
    "ambiguous projected proofs fail closed");
  assert.equal(withFixture((next) => { next.costEvent.privateToPlayerId = "viewer"; }), null,
    "private evidence cannot prove a public frame");
});

test("Prodigal Healer returns the same physical public card and rejects wrong card material", () => {
  const fixture = prodigalFixture();
  const proof = verifiedProdigalHealerCostFrameForEvent(fixture.timeline, fixture.effects, fixture.players, fixture.eventId);
  assert.deepEqual(proof, {
    costEvent: fixture.event, effect: fixture.effect, costCard: fixture.card,
    owner: fixture.healer, target: fixture.patient,
  });
  const mismatched = prodigalFixture();
  mismatched.effect.materials[0].cardId = "different-physical-card";
  assert.equal(verifiedProdigalHealerCostFrameForEvent(
    mismatched.timeline, mismatched.effects, mismatched.players, mismatched.eventId,
  ), null);
});

test("Attack conversion keeps the physical face distinct from the effective Attack", () => {
  const fixture = attackConversionFixture();
  const proof = verifiedAttackConversionFrameForEvent(
    fixture.timeline, fixture.effects, fixture.players, fixture.eventId, fixture.spec,
  );
  assert.ok(proof);
  assert.equal(proof.sourceCard, fixture.physicalCard);
  assert.equal(proof.sourceCard.kind, "Peach");
  assert.equal(proof.effect.resultingCardKind, "Attack");
  assert.equal(proof.owner, fixture.guanYu);
  assert.equal(proof.target, fixture.victim);

  const withFixture = (edit) => {
    const next = attackConversionFixture();
    edit(next);
    return verifiedAttackConversionFrameForEvent(next.timeline, next.effects, next.players, next.eventId, next.spec);
  };
  assert.equal(withFixture((next) => { next.event.card = { ...next.physicalCard, kind: "Attack" }; }), null,
    "a natural Attack cannot stand in for the required red non-Attack physical card");
  assert.equal(withFixture((next) => { next.effect.cards[0] = { ...next.physicalCard, kind: "Attack" }; }), null,
    "the effect cannot replace the physical face with its effective Attack face");
  assert.equal(withFixture((next) => { next.effect.materials[0].cardId = "another-card"; }), null,
    "the conversion material must identify the committed physical card");
  assert.equal(withFixture((next) => { next.event.target = "Other Target"; }), null,
    "the event target must match the verified target");
  assert.equal(withFixture((next) => { next.effects.push(next.effect); }), null,
    "multiple conversion candidates fail closed");
  assert.equal(withFixture((next) => { next.event.privateToPlayerId = "viewer"; }), null,
    "private timeline records cannot prove a public conversion");
});

test("Lust cost is proven only by one matching public activation and ordered participant facts", () => {
  const lustOwner = { id: "diao", name: "Diao Chan", hero: "diao-chan" };
  const first = { id: "first", name: "First", hero: "sun-quan" };
  const second = { id: "second", name: "Second", hero: "guan-yu" };
  const physicalCard = { id: "lust-cost", kind: "Dodge", suit: "♣", rank: "9" };
  const activation = {
    semantics: "PROVEN", effectId: "diao_chan_lust", notice: "ACTIVATION", eventId: "lust-activation",
    rootEventId: "lust-activation", sourceId: lustOwner.id, firstParticipantId: first.id,
    secondParticipantId: second.id, firstActorId: first.id, costEventId: "lust-cost-event",
  };
  const publicActivation = {
    semantics: activation.semantics, effectId: activation.effectId, notice: activation.notice,
    sourceId: activation.sourceId, firstParticipantId: activation.firstParticipantId,
    secondParticipantId: activation.secondParticipantId, firstActorId: activation.firstActorId,
    costEventId: activation.costEventId,
  };
  const effect = {
    semantics: "PROVEN", eventId: "lust-cost-event", effectId: "diao_chan_lust", effectClass: "COST",
    activationEventId: activation.eventId, activationOwnerId: lustOwner.id, targetIds: [first.id, second.id],
    outcome: "DUEL_DECLARED", cards: [physicalCard],
    materials: [{ cardId: physicalCard.id, ownerId: lustOwner.id, fromZone: "HAND", toZone: "DISCARD" }],
  };
  const rawEffect = structuredClone(effect);
  const activationEvent = {
    id: activation.eventId, type: "message", importance: "essential", publicDiaoChanNotice: publicActivation,
  };
  const costEvent = {
    id: activation.costEventId, type: "card", action: "discard", resolutionId: "lust-cost-resolution",
    card: physicalCard, player: lustOwner.name, target: first.name, publicCardEffects: [rawEffect],
  };
  const notices = [activation];
  const effects = [effect];
  const timeline = [activationEvent, costEvent];
  const players = [lustOwner, first, second];
  const proof = verifiedLustCostFrameForEvent(timeline, notices, effects, players, activation.eventId);
  assert.ok(proof);
  assert.deepEqual(proof, {
    activation, activationEvent, costEvent, effect, costCard: physicalCard, owner: lustOwner,
    firstParticipant: first, secondParticipant: second, firstActor: first,
  });
  assert.equal(diaoChanNoticeMatchesEvent(activationEvent.publicDiaoChanNotice, activation), true);
  assert.equal(verifiedLustCostFrameForEvent(timeline, [...notices, activation], effects, players, activation.eventId), null,
    "ambiguous activation notices cannot claim one cost");
  assert.equal(verifiedLustCostFrameForEvent(
    timeline, notices, effects, players, "wrong-activation-event",
  ), null, "a mismatched event selector cannot claim the cost");
  assert.equal(verifiedLustCostFrameForEvent(
    [{ ...activationEvent, privateToPlayerId: lustOwner.id }, costEvent], notices, effects, players, activation.eventId,
  ), null, "private activation evidence cannot prove a public frame");
  assert.equal(diaoChanNoticeMatchesEvent({ ...publicActivation, firstActorId: "other" }, activation), false,
    "mismatched actor evidence is rejected");
});

test("Necromancy replacement requires the exact public original root and physical replacement", () => {
  const simaYi = { id: "sima", name: "Sima Yi", hero: "simayi" };
  const judged = { id: "judged", name: "Judged", hero: "sun-quan" };
  const replacementCard = { id: "replacement", kind: "Peach", suit: "♥", rank: "2" };
  const effect = {
    semantics: "PROVEN", eventId: "replacement-event", effectId: "sima_yi_guicai", effectClass: "JUDGEMENT",
    activationOwnerId: simaYi.id, targetId: judged.id, outcome: "REPLACED_JUDGEMENT",
    rootEventId: "original-event", rootResolutionId: "judgement-resolution", cards: [replacementCard],
    materials: [{ cardId: replacementCard.id, ownerId: simaYi.id, fromZone: "HAND", toZone: "JUDGEMENT" }],
  };
  const rawEffect = structuredClone(effect);
  const originalEvent = {
    id: "original-event", type: "card", action: "reveal", judgement: true, resolutionId: "judgement-resolution",
    card: { id: "original", kind: "Dodge", suit: "♠", rank: "A" }, player: judged.name, target: judged.name,
  };
  const replacementEvent = {
    id: effect.eventId, type: "card", action: "reveal", judgement: true, resolutionId: "judgement-resolution",
    card: replacementCard, player: simaYi.name, target: judged.name, publicCardEffects: [rawEffect],
  };
  const timeline = [originalEvent, replacementEvent];
  const effects = [effect];
  const players = [simaYi, judged];
  const proof = verifiedNecromancyJudgementFrameForEvent(timeline, effects, players, replacementEvent.id);
  assert.ok(proof);
  assert.deepEqual(proof, {
    replacementEvent, originalEvent, effect, replacementCard, owner: simaYi, target: judged,
  });
  assert.equal(verifiedNecromancyJudgementFrameForEvent(
    [replacementEvent, { ...originalEvent, resolutionId: "other-resolution" }], effects, players, replacementEvent.id,
  ), null, "a mismatched root resolution fails closed");
  assert.equal(verifiedNecromancyJudgementFrameForEvent(
    [originalEvent, { ...replacementEvent, privateToPlayerId: simaYi.id }], effects, players, replacementEvent.id,
  ), null, "private replacement evidence cannot prove public judgement output");
});

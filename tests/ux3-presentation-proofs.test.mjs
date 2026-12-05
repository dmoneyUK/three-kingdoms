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
import {
  publicSerpentSpearAttackFrame,
  verifiedFrostSwordEffectFrameForEvent,
  verifiedGreenDragonBladeEffectFrameForEvent,
  verifiedKirinBowEffectFrameForEvent,
  verifiedRockCleavingAxeCostFrameForEvent,
  verifiedSerpentSpearAttackFrameForEvent,
  verifiedYinYangSwordsEffectFrameForEvent,
} from "../app/presentation/proofs/equipment-proofs.ts";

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

function attackRoot(owner, target, id = "attack-root") {
  return {
    id, type: "card", action: "play", resolutionId: `${id}-resolution`,
    card: { id: `${id}-card`, kind: "Attack", suit: "♠", rank: "7" },
    player: owner.name, target: target.name,
  };
}

function withPublicEffect(event, effect) {
  return { ...event, publicCardEffects: [structuredClone(effect)] };
}

function equipmentProofFixture(
  effectId, effectClass, outcome, materials, cards, eventType = "cards",
  owner = { id: "equip-owner", name: "Equipment Owner", hero: "guan-yu" },
  target = { id: "equip-target", name: "Equipment Target", hero: "sun-quan" },
) {
  const root = attackRoot(owner, target, `${effectId}-root`);
  const eventId = `${effectId}-event`;
  const effect = {
    semantics: "PROVEN", eventId, effectId, effectClass, activationOwnerId: owner.id,
    targetId: target.id, outcome, rootEventId: root.id, rootResolutionId: root.resolutionId,
    cards, materials,
  };
  const event = {
    id: eventId, type: eventType, action: "discard", resolutionId: `${eventId}-resolution`,
    cards: eventType === "card" ? undefined : cards,
    card: eventType === "card" ? cards[0] : undefined,
    player: target.name, target: target.name,
  };
  return { owner, target, root, event: withPublicEffect(event, effect), effect, eventId };
}

function axeFixture() {
  const owner = { id: "axe-owner", name: "Axe Owner" };
  const target = { id: "axe-target", name: "Axe Target" };
  const cards = [
    { id: "axe-hand", kind: "Peach", suit: "♥", rank: "A" },
    { id: "axe-dodge", kind: "Dodge", suit: "♣", rank: "2" },
  ];
  const root = attackRoot(owner, target, "axe-attack");
  const eventId = "axe-cost";
  const effect = {
    semantics: "PROVEN", eventId, effectId: "rock_cleaving_axe_attack_dodged", effectClass: "COST",
    activationOwnerId: owner.id, targetId: target.id, outcome: "FORCED_HIT",
    rootEventId: root.id, rootResolutionId: root.resolutionId, cards,
    materials: cards.map((card) => ({ cardId: card.id, ownerId: owner.id, fromZone: "HAND", toZone: "DISCARD" })),
  };
  const event = withPublicEffect({
    id: eventId, type: "cards", action: "play", resolutionId: "axe-cost-resolution", cards,
    player: owner.name, target: target.name,
  }, effect);
  return { owner, target, cards, root, event, effect, eventId };
}

test("FE18B2 Axe proof keeps physical cost faces and rejects event, owner, and duplicate mismatches", () => {
  const fixture = axeFixture();
  const proof = verifiedRockCleavingAxeCostFrameForEvent(
    [fixture.root, fixture.event], [fixture.effect], [fixture.owner, fixture.target], fixture.eventId,
  );
  assert.ok(proof);
  assert.deepEqual(proof.costCards.map(({ id, kind }) => [id, kind]), [
    ["axe-hand", "Peach"], ["axe-dodge", "Dodge"],
  ], "both ordered costs retain their committed physical card identities");

  const wrongEvent = axeFixture();
  assert.equal(verifiedRockCleavingAxeCostFrameForEvent(
    [wrongEvent.root, wrongEvent.event], [wrongEvent.effect], [wrongEvent.owner, wrongEvent.target], "another-event",
  ), null, "the selected event must identify the unique cost record");
  const wrongOwner = axeFixture();
  wrongOwner.effect.materials[0].ownerId = wrongOwner.target.id;
  wrongOwner.event.publicCardEffects[0].materials[0].ownerId = wrongOwner.target.id;
  assert.equal(verifiedRockCleavingAxeCostFrameForEvent(
    [wrongOwner.root, wrongOwner.event], [wrongOwner.effect], [wrongOwner.owner, wrongOwner.target], wrongOwner.eventId,
  ), null, "cost materials must remain owned by the proved Axe activation actor");
  const duplicate = axeFixture();
  assert.equal(verifiedRockCleavingAxeCostFrameForEvent(
    [duplicate.root, duplicate.event], [duplicate.effect, duplicate.effect], [duplicate.owner, duplicate.target], duplicate.eventId,
  ), null, "multiple projected proof candidates fail closed");
});

test("FE18B2 Kirin Bow requires an exact horse slot, target, and physical mounted card", () => {
  const make = () => {
    const owner = { id: "kirin-owner", name: "Kirin Owner" };
    const target = { id: "kirin-target", name: "Kirin Target" };
    const mount = { id: "real-red-hare", kind: "RedHare", suit: "♦", rank: "5" };
    const root = attackRoot(owner, target, "kirin-attack");
    const eventId = "kirin-effect";
    const effect = {
      semantics: "PROVEN", eventId, effectId: "kirin_bow_damage_about_to_apply", effectClass: "EFFECT",
      activationOwnerId: owner.id, targetId: target.id, outcome: "MOUNT_DISCARDED_DAMAGE_CONTINUES",
      rootEventId: root.id, rootResolutionId: root.resolutionId, cards: [mount],
      materials: [{ cardId: mount.id, ownerId: target.id, fromZone: "EQUIPMENT", toZone: "DISCARD" }],
    };
    const event = withPublicEffect({
      id: eventId, type: "cards", action: "discard", resolutionId: "kirin-effect-resolution", cards: [mount],
      player: target.name, target: target.name,
    }, effect);
    return { owner, target, mount, root, event, effect, eventId };
  };

  const fixture = make();
  const proof = verifiedKirinBowEffectFrameForEvent(
    [fixture.root, fixture.event], [fixture.effect], [fixture.owner, fixture.target], fixture.eventId,
  );
  assert.ok(proof);
  assert.equal(proof.mount.id, "real-red-hare");
  assert.equal(proof.mount.kind, "RedHare");

  const wrongSlot = make();
  const nonHorse = { ...wrongSlot.mount, kind: "Attack" };
  wrongSlot.event.cards = [nonHorse];
  wrongSlot.event.publicCardEffects[0].cards = [nonHorse];
  wrongSlot.effect.cards = [nonHorse];
  wrongSlot.effect.materials[0].cardId = nonHorse.id;
  wrongSlot.event.publicCardEffects[0].materials[0].cardId = nonHorse.id;
  assert.equal(verifiedKirinBowEffectFrameForEvent(
    [wrongSlot.root, wrongSlot.event], [wrongSlot.effect], [wrongSlot.owner, wrongSlot.target], wrongSlot.eventId,
  ), null, "a non-equipment card cannot satisfy Kirin Bow's horse-slot claim");
  const wrongPhysical = make();
  wrongPhysical.effect.cards[0] = { ...wrongPhysical.mount, id: "other-mount" };
  assert.equal(verifiedKirinBowEffectFrameForEvent(
    [wrongPhysical.root, wrongPhysical.event], [wrongPhysical.effect], [wrongPhysical.owner, wrongPhysical.target], wrongPhysical.eventId,
  ), null, "the effect cannot substitute a different physical equipment face");
  const wrongTarget = make();
  wrongTarget.effect.targetId = "other-target";
  wrongTarget.event.publicCardEffects[0].targetId = "other-target";
  assert.equal(verifiedKirinBowEffectFrameForEvent(
    [wrongTarget.root, wrongTarget.event], [wrongTarget.effect], [wrongTarget.owner, wrongTarget.target], wrongTarget.eventId,
  ), null, "the material owner and Attack target must be the exact proved target");
  assert.equal(verifiedKirinBowEffectFrameForEvent(
    [fixture.root, fixture.event], [fixture.effect, fixture.effect], [fixture.owner, fixture.target], fixture.eventId,
  ), null, "ambiguous Kirin Bow effect candidates fail closed");
});

test("FE18B2 Frost Sword, Yin-Yang Swords, and Green Dragon Blade retain their real event materials", () => {
  const actor = { id: "blade-owner", name: "Blade Owner" };
  const target = { id: "blade-target", name: "Blade Target" };
  const root = attackRoot(actor, target, "blade-root");

  const frostCards = [
    { id: "frost-hand", kind: "Attack", suit: "♠", rank: "8" },
    { id: "frost-equipment", kind: "Peach", suit: "♥", rank: "Q" },
  ];
  const frostMaterials = frostCards.map((card, index) => ({
    cardId: card.id, ownerId: target.id, fromZone: index === 0 ? "HAND" : "EQUIPMENT", toZone: "DISCARD",
  }));
  const frost = equipmentProofFixture(
    "frost_sword_damage_about_to_apply", "EFFECT", "DAMAGE_PREVENTED", frostMaterials, frostCards,
    "cards", actor, target,
  );
  const frostProof = verifiedFrostSwordEffectFrameForEvent(
    [frost.root, frost.event], [frost.effect], [actor, target], frost.eventId,
  );
  assert.deepEqual(frostProof?.discardedCards.map(({ id }) => id), ["frost-hand", "frost-equipment"]);
  const badFrost = equipmentProofFixture("frost_sword_damage_about_to_apply", "EFFECT", "DAMAGE_PREVENTED",
    frostMaterials.map((material) => ({ ...material })), frostCards, "cards", actor, target);
  badFrost.effect.materials[0].fromZone = "JUDGEMENT";
  badFrost.event.publicCardEffects[0].materials[0].fromZone = "JUDGEMENT";
  assert.equal(verifiedFrostSwordEffectFrameForEvent(
    [badFrost.root, badFrost.event], [badFrost.effect], [actor, target], badFrost.eventId,
  ), null, "Frost rejects a non-Hand/non-Equipment source claim");
  assert.equal(verifiedFrostSwordEffectFrameForEvent(
    [frost.root, frost.event], [frost.effect, frost.effect], [actor, target], frost.eventId,
  ), null, "ambiguous Frost Sword effect candidates fail closed");

  const yinyangCard = { id: "target-hand-card", kind: "Peach", suit: "♦", rank: "6" };
  const yinyang = equipmentProofFixture("yin_yang_swords_attack_targeted", "EFFECT", "TARGET_DISCARDED",
    [{ cardId: yinyangCard.id, ownerId: target.id, fromZone: "HAND", toZone: "DISCARD" }], [yinyangCard], "card", actor, target);
  const yinyangProof = verifiedYinYangSwordsEffectFrameForEvent(
    [yinyang.root, yinyang.event], [yinyang.effect], [actor, target], yinyang.eventId,
  );
  assert.equal(yinyangProof?.discardedCard.id, yinyangCard.id);
  const badYinyang = structuredClone(yinyang);
  badYinyang.effect.materials[0].cardId = "another-card";
  assert.equal(verifiedYinYangSwordsEffectFrameForEvent(
    [badYinyang.root, badYinyang.event], [badYinyang.effect], [actor, target], badYinyang.eventId,
  ), null, "Yin-Yang Swords rejects a substituted physical card");
  assert.equal(verifiedYinYangSwordsEffectFrameForEvent(
    [yinyang.root, yinyang.event], [yinyang.effect, yinyang.effect], [actor, target], yinyang.eventId,
  ), null, "ambiguous Yin-Yang Swords effect candidates fail closed");

  const followUp = { id: "green-dragon-follow-up", kind: "Attack", suit: "♣", rank: "J" };
  const followUpId = "green-dragon-follow-up-event";
  const greenEffect = {
    semantics: "PROVEN", eventId: followUpId, effectId: "green_dragon_blade_attack_dodged", effectClass: "EFFECT",
    activationOwnerId: actor.id, targetId: target.id, outcome: "FOLLOW_UP_ATTACK_PLAYED",
    rootEventId: root.id, rootResolutionId: root.resolutionId, cards: [followUp],
    materials: [{ cardId: followUp.id, ownerId: actor.id, fromZone: "HAND", toZone: "DISCARD" }],
  };
  const greenEvent = withPublicEffect({
    id: followUpId, type: "card", action: "play", playedAs: "attack", resolutionId: "follow-up-resolution",
    card: followUp, player: actor.name, target: target.name,
  }, greenEffect);
  const greenProof = verifiedGreenDragonBladeEffectFrameForEvent(
    [root, greenEvent], [greenEffect], [actor, target], followUpId,
  );
  assert.equal(greenProof?.followUpAttack.id, followUp.id);
  const wrongOrder = verifiedGreenDragonBladeEffectFrameForEvent(
    [greenEvent, root], [greenEffect], [actor, target], followUpId,
  );
  assert.equal(wrongOrder, null, "a later root record cannot prove an earlier follow-up Attack");
  assert.equal(verifiedGreenDragonBladeEffectFrameForEvent(
    [root, greenEvent], [greenEffect, greenEffect], [actor, target], followUpId,
  ), null, "ambiguous Green Dragon Blade effect candidates fail closed");
});

test("FE18B2 Serpent Spear conversion keeps both physical cards distinct from effective Attack", () => {
  const owner = { id: "spear-owner", name: "Spear Owner", hero: "zhao-yun" };
  const target = { id: "spear-target", name: "Spear Target", hero: "sun-quan" };
  const sourceCards = [
    { id: "spear-peach", kind: "Peach", suit: "♥", rank: "7" },
    { id: "spear-dodge", kind: "Dodge", suit: "♣", rank: "9" },
  ];
  const eventId = "spear-attack";
  const effect = {
    semantics: "PROVEN", eventId, effectId: "serpent_spear_attack", effectClass: "CONVERSION",
    activationOwnerId: owner.id, targetId: target.id, resultingCardKind: "Attack", outcome: "AS_ATTACK",
    attackContext: { kind: "DIRECT_ATTACK", providerId: owner.id, semanticActorId: owner.id, targetId: target.id },
    cards: sourceCards,
    materials: sourceCards.map((card) => ({ cardId: card.id, ownerId: owner.id, fromZone: "HAND", toZone: "DISCARD" })),
  };
  const event = withPublicEffect({
    id: eventId, type: "cards", action: "play", playedAs: "attack", resolutionId: "spear-resolution",
    actorId: owner.id, cards: sourceCards, player: owner.name, target: target.name,
  }, effect);
  const proof = verifiedSerpentSpearAttackFrameForEvent([event], [effect], [owner, target], eventId);
  assert.ok(proof);
  assert.deepEqual(proof.sourceCards.map(({ id, kind }) => [id, kind]), [
    ["spear-peach", "Peach"], ["spear-dodge", "Dodge"],
  ]);
  assert.equal(proof.effect.resultingCardKind, "Attack");
  const frame = publicSerpentSpearAttackFrame(proof, [owner, target]);
  assert.ok(frame);
  assert.equal(frame.frame.materials.map(({ card }) => card.kind).join(","), "Peach,Dodge");
  assert.equal(frame.accessibleLabel,
    "Spear Owner used [Serpent Spear] to play [Attack] against Spear Target with [7♥ Peach] and [9♣ Dodge].",
    "the proof frame retains the existing accessible copy and both real physical faces");

  const invalidMaterials = structuredClone(effect);
  invalidMaterials.materials[1].cardId = "not-the-physical-dodge";
  const invalidEvent = withPublicEffect(event, effect);
  assert.equal(verifiedSerpentSpearAttackFrameForEvent(
    [invalidEvent], [invalidMaterials], [owner, target], eventId,
  ), null, "conversion material IDs must match both committed physical faces");
  assert.equal(verifiedSerpentSpearAttackFrameForEvent([event], [effect, effect], [owner, target], eventId), null,
    "ambiguous conversion proof candidates fail closed");
  assert.equal(verifiedSerpentSpearAttackFrameForEvent([event], [effect], [owner, target], "other-event"), null,
    "a proof cannot be selected under a different committed event ID");
});

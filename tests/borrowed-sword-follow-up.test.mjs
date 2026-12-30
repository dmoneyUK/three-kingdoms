import test from "node:test";
import assert from "node:assert/strict";
import { isProvenBorrowedSwordAttackFollowUp } from "../app/room-session/borrowed-sword-follow-up.ts";

test("Borrowed Sword accepts only the submitted, publicly linked Attack and physical payment", () => {
  const sword = { id: "sword", kind: "BorrowedSword", suit: "♠", rank: "K" };
  const cards = [{ id: "one", kind: "Dodge", suit: "♥", rank: "3" },
    { id: "two", kind: "Peach", suit: "♣", rank: "4" }];
  const root = { type: "card", id: "sword-event", action: "play", resolutionId: "sword-resolution", card: sword };
  const identity = { interactionId: "sword-interaction", checkpointId: "choice-checkpoint", presentationRevision: 3 };
  const scene = { semantics: "PROVEN", interactionId: identity.interactionId, checkpointId: identity.checkpointId,
    presentationRevision: 3, rootFrameId: "sword-frame", activeFrameId: "force-frame", parentFrameId: "sword-frame",
    stage: "FORCED_ACTION", effect: "borrowed_sword_attack", continuity: { relation: "CHILD_FRAME" },
    rootOrigin: { frameId: "sword-frame", sourceId: "borrower", effect: "Borrowed Sword", targetIds: ["holder"] },
    activeSourceId: "holder", activeTargetIds: ["target"], decisionActorId: "holder", activeResolverId: "holder" };
  const chain = { semantics: "PROVEN", interactionId: identity.interactionId, frameId: "sword-frame", rootEffectState: "ACTIVE",
    rootCard: { interactionId: identity.interactionId, frameId: "sword-frame", sourceId: "borrower", targetId: "holder", cardKind: "BorrowedSword" },
    publicEventLinks: { root: { eventId: root.id, resolutionId: root.resolutionId } } };

  for (const providerId of ["card", "guan_yu_red_card_attack", "zhao_yun_dodge_as_attack", "serpent_spear_attack"]) {
    const physical = providerId === "card" ? [{ ...cards[0], kind: "Attack" }]
      : providerId === "serpent_spear_attack" ? cards : [cards[0]];
    const cardIds = physical.map((card) => card.id);
    const submission = { providerId, cardIds };
    const current = { code: "ROOM1", status: "playing", phase: "response", meId: "holder", isMyAction: true, myHand: physical,
      players: ["borrower", "holder", "target"].map((id) => ({ id, alive: true })), timeline: [root],
      pendingBorrowedSword: { stage: "force_attack", sourceId: "borrower", holderId: "holder", actorId: "holder", targetId: "target", weaponId: "weapon" },
      currentAction: { version: 3, kind: "response", actorId: "holder", requirement: "attack", legalActions: ["respond", "decline_response"],
        options: [{ providerId, satisfies: "attack", selection: { type: "cards", min: cardIds.length, max: cardIds.length, eligibleCardIds: cardIds } }] },
      presentationSnapshot: { identity, interaction: scene, reactionChain: chain } };
    const proof = { semantics: "PROVEN", visibility: "PUBLIC", borrowedSwordEventId: root.id, borrowedSwordResolutionId: root.resolutionId,
      borrowedSwordCardId: sword.id, attackEventId: "attack-event", attackResolutionId: "attack-resolution", borrowerId: "borrower",
      holderId: "holder", forcedTargetId: "target", providerId, effectiveKind: "Attack",
      materials: cardIds.map((cardId) => ({ cardId, ownerId: "holder", fromZone: "HAND", toZone: "DISCARD" })) };
    const effect = { semantics: "PROVEN", effectClass: "CONVERSION", effectId: providerId, eventId: proof.attackEventId,
      activationOwnerId: "holder", targetId: "target", resultingCardKind: "Attack", outcome: "AS_ATTACK", materials: proof.materials,
      ...(providerId === "serpent_spear_attack" ? { rootEventId: root.id, rootResolutionId: root.resolutionId,
        attackContext: { kind: "BORROWED_SWORD", providerId: "holder", semanticActorId: "holder", borrowerId: "borrower", holderId: "holder",
          targetId: "target", borrowedSwordEventId: root.id, borrowedSwordResolutionId: root.resolutionId, borrowedSwordCardId: sword.id } } : {}) };
    const attack = { type: physical.length === 1 ? "card" : "cards", id: proof.attackEventId, resolutionId: proof.attackResolutionId,
      actorId: "holder", publicSequence: 8, action: "play", ...(physical.length === 1 ? { card: physical[0] } : { cards: physical }),
      ...(providerId === "card" ? {} : { playedAs: "attack", publicCardEffects: [effect] }), borrowedSwordFollowUp: proof };
    const fact = { semantics: "PROVEN", visibility: "PUBLIC", category: "CARD_PLAYED", eventId: attack.id,
      resolutionId: attack.resolutionId, rootEventId: attack.id, frameId: "attack-frame", order: 8, actorId: "holder",
      affectedPlayerIds: ["target"], identity: { interactionId: "attack-interaction", rootFrameId: "attack-frame", checkpointId: "attack-checkpoint", presentationRevision: 0 },
      borrowedSwordFollowUp: proof };
    const candidate = { ...current, isMyAction: false, myHand: [], timeline: [root, attack],
      presentationSnapshot: { publicEventFacts: [fact], retainedPublicEventFacts: [] } };
    const accepts = (next, intent = submission, before = current) => isProvenBorrowedSwordAttackFollowUp(before, next, intent);
    assert.equal(accepts(candidate), true, providerId);
    assert.equal(accepts({ ...candidate, presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [fact] } }), true, "retained proof");
    assert.equal(accepts({ ...candidate, meId: "borrower" }), false, "viewer");
    assert.equal(accepts({ ...candidate, timeline: [root, attack, attack] }), false, "duplicate timeline event");
    assert.equal(accepts({ ...candidate, presentationSnapshot: { publicEventFacts: [fact], retainedPublicEventFacts: [fact] } }), false, "duplicate fact");
    assert.equal(accepts({ ...candidate, presentationSnapshot: { publicEventFacts: [fact, null] } }), false, "malformed fact");
    assert.equal(accepts({ ...candidate, presentationSnapshot: { publicEventFacts: [{ ...fact, borrowedSwordFollowUp: undefined }] } }), false, "missing proof");
    for (const change of [{ borrowedSwordEventId: "other" }, { borrowedSwordResolutionId: "other" }, { borrowedSwordCardId: "other" },
      { borrowerId: "other" }, { holderId: "other" }, { forcedTargetId: "other" }, { providerId: "other" },
      { materials: proof.materials.map((m) => ({ ...m, fromZone: "EQUIPMENT" })) }]) {
      const badProof = { ...proof, ...change };
      assert.equal(accepts({ ...candidate, timeline: [root, { ...attack, borrowedSwordFollowUp: badProof }],
        presentationSnapshot: { publicEventFacts: [{ ...fact, borrowedSwordFollowUp: badProof }] } }), false, JSON.stringify(change));
    }
    assert.equal(accepts({ ...candidate, timeline: [root, { ...attack, privateToPlayerId: "holder" }] }), false, "private event");
    assert.equal(accepts({ ...candidate, myHand: physical }), false, "unpaid physical cards");
    assert.equal(accepts(candidate, { ...submission, cardIds: ["other"] }), false, "submitted cards");
    assert.equal(accepts(candidate, submission, { ...current, presentationSnapshot: { ...current.presentationSnapshot,
      interaction: { ...scene, parentFrameId: "other" } } }), false, "unrelated forced child");
    if (providerId !== "card") {
      assert.equal(accepts({ ...candidate, timeline: [root, { ...attack, publicCardEffects: [{ ...effect,
        materials: effect.materials.map((m) => ({ ...m, toZone: "PUBLIC_PLAY" })) }] }] }), false, "unpaid conversion");
    }
  }
});

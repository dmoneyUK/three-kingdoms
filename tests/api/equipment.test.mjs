/* eslint-disable @typescript-eslint/no-unused-vars */
import test from "node:test";
import { baseUrl } from "./harness.mjs";
import { derivePublicInteractionNarration } from "../../game/public-activity.ts";
import { latestSerpentSpearGroupResponseEventId } from "../../game/serpent-spear-group-response-routing.ts";
import { selectPublicH4AnnouncementOwner, uniquePublicH4Facts } from "../../app/public-presentation-routing.ts";
import { normalizePublicDiscardSettlements, publicDiscardSettlementCopyForFacts } from "../../app/public-discard-settlement.ts";
import { assertPublicOutcomeHasH4Owner } from "./public-outcome-h4-assertions.mjs";
import { canonicalIntentDigest, compileCanonicalPlan } from "../../app/api/rooms/canonical/registry.ts";
import { canonicalOperationStatements } from "../../app/api/rooms/canonical/sql.ts";
import {
  advanceNegationWindow, assert, card, createHumanGame, createHumanSetupGame, createTestGame, createTestLobby, discardIds, distributeLegacy, drainEmptyPrivateDecisions, markReady, normalizeRoomData, openBorrowedSwordScenario, openFankuiAttack, openGanglieAttack, openGanglieGroup, openGuoDamage, openHujiaScenario, passNegationWindows, prepareGuoJudgement, query, quote, request, requestForViewer, requestAndSettle, roomCardCount, setDeck, setEquipment, setHand, setJudgement, setTurn, sql, state, takeDamageIfPending, waitForState,
} from "./test-support.mjs";

test("Raining Arrows and Barbarian Invasion resume through Xiahou Dun Stauchness", { timeout: 30_000 }, async () => {
  for (const kind of ["RainingArrows", "BarbarianInvasion"]) {
    const declined = await openGanglieGroup({ kind, suffix: `ganglie-${kind.toLowerCase()}-decline`, judge: { ...card("Dodge", `ganglie-${kind.toLowerCase()}-decline-judge`), suit: "♥", rank: "2" } });
    const skipped = await requestAndSettle("decline_trigger", { code: declined.code, token: declined.targetMember.token });
    assert.equal(skipped.status, 200, JSON.stringify(skipped.data));
    assert.equal(skipped.data.room.currentAction.kind, "response");
    assert.equal(skipped.data.room.currentAction.actorId, declined.bob.id, "declining Stauchness resumes the next AOE target");
    const groupRoot = skipped.data.room.causalEnvelope;
    assert.ok(groupRoot, "the real Group root envelope remains public after the first participant");
    const groupPending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(declined.code)}`));
    assert.equal(groupPending.causal.interactionId, groupRoot.interactionId);
    assert.equal(groupPending.causal.frameId, groupRoot.activeFrameId);
    const groupViewer = (await state(declined.code, declined.members[1].token)).data;
    assert.equal(groupViewer.causalEnvelope.interactionId, groupRoot.interactionId);
    assert.equal(groupViewer.causalEnvelope.checkpoint.checkpointId, groupRoot.checkpoint.checkpointId);
    assert.equal(skipped.data.room.players.find((player) => player.id === declined.target.id).hp, 2);
    const bobAnswered = await requestAndSettle("respond", { code: declined.code, token: declined.bobMember.token, cardId: `${declined.required.toLowerCase()}-ganglie-${kind.toLowerCase()}-decline-bob` });
    const finished = await requestAndSettle("respond", { code: declined.code, token: declined.carolMember.token, cardId: `${declined.required.toLowerCase()}-ganglie-${kind.toLowerCase()}-decline-carol` });
    assert.equal(bobAnswered.status, 200); assert.equal(finished.status, 200, JSON.stringify(finished.data));
    assert.equal(finished.data.room.phase, "play");
    assert.equal(finished.data.room.causalEnvelope, null, "the settled Group root clears after the final participant");
    assert.equal(discardIds(declined.code).filter((id) => id === `${kind.toLowerCase()}-ganglie-${kind.toLowerCase()}-decline-source`).length, 1, "the held AOE card is discarded exactly once after completion");

    const accepted = await openGanglieGroup({ kind, suffix: `ganglie-${kind.toLowerCase()}-accept`, judge: { ...card("Dodge", `ganglie-${kind.toLowerCase()}-accept-judge`), suit: "♠", rank: "7" } });
    const judged = await requestAndSettle("trigger", { code: accepted.code, token: accepted.targetMember.token, providerId: "xiahou_dun_ganglie" });
    assert.equal(judged.status, 200, JSON.stringify(judged.data));
    assert.equal(judged.data.room.currentAction.kind, "trigger");
    assert.equal(judged.data.room.currentAction.triggerEvent, "damage_suffered");
    assert.equal(judged.data.room.currentAction.actorId, accepted.source.id, "the Stauchness consequence belongs to the damage source");
    const consequence = await requestAndSettle("trigger", { code: accepted.code, token: accepted.sourceMember.token, providerId: "xiahou_dun_ganglie", choice: "take_damage" });
    assert.equal(consequence.status, 200, JSON.stringify(consequence.data));
    assert.equal(consequence.data.room.currentAction.kind, "response");
    assert.equal(consequence.data.room.currentAction.actorId, accepted.bob.id, "resolving Stauchness resumes the next AOE target");
    assert.equal(consequence.data.room.players.find((player) => player.id === accepted.target.id).hp, 2);
    assert.equal(consequence.data.room.players.find((player) => player.id === accepted.source.id).hp, 3);
    await requestAndSettle("respond", { code: accepted.code, token: accepted.bobMember.token, cardId: `${accepted.required.toLowerCase()}-ganglie-${kind.toLowerCase()}-accept-bob` });
    const acceptedFinished = await requestAndSettle("respond", { code: accepted.code, token: accepted.carolMember.token, cardId: `${accepted.required.toLowerCase()}-ganglie-${kind.toLowerCase()}-accept-carol` });
    assert.equal(acceptedFinished.status, 200, JSON.stringify(acceptedFinished.data));
    assert.equal(acceptedFinished.data.room.phase, "play");
    assert.equal(discardIds(accepted.code).filter((id) => id === `${kind.toLowerCase()}-ganglie-${kind.toLowerCase()}-accept-source`).length, 1, "accepting Stauchness does not duplicate the held AOE discard");
  }
});

test("host test flow follows the Xiahou Dun Group trigger perspective", { timeout: 30_000 }, async () => {
  const quick = await createTestGame();
  const { token, room } = quick.data;
  const [source, first, second, xiahou] = room.players;
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(source.id)}`);
  sql(`UPDATE players SET hero=NULL WHERE id IN (${quote(first.id)},${quote(second.id)})`);
  sql(`UPDATE players SET hero='xiahou-dun' WHERE id=${quote(xiahou.id)}`);
  setHand(source.id, [card("RainingArrows", "quick-group-ganglie")], 4, 4);
  setHand(first.id, [], 3, 3); setHand(second.id, [], 3, 3); setHand(xiahou.id, [], 3, 3);
  setTurn(room.code, source.seat);
  const opened = await requestAndSettle("play_card", { code: room.code, token, cardId: "rainingarrows-quick-group-ganglie" });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  assert.equal(opened.data.room.currentAction.triggerEvent, "damage_suffered");
  assert.equal(opened.data.room.currentAction.actorId, xiahou.id);
  assert.equal(opened.data.room.meId, xiahou.id, "host test flow follows the Group trigger actor");
  assert.equal(opened.data.room.isMyAction, true);
  assert.deepEqual(opened.data.room.players.map((player) => player.handCards), [[], [], [], []]);
  const declined = await requestAndSettle("decline_trigger", { code: room.code, token });
  assert.equal(declined.status, 200, JSON.stringify(declined.data));
  assert.equal(declined.data.room.phase, "play");
  assert.equal(discardIds(room.code).filter((id) => id === "rainingarrows-quick-group-ganglie").length, 1);
});

test("host test flow gives every seat a private AOE Negation choice in one shared window", async () => {
  for (const [kind, required] of [["RainingArrows", "Dodge"], ["BarbarianInvasion", "Attack"]]) {
  const created = await createTestGame(); const { token, room } = created.data;
  const [me, ...targets] = room.players;
  setHand(me.id, [card(kind, "perspective"), card("Negation", "perspective-user")], 3, 3);
  for (const target of targets) setHand(target.id, [card("Negation", `perspective-${target.seat}`), card(required, `perspective-${target.seat}`)], 3, 3);
  setTurn(room.code, me.seat);
  const act = (action, extra = {}) => requestAndSettle(action, { code: room.code, token, ...extra });
  let result = await request("play_card", { code: room.code, token, cardId: `${kind.toLowerCase()}-perspective` }); assert.equal(result.status, 200, JSON.stringify(result.data));
  for (const target of targets) {
    const windowId = result.data.room.currentAction.negationWindowId;
    assert.ok(windowId);
    for (const [index, responder] of room.players.entries()) {
      const view = (await state(room.code, token, false, responder.id)).data;
      assert.equal(view.meId, responder.id); assert.equal(view.actionPlayerId, null);
      assert.equal(view.currentAction.negationWindowId, windowId);
      assert.equal(view.currentAction.actorId, responder.id);
      assert.ok(view.isMyAction); assert.ok(view.players.every((p) => p.handCards.length === 0));
      assert.deepEqual(view.myHand, JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(responder.id)}`)));
      assert.equal(view.myRole, view.players.find((p) => p.id === responder.id).role);
      result = await requestForViewer("decline_response", { code: room.code, token }, responder.id); assert.equal(result.status, 200);
      if (index < room.players.length - 1) {
        assert.equal(result.data.room.currentAction.negationWindowId, windowId, "the shared window stays open while a snapshot seat is silent");
      } else {
        const resumed = (await state(room.code, token, false, target.id)).data;
        assert.equal(resumed.pendingNegation, null, "the final explicit Pass closes the shared window immediately");
        assert.equal(resumed.currentAction.kind, "response");
        assert.equal(resumed.currentAction.actorId, target.id);
        assert.equal(resumed.currentAction.requirement, required.toLowerCase());
      }
    }
    result = await state(room.code, token, false, target.id);
    assert.equal(result.data.meId, target.id); assert.equal(result.data.pendingNegation, null);
    assert.equal(result.data.currentAction.requirement, required.toLowerCase());
    result = await requestForViewer("respond", { code: room.code, token, providerId: "card", cardId: `${required.toLowerCase()}-perspective-${target.seat}` }, target.id); assert.equal(result.status, 200);
    if (result.data.room.currentAction?.triggerEvent === "damage_suffered") {
      result = await act("decline_trigger"); assert.equal(result.status, 200, JSON.stringify(result.data));
    }
  }
  assert.equal(result.data.room.meId, me.id); assert.equal(result.data.room.phase, "play");
  assert.ok(result.data.room.players.every((p) => p.handCards.length === 0));
  setTurn(room.code, me.seat, "draw");
  const drawn = await act("draw");
  assert.ok(drawn.data.room.timeline.some((event) => event.drawPlayerId === me.id));
  assert.equal(drawn.data.drawnCards.length, 2);
  }
});

test("AOE counter rounds use fresh shared windows and resume the affected target", async () => {
  const created = await createTestGame(); const { token, room } = created.data;
  const [me, p1, p2, p3] = room.players;
  for (const p of room.players) setHand(p.id, [card("Negation", `self-${p.seat}`), card("Attack", `self-${p.seat}`)], 3, 3);
  setHand(me.id, [card("BarbarianInvasion", "self-root"), card("Negation", "self-0")], 3, 3);
  setHand(p1.id, [card("Negation", "self-1"), card("Attack", "self-1")], 3, 3);
  setHand(p2.id, [card("Negation", "self-again"), card("Attack", "self-2")], 3, 3);
  setTurn(room.code, me.seat);
  const opened = await request("play_card", { code: room.code, token, cardId: "barbarianinvasion-self-root" });
  assert.equal(opened.status, 200);
  const firstWindowId = opened.data.room.currentAction.negationWindowId;
  assert.ok(firstWindowId);
  assert.equal(opened.data.room.actionPlayerId, null);
  assert.equal(opened.data.room.currentAction.deadline - opened.data.room.responseCountdownVisibleAt, 8_000);
  assert.equal(opened.data.room.pendingNegation.effectTargetId, p1.id);

  for (const [player, action, cardId] of [
    [me, "decline_response", undefined],
    [p1, "respond", "negation-self-1"],
  ]) {
    const submitted = await requestForViewer(action, { code: room.code, token, ...(cardId ? { cardId } : {}), ...(action === "respond" ? { providerId: "negation_card" } : {}) }, player.id);
    assert.equal(submitted.status, 200, JSON.stringify(submitted.data));
  }
  await advanceNegationWindow(room.code, token, firstWindowId);
  let result = await state(room.code, token, false, me.id);
  assert.equal(result.data.pendingNegation.latestNegationPlayerId, p1.id);
  assert.equal(result.data.pendingNegation.chainDepth, 1);
  assert.equal(result.data.pendingNegation.negated, true);

  const secondWindowId = result.data.currentAction.negationWindowId;
  assert.ok(secondWindowId);
  const secondNegation = await requestForViewer("respond", { code: room.code, token, providerId: "negation_card", cardId: "negation-self-again" }, p2.id);
  assert.equal(secondNegation.status, 200, JSON.stringify(secondNegation.data));
  await advanceNegationWindow(room.code, token, secondWindowId);
  result = await state(room.code, token, false, p2.id);
  assert.equal(result.data.pendingNegation.latestNegationPlayerId, p2.id);
  assert.equal(result.data.pendingNegation.chainDepth, 2);
  assert.equal(result.data.pendingNegation.negated, false);

  const thirdWindowId = result.data.currentAction.negationWindowId;
  assert.ok(thirdWindowId);
  for (const player of [p3, me]) {
    const passed = await requestForViewer("decline_response", { code: room.code, token }, player.id);
    assert.equal(passed.status, 200, JSON.stringify(passed.data));
    assert.equal(passed.data.room.currentAction.negationWindowId, thirdWindowId);
    assert.equal(passed.data.room.pendingNegation.responseTarget, `${p2.name}'s Negation`);
  }
  await advanceNegationWindow(room.code, token, thirdWindowId);
  result = await state(room.code, token, false, p1.id);
  assert.equal(result.data.pendingNegation, null);
  assert.equal(result.data.currentAction.actorId, p1.id);
  assert.equal(result.data.pendingGroup.requiredKind, "Attack");
  const answer = await requestForViewer("respond", { code: room.code, token, cardId: "attack-self-1" }, p1.id);
  assert.equal(answer.status, 200, JSON.stringify(answer.data));
  assert.equal(answer.data.room.pendingNegation.effectTargetId, p2.id);
});

test("AOE Attack capability preserves legal conversions and auto-damages only without a response", async () => {
  const created = await createTestGame(); const { token, room } = created.data;
  const [me, p1, p2, p3] = room.players;
  for (const p of room.players) { setHand(p.id, [], 3, 3); setEquipment(p.id, {}); }
  setHand(me.id, [card("BarbarianInvasion", "capability")], 3, 3);
  setHand(p1.id, [card("Dodge", "cost1"), card("Peach", "cost2")], 3, 3);
  setEquipment(p1.id, { weapon: card("SerpentSpear", "capability") });
  setTurn(room.code, me.seat);
  const act = (action, extra = {}) => requestAndSettle(action, { code: room.code, token, ...extra });
  let result = await act("play_card", { cardId: "barbarianinvasion-capability" });
  assert.equal(result.data.room.currentAction.actorId, p1.id, "no normal Attack, but a legal alternative keeps the decision open");
  assert.equal((await act("respond", { cardIds: ["dodge-cost1"] })).status, 409);
  result = await act("respond", { cardIds: ["dodge-cost1", "peach-cost2"] });
  if (result.data.room.currentAction?.triggerEvent === "damage_suffered") result = await act("decline_trigger");
  assert.equal(result.data.room.phase, "play");
  assert.equal(result.data.room.players.find(p => p.id === p1.id).hp, 3);
  for (const p of [p2, p3]) assert.equal(result.data.room.players.find(player => player.id === p.id).hp, 2);
});

test("human seat switching preserves private decisions across response and trigger chains", async () => {
  const game = await createHumanGame();
  const [host, alice, bob] = game.members;
  const [hostPlayer, alicePlayer, bobPlayer] = game.room.players;
  const ids = (room) => room.myHand.map((held) => held.id).sort();

  // Ordinary response: the attack changes the acting seat from Host to Alice.
  setHand(hostPlayer.id, [card("Attack", "seat-switch")], 4, 4);
  setHand(alicePlayer.id, [card("Dodge", "seat-switch"), card("Peach", "alice-private")], 4, 4);
  setHand(bobPlayer.id, [card("Attack", "bob-private")], 4, 4);
  setTurn(game.code, hostPlayer.seat);
  const opened = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-seat-switch", targetId: alicePlayer.id });
  assert.equal(opened.status, 200);
  const hostResponse = (await state(game.code, host.token)).data;
  const aliceResponse = (await state(game.code, alice.token)).data;
  const bobResponse = (await state(game.code, bob.token)).data;
  const responseResolutionId = aliceResponse.currentAction.presentation.resolutionId;
  assert.equal(hostResponse.meId, hostPlayer.id);
  assert.equal(aliceResponse.meId, alicePlayer.id);
  assert.equal(aliceResponse.actionPlayerId, alicePlayer.id);
  assert.equal(aliceResponse.isMyAction, true);
  assert.equal(hostResponse.isMyAction, false);
  assert.equal(bobResponse.isMyAction, false);
  assert.deepEqual(ids(aliceResponse), ["dodge-seat-switch", "peach-alice-private"]);
  assert.deepEqual(ids(hostResponse), []);
  assert.deepEqual(ids(bobResponse), ["attack-bob-private"]);
  assert.ok(aliceResponse.currentAction.options.some((option) => option.providerId === "card"));
  assert.deepEqual(hostResponse.currentAction.options ?? [], []);
  assert.deepEqual(bobResponse.currentAction.options ?? [], []);
  assert.equal(hostResponse.currentAction.presentation.resolutionId, responseResolutionId);
  assert.equal(bobResponse.currentAction.presentation.resolutionId, responseResolutionId);
  assert.equal((await requestAndSettle("respond", { code: game.code, token: host.token, providerId: "card", cardId: "dodge-seat-switch" })).status, 409, "the previous seat cannot answer after the actor changes");
  const answered = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: "dodge-seat-switch" });
  assert.equal(answered.status, 200);
  assert.equal(answered.data.room.phase, "play-struck");
  assert.equal((await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: "dodge-seat-switch" })).status, 409, "the same response cannot resolve twice");
  assert.equal((await state(game.code, host.token)).data.players.find((player) => player.id === alicePlayer.id).hp, 4);

  // Trigger chain: Dodge changes the actor to Host for Green Dragon, then the
  // follow-up Attack changes it back to Bob for the ordinary response.
  setEquipment(hostPlayer.id, { weapon: card("GreenDragonBlade", "seat-switch") });
  setHand(hostPlayer.id, [card("Attack", "trigger-first"), card("Attack", "trigger-follow-up")], 4, 4);
  setHand(alicePlayer.id, [], 4, 4);
  setHand(bobPlayer.id, [card("Dodge", "trigger-response"), card("Peach", "bob-private")], 4, 4);
  setTurn(game.code, hostPlayer.seat);
  const triggerAttack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-trigger-first", targetId: bobPlayer.id });
  assert.equal(triggerAttack.status, 200);
  const dodged = await requestAndSettle("respond", { code: game.code, token: bob.token, providerId: "card", cardId: "dodge-trigger-response" });
  assert.equal(dodged.status, 200);
  setHand(bobPlayer.id, [card("Dodge", "trigger-response"), card("Peach", "bob-private")], 4, 4);
  const hostTrigger = (await state(game.code, host.token)).data;
  const bobBeforeTrigger = (await state(game.code, bob.token)).data;
  const triggerResolutionId = hostTrigger.currentAction.presentation.resolutionId;
  assert.equal(hostTrigger.meId, hostPlayer.id);
  assert.equal(hostTrigger.actionPlayerId, hostPlayer.id);
  assert.equal(hostTrigger.currentAction.kind, "trigger");
  assert.ok(hostTrigger.currentAction.triggerOptions.some((option) => option.effectId === "green_dragon_blade_attack_dodged"));
  assert.equal(bobBeforeTrigger.meId, bobPlayer.id);
  assert.equal(bobBeforeTrigger.isMyAction, false);
  assert.deepEqual(bobBeforeTrigger.currentAction.triggerOptions ?? [], []);
  assert.deepEqual(ids(hostTrigger), ["attack-trigger-follow-up"]);
  assert.deepEqual(ids(bobBeforeTrigger), ["dodge-trigger-response", "peach-bob-private"]);
  assert.equal(bobBeforeTrigger.currentAction.presentation.resolutionId, triggerResolutionId);
  assert.equal((await requestAndSettle("trigger", { code: game.code, token: bob.token, providerId: "green_dragon_blade_attack_dodged", cardId: "attack-trigger-follow-up" })).status, 409, "the defender cannot answer the attacker's trigger");
  const followUp = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "green_dragon_blade_attack_dodged", cardId: "attack-trigger-follow-up" });
  assert.equal(followUp.status, 200);
  const bobResponseAgain = (await state(game.code, bob.token)).data;
  const hostAfterSwitch = (await state(game.code, host.token)).data;
  assert.equal(bobResponseAgain.meId, bobPlayer.id);
  assert.equal(bobResponseAgain.actionPlayerId, bobPlayer.id);
  assert.equal(bobResponseAgain.isMyAction, true);
  assert.equal(bobResponseAgain.currentAction.kind, "response");
  assert.ok(bobResponseAgain.currentAction.options.some((option) => option.providerId === "card"));
  assert.deepEqual(hostAfterSwitch.currentAction.options ?? [], []);
  assert.equal(bobResponseAgain.currentAction.presentation.resolutionId, triggerResolutionId);
  const followUpAnswered = await requestAndSettle("respond", { code: game.code, token: bob.token, providerId: "card", cardId: "dodge-trigger-response" });
  assert.equal(followUpAnswered.status, 200);
  assert.equal(followUpAnswered.data.room.phase, "play-struck");
  assert.equal((await requestAndSettle("respond", { code: game.code, token: bob.token, providerId: "card", cardId: "dodge-trigger-response" })).status, 409, "the trigger chain cannot resolve its response twice");
  assert.equal((await state(game.code, host.token)).data.players.find((player) => player.id === bobPlayer.id).hp, 4);
});

test("shared Negation keeps one public checkpoint across private Pass submissions", async () => {
  const game = await createHumanGame(); const players = game.room.players;
  for (const player of players) setHand(player.id, [card("Negation", `${player.seat}-one`), card("Negation", `${player.seat}-two`), card("Attack", `${player.seat}-reply`)], 4, 4);
  setHand(players[0].id, [card("Duel", "ordered"), card("Negation", "0-one"), card("Attack", "0-reply")], 4, 4);
  setTurn(game.code, players[0].seat);
  const opened = await request("play_card", { code: game.code, token: game.members[0].token, cardId: "duel-ordered", targetId: players[2].id });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const windowId = opened.data.room.currentAction.negationWindowId;
  const publicCheckpoint = opened.data.room.causalEnvelope.checkpoint.checkpointId;
  assert.ok(windowId);
  assert.equal(opened.data.room.actionPlayerId, null);
  assert.equal(opened.data.room.causalEnvelope.frames[0].current.resolvingPlayerId, null);
  for (const [seat, member] of game.members.entries()) {
    const privateView = (await state(game.code, member.token)).data;
    assert.equal(privateView.currentAction.negationWindowId, windowId);
    assert.equal(privateView.currentAction.actorId, players[seat].id);
    assert.equal(privateView.actionPlayerId, null);
    assert.ok(privateView.currentAction.options.some((option) => option.providerId === "negation_card"));
    const passed = await request("decline_response", { code: game.code, token: member.token });
    assert.equal(passed.status, 200, JSON.stringify(passed.data));
    if (seat < game.members.length - 1) {
      assert.equal(passed.data.room.currentAction.negationWindowId, windowId, "the common window stays open while a snapshot seat is silent");
      assert.equal(passed.data.room.causalEnvelope.checkpoint.checkpointId, publicCheckpoint);
      assert.equal(passed.data.room.causalEnvelope.frames[0].current.resolvingPlayerId, null);
    }
  }
  const duelTargetView = await state(game.code, game.members[2].token);
  assert.notEqual(duelTargetView.data.currentAction.negationWindowId, windowId, "the final explicit Pass closes this window before its 8-second maximum");
  assert.equal(duelTargetView.data.pendingNegation, null);
  assert.equal(duelTargetView.data.currentAction.kind, "response"); assert.equal(duelTargetView.data.currentAction.requirement, "attack"); assert.equal(duelTargetView.data.currentAction.actorId, players[2].id);
  const result = await request("respond", { code: game.code, token: game.members[2].token, providerId: "card", cardId: "attack-2-reply" });
  const nextDuelView = await state(game.code, game.members[0].token);
  assert.equal(result.status, 200); assert.equal(nextDuelView.data.currentAction.kind, "response"); assert.equal(nextDuelView.data.currentAction.requirement, "attack"); assert.equal(nextDuelView.data.currentAction.actorId, players[0].id);
});

test("no-Dodge auto resolution keeps Frost Sword and shield checks and skips empty Arrow responders", async () => {
  const game = await createHumanGame(); const [host, , , carol] = game.members;
  const [me, first, second, last] = game.room.players;
  for (const player of game.room.players) { setHand(player.id, [], 3, 3); setEquipment(player.id); }
  sql(`UPDATE players SET hero=NULL WHERE room_id=(SELECT id FROM rooms WHERE code=${quote(game.code)})`);
  setHand(me.id, [card("Attack", "no-dodge-frost")], 3, 3);
  setHand(first.id, [card("Peach", "frost-kept"), card("Peach", "frost-second-card")], 3, 3);
  setEquipment(me.id, { weapon: card("FrostSword", "no-dodge") }); setTurn(game.code, me.seat);
  const frost = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-no-dodge-frost", targetId: first.id });
  assert.equal(frost.status, 200); assert.equal(frost.data.room.pendingAttack, null);
  assert.equal(frost.data.room.pendingFrostSword.actorId, me.id); assert.equal(frost.data.room.players.find((p) => p.id === first.id).hp, 3);
  const damage = await requestAndSettle("decline_trigger", { code: game.code, token: host.token });
  assert.equal(damage.status, 200); assert.equal(damage.data.room.players.find((p) => p.id === first.id).hp, 2);
  setHand(me.id, [card("RainingArrows", "no-dodge")], 3, 3); setHand(first.id, [], 3, 3);
  setHand(last.id, [card("Dodge", "last-arrow")], 3, 3); setTurn(game.code, me.seat);
  const arrows = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "rainingarrows-no-dodge" });
  assert.equal(arrows.status, 200); assert.equal(arrows.data.room.actionPlayerId, last.id);
  assert.equal(arrows.data.room.players.find((p) => p.id === first.id).hp, 2);
  assert.equal(arrows.data.room.players.find((p) => p.id === second.id).hp, 2);
  assert.equal(arrows.data.room.players.find((p) => p.id === last.id).hp, 3);
  const response = await requestAndSettle("respond", { code: game.code, token: carol.token, cardId: "dodge-last-arrow" });
  assert.equal(response.status, 200); assert.equal(response.data.room.pendingGroup, null);
});

test("canonical Raining Arrows responses either consume Dodge or apply damage", async () => {
  const game = await createHumanGame(); const [host, alice] = game.members;
  const [hostPlayer, alicePlayer, bobPlayer, carolPlayer] = game.room.players;
  for (const player of game.room.players) { setHand(player.id, [], 4, 4); setEquipment(player.id); }
  const rainingArrows = { ...card("RainingArrows", "canonical-arrows"), suit: "♥", rank: "A" };
  setHand(hostPlayer.id, [rainingArrows], 4, 4);
  setHand(alicePlayer.id, [card("Dodge", "canonical-dodge")], 4, 4);
  setHand(bobPlayer.id, [card("Dodge", "canonical-bob-dodge")], 4, 4);
  setHand(carolPlayer.id, [card("Dodge", "canonical-carol-dodge")], 4, 4);
  setTurn(game.code, hostPlayer.seat);

  const opened = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "rainingarrows-canonical-arrows" });
  assert.equal(opened.status, 200);
  const aliceDecision = await state(game.code, alice.token);
  assert.equal(aliceDecision.data.currentAction.requirement, "dodge");
  const dodged = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: "dodge-canonical-dodge" });
  assert.equal(dodged.status, 200, JSON.stringify(dodged.data)); assert.equal(dodged.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4);
  assert.equal(dodged.data.room.currentAction.actorId, bobPlayer.id);

  const damaged = await requestAndSettle("decline_response", { code: game.code, token: game.members[2].token });
  assert.equal(damaged.status, 200); assert.equal(damaged.data.room.players.find((player) => player.id === bobPlayer.id).hp, 3);
  const finished = await requestAndSettle("decline_response", { code: game.code, token: game.members[3].token });
  assert.equal(finished.status, 200); assert.equal(finished.data.room.players.find((player) => player.id === carolPlayer.id).hp, 3);
  assert.equal(finished.data.room.pendingGroup, null); assert.equal(finished.data.room.phase, "play");
  assert.equal(finished.data.room.timeline.find((event) => event.type === "card" && event.card.id === rainingArrows.id)?.playedAs, undefined);
  assert.equal(discardIds(game.code).filter((id) => id === rainingArrows.id).length, 1);

  const wushengGame = await createHumanGame(); const [wushengHost] = wushengGame.members;
  const [wushengHostPlayer, wushengAlicePlayer] = wushengGame.room.players;
  sql(`UPDATE players SET hero='guan-yu' WHERE id=${quote(wushengHostPlayer.id)}`);
  const virtualArrows = { ...card("RainingArrows", "wusheng-arrows"), suit: "♥", rank: "A" };
  setHand(wushengHostPlayer.id, [virtualArrows], 4, 4); setHand(wushengAlicePlayer.id, [card("Dodge", "wusheng-arrows-dodge")], 4, 4); setTurn(wushengGame.code, wushengHostPlayer.seat);
  const virtual = await requestAndSettle("play_card", { code: wushengGame.code, token: wushengHost.token, cardId: virtualArrows.id, playAs: "attack", targetId: wushengAlicePlayer.id });
  assert.equal(virtual.status, 200, JSON.stringify(virtual.data));
  assert.equal(virtual.data.room.timeline.find((event) => event.type === "card" && event.card.id === virtualArrows.id)?.playedAs, "attack");
  assert.equal(virtual.data.room.players.find((player) => player.id === wushengAlicePlayer.id).hp, 4);
  assert.equal(discardIds(wushengGame.code).filter((id) => id === virtualArrows.id).length, 1);

  const longdanPlayGame = await createHumanGame(); const [longdanHost] = longdanPlayGame.members;
  const [longdanHostPlayer, longdanTargetPlayer] = longdanPlayGame.room.players;
  sql(`UPDATE players SET hero='zhao-yun' WHERE id=${quote(longdanHostPlayer.id)}`);
  const longdanPlayDodge = card("Dodge", "longdan-play-phase-dodge");
  const longdanPlayAttack = card("Attack", "longdan-native-attack");
  setHand(longdanHostPlayer.id, [longdanPlayDodge, longdanPlayAttack], 4, 4); setHand(longdanTargetPlayer.id, [], 4, 4); setTurn(longdanPlayGame.code, longdanHostPlayer.seat);
  const longdanPlay = await requestAndSettle("play_card", { code: longdanPlayGame.code, token: longdanHost.token, cardId: longdanPlayDodge.id, playAs: "attack", targetId: longdanTargetPlayer.id });
  assert.equal(longdanPlay.status, 200, JSON.stringify(longdanPlay.data));
  assert.equal(longdanPlay.data.room.timeline.find((event) => event.type === "card" && event.card.id === longdanPlayDodge.id)?.playedAs, "attack");
  assert.equal(discardIds(longdanPlayGame.code).filter((id) => id === longdanPlayDodge.id).length, 1);

  const longdanResponseGame = await createHumanGame(); const [responseHost, responseAlice] = longdanResponseGame.members;
  const [responseHostPlayer, responseAlicePlayer, responseBobPlayer, responseCarolPlayer] = longdanResponseGame.room.players;
  sql(`UPDATE players SET hero='zhao-yun' WHERE id=${quote(responseAlicePlayer.id)}`);
  const responseArrows = card("RainingArrows", "longdan-response-arrows"); const responseAttack = card("Attack", "longdan-attack-as-dodge");
  setHand(responseHostPlayer.id, [responseArrows], 4, 4); setHand(responseAlicePlayer.id, [responseAttack], 4, 4); setHand(responseBobPlayer.id, [], 4, 4); setHand(responseCarolPlayer.id, [], 4, 4); setTurn(longdanResponseGame.code, responseHostPlayer.seat);
  assert.equal((await requestAndSettle("play_card", { code: longdanResponseGame.code, token: responseHost.token, cardId: responseArrows.id })).status, 200);
  const longdanResponseDecision = await state(longdanResponseGame.code, responseAlice.token);
  assert.equal(longdanResponseDecision.data.currentAction.options.find((option) => option.providerId === "zhao_yun_attack_as_dodge")?.playedAs, "dodge");
  const longdanDodged = await requestAndSettle("respond", { code: longdanResponseGame.code, token: responseAlice.token, providerId: "zhao_yun_attack_as_dodge", cardId: responseAttack.id });
  assert.equal(longdanDodged.status, 200, JSON.stringify(longdanDodged.data));
  assert.equal(longdanDodged.data.room.timeline.find((event) => event.type === "card" && event.card.id === responseAttack.id)?.playedAs, "dodge");
  assert.equal(longdanDodged.data.room.players.find((player) => player.id === responseAlicePlayer.id).hp, 4);
});

test("Green Dragon Blade and Attack-use-limit rules preserve normal Attack flow", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, , bob] = game.members; const [hostPlayer, alicePlayer, bobPlayer, carolPlayer] = game.room.players;
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(hostPlayer.id)}`);
  setEquipment(hostPlayer.id); setHand(hostPlayer.id, [card("GreenDragonBlade", "human"), card("Attack", "dragon-first"), card("Attack", "dragon-follow-up")], 4, 4);
  setHand(alicePlayer.id, [], 4, 4); setHand(bobPlayer.id, [card("Dodge", "dragon")], 4, 4); setHand(carolPlayer.id, [], 4, 4); setTurn(game.code, hostPlayer.seat);
  sql(`UPDATE rooms SET discard_json='[]' WHERE code=${quote(game.code)}`);

  const equipped = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "greendragonblade-human" });
  const publicHost = equipped.data.room.players.find((player) => player.id === hostPlayer.id);
  assert.equal(publicHost.equipmentCards[0].kind, "GreenDragonBlade"); assert.equal(publicHost.attackRange, 3);
  const equipEvent = equipped.data.room.timeline.find((event) => event.type === "card" && event.action === "equip" && event.card?.id === "greendragonblade-human");
  assert.equal(equipEvent?.actorId, hostPlayer.id, "a public Equip event carries the exact server-owned actor ID for its destination slot");
  assert.equal(equipped.data.room.players.find((player) => player.id === bobPlayer.id).distance, 2, "Bob is opposite Host at distance 2");

  const firstAttack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-dragon-first", targetId: bobPlayer.id });
  assert.equal(firstAttack.status, 200); assert.equal(firstAttack.data.room.pendingAttack.targetId, bobPlayer.id, "range 3 permits the opposite target");
  assert.equal(firstAttack.data.room.pendingAttack.origin, "card", "normal Attack uses the shared Attack declaration");
  assert.equal(firstAttack.data.room.pendingAttack.physicalCardId, "attack-dragon-first", "the physical Attack remains available to source-sensitive rules");
  const dragonDecision = await state(game.code, bob.token); assert.equal(dragonDecision.data.currentAction.kind, "response"); assert.equal(dragonDecision.data.currentAction.requirement, "dodge"); assert.ok(dragonDecision.data.currentAction.options.some((option) => option.providerId === "card"));
  const dodged = await requestAndSettle("respond", { code: game.code, token: bob.token, providerId: "card", cardId: "dodge-dragon" });
  assert.equal(dodged.status, 200); assert.equal(dodged.data.room.currentAction.kind, "trigger"); assert.equal(dodged.data.room.actionPlayerId, hostPlayer.id);
  const dragonTrigger = await state(game.code, host.token);
  assert.equal(dragonTrigger.data.currentAction.kind, "trigger"); assert.equal(dragonTrigger.data.currentAction.triggerOptions[0].effectId, "green_dragon_blade_attack_dodged");
  const persistedDragonTrigger = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal(persistedDragonTrigger.kind, "trigger"); assert.equal(dragonTrigger.data.currentAction.presentation.readyAfterEventId, persistedDragonTrigger.readyAfterEventId, "the trigger records its own presentation barrier at creation");
  const followed = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "green_dragon_blade_attack_dodged", cardId: "attack-dragon-follow-up" });
  assert.equal(followed.status, 200); assert.equal(followed.data.room.pendingAttack, null, "an exhausted defender takes follow-up damage without another response");
  const greenDragonEvent = followed.data.room.timeline.find((event) => event.type === "card" && event.card?.id === "attack-dragon-follow-up");
  assert.equal(greenDragonEvent.publicCardEffects?.[0]?.effectId, "green_dragon_blade_attack_dodged");
  assert.equal(greenDragonEvent.publicCardEffects?.[0]?.activationOwnerId, hostPlayer.id);
  assert.equal(greenDragonEvent.publicCardEffects?.[0]?.rootEventId, firstAttack.data.room.timeline.find((event) => event.type === "card" && event.card?.id === "attack-dragon-first")?.id,
    "the follow-up Attack stays linked to its genuine original Attack");
  const damaged = await takeDamageIfPending(game.code, bob.token);
  assert.equal(damaged.status, 200); assert.equal(damaged.data.room.players.find((player) => player.id === bobPlayer.id).hp, 3); assert.equal(damaged.data.room.phase, "play-struck");
  assert.equal(damaged.data.room.timeline.filter((event) => event.type === "card" && event.player === "Host" && event.card.kind === "Attack").length, 2);

  setHand(hostPlayer.id, [card("Attack", "dragon-skip-first"), card("Attack", "dragon-kept")], 4, 4); setHand(bobPlayer.id, [card("Dodge", "dragon-skip")], 3, 4); setTurn(game.code, hostPlayer.seat);
  assert.equal((await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-dragon-skip-first", targetId: bobPlayer.id })).status, 200);
  assert.equal((await requestAndSettle("respond", { code: game.code, token: bob.token, cardId: "dodge-dragon-skip" })).data.room.currentAction.actorId, hostPlayer.id);
  const skipped = await requestAndSettle("decline_trigger", { code: game.code, token: host.token });
  assert.equal(skipped.status, 200); assert.equal(skipped.data.room.phase, "play-struck"); assert.ok(skipped.data.room.myHand.some((held) => held.id === "attack-dragon-kept"), "skipping preserves the unused follow-up Attack");

  async function attackLimitScenario(hero, equipment, attackCount, expectedAfterAttack) {
    const limitGame = await createHumanGame();
    const [limitHost] = limitGame.members;
    const [limitSource, limitTarget] = limitGame.room.players;
    sql(`UPDATE players SET hero=${quote(hero)} WHERE id=${quote(limitSource.id)}`);
    setEquipment(limitSource.id, equipment);
    setEquipment(limitTarget.id, {});
    const attacks = Array.from({ length: attackCount }, (_, index) => card("Attack", `limit-${hero}-${index}`));
    setHand(limitSource.id, attacks, 4, 4); setHand(limitTarget.id, [], 4, 4); setTurn(limitGame.code, limitSource.seat);
    for (let index = 0; index < attacks.length; index++) {
      const result = await requestAndSettle("play_card", { code: limitGame.code, token: limitHost.token, cardId: attacks[index].id, targetId: limitTarget.id });
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.equal(result.data.room.phase, expectedAfterAttack, `${hero} Attack ${index + 1} returns to the expected Play state`);
      if (index < attacks.length - 1 && expectedAfterAttack === "play-struck") {
        const rejected = await requestAndSettle("play_card", { code: limitGame.code, token: limitHost.token, cardId: attacks[index + 1].id, targetId: limitTarget.id });
        assert.equal(rejected.status, 409, `${hero} cannot declare a second normal Attack`);
        break;
      }
    }
  }

  await attackLimitScenario("cao-cao", {}, 2, "play-struck");
  await attackLimitScenario("zhang-fei", {}, 3, "play");
  await attackLimitScenario("cao-cao", { weapon: card("ZhugeCrossbow", "limit-crossbow") }, 2, "play");


});

test("committed Equipment H4 is shared by viewers and follows a real slot replacement", async () => {
  const game = await createHumanGame();
  const [host, alice] = game.members;
  const [hostPlayer, alicePlayer] = game.room.players;
  const firstCard = card("FrostSword", "public-h4-first");
  const interveningPeach = card("Peach", "public-h4-intervening-peach");
  const replacementCard = card("BlueSteelSword", "public-h4-replacement");
  setEquipment(hostPlayer.id, {});
  setHand(hostPlayer.id, [firstCard, interveningPeach, replacementCard], 3, 4);
  setTurn(game.code, hostPlayer.seat);

  const equipped = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: firstCard.id });
  assert.equal(equipped.status, 200, JSON.stringify(equipped.data));
  const firstEvent = equipped.data.room.timeline.find((event) => event.type === "card" && event.action === "equip" && event.card?.id === firstCard.id);
  assert.ok(firstEvent, "the original public equip event remains the physical zone transition");
  assert.equal(firstEvent.actorId, hostPlayer.id);
  assert.equal(firstEvent.publicFact?.category, "CARD_EQUIPPED");
  assert.equal(firstEvent.publicFact?.rootEventId, firstEvent.id);
  assert.equal(firstEvent.publicFact?.actorId, hostPlayer.id);
  assert.equal(firstEvent.publicFact?.label, "Frost Sword");
  assert.equal(firstEvent.publicFact?.cardId, undefined, "the semantic fact does not copy or invent a physical card ID");
  assert.deepEqual(firstEvent.publicFact?.affectedPlayerIds, [hostPlayer.id]);
  assert.deepEqual(firstEvent.publicFact?.committedOutcome?.changes, [
    { kind: "CARD_EQUIPPED", playerId: hostPlayer.id, amount: 1, fromZone: "HAND", toZone: "EQUIPMENT" },
  ], "the actual committed Hand-to-Equipment move enters the shared outcome contract");
  assert.equal(derivePublicInteractionNarration({
    snapshot: equipped.data.room.presentationSnapshot,
    players: equipped.data.room.players,
    rootEventId: firstEvent.publicFact.rootEventId,
    interactionId: firstEvent.publicFact.interactionId,
    rootFrameId: firstEvent.publicFact.committedIdentity.rootFrameId,
    eventId: firstEvent.id,
  })?.headline, `${hostPlayer.name} equipped [Frost Sword].`);
  const firstSlot = equipped.data.room.players.find((player) => player.id === hostPlayer.id).equipmentCards;
  assert.ok(firstSlot.some((item) => item.id === firstCard.id && item.kind === "FrostSword"), "the same original CardFace lands in the real Weapon slot");
  assert.equal(equipped.data.room.presentationSnapshot.retainedPublicEvent?.eventId, firstEvent.id);
  assert.equal(equipped.data.room.presentationSnapshot.retainedPublicEvent?.category, "CARD_EQUIPPED");
  assert.equal(equipped.data.room.presentationSnapshot.retainedPublicEvent?.label, "Frost Sword");

  const observer = (await state(game.code, alice.token)).data;
  assert.deepEqual(observer.presentationSnapshot.retainedPublicEvent, equipped.data.room.presentationSnapshot.retainedPublicEvent,
    "the same committed public H4 fact is projected to a different player");
  assert.deepEqual(observer.presentationSnapshot.retainedPublicEventFacts, equipped.data.room.presentationSnapshot.retainedPublicEventFacts);
  assert.equal(observer.myHand.some((item) => item.id === firstCard.id || item.id === replacementCard.id), false,
    "another player's public equipment identity does not expose either card as a hidden Hand card");

  const intervening = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: interveningPeach.id });
  assert.equal(intervening.status, 200, JSON.stringify(intervening.data));
  const interveningEvent = intervening.data.room.timeline.find((event) => event.type === "card" && event.action === "play" && event.card?.id === interveningPeach.id);
  assert.ok(interveningEvent, "the actor can commit another legal card before the observer's next poll");
  assert.ok(interveningEvent.publicSequence > firstEvent.publicSequence, "the later root follows the equipment event in server order");
  const ownerAfterIntervening = intervening.data.room.presentationSnapshot;
  const observerAfterIntervening = (await state(game.code, alice.token)).data;
  assert.deepEqual(observerAfterIntervening.presentationSnapshot.publicEventFacts, ownerAfterIntervening.publicEventFacts,
    "the queued equipment proof is available from a subsequent observer poll without viewer-specific public projections");
  assert.ok(observerAfterIntervening.timeline.some((event) => event.id === firstEvent.id && event.card?.id === firstCard.id),
    "the original committed physical Equipment identity remains in the public event history");
  assert.equal(observerAfterIntervening.myHand.some((item) => item.id === replacementCard.id), false,
    "later public polling still does not expose the owner's unplayed replacement card");

  const replaced = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: replacementCard.id });
  assert.equal(replaced.status, 200, JSON.stringify(replaced.data));
  const replacementDiscardEvent = replaced.data.room.timeline.find((event) => event.type === "card" && event.action === "discard" && event.card?.id === firstCard.id);
  const replacementEvent = replaced.data.room.timeline.find((event) => event.type === "card" && event.action === "equip" && event.card?.id === replacementCard.id);
  assert.ok(replacementEvent);
  assert.ok(replacementDiscardEvent, "the exact public Equipment leaving its slot has one committed zone transition");
  assert.equal(replacementDiscardEvent.presentation, true);
  assert.deepEqual(replacementDiscardEvent.publicZoneTransition, {
    semantics: "PROVEN", visibility: "PUBLIC", eventId: replacementDiscardEvent.id,
    sourceEventId: replacementDiscardEvent.id, rootEventId: replacementEvent.id, physicalCardId: firstCard.id,
    from: { zone: "EQUIPMENT", ownerId: hostPlayer.id, slot: "weapon" },
    to: { zone: "DISCARD", ownerId: null },
  });
  assert.equal(replacementDiscardEvent.publicFact?.category, "CARD_DISCARDED");
  assert.equal(replacementDiscardEvent.publicFact?.effect?.kind, "equipment_replaced");
  assert.equal(replacementDiscardEvent.publicFact?.rootEventId, replacementEvent.id);
  assert.ok(replacementDiscardEvent.publicSequence < replacementEvent.publicSequence, "the old slot card exits before its replacement arrives");
  assert.equal(replacementDiscardEvent.privateToPlayerId, undefined, "the outgoing equipment was already public");
  assert.equal(replacementEvent.publicFact?.category, "CARD_EQUIPPED");
  assert.deepEqual(replacementEvent.publicFact?.committedOutcome?.changes, [
    { kind: "CARD_DISCARDED", playerId: hostPlayer.id, amount: 1, fromZone: "EQUIPMENT", toZone: "DISCARD" },
    { kind: "CARD_EQUIPPED", playerId: hostPlayer.id, amount: 1, fromZone: "HAND", toZone: "EQUIPMENT" },
  ], "one composite outcome reports both committed zone changes in their true order");
  assert.equal(derivePublicInteractionNarration({
    snapshot: replaced.data.room.presentationSnapshot,
    players: replaced.data.room.players,
    rootEventId: replacementEvent.publicFact.rootEventId,
    interactionId: replacementEvent.publicFact.interactionId,
    rootFrameId: replacementEvent.publicFact.committedIdentity.rootFrameId,
    eventId: replacementEvent.id,
  })?.headline,
  `${hostPlayer.name} equipped [Blue Steel Sword], replacing [Frost Sword].`);
  const replacementSnapshot = replaced.data.room.presentationSnapshot;
  const replacementFact = [
    ...replacementSnapshot.publicEventFacts,
    ...(replacementSnapshot.retainedPublicEventFacts ?? []),
    ...(replacementSnapshot.retainedPublicEvent ? [replacementSnapshot.retainedPublicEvent] : []),
  ].find((fact) => fact.eventId === replacementDiscardEvent.id);
  assert.ok(replacementFact, "the exact outgoing Equipment fact is available to the public renderer snapshot");
  assert.equal(replacementFact.category, "CARD_DISCARDED");
  assert.equal(replacementFact.effect?.kind, "equipment_replaced");
  assert.equal(replacementFact.rootEventId, replacementEvent.id);
  const replacementH4Fact = replacementSnapshot.publicEventFacts.find((fact) => fact.eventId === replacementEvent.id)
    ?? replacementSnapshot.retainedPublicEventFacts?.find((fact) => fact.eventId === replacementEvent.id)
    ?? (replacementSnapshot.retainedPublicEvent?.eventId === replacementEvent.id ? replacementSnapshot.retainedPublicEvent : null);
  assert.equal(replacementH4Fact?.category, "CARD_EQUIPPED",
    "the newer committed equip remains represented in the active or retained public H4 projection");
  assert.equal(replacementH4Fact?.label, "Blue Steel Sword");
  const finalEquipment = replaced.data.room.players.find((player) => player.id === hostPlayer.id).equipmentCards;
  assert.ok(finalEquipment.some((item) => item.id === replacementCard.id && item.kind === "BlueSteelSword"));
  assert.equal(finalEquipment.some((item) => item.id === firstCard.id), false);
  assert.ok(discardIds(game.code).includes(firstCard.id), "replacement moves the exact prior Weapon to the real discard zone");
  const observerAfterReplace = (await state(game.code, alice.token)).data;
  const observerDiscard = observerAfterReplace.timeline.find((event) => event.type === "card" && event.action === "discard" && event.card?.id === firstCard.id);
  assert.deepEqual(observerDiscard?.publicZoneTransition, replacementDiscardEvent.publicZoneTransition,
    "the same exact public zone proof is visible to other viewers");
  assert.deepEqual(observerAfterReplace.presentationSnapshot.publicEventFacts, replacementSnapshot.publicEventFacts);
  assert.deepEqual(observerAfterReplace.presentationSnapshot.retainedPublicEventFacts, replacementSnapshot.retainedPublicEventFacts);
  assert.equal(derivePublicInteractionNarration({
    snapshot: observerAfterReplace.presentationSnapshot,
    players: observerAfterReplace.players,
    rootEventId: replacementEvent.publicFact.rootEventId,
    interactionId: replacementEvent.publicFact.interactionId,
    rootFrameId: replacementEvent.publicFact.committedIdentity.rootFrameId,
    eventId: replacementEvent.id,
  })?.headline,
    `${hostPlayer.name} equipped [Blue Steel Sword], replacing [Frost Sword].`,
  "the combined committed result is identical for an observer viewer");
  assert.equal(alicePlayer.id, observer.meId);
});

test("Serpent Spear grants range 3 and forms Attack from exactly two hand cards", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice, bob, carol] = game.members; const [hostPlayer, alicePlayer, bobPlayer, carolPlayer] = game.room.players;
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(hostPlayer.id)}`);
  setEquipment(hostPlayer.id);
  const privateSerpentHand = card("Attack", "serpent-private-source-hand");
  const privateObserverHand = card("Peach", "serpent-private-observer-hand");
  setHand(hostPlayer.id, [card("SerpentSpear", "human"), card("Peach", "serpent-one"), card("Dodge", "serpent-two"), privateSerpentHand], 4, 4);
  setHand(alicePlayer.id, [], 4, 4); setHand(bobPlayer.id, [card("Dodge", "serpent-answer")], 4, 4); setHand(carolPlayer.id, [privateObserverHand], 4, 4); setTurn(game.code, hostPlayer.seat);
  sql(`UPDATE rooms SET discard_json='[]' WHERE code=${quote(game.code)}`);

  const equipped = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "serpentspear-human" });
  const publicHost = equipped.data.room.players.find((player) => player.id === hostPlayer.id);
  assert.equal(publicHost.equipmentCards[0].kind, "SerpentSpear"); assert.equal(publicHost.attackRange, 3);
  assert.equal(equipped.data.room.players.find((player) => player.id === bobPlayer.id).distance, 2);
  assert.equal((await requestAndSettle("serpent_spear_attack", { code: game.code, token: host.token, cardIds: ["peach-serpent-one", "peach-serpent-one"], targetId: bobPlayer.id })).status, 409, "the same card cannot pay both costs");

  const formed = await requestAndSettle("serpent_spear_attack", { code: game.code, token: host.token, cardIds: ["peach-serpent-one", "dodge-serpent-two"], targetId: bobPlayer.id });
  assert.equal(formed.status, 200); assert.equal(formed.data.room.pendingAttack.targetId, bobPlayer.id); assert.equal(formed.data.room.pendingAttack.sequenceStartCardId, "peach-serpent-one");
  assert.equal(formed.data.room.pendingAttack.origin, "serpent_spear", "Serpent Spear uses the same Attack declaration with preserved provenance");
  assert.equal(formed.data.room.pendingAttack.physicalCardId, undefined, "a formed Attack has no single physical Attack card");
  const formedEvent = formed.data.room.timeline.find((event) => event.type === "cards" && event.action === "play" && event.player === "Host");
  assert.deepEqual(formedEvent.cards.map((item) => item.id), ["peach-serpent-one", "dodge-serpent-two"]); assert.equal(formedEvent.target, "Bob");
  assert.deepEqual(formedEvent.publicCardEffects?.[0], {
    semantics: "PROVEN", eventId: formedEvent.id, effectId: "serpent_spear_attack", effectClass: "CONVERSION",
    activationOwnerId: hostPlayer.id,
    materials: [
      { cardId: "peach-serpent-one", ownerId: hostPlayer.id, fromZone: "HAND", toZone: "DISCARD" },
      { cardId: "dodge-serpent-two", ownerId: hostPlayer.id, fromZone: "HAND", toZone: "DISCARD" },
    ],
    targetId: bobPlayer.id, resultingCardKind: "Attack", outcome: "AS_ATTACK",
    attackContext: { kind: "DIRECT_ATTACK", providerId: hostPlayer.id, semanticActorId: hostPlayer.id, targetId: bobPlayer.id },
  }, "the two real cards form one server-authored Attack without a fabricated Attack face");
  const serpentDecision = await state(game.code, bob.token); assert.equal(serpentDecision.data.currentAction.kind, "response"); assert.equal(serpentDecision.data.currentAction.requirement, "dodge"); assert.ok(serpentDecision.data.currentAction.options.some((option) => option.providerId === "card"));
  const [sourceDuringResponse, targetDuringResponse, observerDuringResponse] = await Promise.all([
    state(game.code, host.token), state(game.code, bob.token), state(game.code, carol.token),
  ]).then((views) => views.map((view) => view.data));
  for (const view of [sourceDuringResponse, targetDuringResponse, observerDuringResponse]) {
    assert.deepEqual(view.presentationSnapshot.rootAction, view.presentationV2.rootAction,
      "the shared public snapshot carries the same proof-backed Serpent Spear Attack root for each viewer");
    assert.equal(view.presentationSnapshot.rootAction.conversionId, "serpent_spear_attack");
    assert.equal(view.presentationSnapshot.rootAction.playedAs, "attack");
    assert.deepEqual(view.presentationSnapshot.rootAction.materialCardIds, ["peach-serpent-one", "dodge-serpent-two"]);
    assert.equal(view.presentationSnapshot.rootAction.physicalCardKind, undefined, "the semantic Attack never invents a physical Attack card");
    const publicEffect = view.presentationSnapshot.publicCardEffects.find((effect) => effect.eventId === formedEvent.id);
    assert.deepEqual(publicEffect?.cards.map((face) => face.id), ["peach-serpent-one", "dodge-serpent-two"],
      "all viewers receive the same two genuine public material faces through the shared snapshot");
  }
  assert.deepEqual(targetDuringResponse.currentAction.options.find((option) => option.providerId === "card")?.selection.eligibleCardIds, ["dodge-serpent-answer"],
    "the target retains the real server-authorized Dodge option");
  assert.equal(JSON.stringify(observerDuringResponse).includes(privateSerpentHand.id), false, "the observer cannot see the source's remaining Hand");
  assert.equal(JSON.stringify(sourceDuringResponse).includes(privateObserverHand.id), false, "the actor cannot see the observer's private Hand");
  assert.equal(JSON.stringify(targetDuringResponse).includes(privateObserverHand.id), false, "the target cannot see the observer's private Hand");
  const dodged = await requestAndSettle("respond", { code: game.code, token: bob.token, providerId: "card", cardId: "dodge-serpent-answer" });
  assert.equal(dodged.status, 200); assert.equal(dodged.data.room.phase, "play-struck"); assert.ok(discardIds(game.code).includes("peach-serpent-one"));
  const [sourceAfterDodge, targetAfterDodge, observerAfterDodge] = await Promise.all([
    state(game.code, host.token), state(game.code, bob.token), state(game.code, carol.token),
  ]).then((views) => views.map((view) => view.data));
  const dodgeProof = sourceAfterDodge.presentationSnapshot.attackDodgeResponses[0];
  assert.ok(dodgeProof, "the real submitted Dodge remains linked to the Serpent Spear root");
  assert.equal(dodgeProof.rootEventId, formedEvent.id);
  assert.deepEqual(targetAfterDodge.presentationSnapshot.attackDodgeResponses, [dodgeProof]);
  assert.deepEqual(observerAfterDodge.presentationSnapshot.attackDodgeResponses, [dodgeProof]);
  assert.equal(sourceAfterDodge.timeline.find((event) => event.id === formedEvent.id)?.type, "cards");
  assert.equal(JSON.stringify(observerAfterDodge).includes(privateSerpentHand.id), false, "the committed public frame does not expose remaining source Hand identities");

  setEquipment(alicePlayer.id, { weapon: card("SerpentSpear", "duel") });
  setHand(hostPlayer.id, [card("Duel", "serpent")], 4, 4); setHand(alicePlayer.id, [card("Peach", "duel-one"), card("Dodge", "duel-two")], 4, 4); setTurn(game.code, hostPlayer.seat);
  assert.equal((await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "duel-serpent", targetId: alicePlayer.id })).status, 200);
  const duelView = await state(game.code, alice.token); assert.equal(duelView.data.currentAction.kind, "response"); assert.equal(duelView.data.currentAction.requirement, "attack"); assert.ok(duelView.data.currentAction.options.some((option) => option.providerId === "serpent_spear_attack"));
  const duelAnswer = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "serpent_spear_attack", cardIds: ["peach-duel-one", "dodge-duel-two"], preserveResponse: true });
  const hostAfterDuel = await state(game.code, host.token);
  assert.equal(duelAnswer.status, 200); assert.equal(hostAfterDuel.data.currentAction.kind, "response"); assert.equal(hostAfterDuel.data.currentAction.requirement, "attack"); assert.equal(hostAfterDuel.data.currentAction.actorId, hostPlayer.id); assert.ok(duelAnswer.data.room.timeline.some((event) => event.type === "cards" && event.action === "play" && event.player === "Alice"));
  const duelSpearEvent = duelAnswer.data.room.timeline.find((event) => event.type === "cards" && event.cards.some((item) => item.id === "peach-duel-one"));
  assert.equal(duelSpearEvent.publicCardEffects?.[0]?.effectId, "serpent_spear_attack", "Duel responses expose the same physical proof path");
  assert.equal(duelSpearEvent.playedAs, "attack", "the response provider persists the semantic Attack result");
  assert.equal(duelSpearEvent.publicCardEffects?.[0]?.targetId, hostPlayer.id);
  const duelContext = duelSpearEvent.publicCardEffects[0].attackContext;
  assert.deepEqual(duelContext, {
    kind: "DUEL_RESPONSE", providerId: alicePlayer.id,
    semanticActorId: duelSpearEvent.duelAttackResponse.decisionActorId,
    targetId: duelSpearEvent.duelAttackResponse.targetId,
    interactionId: duelSpearEvent.duelAttackResponse.interactionId,
    rootFrameId: duelSpearEvent.duelAttackResponse.rootFrameId,
    rootEventId: duelSpearEvent.duelAttackResponse.rootEventId,
    rootResolutionId: duelSpearEvent.duelAttackResponse.rootResolutionId,
    ordinal: duelSpearEvent.duelAttackResponse.ordinal,
  }, "one two-card conversion retains the real Duel root and response ordinal");
  const duelSnapshotEffect = duelAnswer.data.room.presentationSnapshot.publicCardEffects.find((effect) => effect.eventId === duelSpearEvent.id);
  assert.deepEqual(duelSnapshotEffect?.cards.map((face) => face.id), ["peach-duel-one", "dodge-duel-two"]);
  assert.equal(duelSnapshotEffect?.interactionId, duelContext.interactionId);
  assert.equal(duelSnapshotEffect?.rootFrameId, duelContext.rootFrameId,
    "the shared viewer snapshot accepts the same Duel response proof and causal frame");

  setEquipment(alicePlayer.id, { weapon: card("SerpentSpear", "invasion") });
  setEquipment(bobPlayer.id, { weapon: card("SerpentSpear", "invasion-bob") });
  setHand(hostPlayer.id, [card("BarbarianInvasion", "serpent")], 4, 4); setHand(alicePlayer.id, [card("Peach", "invasion-one"), card("Dodge", "invasion-two")], 4, 4); setHand(bobPlayer.id, [card("Peach", "invasion-bob-one"), card("Dodge", "invasion-bob-two")], 4, 4); setHand(carolPlayer.id, [], 4, 4); setTurn(game.code, hostPlayer.seat);
  const invasionStarted = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "barbarianinvasion-serpent" });
  assert.equal(invasionStarted.status, 200);
  const invasionGroup = invasionStarted.data.room.presentationV2.groupResolution;
  assert.equal(invasionGroup?.cardKind, "BarbarianInvasion");
  assert.ok(invasionGroup?.rootCardProof, "the response is tied to the real ordered group root");
  const invasionAnswer = await requestAndSettle("respond", { code: game.code, token: alice.token, cardIds: ["peach-invasion-one", "dodge-invasion-two"] });
  assert.equal(invasionAnswer.status, 200); assert.equal(invasionAnswer.data.room.currentAction.actorId, bobPlayer.id,
    "the next real group participant keeps their own legal response options");
  const bobInvasionAnswer = await requestAndSettle("respond", { code: game.code, token: bob.token, providerId: "serpent_spear_attack", cardIds: ["peach-invasion-bob-one", "dodge-invasion-bob-two"] });
  assert.equal(bobInvasionAnswer.status, 200); assert.equal(bobInvasionAnswer.data.room.pendingGroup, null);
  assert.equal(bobInvasionAnswer.data.room.players.find(p => p.id === bobPlayer.id).hp, 4);
  assert.equal(bobInvasionAnswer.data.room.players.find(p => p.id === carolPlayer.id).hp, 3);
  assert.ok(bobInvasionAnswer.data.room.timeline.some((event) => event.type === "cards" && event.action === "play" && event.player === "Alice"));
  const invasionRoot = bobInvasionAnswer.data.room.timeline.find((event) => event.type === "card" && event.action === "play" && event.card.kind === "BarbarianInvasion");
  const invasionSpearEvent = bobInvasionAnswer.data.room.timeline.find((event) => event.type === "cards" && event.cards.some((item) => item.id === "peach-invasion-one"));
  const groupContext = invasionSpearEvent.publicCardEffects?.[0]?.attackContext;
  assert.equal(invasionSpearEvent.playedAs, "attack", "the first group conversion persists the semantic Attack result");
  assert.equal(groupContext?.kind, "GROUP_RESPONSE");
  assert.equal(groupContext.providerId, alicePlayer.id);
  assert.equal(groupContext.semanticActorId, alicePlayer.id);
  assert.equal(groupContext.groupCardKind, "BarbarianInvasion");
  assert.equal(groupContext.rootEventId, invasionRoot.id);
  assert.equal(groupContext.rootResolutionId, invasionRoot.resolutionId);
  assert.equal(groupContext.interactionId, invasionGroup.interactionId);
  assert.equal(groupContext.rootFrameId, invasionGroup.groupFrameId);
  assert.deepEqual(groupContext.participantIds, invasionGroup.targetIds, "the public context preserves authoritative group order");
  assert.equal(groupContext.participantOrdinal, invasionGroup.targetIds.indexOf(alicePlayer.id) + 1);
  assert.equal(invasionSpearEvent.publicCardEffects[0].rootEventId, invasionRoot.id);
  assert.equal(invasionSpearEvent.publicCardEffects[0].rootResolutionId, invasionRoot.resolutionId);
  const groupSnapshotEffect = invasionAnswer.data.room.presentationSnapshot.publicCardEffects.find((effect) => effect.eventId === invasionSpearEvent.id);
  assert.deepEqual(groupSnapshotEffect?.cards.map((face) => face.id), ["peach-invasion-one", "dodge-invasion-two"]);
  assert.equal(groupSnapshotEffect?.interactionId, groupContext.interactionId);
  assert.equal(groupSnapshotEffect?.rootFrameId, groupContext.rootFrameId,
    "the shared viewer snapshot accepts the ordered group participants and exact causal frame");
  const bobInvasionSpearEvent = bobInvasionAnswer.data.room.timeline.find((event) => event.type === "cards" && event.cards.some((item) => item.id === "peach-invasion-bob-one"));
  assert.equal(bobInvasionSpearEvent.playedAs, "attack", "the second group conversion persists the semantic Attack result");
  assert.equal(bobInvasionSpearEvent.publicCardEffects?.[0]?.attackContext?.participantOrdinal, 2,
    "the second committed Serpent Spear response retains its true group seat ordinal");
  assert.equal(latestSerpentSpearGroupResponseEventId(
    bobInvasionAnswer.data.room.timeline,
    bobInvasionAnswer.data.room.presentationSnapshot.publicCardEffects,
    { interactionId: invasionGroup.interactionId, groupFrameId: invasionGroup.groupFrameId,
      rootEventId: invasionRoot.id, rootResolutionId: invasionRoot.resolutionId, participantIds: invasionGroup.targetIds },
  ), bobInvasionSpearEvent.id,
  "multiple genuine Serpent Spear responses resolve to the latest committed public frame owner");

  setEquipment(hostPlayer.id, { weapon: card("SerpentSpear", "trigrams-spear") });
  setEquipment(alicePlayer.id, { armor: card("EightTrigrams", "trigrams-spear-armor") });
  setHand(hostPlayer.id, [card("Peach", "trigrams-spear-cost-1"), card("Dodge", "trigrams-spear-cost-2")], 4, 4);
  setHand(alicePlayer.id, [], 3, 4); setDeck(game.code, [{ ...card("Peach", "trigrams-spear-judgement"), suit: "♥", rank: "7" }]); setTurn(game.code, hostPlayer.seat);
  const spearTrigrams = await requestAndSettle("serpent_spear_attack", { code: game.code, token: host.token, cardIds: ["peach-trigrams-spear-cost-1", "dodge-trigrams-spear-cost-2"], targetId: alicePlayer.id });
  assert.equal(spearTrigrams.status, 200); assert.equal(spearTrigrams.data.room.pendingAttack?.actorId, alicePlayer.id, "Serpent Spear opens the defender's Dodge response");
  const spearJudgement = await requestAndSettle("respond", { code: game.code, token: alice.token });
  assert.equal(spearJudgement.status, 200); assert.equal(spearJudgement.data.room.players.find((player) => player.id === alicePlayer.id).hp, 3, "red Eight Trigrams judgement blocks a Serpent Spear Attack");


});

test("Rock Cleaving Axe grants range 3 and can discard any two cards after Dodge to force damage", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice, bob] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice"); const bobPlayer = game.room.players.find((player) => player.name === "Bob");
  assert.ok(hostPlayer && alicePlayer && bobPlayer);

  setHand(hostPlayer.id, [card("RockCleavingAxe", "equip")], 4, 5); setTurn(game.code, hostPlayer.seat);
  const equipped = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "rockcleavingaxe-equip" });
  const publicHost = equipped.data.room.players.find((player) => player.id === hostPlayer.id);
  assert.equal(publicHost.equipmentCards[0].kind, "RockCleavingAxe"); assert.equal(publicHost.attackRange, 3);
  assert.equal(equipped.data.room.players.find((player) => player.id === bobPlayer.id).distance, 2);

  setHand(hostPlayer.id, [card("Attack", "axe-skip"), card("Peach", "axe-skip-one")], 4, 5); setHand(alicePlayer.id, [card("Dodge", "axe-skip")], 4); setTurn(game.code, hostPlayer.seat);
  const dodgePrompt = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-axe-skip", targetId: alicePlayer.id });
  assert.equal(dodgePrompt.status, 200); assert.equal(dodgePrompt.data.room.pendingAttack.deadline, 0, "Dodge waits for the visible-decision timer");
  const skippedPrompt = await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: "dodge-axe-skip" });
  assert.equal(skippedPrompt.data.room.currentAction.kind, "trigger"); assert.equal(skippedPrompt.data.room.actionPlayerId, hostPlayer.id);
  assert.equal(skippedPrompt.data.room.currentAction.deadline, 0, "Rock Cleaving Axe waits for the visible-decision timer after Dodge");
  assert.equal((await requestAndSettle("trigger", { code: game.code, token: bob.token, cardIds: ["peach-axe-skip-one", "rockcleavingaxe-equip"] })).status, 409, "only the attacker owns the Axe decision");
  assert.equal((await requestAndSettle("trigger", { code: game.code, token: host.token, cardIds: ["peach-axe-skip-one", "peach-axe-skip-one"] })).status, 409, "the same card cannot pay both costs");
  const timed = await requestAndSettle("start_response_timer", { code: game.code, token: host.token }); assert.ok(timed.data.room.currentAction.deadline - Date.now() > 25_000, "the visible Axe prompt arms its human response deadline");
  const repeatedAxeTimer = await requestAndSettle("start_response_timer", { code: game.code, token: host.token }); assert.equal(repeatedAxeTimer.data.room.currentAction.deadline, timed.data.room.currentAction.deadline, "repeated Axe timer starts preserve the original deadline");
  const skipped = await requestAndSettle("decline_trigger", { code: game.code, token: host.token });
  assert.equal(skipped.status, 200); assert.equal(skipped.data.room.phase, "play-struck"); assert.equal(skipped.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4);

  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(alicePlayer.id)}`);
  setHand(hostPlayer.id, [card("Attack", "axe-force"), card("Peach", "axe-cost")], 4, 5); setHand(alicePlayer.id, [], 2); setEquipment(alicePlayer.id, { armor: card("EightTrigrams", "axe-eight-trigrams") }); setEquipment(hostPlayer.id, { weapon: card("RockCleavingAxe", "cost") }); setDeck(game.code, [{ ...card("Peach", "axe-eight-trigrams-judgement"), suit: "♥", rank: "2" }]); setTurn(game.code, hostPlayer.seat);
  assert.equal((await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-axe-force", targetId: alicePlayer.id })).status, 200);
  const forcePrompt = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "eight_trigrams_dodge" });
  assert.equal(forcePrompt.data.room.currentAction.kind, "trigger");
  const savedDodgeContinuation = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(savedDodgeContinuation.continuation.originalAttackCards.map((saved) => saved.id), ["attack-axe-force"], "a successful Eight Trigrams Dodge retains the exact original Attack material");
  const axeTrigger = await state(game.code, host.token);
  assert.equal(axeTrigger.data.currentAction.kind, "trigger"); assert.equal(axeTrigger.data.currentAction.triggerOptions[0].effectId, "rock_cleaving_axe_attack_dodged");
  const forced = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "rock_cleaving_axe_attack_dodged", cardIds: ["peach-axe-cost", "rockcleavingaxe-cost"] });
  assert.equal(forced.status, 200); assert.equal(forced.data.room.players.find((player) => player.id === alicePlayer.id).hp, 1);
  const caoDamageView = await state(game.code, alice.token);
  assert.equal(caoDamageView.data.currentAction.triggerEvent, "damage_suffered", "forced damage opens Cao Cao's ordinary post-damage choice after equipment loss resolves");
  assert.ok(caoDamageView.data.currentAction.triggerOptions?.some((option) => option.effectId === "cao_cao_jianxiong"), "the damage-causing Attack is eligible for Treachery after the Axe itself is lost");
  const resumedDamage = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(resumedDamage.continuation.damageCards.map((saved) => saved.id), ["attack-axe-force"], "the equipment-loss resume preserves the original Attack identity");
  assert.equal(forced.data.room.players.find((player) => player.id === hostPlayer.id).equipmentCards.length, 0, "the Axe itself may be one of the two discarded cards");
  assert.ok(discardIds(game.code).includes("peach-axe-cost")); assert.ok(discardIds(game.code).includes("rockcleavingaxe-cost"));
  const axeCostEvent = forced.data.room.timeline.find((event) => event.type === "cards" && event.message?.includes("Rock Cleaving Axe"));
  assert.deepEqual(axeCostEvent.cards.map((item) => item.id), ["peach-axe-cost", "rockcleavingaxe-cost"]);
  const axeEffect = axeCostEvent.publicCardEffects?.[0];
  assert.equal(axeEffect?.effectId, "rock_cleaving_axe_attack_dodged");
  assert.equal(axeEffect?.effectClass, "COST", "the grouped play event remains semantically a payment");
  assert.equal(axeEffect?.activationOwnerId, hostPlayer.id);
  assert.deepEqual(axeEffect?.materials, [
    { cardId: "peach-axe-cost", ownerId: hostPlayer.id, fromZone: "HAND", toZone: "DISCARD" },
    { cardId: "rockcleavingaxe-cost", ownerId: hostPlayer.id, fromZone: "EQUIPMENT", toZone: "DISCARD" },
  ]);
  assert.equal(axeEffect?.rootEventId, forced.data.room.timeline.find((event) => event.type === "card" && event.card.id === "attack-axe-force")?.id);
  const forcedDamage = forced.data.room.timeline.find((event) => event.publicFact?.category === "DAMAGE_APPLIED"
    && event.publicFact?.committedOutcome?.changes?.some((change) => change.kind === "DAMAGE_APPLIED" && change.playerId === alicePlayer.id));
  assert.ok(forcedDamage, "forced damage keeps the originating Attack's committed public damage fact through equipment loss");
  assert.equal(forcedDamage.publicFact.committedOutcome.source.label, "Attack",
    "the Axe modifier does not replace the actual Attack source in public H4");
  const snapshot = forced.data.room.presentationSnapshot;
  const axePublicFacts = uniquePublicH4Facts([
    ...(snapshot.publicEventFacts ?? []), ...(snapshot.retainedPublicEventFacts ?? []),
  ]);
  const axeSettlement = normalizePublicDiscardSettlements({
    timeline: forced.data.room.timeline,
    publicCardEffects: snapshot.publicCardEffects ?? [],
    dismantleSettlements: forced.data.room.presentationV2.dismantleSettlements,
    publicEventFacts: axePublicFacts,
  }).find((settlement) => settlement.eventId === axeCostEvent.id && settlement.presentation === "eligible");
  assert.ok(axeSettlement, "the mixed Hand/Equipment Axe cost has one canonical discard settlement");
  const axeCanonicalCopy = publicDiscardSettlementCopyForFacts({
    settlement: axeSettlement, players: forced.data.room.players, publicEventFacts: axePublicFacts,
  });
  assert.ok(axeCanonicalCopy, "the committed Axe cost has a shared canonical copy");
  assert.deepEqual(axeCanonicalCopy.cards?.map(({ id }) => id), axeCostEvent.cards.map(({ id }) => id),
    "the canonical copy preserves both real mixed-zone Axe cost faces in server order");
  const forcedNarration = derivePublicInteractionNarration({
    snapshot, players: forced.data.room.players,
    rootEventId: forcedDamage.publicFact.rootEventId,
    interactionId: forcedDamage.publicFact.committedIdentity.interactionId,
    rootFrameId: forcedDamage.publicFact.committedIdentity.rootFrameId,
    eventId: forcedDamage.id,
  });
  assert.equal(forcedNarration?.headline, "Host dealt 1 damage to Alice with [Attack].");
  const skippedTreachery = await requestAndSettle("decline_trigger", { code: game.code, token: alice.token });
  assert.equal(skippedTreachery.status, 200); assert.equal(skippedTreachery.data.room.phase, "play-struck");
  assert.ok(discardIds(game.code).includes("attack-axe-force"), "skipping Treachery leaves the original Attack in Discard");
  assert.equal(skippedTreachery.data.room.myHand.some((held) => held.id === "attack-axe-force"), false, "Skip does not transfer any damage material");

});

test("Rock Cleaving Axe damage lets Cao Cao obtain the original Attack after a physical Dodge", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice] = game.members;
  const source = game.room.players.find((player) => player.name === "Host"); const cao = game.room.players.find((player) => player.name === "Alice");
  assert.ok(source && cao);
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(cao.id)}`);
  const attack = card("Attack", "axe-jianxiong-attack"); const dodge = card("Dodge", "axe-jianxiong-dodge");
  const peach = card("Peach", "axe-jianxiong-rescue"); const costOne = card("Peach", "axe-jianxiong-cost-one"); const costTwo = card("Dodge", "axe-jianxiong-cost-two");
  setEquipment(source.id, { weapon: card("RockCleavingAxe", "axe-jianxiong-weapon") });
  setEquipment(cao.id, {}); setHand(source.id, [attack, costOne, costTwo], 4, 4); setHand(cao.id, [dodge, peach], 1, 4); setTurn(game.code, source.seat);

  const opened = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: attack.id, targetId: cao.id });
  assert.equal(opened.status, 200);
  const dodged = await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: dodge.id });
  assert.equal(dodged.status, 200); assert.equal(dodged.data.room.currentAction.kind, "trigger");
  const saved = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(saved.continuation.originalAttackCards.map((held) => held.id), [attack.id], "the persisted Axe decision names the committed Attack, never the Dodge");

  const forced = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "rock_cleaving_axe_attack_dodged", cardIds: [costOne.id, costTwo.id] });
  assert.equal(forced.status, 200);
  const dyingView = await state(game.code, alice.token);
  assert.equal(dyingView.data.currentAction.kind, "dying", "the one-point Axe damage enters the real Peach rescue flow");
  const dyingPending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(dyingPending.continuation.dying.resumeTrigger?.damageCards?.map((held) => held.id), [attack.id], "the shared Dying continuation retains the original Attack material");
  assert.equal((await request("skip_rescue", { code: game.code, token: host.token, windowId: dyingPending.windowId })).status, 200, "the earlier seat passes the shared rescue window");
  const rescued = await requestAndSettle("give_peach", { code: game.code, token: alice.token, cardId: peach.id, windowId: dyingPending.windowId });
  assert.equal(rescued.status, 200); assert.equal(rescued.data.room.players.find((player) => player.id === cao.id).hp, 1);
  const caoView = await state(game.code, alice.token);
  assert.equal(caoView.data.currentAction.triggerEvent, "damage_suffered", "a surviving Cao Cao resumes the ordinary post-damage choice after Peach rescue");
  assert.ok(caoView.data.currentAction.triggerOptions.some((option) => option.effectId === "cao_cao_jianxiong"));
  assert.deepEqual(JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`)).continuation.damageCards.map((held) => held.id), [attack.id], "the direct forced-damage path preserves the original Attack material through rescue");
  const gained = await requestAndSettle("trigger", { code: game.code, token: alice.token, providerId: "cao_cao_jianxiong" });
  assert.equal(gained.status, 200); assert.equal(gained.data.room.players.find((player) => player.id === cao.id).hp, 1);
  assert.deepEqual(gained.data.room.myHand.filter((held) => held.id === attack.id).map((held) => held.id), [attack.id], "Treachery gains the actual Attack exactly once");
  assert.ok(discardIds(game.code).includes(dodge.id)); assert.ok(discardIds(game.code).includes(costOne.id)); assert.ok(discardIds(game.code).includes(costTwo.id));
  assert.equal(discardIds(game.code).includes(attack.id), false, "the gained Attack leaves Discard exactly once");
  assert.equal(roomCardCount(game.code, attack.id), 1); assert.equal(roomCardCount(game.code, dodge.id), 1);
  const observer = (await state(game.code, game.members[2].token)).data;
  assert.equal(observer.timeline.some((event) => event.privateHandTransfer?.recipientId === cao.id), false, "other viewers do not receive Cao Cao's private Hand transfer");
});

test("Serpent Spear Attack keeps its two physical materials as Cao Cao's damage cards", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice] = game.members;
  const source = game.room.players.find((player) => player.name === "Host"); const cao = game.room.players.find((player) => player.name === "Alice");
  assert.ok(source && cao);
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(cao.id)}`);
  const materialOne = card("Peach", "serpent-jianxiong-material-one"); const materialTwo = card("Dodge", "serpent-jianxiong-material-two");
  setEquipment(source.id, { weapon: card("SerpentSpear", "serpent-jianxiong-weapon") });
  setEquipment(cao.id, {}); setHand(source.id, [materialOne, materialTwo], 4, 4); setHand(cao.id, [], 4, 4); setTurn(game.code, source.seat);
  const opened = await requestAndSettle("serpent_spear_attack", { code: game.code, token: host.token, cardIds: [materialOne.id, materialTwo.id], targetId: cao.id });
  assert.equal(opened.status, 200); assert.equal(opened.data.room.currentAction.triggerEvent, "damage_suffered");
  const caoDamageView = await state(game.code, alice.token);
  assert.ok(caoDamageView.data.currentAction.triggerOptions.some((option) => option.effectId === "cao_cao_jianxiong"), "the damage owner receives the viewer-private Treachery option");
  assert.deepEqual(JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`)).continuation.damageCards.map((held) => held.id), [materialOne.id, materialTwo.id]);
  const gained = await requestAndSettle("trigger", { code: game.code, token: alice.token, providerId: "cao_cao_jianxiong" });
  assert.equal(gained.status, 200);
  assert.deepEqual(gained.data.room.myHand.map((held) => held.id).filter((id) => id === materialOne.id || id === materialTwo.id), [materialOne.id, materialTwo.id], "Treachery obtains the two real conversion materials, with no synthetic Attack card");
  assert.equal(roomCardCount(game.code, materialOne.id), 1); assert.equal(roomCardCount(game.code, materialTwo.id), 1);
});

test("Sky Piercing Halberd expands a last-hand Attack to up to three ordered Dodge responses", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice, bob, carol] = game.members;
  const [hostPlayer, alicePlayer, bobPlayer, carolPlayer] = game.room.players;
  setHand(hostPlayer.id, [card("SkyPiercingHalberd", "equip")], 4, 4); setTurn(game.code, hostPlayer.seat);
  const equipped = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "skypiercinghalberd-equip" });
  assert.equal(equipped.status, 200); assert.equal(equipped.data.room.players.find((player) => player.id === hostPlayer.id).attackRange, 4);

  setHand(hostPlayer.id, [card("Attack", "last")], 4, 4); setHand(alicePlayer.id, [card("Dodge", "alice")], 4, 4); setHand(bobPlayer.id, [], 4, 4); setHand(carolPlayer.id, [card("Dodge", "carol")], 4, 4); setTurn(game.code, hostPlayer.seat);
  const launched = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-last", targetIds: [alicePlayer.id, bobPlayer.id, carolPlayer.id] });
  assert.equal(launched.status, 200); assert.equal(launched.data.room.pendingGroup.cardKind, "SkyPiercingHalberdAttack"); assert.equal(launched.data.room.currentAction.actorId, alicePlayer.id); assert.equal(launched.data.room.currentAction.deadline, 0, "the human Halberd response waits for the visible-decision timer");
  assert.deepEqual(launched.data.room.causalEnvelope.frames[0].origin.originalTargetIds, [alicePlayer.id, bobPlayer.id, carolPlayer.id]);
  assert.deepEqual(launched.data.room.causalEnvelope.frames[0].current.currentTargetIds, [alicePlayer.id]);
  assert.deepEqual(launched.data.room.presentationV2.groupResolution.targetIds, [alicePlayer.id, bobPlayer.id, carolPlayer.id]);
  assert.equal(launched.data.room.presentationV2.groupResolution.resolutionSemantics, "ORDERED");
  const halberdAttack = launched.data.room.timeline.find((event) => event.type === "card" && event.card?.id === "attack-last");
  assert.deepEqual(halberdAttack.publicCardEffects?.[0]?.targetIds, [alicePlayer.id, bobPlayer.id, carolPlayer.id]);
  assert.equal(halberdAttack.publicCardEffects?.[0]?.effectId, "sky_piercing_halberd_attack");
  assert.equal(halberdAttack.publicCardEffects?.[0]?.activationOwnerId, hostPlayer.id);
  assert.equal(launched.data.room.presentationV2.groupResolution.currentParticipantId, alicePlayer.id);
  assert.deepEqual(launched.data.room.presentationV2.groupResolution.participantProgress, [
    { playerId: alicePlayer.id, order: 1, status: "CURRENT" },
    { playerId: bobPlayer.id, order: 2, status: "PENDING" },
    { playerId: carolPlayer.id, order: 3, status: "PENDING" },
  ]);
  assert.equal(launched.data.room.presentationSnapshot.groupParticipantProgress.resolutionSemantics, "ORDERED");
  const rootEvent = launched.data.room.timeline.find((event) => event.type === "card" && event.action === "play" && event.card?.id === "attack-last");
  const orderedAttackRoot = launched.data.room.presentationV2.groupResolution.orderedAttackRoot;
  assert.ok(rootEvent, "the public physical Attack event exists for the server-held root card");
  assert.deepEqual(orderedAttackRoot, {
    semantics: "PROVEN",
    relation: "ORDERED_ATTACK_ROOT",
    resolutionSemantics: "ORDERED",
    interactionId: launched.data.room.causalEnvelope.interactionId,
    groupFrameId: launched.data.room.causalEnvelope.frames[0].frameId,
    rootEventId: rootEvent.id,
    rootEventResolutionId: rootEvent.resolutionId,
    rootCardId: "attack-last",
    sourceId: hostPlayer.id,
    cardKind: "Attack",
    physicalCardKind: "Attack",
    targetIds: [alicePlayer.id, bobPlayer.id, carolPlayer.id],
  });
  assert.deepEqual(launched.data.room.presentationSnapshot.groupParticipantProgress.orderedAttackRoot, orderedAttackRoot);
  assert.deepEqual(discardIds(game.code), [], "the final-hand Attack remains held until every Halberd target has resolved");
  const aliceDodge = await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: "dodge-alice" });
  assert.equal(aliceDodge.status, 200); assert.equal(aliceDodge.data.room.currentAction.actorId, carolPlayer.id, "the target without Dodge takes damage immediately and the next eligible seat becomes active");
  assert.deepEqual(aliceDodge.data.room.causalEnvelope.frames[0].origin.originalTargetIds, [alicePlayer.id, bobPlayer.id, carolPlayer.id]);
  assert.deepEqual(aliceDodge.data.room.causalEnvelope.frames[0].current.currentTargetIds, [carolPlayer.id]);
  assert.equal(aliceDodge.data.room.presentationV2.groupResolution.currentParticipantId, carolPlayer.id);
  assert.deepEqual(aliceDodge.data.room.presentationSnapshot.groupParticipantProgress.participants, [
    { playerId: alicePlayer.id, order: 1, status: "RESOLVED" },
    { playerId: bobPlayer.id, order: 2, status: "RESOLVED" },
    { playerId: carolPlayer.id, order: 3, status: "CURRENT" },
  ]);
  assert.deepEqual(aliceDodge.data.room.presentationSnapshot.groupParticipantProgress.orderedAttackRoot, orderedAttackRoot, "ordered target progress stays linked to the same public root after participant advance");
  const observerProgress = (await state(game.code, alice.token)).data.presentationSnapshot.groupParticipantProgress;
  assert.deepEqual(observerProgress, aliceDodge.data.room.presentationSnapshot.groupParticipantProgress, "ordered public progress is viewer-equal");
  const bobDamage = { status: 200, data: { room: (await state(game.code, bob.token)).data } };
  assert.equal(bobDamage.status, 200); assert.equal(bobDamage.data.room.currentAction.actorId, carolPlayer.id); assert.equal(bobDamage.data.room.players.find((player) => player.id === bobPlayer.id).hp, 3);
  const carolDodge = await requestAndSettle("respond", { code: game.code, token: carol.token, cardId: "dodge-carol" });
  assert.equal(carolDodge.status, 200); assert.equal(carolDodge.data.room.phase, "play-struck");
  assert.ok(carolDodge.data.room.log.some((entry) => /Sky Piercing Halberd Attack finishes resolving/.test(entry)));
  assert.deepEqual(discardIds(game.code), ["attack-last", "dodge-alice", "dodge-carol"], "the Attack and every Dodge discard together after the sequence finishes");

  setHand(hostPlayer.id, [card("Attack", "not-last"), card("Peach", "kept")], 4, 4); setTurn(game.code, hostPlayer.seat);
  const rejected = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-not-last", targetIds: [alicePlayer.id, bobPlayer.id] });
  assert.equal(rejected.status, 400, "the Halberd cannot expand an Attack unless it was the final hand card");


});

test("Sky Piercing Halberd keeps ORDERED progress through child Dying and resumes the next target", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [sourceMember, firstMember, secondMember, thirdMember] = game.members;
  const [source, first, second, third] = game.room.players;
  const attack = card("Attack", "halberd-ordered-dying-attack");
  const firstPeach = card("Peach", "halberd-ordered-dying-first-peach");
  const secondPeach = card("Peach", "halberd-ordered-dying-second-peach");
  const thirdPeach = card("Peach", "halberd-ordered-dying-third-peach");
  setHand(source.id, [attack], 4, 4);
  setHand(first.id, [firstPeach], 1, 4);
  setHand(second.id, [secondPeach], 4, 4);
  setHand(third.id, [thirdPeach], 4, 4);
  setEquipment(source.id, { weapon: card("SkyPiercingHalberd", "halberd-ordered-dying-weapon") });
  setTurn(game.code, source.seat, "play");

  const launched = await requestAndSettle("play_card", { code: game.code, token: sourceMember.token, cardId: attack.id, targetIds: [first.id, second.id, third.id], preserveResponse: true });
  assert.equal(launched.status, 200, JSON.stringify(launched.data));
  assert.equal(launched.data.room.presentationV2.groupResolution.resolutionSemantics, "ORDERED");
  assert.deepEqual(launched.data.room.presentationV2.groupResolution.targetIds, [first.id, second.id, third.id]);

  const failedResponse = await requestAndSettle("decline_response", { code: game.code, token: firstMember.token });
  assert.equal(failedResponse.status, 200, JSON.stringify(failedResponse.data));
  assert.equal(failedResponse.data.room.phase, "dying");
  const dyingView = (await state(game.code, sourceMember.token)).data;
  assert.equal(dyingView.currentAction.kind, "dying");
  assert.deepEqual(dyingView.presentationV2.groupResolution.participantProgress, [
    { playerId: first.id, order: 1, status: "PAUSED" },
    { playerId: second.id, order: 2, status: "PENDING" },
    { playerId: third.id, order: 3, status: "PENDING" },
  ]);
  assert.equal(dyingView.presentationV2.groupResolution.resolutionSemantics, "ORDERED");
  assert.equal(dyingView.presentationSnapshot.groupParticipantProgress.resolutionSemantics, "ORDERED");
  const dyingRootProof = dyingView.presentationSnapshot.groupParticipantProgress.orderedAttackRoot;
  assert.equal(dyingRootProof.rootCardId, attack.id);
  assert.deepEqual(dyingRootProof.targetIds, [first.id, second.id, third.id]);
  const dyingObserver = (await state(game.code, thirdMember.token)).data;
  assert.deepEqual(dyingObserver.presentationSnapshot.groupParticipantProgress.orderedAttackRoot, dyingRootProof, "the child-Dying root link is public and viewer-equal");

  const dyingPending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal(dyingPending.kind, "shared_response_window");
  const dyingActorId = first.id;
  const dyingActorIndex = game.room.players.findIndex((player) => player.id === dyingActorId);
  const dyingActorMember = game.members[dyingActorIndex];
  const peachByPlayer = new Map([[first.id, firstPeach.id], [second.id, secondPeach.id], [third.id, thirdPeach.id]]);
  const peachId = peachByPlayer.get(dyingActorId);
  assert.ok(dyingActorMember && peachId, `expected a Peach-capable rescuer, got ${dyingActorId}`);
  for (const member of game.members.filter((member) => member.token !== dyingActorMember.token)) {
    const passed = await request("skip_rescue", { code: game.code, token: member.token, windowId: dyingPending.windowId });
    assert.equal(passed.status, 200, JSON.stringify(passed.data));
  }
  const rescued = await request("give_peach", { code: game.code, token: dyingActorMember.token, cardId: peachId, windowId: dyingPending.windowId });
  assert.equal(rescued.status, 200, JSON.stringify(rescued.data));
  assert.equal(rescued.data.room.currentAction.kind, "response");
  assert.equal(rescued.data.room.currentAction.actorId, second.id);
  assert.deepEqual(rescued.data.room.presentationSnapshot.groupParticipantProgress.participants, [
    { playerId: first.id, order: 1, status: "RESOLVED" },
    { playerId: second.id, order: 2, status: "CURRENT" },
    { playerId: third.id, order: 3, status: "PENDING" },
  ]);
  assert.equal(rescued.data.room.presentationSnapshot.groupParticipantProgress.resolutionSemantics, "ORDERED");
  const observer = (await state(game.code, thirdMember.token)).data;
  assert.deepEqual(observer.presentationSnapshot.groupParticipantProgress, rescued.data.room.presentationSnapshot.groupParticipantProgress);
});

test("Frost Sword prevents Attack damage only when its owner discards exactly two target cards", async () => {
  const game = await createHumanGame(); const [host, alice] = game.members; const [hostPlayer, alicePlayer] = game.room.players;
  setHand(hostPlayer.id, [card("FrostSword", "equip")], 4, 4); setTurn(game.code, hostPlayer.seat);
  const equipped = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "frostsword-equip" });
  assert.equal(equipped.status, 200); assert.equal(equipped.data.room.players.find((player) => player.id === hostPlayer.id).attackRange, 2);
  setHand(hostPlayer.id, [card("Attack", "attack")], 4, 4); setHand(alicePlayer.id, [card("Peach", "one"), card("Dodge", "two"), card("Peach", "three"), card("Attack", "four")], 4, 4); setEquipment(alicePlayer.id, { offensiveHorse: card("FerganaSteed", "frost-mount") }); setTurn(game.code, hostPlayer.seat);
  const attack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-attack", targetId: alicePlayer.id });
  assert.equal(attack.status, 200);
  const damage = await takeDamageIfPending(game.code, alice.token);
  assert.equal(damage.status, 200); assert.equal(damage.data.room.pendingFrostSword.actorId, hostPlayer.id);
  const frostTrigger = await state(game.code, host.token);
  assert.equal(frostTrigger.data.currentAction.kind, "trigger"); assert.equal(frostTrigger.data.currentAction.triggerOptions[0].effectId, "frost_sword_damage_about_to_apply");
  const frostSelection = frostTrigger.data.currentAction.triggerOptions.find((option) => option.effectId === "frost_sword_damage_about_to_apply")?.selection;
  const expectedFrostKeys = ["hand:0", "hand:1", "hand:2", "hand:3", "ferganasteed-frost-mount"];
  assert.deepEqual(frostSelection?.eligibleKeys, expectedFrostKeys, "Frost Sword projects every target Hand position");
  assert.equal(frostSelection?.min, 2); assert.equal(frostSelection?.max, 2, "the owner must choose exactly two target cards");
  assert.ok(!expectedFrostKeys.includes("peach-one"), "target Hand identities stay private to the target");
  const normalizedFrostTrigger = normalizeRoomData(frostTrigger.data);
  assert.deepEqual(normalizedFrostTrigger?.currentAction?.triggerOptions?.find((option) => option.effectId === "frost_sword_damage_about_to_apply")?.selection?.eligibleKeys, expectedFrostKeys, "room normalization preserves Frost Sword eligibility");
  const oneCardAttempt = await request("trigger", { code: game.code, token: host.token, providerId: "frost_sword_damage_about_to_apply", cardKeys: ["hand:0"] });
  assert.equal(oneCardAttempt.status, 409, "a single-card selection cannot prevent damage");
  assert.equal((await state(game.code, host.token)).data.currentAction.kind, "trigger", "invalid selection leaves the authoritative choice open");
  const frost = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "frost_sword_damage_about_to_apply", cardKeys: ["hand:0", "ferganasteed-frost-mount"] });
  assert.equal(frost.status, 200); assert.equal(frost.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4, "Frost Sword prevents the Attack damage"); assert.equal(frost.data.room.players.find((player) => player.id === alicePlayer.id).handCount, 3, "one Hand card and one Equipment card are discarded");
  assert.equal(discardIds(game.code).filter((id) => id === "peach-one").length, 1);
  assert.equal(discardIds(game.code).filter((id) => id === "ferganasteed-frost-mount").length, 1);
  const frostEvent = frost.data.room.timeline.find((event) => event.type === "cards" && event.cards.some((item) => item.id === "peach-one"));
  assert.equal(frostEvent.publicCardEffects?.[0]?.effectId, "frost_sword_damage_about_to_apply");
  assert.equal(frostEvent.publicCardEffects?.[0]?.activationOwnerId, hostPlayer.id);
  assert.deepEqual(frostEvent.publicCardEffects?.[0]?.materials, [
    { cardId: "peach-one", ownerId: alicePlayer.id, fromZone: "HAND", toZone: "DISCARD" },
    { cardId: "ferganasteed-frost-mount", ownerId: alicePlayer.id, fromZone: "EQUIPMENT", toZone: "DISCARD" },
  ]);
  assert.equal(frostEvent.publicFact?.rootEventId, attack.data.room.timeline.find((event) => event.type === "card" && event.card?.id === "attack-attack")?.id,
    "the Frost settlement stays linked to the committed Attack root");
  assert.deepEqual(frostEvent.publicFact?.committedOutcome?.changes, [
    { kind: "CARD_DISCARDED", playerId: alicePlayer.id, amount: 1, fromZone: "HAND", toZone: "DISCARD" },
    { kind: "CARD_DISCARDED", playerId: alicePlayer.id, amount: 1, fromZone: "EQUIPMENT", toZone: "DISCARD" },
  ], "the shared outcome contains only actual public discard counts and zones");
  const frostOutcome = assertPublicOutcomeHasH4Owner(frost.data.room, frostEvent.id);
  assert.equal(frostOutcome.narration.headline, `${hostPlayer.name} used [Frost Sword] to discard 2 cards from ${alicePlayer.name}.`);
  assert.deepEqual(frostOutcome.owner, { eventId: frostEvent.id, owner: "PublicInteractionAnnouncementLayer" });
  const frostNotices = frost.data.room.timeline.filter((event) => event.type === "message" && event.effectNotice
    && event.message.includes("Frost Sword"));
  assert.deepEqual(frostNotices, [],
    `a proven Frost discard owns the public result without a separate prevention notice: ${JSON.stringify(frostNotices.map(({ id, message, effectNotice, publicFact, resolutionId, actorId }) => ({ id, message, effectNotice, publicFact, resolutionId, actorId })))}`);
  assert.equal(frost.data.room.timeline.some((event) => event.type === "message"
    && /optional reaction to prevent damage/i.test(event.message)), false,
  "the committed discard event replaces prevention-led duplicate narration");

  setHand(hostPlayer.id, [card("Attack", "one-eligible-attack")], 4, 4); setHand(alicePlayer.id, [card("Peach", "one-eligible-target")], 4, 4); setEquipment(alicePlayer.id); setTurn(game.code, hostPlayer.seat);
  const oneEligibleAttack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-one-eligible-attack", targetId: alicePlayer.id });
  assert.equal(oneEligibleAttack.status, 200);
  const oneEligibleDamage = await takeDamageIfPending(game.code, alice.token);
  assert.equal(oneEligibleDamage.status, 200);
  assert.equal(oneEligibleDamage.data.room.pendingFrostSword, null, "one eligible target card cannot open Frost Sword");
  assert.equal(oneEligibleDamage.data.room.players.find((player) => player.id === alicePlayer.id).hp, 3, "normal Attack damage applies when two cards cannot be discarded");

  setHand(hostPlayer.id, [card("Attack", "judgement-only")], 4, 4); setHand(alicePlayer.id, [], 4, 4); setEquipment(alicePlayer.id); setJudgement(alicePlayer.id, [card("Lightning", "protected-zone")]); setTurn(game.code, hostPlayer.seat);
  const judgementOnlyAttack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-judgement-only", targetId: alicePlayer.id });
  assert.equal(judgementOnlyAttack.status, 200);
  const judgementOnlyDamage = await takeDamageIfPending(game.code, alice.token);
  assert.equal(judgementOnlyDamage.status, 200);
  assert.equal(judgementOnlyDamage.data.room.pendingFrostSword, null, "a Judgement Zone card alone cannot open Frost Sword's discard branch");
  assert.equal(judgementOnlyDamage.data.room.players.find((player) => player.id === alicePlayer.id).hp, 3, "Attack damage is dealt when only a Judgement card is present");


});

test("declining Kirin Bow keeps every Mount and continues Attack damage", async () => {
  const game = await createHumanGame(); const [host, alice] = game.members; const [hostPlayer, alicePlayer] = game.room.players;
  setEquipment(hostPlayer.id, { weapon: card("KirinBow", "skip-bow") }); setHand(hostPlayer.id, [card("Attack", "skip-attack", "♥")], 4, 4);
  setEquipment(alicePlayer.id, { offensiveHorse: card("FerganaSteed", "skip-offensive"), defensiveHorse: card("Shadowrunner", "skip-defensive"), armor: card("NioShield", "skip-armor") });
  setHand(alicePlayer.id, [card("Peach", "skip-hidden")], 4, 4); setTurn(game.code, hostPlayer.seat);
  const attack = await request("play_card", { code: game.code, token: host.token, cardId: "attack-skip-attack", targetId: alicePlayer.id });
  assert.equal(attack.status, 200);
  const responsePassed = await requestAndSettle("decline_response", { code: game.code, token: alice.token });
  assert.equal(responsePassed.status, 200, JSON.stringify(responsePassed.data));
  const trigger = await state(game.code, host.token);
  assert.equal(trigger.data.currentAction.kind, "trigger");
  assert.equal(trigger.data.currentAction.actorId, hostPlayer.id);
  assert.equal(trigger.data.currentAction.triggerOptions[0].effectId, "kirin_bow_damage_about_to_apply");
  assert.ok(trigger.data.currentAction.legalActions.includes("decline_trigger"));

  const skipped = await requestAndSettle("decline_trigger", { code: game.code, token: host.token });
  assert.equal(skipped.status, 200, JSON.stringify(skipped.data));
  const target = skipped.data.room.players.find((player) => player.id === alicePlayer.id);
  assert.equal(target.hp, 3, "the original Attack damage proceeds after Skip");
  assert.deepEqual(target.equipmentCards.map((item) => item.id).sort(), ["ferganasteed-skip-offensive", "nioshield-skip-armor", "shadowrunner-skip-defensive"].sort(), "Skip discards no target Equipment");
  assert.equal(discardIds(game.code).some((id) => id === "ferganasteed-skip-offensive" || id === "shadowrunner-skip-defensive"), false);
});

test("Kirin Bow discards one damaged target Mount and then applies the Attack damage", async () => {
  const game = await createHumanGame(); const [host, alice] = game.members; const [hostPlayer, alicePlayer] = game.room.players;
  setEquipment(hostPlayer.id, { weapon: card("KirinBow", "bow") }); setHand(hostPlayer.id, [card("Attack", "attack")], 4, 4);
  setEquipment(alicePlayer.id, { offensiveHorse: card("FerganaSteed", "offensive"), defensiveHorse: card("Shadowrunner", "defensive") }); setHand(alicePlayer.id, [], 4, 4); setTurn(game.code, hostPlayer.seat);
  const attack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-attack", targetId: alicePlayer.id });
  assert.equal(attack.status, 200); const triggerDamage = await takeDamageIfPending(game.code, alice.token); assert.equal(triggerDamage.status, 200); const trigger = await state(game.code, host.token);
  assert.equal(trigger.status, 200); assert.equal(trigger.data.currentAction.kind, "trigger");
  assert.deepEqual(trigger.data.currentAction.triggerOptions[0].selection.eligibleKeys, ["ferganasteed-offensive", "shadowrunner-defensive"]);
  const readyAfterEventId = trigger.data.currentAction.presentation?.readyAfterEventId;
  const barrier = readyAfterEventId ? trigger.data.timeline.find((event) => event.id === readyAfterEventId) : null;
  assert.ok(!readyAfterEventId || barrier?.importance === "essential" && (barrier.type === "card" && barrier.card.kind === "Attack" || barrier.type === "cards" && barrier.cards.some((card) => card.kind === "Attack")), "Kirin Bow trigger barrier is the Attack card presentation or absent");
  const informationalDamageMessage = trigger.data.timeline.find((event) => event.type === "message" && /would damage/.test(event.message));
  assert.ok(informationalDamageMessage, "the informational damage message is present");
  assert.notEqual(readyAfterEventId, informationalDamageMessage?.id, "the informational damage message never blocks the Kirin Bow trigger");
  const resolved = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "kirin_bow_damage_about_to_apply", cardKeys: ["shadowrunner-defensive"] });
  assert.equal(resolved.status, 200); const target = resolved.data.room.players.find((player) => player.id === alicePlayer.id);
  assert.equal(target.hp, 3); assert.deepEqual(target.equipmentCards.map((item) => item.kind), ["FerganaSteed"]); assert.ok(discardIds(game.code).includes("shadowrunner-defensive"));
  const kirinEvent = resolved.data.room.timeline.find((event) => event.type === "cards" && event.cards.some((item) => item.id === "shadowrunner-defensive"));
  assert.deepEqual(kirinEvent.publicCardEffects?.[0]?.materials, [{ cardId: "shadowrunner-defensive", ownerId: alicePlayer.id, fromZone: "EQUIPMENT", toZone: "DISCARD" }]);
  assert.equal(kirinEvent.publicCardEffects?.[0]?.activationOwnerId, hostPlayer.id);
  assert.deepEqual(kirinEvent.publicCardEffects?.[0]?.source, {
    kind: "equipment", label: "Kirin Bow", providerId: "kirin_bow_damage_about_to_apply",
  }, "Kirin Bow discard keeps the proven equipment source, not the Attack damage source");
  assert.deepEqual(kirinEvent.publicZoneTransitions, [{
    semantics: "PROVEN", visibility: "PUBLIC", eventId: kirinEvent.id, sourceEventId: kirinEvent.id,
    rootEventId: attack.data.room.timeline.find((event) => event.type === "card" && event.card?.id === "attack-attack")?.id,
    physicalCardId: "shadowrunner-defensive",
    from: { zone: "EQUIPMENT", ownerId: alicePlayer.id, slot: "defensiveHorse" },
    to: { zone: "DISCARD", ownerId: null },
  }], "the real defensive Mount slot and causal Attack root are retained");
  assert.deepEqual(kirinEvent.publicFact?.committedOutcome?.changes, [
    { kind: "CARD_DISCARDED", playerId: alicePlayer.id, amount: 1, fromZone: "EQUIPMENT", toZone: "DISCARD" },
  ], "only the committed Mount discard is attributed to Kirin Bow");
  const observer = await state(game.code, alice.token);
  const observerKirin = observer.data.timeline.find((event) => event.id === kirinEvent.id);
  assert.deepEqual(observerKirin?.publicCardEffects?.[0]?.materials, kirinEvent.publicCardEffects[0].materials,
    "the material owner receives the same public physical-card proof as the attacker");
  assert.deepEqual(observerKirin?.publicFact?.committedOutcome?.changes, kirinEvent.publicFact.committedOutcome.changes,
    "the material owner receives the same committed discard outcome fact");

  const attackerFacts = [
    ...resolved.data.room.presentationSnapshot.publicEventFacts,
    ...(resolved.data.room.presentationSnapshot.retainedPublicEventFacts ?? []),
  ];
  const discardSettlement = normalizePublicDiscardSettlements({
    timeline: resolved.data.room.timeline,
    publicCardEffects: resolved.data.room.presentationSnapshot.publicCardEffects,
    dismantleSettlements: [],
    publicEventFacts: attackerFacts,
  }).find((settlement) => settlement.eventId === kirinEvent.id);
  assert.ok(discardSettlement, "the committed Kirin event becomes one shared discard settlement");
  const discardCopy = publicDiscardSettlementCopyForFacts({
    settlement: discardSettlement,
    players: resolved.data.room.players,
    publicEventFacts: attackerFacts,
  });
  assert.equal(discardCopy?.headline,
    `${hostPlayer.name} used [Kirin Bow] to discard ${alicePlayer.name}’s [A♠ Shadowrunner].`,
    "the Kirin H4 identifies the actual discarded Mount instead of attributing damage to the bow");
  assert.equal(discardCopy?.cards?.[0]?.id, "shadowrunner-defensive");

  const damageEvent = resolved.data.room.timeline.find((event) => event.publicFact?.committedOutcome?.changes
    ?.some((change) => change.kind === "DAMAGE_APPLIED" && change.playerId === alicePlayer.id));
  assert.ok(damageEvent, "the resumed Attack has its own committed damage event");
  const damageH4 = assertPublicOutcomeHasH4Owner(resolved.data.room, damageEvent.id);
  assert.equal(damageH4.fact.committedOutcome.source.label, "Attack");
  assert.equal(damageH4.narration.headline,
    `${hostPlayer.name} dealt 1 damage to ${alicePlayer.name} with [Attack].`,
    "the following damage H4 names Attack, not Kirin Bow");
  const combinedKirinH4 = derivePublicInteractionNarration({
    snapshot: resolved.data.room.presentationSnapshot,
    players: resolved.data.room.players,
    rootEventId: damageH4.fact.rootEventId,
    interactionId: damageH4.fact.identity.interactionId,
    rootFrameId: damageH4.fact.identity.rootFrameId,
    eventId: damageEvent.id,
    liveKirinBowEffectEventId: kirinEvent.id,
  });
  assert.equal(combinedKirinH4?.headline,
    `${hostPlayer.name} used [Kirin Bow] to discard ${alicePlayer.name}’s [A♠ Shadowrunner] and dealt 1 damage to ${alicePlayer.name} with [Attack].`,
    "the still-live Kirin Frame owns the real discard and subsequent committed Attack damage together");

  const observerFacts = [
    ...observer.data.presentationSnapshot.publicEventFacts,
    ...(observer.data.presentationSnapshot.retainedPublicEventFacts ?? []),
  ];
  const observerDamageH4 = assertPublicOutcomeHasH4Owner(observer.data, damageEvent.id);
  assert.equal(observerDamageH4.narration.headline, damageH4.narration.headline,
    "the observer sees the identical committed Attack damage copy");
  const observerCombinedKirinH4 = derivePublicInteractionNarration({
    snapshot: observer.data.presentationSnapshot,
    players: observer.data.players,
    rootEventId: observerDamageH4.fact.rootEventId,
    interactionId: observerDamageH4.fact.identity.interactionId,
    rootFrameId: observerDamageH4.fact.identity.rootFrameId,
    eventId: damageEvent.id,
    liveKirinBowEffectEventId: kirinEvent.id,
  });
  assert.equal(observerCombinedKirinH4?.headline, combinedKirinH4?.headline,
    "all viewers receive the same combined Kirin and Attack result copy");
  const observerDiscardSettlement = normalizePublicDiscardSettlements({
    timeline: observer.data.timeline,
    publicCardEffects: observer.data.presentationSnapshot.publicCardEffects,
    dismantleSettlements: [],
    publicEventFacts: observerFacts,
  }).find((settlement) => settlement.eventId === kirinEvent.id);
  assert.ok(observerDiscardSettlement, "the observer receives the same public Kirin discard settlement");
  assert.equal(publicDiscardSettlementCopyForFacts({
    settlement: observerDiscardSettlement,
    players: observer.data.players,
    publicEventFacts: observerFacts,
  })?.headline, discardCopy?.headline, "all viewers share the same actual Mount H4");

});

test("Nio Shield occupies the Armor slot and prevents black Attack before Dodge or damage", async () => {
  const game = await createHumanGame(); const [host, alice] = game.members; const [hostPlayer, alicePlayer, bobPlayer] = game.room.players;
  setHand(alicePlayer.id, [card("NioShield", "equip")], 4, 4); setTurn(game.code, alicePlayer.seat);
  const equipped = await requestAndSettle("play_card", { code: game.code, token: alice.token, cardId: "nioshield-equip" });
  assert.equal(equipped.status, 200);
  assert.ok(equipped.data.room.players.find((player) => player.id === alicePlayer.id).equipmentCards.some((item) => item.kind === "NioShield"), "Nio Shield is visible in the target's Armor slot");

  setHand(hostPlayer.id, [card("Attack", "black")], 4, 4); setTurn(game.code, hostPlayer.seat);
  const blackAttack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-black", targetId: alicePlayer.id });
  assert.equal(blackAttack.status, 200);
  assert.equal(blackAttack.data.room.phase, "play-struck", "the black Attack finishes without opening a Dodge response");
  assert.equal(blackAttack.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4, "Nio Shield prevents the black Attack's damage");
  assert.ok(blackAttack.data.room.timeline.some((event) => event.type === "message" && event.effectNotice && /Nio Shield blocks .*black Attack/.test(event.message)), "Nio Shield shows an Effect Triggered notice when it blocks a black Attack");
  const preventionFact = blackAttack.data.room.presentationSnapshot.retainedPublicEvent;
  assert.equal(preventionFact?.category, "SKILL_USED");
  assert.equal(preventionFact?.actorId, alicePlayer.id);
  assert.equal(preventionFact?.outcomeLabel, "blocked the Attack");
  assert.equal(preventionFact?.label, "Nio Shield");
  const preventionNarration = derivePublicInteractionNarration({
    snapshot: blackAttack.data.room.presentationSnapshot,
    players: blackAttack.data.room.players,
    rootEventId: preventionFact.rootEventId,
    interactionId: preventionFact.identity.interactionId,
    rootFrameId: preventionFact.identity.rootFrameId,
    eventId: preventionFact.eventId,
  });
  assert.equal(preventionNarration?.headline, `${alicePlayer.name} used Nio Shield and blocked the Attack.`,
    "a committed zero-HP-loss prevention has a factual H4 and never claims damage was dealt");
  const preventionOwner = selectPublicH4AnnouncementOwner({ fact: preventionFact });
  assert.equal(preventionOwner?.eventId, preventionFact.eventId);
  assert.equal(preventionOwner?.owner, "PublicInteractionAnnouncementLayer");
  const preventionObserver = (await state(game.code, game.members[2].token)).data;
  const observerPreventionFact = preventionObserver.presentationSnapshot.retainedPublicEvent;
  const observerPreventionNarration = derivePublicInteractionNarration({
    snapshot: preventionObserver.presentationSnapshot,
    players: preventionObserver.players,
    rootEventId: observerPreventionFact.rootEventId,
    interactionId: observerPreventionFact.identity.interactionId,
    rootFrameId: observerPreventionFact.identity.rootFrameId,
    eventId: observerPreventionFact.eventId,
  });
  assert.equal(observerPreventionFact.eventId, preventionFact.eventId,
    "the observer retains the identical public prevention event");
  assert.equal(observerPreventionNarration?.headline, preventionNarration?.headline,
    "the observer sees the same prevention H4 without a guessed HP change");

  const redAttack = { ...card("Attack", "red"), suit: "♥" };
  setHand(hostPlayer.id, [redAttack], 4, 4); setTurn(game.code, hostPlayer.seat);
  const redPrompt = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: redAttack.id, targetId: alicePlayer.id });
  assert.equal(redPrompt.status, 200); assert.equal(redPrompt.data.room.pendingAttack, null, "red Attack damages an undefended player despite Nio Shield");
  const redDamage = await takeDamageIfPending(game.code, alice.token);
  assert.equal(redDamage.status, 200); assert.equal(redDamage.data.room.players.find((player) => player.id === alicePlayer.id).hp, 3, "Nio Shield does not prevent red Attack damage");

  setEquipment(hostPlayer.id, { weapon: card("SkyPiercingHalberd", "nio") }); setHand(hostPlayer.id, [card("Attack", "halberd-black")], 4, 4); setHand(bobPlayer.id, [], 4, 4); setTurn(game.code, hostPlayer.seat);
  const halberdAttack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-halberd-black", targetIds: [alicePlayer.id, bobPlayer.id] });
  assert.equal(halberdAttack.status, 200); assert.equal(halberdAttack.data.room.pendingGroup, null, "Nio Shield prevents its damage and the remaining target without Dodge takes damage immediately"); assert.equal(halberdAttack.data.room.players.find((player) => player.id === bobPlayer.id).hp, 3);
  assert.ok(halberdAttack.data.room.timeline.some((event) => event.type === "message" && event.effectNotice && /Nio Shield blocks .*black Attack/.test(event.message)), "Nio Shield shows an Effect Triggered notice for a Halberd black Attack");


});

test("Eight Trigrams offers optional red Judgement as Dodge and black Judgement fails", async () => {
  const game = await createHumanGame(); const [host, alice] = game.members; const [hostPlayer, alicePlayer] = game.room.players;
  setEquipment(alicePlayer.id, { armor: card("EightTrigrams", "armor") }); setHand(alicePlayer.id, [], 4, 4); setHand(hostPlayer.id, [card("Attack", "trigrams-red")], 4, 4);
  setDeck(game.code, [{ ...card("Peach", "judgement-red"), suit: "♥", rank: "7" }]); setTurn(game.code, hostPlayer.seat);
  const redAttack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-trigrams-red", targetId: alicePlayer.id });
  assert.equal(redAttack.status, 200); assert.equal(redAttack.data.room.pendingAttack.actorId, alicePlayer.id);
  const redView = await state(game.code, alice.token);
  assert.equal(redView.data.currentAction.requirement, "dodge");
  assert.ok(redView.data.currentAction.options.some((option) => option.providerId === "eight_trigrams_dodge"));
  const redResult = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "eight_trigrams_dodge" });
  assert.equal(redResult.status, 200); assert.equal(redResult.data.room.pendingAttack, null); assert.equal(redResult.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4);
  const redJudgementEvent = redResult.data.room.timeline.find((event) => event.type === "card" && event.card?.id === "peach-judgement-red");
  assert.deepEqual(redJudgementEvent.publicCardEffects?.[0], {
    semantics: "PROVEN", eventId: redJudgementEvent.id, effectId: "eight_trigrams_dodge", effectClass: "JUDGEMENT",
    activationOwnerId: alicePlayer.id,
    materials: [{ cardId: "peach-judgement-red", ownerId: null, fromZone: "DECK", toZone: "JUDGEMENT" }],
    targetId: alicePlayer.id,
    rootEventId: redResult.data.room.timeline.find((event) => event.type === "card" && event.card?.id === "attack-trigrams-red")?.id,
    rootResolutionId: redResult.data.room.timeline.find((event) => event.type === "card" && event.card?.id === "attack-trigrams-red")?.resolutionId,
    resultingCardKind: "Dodge", outcome: "JUDGEMENT_SUCCEEDED_AS_DODGE",
  }, "only the actual revealed red Judgement is proven as a Dodge");

  sql(`UPDATE players SET hero='xiahou-dun' WHERE id=${quote(alicePlayer.id)}`);
  setHand(hostPlayer.id, [card("Attack", "trigrams-black")], 4, 4); setDeck(game.code, [{ ...card("Peach", "judgement-black"), suit: "♣", rank: "8" }]); setTurn(game.code, hostPlayer.seat);
  const blackAttack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-trigrams-black", targetId: alicePlayer.id, preserveResponse: true });
  assert.equal(blackAttack.status, 200); const blackRoot = blackAttack.data.room.causalEnvelope; assert.ok(blackRoot);
  const blackResult = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "eight_trigrams_dodge", preserveResponse: true });
  assert.equal(blackResult.status, 200); assert.ok(blackResult.data.room.log.some((entry) => /Eight Trigrams Formation/.test(entry)));
  assert.equal(blackResult.data.room.currentAction.kind, "response");
  assert.equal(blackResult.data.room.currentAction.requirement, "dodge");
  assert.deepEqual(blackResult.data.room.currentAction.legalActions, ["decline_response"]);
  assert.equal(blackResult.data.room.currentAction.options.some((option) => option.providerId === "eight_trigrams_dodge"), false);
  assert.equal(blackResult.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4, "failed Judgement keeps the Dodge requirement open without applying Attack damage");
  assert.equal(blackResult.data.room.causalEnvelope.interactionId, blackRoot.interactionId, "failed Judgement damage stays in the Attack Interaction");
  assert.equal(blackResult.data.room.causalEnvelope.activeFrameId, blackRoot.activeFrameId, "failed Judgement damage stays in the Attack Frame");

  const blackDeclined = await requestAndSettle("decline_response", { code: game.code, token: alice.token });
  assert.equal(blackDeclined.status, 200, JSON.stringify(blackDeclined.data));
  assert.equal(blackDeclined.data.room.players.find((player) => player.id === alicePlayer.id).hp, 3, "Attack damage applies only after explicitly declining the still-open Dodge");
  assert.equal(blackDeclined.data.room.currentAction.kind, "trigger");
  assert.equal(blackDeclined.data.room.currentAction.triggerEvent, "damage_suffered");
  assert.equal(blackDeclined.data.room.causalEnvelope.interactionId, blackRoot.interactionId);
  assert.equal(blackDeclined.data.room.causalEnvelope.activeFrameId, blackRoot.activeFrameId);
  await requestAndSettle("decline_trigger", { code: game.code, token: alice.token });

  const simaMember = game.members.find((member) => member.name === "Bob"); const simaPlayer = game.room.players.find((player) => player.name === "Bob");
  assert.ok(simaMember && simaPlayer);
  sql(`UPDATE players SET hero='simayi' WHERE id=${quote(simaPlayer.id)}`);
  const originalBlack = { ...card("Peach", "trigrams-guicai-original"), suit: "♣", rank: "8" };
  const replacementRed = { ...card("Peach", "trigrams-guicai-replacement"), suit: "♥", rank: "Q" };
  setHand(simaPlayer.id, [replacementRed], 4, 4); setHand(hostPlayer.id, [card("Attack", "trigrams-guicai-attack")], 4, 4); setHand(alicePlayer.id, [], 4, 4); setTurn(game.code, hostPlayer.seat, "play");
  setDeck(game.code, [originalBlack]);
  const guicaiAttack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-trigrams-guicai-attack", targetId: alicePlayer.id });
  assert.equal(guicaiAttack.status, 200);
  const guicaiJudgement = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "eight_trigrams_dodge" });
  assert.equal(guicaiJudgement.status, 200, JSON.stringify(guicaiJudgement.data));
  assert.equal(guicaiJudgement.data.room.currentAction.triggerEvent, "judgement_revealed");
  assert.equal(guicaiJudgement.data.room.actionPlayerId, simaPlayer.id);
  const guicaiDodge = await requestAndSettle("trigger", { code: game.code, token: simaMember.token, providerId: "sima_yi_guicai", cardId: replacementRed.id });
  assert.equal(guicaiDodge.status, 200, JSON.stringify(guicaiDodge.data));
  assert.equal(guicaiDodge.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4, "a red Guicai replacement changes Eight Trigrams to a Dodge");
  assert.ok(discardIds(game.code).includes(originalBlack.id)); assert.ok(discardIds(game.code).includes(replacementRed.id));
  const replacedJudgement = guicaiDodge.data.room.timeline.find((event) => event.type === "card" && event.card?.id === replacementRed.id);
  const originalJudgementEvent = guicaiDodge.data.room.timeline.find((event) => event.type === "card" && event.card?.id === originalBlack.id);
  const guicaiProof = replacedJudgement.publicCardEffects?.find((proof) => proof.effectId === "sima_yi_guicai");
  const replacedEightProof = replacedJudgement.publicCardEffects?.find((proof) => proof.effectId === "eight_trigrams_dodge");
  assert.equal(guicaiProof?.activationOwnerId, simaPlayer.id);
  assert.deepEqual(guicaiProof?.materials, [{ cardId: replacementRed.id, ownerId: simaPlayer.id, fromZone: "HAND", toZone: "JUDGEMENT" }]);
  assert.ok(originalJudgementEvent, "the real original Judgement remains publicly visible in the resolved timeline");
  assert.equal(guicaiProof?.rootEventId, originalJudgementEvent.id,
    "Necromancy remains linked to the original revealed Judgement");
  assert.equal(guicaiProof?.rootResolutionId, originalJudgementEvent.resolutionId);
  assert.equal(replacedEightProof?.rootEventId, guicaiAttack.data.room.timeline.find((event) => event.type === "card" && event.card?.id === "attack-trigrams-guicai-attack")?.id,
    "the resulting Eight Trigrams proof remains linked to the actual Attack");
  assert.equal(replacedEightProof?.outcome, "JUDGEMENT_SUCCEEDED_AS_DODGE");

});

test("generic response executes Zhen Ji's black-card Dodge without a physical Dodge", async () => {
  const game = await createHumanGame(); const [host, alice] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  assert.ok(hostPlayer && alicePlayer);
  sql(`UPDATE players SET hero='zhen-ji' WHERE id=${quote(alicePlayer.id)}`);
  const blackPeach = { ...card("Peach", "qingguo"), suit: "♠" };
  setHand(hostPlayer.id, [card("Attack", "qingguo")], 4, 5); setHand(alicePlayer.id, [blackPeach], 4); setTurn(game.code, hostPlayer.seat);
  const attacked = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-qingguo", targetId: alicePlayer.id });
  assert.equal(attacked.status, 200);
  const aliceView = await state(game.code, alice.token);
  assert.ok(aliceView.data.currentAction.options.some((option) => option.providerId === "zhen_ji_black_card_dodge"));
  const resolved = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "zhen_ji_black_card_dodge", cardId: blackPeach.id });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4);
  const qingguoEvent = resolved.data.room.timeline.find((event) => event.type === "card" && event.card?.id === blackPeach.id);
  assert.equal(qingguoEvent.publicCardEffects?.[0]?.effectId, "zhen_ji_black_card_dodge");
  assert.deepEqual(qingguoEvent.publicCardEffects?.[0]?.materials, [{ cardId: blackPeach.id, ownerId: alicePlayer.id, fromZone: "HAND", toZone: "DISCARD" }]);
  assert.deepEqual(qingguoEvent.attackDodgeResponse && {
    responsePhysicalCardKind: qingguoEvent.attackDodgeResponse.responsePhysicalCardKind,
    responseConversionEffectId: qingguoEvent.attackDodgeResponse.responseConversionEffectId,
    responseActorId: qingguoEvent.attackDodgeResponse.responseActorId,
    targetId: qingguoEvent.attackDodgeResponse.targetId,
  }, {
    responsePhysicalCardKind: "Peach", responseConversionEffectId: "zhen_ji_black_card_dodge",
    responseActorId: alicePlayer.id, targetId: alicePlayer.id,
  }, "the exact server-authorized black card is linked to its Attack target as an Empress Dowager Dodge");
  const hostView = await state(game.code, host.token);
  assert.deepEqual(hostView.data.presentationSnapshot.attackDodgeResponses, resolved.data.room.presentationSnapshot.attackDodgeResponses,
    "the typed Empress Dowager Dodge relation is public and viewer-equal");
  assert.ok(hostView.data.presentationSnapshot.attackDodgeResponses?.length,
    JSON.stringify({ event: qingguoEvent, presentationV2: hostView.data.presentationV2, snapshot: hostView.data.presentationSnapshot }));
  assert.equal(hostView.data.presentationSnapshot.attackDodgeResponses[0].responsePhysicalCardKind, "Peach");
  assert.equal(hostView.data.presentationSnapshot.attackDodgeResponses[0].responseConversionEffectId, "zhen_ji_black_card_dodge");
  assert.ok(discardIds(game.code).includes(blackPeach.id));
});

test("Guan Yu uses a red hand card as Attack through the normal multiplayer pipeline", async () => {
  const game = await createHumanGame(); const [host, alice] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  assert.ok(hostPlayer && alicePlayer);
  sql(`UPDATE players SET hero='guan-yu' WHERE id=${quote(hostPlayer.id)}`);
  const redPeach = { ...card("Peach", "wusheng-red"), suit: "♥" };
  setHand(hostPlayer.id, [redPeach], 4, 4); setHand(alicePlayer.id, [card("Dodge", "wusheng-dodge")], 4, 4); setTurn(game.code, hostPlayer.seat);
  const playView = await state(game.code, host.token);
  assert.deepEqual(playView.data.currentAction.playPhaseActions, [{ cardId: redPeach.id, canPlayAs: "attack" }], "the acting Guan Yu receives the private Play Phase Attack projection");
  assert.equal((await state(game.code, alice.token)).data.currentAction.playPhaseActions, undefined, "other seats do not receive Guan Yu's private convertible-card projection");
  const played = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: redPeach.id, playAs: "attack", targetId: alicePlayer.id });
  assert.equal(played.status, 200);
  assert.equal(played.data.room.timeline.find((event) => event.type === "card" && event.card.id === redPeach.id)?.playedAs, "attack");
  const defender = await state(game.code, alice.token); const attacker = await state(game.code, host.token);
  assert.equal(defender.data.currentAction.kind, "response");
  assert.ok(defender.data.currentAction.options.some((option) => option.providerId === "card"));
  assert.equal(attacker.data.currentAction?.options?.length ?? 0, 0, "only the defender receives private response options");
  const dodge = card("Dodge", "wusheng-dodge");
  assert.equal((await requestAndSettle("respond", { code: game.code, token: host.token, providerId: "card", cardId: dodge.id })).status, 409);
  const blocked = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: dodge.id });
  assert.equal(blocked.status, 200); assert.equal(discardIds(game.code).filter((id) => id === redPeach.id).length, 1);
  assert.equal((await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: dodge.id })).status, 409, "duplicate response cannot consume either card twice");
});


const registerProtectedRuntimeTest = process.env.GAME_TEST_PROFILE === "bot-runtime" ? test : () => {};

function protectedDiagnostic(label, response) {
  return `${label}: http=${Number.isInteger(response?.status) ? response.status : "unavailable"}${typeof response?.data?.error === "string" ? ` error=${response.data.error}` : ""}`;
}

async function requestOnce(action, values, { drawEvidence = false } = {}) {
  const response = await fetch(`${baseUrl}/api/rooms`, { method: "POST", headers: { "content-type": "application/json",
    ...(drawEvidence ? { "x-wtk-test-canonical-draw-evidence": "1" } : {}) },
    body: JSON.stringify({ action, ...values }) });
  const text = await response.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { /* Keep diagnostics limited to status and parsed safe fields. */ } }
  return { status: response.status, data };
}

async function requestLocalCanonical(action, game, options = {}) {
  const response = await fetch(`${baseUrl}/__test/canonical`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, roomUuid: game.roomId, code: game.code, ...options }) });
  const text = await response.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { /* Local fixture diagnostics include status only. */ } }
  return { status: response.status, data };
}

async function credentialHash(token) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function createProtectedPlayGame(name, handsBySeat = {
  0: ["ZhugeCrossbow", "BlueSteelSword", "Attack", "Peach"],
  1: ["YinYangSwords", "FrostSword", "Peach", "Dodge"],
  2: ["GreenDragonBlade", "SerpentSpear", "Attack", "Dodge"],
  3: ["RockCleavingAxe", "SkyPiercingHalberd", "Attack", "Dodge"],
}, heroBySeat = {}) {
  const create = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: name }),
  });
  const created = await create.json();
  assert.equal(create.status, 201, protectedDiagnostic("protected Play fixture", create));
  const code = created.room.code;
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  const tokensByPlayer = new Map([[created.room.meId, created.token]]);
  const added = await request("add_test_players", { code, token: created.token, count: 3, name });
  assert.equal(added.status, 200, protectedDiagnostic("add protected Play Test seats", added));
  const enabled = await request("enable_test_room", { code, token: created.token });
  assert.equal(enabled.status, 200, protectedDiagnostic("enable protected Play Test Mode", enabled));
  const configured = await request("configure_test_hands", { code, token: created.token, presetId: "custom",
    handsBySeat, expectedRevision: 0 });
  assert.equal(configured.status, 200, protectedDiagnostic("configure the real protected Play hand", configured));
  for (const playerId of query(`SELECT id FROM players WHERE room_id=${quote(roomId)} AND seat >= 0`).split("\n")) {
    tokensByPlayer.set(playerId, created.token);
  }
  const started = await request("start", { code, token: created.token });
  assert.equal(started.status, 200, protectedDiagnostic("start protected Play room", started));
  const selected = new Set();
  for (let index = 0; index < 4; index += 1) {
    const actor = JSON.parse(query(`SELECT json_object('id',id,'seat',seat,'role',role,'options',hero_options_json) FROM players
      WHERE room_id=${quote(roomId)} AND seat >= 0 AND hero IS NULL
      ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END, seat, id LIMIT 1`));
    assert.ok(actor, "the protected game has a legal current Hero selector");
    const options = JSON.parse(actor.options);
    const preferredHeroes = actor.role === "Lord" ? ["cao-cao", "zhang-liao", "liu-bei", "guan-yu"]
      : ["zhang-liao", "liu-bei", "guan-yu", "zhang-fei", "zhao-yun", "gan-ning", "lü-meng", "huang-gai", "zhou-yu"];
    const requestedHero = typeof heroBySeat === "function" ? heroBySeat(actor, selected) : heroBySeat[actor.seat];
    const heroId = requestedHero ?? preferredHeroes.find((candidate) => options.some((hero) => hero.id === candidate) && !selected.has(candidate))
      ?? options.map((hero) => hero.id).find((candidate) => !selected.has(candidate));
    assert.equal(Boolean(heroId && options.some((hero) => hero.id === heroId) && !selected.has(heroId)), true, "the selected Hero is legal and unique");
    const chosen = await request("choose_hero", { code, token: tokensByPlayer.get(actor.id), heroId });
    assert.equal(chosen.status, 200, protectedDiagnostic("select protected Play Hero", chosen));
    selected.add(heroId);
  }
  return { code, roomId, tokensByPlayer };
}

async function startPlayPhase(game, label) {
  const lord = JSON.parse(query(`SELECT json_object('id',id,'seat',seat,'hp',hp,'hand',hand_json) FROM players
    WHERE room_id=${quote(game.roomId)} AND role='Lord'`));
  const hand = JSON.parse(lord.hand);
  const weaponKinds = new Set(["ZhugeCrossbow", "BlueSteelSword", "YinYangSwords", "FrostSword", "GreenDragonBlade",
    "SerpentSpear", "RockCleavingAxe", "SkyPiercingHalberd"]);
  const weapons = hand.filter((item) => weaponKinds.has(item.kind));
  const outgoing = weapons[0];
  const incoming = weapons[1];
  assert.ok(outgoing && incoming, `the protected test preset placed two real same-slot Equipment cards in the Lord's initial Hand (seat=${lord.seat}, cardCount=${hand.length}, equipmentCount=${weapons.length})`);
  const drawn = await requestOnce("draw", { code: game.code, token: game.tokensByPlayer.get(lord.id) });
  assert.equal(drawn.status, 200, protectedDiagnostic(`${label}: enter the Play Phase through the real Draw endpoint`, drawn));
  const equipped = await requestOnce("play_card", { code: game.code, token: game.tokensByPlayer.get(lord.id), cardId: outgoing.id });
  const diagnostics = equipped.status === 200 ? "" : `; canonical=${query(`SELECT operation_kind || ':' || state FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)} ORDER BY sequence DESC LIMIT 1`)}; control=${query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`)}; room=${query(`SELECT status || ':' || phase || ':' || turn_epoch || ':' || turn_seat FROM rooms WHERE id=${quote(game.roomId)}`)}; actor=${query(`SELECT controller_type || ':' || is_test_player || ':' || alive || ':' || seat || ':' || (token_hash=${quote(await credentialHash(game.tokensByPlayer.get(lord.id)))}) FROM players WHERE id=${quote(lord.id)}`)}; runtime=${query(`SELECT (SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(game.roomId)} AND status='claimed') || ':' || COALESCE((SELECT CASE WHEN lease_until > ${Date.now()} THEN 1 ELSE 0 END FROM bot_room_scheduler WHERE room_id=${quote(game.roomId)}),0)`)}`;
  assert.equal(equipped.status, 200, `${protectedDiagnostic(`${label}: establish the outgoing Equipment through the real play endpoint`, equipped)}${diagnostics}`);
  return { actor: lord, outgoing, incoming };
}

function protectedRows(roomId) {
  return JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role,'hp',hp,'maxHp',max_hp,
    'hand',hand_json,'equipment',equipment_json,'alive',alive)) FROM players
    WHERE room_id=${quote(roomId)} AND seat >= 0 ORDER BY seat`));
}

function protectedRoomState(roomId) {
  return query(`SELECT json_object('id',id,'code',code,'host',host_player_id,'status',status,'maxPlayers',max_players,
    'createdAt',created_at,'turnSeat',turn_seat,'turnEpoch',turn_epoch,'turnStartPublicSequence',turn_start_public_sequence,
    'phase',phase,'deck',deck_json,'discard',discard_json,'log',log_json,'pending',pending_json,
    'sharedResponseCommitId',shared_response_commit_id,'skillState',skill_state_json,'causalEnvelope',causal_envelope_json,
    'testRoom',test_room,'testPreset',test_hand_preset_json,'testHandRevision',test_hand_config_revision,
    'writeProtocol',write_protocol) FROM rooms WHERE id=${quote(roomId)}`);
}

function protectedPlayerState(roomId) {
  return query(`SELECT COALESCE(json_group_array(json_object('id',id,'roomId',room_id,'name',name,'tokenHash',token_hash,
    'seat',seat,'role',role,'ready',ready,'hero',hero,'hp',hp,'maxHp',max_hp,'heroOptions',hero_options_json,
    'hand',hand_json,'judgement',judgement_json,'equipment',equipment_json,'alive',alive,
    'isTestPlayer',is_test_player,'controllerType',controller_type,'controllerRequestId',controller_request_id,
    'connectedAt',connected_at)), '[]') FROM (SELECT id,room_id,name,token_hash,seat,role,ready,hero,hp,max_hp,
      hero_options_json,hand_json,judgement_json,equipment_json,alive,is_test_player,controller_type,
      controller_request_id,connected_at FROM players WHERE room_id=${quote(roomId)} ORDER BY seat,id)`);
}

function protectedCounters(roomId) {
  return query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`);
}

function protectedPermitState(roomId) {
  return query(`SELECT COALESCE(json_group_array(json_object('sequence', sequence, 'mutationId', mutation_id,
    'intentDigest', intent_digest, 'operationKind', operation_kind, 'state', state, 'effectId', effect_id,
    'reason', reason, 'committedS', committed_s, 'committedP', committed_p)), '[]')
    FROM (SELECT sequence, mutation_id, intent_digest, operation_kind, state, effect_id, reason, committed_s, committed_p
      FROM canonical_write_permit WHERE room_uuid=${quote(roomId)} ORDER BY sequence)`);
}

function protectedCompleteTableState(table, roomId) {
  const specification = {
    rooms: { where: `id=${quote(roomId)}`, order: "id" },
    players: { where: `room_id=${quote(roomId)}`, order: "seat,id" },
    canonical_room_control: { where: `room_uuid=${quote(roomId)}`, order: "room_uuid" },
    canonical_write_permit: { where: `room_uuid=${quote(roomId)}`, order: "sequence" },
  }[table];
  assert.ok(specification, "the snapshot uses only the protected W05 state tables");
  const columns = query(`SELECT name FROM pragma_table_info(${quote(table)}) ORDER BY cid`).split("\n").filter(Boolean);
  assert.ok(columns.length > 0, "the protected snapshot table has a declared schema");
  const projection = columns.flatMap((column) => [quote(column), `"${column}"`]).join(",");
  return query(`SELECT COALESCE(json_group_array(json(snapshot)), '[]') FROM (
    SELECT json_object(${projection}) AS snapshot FROM ${table} WHERE ${specification.where} ORDER BY ${specification.order}
  )`);
}

function protectedCardCount(roomId, cardId, zone) {
  if (zone === "hand") return Number(query(`SELECT COUNT(*) FROM players p, json_each(COALESCE(p.hand_json, '[]')) c
    WHERE p.room_id=${quote(roomId)} AND json_extract(c.value, '$.id')=${quote(cardId)}`));
  if (zone === "equipment") return Number(query(`SELECT COUNT(*) FROM players p, json_each(COALESCE(p.equipment_json, '{}')) c
    WHERE p.room_id=${quote(roomId)} AND json_extract(c.value, '$.id')=${quote(cardId)}`));
  if (zone === "discard") return Number(query(`SELECT COUNT(*) FROM rooms r, json_each(COALESCE(r.discard_json, '[]')) c
    WHERE r.id=${quote(roomId)} AND json_extract(c.value, '$.id')=${quote(cardId)}`));
  throw new Error("unsupported W05 physical zone");
}

function protectedDrawFailureEvidence(draw) {
  const raw = draw.data?.localDrawExceptionEvidence ?? draw.data?.localDrawEvidence;
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
  const fixed = (v, values) => v == null ? null : values.includes(v) ? v : "other";
  return raw ? {
    stage: fixed(raw.stage, ["entry", "session", "draw_prepare", "draw_commit", "post_commit", "projection"]),
    reason: fixed(raw.reason, ["namespace", "initial_snapshot", "initialize", "allocate", "before_write",
      "apply_stale", "apply_blocked", "apply_outcome", "permit_tuple", "receipt", "reconcile", "cover_ack", "final_read", "planner", "exception"]),
    phase: fixed(raw.phase, ["heroes", "draw", "play", "play-struck", "discard", "response", "dying", "resolving"]),
    pendingKind: fixed(raw.pendingKind, ["response", "trigger", "dying", "shared_response_window", "negation_window", "canonical_paid_checkpoint", "turn_end_checkpoint"]),
    watermarks: raw.watermarks ? Object.fromEntries(["s", "p", "reserved", "sealed", "acked"].map(k => [k, count(raw.watermarks[k])])) : null,
    lastPermit: raw.lastPermit ? { sequence: count(raw.lastPermit.sequence),
      kind: fixed(raw.lastPermit.kind, ["f1.w04.transition", "f1.w05.play", "f1.w13.discard_commit", "f1.w13.handoff_wait", "f1.w13.handoff_due", "f1.w13.handoff_advance", "other"]),
      state: fixed(raw.lastPermit.state, ["registered", "committed", "no_effect", "sealed_uncommitted", "other"]) } : null,
  } : null;
}

async function enterProtectedPlayPhase(game, actorId, { drawEvidence = false } = {}) {
  const draw = await requestOnce("draw", { code: game.code, token: game.tokensByPlayer.get(actorId) }, { drawEvidence });
  const evidence = drawEvidence && draw.status !== 200 ? ` evidence=${JSON.stringify(protectedDrawFailureEvidence(draw))}` : "";
  assert.equal(draw.status, 200, protectedDiagnostic("protected Draw Phase", draw) + evidence);
}

registerProtectedRuntimeTest("FND-PORT-02C PROTECTED: equipment replacement atomically moves the exact cards and preserves its public proof", async () => {
  const game = await createProtectedPlayGame("Protected W05 equipment replacement");
  const { actor, outgoing, incoming } = await startPlayPhase(game, "W05 equipment replacement");
  const beforeControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`);
  const handBefore = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(actor.id)}`));

  const result = await requestOnce("play_card", { code: game.code, token: game.tokensByPlayer.get(actor.id), cardId: incoming.id });
  assert.equal(result.status, 200, protectedDiagnostic("protected equipment replacement", result));
  const handAfter = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(actor.id)}`));
  assert.equal(handAfter.length === handBefore.length - 1 && !handAfter.some((card) => card.id === incoming.id), true,
    "only the selected physical card leaves the actor's Hand");
  const equippedCard = JSON.parse(query(`SELECT json_extract(equipment_json, '$.weapon') FROM players WHERE id=${quote(actor.id)}`));
  assert.equal(equippedCard?.id === incoming.id && equippedCard?.kind === incoming.kind, true,
    "the exact selected physical card occupies the same Equipment slot");
  const displaced = JSON.parse(query(`SELECT discard_json FROM rooms WHERE id=${quote(game.roomId)}`));
  assert.equal(displaced.length === 1 && displaced[0]?.id === outgoing.id && displaced[0]?.kind === outgoing.kind, true,
    "the displaced Equipment is moved to Discard exactly once");
  assert.equal(query(`SELECT phase || ':' || COALESCE(pending_json, 'null') FROM rooms WHERE id=${quote(game.roomId)}`), "play:null",
    "the ordinary Play Phase remains active with no spurious response window");
  const afterControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`);
  assert.deepEqual(afterControl.split(":").map(Number).map((value, index) => value - Number(beforeControl.split(":")[index])), [1, 1, 1, 1, 1],
    "one equipment effect advances and acknowledges exactly one canonical mutation");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}`), "0",
    "the successful canonical transition leaves no outstanding permit");
  const equip = result.data.room.timeline.find((event) => event.type === "card" && event.action === "equip" && event.card?.id === incoming.id);
  const discard = result.data.room.timeline.find((event) => event.type === "card" && event.action === "discard" && event.card?.id === outgoing.id);
  assert.equal(equip?.publicFact?.category, "CARD_EQUIPPED", "the real equip result keeps its public proof");
  assert.equal(discard?.publicFact?.category, "CARD_DISCARDED", "the displaced card keeps its public discard proof");
  const changes = equip.publicFact.committedOutcome.changes;
  assert.equal(changes.length === 2
    && changes[0]?.kind === "CARD_DISCARDED" && changes[0]?.playerId === actor.id && changes[0]?.amount === 1
      && changes[0]?.fromZone === "EQUIPMENT" && changes[0]?.toZone === "DISCARD"
    && changes[1]?.kind === "CARD_EQUIPPED" && changes[1]?.playerId === actor.id && changes[1]?.amount === 1
      && changes[1]?.fromZone === "HAND" && changes[1]?.toZone === "EQUIPMENT", true,
  "the shared causal result reports the atomic slot displacement in order");
});

registerProtectedRuntimeTest("FND-PORT-02C PROTECTED: equipment replacement rolls back after the room write when the player write fails", async () => {
  const game = await createProtectedPlayGame("Protected W05 equipment rollback");
  const { actor, incoming } = await startPlayPhase(game, "W05 equipment rollback");
  const roomBefore = query(`SELECT phase || ':' || pending_json || ':' || discard_json || ':' || log_json || ':' || causal_envelope_json
    FROM rooms WHERE id=${quote(game.roomId)}`);
  const handBefore = query(`SELECT hand_json || ':' || equipment_json || ':' || hp FROM players WHERE id=${quote(actor.id)}`);
  const controlBefore = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`);
  const trigger = `aip_w05_p_${crypto.randomUUID().replaceAll("-", "")}`;
  sql(`CREATE TRIGGER ${trigger} BEFORE UPDATE OF equipment_json ON players WHEN OLD.id=${quote(actor.id)}
    BEGIN SELECT RAISE(ABORT, 'aip_w05_injected_required_player_write_failure'); END`);
  try {
    const failed = await requestOnce("play_card", { code: game.code, token: game.tokensByPlayer.get(actor.id), cardId: incoming.id });
    assert.equal(failed.status, 503, protectedDiagnostic("required W05 player write failure", failed));
    assert.equal(query(`SELECT phase || ':' || pending_json || ':' || discard_json || ':' || log_json || ':' || causal_envelope_json
      FROM rooms WHERE id=${quote(game.roomId)}`) === roomBefore, true,
    "the injected player failure rolls back the preceding room claim and all room-visible effects");
    assert.equal(query(`SELECT hand_json || ':' || equipment_json || ':' || hp FROM players WHERE id=${quote(actor.id)}`) === handBefore, true,
      "both physical card zones and HP remain unchanged after the failed D1 batch");
    assert.deepEqual(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
      FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`).split(":").map(Number)
      .map((value, index) => value - Number(controlBefore.split(":")[index])), [0, 0, 1, 0, 0],
    "permit reservation remains visible, but the failed effect neither commits nor seals/ACKs a revision");
    assert.equal(query(`SELECT operation_kind || ':' || state FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}
      ORDER BY sequence DESC LIMIT 1`), "f1.w05.play:registered",
    "the failed transaction leaves its issued permit registered and uncommitted");
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${trigger}`);
  }
});

registerProtectedRuntimeTest("FND-PORT-02C PROTECTED: full-health Peach is rejected without reserving or changing state", async () => {
  const hands = { 0: ["Peach", "Dodge", "Attack"], 1: ["Peach", "Dodge", "Attack"],
    2: ["Peach", "Dodge", "Attack"], 3: ["Peach", "Dodge", "Attack"] };
  const game = await createProtectedPlayGame("Protected W05 full-health Peach", hands);
  const actor = protectedRows(game.roomId).find((player) => player.role === "Lord");
  assert.ok(actor, "the protected test room has its current Lord actor");
  await enterProtectedPlayPhase(game, actor.id);
  const peach = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(actor.id)}`))
    .find((held) => held.kind === "Peach");
  assert.ok(peach, "the active player holds a genuine Peach");
  const hp = query(`SELECT hp || ':' || max_hp FROM players WHERE id=${quote(actor.id)}`);
  const control = protectedCounters(game.roomId);
  const permitCount = Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}`));

  const rejected = await requestOnce("play_card", { code: game.code, token: game.tokensByPlayer.get(actor.id), cardId: peach.id });
  assert.equal(rejected.status, 409, protectedDiagnostic("full-health Peach", rejected));
  assert.equal(query(`SELECT hp || ':' || max_hp FROM players WHERE id=${quote(actor.id)}`) === hp
    && protectedCardCount(game.roomId, peach.id, "hand") === 1
    && protectedCardCount(game.roomId, peach.id, "discard") === 0, true,
  "full-health rejection preserves HP and the exact physical Peach");
  assert.equal(protectedCounters(game.roomId) === control
    && Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}`)) === permitCount, true,
  "an illegal Peach creates no canonical permit or revision");
});

registerProtectedRuntimeTest("FND-PORT-02C PROTECTED: compiler proves Peach heals one injured player up to max HP", async () => {
  const roomId = "30000000-0000-4000-8000-000000000020";
  const actorId = "30000000-0000-4000-8000-000000000021";
  const targetId = "30000000-0000-4000-8000-000000000022";
  const actorHash = "a".repeat(64);
  const peach = { id: "30000000-0000-4000-8000-000000000023", kind: "Peach", suit: "♥", rank: "3" };
  const player = ({ id, name, tokenHash, seat, role, hero, hp, maxHp, hand }) => ({
    id, room_id: roomId, name, token_hash: tokenHash, seat, role, ready: 1, hero, hp, max_hp: maxHp,
    hero_options_json: null, hand_json: JSON.stringify(hand), judgement_json: "[]", equipment_json: "{}",
    alive: 1, is_test_player: 0, controller_type: "human", controller_request_id: null, connected_at: 100,
  });
  const snapshot = {
    protocol: { kind: "protected", control: { room_uuid: roomId, protocol: 1, lifecycle: "active",
      scheduler_initialized: 1, scheduling_revision: 2, projection_revision: 2,
      reserved_high: 1, sealed_through: 1, acked_through: 1 } },
    room: { id: roomId, code: "W05PCH", host_player_id: actorId, status: "playing", max_players: 4,
      created_at: 1, turn_seat: 0, turn_epoch: 3, turn_start_public_sequence: 1, phase: "play",
      deck_json: "[]", discard_json: "[]", log_json: "[]", pending_json: null,
      shared_response_commit_id: null, skill_state_json: "{}", causal_envelope_json: null,
      test_room: 0, test_hand_preset_json: null, test_hand_config_revision: 0, write_protocol: 1 },
    players: [
      player({ id: actorId, name: "Injured Lord", tokenHash: actorHash, seat: 0, role: "Lord",
        hero: "cao-cao", hp: 3, maxHp: 4, hand: [peach] }),
      player({ id: targetId, name: "Other Player", tokenHash: "b".repeat(64), seat: 1, role: "Rebel",
        hero: "zhang-fei", hp: 4, maxHp: 4, hand: [] }),
    ],
    submissions: [], work: [], scheduler: null, scratchCount: 0,
  };
  const input = { kind: "w05_play", mode: "peach", actorId, tokenHash: actorHash,
    actionRevision: "w05-peach-max-boundary", expectedTurnSeat: 0, expectedTurnEpoch: 3,
    expectedPhase: "play", expectedPendingJson: null, cardId: peach.id, targetId: null,
    attackProviderId: null, observedAtMs: 100, phase: "play", pendingJson: null,
    discardJson: JSON.stringify([peach]), logJson: JSON.stringify([`Peach ${peach.id} played.`]),
    skillStateJson: "{}", causalEnvelopeJson: null, handJson: "[]", equipmentJson: "{}", hp: 4,
    runtimeFence: null };
  const permit = { roomUuid: roomId, sequence: 2, mutationId: `2:${"f".repeat(32)}`,
    intentDigest: "0".repeat(64), operationKind: "f1.w05.play" };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);

  const result = await compileCanonicalPlan(snapshot, permit, input);
  assert.equal(result.kind, "plan", "the production canonical compiler accepts the legal injured-player Peach");
  if (result.kind !== "plan") return;
  const statements = canonicalOperationStatements(result.plan.snapshot, result.plan.permit,
    result.plan.input, result.plan.presetJson);
  const playerWrite = statements.find((statement) => statement.sql.startsWith("UPDATE players SET hand_json"));
  const roomWrite = statements.find((statement) => statement.sql.startsWith("UPDATE rooms SET phase"));
  const controlWrite = statements.find((statement) => statement.sql.startsWith("UPDATE canonical_room_control SET scheduling_revision"));
  const receiptWrite = statements.find((statement) => statement.sql.startsWith("UPDATE canonical_write_permit SET state = 'committed'"));
  assert.equal(snapshot.players[0].hp === 3 && snapshot.players[0].max_hp === 4
    && result.plan.input.hp === 4 && result.plan.input.hp === snapshot.players[0].max_hp, true,
  "the immutable plan recovers exactly one HP and caps the result at max HP");
  assert.equal(playerWrite?.values[0] === "[]" && playerWrite.values[1] === "{}" && playerWrite.values[2] === 4, true,
    "the fixed production player statement consumes the exact Peach and stores the capped HP");
  assert.equal(result.plan.input.discardJson === JSON.stringify([peach])
    && JSON.parse(result.plan.input.handJson).some((held) => held.id === peach.id) === false, true,
  "the exact Peach appears once in Discard and no longer appears in the actor Hand");
  assert.equal(Boolean(roomWrite) && result.plan.permit.operationKind === "f1.w05.play"
    && result.plan.permit.intentDigest === permit.intentDigest
    && controlWrite?.values[3] === permit.sequence && controlWrite.values[4] === permit.mutationId
    && controlWrite.values[5] === permit.intentDigest && controlWrite.values[6] === permit.operationKind
    && receiptWrite?.values[1] === permit.roomUuid && receiptWrite.values[2] === permit.sequence
    && receiptWrite.values[3] === permit.mutationId && receiptWrite.values[4] === permit.intentDigest
    && receiptWrite.values[5] === permit.operationKind, true,
  "the actual room transition, counter CAS and committed receipt share the exact W05 permit tuple");

  const overHeal = { ...input, hp: 5 };
  const overHealPermit = { ...permit, mutationId: `2:${"e".repeat(32)}` };
  overHealPermit.intentDigest = await canonicalIntentDigest(snapshot, overHealPermit, overHeal);
  const rejected = await compileCanonicalPlan(snapshot, overHealPermit, overHeal);
  assert.deepEqual(rejected, { kind: "blocked", reason: "stale_snapshot" },
    "the compiler refuses a Peach plan that would exceed the actor's max HP");
});

registerProtectedRuntimeTest("FND-PORT-02C PROTECTED: a distinct credential from another room cannot play for the current actor", async () => {
  const hands = { 0: ["Attack", "Dodge", "Peach"], 1: ["Attack", "Dodge", "Peach"],
    2: ["Attack", "Dodge", "Peach"], 3: ["Attack", "Dodge", "Peach"] };
  const game = await createProtectedPlayGame("Protected W05 wrong actor context", hands);
  const actor = protectedRows(game.roomId).find((player) => player.role === "Lord");
  assert.ok(actor, "the protected game has its Lord actor");
  await enterProtectedPlayPhase(game, actor.id);
  const rows = protectedRows(game.roomId);
  const target = rows.find((player) => player.seat === (actor.seat + 1) % 4);
  const attack = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(actor.id)}`))
    .find((held) => held.kind === "Attack");
  assert.ok(target && attack, "the protected fixture has a legal current actor, Attack and adjacent target");

  const otherRoomResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: "Different Credential Context" }),
  });
  const otherRoom = await otherRoomResponse.json();
  assert.equal(otherRoomResponse.status, 201, protectedDiagnostic("distinct credential fixture", otherRoomResponse));
  const distinctToken = otherRoom.token;
  assert.equal(distinctToken !== game.tokensByPlayer.get(actor.id), true,
    "the rejected request uses a separately issued credential from a different protected room");

  const targetBefore = JSON.stringify({ room: protectedRoomState(game.roomId), players: protectedPlayerState(game.roomId),
    counters: protectedCounters(game.roomId),
    permits: protectedPermitState(game.roomId) });
  const credentialRoomId = query(`SELECT id FROM rooms WHERE code=${quote(otherRoom.room.code)}`);
  const credentialRoomBefore = JSON.stringify({ room: protectedRoomState(credentialRoomId), players: protectedPlayerState(credentialRoomId),
    counters: protectedCounters(credentialRoomId),
    permits: protectedPermitState(credentialRoomId) });

  const rejected = await requestOnce("play_card", { code: game.code, token: distinctToken,
    cardId: attack.id, targetId: target.id });
  assert.equal(rejected.status, 403, protectedDiagnostic("wrong authenticated room context", rejected));
  const targetAfter = JSON.stringify({ room: protectedRoomState(game.roomId), players: protectedPlayerState(game.roomId),
    counters: protectedCounters(game.roomId),
    permits: protectedPermitState(game.roomId) });
  const credentialRoomAfter = JSON.stringify({ room: protectedRoomState(credentialRoomId), players: protectedPlayerState(credentialRoomId),
    counters: protectedCounters(credentialRoomId),
    permits: protectedPermitState(credentialRoomId) });
  assert.equal(targetAfter === targetBefore, true,
    "wrong-room authentication changes no target room/player state, canonical counters or permits");
  assert.equal(credentialRoomAfter === credentialRoomBefore, true,
    "rejecting the wrong context changes no source room/player state, canonical counters or permits");
});

registerProtectedRuntimeTest("FND-PORT-02C PROTECTED: a normal joined member credential cannot play the current actor's Attack in the same room", { timeout: 60_000 }, async () => {
  let fixture = null;
  for (let attempt = 0; attempt < 4 && !fixture; attempt += 1) {
    const createdResponse = await fetch(`${baseUrl}/__test/canonical`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "create-protected-lobby", hostName: `Same-Room W05 Host ${attempt + 1}` }),
    });
    const created = await createdResponse.json();
    assert.equal(createdResponse.status, 201, protectedDiagnostic("same-room W05 fixture create", createdResponse));
    const members = [{ id: created.room.meId, token: created.token, joined: false }];
    for (let index = 0; index < 3; index += 1) {
      const joined = await request("join", { code: created.room.code, name: `Same-Room W05 Member ${index + 1}` });
      assert.equal(joined.status, 201, protectedDiagnostic("same-room W01 join", joined));
      members.push({ id: joined.data.room.meId, token: joined.data.token, joined: true });
    }
    const tokensByPlayer = new Map(members.map((member) => [member.id, member.token]));
    for (const member of members) {
      const ready = await requestOnce("set_ready", { code: created.room.code, token: member.token, ready: true });
      assert.equal(ready.status, 200, protectedDiagnostic("same-room human readiness", ready));
    }
    const started = await requestOnce("start", { code: created.room.code, token: created.token });
    assert.equal(started.status, 200, protectedDiagnostic("same-room protected game start", started));
    let room = (await state(created.room.code, created.token)).data;
    const selectedHeroes = new Set();
    for (let guard = 0; room.status === "heroes" && guard < 4; guard += 1) {
      const actorId = room.actionPlayerId;
      const actorToken = tokensByPlayer.get(actorId);
      assert.ok(actorToken, "the current Hero selector is one of the authenticated room members");
      const actorView = await state(created.room.code, actorToken);
      assert.equal(actorView.data.meId, actorId, "the selector acts with their own joined credential");
      const options = actorView.data.myHeroOptions ?? [];
      const hero = options.find((option) => !selectedHeroes.has(option.id));
      assert.ok(hero, "the current selector has an unselected legal Hero option");
      const chosen = await requestOnce("choose_hero", { code: created.room.code, token: actorToken, heroId: hero.id });
      assert.equal(chosen.status, 200, protectedDiagnostic("same-room real member Hero selection", chosen));
      selectedHeroes.add(hero.id);
      room = (await state(created.room.code, created.token)).data;
    }
    assert.equal(room.status, "playing", "all four ordinary human members start through the public game flow");

    const turn = JSON.parse(query(`SELECT json_object('id',p.id,'seat',p.seat,'phase',r.phase)
      FROM rooms r JOIN players p ON p.room_id=r.id AND p.seat=r.turn_seat WHERE r.code=${quote(created.room.code)}`));
    assert.ok(turn, "the started game has a current real player");
    if (turn.phase?.startsWith("draw")) {
      const drawn = await requestOnce("draw", { code: created.room.code, token: tokensByPlayer.get(turn.id) });
      assert.equal(drawn.status, 200, protectedDiagnostic("same-room current member Draw", drawn));
    }
    const currentHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(turn.id)}`));
    const attack = currentHand.find((card) => card.kind === "Attack");
    if (attack) fixture = { code: created.room.code, roomId: query(`SELECT id FROM rooms WHERE code=${quote(created.room.code)}`),
      currentActor: { ...turn, hand: currentHand }, attack, members };
  }
  assert.ok(fixture, "a bounded set of real protected games provides a naturally dealt current-player Attack");

  const currentMember = fixture.members.find((member) => member.id === fixture.currentActor.id);
  const wrongJoinedMember = fixture.members.find((member) => member.joined && member.id !== fixture.currentActor.id);
  const players = protectedRows(fixture.roomId);
  const target = players.find((player) => player.seat === (fixture.currentActor.seat + 1) % 4 && player.alive);
  assert.ok(currentMember, "the current action belongs to a real authenticated room member");
  assert.ok(wrongJoinedMember, "a different W01-joined human is available in the same protected room");
  assert.notEqual(wrongJoinedMember.id, fixture.currentActor.id, "the denied credential belongs to a non-current joined member");
  assert.ok(target, "the adjacent living player is a legal real Attack target");
  const completeBefore = ["rooms", "players", "canonical_room_control", "canonical_write_permit"]
    .map((table) => protectedCompleteTableState(table, fixture.roomId)).join("\n");

  const rejected = await requestOnce("play_card", { code: fixture.code, token: wrongJoinedMember.token,
    cardId: fixture.attack.id, targetId: target.id });
  assert.equal(rejected.status, 409, protectedDiagnostic("same-room non-current joined actor", rejected));
  const completeAfter = ["rooms", "players", "canonical_room_control", "canonical_write_permit"]
    .map((table) => protectedCompleteTableState(table, fixture.roomId)).join("\n");
  assert.equal(completeAfter === completeBefore, true,
    "the wrong same-room member cannot mutate any room/player row, canonical counter, or permit");
});

registerProtectedRuntimeTest("FND-PORT-02C PROTECTED: lost committed response is read back once and concurrent end cannot erase Attack", async () => {
  const hands = { 0: ["Attack", "Dodge", "Peach"], 1: ["Attack", "Dodge", "Peach"],
    2: ["Attack", "Dodge", "Peach"], 3: ["Attack", "Dodge", "Peach"] };
  const game = await createProtectedPlayGame("Protected W05 lost receipt and end race", hands);
  const actor = protectedRows(game.roomId).find((player) => player.role === "Lord");
  assert.ok(actor, "the protected test room has its current Lord actor");
  const rows = protectedRows(game.roomId);
  const target = rows.find((player) => player.seat === (actor.seat + 1) % 4);
  assert.ok(target, "the adjacent living response target exists");
  await enterProtectedPlayPhase(game, actor.id);
  const attack = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(actor.id)}`))
    .find((held) => held.kind === "Attack");
  assert.ok(attack, "the active player holds a genuine Attack");
  const before = protectedCounters(game.roomId).split(":").map(Number);
  const token = game.tokensByPlayer.get(actor.id);
  const armed = await requestLocalCanonical("arm-w05-play-commit-response-loss", game, { token, holdAfterCommit: true });
  assert.equal(armed.status === 200 && armed.data?.armed === true, true, "the local trusted seam arms one W05 post-commit response loss");

  const playRequest = requestOnce("play_card", { code: game.code, token, cardId: attack.id, targetId: target.id });
  void playRequest.catch(() => {});
  let played, ended, released, injection;
  try {
    const deadline = Date.now() + 8_000;
    let waiting = false;
    do {
      const status = await requestLocalCanonical("w05-play-commit-response-loss-status", game, { token });
      waiting = status.status === 200 && status.data?.state === "committed_waiting";
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
    } while (!waiting && Date.now() < deadline);
    assert.equal(waiting, true, "the genuine W05 batch commits before the concurrent end_turn starts");
    ended = await requestOnce("end_turn", { code: game.code, token });
    const held = await requestLocalCanonical("w05-play-commit-response-loss-status", game, { token });
    assert.equal(held.status === 200 && held.data?.state === "committed_waiting", true,
      "the committed Attack response remains held through the competing end_turn");
  } finally {
    released = await requestLocalCanonical("release-w05-play-commit-response-loss", game, { token });
    played = await playRequest;
    injection = await requestLocalCanonical("w05-play-commit-response-loss-status", game, { token, consume: true });
  }
  assert.equal(released.status === 200 && released.data?.state === "release_requested", true,
    "the local post-commit barrier is released");
  assert.equal(played.status, 200, protectedDiagnostic("committed Attack with ambiguous batch response", played));
  assert.equal([409, 503].includes(ended.status), true, protectedDiagnostic("concurrent protected end_turn", ended));
  assert.equal(injection.status === 200 && injection.data?.state === "response_lost_after_commit", true,
    "the exact W05 D1 batch committed before its receipt was deliberately lost");
  const after = protectedCounters(game.roomId).split(":").map(Number);
  assert.deepEqual(after.map((value, index) => value - before[index]), [1, 1, 1, 1, 1],
    "readback confirms one committed/sealed/acknowledged Attack despite the lost batch response");
  const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
  assert.equal(pending?.kind === "response" && pending.actorId === target.id
    && pending.continuation?.kind === "attack" && pending.continuation?.damageCards?.[0]?.id === attack.id, true,
  "the canonical receipt leaves the exact genuine Attack response intact");
  assert.equal(protectedCardCount(game.roomId, attack.id, "hand") === 0
    && protectedCardCount(game.roomId, attack.id, "discard") === 1, true,
  "the physical Attack is committed exactly once");
  const replay = await requestOnce("play_card", { code: game.code, token: game.tokensByPlayer.get(actor.id), cardId: attack.id, targetId: target.id });
  assert.equal([400, 409].includes(replay.status), true, protectedDiagnostic("same action replay after exact receipt readback", replay));
  assert.equal(protectedCounters(game.roomId).split(":").map(Number).join(":") === after.join(":"), true,
  "a retry cannot consume the card, create a second permit, or advance the response");
});

registerProtectedRuntimeTest("FND-PORT-02C PROTECTED: wrong phase, foreign card, and self-target Attack leave the canonical state untouched", async () => {
  const hands = { 0: ["Attack", "Dodge", "Peach"], 1: ["Attack", "Dodge", "Peach"],
    2: ["Attack", "Dodge", "Peach"], 3: ["Attack", "Dodge", "Peach"] };
  const game = await createProtectedPlayGame("Protected W05 rejection boundaries", hands);
  const rows = protectedRows(game.roomId);
  const actor = rows.find((player) => player.role === "Lord");
  const target = rows.find((player) => player.id !== actor.id);
  const actorHand = JSON.parse(actor.hand);
  const targetHand = JSON.parse(target.hand);
  const attack = actorHand.find((held) => held.kind === "Attack");
  const foreignCard = targetHand.find((held) => held.kind === "Dodge");
  assert.equal(Boolean(attack && foreignCard), true, "the trusted preset provides a real Attack and another seat's physical card");
  const beforePhaseRoom = query(`SELECT phase || ':' || pending_json || ':' || discard_json || ':' || log_json || ':' || turn_epoch
    FROM rooms WHERE id=${quote(game.roomId)}`);
  const beforePhaseCounters = protectedCounters(game.roomId);
  const beforePhasePermits = query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}`);

  const wrongPhase = await requestOnce("play_card", { code: game.code, token: game.tokensByPlayer.get(actor.id), cardId: attack.id });
  assert.equal(wrongPhase.status, 409, protectedDiagnostic("Attack outside Play Phase", wrongPhase));
  assert.equal(query(`SELECT phase || ':' || pending_json || ':' || discard_json || ':' || log_json || ':' || turn_epoch
    FROM rooms WHERE id=${quote(game.roomId)}`) === beforePhaseRoom, true, "wrong-phase action leaves the room unchanged");
  assert.equal(protectedCounters(game.roomId) === beforePhaseCounters, true, "wrong-phase action reserves no canonical mutation");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}`) === beforePhasePermits, true,
    "wrong-phase action creates no canonical permit");

  await enterProtectedPlayPhase(game, actor.id);
  const beforeRows = query(`SELECT GROUP_CONCAT(id || ':' || hand_json || ':' || equipment_json || ':' || hp, '|')
    FROM (SELECT id,hand_json,equipment_json,hp FROM players WHERE room_id=${quote(game.roomId)} ORDER BY seat)`);
  const beforeRoom = query(`SELECT phase || ':' || pending_json || ':' || discard_json || ':' || log_json || ':' || turn_epoch
    FROM rooms WHERE id=${quote(game.roomId)}`);
  const beforeCounters = protectedCounters(game.roomId);
  const beforePermits = query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}`);

  const foreign = await requestOnce("play_card", { code: game.code, token: game.tokensByPlayer.get(actor.id), cardId: foreignCard.id });
  assert.equal(foreign.status, 400, protectedDiagnostic("foreign physical card rejected", foreign));
  const selfTarget = await requestOnce("play_card", { code: game.code, token: game.tokensByPlayer.get(actor.id), cardId: attack.id, targetId: actor.id });
  assert.equal(selfTarget.status, 400, protectedDiagnostic("self-target Attack rejected", selfTarget));

  assert.equal(query(`SELECT GROUP_CONCAT(id || ':' || hand_json || ':' || equipment_json || ':' || hp, '|')
    FROM (SELECT id,hand_json,equipment_json,hp FROM players WHERE room_id=${quote(game.roomId)} ORDER BY seat)`) === beforeRows, true,
  "invalid requests cannot move or consume a physical card or change HP");
  assert.equal(query(`SELECT phase || ':' || pending_json || ':' || discard_json || ':' || log_json || ':' || turn_epoch
    FROM rooms WHERE id=${quote(game.roomId)}`) === beforeRoom, true,
  "invalid requests cannot create an Attack response or public effect");
  assert.equal(protectedCounters(game.roomId) === beforeCounters, true,
    "invalid requests cannot reserve, seal, or acknowledge a canonical mutation");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}`) === beforePermits, true,
    "invalid requests create no canonical write permit");
});

registerProtectedRuntimeTest("FND-PORT-02C PROTECTED: one legal Attack commits and projects its genuine Dodge response", async () => {
  const hands = { 0: ["Attack", "Dodge", "Peach"], 1: ["Attack", "Dodge", "Peach"],
    2: ["Attack", "Dodge", "Peach"], 3: ["Attack", "Dodge", "Peach"] };
  const game = await createProtectedPlayGame("Protected W05 Attack response", hands);
  const rows = protectedRows(game.roomId);
  const actor = rows.find((player) => player.role === "Lord");
  const target = rows.find((player) => player.seat === (actor.seat + 1) % 4);
  await enterProtectedPlayPhase(game, actor.id);
  const actorHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(actor.id)}`));
  const targetHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(target.id)}`));
  const attack = actorHand.find((held) => held.kind === "Attack");
  const dodge = targetHand.find((held) => held.kind === "Dodge");
  assert.equal(Boolean(attack && dodge && target.alive === 1), true, "the legal adjacent response fixture has both server-owned physical cards");
  const beforeControl = protectedCounters(game.roomId);

  const opened = await requestOnce("play_card", { code: game.code, token: game.tokensByPlayer.get(actor.id),
    cardId: attack.id, targetId: target.id });
  assert.equal(opened.status, 200, protectedDiagnostic("protected single-target Attack", opened));
  const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
  assert.equal(pending?.kind === "response" && pending?.actorId === target.id
    && pending?.continuation?.kind === "attack" && pending?.continuation?.sourceId === actor.id
    && pending?.continuation?.targetId === target.id
    && pending?.continuation?.damageCards?.length === 1
    && pending.continuation.damageCards[0]?.id === attack.id, true,
  "the committed action opens exactly the existing server Attack response for its legal target");
  const attackHandCount = protectedCardCount(game.roomId, attack.id, "hand");
  const attackDiscardCount = protectedCardCount(game.roomId, attack.id, "discard");
  assert.equal(attackHandCount === 0 && attackDiscardCount === 1, true,
    `physical Attack zone counts are sanitized: hand=${attackHandCount}, discard=${attackDiscardCount}`);
  const attackEvent = opened.data.room.timeline.find((event) => event.type === "card" && event.card?.id === attack.id);
  assert.equal(Boolean(attackEvent), true, "the committed Attack keeps its ordinary public play event");
  assert.deepEqual(protectedCounters(game.roomId).split(":").map(Number)
    .map((value, index) => value - Number(beforeControl.split(":")[index])), [1, 1, 1, 1, 1],
  "one Attack effect reserves, commits, seals and acknowledges one canonical revision");

  const beforeResponseRead = protectedCounters(game.roomId);
  const responsePending = query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`);
  const targetView = await state(game.code, game.tokensByPlayer.get(target.id), false, target.id);
  const sourceView = await state(game.code, game.tokensByPlayer.get(actor.id), false, actor.id);
  assert.equal(targetView.status === 200 && targetView.data.meId === target.id
    && targetView.data.currentAction?.kind === "response" && targetView.data.isMyAction === true
    && targetView.data.currentAction.options.some((option) => option.providerId === "card"
      && option.selection?.eligibleCardIds?.includes(dodge.id)), true,
  "the target receives the genuine legal Dodge provider for its own physical card");
  assert.equal(sourceView.status === 200 && sourceView.data.meId === actor.id
    && (sourceView.data.currentAction?.options?.length ?? 0) === 0, true,
  "the source does not receive the defender's private Dodge choice");
  assert.equal(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`) === responsePending, true,
    "reading the next response leaves the exact server continuation unchanged");
  assert.equal(protectedCardCount(game.roomId, attack.id, "discard") === 1
    && protectedCardCount(game.roomId, dodge.id, "hand") === 1
    && protectedCardCount(game.roomId, dodge.id, "discard") === 0, true,
  "the Attack is committed once while the exact Dodge remains with its owner until response execution");
  assert.equal(protectedCounters(game.roomId) === beforeResponseRead, true,
    "the genuine response projection does not reserve or commit another canonical write");
});

registerProtectedRuntimeTest("FND-PORT-03E1 PROTECTED: Jijiang declined Dodge commits one ordinary damage and resumes", { timeout: 60_000 }, async () => {
  let lordSeat;
  const heroes = (actor, selected) => {
    if (actor.role === "Lord") { lordSeat = actor.seat; return "liu-bei"; }
    if (actor.seat === (lordSeat + 1) % 4) return "sun-quan";
    return ["guan-yu", "zhang-fei"].find((id) => !selected.has(id));
  };
  const hands = Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, ["Attack", "Dodge", "Peach"]]));
  const game = await createProtectedPlayGame("Protected Jijiang damage", hands, heroes);
  const rows = protectedRows(game.roomId);
  const lord = rows.find((player) => player.role === "Lord");
  const target = rows.find((player) => player.seat === (lord.seat + 1) % 4);
  const act = async (action, actorId, values = {}) => {
    const view = await state(game.code, game.tokensByPlayer.get(actorId), false, actorId);
    assert.equal(view.status, 200, "the current controlled seat has a lawful view");
    const windowId = view.data.currentAction?.sharedWindow?.windowId;
    return requestOnce(action, { code: game.code, token: game.tokensByPlayer.get(actorId), ...values,
      context: { actionRevision: view.data.actionRevision, meId: actorId, phase: view.data.phase,
        pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId, ...(windowId ? { windowId } : {}) } });
  };
  await enterProtectedPlayPhase(game, lord.id);
  const opened = await act("trigger", lord.id, { providerId: "liu_bei_jijiang", targetId: target.id });
  assert.equal(opened.status, 200, "the real Jijiang trigger opens");
  const window = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
  assert.equal(window?.continuation?.mode, "INFLUENCING_ATTACK", "the real shared Attack window opens");
  const helpers = window.eligiblePlayerIds.filter((id) => id !== lord.id);
  assert.equal(helpers.length, 2, "the two lawful Shu helpers are eligible");
  const helperView = await state(game.code, game.tokensByPlayer.get(helpers[0]), false, helpers[0]);
  const option = helperView.data.currentAction?.options?.find((item) => item.providerId === "card" && item.satisfies === "attack");
  const cardId = option?.selection?.eligibleCardIds?.[0];
  assert.equal(typeof cardId === "string", true, "the first helper has a legal physical Attack");
  const submitted = await act("respond", helpers[0], { windowId: window.windowId, providerId: "card", cardId, cardIds: [cardId] });
  assert.equal(submitted.status, 200, "the real helper submits its Attack");
  const passed = await act("decline_response", helpers[1], { windowId: window.windowId });
  assert.equal(passed.status, 200, "the other helper passes");
  const until = Date.now() + 20_000;
  let ready = false;
  while (Date.now() < until) {
    ready = query(`SELECT phase='response' FROM rooms WHERE id=${quote(game.roomId)}`) === "1"
      && query(`SELECT COALESCE(json_extract(pending_json,'$.kind')='response',0) FROM rooms WHERE id=${quote(game.roomId)}`) === "1";
    if (ready) {
      const [, , reserved, sealed, acked] = protectedCounters(game.roomId).split(":").map(Number);
      // The response is visible before the preceding window's ACK necessarily finishes.
      ready = reserved === sealed && sealed === acked;
    }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(ready, true, "the durable shared winner opens the actual target Dodge decision");
  const before = protectedCounters(game.roomId).split(":").map(Number);
  const targetBefore = JSON.parse(query(`SELECT json_object('hp',hp,'hand',hand_json,'equipment',equipment_json) FROM players WHERE id=${quote(target.id)}`));
  const discardBefore = query(`SELECT discard_json FROM rooms WHERE id=${quote(game.roomId)}`);
  assert.equal(protectedCardCount(game.roomId, cardId, "discard"), 1, "the helper's Attack was already paid once");
  const declined = await act("decline_response", target.id);
  assert.equal(declined.status, 200, "the target legally declines Dodge and commits damage");
  const after = protectedCounters(game.roomId).split(":").map(Number);
  const targetAfter = JSON.parse(query(`SELECT json_object('hp',hp,'hand',hand_json,'equipment',equipment_json) FROM players WHERE id=${quote(target.id)}`));
  assert.equal(targetAfter.hp === targetBefore.hp - 1 && targetAfter.hp > 0, true, "exactly one non-dying HP is lost");
  assert.equal(targetAfter.hand === targetBefore.hand && targetAfter.equipment === targetBefore.equipment
    && query(`SELECT discard_json FROM rooms WHERE id=${quote(game.roomId)}`) === discardBefore, true, "damage does not move or repay cards");
  assert.equal(query(`SELECT pending_json IS NULL AND phase IN ('play','play-struck') AND turn_seat=${lord.seat} FROM rooms WHERE id=${quote(game.roomId)}`) === "1", true,
    "the original Lord's Play phase resumes");
  const countersMatch = after.every((value, index) => value === before[index] + 1);
  if (!countersMatch) {
    const receipts = query(`SELECT COALESCE(json_group_array(json_object('sequence',sequence,'state',state,
      'committedS',committed_s,'committedP',committed_p)), '[]') FROM canonical_write_permit
      WHERE room_uuid=${quote(game.roomId)} AND operation_kind='f1.w11.damage'`);
    assert.fail(`one protected damage receipt is committed, sealed and ACKed: ${JSON.stringify({
      before, after, delta: after.map((value, index) => value - before[index]), receipts: JSON.parse(receipts),
    })}`);
  }
  const replay = await act("decline_response", target.id);
  assert.equal(replay.status === 409 || replay.status === 400, true, "the completed response cannot be replayed");
  assert.equal(protectedCounters(game.roomId).split(":").map(Number).every((value, index) => value === after[index]), true, "replay does not commit again");
});

registerProtectedRuntimeTest("FND-PORT-03E2 PROTECTED: Kirin Bow discards the actual Mount or declines before ordinary damage", { timeout: 120_000 }, async () => {
  for (const choice of ["apply", "decline"]) {
    const heroes = { 0: "sun-quan", 1: "guan-yu", 2: "zhang-fei", 3: "liu-bei" };
    const hands = { 0: ["KirinBow", "Attack", "Dodge", "Peach"], 1: ["Attack", "Dodge", "Peach", "Duel"],
      2: ["Attack", "Dodge", "Peach", "Duel"], 3: ["Shadowrunner", "Attack", "Dodge", "Peach"] };
    let game, rows;
    // The sole physical Bow and Mount occupy fixed preset seats. Select a
    // fresh lawful game where the Mount owner is Lord, so no unsupported
    // intermediate turn boundary is needed to reach the attack.
    for (let attempt = 0; attempt < 24; attempt += 1) {
      game = await createProtectedPlayGame("Protected Kirin " + choice, hands, heroes);
      rows = protectedRows(game.roomId);
      if (rows.some(player => player.seat === 3 && player.role === "Lord")) break;
    }
    assert.equal(rows.some(player => player.seat === 3 && player.role === "Lord"), true,
      "a fresh lawful fixture starts with the Mount owner");
    const target = rows.find((player) => player.seat === 3);
    const source = rows.find((player) => player.seat === 0);
    const send = async (action, actor, values = {}) => {
      const view = await state(game.code, game.tokensByPlayer.get(actor.id), false, actor.id);
      assert.equal(view.status, 200, "the controlled actor has a lawful view");
      return requestOnce(action, { code: game.code, token: game.tokensByPlayer.get(actor.id), ...values,
        context: { actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
          pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    };
    const hand = (id) => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const cardOf = (id, kind) => hand(id).find((card) => card.kind === kind);
    const requireOk = (response, message) => assert.equal(response.status, 200, protectedDiagnostic(message, response));
    await enterProtectedPlayPhase(game, target.id);
    const mount = cardOf(target.id, "Shadowrunner");
    assert.equal(Boolean(mount), true, "the target owns the actual Mount");
    requireOk(await send("play_card", target, { cardId: mount.id }), "equip the target Mount");
    requireOk(await send("end_turn", target), "end the Lord's turn");
    const untilSource = Date.now() + 15_000;
    while (Date.now() < untilSource && query(`SELECT phase='draw' AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) !== "1") {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(query(`SELECT phase='draw' AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) === "1", true,
      "the attacker begins the next turn");
    await enterProtectedPlayPhase(game, source.id);
    const bow = cardOf(source.id, "KirinBow");
    const attack = cardOf(source.id, "Attack");
    assert.equal(Boolean(bow && attack), true, "the source owns the actual Bow and Attack");
    requireOk(await send("play_card", source, { cardId: bow.id }), "equip the source Bow");
    requireOk(await send("play_card", source, { cardId: attack.id, targetId: target.id }), "play the original Attack");
    const before = protectedCounters(game.roomId).split(":").map(Number);
    const targetHp = JSON.parse(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`));
    requireOk(await send("decline_response", target), "decline the genuine Dodge");
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
    assert.equal(pending?.kind === "trigger" && pending.event === "damage_about_to_apply"
      && pending.actorId === source.id && pending.continuation?.targetId === target.id, true,
    "the real pre-damage Kirin choice belongs to the original attacker");
    const result = await send(choice === "apply" ? "trigger" : "decline_trigger", source,
      choice === "apply" ? { providerId: "kirin_bow_damage_about_to_apply", cardKeys: [mount.id] } : {});
    requireOk(result, "settle the Kirin choice and original damage");
    const until = Date.now() + 15_000;
    let finished = false;
    let after = [];
    while (Date.now() < until) {
      finished = query(`SELECT phase IN ('play','play-struck') AND pending_json IS NULL
        AND turn_seat=${source.seat} FROM rooms WHERE id=${quote(game.roomId)}`) === "1";
      if (finished) {
        after = protectedCounters(game.roomId).split(":").map(Number);
        if (after.length === 5 && after.every((value, index) => value - before[index] === 3)) break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    after = protectedCounters(game.roomId).split(":").map(Number);
    const delta = after.map((value, index) => value - before[index]);
    const watermarkOk = delta.every(value => value === 3) && after.length === 5;
    assert.equal(finished, true, "the original source resumes without a client nudge");
    assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`)) === targetHp - 1, true,
      "the original unpaid damage is applied once without dying");
    assert.equal(protectedCardCount(game.roomId, attack.id, "discard") === 1
      && protectedCardCount(game.roomId, bow.id, "equipment") === 1
      && protectedCardCount(game.roomId, mount.id, "equipment") === (choice === "apply" ? 0 : 1)
      && protectedCardCount(game.roomId, mount.id, "discard") === (choice === "apply" ? 1 : 0), true,
    "the original Attack and chosen Mount retain their exact physical destinations");
    assert.equal(watermarkOk, true,
      "all committed steps have matching final scheduling, projection, seal and ACK watermarks");
    const replay = await send("decline_trigger", source);
    assert.equal([400, 409].includes(replay.status), true, "the completed choice cannot be replayed");
    assert.equal(protectedCounters(game.roomId).split(":").map(Number).every((value, index) => value === after[index]), true,
      "replay does not commit again");
  }
});

registerProtectedRuntimeTest("FND-PORT-03E2 PROTECTED: Frost Sword discards two real Hand cards or resumes the original damage", { timeout: 120_000 }, async () => {
  for (const choice of ["apply_hand", "apply_equipment", "decline"]) {
    const heroes = { 0: "sun-quan", 1: "guan-yu", 2: "zhang-fei", 3: "sun-shangxiang" };
    const hands = { 0: ["FrostSword", "Attack", "Dodge", "Peach"], 1: ["Attack", "Dodge", "Peach", "Duel"],
      2: ["Attack", "Dodge", "Peach", "Duel"], 3: ["Shadowrunner", "Attack", "Dodge", "Peach"] };
    let game, rows;
    // Use a fresh lawful game with the target as Lord, as in the Kirin case.
    for (let attempt = 0; attempt < 24; attempt += 1) {
      game = await createProtectedPlayGame("Protected Frost " + choice, hands, heroes);
      rows = protectedRows(game.roomId);
      if (rows.some(player => player.seat === 3 && player.role === "Lord")) break;
    }
    assert.equal(rows.some(player => player.seat === 3 && player.role === "Lord"), true,
      "a fresh lawful fixture starts with the target as Lord");
    const target = rows.find(player => player.seat === 3);
    const source = rows.find(player => player.seat === 0);
    const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const cardOf = (id, kind) => hand(id).find(card => card.kind === kind);
    const send = async (action, actor, values = {}) => {
      const token = game.tokensByPlayer.get(actor.id);
      const view = await state(game.code, token, false, actor.id);
      assert.equal(view.status, 200, "the controlled actor has a lawful view");
      return requestOnce(action, { code: game.code, token, ...values,
        context: { actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
          pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    };
    const requireOk = (response, message) => assert.equal(response.status, 200, protectedDiagnostic(message, response));
    await enterProtectedPlayPhase(game, target.id);
    const mount = cardOf(target.id, "Shadowrunner");
    assert.equal(Boolean(mount), true, "the target owns the actual Mount");
    requireOk(await send("play_card", target, { cardId: mount.id }), "equip the target Mount");
    requireOk(await send("end_turn", target), "end the Lord's turn");
    if (query(`SELECT phase='discard' AND turn_seat=${target.seat} FROM rooms WHERE id=${quote(game.roomId)}`) === "1") {
      const held = hand(target.id), hp = Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`));
      const excess = held.length - hp;
      assert.equal(excess > 0, true, "the Lord must discard the actual excess");
      requireOk(await send("discard_cards", target, { cardIds: held.slice(0, excess).map(card => card.id) }), "discard the Lord's excess");
    }
    const untilSource = Date.now() + 15_000;
    while (Date.now() < untilSource && query(`SELECT phase='draw' AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) !== "1") {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(query(`SELECT phase='draw' AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) === "1", true,
      "the attacker begins the next turn");
    await enterProtectedPlayPhase(game, source.id, { drawEvidence: true });
    const sword = cardOf(source.id, "FrostSword"), attack = cardOf(source.id, "Attack");
    assert.equal(Boolean(sword && attack), true, "the source owns the actual Frost Sword and Attack");
    requireOk(await send("play_card", source, { cardId: sword.id }), "equip the source Frost Sword");
    requireOk(await send("play_card", source, { cardId: attack.id, targetId: target.id }), "play the original Attack");
    const targetHand = hand(target.id);
    const hp = Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`));
    assert.equal(targetHand.length >= 2, true, "the target has two real Hand cards");
    requireOk(await send("decline_response", target), "decline the genuine Dodge");
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
    assert.equal(pending?.kind === "trigger" && pending.event === "damage_about_to_apply"
      && pending.actorId === source.id && pending.continuation?.targetId === target.id, true,
    "the pre-damage Frost choice belongs to the original attacker");
    const view = await state(game.code, game.tokensByPlayer.get(source.id), false, source.id);
    const option = view.data.currentAction?.triggerOptions?.find(item => item.effectId === "frost_sword_damage_about_to_apply");
    assert.equal(Boolean(option?.selection?.min === 2 && option.selection.max === 2
      && option.selection.eligibleKeys.includes("hand:0") && option.selection.eligibleKeys.includes("hand:1")
      && option.selection.eligibleKeys.includes(mount.id)), true,
    "the authoritative choice offers anonymous Hand positions and the public Mount");
    const selected = choice === "apply_hand" ? targetHand.slice(0, 2)
      : choice === "apply_equipment" ? [targetHand[0], mount] : [];
    const result = await send(choice !== "decline" ? "trigger" : "decline_trigger", source,
      choice !== "decline" ? { providerId: "frost_sword_damage_about_to_apply",
        cardKeys: choice === "apply_hand" ? ["hand:0", "hand:1"] : ["hand:0", mount.id] } : {});
    requireOk(result, "settle the Frost choice");
    if (choice === "apply_equipment") {
      let loss = null;
      const untilLoss = Date.now() + 15_000;
      while (Date.now() < untilLoss) {
        loss = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
        if (loss?.kind === "trigger" && loss.event === "equipment_lost") break;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.equal(loss?.kind === "trigger" && loss.event === "equipment_lost" && loss.actorId === target.id
        && loss.continuation?.loss?.lostCards?.[0]?.id === mount.id, true,
      "the actual Mount loss opens the target's Daredevil");
      requireOk(await send("decline_trigger", target), "decline the actual Daredevil");
    }
    const until = Date.now() + 15_000;
    let finished = false;
    while (Date.now() < until) {
      finished = query(`SELECT phase IN ('play','play-struck') AND pending_json IS NULL
        AND turn_seat=${source.seat} FROM rooms WHERE id=${quote(game.roomId)}`) === "1";
      if (finished) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(finished, true, "the original attacker resumes without a client nudge");
    assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`)) === hp - (choice === "decline" ? 1 : 0), true,
      "Frost prevents damage only on apply; decline applies the original damage once");
    const expectedHand = targetHand.filter(card => !selected.some(lost => lost.id === card.id));
    assert.equal(JSON.stringify(hand(target.id)) === JSON.stringify(expectedHand), true, "the exact unselected Hand remains in order");
    assert.equal(selected.every(card => protectedCardCount(game.roomId, card.id, "discard") === 1)
      && protectedCardCount(game.roomId, attack.id, "discard") === 1
      && protectedCardCount(game.roomId, sword.id, "equipment") === 1
      && protectedCardCount(game.roomId, mount.id, "equipment") === (choice === "apply_equipment" ? 0 : 1), true,
    "all physical cards retain their exact destinations");
    const replay = await send("decline_trigger", source);
    assert.equal([400, 409].includes(replay.status), true, "the completed Frost choice cannot be replayed");
  }
});

registerProtectedRuntimeTest("FND-PORT-03E2 PROTECTED: Rock Cleaving Axe forces the original damage or declines", { timeout: 120_000 }, async () => {
  for (const choice of ["apply", "decline"]) {
    const heroes = { 0: "sun-quan", 1: "guan-yu", 2: "zhang-fei", 3: "liu-bei" };
    const hands = { 0: ["RockCleavingAxe", "Attack", "Dodge", "Peach"], 1: ["Attack", "Dodge", "Peach", "Duel"],
      2: ["Attack", "Dodge", "Peach", "Duel"], 3: ["Shadowrunner", "Attack", "Dodge", "Peach"] };
    const game = await createProtectedPlayGame("Protected Axe " + choice, hands, heroes);
    const rows = protectedRows(game.roomId);
    const lord = rows.find(player => player.role === "Lord");
    assert.ok(lord, "the lawful fixture has a Lord");
    const target = rows.find(player => player.seat === 3);
    const source = rows.find(player => player.seat === 0);
    const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const cardOf = (id, kind) => hand(id).find(card => card.kind === kind);
    const send = async (action, actor, values = {}) => {
      const token = game.tokensByPlayer.get(actor.id);
      const view = await state(game.code, token, false, actor.id);
      assert.equal(view.status, 200, "the controlled actor has a lawful view");
      return requestOnce(action, { code: game.code, token, ...values,
        context: { actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
          pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    };
    const requireOk = (response, message) => assert.equal(response.status, 200, protectedDiagnostic(message, response));
    // Advance from the actual Lord, retaining the real cards required by both actors.
    const retained = new Set([...hand(source.id), ...hand(target.id)].map(card => card.id));
    let targetEquipped = false, sourceReady = false;
    for (let turn = 0; turn < 5; turn += 1) {
      const actor = rows.find(player => player.seat === (lord.seat + turn) % 4);
      assert.ok(actor, "the next living seat exists");
      assert.equal(query(`SELECT phase='draw' AND turn_seat=${actor.seat} FROM rooms WHERE id=${quote(game.roomId)}`) === "1",
        true, "the real turn reaches the expected seat");
      await enterProtectedPlayPhase(game, actor.id, { drawEvidence: true }).catch(error => {
        error.message = `Rock Axe Draw choice=${choice} turn=${turn} seat=${actor.seat}: ${error.message}`;
        throw error;
      });
      if (actor.id === source.id && targetEquipped) {
        sourceReady = true;
        break;
      }
      if (actor.id === target.id) {
        const mount = cardOf(target.id, "Shadowrunner");
        assert.equal(Boolean(mount), true, "the target owns the actual Mount");
        requireOk(await send("play_card", target, { cardId: mount.id }), "equip the target Mount");
        targetEquipped = true;
      }
      requireOk(await send("end_turn", actor), "end the current lawful turn");
      const nextSeat = (actor.seat + 1) % 4;
      const until = Date.now() + 15_000;
      let nextReady = false, discarded = false;
      while (Date.now() < until) {
        const phase = query(`SELECT phase || ':' || turn_seat FROM rooms WHERE id=${quote(game.roomId)}`);
        const [, , reserved, sealed, acked] = protectedCounters(game.roomId).split(":").map(Number);
        if (reserved !== sealed || sealed !== acked) {
          await new Promise(resolve => setTimeout(resolve, 25));
          continue;
        }
        if (phase === `discard:${actor.seat}` && !discarded) {
          const held = hand(actor.id);
          const hp = Number(query(`SELECT hp FROM players WHERE id=${quote(actor.id)}`));
          const excess = held.length - hp;
          const eligible = held.filter(card => !retained.has(card.id));
          assert.equal(excess > 0 && eligible.length >= excess, true, "the real excess can be discarded without losing the fixture cards");
          requireOk(await send("discard_cards", actor, { cardIds: eligible.slice(0, excess).map(card => card.id) }),
            "discard the exact real excess");
          discarded = true;
        } else if (phase === `draw:${nextSeat}`) {
          nextReady = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.equal(nextReady, true, "the next living seat begins its real Draw Phase");
    }
    assert.equal(sourceReady, true, "the attacker reaches Play after the target equips the Mount");
    const axe = cardOf(source.id, "RockCleavingAxe"), attack = cardOf(source.id, "Attack");
    assert.equal(Boolean(axe && attack), true, "the source owns the actual Axe and Attack");
    requireOk(await send("play_card", source, { cardId: axe.id }), "equip the Axe");
    requireOk(await send("play_card", source, { cardId: attack.id, targetId: target.id }), "play the original Attack");
    const dodge = cardOf(target.id, "Dodge");
    const cost = [cardOf(source.id, "Dodge"), cardOf(source.id, "Peach")];
    assert.equal(Boolean(dodge && cost.every(Boolean)), true, "the target and source own their physical cards");
    const hp = Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`));
    const before = protectedCounters(game.roomId).split(":").map(Number);
    requireOk(await send("respond", target, { providerId: "card", cardId: dodge.id }), "play the real Dodge");
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
    assert.equal(pending?.kind === "trigger" && pending.event === "attack_dodged"
      && pending.actorId === source.id && pending.continuation?.targetId === target.id, true,
      "the Axe choice belongs to the original attacker");
    const view = await state(game.code, game.tokensByPlayer.get(source.id), false, source.id);
    const option = view.data.currentAction?.triggerOptions?.find(item => item.effectId === "rock_cleaving_axe_attack_dodged");
    assert.equal(Boolean(option?.selection?.min === 2 && option.selection.max === 2), true,
      "the authoritative choice requires two cards");
    requireOk(await send(choice === "apply" ? "trigger" : "decline_trigger", source,
      choice === "apply" ? { providerId: "rock_cleaving_axe_attack_dodged", cardIds: cost.map(card => card.id) } : {}),
      "settle the Axe choice");
    const until = Date.now() + 15_000;
    let finished = false, after = [];
    while (Date.now() < until) {
      finished = query(`SELECT phase IN ('play','play-struck') AND pending_json IS NULL
        AND turn_seat=${source.seat} FROM rooms WHERE id=${quote(game.roomId)}`) === "1";
      if (finished) {
        after = protectedCounters(game.roomId).split(":").map(Number);
        if (after.length === 5 && after.every((value, index) => value - before[index] === 3)) break;
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(finished, true, "the original source resumes without a client nudge");
    assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`)) === hp - (choice === "apply" ? 1 : 0), true,
      "only the paid Axe forces the original damage once");
    assert.equal(protectedCardCount(game.roomId, attack.id, "discard") === 1
      && protectedCardCount(game.roomId, dodge.id, "discard") === 1
      && protectedCardCount(game.roomId, axe.id, "equipment") === 1
      && cost.every(card => protectedCardCount(game.roomId, card.id, choice === "apply" ? "discard" : "hand") === 1), true,
    "the Attack, Dodge, Axe and both cost cards retain their exact physical destinations");
    assert.equal(after.length === 5 && after.every((value, index) => value - before[index] === 3), true,
      "the three commits have matching scheduling, projection, seal and ACK watermarks");
    const replay = await send("decline_trigger", source);
    assert.equal([400, 409].includes(replay.status), true, "the completed Axe choice cannot be replayed");
    assert.equal(protectedCounters(game.roomId).split(":").map(Number).every((value, index) => value === after[index]), true,
      "replay does not commit again");
  }
});

registerProtectedRuntimeTest("FND-PORT-03E2 PROTECTED: Yin-Yang Swords resolves discard or draw", { timeout: 120_000 }, async () => {
  for (const choice of ["discard", "draw"]) {
    const heroes = { 0: "sun-quan", 1: "guan-yu", 2: "zhang-fei", 3: "sun-shangxiang" };
    const hands = { 0: ["YinYangSwords", "Attack", "Dodge", "Peach"], 1: ["Attack", "Dodge", "Peach", "Duel"],
      2: ["Attack", "Dodge", "Peach", "Duel"], 3: ["ZhugeCrossbow", "NioShield", "Shadowrunner", "Dodge"] };
    let game, rows;
    for (let attempt = 0; attempt < 24; attempt += 1) {
      game = await createProtectedPlayGame("Protected Yin-Yang " + choice, hands, heroes);
      rows = protectedRows(game.roomId);
      if (rows.some(p => p.seat === 3 && p.role === "Lord")) break;
    }
    assert.equal(rows.some(p => p.seat === 3 && p.role === "Lord"), true, "a fresh lawful fixture starts with the target");
    const source = rows.find(p => p.seat === 0), target = rows.find(p => p.seat === 3);
    const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const cardOf = (id, kind) => hand(id).find(c => c.kind === kind);
    const send = async (action, actor, values = {}) => {
      const token = game.tokensByPlayer.get(actor.id);
      const view = await state(game.code, token, false, actor.id);
      assert.equal(view.status, 200, "the controlled actor has a lawful view");
      return requestOnce(action, { code: game.code, token, ...values, context: {
        actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
        pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    };
    const ok = (r, message) => assert.equal(r.status, 200, protectedDiagnostic(message, r));
    await enterProtectedPlayPhase(game, target.id);
    for (const kind of ["ZhugeCrossbow", "NioShield", "Shadowrunner"]) {
      const targetEquipment = cardOf(target.id, kind);
      assert.equal(Boolean(targetEquipment), true, "the target owns the legal equipment card");
      ok(await send("play_card", target, { cardId: targetEquipment.id }), "equip the target's card");
    }
    ok(await send("end_turn", target), "end the Lord's turn");
    const untilSource = Date.now() + 15_000;
    while (Date.now() < untilSource && query(`SELECT phase='draw' AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) !== "1") {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(query(`SELECT phase='draw' AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) === "1", true,
      "the attacker begins the next turn");
    await enterProtectedPlayPhase(game, source.id);
    const sword = cardOf(source.id, "YinYangSwords"), attack = cardOf(source.id, "Attack");
    assert.equal(Boolean(sword && attack), true, "the attacker owns the actual sword and Attack");
    ok(await send("play_card", source, { cardId: sword.id }), "equip the sword");
    ok(await send("play_card", source, { cardId: attack.id, targetId: target.id }), "play the original Attack");
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
    assert.equal(pending?.kind === "trigger" && pending.event === "attack_targeted" && pending.actorId === target.id
      && pending.continuation?.declaration?.sourceId === source.id, true, "the target owns the sword choice");
    const before = protectedCounters(game.roomId).split(":").map(Number);
    const oldSource = hand(source.id), oldTarget = hand(target.id), discarded = oldTarget[0];
    const deck = JSON.parse(query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`));
    assert.equal(Boolean(discarded && deck[0]), true, "the lawful fixture has a target card and a draw card");
    const hp = Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`));
    ok(await send("trigger", target, { providerId: "yin_yang_swords_attack_targeted", choice,
      ...(choice === "discard" ? { cardKeys: ["hand:0"] } : {}) }), "resolve the sword choice");
    const blocked = ["♠", "♣"].includes(attack.suit);
    const response = JSON.parse(query(`SELECT COALESCE(pending_json, 'null') FROM rooms WHERE id=${quote(game.roomId)}`));
    assert.equal(blocked ? response === null : response?.kind === "response" && response.requirement?.kind === "dodge"
      && response.actorId === target.id && response.continuation?.sourceId === source.id, true,
    "the actual armor blocks a black Attack or the original Dodge response opens");
    const newSource = hand(source.id), newTarget = hand(target.id);
    assert.equal(JSON.stringify(newSource) === JSON.stringify(choice === "draw" ? [...oldSource, deck[0]] : oldSource)
      && JSON.stringify(newTarget) === JSON.stringify(choice === "discard" ? oldTarget.slice(1) : oldTarget), true,
      "only the chosen physical hand changes");
    assert.equal(protectedCardCount(game.roomId, discarded.id, choice === "discard" ? "discard" : "hand") === 1
      && protectedCardCount(game.roomId, attack.id, "discard") === 1 && protectedCardCount(game.roomId, sword.id, "equipment") === 1, true,
      "the physical cards retain their expected zones");
    const dodge = cardOf(target.id, "Dodge");
    const playedDodge = !blocked && choice === "discard" && Boolean(dodge);
    if (blocked) { /* The actual armor already settled this Attack. */ }
    else if (playedDodge) ok(await send("respond", target, { providerId: "card", cardId: dodge.id }), "play the real Dodge");
    else ok(await send("decline_response", target), "decline the Dodge");
    const until = Date.now() + 15_000;
    let after = [], finished = false;
    while (Date.now() < until) {
      finished = query(`SELECT phase IN ('play','play-struck') AND pending_json IS NULL AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) === "1";
      if (finished) {
        after = protectedCounters(game.roomId).split(":").map(Number);
        if (after.length === 5 && after.every((v, i) => v - before[i] === (blocked ? 1 : 2))) break;
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(finished, true, "the original attacker resumes without a client nudge");
    assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`)) === hp - (blocked || playedDodge ? 0 : 1), true,
      "only the declined Dodge applies the original damage");
    assert.equal(after.length === 5 && after.every((v, i) => v - before[i] === (blocked ? 1 : 2)), true, "both commits are sealed and acknowledged");
    const replay = await send("trigger", target, { providerId: "yin_yang_swords_attack_targeted", choice: "draw" });
    assert.equal([400, 409].includes(replay.status), true, "the completed choice cannot be replayed");
    assert.equal(protectedCounters(game.roomId).split(":").map(Number).every((v, i) => v === after[i]), true, "replay does not commit");
  }
});

registerProtectedRuntimeTest("FND-PORT-04A2A PROTECTED: ordinary lethal damage settles sequential rescue and defeat", { timeout: 120_000 }, async () => {
  for (const choice of ["no_responder", "rescue", "decline"]) {
    const handKinds = choice === "no_responder" ? ["Attack", "Attack", "Attack", "Dodge"]
      : ["Attack", "Attack", "Attack", "Peach"];
    const hands = Object.fromEntries([0, 1, 2, 3].map(seat => [seat, handKinds]));
    const targetHeroes = ["zhou-yu", "zhen-ji", "huang-yueying"];
    const heroes = (actor, selected) => actor.role === "Lord" ? "zhang-fei"
      : targetHeroes.find(hero => !selected.has(hero));
    let game, rows, source, target;
    for (let attempt = 0; attempt < 16; attempt += 1) {
      game = await createProtectedPlayGame("Protected sequential rescue " + choice, hands, heroes);
      rows = protectedRows(game.roomId);
      source = rows.find(player => player.role === "Lord");
      target = rows.find(player => player.role !== "Lord" && player.hp === 3
        && [1, 3].includes(Math.abs(player.seat - source.seat)));
      if (!target) continue;
      await enterProtectedPlayPhase(game, source.id);
      const hasPeach = rows.some(player => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(player.id)}`))
        .some(card => card.kind === "Peach"));
      if (choice !== "no_responder" || !hasPeach) break;
      target = null;
    }
    assert.equal(Boolean(target), true, "a fresh legal fixture has an adjacent three-HP target");
    const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const send = async (action, actor, values = {}) => {
      const token = game.tokensByPlayer.get(actor.id);
      const view = await state(game.code, token, false, actor.id);
      assert.equal(view.status, 200, "the controlled actor has a lawful view");
      return requestOnce(action, { code: game.code, token,
        ...(view.data.currentAction?.sharedWindow?.windowId ? { windowId: view.data.currentAction.sharedWindow.windowId } : {}),
        ...values, context: {
        actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
        pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    };
    const ok = (response, label) => assert.equal(response.status, 200, protectedDiagnostic(label, response));
    const physical = () => {
      const room = JSON.parse(query(`SELECT json_object('deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(game.roomId)}`));
      const cards = [...JSON.parse(room.deck), ...JSON.parse(room.discard)];
      for (const row of protectedRows(game.roomId)) cards.push(...JSON.parse(row.hand), ...Object.values(JSON.parse(row.equipment ?? "{}")).filter(Boolean));
      const ids = cards.map(card => card.id);
      assert.equal(new Set(ids).size === ids.length, true, "physical cards occupy unique zones");
      return ids.sort();
    };
    const attacks = hand(source.id).filter(card => card.kind === "Attack");
    assert.equal(attacks.length >= 3, true, "the Lord owns three physical Attacks");
    for (const attack of attacks.slice(0, 2)) {
      ok(await send("play_card", source, { cardId: attack.id, targetId: target.id }), "open ordinary Attack");
      ok(await send("decline_response", target), "decline ordinary Dodge");
    }
    const last = attacks[2];
    ok(await send("play_card", source, { cardId: last.id, targetId: target.id }), "open lethal Attack");
    const before = protectedCounters(game.roomId).split(":").map(Number);
    const identities = physical();
    ok(await send("decline_response", target), "decline lethal Dodge");
    let responses = 0;
    const window = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`)) ?? null;
    assert.equal(window?.kind === "shared_response_window" && window.continuation?.mode === "DYING_PEACH", true,
      "lethal damage opens the real shared Peach window");
    if (choice === "no_responder") {
      // A fresh authorized full read may mark only the exact durably owned window.
      const query = new URLSearchParams({ code: game.code, token: game.tokensByPlayer.get(target.id), testViewerId: target.id });
      const untilOwner = Math.min(window.deadline, Date.now() + 2_000);
      let view;
      do {
        const response = await fetch(`${baseUrl}/api/rooms?${query}`, { headers: { "X-WTK-Read-Mode": "v1" } });
        assert.equal(response.status, 200, "the authorized full read succeeds");
        view = await response.json();
        if (view.presentationSnapshot?.sharedResponseWindow?.expiryOwner === "canonical_server_v1") break;
        await new Promise(resolve => setTimeout(resolve, 25));
      } while (Date.now() < untilOwner);
      const projected = view?.presentationSnapshot?.sharedResponseWindow;
      assert.equal(projected?.expiryOwner === "canonical_server_v1"
        && projected.windowId === window.windowId && projected.deadline === window.deadline, true,
      "the exact protected Peach window has a durable server expiry owner");
      const ordinary = await state(game.code, game.tokensByPlayer.get(target.id), false, target.id);
      assert.equal(ordinary.data.presentationSnapshot?.sharedResponseWindow?.expiryOwner === undefined, true,
        "the ordinary read does not claim the opt-in expiry owner");
    }
    if (choice !== "no_responder") {
      let played = false;
      for (const playerId of window.priorityPlayerIds) {
        const responder = rows.find(row => row.id === playerId);
        assert.equal(Boolean(responder), true, "the shared rescue has a legal participant");
        const peach = hand(responder.id).find(card => card.kind === "Peach");
        if (choice === "rescue" && !played && peach) {
          ok(await send("give_peach", responder, { cardId: peach.id, providerId: "card" }), "submit physical Peach");
          played = true;
        } else ok(await send("skip_rescue", responder), "pass shared rescue");
        responses += 1;
      }
      if (choice === "rescue") assert.equal(played, true, "a legal physical Peach was submitted");
    }
    const until = Date.now() + 15_000;
    let after = [], settled = false;
    while (Date.now() < until) {
      settled = query(`SELECT phase IN ('play','play-struck','finished') AND pending_json IS NULL FROM rooms WHERE id=${quote(game.roomId)}`) === "1";
      after = protectedCounters(game.roomId).split(":").map(Number);
      if (settled && after.length === 5 && after[2] === after[3] && after[3] === after[4]) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(settled, true, "the protected rescue or defeat resumes autonomously");
    assert.equal(after.length === 5 && after[2] === after[3] && after[3] === after[4]
      && after[0] - before[0] === after[1] - before[1], true, "the exact protected revisions are sealed and acknowledged");
    // W11, each W07, W08, W09 and W12 commit once. A paid Peach
    // additionally traverses the W06 recovery checkpoint before W12.
    const expected = 4 + responses + (choice === "rescue" ? 1 : 0);
    assert.deepEqual([after[0] - before[0], after[2] - before[2]], [expected, expected],
      "lethal damage and its settlement each commit once: " + JSON.stringify({ choice, responses, before, after }));
    const result = protectedRows(game.roomId).find(row => row.id === target.id);
    assert.equal(result.hp === (choice === "rescue" ? 1 : 0) && result.alive === (choice === "rescue" ? 1 : 0), true,
      "the target has the exact rescued or defeated state");
    assert.equal(physical().join("|") === identities.join("|"), true, "all physical card identities are conserved");
  }
});

registerProtectedRuntimeTest("FND-PORT-04A1 PROTECTED: ordinary defeat ends the Standard match with a Lord victory", { timeout: 120_000 }, async () => {
  // With the existing bot-runtime deck seed, the normal draw and Rebel reward
  // contain three further physical Attacks after these legal opening hands.
  const hands = { 0: ["Attack", "Attack", "Attack", "Attack"],
    1: ["RainingArrows", "Steal", "Lightning", "Dodge"],
    2: ["Overindulgence", "YellowHoofedFlyingLightning", "Duel", "Dodge"],
    3: ["Dodge", "EightTrigrams", "Peach", "YinYangSwords"] };
  const targetHeroes = ["zhou-yu", "zhen-ji", "huang-yueying"];
  const heroes = (actor, selected) => actor.role === "Lord" ? "zhang-fei"
    : targetHeroes.find(hero => !selected.has(hero));
  let game, rows, source, rebel, renegade;
  for (let attempt = 0; attempt < 48; attempt += 1) {
    game = await createProtectedPlayGame("Protected match victory", hands, heroes);
    rows = protectedRows(game.roomId);
    source = rows.find(player => player.role === "Lord");
    rebel = rows.find(player => player.role === "Rebel");
    renegade = rows.find(player => player.role === "Renegade");
    // The Lord owns the prepared Attacks; the Rebel must be adjacent.
    if (source.seat === 0 && [1, 3].includes(Math.abs(rebel.seat - source.seat))) break;
    game = null;
  }
  assert.equal(Boolean(game), true, "a fresh legal fixture permits both ordinary defeats");
  await enterProtectedPlayPhase(game, source.id);
  const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
  const sendPayload = async (actor, values = {}) => {
    const token = game.tokensByPlayer.get(actor.id);
    const view = await state(game.code, token, false, actor.id);
    assert.equal(view.status, 200, "the controlled actor has a lawful view");
    return { code: game.code, token,
      ...(view.data.currentAction?.sharedWindow?.windowId ? { windowId: view.data.currentAction.sharedWindow.windowId } : {}),
      ...values, context: { actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
        pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } };
  };
  const send = async (action, actor, values) => requestOnce(action, await sendPayload(actor, values));
  const ok = (response, label) => assert.equal(response.status, 200, protectedDiagnostic(label, response));
  const physical = () => {
    const room = JSON.parse(query(`SELECT json_object('deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(game.roomId)}`));
    const cards = [...JSON.parse(room.deck), ...JSON.parse(room.discard)];
    for (const row of protectedRows(game.roomId)) {
      const judgement = JSON.parse(query(`SELECT judgement_json FROM players WHERE id=${quote(row.id)}`));
      cards.push(...JSON.parse(row.hand), ...judgement, ...Object.values(JSON.parse(row.equipment ?? "{}")).filter(Boolean));
    }
    const ids = cards.map(card => card.id);
    assert.equal(new Set(ids).size === ids.length, true, "physical cards occupy unique zones");
    return ids.sort();
  };
  const identities = physical();
  let lastAttackPayload;
  for (const target of [rebel, renegade]) {
    assert.equal(target.hp, 3, "the lawful target starts at three HP");
    for (let hit = 0; hit < 3; hit += 1) {
      const attack = hand(source.id).find(card => card.kind === "Attack");
      assert.equal(Boolean(attack), true, "the Lord has a physical Attack");
      const payload = await sendPayload(source, { cardId: attack.id, targetId: target.id });
      ok(await requestOnce("play_card", payload), "open ordinary Attack");
      if (target === renegade && hit === 2) lastAttackPayload = payload;
      if (hit < 2) {
        ok(await send("decline_response", target), "decline ordinary Dodge");
        continue;
      }
      const before = protectedCounters(game.roomId).split(":").map(Number);
      const sourceHandBefore = hand(source.id).length;
      ok(await send("decline_response", target), "decline lethal Dodge");
      const window = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
      assert.equal(window?.kind === "shared_response_window" && window.continuation?.mode === "DYING_PEACH", true,
        "lethal damage opens the real shared Peach window");
      for (const playerId of window.priorityPlayerIds) {
        const responder = rows.find(row => row.id === playerId);
        assert.equal(Boolean(responder), true, "the shared rescue has a legal participant");
        ok(await send("skip_rescue", responder), "pass shared rescue");
      }
      const until = Date.now() + 15_000;
      let after = [], settled = false;
      while (Date.now() < until) {
        settled = query(`SELECT phase IN ('play','play-struck','finished') AND pending_json IS NULL FROM rooms WHERE id=${quote(game.roomId)}`) === "1";
        after = protectedCounters(game.roomId).split(":").map(Number);
        if (settled && after.length === 5 && after[2] === after[3] && after[3] === after[4]) break;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      const expected = 4 + window.priorityPlayerIds.length;
      assert.equal(settled && after.length === 5 && after[0] - before[0] === expected
        && after[1] - before[1] === expected && after[2] - before[2] === expected
        && after[2] === after[3] && after[3] === after[4], true, "each lethal continuation commits and is acknowledged once");
      const defeated = protectedRows(game.roomId).find(row => row.id === target.id);
      assert.equal(defeated.hp === 0 && defeated.alive === 0 && JSON.parse(defeated.hand).length === 0
        && Object.values(JSON.parse(defeated.equipment ?? "{}")).filter(Boolean).length === 0, true, "the target is defeated and its zones are cleared");
      assert.equal(hand(source.id).length === sourceHandBefore + (target === rebel ? 3 : 0), true,
        "only the Rebel defeat gives the Lord three physical reward cards");
      assert.equal(physical().join("|") === identities.join("|"), true, "all physical cards are conserved");
    }
  }
  const final = JSON.parse(query(`SELECT json_object('status',status,'phase',phase,'pending',pending_json,'log',log_json) FROM rooms WHERE id=${quote(game.roomId)}`));
  const victory = JSON.parse(final.log).filter(entry => entry.startsWith("@event:"))
    .map(entry => JSON.parse(entry.slice(7))).filter(event => event.message === "Lord and Loyalist victory! The match is over.");
  assert.equal(final.status === "finished" && final.phase === "finished" && final.pending === null, true, "the real match reaches its terminal state");
  assert.equal(victory.length === 1 && victory[0].presentation !== false && !victory[0].privateToPlayerId, true,
    "one public victory event records the outcome");
  const counters = protectedCounters(game.roomId);
  const roomState = protectedRoomState(game.roomId), playerState = protectedPlayerState(game.roomId);
  const replay = await requestOnce("play_card", lastAttackPayload);
  assert.equal(replay.status === 409 || replay.status === 403, true, "the terminal replay is rejected");
  assert.equal(protectedCounters(game.roomId) === counters && protectedRoomState(game.roomId) === roomState
    && protectedPlayerState(game.roomId) === playerState, true, "the terminal replay changes no state or watermark");
});

registerProtectedRuntimeTest("FND-PORT-04A1 PROTECTED: ordinary nonterminal defeat advances to the next living turn without discard", { timeout: 120_000 }, async () => {
  const hands = Object.fromEntries([0, 1, 2, 3].map(seat => [seat, ["Attack", "Attack", "Attack", "Dodge"]]));
  const heroes = (actor, selected) => actor.role === "Lord" ? "zhang-fei"
    : actor.role === "Renegade" ? "huang-yueying"
      : ["guan-yu", "zhao-yun"].find(hero => !selected.has(hero));
  let game, rows, source, target;
  for (let attempt = 0; attempt < 48; attempt += 1) {
    game = await createProtectedPlayGame("Protected ordinary defeat handoff", hands, heroes);
    rows = protectedRows(game.roomId);
    source = rows.find(player => player.role === "Lord");
    target = rows.find(player => player.role === "Renegade" && player.seat === (source.seat + 1) % 4);
    if (target) break;
  }
  assert.equal(Boolean(target), true, "a fresh legal fixture has the Renegade immediately after the Lord");
  const next = rows.find(player => player.seat === (source.seat + 2) % 4);
  await enterProtectedPlayPhase(game, source.id);
  const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
  const room = () => JSON.parse(query(`SELECT json_object('status',status,'phase',phase,'pending',pending_json,
    'seat',turn_seat,'epoch',turn_epoch,'deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(game.roomId)}`));
  const physical = () => {
    const stored = room();
    const cards = [...JSON.parse(stored.deck), ...JSON.parse(stored.discard)];
    for (const row of protectedRows(game.roomId)) {
      cards.push(...JSON.parse(row.hand), ...Object.values(JSON.parse(row.equipment ?? "{}")).filter(Boolean),
        ...JSON.parse(query(`SELECT judgement_json FROM players WHERE id=${quote(row.id)}`)));
    }
    const ids = cards.map(card => card.id);
    assert.equal(new Set(ids).size === ids.length, true, "physical cards occupy unique zones");
    return ids.sort().join("|");
  };
  const identities = physical();
  const send = async (action, actor, values = {}) => {
    const token = game.tokensByPlayer.get(actor.id);
    const view = await state(game.code, token, false, actor.id);
    assert.equal(view.status, 200, "the controlled actor has a lawful view");
    return requestOnce(action, { code: game.code, token,
      ...(view.data.currentAction?.sharedWindow?.windowId ? { windowId: view.data.currentAction.sharedWindow.windowId } : {}),
      ...values, context: { actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
        pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
  };
  const ok = (response, label) => assert.equal(response.status, 200, protectedDiagnostic(label, response));
  const attacks = hand(source.id).filter(card => card.kind === "Attack").slice(0, 3);
  assert.equal(attacks.length, 3, "the Lord owns three physical Attacks");
  for (let hit = 0; hit < attacks.length; hit += 1) {
    ok(await send("play_card", source, { cardId: attacks[hit].id, targetId: target.id }), "open ordinary Attack");
    const before = protectedCounters(game.roomId).split(":").map(Number);
    ok(await send("decline_response", target), "decline ordinary Dodge");
    if (hit < 2) continue;
    const window = JSON.parse(room().pending);
    assert.equal(window?.kind === "shared_response_window" && window.continuation?.mode === "DYING_PEACH", true,
      "lethal damage opens the real shared Peach window");
    for (const playerId of window.priorityPlayerIds) {
      const responder = rows.find(row => row.id === playerId);
      assert.equal(Boolean(responder), true, "the rescue participant is present");
      ok(await send("skip_rescue", responder), "pass shared rescue");
    }
    const until = Date.now() + 15_000;
    let settled = false;
    do {
      const current = room(), counts = protectedCounters(game.roomId).split(":").map(Number);
      settled = current.status === "playing" && current.phase === "play" && current.pending === null
        && counts[2] === counts[3] && counts[3] === counts[4]
        && counts[0] - before[0] === 4 + window.priorityPlayerIds.length;
      if (!settled) await new Promise(resolve => setTimeout(resolve, 25));
    } while (!settled && Date.now() < until);
    assert.equal(settled, true, "the real nonterminal defeat settles and is acknowledged");
  }
  const defeated = protectedRows(game.roomId).find(player => player.id === target.id);
  assert.equal(defeated.alive === 0 && defeated.hp === 0 && JSON.parse(defeated.hand).length === 0, true,
    "the Renegade is defeated and the hand is cleared");
  assert.equal(hand(source.id).length <= source.hp, true, "the ending player has no excess hand");
  const prior = room(), before = protectedCounters(game.roomId).split(":").map(Number);
  ok(await send("end_turn", source), "end the turn without discard after defeat");
  const until = Date.now() + 15_000;
  let current, after;
  do {
    current = room();
    after = protectedCounters(game.roomId).split(":").map(Number);
    if (current.epoch === prior.epoch + 1 && after[2] === after[3] && after[3] === after[4]) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < until);
  assert.equal(current.status === "playing" && current.seat === next.seat && current.epoch === prior.epoch + 1
    && ["draw", "response"].includes(current.phase), true, "the next living seat begins exactly one turn");
  assert.deepEqual(after.map((value, index) => value - before[index]), [2, 2, 2, 2, 2],
    "turn end and turn start each commit and acknowledge once");
  assert.equal(physical() === identities, true, "all physical cards remain conserved");
});

registerProtectedRuntimeTest("FND-PORT-03E2 PROTECTED: Green Dragon Blade follows a Dodge or declines", { timeout: 120_000 }, async () => {
  for (const choice of ["apply", "decline"]) {
    const heroes = { 0: choice === "apply" ? "ma-chao" : "sun-quan", 1: "guan-yu", 2: "zhang-fei", 3: "liu-bei" };
    const hands = { 0: ["GreenDragonBlade", "Attack", "Attack", "Peach"],
      1: ["Attack", "Dodge", "Peach", "Duel"], 2: ["Attack", "Dodge", "Peach", "Duel"],
      3: ["Shadowrunner", "Attack", "Dodge", "Peach"] };
    let game, rows;
    for (let attempt = 0; attempt < 24; attempt += 1) {
      game = await createProtectedPlayGame("Protected Green Dragon " + choice, hands, heroes);
      rows = protectedRows(game.roomId);
      if (rows.some(player => player.seat === 3 && player.role === "Lord")) break;
    }
    assert.equal(rows.some(player => player.seat === 3 && player.role === "Lord"), true, "a fresh lawful fixture starts with the target as Lord");
    const target = rows.find(player => player.seat === 3), source = rows.find(player => player.seat === 0);
    const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const cardOf = (id, kind) => hand(id).find(card => card.kind === kind);
    const send = async (action, actor, values = {}) => {
      const token = game.tokensByPlayer.get(actor.id);
      const view = await state(game.code, token, false, actor.id);
      assert.equal(view.status, 200, "the controlled actor has a lawful view");
      return requestOnce(action, { code: game.code, token, ...values, context: {
        actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
        pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    };
    const ok = (response, label) => assert.equal(response.status, 200, protectedDiagnostic(label, response));
    await enterProtectedPlayPhase(game, target.id);
    ok(await send("play_card", target, { cardId: cardOf(target.id, "Shadowrunner").id }), "equip target mount");
    ok(await send("end_turn", target), "end Lord turn");
    const untilSource = Date.now() + 15_000;
    while (Date.now() < untilSource && query(`SELECT phase='draw' AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) !== "1") {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(query(`SELECT phase='draw' AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) === "1", true, "attacker begins the next turn");
    await enterProtectedPlayPhase(game, source.id);
    const blade = cardOf(source.id, "GreenDragonBlade");
    const attacks = hand(source.id).filter(card => card.kind === "Attack");
    assert.equal(Boolean(blade && attacks.length === 2), true, "the source owns the blade and two physical Attacks");
    const [original, follow] = attacks;
    ok(await send("play_card", source, { cardId: blade.id }), "equip Green Dragon Blade");
    ok(await send("play_card", source, { cardId: original.id, targetId: target.id }), "play original Attack");
    const pendingAt = () => JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
    if (choice === "apply") {
      const first = pendingAt();
      assert.equal(first?.kind === "trigger" && first.event === "attack_targeted" && first.actorId === source.id
        && first.continuation?.declaration?.sequenceStartCardId === original.id, true, "the original Attack offers real Cavalry");
      ok(await send("decline_trigger", source), "decline original Cavalry");
    }
    const dodge = cardOf(target.id, "Dodge");
    const hp = Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`));
    const before = protectedCounters(game.roomId).split(":").map(Number);
    ok(await send("respond", target, { providerId: "card", cardId: dodge.id }), "play physical Dodge");
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
    assert.equal(pending?.kind === "trigger" && pending.event === "attack_dodged" && pending.actorId === source.id
      && pending.continuation?.targetId === target.id, true, "the original attacker owns the optional follow-up");
    ok(await send(choice === "apply" ? "trigger" : "decline_trigger", source, choice === "apply"
      ? { providerId: "green_dragon_blade_attack_dodged", cardId: follow.id, cardIds: [follow.id] } : {}), "resolve Green Dragon choice");
    if (choice === "apply") {
      const targeted = pendingAt();
      assert.equal(targeted?.kind === "trigger" && targeted.event === "attack_targeted" && targeted.actorId === source.id
        && targeted.continuation?.declaration?.sequenceStartCardId === follow.id, true, "the new Attack offers its own Cavalry");
      ok(await send("decline_trigger", source), "decline follow-up Cavalry");
      const response = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
      assert.equal(response?.kind === "response" && response.actorId === target.id && response.continuation?.kind === "attack"
        && response.continuation?.damageCards?.[0]?.id === follow.id, true, "the follow-up opens the real target response");
      ok(await send("decline_response", target), "decline the follow-up Dodge");
    }
    const until = Date.now() + 15_000;
    let after = [];
    while (Date.now() < until) {
      if (query(`SELECT phase IN ('play','play-struck') AND pending_json IS NULL AND turn_seat=0 FROM rooms WHERE id=${quote(game.roomId)}`) === "1") {
        after = protectedCounters(game.roomId).split(":").map(Number);
        if (after.length === 5 && after.every((value, index) => value - before[index] === (choice === "apply" ? 4 : 2))) break;
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(after.length === 5 && after.every((value, index) => value - before[index] === (choice === "apply" ? 4 : 2)), true,
      "each physical transition has one matching committed, sealed and acknowledged revision");
    assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`)) === hp - (choice === "apply" ? 1 : 0), true,
      "only the follow-up causes one actual damage");
    assert.equal(protectedCardCount(game.roomId, original.id, "discard") === 1 && protectedCardCount(game.roomId, dodge.id, "discard") === 1
      && protectedCardCount(game.roomId, blade.id, "equipment") === 1
      && protectedCardCount(game.roomId, follow.id, choice === "apply" ? "discard" : "hand") === 1, true,
    "all physical cards retain their exact destinations");
    const replay = await send("decline_trigger", source);
    assert.equal([400, 409].includes(replay.status), true, "the completed choice cannot be replayed");
    assert.equal(protectedCounters(game.roomId).split(":").map(Number).every((value, index) => value === after[index]), true,
      "replay does not commit again");
  }
});

registerProtectedRuntimeTest("FND-PORT-03E2 PROTECTED: Deflection redirects a physical Attack or declines", { timeout: 120_000 }, async () => {
  for (const choice of ["redirect-hit", "redirect-dodge", "decline"]) {
    const hands = { 0: ["Attack", "Dodge", "Peach", "Duel"], 1: ["Attack", "Dodge", "Peach", "Dismantle"],
      2: ["Attack", "Dodge", "Peach", "Duel"], 3: ["Attack", "Dodge", "Peach", "Duel"] };
    let lordSeat = null;
    const heroes = actor => {
      if (actor.role === "Lord") { lordSeat = actor.seat; return "sun-quan"; }
      assert.ok(Number.isInteger(lordSeat), "the lawful Lord selected first");
      const offset = (actor.seat - lordSeat + 4) % 4;
      return offset === 3 ? "daqiao" : offset === 2 ? "zhao-yun" : "liu-bei";
    };
    const game = await createProtectedPlayGame("Protected Deflection " + choice, hands, heroes);
    const rows = protectedRows(game.roomId);
    const source = rows.find(p => p.role === "Lord");
    assert.ok(source, "the source is the lawful Lord");
    const target = rows.find(p => p.seat === (source.seat + 3) % 4);
    const replacement = rows.find(p => p.seat === (source.seat + 2) % 4);
    assert.ok(target && replacement, "the adjacent Deflection seats exist");
    assert.equal(query(`SELECT turn_seat FROM rooms WHERE id=${quote(game.roomId)}`), String(source.seat), "the lawful Lord starts the turn");
    const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const cardOf = (id, kind) => hand(id).find(c => c.kind === kind);
    const send = async (action, actor, values = {}) => {
      const token = game.tokensByPlayer.get(actor.id);
      const view = await state(game.code, token, false, actor.id);
      assert.equal(view.status, 200, "the controlled actor has a lawful view");
      return requestOnce(action, { code: game.code, token, ...values, context: {
        actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
        pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    };
    const ok = (response, label) => assert.equal(response.status, 200, protectedDiagnostic(label, response));
    const pendingAt = () => JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
    await enterProtectedPlayPhase(game, source.id);
    const attack = cardOf(source.id, "Attack"), cost = cardOf(target.id, "Peach"), dodge = cardOf(replacement.id, "Dodge");
    assert.equal(Boolean(attack && cost && dodge), true, "the physical Attack, cost and Dodge are present");
    const hpOf = id => Number(query(`SELECT hp FROM players WHERE id=${quote(id)}`));
    const targetHpBefore = hpOf(target.id), replacementHpBefore = hpOf(replacement.id);
    ok(await send("play_card", source, { cardId: attack.id, targetId: target.id }), "open real Deflection");
    const pending = pendingAt();
    assert.equal(pending?.kind === "trigger" && pending.event === "attack_targeted" && pending.actorId === target.id
      && pending.continuation?.declaration?.sequenceStartCardId === attack.id, true, "the physical root opens the target's choice");
    const root = pending.continuation.declaration.rootEventId;
    const before = protectedCounters(game.roomId).split(":").map(Number);
    ok(await send(choice === "decline" ? "decline_trigger" : "trigger", target, choice === "decline" ? {} : {
      providerId: "daqiao_deflection", cardId: cost.id, targetId: replacement.id,
    }), "resolve Deflection");
    const response = pendingAt(), recipient = choice === "decline" ? target : replacement;
    assert.equal(response?.kind === "response" && response.actorId === recipient.id && response.continuation?.sourceId === source.id
      && response.continuation?.rootEventId === root && response.continuation?.damageCards?.[0]?.id === attack.id, true,
    "the real Dodge response retains the original Attack and source");
    ok(await send(choice === "redirect-dodge" ? "respond" : "decline_response", recipient,
      choice === "redirect-dodge" ? { providerId: "card", cardId: dodge.id } : {}), "settle the original Attack");
    const until = Date.now() + 15_000;
    while (Date.now() < until && query(`SELECT phase IN ('play','play-struck') AND pending_json IS NULL AND turn_seat=${source.seat} FROM rooms WHERE id=${quote(game.roomId)}`) !== "1") {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(query(`SELECT phase IN ('play','play-struck') AND pending_json IS NULL AND turn_seat=${source.seat} FROM rooms WHERE id=${quote(game.roomId)}`) === "1", true, "the source resumes");
    const after = protectedCounters(game.roomId).split(":").map(Number);
    assert.equal(after.length === 5 && after.every((n, i) => n - before[i] === 2), true, "both transitions commit and ACK exactly once");
    assert.equal(hpOf(target.id) === targetHpBefore - (choice === "decline" ? 1 : 0), true, "the original target's HP");
    assert.equal(hpOf(replacement.id) === replacementHpBefore - (choice === "redirect-hit" ? 1 : 0), true, "the replacement's HP");
    assert.equal(protectedCardCount(game.roomId, attack.id, "discard") === 1
      && protectedCardCount(game.roomId, cost.id, choice === "decline" ? "hand" : "discard") === 1
      && protectedCardCount(game.roomId, dodge.id, choice === "redirect-dodge" ? "discard" : "hand") === 1, true, "physical cards retain their exact destinations");
    const replay = await send("decline_trigger", target);
    assert.equal([400, 409].includes(replay.status), true, "the choice cannot be replayed");
    assert.equal(protectedCounters(game.roomId).split(":").map(Number).every((n, i) => n === after[i]), true, "replay cannot commit");
  }
});

registerProtectedRuntimeTest("FND-PORT-03E2 PROTECTED: Deflection pays real Equipment and resumes the original Attack", { timeout: 120_000 }, async () => {
  const weapons = ["ZhugeCrossbow", "BlueSteelSword", "YinYangSwords", "FrostSword"];
  const hands = Object.fromEntries(weapons.map((weapon, seat) => [seat, [weapon, "Attack", "Dodge"]]));
  const game = await createProtectedPlayGame("Protected equipment Deflection", hands, (actor, selected) => actor.role === "Lord"
    ? "daqiao" : ["sun-quan", "liu-bei", "zhao-yun"].find(hero => !selected.has(hero)));
  const rows = protectedRows(game.roomId), target = rows.find(p => p.role === "Lord");
  const source = rows.find(p => p.seat === (target.seat + 1) % 4), replacement = rows.find(p => p.seat === (target.seat + 3) % 4);
  const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
  const room = () => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'seat',turn_seat,'epoch',turn_epoch,
    'deck',deck_json,'discard',discard_json)
    FROM rooms WHERE id=${quote(game.roomId)}`));
  const allCards = () => {
    const r = room();
    return [...JSON.parse(r.deck), ...JSON.parse(r.discard), ...protectedRows(game.roomId).flatMap(p => [
      ...JSON.parse(p.hand), ...Object.values(JSON.parse(p.equipment || "{}")).filter(Boolean),
      ...JSON.parse(query(`SELECT judgement_json FROM players WHERE id=${quote(p.id)}`) || "[]"),
    ])].map(c => c.id).sort();
  };
  const hp = id => Number(query(`SELECT hp FROM players WHERE id=${quote(id)}`));
  const send = async (action, actor, values = {}) => {
    const token = game.tokensByPlayer.get(actor.id);
    const view = await state(game.code, token, false, actor.id);
    assert.equal(view.status, 200, "the controlled actor has a lawful view");
    const result = await requestOnce(action, { code: game.code, token, ...values, context: {
      actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
      pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    assert.equal(result.status, 200, protectedDiagnostic(`protected ${action}`, result));
  };
  await enterProtectedPlayPhase(game, target.id);
  const weapon = hand(target.id).find(c => c.kind === weapons[target.seat]);
  assert.ok(weapon, "the target owns the physical Weapon");
  await send("play_card", target, { cardId: weapon.id });
  assert.equal(protectedCardCount(game.roomId, weapon.id, "equipment"), 1, "the Weapon is actually equipped");
  const cardsBefore = allCards(), turnBefore = room(), handBefore = hand(target.id);
  const excess = handBefore.length - hp(target.id);
  assert.ok(excess > 0, "the real opening hand exceeds the target's limit");
  const beforeEnd = protectedCounters(game.roomId).split(":").map(Number);
  await send("end_turn", target);
  assert.equal(room().phase, "discard", "the target enters the real Discard Phase");
  const discarded = handBefore.slice(0, excess);
  await send("discard_cards", target, { cardIds: discarded.map(c => c.id) });
  const until = Date.now() + 15_000;
  while (Date.now() < until) {
    const r = room(), [, , reserved, sealed, acked] = protectedCounters(game.roomId).split(":").map(Number);
    if (r.phase === "draw" && r.seat === source.seat && r.pending === null && r.epoch === turnBefore.epoch + 1
      && reserved === sealed && sealed === acked) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal(room().phase === "draw" && room().seat === source.seat && room().pending === null, true, "the next actor begins Draw");
  assert.equal(room().epoch, turnBefore.epoch + 1, "the next living turn advances once");
  const afterEnd = protectedCounters(game.roomId).split(":").map(Number);
  assert.deepEqual(afterEnd.map((n, i) => n - beforeEnd[i]), [5, 5, 5, 5, 5], "the real Discard handoff commits and ACKs once per step");
  assert.equal(discarded.every(c => protectedCardCount(game.roomId, c.id, "discard") === 1), true, "the exact excess is discarded");
  const draw = await requestOnce("draw", { code: game.code, token: game.tokensByPlayer.get(source.id) }, { drawEvidence: true });
  if (draw.status !== 200) {
    const evidence = protectedDrawFailureEvidence(draw);
    assert.fail(`protected Draw Phase: http=${draw.status} evidence=${JSON.stringify(evidence)}`);
  }
  const attack = hand(source.id).find(c => c.kind === "Attack");
  assert.ok(attack, "the next actor owns a real Attack");
  const targetHp = hp(target.id), replacementHp = hp(replacement.id);
  await send("play_card", source, { cardId: attack.id, targetId: target.id });
  const opened = JSON.parse(room().pending);
  assert.equal(opened?.kind === "trigger" && opened.event === "attack_targeted" && opened.actorId === target.id
    && opened.continuation?.declaration?.sequenceStartCardId === attack.id, true, "the Attack opens the real Deflection choice");
  const root = opened.continuation.declaration.rootEventId;
  const before = protectedCounters(game.roomId).split(":").map(Number);
  await send("trigger", target, { providerId: "daqiao_deflection", cardId: weapon.id, targetId: replacement.id });
  const redirected = JSON.parse(room().pending);
  assert.equal(redirected?.kind === "response" && redirected.actorId === replacement.id
    && redirected.continuation?.rootEventId === root && redirected.continuation?.sourceId === source.id
    && redirected.continuation?.damageCards?.[0]?.id === attack.id, true, "the same Attack reaches the replacement's Dodge window");
  assert.equal(protectedCardCount(game.roomId, weapon.id, "equipment") === 0
    && protectedCardCount(game.roomId, weapon.id, "discard") === 1, true, "the exact equipped cost moves to discard");
  await send("decline_response", replacement);
  const settled = room();
  assert.equal(settled.phase === "play-struck" && settled.pending === null && settled.seat === source.seat, true, "the original source resumes");
  assert.equal(hp(target.id) === targetHp && hp(replacement.id) === replacementHp - 1, true, "only the replacement takes damage");
  assert.equal(protectedCardCount(game.roomId, attack.id, "discard"), 1, "the original Attack stays discarded");
  assert.equal(JSON.stringify(allCards()) === JSON.stringify(cardsBefore), true, "all physical cards are conserved");
  const after = protectedCounters(game.roomId).split(":").map(Number);
  assert.equal(after.length === 5 && after.every((n, i) => n - before[i] === 2), true, "redirect and damage commit and ACK once each");
  const replay = await requestOnce("decline_trigger", { code: game.code, token: game.tokensByPlayer.get(target.id) });
  assert.equal([400, 409].includes(replay.status), true, "the paid choice cannot be replayed");
  assert.equal(protectedCounters(game.roomId).split(":").map(Number).every((n, i) => n === after[i]), true, "replay cannot commit");
});

registerProtectedRuntimeTest("FND-PORT-04B1 PROTECTED: excess hand discard resumes the next living turn after same-store restart", async () => {
  const weapons = ["BlueSteelSword", "GreenDragonBlade", "RockCleavingAxe", "SkyPiercingHalberd"];
  const hands = Object.fromEntries(weapons.map((weapon, seat) => [seat, ["Attack", "Dodge", "Peach", weapon]]));
  const game = await createProtectedPlayGame("Protected discard handoff", hands, (actor, selected) =>
    actor.role === "Lord" ? "huang-yueying" : ["liu-bei", "guan-yu", "zhao-yun"].find(hero => !selected.has(hero)));
  const actor = protectedRows(game.roomId).find((player) => player.role === "Lord");
  await enterProtectedPlayPhase(game, actor.id);
  const roomRow = () => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'seat',turn_seat,
    'epoch',turn_epoch,'deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(game.roomId)}`));
  const allCards = () => {
    const room = roomRow();
    const players = protectedRows(game.roomId);
    return [...JSON.parse(room.deck), ...JSON.parse(room.discard), ...players.flatMap((p) => [
      ...JSON.parse(p.hand), ...Object.values(JSON.parse(p.equipment || "{}")).filter(Boolean),
      ...JSON.parse(query(`SELECT judgement_json FROM players WHERE id=${quote(p.id)}`) || "[]"),
    ])].map((card) => card.id).sort();
  };
  const originalCards = allCards();
  const act = async (action, player, values = {}) => {
    const result = await requestForViewer(action, { code: game.code, token: game.tokensByPlayer.get(player.id), ...values }, player.id);
    assert.equal(result.status, 200, protectedDiagnostic(`protected ${action}`, result));
  };
  const seatPlayer = seat => protectedRows(game.roomId).find(player => player.seat === seat);
  const firstTarget = seatPlayer((actor.seat + 3) % 4);
  const firstHand = JSON.parse(protectedRows(game.roomId).find(player => player.id === actor.id).hand);
  const firstAttack = firstHand.find(card => card.kind === "Attack");
  assert.ok(firstAttack, "the Lord owns a real Attack");
  await act("play_card", actor, { cardId: firstAttack.id, targetId: firstTarget.id });
  await act("decline_response", firstTarget);
  assert.equal(roomRow().phase, "play-struck", "the ordinary Attack was used");
  assert.equal(roomRow().pending, null, "the Attack response has settled");
  assert.equal(seatPlayer(firstTarget.seat).hp, firstTarget.hp - 1, "the real Attack dealt one damage");
  const hand = JSON.parse(protectedRows(game.roomId).find((p) => p.id === actor.id).hand);
  const required = hand.length - actor.hp;
  assert.ok(required > 0, "the real Play hand exceeds the Discard limit");
  const before = protectedCounters(game.roomId).split(":").map(Number);
  const ended = await requestOnce("end_turn", { code: game.code, token: game.tokensByPlayer.get(actor.id) });
  assert.equal(ended.status, 200, protectedDiagnostic("protected Discard opening", ended));
  assert.equal(roomRow().phase, "discard");
  const ids = hand.slice(0, required).map((card) => card.id);
  const discarded = await requestOnce("discard_cards", { code: game.code, token: game.tokensByPlayer.get(actor.id), cardIds: ids });
  assert.equal(discarded.status, 200, protectedDiagnostic("protected exact Discard", discarded));
  const waitFor = async (predicate, label) => {
    const until = Date.now() + 30000;
    do {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    } while (Date.now() < until);
    assert.fail(label);
  };
  await waitFor(() => {
    const room = roomRow();
    return room.phase === "resolving" && JSON.parse(room.pending || "null")?.kind === "discard_turn_handoff";
  }, "the committed discard reaches its durable handoff");
  const waiting = roomRow();
  const pending = JSON.parse(waiting.pending);
  assert.equal(pending.state, "waiting");
  assert.equal(pending.cardCount, required);
  if (process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL) {
    const response = await fetch(process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL, {
      method: "POST", headers: { authorization: `Bearer ${process.env.GAME_TEST_WORKER_RESTART_CONTROL_TOKEN}` },
    });
    const restarted = await response.json();
    assert.equal(response.status, 200, "the same-store Worker restart completes");
    assert.equal(restarted.state, "restarted", "the restarted local Worker is ready");
  }
  await waitFor(() => {
    const room = roomRow();
    const [, , reserved, sealed, acked] = protectedCounters(game.roomId).split(":").map(Number);
    return room.epoch === waiting.epoch + 1 && reserved === sealed && sealed === acked;
  }, "the autonomous handoff commits and is acknowledged");
  const after = roomRow();
  assert.equal(after.seat, pending.nextTurnSeat);
  assert.ok(["draw", "response"].includes(after.phase), "the next living turn begins");
  assert.equal(after.epoch, waiting.epoch + 1);
  assert.equal(after.pending === null || JSON.parse(after.pending).kind !== "discard_turn_handoff", true, "the old handoff is retired");
  assert.equal(JSON.stringify(allCards()) === JSON.stringify(originalCards), true, "all physical cards are conserved");
  const final = protectedCounters(game.roomId).split(":").map(Number);
  assert.deepEqual(final.map((value, index) => value - before[index]), [5, 5, 5, 5, 5],
    "open, discard, wait, due and advance each commit and acknowledge once");

  const next = seatPlayer(after.seat);
  assert.equal(after.phase, "draw", "the next ordinary turn starts in Draw");
  await act("draw", next);
  const nextHand = JSON.parse(protectedRows(game.roomId).find(player => player.id === next.id).hand);
  const weapon = nextHand.find(card => card.kind === weapons[next.seat]);
  const attack = nextHand.find(card => card.kind === "Attack");
  assert.ok(weapon && attack, "the next player owns the physical equipment and Attack");
  await act("play_card", next, { cardId: weapon.id });
  const nextTarget = seatPlayer((next.seat + 1) % 4);
  await act("play_card", next, { cardId: attack.id, targetId: nextTarget.id });
  await act("decline_response", nextTarget);
  assert.equal(roomRow().phase, "play-struck", "the next player's ordinary Attack was used");
  assert.equal(roomRow().pending, null, "the second Attack has settled");
  const remaining = JSON.parse(protectedRows(game.roomId).find(player => player.id === next.id).hand);
  assert.ok(remaining.length <= next.hp, "the next player has no excess after real plays");
  const noDiscard = roomRow(), beforeNoDiscard = protectedCounters(game.roomId).split(":").map(Number);
  await act("end_turn", next);
  await waitFor(() => {
    const room = roomRow(), [, , reserved, sealed, acked] = protectedCounters(game.roomId).split(":").map(Number);
    return room.epoch === noDiscard.epoch + 1 && reserved === sealed && sealed === acked;
  }, "the no-discard turn handoff is acknowledged");
  const nextTurn = roomRow();
  assert.equal(nextTurn.seat, (next.seat + 1) % 4);
  assert.equal(nextTurn.epoch, noDiscard.epoch + 1);
  assert.ok(["draw", "response"].includes(nextTurn.phase), "the next living turn starts without discard");
  const noDiscardFinal = protectedCounters(game.roomId).split(":").map(Number);
  assert.deepEqual(noDiscardFinal.map((value, index) => value - beforeNoDiscard[index]), [2, 2, 2, 2, 2],
    "turn end and turn start each commit and acknowledge once");
  assert.equal(JSON.stringify(allCards()) === JSON.stringify(originalCards), true, "all physical cards remain conserved");
});

registerProtectedRuntimeTest("FND-PORT-03F2C protected Oath recovers actual recipients and resumes Prudence", { timeout: 120_000 }, async () => {
  const hands = { 0: ["Attack", "Attack", "Oath", "Dodge"], 1: ["Dodge", "Dodge", "Dodge", "Dodge"],
    2: ["Dodge", "Dodge", "Dodge", "Dodge"], 3: ["Dodge", "Dodge", "Dodge", "Dodge"] };
  const heroes = { 0: "zhang-fei", 1: "lady-gan", 2: "zhao-yun", 3: "guan-yu" };
  let game, rows;
  for (let attempt = 0; attempt < 24; attempt++) {
    game = await createProtectedPlayGame("Protected Oath", hands, heroes);
    rows = protectedRows(game.roomId);
    if (rows[0].role === "Lord") break;
  }
  assert.equal(rows[0].role, "Lord", "the source has the turn and both targets are in range");
  const source = rows[0], prudence = rows[1], other = rows[3];
  const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
  const hp = id => Number(query(`SELECT hp FROM players WHERE id=${quote(id)}`));
  const allCards = () => {
    const room = JSON.parse(query(`SELECT json_object('deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(game.roomId)}`));
    const players = JSON.parse(protectedPlayerState(game.roomId));
    return [...JSON.parse(room.deck), ...JSON.parse(room.discard), ...players.flatMap(p => [
      ...JSON.parse(p.hand ?? "[]"), ...JSON.parse(p.judgement ?? "[]"), ...Object.values(JSON.parse(p.equipment ?? "{}")).filter(Boolean),
    ])].map(card => card.id).sort();
  };
  const send = async (action, actor, values = {}) => {
    const token = game.tokensByPlayer.get(actor.id);
    const view = await state(game.code, token, false, actor.id);
    assert.equal(view.status, 200);
    return requestOnce(action, { code: game.code, token,
      ...(view.data.currentAction?.negationWindowId ? { windowId: view.data.currentAction.negationWindowId } : {}),
      ...values, context: { actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
        pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
  };
  const ok = (result, label) => assert.equal(result.status, 200, protectedDiagnostic(label, result));
  await enterProtectedPlayPhase(game, source.id);
  const attacks = hand(source.id).filter(card => card.kind === "Attack");
  const oath = hand(source.id).find(card => card.kind === "Oath");
  assert.equal(attacks.length >= 2 && Boolean(oath), true, "the actual source owns both Attacks and Oath");
  for (const [index, target] of [prudence, other].entries()) {
    ok(await send("play_card", source, { cardId: attacks[index].id, targetId: target.id }), "open real Attack");
    ok(await send("decline_response", target), "decline Dodge");
  }
  assert.equal(hp(prudence.id), prudence.hp - 1);
  assert.equal(hp(other.id), other.hp - 1);
  const physical = allCards(), before = protectedCounters(game.roomId).split(":").map(Number);
  assert.equal(new Set(physical).size, physical.length, "the starting physical zones are unique");
  ok(await send("play_card", source, { cardId: oath.id }), "open real Oath");
  const until = Date.now() + 20_000;
  let view;
  do {
    view = (await state(game.code, game.tokensByPlayer.get(prudence.id), false, prudence.id)).data;
    if (view.currentAction?.triggerEvent === "hp_recovered") break;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < until);
  assert.equal(view.currentAction?.triggerEvent, "hp_recovered", "the real Oath opens Prudence");
  assert.equal(hp(prudence.id), prudence.hp);
  assert.equal(hp(other.id), other.hp);
  const observer = (await state(game.code, game.tokensByPlayer.get(source.id), false, source.id)).data;
  assert.equal(observer.currentAction?.triggerOptions?.some(option => option.effectId === "lady_gan_prudence"), false);
  const roomLog = JSON.parse(query(`SELECT log_json FROM rooms WHERE id=${quote(game.roomId)}`));
  const facts = roomLog.filter(line => line.startsWith("@event:")).map(line => JSON.parse(line.slice(7)).publicFact)
    .filter(fact => fact?.outcomeLabel === "Oath recovery settled");
  assert.equal(facts.length, 1, "one public committed Oath outcome");
  assert.deepEqual(facts[0].committedOutcome.changes.map(change => [change.playerId, change.amount]).sort(),
    [[prudence.id, 1], [other.id, 1]].sort());
  const choiceBefore = protectedCounters(game.roomId).split(":").map(Number);
  const oldHand = hand(source.id), top = JSON.parse(query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`))[0];
  assert.ok(top);
  ok(await send("trigger", prudence, { providerId: "lady_gan_prudence", targetId: source.id }), "resolve real Prudence");
  const resumeUntil = Date.now() + 15_000;
  let done, after;
  do {
    done = query(`SELECT phase='play' AND pending_json IS NULL AND turn_seat=${source.seat} FROM rooms WHERE id=${quote(game.roomId)}`) === "1";
    after = protectedCounters(game.roomId).split(":").map(Number);
    if (done && after.every((n, i) => n >= choiceBefore[i] + 2)) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < resumeUntil);
  assert.equal(done, true, "Oath resumes the original Play without a client nudge");
  assert.deepEqual(after.map((n, i) => n - choiceBefore[i]), [2, 2, 2, 2, 2], "Prudence and recovery continuation are acknowledged");
  assert.equal(after.every((n, i) => n >= before[i] + 5), true, "the root and window settlement were acknowledged");
  assert.equal(hp(prudence.id), prudence.hp, "no second HP recovery");
  assert.equal(hp(other.id), other.hp, "no second HP recovery for the other recipient");
  assert.equal(hand(source.id).length, oldHand.length + 1);
  assert.equal(hand(source.id).filter(card => card.id === top.id).length, 1, "Prudence draws the actual top card");
  assert.equal(protectedCardCount(game.roomId, oath.id, "discard"), 1);
  assert.deepEqual(allCards(), physical, "the physical deck, hands and discard conserve every card");
  const replay = await send("trigger", prudence, { providerId: "lady_gan_prudence", targetId: source.id });
  assert.equal([400, 409].includes(replay.status), true);
  assert.equal(protectedCounters(game.roomId), after.join(":"));
});

registerProtectedRuntimeTest("FND-PORT-03F2C protected Prudence resolves real Peach recovery and resumes Play", { timeout: 120_000 }, async () => {
  for (const choice of ["apply", "decline"]) {
    const hands = Object.fromEntries([0, 1, 2, 3].map(seat => [seat, ["Attack", "Attack", "Attack", "Peach"]]));
    const heroes = { 0: "zhang-fei", 1: "lady-gan", 2: "guan-yu", 3: "zhao-yun" };
    let game, rows;
    for (let attempt = 0; attempt < 24; attempt++) {
      game = await createProtectedPlayGame("Protected Prudence " + choice, hands, heroes);
      rows = protectedRows(game.roomId);
      if (rows[0].role === "Lord") break;
    }
    assert.equal(rows[0].role, "Lord", "a legal fixture places the Lord next to Lady Gan");
    const source = rows[0], target = rows[1];
    assert.equal(target.hp, 3);
    const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const send = async (action, actor, values = {}) => {
      const token = game.tokensByPlayer.get(actor.id);
      const view = await state(game.code, token, false, actor.id);
      assert.equal(view.status, 200);
      return requestOnce(action, { code: game.code, token,
        ...(view.data.currentAction?.sharedWindow?.windowId ? { windowId: view.data.currentAction.sharedWindow.windowId } : {}),
        ...values, context: { actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
          pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    };
    const ok = (result, label) => assert.equal(result.status, 200, protectedDiagnostic(label, result));
    await enterProtectedPlayPhase(game, source.id);
    const attacks = hand(source.id).filter(card => card.kind === "Attack");
    assert.ok(attacks.length >= 3);
    for (const attack of attacks.slice(0, 3)) {
      ok(await send("play_card", source, { cardId: attack.id, targetId: target.id }), "open real Attack");
      ok(await send("decline_response", target), "decline Dodge");
    }
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(game.roomId)}`));
    assert.equal(pending?.continuation?.mode, "DYING_PEACH");
    const peach = hand(target.id).find(card => card.kind === "Peach");
    assert.ok(peach);
    for (const id of pending.priorityPlayerIds) {
      const responder = rows.find(row => row.id === id);
      assert.ok(responder);
      ok(await send(id === target.id ? "give_peach" : "skip_rescue", responder,
        id === target.id ? { providerId: "card", cardId: peach.id } : {}), "submit real Peach or pass");
    }
    const until = Date.now() + 15_000;
    let view;
    do {
      view = (await state(game.code, game.tokensByPlayer.get(target.id), false, target.id)).data;
      if (view.currentAction?.triggerEvent === "hp_recovered") break;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    if (view.currentAction?.triggerEvent !== "hp_recovered") {
      const state = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json) FROM rooms WHERE id=${quote(game.roomId)}`));
      let pending; try { pending = JSON.parse(state.pending ?? "null"); } catch { /* Unreadable diagnostic state remains unset. */ }
      const permits = JSON.parse(protectedPermitState(game.roomId)).map(({ operationKind, state }) => [operationKind, state]);
      assert.fail("real recovery did not open Prudence: " + JSON.stringify({
        phase: state.phase, kind: pending?.kind, stage: pending?.stage, event: pending?.event,
        counters: protectedCounters(game.roomId), permits,
      }));
    }
    assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`)), 1);
    const observer = (await state(game.code, game.tokensByPlayer.get(source.id), false, source.id)).data;
    assert.equal(observer.currentAction?.triggerOptions?.some(option => option.effectId === "lady_gan_prudence"), false);
    const before = protectedCounters(game.roomId).split(":").map(Number);
    const oldHand = hand(source.id);
    const top = JSON.parse(query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`))[0];
    ok(await send(choice === "apply" ? "trigger" : "decline_trigger", target,
      choice === "apply" ? { providerId: "lady_gan_prudence", targetId: source.id } : {}), "resolve real Prudence");
    const resumeUntil = Date.now() + 15_000;
    let done = false, after;
    do {
      done = query(`SELECT phase='play' AND pending_json IS NULL AND turn_seat=${source.seat}
        FROM rooms WHERE id=${quote(game.roomId)}`) === "1";
      after = protectedCounters(game.roomId).split(":").map(Number);
      if (done && after.every((n, i) => n >= before[i] + 3)) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < resumeUntil);
    let resumeDiagnostic = "";
    if (!done || !after.every((n, i) => n - before[i] === 3)) {
      const room = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json) FROM rooms WHERE id=${quote(game.roomId)}`));
      let pending; try { pending = JSON.parse(room.pending ?? "null"); } catch { /* Unreadable diagnostic state remains unset. */ }
      const permit = JSON.parse(protectedPermitState(game.roomId)).at(-1);
      const fixed = (value, allowed) => value == null ? null : allowed.includes(value) ? value : "other";
      resumeDiagnostic = ": " + JSON.stringify({
        phase: fixed(room.phase, ["play", "play-struck", "resolving", "response", "dying", "draw", "finished"]),
        kind: fixed(pending?.kind, ["canonical_paid_checkpoint", "trigger", "response", "dying", "shared_response_window"]),
        stage: fixed(pending?.stage, ["recovery", "dying_resume", "phase_resume"]),
        counters: after,
        permit: permit ? [fixed(permit.operationKind, ["f1.w06.recovery", "f1.w12.continue", "f1.w06.paid_hand_loss_restore"]),
          fixed(permit.state, ["registered", "committed", "no_effect", "sealed_uncommitted"])] : null,
      });
    }
    assert.equal(done, true, "the original Play resumes without a client nudge" + resumeDiagnostic);
    assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`)), 1, "HP is not recovered twice");
    assert.equal(hand(source.id).length, oldHand.length + (choice === "apply" ? 1 : 0));
    if (choice === "apply") assert.equal(hand(source.id).filter(card => card.id === top.id).length, 1);
    assert.equal(JSON.parse(query(`SELECT discard_json FROM rooms WHERE id=${quote(game.roomId)}`)).filter(card => card.id === peach.id).length, 1);
    assert.equal(after.length === 5 && after.every((n, i) => n - before[i] === 3), true, "choice, recovery and dying resume are each acknowledged" + resumeDiagnostic);
    const replay = await send(choice === "apply" ? "trigger" : "decline_trigger", target,
      choice === "apply" ? { providerId: "lady_gan_prudence", targetId: source.id } : {});
    assert.equal([400, 409].includes(replay.status), true);
    assert.equal(protectedCounters(game.roomId), after.join(":"));
  }
});

registerProtectedRuntimeTest("FND-PORT-03F2B PROTECTED: Fanjian and Divine Wisdom preserve real cards and resume", { timeout: 120_000 }, async () => {
  const hand = (id) => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
  const send = async (game, action, actor, values = {}) => {
    const token = game.tokensByPlayer.get(actor.id);
    const view = await state(game.code, token, false, actor.id);
    assert.equal(view.status, 200, "the controlled actor has a lawful view");
    return requestOnce(action, { code: game.code, token, ...values, context: {
      actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
      pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId,
    } });
  };
  const ok = (response, label) => assert.equal(response.status, 200, protectedDiagnostic(label, response));
  const hands = Object.fromEntries([0, 1, 2, 3].map(seat => [seat, ["Attack", "Attack", "Dodge", "Peach"]]));
  const waitAck = async (game, before, expected, label) => {
    let after = [];
    const until = Date.now() + 15_000;
    do {
      after = protectedCounters(game.roomId).split(":").map(Number);
      if (after.length === 5 && after.every((n, i) => n - before[i] === expected)) return after;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(label + " did not acknowledge all revisions: " + JSON.stringify({ before, expected, after }));
  };
  for (const match of [true, false]) {
    const game = await createProtectedPlayGame("Protected Fanjian " + (match ? "match" : "mismatch"), hands,
      actor => actor.role === "Lord" ? "zhou-yu" : ["guan-yu", "zhao-yun", "zhang-fei", "ma-chao"][actor.seat]);
    const rows = protectedRows(game.roomId);
    const source = rows.find(row => row.role === "Lord");
    const target = rows.find(row => row.seat === (source.seat + 1) % 4);
    const draw = await send(game, "draw", source);
    ok(draw, "open Zhou Yu's Draw");
    if (draw.data.room?.currentAction?.triggerEvent === "draw_phase") {
      ok(await send(game, "decline_trigger", source), "decline Yingzi");
    }
    const before = protectedCounters(game.roomId).split(":").map(Number);
    const sourceBefore = hand(source.id), targetBefore = hand(target.id);
    assert.ok(sourceBefore.length > 0, "Fanjian has a real source card");
    const selected = sourceBefore[0];
    const guess = match ? selected.suit : ["♥", "♦", "♣", "♠"].find(suit => suit !== selected.suit);
    ok(await send(game, "trigger", source, { providerId: "zhou_yu_fanjian", targetId: target.id }), "open Fanjian");
    ok(await send(game, "trigger", target, { providerId: "zhou_yu_fanjian_choice", choice: guess, cardKeys: ["hand:0"] }), "resolve Fanjian");
    const after = await waitAck(game, before, 2, "Fanjian");
    assert.equal(hand(source.id).some(card => card.id === selected.id), false, "the source loses the selected physical card");
    assert.equal(hand(target.id).filter(card => card.id === selected.id).length, 1, "the target receives the same card once");
    assert.equal(hand(target.id).length, targetBefore.length + 1);
    const hp = Number(query(`SELECT hp FROM players WHERE id=${quote(target.id)}`));
    assert.equal(hp, target.hp - (match ? 0 : 1), "only a mismatched suit applies damage");
    const observer = rows.find(row => row.id !== source.id && row.id !== target.id);
    const observerView = await state(game.code, game.tokensByPlayer.get(observer.id), false, observer.id);
    assert.equal(observerView.data.timeline.some(event => event.privateHandTransfer?.cardId === selected.id), false,
      "the private arrival receipt is not exposed to an observer");
    const replay = await send(game, "trigger", target, { providerId: "zhou_yu_fanjian_choice", choice: guess, cardKeys: ["hand:0"] });
    assert.equal([400, 409].includes(replay.status), true, "the settled choice cannot replay");
    assert.equal(protectedCounters(game.roomId), after.join(":"));
  }

  let lordSeat = -1;
  const game = await createProtectedPlayGame("Protected Divine Wisdom", hands, actor => {
    if (actor.role === "Lord") { lordSeat = actor.seat; return "guan-yu"; }
    if (actor.seat === (lordSeat + 1) % 4) return "lady-gan";
    return ["zhao-yun", "zhang-fei", "ma-chao", "huang-gai"][actor.seat];
  });
  const rows = protectedRows(game.roomId);
  const source = rows.find(row => row.role === "Lord");
  const lady = rows.find(row => row.seat === (source.seat + 1) % 4);
  ok(await send(game, "draw", source), "enter the Lord's Play");
  const attack = hand(source.id).find(card => card.kind === "Attack");
  assert.ok(attack);
  ok(await send(game, "play_card", source, { cardId: attack.id, targetId: lady.id }), "open the real Attack");
  ok(await send(game, "decline_response", lady), "take the real damage");
  ok(await send(game, "end_turn", source), "start Lady Gan's turn");
  const paidHand = hand(lady.id);
  const beforeHp = Number(query(`SELECT hp FROM players WHERE id=${quote(lady.id)}`));
  assert.equal(paidHand.length > beforeHp, true, "the whole hand exceeds the actual HP");
  const before = protectedCounters(game.roomId).split(":").map(Number);
  ok(await send(game, "trigger", lady, { providerId: "lady_gan_divine_wisdom" }), "pay Divine Wisdom");
  let view;
  const until = Date.now() + 15_000;
  do {
    view = (await state(game.code, game.tokensByPlayer.get(lady.id), false, lady.id)).data;
    if (view.currentAction?.triggerEvent === "hp_recovered") break;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < until);
  assert.equal(view.currentAction?.triggerEvent, "hp_recovered", "the real recovery offers Prudence");
  assert.equal(hand(lady.id).length, 0, "Divine Wisdom pays the entire original hand");
  assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(lady.id)}`)), beforeHp + 1);
  const discarded = JSON.parse(query(`SELECT discard_json FROM rooms WHERE id=${quote(game.roomId)}`));
  assert.equal(paidHand.every(card => discarded.filter(item => item.id === card.id).length === 1), true);
  const sourceHand = hand(source.id);
  ok(await send(game, "trigger", lady, { providerId: "lady_gan_prudence", targetId: source.id }), "resolve Prudence");
  let phase;
  const resumeUntil = Date.now() + 15_000;
  do {
    phase = query(`SELECT phase FROM rooms WHERE id=${quote(game.roomId)}`);
    if (phase === "draw") break;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < resumeUntil);
  assert.equal(phase, "draw", "the original turn resumes after Prudence");
  // Divine payment, opening Prudence, resolving Prudence, and resuming turn_start each commit once.
  await waitAck(game, before, 4, "Divine Wisdom and recovery");
  assert.equal(hand(source.id).length, sourceHand.length + (sourceHand.length ? 1 : 2));
  ok(await send(game, "draw", lady), "resume the actual Draw Phase");
  assert.equal(query(`SELECT phase FROM rooms WHERE id=${quote(game.roomId)}`), "play");
});

registerProtectedRuntimeTest("FND-PORT-03F2C protected Oath and Negation suspend for actual Second Wind", {
  timeout: 120_000,
  skip: process.env.GAME_TEST_BOT_DECK_SEED !== "aip-d76-c07-v1" && "requires the isolated lawful deck fixture",
}, async () => {
  const heroes = { 0: "lu-xun", 1: "zhang-fei", 2: "guan-yu", 3: "zhao-yun" };
  const weapons = ["ZhugeCrossbow", "BlueSteelSword", "FrostSword"];
  const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
  const room = (id, column) => {
    const value = query(`SELECT COALESCE(${column},'null') FROM rooms WHERE id=${quote(id)}`);
    return column === "phase" ? value : JSON.parse(value);
  };
  const settled = async game => {
    const until = Date.now() + 15_000;
    let counters;
    do {
      counters = protectedCounters(game.roomId).split(":").map(Number);
      if (counters[2] === counters[3] && counters[3] === counters[4]) return counters;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail("the protected receipt was not acknowledged");
  };
  const send = (game, actor, action, values = {}) => requestForViewer(action,
    { code: game.code, token: game.tokensByPlayer.get(actor.id), ...values }, actor.id);
  const ok = (result, label) => assert.equal(result.status, 200, protectedDiagnostic(label, result));
  const waitPending = async (game, predicate, label) => {
    const until = Date.now() + 15_000;
    let pending;
    do {
      pending = room(game.roomId, "pending_json");
      if (predicate(pending)) return pending;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    const raw = JSON.parse(query(`SELECT json_object('phase',phase,'kind',json_extract(pending_json,'$.kind'),
      'event',json_extract(pending_json,'$.event'),'stage',json_extract(pending_json,'$.stage'),
      'seat',turn_seat) FROM rooms WHERE id=${quote(game.roomId)}`));
    const allowed = (value, choices) => choices.includes(value) ? value : value == null ? null : "other";
    const detail = {
      phase: allowed(raw.phase, ["play", "play-struck", "response", "resolving", "draw", "dying", "finished"]),
      kind: allowed(raw.kind, ["response", "trigger", "negation_window", "shared_response_window", "canonical_paid_checkpoint"]),
      event: allowed(raw.event, ["damage_suffered", "hand_lost", "equipment_lost"]),
      stage: allowed(raw.stage, ["phase_resume", "damage_about_to_apply", "dying_resume", "recovery"]),
      seat: Number.isSafeInteger(raw.seat) ? raw.seat : null,
      counters: protectedCounters(game.roomId).split(":").map(Number),
    };
    assert.fail(`${label} did not reach its protected checkpoint: ${JSON.stringify(detail)}`);
  };
  const passWindow = async (game, pending, rows, except = null) => {
    for (const id of pending.seatOrderPlayerIds) {
      if (id === except) continue;
      const actor = rows.find(row => row.id === id);
      assert.ok(actor);
      ok(await send(game, actor, "decline_response", { windowId: pending.windowId }), "pass the actual Negation window");
    }
  };
  for (const mode of ["Oath", "Negation"]) {
    // The fixed runtime deck seed deals two real Attacks after these legal
    // opening allocations. No game rows or physical cards are synthesized.
    const hands = mode === "Oath" ? { 0: [mode, ...weapons] }
      : { 0: [mode, ...weapons], 1: ["Oath", "RainingArrows", "Steal", "Lightning"],
        2: ["Dodge", "Overindulgence", "YellowHoofedFlyingLightning", "Duel"],
        3: ["Dodge", "Dodge", "EightTrigrams", "Peach"] };
    let game, rows;
    for (let attempt = 0; attempt < 24; attempt++) {
      game = await createProtectedPlayGame("Oath Second Wind", hands, heroes);
      rows = protectedRows(game.roomId);
      if (rows[0].role === "Lord") break;
    }
    assert.equal(rows[0].role, "Lord", "the lawful source begins the turn");
    const [lu, next, , other] = rows;
    assert.equal(query(`SELECT hero FROM players WHERE id=${quote(lu.id)}`), "lu-xun");
    const inventory = JSON.parse(query(`SELECT json_group_array(card_id) FROM (
      SELECT json_extract(c.value,'$.id') AS card_id FROM rooms r, json_each(r.deck_json) c WHERE r.id=${quote(game.roomId)}
      UNION ALL SELECT json_extract(c.value,'$.id') FROM rooms r, json_each(r.discard_json) c WHERE r.id=${quote(game.roomId)}
      UNION ALL SELECT json_extract(c.value,'$.id') FROM players p, json_each(p.hand_json) c WHERE p.room_id=${quote(game.roomId)}
      UNION ALL SELECT json_extract(c.value,'$.id') FROM players p, json_each(p.equipment_json) c WHERE p.room_id=${quote(game.roomId)}
      UNION ALL SELECT json_extract(c.value,'$.id') FROM players p, json_each(p.judgement_json) c WHERE p.room_id=${quote(game.roomId)}
    )`)).sort();
    assert.equal(new Set(inventory).size, inventory.length, "physical cards begin in unique zones");
    await enterProtectedPlayPhase(game, lu.id);
    const attacks = hand(lu.id).filter(card => card.kind === "Attack");
    assert.equal(attacks.length, 2, "the lawful seeded Draw supplies two Attacks");
    for (const kind of ["BlueSteelSword", "FrostSword", "ZhugeCrossbow"]) {
      const card = hand(lu.id).find(item => item.kind === kind);
      assert.ok(card);
      ok(await send(game, lu, "play_card", { cardId: card.id }), "equip the actual weapon");
    }
    for (const [index, target] of [next, other].entries()) {
      ok(await send(game, lu, "play_card", { cardId: attacks[index].id, targetId: target.id }), "play a real Attack");
      ok(await send(game, target, "decline_response"), "decline the actual Dodge");
      await waitPending(game, () => query(`SELECT phase IN ('play','play-struck') AND pending_json IS NULL
        AND turn_seat=${lu.seat} FROM rooms WHERE id=${quote(game.roomId)}`) === "1", "the paid Attack");
      await settled(game);
    }
    const last = hand(lu.id);
    assert.equal(last.length, 1);
    assert.equal(last[0].kind, mode);
    let original;
    if (mode === "Oath") {
      ok(await send(game, lu, "play_card", { cardId: last[0].id }), "pay the last Oath");
    } else {
      ok(await send(game, lu, "end_turn"), "end the real turn with Negation retained");
      await waitPending(game, () => query(`SELECT phase='draw' AND pending_json IS NULL AND turn_seat=${next.seat}
        FROM rooms WHERE id=${quote(game.roomId)}`) === "1", "next turn");
      await enterProtectedPlayPhase(game, next.id);
      const oath = hand(next.id).find(card => card.kind === "Oath");
      assert.ok(oath);
      ok(await send(game, next, "play_card", { cardId: oath.id }), "open the next actor's real Oath");
      original = room(game.roomId, "pending_json");
      assert.equal(original.kind, "negation_window");
      ok(await send(game, lu, "respond", { windowId: original.windowId, providerId: "negation_card", cardId: last[0].id }),
        "submit the last physical Negation");
      await passWindow(game, original, rows, lu.id);
    }
    const trigger = await waitPending(game, pending => pending?.kind === "trigger" && pending.event === "hand_lost", "Second Wind");
    assert.equal(trigger.actorId, lu.id);
    assert.equal(trigger.continuation.lostCards[0].id, last[0].id);
    assert.equal(hand(lu.id).length, 0);
    const window = trigger.continuation.resumePending;
    assert.equal(window.kind, "negation_window");
    if (original) {
      assert.notEqual(window.windowId, original.windowId, "the winning Negation opens a new window");
      assert.equal(window.continuation.latestNegationCardId, last[0].id);
    } else assert.equal(window.continuation.rootCardId, last[0].id);
    // The committed loss is projected only after its permit is fully acknowledged.
    const before = await settled(game);
    const owner = await state(game.code, game.tokensByPlayer.get(lu.id), false, lu.id);
    const observer = await state(game.code, game.tokensByPlayer.get(next.id), false, next.id);
    const paidEvents = room(game.roomId, "log_json").flatMap(line => {
      const prefix = ["@card:", "@event:"].find(p => line.startsWith(p));
      if (!prefix) return [];
      const event = JSON.parse(line.slice(prefix.length));
      return event.action === "play" && event.card?.id === last[0].id ? [event] : [];
    });
    assert.equal(paidEvents.length, 1, "one actual public payment");
    assert.deepEqual(owner.data.currentAction?.triggerOrigin, {
      semantics: "PROVEN", originKind: "oath_payment", originEventId: paidEvents[0].id,
      triggerNoticeEventId: trigger.readyAfterEventId, event: "hand_lost", affectedPlayerId: lu.id,
      lossZone: "hand", count: 1,
    }, "only the owner receives the acknowledged payment origin");
    assert.equal(observer.data.currentAction?.triggerOrigin, undefined, "other viewers cannot read the trigger origin");
    assert.equal(owner.data.currentAction?.triggerEvent, "hand_lost");
    assert.ok(owner.data.currentAction?.triggerOptions?.some(option => option.effectId === "lu_xun_second_wind"));
    assert.ok(!observer.data.currentAction?.triggerOptions?.some(option => option.effectId === "lu_xun_second_wind"));
    const top = room(game.roomId, "deck_json")[0];
    assert.ok(top, "the real deck contains the next card");
    if (mode === "Oath") ok(await send(game, lu, "trigger", { providerId: "lu_xun_second_wind" }), "apply Second Wind");
    else ok(await send(game, lu, "decline_trigger"), "decline Second Wind");
    const after = await settled(game);
    assert.deepEqual(after.map((n, i) => n - before[i]), [1, 1, 1, 1, 1], "the choice commits and acknowledges once");
    const restored = room(game.roomId, "pending_json");
    assert.equal(restored.kind, "negation_window");
    assert.equal(restored.windowId, window.windowId, "the exact suspended window resumes");
    assert.equal(restored.continuation.rootEventId, window.continuation.rootEventId);
    assert.equal(restored.continuation.negated, window.continuation.negated);
    const ownerAfter = await state(game.code, game.tokensByPlayer.get(lu.id), false, lu.id);
    const observerAfter = await state(game.code, game.tokensByPlayer.get(next.id), false, next.id);
    const result = ownerAfter.data.privateOathSecondWindResult;
    assert.ok(result, "the acknowledged Second Wind choice exposes its private causal link to its owner");
    assert.deepEqual({
      semantics: result.semantics, viewerId: result.viewerId, paymentEventId: result.paymentEventId,
      rootEventId: result.rootEventId, rootResolutionId: result.rootResolutionId,
      interactionId: result.interactionId, frameId: result.frameId,
      triggerNoticeEventId: result.triggerNoticeEventId, windowId: result.windowId,
      openedAt: result.openedAt, deadline: result.deadline, turnSeat: result.turnSeat,
      turnEpoch: result.turnEpoch, outcome: result.outcome,
    }, {
      semantics: "PROVEN", viewerId: lu.id, paymentEventId: paidEvents[0].id,
      rootEventId: restored.continuation.rootEventId, rootResolutionId: restored.continuation.rootResolutionId,
      interactionId: restored.continuation.causal.interactionId, frameId: restored.continuation.causal.frameId,
      triggerNoticeEventId: trigger.readyAfterEventId, windowId: restored.windowId,
      openedAt: restored.openedAt, deadline: restored.deadline,
      turnSeat: Number(query(`SELECT turn_seat FROM rooms WHERE id=${quote(game.roomId)}`)),
      turnEpoch: Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(game.roomId)}`)),
      outcome: mode === "Oath" ? "draw" : "decline",
    }, "the private result binds the actual payment, notice and restored window");
    assert.equal(result.deadline - result.openedAt, 8000);
    const records = room(game.roomId, "log_json").flatMap(line => {
      const prefix = ["@card:", "@event:"].find(p => line.startsWith(p));
      return prefix ? [JSON.parse(line.slice(prefix.length))] : [];
    });
    assert.equal(records.filter(event => event.id === result.resultEventId).length, 1, "one actual choice notice");
    if (mode === "Oath") {
      const transfer = records.find(event => event.id === result.transferEventId);
      assert.equal(transfer?.privateToPlayerId, lu.id);
      assert.equal(transfer?.card?.id, top.id);
      assert.deepEqual([transfer?.privateHandTransfer?.rootEventId, transfer?.privateHandTransfer?.rootResolutionId,
        transfer?.privateHandTransfer?.interactionId, transfer?.privateHandTransfer?.frameId],
      [result.rootEventId, result.rootResolutionId, result.interactionId, result.frameId], "the private arrival binds the same root");
    } else assert.equal(result.transferEventId, undefined, "decline does not claim a private arrival");
    assert.equal(observerAfter.data.privateOathSecondWindResult, undefined, "the result is private to the owner");
    for (const view of [ownerAfter, observerAfter]) {
      assert.ok(!JSON.stringify(view.data.timeline).includes("canonicalOathSecondWindResult"),
        "the server-only receipt is never projected in the timeline");
    }
    assert.equal(hand(lu.id).length, mode === "Oath" ? 1 : 0);
    if (mode === "Oath") assert.equal(hand(lu.id)[0].id, top.id, "Second Wind draws the real top card");
    assert.equal(protectedCardCount(game.roomId, last[0].id, "discard"), 1);
    const stale = await send(game, lu, mode === "Oath" ? "trigger" : "decline_trigger",
      mode === "Oath" ? { providerId: "lu_xun_second_wind" } : {});
    assert.ok([400, 409].includes(stale.status), "the old trigger cannot replay");
    assert.deepEqual(await settled(game), after);
    await passWindow(game, restored, rows);
    await waitPending(game, pending => pending === null, "the restored Oath window");
    const final = await settled(game);
    const ownerFinal = await state(game.code, game.tokensByPlayer.get(lu.id), false, lu.id);
    assert.equal(ownerFinal.data.privateOathSecondWindResult, undefined, "a finished window no longer exposes the result");
    assert.ok(final.every((n, i) => n >= after[i]), "the original window settles through acknowledged writes");
    const finalInventory = JSON.parse(query(`SELECT json_group_array(card_id) FROM (
      SELECT json_extract(c.value,'$.id') AS card_id FROM rooms r, json_each(r.deck_json) c WHERE r.id=${quote(game.roomId)}
      UNION ALL SELECT json_extract(c.value,'$.id') FROM rooms r, json_each(r.discard_json) c WHERE r.id=${quote(game.roomId)}
      UNION ALL SELECT json_extract(c.value,'$.id') FROM players p, json_each(p.hand_json) c WHERE p.room_id=${quote(game.roomId)}
      UNION ALL SELECT json_extract(c.value,'$.id') FROM players p, json_each(p.equipment_json) c WHERE p.room_id=${quote(game.roomId)}
      UNION ALL SELECT json_extract(c.value,'$.id') FROM players p, json_each(p.judgement_json) c WHERE p.room_id=${quote(game.roomId)}
    )`)).sort();
    assert.deepEqual(finalInventory, inventory, "every physical card is conserved");
    assert.equal(room(game.roomId, "phase") === "play" || room(game.roomId, "phase") === "play-struck", true,
      "the original turn resumes");
  }
});

registerProtectedRuntimeTest("FND-PORT-02D2B PROTECTED: Self Sacrifice pays HP once before its physical draw", { timeout: 120_000 }, async () => {
  let lordSeat = -1;
  const hands = Object.fromEntries([0, 1, 2, 3].map(seat => [seat, ["Attack", "Dodge", "Peach", "Steal"]]));
  const game = await createProtectedPlayGame("Protected Self Sacrifice", hands, (actor, selected) => {
    if (actor.role === "Lord") { lordSeat = actor.seat; return "zhang-fei"; }
    if (actor.seat === (lordSeat + 1) % 4) return "huang-gai";
    return ["guan-yu", "zhao-yun", "ma-chao"].find(hero => !selected.has(hero));
  });
  const rows = protectedRows(game.roomId);
  const lord = rows.find(row => row.role === "Lord");
  const source = rows.find(row => row.seat === (lord.seat + 1) % 4);
  const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
  const room = () => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'deck',deck_json,'discard',discard_json,'seat',turn_seat)
    FROM rooms WHERE id=${quote(game.roomId)}`));
  const send = async (action, actor, values = {}) => {
    const token = game.tokensByPlayer.get(actor.id);
    const view = await state(game.code, token, false, actor.id);
    assert.equal(view.status, 200);
    return requestOnce(action, { code: game.code, token, ...values, context: {
      actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
      pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
  };
  const ok = (result, label) => assert.equal(result.status, 200, protectedDiagnostic(label, result));
  await enterProtectedPlayPhase(game, lord.id);
  ok(await send("end_turn", lord), "advance to Huang Gai");
  const turnUntil = Date.now() + 15_000;
  do {
    const current = room();
    if (current.seat === source.seat && current.phase === "draw") break;
    if (current.seat === lord.seat && current.phase === "discard") {
      const excess = hand(lord.id).length - lord.hp;
      assert.equal(excess > 0, true, "the Lord has a real excess to discard");
      ok(await send("discard_cards", lord, { cardIds: hand(lord.id).slice(0, excess).map(card => card.id) }), "discard the Lord's excess");
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < turnUntil);
  assert.equal(room().seat === source.seat && room().phase === "draw", true, "Huang Gai owns the next Draw");
  const draw = await send("draw", source);
  ok(draw, "draw for Huang Gai");
  const before = protectedCounters(game.roomId).split(":").map(Number);
  const oldHand = hand(source.id), oldRoom = room();
  const oldView = await state(game.code, game.tokensByPlayer.get(source.id), false, source.id);
  const payload = { code: game.code, token: game.tokensByPlayer.get(source.id), providerId: "huang_gai_kurou",
    context: { actionRevision: oldView.data.actionRevision, meId: source.id, phase: oldView.data.phase,
      pendingKind: oldView.data.pending?.kind ?? null, actorId: oldView.data.actionPlayerId } };
  ok(await requestOnce("trigger", payload), "pay Self Sacrifice");
  let settled = false, after = [];
  const until = Date.now() + 15_000;
  do {
    after = protectedCounters(game.roomId).split(":").map(Number);
    const current = room();
    settled = current.phase === "play" && current.pending === null && after.every((v, i) => v - before[i] === 2);
    if (!settled) await new Promise(resolve => setTimeout(resolve, 25));
  } while (!settled && Date.now() < until);
  assert.equal(settled, true, "the cost and physical draw both commit and ACK exactly once");
  const newHand = hand(source.id), newRoom = room();
  assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(source.id)}`)), source.hp - 1);
  assert.deepEqual(newHand, [...oldHand, ...JSON.parse(oldRoom.deck).slice(0, 2)], "the actual top two cards enter the hand");
  assert.deepEqual(JSON.parse(newRoom.deck), JSON.parse(oldRoom.deck).slice(2));
  assert.deepEqual(JSON.parse(newRoom.discard), JSON.parse(oldRoom.discard));
  const replay = await requestOnce("trigger", payload);
  assert.equal([400, 403, 409].includes(replay.status), true, "the old action cannot charge HP again");
  assert.equal(protectedCounters(game.roomId), after.join(":"), "the replay commits nothing");
});

registerProtectedRuntimeTest("FND-PORT-02D2B PROTECTED: lethal Self Sacrifice resolves real rescue or defeat without a second cost", { timeout: 120_000 }, async () => {
  for (const rescue of [true, false]) {
    let lordSeat = -1;
    const hands = Object.fromEntries([0, 1, 2, 3].map(seat => [seat, ["Attack", "Attack", "Attack", "Peach"]]));
    const game = await createProtectedPlayGame("Lethal Self Sacrifice", hands, (actor, selected) => {
      if (actor.role === "Lord") { lordSeat = actor.seat; return "zhang-fei"; }
      if (actor.seat === (lordSeat + 1) % 4) return "huang-gai";
      return ["guan-yu", "zhao-yun", "ma-chao"].find(hero => !selected.has(hero));
    });
    const rows = protectedRows(game.roomId);
    const lord = rows.find(row => row.role === "Lord");
    const source = rows.find(row => row.seat === (lord.seat + 1) % 4);
    const hand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const hp = id => Number(query(`SELECT hp FROM players WHERE id=${quote(id)}`));
    const room = () => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'seat',turn_seat,'deck',deck_json)
      FROM rooms WHERE id=${quote(game.roomId)}`));
    const inventoryIds = () => {
      const r = JSON.parse(query(`SELECT json_object('deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(game.roomId)}`));
      const players = JSON.parse(protectedPlayerState(game.roomId));
      return [...JSON.parse(r.deck), ...JSON.parse(r.discard), ...players.flatMap(p => [
        ...JSON.parse(p.hand ?? "[]"), ...JSON.parse(p.judgement ?? "[]"),
        ...Object.values(JSON.parse(p.equipment ?? "{}")).filter(Boolean),
      ])].map(card => card.id).sort();
    };
    const send = async (action, actor, values = {}) => {
      const token = game.tokensByPlayer.get(actor.id);
      const view = await state(game.code, token, false, actor.id);
      assert.equal(view.status, 200);
      return requestOnce(action, { code: game.code, token,
        ...(view.data.currentAction?.sharedWindow?.windowId ? { windowId: view.data.currentAction.sharedWindow.windowId } : {}),
        ...values, context: { actionRevision: view.data.actionRevision, meId: actor.id, phase: view.data.phase,
          pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId } });
    };
    const ok = (result, label) => assert.equal(result.status, 200, protectedDiagnostic(label, result));
    const wait = async predicate => {
      const until = Date.now() + 15_000;
      do { if (predicate()) return true; await new Promise(resolve => setTimeout(resolve, 25)); } while (Date.now() < until);
      return false;
    };
    await enterProtectedPlayPhase(game, lord.id);
    const attacks = hand(lord.id).filter(card => card.kind === "Attack");
    assert.ok(attacks.length >= 3);
    for (const attack of attacks.slice(0, 3)) {
      ok(await send("play_card", lord, { cardId: attack.id, targetId: source.id }), "open a real Attack");
      ok(await send("decline_response", source), "Huang Gai takes the hit");
    }
    assert.equal(hp(source.id), 1, "the real hits leave exactly one HP");
    ok(await send("end_turn", lord), "end the Lord's turn");
    assert.equal(await wait(() => room().phase === "draw" && room().seat === source.seat), true, "Huang Gai receives the turn");
    await enterProtectedPlayPhase(game, source.id);
    const before = protectedCounters(game.roomId).split(":").map(Number);
    const inventory = JSON.stringify(inventoryIds());
    const oldHand = hand(source.id), top = JSON.parse(room().deck).slice(0, 2);
    const peach = oldHand.find(card => card.kind === "Peach");
    assert.ok(peach);
    const beforeView = (await state(game.code, game.tokensByPlayer.get(source.id), false, source.id)).data;
    const original = { code: game.code, token: game.tokensByPlayer.get(source.id), providerId: "huang_gai_kurou",
      context: { actionRevision: beforeView.actionRevision, meId: source.id, phase: beforeView.phase,
        pendingKind: beforeView.pending?.kind ?? null, actorId: beforeView.actionPlayerId } };
    ok(await requestOnce("trigger", original), "pay the lethal HP cost");
    const window = JSON.parse(room().pending ?? "null");
    assert.equal(window?.kind === "shared_response_window" && window.continuation?.mode === "DYING_PEACH", true,
      "the actual cost opens a protected Peach window");
    assert.equal(hp(source.id), 0);
    assert.equal(JSON.stringify(hand(source.id)) === JSON.stringify(oldHand), true, "no draw precedes rescue");
    if (rescue && process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL) {
      const savedPending = room().pending, savedControl = protectedCounters(game.roomId);
      const response = await fetch(process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL, {
        method: "POST", headers: { authorization: `Bearer ${process.env.GAME_TEST_WORKER_RESTART_CONTROL_TOKEN}` },
      });
      const restarted = await response.json();
      assert.equal(response.status, 200, "the isolated Worker restarts with the same store");
      assert.equal(restarted.state === "restarted" && restarted.persistPathStable, true);
      assert.equal(room().pending === savedPending, true, "the real rescue window survives restart");
      assert.equal(protectedCounters(game.roomId), savedControl, "restart does not pay the cost again");
    }
    for (const id of window.priorityPlayerIds) {
      const responder = rows.find(row => row.id === id);
      assert.ok(responder);
      ok(await send(rescue && id === source.id ? "respond" : "skip_rescue", responder, { windowId: window.windowId,
        ...(rescue && id === source.id ? { providerId: "card", cardId: peach.id } : {}) }), "submit real Peach or pass");
    }
    const expectedDelta = window.priorityPlayerIds.length + (rescue ? 6 : 4);
    let after = [];
    const settled = await wait(() => {
      after = protectedCounters(game.roomId).split(":").map(Number);
      const current = room();
      const finished = rescue ? current.phase === "play" && current.pending === null && current.seat === source.seat
        : query(`SELECT alive=0 FROM players WHERE id=${quote(source.id)}`) === "1";
      return finished && after.every((value, i) => value - before[i] === expectedDelta);
    });
    assert.equal(settled, true, `the real rescue or defeat and its continuation are acknowledged: rescue=${rescue}, delta=${after.map((v, i) => v - before[i]).join(":")}, phase=${room().phase}`);
    assert.equal(hp(source.id), rescue ? 1 : 0, "the HP cost is never charged twice");
    if (rescue) {
      assert.deepEqual(hand(source.id), [...oldHand.filter(card => card.id !== peach.id), ...top], "only the Peach and actual draw change the hand");
    } else {
      assert.equal(hand(source.id).length, 0, "defeat moves the actual hand to Discard");
      assert.equal(room().seat === source.seat, false, "the defeated player does not resume the turn");
    }
    assert.equal(JSON.stringify(inventoryIds()) === inventory, true, "all physical cards are conserved");
    if (rescue) {
      const observer = (await state(game.code, game.tokensByPlayer.get(lord.id), false, lord.id)).data;
      assert.equal(top.some(card => JSON.stringify(observer).includes(card.id)), false, "the drawn cards remain private");
    }
    const replay = await requestOnce("trigger", original);
    assert.equal([400, 403, 409].includes(replay.status), true, "the original paid action cannot be replayed");
    assert.equal(protectedCounters(game.roomId), after.join(":"), "the replay does not change the control watermarks");
  }
});

/* eslint-disable @typescript-eslint/no-unused-vars */
import test from "node:test";
import { projectPresentationV2 } from "../../game/presentation-v2.ts";
import { composePresentationSnapshot } from "../../game/presentation-snapshot.ts";
import { buildPresentationClientView } from "../../game/presentation-client.ts";
import { normalizePublicDiscardSettlements, publicDiscardSettlementCopy } from "../../app/public-discard-settlement.ts";
import { baseUrl } from "./harness.mjs";
import { assertPublicOutcomeHasH4Owner } from "./public-outcome-h4-assertions.mjs";
import {
  advanceNegationWindow, assert, card, createHumanGame, createHumanSetupGame, createTestGame, createTestLobby, discardIds, distributeLegacy, drainEmptyPrivateDecisions, markReady, normalizeRoomData, openBorrowedSwordScenario, openFankuiAttack, openGanglieAttack, openGanglieGroup, openGuoDamage, openHujiaScenario, passNegationWindows, prepareGuoJudgement, query, quote, request, requestForViewer, requestAndSettle, roomCardCount, seedPlayingGame, setDeck, setEquipment, setHand, setJudgement, setTurn, sql, state, takeDamageIfPending, waitForState,
} from "./test-support.mjs";

test("shared Duel Negation windows choose by canonical seat order and reopen after the winner", { timeout: 60_000 }, async () => {
  const names = ["Seat One", "Seat Two", "Seat Three", "Seat Four", "Seat Five"];
  const roles = ["Lord", "Loyalist", "Rebel", "Rebel", "Renegade"];
  const duel = card("Duel", "shared-window-root");
  const seatTwoNegation = card("Negation", "shared-window-seat-two");
  const seatFourNegation = card("Negation", "shared-window-seat-four");
  const game = await seedPlayingGame({
    phase: "play",
    turnSeat: 0,
    players: names.map((name, index) => ({
      name,
      role: roles[index],
      hero: ["cao-cao", "xiahou-dun", "zhang-liao", "simayi", "guo-jia"][index],
      hp: 4,
      maxHp: 4,
      hand: index === 0 ? [duel] : index === 1 ? [seatTwoNegation] : index === 3 ? [seatFourNegation] : [],
    })),
  });
  const [seatOne, seatTwo, seatThree, seatFour, seatFive] = game.room.players;
  const [oneMember, twoMember, threeMember, fourMember, fiveMember] = game.members;
  const declared = await request("play_card", { code: game.code, token: oneMember.token, cardId: duel.id, targetId: seatThree.id });
  assert.equal(declared.status, 200, JSON.stringify(declared.data));
  const initialWindowId = declared.data.room.currentAction.negationWindowId;
  assert.ok(initialWindowId);
  const initialDeadline = declared.data.room.currentAction.deadline;
  assert.equal(initialDeadline - declared.data.room.responseCountdownVisibleAt, 8_000);

  const firstViews = await Promise.all(game.members.map((member) => state(game.code, member.token)));
  for (const [index, { data: view }] of firstViews.entries()) {
    assert.equal(view.currentAction.negationWindowId, initialWindowId);
    assert.equal(view.currentAction.actorId, game.room.players[index].id, "the private CurrentAction is projected for that viewer");
    assert.equal(view.actionPlayerId, null, "the public room does not identify one acting seat");
    assert.equal(view.pendingNegation.actorId, null);
    const frame = view.causalEnvelope.frames.find(({ frameId }) => frameId === view.causalEnvelope.activeFrameId);
    assert.equal(frame.current.resolvingPlayerId, null);
  }
  assert.deepEqual(firstViews[0].data.currentAction.options, []);
  assert.ok(firstViews[1].data.currentAction.options.some((option) => option.providerId === "negation_card"));
  assert.deepEqual(firstViews[2].data.currentAction.options, []);
  assert.ok(firstViews[3].data.currentAction.options.some((option) => option.providerId === "negation_card"));
  assert.deepEqual(firstViews[4].data.currentAction.options, []);

  // Seat four reaches the server first, but seat two has canonical priority.
  const seatFourIntent = await request("respond", { code: game.code, token: fourMember.token, providerId: "negation_card", cardId: seatFourNegation.id });
  const seatTwoIntent = await request("respond", { code: game.code, token: twoMember.token, providerId: "negation_card", cardId: seatTwoNegation.id });
  assert.equal(seatFourIntent.status, 200, JSON.stringify(seatFourIntent.data));
  assert.equal(seatTwoIntent.status, 200, JSON.stringify(seatTwoIntent.data));
  for (const member of [twoMember, fourMember]) {
    const ownView = await state(game.code, member.token);
    assert.equal(ownView.data.pendingNegation.submitted, true);
    assert.deepEqual(ownView.data.currentAction.options ?? [], []);
  }
  const publicBeforeClose = (await state(game.code, oneMember.token)).data;
  assert.equal(publicBeforeClose.timeline.some((event) => event.card?.id === seatTwoNegation.id || event.card?.id === seatFourNegation.id), false);
  assert.equal(discardIds(game.code).includes(seatTwoNegation.id), false);
  assert.equal(discardIds(game.code).includes(seatFourNegation.id), false);

  await advanceNegationWindow(game.code, oneMember.token, initialWindowId);
  const counterWindow = (await state(game.code, oneMember.token)).data;
  assert.notEqual(counterWindow.currentAction.negationWindowId, initialWindowId);
  assert.equal(counterWindow.pendingNegation.negated, true);
  assert.equal(counterWindow.pendingNegation.latestNegationPlayerId, seatTwo.id);
  assert.ok(counterWindow.timeline.some((event) => event.type === "card" && event.card?.id === seatTwoNegation.id && event.player === seatTwo.name));
  assert.equal(counterWindow.timeline.some((event) => event.card?.id === seatFourNegation.id), false);
  assert.ok((await state(game.code, fourMember.token)).data.myHand.some((held) => held.id === seatFourNegation.id));
  assert.equal(discardIds(game.code).filter((id) => id === seatTwoNegation.id).length, 1);
  const seatFourCounterView = (await state(game.code, fourMember.token)).data;
  assert.equal(seatFourCounterView.pendingNegation.submitted, false, "the prior losing intent is not carried into the new window");
  assert.ok(seatFourCounterView.currentAction.options.some((option) => option.providerId === "negation_card"));

  const counterId = counterWindow.currentAction.negationWindowId;
  const counterIntent = await request("respond", { code: game.code, token: fourMember.token, providerId: "negation_card", cardId: seatFourNegation.id });
  assert.equal(counterIntent.status, 200, JSON.stringify(counterIntent.data));
  await advanceNegationWindow(game.code, oneMember.token, counterId);
  const counterCounter = (await state(game.code, oneMember.token)).data;
  assert.notEqual(counterCounter.currentAction.negationWindowId, counterId);
  assert.equal(counterCounter.pendingNegation.latestNegationPlayerId, seatFour.id);
  assert.equal(counterCounter.pendingNegation.negated, false);
  assert.equal((await state(game.code, fourMember.token)).data.myHand.some((held) => held.id === seatFourNegation.id), false);
  assert.equal(discardIds(game.code).filter((id) => id === seatFourNegation.id).length, 1);

  await advanceNegationWindow(game.code, oneMember.token, counterCounter.currentAction.negationWindowId);
  const duelExchange = (await state(game.code, threeMember.token)).data;
  assert.equal(duelExchange.currentAction.requirement, "attack");
  assert.equal(duelExchange.currentAction.actorId, seatThree.id);
  assert.equal(duelExchange.pendingDuel.sourceId, seatOne.id);
  assert.equal(discardIds(game.code).filter((id) => id === seatTwoNegation.id || id === seatFourNegation.id).length, 2);
  assert.equal(seatFive.id, game.room.players[4].id);
});

test("shared Duel Negation priority is unchanged when the canonical winner submits first", { timeout: 30_000 }, async () => {
  const duel = card("Duel", "shared-window-order-root");
  const seatTwoNegation = card("Negation", "shared-window-order-seat-two");
  const seatFourNegation = card("Negation", "shared-window-order-seat-four");
  const game = await seedPlayingGame({
    phase: "play",
    turnSeat: 0,
    players: ["Seat One", "Seat Two", "Seat Three", "Seat Four", "Seat Five"].map((name, index) => ({
      name,
      role: ["Lord", "Loyalist", "Rebel", "Rebel", "Renegade"][index],
      hero: ["cao-cao", "xiahou-dun", "zhang-liao", "simayi", "guo-jia"][index],
      hp: 4,
      maxHp: 4,
      hand: index === 0 ? [duel] : index === 1 ? [seatTwoNegation] : index === 3 ? [seatFourNegation] : [],
    })),
  });
  const [seatOne, seatTwo, seatThree, , seatFive] = game.room.players;
  const [oneMember, twoMember, , fourMember] = game.members;
  const opened = await request("play_card", { code: game.code, token: oneMember.token, cardId: duel.id, targetId: seatThree.id });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const windowId = opened.data.room.currentAction.negationWindowId;
  const seatTwoIntent = await request("respond", { code: game.code, token: twoMember.token, providerId: "negation_card", cardId: seatTwoNegation.id });
  const seatFourIntent = await request("respond", { code: game.code, token: fourMember.token, providerId: "negation_card", cardId: seatFourNegation.id });
  assert.equal(seatTwoIntent.status, 200, JSON.stringify(seatTwoIntent.data));
  assert.equal(seatFourIntent.status, 200, JSON.stringify(seatFourIntent.data));

  await advanceNegationWindow(game.code, oneMember.token, windowId);
  const resolved = (await state(game.code, oneMember.token)).data;
  assert.equal(resolved.pendingNegation.latestNegationPlayerId, seatTwo.id);
  assert.ok(resolved.timeline.some((event) => event.card?.id === seatTwoNegation.id));
  assert.equal(resolved.timeline.some((event) => event.card?.id === seatFourNegation.id), false);
  assert.ok((await state(game.code, fourMember.token)).data.myHand.some((held) => held.id === seatFourNegation.id));
  assert.equal(seatFive.id, game.room.players[4].id);
});

test("a shared Negation window waits the full fixed interval when nobody submits", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [source, target] = game.room.players;
  const sourceMember = game.members[0];
  const drawTwo = card("DrawTwo", "shared-window-no-submission");
  setHand(source.id, [drawTwo], 4, 4);
  for (const player of game.room.players.slice(1)) setHand(player.id, [], 4, 4);
  setDeck(game.code, [card("Attack", "shared-window-draw-one"), card("Dodge", "shared-window-draw-two")]);
  setTurn(game.code, source.seat);
  const opened = await request("play_card", { code: game.code, token: sourceMember.token, cardId: drawTwo.id });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const windowId = opened.data.room.currentAction.negationWindowId;
  const openedAt = opened.data.room.responseCountdownVisibleAt;
  const deadline = opened.data.room.currentAction.deadline;
  assert.ok(windowId);
  assert.equal(deadline - openedAt, 8_000);
  const early = await request("advance_timers", { code: game.code, token: sourceMember.token });
  assert.equal(early.status, 200);
  assert.equal(early.data.room.currentAction.negationWindowId, windowId);
  assert.equal(early.data.room.phase, "response");

  await advanceNegationWindow(game.code, sourceMember.token, windowId);
  const resolved = (await state(game.code, sourceMember.token)).data;
  assert.equal(resolved.phase, "play");
  assert.equal(resolved.pendingNegation, null);
  assert.equal(resolved.myHand.length, 2);
  assert.equal(resolved.myHand.some((held) => held.id === drawTwo.id), false);
  assert.equal(target.alive, true);
  const duplicateExpiry = await request("advance_timers", { code: game.code, token: sourceMember.token });
  assert.equal(duplicateExpiry.status, 200);
  const afterDuplicateExpiry = (await state(game.code, sourceMember.token)).data;
  assert.equal(afterDuplicateExpiry.myHand.length, 2, "duplicate deadline advancement cannot resolve the effect twice");
  assert.equal(afterDuplicateExpiry.timeline.filter((event) => event.message?.includes("plays Something Out of Nothing and draws 2 cards")).length, 1);
});

test("Oath H4 binds the committed card source and only actual positive recoveries", { timeout: 90_000 }, async () => {
  const settleOath = async (suffix, hpValues) => {
    const game = await createHumanGame();
    const players = game.room.players;
    const source = players[0];
    const oath = card("Oath", `oath-${suffix}`);
    players.forEach((player, index) => setHand(player.id, index === 0 ? [oath] : [], hpValues[index], 4));
    setTurn(game.code, source.seat);
    const opened = await request("play_card", { code: game.code, token: game.members[0].token, cardId: oath.id });
    assert.equal(opened.status, 200, JSON.stringify(opened.data));
    assert.ok(opened.data.room.currentAction.negationWindowId, "Oath retains its normal Negation window");
    await passNegationWindows(game.code, game.members);
    return { game, players, source, oath, settled: (await state(game.code, game.members[0].token)).data };
  };

  const single = await settleOath("single", [4, 2, 4, 4]);
  const singleEvents = single.settled.timeline.filter((event) => event.publicFact?.committedOutcome?.source.kind === "card"
    && event.publicFact.committedOutcome.source.label === "Oath of the Peach Garden");
  assert.equal(singleEvents.length, 1, "one specific public recovery outcome replaces the generic Recovery fact");
  const singleEvent = singleEvents[0];
  const singleFact = singleEvent.publicFact;
  const singleRoot = single.settled.timeline.find((event) => event.id === singleFact.rootEventId);
  assert.equal(singleRoot?.type, "card");
  assert.equal(singleRoot?.action, "play");
  assert.equal(singleRoot?.card?.kind, "Oath");
  assert.equal(singleRoot?.card?.id, single.oath.id);
  assert.equal(singleEvent.resolutionId, singleRoot?.resolutionId);
  assert.equal(singleFact.actorId, single.source.id);
  assert.deepEqual(singleFact.committedOutcome.changes, [
    { kind: "HP_RECOVERED", playerId: single.players[1].id, amount: 1 },
  ]);
  const singleH4 = assertPublicOutcomeHasH4Owner(single.settled, singleEvent.id);
  assert.equal(singleH4.narration.headline,
    `${single.source.name} played [Oath of the Peach Garden]. ${single.players[1].name} recovered 1 HP.`);
  assert.equal(singleH4.owner.eventId, singleEvent.id);

  const multiple = await settleOath("multiple", [3, 2, 4, 4]);
  const multipleEvents = multiple.settled.timeline.filter((event) => event.publicFact?.committedOutcome?.source.label === "Oath of the Peach Garden");
  assert.equal(multipleEvents.length, 1);
  const multipleEvent = multipleEvents[0];
  assert.deepEqual(multipleEvent.publicFact.committedOutcome.changes, [
    { kind: "HP_RECOVERED", playerId: multiple.players[0].id, amount: 1 },
    { kind: "HP_RECOVERED", playerId: multiple.players[1].id, amount: 1 },
  ], "the source and other wounded character are both reported from actual recovery records");
  assert.equal(assertPublicOutcomeHasH4Owner(multiple.settled, multipleEvent.id).narration.headline,
    `${multiple.source.name} played [Oath of the Peach Garden]. ${multiple.source.name} and ${multiple.players[1].name} each recovered 1 HP.`);

  const none = await settleOath("none", [4, 4, 4, 4]);
  const fabricatedRecoveries = none.settled.timeline.flatMap((event) => event.publicFact?.committedOutcome?.changes ?? [])
    .filter((change) => change.kind === "HP_RECOVERED");
  assert.deepEqual(fabricatedRecoveries, [], "a fully healthy table creates no recovery outcome fact");
});

test("Something Out of Nothing preserves Play Phase and reveals the stratagem without exposing drawn cards", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const host = game.members[0];
  const hostPlayer = game.room.players.find((player) => player.name === "Host");
  assert.ok(hostPlayer);
  sql(`UPDATE players SET hero='zhou-yu' WHERE id=${quote(hostPlayer.id)}`);
  setHand(hostPlayer.id, [card("DrawTwo", "tactic")], 4, 5);
  setTurn(game.code, hostPlayer.seat);
  const recycledCards = [card("Strike", "recycled-1"), card("Dodge", "recycled-2")];
  sql(`UPDATE rooms SET deck_json='[]', discard_json=${quote(JSON.stringify(recycledCards))} WHERE code=${quote(game.code)}`);

  const result = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "drawtwo-tactic" });
  assert.equal(result.status, 200);
  assert.ok(Number.isFinite(result.data.room.serverNow), "the private arrival window is evaluated against the server clock");
  assert.equal(result.data.room.phase, "play");
  assert.equal(result.data.drawnCards.length, 2);
  assert.equal(result.data.room.myHand.length, 2);
  assert.equal(result.data.room.discardTop.kind, "DrawTwo");
  assert.deepEqual(new Set(result.data.drawnCards.map((drawn) => drawn.id)), new Set(recycledCards.map((recycled) => recycled.id)));
  assert.equal(result.data.drawnCards.some((drawn) => drawn.id === "drawtwo-tactic"), false);
  const publicPlay = result.data.room.timeline.find((event) => event.type === "card" && event.card.kind === "DrawTwo");
  assert.equal(publicPlay.player, "Host");
  assert.equal(publicPlay.target, "Host");
  const drawHistory = result.data.room.timeline.find((event) => /plays Something Out of Nothing and draws 2 cards/.test(event.message ?? ""));
  assert.equal(drawHistory.presentation, false);
  const drawOutcomeEvent = result.data.room.timeline.find((event) => event.publicFact?.committedOutcome?.changes?.some((change) =>
    change.kind === "CARD_DRAWN" && change.playerId === hostPlayer.id));
  assert.deepEqual(drawOutcomeEvent?.publicFact?.committedOutcome?.changes, [
    { kind: "CARD_DRAWN", playerId: hostPlayer.id, amount: 2, fromZone: "DECK", toZone: "HAND" },
  ]);
  const publicDrawRoom = (await state(game.code, game.members[1].token)).data;
  assertPublicOutcomeHasH4Owner(publicDrawRoom, drawOutcomeEvent.id);
  const arrivals = result.data.room.timeline.filter((event) => event.type === "card" && event.privateHandTransfer);
  assert.equal(arrivals.length, 2, "each committed draw has one private physical-card receipt");
  assert.ok(arrivals.every((event) => event.privateHandTransfer.recipientId === hostPlayer.id
    && event.privateHandTransfer.sourceZone === "deck"
    && result.data.room.myHand.some((held) => held.id === event.card.id)));
  const opponentView = await state(game.code, game.members[1].token);
  assert.equal(opponentView.data.players.find((player) => player.id === hostPlayer.id).handCount, 2);
  assert.equal(opponentView.data.myHand.some((held) => result.data.drawnCards.some((drawn) => drawn.id === held.id)), false);
  assert.equal(opponentView.data.timeline.some((event) => event.privateHandTransfer), false);
  assert.ok(arrivals.every((event) => !JSON.stringify(opponentView.data).includes(event.card.id)));
});

test("Negating Something Out of Nothing consumes the committed cards without drawing", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [source, negator] = game.room.players;
  const [sourceMember, negatorMember, thirdMember, fourthMember] = game.members;
  const drawTwo = card("DrawTwo", "negated-draw-two-root");
  const negation = card("Negation", "negated-draw-two-negation");
  const undrawn = [card("Peach", "negated-draw-two-peach"), card("Attack", "negated-draw-two-attack")];
  setHand(source.id, [drawTwo], 4, 4);
  setHand(negator.id, [negation], 4, 4);
  for (const player of game.room.players.slice(2)) setHand(player.id, [], 4, 4);
  setDeck(game.code, undrawn);
  setTurn(game.code, source.seat, "play");

  const opened = await request("play_card", { code: game.code, token: sourceMember.token, cardId: drawTwo.id });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const windowId = opened.data.room.currentAction.negationWindowId;
  assert.ok(windowId);
  const negated = await request("respond", { code: game.code, token: negatorMember.token, providerId: "negation_card", cardId: negation.id });
  assert.equal(negated.status, 200, JSON.stringify(negated.data));

  for (const member of [sourceMember, thirdMember, fourthMember]) {
    const passed = await request("decline_response", { code: game.code, token: member.token });
    assert.equal(passed.status, 200, JSON.stringify(passed.data));
  }

  const counterWindowId = (await state(game.code, sourceMember.token)).data.currentAction.negationWindowId;
  assert.ok(counterWindowId && counterWindowId !== windowId, "the committed Negation opens a fresh counter window");
  for (const member of game.members) {
    const passed = await request("decline_response", { code: game.code, token: member.token });
    assert.equal(passed.status, 200, JSON.stringify(passed.data));
  }

  const settled = (await state(game.code, sourceMember.token)).data;
  assert.equal(settled.phase, "play");
  assert.equal(settled.pendingNegation, null);
  assert.deepEqual(settled.myHand, [], "the cancelled DrawTwo grants no cards");
  assert.deepEqual(JSON.parse(query(`SELECT deck_json FROM rooms WHERE code=${quote(game.code)}`)).map((held) => held.id), undrawn.map((held) => held.id));
  assert.equal(discardIds(game.code).filter((id) => id === drawTwo.id).length, 1);
  assert.equal(discardIds(game.code).filter((id) => id === negation.id).length, 1);
  for (const held of [drawTwo, negation, ...undrawn]) assert.equal(roomCardCount(game.code, held.id), 1, `${held.id} remains in exactly one physical zone`);
  assert.equal(settled.timeline.some((event) => event.card?.id === negation.id && event.action === "play"), true);
  assert.equal(settled.timeline.some((event) => event.message?.includes("plays Something Out of Nothing and draws")), false);
});

test("a new Attack replaces the completed DrawTwo Negation frame across public viewers", { timeout: 60_000 }, async () => {
  for (const negationOutcome of ["declined", "cancelled-and-restored"]) {
    const game = await createHumanGame();
    const [source, defender, observer, fourth] = game.room.players;
    const [sourceMember, defenderMember, observerMember] = game.members;
    const suffix = `post-negation-${negationOutcome}`;
    const drawTwo = card("DrawTwo", `${suffix}-draw-two`);
    const attack = card("Attack", `${suffix}-attack`);
    const defenderNegation = card("Negation", `${suffix}-negation`);
    const defenderDodge = card("Dodge", `${suffix}-dodge`, "♥");
    const observerNegation = card("Negation", `${suffix}-counter-negation`);

    for (const player of game.room.players) sql(`UPDATE players SET hero=NULL WHERE id=${quote(player.id)}`);
    setHand(source.id, [drawTwo, attack], 4, 4);
    setHand(defender.id, [defenderNegation, defenderDodge], 4, 4);
    setHand(observer.id, negationOutcome === "declined" ? [] : [observerNegation], 4, 4);
    setHand(fourth.id, [], 4, 4);
    setDeck(game.code, [card("Peach", `${suffix}-drawn-a`, "♥"), card("Dodge", `${suffix}-drawn-b`, "♣")]);
    setTurn(game.code, source.seat, "play");

    const playedDrawTwo = await request("play_card", { code: game.code, token: sourceMember.token, cardId: drawTwo.id, preserveResponse: true });
    assert.equal(playedDrawTwo.status, 200, JSON.stringify(playedDrawTwo.data));
    const negationWindow = await state(game.code, defenderMember.token);
    assert.equal(negationWindow.data.currentAction.actorId, defender.id);
    assert.equal(negationWindow.data.currentAction.requirement, "negate");
    const firstWindowId = negationWindow.data.currentAction.negationWindowId;
    assert.ok(firstWindowId);
    const originalNegationEnvelope = playedDrawTwo.data.room.causalEnvelope;
    assert.ok(originalNegationEnvelope);
    assert.equal(originalNegationEnvelope.checkpoint.stage, "NEGATION");

    if (negationOutcome === "declined") {
      const declined = await requestAndSettle("decline_response", { code: game.code, token: defenderMember.token });
      assert.equal(declined.status, 200, JSON.stringify(declined.data));
    } else {
      const negated = await request("respond", { code: game.code, token: defenderMember.token, providerId: "negation_card", cardId: defenderNegation.id, preserveResponse: true });
      assert.equal(negated.status, 200, JSON.stringify(negated.data));
      await advanceNegationWindow(game.code, sourceMember.token, firstWindowId);
      const counterWindow = await state(game.code, observerMember.token);
      assert.notEqual(counterWindow.data.currentAction.negationWindowId, firstWindowId);
      assert.equal(counterWindow.data.currentAction.actorId, observer.id, JSON.stringify(counterWindow.data.currentAction));
      assert.equal(counterWindow.data.currentAction.requirement, "negate");
      const restored = await requestAndSettle("respond", { code: game.code, token: observerMember.token, cardId: observerNegation.id });
      assert.equal(restored.status, 200, JSON.stringify(restored.data));
      assert.ok(restored.data.room.log.some((entry) => /plays Negation to restore /.test(entry)), JSON.stringify(restored.data.room.log));
    }

    const resumed = await state(game.code, sourceMember.token);
    assert.equal(resumed.data.phase, "play");
    assert.equal(resumed.data.currentAction.actorId, source.id);
    assert.equal(resumed.data.causalEnvelope, null, "the settled Negation proof retires before another interaction starts");
    assert.equal(resumed.data.presentationV2.stableBoundary.kind, "REST");

    const playedAttack = await requestAndSettle("play_card", {
      code: game.code,
      token: sourceMember.token,
      cardId: attack.id,
      targetId: defender.id,
      preserveResponse: true,
    });
    assert.equal(playedAttack.status, 200, JSON.stringify(playedAttack.data));

    const liveViews = await Promise.all([
      state(game.code, sourceMember.token),
      state(game.code, defenderMember.token),
      state(game.code, observerMember.token),
    ]);
    const [sourceView, defenderView, observerView] = liveViews.map((view) => view.data);
    const rootAction = sourceView.presentationSnapshot.rootAction;
    assert.ok(rootAction, `${negationOutcome}: a live Attack root is projected after the old Negation frame`);
    assert.equal(defenderView.currentAction.requirement, "dodge", JSON.stringify({ meId: defenderView.meId, actorId: defenderView.currentAction.actorId, currentAction: defenderView.currentAction, phase: defenderView.phase }));
    assert.deepEqual(rootAction, defenderView.presentationSnapshot.rootAction);
    assert.deepEqual(rootAction, observerView.presentationSnapshot.rootAction);
    assert.equal(rootAction.semantics, "PROVEN");
    assert.equal(rootAction.sourceId, source.id);
    assert.equal(rootAction.targetId, defender.id);
    assert.notEqual(rootAction.interactionId, originalNegationEnvelope.interactionId);
    assert.notEqual(rootAction.rootFrameId, originalNegationEnvelope.activeFrameId);

    const attackEvent = sourceView.timeline.find((event) => event.card?.id === attack.id && event.action === "play");
    assert.ok(attackEvent, "the physical Attack has a public play event");
    assert.equal(rootAction.rootEventId, attackEvent.id, "the graph root is the exact public Attack event");
    for (const view of [sourceView, defenderView, observerView]) {
      assert.equal(view.presentationV2.interactionScene?.semantics, "PROVEN");
      assert.equal(view.presentationV2.interactionScene?.stage, "ATTACK_RESPONSE");
      assert.equal(view.presentationV2.interactionScene?.interactionId, rootAction.interactionId);
      assert.equal(view.presentationV2.interactionScene?.activeFrameId, rootAction.rootFrameId);
      assert.deepEqual(view.presentationSnapshot.attackDodgeResponses ?? [], [], "the private unsubmitted Dodge is not public");
    }

    const traceResponse = await fetch(`${baseUrl}/api/rooms?code=${game.code}&token=${sourceMember.token}&uxTraceId=ux2-636-${negationOutcome}`);
    assert.equal(traceResponse.status, 200);
    const trace = await traceResponse.json();
    assert.equal(trace.attackDodgeUxTrace.projection.result, "PROVEN");
    assert.deepEqual(trace.attackDodgeUxTrace.projection.rejectionReasons, []);
    assert.equal(trace.attackDodgeUxTrace.projection.correlation.rootEventId, attackEvent.id);
    assert.equal(trace.attackDodgeUxTrace.projection.correlation.rootFrameId, rootAction.rootFrameId);

    const submittedDodge = await requestAndSettle("respond", {
      code: game.code,
      token: defenderMember.token,
      cardId: defenderDodge.id,
      preserveResponse: true,
    });
    assert.equal(submittedDodge.status, 200, JSON.stringify(submittedDodge.data));
    const settledViews = await Promise.all([
      state(game.code, sourceMember.token),
      state(game.code, defenderMember.token),
      state(game.code, observerMember.token),
    ]);
    for (const { data: view } of settledViews) {
      const [proof] = view.presentationSnapshot.attackDodgeResponses ?? [];
      assert.ok(proof, `${negationOutcome}: the committed Dodge is publicly linked to its Attack`);
      assert.equal(proof.interactionId, rootAction.interactionId);
      assert.equal(proof.rootFrameId, rootAction.rootFrameId);
      assert.equal(proof.rootEventId, attackEvent.id);
      assert.equal(view.timeline.some((event) => event.id === proof.responseEventId && event.card?.kind === "Dodge"), true);
    }
  }
});

test("host test flow follows the live actor for Something Out of Nothing and rejects stale actions", { timeout: 30_000 }, async () => {
  const quick = await createTestGame(); const { token, room } = quick.data;
  const [me, playerOne, playerTwo, playerThree] = room.players;
  const openingHandKinds = (player) => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(player.id)}`)).map((held) => held.kind);
  assert.equal(me.hero, "guan-yu", "Player1 is Guan Yu for Wusheng coverage");
  assert.equal(playerOne.hero, "simayi", "Player2 is Sima Yi for Guicai coverage");
  assert.equal(playerTwo.hero, "zhao-yun", "Player3 is Zhao Yun for Longdan coverage");
  assert.equal(playerThree.hero, "xiahou-dun", "Player4 is Xiahou Dun for Stauchness coverage");
  const openingPlayers = [me, playerOne, playerTwo, playerThree];
  assert.ok(openingPlayers.every((player) => openingHandKinds(player).length === 4), "every host test flow seat receives four opening cards");
  assert.equal(JSON.parse(query(`SELECT COUNT(*) FROM json_each((SELECT deck_json FROM rooms WHERE code=${quote(room.code)}))`)), 92, "host test flow uses the same 4-card opening deal as normal games");
  setHand(me.id, [], 3, 3); setHand(playerOne.id, [card("DrawTwo", "quick-live")], 3, 3); setHand(playerTwo.id, [card("Negation", "quick-live")], 3, 3); setHand(playerThree.id, [], 3, 3); setTurn(room.code, playerOne.seat, "play");
  const before = await state(room.code, token);
  const played = await requestAndSettle("play_card", { code: room.code, token, cardId: "drawtwo-quick-live", preserveResponse: true });
  assert.equal(played.status, 200); assert.equal(played.data.room.phase, "response");
  assert.equal(played.data.room.pendingNegation.kind, "negation", "the public pending DTO retains its discriminator for the client normalizer");
  assert.deepEqual(played.data.room.pending, { kind: "response" }, "the canonical pending view exposes one semantic response discriminator");
  const windowId = played.data.room.currentAction.negationWindowId;
  assert.ok(windowId);
  const playerTwoView = await state(room.code, token, false, playerTwo.id);
  assert.equal(playerTwoView.data.currentAction.kind, "response"); assert.equal(playerTwoView.data.currentAction.actorId, playerTwo.id);
  assert.deepEqual(playerTwoView.data.currentAction.legalActions.sort(), ["decline_response", "respond"], "authorized Quick Test switching exposes this seat's private CurrentAction");
  assert.equal(playerTwoView.data.currentAction.requirement, "negate");
  assert.equal(playerTwoView.data.currentAction.options[0]?.providerId, "negation_card");
  assert.equal(playerTwoView.data.pendingNegation.actorId, null); assert.equal(playerTwoView.data.actionPlayerId, null); assert.equal(playerTwoView.data.meId, playerTwo.id); assert.equal(playerTwoView.data.isMyAction, true);
  const responseTarget = played.data.room.pendingNegation.responseTarget;
  assert.ok(played.data.room.timeline.some((event) => (event.message ?? "").includes("Negation window opens") && (event.message ?? "").includes(responseTarget)), "the response window is visible in the event history");
  const stale = await requestAndSettle("decline_response", { code: room.code, token, context: { actionRevision: before.data.actionRevision, meId: playerOne.id, phase: "play", pendingKind: null, actorId: playerOne.id } });
  assert.equal(stale.status, 409); assert.equal(stale.data.stale, true); assert.equal(stale.data.room.meId, me.id); assert.equal(stale.data.room.pendingNegation.actorId, null);
  const passed = await requestForViewer("decline_response", { code: room.code, token }, playerTwo.id);
  assert.equal(passed.status, 200); assert.equal(passed.data.room.currentAction.negationWindowId, windowId); assert.equal(passed.data.room.pendingNegation.submitted, true);
  await advanceNegationWindow(room.code, token, windowId);
  const settled = await state(room.code, token);
  assert.equal(settled.data.phase, "play"); assert.equal(settled.data.pendingNegation, null);
  assert.ok(settled.data.timeline.some((event) => (event.message ?? "").includes("No Negation responses remain") && (event.message ?? "").includes(responseTarget)), "the completed response window is visible in the event history");
});

test("host test flow Something Out of Nothing resolves without a generic damage response", { timeout: 30_000 }, async () => {
  const quick = await createTestGame(); const { token, room } = quick.data;
  const [me, playerOne, playerTwo, playerThree] = room.players;
  setHand(me.id, [], 3, 3); setHand(playerOne.id, [card("DrawTwo", "quick-no-negation")], 3, 3); setHand(playerTwo.id, [], 3, 3); setHand(playerThree.id, [], 3, 3); setTurn(room.code, playerOne.seat, "play");
  const result = await requestAndSettle("play_card", { code: room.code, token, cardId: "drawtwo-quick-no-negation" });
  assert.equal(result.status, 200); assert.equal(result.data.room.phase, "play"); assert.equal(result.data.room.pendingNegation, null); assert.equal(result.data.room.pendingGroup, null); assert.equal(result.data.room.players.find((player) => player.id === playerOne.id).hp, 3); assert.equal(result.data.drawnCards.length, 2);
});

test("host test flow accepts only one competing response submission", { timeout: 30_000 }, async () => {
  const quick = await createTestGame(); const { token, room } = quick.data;
  const [me, playerOne, playerTwo, playerThree] = room.players;
  setHand(me.id, [card("BarbarianInvasion", "quick-race")], 3, 3); setHand(playerOne.id, [card("Attack", "quick-race")], 3, 3); setHand(playerTwo.id, [], 3, 3); setHand(playerThree.id, [], 3, 3); setTurn(room.code, me.seat, "play");
  const started = await requestAndSettle("play_card", { code: room.code, token, cardId: "barbarianinvasion-quick-race" });
  assert.equal(started.status, 200); assert.equal(started.data.room.currentAction.actorId, playerOne.id);
  const raceContext = { actionRevision: started.data.room.actionRevision, meId: playerOne.id, phase: "response", pendingKind: "response", actorId: playerOne.id };
  const [manual, timeout] = await Promise.all([
    requestAndSettle("respond", { code: room.code, token, cardId: "attack-quick-race", context: raceContext, preserveResponse: true }),
    requestAndSettle("decline_response", { code: room.code, token, context: raceContext, preserveResponse: true }),
  ]);
  assert.equal([manual.status, timeout.status].filter((status) => status === 200).length, 1);
  assert.equal([manual.status, timeout.status].filter((status) => status === 409).length, 1);
  await drainEmptyPrivateDecisions(room.code, token);
  const final = await state(room.code, token);
  if (final.data.currentAction?.triggerEvent === "damage_suffered") await requestAndSettle("decline_trigger", { code: room.code, token });
  const settled = await state(room.code, token);
  assert.equal(settled.data.pendingGroup, null); assert.equal(settled.data.phase, "play"); assert.equal(settled.data.meId, me.id);
});

test("Barbarian Invasion continues after Cao Cao obtains the staged AOE card with Treachery", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [sourceMember, firstMember, caoMember, finalMember] = game.members;
  const source = game.room.players.find((player) => player.name === "Host");
  const first = game.room.players.find((player) => player.name === "Alice");
  const cao = game.room.players.find((player) => player.name === "Bob");
  const final = game.room.players.find((player) => player.name === "Carol");
  assert.ok(source && first && cao && final);
  const invasion = card("BarbarianInvasion", "jianxiong-staged");
  const firstAttack = card("Attack", "jianxiong-staged-first");
  const finalAttack = card("Attack", "jianxiong-staged-final");
  sql(`UPDATE players SET hero=NULL WHERE id IN (${[source.id, first.id, final.id].map(quote).join(",")})`);
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(cao.id)}`);
  for (const player of game.room.players) setEquipment(player.id, {});
  setHand(source.id, [invasion], 4, 4);
  setHand(first.id, [firstAttack], 4, 4);
  setHand(cao.id, [], 4, 4);
  setHand(final.id, [finalAttack], 4, 4);
  setTurn(game.code, source.seat, "play");

  const started = await requestAndSettle("play_card", { code: game.code, token: sourceMember.token, cardId: invasion.id, preserveResponse: true });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  await passNegationWindows(game.code, game.members);
  const firstTarget = (await state(game.code, firstMember.token)).data;
  assert.equal(firstTarget.currentAction.actorId, first.id);
  assert.equal(firstTarget.currentAction.requirement, "attack");
  assert.deepEqual(discardIds(game.code), [], "Barbarian Invasion remains staged during the AOE");

  const firstAnswered = await requestAndSettle("respond", { code: game.code, token: firstMember.token, cardId: firstAttack.id, preserveResponse: true });
  assert.equal(firstAnswered.status, 200, JSON.stringify(firstAnswered.data));
  await passNegationWindows(game.code, game.members);
  const pendingAfterFirst = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(pendingAfterFirst.continuation.heldCards.map((held) => held.id), [invasion.id, firstAttack.id], "the earlier Attack remains physically staged with the AOE");
  assert.deepEqual(pendingAfterFirst.continuation.damageCards.map((held) => held.id), [invasion.id], "the earlier Attack is not a causal damage card");
  assert.equal((await state(game.code, caoMember.token)).data.currentAction.actorId, cao.id);
  assert.equal((await state(game.code, caoMember.token)).data.currentAction.requirement, "attack");

  const damaged = await requestAndSettle("decline_response", { code: game.code, token: caoMember.token });
  assert.equal(damaged.status, 200, JSON.stringify(damaged.data));
  assert.equal(damaged.data.room.players.find((player) => player.id === cao.id).hp, 3);
  assert.equal(damaged.data.room.currentAction.triggerEvent, "damage_suffered");
  assert.ok(damaged.data.room.currentAction.triggerOptions.some((option) => option.effectId === "cao_cao_jianxiong"));
  const pendingBeforeGain = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(pendingBeforeGain.continuation.resumeGroup.continuation.heldCards.map((held) => held.id), [invasion.id, firstAttack.id]);
  assert.deepEqual(pendingBeforeGain.continuation.resumeGroup.continuation.damageCards.map((held) => held.id), [invasion.id]);

  const gained = await requestAndSettle("trigger", { code: game.code, token: caoMember.token, providerId: "cao_cao_jianxiong" });
  assert.equal(gained.status, 200, JSON.stringify(gained.data));
  assert.ok(gained.data.room.myHand.some((held) => held.id === invasion.id), "Treachery transfers the physical AOE card to Cao Cao");
  const treacheryArrival = gained.data.room.timeline.find((event) => event.type === "card" && event.privateHandTransfer?.cardId === invasion.id);
  assert.equal(treacheryArrival?.privateHandTransfer?.sourceZone, "damage_cards");
  assert.equal(treacheryArrival?.privateHandTransfer?.recipientId, cao.id);
  assert.equal(treacheryArrival?.privateHandTransfer?.rootEventId, gained.data.room.timeline.find((event) => event.type === "card" && event.action === "play" && event.card?.id === invasion.id)?.id,
    "the private transfer remains linked to the original public AOE root");
  const treacheryOutcome = gained.data.room.timeline.find((event) => event.type === "message" && event.effectNotice
    && event.publicFact?.effect?.kind === "gain_damage_cards");
  assert.ok(treacheryOutcome, "the committed public outcome records Treachery without replaying the physical AOE as a new play");
  assert.equal(treacheryOutcome.publicFact.amount, 1);
  assert.equal(treacheryOutcome.publicFact.outcomeLabel, "obtained one damage card");
  assert.equal(JSON.stringify(treacheryOutcome).includes(invasion.id), false, "generic public gain narration carries no card identity");
  const publicTreacheryView = (await state(game.code, finalMember.token)).data;
  assert.equal(publicTreacheryView.timeline.some((event) => event.privateHandTransfer), false, "the recipient-only arrival descriptor is hidden from other seats");
  assert.deepEqual(publicTreacheryView.timeline.find((event) => event.id === treacheryOutcome.id)?.publicFact, treacheryOutcome.publicFact,
    "the committed generic outcome is identical in the recipient and observer timelines");
  assert.equal(publicTreacheryView.timeline.filter((event) => event.type === "card" && event.action === "play" && event.card?.id === invasion.id).length, 1,
    "Treachery preserves the original public play without creating a second public play");
  assert.equal(gained.data.room.myHand.some((held) => held.id === firstAttack.id), false, "Treachery does not obtain an earlier response");
  assert.equal(gained.data.room.currentAction.actorId, final.id, "the AOE advances immediately after Treachery");
  assert.equal((await state(game.code, finalMember.token)).data.currentAction.requirement, "attack");
  assert.equal(gained.data.room.pendingGroup.cardKind, "BarbarianInvasion");
  const pendingAfterGain = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(pendingAfterGain.continuation.heldCards.map((held) => held.id), [firstAttack.id], "only the obtained AOE card is removed from physical staging");
  assert.deepEqual(pendingAfterGain.continuation.damageCards.map((held) => held.id), [invasion.id], "the logical damage source remains separate from physical staging");
  assert.equal(pendingAfterGain.continuation.sequenceStartCardId, invasion.id, "logical AOE identity survives physical card transfer");
  assert.deepEqual(discardIds(game.code), [], "Treachery does not put the still-resolving AOE into discard");

  const finished = await requestAndSettle("respond", { code: game.code, token: finalMember.token, cardId: finalAttack.id });
  assert.equal(finished.status, 200, JSON.stringify(finished.data));
  const sourceFinal = (await state(game.code, sourceMember.token)).data;
  const caoFinal = (await state(game.code, caoMember.token)).data;
  assert.equal(sourceFinal.phase, "play");
  assert.equal(sourceFinal.actionPlayerId, source.id);
  assert.equal(sourceFinal.pendingGroup, null);
  assert.equal(sourceFinal.currentAction?.triggerEvent, undefined);
  assert.ok(caoFinal.myHand.some((held) => held.id === invasion.id));
  assert.equal(caoFinal.myHand.some((held) => held.id === firstAttack.id), false);
  assert.equal(discardIds(game.code).filter((id) => id === firstAttack.id).length, 1, "the earlier Attack is committed exactly once");
  assert.equal(discardIds(game.code).includes(invasion.id), false, "the obtained AOE card is never committed to discard");
  assert.equal(roomCardCount(game.code, firstAttack.id), 1, "the earlier Attack remains conserved exactly once");
  assert.equal(roomCardCount(game.code, invasion.id), 1, "the AOE card remains conserved exactly once");
});

test("Barbarian Invasion Treachery does not obtain an earlier Negation card", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [sourceMember, firstMember, caoMember, finalMember] = game.members;
  const source = game.room.players.find((player) => player.name === "Host");
  const first = game.room.players.find((player) => player.name === "Alice");
  const cao = game.room.players.find((player) => player.name === "Bob");
  const final = game.room.players.find((player) => player.name === "Carol");
  assert.ok(source && first && cao && final);
  const invasion = card("BarbarianInvasion", "jianxiong-negation-source");
  const firstNegation = card("Negation", "jianxiong-negation-first");
  const finalAttack = card("Attack", "jianxiong-negation-final");
  sql(`UPDATE players SET hero=NULL WHERE id IN (${[source.id, first.id, final.id].map(quote).join(",")})`);
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(cao.id)}`);
  for (const player of game.room.players) setEquipment(player.id, {});
  setHand(source.id, [invasion], 4, 4);
  setHand(first.id, [firstNegation], 4, 4);
  setHand(cao.id, [], 4, 4);
  setHand(final.id, [finalAttack], 4, 4);
  setTurn(game.code, source.seat, "play");

  const started = await requestAndSettle("play_card", { code: game.code, token: sourceMember.token, cardId: invasion.id, preserveResponse: true });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  let negated;
  for (let guard = 0; guard < 8 && !negated; guard++) {
    for (const member of game.members) {
      const view = (await state(game.code, member.token)).data;
      if (!view.isMyAction || view.currentAction?.requirement !== "negate") continue;
      const canUseFirstNegation = member.token === firstMember.token && view.currentAction.options?.some((option) => option.providerId === "negation_card" && option.selection?.eligibleCardIds?.includes(firstNegation.id));
      if (canUseFirstNegation) {
        negated = await requestAndSettle("respond", { code: game.code, token: firstMember.token, cardId: firstNegation.id, preserveResponse: true });
        break;
      }
      const passed = await requestAndSettle("decline_response", { code: game.code, token: member.token, preserveResponse: true });
      assert.equal(passed.status, 200, JSON.stringify(passed.data));
      break;
    }
  }
  assert.ok(negated, "the first target receives its Negation window");
  assert.equal(negated.status, 200, JSON.stringify(negated.data));
  await passNegationWindows(game.code, game.members);
  assert.equal((await state(game.code, caoMember.token)).data.currentAction.actorId, cao.id);
  assert.equal((await state(game.code, caoMember.token)).data.currentAction.requirement, "attack");

  const pendingBeforeDamage = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(pendingBeforeDamage.continuation.heldCards.map((held) => held.id), [invasion.id, firstNegation.id], "a successful earlier Negation remains physically staged");
  assert.deepEqual(pendingBeforeDamage.continuation.damageCards.map((held) => held.id), [invasion.id], "a successful earlier Negation is not a causal damage card");
  const damaged = await requestAndSettle("decline_response", { code: game.code, token: caoMember.token });
  assert.equal(damaged.data.room.currentAction.triggerEvent, "damage_suffered");

  const gained = await requestAndSettle("trigger", { code: game.code, token: caoMember.token, providerId: "cao_cao_jianxiong" });
  assert.equal(gained.status, 200, JSON.stringify(gained.data));
  assert.ok(gained.data.room.myHand.some((held) => held.id === invasion.id));
  assert.equal(gained.data.room.myHand.some((held) => held.id === firstNegation.id), false, "Treachery does not obtain an earlier Negation");
  assert.equal(gained.data.room.currentAction.actorId, final.id);
  assert.equal((await state(game.code, finalMember.token)).data.currentAction.requirement, "attack");
  const pendingAfterGain = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(pendingAfterGain.continuation.heldCards.map((held) => held.id), [firstNegation.id]);
  assert.deepEqual(pendingAfterGain.continuation.damageCards.map((held) => held.id), [invasion.id]);

  const finished = await requestAndSettle("respond", { code: game.code, token: finalMember.token, cardId: finalAttack.id });
  assert.equal(finished.status, 200, JSON.stringify(finished.data));
  const finalState = (await state(game.code, sourceMember.token)).data;
  assert.ok(["play", "play-struck"].includes(finalState.phase));
  assert.equal(finalState.pendingGroup, null);
  assert.equal(discardIds(game.code).filter((id) => id === firstNegation.id).length, 1, "the earlier Negation is committed exactly once");
  assert.equal(discardIds(game.code).includes(invasion.id), false);
  assert.equal(roomCardCount(game.code, firstNegation.id), 1);
  assert.equal(roomCardCount(game.code, invasion.id), 1);
});

test("Treachery only opens while the exact damage card has one recoverable physical location", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [sourceMember, caoMember] = game.members;
  const source = game.room.players.find((player) => player.name === "Host");
  const cao = game.room.players.find((player) => player.name === "Alice");
  assert.ok(source && cao);
  const attack = card("Attack", "jianxiong-stale");
  sql(`UPDATE players SET hero=NULL WHERE id=${quote(source.id)}`);
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(cao.id)}`);
  setEquipment(source.id, {}); setEquipment(cao.id, {});
  setHand(source.id, [attack], 4, 4); setHand(cao.id, [], 4, 4);
  setTurn(game.code, source.seat, "play");

  let damaged = await requestAndSettle("play_card", { code: game.code, token: sourceMember.token, cardId: attack.id, targetId: cao.id, preserveResponse: true });
  assert.equal(damaged.status, 200, JSON.stringify(damaged.data));
  if (damaged.data.room.currentAction?.kind === "response") {
    damaged = await requestAndSettle("decline_response", { code: game.code, token: caoMember.token, preserveResponse: true });
  }
  assert.equal(damaged.data.room.currentAction.triggerEvent, "damage_suffered");
  assert.ok(damaged.data.room.currentAction.triggerOptions.some((option) => option.effectId === "cao_cao_jianxiong"));
  const pendingBefore = query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`);

  setHand(cao.id, [attack], 4, 4);
  const ambiguousLocation = await state(game.code, caoMember.token);
  assert.equal(ambiguousLocation.data.currentAction.triggerOptions.some((option) => option.effectId === "cao_cao_jianxiong"), false,
    "the provider closes when the same physical ID is present in Hand and Discard");
  assert.equal((await state(game.code, game.members[2].token)).data.currentAction.triggerOptions?.some((option) => option.effectId === "cao_cao_jianxiong"), false,
    "observers receive the same public absence of an invalid option");
  const ambiguousSubmit = await requestAndSettle("trigger", { code: game.code, token: caoMember.token, providerId: "cao_cao_jianxiong" });
  assert.equal(ambiguousSubmit.status, 409);
  assert.equal(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`), pendingBefore, "a rejected ambiguous choice leaves the pending event unchanged");

  setHand(cao.id, [], 4, 4);
  assert.ok((await state(game.code, caoMember.token)).data.currentAction.triggerOptions.some((option) => option.effectId === "cao_cao_jianxiong"),
    "the genuine Discard copy becomes eligible again after the duplicate location is removed");
  sql(`UPDATE rooms SET discard_json='[]' WHERE code=${quote(game.code)}`);
  assert.equal(discardIds(game.code).includes(attack.id), false);

  const rejected = await requestAndSettle("trigger", { code: game.code, token: caoMember.token, providerId: "cao_cao_jianxiong" });
  assert.equal(rejected.status, 409, JSON.stringify(rejected.data));
  const afterRejected = await state(game.code, caoMember.token);
  assert.equal(afterRejected.data.phase, "response");
  assert.equal(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`), pendingBefore, "a failed ownership validation leaves the exact active decision intact");
  assert.equal(afterRejected.data.currentAction.triggerEvent, "damage_suffered");
  assert.equal(afterRejected.data.currentAction.triggerOptions.some((option) => option.effectId === "cao_cao_jianxiong"), false,
    "a refresh removes the option after the card leaves all recoverable zones");

  const declined = await requestAndSettle("decline_trigger", { code: game.code, token: caoMember.token });
  assert.equal(declined.status, 200, JSON.stringify(declined.data));
  assert.ok(["play", "play-struck"].includes(declined.data.room.phase));
  assert.equal(declined.data.room.pending, null);
  assert.equal(declined.data.room.pendingGroup, null);
});

test("Negation cancels a stratagem and a counter-Negation restores it in ordered response", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  assert.ok(hostPlayer && alicePlayer);

  setHand(hostPlayer.id, [card("Dismantle", "cancelled")], 5, 5);
  setHand(alicePlayer.id, [card("Attack", "protected"), card("Negation", "cancel")], 4, 4);
  setTurn(game.code, hostPlayer.seat);
  const opened = await request("play_card", { code: game.code, token: host.token, cardId: "dismantle-cancelled", targetId: alicePlayer.id, targetCardIndex: 0 });
  assert.equal(opened.status, 200); assert.equal(opened.data.room.phase, "response"); assert.equal(opened.data.room.pendingNegation.cardName, "Burning Bridges"); assert.equal(opened.data.room.pendingNegation.responseTarget, "Burning Bridges's effect on Alice"); assert.equal(opened.data.room.actionPlayerId, null);
  assert.equal(opened.data.room.discardTop, null, "Burning Bridges stays outside discard while its Negation decision is open");
  const firstWindowId = opened.data.room.currentAction.negationWindowId;
  const cancelIntent = await request("respond", { code: game.code, token: alice.token, providerId: "negation_card", cardId: "negation-cancel" });
  assert.equal(cancelIntent.status, 200, JSON.stringify(cancelIntent.data));
  await advanceNegationWindow(game.code, host.token, firstWindowId);
  const counterWindowId = (await state(game.code, host.token)).data.currentAction.negationWindowId;
  assert.ok(counterWindowId, "a committed Negation opens a fresh counter window");
  await advanceNegationWindow(game.code, host.token, counterWindowId);
  const cancelled = await state(game.code, host.token);
  assert.equal(cancelled.data.phase, "play"); assert.equal(cancelled.data.pendingNegation, null);
  assert.equal((await state(game.code, alice.token)).data.myHand.some((held) => held.id === "attack-protected"), true, "the cancelled stratagem does not discard its target card");

  setHand(hostPlayer.id, [card("Dismantle", "restored"), card("Negation", "counter")], 5, 5);
  setHand(alicePlayer.id, [card("Attack", "removed"), card("Negation", "first")], 4, 4);
  setTurn(game.code, hostPlayer.seat);
  const reopened = await request("play_card", { code: game.code, token: host.token, cardId: "dismantle-restored", targetId: alicePlayer.id, targetCardIndex: 0 });
  assert.equal(reopened.status, 200, JSON.stringify(reopened.data));
  assert.equal(reopened.data.room.actionPlayerId, null, "the shared window does not publish one Negation actor");
  assert.equal(reopened.data.room.discardTop.id, "negation-cancel", "the previous completed discard remains visible while the new sequence is pending");
  const reopenedWindowId = reopened.data.room.currentAction.negationWindowId;
  const sourcePass = await request("decline_response", { code: game.code, token: host.token });
  assert.equal(sourcePass.status, 200, JSON.stringify(sourcePass.data));
  const firstPlayed = await request("respond", { code: game.code, token: alice.token, providerId: "negation_card", cardId: "negation-first" });
  assert.equal(firstPlayed.status, 200, JSON.stringify(firstPlayed.data));
  await advanceNegationWindow(game.code, host.token, reopenedWindowId);
  const counterView = (await state(game.code, host.token)).data;
  assert.equal(counterView.currentAction.actorId, hostPlayer.id);
  assert.equal(counterView.actionPlayerId, null);
  assert.equal(counterView.pendingNegation.responseTarget, "Alice's Negation", "the counter window names the latest Negation rather than the root Stratagem");
  assert.equal(counterView.discardTop.id, "negation-cancel", "the staged root remains outside discard until the complete effect resolves");
  const counterWindowIdAfterFirstCounter = counterView.currentAction.negationWindowId;
  const counterIntent = await request("respond", { code: game.code, token: host.token, providerId: "negation_card", cardId: "negation-counter" });
  assert.equal(counterIntent.status, 200, JSON.stringify(counterIntent.data));
  await advanceNegationWindow(game.code, host.token, counterWindowIdAfterFirstCounter);
  const counterCounterWindowId = (await state(game.code, host.token)).data.currentAction.negationWindowId;
  assert.ok(counterCounterWindowId, "restoring the root opens a fresh counter-counter window");
  await advanceNegationWindow(game.code, host.token, counterCounterWindowId);
  const restored = await state(game.code, host.token);
  assert.equal(restored.data.phase, "response"); assert.equal(restored.data.pendingTargetCard.cardKind, "Dismantle");
  assert.equal((await state(game.code, alice.token)).data.myHand.some((held) => held.id === "attack-removed"), true, "the target card is not chosen before Negation finishes");
  const chosen = await requestAndSettle("choose_target_card", { code: game.code, token: host.token, targetCardZone: "hand", targetCardIndex: 0 });
  assert.equal(chosen.status, 200); assert.equal(chosen.data.room.phase, "play");
  assert.equal(chosen.data.room.discardTop.id, "attack-removed", "the revealed target card enters discard only when the complete sequence finishes");
  assert.equal((await state(game.code, alice.token)).data.myHand.some((held) => held.id === "attack-removed"), false, "counter-Negation restores the original stratagem effect");
  assert.ok(chosen.data.room.log.some((entry) => /plays Negation to restore Burning Bridges/.test(entry)));
  const finalDiscard = JSON.parse(query(`SELECT discard_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(finalDiscard.slice(-4).map((held) => held.id), ["dismantle-restored", "negation-first", "negation-counter", "attack-removed"], "the entire Burning Bridges sequence commits to discard together in play order");
});

test("Steal chooses from the target's current zones only after counter-Negation", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  assert.ok(hostPlayer && alicePlayer);
  const spear = card("SerpentSpear", "post-negation-prize");
  const hiddenHandCard = card("Peach", "post-negation-hidden-target");
  setHand(hostPlayer.id, [card("Steal", "post-negation"), card("Negation", "restore-steal")], 5, 5);
  setHand(alicePlayer.id, [card("Negation", "cancel-steal"), hiddenHandCard], 4, 4); setEquipment(alicePlayer.id, { weapon: spear }); setTurn(game.code, hostPlayer.seat);

  const opened = await request("play_card", { code: game.code, token: host.token, cardId: "steal-post-negation", targetId: alicePlayer.id });
  assert.equal(opened.data.room.pendingTargetCard, null, "target cards are not selected or exposed before Negation responses finish");
  const firstWindowId = opened.data.room.currentAction.negationWindowId;
  await request("decline_response", { code: game.code, token: host.token });
  await request("respond", { code: game.code, token: alice.token, providerId: "negation_card", cardId: "negation-cancel-steal" });
  await advanceNegationWindow(game.code, host.token, firstWindowId);
  const counterWindowId = (await state(game.code, host.token)).data.currentAction.negationWindowId;
  assert.ok(counterWindowId);
  await request("respond", { code: game.code, token: host.token, providerId: "negation_card", cardId: "negation-restore-steal" });
  await advanceNegationWindow(game.code, host.token, counterWindowId);
  const counterCounterWindowId = (await state(game.code, host.token)).data.currentAction.negationWindowId;
  assert.ok(counterCounterWindowId);
  await advanceNegationWindow(game.code, host.token, counterCounterWindowId);
  const restored = await state(game.code, host.token);
  assert.equal(restored.data.currentAction.targetCardSelection.targetId, alicePlayer.id); assert.equal(restored.data.players.find((player) => player.id === alicePlayer.id).handCount, 1);
  assert.equal(restored.data.players.find((player) => player.id === alicePlayer.id).equipmentCards[0].id, spear.id);
  const sourceView = (await state(game.code, host.token)).data;
  const targetView = (await state(game.code, alice.token)).data;
  const rootAction = sourceView.presentationSnapshot.rootAction;
  assert.equal(rootAction?.action, "STRATAGEM", "a real counter-Negation Steal decision retains a proven public root");
  assert.deepEqual(rootAction, targetView.presentationSnapshot.rootAction, "the public Steal root is viewer-equal");
  assert.equal(sourceView.presentationV2.interactionScene?.stage, "SETTLEMENT");
  assert.equal(sourceView.presentationV2.interactionScene?.decisionActorId, hostPlayer.id);
  assert.deepEqual(sourceView.currentAction.targetCardSelection, {
    targetId: alicePlayer.id,
    eligibleKeys: ["hand:0", spear.id],
  });
  assert.equal(JSON.stringify(sourceView.presentationSnapshot).includes(hiddenHandCard.id), false);
  assert.equal(JSON.stringify(targetView.presentationSnapshot).includes(hiddenHandCard.id), false);
  assert.equal(targetView.currentAction.targetCardSelection, undefined, "observers do not receive private Steal choices");
  const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  const rootEvent = sourceView.timeline.find((event) => event.id === rootAction?.rootEventId);
  assert.equal(rootEvent?.card?.id, pending.heldCards[0].id, "the root binds to the exact held Steal play");
  assert.equal(JSON.stringify(rootAction).includes(pending.heldCards[0].id), false, "physical card IDs stay internal");
  const rootInput = {
    pending,
    currentAction: sourceView.currentAction,
    actionRevision: sourceView.actionRevision,
    timeline: sourceView.timeline,
    causalEnvelope: sourceView.causalEnvelope,
  };
  assert.equal(projectPresentationV2({ ...rootInput, pending: { ...pending, heldCards: pending.heldCards.filter((held) => held.kind !== "Steal") } }).rootAction, null, "the exact root card must remain held through response settlement");
  assert.equal(projectPresentationV2({ ...rootInput, pending: { ...pending, targetId: hostPlayer.id } }).rootAction, null, "a mismatched target fails closed");
  assert.equal(projectPresentationV2({ ...rootInput, timeline: sourceView.timeline.filter((event) => event.id !== rootAction.rootEventId) }).rootAction, null, "a missing exact public play event fails closed");
  const mismatchedSnapshot = composePresentationSnapshot({
    presentationV2: { ...sourceView.presentationV2, rootAction: { ...rootAction, targetId: hostPlayer.id } },
    currentAction: sourceView.currentAction,
    actionRevision: sourceView.actionRevision,
    viewerId: hostPlayer.id,
  });
  assert.equal(mismatchedSnapshot.rootAction, null, "snapshot validation rejects a root target that conflicts with the proven scene");
  const obtained = await requestAndSettle("choose_target_card", { code: game.code, token: host.token, targetCardZone: "equipment", targetCardId: spear.id });
  assert.equal(obtained.status, 200); assert.equal(obtained.data.room.phase, "play"); assert.ok(obtained.data.room.myHand.some((held) => held.id === spear.id));
  assert.equal(obtained.data.room.players.find((player) => player.id === alicePlayer.id).equipmentCards.length, 0);
  assert.equal(obtained.data.room.log.some((entry) => /no valid card left/.test(entry)), false);
  assert.deepEqual(discardIds(game.code).slice(-3), ["steal-post-negation", "negation-cancel-steal", "negation-restore-steal"]);
});

test("committed Steal exposes a root-linked public settlement without revealing the acquired Hand identity", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [sourceMember, targetMember, observerMember, fourthMember] = game.members;
  const [source, target] = game.room.players;
  const otherHiddenCard = card("Dodge", "steal-settlement-other-private-hand-card", "♣", "4");
  const hiddenCard = card("Peach", "steal-settlement-private-hand-card");
  const stealCard = card("Steal", "steal-settlement-root-card");
  setHand(source.id, [stealCard], 4, 4);
  setHand(target.id, [otherHiddenCard, hiddenCard], 4, 4);
  for (const player of game.room.players.slice(2)) setHand(player.id, [], 4, 4);
  setTurn(game.code, source.seat);

  const opened = await requestAndSettle("play_card", { code: game.code, token: sourceMember.token, cardId: stealCard.id, targetId: target.id });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const pendingView = (await state(game.code, sourceMember.token)).data;
  const pendingTargetView = (await state(game.code, targetMember.token)).data;
  const root = pendingView.presentationSnapshot.rootAction;
  const rootEvent = pendingView.timeline.find((event) => event.id === root.rootEventId);
  assert.equal(root?.cardKind, "Steal");
  assert.equal(typeof rootEvent?.resolutionId, "string");
  assert.equal(pendingView.privateStealResult, null, "the chosen Hand face is not available before a successful choice");
  assert.equal(pendingView.privateStealParticipantResult, null, "no participant result is projected before the committed choice");
  assert.equal(pendingTargetView.privateStealParticipantResult, null, "the former owner receives no result before settlement");
  const committed = await requestAndSettle("choose_target_card", { code: game.code, token: sourceMember.token, targetCardZone: "hand", targetCardIndex: 1 });
  assert.equal(committed.status, 200, JSON.stringify(committed.data));

  const settledView = (await state(game.code, sourceMember.token)).data;
  const targetView = (await state(game.code, targetMember.token)).data;
  const observerView = (await state(game.code, observerMember.token)).data;
  const fourthView = (await state(game.code, fourthMember.token)).data;
  const settlementProof = settledView.presentationV2.stealSettlements[0];
  assert.equal(settledView.myHand.some((held) => held.id === hiddenCard.id), true, "the acquired physical card belongs to the Steal actor");
  assert.deepEqual(settledView.privateStealParticipantResult, {
    semantics: "PRIVATE_PROVEN",
    roomCode: game.code,
    viewerId: source.id,
    role: "TAKER",
    settlementEventId: settlementProof.eventId,
    rootEventId: root.rootEventId,
    rootResolutionId: rootEvent.resolutionId,
    sourceId: source.id,
    targetId: target.id,
    sourceZone: "hand",
    physicalCardId: hiddenCard.id,
    committedAt: settledView.privateStealParticipantResult.committedAt,
    eligibleUntil: settledView.privateStealParticipantResult.committedAt + 12_000,
    transferId: settledView.privateStealParticipantResult.transferId,
    card: hiddenCard,
  }, "the taker receives a normalized private result for the exact transferred card");
  assert.equal(Number.isInteger(settledView.privateStealParticipantResult.committedAt), true);
  assert.equal(typeof settledView.privateStealParticipantResult.transferId, "string");
  assert.deepEqual(targetView.privateStealParticipantResult, {
    semantics: "PRIVATE_PROVEN",
    roomCode: game.code,
    viewerId: target.id,
    role: "FORMER_OWNER",
    settlementEventId: settlementProof.eventId,
    rootEventId: root.rootEventId,
    rootResolutionId: rootEvent.resolutionId,
    sourceId: source.id,
    targetId: target.id,
    sourceZone: "hand",
    physicalCardId: hiddenCard.id,
    committedAt: targetView.privateStealParticipantResult.committedAt,
    eligibleUntil: targetView.privateStealParticipantResult.committedAt + 12_000,
    card: hiddenCard,
  }, "the former owner receives the same exact card as a private loss result, not a gain");
  assert.equal(targetView.privateStealParticipantResult.committedAt, settledView.privateStealParticipantResult.committedAt);
  assert.equal(targetView.privateStealParticipantResult.eligibleUntil, settledView.privateStealParticipantResult.eligibleUntil);
  assert.equal(targetView.timeline.some((event) => event.action === "private_loss"), false, "private loss proof is projected only through the normalized viewer result");
  assert.deepEqual(settledView.privateStealResult, {
    semantics: "PRIVATE_PROVEN",
    roomCode: game.code,
    eventId: settledView.presentationV2.stealSettlements[0].eventId,
    rootEventId: root.rootEventId,
    rootResolutionId: rootEvent.resolutionId,
    sourceId: source.id,
    targetId: target.id,
    sourceZone: "hand",
    card: hiddenCard,
  }, "the authenticated Steal actor receives the exact committed Hand card bound to the settlement");
  const privateArrival = settledView.timeline.find((event) => event.type === "card" && event.privateHandTransfer?.cardId === hiddenCard.id);
  assert.equal(privateArrival?.privateHandTransfer?.sourceZone, "hand");
  assert.equal(privateArrival?.privateHandTransfer?.sourcePlayerId, target.id);
  assert.equal(privateArrival?.privateHandTransfer?.recipientId, source.id);
  assert.equal(targetView.timeline.some((event) => event.privateHandTransfer), false);
  assert.equal(observerView.timeline.some((event) => event.privateHandTransfer), false);
  assert.equal(targetView.privateStealResult, null, "the victim receives no private Steal result face");
  assert.equal(observerView.privateStealResult, null, "other viewers receive no private Steal result face");
  assert.equal(observerView.privateStealParticipantResult, null, "unrelated viewers receive no private Steal result face");
  assert.equal(fourthView.privateStealParticipantResult, null, "a fourth viewer receives no private Steal result face");
  assert.equal(JSON.stringify(targetView).includes(hiddenCard.id), true, "the former owner privately receives the exact committed loss result");
  assert.equal(targetView.privateStealResult, null, "the former owner does not receive the taker's legacy gain result");
  assert.equal(JSON.stringify(observerView).includes(hiddenCard.id), false, "observer response omits the stolen card identity");
  assert.equal(JSON.stringify(fourthView).includes(hiddenCard.id), false, "the fourth viewer response omits the stolen card identity");
  assert.equal(settledView.players.find((player) => player.id === target.id).handCount, 1, "the victim retains the other concealed Hand card");
  assert.deepEqual(settledView.presentationV2.stealSettlements, [{
    semantics: "PROVEN",
    eventId: settledView.timeline.find((event) => event.publicStealSettlement)?.id,
    rootEventId: root.rootEventId,
    rootResolutionId: rootEvent.resolutionId,
    sourceId: source.id,
    targetId: target.id,
    outcome: "STEAL_RESOLVED",
    sourceZone: "hand",
    affectedCardOwnerId: target.id,
    destinationZone: "hand",
    destinationOwnerId: source.id,
  }]);
  const settlement = settledView.presentationV2.stealSettlements[0];
  const settlementEvent = settledView.timeline.find((event) => event.id === settlement.eventId);
  assert.equal(settlementEvent?.type, "message");
  assert.equal(settlementEvent?.resolutionId, settlement.rootResolutionId);
  assert.equal(settlementEvent?.importance, "essential");
  assert.equal(settlementEvent?.finalResult, true);
  assert.deepEqual(settlementEvent?.publicStealSettlement, {
    semantics: "PROVEN", rootEventId: root.rootEventId, rootResolutionId: rootEvent.resolutionId,
    sourceId: source.id, targetId: target.id, outcome: "STEAL_RESOLVED",
    sourceZone: "hand", affectedCardOwnerId: target.id, destinationZone: "hand", destinationOwnerId: source.id,
  });
  assert.deepEqual(settledView.presentationSnapshot.stealSettlements, settledView.presentationV2.stealSettlements);
  assert.deepEqual(buildPresentationClientView(settledView.presentationSnapshot, source.id).stealSettlements, settledView.presentationV2.stealSettlements);
  assert.deepEqual(observerView.presentationSnapshot.stealSettlements, settledView.presentationSnapshot.stealSettlements, "the public result is viewer-equal");
  assert.equal(observerView.currentAction.targetCardSelection, undefined);
  assert.equal(JSON.stringify(settlement).includes(hiddenCard.id), false);
  assert.equal(JSON.stringify(settlementEvent.publicStealSettlement).includes(hiddenCard.id), false);
  assert.equal(JSON.stringify(observerView.timeline).includes(hiddenCard.id), false, "the public result does not reveal the acquired card");
  assert.equal(JSON.stringify(observerView.presentationSnapshot).includes(hiddenCard.id), false);
  assert.deepEqual(observerView.presentationV2, fourthView.presentationV2, "public presentation remains identical for all observers");

  const repeatedTakerPoll = (await state(game.code, sourceMember.token)).data;
  const repeatedOwnerPoll = (await state(game.code, targetMember.token)).data;
  assert.deepEqual(repeatedTakerPoll.privateStealParticipantResult, settledView.privateStealParticipantResult, "rapid polling preserves one stable scoped proof");
  assert.deepEqual(repeatedOwnerPoll.privateStealParticipantResult, targetView.privateStealParticipantResult, "rapid polling preserves the former owner's matching proof");

  const storedLog = JSON.parse(query(`SELECT log_json FROM rooms WHERE code=${quote(game.code)}`));
  const duplicateProof = storedLog.find((entry) => entry.startsWith("@card:") && JSON.parse(entry.slice(6)).privateStealParticipantResult?.role === "FORMER_OWNER");
  assert.ok(duplicateProof, "the committed log retains one former-owner proof");
  const duplicateEvent = { ...JSON.parse(duplicateProof.slice(6)), id: "duplicate-private-steal-loss-proof" };
  sql(`UPDATE rooms SET log_json=${quote(JSON.stringify([...storedLog, `@card:${JSON.stringify(duplicateEvent)}`]))} WHERE code=${quote(game.code)}`);
  assert.equal((await state(game.code, sourceMember.token)).data.privateStealParticipantResult, null, "duplicate participant proofs fail closed for the taker");
  assert.equal((await state(game.code, targetMember.token)).data.privateStealParticipantResult, null, "duplicate participant proofs fail closed for the former owner");
  sql(`UPDATE rooms SET log_json=${quote(JSON.stringify(storedLog))} WHERE code=${quote(game.code)}`);
  const expiredLog = storedLog.map((entry) => {
    if (!entry.startsWith("@card:")) return entry;
    const event = JSON.parse(entry.slice(6));
    if (event.privateStealParticipantResult?.settlementEventId !== settlementProof.eventId) return entry;
    event.privateStealParticipantResult.eligibleUntil = event.privateStealParticipantResult.committedAt;
    return `@card:${JSON.stringify(event)}`;
  });
  sql(`UPDATE rooms SET log_json=${quote(JSON.stringify(expiredLog))} WHERE code=${quote(game.code)}`);
  assert.equal((await state(game.code, sourceMember.token)).data.privateStealParticipantResult, null, "an expired first-presentation window fails closed after refresh or replay");
  assert.equal((await state(game.code, targetMember.token)).data.privateStealParticipantResult, null, "the former owner cannot replay an expired result");

  const settledInput = { pending: null, currentAction: settledView.currentAction, actionRevision: settledView.actionRevision, timeline: settledView.timeline, causalEnvelope: settledView.causalEnvelope };
  assert.deepEqual(projectPresentationV2({ ...settledInput, timeline: [...settledView.timeline, settlementEvent] }).stealSettlements, [], "duplicate settlement event IDs fail closed");
  assert.deepEqual(projectPresentationV2({ ...settledInput, timeline: settledView.timeline.filter((event) => event.id !== root.rootEventId) }).stealSettlements, [], "a missing exact Steal root fails closed");
  assert.deepEqual(projectPresentationV2({ ...settledInput, timeline: settledView.timeline.map((event) => event.id === settlement.eventId ? { ...event, resolutionId: "unrelated-resolution" } : event) }).stealSettlements, [], "a mismatched root resolution fails closed");
  assert.deepEqual(projectPresentationV2({ ...settledInput, timeline: settledView.timeline.map((event) => event.id === settlement.eventId ? { ...event, publicStealSettlement: { ...event.publicStealSettlement, rootEventId: "missing-root" } } : event) }).stealSettlements, [], "a mismatched root link fails closed");
});

test("Steal and Burning Bridges publish committed outcomes and one shared H4 owner for Hand, Equipment, and Judgement", { timeout: 120_000 }, async () => {
  const cases = [
    { effect: "Steal", kind: "Steal", zone: "hand" },
    { effect: "Steal", kind: "Steal", zone: "equipment" },
    { effect: "Steal", kind: "Steal", zone: "judgement" },
    { effect: "Dismantle", kind: "Dismantle", zone: "hand" },
    { effect: "Dismantle", kind: "Dismantle", zone: "equipment" },
    { effect: "Dismantle", kind: "Dismantle", zone: "judgement" },
  ];
  for (const { effect, kind, zone } of cases) {
    const suffix = `movement-${effect.toLowerCase()}-${zone}`;
    const game = await createHumanGame();
    const [sourceMember, targetMember, ...observerMembers] = game.members;
    const [source, target] = game.room.players;
    const rootCard = card(kind, `${suffix}-root`);
    const handCard = card("Peach", `${suffix}-hidden-hand`, "♥");
    const equipmentCard = card("ZhugeCrossbow", `${suffix}-weapon`, "♦");
    const judgementCard = card("Lightning", `${suffix}-judgement`, "♣");
    setHand(source.id, [rootCard], 4, 4);
    setHand(target.id, [handCard], 4, 4);
    for (const player of game.room.players.slice(2)) setHand(player.id, [], 4, 4);
    setEquipment(target.id, { weapon: equipmentCard });
    setJudgement(target.id, [judgementCard]);
    setTurn(game.code, source.seat);

    const opened = await requestAndSettle("play_card", { code: game.code, token: sourceMember.token, cardId: rootCard.id, targetId: target.id });
    assert.equal(opened.status, 200, `${effect}/${zone} root: ${JSON.stringify(opened.data)}`);
    const pendingViews = await Promise.all(game.members.map((member) => state(game.code, member.token)));
    for (const { data: view } of pendingViews) {
      assert.deepEqual(view.pendingTargetCard, { kind: "target_card", sourceId: source.id, actorId: source.id, targetId: target.id, cardKind: kind });
      assert.equal(view.currentAction.targetCardSelection !== undefined, view.meId === source.id, "only the actor receives legal target-card keys");
      const publicPayload = JSON.stringify({
        pendingTargetCard: view.pendingTargetCard,
        presentationV2: view.presentationV2,
        presentationSnapshot: view.presentationSnapshot,
        timeline: view.timeline,
        log: view.log,
        players: view.players,
      });
      assert.equal(publicPayload.includes(handCard.id), false, "the hidden Hand identity stays private before commitment");
    }
    const actorView = pendingViews[0].data;
    const sourceZoneCard = zone === "hand" ? handCard : zone === "equipment" ? equipmentCard : judgementCard;
    assert.ok(actorView.currentAction.targetCardSelection.eligibleKeys.includes(zone === "hand" ? "hand:0" : sourceZoneCard.id));

    const choice = zone === "hand"
      ? { targetCardZone: "hand", targetCardIndex: 0 }
      : { targetCardZone: zone, targetCardId: sourceZoneCard.id };
    const snapshot = () => query(`SELECT json_array(r.phase,r.pending_json,r.discard_json,r.log_json,
      a.hand_json,b.hand_json,b.equipment_json,b.judgement_json) FROM rooms r
      JOIN players a ON a.id=${quote(source.id)} JOIN players b ON b.id=${quote(target.id)} WHERE r.code=${quote(game.code)}`);
    const before = snapshot();
    const selection = {
      code: game.code, token: sourceMember.token, ...choice,
      context: { actionRevision: actorView.actionRevision, meId: source.id, actorId: source.id, phase: "response", pendingKind: "target_card" },
    };
    sql(`CREATE TRIGGER interrupted_target_selection BEFORE UPDATE ON players
      WHEN OLD.id=${quote(target.id)} AND (NEW.hand_json IS NOT OLD.hand_json OR NEW.equipment_json IS NOT OLD.equipment_json OR NEW.judgement_json IS NOT OLD.judgement_json)
      BEGIN SELECT RAISE(ABORT, 'injected target-card interruption'); END;`);
    try {
      const failed = await fetch(`${baseUrl}/api/rooms`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "choose_target_card", ...selection }) });
      assert.equal(failed.status, 500);
      await failed.body?.cancel();
      assert.equal(snapshot(), before, `${effect}/${zone}: a failed settlement leaves the exact decision and all cards unchanged`);
      const retryView = (await state(game.code, sourceMember.token)).data;
      assert.equal(retryView.actionRevision, actorView.actionRevision);
      assert.deepEqual(retryView.currentAction.legalActions, ["choose_target_card"]);
    } finally {
      sql("DROP TRIGGER interrupted_target_selection");
    }
    const results = await Promise.all([request("choose_target_card", selection), request("choose_target_card", selection)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409], `${effect}/${zone}: only one competing retry commits`);
    const settledViews = await Promise.all(game.members.map((member) => state(game.code, member.token)));
    const sourceView = settledViews[0].data;
    const settlements = effect === "Steal" ? sourceView.presentationV2.stealSettlements : sourceView.presentationV2.dismantleSettlements;
    assert.equal(settlements.length, 1, `${effect}/${zone} has exactly one public settlement`);
    const proof = settlements[0];
    assert.deepEqual({ sourceZone: proof.sourceZone, affectedCardOwnerId: proof.affectedCardOwnerId, destinationZone: proof.destinationZone, destinationOwnerId: proof.destinationOwnerId }, {
      sourceZone: zone,
      affectedCardOwnerId: zone === "judgement" ? null : target.id,
      destinationZone: effect === "Steal" ? "hand" : "discard",
      destinationOwnerId: effect === "Steal" ? source.id : null,
    });
    const faceIsPublic = effect === "Dismantle" || zone !== "hand";
    assert.equal(Object.hasOwn(proof, "affectedCardFace"), faceIsPublic, "only a public source or committed face-up discard carries a CardFace");
    if (faceIsPublic) assert.deepEqual(proof.affectedCardFace, sourceZoneCard);
    else assert.equal(JSON.stringify(proof).includes(handCard.id), false, "Hand Steal proof never identifies its acquired card");

    const settlementEvent = sourceView.timeline.find((event) => event.id === proof.eventId);
    assert.ok(settlementEvent);
    const { eventId: settlementEventId, ...proofOnEvent } = proof;
    assert.equal(settlementEvent.id, settlementEventId);
    assert.deepEqual(effect === "Steal" ? settlementEvent.publicStealSettlement : settlementEvent.publicDismantleSettlement, proofOnEvent);
    if (effect === "Dismantle") {
      const canonicalFor = (view) => normalizePublicDiscardSettlements({
        timeline: view.timeline,
        publicCardEffects: view.presentationV2.publicCardEffects,
        dismantleSettlements: view.presentationV2.dismantleSettlements,
        publicEventFacts: [
          ...(view.presentationSnapshot.publicEventFacts ?? []),
          ...(view.presentationSnapshot.retainedPublicEventFacts ?? []),
        ],
      }).filter((entry) => entry.eventId === settlementEvent.id);
      const canonical = canonicalFor(sourceView);
      assert.equal(canonical.length, 1, `${zone} Burning Bridges has one canonical settlement owner`);
      assert.equal(canonical[0].presentation, zone === "judgement" ? "excluded" : "eligible",
        `${zone} source preserves the already-read Judgement exclusion`);
      if (zone !== "judgement") {
        const copy = publicDiscardSettlementCopy({ settlement: canonical[0], players: sourceView.players });
        const face = copy?.cards?.[0];
        assert.equal(face?.id, sourceZoneCard.id, `${zone} discard copy keeps the exact physical card`);
        assert.equal(copy?.headline,
          `${source.name} used [Burning Bridges] to discard ${target.name}’s [${face?.rank}${face?.suit} ${face?.name}].`,
          `${zone} H4 copy names the real card and both players`);
      }
      for (const { data: viewer } of settledViews) {
        assert.deepEqual(canonicalFor(viewer), canonical, `${zone} canonical proof is identical for every viewer`);
      }
    }
    const h4 = assertPublicOutcomeHasH4Owner(sourceView, settlementEvent.id);
    const sourceLabel = effect === "Dismantle" ? "Burning Bridges" : "Steal";
    const fromZone = zone === "hand" ? "HAND" : zone === "equipment" ? "EQUIPMENT" : "JUDGEMENT";
    assert.equal(h4.fact.label, sourceLabel);
    assert.deepEqual(h4.fact.committedOutcome.changes, effect === "Steal" ? [{
      kind: "CARD_TRANSFERRED", fromPlayerId: target.id, toPlayerId: source.id,
      amount: 1, fromZone, toZone: "HAND",
    }] : [{
      kind: "CARD_DISCARDED", playerId: target.id, amount: 1, fromZone, toZone: "DISCARD",
    }], `${effect}/${zone} H4 reports the actual public zone change without a card identity`);
    assert.equal(h4.narration.headline, effect === "Steal"
      ? `${source.name} [Steal]: ${source.name} received 1 card from ${target.name}.`
      : `${target.name} [Burning Bridges]: ${target.name} discarded 1 card.`,
    `${effect}/${zone} H4 uses shared copy for the verified settlement result`);
    assert.equal(JSON.stringify(h4.fact.committedOutcome).includes(sourceZoneCard.id), false,
      `${effect}/${zone} committed outcome contains no physical card identity`);
    for (const { data: view } of settledViews) {
      const viewerSettlements = effect === "Steal" ? view.presentationV2.stealSettlements : view.presentationV2.dismantleSettlements;
      assert.deepEqual(viewerSettlements, settlements, `${effect}/${zone} proof is identical for every authenticated viewer`);
      assert.deepEqual(effect === "Steal" ? view.presentationSnapshot.stealSettlements : view.presentationSnapshot.dismantleSettlements, settlements);
      const viewerH4Fact = [
        ...(view.presentationSnapshot.publicEventFacts ?? []),
        ...(view.presentationSnapshot.retainedPublicEventFacts ?? []),
      ].find((fact) => fact.eventId === settlementEvent.id);
      assert.deepEqual(viewerH4Fact?.committedOutcome, h4.fact.committedOutcome,
        `${effect}/${zone} public H4 result is identical for every viewer`);
      assert.equal(view.currentAction.targetCardSelection, undefined);
      assert.equal(view.pendingTargetCard, null);
      const publicPayload = JSON.stringify({
        pendingTargetCard: view.pendingTargetCard,
        presentationV2: view.presentationV2,
        presentationSnapshot: view.presentationSnapshot,
        log: view.log,
        players: view.players,
      });
      assert.equal(publicPayload.includes(handCard.id), effect === "Dismantle" && zone === "hand", "only committed Dismantle-to-Discard may reveal a Hand card face");
      const privateArrivals = view.timeline.filter((event) => event.type === "card" && event.privateHandTransfer);
      assert.equal(privateArrivals.length, effect === "Steal" && view.meId === source.id ? 1 : 0,
        `${effect}/${zone} arrival receipt is private to the Steal recipient`);
      if (privateArrivals.length) {
        assert.equal(privateArrivals[0].privateHandTransfer.sourceZone, zone);
        assert.equal(privateArrivals[0].privateHandTransfer.sourcePlayerId, target.id);
      }
    }

    const sourceAfter = sourceView.players.find((player) => player.id === source.id);
    const targetAfter = sourceView.players.find((player) => player.id === target.id);
    const sourcePrivateHand = sourceView.myHand;
    assert.equal(sourceAfter.handCount, effect === "Steal" ? 1 : 0, "the source Hand changes once only for Steal");
    assert.equal(targetAfter.handCount, zone === "hand" ? 0 : 1, "the target Hand changes only when Hand was selected");
    assert.equal(sourcePrivateHand.some((item) => item.id === sourceZoneCard.id), effect === "Steal");
    assert.equal(targetAfter.equipmentCards.some((item) => item.id === equipmentCard.id), !(zone === "equipment"));
    assert.equal(targetAfter.judgementCards.some((item) => item.id === judgementCard.id), !(zone === "judgement"));
    assert.equal(discardIds(game.code).filter((id) => id === sourceZoneCard.id).length, effect === "Dismantle" ? 1 : 0);
    const locatedCount = Number(query(`SELECT
      (SELECT COUNT(*) FROM players, json_each(players.hand_json) WHERE players.room_id=(SELECT id FROM rooms WHERE code=${quote(game.code)}) AND json_extract(json_each.value,'$.id')=${quote(sourceZoneCard.id)}) +
      (SELECT COUNT(*) FROM players, json_each(players.equipment_json) WHERE players.room_id=(SELECT id FROM rooms WHERE code=${quote(game.code)}) AND json_extract(json_each.value,'$.id')=${quote(sourceZoneCard.id)}) +
      (SELECT COUNT(*) FROM players, json_each(players.judgement_json) WHERE players.room_id=(SELECT id FROM rooms WHERE code=${quote(game.code)}) AND json_extract(json_each.value,'$.id')=${quote(sourceZoneCard.id)}) +
      (SELECT COUNT(*) FROM rooms, json_each(rooms.discard_json) WHERE rooms.code=${quote(game.code)} AND json_extract(json_each.value,'$.id')=${quote(sourceZoneCard.id)})`));
    assert.equal(locatedCount, 1, `${effect}/${zone} moves one physical card exactly once`);
    for (const member of observerMembers) {
      const replayed = (await state(game.code, member.token)).data;
      assert.equal(replayed.presentationSnapshot[effect === "Steal" ? "stealSettlements" : "dismantleSettlements"][0].rootEventId, proof.rootEventId);
      assert.ok(replayed.timeline.some((event) => event.id === proof.rootEventId), "the original root event remains in the public replay timeline");
    }
  }
});

test("target-card CurrentAction projects anonymous eligible positions only to its actor and omits stale targets", { timeout: 60_000 }, async () => {
  async function openTargetCardPending(suffix, { withPublicCards = false } = {}) {
    const game = await createHumanGame();
    const [sourceMember, targetMember] = game.members;
    const source = game.room.players.find((player) => player.name === "Host");
    const target = game.room.players.find((player) => player.name === "Alice");
    assert.ok(source && target);
    const material = card("Dismantle", `target-projection-${suffix}`);
    const hidden = [card("Peach", `target-projection-hidden-a-${suffix}`), card("Dodge", `target-projection-hidden-b-${suffix}`)].slice(0, withPublicCards ? 2 : 1);
    const weapon = withPublicCards ? card("SerpentSpear", `target-projection-weapon-${suffix}`) : null;
    const judgement = withPublicCards ? card("Lightning", `target-projection-judgement-${suffix}`) : null;
    setHand(source.id, [material], 4, 4);
    setHand(target.id, hidden, 4, 4);
    for (const player of game.room.players.filter((candidate) => candidate.id !== source.id && candidate.id !== target.id)) setHand(player.id, [], 4, 4);
    setEquipment(target.id, weapon ? { weapon } : {});
    setJudgement(target.id, judgement ? [judgement] : []);
    setTurn(game.code, source.seat);

    const opened = await requestAndSettle("play_card", { code: game.code, token: sourceMember.token, cardId: material.id, targetId: target.id });
    assert.equal(opened.status, 200, JSON.stringify(opened.data));
    assert.equal(opened.data.room.pendingTargetCard?.targetId, target.id);
    return { game, sourceMember, targetMember, source, target, hidden, weapon, judgement };
  }

  const populated = await openTargetCardPending("populated", { withPublicCards: true });
  const actorView = (await state(populated.game.code, populated.sourceMember.token)).data;
  assert.equal(actorView.currentAction.kind, "target_card");
  assert.deepEqual(actorView.currentAction.legalActions, ["choose_target_card"]);
  assert.deepEqual(actorView.currentAction.targetCardSelection, {
    targetId: populated.target.id,
    eligibleKeys: ["hand:0", "hand:1", populated.weapon.id, populated.judgement.id],
  });
  const actorActionJson = JSON.stringify(actorView.currentAction);
  assert.equal(actorActionJson.includes(populated.hidden[0].id), false, "hand eligibility never includes concealed card identities");
  assert.equal(actorActionJson.includes(populated.hidden[1].id), false, "all concealed identities stay private");

  const dismantleScene = actorView.presentationV2.interactionScene;
  assert.equal(dismantleScene?.semantics, "PROVEN");
  assert.equal(dismantleScene?.stage, "SETTLEMENT");
  assert.equal(dismantleScene?.sourceId, populated.source.id);
  assert.deepEqual(dismantleScene?.targetIds, [populated.target.id]);
  assert.equal(dismantleScene?.decisionActorId, populated.source.id);
  const storedPending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(populated.game.code)}`));
  const publicDismantlePlays = actorView.timeline.filter((event) => event.type === "card" && event.action === "play" && event.card?.kind === "Dismantle");
  assert.equal(publicDismantlePlays.length, 1);
  const rootAction = actorView.presentationSnapshot.rootAction;
  assert.deepEqual(rootAction, {
    semantics: "PROVEN",
    interactionId: dismantleScene.interactionId,
    rootFrameId: dismantleScene.rootFrameId,
    activeFrameId: dismantleScene.activeFrameId,
    checkpointId: dismantleScene.checkpointId,
    presentationRevision: dismantleScene.presentationRevision,
    rootEventId: publicDismantlePlays[0].id,
    action: "STRATAGEM",
    sourceId: populated.source.id,
    targetId: populated.target.id,
    cardKind: "Dismantle",
  }, "the public Dismantle root binds the active choice to its exact public play event");
  assert.equal(publicDismantlePlays[0].card.id, storedPending.heldCards[0].id, "the server-held Dismantle matches the exact public play event");
  assert.equal(JSON.stringify(rootAction).includes("target-projection-populated"), false, "the root contract omits the physical-card ID");

  const rootInput = {
    pending: storedPending,
    currentAction: actorView.currentAction,
    actionRevision: actorView.actionRevision,
    timeline: actorView.timeline,
    causalEnvelope: actorView.causalEnvelope,
  };
  assert.equal(projectPresentationV2({ ...rootInput, pending: { ...storedPending, heldCards: [] } }).rootAction, null, "missing held-card linkage fails closed");
  assert.equal(projectPresentationV2({ ...rootInput, pending: { ...storedPending, targetId: populated.source.id } }).rootAction, null, "pending and causal target disagreement fails closed");
  assert.equal(projectPresentationV2({ ...rootInput, timeline: actorView.timeline.filter((event) => event.id !== rootAction.rootEventId) }).rootAction, null, "a missing exact public play event fails closed");
  const mismatchedSnapshot = composePresentationSnapshot({
    presentationV2: { ...actorView.presentationV2, rootAction: { ...rootAction, targetId: populated.source.id } },
    currentAction: actorView.currentAction,
    actionRevision: actorView.actionRevision,
    viewerId: populated.source.id,
  });
  assert.equal(mismatchedSnapshot.rootAction, null, "snapshot validation rejects a root target that conflicts with the proven scene");

  const observerView = (await state(populated.game.code, populated.targetMember.token)).data;
  assert.deepEqual(observerView.presentationSnapshot.rootAction, rootAction, "the graph proof is public and viewer-equal");
  assert.deepEqual(observerView.presentationV2.interactionScene, dismantleScene);
  assert.equal(Object.hasOwn(observerView.currentAction, "targetCardSelection"), false, "non-actors do not receive target-card eligibility");
  assert.equal(JSON.stringify(observerView.currentAction).includes("hand:0"), false);
  assert.equal(JSON.stringify(observerView.currentAction).includes(populated.hidden[0].id), false);

  const submitted = await requestAndSettle("choose_target_card", { code: populated.game.code, token: populated.sourceMember.token, targetCardZone: "hand", targetCardIndex: 1 });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.data));
  assert.ok(discardIds(populated.game.code).includes(populated.hidden[1].id), "the existing zone/index payload remains authoritative");
  const settledView = (await state(populated.game.code, populated.sourceMember.token)).data;
  assert.deepEqual(settledView.presentationV2.dismantleSettlements, [{
    semantics: "PROVEN",
    eventId: settledView.timeline.find((event) => event.publicDismantleSettlement)?.id,
    rootEventId: rootAction.rootEventId,
    rootResolutionId: publicDismantlePlays[0].resolutionId,
    rootInteractionId: rootAction.interactionId,
    rootFrameId: rootAction.rootFrameId,
    rootPhysicalCard: publicDismantlePlays[0].card,
    resultingCardKind: "Dismantle",
    sourceId: populated.source.id,
    targetId: populated.target.id,
    outcome: "DISMANTLE_RESOLVED",
    sourceZone: "hand",
    affectedCardOwnerId: populated.target.id,
    destinationZone: "discard",
    destinationOwnerId: null,
    affectedCardFace: populated.hidden[1],
  }], "the committed target-card choice carries a server-owned result linked to its exact Dismantle root");
  const dismantleSettlement = settledView.presentationV2.dismantleSettlements[0];
  const settlementEvent = settledView.timeline.find((event) => event.id === dismantleSettlement.eventId);
  assert.ok(settlementEvent, "settlement proof points to one persisted timeline event");
  assert.equal(settlementEvent?.resolutionId, dismantleSettlement.rootResolutionId);
  assert.equal(settlementEvent?.finalResult, true);
  assert.equal(settlementEvent?.importance, "essential");
  assert.deepEqual(settlementEvent?.publicDismantleSettlement, {
    semantics: "PROVEN",
    rootEventId: dismantleSettlement.rootEventId,
    rootResolutionId: dismantleSettlement.rootResolutionId,
    rootInteractionId: dismantleSettlement.rootInteractionId,
    rootFrameId: dismantleSettlement.rootFrameId,
    rootPhysicalCard: dismantleSettlement.rootPhysicalCard,
    resultingCardKind: dismantleSettlement.resultingCardKind,
    sourceId: dismantleSettlement.sourceId,
    targetId: dismantleSettlement.targetId,
    outcome: "DISMANTLE_RESOLVED",
    sourceZone: "hand",
    affectedCardOwnerId: populated.target.id,
    destinationZone: "discard",
    destinationOwnerId: null,
    affectedCardFace: populated.hidden[1],
  });
  assert.equal(dismantleSettlement.affectedCardFace.id, populated.hidden[1].id, "the committed face-up discard is linked to its real card identity");
  assert.deepEqual(settledView.presentationSnapshot.dismantleSettlements, settledView.presentationV2.dismantleSettlements);
  assert.deepEqual(buildPresentationClientView(settledView.presentationSnapshot, populated.source.id).dismantleSettlements, settledView.presentationV2.dismantleSettlements);
  const settledObserver = (await state(populated.game.code, populated.targetMember.token)).data;
  assert.deepEqual(settledObserver.presentationSnapshot.dismantleSettlements, settledView.presentationSnapshot.dismantleSettlements, "settlement proof is public and viewer-equal");
  assert.equal(settledObserver.presentationSnapshot.dismantleSettlements[0].affectedCardFace.id, populated.hidden[1].id, "the discarded identity is public to every observer after commitment");
  assert.equal(settlementEvent?.card?.id, populated.hidden[1].id, "the selected card becomes visible only through the ordinary public discard event");

  const settledInput = { pending: null, currentAction: settledView.currentAction, actionRevision: settledView.actionRevision, timeline: settledView.timeline, causalEnvelope: settledView.causalEnvelope };
  assert.deepEqual(projectPresentationV2({ ...settledInput, timeline: [...settledView.timeline, settlementEvent] }).dismantleSettlements, [], "duplicate settlement event IDs fail closed");
  assert.deepEqual(projectPresentationV2({ ...settledInput, timeline: settledView.timeline.filter((event) => event.id !== rootAction.rootEventId) }).dismantleSettlements, [], "a missing exact Dismantle root event fails closed");
  assert.deepEqual(projectPresentationV2({ ...settledInput, timeline: settledView.timeline.map((event) => event.id === dismantleSettlement.eventId ? { ...event, resolutionId: "unrelated-resolution" } : event) }).dismantleSettlements, [], "a mismatched root resolution fails closed");
  assert.deepEqual(projectPresentationV2({ ...settledInput, timeline: settledView.timeline.map((event) => event.id === dismantleSettlement.eventId ? { ...event, publicDismantleSettlement: { ...event.publicDismantleSettlement, rootEventId: "missing-root" } } : event) }).dismantleSettlements, [], "a mismatched root link fails closed");
  const legacyNaturalSettlement = projectPresentationV2({ ...settledInput, timeline: settledView.timeline.map((event) => {
    if (event.id !== dismantleSettlement.eventId) return event;
    const { rootInteractionId: _rootInteractionId, rootFrameId: _rootFrameId, rootPhysicalCard: _rootPhysicalCard, resultingCardKind: _resultingCardKind, ...legacyProof } = event.publicDismantleSettlement;
    return { ...event, publicDismantleSettlement: legacyProof };
  }) }).dismantleSettlements;
  assert.equal(legacyNaturalSettlement.length, 1, "legacy natural Dismantle history remains projectable without the conversion root contract");

  const emptied = await openTargetCardPending("empty");
  setHand(emptied.target.id, [], 4, 4);
  const emptyView = (await state(emptied.game.code, emptied.sourceMember.token)).data;
  assert.equal(emptyView.currentAction.targetCardSelection, undefined, "an empty live target has no selectable-object projection");
  assert.deepEqual(emptyView.currentAction.legalActions, ["choose_target_card"], "the existing pending action remains unchanged");
  const emptySubmission = await request("choose_target_card", { code: emptied.game.code, token: emptied.sourceMember.token, targetCardZone: "hand", targetCardIndex: 0 });
  assert.equal(emptySubmission.status, 400, "server revalidation rejects a position after the Hand becomes empty");

  const stale = await openTargetCardPending("stale");
  sql(`UPDATE players SET alive=0, hp=0 WHERE id=${quote(stale.target.id)}`);
  const staleView = (await state(stale.game.code, stale.sourceMember.token)).data;
  assert.equal(staleView.currentAction.targetCardSelection, undefined, "a defeated target has no selectable-object projection");
  const staleSubmission = await request("choose_target_card", { code: stale.game.code, token: stale.sourceMember.token, targetCardZone: "hand", targetCardIndex: 0 });
  assert.equal(staleSubmission.status, 409, "server revalidation rejects a defeated target");
});

test("Lu Xun's Modesty blocks only Steal and Overindulgence", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host] = game.members;
  const source = game.room.players.find((player) => player.name === "Host");
  const luXun = game.room.players.find((player) => player.name === "Alice");
  const other = game.room.players.find((player) => player.name === "Carol");
  assert.ok(source && luXun && other);
  sql(`UPDATE players SET hero='lu-xun' WHERE id=${quote(luXun.id)}`);
  sql(`UPDATE rooms SET discard_json='[]' WHERE code=${quote(game.code)}`);

  const steal = card("Steal", "modesty-blocked");
  setHand(source.id, [steal], 4, 4); setHand(luXun.id, [card("Peach", "modesty-lu-card")], 3, 3); setTurn(game.code, source.seat);
  const blockedSteal = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: steal.id, targetId: luXun.id });
  assert.equal(blockedSteal.status, 409, JSON.stringify(blockedSteal.data));
  const blockedStealState = await state(game.code, host.token);
  assert.deepEqual(blockedStealState.data.myHand.map((held) => held.id), [steal.id], "Modesty rejects Steal before it leaves the source hand");
  assert.equal(discardIds(game.code).includes(steal.id), false, "a blocked Steal is not discarded");
  assert.equal(blockedStealState.data.pending, null, "a blocked Steal does not open a Negation decision");
  assert.equal(blockedStealState.data.phase, "play");

  const otherSteal = card("Steal", "modesty-other");
  setHand(source.id, [otherSteal], 4, 4); setHand(other.id, [card("Peach", "modesty-other-card")], 4, 4); setTurn(game.code, source.seat);
  const allowedOtherSteal = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: otherSteal.id, targetId: other.id });
  assert.equal(allowedOtherSteal.status, 200, JSON.stringify(allowedOtherSteal.data));
  assert.equal(allowedOtherSteal.data.room.pendingTargetCard.targetId, other.id, "other heroes remain valid Steal targets");

  const overindulgence = card("Overindulgence", "modesty-blocked");
  setHand(source.id, [overindulgence], 4, 4); setJudgement(luXun.id, []); setTurn(game.code, source.seat);
  const blockedOverindulgence = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: overindulgence.id, targetId: luXun.id });
  assert.equal(blockedOverindulgence.status, 409, JSON.stringify(blockedOverindulgence.data));
  const blockedOverindulgenceState = await state(game.code, host.token);
  assert.deepEqual(blockedOverindulgenceState.data.myHand.map((held) => held.id), [overindulgence.id], "Modesty rejects Overindulgence before it leaves the source hand");
  assert.equal(discardIds(game.code).includes(overindulgence.id), false, "a blocked Overindulgence is not discarded");
  assert.deepEqual(blockedOverindulgenceState.data.players.find((player) => player.id === luXun.id).judgementCards, [], "a blocked Overindulgence does not modify the Judgement Zone");
  assert.equal(blockedOverindulgenceState.data.pending, null, "a blocked Overindulgence does not open a Negation decision");

  const allowedOverindulgence = card("Overindulgence", "modesty-other");
  setHand(source.id, [allowedOverindulgence], 4, 4); setJudgement(other.id, []); setTurn(game.code, source.seat);
  const allowedOtherOverindulgence = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: allowedOverindulgence.id, targetId: other.id });
  assert.equal(allowedOtherOverindulgence.status, 200, JSON.stringify(allowedOtherOverindulgence.data));
  assert.deepEqual(allowedOtherOverindulgence.data.room.players.find((player) => player.id === other.id).judgementCards.map((delayed) => delayed.id), [allowedOverindulgence.id], "other heroes remain valid Overindulgence targets");

  const duel = card("Duel", "modesty-duel");
  setHand(source.id, [duel], 4, 4); setHand(luXun.id, [card("Attack", "modesty-duel-response")], 3, 3); setTurn(game.code, source.seat);
  const allowedDuel = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: duel.id, targetId: luXun.id });
  assert.equal(allowedDuel.status, 200, JSON.stringify(allowedDuel.data));
  assert.equal(allowedDuel.data.room.pendingDuel.targetId, luXun.id, "Modesty does not affect Duel");

  const burningBridges = card("Dismantle", "modesty-burning-bridges");
  setHand(source.id, [burningBridges], 4, 4); setHand(luXun.id, [card("Peach", "modesty-burning-target")], 3, 3); setTurn(game.code, source.seat);
  const allowedBurningBridges = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: burningBridges.id, targetId: luXun.id });
  assert.equal(allowedBurningBridges.status, 200, JSON.stringify(allowedBurningBridges.data));
  assert.equal(allowedBurningBridges.data.room.pendingTargetCard.targetId, luXun.id, "Modesty does not affect Burning Bridges");
});

test("Lu Xun's Second Wind is a private once-per-loss continuation", { timeout: 60_000 }, async () => {
  const acceptedGame = await createHumanGame();
  const acceptedLu = acceptedGame.room.players[1];
  const acceptedTarget = acceptedGame.room.players[2];
  sql(`UPDATE players SET hero='lu-xun' WHERE id=${quote(acceptedLu.id)}`);
  const acceptedAttack = card("Attack", "second-wind-play");
  setHand(acceptedLu.id, [acceptedAttack], 3, 3); setHand(acceptedTarget.id, [], 4, 4); setDeck(acceptedGame.code, [card("Peach", "second-wind-draw")]); setTurn(acceptedGame.code, acceptedLu.seat);
  const played = await requestAndSettle("play_card", { code: acceptedGame.code, token: acceptedGame.members[1].token, cardId: acceptedAttack.id, targetId: acceptedTarget.id });
  assert.equal(played.status, 200, JSON.stringify(played.data));
  assert.equal(played.data.room.currentAction.kind, "trigger", "losing the last card offers Second Wind");
  assert.equal(played.data.room.currentAction.actorId, acceptedLu.id);
  assert.equal(played.data.room.currentAction.triggerOptions[0].effectId, "lu_xun_second_wind");
  assert.deepEqual((await state(acceptedGame.code, acceptedGame.members[2].token)).data.currentAction.triggerOptions, [], "Second Wind remains private to Lu Xun");
  const accepted = await requestAndSettle("trigger", { code: acceptedGame.code, token: acceptedGame.members[1].token, providerId: "lu_xun_second_wind" });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  assert.deepEqual(accepted.data.room.myHand.map((held) => held.id), ["peach-second-wind-draw"], "accepting draws exactly one card");
  assert.equal(accepted.data.room.currentAction.kind, "turn", "the completed trigger resumes normal play");

  const declinedGame = await createHumanGame();
  const declinedLu = declinedGame.room.players[1]; const declinedTarget = declinedGame.room.players[2];
  sql(`UPDATE players SET hero='lu-xun' WHERE id=${quote(declinedLu.id)}`);
  const declinedAttack = card("Attack", "second-wind-decline");
  setHand(declinedLu.id, [declinedAttack], 3, 3); setHand(declinedTarget.id, [], 4, 4); setDeck(declinedGame.code, [card("Peach", "second-wind-unused")]); setTurn(declinedGame.code, declinedLu.seat);
  const declinedPlay = await requestAndSettle("play_card", { code: declinedGame.code, token: declinedGame.members[1].token, cardId: declinedAttack.id, targetId: declinedTarget.id });
  assert.equal(declinedPlay.data.room.currentAction.triggerOptions[0].effectId, "lu_xun_second_wind");
  const declined = await requestAndSettle("decline_trigger", { code: declinedGame.code, token: declinedGame.members[1].token });
  assert.equal(declined.status, 200, JSON.stringify(declined.data)); assert.equal(declined.data.room.myHand.length, 0, "declining draws none"); assert.ok(["play", "play-struck"].includes(declined.data.room.phase), "declining resumes the interrupted continuation");

  const responseGame = await createHumanGame();
  const responseSource = responseGame.room.players[0]; const responseLu = responseGame.room.players[1];
  sql(`UPDATE players SET hero='lu-xun' WHERE id=${quote(responseLu.id)}`);
  const responseAttack = card("Attack", "second-wind-response-attack"); const responseDodge = card("Dodge", "second-wind-response-dodge");
  setHand(responseSource.id, [responseAttack], 4, 4); setHand(responseLu.id, [responseDodge], 3, 3); setTurn(responseGame.code, responseSource.seat);
  const responseOpened = await requestAndSettle("play_card", { code: responseGame.code, token: responseGame.members[0].token, cardId: responseAttack.id, targetId: responseLu.id });
  assert.equal(responseOpened.status, 200, JSON.stringify(responseOpened.data));
  const responseBlocked = await requestAndSettle("respond", { code: responseGame.code, token: responseGame.members[1].token, providerId: "card", cardId: responseDodge.id });
  assert.equal(responseBlocked.status, 200, JSON.stringify(responseBlocked.data)); assert.equal(responseBlocked.data.room.currentAction.triggerOptions[0].effectId, "lu_xun_second_wind", "a last card used as a response also triggers Second Wind");

  const discardGame = await createHumanGame(); const discardLu = discardGame.room.players[1];
  sql(`UPDATE players SET hero='lu-xun' WHERE id=${quote(discardLu.id)}`);
  const discardCards = [card("Peach", "second-wind-discard-a"), card("Dodge", "second-wind-discard-b")];
  setHand(discardLu.id, discardCards, 0, 3); setTurn(discardGame.code, discardLu.seat, "discard");
  const discarded = await requestAndSettle("discard_cards", { code: discardGame.code, token: discardGame.members[1].token, cardIds: discardCards.map((held) => held.id) });
  assert.equal(discarded.status, 200, JSON.stringify(discarded.data)); assert.equal(discarded.data.room.currentAction.triggerOptions.length, 1, "losing multiple cards together opens one Second Wind decision");
  const discardedDecline = await requestAndSettle("decline_trigger", { code: discardGame.code, token: discardGame.members[1].token });
  assert.equal(discardedDecline.status, 200, JSON.stringify(discardedDecline.data));
  assert.equal(discardedDecline.data.room.phase, "resolving", "declining Second Wind completes the end-turn trigger before the public handoff");
  assert.equal(discardedDecline.data.room.publicDiscardHandoff?.cardCount, 2);
  assert.equal(discardedDecline.data.room.currentAction.kind, "none", "the next turn stays unavailable while the committed Discard is presented");
  assert.deepEqual(discardedDecline.data.room.currentAction.legalActions, []);
  const nextSeatMember = discardGame.members[2];
  const earlyNextDraw = await request("draw", { code: discardGame.code, token: nextSeatMember.token });
  assert.equal(earlyNextDraw.status, 409, "the next seat cannot act before the Discard handoff deadline");
  sql(`UPDATE rooms SET pending_json=json_set(pending_json,'$.deadline',${Date.now() - 1}) WHERE code=${quote(discardGame.code)} AND json_extract(pending_json,'$.kind')='discard_turn_handoff'`);
  for (const token of ["", "invalid-discard-handoff-member"]) {
    const observer = (await state(discardGame.code, token)).data;
    assert.equal(observer.phase, "resolving", "a non-member read does not advance the expired handoff");
    assert.equal(observer.currentAction.kind, "none");
    assert.deepEqual(observer.currentAction.legalActions, []);
  }
  const afterHandoff = (await state(discardGame.code, nextSeatMember.token)).data;
  assert.equal(afterHandoff.currentAction.kind, "turn", "the authenticated next-seat read resumes the turn after the deadline");
  assert.equal(afterHandoff.currentAction.actorId, discardGame.room.players[2].id);
  const resumedDraw = await request("draw", { code: discardGame.code, token: nextSeatMember.token });
  assert.equal(resumedDraw.status, 200, JSON.stringify(resumedDraw.data));

  const removedGame = await createHumanGame(); const removedSource = removedGame.room.players[0]; const removedLu = removedGame.room.players[1];
  sql(`UPDATE players SET hero='lu-xun' WHERE id=${quote(removedLu.id)}`);
  const dismantle = card("Dismantle", "second-wind-removed"); const removedCard = card("Peach", "second-wind-removed-target");
  setHand(removedSource.id, [dismantle], 4, 4); setHand(removedLu.id, [removedCard], 3, 3); setTurn(removedGame.code, removedSource.seat);
  const dismantled = await requestAndSettle("play_card", { code: removedGame.code, token: removedGame.members[0].token, cardId: dismantle.id, targetId: removedLu.id });
  assert.equal(dismantled.status, 200, JSON.stringify(dismantled.data));
  const removed = await requestAndSettle("choose_target_card", { code: removedGame.code, token: removedGame.members[0].token, targetCardZone: "hand", targetCardIndex: 0 });
  assert.equal(removed.status, 200, JSON.stringify(removed.data)); assert.equal(removed.data.room.currentAction.actorId, removedLu.id, "removing Lu Xun's last card opens his private trigger");
  assert.deepEqual(removed.data.room.currentAction.triggerOptions, [], "the trigger remains private from the removing player");
  const removedLuView = await state(removedGame.code, removedGame.members[1].token);
  assert.equal(removedLuView.data.currentAction.triggerOptions[0].effectId, "lu_xun_second_wind");
});

test("Negation cancels an AOE for one target and the card continues in seat order", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice, bob, carol] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice"); const bobPlayer = game.room.players.find((player) => player.name === "Bob"); const carolPlayer = game.room.players.find((player) => player.name === "Carol");
  assert.ok(hostPlayer && alicePlayer && bobPlayer && carolPlayer);

  for (const { kind, requiredKind } of [{ kind: "BarbarianInvasion", requiredKind: "Attack" }, { kind: "RainingArrows", requiredKind: "Dodge" }]) {
    setHand(hostPlayer.id, [card(kind, "per-target")], 5, 5);
    setHand(alicePlayer.id, [card("Negation", `${kind}-alice`)], 4, 4);
    setHand(bobPlayer.id, [card(requiredKind, `${kind}-bob`)], 4, 4);
    setHand(carolPlayer.id, [card(requiredKind, `${kind}-carol`)], 4, 4);
    setTurn(game.code, hostPlayer.seat);
    sql(`UPDATE rooms SET discard_json='[]' WHERE code=${quote(game.code)}`);

    const opened = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: `${kind.toLowerCase()}-per-target`, preserveResponse: true });
    assert.equal(opened.status, 200); assert.equal(opened.data.room.pendingNegation.effectTargetId, alicePlayer.id); assert.equal(opened.data.room.actionPlayerId, null);
    assert.deepEqual(discardIds(game.code), [], `${kind} stays staged while Alice decides whether to Negate`);
    const aliceNegates = await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: `negation-${kind}-alice` });
    assert.equal(aliceNegates.status, 200); assert.equal(aliceNegates.data.room.pendingNegation, null, "an empty counter round is skipped without prompting the source");
    assert.equal(aliceNegates.data.room.currentAction.actorId, bobPlayer.id, `${kind} moves to Bob's target response`);
    assert.equal(aliceNegates.data.room.pendingGroup.requiredKind, requiredKind);
    assert.equal(aliceNegates.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4);

    const bobResponse = await requestAndSettle("respond", { code: game.code, token: bob.token, cardId: `${requiredKind.toLowerCase()}-${kind}-bob` });
    assert.equal(bobResponse.status, 200); assert.equal(bobResponse.data.room.currentAction.actorId, carolPlayer.id, `${kind} continues to Carol after Bob responds`);
    assert.deepEqual(discardIds(game.code), [], `${kind}, Negation, and Bob's response remain staged`);
    const finished = await requestAndSettle("respond", { code: game.code, token: carol.token, cardId: `${requiredKind.toLowerCase()}-${kind}-carol` });
    assert.equal(finished.status, 200); assert.equal(finished.data.room.phase, "play"); assert.equal(finished.data.room.pendingGroup, null);
    assert.ok(finished.data.room.log.some((entry) => new RegExp(`${kind === "BarbarianInvasion" ? "Barbarian Invasion" : "Raining Arrows"}'s effect on Alice is cancelled`).test(entry)));
    assert.deepEqual(discardIds(game.code), [`${kind.toLowerCase()}-per-target`, `negation-${kind}-alice`, `${requiredKind.toLowerCase()}-${kind}-bob`, `${requiredKind.toLowerCase()}-${kind}-carol`], "the complete AOE sequence enters discard once, in play order");
  }
});

test("Luoshen repeats real Judgements before delayed-card Judgements and preserves card destinations", { timeout: 30_000 }, async () => {
  async function beginZhenTurn(deck, judgement = [], simaHand = []) {
    const created = await createTestGame();
    const { token, room } = created.data;
    const code = room.code;
    const zhen = room.players.find((player) => player.seat === 3);
    assert.ok(zhen, "host test flow exposes a deterministic Player4 seat for the Luoshen fixture");
    sql(`UPDATE players SET hero='zhen-ji', hp=3, max_hp=3, hero_options_json='[]' WHERE id=${quote(zhen.id)}`);
    const previous = room.players.find((player) => player.seat === (zhen.seat + 3) % room.players.length);
    assert.ok(previous);
    for (const player of room.players) setHand(player.id, [], player.hp ?? 3, player.maxHp ?? 3);
    const sima = room.players.find((player) => player.hero === "simayi");
    assert.ok(sima, "host test flow exposes Sima Yi in Player2 for Guicai coverage");
    setHand(sima.id, simaHand, 3, 3);
    setHand(zhen.id, [], 3, 3);
    setJudgement(zhen.id, judgement);
    setDeck(code, deck);
    setTurn(code, previous.seat);
    const ended = await requestAndSettle("end_turn", { code, token });
    assert.equal(ended.status, 200, JSON.stringify(ended.data));
    return { code, token, zhen, sima, room: ended.data.room };
  }

  const sevenSpades = { ...card("Attack", "luoshen-seven"), suit: "♠", rank: "7" };
  const fourClubs = { ...card("Dodge", "luoshen-four"), suit: "♣", rank: "4" };
  const queenHearts = { ...card("Peach", "luoshen-queen"), suit: "♥", rank: "Q" };
  const jackClubs = { ...card("Duel", "overindulgence-next"), suit: "♣", rank: "J" };
  const drawOne = card("Attack", "draw-one", "♠");
  const drawTwo = card("Dodge", "draw-two", "♥");
  const overindulgence = card("Overindulgence", "zhen-zone", "♠");
  const sequence = await beginZhenTurn([sevenSpades, fourClubs, queenHearts, jackClubs, drawOne, drawTwo], [overindulgence]);
  assert.equal(sequence.room.phase, "response");
  assert.equal(sequence.room.currentAction.kind, "trigger");
  assert.equal(sequence.room.currentAction.triggerEvent, "turn_start");
  assert.deepEqual(sequence.room.currentAction.triggerOptions.map((option) => option.label), ["Godess of Luo River"]);

  const first = await requestAndSettle("trigger", { code: sequence.code, token: sequence.token, providerId: "zhen_ji_luoshen" });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.room.phase, "response");
  const luoshenRoot = first.data.room.causalEnvelope;
  assert.ok(luoshenRoot, "the first Luo River Judgement creates an authoritative root");
  assert.deepEqual(first.data.room.myHand.map((held) => held.id), [sevenSpades.id]);
  const firstArrival = first.data.room.timeline.find((event) => event.type === "card" && event.privateHandTransfer?.cardId === sevenSpades.id);
  assert.equal(firstArrival?.privateHandTransfer?.sourceZone, "judgement");
  assert.equal(firstArrival?.privateHandTransfer?.recipientId, sequence.zhen.id);
  assert.equal(firstArrival?.privateHandTransfer?.rootResolutionId, luoshenRoot.resolutionId);
  const otherViewer = (await state(sequence.code, sequence.token, false, sequence.sima.id)).data;
  assert.equal(otherViewer.timeline.some((event) => event.privateHandTransfer?.cardId === sevenSpades.id), false, "the private arrival receipt is owner-only even though the judgement face was public");
  assert.equal(first.data.room.currentAction.triggerEvent, "turn_start");
  assert.equal(first.data.room.deckCount, 5);

  const second = await requestAndSettle("trigger", { code: sequence.code, token: sequence.token, providerId: "zhen_ji_luoshen" });
  assert.equal(second.status, 200, JSON.stringify(second.data));
  assert.equal(second.data.room.causalEnvelope.interactionId, luoshenRoot.interactionId, "repeated Luo River Judgements stay in one Interaction");
  assert.equal(second.data.room.causalEnvelope.activeFrameId, luoshenRoot.activeFrameId, "repeated Luo River Judgements stay in one Frame");
  assert.deepEqual(second.data.room.myHand.map((held) => held.id), [sevenSpades.id, fourClubs.id]);
  assert.equal(second.data.room.currentAction.triggerEvent, "turn_start");
  assert.equal(second.data.room.deckCount, 4);

  const third = await requestAndSettle("trigger", { code: sequence.code, token: sequence.token, providerId: "zhen_ji_luoshen" });
  assert.equal(third.status, 200, JSON.stringify(third.data));
  assert.equal(third.data.room.phase, "draw");
  assert.equal(third.data.room.causalEnvelope, null, "the Luo River Interaction clears when the loop ends");
  assert.equal(third.data.room.pending, null);
  assert.deepEqual(third.data.room.myHand.map((held) => held.id), [sevenSpades.id, fourClubs.id]);
  assert.deepEqual(discardIds(sequence.code), [queenHearts.id]);
  assert.ok(third.data.room.players.find((player) => player.id === sequence.zhen.id).judgementCards.some((held) => held.id === overindulgence.id));
  assert.equal(third.data.room.currentAction.kind, "turn");
  assert.equal(third.data.room.currentAction.triggerEvent, undefined, "Luoshen is not offered again merely because the phase starts with draw");

  const delayed = await requestAndSettle("draw", { code: sequence.code, token: sequence.token });
  assert.equal(delayed.status, 200, JSON.stringify(delayed.data));
  assert.equal(delayed.data.room.phase, "discard", "the next card is a new Overindulgence Judgement and skips Play");
  assert.equal(discardIds(sequence.code).filter((id) => id === jackClubs.id).length, 1, "the delayed Judgement consumes the next card exactly once");
  assert.equal(discardIds(sequence.code).filter((id) => id === queenHearts.id).length, 1, "the red Luoshen card is discarded exactly once");
  assert.equal(discardIds(sequence.code).filter((id) => id === overindulgence.id).length, 1, "the delayed card is discarded exactly once");
  assert.equal(discardIds(sequence.code).filter((id) => id === sevenSpades.id).length, 0);
  assert.equal(discardIds(sequence.code).filter((id) => id === fourClubs.id).length, 0);

  const declinedImmediately = await beginZhenTurn([queenHearts], [overindulgence]);
  const declined = await requestAndSettle("decline_trigger", { code: declinedImmediately.code, token: declinedImmediately.token });
  assert.equal(declined.status, 200, JSON.stringify(declined.data));
  assert.equal(declined.data.room.phase, "draw");
  assert.equal(declined.data.room.pending, null);
  assert.equal((await state(declinedImmediately.code, declinedImmediately.token)).data.currentAction.triggerEvent, undefined);

  const blackThenDecline = await beginZhenTurn([sevenSpades, queenHearts], [overindulgence]);
  const accepted = await requestAndSettle("trigger", { code: blackThenDecline.code, token: blackThenDecline.token, providerId: "zhen_ji_luoshen" });
  assert.deepEqual(accepted.data.room.myHand.map((held) => held.id), [sevenSpades.id]);
  const stopped = await requestAndSettle("decline_trigger", { code: blackThenDecline.code, token: blackThenDecline.token });
  assert.equal(stopped.status, 200, JSON.stringify(stopped.data));
  assert.equal(stopped.data.room.phase, "draw");
  assert.deepEqual(stopped.data.room.myHand.map((held) => held.id), [sevenSpades.id]);

  const redFirst = await beginZhenTurn([queenHearts, sevenSpades]);
  const red = await requestAndSettle("trigger", { code: redFirst.code, token: redFirst.token, providerId: "zhen_ji_luoshen" });
  assert.equal(red.status, 200, JSON.stringify(red.data));
  assert.equal(red.data.room.phase, "draw");
  assert.deepEqual(discardIds(redFirst.code), [queenHearts.id]);

  const replacementBlack = { ...card("Attack", "guicai-black"), suit: "♠", rank: "7" };
  const originalRed = { ...card("Peach", "guicai-original-red"), suit: "♥", rank: "Q" };
  const redToBlack = await beginZhenTurn([originalRed], [], [replacementBlack]);
  const redStart = await requestAndSettle("trigger", { code: redToBlack.code, token: redToBlack.token, providerId: "zhen_ji_luoshen" });
  assert.equal(redStart.data.room.currentAction.triggerEvent, "judgement_revealed");
  assert.equal(redStart.data.room.actionPlayerId, redToBlack.sima.id, "Guicai moves perspective to Sima Yi");
  assert.deepEqual(redStart.data.room.currentAction.triggerOptions[0].selection.eligibleCardIds, [replacementBlack.id]);
  const redReplaced = await requestAndSettle("trigger", { code: redToBlack.code, token: redToBlack.token, providerId: "sima_yi_guicai", cardId: replacementBlack.id });
  assert.equal(redReplaced.status, 200, JSON.stringify(redReplaced.data));
  assert.equal(redReplaced.data.room.currentAction.triggerEvent, "turn_start", "black final Luoshen result continues the sequence");
  assert.deepEqual(redReplaced.data.room.myHand.map((held) => held.id), [replacementBlack.id]);
  assert.equal(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(redToBlack.sima.id)}`), "0", "Guicai consumes the replacement from Sima Yi's hand");
  assert.ok(discardIds(redToBlack.code).includes(originalRed.id), "the original red reveal is discarded");
  assert.ok(redReplaced.data.room.log.some((entry) => entry.includes("Sima Yi replaces the Judgement card with 7♠ using Necromancy.")));
  assert.equal((await requestAndSettle("decline_trigger", { code: redToBlack.code, token: redToBlack.token })).data.room.phase, "draw");

  const replacementRed = { ...card("Peach", "guicai-red"), suit: "♥", rank: "Q" };
  const originalBlack = { ...card("Attack", "guicai-original-black"), suit: "♠", rank: "7" };
  const blackToRed = await beginZhenTurn([originalBlack], [], [replacementRed]);
  await requestAndSettle("trigger", { code: blackToRed.code, token: blackToRed.token, providerId: "zhen_ji_luoshen" });
  const blackRevealed = await state(blackToRed.code, blackToRed.token);
  assert.equal(blackRevealed.data.currentAction.triggerEvent, "judgement_revealed");
  const blackReplaced = await requestAndSettle("trigger", { code: blackToRed.code, token: blackToRed.token, providerId: "sima_yi_guicai", cardId: replacementRed.id });
  assert.equal(blackReplaced.status, 200, JSON.stringify(blackReplaced.data));
  assert.equal(blackReplaced.data.room.phase, "draw", "red final Luoshen result ends the sequence");
  assert.deepEqual(blackReplaced.data.room.players.find((player) => player.id === blackToRed.zhen.id).handCards, []);
  assert.ok(discardIds(blackToRed.code).includes(originalBlack.id));
  assert.ok(discardIds(blackToRed.code).includes(replacementRed.id));

  const declinedOriginal = { ...card("Attack", "guicai-declined-original"), suit: "♣", rank: "8" };
  const declinedReplacement = { ...card("Peach", "guicai-declined-replacement"), suit: "♥", rank: "Q" };
  const declinedGuicai = await beginZhenTurn([declinedOriginal], [], [declinedReplacement]);
  await requestAndSettle("trigger", { code: declinedGuicai.code, token: declinedGuicai.token, providerId: "zhen_ji_luoshen" });
  const declinedReplacementWindow = await requestAndSettle("decline_trigger", { code: declinedGuicai.code, token: declinedGuicai.token });
  assert.equal(declinedReplacementWindow.status, 200, JSON.stringify(declinedReplacementWindow.data));
  assert.deepEqual(declinedReplacementWindow.data.room.myHand.map((held) => held.id), [declinedOriginal.id], "declining Guicai keeps the revealed card final");
  assert.equal(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(declinedGuicai.sima.id)}`), "1");
  assert.equal(discardIds(declinedGuicai.code).includes(declinedOriginal.id), false);
  assert.equal((await requestAndSettle("decline_trigger", { code: declinedGuicai.code, token: declinedGuicai.token })).data.room.phase, "draw");
});

test("Overindulgence uses the Judgement Zone and skips only a failed target's Play Phase", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice] = game.members; const bob = game.members.find((member) => member.name === "Bob");
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice"); const bobPlayer = game.room.players.find((player) => player.name === "Bob");
  assert.ok(hostPlayer && alicePlayer && bobPlayer && bob);

  setHand(hostPlayer.id, [card("Overindulgence", "cancelled")], 5, 5); setHand(alicePlayer.id, [card("Negation", "overindulgence")], 4, 4); setTurn(game.code, hostPlayer.seat);
  const opened = await request("play_card", { code: game.code, token: host.token, cardId: "overindulgence-cancelled", targetId: alicePlayer.id });
  assert.equal(opened.status, 200); assert.equal(opened.data.room.pendingNegation.cardName, "Overindulgence"); assert.equal(opened.data.room.phase, "response");
  assert.equal(opened.data.room.discardTop.id, "overindulgence-cancelled", "the physical Overindulgence card is staged in discard while Negation is open");
  const rootWindowId = opened.data.room.currentAction.negationWindowId;
  await request("respond", { code: game.code, token: alice.token, providerId: "negation_card", cardId: "negation-overindulgence" });
  await advanceNegationWindow(game.code, host.token, rootWindowId);
  const counterWindowId = (await state(game.code, host.token)).data.currentAction.negationWindowId;
  assert.ok(counterWindowId);
  await advanceNegationWindow(game.code, host.token, counterWindowId);
  const cancelled = await state(game.code, host.token);
  assert.equal(cancelled.data.pendingNegation, null); assert.equal(cancelled.data.phase, "play");
  assert.deepEqual(cancelled.data.players.find((player) => player.id === alicePlayer.id).judgementCards, [], "Negation prevents initial Overindulgence placement");
  assert.deepEqual(discardIds(game.code).filter((id) => ["overindulgence-cancelled", "negation-overindulgence"].includes(id)).sort(), ["negation-overindulgence", "overindulgence-cancelled"]);

  setHand(hostPlayer.id, [card("Overindulgence", "placed")], 5, 5); setHand(alicePlayer.id, [], 4, 4); setJudgement(alicePlayer.id, []); setTurn(game.code, hostPlayer.seat);
  const placed = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "overindulgence-placed", targetId: alicePlayer.id });
  assert.equal(placed.status, 200, JSON.stringify(placed.data)); assert.equal(placed.data.room.phase, "play"); assert.equal(placed.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards[0].id, "overindulgence-placed");
  setHand(hostPlayer.id, [card("Overindulgence", "duplicate")], 5, 5); setTurn(game.code, hostPlayer.seat);
  assert.equal((await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "overindulgence-duplicate", targetId: alicePlayer.id })).status, 409, "a Judgement Zone cannot contain duplicate Overindulgence cards");

  setHand(alicePlayer.id, [], 4, 4); setTurn(game.code, alicePlayer.seat, "draw");
  const failedJudge = { ...card("Dodge", "failed-judge"), suit: "♠", rank: "7" }; const failedDraws = [card("Attack", "failed-draw-1"), card("Peach", "failed-draw-2")];
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([failedJudge, ...failedDraws]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const skipped = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(skipped.status, 200); assert.equal(skipped.data.room.phase, "discard"); assert.equal(skipped.data.drawnCards.length, 2); assert.deepEqual(skipped.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards, []);
  assert.ok(skipped.data.room.timeline.some((event) => event.type === "card" && event.action === "reveal" && event.card.id === "dodge-failed-judge"));
  assert.ok(skipped.data.room.log.some((entry) => /not a Heart, so the Play Phase is skipped/.test(entry)));

  const overOriginal = { ...card("Dodge", "guicai-over-original"), suit: "♣", rank: "8" };
  const overReplacement = { ...card("Peach", "guicai-over-replacement"), suit: "♥", rank: "Q" };
  sql(`UPDATE players SET hero='simayi' WHERE id=${quote(bobPlayer.id)}`);
  setHand(bobPlayer.id, [overReplacement], 4, 4); setEquipment(bobPlayer.id, { armor: card("EightTrigrams", "guicai-equipment") });
  setHand(alicePlayer.id, [], 4, 4); setJudgement(alicePlayer.id, [card("Overindulgence", "guicai-overindulgence")]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([overOriginal, card("Attack", "guicai-over-draw-1"), card("Dodge", "guicai-over-draw-2")] ))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const overWindow = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(overWindow.status, 200, JSON.stringify(overWindow.data));
  assert.equal(overWindow.data.room.currentAction.triggerEvent, "judgement_revealed");
  assert.equal(overWindow.data.room.actionPlayerId, bobPlayer.id);
  const overView = await state(game.code, bob.token);
  assert.deepEqual(overView.data.currentAction.triggerOptions[0].selection.eligibleCardIds, [overReplacement.id], "Guicai exposes only Sima Yi's hand cards, never equipment");
  const overReplaced = await requestAndSettle("trigger", { code: game.code, token: bob.token, providerId: "sima_yi_guicai", cardId: overReplacement.id });
  assert.equal(overReplaced.status, 200, JSON.stringify(overReplaced.data));
  assert.equal(overReplaced.data.room.phase, "play", "a Heart replacement changes Overindulgence to a successful result");
  assert.ok(overReplaced.data.room.log.some((entry) => /judges Q♥ for Overindulgence.*Heart result allows the Play Phase/.test(entry)));
  assert.ok(discardIds(game.code).includes(overOriginal.id)); assert.ok(discardIds(game.code).includes(overReplacement.id));

  const ended = await requestAndSettle("end_turn", { code: game.code, token: alice.token });
  assert.equal(ended.status, 200); assert.equal(ended.data.room.turnSeat, bobPlayer.seat);

  const heartDelayed = { ...card("Overindulgence", "heart"), suit: "♣", rank: "6" }; const heartJudge = { ...card("Dodge", "heart-judge"), suit: "♥", rank: "9" };
  setHand(alicePlayer.id, [], 4, 4); setJudgement(alicePlayer.id, [heartDelayed]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([heartJudge, card("Attack", "heart-draw-1"), card("Attack", "heart-draw-2")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const passed = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(passed.status, 200); assert.equal(passed.data.room.phase, "play"); assert.ok(passed.data.room.log.some((entry) => /Heart result allows the Play Phase/.test(entry)));

  const negatedAtJudgement = { ...card("Overindulgence", "judgement-negated"), suit: "♥", rank: "6" };
  setHand(alicePlayer.id, [card("Negation", "judgement-window")], 4, 4); setJudgement(alicePlayer.id, [negatedAtJudgement]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([card("Dodge", "unused-judgement"), card("Attack", "post-negation-draw-1"), card("Attack", "post-negation-draw-2")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const judgementWindow = await request("draw", { code: game.code, token: alice.token });
  assert.equal(judgementWindow.status, 200); assert.equal(judgementWindow.data.room.phase, "response"); assert.equal(judgementWindow.data.room.pendingNegation.cardName, "Overindulgence"); assert.equal(judgementWindow.data.room.actionPlayerId, null); assert.equal(judgementWindow.data.room.currentAction.actorId, alicePlayer.id);
  const judgementWindowId = judgementWindow.data.room.currentAction.negationWindowId;
  const judgementNegationRoot = judgementWindow.data.room.causalEnvelope;
  assert.ok(judgementNegationRoot, "delayed Judgement Negation has an authoritative root");
  assert.equal(judgementNegationRoot.frames[0].stage, "NEGATION");
  const persistedJudgementNegation = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal(persistedJudgementNegation.causal.interactionId, judgementNegationRoot.interactionId);
  assert.equal(persistedJudgementNegation.causal.frameId, judgementNegationRoot.activeFrameId);
  await request("respond", { code: game.code, token: alice.token, providerId: "negation_card", cardId: "negation-judgement-window" });
  await advanceNegationWindow(game.code, host.token, judgementWindowId);
  const judgementCounterWindowId = (await state(game.code, host.token)).data.currentAction.negationWindowId;
  assert.ok(judgementCounterWindowId);
  await advanceNegationWindow(game.code, host.token, judgementCounterWindowId);
  const judgementCancelled = await state(game.code, alice.token);
  assert.equal(judgementCancelled.data.phase, "draw"); assert.deepEqual(judgementCancelled.data.players.find((player) => player.id === alicePlayer.id).judgementCards, []);
  assert.equal(judgementCancelled.data.causalEnvelope, null, "successful Negation settles the completed delayed Judgement root");
  assert.equal(judgementCancelled.data.log.filter((entry) => /Overindulgence's effect on Alice is cancelled by Negation\./.test(entry)).length, 2, "each negated Overindulgence records one cancellation");
  const afterJudgementNegation = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(afterJudgementNegation.status, 200); assert.equal(afterJudgementNegation.data.room.phase, "play");
  const cancelledOverindulgenceCard = afterJudgementNegation.data.room.timeline.filter((event) => event.card?.id === "dodge-unused-judgement");
  assert.equal(cancelledOverindulgenceCard.some((event) => event.action === "reveal"), false, "Negation cancels the delayed effect before a judgement card is revealed");
  assert.equal(cancelledOverindulgenceCard.find((event) => event.privateHandTransfer)?.privateHandTransfer?.sourceZone, "deck", "the same card may arrive through the later ordinary Draw Phase");
  assert.ok(afterJudgementNegation.data.room.myHand.some((held) => held.id === "dodge-unused-judgement"));


});

test("committed Discard-phase cards normalize to one public physical HAND-to-Discard result for every viewer", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const owner = game.room.players[0];
  const committedCard = card("Peach", "m4-committed-hand-discard");
  const retainedCards = [card("Attack", "m4-retained-attack"), card("Dodge", "m4-retained-dodge")];
  setHand(owner.id, [committedCard, ...retainedCards], 2, 4);
  setTurn(game.code, owner.seat, "play");

  const ended = await requestAndSettle("end_turn", { code: game.code, token: game.members[0].token });
  assert.equal(ended.status, 200, JSON.stringify(ended.data));
  assert.equal(ended.data.room.phase, "discard");
  const discarded = await requestAndSettle("discard_cards", {
    code: game.code, token: game.members[0].token, cardIds: [committedCard.id],
  });
  assert.equal(discarded.status, 200, JSON.stringify(discarded.data));

  const ownerEvent = discarded.data.room.timeline.find((event) => event.type === "cards"
    && event.action === "discard" && event.cards.some((candidate) => candidate.id === committedCard.id));
  assert.ok(ownerEvent, "the server persisted the committed public physical discard");
  assert.equal(ownerEvent.actorId, owner.id);
  assert.ok(Number.isSafeInteger(ownerEvent.publicSequence));
  assert.deepEqual(ownerEvent.publicZoneTransitions, [{
    semantics: "PROVEN", visibility: "PUBLIC", eventId: ownerEvent.id,
    sourceEventId: ownerEvent.id, rootEventId: ownerEvent.id, physicalCardId: committedCard.id,
    from: { zone: "HAND", ownerId: owner.id }, to: { zone: "DISCARD", ownerId: null },
  }]);

  const observer = (await state(game.code, game.members[1].token)).data;
  const observerEvent = observer.timeline.find((event) => event.id === ownerEvent.id);
  assert.deepEqual(observerEvent?.publicZoneTransitions, ownerEvent.publicZoneTransitions,
    "public transition evidence is identical for every viewer");
  const canonicalFor = (view) => normalizePublicDiscardSettlements({
    timeline: view.timeline,
    publicCardEffects: view.presentationV2.publicCardEffects,
    dismantleSettlements: view.presentationV2.dismantleSettlements,
    publicEventFacts: view.presentationSnapshot.publicEventFacts,
  }).filter((settlement) => settlement.eventId === ownerEvent.id);
  const ownerSettlements = canonicalFor(discarded.data.room);
  const observerSettlements = canonicalFor(observer);
  assert.equal(ownerSettlements.length, 1, "one canonical settlement owns the committed physical discard");
  assert.equal(observerSettlements.length, 1, "the observer receives the same unique public settlement");
  assert.equal(ownerSettlements[0].presentation, "eligible");
  assert.deepEqual(ownerSettlements[0].materials.map(({ physicalCardId, ownerId, fromZone, toZone }) => ({ physicalCardId, ownerId, fromZone, toZone })), [{
    physicalCardId: committedCard.id, ownerId: owner.id, fromZone: "HAND", toZone: "DISCARD",
  }]);
  assert.deepEqual(observerSettlements[0], ownerSettlements[0],
    "all viewers normalize identical physical identity, source, order and zone proof");
  const ownerCopy = publicDiscardSettlementCopy({ settlement: ownerSettlements[0], players: discarded.data.room.players });
  const observerCopy = publicDiscardSettlementCopy({ settlement: observerSettlements[0], players: observer.players });
  assert.ok(ownerCopy);
  assert.equal(ownerCopy.cards?.[0]?.id, committedCard.id, "canonical copy retains the exact public physical card face");
  assert.match(ownerCopy.headline, /discarded 1 card/,
    "ordinary Discard Phase copy reports the committed discard count");
  assert.equal(observerCopy?.headline, ownerCopy.headline,
    "actor and observer receive identical shared discard copy");
});

test("delayed Judgement Negation and counter-Negation reuse one activation frame", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const alice = game.members.find((member) => member.name === "Alice");
  const [target, , bobPlayer] = game.room.players;
  const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  assert.ok(alice && alicePlayer && bobPlayer);
  const delayed = { ...card("Overindulgence", "judgement-counter-delayed"), suit: "♥", rank: "6" };
  const first = card("Negation", "judgement-counter-first");
  const second = card("Negation", "judgement-counter-second");
  const causalPending = () => JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  setHand(alicePlayer.id, [first], 4, 4);
  setHand(bobPlayer.id, [second], 4, 4);
  setJudgement(alicePlayer.id, [delayed]);
  setTurn(game.code, alicePlayer.seat, "draw");
  setDeck(game.code, [{ ...card("Dodge", "judgement-counter-judge"), suit: "♠", rank: "7" }]);

  const opened = await request("draw", { code: game.code, token: alice.token });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  assert.equal(opened.data.room.currentAction.actorId, alicePlayer.id);
  const root = opened.data.room.causalEnvelope;
  assert.ok(root);
  assert.equal(root.frames[0].stage, "NEGATION");
  assert.equal(root.checkpoint.stage, "NEGATION");
  assert.equal(causalPending().continuation.effect.kind, "judgement");
  assert.equal(causalPending().causal.interactionId, root.interactionId);
  assert.equal(causalPending().causal.frameId, root.activeFrameId);

  const firstResponse = await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: first.id, preserveResponse: true });
  assert.equal(firstResponse.status, 200, JSON.stringify(firstResponse.data));
  const firstWindowId = opened.data.room.currentAction.negationWindowId;
  await advanceNegationWindow(game.code, alice.token, firstWindowId);
  const counter = await state(game.code, game.members.find((member) => member.name === "Bob").token);
  assert.equal(counter.data.currentAction.actorId, bobPlayer.id);
  assert.equal(counter.data.causalEnvelope.interactionId, root.interactionId);
  assert.equal(counter.data.causalEnvelope.activeFrameId, root.activeFrameId);
  assert.equal(counter.data.causalEnvelope.frames[0].stage, "NEGATION");
  assert.notEqual(counter.data.causalEnvelope.checkpoint.checkpointId, root.checkpoint.checkpointId);
  assert.equal(causalPending().continuation.effect.kind, "judgement");
  assert.equal(causalPending().causal.interactionId, root.interactionId);
  assert.equal(causalPending().causal.frameId, root.activeFrameId);

  const secondWindowId = counter.data.currentAction.negationWindowId;
  await request("respond", { code: game.code, token: game.members.find((member) => member.name === "Bob").token, providerId: "negation_card", cardId: second.id });
  await advanceNegationWindow(game.code, alice.token, secondWindowId);
  const thirdWindowId = (await state(game.code, alice.token)).data.currentAction.negationWindowId;
  assert.ok(thirdWindowId);
  await advanceNegationWindow(game.code, alice.token, thirdWindowId);
  const settled = await state(game.code, alice.token);
  assert.equal(settled.data.causalEnvelope, null);
  assert.deepEqual(settled.data.presentationV2.stableBoundary, { kind: "REST", interactionId: null, checkpointId: null, presentationRevision: null, decisionActorId: null });
  assert.equal(settled.data.pending, null);
  assert.deepEqual(settled.data.players.find((player) => player.id === alicePlayer.id).judgementCards, []);
});

test("delayed placement settles before a later activation creates a fresh interaction", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice, bob] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host");
  const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  const bobPlayer = game.room.players.find((player) => player.name === "Bob");
  assert.ok(hostPlayer && alicePlayer && bobPlayer);
  const delayed = { ...card("Overindulgence", "placement-activation"), suit: "♣", rank: "6" };
  const placementNegation = card("Negation", "placement-window");
  setHand(hostPlayer.id, [delayed], 5, 5);
  setHand(alicePlayer.id, [placementNegation], 4, 4);
  setHand(bobPlayer.id, [], 4, 4);
  setTurn(game.code, hostPlayer.seat, "play");
  const placement = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: delayed.id, targetId: alicePlayer.id, preserveResponse: true });
  assert.equal(placement.status, 200, JSON.stringify(placement.data));
  const placementRoot = placement.data.room.causalEnvelope;
  assert.ok(placementRoot);
  assert.equal(placementRoot.frames[0].stage, "NEGATION");
  const placementPrompt = await state(game.code, alice.token);
  assert.equal(placementPrompt.data.currentAction.actorId, alicePlayer.id, JSON.stringify(placementPrompt.data));
  assert.equal(placementPrompt.data.pendingNegation.actorId, null);
  const placed = await requestAndSettle("decline_response", { code: game.code, token: alice.token });
  assert.equal(placed.status, 200, JSON.stringify(placed.data));
  assert.equal(placed.data.room.causalEnvelope, null);
  assert.deepEqual(placed.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards.map((card) => card.id), [delayed.id]);

  const activationNegation = card("Negation", "activation-window");
  setHand(alicePlayer.id, [], 4, 4);
  setHand(bobPlayer.id, [activationNegation], 4, 4);
  setTurn(game.code, alicePlayer.seat, "draw");
  setDeck(game.code, [{ ...card("Dodge", "placement-activation-judge"), suit: "♠", rank: "7" }]);
  const activation = await request("draw", { code: game.code, token: alice.token, preserveResponse: true });
  assert.equal(activation.status, 200, JSON.stringify(activation.data));
  const activationRoot = activation.data.room.causalEnvelope;
  assert.ok(activationRoot);
  assert.notEqual(activationRoot.interactionId, placementRoot.interactionId);
  assert.notEqual(activationRoot.activeFrameId, placementRoot.activeFrameId);
  assert.equal(activationRoot.frames[0].parentFrameId, null);
  assert.equal(activationRoot.frames[0].origin.originSourceId, alicePlayer.id);
  assert.equal(activationRoot.frames[0].origin.originEffect, "Overindulgence");
  assert.deepEqual(activationRoot.frames[0].origin.originalTargetIds, [alicePlayer.id]);
  assert.equal(activation.data.room.presentationV2.interactionScene?.semantics, "PROVEN");
  assert.equal(activation.data.room.presentationV2.interactionScene?.stage, activationRoot.frames[0].stage);
  assert.equal(activation.data.room.presentationV2.interactionScene?.interactionId, activationRoot.interactionId);
  assert.notEqual(activationRoot.interactionId, placementRoot.interactionId, "delayed placement and activation use fresh causal identity");
  const repeated = await state(game.code, alice.token);
  assert.equal(repeated.data.causalEnvelope.interactionId, activationRoot.interactionId);
  assert.equal(repeated.data.causalEnvelope.activeFrameId, activationRoot.activeFrameId);
  assert.deepEqual(repeated.data.presentationV2.interactionScene, activation.data.room.presentationV2.interactionScene);
  const settled = await requestAndSettle("decline_response", { code: game.code, token: bob.token });
  assert.equal(settled.status, 200, JSON.stringify(settled.data));
  assert.equal(settled.data.room.causalEnvelope, null);
});

test("delayed Judgement with no responders settles without a fake blocker checkpoint", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const alice = game.members.find((member) => member.name === "Alice");
  const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  assert.ok(alice && alicePlayer);
  const delayed = { ...card("Overindulgence", "no-responder"), suit: "♣", rank: "6" };
  setHand(alicePlayer.id, [], 4, 4);
  for (const player of game.room.players.filter((player) => player.id !== alicePlayer.id)) setHand(player.id, [], 4, 4);
  setJudgement(alicePlayer.id, [delayed]);
  setTurn(game.code, alicePlayer.seat, "draw");
  setDeck(game.code, [{ ...card("Dodge", "no-responder-judge"), suit: "♠", rank: "7" }]);
  const resolved = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(resolved.status, 200, JSON.stringify(resolved.data));
  assert.equal(resolved.data.room.pending, null);
  assert.equal(resolved.data.room.pendingNegation, null);
  assert.equal(resolved.data.room.causalEnvelope, null);
  assert.equal(query(`SELECT causal_envelope_json FROM rooms WHERE code=${quote(game.code)}`), "");
});

test("Lightning is placed on self, transfers after a miss, and deals 3 thunder damage on Spade 2-9", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice, bob] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice"); const bobPlayer = game.room.players.find((player) => player.name === "Bob");
  assert.ok(hostPlayer && alicePlayer && bobPlayer);

  for (const player of game.room.players) setHand(player.id, player.id === hostPlayer.id ? [card("Lightning", "placed")] : [], 5, 5);
  setTurn(game.code, hostPlayer.seat, "play");
  const placed = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "lightning-placed" });
  assert.equal(placed.status, 200); assert.equal(placed.data.room.phase, "play");
  assert.equal(placed.data.room.players.find((player) => player.id === hostPlayer.id).judgementCards[0].id, "lightning-placed");
  const lightningPlays = placed.data.room.timeline.filter((event) => event.type === "card" && event.action === "play" && event.card?.id === "lightning-placed");
  assert.equal(lightningPlays.length, 1, "the one physical Lightning play has one public source event");
  const lightningArrival = placed.data.room.timeline.find((event) => event.publicZoneTransition?.physicalCardId === "lightning-placed"
    && event.publicZoneTransition?.to?.zone === "JUDGEMENT");
  assert.equal(lightningArrival?.publicZoneTransition?.sourceEventId, lightningPlays[0].id, "the real Judgement arrival retains the committed play identity");
  setHand(hostPlayer.id, [card("Lightning", "duplicate")], 5, 5); setTurn(game.code, hostPlayer.seat, "play");
  assert.equal((await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "lightning-duplicate" })).status, 409);

  const negatedJudgementLightning = { ...card("Lightning", "judgement-window"), suit: "♦", rank: "Q" };
  setHand(alicePlayer.id, [card("Negation", "lightning-judgement-window")], 4, 4); setJudgement(alicePlayer.id, [{ ...card("Overindulgence", "intact-after-lightning"), suit: "♣", rank: "6" }, negatedJudgementLightning]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([card("Dodge", "unused-lightning-judge")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const judgementNegationWindow = await request("draw", { code: game.code, token: alice.token, preserveResponse: true });
  assert.equal(judgementNegationWindow.status, 200); assert.equal(judgementNegationWindow.data.room.pendingNegation.cardName, "Lightning");
  const lightningActivationRoot = judgementNegationWindow.data.room.causalEnvelope;
  assert.ok(lightningActivationRoot);
  assert.equal(lightningActivationRoot.frames[0].stage, "NEGATION");
  const latestLightningEvent = judgementNegationWindow.data.room.timeline.filter((event) => event.type === "card" && event.card.id === "lightning-judgement-window").at(-1);
  assert.equal(latestLightningEvent.action, "activate", "a fresh judgement activation anchors the current Negation presentation instead of the original turn's discards");
  const negatedLightning = (await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: "negation-lightning-judgement-window" })).data.room;
  assert.equal(negatedLightning.phase, "draw"); assert.equal(negatedLightning.causalEnvelope, null, "the transferred Lightning settles the first activation Interaction"); assert.deepEqual(negatedLightning.players.find((player) => player.id === alicePlayer.id).judgementCards.map((delayed) => delayed.id), ["overindulgence-intact-after-lightning"]); assert.deepEqual(negatedLightning.players.find((player) => player.id === bobPlayer.id).judgementCards.map((delayed) => delayed.id), ["lightning-judgement-window"], "Negated Lightning transfers without drawing a Judgement");

  const missedLightning = { ...card("Lightning", "miss"), suit: "♠", rank: "K" }; const missJudge = { ...card("Dodge", "miss-judge"), suit: "♥", rank: "7" };
  setHand(alicePlayer.id, [], 4, 4); setJudgement(alicePlayer.id, [missedLightning]); setJudgement(bobPlayer.id, []); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([missJudge, card("Attack", "miss-draw-1"), card("Peach", "miss-draw-2")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const missed = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(missed.status, 200); assert.equal(missed.data.room.phase, "play"); assert.equal(missed.data.drawnCards.length, 2);
  assert.deepEqual(missed.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards, []);
  assert.equal(missed.data.room.players.find((player) => player.id === bobPlayer.id).judgementCards[0].id, "lightning-miss");
  assert.ok(missed.data.room.log.some((entry) => /Lightning misses and transfers to Bob/.test(entry)));

  const hitLightning = { ...card("Lightning", "hit"), suit: "♥", rank: "A" }; const hitJudge = { ...card("Attack", "hit-judge"), suit: "♠", rank: "5" };
  setHand(alicePlayer.id, [], 4, 4); setJudgement(alicePlayer.id, [hitLightning]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([hitJudge, card("Attack", "hit-draw-1"), card("Dodge", "hit-draw-2")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const hit = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(hit.status, 200); assert.equal(hit.data.room.phase, "play"); assert.equal(hit.data.drawnCards.length, 2);
  assert.equal(hit.data.room.players.find((player) => player.id === alicePlayer.id).hp, 1);
  assert.deepEqual(hit.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards, []);
  assert.ok(hit.data.room.log.some((entry) => /takes 3 thunder damage/.test(entry)));

  for (const player of game.room.players) setHand(player.id, player.id === bobPlayer.id ? [card("Peach", "lightning-rescue-1"), card("Peach", "lightning-rescue-2"), card("Peach", "lightning-rescue-3")] : [], player.id === alicePlayer.id ? 1 : 4, player.id === hostPlayer.id ? 5 : 4);
  setJudgement(alicePlayer.id, [{ ...card("Lightning", "lethal"), suit: "♦", rank: "Q" }]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([{ ...card("Attack", "lethal-judge"), suit: "♠", rank: "8" }, card("Attack", "unused-lethal-draw")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const lethal = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(lethal.status, 200); assert.equal(lethal.data.room.players.find((player) => player.id === alicePlayer.id).hp, -2, "Lightning preserves true post-damage HP");
  const rescueView = await state(game.code, bob.token); assert.equal(rescueView.data.pendingDying.recoveryNeeded, 3);
  for (const id of ["peach-lightning-rescue-1", "peach-lightning-rescue-2", "peach-lightning-rescue-3"]) {
    const rescued = await requestAndSettle("give_peach", { code: game.code, token: bob.token, cardId: id });
    assert.equal(rescued.status, 200);
  }
  const rescued = await state(game.code, alice.token);
  assert.equal(rescued.data.players.find((player) => player.id === alicePlayer.id).hp, 1, "three Peaches rescue a target from -2 HP");
  assert.equal(rescued.data.players.find((player) => player.id === alicePlayer.id).alive, true);
});

test("Lightning transfer settles its activation before a later fresh activation", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const alice = game.members.find((member) => member.name === "Alice");
  const bob = game.members.find((member) => member.name === "Bob");
  const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  const bobPlayer = game.room.players.find((player) => player.name === "Bob");
  assert.ok(alice && bob && alicePlayer && bobPlayer);
  const persistentLightning = { ...card("Lightning", "transfer-persistent"), suit: "♦", rank: "Q" };
  const firstNegation = card("Negation", "persistent-first-negation");
  for (const player of game.room.players) setHand(player.id, [], 4, 4);
  setHand(alicePlayer.id, [firstNegation], 4, 4);
  setJudgement(alicePlayer.id, [persistentLightning]);
  setTurn(game.code, alicePlayer.seat, "draw");
  setDeck(game.code, [card("Dodge", "persistent-first-judge")]);
  const first = await request("draw", { code: game.code, token: alice.token, preserveResponse: true });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const firstRoot = first.data.room.causalEnvelope;
  assert.ok(firstRoot);
  assert.equal(first.data.room.currentAction.actorId, alicePlayer.id);
  assert.equal(first.data.room.pendingNegation.actorId, null);
  const transferred = await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: firstNegation.id });
  assert.equal(transferred.status, 200, JSON.stringify(transferred.data));
  assert.equal(transferred.data.room.causalEnvelope, null);
  assert.deepEqual(transferred.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards.map((card) => card.id), []);
  const transferredLightning = transferred.data.room.players.find((player) => player.id === bobPlayer.id).judgementCards;
  assert.deepEqual(transferredLightning.map((card) => card.id), [persistentLightning.id]);
  assert.equal(transferredLightning[0].kind, "Lightning");

  const laterNegation = card("Negation", "persistent-later-negation");
  setHand(alicePlayer.id, [], 4, 4);
  setHand(bobPlayer.id, [laterNegation], 4, 4);
  setJudgement(alicePlayer.id, []);
  setTurn(game.code, bobPlayer.seat, "draw");
  setDeck(game.code, [{ ...card("Dodge", "persistent-later-judge"), suit: "♥", rank: "7" }]);
  const later = await request("draw", { code: game.code, token: bob.token, preserveResponse: true });
  assert.equal(later.status, 200, JSON.stringify(later.data));
  const laterRoot = later.data.room.causalEnvelope;
  assert.ok(laterRoot);
  assert.notEqual(laterRoot.interactionId, firstRoot.interactionId);
  assert.notEqual(laterRoot.activeFrameId, firstRoot.activeFrameId);
  assert.equal(laterRoot.frames[0].parentFrameId, null);
  assert.equal(laterRoot.frames[0].origin.originSourceId, bobPlayer.id);
  assert.equal(laterRoot.frames[0].origin.originEffect, "Lightning");
  assert.deepEqual(laterRoot.frames[0].origin.originalTargetIds, [bobPlayer.id]);
  const laterActivation = later.data.room.timeline.filter((event) => event.type === "card" && event.card.id === persistentLightning.id).at(-1);
  assert.equal(laterActivation?.action, "activate");
  assert.equal(laterActivation?.card.kind, "Lightning");
  const repeated = await state(game.code, bob.token);
  assert.equal(repeated.data.causalEnvelope.interactionId, laterRoot.interactionId);
  assert.equal(repeated.data.causalEnvelope.activeFrameId, laterRoot.activeFrameId);
  const settled = await requestAndSettle("decline_response", { code: game.code, token: bob.token });
  assert.equal(settled.status, 200, JSON.stringify(settled.data));
  assert.equal(settled.data.room.causalEnvelope, null);
  assert.equal(settled.data.room.pendingNegation, null);
  const judgementLocations = settled.data.room.players.flatMap((player) => player.judgementCards.filter((card) => card.id === persistentLightning.id).map(() => player.id));
  const playerZones = game.room.players.flatMap((player) => [
    ...JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(player.id)}`)),
    ...JSON.parse(query(`SELECT judgement_json FROM players WHERE id=${quote(player.id)}`)),
  ]);
  const deck = JSON.parse(query(`SELECT deck_json FROM rooms WHERE code=${quote(game.code)}`));
  const discard = JSON.parse(query(`SELECT discard_json FROM rooms WHERE code=${quote(game.code)}`));
  const physicalLocations = [...playerZones, ...deck, ...discard].filter((candidate) => candidate.id === persistentLightning.id);
  assert.equal(judgementLocations.length, 1, "the same transferred Lightning remains in one legal Judgement Zone after its later miss");
  assert.equal(physicalLocations.length, 1, "the persistent Lightning exists in exactly one physical zone after its second lifecycle");
});

test("delayed Standard cards resolve newest first and stale draws cannot replay them", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice"); const bobPlayer = game.room.players.find((player) => player.name === "Bob");
  assert.ok(hostPlayer && alicePlayer && bobPlayer);
  for (const player of game.room.players) setHand(player.id, [], 4, 4);

  const olderLightning = { ...card("Lightning", "older"), suit: "♥", rank: "Q" }; const newerOverindulgence = { ...card("Overindulgence", "newer"), suit: "♣", rank: "6" };
  setJudgement(alicePlayer.id, [olderLightning, newerOverindulgence]); setTurn(game.code, alicePlayer.seat, "draw");
  const lightningJudge = { ...card("Dodge", "lightning-judge"), suit: "♥", rank: "7" };
  setDeck(game.code, [{ ...card("Dodge", "over-judge"), suit: "♠", rank: "7" }, lightningJudge]);
  const alice = game.members.find((member) => member.name === "Alice"); const bob = game.members.find((member) => member.name === "Bob"); const beforeFirstDraw = await state(game.code, alice.token);
  const newestFirst = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(newestFirst.status, 200); assert.equal(newestFirst.data.room.phase, "draw-skip-play"); assert.deepEqual(newestFirst.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards.map((delayed) => delayed.id), ["lightning-older"]);
  assert.ok(newestFirst.data.room.log.some((entry) => /Overindulgence/.test(entry)));
  const staleDraw = await requestAndSettle("draw", { code: game.code, token: alice.token, context: { actionRevision: beforeFirstDraw.data.actionRevision } });
  assert.equal(staleDraw.status, 409); assert.equal(staleDraw.data.stale, true); assert.deepEqual(staleDraw.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards.map((delayed) => delayed.id), ["lightning-older"], "the stale revision cannot resolve the remaining delayed card");
  const olderResolved = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(olderResolved.status, 200); assert.deepEqual(olderResolved.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards, []); assert.ok(olderResolved.data.room.log.some((entry) => /Lightning misses and transfers to Bob/.test(entry)), "the older Lightning resolves after the newer Overindulgence");
  assert.equal(olderResolved.data.room.players.find((player) => player.id === bobPlayer.id).judgementCards[0].id, "lightning-older");
  const lightningOriginalReveal = olderResolved.data.room.timeline.find((event) => event.type === "card" && event.card?.id === lightningJudge.id);
  assert.ok(lightningOriginalReveal, "the actual drawn Lightning Judgement card remains a public reveal event");
  assert.equal(lightningOriginalReveal.action, "reveal");
  assert.equal(lightningOriginalReveal.judgement, true);
  assert.equal(lightningOriginalReveal.presentation, true);
  assert.equal(typeof lightningOriginalReveal.publicSequence, "number");
  assert.equal(lightningOriginalReveal.privateToPlayerId, undefined);
  assert.notEqual(lightningOriginalReveal.card.id, "lightning-older", "the real draw is distinct from the attached Lightning that transfers");
  const bobPerspective = (await state(game.code, bob.token)).data;
  const bobOriginalReveal = bobPerspective.timeline.find((event) => event.type === "card" && event.card?.id === lightningJudge.id);
  assert.deepEqual({ id: bobOriginalReveal?.id, cardId: bobOriginalReveal?.card?.id, publicSequence: bobOriginalReveal?.publicSequence },
    { id: lightningOriginalReveal.id, cardId: lightningOriginalReveal.card.id, publicSequence: lightningOriginalReveal.publicSequence },
    "all viewers share the same public Lightning Judgement event identity");

  const lightning = { ...card("Lightning", "race"), suit: "♥", rank: "Q" }; setJudgement(alicePlayer.id, [lightning]); setTurn(game.code, alicePlayer.seat, "draw"); setDeck(game.code, [{ ...card("Dodge", "race-judge"), suit: "♥", rank: "7" }, card("Attack", "race-draw-1"), card("Attack", "race-draw-2")]);
  const [first, second] = await Promise.all([request("draw", { code: game.code, token: alice.token }), request("draw", { code: game.code, token: alice.token })]);
  assert.equal([first.status, second.status].filter((status) => status === 200).length, 1, "duplicate draw submissions resolve one delayed effect");
  await passNegationWindows(game.code, game.members);
  const afterRace = await state(game.code, alice.token); assert.equal(afterRace.data.players.find((player) => player.id === alicePlayer.id).judgementCards.length, 0);
});

test("Rations Depleted targets at distance 1 and skips only a failed target's Draw Phase", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alicePlayer = game.room.players.find((player) => player.name === "Alice"); const bobPlayer = game.room.players.find((player) => player.name === "Bob");
  assert.ok(hostPlayer && alicePlayer && bobPlayer);

  setHand(hostPlayer.id, [card("RationsDepleted", "far")], 5, 5); setTurn(game.code, hostPlayer.seat, "play");
  assert.equal((await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "rationsdepleted-far", targetId: bobPlayer.id })).status, 409, "Rations Depleted cannot target a character at distance 2");
  setHand(hostPlayer.id, [card("RationsDepleted", "placement-negated")], 5, 5); setHand(alicePlayer.id, [card("Negation", "rations-placement")], 4, 4); setTurn(game.code, hostPlayer.seat, "play");
  const placementWindow = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "rationsdepleted-placement-negated", targetId: alicePlayer.id, preserveResponse: true });
  assert.equal(placementWindow.status, 200); assert.equal(placementWindow.data.room.pendingNegation.cardName, "Rations Depleted");
  const placementCancelled = await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: "negation-rations-placement" });
  assert.equal(placementCancelled.status, 200); assert.deepEqual(placementCancelled.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards, [], "Negation cancels Rations Depleted before placement");
  setHand(hostPlayer.id, [card("RationsDepleted", "placed")], 5, 5); setTurn(game.code, hostPlayer.seat, "play");
  const placed = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "rationsdepleted-placed", targetId: alicePlayer.id });
  assert.equal(placed.status, 200); assert.equal(placed.data.room.phase, "play"); assert.equal(placed.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards[0].id, "rationsdepleted-placed");
  setHand(hostPlayer.id, [card("RationsDepleted", "duplicate")], 5, 5); setTurn(game.code, hostPlayer.seat, "play");
  assert.equal((await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "rationsdepleted-duplicate", targetId: alicePlayer.id })).status, 409, "a Judgement Zone cannot contain duplicate Rations Depleted cards");

  const failedRations = { ...card("RationsDepleted", "failed"), suit: "♣", rank: "4" }; const failedJudge = { ...card("Dodge", "failed-rations-judge"), suit: "♠", rank: "10" };
  setHand(alicePlayer.id, [], 4, 4); setJudgement(alicePlayer.id, [failedRations]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([failedJudge, card("Attack", "blocked-draw-1"), card("Peach", "blocked-draw-2")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const skipped = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(skipped.status, 200); assert.equal(skipped.data.room.phase, "play"); assert.equal(skipped.data.drawnCards, undefined); assert.equal(skipped.data.room.myHand.length, 0, "failed Rations Depleted draws no cards but still allows Play");
  assert.ok(skipped.data.room.log.some((entry) => /not a Club, so the Draw Phase is skipped/.test(entry)));
  assert.ok(discardIds(game.code).includes("rationsdepleted-failed")); assert.ok(discardIds(game.code).includes("dodge-failed-rations-judge"));

  const clubRations = { ...card("RationsDepleted", "club"), suit: "♠", rank: "10" }; const clubJudge = { ...card("Dodge", "club-rations-judge"), suit: "♣", rank: "7" };
  setHand(alicePlayer.id, [], 4, 4); setJudgement(alicePlayer.id, [clubRations]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([clubJudge, card("Attack", "club-draw-1"), card("Peach", "club-draw-2")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const passed = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(passed.status, 200); assert.equal(passed.data.room.phase, "play"); assert.equal(passed.data.drawnCards.length, 2); assert.ok(passed.data.room.log.some((entry) => /Club result allows the Draw Phase/.test(entry)));

  setHand(alicePlayer.id, [], 4, 4); setJudgement(alicePlayer.id, [{ ...card("RationsDepleted", "combined"), suit: "♠", rank: "10" }, { ...card("Overindulgence", "combined"), suit: "♥", rank: "6" }]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([{ ...card("Dodge", "combined-rations-judge"), suit: "♠", rank: "10" }, { ...card("Dodge", "combined-overindulgence-judge"), suit: "♠", rank: "7" }, card("Attack", "combined-unused-draw")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const firstDelayed = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(firstDelayed.status, 200); assert.equal(firstDelayed.data.room.phase, "draw-skip-play"); assert.equal(firstDelayed.data.room.players.find((player) => player.id === alicePlayer.id).judgementCards.length, 1, "the older delayed card remains after the newer card resolves first");
  const combinedSkip = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(combinedSkip.status, 200); assert.equal(combinedSkip.data.room.phase, "discard"); assert.equal(combinedSkip.data.drawnCards, undefined); assert.equal(combinedSkip.data.room.myHand.length, 0, "Rations Depleted and Overindulgence preserve both skipped phases across consecutive judgements");

  const negatedRations = { ...card("RationsDepleted", "judgement-negated"), suit: "♠", rank: "10" };
  setHand(alicePlayer.id, [card("Negation", "rations-judgement-window")], 4, 4); setJudgement(alicePlayer.id, [negatedRations]); setTurn(game.code, alicePlayer.seat, "draw");
  sql(`UPDATE rooms SET deck_json=${quote(JSON.stringify([card("Dodge", "unused-rations-judge"), card("Attack", "negated-draw-1"), card("Peach", "negated-draw-2")]))}, discard_json='[]' WHERE code=${quote(game.code)}`);
  const judgementWindow = await request("draw", { code: game.code, token: alice.token, preserveResponse: true });
  assert.equal(judgementWindow.status, 200); assert.equal(judgementWindow.data.room.pendingNegation.cardName, "Rations Depleted");
  const cancelled = await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: "negation-rations-judgement-window" });
  assert.equal(cancelled.status, 200); assert.equal(cancelled.data.room.phase, "draw");
  const afterNegation = await requestAndSettle("draw", { code: game.code, token: alice.token });
  assert.equal(afterNegation.status, 200); assert.equal(afterNegation.data.drawnCards.length, 2);
  const cancelledRationsCard = afterNegation.data.room.timeline.filter((event) => event.card?.id === "dodge-unused-rations-judge");
  assert.equal(cancelledRationsCard.some((event) => event.action === "reveal"), false, "Negation cancels Rations Depleted before a judgement reveal");
  assert.equal(cancelledRationsCard.find((event) => event.privateHandTransfer)?.privateHandTransfer?.sourceZone, "deck", "the card is later drawn normally");


});

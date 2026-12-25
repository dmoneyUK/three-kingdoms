/* eslint-disable @typescript-eslint/no-unused-vars */
import test from "node:test";
import { createHash } from "node:crypto";
import { derivePublicInteractionNarration } from "../../game/public-activity.ts";
import { projectPresentationV2 } from "../../game/presentation-v2.ts";
import { assertPublicOutcomeHasH4Owner } from "./public-outcome-h4-assertions.mjs";
import { baseUrl, runWp2bReaderBarrierScenario } from "./harness.mjs";
import {
  assert, card, createHumanGame, createHumanSetupGame, createTestGame, createTestLobby, discardIds, distributeLegacy, drainEmptyPrivateDecisions, markReady, normalizeRoomData, openBorrowedSwordScenario, openFankuiAttack, openGanglieAttack, openGanglieGroup, openGuoDamage, openHujiaScenario, passNegationWindows, prepareGuoJudgement, query, quote, request, requestAndSettle, roomCardCount, runBotStep, seedPlayingGame, setDeck, setEquipment, setHand, setJudgement, setTurn, sql, state, takeDamageIfPending, waitForState,
} from "./test-support.mjs";

// Protected lobby cases require actual local Durable Object and Queue bindings.
const registerProtectedRuntimeTest = process.env.GAME_TEST_PROFILE === "bot-runtime" ? test : () => {};

function protectedApiStatusDiagnostic(label, ...responses) {
  const statuses = responses.map((response) => Number.isInteger(response?.status) ? response.status : "unavailable");
  return `${label}: httpStatuses=${statuses.join(",")}`;
}

function protectedResponseContainsCredentialField(value) {
  if (Array.isArray(value)) return value.some(protectedResponseContainsCredentialField);
  if (value === null || typeof value !== "object") return false;
  if (Object.hasOwn(value, "token") || Object.hasOwn(value, "token_hash") || Object.hasOwn(value, "tokenHash")) return true;
  return Object.values(value).some(protectedResponseContainsCredentialField);
}

registerProtectedRuntimeTest("FND-PORT-01A PROTECTED: failure diagnostics never emit response credentials", () => {
  const response = { status: 503, data: { token: "PORT01A_BEARER_MARKER", token_hash: "PORT01A_HASH_MARKER",
    intentDigest: "PORT01A_DIGEST_MARKER", cardId: "PORT01A_CARD_MARKER" } };
  const diagnostic = protectedApiStatusDiagnostic("protected API response", response);
  assert.equal(diagnostic === "protected API response: httpStatuses=503", true,
    "the failure diagnostic contains only the HTTP status");
  for (const marker of Object.values(response.data)) {
    assert.equal(diagnostic.includes(marker), false, "protected API failure diagnostics must not contain response secrets");
  }
  assert.equal(protectedResponseContainsCredentialField({ token: "PORT01A_BEARER_FIELD_MARKER" }), true,
    "the failed-join projection guard must detect a raw bearer-token field");
});

test("test controller accepts displayed Lord and non-first candidates through the normal selection flow", async () => {
  const created = await createTestLobby();
  let room = created.data.room;
  const lordId = room.meId;
  const liuBei = room.myHeroOptions.find((hero) => hero.id === "liu-bei");
  assert.ok(liuBei, "Liu Bei is present in the displayed Lord candidates");

  const forged = await requestAndSettle("choose_hero", { code: room.code, token: created.data.token, heroId: "not-a-real-hero" });
  assert.equal(forged.status, 400, JSON.stringify(forged.data));
  assert.equal(room.players.find((player) => player.id === lordId).hero, null, "an unavailable candidate cannot mutate the Lord");

  let chosen = await requestAndSettle("choose_hero", { code: room.code, token: created.data.token, heroId: liuBei.id });
  assert.equal(chosen.status, 200, JSON.stringify(chosen.data));
  const selectedLord = chosen.data.room.players.find((player) => player.id === lordId);
  assert.equal(selectedLord.hero, "liu-bei");
  assert.equal(selectedLord.generalReady, true);
  room = chosen.data.room;
  assert.equal(room.status, "heroes");
  assert.notEqual(room.meId, lordId, "selection advances to the next controlled seat");
  assert.equal(room.myHeroOptions.length, 3, "the next seat receives its own private candidate pool");

  const nextSeatId = room.meId;
  const lastCandidate = room.myHeroOptions.at(-1);
  assert.ok(lastCandidate, "the next seat has a displayed last candidate");
  chosen = await requestAndSettle("choose_hero", { code: room.code, token: created.data.token, heroId: lastCandidate.id });
  assert.equal(chosen.status, 200, JSON.stringify(chosen.data));
  const selectedNext = chosen.data.room.players.find((player) => player.id === nextSeatId);
  assert.equal(query(`SELECT hero FROM players WHERE id=${quote(nextSeatId)}`), lastCandidate.id, "the selected non-Lord hero is persisted even though it stays private");
  assert.equal(selectedNext.hero, null, "the controller does not receive another non-Lord's selected hero");
  assert.equal(selectedNext.generalReady, true);

  room = chosen.data.room;
  while (room.status === "heroes") {
    const actor = room.players.find((player) => player.id === room.meId);
    assert.ok(actor, "the current Test Controller seat is projected");
    assert.ok(room.myHeroOptions.length > 0, "the current seat receives private candidates");
    const finalCandidate = room.myHeroOptions.at(-1);
    assert.ok(finalCandidate, "the current seat has a displayed last candidate");
    chosen = await requestAndSettle("choose_hero", { code: room.code, token: created.data.token, heroId: finalCandidate.id });
    assert.equal(chosen.status, 200, JSON.stringify(chosen.data));
    const selected = chosen.data.room.players.find((player) => player.id === actor.id);
    assert.equal(query(`SELECT hero FROM players WHERE id=${quote(actor.id)}`), finalCandidate.id, "the selected non-Lord hero is persisted while remaining private");
    if (chosen.data.room.status === "heroes") assert.equal(selected.hero, null, "the controller does not receive another non-Lord's selected hero");
    else assert.equal(selected.hero, finalCandidate.id, "completed selection reveals heroes when the game begins");
    assert.equal(selected.generalReady, true);
    room = chosen.data.room;
  }
  assert.equal(room.status, "playing");
  assert.ok(room.players.every((player) => player.hero));
});

test("Duel test preset keeps physical Standard inventory and test-view selection independent of the acting player", async () => {
  const created = await requestAndSettle("create", { name: "Duel Test Host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const { code } = created.data.room;
  const token = created.data.token;
  const added = await requestAndSettle("add_test_players", { code, token });
  assert.equal(added.status, 200, JSON.stringify(added.data));
  const enabled = await requestAndSettle("enable_test_room", { code, token });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.data));

  const configured = await requestAndSettle("configure_test_hands", { code, token, presetId: "duel_chain", expectedRevision: 0 });
  assert.equal(configured.status, 200, JSON.stringify(configured.data));
  assert.deepEqual(configured.data.room.testHandPreset.handsBySeat, {
    0: ["Duel", "Negation", "Attack", "Dodge"],
    1: ["Duel", "Negation", "Attack", "Dodge"],
    2: ["Duel", "Negation", "Attack", "Dodge"],
    3: ["Negation", "Attack", "Attack", "Dodge"],
  });

  let room = (await requestAndSettle("start", { code, token })).data.room;
  while (room.status === "heroes") {
    const candidate = room.myHeroOptions[0];
    assert.ok(candidate, "the test controller can choose the current seat's hero");
    room = (await requestAndSettle("choose_hero", { code, token, heroId: candidate.id })).data.room;
  }
  assert.equal(room.status, "playing");

  const views = await Promise.all(room.players.map((player) => state(code, token, false, player.id)));
  assert.ok(views.every((view) => view.status === 200));
  assert.ok(views.every((view, index) => view.data.meId === room.players[index].id));
  const allHandCards = views.flatMap((view) => view.data.myHand);
  assert.equal(allHandCards.length, 16);
  assert.equal(new Set(allHandCards.map((held) => held.id)).size, 16, "every dealt physical card identity is unique");
  assert.equal(room.deckCount + allHandCards.length, 108, "opening hand allocation conserves all 108 Standard cards");
  for (const held of allHandCards) assert.equal(roomCardCount(code, held.id), 1, `${held.id} appears in exactly one live room zone`);
  const presetBySeat = {
    0: ["Duel", "Negation", "Attack", "Dodge"],
    1: ["Duel", "Negation", "Attack", "Dodge"],
    2: ["Duel", "Negation", "Attack", "Dodge"],
    3: ["Negation", "Attack", "Attack", "Dodge"],
  };
  for (const [seatText, kinds] of Object.entries(presetBySeat)) {
    const seat = Number(seatText);
    const hand = views[seat].data.myHand;
    for (const kind of kinds) assert.ok(hand.some((held) => held.kind === kind), `seat ${seat + 1} receives its configured ${kind}`);
  }

  const actingPlayerId = room.currentAction?.actorId ?? room.actionPlayerId;
  const selectedViewer = room.players.find((player) => player.id !== actingPlayerId);
  const nextActor = room.players.find((player) => player.id !== actingPlayerId && player.id !== selectedViewer?.id);
  assert.ok(actingPlayerId && selectedViewer && nextActor, "the test fixture has distinct viewer and acting seats");
  let selectedView = await state(code, token, false, selectedViewer.id);
  assert.equal(selectedView.status, 200);
  assert.equal(selectedView.data.meId, selectedViewer.id);
  assert.equal(selectedView.data.currentAction.actorId, actingPlayerId);
  assert.equal(selectedView.data.isMyAction, false);
  assert.deepEqual(selectedView.data.currentAction.legalActions, [], "a manual observer view receives no other seat's legal actions");

  setTurn(code, nextActor.seat, "play");
  selectedView = await state(code, token, false, selectedViewer.id);
  assert.equal(selectedView.data.meId, selectedViewer.id, "the selected perspective remains fixed after the acting seat changes");
  assert.equal(selectedView.data.currentAction.actorId, nextActor.id);
  assert.deepEqual(selectedView.data.currentAction.legalActions, []);
  const invalidViewer = await state(code, token, false, "not-a-controlled-player");
  assert.equal(invalidViewer.status, 403, "the server rejects a viewer outside the authenticated test roster");

  const humanGame = await createHumanGame();
  const humanTarget = humanGame.room.players.find((player) => player.id !== humanGame.room.meId);
  const unauthorizedViewer = await state(humanGame.code, humanGame.members[0].token, false, humanTarget.id);
  assert.equal(unauthorizedViewer.status, 403, "an ordinary member cannot request another player's private view");
});

test("explicit TEST GAME lets the host assign specific unused Standard heroes to each controlled seat", async () => {
  const created = await requestAndSettle("create", { name: "Hero Test Host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const code = created.data.room.code;
  const token = created.data.token;
  const added = await requestAndSettle("add_test_players", { code, token });
  assert.equal(added.status, 200, JSON.stringify(added.data));
  const enabled = await requestAndSettle("enable_test_room", { code, token });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.data));
  assert.equal(enabled.data.room.isTestRoom, true);

  const started = await requestAndSettle("start", { code, token });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  let room = started.data.room;
  assert.equal(room.isTestRoom, true);
  assert.equal(room.isTestController, true);
  assert.ok(room.myHeroOptions.some((hero) => hero.id === "daqiao"), "the TEST GAME hero picker includes implemented non-Lord heroes");
  assert.ok(room.myHeroOptions.some((hero) => hero.id === "zhao-yun"));
  assert.equal(room.myHeroOptions.some((hero) => hero.id === "yu-jin"), false, "the picker excludes legacy, non-Standard heroes");

  const heroBySeat = new Map([[0, "daqiao"], [1, "zhao-yun"], [2, "simayi"], [3, "huang-gai"]]);
  let confirmedCount = 0;
  while (room.status === "heroes") {
    const actor = room.players.find((player) => player.id === room.meId);
    assert.ok(actor, "the host controller receives the current controlled seat");
    const selectedHeroId = heroBySeat.get(actor.seat);
    assert.ok(selectedHeroId, `seat ${actor.seat + 1} has an explicit test assignment`);
    assert.ok(room.myHeroOptions.some((hero) => hero.id === selectedHeroId), `${selectedHeroId} is available for seat ${actor.seat + 1}`);
    const chosen = await requestAndSettle("choose_hero", { code, token, heroId: selectedHeroId });
    assert.equal(chosen.status, 200, JSON.stringify(chosen.data));
    room = chosen.data.room;
    confirmedCount += 1;

    if (room.status === "heroes") {
      assert.equal(room.players.find((player) => player.id === actor.id)?.hero, selectedHeroId, "the test controller can verify the confirmed seat-to-hero assignment");
      const nextActor = room.players.find((player) => player.id === room.meId);
      assert.ok(nextActor);
      assert.equal(room.myHeroOptions.some((hero) => hero.id === selectedHeroId), false, "a confirmed hero is removed from the next seat's options");
      const duplicate = await requestAndSettle("choose_hero", { code, token, heroId: selectedHeroId });
      assert.equal(duplicate.status, 409, "the server rejects reusing a hero even if a client crafts the request");
    }
  }

  assert.equal(confirmedCount, 4);
  assert.equal(room.status, "playing");
  for (const player of room.players) assert.equal(player.hero, heroBySeat.get(player.seat), `seat ${player.seat + 1} receives its selected hero`);
});

test("hero selection enforces unique heroes for Quick Test and normal multiplayer, including stale concurrent choices", async () => {
  const quick = await createTestLobby();
  const quickFirst = quick.data.room;
  const quickHero = quickFirst.myHeroOptions[0];
  assert.ok(quickHero);
  const quickLocked = await requestAndSettle("choose_hero", { code: quickFirst.code, token: quick.data.token, heroId: quickHero.id });
  assert.equal(quickLocked.status, 200, JSON.stringify(quickLocked.data));
  const quickNextId = quickLocked.data.room.meId;
  sql(`UPDATE players SET hero_options_json=${quote(JSON.stringify([{ id: quickHero.id }]))} WHERE id=${quote(quickNextId)}`);
  const quickNext = (await state(quickFirst.code, quick.data.token)).data;
  assert.deepEqual(quickNext.myHeroOptions.map((hero) => hero.id), [quickHero.id], "Quick Test exposes the stale candidate so the server guard is exercised");
  const quickAttempts = await Promise.all([
    request("choose_hero", { code: quickFirst.code, token: quick.data.token, heroId: quickHero.id }),
    request("choose_hero", { code: quickFirst.code, token: quick.data.token, heroId: quickHero.id }),
  ]);
  assert.deepEqual(quickAttempts.map((attempt) => attempt.status), [409, 409]);
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=(SELECT id FROM rooms WHERE code=${quote(quickFirst.code)}) AND hero=${quote(quickHero.id)}`), "1", "Quick Test never duplicates a hero");

  const normal = await createHumanSetupGame();
  const normalLordIndex = normal.views.findIndex((view) => view.myRole === "Lord");
  assert.ok(normalLordIndex >= 0);
  const normalLord = normal.views[normalLordIndex];
  const normalHero = normalLord.myHeroOptions[0];
  assert.ok(normalHero);
  const normalLocked = await requestAndSettle("choose_hero", { code: normal.code, token: normal.members[normalLordIndex].token, heroId: normalHero.id });
  assert.equal(normalLocked.status, 200, JSON.stringify(normalLocked.data));
  const normalNextId = normalLocked.data.room.actionPlayerId;
  assert.ok(normalNextId);
  const normalMemberById = new Map(normal.views.map((view, index) => [view.meId, normal.members[index]]));
  const normalNextMember = normalMemberById.get(normalNextId);
  assert.ok(normalNextMember);
  sql(`UPDATE players SET hero_options_json=${quote(JSON.stringify([{ id: normalHero.id }]))} WHERE id=${quote(normalNextId)}`);
  const normalNext = (await state(normal.code, normalNextMember.token)).data;
  assert.deepEqual(normalNext.myHeroOptions.map((hero) => hero.id), [normalHero.id]);
  const normalAttempts = await Promise.all([
    request("choose_hero", { code: normal.code, token: normalNextMember.token, heroId: normalHero.id }),
    request("choose_hero", { code: normal.code, token: normalNextMember.token, heroId: normalHero.id }),
  ]);
  assert.deepEqual(normalAttempts.map((attempt) => attempt.status), [409, 409]);
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=(SELECT id FROM rooms WHERE code=${quote(normal.code)}) AND hero=${quote(normalHero.id)}`), "1", "normal multiplayer never duplicates a hero");
});

test("host test seats use one controller across four seats with a normal shuffled opening deal", async () => {
  const created = await createTestLobby();
  assert.equal(created.data.room.status, "heroes");
  assert.equal(created.data.room.isTestController, true);
  assert.equal(created.data.room.players.length, 4);
  assert.equal(created.data.room.myHeroOptions.length, 5);
  assert.equal(created.data.room.myHeroOptions.some((hero) => hero.id === "yu-jin"), false);
  const unimplementedStandardIds = new Set();
  assert.equal(created.data.room.myHeroOptions.some((hero) => unimplementedStandardIds.has(hero.id)), false, "hero candidates only include heroes with implemented skills");
  assert.deepEqual(created.data.room.myHeroOptions.find((hero) => hero.id === "cao-cao").skills.map((skill) => skill.name), ["Treachery", "Entourage"]);
  const lordId = created.data.room.meId;
  const storedOptions = query(`SELECT hero_options_json FROM players WHERE id=${quote(lordId)}`);
  const originalOptions = JSON.parse(storedOptions);
  const staleOptions = [...originalOptions, { id: "yue-jin", name: "Unavailable Yue Jin", skills: [] }].map((hero) => ({ ...hero, name: "Old name", skills: [{ name: "Old skill", description: "Old description" }] }));
  sql(`UPDATE players SET hero_options_json=${quote(JSON.stringify(staleOptions))} WHERE id=${quote(lordId)}`);
  const refreshedOptions = (await state(created.data.room.code, created.data.token)).data.myHeroOptions;
  const refreshedCao = refreshedOptions.find((hero) => hero.id === "cao-cao");
  const refreshedYueJin = refreshedOptions.find((hero) => hero.id === "yue-jin");
  assert.deepEqual(refreshedYueJin?.skills.map((skill) => skill.name), ["Dauntless"], "Yue Jin is projected from the current implemented catalogue");
  assert.deepEqual(refreshedCao?.skills.map((skill) => skill.name), ["Treachery", "Entourage"], "persisted hero candidates rehydrate current skill names");
  assert.match(refreshedCao?.skills[1].description ?? "", /characters from the Wei kingdom/);
  sql(`UPDATE players SET hero_options_json=${quote(JSON.stringify(originalOptions))} WHERE id=${quote(lordId)}`);
  let room = (await state(created.data.room.code, created.data.token)).data;
  const lord = room.players.find((player) => player.role === "Lord");
  assert.equal(room.players.filter((player) => player.role === "Lord").length, 1);
  assert.equal(room.players.filter((player) => player.role === null).length, 3);
  while (room.status === "heroes") {
    const actor = room.players.find((player) => player.id === room.meId);
    const chosen = await requestAndSettle("choose_hero", { code: room.code, token: created.data.token, heroId: room.myHeroOptions[0].id });
    assert.equal(chosen.status, 200, JSON.stringify(chosen.data));
    assert.equal(chosen.data.room.players.find((player) => player.id === actor.id).generalReady, true);
    room = chosen.data.room;
  }
  assert.equal(room.status, "playing");
  assert.equal(room.players.length, 4);
  assert.ok(room.players.every((player) => player.hero));
  assert.ok(room.players.every((player) => player.hp === player.maxHp));
  assert.equal(room.turnSeat, lord.seat);
  const openingTurnPlayer = room.players.find((player) => player.seat === room.turnSeat);
  assert.equal(openingTurnPlayer?.id, room.meId, "the Test Controller projects the opening Lord turn locally");
  assert.equal(room.isMyTurn, true, "the local action prompt belongs to the player named as the match starter");
  assert.ok(room.log.includes(`${openingTurnPlayer.name} begins the match.`), "the opening timeline message names the current turn owner");
  assert.equal(room.deckCount, 92);
  const openingHands = room.players.map((player) => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(player.id)}`)));
  const deck = JSON.parse(query(`SELECT deck_json FROM rooms WHERE code=${quote(room.code)}`));
  assert.ok(openingHands.every((hand) => hand.length === 4));
  const quickInitialDraws = room.timeline.filter((event) => event.type === "card" && event.action === "draw" && event.initialDeal && event.drawPlayerId === room.meId);
  assert.equal(quickInitialDraws.length, 4, "the host test session projects the current seat's four-card opening deal as private draws");
  assert.equal(room.timeline.filter((event) => event.type === "card" && event.initialDeal && event.drawPlayerId !== room.meId).length, 0, "the host test session does not expose another seat's opening hand");
  const allOpeningIds = [...openingHands.flat(), ...deck].map((card) => card.id);
  assert.equal(new Set(allOpeningIds).size, 108, "host test flow preserves the shuffled physical deck without special-card duplication");

  const normal = await createHumanSetupGame();
  const normalLordView = normal.views.find((view) => view.myRole === "Lord");
  assert.ok(normalLordView, "normal multiplayer reveals the Lord role only to the Lord seat");
  assert.equal(normalLordView.myHeroOptions.length, 5);
  const normalLordMember = normal.members.find((member, index) => normal.views[index].meId === normalLordView.meId);
  const normalById = new Map(normal.views.map((view, index) => [view.meId, { view, member: normal.members[index] }]));
  for (const { view } of normalById.values()) {
    assert.equal(view.players.filter((player) => player.role === "Lord").length, 1);
    assert.equal(view.players.filter((player) => player.hero !== null).length, 0, "no general is revealed before selection");
    if (view.myRole !== "Lord") assert.equal(view.myHeroOptions.length, 0, "non-Lords wait for the Lord before receiving candidates");
  }
  const firstNonLord = [...normalById.values()].find(({ view }) => view.myRole !== "Lord");
  assert.ok(firstNonLord);
  const blocked = await requestAndSettle("choose_hero", { code: normal.code, token: firstNonLord.member.token, heroId: firstNonLord.view.myHeroOptions[0]?.id ?? "cao-cao" });
  assert.equal(blocked.status, 409, "normal multiplayer cannot choose before the Lord");
  const normalLordChoice = normalLordView.myHeroOptions[0];
  let normalProgress = await requestAndSettle("choose_hero", { code: normal.code, token: normalLordMember.token, heroId: normalLordChoice.id });
  assert.equal(normalProgress.status, 200, JSON.stringify(normalProgress.data));
  let normalState = normalProgress.data.room;
  assert.equal(normalState.players.find((player) => player.id === normalLordView.meId).hero, normalLordChoice.id);
  assert.equal(normalState.players.filter((player) => player.id !== normalLordView.meId && player.hero !== null).length, 0);
  while (normalState.status === "heroes") {
    const actorId = normalState.actionPlayerId;
    const actor = normal.members.find((member) => normalState.players.find((player) => player.id === actorId)?.name === member.name);
    assert.ok(actor);
    const actorView = (await state(normal.code, actor.token)).data;
    assert.equal(actorView.isMyAction, true);
    assert.equal(actorView.myHeroOptions.length, 3);
    normalProgress = await requestAndSettle("choose_hero", { code: normal.code, token: actor.token, heroId: actorView.myHeroOptions[0].id });
    assert.equal(normalProgress.status, 200, JSON.stringify(normalProgress.data));
    normalState = normalProgress.data.room;
    if (normalState.status === "heroes") {
      const observer = normal.members.find((member) => member.token !== actor.token);
      const observerView = (await state(normal.code, observer.token)).data;
      assert.equal(observerView.players.find((player) => player.id === actorId).hero, null, "other non-Lord selections stay hidden");
      assert.equal(observerView.players.find((player) => player.id === actorId).generalReady, true);
    }
  }
  assert.equal(normalState.status, "playing");
  const normalLord = normalState.players.find((player) => player.id === normalLordView.meId);
  assert.equal(normalState.turnSeat, normalLord.seat);
  assert.equal(normalLord.hp, normalLord.maxHp);
  assert.equal(normalLord.maxHp, normalLordChoice.hp + 1, "the Lord receives the Standard +1 HP bonus");
  const finalNormalViews = await Promise.all(normal.members.map((member) => state(normal.code, member.token)));
  for (const viewResponse of finalNormalViews) {
    const view = viewResponse.data;
    const initialDraws = view.timeline.filter((event) => event.type === "card" && event.action === "draw" && event.initialDeal && event.drawPlayerId === view.meId);
    assert.equal(initialDraws.length, 4, "each multiplayer private view receives exactly four opening draw cards");
    assert.equal(view.timeline.filter((event) => event.type === "card" && event.initialDeal && event.drawPlayerId !== view.meId).length, 0, "opening hands remain private to each player view");
  }
});

test("Guo Jia Jealousy of God waits for the final Judgment card and handles Necromancy", { timeout: 30_000 }, async () => {
  const original = { ...card("Dodge", "guo-original"), suit: "♠", rank: "7" };
  const replacement = { ...card("Peach", "guo-replacement"), suit: "♥", rank: "Q" };
  const accepted = await prepareGuoJudgement({ original, replacement });
  const opened = await requestAndSettle("draw", { code: accepted.game.code, token: accepted.guoMember.token, preserveResponse: true });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  await passNegationWindows(accepted.game.code, accepted.game.members);
  const revealed = await waitForState(accepted.game.code, accepted.guoMember.token, (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_revealed");
  assert.equal(revealed.currentAction.triggerOptions.length, 0, "Guo Jia is not offered before Necromancy finishes");
  const provisionalJudgement = revealed.presentationSnapshot?.publicJudgementPresentations ?? [];
  assert.equal(provisionalJudgement.length, 1);
  assert.equal(provisionalJudgement[0].status, "PROVISIONAL");
  assert.doesNotMatch(provisionalJudgement[0].copy.message, /\b(?:Not )?Match\.$/);
  const replaced = await requestAndSettle("trigger", { code: accepted.game.code, token: accepted.simaMember.token, providerId: "sima_yi_guicai", cardId: replacement.id });
  assert.equal(replaced.status, 200, JSON.stringify(replaced.data));
  const reloaded = await waitForState(accepted.game.code, accepted.guoMember.token, (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
  assert.equal(reloaded.currentAction.triggerEvent, "judgement_effective");
  assert.deepEqual(reloaded.currentAction.triggerOptions.map((option) => option.label), ["Jealousy of God"]);
  const replacedPresentation = reloaded.presentationSnapshot?.publicJudgementPresentations ?? [];
  assert.deepEqual(replacedPresentation.map((entry) => entry.phase), ["ORIGINAL", "REPLACEMENT"]);
  assert.equal(replacedPresentation[0].status, "PROVISIONAL");
  assert.equal(replacedPresentation[1].status, "FINAL");
  assert.equal(replacedPresentation[1].replacement.physicalCardId, replacement.id);
  assert.equal(replacedPresentation[0].copy.message, "Alice is judging Overindulgence. Judgement: [7♠].");
  assert.equal(replacedPresentation[1].copy.message,
    "Alice is judging Overindulgence. Judgement: [7♠].\nBob used Necromancy to replace the Judgement card with [Q♥]. Match.");
  assert.deepEqual((await state(accepted.game.code, accepted.simaMember.token)).data.currentAction.triggerOptions ?? [], [], "the private Jealousy choice belongs only to Guo Jia");
  const acceptedResult = await requestAndSettle("trigger", { code: accepted.game.code, token: accepted.guoMember.token, providerId: "guo_jia_jealousy_of_god" });
  assert.equal(acceptedResult.status, 200, JSON.stringify(acceptedResult.data));
  assert.ok(acceptedResult.data.room.myHand.some((held) => held.id === replacement.id), "the replacement Judgment card enters Guo Jia's hand");
  const jealousyOutcomeEvent = acceptedResult.data.room.timeline.find((event) => event.publicFact?.committedOutcome?.changes?.some((change) =>
    change.kind === "CARD_GAINED" && change.playerId === accepted.guo.id && change.fromZone === "JUDGEMENT"));
  assert.ok(jealousyOutcomeEvent, "the public result records the actual Judgement-to-Hand gain");
  assert.deepEqual(jealousyOutcomeEvent.publicFact.committedOutcome.changes, [
    { kind: "CARD_GAINED", playerId: accepted.guo.id, amount: 1, fromZone: "JUDGEMENT", toZone: "HAND" },
  ]);
  assertPublicOutcomeHasH4Owner(acceptedResult.data.room, jealousyOutcomeEvent.id);
  const jealousyArrival = acceptedResult.data.room.timeline.find((event) => event.type === "card" && event.privateHandTransfer?.cardId === replacement.id);
  assert.equal(jealousyArrival?.privateHandTransfer?.sourceZone, "judgement");
  assert.equal(jealousyArrival?.privateHandTransfer?.recipientId, accepted.guo.id);
  const jealousyObserver = (await state(accepted.game.code, accepted.simaMember.token)).data;
  assert.equal(jealousyObserver.timeline.some((event) => event.privateHandTransfer), false, "only Guo Jia receives the private Hand arrival receipt");
  const observerJealousyOutcome = jealousyObserver.timeline.find((event) => event.id === jealousyOutcomeEvent.id);
  assert.deepEqual(observerJealousyOutcome?.publicFact?.committedOutcome, jealousyOutcomeEvent.publicFact.committedOutcome,
    "every viewer receives the same public count without the private arrival receipt");
  assert.equal(roomCardCount(accepted.game.code, original.id), 1, "the original revealed card remains exactly once after normal discard/reshuffle processing");
  assert.equal(roomCardCount(accepted.game.code, replacement.id), 1, "the obtained replacement remains exactly once");
  assert.equal(JSON.parse(query(`SELECT COUNT(*) FROM players,json_each(players.hand_json) WHERE players.id=${quote(accepted.sima.id)} AND json_extract(value,'$.id')=${quote(replacement.id)}`)), 0, "Necromancy removes the replacement from Sima Yi");
  assert.equal((await requestAndSettle("trigger", { code: accepted.game.code, token: accepted.guoMember.token, providerId: "guo_jia_jealousy_of_god" })).status, 409, "stale Jealousy cannot obtain the card twice");

  const declinedOriginal = { ...original, id: "guo-decline-original" };
  const declined = await prepareGuoJudgement({ original: declinedOriginal, purposeCard: card("Overindulgence", "guo-decline-delayed", "♠") });
  const declineOpened = await requestAndSettle("draw", { code: declined.game.code, token: declined.guoMember.token, preserveResponse: true });
  assert.equal(declineOpened.status, 200);
  await passNegationWindows(declined.game.code, declined.game.members);
  await waitForState(declined.game.code, declined.guoMember.token, (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
  const declinedResult = await requestAndSettle("decline_trigger", { code: declined.game.code, token: declined.guoMember.token });
  assert.equal(declinedResult.status, 200, JSON.stringify(declinedResult.data));
  const declinedPresentation = declinedResult.data.room.presentationSnapshot?.publicJudgementPresentations ?? [];
  assert.equal(declinedPresentation.length, 1);
  assert.equal(declinedPresentation[0].status, "FINAL");
  assert.equal(declinedPresentation[0].phase, "ORIGINAL");
  assert.equal(declinedPresentation[0].copy.message, "Alice is judging Overindulgence. Judgement: [7♠]. Not Match.");
  assert.equal(roomCardCount(declined.game.code, declinedOriginal.id), 1, "a declined final Judgment card follows the normal discard/reshuffle destination");
});

test("Guo Jia Eight Trigrams enters the post-Judgement Jealousy boundary", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, guoMember] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const guo = game.room.players.find((player) => player.name === "Alice");
  assert.ok(hostPlayer && guo);
  sql(`UPDATE players SET hero='guo-jia' WHERE id=${quote(guo.id)}`);
  setEquipment(guo.id, { armor: card("EightTrigrams", "guo-trigrams-armor") });
  setHand(hostPlayer.id, [card("Attack", "guo-trigrams-attack")], 4, 4); setHand(guo.id, [], 4, 4);
  const judgement = { ...card("Peach", "guo-trigrams-heart"), suit: "♥", rank: "Q" };
  setDeck(game.code, [judgement]); setTurn(game.code, hostPlayer.seat);

  const attack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-guo-trigrams-attack", targetId: guo.id });
  assert.equal(attack.status, 200, JSON.stringify(attack.data));
  const judged = await requestAndSettle("respond", { code: game.code, token: guoMember.token, providerId: "eight_trigrams_dodge" });
  assert.equal(judged.status, 200, JSON.stringify(judged.data));
  assert.equal(judged.data.room.currentAction.kind, "trigger");
  assert.equal(judged.data.room.currentAction.triggerEvent, "judgement_effective");
  assert.deepEqual(judged.data.room.currentAction.triggerOptions.map((option) => option.label), ["Jealousy of God"]);

  const obtained = await requestAndSettle("trigger", { code: game.code, token: guoMember.token, providerId: "guo_jia_jealousy_of_god" });
  assert.equal(obtained.status, 200, JSON.stringify(obtained.data));
  assert.ok(obtained.data.room.myHand.some((held) => held.id === judgement.id), JSON.stringify({
    phase: obtained.data.room.phase, action: obtained.data.room.currentAction?.kind,
    recovery: query(`SELECT json_object('phase',phase,'checkpointStage',json_extract(pending_json,'$.stage'),
      'actorHandCount',json_array_length((SELECT hand_json FROM players WHERE id=${quote(guo.id)}))) FROM rooms WHERE code=${quote(game.code)}`),
  }));
  assert.equal(discardIds(game.code).includes(judgement.id), false);
  assert.equal(obtained.data.room.players.find((player) => player.id === guo.id).hp, 4);
  assert.equal(roomCardCount(game.code, judgement.id), 1);
});

test("D101-B recovers Eight Trigrams after Jealousy's destination commits before the Attack continuation", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [sourceMember, guoMember] = game.members;
  const source = game.room.players.find((player) => player.name === "Host");
  const guo = game.room.players.find((player) => player.name === "Alice");
  assert.ok(source && guo);
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(source.id)}`);
  sql(`UPDATE players SET hero='guo-jia' WHERE id=${quote(guo.id)}`);
  setEquipment(guo.id, { armor: card("EightTrigrams", "d101-b-post-destination-armor") });
  const attack = card("Attack", "d101-b-post-destination-attack");
  const judgement = { ...card("Peach", "d101-b-post-destination-judgement", "♥"), rank: "Q" };
  setHand(source.id, [attack], 4, 4); setHand(guo.id, [], 3, 3);
  setDeck(game.code, [judgement]); setTurn(game.code, source.seat, "play");
  const played = await requestAndSettle("play_card", {
    code: game.code, token: sourceMember.token, cardId: attack.id, targetId: guo.id,
  });
  assert.equal(played.status, 200, JSON.stringify(played.data));
  const response = await requestAndSettle("respond", {
    code: game.code, token: guoMember.token, providerId: "eight_trigrams_dodge",
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.room.currentAction?.triggerEvent, "judgement_effective");
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(game.code)}`);
  sql(`CREATE TRIGGER d101b_interrupt_after_judgement_destination BEFORE UPDATE OF phase ON rooms
    WHEN OLD.id=${quote(roomId)} AND OLD.phase='resolving'
      AND json_extract(OLD.pending_json,'$.kind')='judgement_effective_checkpoint'
      AND json_extract(OLD.pending_json,'$.stage')='destination_committed'
      AND NEW.pending_json IS NULL
    BEGIN SELECT RAISE(ABORT, 'd101b_injected_after_destination_before_attack_resume'); END`);
  try {
    const interrupted = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "trigger", code: game.code, token: guoMember.token,
        providerId: "guo_jia_jealousy_of_god" }),
    });
    assert.equal(interrupted.status, 500, await interrupted.text());
  } finally {
    sql("DROP TRIGGER IF EXISTS d101b_interrupt_after_judgement_destination");
  }
  const stranded = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json) FROM rooms WHERE id=${quote(roomId)}`));
  assert.equal(stranded.phase, "resolving");
  assert.equal(JSON.parse(stranded.pending).stage, "destination_committed");
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`)), 1,
    "the public destination proof and private card arrival committed before response continuation");
  assert.equal(roomCardCount(game.code, judgement.id), 1);
  const [firstOwner, repeatedOwner, observer] = await Promise.all([
    state(game.code, guoMember.token), state(game.code, guoMember.token), state(game.code, game.members[3].token),
  ]);
  assert.equal(firstOwner.status, 200); assert.equal(repeatedOwner.status, 200); assert.equal(observer.status, 200);
  assert.equal(firstOwner.data.phase, "play-struck");
  assert.equal(repeatedOwner.data.phase, "play-struck");
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`)), 1,
    "repeated GET resumes the response once without duplicating the committed Jealousy card");
  assert.equal(roomCardCount(game.code, judgement.id), 1);
  assert.equal(firstOwner.data.myHand.filter((held) => held.id === judgement.id).length, 1);
  assert.equal(firstOwner.data.timeline.filter((event) => event.privateHandTransfer?.cardId === judgement.id).length, 1);
  assert.equal(observer.data.timeline.some((event) => event.privateHandTransfer), false);
  assert.doesNotMatch(JSON.stringify(observer.data), /judgement_effective_checkpoint|destination_committed|choice_recorded/);
});

test("Eight Trigrams uses the final card colour before and after Jealousy", { timeout: 30_000 }, async () => {
  for (const [suit, succeeds] of [["♦", true], ["♣", false], ["♠", false]]) {
    const game = await createHumanGame(); const [host, guoMember] = game.members;
    const hostPlayer = game.room.players.find((player) => player.name === "Host"); const guo = game.room.players.find((player) => player.name === "Alice");
    assert.ok(hostPlayer && guo);
    sql(`UPDATE players SET hero='guo-jia' WHERE id=${quote(guo.id)}`);
    setEquipment(guo.id, { armor: card("EightTrigrams", `guo-trigrams-${suit}-armor`) });
    setHand(hostPlayer.id, [card("Attack", `guo-trigrams-${suit}-attack`)], 4, 4); setHand(guo.id, [], 4, 4);
    const judgement = { ...card("Peach", `guo-trigrams-${suit}-judgement`), suit, rank: "8" };
    setDeck(game.code, [judgement]); setTurn(game.code, hostPlayer.seat);
    const attack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: `attack-guo-trigrams-${suit}-attack`, targetId: guo.id });
    assert.equal(attack.status, 200, JSON.stringify(attack.data));
    const judged = await requestAndSettle("respond", { code: game.code, token: guoMember.token, providerId: "eight_trigrams_dodge" });
    assert.equal(judged.status, 200, JSON.stringify(judged.data));
    assert.equal(judged.data.room.currentAction.triggerEvent, "judgement_effective");
    assert.deepEqual(judged.data.room.currentAction.triggerOptions.map((option) => option.label), ["Jealousy of God"]);
    const obtained = await request("trigger", { code: game.code, token: guoMember.token, providerId: "guo_jia_jealousy_of_god" });
    assert.equal(obtained.status, 200, JSON.stringify(obtained.data));
    assert.ok(obtained.data.room.myHand.some((held) => held.id === judgement.id), JSON.stringify({
      phase: obtained.data.room.phase, action: obtained.data.room.currentAction?.kind,
      recovery: query(`SELECT json_object('phase',phase,'checkpointStage',json_extract(pending_json,'$.stage'),
        'actorHandCount',json_array_length((SELECT hand_json FROM players WHERE id=${quote(guo.id)}))) FROM rooms WHERE code=${quote(game.code)}`),
    }));
    assert.equal(roomCardCount(game.code, judgement.id), 1);
    assert.equal(discardIds(game.code).includes(judgement.id), false);
    assert.equal(obtained.data.room.players.find((player) => player.id === guo.id).hp, 4);
    if (succeeds) {
      assert.notEqual(obtained.data.room.currentAction.kind, "response");
    } else {
      assert.equal(obtained.data.room.currentAction.kind, "response");
      assert.equal(obtained.data.room.currentAction.actorId, guo.id);
      assert.equal(obtained.data.room.currentAction.requirement, "dodge");
      assert.deepEqual(obtained.data.room.currentAction.options, []);
      assert.deepEqual(obtained.data.room.currentAction.legalActions, ["decline_response"]);
      const declined = await request("decline_response", { code: game.code, token: guoMember.token });
      assert.equal(declined.status, 200, JSON.stringify(declined.data));
      assert.equal((await state(game.code, guoMember.token)).data.players.find((player) => player.id === guo.id).hp, 3);
    }
  }
});

test("Eight Trigrams Jealousy obtains Sima Yi's replacement and discards the original once", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, guoMember, simaMember] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const guo = game.room.players.find((player) => player.name === "Alice"); const sima = game.room.players.find((player) => player.name === "Bob");
  assert.ok(hostPlayer && guo && sima);
  sql(`UPDATE players SET hero='guo-jia' WHERE id=${quote(guo.id)}`); sql(`UPDATE players SET hero='simayi' WHERE id=${quote(sima.id)}`);
  setEquipment(guo.id, { armor: card("EightTrigrams", "guo-replacement-armor") });
  const original = { ...card("Peach", "guo-replacement-original"), suit: "♣", rank: "4" }; const replacement = { ...card("Dodge", "guo-replacement-final"), suit: "♥", rank: "K" };
  setHand(hostPlayer.id, [card("Attack", "guo-replacement-attack")], 4, 4); setHand(guo.id, [], 4, 4); setHand(sima.id, [replacement], 4, 4);
  setDeck(game.code, [original]); setTurn(game.code, hostPlayer.seat);
  assert.equal((await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-guo-replacement-attack", targetId: guo.id })).status, 200);
  const revealed = await requestAndSettle("respond", { code: game.code, token: guoMember.token, providerId: "eight_trigrams_dodge" });
  assert.equal(revealed.data.room.currentAction.triggerEvent, "judgement_revealed");
  const replaced = await requestAndSettle("trigger", { code: game.code, token: simaMember.token, providerId: "sima_yi_guicai", cardId: replacement.id });
  assert.equal(replaced.status, 200, JSON.stringify(replaced.data));
  const replacementView = (await state(game.code, guoMember.token)).data;
  assert.equal(replacementView.currentAction.triggerEvent, "judgement_effective");
  assert.deepEqual(replacementView.currentAction.triggerOptions.map((option) => option.label), ["Jealousy of God"]);
  const obtained = await requestAndSettle("trigger", { code: game.code, token: guoMember.token, providerId: "guo_jia_jealousy_of_god" });
  assert.equal(obtained.status, 200, JSON.stringify(obtained.data));
  assert.ok(obtained.data.room.myHand.some((held) => held.id === replacement.id), JSON.stringify({
    phase: obtained.data.room.phase, action: obtained.data.room.currentAction?.kind,
    recovery: query(`SELECT json_object('phase',phase,'checkpointStage',json_extract(pending_json,'$.stage'),
      'actorHandCount',json_array_length((SELECT hand_json FROM players WHERE id=${quote(guo.id)}))) FROM rooms WHERE code=${quote(game.code)}`),
  }));
  assert.equal(discardIds(game.code).includes(original.id), true);
  assert.equal(discardIds(game.code).includes(replacement.id), false);
  assert.equal(roomCardCount(game.code, original.id), 1); assert.equal(roomCardCount(game.code, replacement.id), 1);
  assert.equal(obtained.data.room.players.find((player) => player.id === guo.id).hp, 4);
});

test("non-Guo Jia Eight Trigrams keeps the ordinary response result", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, aliceMember] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host"); const alice = game.room.players.find((player) => player.name === "Alice");
  assert.ok(hostPlayer && alice);
  sql(`UPDATE players SET hero='zhao-yun' WHERE id=${quote(alice.id)}`); setEquipment(alice.id, { armor: card("EightTrigrams", "non-guo-armor") });
  const judgement = { ...card("Peach", "non-guo-judgement"), suit: "♥", rank: "2" };
  setHand(hostPlayer.id, [card("Attack", "non-guo-attack")], 4, 4); setHand(alice.id, [], 4, 4); setDeck(game.code, [judgement]); setTurn(game.code, hostPlayer.seat);
  assert.equal((await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-non-guo-attack", targetId: alice.id })).status, 200);
  const result = await requestAndSettle("respond", { code: game.code, token: aliceMember.token, providerId: "eight_trigrams_dodge" });
  assert.equal(result.status, 200, JSON.stringify(result.data)); assert.notEqual(result.data.room.currentAction.triggerEvent, "judgement_effective", JSON.stringify(result.data.room.currentAction));
  assert.equal(result.data.room.players.find((player) => player.id === alice.id).hp, 4);
  assert.equal(roomCardCount(game.code, judgement.id), 1, "the final card occupies exactly one physical zone after the ordinary response settles");
});

test("Guo Jia Eight Trigrams resumes the next Raining Arrows target after Jealousy", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, guoMember, bobMember] = game.members;
  const source = game.room.players.find((player) => player.name === "Host"); const guo = game.room.players.find((player) => player.name === "Alice"); const bob = game.room.players.find((player) => player.name === "Bob");
  assert.ok(source && guo && bob);
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(source.id)}`); sql(`UPDATE players SET hero='guo-jia' WHERE id=${quote(guo.id)}`); sql(`UPDATE players SET hero='zhao-yun' WHERE id=${quote(bob.id)}`);
  setEquipment(guo.id, { armor: card("EightTrigrams", "raining-guo-armor") });
  const judgement = { ...card("Peach", "raining-guo-judgement"), suit: "♥", rank: "3" };
  setHand(source.id, [card("RainingArrows", "raining-guo-source")], 4, 4); setHand(guo.id, [], 4, 4); setHand(bob.id, [card("Dodge", "raining-bob-dodge")], 4, 4); setDeck(game.code, [judgement]); setTurn(game.code, source.seat);
  const started = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "rainingarrows-raining-guo-source" });
  assert.equal(started.status, 200, JSON.stringify(started.data)); await passNegationWindows(game.code, game.members);
  const guoResponse = await state(game.code, guoMember.token); assert.equal(guoResponse.data.currentAction.kind, "response", JSON.stringify(guoResponse.data.currentAction)); assert.equal(guoResponse.data.currentAction.requirement, "dodge");
  const judged = await requestAndSettle("respond", { code: game.code, token: guoMember.token, providerId: "eight_trigrams_dodge" });
  assert.equal(judged.data.room.currentAction.triggerEvent, "judgement_effective", JSON.stringify(judged.data.room.currentAction));
  const pausedGuo = judged.data.room.presentationV2.groupResolution?.participantProgress?.find(({ playerId }) => playerId === guo.id);
  assert.equal(pausedGuo?.outcome, undefined, "a successful judgement does not publish an outcome before its continuation settles");
  const obtained = await requestAndSettle("trigger", { code: game.code, token: guoMember.token, providerId: "guo_jia_jealousy_of_god" });
  assert.equal(obtained.status, 200, JSON.stringify(obtained.data));
  const nextTarget = await state(game.code, bobMember.token);
  assert.equal(nextTarget.status, 200);
  assert.equal(nextTarget.data.currentAction?.kind, "response", JSON.stringify({
    phase: nextTarget.data.phase,
    actionKind: nextTarget.data.currentAction?.kind,
    persisted: query(`SELECT phase || ':' || COALESCE(json_extract(pending_json,'$.kind'),'null') FROM rooms WHERE code=${quote(game.code)}`),
    checkpointStage: JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`))?.stage,
  }));
  assert.equal(nextTarget.data.currentAction.actorId, bob.id);
  assert.ok(nextTarget.data.currentAction.options?.length > 0);
  assert.equal(nextTarget.data.currentAction.requirement, "dodge", JSON.stringify(nextTarget.data.currentAction));
  const guoOutcome = nextTarget.data.presentationV2.groupResolution.participantProgress.find(({ playerId }) => playerId === guo.id);
  assert.deepEqual(guoOutcome, { playerId: guo.id, order: 1, status: "RESOLVED", outcome: "AVOIDED" });
  const observer = (await state(game.code, host.token)).data;
  assert.deepEqual(observer.presentationV2.groupResolution.participantProgress, nextTarget.data.presentationV2.groupResolution.participantProgress, "the proven outcome is public and viewer-equal");
  assert.equal(observer.currentAction.options, undefined, "Dodge capabilities remain private to the active participant");
  const bobAnswered = await requestAndSettle("respond", { code: game.code, token: bobMember.token, cardId: "dodge-raining-bob-dodge" });
  assert.equal(bobAnswered.status, 200, JSON.stringify(bobAnswered.data)); assert.equal(bobAnswered.data.room.phase, "play"); assert.equal(roomCardCount(game.code, judgement.id), 1);
});

test("D101-B resumes a Halberd Eight Trigrams checkpoint into the next target's Deflection", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [sourceMember, guoMember, daqiaoMember, replacementMember] = game.members;
  const [source, guo, daqiao, replacement] = game.room.players;
  assert.ok(source && guo && daqiao && replacement);
  sql(`UPDATE players SET hero='cao-cao' WHERE id=${quote(source.id)}`);
  sql(`UPDATE players SET hero='guo-jia' WHERE id=${quote(guo.id)}`);
  sql(`UPDATE players SET hero='daqiao' WHERE id=${quote(daqiao.id)}`);
  sql(`UPDATE players SET hero='zhao-yun' WHERE id=${quote(replacement.id)}`);
  const attack = card("Attack", "d101-b-halberd-attack");
  const cost = card("Peach", "d101-b-halberd-deflection-cost");
  const judgement = { ...card("Peach", "d101-b-halberd-judgement", "♥"), rank: "3" };
  setEquipment(source.id, { weapon: card("SkyPiercingHalberd", "d101-b-halberd-weapon") });
  setEquipment(guo.id, { armor: card("EightTrigrams", "d101-b-halberd-eight-trigrams") });
  setEquipment(daqiao.id); setEquipment(replacement.id);
  setHand(source.id, [attack], 4, 4); setHand(guo.id, [], 4, 4);
  setHand(daqiao.id, [cost], 4, 4); setHand(replacement.id, [], 4, 4);
  setDeck(game.code, [judgement, card("Dodge", "d101-b-halberd-draw-a"), card("Peach", "d101-b-halberd-draw-b")]);
  setTurn(game.code, source.seat, "play");

  const played = await requestAndSettle("play_card", {
    code: game.code, token: sourceMember.token, cardId: attack.id, targetIds: [guo.id, daqiao.id],
  });
  assert.equal(played.status, 200, JSON.stringify(played.data));
  const guoResponse = await state(game.code, guoMember.token);
  assert.equal(guoResponse.data.currentAction?.kind, "response", JSON.stringify(guoResponse.data.currentAction));
  const judged = await requestAndSettle("respond", {
    code: game.code, token: guoMember.token, providerId: "eight_trigrams_dodge",
  });
  assert.equal(judged.status, 200, JSON.stringify(judged.data));
  assert.equal(judged.data.room.currentAction.triggerEvent, "judgement_effective");
  const obtained = await requestAndSettle("trigger", {
    code: game.code, token: guoMember.token, providerId: "guo_jia_jealousy_of_god",
  });
  assert.equal(obtained.status, 200, JSON.stringify(obtained.data));

  const targetDecision = await state(game.code, daqiaoMember.token);
  assert.equal(targetDecision.data.currentAction?.kind, "trigger", JSON.stringify(targetDecision.data.currentAction));
  assert.equal(targetDecision.data.currentAction.actorId, daqiao.id);
  assert.equal(targetDecision.data.currentAction.triggerEvent, "attack_targeted");
  assert.ok(targetDecision.data.currentAction.triggerOptions.some((option) => option.effectId === "daqiao_deflection"));

  const redirected = await request("trigger", {
    code: game.code, token: daqiaoMember.token, providerId: "daqiao_deflection", cardId: cost.id,
    targetId: replacement.id,
  });
  assert.equal(redirected.status, 200, JSON.stringify(redirected.data));
  const replacementView = await state(game.code, replacementMember.token);
  assert.equal(replacementView.data.currentAction?.kind, "response", JSON.stringify(replacementView.data.currentAction));
  assert.equal(replacementView.data.currentAction.actorId, replacement.id);
  assert.equal(replacementView.data.currentAction.requirement, "dodge");
  assert.equal(replacementView.data.pendingGroup?.cardKind, "SkyPiercingHalberdAttack");
  assert.equal(roomCardCount(game.code, judgement.id), 1);
  const livePending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal(livePending.continuation.heldCards.filter(({ id }) => id === attack.id).length, 1,
    "the Halberd Attack is held by exactly one resumed group continuation");
  assert.equal(roomCardCount(game.code, attack.id), 0, "the held Attack is absent from all physical card zones");
  assert.equal(roomCardCount(game.code, cost.id), 1);
});

test("Legacy privately distributes top two cards and repeats once per damage point", { timeout: 30_000 }, async () => {
  const firstCards = [card("Peach", "legacy-one-a"), card("Dodge", "legacy-one-b"), card("Attack", "legacy-spare")];
  const one = await openGuoDamage({ deckCards: firstCards });
  const privateView = (await state(one.game.code, one.guoMember.token)).data;
  const otherView = (await state(one.game.code, one.game.members[2].token)).data;
  assert.equal(privateView.currentAction.kind, "trigger");
  assert.equal(privateView.causalEnvelope.frames.length, 1);
  assert.equal(privateView.causalEnvelope.activeFrameId, privateView.causalEnvelope.frames[0].frameId);
  assert.equal(privateView.causalEnvelope.frames[0].stage, "DAMAGE");
  assert.equal(privateView.presentationV2.interactionScene?.semantics, "PROVEN");
  assert.equal(privateView.presentationV2.interactionScene?.continuity.relation, "ROOT_FRAME");
  assert.equal(privateView.presentationV2.interactionScene?.sourceId, one.source.id);
  assert.deepEqual(privateView.presentationV2.interactionScene?.targetIds, [one.guo.id]);
  assert.equal(privateView.presentationV2.interactionScene?.decisionActorId, one.guo.id, "ordinary target-owned trigger decision actor remains the target");
  assert.equal(privateView.presentationV2.interactionScene?.activeResolverId, one.guo.id, "ordinary target-owned trigger resolver remains the target");
  assert.deepEqual(privateView.presentationV2.interactionScene?.participantRoles, { sourceId: one.source.id, originalTargetIds: [one.guo.id], activeTargetIds: [one.guo.id], currentParticipantId: one.guo.id, decisionActorId: one.guo.id, activeResolverId: one.guo.id, parentParticipantId: null, participantIds: [] });
  assert.equal(privateView.presentationV2.stableBoundary.kind, "CHOICE");
  assert.equal(privateView.presentationV2.stableBoundary.decisionActorId, one.guo.id);
  const privateRepeat = (await state(one.game.code, one.guoMember.token)).data;
  assert.deepEqual(privateRepeat.presentationV2.interactionScene, privateView.presentationV2.interactionScene);
  assert.deepEqual(privateRepeat.presentationV2.stableBoundary, privateView.presentationV2.stableBoundary);
  assert.deepEqual(otherView.presentationV2.interactionScene, privateView.presentationV2.interactionScene, "root Damage public scene is viewer-stable");
  assert.deepEqual(otherView.presentationV2.stableBoundary, privateView.presentationV2.stableBoundary);
  assert.equal(otherView.currentAction.options, undefined, "root Damage controls remain private to the acting viewer");
  const accepted = await requestAndSettle("trigger", { code: one.game.code, token: one.guoMember.token, providerId: "guo_jia_legacy" });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  const held = (await state(one.game.code, one.guoMember.token)).data;
  const hidden = (await state(one.game.code, one.game.members[2].token)).data;
  assert.equal(held.currentAction.kind, "card_distribution");
  assert.deepEqual(held.currentAction.distribution.cards.map((card) => card.id), [firstCards[0].id, firstCards[1].id]);
  assert.equal(hidden.currentAction.distribution, undefined, "other seats cannot inspect Legacy's held cards");
  assert.equal(JSON.stringify(hidden.currentAction).includes(firstCards[0].id), false);
  const settled = await distributeLegacy(one, one.guo.id);
  assert.deepEqual(settled.room.players.find((player) => player.id === one.guo.id).handCount, 2);
  assert.equal(settled.room.players.find((player) => player.id === one.guo.id).hp, 3);
  assert.equal(settled.room.causalEnvelope, null);
  assert.deepEqual(settled.room.presentationV2.stableBoundary, { kind: "REST", interactionId: null, checkpointId: null, presentationRevision: null, decisionActorId: null });
  const legacyOwner = (await state(one.game.code, one.guoMember.token)).data;
  const legacyObserver = (await state(one.game.code, one.game.members[2].token)).data;
  const distributionEvent = legacyObserver.timeline.find((event) => event.publicFact?.committedOutcome?.changes?.some((change) =>
    change.kind === "CARD_GAINED" && change.fromZone === "DISTRIBUTION"));
  assert.ok(distributionEvent, "completed Legacy distribution publishes its actual recipient count");
  assert.deepEqual(distributionEvent.publicFact.committedOutcome.changes, [
    { kind: "CARD_GAINED", playerId: one.guo.id, amount: 2, fromZone: "DISTRIBUTION", toZone: "HAND" },
  ]);
  assertPublicOutcomeHasH4Owner(legacyObserver, distributionEvent.id);
  assert.equal(JSON.stringify(distributionEvent.publicFact.committedOutcome).includes(firstCards[0].id), false,
    "the public count result excludes the private Legacy card identity");
  const legacyArrivals = legacyOwner.timeline.filter((event) => event.type === "card" && event.privateHandTransfer);
  assert.deepEqual(legacyArrivals.map((event) => event.privateHandTransfer.cardId), [firstCards[0].id, firstCards[1].id]);
  assert.ok(legacyArrivals.every((event) => event.privateHandTransfer.sourceZone === "distribution"
    && event.privateHandTransfer.recipientId === one.guo.id));
  assert.equal(legacyObserver.timeline.some((event) => event.privateHandTransfer), false);
  assert.equal(JSON.stringify(legacyObserver).includes(firstCards[0].id), false);
  assert.equal((await requestAndSettle("trigger", { code: one.game.code, token: one.guoMember.token, providerId: "private_card_distribution", assignments: [] })).status, 409, "stale distribution cannot replay cards");
  assert.ok(privateView.currentAction.triggerOptions.every((option) => option.effectId === "guo_jia_legacy"));
  void otherView;

  const two = await openGuoDamage({ amount: 2, deckCards: [card("Peach", "legacy-two-a"), card("Dodge", "legacy-two-b"), card("Attack", "legacy-two-c"), card("Peach", "legacy-two-d"), card("Attack", "legacy-two-spare")] });
  assert.equal((await state(two.game.code, two.guoMember.token)).data.players.find((player) => player.id === two.guo.id).hp, 2, "Bared Bodied applies one 2-damage event");
  const firstTrigger = await requestAndSettle("trigger", { code: two.game.code, token: two.guoMember.token, providerId: "guo_jia_legacy" });
  assert.equal(firstTrigger.status, 200, JSON.stringify(firstTrigger.data));
  const firstDistribution = await distributeLegacy(two, two.guo.id);
  assert.equal(firstDistribution.room.players.find((player) => player.id === two.guo.id).handCount, 2);
  const secondTriggerView = (await state(two.game.code, two.guoMember.token)).data;
  assert.equal(secondTriggerView.currentAction.kind, "trigger", "a 2-damage event opens a second Legacy opportunity");
  assert.ok(secondTriggerView.currentAction.triggerOptions.some((option) => option.effectId === "guo_jia_legacy"));
  await requestAndSettle("trigger", { code: two.game.code, token: two.guoMember.token, providerId: "guo_jia_legacy" });
  const secondDistribution = await distributeLegacy(two, two.guo.id);
  assert.equal(secondDistribution.room.players.find((player) => player.id === two.guo.id).handCount, 4);
  assert.equal(secondDistribution.room.players.find((player) => player.id === two.guo.id).hp, 2, "Bared Bodied keeps one 2-damage event while Legacy repeats twice");
  const totalHeld = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(two.guo.id)}`));
  assert.deepEqual(totalHeld.map((held) => held.id), ["peach-legacy-two-a", "dodge-legacy-two-b", "attack-legacy-two-c", "peach-legacy-two-d"]);
});

test("delayed Lightning damage keeps one Judgement Interaction across three Legacy opportunities", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [source, guo] = game.room.players;
  const guoMember = game.members[1];
  sql(`UPDATE players SET hero='guo-jia', hp=4, max_hp=4 WHERE id=${quote(guo.id)}`);
  for (const player of game.room.players) setHand(player.id, [], 4, 4);
  const lightning = { ...card("Lightning", "guo-lightning"), suit: "♠", rank: "5" };
  setJudgement(guo.id, [lightning]);
  const legacyCards = [card("Peach", "guo-lightning-a"), card("Dodge", "guo-lightning-b"), card("Attack", "guo-lightning-c"), card("Peach", "guo-lightning-d"), card("Attack", "guo-lightning-e"), card("Dodge", "guo-lightning-f")];
  setDeck(game.code, [{ ...card("Attack", "guo-lightning-judge"), suit: "♠", rank: "6" }, ...legacyCards]);
  setTurn(game.code, guo.seat, "draw");
  const started = await requestAndSettle("draw", { code: game.code, token: guoMember.token, preserveResponse: true });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  await passNegationWindows(game.code, game.members);
  let view = (await state(game.code, guoMember.token)).data;
  if (view.currentAction.triggerEvent === "judgement_effective") {
    const declinedJudgement = await requestAndSettle("decline_trigger", { code: game.code, token: guoMember.token });
    assert.equal(declinedJudgement.status, 200, JSON.stringify(declinedJudgement.data));
    view = (await state(game.code, guoMember.token)).data;
  }
  const damageRoot = view.causalEnvelope;
  assert.ok(damageRoot, "delayed Lightning post-damage reactions retain the Judgement causal root");
  assert.equal(damageRoot.frames.length, 1);
  assert.equal(damageRoot.activeFrameId, damageRoot.frames[0].frameId);
  assert.equal(damageRoot.frames[0].stage, "DAMAGE");
  assert.equal(damageRoot.frames[0].origin.originSourceId, guo.id, "Lightning keeps the delayed activation owner as historical origin");
  assert.deepEqual(damageRoot.frames[0].origin.originalTargetIds, [guo.id]);
  assert.equal(damageRoot.frames[0].current.currentSourceId, null);
  assert.equal(damageRoot.frames[0].current.resolvingPlayerId, guo.id);
  assert.equal(view.currentAction.actorId, guo.id);
  assert.equal(view.presentationV2.interactionScene?.semantics, "PROVEN");
  assert.equal(view.presentationV2.interactionScene?.stage, "DAMAGE");
  assert.equal(view.presentationV2.interactionScene?.interactionId, damageRoot.interactionId);
  assert.equal(view.presentationV2.interactionScene?.rootFrameId, damageRoot.activeFrameId);
  assert.equal(view.presentationV2.interactionScene?.sourceId, guo.id);
  assert.deepEqual(view.presentationV2.interactionScene?.targetIds, [guo.id]);
  assert.equal(view.presentationV2.interactionScene?.currentParticipantId, guo.id);
  assert.equal(view.presentationV2.interactionScene?.activeResolverId, guo.id);
  assert.equal(view.presentationV2.interactionScene?.decisionActorId, guo.id);
  assert.deepEqual(view.presentationV2.interactionScene?.participantRoles, { sourceId: guo.id, originalTargetIds: [guo.id], activeTargetIds: [guo.id], currentParticipantId: guo.id, decisionActorId: guo.id, activeResolverId: guo.id, parentParticipantId: null, participantIds: [] });
  assert.equal(view.presentationV2.stableBoundary.kind, "CHOICE");
  assert.equal(view.presentationV2.stableBoundary.decisionActorId, guo.id);
  assert.ok(view.currentAction.triggerOptions?.some((option) => option.effectId === "guo_jia_legacy"), "the delayed Lightning actor receives private Legacy controls");
  const otherViewer = (await state(game.code, game.members[0].token)).data;
  assert.equal(otherViewer.causalEnvelope.interactionId, damageRoot.interactionId, "the inherited Judgement/Damage root is public and viewer-stable");
  assert.equal(otherViewer.causalEnvelope.checkpoint.checkpointId, damageRoot.checkpoint.checkpointId);
  assert.equal(otherViewer.causalEnvelope.presentationRevision, damageRoot.presentationRevision);
  assert.deepEqual(otherViewer.presentationV2.interactionScene, view.presentationV2.interactionScene);
  assert.deepEqual(otherViewer.presentationV2.stableBoundary, view.presentationV2.stableBoundary);
  const publicSnapshot = { ...view.presentationSnapshot };
  const otherPublicSnapshot = { ...otherViewer.presentationSnapshot };
  delete publicSnapshot.localControl;
  delete otherPublicSnapshot.localControl;
  assert.deepEqual(otherPublicSnapshot, publicSnapshot, "delayed Lightning public snapshot is viewer-stable");
  assert.equal(view.presentationSnapshot.localControl.entitled, true);
  assert.equal(otherViewer.presentationSnapshot.localControl.entitled, false);
  assert.equal(otherViewer.currentAction.triggerOptions?.length, 0, "delayed Lightning controls remain private to the acting viewer");
  const repeated = (await state(game.code, guoMember.token)).data;
  assert.deepEqual(repeated.presentationV2.interactionScene, view.presentationV2.interactionScene);
  assert.deepEqual(repeated.presentationV2.stableBoundary, view.presentationV2.stableBoundary);
  assert.deepEqual(repeated.presentationSnapshot, view.presentationSnapshot, "delayed Lightning repeated read preserves the snapshot");
  const persistedDamage = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal(persistedDamage.actorId, guo.id);
  assert.equal(persistedDamage.causal.interactionId, damageRoot.interactionId);
  assert.equal(persistedDamage.continuation.causal.frameId, damageRoot.activeFrameId);
  for (let index = 0; index < 3; index++) {
    assert.equal(view.currentAction.kind, "trigger", JSON.stringify(view));
    assert.equal(view.currentAction.triggerEvent, "damage_suffered");
    await requestAndSettle("trigger", { code: game.code, token: guoMember.token, providerId: "guo_jia_legacy" });
    await distributeLegacy({ game: { code: game.code }, guoMember }, guo.id);
    view = (await state(game.code, guoMember.token)).data;
    if (index < 2) {
      assert.equal(view.causalEnvelope.interactionId, damageRoot.interactionId, "reopened damage reactions retain the same Interaction");
      assert.equal(view.causalEnvelope.activeFrameId, damageRoot.activeFrameId);
      assert.equal(view.causalEnvelope.presentationRevision, damageRoot.presentationRevision, "same Damage frame does not invent a checkpoint for Legacy re-entry");
      assert.deepEqual(view.presentationV2.interactionScene, otherViewer.presentationV2.interactionScene, "same Damage frame keeps the public scene stable");
    }
  }
  assert.equal(view.causalEnvelope, null, "the inherited Judgement/Damage root clears at final settlement");
  assert.deepEqual(view.presentationV2.stableBoundary, { kind: "REST", interactionId: null, checkpointId: null, presentationRevision: null, decisionActorId: null });
  assert.equal(view.players.find((player) => player.id === guo.id).hp, 1);
  const lightningHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(guo.id)}`));
  assert.ok(legacyCards.every((card) => lightningHand.some((held) => held.id === card.id)), "all three Legacy resolutions transfer their own next two cards");
  void source;
});

test("normal multiplayer lobby starts after four named players join and keeps roles private", async () => {
  const created = await requestAndSettle("create", { name: "Host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.equal(created.data.room.status, "lobby");
  assert.equal(created.data.room.players[0].seat, 0);
  assert.equal(created.data.room.players[0].isHost, true);
  assert.equal(created.data.room.players[0].ready, false);
  assert.equal(created.data.room.players[0].role, null);
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(created.data.room.meId)}`), "human");
  assert.equal(query(`SELECT ready FROM players WHERE id=${quote(created.data.room.meId)}`), "0");

  const members = [{ name: "Host", token: created.data.token }];
  for (const name of ["Alice", "Bob"]) {
    const joined = await requestAndSettle("join", { code: created.data.room.code, name });
    assert.equal(joined.status, 201, JSON.stringify(joined.data));
    members.push({ name, token: joined.data.token });
  }
  assert.deepEqual((await state(created.data.room.code, created.data.token)).data.players.map((player) => player.seat), [0, 1, 2]);
  assert.equal((await requestAndSettle("start", { code: created.data.room.code, token: created.data.token })).status, 409, "a host cannot start below four players");

  const fourth = await requestAndSettle("join", { code: created.data.room.code, name: "Carol" });
  assert.equal(fourth.status, 201);
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(fourth.data.room.meId)}`), "human");
  assert.equal(fourth.data.room.players.find((player) => player.name === "Carol").ready, false, "a joining seat never inherits another player's readiness");
  members.push({ name: "Carol", token: fourth.data.token });
  assert.equal((await requestAndSettle("start", { code: created.data.room.code, token: members[1].token })).status, 403, "only the host can start");
  const started = await requestAndSettle("start", { code: created.data.room.code, token: members[0].token });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.equal(started.data.room.status, "heroes");
  assert.equal((await requestAndSettle("join", { code: created.data.room.code, name: "Late" })).status, 409, "joining closes when the lobby ends");
  assert.equal((await requestAndSettle("start", { code: created.data.room.code, token: members[0].token })).status, 409, "a stale start cannot reset hero selection");

  const lobbyViews = await Promise.all(members.map((member) => state(created.data.room.code, member.token)));
  for (const viewResponse of lobbyViews) {
    const view = viewResponse.data;
    assert.equal(view.players.filter((player) => player.role === "Lord").length, 1);
    const visibleRoles = view.players.filter((player) => player.role !== null);
    assert.equal(visibleRoles.length, view.myRole === "Lord" ? 1 : 2, "only the Lord and the viewer's own role are visible after allocation");
    assert.equal(view.players.find((player) => player.id === view.meId).role, view.myRole, "the viewer sees their own role");
    assert.ok(view.players.filter((player) => player.id !== view.meId && player.role !== null).every((player) => player.role === "Lord"));
  }
});

registerProtectedRuntimeTest("FND-PORT-01A PROTECTED: creates a canonical lobby only through the local route selector", async () => {
  const publicResponse = await fetch(`${baseUrl}/api/rooms`, {
    method: "POST", headers: { "content-type": "application/json", "x-wtk-test-canonical": "1" },
    body: JSON.stringify({ action: "create", name: "Public Legacy Host", writeProtocol: 1 }),
  });
  const publicRoom = await publicResponse.json();
  assert.equal(publicResponse.status, 201, protectedApiStatusDiagnostic("ordinary create", publicResponse));
  const publicRoomId = query(`SELECT id FROM rooms WHERE code=${quote(publicRoom.room.code)}`);
  assert.equal(query(`SELECT write_protocol FROM rooms WHERE id=${quote(publicRoomId)}`), "0",
    "ordinary body and header fields cannot opt into the protected protocol");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_room_control WHERE room_uuid=${quote(publicRoomId)}`), "0");

  const response = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: "Protected Lobby Host" }),
  });
  const data = await response.json();
  assert.equal(response.status, 201, protectedApiStatusDiagnostic("protected create", response));
  assert.equal(typeof data.token, "string");
  assert.equal(data.room.status, "lobby");
  assert.equal(data.room.players.length, 1);
  assert.equal(data.room.players[0].name, "Protected Lobby Host");

  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(data.room.code)}`);
  assert.equal(query(`SELECT host_player_id FROM rooms WHERE id=${quote(roomId)}`), data.room.meId,
    "the returned host identity belongs to this exact room");
  assert.equal(query(`SELECT write_protocol FROM rooms WHERE id=${quote(roomId)}`), "1");
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(roomId)}`), "lobby");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)}`), "1");
  assert.equal(query(`SELECT id FROM players WHERE room_id=${quote(roomId)} AND seat=0 AND name='Protected Lobby Host' AND token_hash=${quote(createHash("sha256").update(data.token).digest("hex"))} AND ready=0 AND controller_type='human' AND is_test_player=0`), data.room.meId,
    "the exact generated host and credential hash are durably present");
  assert.equal(query(`SELECT lifecycle FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`), "active");
  assert.equal(query(`SELECT scheduler_initialized FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`), "0");
  assert.equal(query(`SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`), "1");
  assert.equal(query(`SELECT projection_revision FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`), "1");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01A PROTECTED: joins a canonical lobby through its atomic writer", async () => {
  const createdResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: "Canonical Host" }),
  });
  const created = await createdResponse.json();
  assert.equal(createdResponse.status, 201, protectedApiStatusDiagnostic("protected join fixture create", createdResponse));

  const joinedResponse = await fetch(`${baseUrl}/api/rooms`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "join", code: created.room.code, name: "Canonical Guest" }),
  });
  const joinedText = await joinedResponse.text();
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(created.room.code)}`);
  const control = query(`SELECT scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`);
  const runtimeResponse = await fetch(`${baseUrl}/__test/canonical-permit`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "init", roomId, roomCode: created.room.code }),
  });
  const runtimeText = await runtimeResponse.text();
  assert.equal(joinedResponse.status, 201, protectedApiStatusDiagnostic("protected join", joinedResponse));
  const joined = JSON.parse(joinedText);
  const runtime = JSON.parse(runtimeText);
  assert.equal(typeof joined.token, "string");
  assert.equal(joined.room.players.length, 2);
  assert.equal(joined.room.players[0].id, created.room.meId);
  assert.equal(joined.room.players[0].name, "Canonical Host");
  assert.equal(joined.room.players[1].name, "Canonical Guest");
  assert.equal(joined.room.players[1].seat, 1);
  assert.ok(joined.room.players.every((player) => !Object.hasOwn(player, "token_hash") && !Object.hasOwn(player, "tokenHash")),
    "the lobby projection never exposes stored authentication credentials");

  assert.equal(query(`SELECT id FROM players WHERE room_id=${quote(roomId)} AND seat=1 AND name='Canonical Guest' AND token_hash=${quote(createHash("sha256").update(joined.token).digest("hex"))} AND ready=0 AND controller_type='human' AND is_test_player=0`), joined.room.meId,
    "the issued credential belongs only to the committed seat");
  assert.equal(query(`SELECT host_player_id FROM rooms WHERE id=${quote(roomId)}`), created.room.meId,
    "joining preserves the original host");
  assert.equal(control, "1:2:2:1:1:1", "the atomic effect advanced each room revision once and the exact permit prefix was sealed and acknowledged");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(roomId)}`), "0",
    "the DO ACK reclaims the confirmed committed receipt only after route-side exact receipt validation");
  assert.equal(runtime.state, "ready");
  assert.equal(runtime.allocatedHigh, 1);
  assert.equal(runtime.coveredThrough, 1);
  assert.equal(runtime.confirmedAckThrough, 1);
  assert.equal(runtime.entryCount, 0);
  assert.equal(runtime.alarmAt, null);
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01A PROTECTED: fills only the available seats and rejects a full lobby", async () => {
  const createdResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: "Capacity Host" }),
  });
  const created = await createdResponse.json();
  assert.equal(createdResponse.status, 201, protectedApiStatusDiagnostic("protected capacity fixture create", createdResponse));
  const joined = [];
  for (const name of ["Guest Two", "Guest Three", "Guest Four", "Guest Five", "Guest Six"]) {
    const response = await request("join", { code: created.room.code, name });
    assert.equal(response.status, 201, protectedApiStatusDiagnostic("protected capacity join", response));
    joined.push(response.data);
  }
  assert.deepEqual(joined.map((entry) => entry.room.players.at(-1).seat), [1, 2, 3, 4, 5]);
  const overflow = await request("join", { code: created.room.code, name: "Guest Seven" });
  assert.equal(overflow.status, 409, "the protected capacity matches the legacy classic-player limit");
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(created.room.code)}`);
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)}`), "6");
  assert.equal(query(`SELECT COUNT(DISTINCT seat) FROM players WHERE room_id=${quote(roomId)} AND seat>=0`), "6");
  assert.equal(query(`SELECT host_player_id FROM rooms WHERE id=${quote(roomId)}`), created.room.meId);
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`), "6:6:5:5:5");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01A PROTECTED: rolls back a join when the player insert trigger aborts", async () => {
  const createdResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: "Rollback Host" }),
  });
  const created = await createdResponse.json();
  assert.equal(createdResponse.status, 201, protectedApiStatusDiagnostic("protected rollback fixture create", createdResponse));
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(created.room.code)}`);
  const triggerName = `fnd_port01a_abort_join_${created.room.code.toLowerCase()}`;
  sql(`CREATE TRIGGER ${triggerName} BEFORE INSERT ON players WHEN NEW.room_id=${quote(roomId)} AND NEW.seat=1
    BEGIN SELECT RAISE(ABORT, 'fnd_port01a_injected_player_insert_failure'); END`);
  try {
    const response = await request("join", { code: created.room.code, name: "Rollback Guest" });
    assert.equal(response.status, 503, "an uncommitted or ambiguous D1 effect does not receive a player credential");
    assert.equal(protectedResponseContainsCredentialField(response.data), false,
      "a failed protected join never returns a stored credential field");
    assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)}`), "1");
    assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND seat=1`), "0");
    assert.equal(query(`SELECT scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`), "1:1:1");
    assert.equal(query(`SELECT operation_kind || ':' || state FROM canonical_write_permit WHERE room_uuid=${quote(roomId)} AND sequence=1`), "f1.w01.join:registered");
    assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(roomId)}`), "0");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)}`), "0");
    assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(roomId)}`), "0");
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${triggerName}`);
  }
});

registerProtectedRuntimeTest("FND-PORT-01A PROTECTED: returns the committed seat after the D1 batch response is lost", async () => {
  const createdResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: "Lost Receipt Host" }),
  });
  const created = await createdResponse.json();
  assert.equal(createdResponse.status, 201, "the trusted local fixture creates one protected lobby");
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(created.room.code)}`);

  const armResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "arm-join-commit-response-loss", roomUuid: roomId, code: created.room.code }),
  });
  const armed = await armResponse.json();
  assert.equal(armResponse.status, 200, "the local-only harness arms one join response-loss injection; state=" + String(armed.state ?? "ready"));
  assert.equal(armed.armed, true, "the fixture accepted the exact protected lobby identity");

  const joinedResponse = await fetch(`${baseUrl}/api/rooms`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "join", code: created.room.code, name: "Committed Guest" }),
  });
  const joinedText = await joinedResponse.text();
  const joined = joinedText ? JSON.parse(joinedText) : null;
  assert.equal(joinedResponse.status, 201, "exact D1 receipt readback recovers the committed join without a second HTTP attempt");
  assert.equal(typeof joined?.token, "string", "the successful operation returns its original generated credential");
  assert.equal(joined.room.meId && joined.room.players.some((player) =>
    player.id === joined.room.meId && player.name === "Committed Guest" && player.seat === 1), true,
  "the returned viewer is the single committed seat");
  assert.equal(joined.room.players.some((player) =>
    Object.hasOwn(player, "token_hash") || Object.hasOwn(player, "tokenHash")), false,
  "the lobby projection does not expose stored credentials");

  const injectionResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "join-commit-response-loss-status", roomUuid: roomId, code: created.room.code }),
  });
  const injection = await injectionResponse.json();
  assert.equal(injectionResponse.status, 200, "the local-only harness reports its one-shot result");
  assert.equal(injection.state, "response_lost_after_commit", "the actual Worker D1 batch committed before its result was discarded");

  const expectedHash = createHash("sha256").update(joined.token).digest("hex");
  assert.equal(query(`SELECT CASE WHEN COUNT(*) = 1 AND SUM(token_hash=${quote(expectedHash)}) = 1
    AND SUM(seat=1 AND name='Committed Guest' AND ready=0 AND alive=1
      AND is_test_player=0 AND controller_type='human') = 1 THEN 'exact' ELSE 'mismatch' END
    FROM players WHERE room_id=${quote(roomId)} AND seat=1 AND name='Committed Guest'`), "exact",
  "the returned credential matches the one inserted by the committed transaction");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)}`), "2",
    "the single join request leaves one host and one guest, with no retry insert");
  assert.equal(query(`SELECT scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision
    || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`), "1:2:2:1:1:1",
  "the exact committed receipt was sealed and acknowledged once");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(roomId)}`), "0",
    "the exact acknowledged permit was retired after receipt validation");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(roomId)}`), "0");
});

const registerWp2bReaderTest = process.env.GAME_TEST_PROFILE === "bot-runtime" && process.env.GAME_TEST_WP2B_READER === "1"
  ? test : (name, body) => test(name, { skip: "requires the local WP2-B reader profile and flag" }, body);

registerWp2bReaderTest("FND-PORT-01A PROTECTED: proves WP2-B reader retry and side effects on D1", async () => {
  for (const scenario of ["retry_success", "retry_exhaustion", "same_value_replay"]) {
    const response = await fetch(`${baseUrl}/__test/canonical`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "create-protected-lobby", hostName: "Reader Barrier Host" }),
    });
    const created = await response.json();
    assert.equal(response.status, 201, protectedApiStatusDiagnostic("reader fixture create", response));
    const joined = await request("join", { code: created.room.code, name: "Reader Barrier Guest" });
    assert.equal(joined.status, 201, protectedApiStatusDiagnostic("reader fixture join", joined));
    const code = created.room.code;
    const roomUuid = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
    const viewerId = joined.data.room.meId;
    assert.equal(viewerId !== created.room.meId && joined.data.room.players[1].ready === false, true,
      "the reader fixture is a distinct unready non-host");
    if (scenario === "same_value_replay") {
      const ready = await request("set_ready", { code, token: joined.data.token, ready: true });
      assert.equal(ready.status, 200, protectedApiStatusDiagnostic("reader fixture readiness", ready));
    }
    const result = await runWp2bReaderBarrierScenario({ scenario, code, roomUuid, viewerId, guestToken: joined.data.token });
    assert.equal(result.status, 200, `${scenario}: support status`);
    const data = result.data;
    assert.equal(data?.kind === "wp2b_reader_support" && data.scenario === scenario, true, `${scenario}: support result`);
    assert.equal(data.readerCalls === 1 && data.roomUuidPinned === true, true, `${scenario}: one UUID-pinned reader`);
    assert.deepEqual(data.batchStatementCounts, scenario === "same_value_replay" ? [4, 5] : [4, 5, 4, 5],
      `${scenario}: actual metadata/full batches`);
    const expectedDeltas = scenario === "retry_success" ? [1] : scenario === "retry_exhaustion" ? [1, 1] : [0];
    assert.deepEqual(data.projectionRevisionDeltas, expectedDeltas, `${scenario}: writer projection changes`);
    assert.deepEqual(data.readerProjectionRevisionDeltas,
      scenario === "retry_success" ? [0, 1, 1, 1] : scenario === "retry_exhaustion" ? [0, 1, 1, 2] : [0, 0],
      `${scenario}: reader observes the fenced revisions`);
    assert.equal(data.writerProbeReads === expectedDeltas.length * 2
      && Array.isArray(data.writerTransitions) && data.writerTransitions.length === expectedDeltas.length, true,
    `${scenario}: separate writer probes and transitions`);
    for (const [index, transition] of data.writerTransitions.entries()) {
      assert.equal(transition.acknowledged && transition.roomMeIdMatched && transition.roomCodeMatched
        && transition.readyStateMatched && transition.beforeFenceMatched && transition.sameRoomUuid
        && transition.databaseReadyMatched && transition.receiptAcknowledged && transition.fullBatchMatchesReadback
        && transition.projectionRevisionDelta === expectedDeltas[index]
        && transition.expectedProjectionRevisionDelta === expectedDeltas[index] && transition.ackedThroughDelta === 1
        && transition.permitCountAfter === 0 && transition.scratchCountAfter === 0, true,
      `${scenario}: authenticated writer transition and receipt ${index + 1}`);
    }
    assert.equal(data.readerWriteAttempts === 0 && data.readerUnbatchedQueries === 0
      && data.readerUnknownStatements === 0 && data.nonDatabaseBindingsPassedToReader === 0, true,
    `${scenario}: reader has no writes or side operations`);
    assert.equal(data.readerOutcomeMatches === true, true, `${scenario}: expected reader outcome`);
    if (scenario === "retry_exhaustion") {
      assert.equal(data.resultKind === "unavailable" && data.resultReason === "retry_exhausted"
        && data.exhaustedWithoutSnapshot && !data.finalSnapshotMatchesFence, true, "exhaustion returns no snapshot");
    } else {
      assert.equal(data.resultKind === "protected" && data.resultReason === null && data.resolvedMemberGrantMatches
        && data.selectedGuest && data.finalSnapshotMatchesFence, true, `${scenario}: authorized coherent snapshot`);
    }
  }
});

registerProtectedRuntimeTest("FND-PORT-01A PROTECTED: lets an authenticated non-host update readiness with an exact no-op replay", async () => {
  const createdResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: "Canonical Ready Host" }),
  });
  const created = await createdResponse.json();
  assert.equal(createdResponse.status, 201, protectedApiStatusDiagnostic("protected readiness fixture create", createdResponse));
  const joined = await request("join", { code: created.room.code, name: "Canonical Ready Guest" });
  assert.equal(joined.status, 201, protectedApiStatusDiagnostic("protected readiness join", joined));
  assert.equal(joined.data.room.players[1].ready, false);
  const otherResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: "Different Ready Room" }),
  });
  const other = await otherResponse.json();
  assert.equal(otherResponse.status, 201, protectedApiStatusDiagnostic("second protected readiness fixture create", otherResponse));
  const wrongRoom = await request("set_ready", { code: other.room.code, token: joined.data.token, ready: true });
  assert.equal(wrongRoom.status, 403, "a room member token cannot authorize readiness in another UUID");
  assert.equal(query(`SELECT ready FROM players WHERE id=${quote(other.room.meId)}`), "0");
  const invalidReady = await request("set_ready", { code: created.room.code, token: joined.data.token, ready: "true" });
  assert.equal(invalidReady.status, 400, "the protected API accepts only a boolean readiness value");
  assert.equal(query(`SELECT ready FROM players WHERE id=${quote(joined.data.room.meId)}`), "0");
  const forgedActor = await request("set_ready", { code: created.room.code, token: "invalid-session-token",
    actorId: created.room.meId, ready: true });
  assert.equal(forgedActor.status, 403, "a wrong token cannot borrow an actor ID from the request body");

  const ready = await request("set_ready", { code: created.room.code, token: joined.data.token,
    actorId: created.room.meId, ready: true });
  assert.equal(ready.status, 200, protectedApiStatusDiagnostic("protected readiness update", ready));
  assert.equal(ready.data.room.meId, joined.data.room.meId);
  assert.equal(ready.data.room.players.find((player) => player.id === joined.data.room.meId).ready, true);
  assert.equal(ready.data.room.players[0].ready, false, "a non-host changes only the authenticated member's ready state");
  assert.equal(query(`SELECT ready FROM players WHERE id=${quote(joined.data.room.meId)}`), "1");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=(SELECT id FROM rooms WHERE code=${quote(created.room.code)})`), "3:3:2:2:2");

  const repeated = await request("set_ready", { code: created.room.code, token: joined.data.token, ready: true });
  assert.equal(repeated.status, 200, protectedApiStatusDiagnostic("protected idempotent readiness update", repeated));
  assert.equal(query(`SELECT ready FROM players WHERE id=${quote(joined.data.room.meId)}`), "1");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=(SELECT id FROM rooms WHERE code=${quote(created.room.code)})`), "3:3:3:3:3",
    "the identical ready request is receipted and acknowledged without a false game revision");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=(SELECT id FROM rooms WHERE code=${quote(created.room.code)})`), "0");
});

test("legacy ready keeps success and authorization error responses in oversized lobbies", async () => {
  const created = await request("create", { name: "Legacy Ready Host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const code = created.data.room.code;
  const joined = await request("join", { code, name: "Legacy Ready Guest" });
  assert.equal(joined.status, 201, JSON.stringify(joined.data));

  const unauthorized = await request("set_ready", { code, token: "not-a-room-session", ready: true });
  assert.equal(unauthorized.status, 403);
  const invalid = await request("set_ready", { code, token: joined.data.token, ready: "ready" });
  assert.equal(invalid.status, 400);
  const ready = await request("set_ready", { code, token: joined.data.token, ready: true });
  assert.equal(ready.status, 200, JSON.stringify(ready.data));
  assert.equal(ready.data.room.players.find((player) => player.id === joined.data.room.meId).ready, true);
  assert.equal(ready.data.room.players[0].ready, false, "the legacy member mutation keeps host readiness unchanged");
  assert.equal(query(`SELECT ready FROM players WHERE id=${quote(joined.data.room.meId)}`), "1");

  const oversized = await request("create", { name: "Legacy Eight Ready Host" });
  assert.equal(oversized.status, 201, JSON.stringify(oversized.data));
  const oversizedRoomId = query(`SELECT id FROM rooms WHERE code=${quote(oversized.data.room.code)}`);
  sql(`UPDATE rooms SET max_players=8 WHERE id=${quote(oversizedRoomId)}`);
  for (let seat = 1; seat < 8; seat++) {
    const playerId = `legacy-ready-${oversized.data.room.code}-${seat}`;
    sql(`INSERT INTO players (id, room_id, name, token_hash, seat, connected_at)
      VALUES (${quote(playerId)}, ${quote(oversizedRoomId)}, ${quote(`Legacy Ready Player ${seat + 1}`)},
        ${quote(`legacy-ready-token-${seat}`)}, ${seat}, ${Date.now()})`);
  }
  const oversizedUnauthorized = await request("set_ready", { code: oversized.data.room.code, token: "invalid-session", ready: true });
  assert.equal(oversizedUnauthorized.status, 403, "oversized legacy rooms preserve the invalid-session status");
  const oversizedInvalid = await request("set_ready", { code: oversized.data.room.code, token: oversized.data.token, ready: "yes" });
  assert.equal(oversizedInvalid.status, 400, "oversized legacy rooms preserve readiness validation status");
  const oversizedReady = await request("set_ready", { code: oversized.data.room.code, token: oversized.data.token, ready: true });
  assert.equal(oversizedReady.status, 200, JSON.stringify(oversizedReady.data));
  assert.equal(oversizedReady.data.room.players[0].ready, true,
    "a real eight-player legacy room uses the original authenticated ready update");
  assert.equal(query(`SELECT ready FROM players WHERE id=${quote(oversized.data.room.meId)}`), "1");
});

test("genuine bot seats are host-owned, idempotent, bounded, and never expose a client credential", async () => {
  sql("DELETE FROM bot_demo_rate_limits");
  const created = await requestAndSettle("create", { name: "Bot Host" });
  assert.equal(created.status, 201);
  const { code, meId: hostId } = created.data.room;
  const requestId = crypto.randomUUID();
  const first = await request("add_bot", { code, token: created.data.token, requestId, actorId: "forged-actor", botId: "forged-bot-id" });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  const firstBot = first.data.room.players.find((player) => player.isBot);
  assert.ok(firstBot, "the host can add one genuine bot seat");
  assert.equal(firstBot.isTestPlayer, false);
  assert.equal(firstBot.name, `BOT ${firstBot.seat + 1}`);
  assert.equal(firstBot.role, null);
  assert.equal(firstBot.handCount, 0);
  assert.equal(first.data.room.isTestController, false, "the host token does not gain control of a genuine bot seat");
  assert.equal(first.data.room.botDemoEnabled, true);
  assert.ok(!Object.hasOwn(first.data, "token"), "adding a bot never returns a bot or host token");
  assert.ok(!JSON.stringify(first.data).includes("bot:no-login:"), "the internal no-login marker never enters a room projection");
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(firstBot.id)}`), "bot");
  const botNoLoginMarker = query(`SELECT token_hash FROM players WHERE id=${quote(firstBot.id)}`);
  assert.match(botNoLoginMarker, /^bot:no-login:[0-9a-f-]{36}$/i);
  assert.notEqual(botNoLoginMarker, query(`SELECT token_hash FROM players WHERE id=${quote(hostId)}`));
  assert.notEqual(firstBot.id, "forged-bot-id", "the server generates the bot player ID");
  const botCredentialAttempt = await request("add_bot", { code, token: botNoLoginMarker, requestId: crypto.randomUUID() });
  assert.equal(botCredentialAttempt.status, 403, "the internal no-login marker cannot authenticate through the SHA-256 token lookup");
  assert.equal(query(`SELECT controller_request_id FROM players WHERE id=${quote(firstBot.id)}`), requestId);

  const replay = await request("add_bot", { code, token: created.data.token, requestId });
  assert.equal(replay.status, 200, JSON.stringify(replay.data));
  assert.equal(replay.data.room.players.filter((player) => player.isBot).length, 1, "replaying one request ID does not create a second seat");

  for (let index = 0; index < 2; index++) {
    const added = await request("add_bot", { code, token: created.data.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const capped = await request("add_bot", { code, token: created.data.token, requestId: crypto.randomUUID() });
  assert.equal(capped.status, 409, "one human lobby is capped at three bots");
  const hostView = await state(code, created.data.token);
  assert.equal(hostView.data.players.filter((player) => player.isBot).length, 3);
  assert.equal(hostView.data.players.filter((player) => player.id === hostId).length, 1);
});

test("only the authenticated host can add bots and only genuine bot seats can be removed", async () => {
  sql("DELETE FROM bot_demo_rate_limits");
  const created = await requestAndSettle("create", { name: "Bot Host" });
  assert.equal(created.status, 201);
  const code = created.data.room.code;
  const human = await requestAndSettle("join", { code, name: "Human Player" });
  assert.equal(human.status, 201);
  const requestId = crypto.randomUUID();
  const forgedHost = await request("add_bot", { code, token: human.data.token, requestId, hostId: created.data.room.meId });
  assert.equal(forgedHost.status, 403);
  const unauthenticated = await request("add_bot", { code, requestId: crypto.randomUUID() });
  assert.equal(unauthenticated.status, 403);
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=(SELECT id FROM rooms WHERE code=${quote(code)}) AND controller_type='bot'`), "0");

  const added = await request("add_bot", { code, token: created.data.token, requestId });
  assert.equal(added.status, 201, JSON.stringify(added.data));
  const bot = added.data.room.players.find((player) => player.isBot);
  const mixedTestPlayer = await request("add_test_players", { code, token: created.data.token });
  assert.equal(mixedTestPlayer.status, 409, "legacy Test Players cannot be added to a genuine bot lobby");
  const humanRemoval = await request("remove_bot", { code, token: created.data.token, botId: human.data.room.meId });
  assert.equal(humanRemoval.status, 409, "a host cannot remove a human seat by presenting its ID");
  const forgedRemoval = await request("remove_bot", { code, token: created.data.token, botId: "forged-bot-id" });
  assert.equal(forgedRemoval.status, 409);
  const removed = await request("remove_bot", { code, token: created.data.token, botId: bot.id });
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  assert.equal(removed.data.room.players.some((player) => player.id === bot.id), false);
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(human.data.room.meId)}`), "human");

  const testRoom = await requestAndSettle("create", { name: "Legacy Test Host" });
  assert.equal(testRoom.status, 201);
  const testSeats = await requestAndSettle("add_test_players", { code: testRoom.data.room.code, token: testRoom.data.token });
  assert.equal(testSeats.status, 200);
  const mixedBot = await request("add_bot", { code: testRoom.data.room.code, token: testRoom.data.token, requestId: crypto.randomUUID() });
  assert.equal(mixedBot.status, 409, "genuine bots cannot be added to a Test Player lobby");
  const testSeat = testSeats.data.room.players.find((player) => player.isTestPlayer);
  const testRemoval = await request("remove_bot", { code: testRoom.data.room.code, token: testRoom.data.token, botId: testSeat.id });
  assert.equal(testRemoval.status, 409, "a host cannot remove a legacy Test Player as a bot");
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(testSeat.id)}`), "test");
});

test("bot operations reject a full lobby and cannot mutate seats after start", async () => {
  sql("DELETE FROM bot_demo_rate_limits");
  const full = await requestAndSettle("create", { name: "Full Lobby Host" });
  assert.equal(full.status, 201);
  for (let index = 0; index < 5; index++) {
    const joined = await requestAndSettle("join", { code: full.data.room.code, name: `Human ${index + 1}` });
    assert.equal(joined.status, 201, JSON.stringify(joined.data));
  }
  const fullAdd = await request("add_bot", { code: full.data.room.code, token: full.data.token, requestId: crypto.randomUUID() });
  assert.equal(fullAdd.status, 409, "bot insertion checks the room capacity");

  const startedLobby = await requestAndSettle("create", { name: "Started Lobby Host" });
  assert.equal(startedLobby.status, 201);
  let bot;
  for (let index = 0; index < 3; index++) {
    const added = await request("add_bot", { code: startedLobby.data.room.code, token: startedLobby.data.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
    bot ??= added.data.room.players.find((player) => player.isBot);
  }
  const begin = await requestAndSettle("start", { code: startedLobby.data.room.code, token: startedLobby.data.token });
  assert.equal(begin.status, 200, JSON.stringify(begin.data));
  const lateAdd = await request("add_bot", { code: startedLobby.data.room.code, token: startedLobby.data.token, requestId: crypto.randomUUID() });
  assert.equal(lateAdd.status, 409, "bot insertion closes when the lobby starts");
  const lateRemove = await request("remove_bot", { code: startedLobby.data.room.code, token: startedLobby.data.token, botId: bot.id });
  assert.equal(lateRemove.status, 409, "bot removal closes when the lobby starts");
});

test("server-owned bots use assigned Heroes and canonical draw, end-turn, discard, and decline paths", async () => {
  sql("DELETE FROM bot_demo_rate_limits");
  const created = await requestAndSettle("create", { name: "Canonical Bot Host" });
  assert.equal(created.status, 201);
  const code = created.data.room.code;
  const hostId = created.data.room.meId;
  for (let index = 0; index < 3; index++) {
    const added = await request("add_bot", { code, token: created.data.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const initial = (await state(code, created.data.token)).data;
  const bot = initial.players.find((player) => player.isBot);
  const publicBotAction = await request("bot_step", { code, token: created.data.token, botId: bot.id });
  assert.equal(publicBotAction.status, 404, "bot_step is not a public HTTP action");

  let room = (await requestAndSettle("start", { code, token: created.data.token })).data.room;
  for (let guard = 0; room.status === "heroes" && guard < 8; guard++) {
    const actor = room.players.find((player) => player.id === room.actionPlayerId);
    assert.ok(actor, "Hero selection has a current server actor");
    if (actor.isBot) {
      const chosen = await runBotStep(code, actor.id, { actionRevision: room.actionRevision, decisionId: crypto.randomUUID() });
      assert.equal(chosen.status, 200, JSON.stringify(chosen.data));
      assert.notEqual(chosen.data.code, "UNSUPPORTED_BOT_DECISION");
    } else {
      assert.equal(actor.id, hostId, "the only human seat owns the human selection");
      const selected = room.myHeroOptions[0];
      assert.ok(selected, "the host's private options remain available to the human");
      const result = await requestAndSettle("choose_hero", { code, token: created.data.token, heroId: selected.id });
      assert.equal(result.status, 200, JSON.stringify(result.data));
    }
    room = (await state(code, created.data.token)).data;
  }
  assert.equal(room.status, "playing", "all three bots select only from the normal assigned Hero pools");
  const botPlayer = room.players.find((player) => player.isBot);
  assert.ok(botPlayer);
  sql(`UPDATE players SET role='Rebel',hero='cao-cao',hp=4,max_hp=4 WHERE id=${quote(botPlayer.id)}`);

  assert.equal((await runBotStep(code, hostId)).status, 403, "a human player ID cannot be used as a bot actor");
  const anotherRoom = await requestAndSettle("create", { name: "Other Bot Room" });
  assert.equal(anotherRoom.status, 201);
  assert.equal((await runBotStep(anotherRoom.data.room.code, botPlayer.id)).status, 403, "a bot from another room cannot act here");

  setTurn(code, room.players.find((player) => player.id === hostId).seat, "play");
  const humanTurn = (await state(code, created.data.token)).data;
  const waiting = await runBotStep(code, botPlayer.id, { actionRevision: humanTurn.actionRevision });
  assert.equal(waiting.status, 200);
  assert.equal(waiting.data.state, "waiting_for_human", "the bot driver does not take a human turn");
  assert.equal((await state(code, created.data.token)).data.actionRevision, humanTurn.actionRevision);

  setHand(botPlayer.id, [], 4, 4);
  // This fixture isolates draw, end turn and discard. Active Attack has
  // its own scheduler fixture, so both drawn cards are inert in play.
  setDeck(code, [card("Dodge", "bot-draw-1"), card("Dodge", "bot-draw-2"), card("Peach", "bot-draw-3")]);
  setTurn(code, botPlayer.seat, "draw");
  const beforeDraw = (await state(code, created.data.token)).data;
  const drawDecisionId = crypto.randomUUID();
  const drawn = await runBotStep(code, botPlayer.id, { actionRevision: beforeDraw.actionRevision, decisionId: drawDecisionId });
  assert.equal(drawn.status, 200, JSON.stringify(drawn.data));
  assert.equal(JSON.stringify(drawn.data).includes("drawnCards"), false, "the internal result does not return the bot's private drawn cards");
  const afterDraw = (await state(code, created.data.token)).data;
  assert.equal(afterDraw.phase, "play");
  assert.equal(afterDraw.players.find((player) => player.id === botPlayer.id).handCount, 2);
  const replayedDraw = await runBotStep(code, botPlayer.id, { actionRevision: beforeDraw.actionRevision, decisionId: drawDecisionId });
  assert.equal(replayedDraw.status, 409, "a consumed action revision cannot be replayed");

  const ended = await runBotStep(code, botPlayer.id, { actionRevision: afterDraw.actionRevision, decisionId: crypto.randomUUID() });
  assert.equal(ended.status, 200, JSON.stringify(ended.data));
  assert.notEqual((await state(code, created.data.token)).data.actionPlayerId, botPlayer.id, "the canonical end-turn transition advances away from the bot");

  const handBeforeDiscard = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(botPlayer.id)}`));
  assert.ok(handBeforeDiscard.length >= 2);
  setHand(botPlayer.id, handBeforeDiscard, 1, 4);
  setTurn(code, botPlayer.seat, "discard");
  const beforeDiscard = (await state(code, created.data.token)).data;
  const required = Math.max(0, handBeforeDiscard.length - 1);
  const expectedDiscardIds = handBeforeDiscard.slice(0, required).map((held) => held.id);
  const discarded = await runBotStep(code, botPlayer.id, { actionRevision: beforeDiscard.actionRevision, decisionId: crypto.randomUUID() });
  assert.equal(discarded.status, 200, JSON.stringify(discarded.data));
  const afterDiscard = (await state(code, created.data.token)).data;
  assert.equal(afterDiscard.players.find((player) => player.id === botPlayer.id).handCount, 1, "the canonical discard handler enforces the exact hand limit");
  for (const cardId of expectedDiscardIds) {
    assert.ok(discardIds(code).includes(cardId), `${cardId} is moved into the public discard pile`);
    assert.equal(roomCardCount(code, cardId), 1, `${cardId} remains in exactly one room zone`);
  }

  // Hero assignment above is intentionally real. Fix the attacker's Hero
  // only for this part so a random on-target skill cannot precede Dodge.
  sql(`UPDATE players SET hero='zhang-fei' WHERE id=${quote(hostId)}`);
  const hostAttack = card("Attack", "bot-response-attack");
  setHand(hostId, [hostAttack], 4, 4);
  setHand(botPlayer.id, [], 4, 4);
  setTurn(code, room.players.find((player) => player.id === hostId).seat, "play");
  const opened = await requestAndSettle("play_card", { code, token: created.data.token, cardId: hostAttack.id, targetId: botPlayer.id, preserveResponse: true });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  assert.equal(opened.data.room.actionPlayerId, botPlayer.id, "the engine assigns the response to the targeted bot");
  assert.equal(opened.data.room.currentAction.kind, "response");
  const declined = await runBotStep(code, botPlayer.id, { actionRevision: opened.data.room.actionRevision, decisionId: crypto.randomUUID() });
  assert.equal(declined.status, 200, JSON.stringify(declined.data));
  const afterResponse = (await state(code, created.data.token)).data;
  assert.equal(afterResponse.players.find((player) => player.id === botPlayer.id).hp, 3, "the normal response resolver applies the failed Attack response");
  assert.notEqual(afterResponse.pending?.kind, "response");
});

test("host test seats remain controllable without exposing a mixed human seat", async () => {
  const created = await requestAndSettle("create", { name: "Host" });
  assert.equal(created.status, 201);
  const code = created.data.room.code;
  const joined = await requestAndSettle("join", { code, name: "Alice" });
  assert.equal(joined.status, 201);
  const added = await requestAndSettle("add_test_players", { code, token: created.data.token, name: "Host" });
  assert.equal(added.status, 200, JSON.stringify(added.data));
  assert.equal(added.data.room.players.length, 4);
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(added.data.room.players.find((player) => player.isTestPlayer).id)}`), "test", "legacy Test Players remain explicitly distinct from bots");
  assert.ok(added.data.room.players.filter((player) => player.isTestPlayer).every((player) => !player.isBot));
  assert.deepEqual(added.data.room.players.map((player) => player.name), ["Host", "Alice", "Test Player 3", "Test Player 4"]);
  assert.equal(added.data.room.isTestController, true);
  assert.ok(added.data.room.players.slice(2).every((player) => player.ready));
  const started = await requestAndSettle("start", { code, token: created.data.token, name: "Host" });
  assert.equal(started.status, 200, JSON.stringify(started.data));

  const hostId = added.data.room.players.find((player) => player.name === "Host").id;
  const aliceId = added.data.room.players.find((player) => player.name === "Alice").id;
  const controlledIds = new Set(added.data.room.players.filter((player) => player.id !== aliceId).map((player) => player.id));
  let room = started.data.room;
  const selectedIds = new Set();
  while (room.status === "heroes") {
    const actorId = room.actionPlayerId;
    const actor = room.players.find((player) => player.id === actorId);
    assert.ok(actor, "hero selection always has an authoritative actor");
    const actorToken = controlledIds.has(actor.id) ? created.data.token : joined.data.token;
    const actorView = (await state(code, actorToken)).data;
    assert.equal(actorView.meId, actor.id);
    assert.equal(actorView.isMyAction, true);
    const chosen = actorView.myHeroOptions[0];
    assert.ok(chosen, `the acting ${actor.name} seat has private hero options`);
    if (actor.id === aliceId) {
      const hostView = (await state(code, created.data.token)).data;
      assert.equal(hostView.meId, hostId, "the host token falls back to its own seat for Alice's decision");
      assert.equal(hostView.isMyAction, false);
      assert.equal(hostView.players.find((player) => player.id === aliceId).hero, null, "Alice's hero stays private from the host");
      assert.deepEqual(hostView.myHand, [], "the host view never switches to Alice's private hand");
      const controllerAttempt = await requestAndSettle("choose_hero", { code, token: created.data.token, heroId: chosen.id });
      assert.equal(controllerAttempt.status, 409, "the Test Controller cannot choose for the real player");
      assert.equal(controllerAttempt.data.stale, true);
      assert.equal(controllerAttempt.data.room.players.find((player) => player.id === aliceId).hero, null, "a rejected controller attempt does not mutate the real player");
    }
    const result = await requestAndSettle("choose_hero", { code, token: actorToken, heroId: chosen.id });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    selectedIds.add(actor.id);
    room = result.data.room;
  }
  assert.equal(room.status, "playing");
  for (const id of controlledIds) assert.ok(selectedIds.has(id), "the shared host controller selected every host-owned test seat");
  const generated = room.players.find((player) => controlledIds.has(player.id) && player.id !== hostId);
  assert.ok(generated, "the mixed room has a generated seat owned by the host token");
  setTurn(code, generated.seat, "play");
  const generatedView = (await state(code, created.data.token)).data;
  assert.equal(generatedView.meId, generated.id, "the host token can control its generated seat during gameplay");
  assert.equal(generatedView.isMyTurn, true);
  setTurn(code, room.players.find((player) => player.id === aliceId).seat, "play");
  const aliceTurnHostView = (await state(code, created.data.token)).data;
  assert.equal(aliceTurnHostView.meId, hostId, "the host token does not switch to Alice during gameplay");
  assert.equal(aliceTurnHostView.isMyTurn, false);
});

test("ROOM-6P-GATE-01 new rooms start with the exact Standard role sets for four through six players", async () => {
  const expected = {
    4: { Lord: 1, Loyalist: 1, Rebel: 1, Spy: 1 },
    5: { Lord: 1, Loyalist: 1, Rebel: 2, Spy: 1 },
    6: { Lord: 1, Loyalist: 1, Rebel: 3, Spy: 1 },
  };
  let hostWasNotLord = false;
  for (const count of [4, 5, 6]) {
    const created = await requestAndSettle("create", { name: `Host${count}`, maxPlayers: 10 });
    assert.equal(created.status, 201);
    assert.equal(created.data.room.maxPlayers, 6, "new rooms enforce the current availability cap, ignoring client capacity values");
    const members = [{ name: `Host${count}`, token: created.data.token }];
    for (let seat = 1; seat < count; seat++) {
      const joined = await requestAndSettle("join", { code: created.data.room.code, name: `Player${count}-${seat}` });
      assert.equal(joined.status, 201);
      members.push({ name: `Player${count}-${seat}`, token: joined.data.token });
    }
    if (count === 6) {
      const rejected = await requestAndSettle("join", { code: created.data.room.code, name: "Seventh Player" });
      assert.equal(rejected.status, 409, "the seventh independent player is rejected");
      assert.match(rejected.data.error, /6-player limit/);
      assert.equal((await state(created.data.room.code, members[0].token)).data.players.length, 6, "the room stays at six players after a rejected join");
    }
    const started = await requestAndSettle("start", { code: created.data.room.code, token: members[0].token });
    assert.equal(started.status, 200, JSON.stringify(started.data));
    const views = await Promise.all(members.map((member) => state(created.data.room.code, member.token)));
    const counts = Object.fromEntries(["Lord", "Loyalist", "Rebel", "Spy"].map((role) => [role, 0]));
    for (const viewResponse of views) counts[viewResponse.data.myRole] += 1;
    assert.deepEqual(counts, expected[count]);
    for (const viewResponse of views) {
      const view = viewResponse.data;
      assert.equal(view.players.filter((player) => player.role === "Lord").length, 1);
      assert.equal(view.players.filter((player) => player.role !== null).length, view.myRole === "Lord" ? 1 : 2);
      assert.equal(view.players.find((player) => player.id === view.meId).role, view.myRole);
    }
    if (views[0].data.myRole !== "Lord") hostWasNotLord = true;
  }
  // Role assignment is intentionally shuffled, so the three size samples above
  // can all place the host in the Lord seat by chance. Only sample additional
  // four-player rooms when that rare outcome occurs, with a bounded retry count.
  for (let attempt = 1; !hostWasNotLord && attempt <= 8; attempt++) {
    const created = await requestAndSettle("create", { name: `Role Shuffle Retry ${attempt}` });
    assert.equal(created.status, 201);
    for (let seat = 1; seat < 4; seat++) {
      const joined = await requestAndSettle("join", { code: created.data.room.code, name: `Role Shuffle Player ${attempt}-${seat}` });
      assert.equal(joined.status, 201);
    }
    const started = await requestAndSettle("start", { code: created.data.room.code, token: created.data.token });
    assert.equal(started.status, 200, JSON.stringify(started.data));
    const hostView = await state(created.data.room.code, created.data.token);
    hostWasNotLord = hostView.data.myRole !== "Lord";
  }
  assert.equal(hostWasNotLord, true, "the host is not forced to be Lord");
});

test("ROOM-6P-GATE-01 concurrent joins cannot use the last seat twice", async () => {
  const created = await requestAndSettle("create", { name: "Concurrent Gate Host" });
  for (let seat = 1; seat < 5; seat++) {
    const joined = await requestAndSettle("join", { code: created.data.room.code, name: `Concurrent Player ${seat}` });
    assert.equal(joined.status, 201);
  }
  const finalJoins = await Promise.all([
    requestAndSettle("join", { code: created.data.room.code, name: "Concurrent Player A" }),
    requestAndSettle("join", { code: created.data.room.code, name: "Concurrent Player B" }),
  ]);
  assert.deepEqual(finalJoins.map(({ status }) => status).sort(), [201, 409]);
  assert.equal((await state(created.data.room.code, created.data.token)).data.players.length, 6);
});

test("ROOM-6P-GATE-01 test seats stop at six, legacy oversized lobbies cannot start, and started eight-player games remain playable", async () => {
  const testRoom = await requestAndSettle("create", { name: "Six Seat Host", maxPlayers: 8 });
  assert.equal(testRoom.data.room.maxPlayers, 6);
  const sixSeats = await requestAndSettle("add_test_players", { code: testRoom.data.room.code, token: testRoom.data.token, count: 5 });
  assert.equal(sixSeats.status, 200, JSON.stringify(sixSeats.data));
  assert.equal(sixSeats.data.room.players.length, 6);
  const seventhTestSeat = await requestAndSettle("add_test_players", { code: testRoom.data.room.code, token: testRoom.data.token, count: 1 });
  assert.equal(seventhTestSeat.status, 409);
  assert.equal((await state(testRoom.data.room.code, testRoom.data.token)).data.players.length, 6, "a rejected test-seat request does not partially add players");

  for (const count of [7, 8]) {
    const legacy = await requestAndSettle("create", { name: `Legacy ${count}` });
    const roomId = query(`SELECT id FROM rooms WHERE code=${quote(legacy.data.room.code)}`);
    sql(`UPDATE rooms SET max_players=8 WHERE id=${quote(roomId)}`);
    for (let seat = 1; seat < count; seat++) {
      const playerId = `legacy-${legacy.data.room.code}-${seat}`;
      sql(`INSERT INTO players (id, room_id, name, token_hash, seat, connected_at) VALUES (${quote(playerId)}, ${quote(roomId)}, ${quote(`Legacy Player ${seat + 1}`)}, ${quote(`legacy-token-${seat}`)}, ${seat}, ${Date.now()})`);
    }
    const lobby = await state(legacy.data.room.code, legacy.data.token);
    assert.equal(lobby.data.players.length, count, "legacy participants remain visible");
    const rejectedStart = await requestAndSettle("start", { code: legacy.data.room.code, token: legacy.data.token });
    assert.equal(rejectedStart.status, 409);
    assert.match(rejectedStart.data.error, /4–6 players/);
    const rejectedJoin = await requestAndSettle("join", { code: legacy.data.room.code, name: "Blocked New Join" });
    assert.equal(rejectedJoin.status, 409, "legacy rooms do not admit another participant after the six-player cap");
    assert.match(rejectedJoin.data.error, /current 6-player limit/,
      "an oversized legacy lobby retains the existing capacity error shape");
    assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)}`), String(count),
      "an oversized legacy join never inserts an extra player");
  }

  const roles = ["Lord", "Loyalist", "Loyalist", "Rebel", "Rebel", "Rebel", "Rebel", "Renegade"];
  const heroes = ["guan-yu", "simayi", "zhao-yun", "xiahou-dun", "zhang-liao", "cao-cao", "zhen-ji", "xu-chu"];
  const startedLegacy = await seedPlayingGame({ players: roles.map((role, index) => ({ role, hero: heroes[index] })) });
  assert.equal(startedLegacy.room.players.length, 8);
  const stillReadable = await state(startedLegacy.code, startedLegacy.members[0].token);
  assert.equal(stillReadable.data.status, "playing");
  assert.equal(stillReadable.data.players.length, 8);
  const action = await requestAndSettle("end_turn", { code: startedLegacy.code, token: startedLegacy.members[0].token });
  assert.equal(action.status, 200, JSON.stringify(action.data));
  assert.equal(action.data.room.status, "playing", "the cap does not gate already-started legacy gameplay");
});

test("Wu hero skills complete through the normal semantic API", async () => {
  const qixiGame = await createHumanGame(); const qixiSource = qixiGame.room.players[0]; const qixiTarget = qixiGame.room.players[1];
  const blackCard = card("Peach", "qixi-black", "♣"); const targetCard = card("Peach", "qixi-target");
  sql(`UPDATE players SET hero='gan-ning' WHERE id=${quote(qixiSource.id)}`); setHand(qixiSource.id, [blackCard], 4, 4); setHand(qixiTarget.id, [targetCard], 4, 4); setTurn(qixiGame.code, qixiSource.seat);
  const qixi = await requestAndSettle("trigger", { code: qixiGame.code, token: qixiGame.members[0].token, providerId: "gan_ning_qixi", cardIds: [blackCard.id], targetId: qixiTarget.id });
  assert.equal(qixi.status, 200, JSON.stringify(qixi.data)); assert.equal(qixi.data.room.pendingTargetCard.cardKind, "Dismantle");
  const qixiEvent = qixi.data.room.timeline.find((event) => event.type === "card" && event.card?.id === blackCard.id);
  assert.deepEqual(qixiEvent.publicCardEffects?.[0]?.materials, [{ cardId: blackCard.id, ownerId: qixiSource.id, fromZone: "HAND", toZone: "DISCARD" }]);
  assert.equal(qixiEvent.publicCardEffects?.[0]?.resultingCardKind, "Dismantle");
  assert.equal(qixiEvent.publicCardEffects?.[0]?.outcome, "AS_DISMANTLE");
  assert.equal(qixi.data.room.presentationV2.rootAction?.rootEventId, qixiEvent.id, "the effective Dismantle action remains linked to the real public Qixi play");
  assert.equal(qixi.data.room.presentationV2.rootAction?.cardKind, "Dismantle");
  const qixiChosen = await requestAndSettle("choose_target_card", { code: qixiGame.code, token: qixiGame.members[0].token, targetCardZone: "hand", targetCardIndex: 0 });
  assert.equal(qixiChosen.status, 200, JSON.stringify(qixiChosen.data)); assert.ok(discardIds(qixiGame.code).includes(blackCard.id)); assert.ok(!JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(qixiTarget.id)}`)).some((item) => item.id === targetCard.id));
  const qixiSettlement = qixiChosen.data.room.presentationV2.dismantleSettlements[0];
  assert.equal(qixiSettlement.rootEventId, qixiEvent.id);
  assert.equal(qixiSettlement.rootResolutionId, qixiEvent.resolutionId);
  assert.equal(qixiSettlement.rootInteractionId, qixi.data.room.presentationV2.rootAction.interactionId);
  assert.equal(qixiSettlement.rootFrameId, qixi.data.room.presentationV2.rootAction.rootFrameId);
  assert.deepEqual(qixiSettlement.rootPhysicalCard, blackCard, "the committed settlement carries the actual physical conversion card");
  assert.equal(qixiSettlement.resultingCardKind, "Dismantle");
  const qixiObserver = (await state(qixiGame.code, qixiGame.members[1].token)).data;
  assert.deepEqual(qixiObserver.presentationSnapshot.dismantleSettlements, qixiChosen.data.room.presentationSnapshot.dismantleSettlements, "the proven converted settlement is identical for observers");
  assert.equal(qixiObserver.presentationSnapshot.dismantleSettlements[0].rootPhysicalCard.id, blackCard.id);
  const qixiSettledInput = { pending: null, currentAction: null, actionRevision: "", timeline: qixiChosen.data.room.timeline };
  assert.deepEqual(projectPresentationV2({ ...qixiSettledInput, timeline: qixiSettledInput.timeline.map((event) => event.id === qixiEvent.id ? { ...event, publicCardEffects: [] } : event) }).dismantleSettlements, [], "a converted root without its committed effect proof fails closed");
  assert.deepEqual(projectPresentationV2({ ...qixiSettledInput, timeline: qixiSettledInput.timeline.map((event) => event.id === qixiEvent.id ? { ...event, publicCardEffects: event.publicCardEffects.map((effect) => ({ ...effect, resultingCardKind: "Steal" })) } : event) }).dismantleSettlements, [], "a conversion proof for another effective kind cannot own the Dismantle settlement");

  const kejiGame = await createHumanGame(); const kejiSource = kejiGame.room.players[0]; const oversized = [card("Peach", "keji-1"), card("Peach", "keji-2"), card("Peach", "keji-3")];
  sql(`UPDATE players SET hero='lü-meng' WHERE id=${quote(kejiSource.id)}`); setHand(kejiSource.id, oversized, 2, 4); setTurn(kejiGame.code, kejiSource.seat);
  const keji = await requestAndSettle("end_turn", { code: kejiGame.code, token: kejiGame.members[0].token }); assert.equal(keji.status, 200, JSON.stringify(keji.data)); assert.notEqual(keji.data.room.phase, "discard");

  const kurouGame = await createHumanGame(); const kurouSource = kurouGame.room.players[0]; const kurouDraw = [card("Peach", "kurou-a"), card("Dodge", "kurou-b")];
  sql(`UPDATE players SET hero='huang-gai' WHERE id=${quote(kurouSource.id)}`); setHand(kurouSource.id, [], 4, 4); setDeck(kurouGame.code, kurouDraw); setTurn(kurouGame.code, kurouSource.seat);
  const kurou = await requestAndSettle("trigger", { code: kurouGame.code, token: kurouGame.members[0].token, providerId: "huang_gai_kurou" }); assert.equal(kurou.status, 200, JSON.stringify(kurou.data)); assert.equal(kurou.data.room.players.find((player) => player.id === kurouSource.id).hp, 3); assert.equal(kurou.data.room.myHand.length, 2);

  const zhouGame = await createHumanGame(); const zhouSource = zhouGame.room.players[0]; const zhouDraw = [card("Peach", "yingzi-a"), card("Dodge", "yingzi-b"), card("Attack", "yingzi-c")];
  sql(`UPDATE players SET hero='zhou-yu' WHERE id=${quote(zhouSource.id)}`); setHand(zhouSource.id, [], 3, 3); setDeck(zhouGame.code, zhouDraw); setTurn(zhouGame.code, zhouSource.seat, "draw");
  const yingzi = await requestAndSettle("draw", { code: zhouGame.code, token: zhouGame.members[0].token }); assert.equal(yingzi.status, 200, JSON.stringify(yingzi.data)); assert.equal(yingzi.data.room.myHand.length, 0); assert.equal(yingzi.data.room.currentAction.kind, "trigger"); assert.equal(yingzi.data.room.currentAction.triggerOptions[0].effectId, "zhou_yu_yingzi"); assert.ok(yingzi.data.room.currentAction.legalActions.includes("decline_trigger"));
  const otherSeatView = await state(zhouGame.code, zhouGame.members[1].token); assert.equal(otherSeatView.data.currentAction.triggerOptions.length, 0, "Yingzi is private to Zhou Yu");
  const publicDrawDecision = { semantics: "PROVEN", visibility: "PUBLIC", actorId: zhouSource.id, actionLabels: ["Heroic"], allowSkip: true };
  assert.deepEqual(yingzi.data.room.presentationSnapshot.publicDrawPhaseDecision, publicDrawDecision);
  assert.deepEqual(otherSeatView.data.presentationSnapshot.publicDrawPhaseDecision, publicDrawDecision, "all viewers receive the same public decision without private controls");
  const skippedYingzi = await requestAndSettle("decline_trigger", { code: zhouGame.code, token: zhouGame.members[0].token }); assert.equal(skippedYingzi.status, 200, JSON.stringify(skippedYingzi.data)); assert.equal(skippedYingzi.data.room.myHand.length, 2, "declining Yingzi draws exactly two normal cards");
  assert.equal(skippedYingzi.data.room.presentationSnapshot.publicDrawPhaseDecision, null, "the decision disappears after the Draw Phase advances");

  const acceptedGame = await createHumanGame(); const acceptedSource = acceptedGame.room.players[0];
  sql(`UPDATE players SET hero='zhou-yu' WHERE id=${quote(acceptedSource.id)}`); setHand(acceptedSource.id, [], 3, 3); setDeck(acceptedGame.code, zhouDraw); setTurn(acceptedGame.code, acceptedSource.seat, "draw");
  await requestAndSettle("draw", { code: acceptedGame.code, token: acceptedGame.members[0].token });
  const acceptedYingzi = await requestAndSettle("trigger", { code: acceptedGame.code, token: acceptedGame.members[0].token, providerId: "zhou_yu_yingzi" }); assert.equal(acceptedYingzi.status, 200, JSON.stringify(acceptedYingzi.data)); assert.equal(acceptedYingzi.data.room.myHand.length, 3, "accepting Yingzi draws exactly three normal cards"); assert.equal(acceptedYingzi.data.room.phase, "play");
  assert.equal(acceptedYingzi.data.room.presentationSnapshot.publicDrawPhaseDecision, null);
  const acceptedYingziSnapshot = acceptedYingzi.data.room.presentationSnapshot;
  const acceptedYingziFacts = [
    ...(acceptedYingziSnapshot.publicEventFacts ?? []),
    ...(acceptedYingziSnapshot.retainedPublicEventFacts ?? []),
  ];
  const heroicFact = acceptedYingziFacts.find((fact) => fact.actorId === acceptedSource.id && fact.label === "Heroic");
  assert.ok(heroicFact, "the committed Heroic fact remains in the public result queue after the Draw Phase result");
  assert.equal(heroicFact?.category, "SKILL_USED");
  assert.equal(heroicFact?.actorId, acceptedSource.id);
  assert.equal(heroicFact?.label, "Heroic");
  assert.equal(heroicFact?.outcomeLabel, "drew one additional card");
  const completedDrawFact = acceptedYingziFacts.find((fact) => fact.committedOutcome?.changes?.some((change) =>
    change.kind === "CARD_DRAWN" && change.playerId === acceptedSource.id));
  assert.ok(completedDrawFact, "the committed Draw Phase result is present after Heroic");
  assert.equal(completedDrawFact?.committedOutcome?.changes?.find((change) => change.kind === "CARD_DRAWN")?.amount, 3,
    "the latest public result reports the three cards actually drawn after Heroic");
  const completedDrawNarration = derivePublicInteractionNarration({
    snapshot: acceptedYingziSnapshot,
    players: acceptedYingzi.data.room.players,
    rootEventId: completedDrawFact.rootEventId,
    interactionId: completedDrawFact.identity.interactionId,
    rootFrameId: completedDrawFact.identity.rootFrameId,
    eventId: completedDrawFact.eventId,
  });
  assert.equal(completedDrawNarration?.eventId, completedDrawFact.eventId);
  assert.match(completedDrawNarration?.headline ?? "", /drew 3 cards/, "H4 reports Heroic's actual three-card draw, not only its extra card");
  assert.equal(acceptedYingziSnapshot.retainedPublicEvent?.eventId, completedDrawFact?.eventId,
    "the latest retained event follows the committed public sequence");
  const heroicObserver = await state(acceptedGame.code, acceptedGame.members[1].token);
  const observerDrawNarration = derivePublicInteractionNarration({
    snapshot: heroicObserver.data.presentationSnapshot,
    players: heroicObserver.data.players,
    rootEventId: completedDrawFact.rootEventId,
    interactionId: completedDrawFact.identity.interactionId,
    rootFrameId: completedDrawFact.identity.rootFrameId,
    eventId: completedDrawFact.eventId,
  });
  assert.equal(observerDrawNarration?.headline, completedDrawNarration?.headline);
  assert.deepEqual(heroicObserver.data.presentationSnapshot.retainedPublicEvent, acceptedYingziSnapshot.retainedPublicEvent);
  assert.deepEqual(heroicObserver.data.presentationSnapshot.retainedPublicEventFacts, acceptedYingziSnapshot.retainedPublicEventFacts,
    "every viewer receives the same ordered public result queue");
  assert.equal(JSON.stringify(heroicObserver.data.presentationSnapshot).includes("yingzi-a"), false, "private draw identities stay private");
  assert.notEqual(skippedYingzi.data.room.presentationSnapshot.retainedPublicEvent?.label, "Heroic", "declining does not publish Heroic success");

  const fanjianGame = await createHumanGame(); const fanjianSource = fanjianGame.room.players[0]; const fanjianTarget = fanjianGame.room.players[1]; const concealed = card("Peach", "fanjian-card", "♥"); const spare = card("Dodge", "fanjian-spare", "♠");
  sql(`UPDATE players SET hero='zhou-yu' WHERE id=${quote(fanjianSource.id)}`); setHand(fanjianSource.id, [concealed, spare], 3, 3); setHand(fanjianTarget.id, [], 4, 4); setTurn(fanjianGame.code, fanjianSource.seat);
  const sourceView = await state(fanjianGame.code, fanjianGame.members[0].token);
  const initialOption = sourceView.data.currentAction.triggerOptions.find((option) => option.effectId === "zhou_yu_fanjian");
  assert.ok(initialOption); assert.deepEqual(initialOption.selection, { type: "target", targetIds: [fanjianTarget.id, fanjianGame.room.players[2].id, fanjianGame.room.players[3].id] });
  const fanjian = await requestAndSettle("trigger", { code: fanjianGame.code, token: fanjianGame.members[0].token, providerId: "zhou_yu_fanjian", targetId: fanjianTarget.id }); assert.equal(fanjian.status, 200, JSON.stringify(fanjian.data));
  assert.equal(JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(fanjianSource.id)}`)).length, 2, "activation does not transfer a card");
  const choiceView = await state(fanjianGame.code, fanjianGame.members[1].token); const combinedOption = choiceView.data.currentAction.triggerOptions.find((option) => option.effectId === "zhou_yu_fanjian_choice");
  assert.deepEqual(combinedOption.selection, { type: "choice_and_target_cards", choices: [{ id: "♥", label: "♥ Heart" }, { id: "♦", label: "♦ Diamond" }, { id: "♣", label: "♣ Club" }, { id: "♠", label: "♠ Spade" }], targetId: fanjianSource.id, min: 1, max: 1, eligibleKeys: ["hand:0", "hand:1"] });
  assert.equal(combinedOption.allowDecline, false); assert.equal(JSON.stringify(choiceView.data.currentAction).includes(concealed.id), false);
  const observerChoiceView = await state(fanjianGame.code, fanjianGame.members[2].token);
  assert.equal(observerChoiceView.data.currentAction.triggerOptions.length, 0, "combined suit and anonymous-card choices remain private to the target");
  const partialChoice = await requestAndSettle("trigger", { code: fanjianGame.code, token: fanjianGame.members[1].token, providerId: "zhou_yu_fanjian_choice", choice: "♠" });
  assert.equal(partialChoice.status, 409); assert.equal(partialChoice.data.room.currentAction.triggerOptions[0].selection.type, "choice_and_target_cards");
  const obtained = await requestAndSettle("trigger", { code: fanjianGame.code, token: fanjianGame.members[1].token, providerId: "zhou_yu_fanjian_choice", choice: "♠", cardKeys: ["hand:0"] }); assert.equal(obtained.status, 200, JSON.stringify(obtained.data)); assert.equal(obtained.data.room.players.find((player) => player.id === fanjianTarget.id).hp, 3); assert.deepEqual(JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(fanjianTarget.id)}`)).map((item) => item.id), [concealed.id]); assert.deepEqual(JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(fanjianSource.id)}`)).map((item) => item.id), [spare.id]);
  const revealEvents = obtained.data.room.timeline.filter((event) => event.type === "card" && event.action === "reveal" && event.card.id === concealed.id);
  assert.equal(revealEvents.length, 1, "one combined submission publishes one real-card reveal");
  const duplicate = await requestAndSettle("trigger", { code: fanjianGame.code, token: fanjianGame.members[1].token, providerId: "zhou_yu_fanjian_choice", choice: "♠", cardKeys: ["hand:0"] }); assert.equal(duplicate.status, 409);
});

test("Qixi follows the normalized browser selection contract in multiplayer and host test flow", async () => {
  async function exercise(game, token, label) {
    const source = game.room.players[0]; const target = game.room.players[1];
    const material = card("BorrowedSword", `qixi-browser-${label}`, "♣"); const targetCard = card("Peach", `qixi-browser-target-${label}`);
    sql(`UPDATE players SET hero='gan-ning' WHERE id=${quote(source.id)}`); setHand(source.id, [material], 4, 4); setHand(target.id, [targetCard], 4, 4); setTurn(game.room.code, source.seat);
    const raw = await state(game.room.code, token); const client = normalizeRoomData(raw.data); assert.ok(client, `${label} client state normalizes`);
    const option = client.currentAction?.triggerOptions?.find((candidate) => candidate.effectId === "gan_ning_qixi");
    assert.ok(option, `${label} currentAction contains Gan Ning Qixi`);
    assert.equal(option.selection?.type, "cards");
    assert.ok(option.selection?.eligibleCardIds.includes(material.id), `${label} exposes K♣ Borrowed Sword as eligible material`);
    assert.ok(option.selection?.targetIds?.includes(target.id), `${label} exposes the card-holding target`);
    const cardIds = client.myHand.filter((held) => option.selection?.type === "cards" && option.selection.eligibleCardIds.includes(held.id)).map((held) => held.id).slice(0, 1);
    const targetIds = option.selection?.type === "cards" ? option.selection.targetIds : [];
    assert.deepEqual(cardIds, [material.id], `${label} client selection submits exactly one card`);
    assert.ok(targetIds.includes(target.id), `${label} client selection includes targetId`);
    const context = { actionRevision: client.actionRevision, meId: client.meId, phase: client.phase, pendingKind: client.pending?.kind ?? null, actorId: client.actionPlayerId };
    assert.equal(option.effectId, "gan_ning_qixi");
    assert.equal(context.meId, source.id); assert.equal(context.phase, "play"); assert.equal(context.pendingKind, null); assert.equal(context.actorId, source.id);
    const posted = await requestAndSettle("trigger", { code: game.room.code, token, providerId: option.effectId, cardIds, targetId: target.id, context });
    assert.equal(posted.status, 200, `${label} Qixi POST: ${JSON.stringify(posted.data)}`);
    assert.equal(posted.data.room.phase, "response");
    assert.ok(posted.data.room.pendingTargetCard?.cardKind === "Dismantle" || posted.data.room.currentAction?.requirement === "negate", `${label} enters the shared Burning Bridges continuation`);
    const duplicate = await requestAndSettle("trigger", { code: game.room.code, token, providerId: option.effectId, cardIds, targetId: target.id, context });
    assert.equal(duplicate.status, 409, `${label} duplicate Qixi submission is stale-safe`);
    assert.notEqual((await state(game.room.code, token)).data.phase, "resolving", `${label} duplicate rejection never strands the room in resolving`);
  }

  const multiplayer = await createHumanGame();
  await exercise(multiplayer, multiplayer.members[0].token, "multiplayer");
  const quick = await createTestGame();
  await exercise(quick.data, quick.data.token, "host-test");
});

test("Qixi projects only living targets with affectable cards and keeps material in hand-only scope", async () => {
  for (const [zone, install] of [["hand", (player, value) => setHand(player.id, [value], 4, 4)], ["equipment", (player, value) => setEquipment(player.id, { weapon: value })], ["judgement", (player, value) => setJudgement(player.id, [value])]]) {
    const game = await createHumanGame(); const source = game.room.players[0]; const target = game.room.players[1];
    const material = card("Peach", `qixi-${zone}-material`, "♠"); const targetCard = card("Peach", `qixi-${zone}-target`);
    sql(`UPDATE players SET hero='gan-ning' WHERE id=${quote(source.id)}`); setHand(source.id, [material], 4, 4); setHand(target.id, [], 4, 4); install(target, targetCard); setTurn(game.code, source.seat);
    const view = (await state(game.code, game.members[0].token)).data; const option = view.currentAction.triggerOptions.find((candidate) => candidate.effectId === "gan_ning_qixi");
    assert.ok(option.selection.targetIds.includes(target.id), `${zone}-only target is eligible`); assert.ok(!option.selection.targetIds.includes(source.id), "self is never eligible");
  }

  const cardless = await createHumanGame(); const source = cardless.room.players[0]; const target = cardless.room.players[1]; const material = card("Peach", "qixi-cardless-material", "♣");
  sql(`UPDATE players SET hero='gan-ning' WHERE id=${quote(source.id)}`); setHand(source.id, [material], 4, 4); setHand(target.id, [], 4, 4); setTurn(cardless.code, source.seat);
  const cardlessView = (await state(cardless.code, cardless.members[0].token)).data; const cardlessOption = cardlessView.currentAction.triggerOptions.find((candidate) => candidate.effectId === "gan_ning_qixi");
  assert.ok(!cardlessOption.selection.targetIds.includes(target.id), "a completely cardless target is not projected");
  const rejected = await requestAndSettle("trigger", { code: cardless.code, token: cardless.members[0].token, providerId: "gan_ning_qixi", cardIds: [material.id], targetId: target.id });
  assert.equal(rejected.status, 409); assert.equal((await state(cardless.code, cardless.members[0].token)).data.phase, "play");

  const red = await createHumanGame(); const redSource = red.room.players[0]; const redTarget = red.room.players[1];
  const redCard = card("Peach", "qixi-red-material", "♦"); sql(`UPDATE players SET hero='gan-ning' WHERE id=${quote(redSource.id)}`); setHand(redSource.id, [redCard], 4, 4); setHand(redTarget.id, [card("Peach", "qixi-red-target")], 4, 4); setTurn(red.code, redSource.seat);
  assert.equal((await state(red.code, red.members[0].token)).data.currentAction.triggerOptions?.some((candidate) => candidate.effectId === "gan_ning_qixi") ?? false, false, "red material is not eligible");

  const equippedMaterial = await createHumanGame(); const equippedSource = equippedMaterial.room.players[0]; const equippedTarget = equippedMaterial.room.players[1]; const equipment = card("BorrowedSword", "qixi-equipment-zone", "♣");
  sql(`UPDATE players SET hero='gan-ning' WHERE id=${quote(equippedSource.id)}`); setHand(equippedSource.id, [], 4, 4); setEquipment(equippedSource.id, { weapon: equipment }); setHand(equippedTarget.id, [card("Peach", "qixi-equipment-target")], 4, 4); setTurn(equippedMaterial.code, equippedSource.seat);
  assert.equal((await state(equippedMaterial.code, equippedMaterial.members[0].token)).data.currentAction.triggerOptions?.some((candidate) => candidate.effectId === "gan_ning_qixi") ?? false, false, "equipment already equipped cannot be Qixi material");
});

test("Qixi uses the ordinary Burning Bridges Negation and target-card continuations", async () => {
  const game = await createHumanGame(); const source = game.room.players[0]; const target = game.room.players[1]; const material = card("BorrowedSword", "qixi-negation-material", "♣"); const negation = card("Negation", "qixi-negation"); const targetCard = card("Peach", "qixi-negation-target");
  sql(`UPDATE players SET hero='gan-ning' WHERE id=${quote(source.id)}`); setHand(source.id, [material], 4, 4); setHand(target.id, [negation, targetCard], 4, 4); setTurn(game.code, source.seat);
  const opened = await request("trigger", { code: game.code, token: game.members[0].token, providerId: "gan_ning_qixi", cardIds: [material.id], targetId: target.id });
  assert.equal(opened.status, 200); assert.equal(opened.data.room.actionPlayerId, null); assert.equal(opened.data.room.pendingNegation.actorId, null); assert.equal((await state(game.code, game.members[1].token)).data.currentAction.requirement, "negate");
  const declined = await requestAndSettle("decline_response", { code: game.code, token: game.members[1].token });
  assert.equal(declined.status, 200); assert.equal(declined.data.room.pendingTargetCard.cardKind, "Dismantle");
  const selected = await requestAndSettle("choose_target_card", { code: game.code, token: game.members[0].token, targetCardZone: "hand", targetCardIndex: 1 });
  assert.equal(selected.status, 200); assert.equal(selected.data.room.phase, "play"); assert.ok(discardIds(game.code).includes(material.id)); assert.ok(!JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(target.id)}`)).some((held) => held.id === targetCard.id));

  const negatedGame = await createHumanGame(); const negatedSource = negatedGame.room.players[0]; const negatedTarget = negatedGame.room.players[1]; const negatedMaterial = card("BorrowedSword", "qixi-negated-material", "♠"); const negatingCard = card("Negation", "qixi-negating-card"); const preservedTargetCard = card("Peach", "qixi-negated-target");
  sql(`UPDATE players SET hero='gan-ning' WHERE id=${quote(negatedSource.id)}`); setHand(negatedSource.id, [negatedMaterial], 4, 4); setHand(negatedTarget.id, [negatingCard, preservedTargetCard], 4, 4); setTurn(negatedGame.code, negatedSource.seat);
  const negated = await request("trigger", { code: negatedGame.code, token: negatedGame.members[0].token, providerId: "gan_ning_qixi", cardIds: [negatedMaterial.id], targetId: negatedTarget.id });
  assert.equal(negated.status, 200); const answered = await requestAndSettle("respond", { code: negatedGame.code, token: negatedGame.members[1].token, cardId: negatingCard.id });
  assert.equal(answered.status, 200); assert.equal(answered.data.room.phase, "play"); assert.ok(discardIds(negatedGame.code).includes(negatedMaterial.id)); assert.ok(JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(negatedTarget.id)}`)).some((held) => held.id === preservedTargetCard.id));
});

test("Lü Bu Wushuang requires two Dodges for an Attack", async () => {
  const game = await createHumanGame(); const source = game.room.players[0]; const target = game.room.players[1]; const attack = card("Attack", "wushuang-attack"); const dodges = [card("Dodge", "wushuang-dodge-a"), card("Dodge", "wushuang-dodge-b")];
  sql(`UPDATE players SET hero='lü-bu' WHERE id=${quote(source.id)}`); setHand(source.id, [attack], 4, 4); setHand(target.id, dodges, 4, 4); setTurn(game.code, source.seat);
  const opened = await requestAndSettle("play_card", { code: game.code, token: game.members[0].token, cardId: attack.id, targetId: target.id }); assert.equal(opened.status, 200, JSON.stringify(opened.data)); const response = await state(game.code, game.members[1].token); assert.equal(response.data.currentAction.requirement, "dodge"); assert.equal(response.data.currentAction.options.find((option) => option.providerId === "card").selection.min, 1);
  const first = await requestAndSettle("respond", { code: game.code, token: game.members[1].token, providerId: "card", cardId: dodges[0].id, preserveResponse: true }); assert.equal(first.status, 200, JSON.stringify(first.data)); const persisted = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`)); assert.equal(persisted.requirement.count, 1); const remaining = await state(game.code, game.members[1].token); assert.equal(remaining.data.currentAction.requirement, "dodge"); assert.equal(remaining.data.currentAction.options.find((option) => option.providerId === "card").selection.min, 1); assert.equal(remaining.data.players.find((player) => player.id === target.id).handCount, 1);
  const stale = await request("respond", { code: game.code, token: game.members[1].token, providerId: "card", cardId: dodges[1].id, context: { actionRevision: response.data.actionRevision, meId: target.id, phase: "response", pendingKind: "response", actorId: target.id } }); assert.equal(stale.status, 409);
  const blocked = await requestAndSettle("respond", { code: game.code, token: game.members[1].token, providerId: "card", cardId: dodges[1].id }); assert.equal(blocked.status, 200, JSON.stringify(blocked.data)); assert.equal(blocked.data.room.players.find((player) => player.id === target.id).hp, 4);
});

test("Lü Bu Wushuang accepts conversion providers one semantic Dodge at a time", async () => {
  for (const scenario of [
    { hero: "zhao-yun", firstProvider: "zhao_yun_attack_as_dodge", firstKind: "Attack", secondKind: "Dodge" },
    { hero: "zhen-ji", firstProvider: "zhen_ji_black_card_dodge", firstKind: "Peach", secondKind: "Dodge" },
  ]) {
    const game = await createHumanGame(); const source = game.room.players[0]; const target = game.room.players[1];
    const attack = card("Attack", `wushuang-${scenario.hero}-attack`); const first = card(scenario.firstKind, `wushuang-${scenario.hero}-first`, "♠"); const second = card("Dodge", `wushuang-${scenario.hero}-second`);
    sql(`UPDATE players SET hero='lü-bu' WHERE id=${quote(source.id)}`); sql(`UPDATE players SET hero=${quote(scenario.hero)} WHERE id=${quote(target.id)}`); setHand(source.id, [attack], 4, 4); setHand(target.id, [first, second], 4, 4); setTurn(game.code, source.seat);
    const opened = await requestAndSettle("play_card", { code: game.code, token: game.members[0].token, cardId: attack.id, targetId: target.id }); assert.equal(opened.status, 200, JSON.stringify(opened.data));
    const firstResponse = await requestAndSettle("respond", { code: game.code, token: game.members[1].token, providerId: scenario.firstProvider, cardId: first.id, preserveResponse: true }); assert.equal(firstResponse.status, 200, JSON.stringify(firstResponse.data));
    const persisted = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`)); assert.equal(persisted.requirement.count, 1); assert.equal(persisted.actorId, target.id);
    const secondResponse = await requestAndSettle("respond", { code: game.code, token: game.members[1].token, providerId: "card", cardId: second.id }); assert.equal(secondResponse.status, 200, JSON.stringify(secondResponse.data)); assert.equal(secondResponse.data.room.players.find((player) => player.id === target.id).hp, 4);
  }
});

test("Lü Bu Wushuang keeps a delegated Dodge with the requester between semantic responses", async () => {
  const game = await createHumanGame(); const source = game.room.players[0]; const target = game.room.players[1]; const delegate = game.room.players[2];
  const attack = card("Attack", "wushuang-entourage-attack"); const delegateDodge = card("Dodge", "wushuang-entourage-delegate"); const targetDodge = card("Dodge", "wushuang-entourage-target");
  sql(`UPDATE players SET hero='lü-bu' WHERE id=${quote(source.id)}`); sql(`UPDATE players SET hero='cao-cao', role='Lord' WHERE id=${quote(target.id)}`); sql(`UPDATE players SET hero='xiahou-dun' WHERE id=${quote(delegate.id)}`);
  setHand(source.id, [attack], 4, 4); setHand(target.id, [targetDodge], 4, 4); setHand(delegate.id, [delegateDodge], 4, 4); setTurn(game.code, source.seat);
  const opened = await requestAndSettle("play_card", { code: game.code, token: game.members[0].token, cardId: attack.id, targetId: target.id }); assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const delegated = await requestAndSettle("respond", { code: game.code, token: game.members[1].token, providerId: "cao_cao_hujia", preserveResponse: true }); assert.equal(delegated.status, 200, JSON.stringify(delegated.data));
  const delegateResponse = await state(game.code, game.members[2].token); assert.equal(delegateResponse.data.currentAction.actorId, delegate.id); const answered = await requestAndSettle("respond", { code: game.code, token: game.members[2].token, providerId: "card", cardId: delegateDodge.id, preserveResponse: true }); assert.equal(answered.status, 200, JSON.stringify(answered.data));
  const persisted = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`)); assert.equal(persisted.actorId, target.id); assert.equal(persisted.requirement.count, 1); assert.equal(persisted.delegation, undefined);
  const finished = await requestAndSettle("respond", { code: game.code, token: game.members[1].token, providerId: "card", cardId: targetDodge.id }); assert.equal(finished.status, 200, JSON.stringify(finished.data)); assert.equal(finished.data.room.players.find((player) => player.id === target.id).hp, 4);
});

test("Lü Bu Wushuang reopens after a successful Eight Trigrams Dodge", async () => {
  const game = await createHumanGame(); const source = game.room.players[0]; const target = game.room.players[1]; const attack = card("Attack", "wushuang-trigrams-attack"); const dodge = card("Dodge", "wushuang-trigrams-dodge");
  sql(`UPDATE players SET hero='lü-bu' WHERE id=${quote(source.id)}`); setEquipment(target.id, { armor: card("EightTrigrams", "wushuang-trigrams-armor") }); setHand(source.id, [attack], 4, 4); setHand(target.id, [dodge], 4, 4); setDeck(game.code, [{ ...card("Peach", "wushuang-trigrams-judgement"), suit: "♥", rank: "7" }]); setTurn(game.code, source.seat);
  const opened = await requestAndSettle("play_card", { code: game.code, token: game.members[0].token, cardId: attack.id, targetId: target.id }); assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const judged = await requestAndSettle("respond", { code: game.code, token: game.members[1].token, providerId: "eight_trigrams_dodge", preserveResponse: true }); assert.equal(judged.status, 200, JSON.stringify(judged.data));
  const persistedState = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json) FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal(persistedState.phase, "response", JSON.stringify(persistedState));
  const persisted = JSON.parse(persistedState.pending); assert.equal(persisted.requirement.count, 1, JSON.stringify(persistedState)); assert.equal(persisted.actorId, target.id);
  const finished = await requestAndSettle("respond", { code: game.code, token: game.members[1].token, providerId: "card", cardId: dodge.id }); assert.equal(finished.status, 200, JSON.stringify(finished.data)); assert.equal(finished.data.room.players.find((player) => player.id === target.id).hp, 4);
});

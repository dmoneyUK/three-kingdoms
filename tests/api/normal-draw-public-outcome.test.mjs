import test from "node:test";
import { derivePublicInteractionNarration } from "../../game/public-activity.ts";
import { assertPublicOutcomeHasH4Owner } from "./public-outcome-h4-assertions.mjs";
import { baseUrl, query, quote, sql } from "./harness.mjs";
import { assert, card, createHumanGame, request, setDeck, setHand, setTurn, state } from "./test-support.mjs";

const registerProtectedRuntimeTest = process.env.GAME_TEST_PROFILE === "bot-runtime" ? test : () => {};

function protectedDiagnostic(label, response) {
  return `${label}: http=${Number.isInteger(response?.status) ? response.status : "unavailable"}${typeof response?.data?.error === "string" ? ` error=${response.data.error}` : ""}`;
}

async function createProtectedDrawGame(name, { testRoom = false, lordHero = null } = {}) {
  const create = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: name }),
  });
  const created = await create.json();
  assert.equal(create.status, 201, protectedDiagnostic("protected draw fixture", create));
  const code = created.room.code;
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  const tokensByPlayer = new Map([[created.room.meId, created.token]]);
  if (testRoom) {
    const added = await request("add_test_players", { code, token: created.token, count: 3, name });
    assert.equal(added.status, 200, protectedDiagnostic("add protected draw Test seats", added));
    const enabled = await request("enable_test_room", { code, token: created.token });
    assert.equal(enabled.status, 200, protectedDiagnostic("enable protected draw Test Mode", enabled));
    for (const playerId of query(`SELECT id FROM players WHERE room_id=${quote(roomId)} AND seat >= 0`).split("\n")) {
      tokensByPlayer.set(playerId, created.token);
    }
  } else {
    for (let index = 0; index < 3; index += 1) {
      const joined = await request("join", { code, name: `${name} ${index + 2}` });
      assert.equal(joined.status, 201, protectedDiagnostic("join protected draw seat", joined));
      tokensByPlayer.set(joined.data.room.meId, joined.data.token);
    }
  }
  const started = await request("start", { code, token: created.token });
  assert.equal(started.status, 200, protectedDiagnostic("start protected draw room", started));
  const selected = new Set();
  for (let index = 0; index < 4; index += 1) {
    const actor = JSON.parse(query(`SELECT json_object('id',id,'role',role,'options',hero_options_json) FROM players
      WHERE room_id=${quote(roomId)} AND seat >= 0 AND hero IS NULL
      ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END, seat, id LIMIT 1`));
    assert.ok(actor, "the protected game has a legal current Hero selector");
    const options = JSON.parse(actor.options);
    const preferredHero = actor.role === "Lord" ? lordHero : null;
    const heroId = options.map((hero) => hero.id).find((candidate) => candidate === preferredHero)
      ?? options.map((hero) => hero.id).find((candidate) => !selected.has(candidate));
    assert.ok(heroId, "the selected Hero is legal and unique");
    const chosen = await request("choose_hero", { code, token: tokensByPlayer.get(actor.id), heroId });
    assert.equal(chosen.status, 200, protectedDiagnostic("select protected Hero", chosen));
    selected.add(heroId);
  }
  return { code, roomId, tokensByPlayer };
}

function drawOutcome(view, playerId) {
  const facts = [
    ...(view.presentationSnapshot?.publicEventFacts ?? []),
    ...(view.presentationSnapshot?.retainedPublicEventFacts ?? []),
  ];
  return facts.find((fact) => fact.committedOutcome?.changes?.some((change) =>
    change.kind === "CARD_DRAWN" && change.playerId === playerId));
}

test("legacy normal Draw Phase completes with no physical cards and leaves the hand unchanged", async () => {
  const game = await createHumanGame();
  const actor = game.room.players[0];
  const token = game.members[0].token;
  setHand(actor.id, [], 4, 4);
  setDeck(game.code, []);
  setTurn(game.code, actor.seat, "draw");

  const result = await request("draw", { code: game.code, token });
  assert.equal(result.status, 200, protectedDiagnostic("empty-pool normal draw", result));
  assert.equal(result.data.room.phase, "play", "the empty physical pool still advances to the Play Phase");
  assert.deepEqual(result.data.room.myHand, [], "the exhausted draw does not mutate the authenticated hand");
  assert.equal(result.data.room.log.some((entry) => entry.includes("draws 0 cards")), true,
    "the committed result records the zero-card outcome");
  assert.equal(result.data.drawnCards, undefined, "no private arrival is returned when no card was drawn");
  assert.equal(query(`SELECT hand_json FROM players WHERE id=${quote(actor.id)}`), "[]");
});

test("legacy normal Draw Phase reshuffles discard and conserves both physical zones", async () => {
  const game = await createHumanGame();
  const actor = game.room.players[0];
  const token = game.members[0].token;
  const recyclable = [card("Dodge", "normal-draw-reshuffle-a"), card("Peach", "normal-draw-reshuffle-b")];
  setHand(actor.id, [], 4, 4);
  sql(`UPDATE rooms SET deck_json='[]', discard_json=${quote(JSON.stringify(recyclable))} WHERE code=${quote(game.code)}`);
  setTurn(game.code, actor.seat, "draw");

  const result = await request("draw", { code: game.code, token });
  assert.equal(result.status, 200, protectedDiagnostic("discard-reshuffle normal draw", result));
  assert.equal(result.data.room.phase, "play", "the reshuffled draw advances normally");
  assert.deepEqual(result.data.room.myHand.map((item) => item.id).sort(), recyclable.map((item) => item.id).sort(),
    "both available physical discard cards enter only the actor's hand");
  assert.equal(query(`SELECT deck_json || ':' || discard_json FROM rooms WHERE code=${quote(game.code)}`), "[]:[]",
    "both zones are empty after the two real cards transfer to hand");
  assert.equal(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(actor.id)}`), "2");
  assert.equal(result.data.room.log.some((entry) => entry.includes("shuffled into a new draw deck")), true);
  const fact = drawOutcome(result.data.room, actor.id);
  assert.ok(fact, "the actual reshuffled Draw Phase has one public result");
  assert.equal(fact?.committedOutcome?.changes?.[0]?.amount, 2,
    "the public draw count reports the actual two reshuffled cards without their identities");
  assertPublicOutcomeHasH4Owner(result.data.room, fact.eventId);
  for (const member of game.members.slice(1)) {
    const viewer = (await state(game.code, member.token)).data;
    assert.equal(viewer.timeline.some((event) => event.privateToPlayerId === actor.id && event.type === "card"), false,
      "other viewers receive no face or private association for the drawn cards");
  }
});

test("normal Draw Phase publishes only the actual public draw count to every viewer", async () => {
  const game = await createHumanGame();
  const player = game.room.players[0];
  const drawn = [card("Dodge", "normal-draw-private-a"), card("Peach", "normal-draw-private-b")];
  setHand(player.id, [], 3, 4);
  setDeck(game.code, drawn);
  setTurn(game.code, player.seat, "draw");

  const result = await request("draw", { code: game.code, token: game.members[0].token });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.deepEqual(result.data.room.myHand.map((item) => item.id), drawn.map((item) => item.id));

  const fact = drawOutcome(result.data.room, player.id);
  assert.ok(fact, "the committed ordinary Draw Phase has one typed public result");
  assertPublicOutcomeHasH4Owner(result.data.room, fact.eventId);
  assert.deepEqual(fact.committedOutcome.changes, [
    { kind: "CARD_DRAWN", playerId: player.id, amount: 2, fromZone: "DECK", toZone: "HAND" },
  ]);
  assert.equal(fact.committedOutcome.eventId, fact.eventId);
  const committedEvent = result.data.room.timeline.find((event) => event.id === fact.eventId);
  assert.ok(committedEvent, "the public result binds to its committed timeline event");
  assert.equal(fact.committedOutcome.order, committedEvent.publicSequence);
  const privateDrawEvents = result.data.room.timeline.filter((event) => event.type === "card"
    && event.action === "draw" && event.privateToPlayerId === player.id
    && drawn.some((item) => item.id === event.card.id));
  assert.equal(privateDrawEvents.length, 2, "the authenticated drawer receives both private physical arrivals");
  for (const event of privateDrawEvents) {
    assert.equal(event.privateHandTransfer?.rootEventId, fact.eventId,
      "each private face is linked to the exact committed normal Draw Phase H4 event");
  }
  const narration = derivePublicInteractionNarration({
    snapshot: result.data.room.presentationSnapshot,
    players: result.data.room.players,
    rootEventId: fact.rootEventId,
    interactionId: fact.identity.interactionId,
    rootFrameId: fact.identity.rootFrameId,
    eventId: fact.eventId,
  });
  assert.equal(narration?.eventId, fact.eventId, "the committed normal draw enters the shared H4 consumer");
  assert.match(narration?.headline ?? "", /drew 2 cards/, "H4 reports the two cards actually drawn");

  for (const member of game.members) {
    const viewer = (await state(game.code, member.token)).data;
    assert.deepEqual(drawOutcome(viewer, player.id), fact, "all viewers receive the identical public draw fact");
    assertPublicOutcomeHasH4Owner(viewer, fact.eventId);
    const viewerNarration = derivePublicInteractionNarration({
      snapshot: viewer.presentationSnapshot,
      players: viewer.players,
      rootEventId: fact.rootEventId,
      interactionId: fact.identity.interactionId,
      rootFrameId: fact.identity.rootFrameId,
      eventId: fact.eventId,
    });
    assert.equal(viewerNarration?.headline, narration?.headline, "every viewer receives the same public H4 copy");
    const publicFacts = JSON.stringify([
      ...(viewer.presentationSnapshot?.publicEventFacts ?? []),
      ...(viewer.presentationSnapshot?.retainedPublicEventFacts ?? []),
    ]);
    for (const drawnCard of drawn) assert.equal(publicFacts.includes(drawnCard.id), false, "the public result contains no private card identity");
    if (member.token !== game.members[0].token) {
      assert.equal(viewer.timeline.some((event) => event.type === "card" && event.privateToPlayerId === player.id), false,
        "other viewers receive no private draw association or physical card face");
    }
  }
});

registerProtectedRuntimeTest("FND-PORT-02B PROTECTED: normal draw atomically commits actual cards and exact canonical revisions", async () => {
  const game = await createProtectedDrawGame("Protected W04 normal draw");
  const room = JSON.parse(query(`SELECT json_object('turn_seat',turn_seat,'phase',phase,'deck',deck_json,'turn_epoch',turn_epoch)
    FROM rooms WHERE id=${quote(game.roomId)}`));
  assert.equal(room.phase, "draw", "the canonical initial deal opens the Lord's first Draw Phase");
  const lord = JSON.parse(query(`SELECT json_object('id',id,'seat',seat,'hand',hand_json) FROM players
    WHERE room_id=${quote(game.roomId)} AND role='Lord'`));
  assert.ok(lord, "the protected match has a Lord as the first active draw actor");
  const initialHand = JSON.parse(lord.hand);
  const originalDeck = JSON.parse(room.deck);
  const drawn = originalDeck.slice(0, 2);
  assert.equal(drawn.length, 2, "the initial deal leaves a normal two-card draw available");
  const before = query(`SELECT c.scheduling_revision || ':' || c.projection_revision || ':' || c.reserved_high || ':' || c.sealed_through || ':' || c.acked_through
    FROM canonical_room_control c WHERE c.room_uuid=${quote(game.roomId)}`);

  const result = await request("draw", { code: game.code, token: game.tokensByPlayer.get(lord.id) });
  const permitState = result.status === 200 ? "committed" : query(`SELECT operation_kind || ':' || state || ':' || COALESCE(reason,'none')
    FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)} ORDER BY sequence DESC LIMIT 1`);
  const controlState = result.status === 200 ? "committed" : query(`SELECT lifecycle || ':' || reserved_high || ':' || scheduling_revision || ':' || projection_revision || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`);
  assert.equal(result.status, 200, `${protectedDiagnostic("canonical protected normal draw", result)} permit=${permitState} control=${controlState}`);
  const expectedHandIds = [...initialHand, ...drawn].map((item) => item.id);
  const returnedHandIds = result.data.room.myHand.map((item) => item.id);
  assert.equal(returnedHandIds.length === expectedHandIds.length
    && returnedHandIds.every((id, index) => id === expectedHandIds[index]), true,
  "the protected draw response contains the exact expected private hand");
  assert.equal(query(`SELECT phase FROM rooms WHERE id=${quote(game.roomId)}`), "play");
  assert.equal(result.data.room.currentAction.kind, "turn", "the normal draw resolves into the same actor's Play Phase");
  assert.equal(result.data.room.currentAction.legalActions.includes("end_turn")
    && !result.data.room.currentAction.legalActions.includes("draw"), true,
  "the next projected action is legal Play/turn completion, not a second draw");
  assert.equal(query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`) === JSON.stringify(originalDeck.slice(2)), true,
    "the authoritative deck advanced by exactly the two drawn cards");
  assert.equal(query(`SELECT hand_json FROM players WHERE id=${quote(lord.id)}`) === JSON.stringify([...initialHand, ...drawn]), true,
    "the authoritative private hand matches the expected canonical draw");

  const after = query(`SELECT c.scheduling_revision || ':' || c.projection_revision || ':' || c.reserved_high || ':' || c.sealed_through || ':' || c.acked_through
    FROM canonical_room_control c WHERE c.room_uuid=${quote(game.roomId)}`);
  const [beforeS, beforeP, beforeReserved, beforeSealed, beforeAcked] = before.split(":").map(Number);
  const [afterS, afterP, afterReserved, afterSealed, afterAcked] = after.split(":").map(Number);
  assert.equal(afterS, beforeS + 1);
  assert.equal(afterP, beforeP + 1);
  assert.equal(afterReserved, beforeReserved + 1);
  assert.equal(afterSealed, beforeSealed + 1);
  assert.equal(afterAcked, beforeAcked + 1);
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}`), "0",
    "the successful canonical ACK reclaimed the committed permit row");
  const committedState = query(`SELECT phase || ':' || deck_json || ':' || (SELECT hand_json FROM players WHERE id=${quote(lord.id)})
    FROM rooms WHERE id=${quote(game.roomId)}`);
  const committedControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`);
  const duplicate = await request("draw", { code: game.code, token: game.tokensByPlayer.get(lord.id) });
  assert.equal(duplicate.status, 409, protectedDiagnostic("duplicate protected draw request", duplicate));
  assert.equal(query(`SELECT phase || ':' || deck_json || ':' || (SELECT hand_json FROM players WHERE id=${quote(lord.id)})
    FROM rooms WHERE id=${quote(game.roomId)}`), committedState,
  "the duplicate action is rejected without transferring a second set of cards");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`), committedControl,
  "a duplicate draw does not advance revisions or create a second canonical receipt");
});

registerProtectedRuntimeTest("FND-PORT-02B PROTECTED: concurrent stale Draw Phase requests commit one physical draw", async () => {
  const game = await createProtectedDrawGame("Protected W04 concurrent draw");
  const room = JSON.parse(query(`SELECT json_object('phase',phase,'deck',deck_json) FROM rooms WHERE id=${quote(game.roomId)}`));
  const lord = JSON.parse(query(`SELECT json_object('id',id,'hand',hand_json) FROM players
    WHERE room_id=${quote(game.roomId)} AND role='Lord'`));
  const originalHand = JSON.parse(lord.hand);
  const originalDeck = JSON.parse(room.deck);
  const beforeControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`).split(":").map(Number);
  assert.equal(room.phase, "draw");

  const responses = await Promise.all([
    request("draw", { code: game.code, token: game.tokensByPlayer.get(lord.id) }),
    request("draw", { code: game.code, token: game.tokensByPlayer.get(lord.id) }),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409],
    `one canonical draw wins and the stale concurrent request is rejected: ${responses.map((response) => response.status).join(",")}`);
  const committed = responses.find((response) => response.status === 200);
  assert.ok(committed);
  const drawn = originalDeck.slice(0, 2);
  assert.deepEqual(query(`SELECT hand_json FROM players WHERE id=${quote(lord.id)}`),
    JSON.stringify([...originalHand, ...drawn]), "the concurrent requests transfer exactly one two-card draw");
  assert.equal(query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`), JSON.stringify(originalDeck.slice(2)));
  assert.equal(committed.data.room.phase, "play", "the winning operation advances from Draw to Play once");
  const afterControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`).split(":").map(Number);
  assert.deepEqual(afterControl.map((value, index) => value - beforeControl[index]), [1, 1, 1, 1, 1],
    "the stale request creates no second revision, permit reservation, seal or ACK");
});

registerProtectedRuntimeTest("FND-PORT-02B PROTECTED: Zhou Yu's supported extra draw is committed after its real trigger decision", async () => {
  const game = await createProtectedDrawGame("Protected W04 Yingzi", { testRoom: true, lordHero: "zhou-yu" });
  const lord = JSON.parse(query(`SELECT json_object('id',id,'seat',seat,'hand',hand_json) FROM players
    WHERE room_id=${quote(game.roomId)} AND role='Lord'`));
  const room = JSON.parse(query(`SELECT json_object('deck',deck_json,'phase',phase) FROM rooms WHERE id=${quote(game.roomId)}`));
  assert.equal(room.phase, "draw");
  assert.equal(query(`SELECT hero FROM players WHERE id=${quote(lord.id)}`), "zhou-yu",
    "the authenticated Test Mode roster selected the deterministic supported draw modifier");
  const originalHand = JSON.parse(lord.hand);
  const originalDeck = JSON.parse(room.deck);
  const before = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`).split(":").map(Number);

  const opened = await request("draw", { code: game.code, token: game.tokensByPlayer.get(lord.id) });
  assert.equal(opened.status, 200, protectedDiagnostic("open protected Yingzi draw decision", opened));
  assert.equal(opened.data.room.phase, "response", "the existing optional draw trigger opens before any draw settlement");
  assert.deepEqual(opened.data.room.currentAction.triggerOptions.map((option) => option.effectId), ["zhou_yu_yingzi"]);
  assert.equal(query(`SELECT hand_json FROM players WHERE id=${quote(lord.id)}`), JSON.stringify(originalHand),
    "opening the trigger does not move any physical card");

  const settled = await request("trigger", { code: game.code, token: game.tokensByPlayer.get(lord.id), providerId: "zhou_yu_yingzi" });
  assert.equal(settled.status, 200, protectedDiagnostic("commit protected Yingzi draw", settled));
  assert.equal(settled.data.room.phase, "play");
  const expectedHand = [...originalHand, ...originalDeck.slice(0, 3)];
  assert.equal(JSON.stringify(settled.data.room.myHand.map((item) => item.id))
    === JSON.stringify(expectedHand.map((item) => item.id)), true,
  "the authenticated Lord receives exactly two normal cards plus one supported modifier card");
  assert.equal(query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`) === JSON.stringify(originalDeck.slice(3)), true,
    "the protected deck advances by exactly the three physically drawn cards");
  const fact = drawOutcome(settled.data.room, lord.id);
  assert.equal(fact?.committedOutcome?.changes?.[0]?.amount, 3,
    "the public H4 result reports only the actual modifier-adjusted draw count");
  assert.ok(fact, "the modifier-adjusted draw publishes a typed public outcome");
  assertPublicOutcomeHasH4Owner(settled.data.room, fact.eventId);
  const after = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`).split(":").map(Number);
  assert.deepEqual(after.map((value, index) => value - before[index]), [2, 2, 2, 2, 2],
    "trigger open and physical draw settlement each receive one exact canonical commit and ACK");
  for (const drawn of originalDeck.slice(0, 3)) {
    assert.equal(settled.data.room.timeline.some((entry) => entry.type === "card" && entry.privateToPlayerId === lord.id
      && entry.card?.id === drawn.id), true, "only the drawer projection contains each physical drawn card");
  }
  const publicView = (await state(game.code, game.tokensByPlayer.get(lord.id), false, query(`SELECT id FROM players WHERE room_id=${quote(game.roomId)} AND role='Rebel'`))).data;
  const publicJson = JSON.stringify(publicView.presentationSnapshot?.publicEventFacts ?? []);
  assert.equal(originalDeck.slice(0, 3).some((drawn) => publicJson.includes(drawn.id)), false,
    "the public draw result contains no private card identity");
});

registerProtectedRuntimeTest("FND-PORT-02B PROTECTED: Xu Chu's supported reduced draw commits its skill state and one physical card", async () => {
  const game = await createProtectedDrawGame("Protected W04 Bared Bodied", { testRoom: true, lordHero: "xu-chu" });
  const lord = JSON.parse(query(`SELECT json_object('id',id,'hand',hand_json) FROM players
    WHERE room_id=${quote(game.roomId)} AND role='Lord'`));
  const originalHand = JSON.parse(lord.hand);
  const originalDeck = JSON.parse(query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`));
  const before = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`).split(":").map(Number);

  const opened = await request("draw", { code: game.code, token: game.tokensByPlayer.get(lord.id) });
  assert.equal(opened.status, 200, protectedDiagnostic("open protected Bared Bodied decision", opened));
  assert.deepEqual(opened.data.room.currentAction.triggerOptions.map((option) => option.effectId), ["xu_chu_bared_bodied"]);
  const settled = await request("trigger", { code: game.code, token: game.tokensByPlayer.get(lord.id), providerId: "xu_chu_bared_bodied" });
  assert.equal(settled.status, 200, protectedDiagnostic("commit protected Bared Bodied draw", settled));
  assert.equal(settled.data.room.phase, "play");
  assert.equal(settled.data.room.myHand.length, originalHand.length + 1,
    "the authenticated actor receives exactly one card after the supported minus-one modifier");
  assert.equal(query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`) === JSON.stringify(originalDeck.slice(1)), true,
    "the protected deck advances by exactly the one physical card drawn");
  assert.equal(query(`SELECT json_extract(skill_state_json,'$.baredBodiedActive') FROM rooms WHERE id=${quote(game.roomId)}`), "1",
    "the existing per-turn Bared Bodied state is part of the same canonical settlement");
  const fact = drawOutcome(settled.data.room, lord.id);
  assert.ok(fact, "the reduced draw publishes one typed public result");
  assert.equal(fact.committedOutcome.changes[0].amount, 1,
    "public H4 reports the actual one-card result, not the unmodified draw count");
  assertPublicOutcomeHasH4Owner(settled.data.room, fact.eventId);
  const after = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`).split(":").map(Number);
  assert.deepEqual(after.map((value, index) => value - before[index]), [2, 2, 2, 2, 2]);
});

registerProtectedRuntimeTest("FND-PORT-02B PROTECTED: Zhang Liao replacement transfers from two distinct legal sources atomically", async () => {
  const game = await createProtectedDrawGame("Protected W04 two-source replacement", { testRoom: true, lordHero: "zhang-liao" });
  const roster = JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role,'hand',hand_json))
    FROM (SELECT id,seat,role,hand_json FROM players WHERE room_id=${quote(game.roomId)} AND seat >= 0 ORDER BY seat)`));
  const source = roster.find((player) => player.role === "Lord");
  const opponents = roster.filter((player) => player.id !== source.id);
  const targets = opponents.slice(0, 2);
  const observer = opponents[2];
  assert.equal(query(`SELECT hero FROM players WHERE id=${quote(source.id)}`), "zhang-liao",
    "the legal Test Mode Lord is the deterministic replacement-skill source");
  assert.equal(targets.length, 2);
  assert.equal(targets.every((player) => JSON.parse(player.hand).length === 4), true,
    "both selected sources have current physical hand cards");
  const originalDeck = query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`);
  const originalPhysicalCount = roster.reduce((count, player) => count + JSON.parse(player.hand).length, 0);
  const before = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`).split(":").map(Number);

  const opened = await request("draw", { code: game.code, token: game.tokensByPlayer.get(source.id) });
  assert.equal(opened.status, 200, protectedDiagnostic("open protected two-source Assault", opened));
  const assault = opened.data.room.currentAction.triggerOptions.find((option) => option.effectId === "zhang_liao_assault");
  assert.ok(assault, "the existing Draw Phase trigger resolver offers Assault for the current Zhang Liao actor");
  assert.equal(assault.selection.type === "target" && assault.selection.min === 1 && assault.selection.max === 2
    && assault.selection.targetIds.length === 3 && opponents.every((player) => assault.selection.targetIds.includes(player.id)), true,
  "the current trigger exposes all three legal opponents without leaking IDs in diagnostics");
  assert.equal(query(`SELECT phase FROM rooms WHERE id=${quote(game.roomId)}`), "response",
    "opening the optional replacement does not claim the draw settlement");

  const result = await request("trigger", { code: game.code, token: game.tokensByPlayer.get(source.id),
    providerId: "zhang_liao_assault", targetIds: targets.map((player) => player.id) });
  assert.equal(result.status, 200, protectedDiagnostic("commit protected two-source Assault", result));
  assert.equal(result.data.room.phase, "play");
  assert.equal(query(`SELECT deck_json FROM rooms WHERE id=${quote(game.roomId)}`), originalDeck,
    "the replacement uses source hands and does not consume the normal draw pile");
  assert.equal(targets.every((player) => query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(player.id)}`) === "3"), true,
    "each distinct legal source loses exactly one physical card");
  const sourceHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(source.id)}`));
  assert.equal(sourceHand.length, 6, "the current actor receives exactly one card from each selected source");
  assert.equal(query(`SELECT SUM(json_array_length(hand_json)) FROM players WHERE room_id=${quote(game.roomId)} AND seat >= 0`),
    String(originalPhysicalCount), "the physical hand-card count is conserved across both transfers");
  const transferEvents = result.data.room.timeline.filter((event) => event.publicFact?.committedOutcome?.changes
    ?.some((change) => change.kind === "CARD_TRANSFERRED"));
  assert.equal(transferEvents.length, 1, "the replacement has one committed public H4 result");
  const transferFact = transferEvents[0].publicFact;
  assertPublicOutcomeHasH4Owner(result.data.room, transferEvents[0].id);
  const transfers = transferFact.committedOutcome.changes.filter((change) => change.kind === "CARD_TRANSFERRED");
  assert.equal(transfers.length === 2 && transfers.every((change) => change.toPlayerId === source.id && change.amount === 1
    && change.fromZone === "HAND" && change.toZone === "HAND")
    && new Set(transfers.map((change) => change.fromPlayerId)).size === 2, true,
  "the public outcome records two distinct source-to-actor transfers without card identities");
  const privateArrivals = result.data.room.timeline.filter((event) => event.type === "card"
    && event.privateToPlayerId === source.id && event.privateHandTransfer?.sourceZone === "hand");
  assert.equal(privateArrivals.length === 2 && new Set(privateArrivals.map((event) => event.privateHandTransfer.sourcePlayerId)).size === 2
    && privateArrivals.every((event) => sourceHand.some((item) => item.id === event.card?.id)), true,
  "the authenticated recipient gets one private physical card from each distinct source");
  assert.equal(JSON.stringify(transferFact).includes("cardId"), false,
    "the public outcome contains no physical card identifier field");
  const observerView = (await state(game.code, game.tokensByPlayer.get(observer.id), false, observer.id)).data;
  assert.equal(privateArrivals.some((arrival) => JSON.stringify(observerView.timeline).includes(arrival.card?.id)), false,
    "an uninvolved viewer receives no transferred card face");
  const after = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`).split(":").map(Number);
  assert.deepEqual(after.map((value, index) => value - before[index]), [2, 2, 2, 2, 2],
    "the optional trigger and physical transfers are independently committed and acknowledged exactly once");
});

registerProtectedRuntimeTest("FND-PORT-02B PROTECTED: a required private-hand write failure rolls back the draw transition", async () => {
  const game = await createProtectedDrawGame("Protected W04 player rollback");
  const lord = JSON.parse(query(`SELECT json_object('id',id,'hand',hand_json) FROM players
    WHERE room_id=${quote(game.roomId)} AND role='Lord'`));
  const trigger = `aip_w04_p_${crypto.randomUUID().replaceAll("-", "")}`;
  const before = query(`SELECT status || ':' || phase || ':' || turn_seat || ':' || turn_epoch || ':' || deck_json || ':' || pending_json
    FROM rooms WHERE id=${quote(game.roomId)}`);
  const handBefore = query(`SELECT hand_json FROM players WHERE id=${quote(lord.id)}`);
  const beforeControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || acked_through
    FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`);
  sql(`CREATE TRIGGER ${trigger} BEFORE UPDATE OF hand_json ON players WHEN OLD.id=${quote(lord.id)}
    BEGIN SELECT RAISE(ABORT, 'aip_w04_injected_required_player_write_failure'); END`);
  try {
    const failed = await request("draw", { code: game.code, token: game.tokensByPlayer.get(lord.id) });
    assert.equal(failed.status, 503, protectedDiagnostic("required W04 player write failure", failed));
    assert.equal(query(`SELECT status || ':' || phase || ':' || turn_seat || ':' || turn_epoch || ':' || deck_json || ':' || pending_json
      FROM rooms WHERE id=${quote(game.roomId)}`), before,
    "the failed required P write rolls back the room phase and physical deck effect");
    assert.equal(query(`SELECT hand_json FROM players WHERE id=${quote(lord.id)}`), handBefore,
      "the actor's private hand remains unchanged after the rejected D1 batch");
    assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || acked_through
      FROM canonical_room_control WHERE room_uuid=${quote(game.roomId)}`), beforeControl,
    "the rejected draw has no committed S/P or ACK advancement");
    assert.equal(query(`SELECT operation_kind || ':' || state FROM canonical_write_permit WHERE room_uuid=${quote(game.roomId)}
      ORDER BY sequence DESC LIMIT 1`), "f1.w04.transition:registered",
    "the failed draw retains an uncommitted permit and is not falsely sealed or ACKed");
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${trigger}`);
  }
});

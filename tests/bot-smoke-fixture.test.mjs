import assert from "node:assert/strict";
import test from "node:test";
import { makeDeck } from "../game/cards.ts";
import { STANDARD_108_DECK } from "../game/standard-deck.ts";
import {
  HOSTED_BOT_SMOKE_DRAW_PREFIX,
  HOSTED_BOT_SMOKE_FIRST_HEROES,
  HOSTED_BOT_SMOKE_HANDS,
  HOSTED_BOT_SMOKE_MARKER,
  HOSTED_BOT_SMOKE_ROLES,
  canArmHostedBotSmoke,
  isHostedBotSmokeHands,
  orderHostedBotSmokeDeck,
  orderHostedBotSmokeDrawPile,
} from "../game/bot-smoke-fixture.ts";

const faces = (cards) => cards.map(({ kind, suit, rank }) => `${kind}|${suit}|${rank}`);

test("J03 hosted fixture keeps a fixed four-seat roster, offered first heroes, and exact starting hands", () => {
  assert.equal(HOSTED_BOT_SMOKE_MARKER, "hosted-v1");
  assert.deepEqual(HOSTED_BOT_SMOKE_ROLES, ["Lord", "Loyalist", "Rebel", "Renegade"]);
  assert.deepEqual(HOSTED_BOT_SMOKE_FIRST_HEROES, ["gongsun-zan", "zhao-yun", "zhang-fei", "xiahou-dun"]);
  assert.deepEqual(HOSTED_BOT_SMOKE_HANDS, {
    0: ["Attack", "Attack", "Dodge", "Dodge"],
    1: ["Attack", "Attack", "Dodge", "Dodge"],
    2: ["Attack", "Attack", "Dodge", "Dodge"],
    3: ["Attack", "Attack", "Dodge", "Dodge"],
  });
  assert.equal(isHostedBotSmokeHands(HOSTED_BOT_SMOKE_HANDS), true);
  assert.equal(isHostedBotSmokeHands({ ...HOSTED_BOT_SMOKE_HANDS, 4: ["Attack"] }), false);
  assert.equal(isHostedBotSmokeHands({ ...HOSTED_BOT_SMOKE_HANDS, 2: ["Attack", "Dodge"] }), false);
});

test("J04 the runtime fixture gate fails closed when environment, controller, namespace, or roster is invalid", () => {
  const valid = { botDemoEnabled: true, testModeEnabled: true, hasProgressNamespace: true, testRoom: true,
    authenticatedController: true, allBotRoster: true, seatedCount: 4 };
  assert.equal(canArmHostedBotSmoke(valid), true);
  for (const field of ["botDemoEnabled", "testModeEnabled", "hasProgressNamespace", "testRoom",
    "authenticatedController", "allBotRoster"]) {
    assert.equal(canArmHostedBotSmoke({ ...valid, [field]: false }), false, `${field} cannot be disabled`);
  }
  assert.equal(canArmHostedBotSmoke({ ...valid, seatedCount: 3 }), false, "a partial or mixed roster cannot arm the fixture");
});

test("J03 the fixed manifest and draw prefix preserve all 108 physical card faces", () => {
  const deckA = orderHostedBotSmokeDeck(makeDeck(() => 0.2));
  const deckB = orderHostedBotSmokeDeck(makeDeck(() => 0.8));
  assert.deepEqual(faces(deckA), faces(deckB), "random card IDs/order cannot change the Standard-face sequence");
  assert.equal(deckA.length, 108);
  assert.deepEqual(faces(deckA), faces(orderHostedBotSmokeDeck(makeDeck(() => 0))));

  const afterOpeningDeal = [...deckA];
  for (let seat = 0; seat < 4; seat += 1) {
    for (const kind of HOSTED_BOT_SMOKE_HANDS[seat]) {
      const index = afterOpeningDeal.findIndex((card) => card.kind === kind);
      assert.notEqual(index, -1);
      afterOpeningDeal.splice(index, 1);
    }
  }
  const drawPile = orderHostedBotSmokeDrawPile(afterOpeningDeal);
  assert.deepEqual(drawPile.slice(0, HOSTED_BOT_SMOKE_DRAW_PREFIX.length).map((card) => card.kind), HOSTED_BOT_SMOKE_DRAW_PREFIX);
  assert.equal(drawPile.length, 92);
  assert.deepEqual([...faces(drawPile)].sort(), [...faces(afterOpeningDeal)].sort());
  assert.equal(STANDARD_108_DECK.length, 108);
});

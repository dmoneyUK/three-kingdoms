import assert from "node:assert/strict";
import test from "node:test";
import { STANDARD_108_DECK } from "../game/standard-deck.ts";
import { BOT_PROGRESS_PROFILES, BOT_SMOKE_DEADLINE_MS } from "./bot-headless-observer.mjs";
import { runFourBotHeadless } from "./api/four-bot-headless-integration.mjs";
import { quote, query } from "./api/harness.mjs";

const expectedRoles = ["Lord", "Loyalist", "Rebel", "Renegade"];
const expectedHeroes = ["gongsun-zan", "zhao-yun", "zhang-fei", "xiahou-dun"];
const expectedHands = [0, 1, 2, 3].map(() => ["Attack", "Attack", "Dodge", "Dodge"]);
const drawPrefix = ["Dodge", "Dodge", "Attack", "Dodge"];
const face = ({ kind, suit, rank }) => `${kind}|${suit}|${rank}`;

function captureFixedInitialDeal(roomId) {
  const players = query(`SELECT json_object('seat',seat,'role',role,'hero',hero,
    'offered',hero_options_json,'hand',hand_json) FROM players WHERE room_id=${quote(roomId)} AND seat>=0 ORDER BY seat`)
    .split("\n").map((line) => JSON.parse(line));
  const deckJson = query(`SELECT deck_json FROM rooms WHERE id=${quote(roomId)}`);
  const deck = JSON.parse(deckJson);
  assert.equal(players.length, 4);
  assert.deepEqual(players.map((player) => player.seat), [0, 1, 2, 3]);
  assert.deepEqual(players.map((player) => player.role), expectedRoles);
  assert.deepEqual(players.map((player) => player.hero), expectedHeroes,
    "the actual Bots choose the first offered candidate in the fixed fixture");
  assert.deepEqual(players.map((player) => JSON.parse(player.offered)[0].id), expectedHeroes,
    "the server offers deterministic first-choice order without forcing it");
  const hands = players.map((player) => JSON.parse(player.hand));
  assert.deepEqual(hands.map((hand) => hand.map((card) => card.kind).sort()),
    expectedHands.map((hand) => hand.sort()), "all four initial hands use the fixed real-card preset");
  assert.equal(deck.length, 92);
  assert.deepEqual(deck.slice(0, 4).map((card) => card.kind), drawPrefix);
  const actualInventory = [...hands.flat(), ...deck].map(face).sort();
  assert.deepEqual(actualInventory, STANDARD_108_DECK.map(face).sort(),
    "initial hands and draw pile preserve every Standard physical card face exactly once");
  return {
    players: players.map((player, seat) => ({ seat, role: player.role, hero: player.hero,
      offeredFirst: JSON.parse(player.offered)[0].id,
      handFaces: hands[seat].map(face).sort() })),
    drawFaces: deck.map(face),
  };
}

test("J05/P01 the fixed normal-paced four-Bot scene passes twice and closes each room", { timeout: 370_000 }, async () => {
  let previousFixture = null;
  for (let run = 1; run <= 2; run += 1) {
    let fixture = null;
    const result = await runFourBotHeadless({
      profile: BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION,
      deadlineMs: BOT_SMOKE_DEADLINE_MS,
      onObservation: ({ roomId, status }) => {
        if (!fixture && status === "playing") {
          fixture = captureFixedInitialDeal(roomId);
        }
      },
    });

    assert.equal(result.closure, "closed");
    assert.deepEqual(result.closureEvidence, {
      roomId: result.roomId, closure: "closed", httpStatus: 200, transportTimedOut: false, runtimeIdle: true,
      pendingWorkCount: 0, claimedWorkCount: 0, leaseActive: false, alarmCleared: true,
    });
    assert.ok(fixture, "the real local Worker reached play and exposed the fixed deal to the local D1 assertion");
    assert.equal(result.observedRevisions >= 15, true);
    assert.notEqual(result.handoffEpoch, null);
    assert.ok(result.successorRevisions >= 2);
    assert.equal(result.phaseTiming.firstPlayingMs - result.phaseTiming.setupAndStartMs < 30_000, true,
      "P01 normal four-seat hero selection and match start stay within the separate 30-second bound");

    const heroWorks = query(`SELECT json_object('seat',p.seat,'status',w.status)
      FROM bot_work w JOIN players p ON p.id=w.bot_id
      WHERE w.room_id=${quote(result.roomId)} ORDER BY w.rowid LIMIT 4`).split("\n").map((line) => JSON.parse(line));
    assert.equal(heroWorks.length, 4, "the four canonical Hero actions are separately persisted");
    assert.deepEqual(heroWorks.map((entry) => entry.seat), [0, 1, 2, 3], "selection remains Lord-first, then seat order");
    assert.ok(heroWorks.every((entry) => entry.status === "consumed"));

    if (previousFixture) assert.deepEqual(fixture, previousFixture, "the two real local runs use the same role, candidate, hand, and deck fixture");
    previousFixture = fixture;
    console.log(JSON.stringify({ event: "d83_normal_smoke_run", run, roomId: result.roomId, elapsedMs: result.elapsedMs,
      setupAndStartMs: result.phaseTiming.setupAndStartMs,
      startRequestWallMs: result.phaseTiming.startRequestWallMs,
      firstPlayingMs: result.phaseTiming.firstPlayingMs,
      startToPlayingMs: result.phaseTiming.firstPlayingMs - result.phaseTiming.setupAndStartMs,
      handoffMs: result.phaseTiming.firstHandoffMs, successorProofMs: result.phaseTiming.successorProofMs,
      observerRequestWallMs: result.phaseTiming.observerRequestWallMs,
      observedRevisions: result.observedRevisions, closure: result.closureEvidence.closure,
      closureRuntimeIdle: result.closureEvidence.runtimeIdle,
      pendingWorkCount: result.closureEvidence.pendingWorkCount,
      claimedWorkCount: result.closureEvidence.claimedWorkCount,
      leaseActive: result.closureEvidence.leaseActive }));
  }
  assert.ok(previousFixture, "both normal-paced hosted-profile runs completed with the same fixed fixture");
});

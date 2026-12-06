import test from "node:test";
import { strict as assert } from "node:assert";
import { assessRoleAction, filterAndRankRoleActions } from "../ai/role-target-policy.ts";
import { recentTargetPressure } from "../ai/target-pressure.ts";

const lord = "public-lord";
const actor = "bot-actor";
const ally = "unknown-seat";

function context(actorRole, livingPlayerIds = [lord, actor, "seat-2", "seat-3"]) {
  return { actorId: actor, actorRole, publicLordId: livingPlayerIds.includes(lord) ? lord : null, livingPlayerIds };
}

test("Loyalist blocks hostile Lord targets and harmful group or delayed cards, while allowing support", () => {
  const loyalist = context("Loyalist");
  assert.equal(assessRoleAction(loyalist, { disposition: "hostile", targetIds: [lord] }).reason, "loyalist_protect_lord");
  assert.equal(assessRoleAction(loyalist, { disposition: "hostile", targetIds: [ally] }).allowed, true);
  assert.equal(assessRoleAction(loyalist, { disposition: "hostile", targetIds: [ally, lord] }).reason, "loyalist_protect_lord",
    "a multi-target action is blocked when any target is the Lord");
  assert.equal(assessRoleAction(loyalist, { disposition: "hostile", targetIds: ["seat-2", "seat-3"] }).allowed, true,
    "the otherwise comparable all-non-Lord target set remains available");
  assert.equal(assessRoleAction(loyalist, { disposition: "global_harm", mayAffectLord: true }).reason, "loyalist_aoe_endangers_lord");
  assert.equal(assessRoleAction(loyalist, { disposition: "delayed_harm", mayAffectLord: true }).reason, "loyalist_aoe_endangers_lord");
  assert.equal(assessRoleAction(loyalist, { disposition: "helpful", targetIds: [lord] }).allowed, true);
  assert.equal(assessRoleAction(loyalist, { disposition: "unknown", targetIds: [lord] }).reason, "unknown_harm_requires_review");
  assert.equal(assessRoleAction(loyalist, { disposition: "unknown", mayAffectLord: true }).reason, "unknown_harm_requires_review",
    "an unclassified effect with unknown scope fails closed while the Lord is alive");
  assert.equal(assessRoleAction(loyalist, { disposition: "neutral", targetIds: [lord] }).allowed, true);
  assert.equal(assessRoleAction(context("Loyalist", [actor, "seat-2", "seat-3"]), {
    disposition: "hostile", targetIds: [lord],
  }).allowed, true, "the guard stops once the public Lord is no longer alive");
});

test("Rebel prioritizes the public Lord only among comparable hostile candidates", () => {
  const rebel = context("Rebel");
  const ranked = filterAndRankRoleActions(rebel, [
    { value: "attack-other", intent: { disposition: "hostile", targetIds: [ally], comparisonKey: "Attack:1" } },
    { value: "draw", intent: { disposition: "helpful", comparisonKey: "DrawTwo:1" } },
    { value: "attack-lord", intent: { disposition: "hostile", targetIds: [lord], comparisonKey: "Attack:1" } },
  ]);
  assert.deepEqual(ranked.allowed, ["attack-lord", "draw", "attack-other"]);
  assert.equal(ranked.allowed.includes("attack-other"), true, "other legal targets remain available");
  assert.deepEqual(filterAndRankRoleActions(rebel, [
    { value: "only-in-range", intent: { disposition: "hostile", targetIds: [ally], comparisonKey: "Attack:1" } },
  ]).allowed, ["only-in-range"], "when the Lord is absent from canonical eligible targets, other targets remain selectable");
});

test("Renegade delays Lord harm with more than two living seats but may fight the final Lord duel", () => {
  assert.equal(assessRoleAction(context("Renegade"), { disposition: "hostile", targetIds: [lord] }).reason, "renegade_delay_lord");
  assert.equal(assessRoleAction(context("Renegade", [lord, actor]), {
    disposition: "hostile", targetIds: [lord],
  }).allowed, true);
  assert.equal(assessRoleAction(context("Renegade"), { disposition: "hostile", targetIds: [ally] }).allowed, true);
});

test("a forced harmful response reports an authority gap instead of inventing a safe target", () => {
  assert.equal(assessRoleAction(context("Loyalist"), {
    disposition: "hostile", targetIds: [lord], forced: true,
  }).reason, "authority_gap_forced_harm");
  assert.deepEqual(filterAndRankRoleActions(context("Loyalist"), [
    { value: "forced-attack", intent: { disposition: "hostile", targetIds: [lord], forced: true } },
    { value: "canonical-decline", intent: { disposition: "neutral" } },
  ]).allowed, ["canonical-decline"], "an already offered decline remains the safe fallback");
});

const hostile = (id, comparisonKey = "Attack:1", extra = {}) => ({
  value: id, intent: { disposition: "hostile", targetIds: [id], comparisonKey, ...extra },
});
const targetRecord = (id, turnEpoch, targetIds, extra = {}) => `@card:${JSON.stringify({
  id, botTargetPressure: { turnEpoch, targetIds }, ...extra,
})}`;

test("pressure counts each committed public choice once and expires after four turns", () => {
  const event = targetRecord("first", 7, [ally, ally, lord]);
  const log = [targetRecord("old", 6, [ally]), event, event,
    targetRecord("now", 10, [ally]), targetRecord("future", 11, [ally]),
    targetRecord("private", 9, [ally], { privateToPlayerId: ally }),
    targetRecord("hidden", 9, [ally], { presentation: false }),
    '@card:{"id":"normal-response","action":"play"}'];
  assert.deepEqual([...recentTargetPressure(JSON.stringify(log), 10)], [[ally, 2], [lord, 1]]);
  assert.deepEqual([...recentTargetPressure(JSON.stringify(log), 14)], [[ally, 1]], "turns 11 through 14 are now current");
  assert.deepEqual([...recentTargetPressure(JSON.stringify([event, ...Array(200).fill("old prose")]), 10)], []);
  assert.equal(recentTargetPressure("invalid", 10).size, 0);
});

test("three comparable Bot decisions distribute pressure and preserve comparable tactic ordering", () => {
  const ids = [ally, "seat-2", "seat-3"];
  const log = [];
  for (const [index, kind] of ["Attack:1", "Dismantle:1", "Attack:borrowed_sword"].entries()) {
    const options = ids.map((id) => hostile(id, kind, kind.endsWith("borrowed_sword") ? { forced: true, targetDiscretion: true } : {}));
    const pressure = recentTargetPressure(JSON.stringify(log), index + 1);
    const [chosen] = filterAndRankRoleActions(context("Lord"), options, { seed: `match:bot-${index}`, recentPressure: pressure }).allowed;
    assert.equal(pressure.get(chosen) ?? 0, 0);
    log.push(targetRecord(`play-${index}`, index + 1, [chosen]));
  }
  const finalPressure = recentTargetPressure(JSON.stringify(log), 3);
  assert.deepEqual(ids.map((id) => finalPressure.get(id)), [1, 1, 1]);
  const choices = [hostile(ally), hostile(lord), hostile("seat-2", "Steal:1")];
  const pressedLord = { seed: "match", recentPressure: new Map([[lord, 10]]) };
  assert.deepEqual(filterAndRankRoleActions(context("Rebel"), choices, pressedLord).allowed, [lord, ally, "seat-2"]);
  assert.deepEqual(filterAndRankRoleActions(context("Loyalist"), choices, pressedLord).allowed, [ally, "seat-2"]);
  assert.deepEqual(filterAndRankRoleActions(context("Lord"), [hostile(lord)], pressedLord).allowed, [lord]);
  const forced = [hostile(lord, "Attack:forced", { forced: true }), hostile(ally, "Attack:forced", { forced: true })];
  assert.deepEqual(filterAndRankRoleActions(context("Lord"), forced, pressedLord).allowed, [lord, ally]);
});

test("equivalent target ranking ignores seat and controller order and repeats across retries", () => {
  const ids = [ally, "seat-2", "seat-3"];
  const wins = new Map(ids.map((id) => [id, 0]));
  for (let match = 0; match < 120; match++) {
    const targeting = { seed: `match-${match}|actor|first-play`, recentPressure: new Map(),
      publicTargetFacts: new Map(ids.map((id) => [id, { hp: 4, weaponRange: null }])) };
    const bySeat = ids.map((id) => hostile(id));
    const expected = filterAndRankRoleActions(context("Lord"), bySeat, targeting).allowed;
    const rotated = [...bySeat.slice(1), bySeat[0]];
    const controllerSwap = rotated.map((entry, index) => ({ ...entry, isHuman: index === 1, isHost: index === 1 }));
    assert.deepEqual(filterAndRankRoleActions(context("Lord"), controllerSwap, targeting).allowed, expected);
    assert.deepEqual(filterAndRankRoleActions(context("Lord"), bySeat, targeting).allowed, expected);
    wins.set(expected[0], wins.get(expected[0]) + 1);
  }
  for (const total of wins.values()) assert.ok(total >= 25 && total <= 55, JSON.stringify([...wins]));
});

const tacticalEntry = (id, comparisonKey, tacticalTargetClass, extra = {}) => ({
  value: id,
  intent: { disposition: "hostile", targetIds: [id], comparisonKey, tacticalTargetClass, ...extra },
});

test("public HP vulnerability outranks pressure only within comparable damage-target groups", () => {
  const vulnerable = "public-vulnerable";
  const healthy = "public-healthy";
  const facts = new Map([
    [vulnerable, { hp: 1, weaponRange: null }],
    [healthy, { hp: 4, weaponRange: null }],
    ["other-healthy", { hp: 4, weaponRange: null }],
  ]);
  const targeting = { seed: "fixed-public-seed", recentPressure: new Map([[vulnerable, 4]]), publicTargetFacts: facts };
  for (const comparisonKey of ["Attack:1", "Attack:2", "Attack:borrowed_sword", "Duel:1"]) {
    const ranked = filterAndRankRoleActions(context("Lord"), [
      tacticalEntry(healthy, comparisonKey, "damage"),
      tacticalEntry(vulnerable, comparisonKey, "damage"),
    ], targeting);
    assert.deepEqual(ranked.allowed, [vulnerable, healthy], `${comparisonKey} prioritizes a 1-HP target despite higher pressure`);
  }

  const multi = filterAndRankRoleActions(context("Lord"), [
    { value: "healthy-pair", intent: { disposition: "hostile", targetIds: [healthy, "other-healthy"], comparisonKey: "Attack:2", tacticalTargetClass: "damage" } },
    { value: "vulnerable-pair", intent: { disposition: "hostile", targetIds: [vulnerable, healthy], comparisonKey: "Attack:2", tacticalTargetClass: "damage" } },
  ], targeting);
  assert.deepEqual(multi.allowed, ["vulnerable-pair", "healthy-pair"], "same-sized groups sum public 1-HP targets");

  const equalHp = { ...targeting, publicTargetFacts: new Map([
    [vulnerable, { hp: 2, weaponRange: null }], [healthy, { hp: 2, weaponRange: null }],
  ]) };
  assert.deepEqual(filterAndRankRoleActions(context("Lord"), [
    tacticalEntry(vulnerable, "Attack:1", "damage"), tacticalEntry(healthy, "Attack:1", "damage"),
  ], equalHp).allowed, [healthy, vulnerable], "equal vulnerability falls through to existing lower-pressure order");

  const forced = [
    tacticalEntry(healthy, "Attack:forced", "damage", { forced: true }),
    tacticalEntry(vulnerable, "Attack:forced", "damage", { forced: true }),
  ];
  assert.deepEqual(filterAndRankRoleActions(context("Lord"), forced, targeting).allowed, [healthy, vulnerable],
    "a forced non-discretionary response is not tactically re-ranked");
  assert.deepEqual(filterAndRankRoleActions(context("Lord"), [
    tacticalEntry(vulnerable, "Attack:1", "damage"),
  ], targeting).allowed, [vulnerable], "a single eligible target stays canonical without a fabricated alternative");
});

test("public weapon threat ranks comparable Dismantle and Steal targets without crossing action groups", () => {
  const highThreat = "range-three-weapon";
  const mediumThreat = "range-two-weapon";
  const noWeapon = "no-weapon";
  const facts = new Map([
    [highThreat, { hp: 4, weaponRange: 3 }],
    [mediumThreat, { hp: 4, weaponRange: 2 }],
    [noWeapon, { hp: 4, weaponRange: null }],
  ]);
  const targeting = { seed: "removal-seed", recentPressure: new Map([[highThreat, 8]]), publicTargetFacts: facts };
  for (const comparisonKey of ["Dismantle:1", "Steal:1"]) {
    assert.deepEqual(filterAndRankRoleActions(context("Lord"), [
      tacticalEntry(mediumThreat, comparisonKey, "card_removal"),
      tacticalEntry(noWeapon, comparisonKey, "card_removal"),
      tacticalEntry(highThreat, comparisonKey, "card_removal"),
    ], targeting).allowed, [highThreat, mediumThreat, noWeapon], `${comparisonKey} ranks public weapon threat before pressure`);
  }

  const sameThreat = { ...targeting, publicTargetFacts: new Map([
    [highThreat, { hp: 4, weaponRange: 1 }], [mediumThreat, { hp: 4, weaponRange: 2 }],
  ]) };
  assert.deepEqual(filterAndRankRoleActions(context("Lord"), [
    tacticalEntry(highThreat, "Dismantle:1", "card_removal"),
    tacticalEntry(mediumThreat, "Dismantle:1", "card_removal"),
  ], sameThreat).allowed, [mediumThreat, highThreat], "range 1–2 shares a score and falls through to pressure");

  const crossKind = filterAndRankRoleActions(context("Lord"), [
    tacticalEntry(noWeapon, "Attack:1", "damage"),
    tacticalEntry(highThreat, "Dismantle:1", "card_removal"),
  ], targeting);
  assert.deepEqual(crossKind.allowed, [noWeapon, highThreat], "tactical ranks do not move choices across canonical action groups");
});

test("missing or malformed public target facts neutralize the whole comparable bucket", () => {
  const vulnerable = "fact-vulnerable";
  const fresh = "fact-fresh";
  const values = [tacticalEntry(vulnerable, "Attack:1", "damage"), tacticalEntry(fresh, "Attack:1", "damage")];
  const pressure = new Map([[vulnerable, 9]]);
  for (const publicTargetFacts of [
    new Map([[vulnerable, { hp: 1, weaponRange: null }]]),
    new Map([[vulnerable, { hp: 1, weaponRange: null }], [fresh, { hp: 0, weaponRange: null }]]),
    new Map([[vulnerable, { hp: 1, weaponRange: null }], [fresh, { hp: 4, weaponRange: 0 }]]),
  ]) {
    const ranked = filterAndRankRoleActions(context("Lord"), values, { seed: "neutral-fallback", recentPressure: pressure, publicTargetFacts });
    assert.deepEqual(ranked.allowed, [fresh, vulnerable], "unknown data on any comparable target disables tactical scoring for the bucket");
  }
});

test("ROLE-01 remains ahead of tactical scoring and hidden identity fields are irrelevant", () => {
  const vulnerable = "hidden-vulnerable";
  const lordId = lord;
  const facts = new Map([
    [vulnerable, { hp: 1, weaponRange: 5 }],
    [lordId, { hp: 4, weaponRange: null }],
    [ally, { hp: 4, weaponRange: null }],
  ]);
  const targeting = { seed: "role-first", recentPressure: new Map([[vulnerable, 3]]), publicTargetFacts: facts };
  const rebel = filterAndRankRoleActions(context("Rebel"), [
    tacticalEntry(vulnerable, "Attack:1", "damage"), tacticalEntry(lordId, "Attack:1", "damage"),
  ], targeting);
  assert.deepEqual(rebel.allowed, [lordId, vulnerable], "Rebel's Lord preference precedes tactical vulnerability");
  const loyalist = filterAndRankRoleActions(context("Loyalist"), [
    tacticalEntry(lordId, "Attack:1", "damage"), tacticalEntry(vulnerable, "Attack:1", "damage"),
  ], targeting);
  assert.deepEqual(loyalist.allowed, [vulnerable]);
  assert.deepEqual(loyalist.rejected.map(({ value, reason }) => [value, reason]), [[lordId, "loyalist_protect_lord"]]);

  const hiddenHealthy = "public-hidden-healthy";
  const fixedFacts = new Map([[vulnerable, { hp: 1, weaponRange: 5 }], [hiddenHealthy, { hp: 4, weaponRange: null }]]);
  const options = [
    { value: { targetId: vulnerable, hiddenRole: "Rebel", hiddenCardId: "private-a" }, intent: { disposition: "hostile", targetIds: [vulnerable], comparisonKey: "Attack:1", tacticalTargetClass: "damage" } },
    { value: { targetId: hiddenHealthy, hiddenRole: "Renegade", hiddenCardId: "private-b" }, intent: { disposition: "hostile", targetIds: [hiddenHealthy], comparisonKey: "Attack:1", tacticalTargetClass: "damage" } },
  ];
  const swapped = options.map(({ value, intent }) => ({
    value: { ...value, hiddenRole: value.hiddenRole === "Rebel" ? "Renegade" : "Rebel", hiddenCardId: value.hiddenCardId === "private-a" ? "private-b" : "private-a" },
    intent,
  }));
  const samePublicFacts = { seed: "same-public-seed", recentPressure: new Map(), publicTargetFacts: fixedFacts };
  const baselineOrder = filterAndRankRoleActions(context("Lord"), options, samePublicFacts).allowed.map(({ targetId }) => targetId);
  const swappedOrder = filterAndRankRoleActions(context("Lord"), swapped, samePublicFacts).allowed.map(({ targetId }) => targetId);
  assert.deepEqual(swappedOrder, baselineOrder, "hidden role and hand identities cannot affect a ranking with identical public facts");
});

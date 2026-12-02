import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { CARD_DEFINITIONS, cardDefinition } from "../game/cards.ts";
import { STANDARD_HEROES } from "../game/heroes.ts";
import { STANDARD_108_DECK } from "../game/standard-deck.ts";
import { BOT_CARD_COVERAGE_MANIFEST } from "./bot-card-coverage-manifest.mjs";

// Maps deck entries to the canonical decisions the Bot must handle. The
// assertions check manifest completeness. The API suite exercises execution.
const standardCardDecision = {
  Attack: "target then combat", Dodge: "combat response", Peach: "heal or rescue",
  Duel: "target then Negation and combat", Dismantle: "target then opaque card selection",
  Steal: "target then opaque card selection", DrawTwo: "self then Negation",
  BarbarianInvasion: "ordered Attack responses", RainingArrows: "ordered Dodge responses",
  Oath: "group recovery", BumperHarvest: "revealed card selection",
  BorrowedSword: "weapon holder then forced target and Attack", Negation: "shared intent",
  Overindulgence: "target then judgement", Lightning: "self then judgement",
  ZhugeCrossbow: "equipment", BlueSteelSword: "equipment", YinYangSwords: "equipment and choice trigger",
  FrostSword: "equipment and target-card trigger", GreenDragonBlade: "equipment and combat trigger",
  SerpentSpear: "equipment and two-card combat", RockCleavingAxe: "equipment and card-cost trigger",
  SkyPiercingHalberd: "equipment and multi-target Attack", KirinBow: "equipment and target-card trigger",
  EightTrigrams: "equipment and response judgement", NioShield: "equipment and passive",
  Shadowrunner: "equipment", HexMark: "equipment", YellowHoofedFlyingLightning: "equipment",
  RedHare: "equipment", PurpleBay: "equipment", FerganaSteed: "equipment",
};

const standardHeroDecisionFamilies = {
  "cao-cao": ["trigger", "delegation"], simayi: ["target cards", "own cards"],
  "xiahou-dun": ["judgement then choice"], "zhang-liao": ["targets"], "xu-chu": ["trigger"],
  "guo-jia": ["trigger", "distribution"], "zhen-ji": ["conversion", "judgement"], "yue-jin": ["own cards and target"],
  "liu-bei": ["active cards and target", "delegation"], "guan-yu": ["conversion"],
  "zhang-fei": ["passive"], "zhuge-liang": ["deck reorder", "passive"], "zhao-yun": ["bidirectional conversion"],
  "ma-chao": ["passive", "judgement"], "huang-yueying": ["trigger", "passive"],
  "lady-gan": ["trigger", "target"], "sun-quan": ["active cards", "passive"],
  "gan-ning": ["active cards and target"], "lü-meng": ["trigger"], "huang-gai": ["active no selection"],
  "zhou-yu": ["trigger", "active target and combined choice"], daqiao: ["active cards and target", "own cards and target"],
  "lu-xun": ["passive", "trigger"], "sun-shangxiang": ["active cards and target", "trigger"],
  "hua-tuo": ["conversion", "active cards and target"], "lü-bu": ["passive"],
  "diao-chan": ["active cards and ordered targets", "trigger"], huaxiong: ["choice"],
  "gongsun-zan": ["passive"], "pan-feng": ["passive"],
};

test("every physical Standard deck kind has a Bot decision family", () => {
  assert.equal(STANDARD_108_DECK.length, 108);
  assert.deepEqual([...new Set(STANDARD_108_DECK.map(({ kind }) => kind))].sort(), Object.keys(standardCardDecision).sort());
  for (const [kind, family] of Object.entries(standardCardDecision)) {
    if (family.startsWith("equipment")) assert.ok(cardDefinition(kind).equipmentSlot, kind);
  }
});

test("the Bot card matrix classifies every registry identity and resolves each row to a focused fixture", () => {
  assert.deepEqual(Object.keys(BOT_CARD_COVERAGE_MANIFEST).sort(), Object.keys(CARD_DEFINITIONS).sort(),
    "a new card registry identity must be supported or explicitly classified unsupported");
  const standardKinds = new Set(STANDARD_108_DECK.map(({ kind }) => kind));
  const runtimeFixture = readFileSync("tests/api/bot-card-scenarios.test.mjs", "utf8");
  for (const [kind, row] of Object.entries(BOT_CARD_COVERAGE_MANIFEST)) {
    assert.ok(existsSync(row.fixture), `${kind} fixture ${row.fixture} must exist`);
    if (!standardKinds.has(kind)) {
      assert.ok(row.classification?.startsWith("unsupported-"), `${kind} is outside the physical Standard deck and needs an explicit reason`);
      assert.ok(row.reason?.trim(), `${kind} needs a precise exclusion reason`);
      continue;
    }
    assert.equal(row.classification, undefined, `${kind} is a physical Standard card and cannot be silently excluded`);
    for (const field of ["legalDecision", "effect", "response", "successor"]) {
      assert.ok(typeof row[field] === "string" && row[field].trim(), `${kind} needs a ${field} assertion in the matrix`);
    }
    assert.ok(standardCardDecision[kind], `${kind} needs its AI decision family`);
    assert.ok(typeof row.runtime === "string" && row.runtime.trim(), `${kind} must map to a real Worker/D1/DO/Queue execution scenario`);
    assert.ok(runtimeFixture.includes(row.runtime), `${kind} runtime evidence must name an executable integration scenario`);
  }
});

test("all 30 Standard Heroes and their listed skills are assigned Bot decision families", () => {
  assert.equal(STANDARD_HEROES.length, 30);
  assert.deepEqual(STANDARD_HEROES.map(({ id }) => id).sort(), Object.keys(standardHeroDecisionFamilies).sort());
  for (const { id, skills } of STANDARD_HEROES) assert.equal(standardHeroDecisionFamilies[id].length, skills.length, id);
});

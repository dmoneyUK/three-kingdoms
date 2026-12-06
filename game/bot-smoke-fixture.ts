import { STANDARD_108_DECK } from "./standard-deck";
import type { Card, CardKind } from "./model";

export const HOSTED_BOT_SMOKE_MARKER = "hosted-v1" as const;
export const HOSTED_BOT_SMOKE_ROLES = Object.freeze(["Lord", "Loyalist", "Rebel", "Renegade"] as const);
export const HOSTED_BOT_SMOKE_FIRST_HEROES = Object.freeze([
  "gongsun-zan", "zhao-yun", "zhang-fei", "xiahou-dun",
] as const);
export const HOSTED_BOT_SMOKE_HANDS = Object.freeze({
  0: Object.freeze(["Attack", "Attack", "Dodge", "Dodge"] as const),
  1: Object.freeze(["Attack", "Attack", "Dodge", "Dodge"] as const),
  2: Object.freeze(["Attack", "Attack", "Dodge", "Dodge"] as const),
  3: Object.freeze(["Attack", "Attack", "Dodge", "Dodge"] as const),
});
export const HOSTED_BOT_SMOKE_DRAW_PREFIX: readonly CardKind[] = Object.freeze(["Dodge", "Dodge", "Attack", "Dodge"]);

export function canArmHostedBotSmoke(input: {
  botDemoEnabled: boolean;
  testModeEnabled: boolean;
  hasProgressNamespace: boolean;
  testRoom: boolean;
  authenticatedController: boolean;
  allBotRoster: boolean;
  seatedCount: number;
}) {
  return input.botDemoEnabled && input.testModeEnabled && input.hasProgressNamespace && input.testRoom
    && input.authenticatedController && input.allBotRoster && input.seatedCount === 4;
}

const physicalIndex = new Map<string, number>();
for (const [index, spec] of STANDARD_108_DECK.entries()) {
  const key = `${spec.kind}|${spec.suit}|${spec.rank}`;
  if (!physicalIndex.has(key)) physicalIndex.set(key, index);
}

function cardKey(card: Pick<Card, "kind" | "suit" | "rank">) {
  return `${card.kind}|${card.suit}|${card.rank}`;
}

/** True only for the exact existing D83 opening hand contract. */
export function isHostedBotSmokeHands(value: unknown): value is Record<number, readonly CardKind[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  const keys = Object.keys(candidate).sort();
  if (keys.join(",") !== "0,1,2,3") return false;
  return keys.every((seat) => Array.isArray(candidate[seat])
    && candidate[seat]!.length === 4
    && candidate[seat]!.every((kind, index) => kind === HOSTED_BOT_SMOKE_HANDS[Number(seat) as 0 | 1 | 2 | 3][index]));
}

/** Stable Standard-manifest ordering; ties are identical physical faces. */
export function orderHostedBotSmokeDeck(cards: readonly Card[]) {
  if (cards.length !== STANDARD_108_DECK.length || new Set(cards.map((card) => card.id)).size !== cards.length
    || cards.some((card) => !physicalIndex.has(cardKey(card)))) {
    throw new Error("The hosted Bot smoke fixture must use the complete physical Standard 108 deck.");
  }
  const counts = new Map<string, number>();
  for (const card of cards) counts.set(cardKey(card), (counts.get(cardKey(card)) ?? 0) + 1);
  const expected = new Map<string, number>();
  for (const spec of STANDARD_108_DECK) expected.set(cardKey(spec), (expected.get(cardKey(spec)) ?? 0) + 1);
  if (counts.size !== expected.size || [...expected].some(([key, count]) => counts.get(key) !== count)) {
    throw new Error("The hosted Bot smoke fixture changed the Standard 108 physical card inventory.");
  }
  return [...cards].sort((left, right) => physicalIndex.get(cardKey(left))! - physicalIndex.get(cardKey(right))!);
}

/** Place a fixed legal basic-card prefix above a manifest-ordered real deck. */
export function orderHostedBotSmokeDrawPile(cards: readonly Card[]) {
  const ordered = [...cards].sort((left, right) => physicalIndex.get(cardKey(left))! - physicalIndex.get(cardKey(right))!);
  const expected = [...STANDARD_108_DECK];
  for (const kind of HOSTED_BOT_SMOKE_HANDS[0]) {
    const index = expected.findIndex((card) => card.kind === kind);
    if (index < 0) throw new Error(`The Standard deck has no remaining physical ${kind} card for the hosted smoke fixture.`);
    expected.splice(index, 1);
  }
  for (const seat of [1, 2, 3] as const) {
    for (const kind of HOSTED_BOT_SMOKE_HANDS[seat]) {
      const index = expected.findIndex((card) => card.kind === kind);
      if (index < 0) throw new Error(`The Standard deck has no remaining physical ${kind} card for the hosted smoke fixture.`);
      expected.splice(index, 1);
    }
  }
  if (ordered.length !== expected.length || new Set(ordered.map((card) => card.id)).size !== ordered.length
    || ordered.some((card) => !physicalIndex.has(cardKey(card)))) {
    throw new Error("The hosted Bot smoke draw pile must be the exact remaining physical Standard deck.");
  }
  const counts = new Map<string, number>();
  for (const card of ordered) counts.set(cardKey(card), (counts.get(cardKey(card)) ?? 0) + 1);
  const expectedCounts = new Map<string, number>();
  for (const spec of expected) expectedCounts.set(cardKey(spec), (expectedCounts.get(cardKey(spec)) ?? 0) + 1);
  if (counts.size !== expectedCounts.size || [...expectedCounts].some(([key, count]) => counts.get(key) !== count)) {
    throw new Error("The hosted Bot smoke draw pile changed the remaining Standard 108 physical card inventory.");
  }
  const remaining = [...ordered];
  const prefix: Card[] = [];
  for (const kind of HOSTED_BOT_SMOKE_DRAW_PREFIX) {
    const index = remaining.findIndex((card) => card.kind === kind);
    if (index < 0) throw new Error(`The hosted Bot smoke fixture is missing a physical ${kind} card for its draw prefix.`);
    prefix.push(remaining.splice(index, 1)[0]);
  }
  return [...prefix, ...remaining];
}

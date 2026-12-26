import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ViewerCoreCache } from "../app/api/rooms/projection-cache.ts";

const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;

function key(overrides = {}) {
  return {
    roomUuid: "room-uuid-a",
    protocol: 1,
    projectionRevision: 4,
    effectiveViewerId: "viewer-a",
    visibilityScope: "private-scope-a",
    projectionSchemaVersion: "projection-v1",
    projectionMode: "full",
    configVariant: "standard",
    ...overrides,
  };
}

function bytes(value) {
  return new TextEncoder().encode(value).byteLength;
}

function keyTuple(value) {
  return JSON.stringify([
    value.roomUuid,
    value.protocol,
    value.projectionRevision,
    value.effectiveViewerId,
    value.visibilityScope,
    value.projectionSchemaVersion,
    value.projectionMode,
    value.configVariant,
  ]);
}

function familyTuple(value) {
  return JSON.stringify([
    value.roomUuid,
    value.protocol,
    value.effectiveViewerId,
    value.visibilityScope,
    value.projectionSchemaVersion,
    value.projectionMode,
    value.configVariant,
  ]);
}

function serializedKeyBytes(value) {
  return bytes(keyTuple(value)) + bytes(familyTuple(value));
}

function put(cache, value, dto) {
  const ticket = cache.reserve(value);
  assert.ok(ticket, "valid key receives a bounded reservation");
  assert.equal(cache.publish(ticket, dto), true, "live reservation publishes once");
}

function entryBytes(value, dto) {
  return serializedKeyBytes(value) + bytes(JSON.stringify(dto));
}

test("U2-T01 exact tuple keys isolate every dimension and reject invalid keys", () => {
  const cache = new ViewerCoreCache();
  const original = key();
  put(cache, original, { privateSentinel: "viewer-a-private-sentinel" });
  assert.deepEqual(JSON.parse(cache.get(original)), { privateSentinel: "viewer-a-private-sentinel" });

  const variants = [
    { roomUuid: "room-uuid-b" },
    { protocol: 2 },
    { projectionRevision: 5 },
    { effectiveViewerId: "viewer-b" },
    { visibilityScope: "private-scope-b" },
    { projectionSchemaVersion: "projection-v2" },
    { projectionMode: "summary" },
    { configVariant: "alternate" },
  ];
  for (const change of variants) {
    assert.equal(cache.get(key(change)), null, "changed dimension must miss: " + Object.keys(change)[0]);
  }

  const delimiterCache = new ViewerCoreCache();
  const delimiterA = key({ effectiveViewerId: "a|b", visibilityScope: "c" });
  const delimiterB = key({ effectiveViewerId: "a", visibilityScope: "b|c" });
  put(delimiterCache, delimiterA, { value: "a" });
  assert.equal(delimiterCache.get(delimiterB), null, "JSON array tuple serialization has no delimiter collision");

  const mutableKey = key({ roomUuid: "mutable-room" });
  const ticket = cache.reserve(mutableKey);
  mutableKey.effectiveViewerId = "viewer-b";
  assert.equal(cache.publish(ticket, { captured: "original-key-snapshot" }), true);
  assert.deepEqual(JSON.parse(cache.get(key({ roomUuid: "mutable-room" }))), { captured: "original-key-snapshot" });
  assert.equal(cache.get(mutableKey), null, "caller key mutation cannot alter an admitted slot");

  let getterCalls = 0;
  const getterKey = key();
  Object.defineProperty(getterKey, "effectiveViewerId", {
    enumerable: true,
    get() {
      getterCalls++;
      return "viewer-a";
    },
  });
  const invalid = [
    null,
    {},
    { ...original, projectionRevision: -1 },
    { ...original, projectionRevision: Number.MAX_SAFE_INTEGER + 1 },
    { ...original, projectionRevision: 1.5 },
    { ...original, protocol: -1 },
    { ...original, protocol: Infinity },
    { ...original, roomUuid: "x".repeat(1025) },
    { ...original, effectiveViewerId: "界".repeat(342) },
    { ...original, roomUuid: "\ud800" },
    getterKey,
    { ...original, unexpected: "dimension" },
  ];
  for (const invalidKey of invalid) {
    assert.equal(cache.reserve(invalidKey), null);
    assert.equal(cache.get(invalidKey), null);
  }
  assert.equal(getterCalls, 0, "accessor-backed key dimensions are not read");
});

test("U2-T02 published values and private viewer slots are immutable isolated JSON", () => {
  const cache = new ViewerCoreCache();
  const viewerA = key({ effectiveViewerId: "viewer-a" });
  const viewerB = key({ effectiveViewerId: "viewer-b" });
  const dtoA = { privateSentinel: "private-A", nested: { cards: ["A1", "A2"] } };
  const snapshotA = JSON.parse(JSON.stringify(dtoA));
  put(cache, viewerA, dtoA);
  put(cache, viewerB, { privateSentinel: "private-B" });

  dtoA.privateSentinel = "mutated-after-publish";
  dtoA.nested.cards.push("A3");
  const firstRead = JSON.parse(cache.get(viewerA));
  assert.deepEqual(firstRead, snapshotA);
  firstRead.nested.cards[0] = "mutated-read-copy";
  assert.deepEqual(JSON.parse(cache.get(viewerA)), snapshotA, "parsed values are independent copies");
  assert.deepEqual(JSON.parse(cache.get(viewerB)), { privateSentinel: "private-B" });
  assert.equal(JSON.stringify(cache.stats()).includes("private-"), false, "stats expose no viewer or DTO content");
});

test("U2-T03 defaults, included reservation limits and exact UTF-8 byte accounting are bounded", () => {
  const defaults = new ViewerCoreCache();
  assert.deepEqual(defaults.stats(), { slots: 0, reservations: 0, bytes: 0 });

  const defaultCapacity = new ViewerCoreCache();
  const defaultKeys = [];
  for (let index = 0; index < 64; index++) {
    const current = key({ roomUuid: "room-" + index });
    defaultKeys.push(current);
    put(defaultCapacity, current, { n: index });
  }
  assert.equal(defaultCapacity.stats().slots, 64);
  assert.equal(defaultCapacity.stats().reservations, 0);
  put(defaultCapacity, key({ roomUuid: "room-64" }), { n: 64 });
  assert.equal(defaultCapacity.stats().slots, 64);
  assert.equal(defaultCapacity.get(defaultKeys[0]), null, "the default 64-slot bound evicts the oldest entry");

  const mixedCapacity = new ViewerCoreCache();
  for (let index = 0; index < 56; index++) {
    put(mixedCapacity, key({ roomUuid: "mixed-complete-" + index }), { n: index });
  }
  for (let index = 0; index < 8; index++) {
    assert.ok(mixedCapacity.reserve(key({ roomUuid: "mixed-pending-" + index })));
  }
  const mixedStats = mixedCapacity.stats();
  assert.equal(mixedStats.slots, 64, "completed entries and reservations share the same 64-slot bound");
  assert.equal(mixedStats.reservations, 8);
  assert.ok(mixedStats.bytes <= DEFAULT_MAX_BYTES);
  const mixedBeforeOverflow = mixedCapacity.stats();
  assert.equal(mixedCapacity.reserve(key({ roomUuid: "mixed-pending-overflow" })), null);
  assert.deepEqual(mixedCapacity.stats(), mixedBeforeOverflow, "combined and reservation limits reject overflow without eviction");

  const reservationBound = new ViewerCoreCache();
  const tickets = [];
  for (let index = 0; index < 8; index++) {
    const ticket = reservationBound.reserve(key({ roomUuid: "pending-" + index }));
    assert.ok(ticket);
    tickets.push(ticket);
  }
  const beforeNinth = reservationBound.stats();
  assert.equal(beforeNinth.slots, 8);
  assert.equal(beforeNinth.reservations, 8);
  assert.equal(reservationBound.reserve(key({ roomUuid: "pending-8" })), null);
  assert.deepEqual(reservationBound.stats(), beforeNinth, "reservation-cap bypass does not evict unrelated entries");
  for (let index = 0; index < tickets.length; index++) {
    assert.equal(reservationBound.publish(tickets[index], { n: index }), true);
  }
  assert.equal(reservationBound.stats().reservations, 0);

  const multibyteKey = key({ roomUuid: "房间-🙂", effectiveViewerId: "玩家-甲" });
  const multibyteDto = { label: "三国🙂" };
  const exactBytes = serializedKeyBytes(multibyteKey) + bytes(JSON.stringify(multibyteDto));
  assert.ok(JSON.stringify(multibyteDto).length < bytes(JSON.stringify(multibyteDto)), "fixture exercises multibyte UTF-8 accounting");
  const exactSmall = new ViewerCoreCache({ maxSlots: 1, maxBytes: exactBytes, maxReservations: 1 });
  const exactSmallTicket = exactSmall.reserve(multibyteKey);
  assert.ok(exactSmallTicket);
  assert.equal(exactSmall.stats().bytes, serializedKeyBytes(multibyteKey));
  assert.equal(exactSmall.publish(exactSmallTicket, multibyteDto), true);
  assert.equal(exactSmall.stats().bytes, exactBytes, "key and serialized value bytes are both counted");

  const boundedValueKey = key({ roomUuid: "exact-default-bound" });
  const boundedKeyBytes = serializedKeyBytes(boundedValueKey);
  const exactValue = "x".repeat(DEFAULT_MAX_BYTES - boundedKeyBytes - 2);
  const exactDefault = new ViewerCoreCache();
  const exactDefaultTicket = exactDefault.reserve(boundedValueKey);
  assert.ok(exactDefaultTicket);
  assert.equal(exactDefault.publish(exactDefaultTicket, exactValue), true);
  assert.equal(exactDefault.stats().bytes, DEFAULT_MAX_BYTES, "default four-megabyte byte boundary is exact");

  const overDefault = new ViewerCoreCache();
  const overTicket = overDefault.reserve(boundedValueKey);
  assert.ok(overTicket);
  assert.equal(overDefault.publish(overTicket, exactValue + "x"), false);
  assert.deepEqual(overDefault.stats(), { slots: 0, reservations: 0, bytes: 0 });

  for (const options of [
    { maxSlots: 0 },
    { maxSlots: 65 },
    { maxBytes: DEFAULT_MAX_BYTES + 1 },
    { maxBytes: 1.5 },
    { maxReservations: 9 },
    { maxReservations: 0 },
    { unknown: 1 },
  ]) assert.throws(() => new ViewerCoreCache(options), RangeError);
  assert.doesNotThrow(() => new ViewerCoreCache({ maxSlots: 1, maxBytes: 512, maxReservations: 1 }));
});

test("U2-T04 deterministic LRU, family replacement and byte-pressure eviction preserve bounds", () => {
  const slotCache = new ViewerCoreCache({ maxSlots: 2, maxBytes: 4096, maxReservations: 2 });
  const a = key({ roomUuid: "slot-a" });
  const b = key({ roomUuid: "slot-b" });
  const c = key({ roomUuid: "slot-c" });
  put(slotCache, a, { value: "A" });
  put(slotCache, b, { value: "B" });
  assert.deepEqual(JSON.parse(slotCache.get(a)), { value: "A" }, "hit promotes A to most-recently-used");
  const cTicket = slotCache.reserve(c);
  assert.ok(cTicket);
  assert.equal(slotCache.get(b), null, "oldest B is evicted");
  assert.equal(slotCache.publish(cTicket, { value: "C" }), true);
  assert.deepEqual(JSON.parse(slotCache.get(a)), { value: "A" });
  assert.deepEqual(JSON.parse(slotCache.get(c)), { value: "C" });
  assert.equal(slotCache.stats().slots, 2);

  const byteA = key({ roomUuid: "byte-a" });
  const byteC = key({ roomUuid: "byte-c" });
  const dtoA = { payload: "A" };
  const dtoC = { payload: "x".repeat(40) };
  const byteLimit = entryBytes(byteA, dtoA) + entryBytes(byteC, dtoC) - 1;
  const byteCache = new ViewerCoreCache({ maxSlots: 2, maxBytes: byteLimit, maxReservations: 1 });
  put(byteCache, byteA, dtoA);
  const byteTicket = byteCache.reserve(byteC);
  assert.ok(byteTicket);
  assert.notEqual(byteCache.get(byteA), null, "reservation fits without evicting A");
  assert.equal(byteCache.publish(byteTicket, dtoC), true);
  assert.equal(byteCache.get(byteA), null, "publish evicts the older completed slot to fit the larger DTO");
  assert.deepEqual(JSON.parse(byteCache.get(byteC)), dtoC, "the publishing reservation is never evicted");
  assert.ok(byteCache.stats().bytes <= byteLimit);

  const revisionCache = new ViewerCoreCache({ maxSlots: 2, maxBytes: 4096, maxReservations: 2 });
  const revision1 = key({ roomUuid: "revision-family", projectionRevision: 1 });
  const revision2 = key({ roomUuid: "revision-family", projectionRevision: 2 });
  put(revisionCache, revision1, { value: "old" });
  const revision2Ticket = revisionCache.reserve(revision2);
  assert.ok(revision2Ticket);
  assert.equal(revisionCache.get(revision1), null, "newer family reservation retires the previous slot");
  assert.equal(revisionCache.reserve(revision1), null, "lower P is refused while a newer family slot exists");
  assert.equal(revisionCache.reserve(revision2), null, "duplicate pending P receives no second ticket");
  assert.equal(revisionCache.publish(revision2Ticket, { value: "new" }), true);
  assert.deepEqual(JSON.parse(revisionCache.get(revision2)), { value: "new" });
});

test("U2-T05 ticket identity fences replacement, abort, eviction, duplicates and other caches", () => {
  const cache = new ViewerCoreCache({ maxSlots: 2, maxBytes: 4096, maxReservations: 2 });
  const revision1 = key({ roomUuid: "ticket-family", projectionRevision: 1 });
  const revision2 = key({ roomUuid: "ticket-family", projectionRevision: 2 });
  const oldTicket = cache.reserve(revision1);
  const latestTicket = cache.reserve(revision2);
  assert.ok(oldTicket && latestTicket);
  assert.equal(cache.publish(oldTicket, { value: "stale" }), false);
  assert.equal(cache.publish(latestTicket, { value: "latest" }), true);
  assert.equal(cache.publish(latestTicket, { value: "duplicate" }), false);
  assert.deepEqual(JSON.parse(cache.get(revision2)), { value: "latest" });

  const abortedKey = key({ roomUuid: "abort-recreate" });
  const aborted = cache.reserve(abortedKey);
  assert.ok(aborted);
  cache.abort(aborted);
  const replacement = cache.reserve(abortedKey);
  assert.ok(replacement && replacement !== aborted);
  assert.equal(cache.publish(aborted, { value: "late-after-abort" }), false);
  assert.equal(cache.publish(replacement, { value: "replacement" }), true);

  const oneSlot = new ViewerCoreCache({ maxSlots: 1, maxBytes: 4096, maxReservations: 2 });
  const evictedKey = key({ roomUuid: "evicted-key", projectionRevision: 9 });
  const lowerRecreatedKey = key({ roomUuid: "evicted-key", projectionRevision: 2 });
  const otherKey = key({ roomUuid: "other-key" });
  const evictedTicket = oneSlot.reserve(evictedKey);
  assert.ok(evictedTicket);
  const otherTicket = oneSlot.reserve(otherKey);
  assert.ok(otherTicket);
  assert.equal(oneSlot.publish(evictedTicket, { value: "must-not-resurrect" }), false);
  const recreatedTicket = oneSlot.reserve(lowerRecreatedKey);
  assert.ok(recreatedTicket, "a fully evicted family has no retained revision high-water");
  assert.equal(oneSlot.publish(evictedTicket, { value: "old-ticket" }), false);
  assert.equal(oneSlot.publish(recreatedTicket, { value: "new-ticket" }), true);
  assert.equal(oneSlot.get(evictedKey), null, "the old higher revision remains absent");
  assert.deepEqual(JSON.parse(oneSlot.get(lowerRecreatedKey)), { value: "new-ticket" });

  const otherCache = new ViewerCoreCache();
  assert.equal(otherCache.publish(recreatedTicket, { value: "cross-cache" }), false);
  assert.equal(otherCache.publish({}, { value: "forged" }), false);
  otherCache.abort(recreatedTicket);
  assert.deepEqual(otherCache.stats(), { slots: 0, reservations: 0, bytes: 0 });

  const unrelated = key({ roomUuid: "reentrant-unrelated" });
  const family1 = key({ roomUuid: "reentrant-family", projectionRevision: 1 });
  const family2 = key({ roomUuid: "reentrant-family", projectionRevision: 2 });
  const unrelatedDto = { value: "keep-unrelated" };
  const latestDto = { value: "latest" };
  const maxBytes = entryBytes(unrelated, unrelatedDto) + serializedKeyBytes(family2) + bytes(JSON.stringify(latestDto));
  const reentrantCache = new ViewerCoreCache({ maxSlots: 3, maxBytes, maxReservations: 2 });
  put(reentrantCache, unrelated, unrelatedDto);
  const staleTicket = reentrantCache.reserve(family1);
  assert.ok(staleTicket);
  let reentrantTicket = null;
  const reentrantValue = new Proxy({ payload: "x".repeat(500) }, {
    ownKeys(target) {
      reentrantTicket = reentrantCache.reserve(family2);
      return Reflect.ownKeys(target);
    },
  });
  assert.equal(reentrantCache.publish(staleTicket, reentrantValue), false);
  assert.ok(reentrantTicket);
  assert.deepEqual(JSON.parse(reentrantCache.get(unrelated)), unrelatedDto, "stale publish does not evict an unrelated entry after reentrant replacement");
  assert.equal(reentrantCache.stats().reservations, 1, "the replacement ticket remains current");
  assert.equal(reentrantCache.publish(reentrantTicket, latestDto), true, "the reentrant replacement ticket remains publishable");
  assert.deepEqual(JSON.parse(reentrantCache.get(family2)), latestDto);
});

test("U2-T06 invalid and oversized JSON admission releases only its exact reservation", () => {
  const cache = new ViewerCoreCache({ maxSlots: 8, maxBytes: 4096, maxReservations: 4 });
  const unrelated = key({ roomUuid: "unrelated-kept" });
  put(cache, unrelated, { value: "safe" });

  const cycle = {};
  cycle.self = cycle;
  const accessor = {};
  Object.defineProperty(accessor, "value", {
    enumerable: true,
    get() {
      throw new Error("must not run");
    },
  });
  const invalidValues = [
    cycle,
    NaN,
    Infinity,
    undefined,
    () => "function",
    Symbol("symbol"),
    1n,
    new Date(0),
    new Uint8Array([1]),
    new Array(1),
    accessor,
    { value: "\ud800" },
  ];
  for (let index = 0; index < invalidValues.length; index++) {
    const invalidKey = key({ roomUuid: "invalid-" + index, projectionRevision: index });
    const ticket = cache.reserve(invalidKey);
    assert.ok(ticket);
    assert.equal(cache.publish(ticket, invalidValues[index]), false);
    assert.equal(cache.get(invalidKey), null, "serialization failure leaves no negative/cache slot");
    assert.equal(cache.stats().reservations, 0);
    assert.ok(cache.stats().bytes >= 0);
    assert.ok(cache.stats().slots >= 1);
    assert.deepEqual(JSON.parse(cache.get(unrelated)), { value: "safe" });
  }
  const invalidDimensionKey = key({ roomUuid: "too-long", effectiveViewerId: "x".repeat(1025) });
  assert.equal(cache.reserve(invalidDimensionKey), null);
  assert.equal(cache.get(invalidDimensionKey), null, "invalid key admission leaves no slot");

  const encodingFailureKey = key({ roomUuid: "encoding-failure" });
  const encodingFailureTicket = cache.reserve(encodingFailureKey);
  assert.ok(encodingFailureTicket);
  const originalEncode = TextEncoder.prototype.encode;
  try {
    TextEncoder.prototype.encode = function encodeFailure() {
      throw new Error("injected UTF-8 byte-count failure");
    };
    assert.equal(cache.publish(encodingFailureTicket, { value: "valid DTO" }), false);
  } finally {
    TextEncoder.prototype.encode = originalEncode;
  }
  assert.equal(cache.get(encodingFailureKey), null, "encoding failure leaves no cache slot");
  assert.equal(cache.stats().reservations, 0, "encoding failure aborts its exact reservation");
  assert.deepEqual(JSON.parse(cache.get(unrelated)), { value: "safe" }, "encoding failure preserves unrelated entries");

  const small = new ViewerCoreCache({ maxSlots: 4, maxBytes: 512, maxReservations: 2 });
  const smallUnrelated = key({ roomUuid: "small-unrelated" });
  put(small, smallUnrelated, { value: "kept" });
  const beforeLargeKey = small.stats();
  const individuallyValidLargeKey = key({ roomUuid: "k".repeat(500) });
  assert.ok(individuallyValidLargeKey.roomUuid.length <= 1024);
  assert.ok(serializedKeyBytes(individuallyValidLargeKey) > 512);
  assert.equal(small.reserve(individuallyValidLargeKey), null, "a valid dimension whose serialized key exceeds the configured byte limit is refused");
  assert.equal(small.get(individuallyValidLargeKey), null, "oversized key admission leaves no slot");
  assert.deepEqual(small.stats(), beforeLargeKey, "oversized key rejection does not evict an existing slot");
  const tooLargeValueKey = key({ roomUuid: "large-value" });
  const tooLargeTicket = small.reserve(tooLargeValueKey);
  assert.ok(tooLargeTicket);
  assert.equal(small.publish(tooLargeTicket, { text: "x".repeat(500) }), false);
  assert.equal(small.get(tooLargeValueKey), null, "oversized value publication leaves no negative/cache slot");
  assert.deepEqual(JSON.parse(small.get(smallUnrelated)), { value: "kept" });
  assert.equal(small.stats().reservations, 0);
  assert.ok(small.stats().bytes >= 0);
  assert.equal(JSON.stringify(small.stats()).includes("kept"), false);
});

test("U2-T07 cache stays within the protected route adapter and runs through the existing Fast contract suite", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const route = read("../app/api/rooms/route.ts");
  const cacheImport = 'import { ViewerCoreCache } from "./projection-cache";';
  const cacheInstance = "const protectedRoomCache = new ViewerCoreCache();";
  assert.equal(route.split(cacheImport).length - 1, 1);
  assert.equal(route.split(cacheInstance).length - 1, 1);
  assert.equal((route.match(/cache: protectedRoomCache,\s*project:/g) ?? []).length, 1);
  assert.doesNotMatch(route.replace(cacheImport, "").replace(cacheInstance, ""), /projection-cache|ViewerCoreCache|ViewerCoreTicket/);
  const productionFiles = [
    "../app/api/rooms/read-snapshot.ts",
    "../app/room-session/room-command-gateway.ts",
    "../worker/index.ts",
  ];
  for (const path of productionFiles) {
    const source = read(path);
    assert.doesNotMatch(source, /projection-cache|ViewerCoreCache|ViewerCoreTicket/);
  }

  const cacheSource = read("../app/api/rooms/projection-cache.ts");
  assert.doesNotMatch(cacheSource, /^import\s/m);
  assert.doesNotMatch(cacheSource, /fetch\(|Date\.now|performance\.now|setTimeout|localStorage|D1Database|read-snapshot|room-command-gateway/i);
  const contractSuite = read("./ux3-room-contracts.test.mjs");
  assert.equal((contractSuite.match(/^import "\.\/room-projection-cache\.test\.mjs";$/gm) ?? []).length, 1);
  const fastRunner = read("./run-fast-tests.mjs");
  assert.equal((fastRunner.match(/"tests\/ux3-room-contracts\.test\.mjs"/g) ?? []).length, 1);
  assert.equal((fastRunner.match(/"tests\/room-projection-cache\.test\.mjs"/g) ?? []).length, 0);
});

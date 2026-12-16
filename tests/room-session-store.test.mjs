import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RoomSessionStore, createRoomSessionSelector } from "../app/room-session/room-session-store.ts";
import { sampleRoomClock } from "../app/room-session/room-clock.ts";

function view(roomCode, viewerId, epoch, active = true, instance = null) {
  return Object.freeze({ roomCode, viewerId, epoch, active, instance });
}

function room(code, meId, currentAction = { kind: "turn", actorId: meId, legalActions: ["end_turn"] }) {
  return { code, meId, status: "playing", myHand: [{ id: `private-${meId}` }], currentAction };
}

test("RoomSessionStore publishes one immutable snapshot and keeps unchanged selectors stable", () => {
  const store = new RoomSessionStore();
  store.setSession(view("ABCDE", "viewer-1", 1));
  let notifications = 0;
  store.subscribe(() => { notifications++; });
  const firstRoom = room("ABCDE", "viewer-1");
  assert.equal(store.publish(firstRoom), true);
  assert.equal(notifications, 1);
  assert.strictEqual(store.getSnapshot(), firstRoom);
  assert.equal(store.publish(firstRoom), true);
  assert.equal(notifications, 1, "publishing the same reference does not notify twice");

  const selectDecision = createRoomSessionSelector(
    (snapshot) => snapshot ? { currentAction: snapshot.currentAction } : null,
    (previous, next) => previous === next || Boolean(previous && next
      && JSON.stringify(previous.currentAction) === JSON.stringify(next.currentAction)),
  );
  const firstDecision = selectDecision(store.getSnapshot());
  const equivalentRoom = room("ABCDE", "viewer-1");
  assert.equal(store.publish(equivalentRoom), true);
  const unchangedDecision = selectDecision(store.getSnapshot());
  assert.strictEqual(unchangedDecision, firstDecision);
  assert.notStrictEqual(store.getSnapshot(), firstRoom, "the store publishes the new authoritative Room object");

  const changedRoom = room("ABCDE", "viewer-1", { kind: "response", actorId: "viewer-1", legalActions: ["respond"] });
  store.publish(changedRoom);
  const changedDecision = selectDecision(store.getSnapshot());
  assert.notStrictEqual(changedDecision, unchangedDecision, "a changed CurrentAction produces a new selected decision");
  assert.equal(changedDecision.currentAction.kind, "response");
});

test("session retirement wipes private projection once and rejects stale viewer publication", () => {
  const store = new RoomSessionStore();
  const firstView = view("ABCDE", "viewer-1", 1);
  store.setSession(firstView);
  store.publish(room("ABCDE", "viewer-1"));
  let notifications = 0;
  store.subscribe(() => { notifications++; });

  assert.equal(store.setSession(view("ABCDE", "viewer-2", 2)), true);
  assert.equal(notifications, 1, "viewer retirement produces one clear publication");
  assert.equal(store.getSnapshot(), null);
  assert.equal(store.publish(room("ABCDE", "viewer-1")), false, "a late prior-viewer response cannot repopulate private data");
  const secondRoom = room("ABCDE", "viewer-2");
  assert.equal(store.publish(secondRoom), true);
  assert.equal(store.getSnapshot().myHand[0].id, "private-viewer-2");

  assert.equal(store.setSession(view("", null, 3, false)), true);
  assert.equal(notifications, 3, "leave clears the selected viewer once");
  assert.equal(store.getSnapshot(), null);
  assert.equal(store.setSession(view("", null, 3, false)), false);
  assert.equal(notifications, 3, "repeating the same retirement is a no-op");
});

test("clock updates have independent subscribers and follow the accepted Store session", () => {
  const store = new RoomSessionStore();
  const scope = { epoch: 1, instance: "b".repeat(64), viewerId: "viewer-1", generation: 0 };
  const sample = sampleRoomClock(scope, 1000, 98, 100);
  const core = room("ABCDE", "viewer-1");
  let roomNotifications = 0;
  const clockNotifications = [];
  store.subscribe(() => { roomNotifications++; });
  const unsubscribe = store.subscribeClock(() => clockNotifications.push(store.getClockSnapshot()));
  const firstView = view("ABCDE", "viewer-1", 1, true, scope.instance);
  store.setSession(firstView);
  store.setClock(sample);
  assert.equal(store.getClockSnapshot(), null);
  assert.equal(store.publish(core, firstView), true);
  store.setClock(sample);
  store.setClock(sample);
  assert.deepEqual(clockNotifications, [sample]);
  assert.strictEqual(store.getSnapshot(), core);
  assert.equal(roomNotifications, 1);

  const nextView = view("ABCDE", "viewer-1", 2, true, "c".repeat(64));
  store.setSession(nextView);
  assert.deepEqual(clockNotifications, [sample, null]);
  assert.equal(store.getClockSnapshot(), null);
  assert.equal(store.publish(room("ABCDE", "viewer-1"), firstView), false);
  assert.equal(store.publish(room("ABCDE", "viewer-1")), false);
  assert.equal(store.publish(room("ABCDE", "viewer-1"), nextView), true);
  store.setClock(sampleRoomClock({ ...scope, epoch: 2 }, 2000, 200, 201));
  assert.equal(store.getClockSnapshot(), null);
  unsubscribe();
  const nextSample = sampleRoomClock({ ...scope, epoch: 2, instance: nextView.instance }, 2000, 200, 201);
  store.setClock(nextSample);
  assert.strictEqual(store.getClockSnapshot(), nextSample);
  assert.deepEqual(clockNotifications, [sample, null]);
});

test("Home route and GameRoom consume one Gateway session store", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const gameRoom = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
  const session = readFileSync(new URL("../app/room-session/use-room-entry-session.ts", import.meta.url), "utf8");
  const home = page.slice(page.indexOf("export default function Home()"));
  assert.match(home, /useRoomEntrySession\(\)/);
  assert.match(session, /new RoomSessionStore<Room>\(reducePublicGameHistory\)/);
  assert.match(session, /useSyncExternalStore\(\s*roomSessionStore\.subscribePaired, roomSessionStore\.getPairedSnapshot, roomSessionStore\.getPairedSnapshot,/);
  assert.match(session, /onSessionChange: \(view, previous\) => \{[\s\S]*?roomSessionStore\.setSession\(view\)/);
  assert.match(session, /onRoom: \(nextRoom, source, view\) => \{[\s\S]*?roomSessionStore\.publish\(nextRoom, view\)/);
  assert.equal((session.match(/roomSessionStore\.publish\(/g) ?? []).length, 1);
  assert.doesNotMatch(session, /useState<Room \| null>/);
  assert.doesNotMatch(session, /setRoom\(/);
  assert.match(gameRoom, /useRoomSessionSelector\(roomSessionStore, selectRoomSessionDecision, sameRoomSessionDecision\)/);
  assert.match(gameRoom, /currentAction: currentDecision\?\.currentAction \?\? null/);
});

test("C01 paired snapshots expose a cleared new view and accept only its scoped Room and clock", () => {
  const store = new RoomSessionStore();
  const scopeA = view("ABCDE", "viewer-1", 1, true, "a".repeat(64));
  const scopeB = view("ABCDE", "viewer-1", 2, true, "b".repeat(64));
  const roomA = room("ABCDE", "viewer-1");
  const roomB = room("ABCDE", "viewer-1");
  const observations = [];
  store.subscribePaired(() => observations.push(store.getPairedSnapshot()));
  assert.equal(store.setSession(scopeA), true);
  assert.equal(store.publish(roomA, scopeA), true);
  store.setClock(sampleRoomClock({ ...scopeA, generation: 0 }, 1000, 10, 15));
  store.subscribeClock(() => {
    assert.deepEqual(store.getPairedSnapshot(), { room: null, sessionView: scopeB });
  });
  assert.equal(store.setSession(scopeB), true);
  assert.equal(store.publish(roomA, scopeA), false);
  assert.equal(store.publish(roomB, scopeB), true);
  assert.equal(store.setSession(scopeB), false);
  assert.strictEqual(store.getPairedSnapshot(), observations.at(-1));
  assert.deepEqual(observations, [
    { room: null, sessionView: scopeA }, { room: roomA, sessionView: scopeA },
    { room: null, sessionView: scopeB }, { room: roomB, sessionView: scopeB },
  ]);
});

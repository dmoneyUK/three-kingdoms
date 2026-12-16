import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RoomCommandGateway } from "../app/room-session/room-command-gateway.ts";
import { RoomSessionStore } from "../app/room-session/room-session-store.ts";
import { WaitingRoom } from "../app/page.tsx";
import { normalizeRoomData } from "../game/room-safety.js";

const homeSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const sessionSource = readFileSync(new URL("../app/room-session/use-room-entry-session.ts", import.meta.url), "utf8");

function json(value, status = 200) {
  return Response.json(value, { status });
}

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function lobbyRoom({ meId = "host", botDemoEnabled = false, isTestRoom = false, players = [] } = {}) {
  return normalizeRoomData({
    code: "UX3AI", status: "lobby", maxPlayers: 4, isHost: meId === "host", meId,
    botDemoEnabled, isTestRoom, players: players.length ? players : [
      { id: "host", name: "Host", seat: 0, isHost: true, isTestPlayer: false, isBot: false },
    ],
  });
}

test("Bot Hero refresh stays under the single UX3 Gateway polling owner", () => {
  assert.match(homeSource, /const \{\s*name, setName, code, setCode, roomSessionStore, room, sessionView/);
  assert.match(homeSource, /botDemoEnabled: room\.botDemoEnabled/,
    "the UX3 entry boundary projects the server-owned Bot feature flag");
  assert.match(homeSource, /onAddBot=\{\(\) => send\("add_bot", \{ requestId: crypto\.randomUUID\(\) \}\)\}/,
    "the host Bot action keeps request identity and the UX3 session command owner");
  assert.match(homeSource, /onRemoveBot=\{\(botId\) => send\("remove_bot", \{ botId \}\)\}/,
    "the host Bot removal uses the UX3 session command owner");
  assert.match(sessionSource, /const \{\s*room,\s*sessionView\s*\} = useSyncExternalStore\(\s*roomSessionStore\.subscribePaired,\s*roomSessionStore\.getPairedSnapshot,\s*roomSessionStore\.getPairedSnapshot,\s*\)/,
    "Room and session scope are consumed atomically from the same Store snapshot");
  assert.match(sessionSource, /room\?\.status === "heroes" && room\.botDemoEnabled \? ROOM_ENTRY_TIMING\.heroSelectionPoll/,
    "the active poll policy includes Hero selection only for the Bot demo");
  assert.match(sessionSource, /heroSelectionPoll: 1000/,
    "visible Bot Hero refreshes retain the one-second interval");
  assert.equal((sessionSource.match(/setTimeout\(async \(\) => \{ await fetchRoom\(\{ reason: "poll" \}\); schedule\(\); \}/g) ?? []).length, 1,
    "Hero selection keeps one sequential Gateway poll owner and does not add a second timer");
  assert.match(sessionSource, /!pageVisible \? ROOM_ENTRY_TIMING\.hiddenPoll/,
    "the Hero selection refresh retains the existing hidden-tab interval");
  assert.match(sessionSource, /gateway\.stale \? gateway\.retryDelay\(!pageVisible\) : interval/,
    "the Hero selection refresh retains existing stale-response backoff");
});

test("Bot/Test lobby restrictions and status normalization fail closed across the UX3 render boundary", () => {
  const normalized = normalizeRoomData({
    code: "NORM1", status: "lobby", maxPlayers: 4, players: [
      { id: "human", name: "Human", seat: 0, isBot: false, botStatus: "thinking" },
      { id: "bot", name: "Bot", seat: 1, isBot: true, botStatus: "waiting_for_human" },
    ],
  });
  assert.equal(normalized.players[0].botStatus, null, "non-Bot projections cannot carry a Bot status");
  assert.equal(normalized.players[1].botStatus, "waiting_for_human");

  const props = { busy: false, error: "", onStart: () => {}, onAddTestPlayers: () => {}, onAddBot: () => {}, onRemoveBot: () => {}, onEnableTestRoom: () => {}, onConfigureTestHands: () => {}, onLeave: () => {} };
  const emptyBotDemoLobby = lobbyRoom({ botDemoEnabled: true });
  const emptyBotDemoHtml = renderToStaticMarkup(React.createElement(WaitingRoom, { ...props, room: emptyBotDemoLobby }));
  assert.match(emptyBotDemoHtml, />\+ Bot<\/button>/, "an empty Bot-enabled lobby keeps the genuine Bot entry point");
  assert.match(emptyBotDemoHtml, /\+ Add 3 Test Players/, "an empty Bot-enabled lobby keeps the UX3 Test Player entry point");
  assert.match(emptyBotDemoHtml, /Enable Test Game/, "an empty Bot-enabled lobby keeps the UX3 Test Game entry point");

  const botDemoTestRoom = lobbyRoom({ botDemoEnabled: true, isTestRoom: true });
  const botDemoTestRoomHtml = renderToStaticMarkup(React.createElement(WaitingRoom, { ...props, room: botDemoTestRoom }));
  assert.match(botDemoTestRoomHtml, /\+ Add 3 Test Players/, "an existing Bot-enabled Test Game can still add its controlled Test Players");
  assert.doesNotMatch(botDemoTestRoomHtml, />\+ Bot<\/button>/, "a Test Game cannot add genuine Bot seats");

  const mixed = lobbyRoom({ botDemoEnabled: true, players: [
    { id: "host", name: "Host", seat: 0, isHost: true, isTestPlayer: false },
    { id: "test", name: "Test Player", seat: 1, isTestPlayer: true },
    { id: "bot", name: "BOT 3", seat: 2, isBot: true, botStatus: "error" },
  ] });
  const mixedHtml = renderToStaticMarkup(React.createElement(WaitingRoom, { ...props, room: mixed }));
  assert.doesNotMatch(mixedHtml, /\+ Bot|Remove bot/,
    "a mixed legacy/Test roster cannot expose genuine-Bot mutation controls");

  const botLobby = lobbyRoom({ botDemoEnabled: true, players: [
    { id: "host", name: "Host", seat: 0, isHost: true },
    { id: "bot", name: "BOT 2", seat: 1, isBot: true, botStatus: "thinking" },
  ] });
  const botHtml = renderToStaticMarkup(React.createElement(WaitingRoom, { ...props, room: botLobby }));
  assert.match(botHtml, />\+ Bot<\/button>/);
  assert.match(botHtml, /aria-label="Remove bot BOT 2"/);
  assert.match(botHtml, /BOT<\/small>/, "Bot status remains accessible without exposing private state");
});

test("Gateway preserves Bot request identity while gameplay context remains opt-in", async () => {
  const requests = [];
  const room = lobbyRoom({ botDemoEnabled: true, players: [{ id: "host", name: "Host", seat: 0, isHost: true }] });
  const gateway = new RoomCommandGateway({
    fetcher: async (input, init = {}) => {
      requests.push({ input: String(input), method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null });
      if (init.method === "POST") return json({ room, token: "host-token" }, 201);
      return json(room);
    },
    normalize: (value) => value && typeof value === "object" ? value : null,
    storage: () => storage(),
    callbacks: { onRoom: () => true },
  });
  assert.equal(await gateway.command({ action: "create", name: "Host", code: "" }), true);
  const requestId = "8d2c5f2d-2c2f-4a3b-8b09-b4c8f7d4a112";
  assert.equal(await gateway.command({ action: "add_bot", name: "Host", code: "UX3AI", extra: { requestId } }), true);
  const add = requests.find((request) => request.body?.action === "add_bot");
  assert.deepEqual(add?.body?.requestId, requestId);
  assert.equal(Object.hasOwn(add?.body ?? {}, "context"), false, "lobby Bot mutations carry no stale gameplay context");

  assert.equal(await gateway.command({
    action: "play_card", name: "Host", code: "UX3AI", extra: { cardId: "card-1" },
    context: { actionRevision: "r2", meId: "host", phase: "play", actorId: "host" },
  }), true);
  const play = requests.find((request) => request.body?.action === "play_card");
  assert.deepEqual(play?.body?.context, { actionRevision: "r2", meId: "host", phase: "play", actorId: "host" });
});

test("Store retires the prior viewer projection and retains authoritative Bot flags after an epoch switch", () => {
  const store = new RoomSessionStore();
  store.setSession({ roomCode: "UX3AI", viewerId: "host", epoch: 1, active: true });
  const first = lobbyRoom({ meId: "host", botDemoEnabled: true, players: [
    { id: "host", name: "Host", seat: 0, isHost: true },
    { id: "bot", name: "BOT 2", seat: 1, isBot: true, botStatus: "thinking" },
  ] });
  assert.equal(store.publish(first), true);
  store.setSession({ roomCode: "UX3AI", viewerId: "bot", epoch: 2, active: true });
  assert.equal(store.publish(first), false, "a late old-view response cannot repopulate private state");
  const second = lobbyRoom({ meId: "bot", botDemoEnabled: true, players: [
    { id: "host", name: "Host", seat: 0, isHost: true },
    { id: "bot", name: "BOT 2", seat: 1, isBot: true, botStatus: "waiting_for_human" },
  ] });
  assert.equal(store.publish(second), true);
  assert.equal(store.getSnapshot().meId, "bot");
  assert.equal(store.getSnapshot().players.find((player) => player.isBot).botStatus, "waiting_for_human");
});

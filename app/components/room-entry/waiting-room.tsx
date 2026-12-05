import { useState } from "react";
import { cardDefinition } from "../../../game/cards";
import type { CardKind } from "../../../game/model";
import { MAX_AVAILABLE_CLASSIC_PLAYERS, roomAvailabilityLimit } from "../../../game/room-availability";
import { STANDARD_PRESET_CARD_KINDS, TEST_HAND_PRESET_OPTIONS, testHandPresetCompatibilityError, testHandPresetFor } from "../../../game/test-hand-presets";
import type { TestHandPreset, TestHandPresetId } from "../../../game/test-hand-presets";
import type { Room } from "../../room-session/room-contracts";
import type { Player } from "../game/player-types";
import { Brand } from "./entry-brand";

type TestHandDraft = Record<number, Array<CardKind | "">>;

type WaitingRoomData = Readonly<Omit<Pick<Room, "code" | "status" | "maxPlayers" | "isHost" | "isTestRoom" | "botDemoEnabled" | "testHandPreset">, "players"> & {
  players: readonly Readonly<Pick<Player, "id" | "name" | "seat" | "isHost" | "isTestPlayer" | "isBot" | "botStatus" | "generalReady">>[];
}>;

function testHandDraftFrom(preset: TestHandPreset | null): TestHandDraft {
  return Object.fromEntries(Object.entries(preset?.handsBySeat ?? {}).map(([seat, kinds]) => [Number(seat), [...kinds]]));
}

type WaitingRoomProps = {
  room: WaitingRoomData;
  busy: boolean;
  error: string;
  onStart: () => void;
  onAddTestPlayers: (count: number) => void;
  onAddBot: () => void;
  onRemoveBot: (botId: string) => void;
  onEnableTestRoom: () => void;
  onConfigureTestHands: (presetId: TestHandPresetId, handsBySeat: Record<number, CardKind[]>, expectedRevision: number) => void;
  onLeave: () => void;
};

export function WaitingRoom(props: WaitingRoomProps) {
  const { room } = props;
  const key = `${room.code}:${room.isTestRoom ? "test" : "normal"}:${room.testHandPreset?.revision ?? 0}`;
  return <WaitingRoomEditor key={key} {...props} />;
}

function WaitingRoomEditor({ room, busy, error, onStart, onAddTestPlayers, onAddBot, onRemoveBot, onEnableTestRoom, onConfigureTestHands, onLeave }: WaitingRoomProps) {
  const share = async () => { await navigator.clipboard?.writeText(room.code); };
  const playerLimit = roomAvailabilityLimit(room.maxPlayers);
  const displaySeatCount = Math.max(playerLimit, ...room.players.map((player) => player.seat + 1));
  const overCapacityLegacyLobby = room.status === "lobby" && room.maxPlayers > MAX_AVAILABLE_CLASSIC_PLAYERS && room.players.length > MAX_AVAILABLE_CLASSIC_PLAYERS;
  const canStart = room.players.length >= 4 && room.players.length <= playerLimit;
  const botCount = room.players.filter((player) => player.isBot).length;
  const availableBotSeats = Math.max(0, Math.min(playerLimit - room.players.length, 3 - botCount));
  const canManageBotSeats = room.isHost && room.botDemoEnabled && !room.isTestRoom
    && !room.players.some((player) => player.isTestPlayer);
  const showTestPlayerControls = room.isHost && !room.botDemoEnabled && !room.players.some((player) => player.isBot);
  const availableTestPlayerSeats = Math.max(0, playerLimit - room.players.length);
  const [testPlayerCount, setTestPlayerCount] = useState(() => Math.max(1, Math.min(3, 4 - room.players.length)));
  const selectedTestPlayerCount = Math.min(testPlayerCount, availableTestPlayerSeats);
  const savedPreset = room.testHandPreset;
  const [selectedPreset, setSelectedPreset] = useState<TestHandPresetId>(savedPreset?.id ?? "random");
  const [customDraft, setCustomDraft] = useState<TestHandDraft>(() => testHandDraftFrom(savedPreset?.id === "custom" ? savedPreset : null));
  const currentSeatOrder = room.players.map((player) => player.seat).sort((left, right) => left - right);
  const currentSeats = new Set(currentSeatOrder);

  const customHands = Object.fromEntries(Object.entries(customDraft)
    .map(([seat, kinds]) => [Number(seat), kinds.filter((kind): kind is CardKind => Boolean(kind))])
    .filter(([, kinds]) => (kinds as CardKind[]).length > 0)) as Record<number, CardKind[]>;
  const handsForPreview = selectedPreset === "custom" ? customHands : testHandPresetFor(selectedPreset, currentSeatOrder).handsBySeat;
  const selectedPresetCompatibilityError = testHandPresetCompatibilityError(selectedPreset, currentSeats);
  const savedPresetCompatibilityError = savedPreset ? testHandPresetCompatibilityError(savedPreset.id, currentSeats) : null;
  const savedCustomHands = savedPreset?.id === "custom" ? savedPreset.handsBySeat : {};
  const presetDirty = room.isTestRoom && (selectedPreset !== (savedPreset?.id ?? "random")
    || selectedPreset === "custom" && JSON.stringify(customHands) !== JSON.stringify(savedCustomHands));
  const handLabel = (kinds: CardKind[]) => kinds.map((kind) => cardDefinition(kind).name).join(" · ");
  const updateCustomCard = (seat: number, slot: number, value: string) => {
    setCustomDraft((current) => {
      const kinds = [...(current[seat] ?? [])];
      while (kinds.length <= slot) kinds.push("");
      kinds[slot] = value as CardKind | "";
      return { ...current, [seat]: kinds };
    });
  };
  const savePreset = () => onConfigureTestHands(selectedPreset, selectedPreset === "custom" ? customHands : handsForPreview, savedPreset?.revision ?? 0);

  return <main className="lobby-shell"><header className="topbar"><Brand /><div className="room"><span className="live-dot" /> ROOM <b>{room.code}</b></div><button className="text-button" onClick={onLeave}>Leave room</button></header>
    <section className="lobby-content"><div className="lobby-heading"><span className="eyebrow">THE GENERALS ASSEMBLE</span><h1>Waiting room</h1>{room.isTestRoom && <span className="test-game-label">TEST GAME · HOST CONTROLLED</span>}<p>Share this code with your friends. The game can start when 4–6 players have joined.</p><button className="copy-code" onClick={share}><span>{room.code}</span><small>Tap to copy room code</small></button></div>
      {overCapacityLegacyLobby && <p className="room-cap-notice" role="status">This legacy lobby has more than six players. Starting and new joins are disabled under the current 4–6 player limit; all existing players remain listed.</p>}
      <div className="seat-grid">{Array.from({ length: displaySeatCount }, (_, seat) => { const player = room.players.find((item) => item.seat === seat); return <div className={["seat", player && "filled", player?.isBot && "bot-seat"].filter(Boolean).join(" ")} key={seat}>{player ? <><span className="seat-number">{seat + 1}</span><div className="seal">{player.name[0].toUpperCase()}</div><b>{player.name}</b><small>{player.isBot ? "BOT" : player.isHost ? "HOST" : player.isTestPlayer ? "TEST PLAYER" : "PLAYER"}</small>{player.isBot && canManageBotSeats && <button type="button" className="bot-seat-remove" aria-label={`Remove bot ${player.name}`} disabled={busy} onClick={() => onRemoveBot(player.id)}>Remove</button>}</> : <><span className="seat-number">{seat + 1}</span><div className="empty-seal">+</div><b>Open seat</b><small>WAITING FOR PLAYER</small></>}</div>; })}</div>
      <div className="lobby-actions"><span>{room.players.length} / {playerLimit} players</span><div className="host-actions">{room.isHost && <>{canManageBotSeats && availableBotSeats > 0 && <button type="button" className="bot-add-button" disabled={busy} onClick={onAddBot}>+ Bot</button>}{showTestPlayerControls && availableTestPlayerSeats > 0 && <div className="test-player-add-control"><label className="test-player-count-label"><span>TEST PLAYERS TO ADD</span><select aria-label="Test players to add" value={selectedTestPlayerCount} disabled={busy} onChange={(event) => setTestPlayerCount(Number(event.target.value))}>{Array.from({ length: availableTestPlayerSeats }, (_, index) => index + 1).map((count) => <option value={count} key={count}>{count} player{count === 1 ? "" : "s"}</option>)}</select></label><button className="test-button" disabled={busy || selectedTestPlayerCount < 1} onClick={() => onAddTestPlayers(selectedTestPlayerCount)}>+ Add {selectedTestPlayerCount} Test Player{selectedTestPlayerCount === 1 ? "" : "s"}</button></div>}{showTestPlayerControls && !room.isTestRoom && <button className="test-mode-button" disabled={busy || !canStart} onClick={onEnableTestRoom}>Enable Test Game</button>}<button className="gold-button" disabled={busy || !canStart || room.isTestRoom && (!savedPreset || presetDirty || Boolean(savedPresetCompatibilityError))} onClick={onStart}>{busy ? "Preparing…" : room.players.length < 4 ? `Need ${4 - room.players.length} more` : "Start game"}</button></>}{!room.isHost && <p>Waiting for the host to start…</p>}</div></div>
      {room.isTestRoom && room.isHost && savedPreset && <section className="test-preset-panel" aria-label="Preset Hands configuration">
        <div className="test-preset-heading"><div><span className="eyebrow">HOST TEST CONTROLS</span><h2>Preset Hands</h2></div><span className="preset-revision">Saved · v{savedPreset.revision}</span></div>
        <label className="preset-select-label"><span>STARTING-HAND SCENARIO</span><select aria-label="Preset Hands" value={selectedPreset} disabled={busy} onChange={(event) => setSelectedPreset(event.target.value as TestHandPresetId)}>{TEST_HAND_PRESET_OPTIONS.map((option) => <option value={option.id} key={option.id}>{option.name}</option>)}</select></label>
        {selectedPresetCompatibilityError && <p className="preset-summary-warning" role="status">{selectedPresetCompatibilityError}</p>}
        {savedPresetCompatibilityError && !selectedPresetCompatibilityError && <p className="preset-summary-warning" role="status">{savedPresetCompatibilityError} Choose and save another scenario before starting.</p>}
        {selectedPreset === "custom" ? <div className="preset-seat-grid">{room.players.map((player) => <fieldset className="preset-seat" key={player.id}><legend>Seat {player.seat + 1} · {player.name}</legend>{Array.from({ length: 4 }, (_, slot) => <label key={slot}><span>Card {slot + 1}</span><select aria-label={`${player.name} starting card ${slot + 1}`} value={customDraft[player.seat]?.[slot] ?? ""} disabled={busy} onChange={(event) => updateCustomCard(player.seat, slot, event.target.value)}><option value="">Fill randomly</option>{STANDARD_PRESET_CARD_KINDS.map((kind) => <option value={kind} key={kind}>{cardDefinition(kind).name}</option>)}</select></label>)}</fieldset>)}</div>
          : <div className="preset-seat-grid preset-summary">{selectedPreset === "random" ? <p>All four opening cards per player are dealt randomly from the shuffled Standard deck.</p> : room.players.filter((player) => handsForPreview[player.seat]?.length).map((player) => <div className="preset-seat-summary" key={player.id}><b>Seat {player.seat + 1} · {player.name}</b><span>{handLabel(handsForPreview[player.seat] ?? [])}</span></div>)}</div>}
        <div className="preset-actions"><p>Specified cards keep their real Standard-deck suit, rank and physical ID. Unspecified slots are dealt randomly.</p><button className="test-button" disabled={busy || !presetDirty || Boolean(selectedPresetCompatibilityError)} onClick={savePreset}>{busy ? "Saving…" : "Save Preset"}</button></div>
      </section>}
      {room.isTestRoom && !room.isHost && <p className="test-room-note">This is a host-controlled TEST GAME. Starting-hand configuration is private to the host.</p>}
      {error && <p className="error" role="alert">{error}</p>}</section></main>;
}

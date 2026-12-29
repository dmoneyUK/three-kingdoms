"use client";

import { InteractionStage } from "./components/game/interaction-stage";
import { LandingView } from "./components/room-entry/landing-view";
import { TraceDownloadControl } from "./components/game/game-system-controls";
import { GameRoomErrorBoundary } from "./components/game/game-room-error-boundary";
import { useRoomEntrySession } from "./room-session/use-room-entry-session";
import { WaitingRoom as WaitingRoomView } from "./components/room-entry/waiting-room";
import { HeroSelection as HeroSelectionView } from "./components/room-entry/hero-selection";
import { verifiedStauchnessCostFrameForEvent } from "./presentation/proofs/hero-skill-proofs";
import { verifiedRockCleavingAxeCostFrameForEvent } from "./presentation/proofs/equipment-proofs";
import { buildPresentationClientView } from "../game/presentation-client";
import { GameRoom } from "./components/game/game-room";

export { InteractionStage };
export { Countdown } from "./components/game/game-system-controls";
export { GameRoomErrorBoundary } from "./components/game/game-room-error-boundary";
export { WaitingRoom } from "./components/room-entry/waiting-room";
export { HeroSelection } from "./components/room-entry/hero-selection";
export { HeroInfoDialog, HeroDetailsPreview } from "./components/room-entry/hero-details";
export { calculateHandCardStep } from "./presentation/layout/use-hand-rail-measurement";
export { MandatoryChoiceDialog } from "./components/game/choices/mandatory-choice-dialog";
export { verifiedStauchnessCostFrameForEvent };
export { verifiedRockCleavingAxeCostFrameForEvent };
export { buildConsoleVerifiedCopies, buildDecisionPresentation } from "./interaction/console-controller";
export type { DecisionPresentation } from "./interaction/console-controller";
export { HERO_PASSIVE_SKILL_NAMES, HERO_SKILL_EFFECT_IDS, HERO_SKILL_RESPONSE_IDS } from "./interaction/game-room-action-copy";
export { HERO_ART_BY_ID, HeroPortrait } from "./components/game/hero-portrait";
export { LocalPlayerDock } from "./components/game/local-player-dock";
export { projectSideColumnSeat } from "./components/game/opponent-player-card";
export { buildActiveSkillSubmission, normalizeActiveCardSkillSelection } from "./interaction/active-skill-draft";
export { GameRoom };
export { presentationViewKey } from "./components/game/game-room";

export function hpDisplay(hp: number | null) { return hp !== null && hp <= 0 ? `${hp} HP` : "♥".repeat(Math.max(0, hp ?? 0)); }

export default function Home() {
  const {
    name, setName, code, setCode, roomSessionStore, room, sessionView, publicTargetTransportReady, busy, busyAction,
    error, connectionInterrupted, traceAvailable, send, downloadServerDiagnostics, fetchRoom, notePublicCounterReadVisible,
    switchTestViewer, retryGameScreen, leave,
  } = useRoomEntrySession();
  const presentationView = room ? buildPresentationClientView(room.presentationSnapshot, room.meId) : null;
  const connectionStatus = <div role="status" className="room-connection-status" hidden={!connectionInterrupted}>Connection interrupted. Reconnecting…</div>;

  if (room?.status === "started" || room?.status === "playing" || room?.status === "finished") {
    const presentationTurnKey = [room.code, room.meId, room.publicPresentationTurn?.epoch ?? 0, room.publicPresentationTurn?.retireAll ? "finished" : "active"].join(":");
    const gameRoomKey = sessionView.instance === null ? presentationTurnKey
      : JSON.stringify([sessionView.instance, sessionView.epoch, presentationTurnKey]);
    return <>{connectionStatus}<GameRoomErrorBoundary key={gameRoomKey} room={room} onRecover={retryGameScreen} onLeave={leave}><GameRoom room={room} roomSessionStore={roomSessionStore} sessionEpoch={sessionView.epoch} sessionInstance={sessionView.instance} publicTargetTransportReady={publicTargetTransportReady} presentationView={presentationView ?? buildPresentationClientView(null, null)} busy={busy || connectionInterrupted} busyAction={busyAction} error={error} onAction={send} onRefreshRoom={() => fetchRoom({ viewerId: sessionView.viewerId ?? room.meId, forceFresh: true, reason: "game-screen-refresh" })} onLeave={leave} onPublicCounterReadVisible={notePublicCounterReadVisible} onSwitchTestViewer={switchTestViewer} onDownloadServerDiagnostics={downloadServerDiagnostics} /></GameRoomErrorBoundary></>;
  }
  if (room?.status === "heroes") return <>{connectionStatus}<HeroSelectionView room={{
    code: room.code,
    isTestController: room.isTestController,
    meId: room.meId,
    myRole: room.myRole,
    myHeroOptions: room.myHeroOptions,
    players: room.players.map((player) => ({ id: player.id, name: player.name, seat: player.seat, hero: player.hero, generalReady: player.generalReady })),
    isMyAction: room.isMyAction,
    actionPlayerId: room.actionPlayerId,
    isTestRoom: room.isTestRoom,
  }} busy={busy || connectionInterrupted} error={error} onChoose={(heroId) => send("choose_hero", { heroId })} onLeave={leave} /></>;
  if (room) return <>{connectionStatus}<WaitingRoomView room={{
    code: room.code,
    status: room.status,
    maxPlayers: room.maxPlayers,
    isHost: room.isHost,
    isTestRoom: room.isTestRoom,
    botDemoEnabled: room.botDemoEnabled,
    testHandPreset: room.testHandPreset,
    players: room.players.map((player) => ({ id: player.id, name: player.name, seat: player.seat, isHost: player.isHost, isTestPlayer: player.isTestPlayer, isBot: player.isBot, botStatus: player.botStatus, generalReady: player.generalReady })),
  }} busy={busy || connectionInterrupted} error={error} onStart={() => send("start")} onAddTestPlayers={(count) => send("add_test_players", { count })} onAddBot={() => send("add_bot", { requestId: crypto.randomUUID() })} onRemoveBot={(botId) => send("remove_bot", { botId })} onEnableTestRoom={() => send("enable_test_room")} onConfigureTestHands={(presetId, handsBySeat, expectedRevision) => send("configure_test_hands", { presetId, handsBySeat, expectedRevision })} onLeave={leave} /></>;

  const traceControl = traceAvailable ? <div className="trace-download-entry"><small>A game UX trace is available in this tab.</small><TraceDownloadControl buttonClassName="outline-button trace-download-landing" fallbackClassName="outline-button trace-download-landing trace-download-fallback" /></div> : null;
  return <LandingView name={name} onNameChange={setName} code={code} onCodeChange={setCode} busy={busy} connectionInterrupted={connectionInterrupted} error={error} traceControl={traceControl} onCreate={() => send("create")} onJoin={() => send("join")} />;
}

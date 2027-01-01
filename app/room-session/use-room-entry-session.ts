import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import type { GameplayAction } from "../../game/protocol.js";
import { runSharedResponseExpiryAttempt } from "../../game/shared-response-expiry";
import { shouldAcceptPublicPresentationTurn, type PublicPresentationTurnViewer } from "../../game/public-presentation-turn";
import type { Room } from "./room-contracts";
import { isLocalCavalryPending, isLocalCavalryPostHint, isLocalCavalrySuccessor } from "./local-room-read-capability";
import { isLocalLuoshenRead, isLocalLuoshenPending, isLocalLuoshenSuccessor, localLuoshenPostIntent } from "./local-room-read-capability";
import { isLocalFanjianRead, isLocalFanjianPending, isLocalFanjianSuccessor, localFanjianPostIntent } from "./local-room-read-capability";
import { isLocalGuoJiaLegacyPostHint, isLocalGuoJiaLegacySuccessor } from "./local-room-read-capability";
import { isLocalStargazingPostHint, isLocalStargazingSuccessor } from "./local-room-read-capability";
import { isLocalGreenDragonPostHint, isLocalGreenDragonSuccessor } from "./local-room-read-capability";
import { isLocalBorrowedSwordPostHint, isLocalBorrowedSwordRead, isLocalBorrowedSwordSuccessor, isLocalTargetHandPostHint, isLocalTargetHandSuccessor, isLocalYinYangPostHint, isLocalYinYangSuccessor } from "./local-room-read-capability";
import { isLocalDeflectionRead, isLocalDeflectionSuccessor, localDeflectionPostIntent } from "./local-room-read-capability";
import { isLocalTargetPublicRead, isLocalTargetPublicPostHint, isLocalTargetPublicSuccessor } from "./local-room-read-capability";
import { isLocalOathNegation, isLocalOathSuccessor, isLocalDrawTwoNegation, isLocalDrawTwoPostHint, isLocalDrawTwoSuccessor, isLocalEightTrigramsPostHint, isLocalEightTrigramsResponsePostHint, isLocalEightTrigramsResponseSuccessor, isLocalEightTrigramsSuccessor, isLocalEightTrigramsWindow, isLocalGuoJiaPostHint, isLocalGuoJiaSuccessor, isLocalJijiangDamagePostHint, isLocalJijiangDamageSuccessor, isLocalJijiangDodge, isLocalJijiangDodgeSuccessor, isLocalLightningPostHint, isLocalLightningSuccessor, localRoomReadCapability, isLocalKirinPending, isLocalKirinPostHint, isLocalKirinSuccessor, isLocalBumperHarvestFinalHold, isLocalBumperHarvestSuccessor, localBumperHarvestFinalHoldIdentity, isLocalFrostPending, isLocalFrostPostHint, isLocalFrostSuccessor } from "./local-room-read-capability";
import { isLocalAxePending, isLocalAxePostHint, isLocalAxeSuccessor } from "./local-room-read-capability";
import { isLocalDyingPostHint, isLocalDyingWindowRead, ownsCanonicalDyingExpiry } from "./local-room-read-capability";
import { isLocalComposureRead, isLocalComposureSuccessor, isLocalComposureTurnRead, isLocalOrdinaryDiscardRead, localComposurePostIntent } from "./local-room-read-capability";
import { isLocalGanglieRead, isLocalGanglieSuccessor, localGangliePostIntent } from "./local-room-read-capability";
import { isLocalJianxiongRead, isLocalJianxiongSuccessor, localJianxiongPostIntent } from "./local-room-read-capability";
import { isLocalPanFengAxeDefeatPending, isLocalPanFengAxeDefeatSuccessor, isLocalPanFengAxeLethalSuccessor, isLocalPanFengAxeSuccessor } from "./local-room-read-capability";
import { isLocalCommittedLossWindow, isLocalCommittedLossSuccessor, localCommittedLossPostIntent } from "./local-room-read-capability";
import { isLocalTriumphantRead, isLocalTriumphantPostHint, isLocalTriumphantSuccessor } from "./local-room-read-capability";
import { isLocalSelfSacrificeRead, localSelfSacrificePostIntent, isLocalSelfSacrificePending, isLocalSelfSacrificeSuccessor } from "./local-room-read-capability";
import { isLocalDauntlessRead, localDauntlessPostIntent, isLocalDauntlessPending, isLocalDauntlessSuccessor } from "./local-room-read-capability";
import { isLocalZhihengRead, localZhihengPostIntent, isLocalZhihengSuccessor } from "./local-room-read-capability";
import { isLocalBetrothmentRead, localBetrothmentPostIntent, isLocalBetrothmentPending, isLocalBetrothmentSuccessor } from "./local-room-read-capability";
import { isLocalProdigalHealerRead, localProdigalHealerPostIntent, isLocalProdigalHealerPending, isLocalProdigalHealerSuccessor } from "./local-room-read-capability";
import { isLocalRendeRead, isLocalRendeRecipientRead, localRendePostIntent, isLocalRendeSuccessor } from "./local-room-read-capability";
import { isLocalRetaliationRead, isLocalRetaliationSuccessor, localRetaliationPostIntent, type LocalRetaliationReadIntent } from "./local-room-read-capability";
import { resolveTestControllerHeroViewer, RoomCommandGateway, type RoomSessionView, type TestControllerHeroViewerReturn } from "./room-command-gateway";
import { RoomSessionStore, useRoomActionClock, type RoomActionClock } from "./room-session-store";
import { estimateRoomClock } from "./room-clock";
import { reducePublicGameHistory } from "./public-game-history";
import { PUBLIC_NEGATION_COUNTER_READ_MS } from "../presentation/lifecycle/use-negation-read";
import { beginAttackDodgeUxTraceSession, getAttackDodgeUxTraceId, getAttackDodgeUxTraceServerSnapshot, hasAttackDodgeUxTrace, recordAttackDodgeUxTrace, recordPublicGameRoomSnapshot, resumeAttackDodgeUxTraceSession, sanitizeAttackDodgeUxTraceData, stopAttackDodgeUxTrace, subscribeToAttackDodgeUxTraceActive } from "../attack-dodge-ux-trace";

type RoomEntryAction = "create" | "join" | "start" | "add_test_players" | "add_bot" | "remove_bot" | "enable_test_room" | "configure_test_hands" | "choose_hero" | "heartbeat" | "expire_inactive_room" | GameplayAction;

function isLocalJijiangDodgePostHint(current: Room, candidate: Room): boolean {
  if (!isLocalJijiangDodge(current) || candidate.code !== current.code || candidate.status !== "playing"
    || !candidate.actionRevision || candidate.actionRevision === current.actionRevision) return false;
  const root = current.presentationSnapshot?.rootAction;
  if (!root || candidate.currentAction?.kind !== "turn" || candidate.currentAction.actorId !== root.sourceId) return false;
  const responses = candidate.presentationSnapshot?.attackDodgeResponses?.filter((proof) => proof.rootEventId === root.rootEventId) ?? [];
  const proof = responses[0];
  return responses.length === 1 && proof.semantics === "PROVEN" && proof.counterRelation === "BLOCKS_TARGET_EFFECT"
    && proof.interactionId === root.interactionId && proof.rootFrameId === root.rootFrameId
    && proof.rootSourceId === root.sourceId && proof.targetId === root.targetId && proof.responseActorId === root.targetId
    && proof.rootCardKind === "Attack" && proof.responseCardKind === "Dodge"
    && !proof.entourage && proof.responsePhysicalCardKind === undefined && proof.responsePlayedAs === undefined
    && proof.responseConversionEffectId === undefined && Boolean(proof.responseEventId)
    && Boolean(proof.rootResolutionId) && proof.responseResolutionId === proof.rootResolutionId;
}

type RoomEntrySession = {
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  code: string;
  setCode: Dispatch<SetStateAction<string>>;
  roomSessionStore: RoomSessionStore<Room>;
  room: Room | null;
  sessionView: RoomSessionView;
  publicTargetTransportReady: boolean;
  busy: boolean;
  busyAction: string | null;
  error: string;
  connectionInterrupted: boolean;
  traceAvailable: boolean;
  send: (action: RoomEntryAction, extra?: Record<string, unknown>) => Promise<boolean>;
  downloadServerDiagnostics: () => Promise<Blob>;
  fetchRoom: (options?: { viewerId?: string | null; forceFresh?: boolean; reason?: string }) => Promise<Room | false>;
  notePublicCounterReadVisible: (identity: string, durationMs?: number, renew?: boolean) => void;
  switchTestViewer: (playerId: string) => Promise<void>;
  retryGameScreen: () => Promise<boolean>;
  leave: () => void;
};

type OrdinaryDiscardRead = { roomCode: string; viewerId: string; epoch: number; instance: string; turnEpoch: number };
type CommittedLossRead = { roomCode: string; viewerId: string; epoch: number; instance: string; revision: string; intent: NonNullable<ReturnType<typeof localCommittedLossPostIntent>> };
type TriumphantRead = Omit<CommittedLossRead, "intent">;
type SelfSacrificeRead = TriumphantRead & { room: Room };
type DauntlessRead = SelfSacrificeRead & { intent: NonNullable<ReturnType<typeof localDauntlessPostIntent>> };
type ZhihengRead = SelfSacrificeRead & { intent: NonNullable<ReturnType<typeof localZhihengPostIntent>> };
type BetrothmentRead = SelfSacrificeRead & { intent: NonNullable<ReturnType<typeof localBetrothmentPostIntent>> };
type ProdigalHealerRead = SelfSacrificeRead & { intent: NonNullable<ReturnType<typeof localProdigalHealerPostIntent>> };
type RendeRead = SelfSacrificeRead & { intent: NonNullable<ReturnType<typeof localRendePostIntent>> };
type RetaliationRead = { roomCode: string; viewerId: string; epoch: number; instance: string; revision: string; intent: LocalRetaliationReadIntent };

function createOrdinaryDiscardReadScope() {
  let scope: OrdinaryDiscardRead | null = null;
  return {
    get: () => scope,
    set: (next: OrdinaryDiscardRead | null) => { scope = next; },
  };
}

function createCommittedLossReadScope() {
  let scope: CommittedLossRead | null = null;
  return { get: () => scope, set: (next: CommittedLossRead | null) => { scope = next; } };
}

function createTriumphantReadScope() {
  let scope: TriumphantRead | null = null;
  return { get: () => scope, set: (next: TriumphantRead | null) => { scope = next; } };
}

function createRendeReadScope() {
  let scope: RendeRead | null = null;
  return { get: () => scope, set: (next: RendeRead | null) => { scope = next; } };
}

function createSelfSacrificeReadScope() {
  let scope: SelfSacrificeRead | null = null;
  return { get: () => scope, set: (next: SelfSacrificeRead | null) => { scope = next; } };
}

function createDauntlessReadScope() {
  let scope: DauntlessRead | null = null;
  return { get: () => scope, set: (next: DauntlessRead | null) => { scope = next; } };
}

function dauntlessReadIntent(scope: DauntlessRead | null, pair: ReturnType<RoomSessionStore<Room>["getPairedSnapshot"]>, view: RoomSessionView) {
  if (!scope || pair.room !== scope.room || !view.active || view.roomCode !== scope.roomCode
    || view.viewerId !== scope.viewerId || view.epoch !== scope.epoch || view.instance !== scope.instance
    || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
    || pair.sessionView.viewerId !== view.viewerId || pair.room.actionRevision !== scope.revision
    || pair.room.code !== scope.roomCode || pair.room.meId !== scope.viewerId) return null;
  return scope.intent;
}

function createZhihengReadScope() {
  let scope: ZhihengRead | null = null;
  return { get: () => scope, set: (next: ZhihengRead | null) => { scope = next; } };
}

function zhihengReadIntent(scope: ZhihengRead | null, pair: ReturnType<RoomSessionStore<Room>["getPairedSnapshot"]>, view: RoomSessionView) {
  if (!scope || pair.room !== scope.room || !view.active || view.roomCode !== scope.roomCode
    || view.viewerId !== scope.viewerId || view.epoch !== scope.epoch || view.instance !== scope.instance
    || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
    || pair.sessionView.viewerId !== view.viewerId || pair.room.actionRevision !== scope.revision
    || pair.room.code !== scope.roomCode || pair.room.meId !== scope.viewerId) return null;
  return scope.intent;
}

function createBetrothmentReadScope() {
  let scope: BetrothmentRead | null = null;
  return { get: () => scope, set: (next: BetrothmentRead | null) => { scope = next; } };
}

function betrothmentReadIntent(scope: BetrothmentRead | null, pair: ReturnType<RoomSessionStore<Room>["getPairedSnapshot"]>, view: RoomSessionView) {
  if (!scope || pair.room !== scope.room || !view.active || view.roomCode !== scope.roomCode
    || view.viewerId !== scope.viewerId || view.epoch !== scope.epoch || view.instance !== scope.instance
    || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
    || pair.sessionView.viewerId !== view.viewerId || pair.room.actionRevision !== scope.revision
    || pair.room.code !== scope.roomCode || pair.room.meId !== scope.viewerId) return null;
  return scope.intent;
}

function createProdigalHealerReadScope() {
  let scope: ProdigalHealerRead | null = null;
  return { get: () => scope, set: (next: ProdigalHealerRead | null) => { scope = next; } };
}

function currentProdigalHealerRead(scope: ProdigalHealerRead, pair: ReturnType<RoomSessionStore["getPairedSnapshot"]>, view: RoomSessionView) {
  return pair.room === scope.room && view.active && view.roomCode === scope.roomCode && view.viewerId === scope.viewerId
    && view.epoch === scope.epoch && view.instance === scope.instance && pair.sessionView.epoch === view.epoch
    && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
    && pair.room.actionRevision === scope.revision && pair.room.code === scope.roomCode && pair.room.meId === scope.viewerId;
}

function selfSacrificeReadIntent(scope: SelfSacrificeRead | null, pair: ReturnType<RoomSessionStore["getPairedSnapshot"]>,
  view: RoomSessionView, candidate: Room) {
  if (!scope || pair.room !== scope.room || !view.active || view.roomCode !== scope.roomCode
    || view.viewerId !== scope.viewerId || view.epoch !== scope.epoch || view.instance !== scope.instance
    || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
    || pair.sessionView.viewerId !== view.viewerId || pair.room.actionRevision !== scope.revision
    || pair.room.code !== scope.roomCode || pair.room.meId !== scope.viewerId) return null;
  return localSelfSacrificePostIntent(pair.room, candidate, "trigger", "huang_gai_kurou");
}

function createRetaliationReadScope() {
  let scope: RetaliationRead | null = null;
  return {
    get: () => scope,
    set: (next: RetaliationRead | null) => { scope = next; },
  };
}

const ROOM_ENTRY_TIMING = {
  roomPoll: 8000,
  activeGamePoll: 2000,
  activePoll: 1000,
  heroSelectionPoll: 1000,
  hiddenPoll: 60000,
  presenceHeartbeat: 60000,
  inactivityCheck: 60000,
} as const;

/** Recheck the deadline under the accepted generation before claiming a watcher attempt. */
function checkRoomDeadline(
  clock: RoomActionClock<Room> | undefined,
  generation: number | undefined,
  deadline: number,
  schedule: (delay: number) => void,
): boolean {
  const reading = clock?.read();
  if (clock && !reading) { clock.recover(); return false; }
  if (clock && generation !== undefined && reading?.generation !== generation) return false;
  const remaining = deadline - (reading?.lower ?? Date.now());
  if (remaining > 0) { schedule(clock ? Math.ceil(remaining) : remaining); return false; }
  return true;
}

export function useRoomEntrySession(): RoomEntrySession {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [roomSessionStore] = useState(() => new RoomSessionStore<Room>(reducePublicGameHistory));
  const { room, sessionView } = useSyncExternalStore(
    roomSessionStore.subscribePaired, roomSessionStore.getPairedSnapshot, roomSessionStore.getPairedSnapshot,
  );
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [connectionInterrupted, setConnectionInterrupted] = useState(false);
  const traceAvailable = useSyncExternalStore(
    subscribeToAttackDodgeUxTraceActive,
    hasAttackDodgeUxTrace,
    getAttackDodgeUxTraceServerSnapshot,
  );
  const [pageVisible, setPageVisible] = useState(true);
  const [publicCounterReadUntil, setPublicCounterReadUntil] = useState(0);
  const latestTurnPresentationScope = useRef<PublicPresentationTurnViewer | null>(null);
  const roomRef = useRef<Room | null>(null);
  const [ordinaryDiscardRead] = useState(createOrdinaryDiscardReadScope);
  const [retaliationRead] = useState(createRetaliationReadScope);
  const [committedLossRead] = useState(createCommittedLossReadScope);
  const [triumphantRead] = useState(createTriumphantReadScope);
  const [selfSacrificeRead] = useState(createSelfSacrificeReadScope);
  const [dauntlessRead] = useState(createDauntlessReadScope);
  const [zhihengRead] = useState(createZhihengReadScope);
  const [betrothmentRead] = useState(createBetrothmentReadScope);
  const [prodigalHealerRead] = useState(createProdigalHealerReadScope);
  const [rendeRead] = useState(createRendeReadScope);
  const lastPublicCounterReadIdentity = useRef<string | null>(null);
  const pendingTestViewerFocusIdRef = useRef<string | null>(null);
  const automaticHeroViewerReturnRef = useRef<TestControllerHeroViewerReturn | null>(null);
  const sharedResponseExpiryAdvanceRef = useRef<() => Promise<boolean>>(async () => false);
  useLayoutEffect(() => { roomRef.current = room; }, [room]);

  const acceptPublicPresentationTurn = useCallback((nextRoom: Room) => {
    const incoming: PublicPresentationTurnViewer = {
      roomCode: nextRoom.code,
      viewerId: nextRoom.meId,
      scope: nextRoom.publicPresentationTurn ?? { epoch: 0, startPublicSequence: null },
    };
    if (!shouldAcceptPublicPresentationTurn(latestTurnPresentationScope.current, incoming)) return false;
    latestTurnPresentationScope.current = incoming;
    return true;
  }, []);

  const [gateway] = useState(() => {
    return new RoomCommandGateway<Room>({
      readCapability: (candidate) => {
        const current = candidate ?? roomSessionStore.getSnapshot();
        return localRoomReadCapability(current) ?? (isLocalTargetPublicRead(current) ? "local-coherent" : undefined);
      },
      allowLegacyDrawTwoRead: (candidate) => isLocalDrawTwoNegation(candidate ?? null),
      allowLegacyEightTrigramsRead: (candidate) => isLocalEightTrigramsWindow(candidate ?? null),
      allowLegacyHarvestRead: (candidate) => isLocalBumperHarvestFinalHold(candidate ?? null),
      allowLegacyOathRead: (candidate) => isLocalOathNegation(candidate ?? null),
      allowLegacyDyingRead: (candidate) => isLocalDyingWindowRead(candidate ?? null),
      allowLegacyOrdinaryDiscardRead: (candidate) => isLocalOrdinaryDiscardRead(candidate ?? null),
      allowLegacyComposureRead: (candidate) => isLocalComposureTurnRead(candidate ?? null) || isLocalComposureRead(candidate ?? null),
      localComposurePostIntent: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && view.roomCode === current.code && view.viewerId === current.meId
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId ? localComposurePostIntent(current, action, extra) : null;
      },
      isLocalComposureClockReady: (view) => {
        const clock = roomSessionStore.getClockSnapshot();
        return Boolean(view.active && view.instance && clock && clock.epoch === view.epoch
          && clock.instance === view.instance && clock.viewerId === view.viewerId
          && estimateRoomClock(clock, performance.now(), typeof document === "undefined" || document.visibilityState !== "hidden"));
      },
      retainLocalComposureResult: (current, candidate, view, intent) => {
        const pair = roomSessionStore.getPairedSnapshot();
        if (!view.active || !view.instance || view.roomCode !== current.code || view.viewerId !== current.meId
          || pair.room?.code !== view.roomCode || pair.room.meId !== view.viewerId
          || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
          || pair.sessionView.viewerId !== view.viewerId || !isLocalComposureSuccessor(current, candidate, intent)) return null;
        return intent === "apply" && candidate.publicPresentationTurn?.epoch === current.publicPresentationTurn?.epoch
          ? "continuing" : "complete";
      },
      allowLegacyGanglieRead: (candidate) => isLocalGanglieRead(candidate ?? null),
      localGangliePostIntent: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && view.roomCode === current.code && view.viewerId === current.meId
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId ? localGangliePostIntent(current, action, extra) : null;
      },
      isLocalGanglieClockReady: (view) => {
        const clock = roomSessionStore.getClockSnapshot();
        return Boolean(view.active && view.instance && clock && clock.epoch === view.epoch
          && clock.instance === view.instance && clock.viewerId === view.viewerId
          && estimateRoomClock(clock, performance.now(), typeof document === "undefined" || document.visibilityState !== "hidden"));
      },
      retainLocalGanglieResult: (current, candidate, view, intent) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(view.active && view.instance && view.roomCode === current.code && view.viewerId === current.meId
          && pair.room?.code === view.roomCode && pair.room.meId === view.viewerId
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalGanglieSuccessor(current, candidate, intent));
      },
      localLuoshenPostIntent: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && view.roomCode === current.code && view.viewerId === current.meId
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId ? localLuoshenPostIntent(current, action, extra) : null;
      },
      allowLegacyLuoshenRead: (candidate) => isLocalLuoshenRead(candidate ?? null),
      isLocalLuoshenClockReady: (view) => {
        const clock = roomSessionStore.getClockSnapshot();
        return Boolean(view.active && view.instance && clock && clock.epoch === view.epoch
          && clock.instance === view.instance && clock.viewerId === view.viewerId
          && estimateRoomClock(clock, performance.now(), typeof document === "undefined" || document.visibilityState !== "hidden"));
      },
      retainLocalLuoshenResult: (current, candidate, view, intent) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(view.active && view.instance && view.roomCode === current.code && view.viewerId === current.meId
          && pair.room === current && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalLuoshenSuccessor(current, candidate, intent));
      },
      canWaitForLocalLuoshenRead: (candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const current = pair.room;
        return Boolean(current && view.active && view.instance && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalLuoshenPending(current, candidate));
      },
      localFanjianPostIntent: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && view.roomCode === current.code && view.viewerId === current.meId
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId ? localFanjianPostIntent(current, action, extra) : null;
      },
      allowLegacyFanjianRead: (candidate) => isLocalFanjianRead(candidate ?? null),
      isLocalFanjianClockReady: (view) => {
        const clock = roomSessionStore.getClockSnapshot();
        return Boolean(view.active && view.instance && clock && clock.epoch === view.epoch
          && clock.instance === view.instance && clock.viewerId === view.viewerId
          && estimateRoomClock(clock, performance.now(), typeof document === "undefined" || document.visibilityState !== "hidden"));
      },
      retainLocalFanjianResult: (current, candidate, view, intent) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(view.active && view.instance && view.roomCode === current.code && view.viewerId === current.meId
          && pair.room === current && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalFanjianSuccessor(current, candidate, intent));
      },
      canWaitForLocalFanjianRead: (candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const current = pair.room;
        return Boolean(current && view.active && view.instance && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalFanjianPending(current, candidate));
      },
      localJianxiongPostIntent: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && view.roomCode === current.code && view.viewerId === current.meId
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId ? localJianxiongPostIntent(current, action, extra) : null;
      },
      retainLocalJianxiongResult: (current, candidate, view, intent) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(view.active && view.instance && view.roomCode === current.code && view.viewerId === current.meId
          && pair.room === current && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalJianxiongSuccessor(current, candidate, intent));
      },
      isLocalDauntlessPostIntent: (current, action, extra) => Boolean(current && localDauntlessPostIntent(current, action, extra)),
      canRefreshLocalDauntlessFromPost: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot(), intent = localDauntlessPostIntent(current, action, extra);
        if (!intent || !current.actionRevision || !view.active || !view.instance || view.roomCode !== current.code
          || view.viewerId !== current.meId || pair.room !== current || pair.sessionView.epoch !== view.epoch
          || pair.sessionView.instance !== view.instance || pair.sessionView.viewerId !== view.viewerId) return false;
        dauntlessRead.set({ roomCode: current.code, viewerId: current.meId, epoch: view.epoch, instance: view.instance,
          revision: current.actionRevision, room: current, intent });
        return true;
      },
      canWaitForLocalDauntlessRead: (candidate, view) => {
        const scope = dauntlessRead.get(), intent = dauntlessReadIntent(scope, roomSessionStore.getPairedSnapshot(), view);
        return Boolean(scope && intent && isLocalDauntlessPending(scope.room, candidate, intent));
      },
      validateLocalDauntlessResult: (candidate, view) => {
        const scope = dauntlessRead.get();
        if (!scope) return null;
        const intent = dauntlessReadIntent(scope, roomSessionStore.getPairedSnapshot(), view);
        return Boolean(intent && isLocalDauntlessSuccessor(scope.room, candidate, intent));
      },
      isLocalZhihengPostIntent: (current, action, extra) => Boolean(localZhihengPostIntent(current, action, extra)),
      canRefreshLocalZhihengFromPost: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot(), intent = localZhihengPostIntent(current, action, extra);
        if (!intent || !current.actionRevision || !view.active || !view.instance || view.roomCode !== current.code
          || view.viewerId !== current.meId || pair.room !== current || pair.sessionView.epoch !== view.epoch
          || pair.sessionView.instance !== view.instance || pair.sessionView.viewerId !== view.viewerId) return false;
        // A successful POST is a refresh hint, including when it contains a host fallback.
        zhihengRead.set({ roomCode: current.code, viewerId: current.meId, epoch: view.epoch, instance: view.instance,
          revision: current.actionRevision, room: current, intent });
        return true;
      },
      validateLocalZhihengResult: (candidate, view) => {
        const scope = zhihengRead.get();
        if (!scope) return null;
        const intent = zhihengReadIntent(scope, roomSessionStore.getPairedSnapshot(), view);
        return Boolean(intent && isLocalZhihengSuccessor(scope.room, candidate, intent));
      },
      isLocalBetrothmentPostIntent: (current, action, extra) => Boolean(localBetrothmentPostIntent(current, action, extra)),
      canRefreshLocalBetrothmentFromPost: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot(), intent = localBetrothmentPostIntent(current, action, extra);
        if (!intent || !current.actionRevision || !view.active || !view.instance || view.roomCode !== current.code
          || view.viewerId !== current.meId || pair.room !== current || pair.sessionView.epoch !== view.epoch
          || pair.sessionView.instance !== view.instance || pair.sessionView.viewerId !== view.viewerId) return false;
        // The POST may contain a host projection. Retain only the original scope and choice.
        betrothmentRead.set({ roomCode: current.code, viewerId: current.meId, epoch: view.epoch, instance: view.instance,
          revision: current.actionRevision, room: current, intent });
        return true;
      },
      canWaitForLocalBetrothmentRead: (candidate, view) => {
        const scope = betrothmentRead.get(), intent = betrothmentReadIntent(scope, roomSessionStore.getPairedSnapshot(), view);
        return Boolean(scope && intent && isLocalBetrothmentPending(scope.room, candidate, intent));
      },
      validateLocalBetrothmentResult: (candidate, view) => {
        const scope = betrothmentRead.get();
        if (!scope) return null;
        const intent = betrothmentReadIntent(scope, roomSessionStore.getPairedSnapshot(), view);
        return Boolean(intent && isLocalBetrothmentSuccessor(scope.room, candidate, intent));
      },
      isLocalProdigalHealerSelection: (current, action, extra) => Boolean(localProdigalHealerPostIntent(current, action, extra)),
      canRefreshLocalProdigalHealerFromPost: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const intent = localProdigalHealerPostIntent(current, action, extra);
        if (!intent || !current.actionRevision || !view.active || !view.instance || view.roomCode !== current.code
          || view.viewerId !== current.meId || pair.room !== current || pair.sessionView.epoch !== view.epoch
          || pair.sessionView.instance !== view.instance || pair.sessionView.viewerId !== view.viewerId) return false;
        // The POST body can be a host projection. The selected viewer's GET supplies the proof.
        prodigalHealerRead.set({ roomCode: current.code, viewerId: current.meId, epoch: view.epoch,
          instance: view.instance, revision: current.actionRevision, room: current, intent });
        return true;
      },
      canWaitForLocalProdigalHealerRead: (candidate, view) => {
        const scope = prodigalHealerRead.get();
        return Boolean(scope && currentProdigalHealerRead(scope, roomSessionStore.getPairedSnapshot(), view)
          && isLocalProdigalHealerPending(scope.room, candidate, scope.intent));
      },
      validateLocalProdigalHealerResult: (candidate, view) => {
        const scope = prodigalHealerRead.get();
        return scope ? currentProdigalHealerRead(scope, roomSessionStore.getPairedSnapshot(), view)
          && isLocalProdigalHealerSuccessor(scope.room, candidate, scope.intent) : null;
      },
      isLocalRendePostIntent: (current, action, extra) => Boolean(localRendePostIntent(current, action, extra)),
      isLocalRendeRecipientRead,
      canRefreshLocalRendeFromPost: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot(), intent = localRendePostIntent(current, action, extra);
        if (!intent || !current.actionRevision || !view.active || !view.instance || view.roomCode !== current.code || view.viewerId !== current.meId
          || pair.room !== current || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
          || pair.sessionView.viewerId !== view.viewerId) return false;
        rendeRead.set({ roomCode: current.code, viewerId: current.meId, epoch: view.epoch, instance: view.instance,
          revision: current.actionRevision, room: current, intent });
        return true;
      },
      validateLocalRendeResult: (candidate, view) => {
        const scope = rendeRead.get();
        if (!scope) return null;
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(view.active && view.roomCode === scope.roomCode && view.viewerId === scope.viewerId
          && view.epoch === scope.epoch && view.instance === scope.instance && pair.room === scope.room
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && pair.room.actionRevision === scope.revision
          && isLocalRendeSuccessor(scope.room, candidate, scope.intent));
      },
      allowLegacyRetaliationRead: (candidate) => isLocalRetaliationRead(candidate ?? null) || isLocalCommittedLossWindow(candidate ?? null) || isLocalJianxiongRead(candidate ?? null)
        || isLocalZhihengRead(candidate ?? null) || isLocalDauntlessRead(candidate ?? null) || isLocalTriumphantRead(candidate ?? null) || isLocalSelfSacrificeRead(candidate ?? null) || isLocalProdigalHealerRead(candidate ?? null) || isLocalBetrothmentRead(candidate ?? null)
        || isLocalRendeRead(candidate ?? null) || isLocalRendeRecipientRead(candidate ?? null),
      canRefreshLocalSelfSacrificeFromPost: (current, view, action, provider) => {
        const pair = roomSessionStore.getPairedSnapshot();
        if (!isLocalSelfSacrificeRead(current) || action !== "trigger" || provider !== "huang_gai_kurou"
          || !current.actionRevision || !view.active || !view.instance || view.roomCode !== current.code
          || view.viewerId !== current.meId || pair.room !== current || pair.sessionView.epoch !== view.epoch
          || pair.sessionView.instance !== view.instance || pair.sessionView.viewerId !== view.viewerId) return false;
        // The POST may project the host. Only the scoped viewer's fresh GET can supply proof.
        selfSacrificeRead.set({ roomCode: current.code, viewerId: current.meId, epoch: view.epoch, instance: view.instance,
          revision: current.actionRevision, room: current });
        return true;
      },
      canWaitForLocalSelfSacrificeRead: (candidate, view) => {
        const scope = selfSacrificeRead.get(), pair = roomSessionStore.getPairedSnapshot();
        const intent = selfSacrificeReadIntent(scope, pair, view, candidate);
        return Boolean(scope && intent && isLocalSelfSacrificePending(scope.room, candidate, intent));
      },
      validateLocalSelfSacrificeResult: (candidate, view) => {
        const scope = selfSacrificeRead.get();
        if (!scope) return null;
        const intent = selfSacrificeReadIntent(scope, roomSessionStore.getPairedSnapshot(), view, candidate);
        return Boolean(intent && isLocalSelfSacrificeSuccessor(scope.room, candidate, intent));
      },
      validateLocalTriumphantResult: (candidate, view) => {
        const scope = triumphantRead.get();
        if (!scope) return null;
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(view.active && view.roomCode === scope.roomCode && view.viewerId === scope.viewerId
          && view.epoch === scope.epoch && view.instance === scope.instance
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && pair.room?.actionRevision === scope.revision
          && pair.room.code === view.roomCode && pair.room.meId === view.viewerId
          && isLocalTriumphantSuccessor(pair.room, candidate));
      },
      canRefreshLocalTriumphantFromPost: (current, candidate, view, action, provider, choice) => {
        const pair = roomSessionStore.getPairedSnapshot();
        if (!current.actionRevision || !view.active || !view.instance || !view.viewerId || pair.room !== current
          || view.roomCode !== current.code || view.viewerId !== current.meId
          || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
          || pair.sessionView.viewerId !== view.viewerId || !isLocalTriumphantPostHint(current, candidate, action, provider, choice)) return false;
        triumphantRead.set({ roomCode: current.code, viewerId: current.meId, epoch: view.epoch,
          instance: view.instance, revision: current.actionRevision });
        return true;
      },
      validateLocalCommittedLossResult: (candidate, view) => {
        const loss = committedLossRead.get();
        if (!loss) return null;
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(view.active && view.roomCode === loss.roomCode && view.viewerId === loss.viewerId
          && view.epoch === loss.epoch && view.instance === loss.instance
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && pair.room?.actionRevision === loss.revision
          && pair.room.code === view.roomCode && pair.room.meId === view.viewerId
          && isLocalCommittedLossSuccessor(pair.room, candidate, loss.intent));
      },
      canRefreshLocalCommittedLossFromPost: (current, candidate, view, action, provider, cardKeys) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const intent = localCommittedLossPostIntent(current, action, provider, cardKeys);
        if (!intent || !current.actionRevision || !view.active || !view.instance || !view.viewerId
          || pair.room !== current || view.roomCode !== current.code || view.viewerId !== current.meId
          || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
          || pair.sessionView.viewerId !== view.viewerId || candidate.code !== current.code || candidate.status !== "playing") return false;
        committedLossRead.set({ roomCode: current.code, viewerId: current.meId, epoch: view.epoch,
          instance: view.instance, revision: current.actionRevision, intent });
        return true;
      },
      allowLegacyBorrowedSwordRead: (candidate) => isLocalBorrowedSwordRead(candidate ?? null),
      allowLegacyDeflectionRead: (candidate) => isLocalDeflectionRead(candidate ?? null),
      canRefreshLocalRetaliationFromPost: (current, candidate, view, action, provider, cardKeys) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const intent = localRetaliationPostIntent(current, action, provider, cardKeys);
        if (!intent || !current.actionRevision || !view.active || !view.instance || !view.viewerId
          || pair.room !== current || view.roomCode !== current.code || view.viewerId !== current.meId
          || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
          || pair.sessionView.viewerId !== view.viewerId || candidate.code !== current.code || candidate.status !== "playing") return false;
        retaliationRead.set({ roomCode: current.code, viewerId: current.meId, epoch: view.epoch,
          instance: view.instance, revision: current.actionRevision, intent });
        return true;
      },
      canRefreshLocalDiscardFromPost: (current, candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const turnEpoch = current.publicPresentationTurn?.epoch;
        if (!isLocalOrdinaryDiscardRead(current) || !view.active || !view.instance || !view.viewerId
          || pair.room !== current || view.roomCode !== current.code || view.viewerId !== current.meId
          || pair.sessionView.epoch !== view.epoch || pair.sessionView.instance !== view.instance
          || pair.sessionView.viewerId !== view.viewerId || turnEpoch === undefined
          || candidate.code !== current.code || candidate.status !== "playing") return false;
        ordinaryDiscardRead.set({ roomCode: view.roomCode, viewerId: view.viewerId,
          epoch: view.epoch, instance: view.instance, turnEpoch });
        return true;
      },
      allowLegacyTargetPublicRead: (candidate) => isLocalTargetPublicRead(candidate ?? null),
      canRefreshLocalTargetPublicFromPost: (current, candidate, view, intent) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalTargetPublicPostHint(current, candidate, intent);
      },
      retainLocalTargetPublicResult: (candidate, view, intent, revision) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(pair.room?.actionRevision === revision && view.instance && view.active
          && view.viewerId === pair.room?.meId && view.roomCode === pair.room?.code
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalTargetPublicSuccessor(pair.room, candidate, intent));
      },
      canRefreshLocalJijiangDodgeFromPost: (current, candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalJijiangDodgePostHint(current, candidate);
      },
      canRefreshLocalDrawTwoFromPost: (current, candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalDrawTwoPostHint(current, candidate);
      },
      canRefreshLocalDyingFromPost: (current, candidate, view, action) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalDyingPostHint(current, candidate, action);
      },
      canRefreshLocalGuoJiaFromPost: (current, candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalGuoJiaPostHint(current, candidate);
      },
      canRefreshLocalGuoJiaLegacyFromPost: (current, candidate, view, action, provider) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalGuoJiaLegacyPostHint(current, candidate, action, provider);
      },
      canRefreshLocalStargazingFromPost: (current, candidate, view, action, provider) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalStargazingPostHint(current, candidate, action, provider);
      },
      canRefreshLocalEightTrigramsFromPost: (current, candidate, view, action, providerId) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const selected = action === "respond" && providerId === "eight_trigrams_dodge"
          ? isLocalEightTrigramsPostHint(current, candidate)
          : (action === "decline_response" || action === "respond" && providerId === "card")
            && isLocalEightTrigramsResponsePostHint(current, candidate);
        return selected && pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId;
      },
      canRefreshLocalCavalryFromPost: (current, candidate, view, action, provider, cardId, cardIds) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalCavalryPostHint(current, candidate, action, provider, cardId, cardIds);
      },
      canRefreshLocalJijiangDamageFromPost: (current, candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalJijiangDamagePostHint(current, candidate);
      },
      canRefreshLocalLightningFromPost: (current, candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalLightningPostHint(current, candidate);
      },
      canRefreshLocalEquipmentFromPost: (current, candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && (isLocalKirinPostHint(current, candidate) || isLocalFrostPostHint(current, candidate));
      },
      canRefreshLocalBorrowedSwordFromPost: (current, candidate, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalBorrowedSwordPostHint(current, candidate, action, extra);
      },
      localDeflectionPostIntent: (current, view, action, extra) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          ? localDeflectionPostIntent(current, action, extra) : null;
      },
      retainLocalDeflectionResult: (candidate, view, intent, revision) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(pair.room?.actionRevision === revision && view.active && view.instance
          && view.viewerId === pair.room?.meId && view.roomCode === pair.room?.code
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalDeflectionSuccessor(pair.room, candidate, intent, revision));
      },
      canRefreshLocalTargetHandFromPost: (current, candidate, view, index) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalTargetHandPostHint(current, candidate, index);
      },
      canRefreshLocalGreenDragonFromPost: (current, candidate, view, action, provider, cardId, cardIds) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalGreenDragonPostHint(current, candidate, action, provider, cardId, cardIds);
      },
      canRefreshLocalYinYangFromPost: (current, candidate, view, choice, cardKeys) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalYinYangPostHint(current, candidate, choice, cardKeys);
      },
      canWaitForLocalEquipmentRead: (candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const current = pair.room;
        return Boolean(current && view.active && view.instance && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && (isLocalKirinPending(current, candidate) || isLocalFrostPending(current, candidate)));
      },
      canWaitForLocalCavalryRead: (candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const current = pair.room;
        return Boolean(current && view.active && view.instance && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalCavalryPending(current, candidate));
      },
      canRefreshLocalAxeFromPost: (current, candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return pair.room === current && view.active && Boolean(view.instance) && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalAxePostHint(current, candidate);
      },
      canWaitForLocalAxeRead: (candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const current = pair.room;
        return Boolean(current && view.active && view.instance && view.roomCode === current.code
          && view.viewerId === current.meId && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && (isLocalAxePending(current, candidate) || isLocalPanFengAxeDefeatPending(current, candidate)));
      },
      retainLocalAxeResult: (candidate, view, intent, revision) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(pair.room?.actionRevision === revision && view.instance && view.active
          && view.viewerId === pair.room?.meId && view.roomCode === pair.room?.code
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalAxeSuccessor(pair.room, candidate, intent));
      },
      retainLocalBorrowedSwordResult: (candidate, view, intent, revision) => {
        const pair = roomSessionStore.getPairedSnapshot();
        return Boolean(pair.room?.actionRevision === revision && view.instance && view.active
          && view.viewerId === pair.room?.meId && view.roomCode === pair.room?.code
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalBorrowedSwordSuccessor(pair.room, candidate, intent, revision));
      },
      retainLocalCoherentResult: (candidate, view) => {
        const pair = roomSessionStore.getPairedSnapshot();
        const discard = ordinaryDiscardRead.get();
        const retaliation = retaliationRead.get();
        if (retaliation && view.active && view.roomCode === retaliation.roomCode && view.viewerId === retaliation.viewerId
          && view.epoch === retaliation.epoch && view.instance === retaliation.instance
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && pair.room?.actionRevision === retaliation.revision
          && pair.room.code === view.roomCode && pair.room.meId === view.viewerId
          && isLocalRetaliationSuccessor(pair.room, candidate, retaliation.intent)) return true;
        // This is a read-only continuation of the submitted viewer's scope.
        // Public discard presentation does not prove server ownership or a deadline.
        if (discard && view.active && view.roomCode === discard.roomCode && view.viewerId === discard.viewerId
          && view.epoch === discard.epoch && view.instance === discard.instance
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && pair.room?.code === view.roomCode
          && pair.room.meId === view.viewerId && candidate.code === view.roomCode && candidate.meId === view.viewerId
          && candidate.status === "playing" && (candidate.phase === "resolving" && candidate.publicPresentationTurn?.epoch === discard.turnEpoch
            || (candidate.publicPresentationTurn?.epoch ?? -1) > discard.turnEpoch)) return true;
        if (isLocalJijiangDamageSuccessor(pair.room, candidate) || isLocalGuoJiaSuccessor(pair.room, candidate)
          || isLocalGuoJiaLegacySuccessor(pair.room, candidate) || isLocalStargazingSuccessor(pair.room, candidate) || isLocalLightningSuccessor(pair.room, candidate) || isLocalEightTrigramsSuccessor(pair.room, candidate)
          || isLocalEightTrigramsResponseSuccessor(pair.room, candidate) || isLocalKirinSuccessor(pair.room, candidate) || isLocalFrostSuccessor(pair.room, candidate)
          || isLocalTargetHandSuccessor(pair.room, candidate) || isLocalYinYangSuccessor(pair.room, candidate)
          || isLocalGreenDragonSuccessor(pair.room, candidate) || isLocalCavalrySuccessor(pair.room, candidate)
          || isLocalLuoshenSuccessor(pair.room, candidate) || isLocalFanjianSuccessor(pair.room, candidate)) {
          return Boolean(view.instance && view.active && view.viewerId === pair.room?.meId && view.roomCode === pair.room?.code
            && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
            && pair.sessionView.viewerId === view.viewerId);
        }
        const current = pair.room;
        if (isLocalPanFengAxeDefeatSuccessor(current, candidate)) {
          return Boolean(view.active && view.instance && view.roomCode === current?.code && view.viewerId === current?.meId
            && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
            && pair.sessionView.viewerId === view.viewerId);
        }
        return Boolean(view.instance && view.active && view.viewerId === current?.meId && view.roomCode === current?.code
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId)
          && (isLocalPanFengAxeSuccessor(current, candidate) || isLocalPanFengAxeLethalSuccessor(current, candidate) || isLocalOathSuccessor(current, candidate) || isLocalJijiangDodgeSuccessor(current, candidate) || isLocalDrawTwoSuccessor(current, candidate)
            || isLocalBumperHarvestSuccessor(current, candidate));
      },
    });
  });
  useLayoutEffect(() => {
    gateway.setCallbacks({
      onSessionChange: (view, previous) => {
        ordinaryDiscardRead.set(null);
        retaliationRead.set(null);
        committedLossRead.set(null);
        triumphantRead.set(null);
        selfSacrificeRead.set(null);
        dauntlessRead.set(null);
        zhihengRead.set(null);
        betrothmentRead.set(null);
        prodigalHealerRead.set(null);
        rendeRead.set(null);
        latestTurnPresentationScope.current = null;
        roomRef.current = null;
        if (view.instance !== null && view.instance !== previous.instance) {
          automaticHeroViewerReturnRef.current = null;
          pendingTestViewerFocusIdRef.current = null;
        }
        roomSessionStore.setSession(view);
        setCode(view.roomCode);
        setConnectionInterrupted(view.active && pendingTestViewerFocusIdRef.current === view.viewerId);
        setError("");
        setPublicCounterReadUntil(0);
        lastPublicCounterReadIdentity.current = null;
      },
      onRoom: (nextRoom, source, view) => {
        if (!acceptPublicPresentationTurn(nextRoom)) return false;
        if (!roomSessionStore.publish(nextRoom, view) || roomSessionStore.getSnapshot() !== nextRoom) return false;
        if (retaliationRead.get() && nextRoom.actionRevision !== retaliationRead.get()?.revision) retaliationRead.set(null);
        if (committedLossRead.get() && nextRoom.actionRevision !== committedLossRead.get()?.revision) committedLossRead.set(null);
        if (triumphantRead.get() && nextRoom.actionRevision !== triumphantRead.get()?.revision) triumphantRead.set(null);
        if (selfSacrificeRead.get() && nextRoom.actionRevision !== selfSacrificeRead.get()?.revision) selfSacrificeRead.set(null);
        if (dauntlessRead.get() && nextRoom.actionRevision !== dauntlessRead.get()?.revision) dauntlessRead.set(null);
        if (zhihengRead.get() && nextRoom.actionRevision !== zhihengRead.get()?.revision) zhihengRead.set(null);
        if (betrothmentRead.get() && nextRoom.actionRevision !== betrothmentRead.get()?.revision) betrothmentRead.set(null);
        if (prodigalHealerRead.get() && nextRoom.actionRevision !== prodigalHealerRead.get()?.revision) prodigalHealerRead.set(null);
        if (rendeRead.get() && nextRoom.actionRevision !== rendeRead.get()?.revision) rendeRead.set(null);
        const discard = ordinaryDiscardRead.get();
        if (discard && (nextRoom.status !== "playing" || (nextRoom.publicPresentationTurn?.epoch ?? -1) > discard.turnEpoch)) {
          ordinaryDiscardRead.set(null);
        }
        recordPublicGameRoomSnapshot(nextRoom, source);
        if (nextRoom.status === "finished") stopAttackDodgeUxTrace("game-finished");
        roomRef.current = nextRoom;
        setCode(nextRoom.code);
        return true;
      },
      onClock: roomSessionStore.setClock,
      onConnection: setConnectionInterrupted,
      onBusy: (nextBusy, action) => { setBusy(nextBusy); setBusyAction(action); },
      onError: setError,
      onRetired: (category) => {
        if (category === "missing-room") setError("This game has expired or is no longer available. Start or join another game below.");
        else if (category === "invalid-session") setError("This player session is no longer valid. Start or join another game below.");
        if (category !== "left") {
          stopAttackDodgeUxTrace("room-session-unavailable");
        }
      },
      onSavedName: (savedName) => { if (savedName) setName(savedName); },
      trace: (event, data) => recordAttackDodgeUxTrace(event, data),
      traceId: () => getAttackDodgeUxTraceId(),
      readTraceId: () => localRoomReadCapability(roomSessionStore.getSnapshot())
        || isLocalTargetPublicRead(roomSessionStore.getSnapshot()) || gateway.view.instance || gateway.hasLocalCoherentResult
        ? null : getAttackDodgeUxTraceId(),
      onServerDiagnostic: (diagnostic, diagnosticRoom, sessionToken, source) => {
        if (!diagnosticRoom) return;
        const traceEvent = source === "poll"
          ? "server-projection-evaluation"
          : diagnostic.stage === "server-projection-after-play" ? "server-projection-after-play" : "server-proof-evaluation";
        recordAttackDodgeUxTrace(traceEvent, sanitizeAttackDodgeUxTraceData(
          diagnostic,
          diagnosticRoom.players.map((player) => player.name),
          diagnosticRoom.code,
          [sessionToken, ...diagnosticRoom.myHand.map((card) => card.id)],
        ) as Record<string, unknown>);
      },
    });
  }, [gateway, acceptPublicPresentationTurn, ordinaryDiscardRead, retaliationRead, committedLossRead, triumphantRead, selfSacrificeRead, dauntlessRead, zhihengRead, betrothmentRead, prodigalHealerRead, roomSessionStore]);

  const fetchRoom = useCallback((options: { viewerId?: string | null; forceFresh?: boolean; reason?: string } = {}) => gateway.refresh(options), [gateway]);

  useEffect(() => {
    if (!sessionView.active) {
      automaticHeroViewerReturnRef.current = null;
      return;
    }
    if (!room) return;
    const resolution = resolveTestControllerHeroViewer(room, sessionView.viewerId, automaticHeroViewerReturnRef.current);
    automaticHeroViewerReturnRef.current = resolution.pendingReturn;
    if (!resolution.targetViewerId) return;
    void fetchRoom({
      viewerId: resolution.targetViewerId,
      forceFresh: true,
      reason: room.status === "heroes" ? "test-controller-hero-view" : "test-controller-host-restore",
    });
  }, [room, sessionView.active, sessionView.viewerId, fetchRoom]);

  const notePublicCounterReadVisible = useCallback((identity: string, durationMs = PUBLIC_NEGATION_COUNTER_READ_MS, renew = false) => {
    if (!identity || (!renew && lastPublicCounterReadIdentity.current === identity)) return;
    lastPublicCounterReadIdentity.current = identity;
    setPublicCounterReadUntil((current) => Math.max(current, Date.now() + durationMs));
  }, []);

  useEffect(() => {
    resumeAttackDodgeUxTraceSession();
    void gateway.restoreSavedSession();
    return () => gateway.dispose();
  }, [gateway]);

  useEffect(() => {
    const updateVisibility = () => {
      const visible = document.visibilityState !== "hidden";
      gateway.setReadVisibility(visible);
      setPageVisible(visible);
    };
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, [gateway]);

  const roomCode = sessionView.active ? sessionView.roomCode : undefined;
  useEffect(() => {
    if (!roomCode || !sessionView.active || busy) return;
    const publicReadActive = publicCounterReadUntil > Date.now();
    const interval = !pageVisible ? ROOM_ENTRY_TIMING.hiddenPoll
      : room?.status === "heroes" && room.botDemoEnabled ? ROOM_ENTRY_TIMING.heroSelectionPoll
      : room?.phase === "response" || room?.phase === "dying" || publicReadActive
        ? ROOM_ENTRY_TIMING.activePoll
        : room?.status === "playing" ? ROOM_ENTRY_TIMING.activeGamePoll : ROOM_ENTRY_TIMING.roomPoll;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      if (cancelled) return;
      const delay = gateway.stale ? gateway.retryDelay(!pageVisible) : interval;
      timer = setTimeout(async () => { await fetchRoom({ reason: "poll" }); schedule(); }, delay);
    };
    schedule();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [roomCode, sessionView.active, busy, pageVisible, fetchRoom, gateway, room?.phase, room?.status, room?.botDemoEnabled, publicCounterReadUntil]);
  const previousPageVisibleRef = useRef(pageVisible);
  useEffect(() => {
    const wasVisible = previousPageVisibleRef.current;
    previousPageVisibleRef.current = pageVisible;
    if (pageVisible && !wasVisible && sessionView.active) void fetchRoom({ forceFresh: true, reason: "visibility-resume" });
  }, [pageVisible, sessionView.active, fetchRoom]);
  useEffect(() => {
    if (!publicCounterReadUntil) return;
    const timer = setTimeout(() => setPublicCounterReadUntil((current) => current === publicCounterReadUntil ? 0 : current),
      Math.max(0, publicCounterReadUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [publicCounterReadUntil]);

  async function send(action: "create" | "join" | "start" | "add_test_players" | "enable_test_room" | "configure_test_hands" | "choose_hero" | "heartbeat" | "expire_inactive_room" | GameplayAction, extra: Record<string, unknown> = {}) {
    const currentView = roomSessionStore.getPairedSnapshot().sessionView;
    if ((sessionView.instance !== null || currentView.instance !== null)
      && (sessionView.epoch !== currentView.epoch || sessionView.instance !== currentView.instance)) return false;
    if (action === "create" || action === "join") beginAttackDodgeUxTraceSession();
    const currentRoom = roomRef.current;
    const context = currentRoom && !["create", "join", "start", "add_test_players", "enable_test_room", "configure_test_hands", "choose_hero", "heartbeat", "advance_timers"].includes(action)
      ? {
        actionRevision: currentRoom.actionRevision ?? "",
        meId: currentRoom.meId,
        phase: currentRoom.phase,
        pendingKind: currentRoom.pending?.kind ?? null,
        actorId: currentRoom.actionPlayerId,
        ...((currentRoom.currentAction?.sharedWindow?.windowId ?? currentRoom.currentAction?.negationWindowId)
          ? { windowId: currentRoom.currentAction?.sharedWindow?.windowId ?? currentRoom.currentAction?.negationWindowId }
          : {}),
      }
      : undefined;
    return gateway.command({ action, name, code, extra, context, room: currentRoom });
  }

  async function downloadServerDiagnostics() {
    return gateway.downloadServerDiagnostics();
  }

  useLayoutEffect(() => {
    sharedResponseExpiryAdvanceRef.current = () => send("advance_timers");
  }, [send]);

  async function switchTestViewer(playerId: string) {
    const targetPlayer = room?.players.find((player) => player.id === playerId);
    if (!room?.isTestController || !targetPlayer || (!targetPlayer.isTestPlayer && !targetPlayer.isHost) || targetPlayer.id === sessionView.viewerId) return;
    setConnectionInterrupted(true);
    pendingTestViewerFocusIdRef.current = playerId;
    recordAttackDodgeUxTrace("test-viewer-changed", { fromSeat: room.players.find((player) => player.id === sessionView.viewerId)?.seat ?? null, toSeat: targetPlayer.seat });
    if (!await fetchRoom({ viewerId: playerId, forceFresh: true, reason: "test-viewer-switch" })) pendingTestViewerFocusIdRef.current = null;
  }

  useEffect(() => {
    if (!room?.meId || pendingTestViewerFocusIdRef.current !== room.meId) return;
    pendingTestViewerFocusIdRef.current = null;
    const frame = window.requestAnimationFrame(() => document.querySelector<HTMLElement>(".local-player-dock")?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [room?.meId]);

  const protectedSessionEpoch = sessionView.instance === null ? null : sessionView.epoch;
  useEffect(() => {
    if (!roomCode || !sessionView.active || !pageVisible || room?.isTestController) return;
    const timer = setInterval(() => { void send("heartbeat"); }, ROOM_ENTRY_TIMING.presenceHeartbeat);
    return () => clearInterval(timer);
  // Presence is independent of room mutations; it intentionally tracks only
  // this browser session and never makes normal GET polling write to D1.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, sessionView.active, pageVisible, room?.isTestController, protectedSessionEpoch]);

  useEffect(() => {
    if (!roomCode || !sessionView.active) return;
    const isCurrentLocalRoom = (expected: RoomSessionView) => {
      const current = gateway.view;
      const pair = roomSessionStore.getPairedSnapshot();
      const published = pair.sessionView;
      return expected.active && Boolean(expected.viewerId)
        && current.active && current.roomCode === expected.roomCode
        && current.viewerId === expected.viewerId && current.epoch === expected.epoch
        && current.instance === expected.instance
        && published.active && published.roomCode === expected.roomCode
        && published.viewerId === expected.viewerId && published.epoch === expected.epoch
        && published.instance === expected.instance && Boolean(localRoomReadCapability(pair.room));
    };
    const checkForInactivity = () => {
      const view = gateway.view;
      const refreshLocalRoom = isCurrentLocalRoom(view);
      void (async () => {
        await gateway.expireInactiveRoom();
        if (refreshLocalRoom && isCurrentLocalRoom(view)) {
          await gateway.refresh({ forceFresh: true, reason: "post-inactivity-barrier" });
        }
      })();
    };
    checkForInactivity();
    const timer = setInterval(checkForInactivity, ROOM_ENTRY_TIMING.inactivityCheck);
    return () => clearInterval(timer);
  }, [roomCode, sessionView.active, gateway, roomSessionStore]);

  const refreshClock = useCallback(() => fetchRoom({ forceFresh: true, reason: "room-clock-recovery" }), [fetchRoom]);
  const { clock: actionClock } = useRoomActionClock(
    roomSessionStore, sessionView, refreshClock, localRoomReadCapability(room) === "local-coherent"
      && (!(isLocalOathNegation(room) || isLocalDrawTwoNegation(room) || isLocalBumperHarvestFinalHold(room) || isLocalDyingWindowRead(room))
        || sessionView.instance !== null),
  );

  const advanceTimers = useCallback(() => sharedResponseExpiryAdvanceRef.current(), []);
  useRoomDeadlineWatchers({ room, sessionView, sessionStore: roomSessionStore, pageVisible, actionClock, fetchRoom, advanceTimers });

  async function retryGameScreen() {
    return Boolean(await fetchRoom({ viewerId: sessionView.viewerId ?? room?.meId, forceFresh: true, reason: "game-screen-recovery" }));
  }

  function leave() {
    recordAttackDodgeUxTrace("game-user-left", { status: room?.status ?? null, phase: room?.phase ?? null });
    stopAttackDodgeUxTrace("player-left-game");
    gateway.retire("left");
  }

  return {
    name,
    setName,
    code,
    setCode,
    roomSessionStore,
    room,
    sessionView,
    publicTargetTransportReady: gateway.isLocalTargetPublicTransportReady(room, sessionView),
    busy,
    busyAction,
    error,
    connectionInterrupted,
    traceAvailable,
    send,
    downloadServerDiagnostics,
    fetchRoom,
    notePublicCounterReadVisible,
    switchTestViewer,
    retryGameScreen,
    leave,
  };
}

/** The existing Home watchers retain their timers and recovery ownership. */
export function useRoomDeadlineWatchers({
  room, sessionView, sessionStore, pageVisible, actionClock, fetchRoom, advanceTimers,
}: {
  room: Room | null;
  sessionView: RoomSessionView;
  sessionStore?: RoomSessionStore<Room>;
  pageVisible: boolean;
  actionClock: RoomActionClock<Room> | undefined;
  fetchRoom: RoomEntrySession["fetchRoom"];
  advanceTimers: () => Promise<boolean>;
}) {
  const roomCode = sessionView.active ? sessionView.roomCode : undefined;
  const harvestCompletionWatcherRef = useRef<{ key: string; attempt: number; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const harvestCompletionRequestInFlightRef = useRef(false);
  const sharedResponseExpiryWatcherRef = useRef<{ key: string; attempt: number; inFlight: boolean; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const harvestDeadline = room?.pendingHarvest?.complete ? room.pendingHarvest.countdownUntil : 0;
  const harvestComplete = room?.phase === "response" && room.pendingHarvest?.complete === true;
  const harvestRevealEventId = room?.pendingHarvest?.revealEventId ?? "";
  const harvestProofIdentity = localBumperHarvestFinalHoldIdentity(room);
  useEffect(() => {
    if (!roomCode || !sessionView.active || !harvestComplete || !harvestDeadline
      || actionClock && !harvestRevealEventId) {
      const existing = harvestCompletionWatcherRef.current;
      if (existing?.timer !== null && existing?.timer !== undefined) clearTimeout(existing.timer);
      harvestCompletionWatcherRef.current = null;
      return;
    }
    const viewerId = sessionView.viewerId ?? room?.meId ?? "";
    const key = actionClock
      ? JSON.stringify([roomCode, sessionView.instance, sessionView.epoch, viewerId, harvestRevealEventId, harvestDeadline])
      : `${roomCode}|${harvestRevealEventId}|${harvestDeadline}|${viewerId}`;
    let watcher = harvestCompletionWatcherRef.current;
    if (!watcher || watcher.key !== key) {
      if (watcher?.timer !== null && watcher?.timer !== undefined) clearTimeout(watcher.timer);
      watcher = { key, attempt: 0, timer: null };
      harvestCompletionWatcherRef.current = watcher;
    }
    let cancelled = false;
    let timerGeneration: number | undefined;
    const retryDelays = [1_000, 2_000, 4_000, 8_000, 15_000];
    const sameExpiredHarvest = (fresh: Room | false): fresh is Room => Boolean(fresh
      && fresh.code === roomCode
      && fresh.meId === viewerId
      && fresh.phase === "response"
      && fresh.pendingHarvest?.complete === true
      && fresh.pendingHarvest.revealEventId === harvestRevealEventId
      && fresh.pendingHarvest.countdownUntil === harvestDeadline);
    const isCurrent = () => !cancelled && pageVisible && harvestCompletionWatcherRef.current === watcher
      && (!actionClock || sameExpiredHarvest(actionClock.getRoom() ?? false));
    const schedule = (delay: number) => {
      if (!isCurrent()) return;
      if (watcher!.timer !== null) clearTimeout(watcher!.timer);
      const generation = actionClock?.read()?.generation;
      timerGeneration = generation;
      const timer = setTimeout(() => {
        if (watcher!.timer !== timer) return;
        void checkAndAdvance(generation);
      }, Math.max(0, actionClock ? Math.ceil(delay) : delay));
      watcher!.timer = timer;
    };
    const scheduleRetry = (observingServer = false) => {
      watcher!.attempt += 1;
      const delay = retryDelays[Math.min(watcher!.attempt - 1, retryDelays.length - 1)];
      if (!observingServer) console.warn(`Harvest completion state could not be confirmed; the next room check is in ${delay} ms.`);
      schedule(delay);
    };
    const refresh = () => fetchRoom({ viewerId, forceFresh: true, reason: "harvest-deadline" });
    const checkAndAdvance = async (generation?: number) => {
      watcher!.timer = null;
      if (!isCurrent() || actionClock && !checkRoomDeadline(actionClock, generation, harvestDeadline, schedule)) return;
      if (harvestCompletionRequestInFlightRef.current) {
        schedule(1_000);
        return;
      }
      harvestCompletionRequestInFlightRef.current = true;
      try {
        const fresh = await refresh();
        if (!isCurrent()) return;
        if (fresh === false) {
          scheduleRetry();
          return;
        }
        if (!sameExpiredHarvest(fresh)) return;
        if (!checkRoomDeadline(actionClock, undefined, harvestDeadline, schedule)) return;
        // A negotiated instance and scoped clock establish the protected
        // session. Only the same proven terminal result is server-owned.
        if (sessionView.instance && sessionView.viewerId === fresh.meId && actionClock?.getRoom() === fresh
          && actionClock.read() && harvestProofIdentity
          && localBumperHarvestFinalHoldIdentity(fresh) === harvestProofIdentity) {
          scheduleRetry(true);
          return;
        }
        await advanceTimers();
        const after = await refresh();
        if (!isCurrent()) return;
        if (after === false) {
          scheduleRetry();
          return;
        }
        if (!sameExpiredHarvest(after)) return;
        if (!checkRoomDeadline(actionClock, undefined, harvestDeadline, schedule)) return;
        scheduleRetry();
      } finally {
        harvestCompletionRequestInFlightRef.current = false;
      }
    };
    const arm = () => {
      if (!isCurrent()) return;
      const reading = actionClock?.read();
      if (!actionClock || reading) schedule(harvestDeadline - (reading?.lower ?? Date.now()));
    };
    const unsubscribe = actionClock?.subscribe(() => {
      if (harvestCompletionRequestInFlightRef.current) return;
      if (watcher!.timer === null || (timerGeneration !== undefined
        && actionClock.read()?.generation !== timerGeneration)) arm();
    });
    arm();
    if (isCurrent() && actionClock && !actionClock.read()) actionClock.recover();
    return () => {
      cancelled = true;
      unsubscribe?.();
      if (watcher!.timer !== null) clearTimeout(watcher!.timer);
      watcher!.timer = null;
    };
  // Only the final result-hold deadline advances Harvest state. Each attempt
  // first refreshes authoritative room state and retries only the same expired
  // completion. Chooser countdown expiry never selects a card automatically.
  }, [actionClock, advanceTimers, roomCode, sessionView.active, sessionView.epoch, sessionView.instance, sessionView.viewerId, pageVisible, harvestComplete, harvestDeadline, harvestRevealEventId, harvestProofIdentity, room?.meId, fetchRoom]);
  const sharedWindow = room?.presentationV2?.sharedResponseWindow ?? room?.presentationSnapshot?.sharedResponseWindow;
  useEffect(() => {
    const validWindow = roomCode && sessionView.active && sharedWindow?.semantics === "PROVEN"
      && sharedWindow.windowId && Number.isSafeInteger(sharedWindow.deadline)
      ? sharedWindow : null;
    let watcher = sharedResponseExpiryWatcherRef.current;
    if (!validWindow) {
      if (watcher?.timer) clearTimeout(watcher.timer);
      sharedResponseExpiryWatcherRef.current = null;
      return;
    }
    const { windowId, deadline } = validWindow;
    const key = actionClock
      ? JSON.stringify([roomCode, sessionView.instance, sessionView.epoch, sessionView.viewerId, windowId, deadline])
      : `${roomCode}|${windowId}|${deadline}`;
    if (!watcher || watcher.key !== key) {
      if (watcher?.timer) clearTimeout(watcher.timer);
      watcher = { key, attempt: 0, inFlight: false, timer: null };
      sharedResponseExpiryWatcherRef.current = watcher;
    }
    let cancelled = false;
    let timerGeneration: number | undefined;
    const retryDelays = [1_000, 2_000, 4_000, 8_000, 15_000];
    const currentWindow = () => {
      const room = actionClock?.getRoom();
      return room?.presentationV2?.sharedResponseWindow ?? room?.presentationSnapshot?.sharedResponseWindow;
    };
    const isCurrent = () => {
      if (cancelled || sharedResponseExpiryWatcherRef.current !== watcher) return false;
      const liveView = sessionStore?.getPairedSnapshot().sessionView;
      if (validWindow.mode === "DYING_PEACH" && liveView && (!liveView.active
        || liveView.roomCode !== sessionView.roomCode || liveView.viewerId !== sessionView.viewerId
        || liveView.epoch !== sessionView.epoch || liveView.instance !== sessionView.instance)) return false;
      if (!actionClock) return true;
      const window = currentWindow();
      return window?.semantics === "PROVEN" && window.windowId === windowId && window.deadline === deadline;
    };
    const schedule = (delay: number) => {
      if (!isCurrent() || !pageVisible) return;
      if (watcher!.timer) clearTimeout(watcher!.timer);
      const generation = actionClock?.read()?.generation;
      timerGeneration = generation;
      const timer = setTimeout(() => {
        if (watcher!.timer !== timer) return;
        void advance(generation);
      }, Math.max(0, actionClock ? Math.ceil(delay) : delay));
      watcher!.timer = timer;
    };
    const retry = () => {
      watcher!.attempt += 1;
      schedule(retryDelays[Math.min(watcher!.attempt - 1, retryDelays.length - 1)]);
    };
    const advance = async (generation?: number) => {
      watcher!.timer = null;
      if (!isCurrent() || !pageVisible || !checkRoomDeadline(actionClock, generation, deadline, schedule)) return;
      if (watcher!.inFlight) { schedule(1_000); return; }
      watcher!.inFlight = true;
      try {
        const selectedViewerId = sessionView.viewerId ?? undefined;
        let lower: number | undefined;
        const read = { room: null as Room | null };
        await runSharedResponseExpiryAttempt({
          expected: { windowId, deadline },
          readCurrentWindow: async () => {
            const current = await fetchRoom({ viewerId: selectedViewerId, forceFresh: true, reason: "shared-response-expiry" });
            lower = actionClock?.read()?.lower;
            if (current === false || actionClock && lower === undefined) return false;
            read.room = current;
            return current.presentationV2?.sharedResponseWindow ?? current.presentationSnapshot?.sharedResponseWindow ?? null;
          },
          serverOwnsExpiry: (currentWindow) => {
            // A bound instance and valid scoped clock come only from the
            // protected read. Legacy/unconfirmed sessions retain timer POSTs.
            const currentRoom = actionClock?.getRoom();
            if (validWindow.mode === "DYING_PEACH") {
              return ownsCanonicalDyingExpiry({
                expected: validWindow, freshRoom: read.room, clockRoom: currentRoom ?? null,
                session: sessionView, clock: actionClock?.read(),
              });
            }
            return Boolean(sessionView.instance && sessionView.viewerId && actionClock?.read()
              && currentRoom && currentRoom === read.room && currentRoom.code === roomCode
              && currentRoom.meId === sessionView.viewerId
              && localRoomReadCapability(currentRoom) === "local-coherent"
              && currentWindow.semantics === "PROVEN" && currentWindow.mode === "INFLUENCING_ATTACK"
              && currentWindow.windowId === windowId && currentWindow.deadline === deadline
              && currentWindow.requesterId === validWindow.requesterId
              && currentWindow.targetId === validWindow.targetId && currentWindow.openedAt === validWindow.openedAt);
          },
          advanceTimers: () => {
            if (actionClock && !checkRoomDeadline(actionClock, undefined, deadline, schedule)) return Promise.resolve(false);
            return advanceTimers();
          },
          isCurrent,
          now: actionClock ? () => lower ?? Number.NEGATIVE_INFINITY : Date.now,
          scheduleDeadline: schedule,
          retry,
        });
      } catch {
        if (isCurrent()) retry();
      } finally {
        watcher!.inFlight = false;
      }
    };
    const arm = () => {
      const reading = actionClock?.read();
      if (!actionClock || reading) schedule(deadline - (reading?.lower ?? Date.now()));
    };
    const unsubscribe = actionClock?.subscribe(() => {
      if (watcher!.inFlight) return;
      if (watcher!.timer === null || (timerGeneration !== undefined
        && actionClock.read()?.generation !== timerGeneration)) arm();
    });
    arm();
    if (pageVisible && isCurrent() && actionClock && !actionClock.read()) actionClock.recover();
    return () => {
      cancelled = true;
      unsubscribe?.();
      if (watcher!.timer) clearTimeout(watcher!.timer);
      watcher!.timer = null;
    };
  // The public window identity, not the selected viewer or action revision, owns this timer.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionClock, advanceTimers, roomCode, sessionView, sessionStore, pageVisible, sharedWindow?.windowId, sharedWindow?.deadline, sharedWindow?.stage, sharedWindow?.mode, sharedWindow?.requesterId, sharedWindow?.targetId, sharedWindow?.openedAt, sharedWindow?.expiryOwner, fetchRoom]);

  const negationDeadline = room?.pendingNegation?.deadline ?? 0;
  const negationWindowId = actionClock ? room?.currentAction?.negationWindowId : undefined;
  // The local protected DrawTwo chain has a durable server deadline owner.
  // A window ID alone also occurs on legacy rooms and is not sufficient proof.
  const serverOwnsNegation = Boolean(actionClock && sessionView.instance && sessionView.viewerId
    && room && room.code === roomCode && room.meId === sessionView.viewerId
    && actionClock.getRoom() === room && actionClock.read()
    && isLocalDrawTwoNegation(room) && negationWindowId
    && room.currentAction?.deadline === negationDeadline
    && room.pendingNegation?.deadline === negationDeadline);
  const negationAdvancedRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!roomCode || !sessionView.active || !pageVisible || !negationDeadline || serverOwnsNegation) return;
    if (!actionClock) {
      const timer = setTimeout(() => { void advanceTimers(); }, Math.max(0, negationDeadline - Date.now()));
      return () => clearTimeout(timer);
    }
    if (!negationWindowId) return;
    const viewerId = sessionView.viewerId ?? room?.meId ?? "";
    const key = JSON.stringify([roomCode, viewerId, sessionView.epoch, sessionView.instance, negationWindowId, negationDeadline]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timerGeneration: number | undefined;
    let active = true;
    const isCurrent = () => {
      const room = actionClock.getRoom();
      return active && negationAdvancedRef.current !== key && room?.currentAction?.negationWindowId === negationWindowId
        && room.pendingNegation?.deadline === negationDeadline;
    };
    const schedule = (delay: number) => {
      const generation = actionClock.read()?.generation;
      timerGeneration = generation;
      clearTimeout(timer);
      const scheduled = setTimeout(() => {
        if (timer !== scheduled) return;
        timer = undefined;
        if (!isCurrent() || !checkRoomDeadline(actionClock, generation, negationDeadline, schedule)) return;
        negationAdvancedRef.current = key;
        void advanceTimers();
      }, Math.max(0, Math.ceil(delay)));
      timer = scheduled;
    };
    const arm = () => {
      const reading = actionClock.read();
      if (isCurrent() && reading && (timer === undefined || reading.generation !== timerGeneration)) {
        schedule(negationDeadline - reading.lower);
      }
    };
    const unsubscribe = actionClock.subscribe(arm);
    arm();
    if (isCurrent() && !actionClock.read()) actionClock.recover();
    return () => { active = false; unsubscribe(); clearTimeout(timer); };
  // Retain the existing advance for unproven and legacy windows only.
  }, [actionClock, advanceTimers, roomCode, sessionView.active, sessionView.epoch, sessionView.instance, sessionView.viewerId, pageVisible, negationDeadline, negationWindowId, serverOwnsNegation, room?.meId]);
}

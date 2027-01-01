import { resyncStaleResponseTimer } from "../../game/game-screen-recovery";
import { RoomGetError, RoomPollRecovery } from "../../game/room-poll-recovery";
import { normalizeRoomData } from "../../game/room-safety.js";
import { parsePublicPanFengDefeat } from "../../game/pan-feng-defeat";
import type { TurnEndCostOrigin } from "../../game/pending";
import { estimateRoomClock, sampleRoomClock, type RoomClockSnapshot } from "./room-clock";
import { interpretRoomReadResponse, type AcceptedRoomReadBody, type RoomReadResponseContext, type RoomReadScope } from "./room-read-response";

// The general room normalizer predates this viewer-only W13 proof. Preserve
// only its declared fields, bound to the normalized action and its barrier.
function readDauntlessCostOrigin(raw: unknown, action: {
  version?: number; kind?: string; actorId?: string | null; triggerEvent?: string;
  legalActions?: readonly string[]; presentation?: { readyAfterEventId?: string | null } | null;
} | null, viewerId: string): TurnEndCostOrigin | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !action) return null;
  const origin = raw as Record<string, unknown>;
  const keys = ["semantics", "effectId", "originEventId", "rootEventId", "rootResolutionId",
    "triggerNoticeEventId", "sourceId", "targetId"];
  const id = (value: unknown): value is string => typeof value === "string" && value.length > 0;
  if (Object.keys(origin).length !== keys.length || !keys.every(key => Object.hasOwn(origin, key))
    || origin.semantics !== "PROVEN" || origin.effectId !== "yue_jin_dauntless"
    || !id(origin.originEventId) || origin.rootEventId !== origin.originEventId
    || !id(origin.rootResolutionId) || !id(origin.triggerNoticeEventId)
    || new Set([origin.originEventId, origin.rootResolutionId, origin.triggerNoticeEventId]).size !== 3
    || !id(origin.sourceId) || !id(origin.targetId) || origin.sourceId === origin.targetId
    || origin.targetId !== viewerId || action.version !== 3 || action.kind !== "trigger"
    || action.actorId !== viewerId || action.triggerEvent !== "turn_end"
    || !action.legalActions?.includes("trigger")
    || action.presentation?.readyAfterEventId !== origin.triggerNoticeEventId) return null;
  return origin as TurnEndCostOrigin;
}

export type RoomSessionView = Readonly<{
  roomCode: string;
  viewerId: string | null;
  epoch: number;
  active: boolean;
  instance: string | null;
}>;

export type LocalAxeReadIntent = { kind: "apply"; cardIds: readonly string[] } | { kind: "decline" };
export type LocalComposureReadIntent = "open" | "arm" | "apply" | "decline";
export type LocalGanglieReadIntent = "arm" | "judge" | "take_damage";
export type LocalFanjianReadIntent = { kind: "arm" } | { kind: "open"; targetId: string } | { kind: "choose"; choice: string; cardKey: string };
export type LocalLuoshenReadIntent = { kind: "arm" | "open" | "decline" | "keep" | "draw" } | { kind: "replace"; cardId: string };
export type LocalJianxiongReadIntent = "apply" | "decline";
export type LocalTargetPublicReadIntent = { zone: "equipment" | "judgement"; cardId: string };
export type LocalDeflectionReadIntent = { cardId: string; targetId: string };
export type LocalBorrowedSwordReadIntent =
  | { kind: "choose"; targetId: string }
  | { kind: "attack"; providerId: string; cardIds: readonly string[] }
  | { kind: "decline" };

function borrowedSwordReadIntentFor(action: string, extra: Record<string, unknown>): LocalBorrowedSwordReadIntent | null {
  if (action === "choose_borrowed_sword_target" && typeof extra.targetId === "string" && extra.targetId) {
    return { kind: "choose", targetId: extra.targetId };
  }
  if (action === "decline_response") return { kind: "decline" };
  if (action !== "respond" || typeof extra.providerId !== "string") return null;
  const ids = Array.isArray(extra.cardIds) && extra.cardId === undefined ? extra.cardIds
    : typeof extra.cardId === "string" && extra.cardIds === undefined ? [extra.cardId] : [];
  return ids.length && ids.every((id): id is string => typeof id === "string" && Boolean(id))
    && new Set(ids).size === ids.length ? { kind: "attack", providerId: extra.providerId, cardIds: [...ids] } : null;
}

export type RoomSessionRoom = {
  code: string;
  meId: string;
  status: string;
  actionRevision?: string;
  isTestController?: boolean;
  isTestRoom?: boolean;
  actionPlayerId?: string | null;
  players?: readonly { id: string; isHost?: boolean; isTestPlayer?: boolean }[];
};

export type TestControllerHeroViewerReturn = Readonly<{ roomCode: string; viewerId: string }>;

export function resolveTestControllerHeroViewer(
  room: RoomSessionRoom | null,
  viewerId: string | null,
  pendingReturn: TestControllerHeroViewerReturn | null,
): { targetViewerId: string | null; pendingReturn: TestControllerHeroViewerReturn | null } {
  if (!room || room.isTestController !== true || room.isTestRoom === true) {
    return { targetViewerId: null, pendingReturn: null };
  }

  const players = room.players ?? [];
  const host = players.find((player) => player.isHost);
  if (!host) return { targetViewerId: null, pendingReturn: null };

  if (room.status === "heroes") {
    const selector = players.find((player) => player.id === room.actionPlayerId);
    const targetViewerId = selector && (selector.isHost || selector.isTestPlayer) ? selector.id : host.id;
    return {
      targetViewerId: targetViewerId === viewerId ? null : targetViewerId,
      pendingReturn: { roomCode: room.code, viewerId: host.id },
    };
  }

  const returnToHost = pendingReturn?.roomCode === room.code ? pendingReturn : null;
  if (!returnToHost) return { targetViewerId: null, pendingReturn: null };
  if (returnToHost.viewerId === viewerId) return { targetViewerId: null, pendingReturn: null };
  return { targetViewerId: returnToHost.viewerId, pendingReturn: returnToHost };
}

export type RoomCommandGatewayCallbacks<TRoom extends RoomSessionRoom> = {
  onSessionChange?: (view: RoomSessionView, previous: RoomSessionView) => void;
  onRoom?: (room: TRoom, source: "poll" | "action", view: RoomSessionView) => boolean;
  onClock?: (clock: RoomClockSnapshot | null) => void;
  onConnection?: (interrupted: boolean) => void;
  onBusy?: (busy: boolean, action: string | null) => void;
  onError?: (message: string) => void;
  onRetired?: (category: "missing-room" | "invalid-session" | "left") => void;
  onSavedName?: (name: string) => void;
  trace?: (event: string, data: Record<string, unknown>) => void;
  traceId?: () => string | null;
  readTraceId?: () => string | null;
  onServerDiagnostic?: (diagnostic: Record<string, unknown>, room: TRoom | null, token: string, source: "poll" | "action") => void;
};

export type RoomCommandGatewayOptions<TRoom extends RoomSessionRoom> = {
  fetcher?: typeof fetch;
  normalize?: (value: unknown, serverNowHeader?: number) => TRoom | null;
  callbacks?: RoomCommandGatewayCallbacks<TRoom>;
  storage?: () => Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  now?: () => number;
  monotonicNow?: () => number;
  /** Local coherent reads require an advertised clock and never use conditional responses. */
  readCapability?: "v1" | ((room?: TRoom | null) => RoomReadCapability | undefined);
  /** Retain a selected local result within its current session until its revision changes. */
  retainLocalCoherentResult?: (room: TRoom, view: RoomSessionView) => boolean;
  localComposurePostIntent?: (room: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => LocalComposureReadIntent | null;
  isLocalComposureClockReady?: (view: RoomSessionView) => boolean;
  retainLocalComposureResult?: (current: TRoom, room: TRoom, view: RoomSessionView, intent: LocalComposureReadIntent) => "complete" | "continuing" | null;
  localGangliePostIntent?: (room: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => LocalGanglieReadIntent | null;
  isLocalGanglieClockReady?: (view: RoomSessionView) => boolean;
  retainLocalGanglieResult?: (current: TRoom, room: TRoom, view: RoomSessionView, intent: LocalGanglieReadIntent) => boolean;
  localLuoshenPostIntent?: (room: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => LocalLuoshenReadIntent | null;
  isLocalLuoshenClockReady?: (view: RoomSessionView) => boolean;
  retainLocalLuoshenResult?: (current: TRoom, room: TRoom, view: RoomSessionView, intent: LocalLuoshenReadIntent) => boolean;
  canWaitForLocalLuoshenRead?: (room: TRoom, view: RoomSessionView) => boolean;
  allowLegacyLuoshenRead?: (room: TRoom | null | undefined) => boolean;
  localFanjianPostIntent?: (room: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => LocalFanjianReadIntent | null;
  isLocalFanjianClockReady?: (view: RoomSessionView) => boolean;
  retainLocalFanjianResult?: (current: TRoom, room: TRoom, view: RoomSessionView, intent: LocalFanjianReadIntent) => boolean;
  canWaitForLocalFanjianRead?: (room: TRoom, view: RoomSessionView) => boolean;
  allowLegacyFanjianRead?: (room: TRoom | null | undefined) => boolean;
  localJianxiongPostIntent?: (room: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => LocalJianxiongReadIntent | null;
  retainLocalJianxiongResult?: (current: TRoom, room: TRoom, view: RoomSessionView, intent: LocalJianxiongReadIntent) => boolean;
  retainLocalAxeResult?: (room: TRoom, view: RoomSessionView, intent: LocalAxeReadIntent, revision: string) => boolean;
  retainLocalTargetPublicResult?: (room: TRoom, view: RoomSessionView, intent: LocalTargetPublicReadIntent, revision: string) => boolean;
  retainLocalBorrowedSwordResult?: (room: TRoom, view: RoomSessionView, intent: LocalBorrowedSwordReadIntent, revision: string) => boolean;
  retainLocalDeflectionResult?: (room: TRoom, view: RoomSessionView, intent: LocalDeflectionReadIntent, revision: string) => boolean;
  localDeflectionPostIntent?: (room: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => LocalDeflectionReadIntent | null;
  /** A different Test Controller POST view can only hint at a selected Dodge successor. */
  canRefreshLocalJijiangDodgeFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView) => boolean;
  canRefreshLocalJijiangDamageFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView) => boolean;
  /** A selected DrawTwo response must be followed by the current viewer's clocked GET. */
  canRefreshLocalDrawTwoFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView) => boolean;
  /** A lawful ordinary discard POST is a hint; its successor must be read with the current clock. */
  canRefreshLocalDiscardFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView) => boolean;
  canRefreshLocalDyingFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string) => boolean;
  canRefreshLocalGuoJiaFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView) => boolean;
  canRefreshLocalGuoJiaLegacyFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string, provider: unknown) => boolean;
  validateLocalTriumphantResult?: (room: TRoom, view: RoomSessionView) => boolean | null;
  canRefreshLocalTriumphantFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string, provider: unknown, choice: unknown) => boolean;
  isLocalRendePostIntent?: (current: TRoom | null, action: string, extra: Record<string, unknown>) => boolean;
  isLocalRendeRecipientRead?: (room: TRoom | null) => boolean;
  canRefreshLocalRendeFromPost?: (current: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => boolean;
  validateLocalRendeResult?: (room: TRoom, view: RoomSessionView) => boolean | null;
  isLocalDauntlessPostIntent?: (current: TRoom | null, action: string, extra: Record<string, unknown>) => boolean;
  canRefreshLocalDauntlessFromPost?: (current: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => boolean;
  canWaitForLocalDauntlessRead?: (room: TRoom, view: RoomSessionView) => boolean;
  validateLocalDauntlessResult?: (room: TRoom, view: RoomSessionView) => boolean | null;
  isLocalZhihengPostIntent?: (current: TRoom | null, action: string, extra: Record<string, unknown>) => boolean;
  canRefreshLocalZhihengFromPost?: (current: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => boolean;
  validateLocalZhihengResult?: (room: TRoom, view: RoomSessionView) => boolean | null;
  isLocalBetrothmentPostIntent?: (current: TRoom | null, action: string, extra: Record<string, unknown>) => boolean;
  canRefreshLocalBetrothmentFromPost?: (current: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => boolean;
  canWaitForLocalBetrothmentRead?: (room: TRoom, view: RoomSessionView) => boolean;
  validateLocalBetrothmentResult?: (room: TRoom, view: RoomSessionView) => boolean | null;
  validateLocalSelfSacrificeResult?: (room: TRoom, view: RoomSessionView) => boolean | null;
  canWaitForLocalSelfSacrificeRead?: (room: TRoom, view: RoomSessionView) => boolean;
  canRefreshLocalSelfSacrificeFromPost?: (current: TRoom, view: RoomSessionView, action: string, provider: unknown) => boolean;
  isLocalProdigalHealerSelection?: (current: TRoom, action: string, extra: Record<string, unknown>) => boolean;
  validateLocalProdigalHealerResult?: (room: TRoom, view: RoomSessionView) => boolean | null;
  canWaitForLocalProdigalHealerRead?: (room: TRoom, view: RoomSessionView) => boolean;
  canRefreshLocalProdigalHealerFromPost?: (current: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => boolean;
  validateLocalCommittedLossResult?: (room: TRoom, view: RoomSessionView) => boolean | null;
  canRefreshLocalCommittedLossFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string, provider: unknown, cardKeys: unknown) => boolean;
  canRefreshLocalRetaliationFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string, provider: unknown, cardKeys: unknown) => boolean;
  canRefreshLocalStargazingFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string, provider: unknown) => boolean;
  canRefreshLocalLightningFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView) => boolean;
  canRefreshLocalCavalryFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string, providerId: unknown, cardId: unknown, cardIds: unknown) => boolean;
  canRefreshLocalEightTrigramsFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string, providerId: unknown) => boolean;
  canRefreshLocalEquipmentFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView) => boolean;
  canRefreshLocalTargetHandFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, index: number) => boolean;
  canRefreshLocalTargetPublicFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, intent: LocalTargetPublicReadIntent) => boolean;
  canRefreshLocalBorrowedSwordFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string, extra: Record<string, unknown>) => boolean;
  canRefreshLocalGreenDragonFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, action: string, provider: unknown, cardId: unknown, cardIds: unknown) => boolean;
  canRefreshLocalYinYangFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView, choice: unknown, cardKeys: unknown) => boolean;
  canWaitForLocalEquipmentRead?: (room: TRoom, view: RoomSessionView) => boolean;
  canRefreshLocalAxeFromPost?: (current: TRoom, room: TRoom, view: RoomSessionView) => boolean;
  canWaitForLocalCavalryRead?: (room: TRoom, view: RoomSessionView) => boolean;
  canWaitForLocalAxeRead?: (room: TRoom, view: RoomSessionView) => boolean;
  allowLegacyDrawTwoRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyEightTrigramsRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyHarvestRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyOathRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyDyingRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyOrdinaryDiscardRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyComposureRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyGanglieRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyTargetPublicRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyRetaliationRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyBorrowedSwordRead?: (room: TRoom | null | undefined) => boolean;
  allowLegacyDeflectionRead?: (room: TRoom | null | undefined) => boolean;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
  timeoutMs?: number;
};

export type RoomCommandInput<TRoom extends RoomSessionRoom> = {
  action: string;
  name: string;
  code: string;
  extra?: Record<string, unknown>;
  context?: Record<string, unknown>;
  room?: TRoom | null;
};

type SavedRoomSession = { code: string; token: string; name?: string };
type Session = { code: string; token: string; viewerId: string | null; epoch: number; instance: string | null };
type Capture = Session & { generation: number; dispatchedAt: number };
type EquipmentResolvingRead = Pick<Capture, "epoch" | "viewerId" | "instance" | "generation">;
type ReadFlight<TRoom extends RoomSessionRoom> = {
  controller: AbortController;
  promise: Promise<TRoom | false>;
  fresh: boolean;
  transitionKey?: string;
};
type WriteFlight = { id: number; roomCode: string; identityKey: string; generation: number; dispatchedAt: number; conflicted: boolean };
type RoomReadCapability = "v1" | "local-coherent";

const SESSION_STORAGE_KEY = "three-realms-session";
const SESSION_CODE = /^[A-Z0-9]{5}$/;

function emptyView(epoch: number): RoomSessionView {
  return Object.freeze({ roomCode: "", viewerId: null, epoch, active: false, instance: null });
}

function responseErrorMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const error = (payload as { error?: unknown }).error;
  return typeof error === "string" && error.trim() ? error : null;
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(response.status >= 500
      ? "The local game server had a temporary error. Please try again."
      : "The game server returned an invalid response. Please try again.");
  }
}

/**
 * One credential owner and one freshness/arbitration point for a mounted Home.
 * It owns transport and private session metadata; RoomSessionStore is the sole
 * published Room snapshot path consumed by Home.
 */
export class RoomCommandGateway<TRoom extends RoomSessionRoom> {
  private readonly fetcher: typeof fetch;
  private readonly normalize: NonNullable<RoomCommandGatewayOptions<TRoom>["normalize"]>;
  private callbacks: RoomCommandGatewayCallbacks<TRoom>;
  private readonly storage: NonNullable<RoomCommandGatewayOptions<TRoom>["storage"]>;
  private readonly now: () => number;
  private readonly monotonicNow: () => number;
  private readonly readCapability: RoomCommandGatewayOptions<TRoom>["readCapability"];
  private readonly retainLocalCoherentResult: RoomCommandGatewayOptions<TRoom>["retainLocalCoherentResult"];
  private readonly retainLocalAxeResult: RoomCommandGatewayOptions<TRoom>["retainLocalAxeResult"];
  private readonly retainLocalTargetPublicResult: RoomCommandGatewayOptions<TRoom>["retainLocalTargetPublicResult"];
  private readonly retainLocalBorrowedSwordResult: RoomCommandGatewayOptions<TRoom>["retainLocalBorrowedSwordResult"];
  private readonly retainLocalDeflectionResult: RoomCommandGatewayOptions<TRoom>["retainLocalDeflectionResult"];
  private readonly localDeflectionPostIntent: RoomCommandGatewayOptions<TRoom>["localDeflectionPostIntent"];
  private readonly canRefreshLocalJijiangDodgeFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalJijiangDodgeFromPost"];
  private readonly canRefreshLocalJijiangDamageFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalJijiangDamageFromPost"];
  private readonly canRefreshLocalDrawTwoFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalDrawTwoFromPost"];
  private readonly canRefreshLocalDiscardFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalDiscardFromPost"];
  private readonly localComposurePostIntent: RoomCommandGatewayOptions<TRoom>["localComposurePostIntent"];
  private readonly isLocalComposureClockReady: RoomCommandGatewayOptions<TRoom>["isLocalComposureClockReady"];
  private readonly retainLocalComposureResult: RoomCommandGatewayOptions<TRoom>["retainLocalComposureResult"];
  private readonly localGangliePostIntent: RoomCommandGatewayOptions<TRoom>["localGangliePostIntent"];
  private readonly isLocalGanglieClockReady: RoomCommandGatewayOptions<TRoom>["isLocalGanglieClockReady"];
  private readonly retainLocalGanglieResult: RoomCommandGatewayOptions<TRoom>["retainLocalGanglieResult"];
  private readonly localLuoshenPostIntent: RoomCommandGatewayOptions<TRoom>["localLuoshenPostIntent"];
  private readonly isLocalLuoshenClockReady: RoomCommandGatewayOptions<TRoom>["isLocalLuoshenClockReady"];
  private readonly retainLocalLuoshenResult: RoomCommandGatewayOptions<TRoom>["retainLocalLuoshenResult"];
  private readonly canWaitForLocalLuoshenRead: RoomCommandGatewayOptions<TRoom>["canWaitForLocalLuoshenRead"];
  private readonly allowLegacyLuoshenRead: RoomCommandGatewayOptions<TRoom>["allowLegacyLuoshenRead"];
  private readonly localFanjianPostIntent: RoomCommandGatewayOptions<TRoom>["localFanjianPostIntent"];
  private readonly isLocalFanjianClockReady: RoomCommandGatewayOptions<TRoom>["isLocalFanjianClockReady"];
  private readonly retainLocalFanjianResult: RoomCommandGatewayOptions<TRoom>["retainLocalFanjianResult"];
  private readonly canWaitForLocalFanjianRead: RoomCommandGatewayOptions<TRoom>["canWaitForLocalFanjianRead"];
  private readonly allowLegacyFanjianRead: RoomCommandGatewayOptions<TRoom>["allowLegacyFanjianRead"];
  private readonly localJianxiongPostIntent: RoomCommandGatewayOptions<TRoom>["localJianxiongPostIntent"];
  private readonly retainLocalJianxiongResult: RoomCommandGatewayOptions<TRoom>["retainLocalJianxiongResult"];
  private readonly canRefreshLocalDyingFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalDyingFromPost"];
  private readonly canRefreshLocalGuoJiaFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalGuoJiaFromPost"];
  private readonly canRefreshLocalGuoJiaLegacyFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalGuoJiaLegacyFromPost"];
  private readonly validateLocalTriumphantResult: RoomCommandGatewayOptions<TRoom>["validateLocalTriumphantResult"];
  private readonly canRefreshLocalTriumphantFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalTriumphantFromPost"];
  private readonly isLocalRendePostIntent: RoomCommandGatewayOptions<TRoom>["isLocalRendePostIntent"];
  private readonly isLocalRendeRecipientRead: RoomCommandGatewayOptions<TRoom>["isLocalRendeRecipientRead"];
  private readonly canRefreshLocalRendeFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalRendeFromPost"];
  private readonly validateLocalRendeResult: RoomCommandGatewayOptions<TRoom>["validateLocalRendeResult"];
  private readonly isLocalDauntlessPostIntent: RoomCommandGatewayOptions<TRoom>["isLocalDauntlessPostIntent"];
  private readonly canRefreshLocalDauntlessFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalDauntlessFromPost"];
  private readonly canWaitForLocalDauntlessRead: RoomCommandGatewayOptions<TRoom>["canWaitForLocalDauntlessRead"];
  private readonly validateLocalDauntlessResult: RoomCommandGatewayOptions<TRoom>["validateLocalDauntlessResult"];
  private readonly isLocalZhihengPostIntent: RoomCommandGatewayOptions<TRoom>["isLocalZhihengPostIntent"];
  private readonly canRefreshLocalZhihengFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalZhihengFromPost"];
  private readonly validateLocalZhihengResult: RoomCommandGatewayOptions<TRoom>["validateLocalZhihengResult"];
  private readonly isLocalBetrothmentPostIntent: RoomCommandGatewayOptions<TRoom>["isLocalBetrothmentPostIntent"];
  private readonly canRefreshLocalBetrothmentFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalBetrothmentFromPost"];
  private readonly canWaitForLocalBetrothmentRead: RoomCommandGatewayOptions<TRoom>["canWaitForLocalBetrothmentRead"];
  private readonly validateLocalBetrothmentResult: RoomCommandGatewayOptions<TRoom>["validateLocalBetrothmentResult"];
  private readonly validateLocalSelfSacrificeResult: RoomCommandGatewayOptions<TRoom>["validateLocalSelfSacrificeResult"];
  private readonly canWaitForLocalSelfSacrificeRead: RoomCommandGatewayOptions<TRoom>["canWaitForLocalSelfSacrificeRead"];
  private readonly canRefreshLocalSelfSacrificeFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalSelfSacrificeFromPost"];
  private readonly isLocalProdigalHealerSelection: RoomCommandGatewayOptions<TRoom>["isLocalProdigalHealerSelection"];
  private readonly validateLocalProdigalHealerResult: RoomCommandGatewayOptions<TRoom>["validateLocalProdigalHealerResult"];
  private readonly canWaitForLocalProdigalHealerRead: RoomCommandGatewayOptions<TRoom>["canWaitForLocalProdigalHealerRead"];
  private readonly canRefreshLocalProdigalHealerFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalProdigalHealerFromPost"];
  private readonly validateLocalCommittedLossResult: RoomCommandGatewayOptions<TRoom>["validateLocalCommittedLossResult"];
  private readonly canRefreshLocalCommittedLossFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalCommittedLossFromPost"];
  private readonly canRefreshLocalRetaliationFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalRetaliationFromPost"];
  private readonly canRefreshLocalStargazingFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalStargazingFromPost"];
  private readonly canRefreshLocalLightningFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalLightningFromPost"];
  private readonly canRefreshLocalCavalryFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalCavalryFromPost"];
  private readonly canRefreshLocalEightTrigramsFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalEightTrigramsFromPost"];
  private readonly canRefreshLocalEquipmentFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalEquipmentFromPost"];
  private readonly canRefreshLocalTargetHandFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalTargetHandFromPost"];
  private readonly canRefreshLocalTargetPublicFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalTargetPublicFromPost"];
  private readonly canRefreshLocalBorrowedSwordFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalBorrowedSwordFromPost"];
  private readonly canRefreshLocalGreenDragonFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalGreenDragonFromPost"];
  private readonly canRefreshLocalYinYangFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalYinYangFromPost"];
  private readonly canWaitForLocalEquipmentRead: RoomCommandGatewayOptions<TRoom>["canWaitForLocalEquipmentRead"];
  private readonly canRefreshLocalAxeFromPost: RoomCommandGatewayOptions<TRoom>["canRefreshLocalAxeFromPost"];
  private readonly canWaitForLocalCavalryRead: RoomCommandGatewayOptions<TRoom>["canWaitForLocalCavalryRead"];
  private readonly canWaitForLocalAxeRead: RoomCommandGatewayOptions<TRoom>["canWaitForLocalAxeRead"];
  private readonly allowLegacyDrawTwoRead: RoomCommandGatewayOptions<TRoom>["allowLegacyDrawTwoRead"];
  private readonly allowLegacyEightTrigramsRead: RoomCommandGatewayOptions<TRoom>["allowLegacyEightTrigramsRead"];
  private readonly allowLegacyHarvestRead: RoomCommandGatewayOptions<TRoom>["allowLegacyHarvestRead"];
  private readonly allowLegacyOathRead: RoomCommandGatewayOptions<TRoom>["allowLegacyOathRead"];
  private readonly allowLegacyDyingRead: RoomCommandGatewayOptions<TRoom>["allowLegacyDyingRead"];
  private readonly allowLegacyOrdinaryDiscardRead: RoomCommandGatewayOptions<TRoom>["allowLegacyOrdinaryDiscardRead"];
  private readonly allowLegacyComposureRead: RoomCommandGatewayOptions<TRoom>["allowLegacyComposureRead"];
  private readonly allowLegacyGanglieRead: RoomCommandGatewayOptions<TRoom>["allowLegacyGanglieRead"];
  private readonly allowLegacyTargetPublicRead: RoomCommandGatewayOptions<TRoom>["allowLegacyTargetPublicRead"];
  private readonly allowLegacyRetaliationRead: RoomCommandGatewayOptions<TRoom>["allowLegacyRetaliationRead"];
  private readonly allowLegacyBorrowedSwordRead: RoomCommandGatewayOptions<TRoom>["allowLegacyBorrowedSwordRead"];
  private readonly allowLegacyDeflectionRead: RoomCommandGatewayOptions<TRoom>["allowLegacyDeflectionRead"];
  private readonly setTimer: typeof setTimeout;
  private readonly clearTimer: typeof clearTimeout;
  private readonly timeoutMs: number;
  private readonly pollRecovery = new RoomPollRecovery();
  private readonly reads = new Map<string, ReadFlight<TRoom>>();
  private readonly postDrainReads = new Map<string, Promise<TRoom | false>>();
  private readonly forcedReads = new Map<string, Promise<TRoom | false>>();
  private readonly writesByRoom = new Map<string, Map<number, WriteFlight>>();
  private readonly humanSubmissions = new Set<string>();
  private session: Session | null = null;
  private epoch = 0;
  private generation = 0;
  private writeSequence = 0;
  private busyOwner: { identityKey: string; id: number } | null = null;
  private needsFreshSync = false;
  private testController = false;
  private validator: AcceptedRoomReadBody | null = null;
  private coherentResult: { epoch: number; instance: string; revision: string } | null = null;
  private legacyLocalReadEpoch: number | null = null;
  private equipmentResolvingRead: EquipmentResolvingRead | null = null;
  private axeReadIntent: { epoch: number; instance: string; viewerId: string; revision: string; intent: LocalAxeReadIntent } | null = null;
  private targetPublicReadIntent: { epoch: number; instance: string; viewerId: string; revision: string; intent: LocalTargetPublicReadIntent } | null = null;
  private borrowedSwordReadIntent: { epoch: number; instance: string; viewerId: string; revision: string; intent: LocalBorrowedSwordReadIntent } | null = null;
  private deflectionReadIntent: { epoch: number; instance: string; viewerId: string; revision: string; intent: LocalDeflectionReadIntent } | null = null;
  private composureReadIntent: { epoch: number; instance: string; viewerId: string; room: TRoom; intent: LocalComposureReadIntent; continued: boolean } | null = null;
  private ganglieReadIntent: { epoch: number; instance: string; viewerId: string; room: TRoom; intent: LocalGanglieReadIntent } | null = null;
  private luoshenReadIntent: { epoch: number; instance: string; viewerId: string; room: TRoom; intent: LocalLuoshenReadIntent } | null = null;
  private fanjianReadIntent: { epoch: number; instance: string; viewerId: string; room: TRoom; intent: LocalFanjianReadIntent } | null = null;
  private jianxiongReadIntent: { epoch: number; instance: string; viewerId: string; room: TRoom; intent: LocalJianxiongReadIntent } | null = null;
  private visible = true;
  private visibilityGeneration = 0;

  constructor(options: RoomCommandGatewayOptions<TRoom> = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
    this.normalize = options.normalize ?? ((value, serverNowHeader) => {
      const room = normalizeRoomData(value, serverNowHeader);
      if (!room) return null;
      const rawAction = value && typeof value === "object" && "currentAction" in value
        ? value.currentAction : null;
      const rawOrigin = rawAction && typeof rawAction === "object" && "turnEndCostOrigin" in rawAction
        ? rawAction.turnEndCostOrigin : null;
      const origin = readDauntlessCostOrigin(rawOrigin, room.currentAction, room.meId);
      return { ...room,
        ...("publicPanFengDefeat" in room ? { publicPanFengDefeat: parsePublicPanFengDefeat(room.publicPanFengDefeat) } : {}),
        ...(origin && room.currentAction ? { currentAction: { ...room.currentAction, turnEndCostOrigin: origin } } : {}),
      } as TRoom;
    });
    this.callbacks = options.callbacks ?? {};
    this.storage = options.storage ?? (() => typeof window === "undefined" ? null : window.localStorage);
    this.now = options.now ?? Date.now;
    this.monotonicNow = options.monotonicNow ?? (() => globalThis.performance.now());
    this.readCapability = options.readCapability;
    this.retainLocalCoherentResult = options.retainLocalCoherentResult;
    this.retainLocalAxeResult = options.retainLocalAxeResult;
    this.retainLocalTargetPublicResult = options.retainLocalTargetPublicResult;
    this.retainLocalBorrowedSwordResult = options.retainLocalBorrowedSwordResult;
    this.retainLocalDeflectionResult = options.retainLocalDeflectionResult;
    this.localDeflectionPostIntent = options.localDeflectionPostIntent;
    this.canRefreshLocalJijiangDodgeFromPost = options.canRefreshLocalJijiangDodgeFromPost;
    this.canRefreshLocalJijiangDamageFromPost = options.canRefreshLocalJijiangDamageFromPost;
    this.canRefreshLocalDrawTwoFromPost = options.canRefreshLocalDrawTwoFromPost;
    this.canRefreshLocalDiscardFromPost = options.canRefreshLocalDiscardFromPost;
    this.localComposurePostIntent = options.localComposurePostIntent;
    this.isLocalComposureClockReady = options.isLocalComposureClockReady;
    this.retainLocalComposureResult = options.retainLocalComposureResult;
    this.localGangliePostIntent = options.localGangliePostIntent;
    this.isLocalGanglieClockReady = options.isLocalGanglieClockReady;
    this.retainLocalGanglieResult = options.retainLocalGanglieResult;
    this.localLuoshenPostIntent = options.localLuoshenPostIntent;
    this.isLocalLuoshenClockReady = options.isLocalLuoshenClockReady;
    this.retainLocalLuoshenResult = options.retainLocalLuoshenResult;
    this.canWaitForLocalLuoshenRead = options.canWaitForLocalLuoshenRead;
    this.allowLegacyLuoshenRead = options.allowLegacyLuoshenRead;
    this.localFanjianPostIntent = options.localFanjianPostIntent;
    this.isLocalFanjianClockReady = options.isLocalFanjianClockReady;
    this.retainLocalFanjianResult = options.retainLocalFanjianResult;
    this.canWaitForLocalFanjianRead = options.canWaitForLocalFanjianRead;
    this.allowLegacyFanjianRead = options.allowLegacyFanjianRead;
    this.localJianxiongPostIntent = options.localJianxiongPostIntent;
    this.retainLocalJianxiongResult = options.retainLocalJianxiongResult;
    this.canRefreshLocalDyingFromPost = options.canRefreshLocalDyingFromPost;
    this.canRefreshLocalGuoJiaFromPost = options.canRefreshLocalGuoJiaFromPost;
    this.canRefreshLocalGuoJiaLegacyFromPost = options.canRefreshLocalGuoJiaLegacyFromPost;
    this.validateLocalTriumphantResult = options.validateLocalTriumphantResult;
    this.canRefreshLocalTriumphantFromPost = options.canRefreshLocalTriumphantFromPost;
    this.isLocalRendePostIntent = options.isLocalRendePostIntent;
    this.isLocalRendeRecipientRead = options.isLocalRendeRecipientRead;
    this.canRefreshLocalRendeFromPost = options.canRefreshLocalRendeFromPost;
    this.validateLocalRendeResult = options.validateLocalRendeResult;
    this.isLocalDauntlessPostIntent = options.isLocalDauntlessPostIntent;
    this.canRefreshLocalDauntlessFromPost = options.canRefreshLocalDauntlessFromPost;
    this.canWaitForLocalDauntlessRead = options.canWaitForLocalDauntlessRead;
    this.validateLocalDauntlessResult = options.validateLocalDauntlessResult;
    this.isLocalZhihengPostIntent = options.isLocalZhihengPostIntent;
    this.canRefreshLocalZhihengFromPost = options.canRefreshLocalZhihengFromPost;
    this.validateLocalZhihengResult = options.validateLocalZhihengResult;
    this.isLocalBetrothmentPostIntent = options.isLocalBetrothmentPostIntent;
    this.canRefreshLocalBetrothmentFromPost = options.canRefreshLocalBetrothmentFromPost;
    this.canWaitForLocalBetrothmentRead = options.canWaitForLocalBetrothmentRead;
    this.validateLocalBetrothmentResult = options.validateLocalBetrothmentResult;
    this.validateLocalSelfSacrificeResult = options.validateLocalSelfSacrificeResult;
    this.canWaitForLocalSelfSacrificeRead = options.canWaitForLocalSelfSacrificeRead;
    this.canRefreshLocalSelfSacrificeFromPost = options.canRefreshLocalSelfSacrificeFromPost;
    this.isLocalProdigalHealerSelection = options.isLocalProdigalHealerSelection;
    this.validateLocalProdigalHealerResult = options.validateLocalProdigalHealerResult;
    this.canWaitForLocalProdigalHealerRead = options.canWaitForLocalProdigalHealerRead;
    this.canRefreshLocalProdigalHealerFromPost = options.canRefreshLocalProdigalHealerFromPost;
    this.validateLocalCommittedLossResult = options.validateLocalCommittedLossResult;
    this.canRefreshLocalCommittedLossFromPost = options.canRefreshLocalCommittedLossFromPost;
    this.canRefreshLocalRetaliationFromPost = options.canRefreshLocalRetaliationFromPost;
    this.canRefreshLocalStargazingFromPost = options.canRefreshLocalStargazingFromPost;
    this.canRefreshLocalLightningFromPost = options.canRefreshLocalLightningFromPost;
    this.canRefreshLocalCavalryFromPost = options.canRefreshLocalCavalryFromPost;
    this.canRefreshLocalEightTrigramsFromPost = options.canRefreshLocalEightTrigramsFromPost;
    this.canRefreshLocalEquipmentFromPost = options.canRefreshLocalEquipmentFromPost;
    this.canRefreshLocalTargetHandFromPost = options.canRefreshLocalTargetHandFromPost;
    this.canRefreshLocalTargetPublicFromPost = options.canRefreshLocalTargetPublicFromPost;
    this.canRefreshLocalBorrowedSwordFromPost = options.canRefreshLocalBorrowedSwordFromPost;
    this.canRefreshLocalGreenDragonFromPost = options.canRefreshLocalGreenDragonFromPost;
    this.canRefreshLocalYinYangFromPost = options.canRefreshLocalYinYangFromPost;
    this.canWaitForLocalEquipmentRead = options.canWaitForLocalEquipmentRead;
    this.canRefreshLocalAxeFromPost = options.canRefreshLocalAxeFromPost;
    this.canWaitForLocalCavalryRead = options.canWaitForLocalCavalryRead;
    this.canWaitForLocalAxeRead = options.canWaitForLocalAxeRead;
    this.allowLegacyDrawTwoRead = options.allowLegacyDrawTwoRead;
    this.allowLegacyEightTrigramsRead = options.allowLegacyEightTrigramsRead;
    this.allowLegacyHarvestRead = options.allowLegacyHarvestRead;
    this.allowLegacyOathRead = options.allowLegacyOathRead;
    this.allowLegacyDyingRead = options.allowLegacyDyingRead;
    this.allowLegacyOrdinaryDiscardRead = options.allowLegacyOrdinaryDiscardRead;
    this.allowLegacyComposureRead = options.allowLegacyComposureRead;
    this.allowLegacyGanglieRead = options.allowLegacyGanglieRead;
    this.allowLegacyTargetPublicRead = options.allowLegacyTargetPublicRead;
    this.allowLegacyRetaliationRead = options.allowLegacyRetaliationRead;
    this.allowLegacyBorrowedSwordRead = options.allowLegacyBorrowedSwordRead;
    this.allowLegacyDeflectionRead = options.allowLegacyDeflectionRead;
    this.setTimer = options.setTimer ?? ((handler, timeout, ...args) => globalThis.setTimeout(handler, timeout, ...args));
    this.clearTimer = options.clearTimer ?? ((timer) => globalThis.clearTimeout(timer));
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  setCallbacks(callbacks: RoomCommandGatewayCallbacks<TRoom>): void {
    this.callbacks = callbacks;
  }

  private readMode(room?: TRoom | null): RoomReadCapability | undefined {
    const mode = typeof this.readCapability === "function" ? this.readCapability(room) : this.readCapability;
    if (mode === "local-coherent" && this.legacyLocalReadEpoch === this.session?.epoch) return undefined;
    if (mode) return mode;
    const result = this.coherentResult;
    if (result && this.session?.epoch === result.epoch && this.session.instance === result.instance
      && (!room || room.status === "playing" && room.code === this.session.code
        && room.meId === this.session.viewerId && room.actionRevision === result.revision)) return "local-coherent";
    return undefined;
  }

  get hasLocalCoherentResult(): boolean {
    return Boolean(this.coherentResult && this.session?.epoch === this.coherentResult.epoch
      && this.session.instance === this.coherentResult.instance);
  }

  setReadVisibility(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    this.visibilityGeneration += 1;
    this.clearReadValidation();
  }

  private clearReadValidation(): void {
    this.validator = null;
    if (this.readMode() === "v1" || this.session?.instance) this.callbacks.onClock?.(null);
  }

  private readScope(capture: Capture, viewerId: string): RoomReadScope {
    return {
      roomCode: capture.code,
      effectiveViewerId: viewerId,
      instance: capture.instance,
      epoch: capture.epoch,
      generation: capture.generation,
      // activateSession assigns a new epoch on every credential change.
      sessionIdentity: String(capture.epoch),
    };
  }

  get view(): RoomSessionView {
    const session = this.session;
    return session
      ? Object.freeze({ roomCode: session.code, viewerId: session.viewerId, epoch: session.epoch, active: Boolean(session.token), instance: session.instance })
      : emptyView(this.epoch);
  }

  get stale(): boolean {
    return this.pollRecovery.stale || this.needsFreshSync;
  }

  retryDelay(hidden: boolean): number {
    return this.pollRecovery.retryDelay(hidden);
  }

  canSendRoomCommand(): boolean {
    const session = this.session;
    return Boolean(session?.token) && (!this.stale || Boolean(this.writesByRoom.get(session!.code)?.size));
  }

  isLocalTargetPublicTransportReady(room: TRoom | null, view: RoomSessionView): boolean {
    if (!room || !this.allowLegacyTargetPublicRead?.(room) || this.readMode(room) !== "local-coherent") return true;
    const session = this.session;
    return Boolean(session?.token && session.instance && view.active && view.instance === session.instance
      && view.epoch === session.epoch && view.roomCode === session.code && room.code === session.code
      && view.viewerId === session.viewerId && room.meId === session.viewerId);
  }

  private get storageApi() {
    try { return this.storage(); } catch { return null; }
  }

  private readSavedSession(): SavedRoomSession | null {
    let saved: string | null = null;
    try { saved = this.storageApi?.getItem(SESSION_STORAGE_KEY) ?? null; } catch { return null; }
    if (!saved) return null;
    try {
      const value = JSON.parse(saved) as Partial<SavedRoomSession>;
      if (!value || typeof value !== "object" || !SESSION_CODE.test(value.code ?? "") || typeof value.token !== "string" || !value.token) {
        throw new Error("invalid saved session");
      }
      return { code: value.code!, token: value.token, ...(typeof value.name === "string" ? { name: value.name } : {}) };
    } catch {
      this.clearSavedSession();
      return null;
    }
  }

  private saveSession(name: string): void {
    const session = this.session;
    if (!session?.token || !SESSION_CODE.test(session.code)) return;
    try { this.storageApi?.setItem(SESSION_STORAGE_KEY, JSON.stringify({ code: session.code, token: session.token, name })); } catch { /* Storage is optional; the in-memory session remains usable. */ }
  }

  private clearSavedSession(): void {
    try { this.storageApi?.removeItem(SESSION_STORAGE_KEY); } catch { /* A blocked storage API must not prevent session retirement. */ }
  }

  private identityKey(session: Pick<Session, "code" | "viewerId" | "epoch">): string {
    return JSON.stringify([session.code, session.viewerId ?? "", session.epoch]);
  }

  private requestKey(capture: Pick<Capture, "code" | "viewerId" | "epoch" | "generation">): string {
    return JSON.stringify([capture.code, capture.viewerId ?? "", capture.epoch, capture.generation]);
  }

  private capture(): Capture | null {
    return this.session ? { ...this.session, generation: this.generation, dispatchedAt: this.now() } : null;
  }

  private isCurrent(capture: Capture): boolean {
    return this.matchesSession(capture) && this.generation === capture.generation;
  }

  private matchesSession(capture: Capture): boolean {
    const current = this.session;
    return Boolean(current && current.epoch === capture.epoch && current.code === capture.code
      && current.viewerId === capture.viewerId && current.token === capture.token && current.instance === capture.instance);
  }

  private abortReads(retain?: ReadFlight<TRoom>): void {
    const aborted = new Set<ReadFlight<TRoom>>();
    for (const [key, flight] of [...this.reads]) {
      if (flight === retain || this.reads.get(key) !== flight) continue;
      this.reads.delete(key);
      this.pollRecovery.end(key);
      aborted.add(flight);
    }
    for (const flight of aborted) flight.controller.abort();
  }

  private bindInstance(capture: Capture, instance: string, flight: ReadFlight<TRoom>): Capture {
    const previous = this.view;
    this.epoch += 1;
    this.generation = 0;
    this.session = { code: capture.code, token: capture.token, viewerId: capture.viewerId, epoch: this.epoch, instance };
    this.coherentResult = null;
    this.legacyLocalReadEpoch = null;
    const current = { ...this.session, generation: this.generation, dispatchedAt: capture.dispatchedAt };
    // Synchronous session and Store listeners can reenter refresh under the new epoch.
    flight.transitionKey = this.requestKey(current);
    this.reads.set(flight.transitionKey, flight);
    this.validator = null;
    this.needsFreshSync = true;
    this.pollRecovery.reset();
    this.busyOwner = null;
    this.abortReads(flight);
    const canNotify = () => this.isCurrent(current) && !flight.controller.signal.aborted;
    if (canNotify()) this.callbacks.onSessionChange?.(this.view, previous);
    if (canNotify()) this.callbacks.onClock?.(null);
    if (canNotify()) this.callbacks.onBusy?.(false, null);
    return current;
  }

  private get activeTransitionRead(): ReadFlight<TRoom> | null {
    if (!this.session) return null;
    const key = this.requestKey({ ...this.session, generation: this.generation });
    const flight = this.reads.get(key);
    return flight?.transitionKey === key ? flight : null;
  }

  private activateSession(code: string, token: string, viewerId: string | null, retireInstance = false): Session {
    const previousSession = this.session;
    if (!retireInstance && previousSession && previousSession.code === code && previousSession.token === token && previousSession.viewerId === viewerId) return previousSession;
    const previous = this.view;
    this.abortReads();
    this.epoch += 1;
    this.generation = 0;
    this.session = { code, token, viewerId, epoch: this.epoch, instance: null };
    this.coherentResult = null;
    this.axeReadIntent = null;
    this.targetPublicReadIntent = null;
    this.borrowedSwordReadIntent = null;
    this.deflectionReadIntent = null;
    this.composureReadIntent = null;
    this.ganglieReadIntent = null;
    this.luoshenReadIntent = null;
    this.fanjianReadIntent = null;
    this.jianxiongReadIntent = null;
    this.legacyLocalReadEpoch = null;
    this.validator = null;
    this.needsFreshSync = Boolean(token);
    this.pollRecovery.reset();
    if (previousSession?.code !== code) this.testController = false;
    this.busyOwner = null;
    this.callbacks.onSessionChange?.(this.view, previous);
    if (this.readMode() === "v1" || previous.instance) this.callbacks.onClock?.(null);
    this.callbacks.onBusy?.(false, null);
    return this.session;
  }

  private bindViewer(capture: Capture, viewerId: string, token = capture.token): Capture | null {
    if (!this.isCurrent(capture)) return null;
    this.activateSession(capture.code, token, viewerId);
    return this.capture();
  }

  async restoreSavedSession(): Promise<TRoom | false> {
    const saved = this.readSavedSession();
    if (!saved) return false;
    this.callbacks.onSavedName?.(saved.name ?? "");
    this.callbacks.trace?.("saved-game-session-restored", { automaticRecording: true });
    this.activateSession(saved.code, saved.token, null);
    return this.refresh({ forceFresh: true, reason: "restore" });
  }

  async refresh(options: { viewerId?: string | null; forceFresh?: boolean; reason?: string } = {}): Promise<TRoom | false> {
    let session = this.session;
    if (!session?.token) return false;
    if (Object.prototype.hasOwnProperty.call(options, "viewerId") && options.viewerId !== session.viewerId) {
      session = this.activateSession(session.code, session.token, options.viewerId ?? null);
    }

    const transition = this.activeTransitionRead;
    if (transition) return transition.promise;
    const identity = this.identityKey(session);
    const queuedRead = this.postDrainReads.get(identity);
    if (queuedRead) return queuedRead;

    if (options.forceFresh) {
      const currentCapture = this.capture();
      if (!currentCapture) return false;
      const currentRequestKey = this.requestKey(currentCapture);
      const existingForcedRead = this.forcedReads.get(currentRequestKey);
      if (existingForcedRead) return existingForcedRead;
      this.generation += 1;
      this.needsFreshSync = true;
      this.abortReads();
      this.clearReadValidation();
      const capture = this.capture();
      if (!capture) return false;
      const requestKey = this.requestKey(capture);
      this.pollRecovery.activate(requestKey);
      const activeWrites = this.writesByRoom.get(capture.code);
      let pending: Promise<TRoom | false>;
      if (activeWrites?.size) {
        this.needsFreshSync = true;
        pending = this.queueReadAfterWrites(capture, identity, options.reason ?? "fresh-read");
      } else {
        pending = this.dispatchRead(capture, options.reason ?? "fresh-read", true);
      }
      this.forcedReads.set(requestKey, pending);
      try { return await pending; }
      finally { if (this.forcedReads.get(requestKey) === pending) this.forcedReads.delete(requestKey); }
    }
    const capture = this.capture();
    if (!capture) return false;
    const requestKey = this.requestKey(capture);
    this.pollRecovery.activate(requestKey);

    const activeWrites = this.writesByRoom.get(capture.code);
    if (activeWrites?.size) {
      this.needsFreshSync = true;
      return this.queueReadAfterWrites(capture, identity, options.reason ?? "poll");
    }
    return this.dispatchRead(capture, options.reason ?? "poll", false);
  }

  private queueReadAfterWrites(capture: Capture, identity: string, reason: string): Promise<TRoom | false> {
    const pending = this.waitForWritesThenRead(capture, reason).finally(() => {
      if (this.postDrainReads.get(identity) === pending) this.postDrainReads.delete(identity);
    });
    this.postDrainReads.set(identity, pending);
    return pending;
  }

  private async waitForWritesThenRead(capture: Capture, reason: string): Promise<TRoom | false> {
    while (this.matchesSession(capture)) {
      const writes = this.writesByRoom.get(capture.code);
      if (!writes?.size) {
        const current = this.capture();
        return current ? this.dispatchRead(current, reason, true) : false;
      }
      await Promise.all([...writes.keys()].map((id) => this.waitForWrite(capture.code, id)));
    }
    return false;
  }

  private readonly writeWaiters = new Map<string, Array<() => void>>();

  private waitForWrite(roomCode: string, id: number): Promise<void> {
    if (!this.writesByRoom.get(roomCode)?.has(id)) return Promise.resolve();
    const key = `${roomCode}:${id}`;
    return new Promise((resolve) => {
      const waiters = this.writeWaiters.get(key) ?? [];
      waiters.push(resolve);
      this.writeWaiters.set(key, waiters);
    });
  }

  private async dispatchRead(capture: Capture, reason: string, fresh: boolean): Promise<TRoom | false> {
    if (!this.isCurrent(capture) || !capture.token) return false;
    const key = this.requestKey(capture);
    const existing = this.reads.get(key);
    if (existing) return existing.promise;
    if (!this.pollRecovery.begin(key)) return false;

    const controller = new AbortController();
    let resolveFlight!: (value: TRoom | false) => void;
    let rejectFlight!: (reason?: unknown) => void;
    const promise = new Promise<TRoom | false>((resolve, reject) => {
      resolveFlight = resolve;
      rejectFlight = reject;
    });
    const flight = { controller, promise, fresh };
    this.reads.set(key, flight);
    void this.performRead(capture, key, reason, flight).then(resolveFlight, rejectFlight);
    return promise;
  }

  private async performRead(capture: Capture, key: string, reason: string, flight: ReadFlight<TRoom>): Promise<TRoom | false> {
    const { controller, fresh } = flight;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const traceId = this.callbacks.readTraceId
      ? this.callbacks.readTraceId()
      : this.callbacks.traceId?.() ?? null;
    try {
      if (traceId && this.isCurrent(capture)) {
        this.clearReadValidation();
        this.callbacks.trace?.("room-poll-request", { traceId, reason });
      }
      const query = new URLSearchParams({ code: capture.code, token: capture.token });
      if (capture.viewerId) query.set("testViewerId", capture.viewerId);
      if (traceId) query.set("uxTraceId", traceId);
      timeout = this.setTimer(() => controller.abort(new DOMException("Room request timed out", "TimeoutError")), this.timeoutMs);
      let mode = this.readMode();
      let scope = mode && !traceId && capture.viewerId ? this.readScope(capture, capture.viewerId) : null;
      const visibilityGeneration = this.visibilityGeneration;
      const isCurrentRead = () => this.isCurrent(capture) && (!scope || visibilityGeneration === this.visibilityGeneration);
      // Recovery stays inside the current flight, with the same abort and write barriers.
      for (const fallbackAlreadyUsed of [false, true]) {
        if (!isCurrentRead()) return false;
        const sentTag = scope && mode === "v1" && !fresh && !fallbackAlreadyUsed ? this.validator?.tag ?? null : null;
        const init: RequestInit = { cache: "no-store", signal: controller.signal };
        if (scope) init.headers = {
          "X-WTK-Read-Mode": "v1",
          ...(sentTag ? { "If-None-Match": `W/"${sentTag.opaque}"` } : {}),
        };
        const sent = scope ? this.monotonicNow() : 0;
        const response = await this.fetcher(`/api/rooms?${query.toString()}`, init);
        const received = scope ? this.monotonicNow() : 0;
        if (!isCurrentRead()) return false;
        if (controller.signal.aborted) throw new RoomGetError("temporary");
        if (traceId) {
          const status = response.status;
          this.callbacks.trace?.("room-poll-response", { traceId, status, ok: status >= 200 && status < 300 });
        }
        // A full untagged 200 can prove a new instance. U1 still checks the
        // current capture and grant, and every conditional response stays bound.
        const candidateScope = scope && !sentTag && response.status === 200 ? { ...scope, instance: null } : scope;
        const context: RoomReadResponseContext = candidateScope ? {
          kind: "negotiated",
          decision: () => ({
            captured: candidateScope,
            current: isCurrentRead() ? candidateScope : null,
            retired: !isCurrentRead() || controller.signal.aborted,
            activeWriteConflict: Boolean(this.writesByRoom.get(capture.code)?.size),
            sentTag,
            accepted: sentTag ? this.validator : null,
            fallbackAlreadyUsed,
            forceFresh: fresh,
            trace: false,
          }),
          validateBody: (body, serverNow) => {
            const room = this.normalize(body, serverNow);
            return room && typeof room.meId === "string"
              ? { kind: "valid", normalizedBody: room, roomCode: room.code, effectiveViewerId: room.meId }
              : { kind: "invalid", reason: "not-normalized" };
          },
        } : { kind: "legacy" };
        const interpreted = await interpretRoomReadResponse(response, context);
        if (!isCurrentRead()) return false;
        if (controller.signal.aborted) throw new RoomGetError("temporary");

        switch (interpreted.kind) {
          case "ignore-stale":
            return false;
          case "legacy-error":
            throw interpreted.error;
          case "temporary-error":
            if (interpreted.reason === "instance-mismatch") this.clearReadValidation();
            else this.validator = null;
            throw new RoomGetError("temporary", interpreted.status);
          case "request-unconditional-fallback":
            if (interpreted.reason === "instance-mismatch") this.clearReadValidation();
            else this.validator = null;
            continue;
          case "candidate-body":
          case "reuse-accepted-body": {
            if (!scope) return false;
            const { instance, tag, serverNow } = interpreted;
            const room = interpreted.body as TRoom;
            if (this.coherentResult && instance !== this.coherentResult.instance) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-instance-changed" });
            }
            const roomMode = this.readMode(room);
            if (mode === "local-coherent" && !roomMode && interpreted.kind === "candidate-body"
              && capture.instance === instance && (this.canWaitForLocalEquipmentRead?.(room, this.view) || this.canWaitForLocalAxeRead?.(room, this.view)
                || this.canWaitForLocalCavalryRead?.(room, this.view) || this.canWaitForLocalLuoshenRead?.(room, this.view) || this.canWaitForLocalFanjianRead?.(room, this.view) || this.canWaitForLocalSelfSacrificeRead?.(room, this.view)
                || this.canWaitForLocalDauntlessRead?.(room, this.view)
                || this.canWaitForLocalBetrothmentRead?.(room, this.view)
                || this.canWaitForLocalProdigalHealerRead?.(room, this.view))) {
              // The protected server checkpoint is still running. Keep the current
              // scope and let the existing poll recovery obtain the settled proof.
              if (fresh && reason === "post-write-barrier") {
                this.equipmentResolvingRead = { epoch: capture.epoch, viewerId: capture.viewerId, instance, generation: capture.generation };
              }
              this.needsFreshSync = true;
              return false;
            }
            const committedLossResult = mode === "local-coherent" && interpreted.kind === "candidate-body"
              && capture.instance === instance ? this.validateLocalCommittedLossResult?.(room, this.view) ?? null : null;
            const triumphantResult = mode === "local-coherent" && interpreted.kind === "candidate-body"
              && capture.instance === instance ? this.validateLocalTriumphantResult?.(room, this.view) ?? null : null;
            const rendeResult = mode === "local-coherent" && interpreted.kind === "candidate-body"
              && capture.instance === instance ? this.validateLocalRendeResult?.(room, this.view) ?? null : null;
            if (rendeResult === false) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const selfSacrificeResult = mode === "local-coherent" && interpreted.kind === "candidate-body"
              && capture.instance === instance ? this.validateLocalSelfSacrificeResult?.(room, this.view) ?? null : null;
            const dauntlessResult = mode === "local-coherent" && interpreted.kind === "candidate-body"
              && capture.instance === instance ? this.validateLocalDauntlessResult?.(room, this.view) ?? null : null;
            const zhihengResult = mode === "local-coherent" && interpreted.kind === "candidate-body"
              && capture.instance === instance ? this.validateLocalZhihengResult?.(room, this.view) ?? null : null;
            const betrothmentResult = mode === "local-coherent" && interpreted.kind === "candidate-body"
              && capture.instance === instance ? this.validateLocalBetrothmentResult?.(room, this.view) ?? null : null;
            const prodigalHealerResult = mode === "local-coherent" && interpreted.kind === "candidate-body"
              && capture.instance === instance ? this.validateLocalProdigalHealerResult?.(room, this.view) ?? null : null;
            if (committedLossResult === false || triumphantResult === false || selfSacrificeResult === false || dauntlessResult === false || zhihengResult === false || betrothmentResult === false || prodigalHealerResult === false) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const axeIntent = this.axeReadIntent;
            const publicTargetIntent = this.targetPublicReadIntent;
            const scopedPublicTarget = publicTargetIntent && publicTargetIntent.epoch === capture.epoch
              && publicTargetIntent.instance === instance && publicTargetIntent.viewerId === capture.viewerId;
            const acceptedPublicTarget = Boolean(scopedPublicTarget && interpreted.kind === "candidate-body"
              && room.status === "playing" && room.actionRevision
              && this.retainLocalTargetPublicResult?.(room, this.view, publicTargetIntent.intent, publicTargetIntent.revision));
            if (mode === "local-coherent" && scopedPublicTarget && !acceptedPublicTarget) {
              // The projection has no authoritative pending identity for this
              // selection. Retire the intent and reauthorize a fresh read.
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const swordIntent = this.borrowedSwordReadIntent;
            const swordResult = Boolean(swordIntent && interpreted.kind === "candidate-body"
              && swordIntent.epoch === capture.epoch && swordIntent.instance === instance
              && swordIntent.viewerId === capture.viewerId
              && this.retainLocalBorrowedSwordResult?.(room, this.view, swordIntent.intent, swordIntent.revision));
            if (swordIntent && !swordResult) {
              // An unproven result cannot publish under the old instance. Retire
              // it and use the existing unconditional authorized recovery.
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const deflectionIntent = this.deflectionReadIntent;
            const deflectionResult = Boolean(deflectionIntent && interpreted.kind === "candidate-body"
              && deflectionIntent.epoch === capture.epoch && deflectionIntent.instance === instance
              && deflectionIntent.viewerId === capture.viewerId
              && this.retainLocalDeflectionResult?.(room, this.view, deflectionIntent.intent, deflectionIntent.revision));
            if (deflectionIntent && !deflectionResult) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const composureIntent = this.composureReadIntent;
            const checkedComposureResult = composureIntent && interpreted.kind === "candidate-body"
              && composureIntent.epoch === capture.epoch && composureIntent.instance === instance
              && composureIntent.viewerId === capture.viewerId
              ? this.retainLocalComposureResult?.(composureIntent.room, room, this.view, composureIntent.intent) ?? null : null;
            // An applied offer may pass through one resolving projection. Keep
            // its original scope until the next turn is proven by a fresh read.
            const composureResult = checkedComposureResult === "continuing"
              && (!composureIntent || composureIntent.intent !== "apply" || composureIntent.continued
                || !("phase" in room) || room.phase !== "resolving") ? null : checkedComposureResult;
            if (composureIntent && !composureResult) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const jianxiongIntent = this.jianxiongReadIntent;
            const jianxiongResult = Boolean(jianxiongIntent && interpreted.kind === "candidate-body"
              && jianxiongIntent.epoch === capture.epoch && jianxiongIntent.instance === instance
              && jianxiongIntent.viewerId === capture.viewerId
              && this.retainLocalJianxiongResult?.(jianxiongIntent.room, room, this.view, jianxiongIntent.intent));
            if (jianxiongIntent && !jianxiongResult) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const ganglieIntent = this.ganglieReadIntent;
            const ganglieResult = Boolean(ganglieIntent && interpreted.kind === "candidate-body"
              && ganglieIntent.epoch === capture.epoch && ganglieIntent.instance === instance
              && ganglieIntent.viewerId === capture.viewerId
              && this.retainLocalGanglieResult?.(ganglieIntent.room, room, this.view, ganglieIntent.intent));
            if (ganglieIntent && !ganglieResult) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const luoshenIntent = this.luoshenReadIntent;
            const luoshenResult = Boolean(luoshenIntent && interpreted.kind === "candidate-body"
              && luoshenIntent.epoch === capture.epoch && luoshenIntent.instance === instance
              && luoshenIntent.viewerId === capture.viewerId
              && this.retainLocalLuoshenResult?.(luoshenIntent.room, room, this.view, luoshenIntent.intent));
            if (luoshenIntent && !luoshenResult) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const fanjianIntent = this.fanjianReadIntent;
            const fanjianResult = Boolean(fanjianIntent && interpreted.kind === "candidate-body"
              && fanjianIntent.epoch === capture.epoch && fanjianIntent.instance === instance
              && fanjianIntent.viewerId === capture.viewerId
              && this.retainLocalFanjianResult?.(fanjianIntent.room, room, this.view, fanjianIntent.intent));
            if (fanjianIntent && !fanjianResult) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const retainResult = mode === "local-coherent" && !roomMode && interpreted.kind === "candidate-body"
              && capture.instance === instance
              && room.status === "playing" && typeof room.actionRevision === "string" && Boolean(room.actionRevision)
              && Boolean(committedLossResult || triumphantResult || selfSacrificeResult || dauntlessResult || zhihengResult || betrothmentResult || rendeResult || prodigalHealerResult || swordResult || deflectionResult || composureResult || ganglieResult || luoshenResult || fanjianResult || jianxiongResult || this.retainLocalCoherentResult?.(room, this.view) || (axeIntent
                && axeIntent.epoch === capture.epoch && axeIntent.instance === instance && axeIntent.viewerId === capture.viewerId
                && this.retainLocalAxeResult?.(room, this.view, axeIntent.intent, axeIntent.revision)) || acceptedPublicTarget);
            if (mode === "local-coherent" && !roomMode && !retainResult) {
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            const clock = sampleRoomClock({
              epoch: capture.epoch, generation: capture.generation, instance, viewerId: scope.effectiveViewerId,
            }, serverNow, sent, received);
            if (!clock || !estimateRoomClock(clock, this.monotonicNow(), true)) {
              this.validator = null;
              if (!fallbackAlreadyUsed) continue;
              throw new RoomGetError("temporary", response.status);
            }
            let acceptedCapture = capture;
            if (interpreted.kind === "candidate-body") {
              if (instance !== capture.instance) acceptedCapture = this.bindInstance(capture, instance, flight);
              const result = retainResult
                ? { epoch: acceptedCapture.epoch, instance, revision: room.actionRevision! } : null;
              if (result) this.coherentResult = result;
              else if (this.coherentResult && room.actionRevision !== this.coherentResult.revision) this.coherentResult = null;
              const canPublish = () => this.isCurrent(acceptedCapture)
                && visibilityGeneration === this.visibilityGeneration && !controller.signal.aborted;
              if (!canPublish()) return false;
              if (!this.callbacks.onRoom?.(room, "poll", this.view)) {
                if (result && this.coherentResult === result) this.coherentResult = null;
                if (canPublish()) {
                  this.needsFreshSync = true;
                  this.clearReadValidation();
                }
                return false;
              }
              if (!canPublish()) return false;
              if (retainResult && this.axeReadIntent === axeIntent) this.axeReadIntent = null;
              if (acceptedPublicTarget && this.targetPublicReadIntent === publicTargetIntent) this.targetPublicReadIntent = null;
              if (swordResult && this.borrowedSwordReadIntent === swordIntent) this.borrowedSwordReadIntent = null;
              if (deflectionResult && this.deflectionReadIntent === deflectionIntent) this.deflectionReadIntent = null;
              if (composureResult && composureIntent && this.composureReadIntent === composureIntent) {
                this.composureReadIntent = composureResult === "continuing" ? { ...composureIntent, continued: true } : null;
              }
              if (ganglieResult && this.ganglieReadIntent === ganglieIntent) this.ganglieReadIntent = null;
              if (luoshenResult && this.luoshenReadIntent === luoshenIntent) this.luoshenReadIntent = null;
              if (fanjianResult && this.fanjianReadIntent === fanjianIntent) this.fanjianReadIntent = null;
              if (jianxiongResult && this.jianxiongReadIntent === jianxiongIntent) this.jianxiongReadIntent = null;
              this.testController = Boolean(room.isTestController);
              this.validator = roomMode === "v1"
                ? { mode: "v1", tag, instance, scope: this.readScope(acceptedCapture, scope.effectiveViewerId), body: room }
                : null;
            }
            if (this.visible) {
              const acceptedClock = acceptedCapture === capture ? clock : Object.freeze({
                ...clock, epoch: acceptedCapture.epoch, generation: acceptedCapture.generation,
              });
              this.callbacks.onClock?.(acceptedClock);
            }
            return this.completeRead(acceptedCapture, room, response.status);
          }
          case "legacy-body": {
            const raw = interpreted.body;
            let payload = raw;
            let diagnostic: Record<string, unknown> | null = null;
            if (traceId && raw && typeof raw === "object" && !Array.isArray(raw)) {
              const value = raw as { room?: unknown; attackDodgeUxTrace?: Record<string, unknown> };
              if (value.attackDodgeUxTrace) {
                diagnostic = value.attackDodgeUxTrace;
                payload = value.room ?? raw;
              }
            }
            const room = this.normalize(payload);
            // A recipient's authorized legacy body is only a hint. Re-read the
            // same viewer with v1 before publishing a proven two-card receipt.
            if (!fallbackAlreadyUsed && !mode && !traceId && !capture.instance && capture.viewerId
              && response.status === 200 && room?.code === capture.code && room.meId === capture.viewerId
              && this.isLocalRendeRecipientRead?.(room)) {
              mode = "local-coherent";
              scope = this.readScope(capture, capture.viewerId);
              continue;
            }
            // An unbound local probe can reach a legacy room. Its
            // authenticated body remains usable without a negotiated clock.
            if (scope && mode === "local-coherent" && !capture.instance && response.status === 200
              && room?.code === capture.code && room.meId === capture.viewerId
              && (this.allowLegacyDrawTwoRead?.(room) || this.allowLegacyEightTrigramsRead?.(room)
                || this.allowLegacyHarvestRead?.(room) || this.allowLegacyOathRead?.(room) || this.allowLegacyDyingRead?.(room)
                || this.allowLegacyOrdinaryDiscardRead?.(room) || this.allowLegacyTargetPublicRead?.(room) || this.allowLegacyRetaliationRead?.(room)
                || this.allowLegacyBorrowedSwordRead?.(room) || this.allowLegacyDeflectionRead?.(room) || this.allowLegacyComposureRead?.(room)
                || this.allowLegacyGanglieRead?.(room) || this.allowLegacyLuoshenRead?.(room) || this.allowLegacyFanjianRead?.(room))) {
              this.legacyLocalReadEpoch = capture.epoch;
              return await this.publishLegacyRead(capture, room, response.status, diagnostic);
            }
            if (scope && mode === "local-coherent" && this.readMode(room) === "local-coherent") {
              this.validator = null;
              throw new RoomGetError("temporary", response.status);
            }
            if (capture.instance && !traceId && capture.viewerId && response.status === 200 && room?.code === capture.code
              && room.meId === capture.viewerId && this.readMode(room) !== "v1") {
              // A noneligible response is only a retirement hint. Reauthorize a
              // new, unconditional read before publishing any replacement Room.
              this.activateSession(capture.code, capture.token, capture.viewerId, true);
              return await this.refresh({ forceFresh: true, reason: "read-mode-retired" });
            }
            if (scope && !sentTag && response.status === 200 && room?.code === capture.code && room.meId === null) {
              throw new RoomGetError("invalid-session", response.status);
            }
            if (capture.instance || scope && (!room || room.code !== capture.code || room.meId !== capture.viewerId)) {
              this.validator = null;
              if (scope && !fallbackAlreadyUsed) continue;
              throw new RoomGetError("temporary", response.status);
            }
            return await this.publishLegacyRead(capture, room, response.status, diagnostic);
          }
        }
      }
      return false;
    } catch (cause) {
      if (!this.isCurrent(capture)) return false;
      if (controller.signal.aborted) this.validator = null;
      const failure = cause instanceof RoomGetError ? cause.category : "temporary";
      const category = failure === "unavailable-viewer" && capture.instance !== null ? "invalid-session" : failure;
      this.callbacks.trace?.("room-poll-failure", { category, status: cause instanceof RoomGetError ? cause.status : null });
      if (category === "missing-room" || category === "invalid-session") {
        this.callbacks.trace?.("game-session-retired", { category, status: cause instanceof RoomGetError ? cause.status : null });
        this.retire(category, true);
        return false;
      }
      if (category === "unavailable-viewer" && this.testController && capture.viewerId) {
        this.callbacks.trace?.("test-viewer-unavailable", { selected: true });
        this.activateSession(capture.code, capture.token, null);
        return await this.refresh({ forceFresh: true, reason: "test-viewer-safe-fallback" });
      }
      this.pollRecovery.fail(key);
      this.needsFreshSync = true;
      this.callbacks.onConnection?.(true);
      return false;
    } finally {
      if (timeout !== null) this.clearTimer(timeout);
      if (this.reads.get(key) === flight) {
        this.pollRecovery.end(key);
        this.reads.delete(key);
      }
      if (flight.transitionKey && this.reads.get(flight.transitionKey) === flight) {
        this.reads.delete(flight.transitionKey);
      }
    }
  }

  private async publishLegacyRead(capture: Capture, room: TRoom | null, status: number, diagnostic: Record<string, unknown> | null) {
    if (!room?.meId) throw new RoomGetError("temporary", status);
    if (capture.viewerId && room.meId !== capture.viewerId) throw new RoomGetError("unavailable-viewer", status);
    if (!this.isCurrent(capture)) return false;
    this.testController = Boolean(room.isTestController);
    if (!capture.viewerId && room.isTestController && room.status !== "heroes") {
      const hostId = room.players?.find((player) => player.isHost)?.id;
      if (hostId && hostId !== room.meId) {
        if (!this.bindViewer(capture, hostId)) return false;
        return await this.refresh({ forceFresh: true, reason: "test-controller-host" });
      }
    }
    const accepted = capture.viewerId ? capture : this.bindViewer(capture, room.meId);
    if (!accepted || !this.isCurrent(accepted)) return false;
    if (diagnostic) this.callbacks.onServerDiagnostic?.(diagnostic, room, capture.token, "poll");
    if (!this.callbacks.onRoom?.(room, "poll", this.view)) {
      this.needsFreshSync = true;
      return false;
    }
    return this.completeRead(accepted, room, status);
  }

  private completeRead(capture: Capture, room: TRoom, status: number): TRoom | false {
    if (!this.isCurrent(capture)) return false;
    const wasStale = this.pollRecovery.stale;
    this.needsFreshSync = false;
    const key = this.requestKey(capture);
    this.pollRecovery.activate(key);
    this.pollRecovery.recover(key);
    if (wasStale) this.callbacks.trace?.("room-connection-recovered", { status });
    this.callbacks.onConnection?.(false);
    return room;
  }

  private activeWrites(roomCode: string): Map<number, WriteFlight> {
    let writes = this.writesByRoom.get(roomCode);
    if (!writes) {
      writes = new Map();
      this.writesByRoom.set(roomCode, writes);
    }
    return writes;
  }

  private finishWrite(write: WriteFlight): void {
    const writes = this.writesByRoom.get(write.roomCode);
    writes?.delete(write.id);
    const waitersKey = `${write.roomCode}:${write.id}`;
    for (const resolve of this.writeWaiters.get(waitersKey) ?? []) resolve();
    this.writeWaiters.delete(waitersKey);
    if (writes?.size === 0) this.writesByRoom.delete(write.roomCode);
  }

  private beginWrite(capture: Capture): WriteFlight {
    const writes = this.activeWrites(capture.code);
    const conflicted = writes.size > 0;
    if (conflicted) for (const existing of writes.values()) existing.conflicted = true;
    const write = { id: ++this.writeSequence, roomCode: capture.code, identityKey: this.identityKey(capture), generation: capture.generation, dispatchedAt: capture.dispatchedAt, conflicted };
    writes.set(write.id, write);
    return write;
  }

  private beginPostBarrier(capture: Capture): { capture: Capture; write: WriteFlight } {
    this.borrowedSwordReadIntent = null;
    this.deflectionReadIntent = null;
    this.composureReadIntent = null;
    this.ganglieReadIntent = null;
    this.luoshenReadIntent = null;
    this.fanjianReadIntent = null;
    this.jianxiongReadIntent = null;
    this.generation += 1;
    this.needsFreshSync = true;
    this.abortReads();
    const current = this.capture() ?? capture;
    const write = this.beginWrite(current);
    this.clearReadValidation();
    return { capture: current, write };
  }

  private endPostBarrier(capture: Capture, write: WriteFlight): void {
    if (this.isCurrent(capture)) this.generation += 1;
    this.finishWrite(write);
  }

  private async timeoutJson<T>(input: RequestInfo | URL, init: RequestInit = {}): Promise<{ response: Response; data: T }> {
    const controller = new AbortController();
    const priorSignal = init.signal;
    const timeout = this.setTimer(() => controller.abort(new DOMException("Room request timed out", "TimeoutError")), this.timeoutMs);
    const abortFromPrior = () => controller.abort(priorSignal?.reason);
    if (priorSignal?.aborted) abortFromPrior();
    else priorSignal?.addEventListener("abort", abortFromPrior, { once: true });
    try {
      const response = await this.fetcher(input, { ...init, signal: controller.signal });
      const data = await readJson<T>(response);
      return { response, data };
    }
    finally {
      this.clearTimer(timeout);
      priorSignal?.removeEventListener("abort", abortFromPrior);
    }
  }

  private async timeoutFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const priorSignal = init.signal;
    const timeout = this.setTimer(() => controller.abort(new DOMException("Room request timed out", "TimeoutError")), this.timeoutMs);
    const abortFromPrior = () => controller.abort(priorSignal?.reason);
    if (priorSignal?.aborted) abortFromPrior();
    else priorSignal?.addEventListener("abort", abortFromPrior, { once: true });
    try { return await this.fetcher(input, { ...init, signal: controller.signal }); }
    finally {
      this.clearTimer(timeout);
      priorSignal?.removeEventListener("abort", abortFromPrior);
    }
  }

  private async prepareJoin(code: string): Promise<"resumed" | "continue" | "stop"> {
    const saved = this.readSavedSession();
    if (!saved || saved.code !== code) return "continue";
    this.callbacks.onSavedName?.(saved.name ?? "");
    this.callbacks.trace?.("saved-game-session-restored", { automaticRecording: true });
    this.activateSession(saved.code, saved.token, null);
    const room = await this.refresh({ forceFresh: true, reason: "join-saved-session" });
    if (room) return "resumed";
    // An explicitly invalid saved session was retired and cleared. A temporary
    // outage keeps its credential private and blocks a second join mutation.
    return this.session?.code === code && this.session.token ? "stop" : "continue";
  }

  async downloadServerDiagnostics(): Promise<Blob> {
    let capture = this.capture();
    if (!capture?.token || !capture.code || this.activeTransitionRead) throw new Error("Join an authenticated game before downloading server diagnostics.");
    let write: WriteFlight | null = null;
    if (this.readMode() && capture.viewerId) ({ capture, write } = this.beginPostBarrier(capture));
    try {
      const response = await this.timeoutFetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "download_server_diagnostics", code: capture.code, token: capture.token }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(responseErrorMessage(payload) ?? "Server diagnostics could not be downloaded. Please try again.");
      }
      if (!this.isCurrent(capture)) throw new Error("The game session changed before the diagnostics download completed.");
      if (!response.headers.get("content-type")?.toLowerCase().includes("application/json")) {
        throw new Error("The game server returned an invalid diagnostics file.");
      }
      return await response.blob();
    } finally {
      if (write) this.endPostBarrier(capture, write);
    }
  }

  async command(input: RoomCommandInput<TRoom>): Promise<boolean> {
    if (this.activeTransitionRead) return false;
    const { action } = input;
    const extra = input.extra ?? {};
    const prodigalHealer = action === "trigger" && extra.providerId === "hua_tuo_prodigal_healer";
    let commandExtra = extra;
    if (prodigalHealer && "cardId" in extra) {
      if ("cardIds" in extra || typeof extra.cardId !== "string" || !extra.cardId) return false;
      const { cardId, ...rest } = extra;
      commandExtra = { ...rest, cardIds: [cardId] };
    }
    const bootstrap = action === "create" || action === "join";
    const background = action === "preview_harvest" || action === "heartbeat";
    const maintenance = action === "advance_timers";

    if (action === "join") {
      const resume = await this.prepareJoin(input.code);
      if (resume === "resumed") return true;
      if (resume === "stop") return false;
    }
    if (bootstrap) this.activateSession(action === "create" ? "" : input.code, "", null);

    let capture = this.capture();
    if (!capture || (!bootstrap && !capture.token)) return false;
    if (!bootstrap && this.stale && !this.writesByRoom.get(capture.code)?.size && action !== "heartbeat") return false;
    if ((!capture.instance || !this.isLocalComposureClockReady?.(this.view)) && input.room && this.readMode(input.room) === "local-coherent"
      && this.localComposurePostIntent?.(input.room, this.view, action, input.extra ?? {})) {
      // Bind or recover the current clock before the one submission. A changed revision cancels it.
      const previous = capture, revision = input.room.actionRevision;
      const fresh = await this.refresh({ forceFresh: true, reason: "composure-scope" });
      const bound = this.capture();
      if (!fresh || !bound || bound.code !== previous.code || bound.token !== previous.token
        || bound.viewerId !== previous.viewerId || fresh.code !== previous.code || fresh.meId !== previous.viewerId
        || fresh.actionRevision !== revision || !this.localComposurePostIntent?.(fresh, this.view, action, input.extra ?? {})
        || !bound.instance && this.readMode(fresh) === "local-coherent"
        || bound.instance && !this.isLocalComposureClockReady?.(this.view)) return false;
      input = { ...input, room: fresh };
      capture = bound;
    }
    if ((!capture.instance || !this.isLocalComposureClockReady?.(this.view)) && input.room
      && this.readMode(input.room) === "local-coherent"
      && this.localJianxiongPostIntent?.(input.room, this.view, action, input.extra ?? {})) {
      // Bind the selected viewer's clock before the single submission.
      await this.refresh({ forceFresh: true, reason: "jianxiong-scope" });
      return false;
    }
    if ((!capture.instance || !this.isLocalGanglieClockReady?.(this.view)) && input.room && this.readMode(input.room) === "local-coherent"
      && this.localGangliePostIntent?.(input.room, this.view, action, input.extra ?? {})) {
      const previous = capture, revision = input.room.actionRevision;
      const fresh = await this.refresh({ forceFresh: true, reason: "ganglie-scope" });
      const bound = this.capture();
      if (!fresh || !bound || bound.code !== previous.code || bound.token !== previous.token
        || bound.viewerId !== previous.viewerId || fresh.code !== previous.code || fresh.meId !== previous.viewerId
        || fresh.actionRevision !== revision || !this.localGangliePostIntent?.(fresh, this.view, action, input.extra ?? {})
        || !bound.instance && this.readMode(fresh) === "local-coherent"
        || bound.instance && !this.isLocalGanglieClockReady?.(this.view)) return false;
      input = { ...input, room: fresh };
      capture = bound;
    }
    if ((!capture.instance || !this.isLocalLuoshenClockReady?.(this.view)) && input.room && this.readMode(input.room) === "local-coherent"
      && this.localLuoshenPostIntent?.(input.room, this.view, action, input.extra ?? {})) {
      const previous = capture, revision = input.room.actionRevision;
      const fresh = await this.refresh({ forceFresh: true, reason: "luoshen-scope" });
      const bound = this.capture();
      if (!fresh || !bound || bound.code !== previous.code || bound.token !== previous.token
        || bound.viewerId !== previous.viewerId || fresh.code !== previous.code || fresh.meId !== previous.viewerId
        || fresh.actionRevision !== revision || !this.localLuoshenPostIntent?.(fresh, this.view, action, input.extra ?? {})
        || !bound.instance && this.readMode(fresh) === "local-coherent"
        || bound.instance && !this.isLocalLuoshenClockReady?.(this.view)) return false;
      input = { ...input, room: fresh };
      capture = bound;
    }
    if ((!capture.instance || !this.isLocalFanjianClockReady?.(this.view)) && input.room && this.readMode(input.room) === "local-coherent"
      && this.localFanjianPostIntent?.(input.room, this.view, action, input.extra ?? {})) {
      const previous = capture, revision = input.room.actionRevision;
      const fresh = await this.refresh({ forceFresh: true, reason: "fanjian-scope" });
      const bound = this.capture();
      if (!fresh || !bound || bound.code !== previous.code || bound.token !== previous.token
        || bound.viewerId !== previous.viewerId || fresh.code !== previous.code || fresh.meId !== previous.viewerId
        || fresh.actionRevision !== revision || !this.localFanjianPostIntent?.(fresh, this.view, action, input.extra ?? {})
        || !bound.instance && this.readMode(fresh) === "local-coherent"
        || bound.instance && !this.isLocalFanjianClockReady?.(this.view)) return false;
      input = { ...input, room: fresh };
      capture = bound;
    }
    if (action === "choose_target_card" && !capture.instance && this.readMode(input.room) === "local-coherent"
      && this.allowLegacyTargetPublicRead?.(input.room)) {
      // A public selection must start from the bound read scope. A legacy
      // server can still complete its existing probe and use the old path.
      await this.refresh({ forceFresh: true, reason: "target-public-scope" });
      return false;
    }
    if (action === "trigger" && input.extra?.providerId === "daqiao_deflection" && !capture.instance
      && input.room && this.readMode(input.room) === "local-coherent"
      && this.localDeflectionPostIntent?.(input.room, this.view, action, input.extra)) {
      // Bind the protected read before submitting a hand payment. Legacy reads
      // retain their existing path after the negotiated probe is retired.
      await this.refresh({ forceFresh: true, reason: "deflection-scope" });
      return false;
    }
    if (input.room && this.readMode(input.room) === "local-coherent"
      && this.isLocalRendePostIntent?.(input.room, action, input.extra ?? {})
      && (!capture.instance || !this.isLocalComposureClockReady?.(this.view))) {
      await this.refresh({ forceFresh: true, reason: "rende-scope" });
      return false;
    }
    if (input.room && this.readMode(input.room) === "local-coherent"
      && this.isLocalDauntlessPostIntent?.(input.room, action, input.extra ?? {})
      && (!capture.instance || !this.isLocalComposureClockReady?.(this.view))) {
      await this.refresh({ forceFresh: true, reason: "dauntless-scope" });
      return false;
    }
    if (input.room && this.readMode(input.room) === "local-coherent"
      && this.isLocalZhihengPostIntent?.(input.room, action, input.extra ?? {})
      && (!capture.instance || !this.isLocalComposureClockReady?.(this.view))) {
      await this.refresh({ forceFresh: true, reason: "zhiheng-scope" });
      return false;
    }
    if (input.room && this.readMode(input.room) === "local-coherent"
      && this.isLocalBetrothmentPostIntent?.(input.room, action, input.extra ?? {})
      && (!capture.instance || !this.isLocalComposureClockReady?.(this.view))) {
      await this.refresh({ forceFresh: true, reason: "betrothment-scope" });
      return false;
    }
    if (action === "trigger" && input.extra?.providerId === "huang_gai_kurou" && input.room
      && this.readMode(input.room) === "local-coherent" && (!capture.instance || !this.isLocalComposureClockReady?.(this.view))) {
      // Bind the current viewer's clock before paying the cost. Never replay a POST.
      await this.refresh({ forceFresh: true, reason: "self-sacrifice-scope" });
      return false;
    }
    if (action === "trigger" && input.room && this.readMode(input.room) === "local-coherent"
      && this.isLocalProdigalHealerSelection?.(input.room, action, input.extra ?? {})
      && (!capture.instance || !this.isLocalComposureClockReady?.(this.view))) {
      // Bind the selected viewer's clock before paying the cost. Do not replay the POST.
      await this.refresh({ forceFresh: true, reason: "prodigal-healer-scope" });
      return false;
    }
    const hadNegotiatedInstance = capture.instance !== null;
    const hadLocalCoherentRead = this.readMode() === "local-coherent";

    const identity = this.identityKey(capture);
    if (!background && !maintenance && this.humanSubmissions.has(identity)) return false;
    const submissionId = ++this.writeSequence;
    if (!background && !maintenance) {
      this.humanSubmissions.add(identity);
      this.busyOwner = { identityKey: identity, id: submissionId };
      this.callbacks.onBusy?.(true, action);
      this.callbacks.onError?.("");
    }

    const roomReturning = action !== "heartbeat";
    let write: WriteFlight | null = null;
    if (capture.code && (roomReturning || this.readMode() && capture.viewerId)) {
      ({ capture, write } = this.beginPostBarrier(capture));
    }

    capture = { ...capture, dispatchedAt: this.now() };
    const traceId = this.callbacks.traceId?.() ?? null;
    if (traceId && this.isCurrent(capture)) this.callbacks.trace?.("gameplay-action-request", { traceId, action, hasRevisionContext: Boolean(input.context?.actionRevision) });
    let succeeded = false;
    let shouldRefresh = false;
    let deferEquipmentRefresh = false;
    let deferCavalryRefresh = false;
    let commandError = "";
    let refreshedStaleTimer = false;

    try {
      const body = {
        action,
        name: input.name,
        code: capture.code || input.code,
        token: capture.token,
        ...(input.context ? { context: input.context } : {}),
        ...(traceId ? { uxTraceId: traceId } : {}),
        ...commandExtra,
      };
      const { response, data: raw } = await this.timeoutJson<{ error?: string; token?: string; room?: unknown; stale?: boolean; attackDodgeUxTrace?: Record<string, unknown> }>("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!this.matchesSession(capture)) return false;
      if (traceId && this.isCurrent(capture)) {
        this.callbacks.trace?.("gameplay-action-response", {
          traceId, action, status: response.status, ok: response.ok,
          stale: raw.stale === true, roomReturned: Boolean(raw.room),
          serverDiagnosticReturned: Boolean(raw.attackDodgeUxTrace),
        });
        if (raw.attackDodgeUxTrace) this.callbacks.onServerDiagnostic?.(raw.attackDodgeUxTrace, input.room ?? null, capture.token, "action");
      }

      if (await resyncStaleResponseTimer(action, response.status, raw.stale === true, async () => {
        if (this.matchesSession(capture)) shouldRefresh = true;
      })) {
        if (!this.matchesSession(capture)) return false;
        refreshedStaleTimer = true;
        succeeded = true;
      } else if (!response.ok || action !== "heartbeat" && !raw.room) {
        throw new Error(responseErrorMessage(raw) ?? "Something went wrong.");
      } else if (action === "heartbeat") {
        succeeded = true;
      } else {
        const room = this.normalize(raw.room);
        if (!room?.meId) throw new Error("The game server returned an invalid response. Please try again.");
        const writeGenerationMatches = !write || (write.generation === capture.generation && capture.dispatchedAt >= write.dispatchedAt);
        if (!this.isCurrent(capture) || !writeGenerationMatches) {
          if (!write || !this.matchesSession(capture)) return false;
          this.needsFreshSync = true;
          shouldRefresh = true;
          succeeded = true;
        }

        if (!this.isCurrent(capture) || !writeGenerationMatches) {
          // A same-session generation barrier makes this response incomparable.
          // Keep its transport result, quarantine the Room, and read after drain.
        } else {

        const currentRoom = input.room ?? null;
        let targetViewer = capture.viewerId;
        let publishRoom = true;
        const isTestController = Boolean(currentRoom?.isTestController);
        if (isTestController && currentRoom?.status === "heroes" && room.status === "heroes") {
          targetViewer = room.meId;
        } else if (isTestController && currentRoom?.status === "heroes" && ["started", "playing", "finished"].includes(room.status)) {
          targetViewer = room.players?.find((player) => player.isHost)?.id ?? null;
          publishRoom = false;
          shouldRefresh = true;
        } else if (isTestController && currentRoom?.status !== "heroes" && room.meId !== capture.viewerId) {
          publishRoom = false;
          shouldRefresh = true;
        } else if (capture.viewerId && room.meId !== capture.viewerId) {
          publishRoom = false;
          shouldRefresh = true;
        }

        const nextToken = typeof raw.token === "string" && raw.token ? raw.token : capture.token;
        if (bootstrap && !nextToken) throw new Error("The game server returned an invalid session. Please try again.");
        const deferResult = hadLocalCoherentRead && !this.readMode(room) && room.status === "playing"
          && room.code === capture.code && room.meId === capture.viewerId && targetViewer === capture.viewerId
          && nextToken === capture.token && Boolean(this.retainLocalCoherentResult?.(room, this.view));
        const deferSelectedDiscard = action === "discard_cards" && raw.stale !== true && hadLocalCoherentRead
          && Boolean(capture.instance && capture.viewerId && currentRoom && currentRoom.code === capture.code
            && currentRoom.meId === capture.viewerId && room.code === capture.code && room.status === "playing"
            && (room.meId === capture.viewerId || isTestController && room.isTestController)
            && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted)
          && Boolean(currentRoom && this.canRefreshLocalDiscardFromPost?.(currentRoom, room, this.view));
        const composureIntent = raw.stale !== true && hadLocalCoherentRead && capture.instance && capture.viewerId
          && currentRoom && currentRoom.code === capture.code && currentRoom.meId === capture.viewerId
          && !write?.conflicted
          ? this.localComposurePostIntent?.(currentRoom, this.view, action, input.extra ?? {}) ?? null : null;
        if (composureIntent && (room.code !== capture.code || nextToken !== capture.token)) {
          throw new Error("The game server returned an invalid response. Please try again.");
        }
        const deferSelectedComposure = Boolean(composureIntent && capture.instance && capture.viewerId && currentRoom);
        if (composureIntent && capture.instance && capture.viewerId && currentRoom) {
          this.composureReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId, room: currentRoom, intent: composureIntent, continued: false };
        }
        const jianxiongIntent = raw.stale !== true && hadLocalCoherentRead && capture.instance && capture.viewerId
          && currentRoom?.code === capture.code && currentRoom.meId === capture.viewerId && !write?.conflicted
          ? this.localJianxiongPostIntent?.(currentRoom, this.view, action, input.extra ?? {}) ?? null : null;
        const deferSelectedJianxiong = Boolean(jianxiongIntent && capture.instance && capture.viewerId && currentRoom
          && room.status === "playing" && room.code === capture.code && targetViewer === capture.viewerId
          && (room.meId === capture.viewerId || isTestController && room.isTestController) && nextToken === capture.token);
        if (deferSelectedJianxiong && jianxiongIntent && capture.instance && capture.viewerId && currentRoom) {
          this.jianxiongReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId, room: currentRoom, intent: jianxiongIntent };
        }
        const ganglieIntent = raw.stale !== true && hadLocalCoherentRead && capture.instance && capture.viewerId
          && currentRoom?.code === capture.code && currentRoom.meId === capture.viewerId && !write?.conflicted
          ? this.localGangliePostIntent?.(currentRoom, this.view, action, input.extra ?? {}) ?? null : null;
        const deferSelectedGanglie = Boolean(ganglieIntent && capture.instance && capture.viewerId && currentRoom
          && room.status === "playing" && room.code === capture.code && targetViewer === capture.viewerId
          && (room.meId === capture.viewerId || isTestController && room.isTestController) && nextToken === capture.token);
        if (deferSelectedGanglie && ganglieIntent && capture.instance && capture.viewerId && currentRoom) {
          this.ganglieReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId, room: currentRoom, intent: ganglieIntent };
        }
        const luoshenIntent = raw.stale !== true && hadLocalCoherentRead && capture.instance && capture.viewerId
          && currentRoom?.code === capture.code && currentRoom.meId === capture.viewerId && !write?.conflicted
          ? this.localLuoshenPostIntent?.(currentRoom, this.view, action, input.extra ?? {}) ?? null : null;
        const deferSelectedLuoshen = Boolean(luoshenIntent && capture.instance && capture.viewerId && currentRoom
          && room.status === "playing" && room.code === capture.code && targetViewer === capture.viewerId
          && (room.meId === capture.viewerId || isTestController && room.isTestController) && nextToken === capture.token);
        if (deferSelectedLuoshen && luoshenIntent && capture.instance && capture.viewerId && currentRoom) {
          this.luoshenReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId, room: currentRoom, intent: luoshenIntent };
        }
        const fanjianIntent = raw.stale !== true && hadLocalCoherentRead && capture.instance && capture.viewerId
          && currentRoom?.code === capture.code && currentRoom.meId === capture.viewerId && !write?.conflicted
          ? this.localFanjianPostIntent?.(currentRoom, this.view, action, input.extra ?? {}) ?? null : null;
        const deferSelectedFanjian = Boolean(fanjianIntent && capture.instance && capture.viewerId && currentRoom
          && room.status === "playing" && room.code === capture.code && targetViewer === capture.viewerId
          && (room.meId === capture.viewerId || isTestController && room.isTestController) && nextToken === capture.token);
        if (deferSelectedFanjian && fanjianIntent && capture.instance && capture.viewerId && currentRoom) {
          this.fanjianReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId, room: currentRoom, intent: fanjianIntent };
        }
        const deferSelectedDodgeHint = action === "respond" && raw.stale !== true && hadLocalCoherentRead
          && Boolean(capture.instance && capture.viewerId && isTestController && room.isTestController)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code && room.meId !== capture.viewerId
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalJijiangDodgeFromPost?.(input.room, room, this.view));
        const deferSelectedDrawTwo = (action === "respond" || action === "decline_response")
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalDrawTwoFromPost?.(input.room, room, this.view));
        const deferSelectedDying = (action === "respond" || action === "skip_rescue")
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalDyingFromPost?.(input.room, room, this.view, action));
        const deferSelectedJijiangDamage = action === "decline_response" && raw.stale !== true && hadLocalCoherentRead
          && Boolean(capture.instance && capture.viewerId && isTestController && room.isTestController)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code && targetViewer === capture.viewerId
          && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalJijiangDamageFromPost?.(input.room, room, this.view));
        const deferSelectedGuoJia = action === "trigger" && input.extra?.providerId === "guo_jia_jealousy_of_god"
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalGuoJiaFromPost?.(input.room, room, this.view));
        const deferSelectedGuoJiaLegacy = (action === "trigger" && (input.extra?.providerId === "guo_jia_legacy"
          || input.extra?.providerId === "private_card_distribution") || action === "decline_trigger")
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalGuoJiaLegacyFromPost?.(input.room, room, this.view, action, input.extra?.providerId));
        const deferSelectedCavalry = (action === "trigger" || action === "decline_trigger")
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalCavalryFromPost?.(input.room, room, this.view, action,
            input.extra?.providerId, input.extra?.cardId, input.extra?.cardIds));
        const deferSelectedTriumphant = action === "trigger" && input.extra?.providerId === "hua_xiong_triumphant"
          && input.extra?.choice === "recover" && raw.stale !== true && hadLocalCoherentRead
          && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalTriumphantFromPost?.(input.room, room, this.view, action,
            input.extra?.providerId, input.extra?.choice));
        const selectedRende = Boolean(input.room && this.isLocalRendePostIntent?.(input.room, action, input.extra ?? {}));
        const deferSelectedRende = selectedRende && raw.stale !== true && hadLocalCoherentRead
          && Boolean(capture.instance && capture.viewerId && input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalRendeFromPost?.(input.room, this.view, action, input.extra ?? {}));
        const deferSelectedDauntless = action === "trigger" && input.extra?.providerId === "yue_jin_dauntless"
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalDauntlessFromPost?.(input.room, this.view, action, input.extra ?? {}));
        const deferSelectedZhiheng = action === "trigger" && input.extra?.providerId === "sun_quan_zhiheng"
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalZhihengFromPost?.(input.room, this.view, action, input.extra ?? {}));
        const deferSelectedBetrothment = action === "trigger" && input.extra?.providerId === "sun_shangxiang_betrothment"
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalBetrothmentFromPost?.(input.room, this.view, action, input.extra ?? {}));
        const deferSelectedSelfSacrifice = action === "trigger" && input.extra?.providerId === "huang_gai_kurou"
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalSelfSacrificeFromPost?.(input.room, this.view, action, input.extra?.providerId));
        const deferSelectedProdigalHealer = action === "trigger" && input.extra?.providerId === "hua_tuo_prodigal_healer"
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalProdigalHealerFromPost?.(input.room, this.view, action, input.extra ?? {}));
        const deferSelectedCommittedLoss = (action === "trigger" && (input.extra?.providerId === "sun_shangxiang_daredevil"
          || input.extra?.providerId === "lu_xun_second_wind") || action === "decline_trigger")
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalCommittedLossFromPost?.(input.room, room, this.view, action,
            input.extra?.providerId, input.extra?.cardKeys));
        const deferSelectedRetaliation = (action === "trigger" && input.extra?.providerId === "sima_yi_fankui" || action === "decline_trigger")
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalRetaliationFromPost?.(input.room, room, this.view, action,
            input.extra?.providerId, input.extra?.cardKeys));
        const deferSelectedStargazing = (action === "trigger" && (input.extra?.providerId === "zhuge_liang_stargazing"
          || input.extra?.providerId === "private_deck_reorder") || action === "decline_trigger")
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalStargazingFromPost?.(input.room, room, this.view, action, input.extra?.providerId));
        const deferSelectedLightning = (action === "trigger" && input.extra?.providerId === "sima_yi_guicai"
          || action === "decline_trigger") && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalLightningFromPost?.(input.room, room, this.view));
        const deferSelectedEightTrigrams = (action === "decline_response" || action === "respond"
          && (input.extra?.providerId === "eight_trigrams_dodge" || input.extra?.providerId === "card"))
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalEightTrigramsFromPost?.(input.room, room, this.view, action, input.extra?.providerId));

        const deferSelectedEquipment = (action === "trigger" && (input.extra?.providerId === "kirin_bow_damage_about_to_apply"
          || input.extra?.providerId === "frost_sword_damage_about_to_apply")
          || action === "decline_trigger") && raw.stale !== true && hadLocalCoherentRead
          && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalEquipmentFromPost?.(input.room, room, this.view));
        const deferSelectedAxe = (action === "trigger" && input.extra?.providerId === "rock_cleaving_axe_attack_dodged"
          || action === "decline_trigger") && raw.stale !== true && hadLocalCoherentRead
          && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalAxeFromPost?.(input.room, room, this.view));
        if (deferSelectedAxe && capture.instance && capture.viewerId && input.room?.actionRevision) {
          const ids = input.extra?.cardKeys;
          if (action === "decline_trigger") {
            this.axeReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId,
              revision: input.room.actionRevision, intent: { kind: "decline" } };
          } else if (Array.isArray(ids) && ids.length === 2 && ids.every((id): id is string => typeof id === "string") && new Set(ids).size === 2) {
            this.axeReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId,
              revision: input.room.actionRevision, intent: { kind: "apply", cardIds: [...ids] } };
          }
        }
        const deferSelectedTargetHand = action === "choose_target_card" && input.extra?.targetCardZone === "hand"
          && Number.isSafeInteger(input.extra?.targetCardIndex) && (input.extra?.targetCardIndex as number) >= 0
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalTargetHandFromPost?.(input.room, room, this.view, input.extra?.targetCardIndex as number));
        let deferSelectedTargetPublic = false;
        const zone = input.extra?.targetCardZone, cardId = input.extra?.targetCardId;
        if (action === "choose_target_card" && (zone === "equipment" || zone === "judgement")
          && typeof cardId === "string" && cardId && raw.stale !== true && hadLocalCoherentRead
          && capture.instance && capture.viewerId && input.room?.actionRevision
          && input.room.code === capture.code && input.room.meId === capture.viewerId
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted) {
          const intent: LocalTargetPublicReadIntent = { zone, cardId };
          if (this.canRefreshLocalTargetPublicFromPost?.(input.room, room, this.view, intent)) {
            this.targetPublicReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId,
              revision: input.room.actionRevision, intent };
            deferSelectedTargetPublic = true;
          }
        }
        const swordIntent = borrowedSwordReadIntentFor(action, input.extra ?? {});
        const deferSelectedBorrowedSword = Boolean(swordIntent && input.room?.actionRevision)
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalBorrowedSwordFromPost?.(input.room, room, this.view, action, input.extra ?? {}));
        if (deferSelectedBorrowedSword && swordIntent && capture.instance && capture.viewerId && input.room?.actionRevision) {
          this.borrowedSwordReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId,
            revision: input.room.actionRevision, intent: swordIntent };
        }
        const deflectionIntent = action === "trigger" && input.extra?.providerId === "daqiao_deflection"
          && raw.stale !== true && hadLocalCoherentRead && capture.instance && capture.viewerId
          && currentRoom?.code === capture.code && currentRoom.meId === capture.viewerId
          ? this.localDeflectionPostIntent?.(currentRoom, this.view, action, input.extra ?? {}) ?? null : null;
        const deferSelectedDeflection = Boolean(deflectionIntent);
        if (deflectionIntent && capture.instance && capture.viewerId && currentRoom?.actionRevision
          && room.status === "playing" && room.code === capture.code && targetViewer === capture.viewerId
          && nextToken === capture.token && !write?.conflicted) {
          this.deflectionReadIntent = { epoch: capture.epoch, instance: capture.instance, viewerId: capture.viewerId,
            revision: currentRoom.actionRevision, intent: deflectionIntent };
        }
        const deferSelectedYinYang = action === "trigger" && input.extra?.providerId === "yin_yang_swords_attack_targeted"
          && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalYinYangFromPost?.(input.room, room, this.view, input.extra?.choice, input.extra?.cardKeys));
        const deferSelectedGreenDragon = (action === "trigger" && input.extra?.providerId === "green_dragon_blade_attack_dodged"
          || action === "decline_trigger") && raw.stale !== true && hadLocalCoherentRead && Boolean(capture.instance && capture.viewerId)
          && Boolean(input.room && input.room.code === capture.code && input.room.meId === capture.viewerId)
          && room.status === "playing" && room.code === capture.code
          && (room.meId === capture.viewerId || Boolean(isTestController && room.isTestController))
          && targetViewer === capture.viewerId && nextToken === capture.token && !write?.conflicted
          && Boolean(input.room && this.canRefreshLocalGreenDragonFromPost?.(input.room, room, this.view, action,
            input.extra?.providerId, input.extra?.cardId, input.extra?.cardIds));
        deferCavalryRefresh = deferSelectedCavalry;
        deferEquipmentRefresh = deferSelectedEquipment || deferSelectedAxe || deferSelectedSelfSacrifice || deferSelectedDauntless || deferSelectedZhiheng || deferSelectedBetrothment || deferSelectedProdigalHealer;
        if (deferResult || deferSelectedDiscard || deferSelectedComposure || deferSelectedJianxiong || deferSelectedGanglie || deferSelectedLuoshen || deferSelectedFanjian || deferSelectedDodgeHint || deferSelectedDrawTwo || deferSelectedDying || deferSelectedJijiangDamage
          || deferSelectedGuoJia || deferSelectedGuoJiaLegacy || deferSelectedTriumphant || selectedRende || deferSelectedCommittedLoss || deferSelectedRetaliation || deferSelectedStargazing || deferSelectedLightning || deferSelectedEightTrigrams || deferCavalryRefresh || deferEquipmentRefresh || deferSelectedTargetHand || deferSelectedTargetPublic || deferSelectedBorrowedSword || deferSelectedDeflection || deferSelectedYinYang || deferSelectedGreenDragon) {
          // Only the authorized fresh GET may publish the successor and its clock.
          publishRoom = false;
          shouldRefresh = true;
        }
        const retireInstance = Boolean(capture.instance && (selectedRende && !deferSelectedRende || this.readMode(room) !== "v1")
          && !deferResult && !deferSelectedDiscard && !deferSelectedComposure && !deferSelectedJianxiong && !deferSelectedGanglie && !deferSelectedLuoshen && !deferSelectedFanjian && !deferSelectedDodgeHint && !deferSelectedDrawTwo && !deferSelectedDying && !deferSelectedJijiangDamage
          && !deferSelectedGuoJia && !deferSelectedGuoJiaLegacy && !deferSelectedTriumphant && !deferSelectedRende && !deferSelectedCommittedLoss && !deferSelectedRetaliation && !deferSelectedStargazing && !deferSelectedLightning && !deferSelectedEightTrigrams && !deferCavalryRefresh && !deferEquipmentRefresh && !deferSelectedTargetHand && !deferSelectedTargetPublic && !deferSelectedBorrowedSword && !deferSelectedDeflection && !deferSelectedYinYang && !deferSelectedGreenDragon);
        if (targetViewer !== capture.viewerId || nextToken !== capture.token || bootstrap || retireInstance) {
          const changed = this.activateSession(room.code, nextToken, targetViewer ?? (bootstrap ? room.meId : capture.viewerId), retireInstance);
          capture = { ...changed, generation: this.generation, dispatchedAt: this.now() };
        }
        if (!deferSelectedDiscard && !deferSelectedComposure && !deferSelectedJianxiong && !deferSelectedGanglie && !deferSelectedLuoshen && !deferSelectedFanjian && !deferSelectedDodgeHint && !deferSelectedDrawTwo && !deferSelectedDying && !deferSelectedJijiangDamage && !deferSelectedGuoJia
          && !deferSelectedGuoJiaLegacy && !deferSelectedTriumphant && !deferSelectedRende && !deferSelectedCommittedLoss && !deferSelectedRetaliation && !deferSelectedStargazing && !deferSelectedLightning && !deferSelectedEightTrigrams && !deferCavalryRefresh && !deferEquipmentRefresh && !deferSelectedTargetHand && !deferSelectedTargetPublic && !deferSelectedBorrowedSword && !deferSelectedDeflection && !deferSelectedYinYang && !deferSelectedGreenDragon) this.testController = Boolean(room.isTestController);

        const activeWrites = this.writesByRoom.get(write?.roomCode ?? capture.code);
        if (write?.conflicted || (activeWrites?.size ?? 0) > 1) {
          this.axeReadIntent = null;
          this.targetPublicReadIntent = null;
          this.borrowedSwordReadIntent = null;
          this.deflectionReadIntent = null;
          this.ganglieReadIntent = null;
          this.luoshenReadIntent = null;
          this.fanjianReadIntent = null;
          this.jianxiongReadIntent = null;
          publishRoom = false;
          shouldRefresh = true;
        }
        if (publishRoom && this.isCurrent(capture) && this.callbacks.onRoom?.(room, "action", this.view)) {
          this.needsFreshSync = false;
          this.callbacks.onConnection?.(false);
          if (room.status === "finished") this.callbacks.trace?.("game-finished", {});
          this.callbacks.trace?.("room-action-published", { action });
          this.saveSession(input.name.trim());
          if (hadNegotiatedInstance || hadLocalCoherentRead || this.readMode(room) === "local-coherent") shouldRefresh = true;
        } else {
          this.needsFreshSync = true;
          shouldRefresh = true;
          if (publishRoom && !this.isCurrent(capture)) return false;
        }
        succeeded = true;
        }
      }
    } catch (cause) {
      if (!this.isCurrent(capture)) return false;
      commandError = cause instanceof Error ? cause.message : "Something went wrong.";
      if (traceId) this.callbacks.trace?.("gameplay-action-failure", { traceId, action, kind: cause instanceof Error ? cause.name : "unknown" });
      if (maintenance) console.warn("Timer maintenance did not advance; checking the authoritative room state.");
      else if (!background) this.callbacks.onError?.(commandError);
      if (roomReturning && this.session?.token) {
        this.needsFreshSync = true;
        shouldRefresh = true;
        this.callbacks.onConnection?.(true);
      } else if (bootstrap && this.session && !this.session.token) {
        this.retire("left", false);
      }
    } finally {
      if (write) this.endPostBarrier(capture, write);
      if (!background && !maintenance) this.humanSubmissions.delete(identity);
      if (this.busyOwner?.identityKey === identity && this.busyOwner.id === submissionId && this.matchesSession(capture)) {
        this.busyOwner = null;
        this.callbacks.onBusy?.(false, null);
      }
    }

    if (shouldRefresh && this.matchesSession(capture) && this.session?.token) {
      if (deferEquipmentRefresh || deferCavalryRefresh) this.equipmentResolvingRead = null;
      const refresh = this.refresh({ forceFresh: true, reason: refreshedStaleTimer ? "stale-timer-409" : "post-write-barrier" });
      const readCapture = this.capture();
      const fresh = await refresh;
      if (!fresh && (deferEquipmentRefresh || deferCavalryRefresh)) {
        const outcome = this.equipmentResolvingRead;
        if (!outcome || !readCapture || !this.isCurrent(readCapture) || !this.matchesSession(capture)
          || outcome.epoch !== readCapture.epoch || outcome.viewerId !== readCapture.viewerId
          || outcome.instance !== readCapture.instance || outcome.generation !== readCapture.generation) return false;
        this.equipmentResolvingRead = null;
        return succeeded;
      }
      if (!fresh && this.session?.token && !this.isCurrent(capture)) return false;
    }
    if (!succeeded && commandError && this.session && !this.needsFreshSync) this.needsFreshSync = false;
    return succeeded;
  }

  /** The separate inactivity maintenance POST never parses or publishes a Room. */
  async expireInactiveRoom(): Promise<void> {
    let capture = this.capture();
    if (!capture?.token || this.activeTransitionRead) return;
    let write: WriteFlight | null = null;
    if (this.readMode() && capture.viewerId) ({ capture, write } = this.beginPostBarrier(capture));
    try {
      await this.timeoutFetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "expire_inactive_room", code: capture.code, token: capture.token }),
      });
    } catch { /* The next authenticated GET remains authoritative. */ }
    finally { if (write) this.endPostBarrier(capture, write); }
  }

  retire(reason: "left" | "missing-room" | "invalid-session" = "left", clearSaved = true): void {
    const previous = this.view;
    this.abortReads();
    this.session = null;
    this.coherentResult = null;
    this.axeReadIntent = null;
    this.targetPublicReadIntent = null;
    this.borrowedSwordReadIntent = null;
    this.deflectionReadIntent = null;
    this.composureReadIntent = null;
    this.ganglieReadIntent = null;
    this.luoshenReadIntent = null;
    this.fanjianReadIntent = null;
    this.jianxiongReadIntent = null;
    this.legacyLocalReadEpoch = null;
    this.validator = null;
    this.epoch += 1;
    this.generation = 0;
    this.needsFreshSync = false;
    this.testController = false;
    this.pollRecovery.reset();
    this.busyOwner = null;
    if (clearSaved) this.clearSavedSession();
    this.callbacks.onSessionChange?.(emptyView(this.epoch), previous);
    if (this.readMode() === "v1" || previous.instance) this.callbacks.onClock?.(null);
    this.callbacks.onBusy?.(false, null);
    this.callbacks.onConnection?.(false);
    this.callbacks.onRetired?.(reason);
  }

  dispose(): void {
    this.abortReads();
    this.session = null;
    this.coherentResult = null;
    this.composureReadIntent = null;
    this.ganglieReadIntent = null;
    this.luoshenReadIntent = null;
    this.fanjianReadIntent = null;
    this.jianxiongReadIntent = null;
    this.legacyLocalReadEpoch = null;
    this.clearReadValidation();
    this.epoch += 1;
    this.generation = 0;
    this.needsFreshSync = false;
    this.pollRecovery.reset();
    this.busyOwner = null;
  }
}

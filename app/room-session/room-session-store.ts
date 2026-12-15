import { useCallback, useRef, useSyncExternalStore } from "react";
import type { RoomSessionRoom, RoomSessionView } from "./room-command-gateway";
import type { RoomClockSnapshot } from "./room-clock";
import { EMPTY_HISTORY, type HistoryState } from "./public-game-history";

type Listener = () => void;

function sameView(left: RoomSessionView, right: RoomSessionView): boolean {
  return left.roomCode === right.roomCode
    && left.viewerId === right.viewerId
    && left.epoch === right.epoch
    && left.active === right.active
    && left.instance === right.instance;
}

type PairedRoomSession<TRoom> = Readonly<{ room: TRoom | null; sessionView: RoomSessionView }>;

const EMPTY_SESSION = Object.freeze({
  room: null, sessionView: Object.freeze({ roomCode: "", viewerId: null, epoch: 0, active: false, instance: null }),
});

/**
 * Immutable publication boundary for the private Room projection owned by one
 * mounted Home. The Gateway is the only caller that should publish snapshots.
 */
export class RoomSessionStore<TRoom extends RoomSessionRoom> {
  private paired: PairedRoomSession<TRoom> = EMPTY_SESSION;
  private history: HistoryState = EMPTY_HISTORY;
  private clock: RoomClockSnapshot | null = null;
  private readonly listeners = new Set<Listener>();
  private readonly pairedListeners = new Set<Listener>();
  private readonly clockListeners = new Set<Listener>();

  constructor(private readonly historyReducer?: (previous: HistoryState, room: TRoom) => HistoryState) {}

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): TRoom | null => this.paired.room;

  getServerSnapshot = (): TRoom | null => this.paired.room;

  subscribePaired = (listener: Listener): (() => void) => {
    this.pairedListeners.add(listener);
    return () => this.pairedListeners.delete(listener);
  };

  getPairedSnapshot = (): PairedRoomSession<TRoom> => this.paired;

  getHistorySnapshot = (): HistoryState => this.history;

  getServerHistorySnapshot = (): HistoryState => this.history;

  subscribeClock = (listener: Listener): (() => void) => {
    this.clockListeners.add(listener);
    return () => this.clockListeners.delete(listener);
  };

  getClockSnapshot = (): RoomClockSnapshot | null => this.clock;

  setClock = (sample: RoomClockSnapshot | null): void => {
    const view = this.paired.sessionView;
    if (sample && (!view.active || !this.paired.room || view.instance !== sample.instance
      || view.epoch !== sample.epoch || view.viewerId !== sample.viewerId)) return;
    if (this.clock === sample) return;
    this.clock = sample;
    for (const listener of this.clockListeners) listener();
  };

  get hasHistoryReducer(): boolean {
    return this.historyReducer !== undefined;
  }

  /** Advance session identity and wipe the previous viewer's private snapshot. */
  setSession(view: RoomSessionView): boolean {
    const nextView = Object.freeze({ ...view, instance: view.instance ?? null });
    if (sameView(this.paired.sessionView, nextView)) return false;
    const shouldNotify = this.paired.room !== null || this.history !== EMPTY_HISTORY;
    this.history = EMPTY_HISTORY;
    this.paired = Object.freeze({ room: null, sessionView: nextView });
    this.setClock(null);
    if (shouldNotify) this.emit();
    this.emitPaired();
    return true;
  }

  /** Publish only a room matching the currently selected active session. */
  publish(room: TRoom, expected?: RoomSessionView): boolean {
    const view = this.paired.sessionView;
    if (!view.active || !view.viewerId || view.roomCode !== room.code || view.viewerId !== room.meId
      || (expected ? !sameView(view, expected) : view.instance !== null)) return false;
    if (this.paired.room === room) return true;
    let nextHistory = EMPTY_HISTORY;
    if (this.historyReducer) {
      try {
        nextHistory = this.historyReducer(this.history, room);
      } catch {
        // History is auxiliary presentation state; a failed derivation must
        // not block an otherwise accepted authoritative Room publication.
        nextHistory = EMPTY_HISTORY;
      }
    }
    this.history = nextHistory;
    this.paired = Object.freeze({ room, sessionView: view });
    this.emit();
    this.emitPaired();
    return true;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private emitPaired(): void {
    for (const listener of this.pairedListeners) listener();
  }
}

/** Subscribe to the immutable public history published with the accepted Room. */
export function useRoomSessionHistory<TRoom extends RoomSessionRoom>(store: RoomSessionStore<TRoom>): HistoryState {
  return useSyncExternalStore(store.subscribe, store.getHistorySnapshot, store.getServerHistorySnapshot);
}

export function createRoomSessionSelector<TRoom extends RoomSessionRoom, TSelection>(
  selector: (room: TRoom | null) => TSelection,
  isEqual: (previous: TSelection, next: TSelection) => boolean = Object.is,
): (room: TRoom | null) => TSelection {
  let hasValue = false;
  let value: TSelection | undefined;
  return (room) => {
    const next = selector(room);
    if (hasValue && isEqual(value as TSelection, next)) return value as TSelection;
    hasValue = true;
    value = next;
    return next;
  };
}

/**
 * Subscribe to a narrow projection while retaining its reference when the
 * selected facts are unchanged across a newly published Room object.
 */
export function useRoomSessionSelector<TRoom extends RoomSessionRoom, TSelection>(
  store: RoomSessionStore<TRoom>,
  selector: (room: TRoom | null) => TSelection,
  isEqual: (previous: TSelection, next: TSelection) => boolean = Object.is,
): TSelection {
  const cache = useRef<{ hasValue: boolean; value: TSelection | undefined }>({ hasValue: false, value: undefined });
  const selectStable = useCallback((room: TRoom | null) => {
    const next = selector(room);
    const previous = cache.current;
    if (previous.hasValue && isEqual(previous.value as TSelection, next)) return previous.value as TSelection;
    cache.current = { hasValue: true, value: next };
    return next;
  }, [isEqual, selector]);
  const getSnapshot = useCallback(() => selectStable(store.getSnapshot()), [selectStable, store]);
  const getServerSnapshot = useCallback(() => selectStable(store.getServerSnapshot()), [selectStable, store]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getServerSnapshot);
}

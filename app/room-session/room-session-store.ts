import { useCallback, useRef, useSyncExternalStore } from "react";
import type { RoomSessionRoom, RoomSessionView } from "./room-command-gateway";
import type { RoomClockSnapshot } from "./room-clock";
import { EMPTY_HISTORY, type HistoryState } from "./public-game-history";

type Listener = () => void;

function sameView(left: RoomSessionView | null, right: RoomSessionView): boolean {
  return Boolean(left
    && left.roomCode === right.roomCode
    && left.viewerId === right.viewerId
    && left.epoch === right.epoch
    && left.active === right.active);
}

/**
 * Immutable publication boundary for the private Room projection owned by one
 * mounted Home. The Gateway is the only caller that should publish snapshots.
 */
export class RoomSessionStore<TRoom extends RoomSessionRoom> {
  private snapshot: TRoom | null = null;
  private history: HistoryState = EMPTY_HISTORY;
  private view: RoomSessionView | null = null;
  private clock: RoomClockSnapshot | null = null;
  private readonly listeners = new Set<Listener>();
  private readonly clockListeners = new Set<Listener>();

  constructor(private readonly historyReducer?: (previous: HistoryState, room: TRoom) => HistoryState) {}

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): TRoom | null => this.snapshot;

  getServerSnapshot = (): TRoom | null => this.snapshot;

  getHistorySnapshot = (): HistoryState => this.history;

  getServerHistorySnapshot = (): HistoryState => this.history;

  subscribeClock = (listener: Listener): (() => void) => {
    this.clockListeners.add(listener);
    return () => this.clockListeners.delete(listener);
  };

  getClockSnapshot = (): RoomClockSnapshot | null => this.clock;

  setClock = (sample: RoomClockSnapshot | null): void => {
    if (sample && (!this.view?.active || !this.snapshot
      || this.view.epoch !== sample.epoch || this.view.viewerId !== sample.viewerId)) return;
    if (this.clock === sample) return;
    this.clock = sample;
    for (const listener of this.clockListeners) listener();
  };

  get hasHistoryReducer(): boolean {
    return this.historyReducer !== undefined;
  }

  /** Advance session identity and wipe the previous viewer's private snapshot. */
  setSession(view: RoomSessionView): boolean {
    if (sameView(this.view, view)) return false;
    this.view = Object.freeze({ ...view });
    const shouldNotify = this.snapshot !== null || this.history !== EMPTY_HISTORY;
    this.history = EMPTY_HISTORY;
    this.snapshot = null;
    this.setClock(null);
    if (shouldNotify) this.emit();
    return true;
  }

  /** Publish only a room matching the currently selected active session. */
  publish(room: TRoom): boolean {
    const view = this.view;
    if (!view?.active || !view.viewerId || view.roomCode !== room.code || view.viewerId !== room.meId) return false;
    if (this.snapshot === room) return true;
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
    this.snapshot = room;
    this.history = nextHistory;
    this.emit();
    return true;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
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

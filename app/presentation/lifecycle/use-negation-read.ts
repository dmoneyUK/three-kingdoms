import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { PublicCardDisplayAction } from "../journeys/contracts";
import { ATTACK_DODGE_SETTLEMENT_FADE_MS } from "./use-attack-dodge-settlement";

export type ActivePublicNegationRead = {
  key: string;
  action: PublicCardDisplayAction;
  expiresAt: number;
  phase: "reading" | "elapsed" | "live" | "settlement-pending" | "exiting";
};

export type ActivePublicNegationReadSetter = Dispatch<SetStateAction<ActivePublicNegationRead | null>>;
export type ActivePublicNegationReadSetterRef = { current: ActivePublicNegationReadSetter };

export const PUBLIC_NEGATION_COUNTER_READ_MS = 3_000;
export const PUBLIC_NEGATION_JOURNEY_READ_MS = 4_380;
export const PUBLIC_NEGATION_SETTLEMENT_CONFIRM_MS = 120;
export const PUBLIC_NEGATION_FADE_MS = ATTACK_DODGE_SETTLEMENT_FADE_MS;

export function useNegationReadState() {
  const [activePublicNegationRead, setActivePublicNegationRead] = useState<ActivePublicNegationRead | null>(null);
  const setActivePublicNegationReadRef = useRef(setActivePublicNegationRead);
  return [activePublicNegationRead, setActivePublicNegationReadRef] as const;
}

export function selectVisibleNegationReadAction({
  action,
  singleTargetActionKey,
  duelRootEventId,
}: {
  action: PublicCardDisplayAction | null;
  singleTargetActionKey: string | null;
  duelRootEventId: string | null;
}): PublicCardDisplayAction | null {
  return singleTargetActionKey
    && (action?.key === singleTargetActionKey
      || action?.cardKind === "Duel" && action.rootEventId === duelRootEventId)
    && action?.publicCounterRead?.eventId
    ? action
    : null;
}

export function useNegationReadLifecycle({
  activePublicNegationRead,
  setActivePublicNegationReadRef,
  publicCardDisplayAction,
  singleTargetNegationActionKey,
  duelNegationRootEventId,
  publicCardDisplayReady,
  onPublicCounterReadVisible,
  activeNegationReadIdentityMatches,
  activeNegationReadSettled,
}: {
  activePublicNegationRead: ActivePublicNegationRead | null;
  setActivePublicNegationReadRef: ActivePublicNegationReadSetterRef;
  publicCardDisplayAction: PublicCardDisplayAction | null;
  singleTargetNegationActionKey: string | null;
  duelNegationRootEventId: string | null;
  publicCardDisplayReady: boolean;
  onPublicCounterReadVisible: (identity: string, durationMs?: number, renew?: boolean) => void;
  activeNegationReadIdentityMatches: boolean;
  activeNegationReadSettled: boolean;
}) {
  const visibleNegationReadAction = selectVisibleNegationReadAction({
    action: publicCardDisplayAction,
    singleTargetActionKey: singleTargetNegationActionKey,
    duelRootEventId: duelNegationRootEventId,
  });
  const visibleNegationReadActionRef = useRef<PublicCardDisplayAction | null>(null);
  useEffect(() => {
    visibleNegationReadActionRef.current = visibleNegationReadAction;
  }, [visibleNegationReadAction]);
  const visibleNegationReadActionKey = visibleNegationReadAction?.key ?? null;
  useEffect(() => {
    if (!visibleNegationReadAction || activePublicNegationRead?.key !== visibleNegationReadAction.key
      || activePublicNegationRead.action.publicCounterRead?.eventId === visibleNegationReadAction.publicCounterRead?.eventId) return;
    const timer = window.setTimeout(() => {
      setActivePublicNegationReadRef.current((current) => current?.key === visibleNegationReadAction.key
        ? { ...current, action: visibleNegationReadAction }
        : current);
    }, 0);
    return () => window.clearTimeout(timer);
    // The setter ref is stable; preserve the pre-extraction dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePublicNegationRead, visibleNegationReadAction]);
  const visibleNegationReadEventId = visibleNegationReadAction?.publicCounterRead?.eventId ?? null;
  useEffect(() => {
    if (!visibleNegationReadActionKey || !visibleNegationReadEventId || !publicCardDisplayReady
      || activePublicNegationRead?.key === visibleNegationReadActionKey) return;
    const timer = window.setTimeout(() => {
      const action = visibleNegationReadActionRef.current;
      if (!action || action.key !== visibleNegationReadActionKey
        || action.publicCounterRead?.eventId !== visibleNegationReadEventId) return;
      onPublicCounterReadVisible(`negation:${visibleNegationReadActionKey}:${visibleNegationReadEventId}`);
      const next: ActivePublicNegationRead = {
        key: visibleNegationReadActionKey,
        action,
        expiresAt: Date.now() + (action.motion?.type === "single-target" || action.motion?.type === "negation" || action.motion?.type === "group-root"
          ? Math.max(PUBLIC_NEGATION_COUNTER_READ_MS,
            ((action.responses?.length ?? 0) + 1) * PUBLIC_NEGATION_JOURNEY_READ_MS
              + PUBLIC_NEGATION_SETTLEMENT_CONFIRM_MS + PUBLIC_NEGATION_FADE_MS)
          : PUBLIC_NEGATION_COUNTER_READ_MS),
        phase: "reading",
      };
      setActivePublicNegationReadRef.current((current) => current?.key === next.key ? current : next);
    }, 0);
    return () => window.clearTimeout(timer);
    // The setter ref is stable; preserve the pre-extraction dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePublicNegationRead?.key, onPublicCounterReadVisible, publicCardDisplayReady, visibleNegationReadActionKey, visibleNegationReadEventId]);
  useEffect(() => {
    if (!activePublicNegationRead) return;
    const activeKey = activePublicNegationRead.key;
    const activePhase = activePublicNegationRead.phase;
    if (!activeNegationReadIdentityMatches) {
      const timer = window.setTimeout(() => {
        setActivePublicNegationReadRef.current((current) => current?.key === activeKey ? null : current);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    if (activePhase === "elapsed" || activePhase === "live"
      || activePhase === "settlement-pending" || activePhase === "exiting") {
      if (!activeNegationReadSettled) {
        if (activePhase !== "live") {
          const timer = window.setTimeout(() => {
            setActivePublicNegationReadRef.current((current) => current?.key === activeKey && current.phase === activePhase
              ? { ...current, phase: "live" }
              : current);
          }, 0);
          return () => window.clearTimeout(timer);
        }
        return;
      }
      if (activePhase === "exiting" || activePhase === "settlement-pending") return;
      const timer = window.setTimeout(() => {
        setActivePublicNegationReadRef.current((current) => current?.key === activeKey && current.phase === activePhase
          ? { ...current, phase: "settlement-pending" }
          : current);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    if (activePhase !== "reading") return;
    const timer = window.setTimeout(() => {
      setActivePublicNegationReadRef.current((current) => current?.key === activeKey
        ? { ...current, phase: "elapsed" }
        : current);
    }, Math.max(0, activePublicNegationRead.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
    // The setter ref is stable; preserve the pre-extraction dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNegationReadIdentityMatches, activeNegationReadSettled, activePublicNegationRead]);
  useEffect(() => {
    if (!activePublicNegationRead || activePublicNegationRead.phase !== "settlement-pending"
      || !activeNegationReadIdentityMatches || !activeNegationReadSettled) return;
    const timer = window.setTimeout(() => {
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setActivePublicNegationReadRef.current((current) => current?.key === activePublicNegationRead.key
        && current.phase === "settlement-pending"
        ? reducedMotion ? null : { ...current, phase: "exiting" }
        : current);
    // Keep the proof-backed final H4 state available long enough to read before
    // the existing short fade removes the retained public-card interaction.
    }, Math.max(PUBLIC_NEGATION_COUNTER_READ_MS, PUBLIC_NEGATION_SETTLEMENT_CONFIRM_MS));
    return () => window.clearTimeout(timer);
    // The setter ref is stable; preserve the pre-extraction dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNegationReadIdentityMatches, activeNegationReadSettled, activePublicNegationRead]);
  useEffect(() => {
    if (activePublicNegationRead?.phase !== "exiting" || !activeNegationReadSettled) return;
    const timer = window.setTimeout(() => setActivePublicNegationReadRef.current((current) => current?.key === activePublicNegationRead.key ? null : current), PUBLIC_NEGATION_FADE_MS);
    return () => window.clearTimeout(timer);
    // The setter ref is stable; preserve the pre-extraction dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNegationReadSettled, activePublicNegationRead]);
}

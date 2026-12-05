"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Card } from "../../game/model";
import type { Hero } from "../components/game/player-types";
import type { InspectorCardDetailDismissRef } from "../components/game/opponent-public-inspector";
import type { CardDetailsContext } from "../card-details-preview";

export type CardDetailsSourceIdentity = {
  roomCode: string;
  viewerId: string;
  actionRevision: string | number | null;
} | null;

export function useOpponentInspectionState() {
  return useState<string | null>(null);
}

export function useCardDetailsState() {
  const [infoCard, setInfoCard] = useState<Card | null>(null);
  const [infoCardContext, setInfoCardContext] = useState<CardDetailsContext>("private-hand");
  const [infoCardEquipmentSourceId, setInfoCardEquipmentSourceId] = useState<string | null>(null);
  const [infoCardSourceIdentity, setInfoCardSourceIdentity] = useState<CardDetailsSourceIdentity>(null);
  return {
    infoCard,
    setInfoCard,
    infoCardContext,
    setInfoCardContext,
    infoCardEquipmentSourceId,
    setInfoCardEquipmentSourceId,
    infoCardSourceIdentity,
    setInfoCardSourceIdentity,
  };
}

export function useHeroDetailsState() {
  return useState<Hero | null>(null);
}

export function useCardDetailsReturnFocusRefs() {
  const cardInfoReturnFocusRef = useRef<HTMLElement | null>(null);
  const heroInfoReturnFocusRef = useRef<HTMLElement | null>(null);
  return { cardInfoReturnFocusRef, heroInfoReturnFocusRef };
}

export function useCardDetailsCloseCallbacks({
  cardInfoReturnFocusRef,
  setInfoCardEquipmentSourceId,
  setInfoCardSourceIdentity,
  setInfoCard,
}: {
  cardInfoReturnFocusRef: { current: HTMLElement | null };
  setInfoCardEquipmentSourceId: (value: string | null) => void;
  setInfoCardSourceIdentity: (value: CardDetailsSourceIdentity) => void;
  setInfoCard: (value: Card | null) => void;
}) {
  const closeCardDetails = useCallback((restoreFocus = true) => {
    const trigger = cardInfoReturnFocusRef.current;
    cardInfoReturnFocusRef.current = null;
    setInfoCardEquipmentSourceId(null);
    setInfoCardSourceIdentity(null);
    setInfoCard(null);
    if (restoreFocus && trigger?.isConnected) window.requestAnimationFrame(() => {
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    });
  // These are the original dependencies; the ref and React state dispatchers are stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const closePrivateHandDetails = useCallback(() => closeCardDetails(false), [closeCardDetails]);
  return { closeCardDetails, closePrivateHandDetails };
}

export function useOpenCardDetailsCallback({
  roomCode,
  viewerId,
  actionRevision,
  currentActionIdentity,
  isMyAction,
  deckReorderAuthorized,
  deckReorderCardIds,
  infoCard,
  infoCardContext,
  infoCardSourceAvailable,
  cardInfoReturnFocusRef,
  heroInfoReturnFocusRef,
  setInfoCardEquipmentSourceId,
  setInfoCardSourceIdentity,
  setInfoCardContext,
  setInfoHero,
  setInfoCard,
  closeCardDetails,
}: {
  roomCode: string;
  viewerId: string;
  actionRevision: string | number | null;
  currentActionIdentity: object | null;
  isMyAction: boolean;
  deckReorderAuthorized: boolean;
  deckReorderCardIds: readonly { id: string }[] | null;
  infoCard: Card | null;
  infoCardContext: CardDetailsContext;
  infoCardSourceAvailable: boolean;
  cardInfoReturnFocusRef: { current: HTMLElement | null };
  heroInfoReturnFocusRef: { current: HTMLElement | null };
  setInfoCardEquipmentSourceId: (value: string | null) => void;
  setInfoCardSourceIdentity: (value: CardDetailsSourceIdentity) => void;
  setInfoCardContext: (value: CardDetailsContext) => void;
  setInfoHero: (value: Hero | null) => void;
  setInfoCard: (value: Card | null) => void;
  closeCardDetails: (restoreFocus?: boolean) => void;
}) {
  return useCallback((card: Card, context: CardDetailsContext, trigger?: HTMLElement | null) => {
    if (context === "private-deck-reorder" && !(
      deckReorderAuthorized
      && deckReorderCardIds?.some((current) => current.id === card.id)
    )) return;
    if (infoCard?.id === card.id && infoCardContext === context && infoCardSourceAvailable) {
      closeCardDetails();
      return;
    }
    const equipmentSourceId = trigger?.closest<HTMLElement>("[data-equipment-id]")?.dataset.equipmentId ?? null;
    cardInfoReturnFocusRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    heroInfoReturnFocusRef.current = null;
    setInfoCardEquipmentSourceId(equipmentSourceId);
    setInfoCardSourceIdentity(context === "private-deck-reorder"
      ? { roomCode, viewerId, actionRevision }
      : null);
    setInfoCardContext(context);
    setInfoHero(null);
    setInfoCard(card);
  // Keep the original callback dependencies; these facts derive from its action/viewer inputs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeCardDetails, infoCard?.id, infoCardContext, infoCardSourceAvailable, actionRevision, roomCode, currentActionIdentity, isMyAction, viewerId]);
}

export function useHeroDetailsCallbacks({
  heroInfoReturnFocusRef,
  cardInfoReturnFocusRef,
  infoHero,
  setInfoHero,
  setInfoCardEquipmentSourceId,
  setInfoCardSourceIdentity,
  setInfoCard,
}: {
  heroInfoReturnFocusRef: { current: HTMLElement | null };
  cardInfoReturnFocusRef: { current: HTMLElement | null };
  infoHero: Hero | null;
  setInfoHero: (value: Hero | null) => void;
  setInfoCardEquipmentSourceId: (value: string | null) => void;
  setInfoCardSourceIdentity: (value: CardDetailsSourceIdentity) => void;
  setInfoCard: (value: Card | null) => void;
}) {
  const closeHeroDetails = useCallback((restoreFocus = true) => {
    const trigger = heroInfoReturnFocusRef.current;
    heroInfoReturnFocusRef.current = null;
    setInfoHero(null);
    if (restoreFocus && trigger?.isConnected) window.requestAnimationFrame(() => {
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    });
  // These are the original dependencies; the ref and React state dispatchers are stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const openHeroDetails = useCallback((hero: Hero, trigger: HTMLElement) => {
    if (infoHero?.id === hero.id) {
      closeHeroDetails();
      return;
    }
    heroInfoReturnFocusRef.current = trigger;
    cardInfoReturnFocusRef.current = null;
    setInfoCardEquipmentSourceId(null);
    setInfoCardSourceIdentity(null);
    setInfoCard(null);
    setInfoHero(hero);
  // Keep the original identity dependencies; refs and React state dispatchers are stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeHeroDetails, infoHero?.id]);
  return { closeHeroDetails, openHeroDetails };
}

export function useOpponentInspectionCallbacks({
  expandedOpponentId,
  setExpandedOpponentId,
}: {
  expandedOpponentId: string | null;
  setExpandedOpponentId: (value: string | null) => void;
}) {
  const opponentInspectionReturnFocusRef = useRef<HTMLElement | null>(null);
  const openOpponentInspection = useCallback((playerId: string, trigger?: HTMLElement | null) => {
    const activeElement = typeof document !== "undefined" && typeof HTMLElement !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    opponentInspectionReturnFocusRef.current = trigger ?? activeElement;
    setExpandedOpponentId(playerId);
  // This is the original dependency list; the state dispatch and focus ref are stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const closeOpponentInspection = useCallback((restoreFocus = true) => {
    const trigger = opponentInspectionReturnFocusRef.current;
    opponentInspectionReturnFocusRef.current = null;
    setExpandedOpponentId(null);
    if (restoreFocus && trigger?.isConnected) window.requestAnimationFrame(() => {
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    });
  // This is the original dependency list; the state dispatch and focus ref are stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggleOpponentInspection = useCallback((playerId: string, trigger?: HTMLElement | null) => {
    if (expandedOpponentId === playerId) {
      closeOpponentInspection(false);
      return;
    }
    openOpponentInspection(playerId, trigger);
  }, [closeOpponentInspection, expandedOpponentId, openOpponentInspection]);
  return {
    opponentInspectionReturnFocusRef,
    openOpponentInspection,
    closeOpponentInspection,
    toggleOpponentInspection,
  };
}

export function useNestedInspectorCardDetailDismissRef() {
  return useRef<(() => boolean) | null>(null);
}

export function useInvalidCardDetailsSourceEffect({
  infoCardSourceAvailable,
  closeCardDetails,
}: {
  infoCardSourceAvailable: boolean;
  closeCardDetails: (restoreFocus?: boolean) => void;
}) {
  useEffect(() => {
    if (infoCardSourceAvailable) return;
    const timer = window.setTimeout(() => closeCardDetails(false), 0);
    return () => window.clearTimeout(timer);
  }, [closeCardDetails, infoCardSourceAvailable]);
}

export function useLocalDetailsEscapeEffect({
  visibleInfoCard,
  infoHero,
  expandedOpponentId,
  closeCardDetails,
  closeHeroDetails,
  nestedInspectorCardDetailDismissRef,
  closeOpponentInspection,
}: {
  visibleInfoCard: Card | null;
  infoHero: Hero | null;
  expandedOpponentId: string | null;
  closeCardDetails: (restoreFocus?: boolean) => void;
  closeHeroDetails: (restoreFocus?: boolean) => void;
  nestedInspectorCardDetailDismissRef: InspectorCardDetailDismissRef;
  closeOpponentInspection: (restoreFocus?: boolean) => void;
}) {
  useEffect(() => {
    if (!visibleInfoCard && !infoHero && !expandedOpponentId) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (visibleInfoCard) { closeCardDetails(); return; }
      if (infoHero) { closeHeroDetails(); return; }
      if (nestedInspectorCardDetailDismissRef.current?.()) return;
      closeOpponentInspection();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  // The nested dismissal ref is stable for this Inspector's local lifetime.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleInfoCard, infoHero, expandedOpponentId, closeCardDetails, closeHeroDetails, closeOpponentInspection]);
}

export function useHeroDetailsScopeResetEffect({
  roomCode,
  viewerId,
  heroInfoReturnFocusRef,
  setInfoHero,
}: {
  roomCode: string;
  viewerId: string;
  heroInfoReturnFocusRef: { current: HTMLElement | null };
  setInfoHero: (value: Hero | null) => void;
}) {
  useEffect(() => {
    heroInfoReturnFocusRef.current = null;
    const timer = setTimeout(() => setInfoHero(null), 0);
    return () => clearTimeout(timer);
  // Keep the original scope dependencies; the ref and React state dispatch are stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, viewerId]);
}

"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cardDefinition } from "../../../game/cards";
import type { Card } from "../../../game/model";
import { CardFace } from "../../card-face";
import { HeroPortrait } from "./hero-portrait";
import type { Hero } from "./player-types";

export type InspectorCardDetailDismissRef = { current: (() => boolean) | null };
export type LocalOpponentInspectionPresentation = { id: string; name: string; hero: Hero | null; hp: number | null; maxHp: number | null; handCount: number; equipmentCards: Card[]; judgementCards: Card[] };

export function OpponentPublicInspector({ player, playerCount, judgementInFlight, equipmentArrivalPendingIds, nestedCardDetailDismissRef }: { player: LocalOpponentInspectionPresentation; playerCount: number; judgementInFlight?: ReadonlySet<string>; equipmentArrivalPendingIds?: ReadonlySet<string>; nestedCardDetailDismissRef?: InspectorCardDetailDismissRef }) {
  const [expandedSkillName, setExpandedSkillName] = useState<string | null>(null);
  const [selectedCardDetail, setSelectedCardDetail] = useState<Card | null>(null);
  const [skillDescriptionScrollable, setSkillDescriptionScrollable] = useState(false);
  const skillDescriptionRef = useRef<HTMLParagraphElement>(null);
  const cardRulesRef = useRef<HTMLParagraphElement>(null);
  const inspectDetailsRef = useRef<HTMLDivElement>(null);
  const cardDetailRef = useRef<Card | null>(null);
  const lastCardTriggerRef = useRef<HTMLButtonElement | null>(null);
  const priorSkillScrollTopRef = useRef(0);
  const priorDetailsScrollTopRef = useRef(0);
  const restoreSkillContextOnCloseRef = useRef(false);
  const previousCardDetailRef = useRef<Card | null>(null);
  const hero = player.hero;
  const skills = hero?.skills ?? [];
  const expandedSkill = skills.find((skill) => skill.name === expandedSkillName) ?? null;
  const baseId = `opponent-inspect-${player.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const detailsId = `${baseId}-details`;
  const selectedDetailKey = selectedCardDetail ? `card:${selectedCardDetail.id}` : expandedSkill ? `skill:${expandedSkill.name}` : null;
  const previousDetailKeyRef = useRef(selectedDetailKey);
  const openCardDetail = useCallback((card: Card, trigger: HTMLButtonElement) => {
    if (!cardDetailRef.current) {
      priorSkillScrollTopRef.current = skillDescriptionRef.current?.scrollTop ?? 0;
      priorDetailsScrollTopRef.current = inspectDetailsRef.current?.scrollTop ?? 0;
      restoreSkillContextOnCloseRef.current = true;
    }
    lastCardTriggerRef.current = trigger;
    cardDetailRef.current = card;
    setSelectedCardDetail(card);
  }, []);
  const closeCardDetail = useCallback(() => {
    if (!cardDetailRef.current) return false;
    cardDetailRef.current = null;
    restoreSkillContextOnCloseRef.current = true;
    setSelectedCardDetail(null);
    return true;
  }, []);
  const updateSkillDescriptionScrollable = useCallback(() => {
    const description = skillDescriptionRef.current;
    const scrollable = Boolean(description && description.scrollHeight > description.clientHeight + 1);
    setSkillDescriptionScrollable((current) => current === scrollable ? current : scrollable);
  }, []);
  useEffect(() => {
    if (!nestedCardDetailDismissRef) return;
    nestedCardDetailDismissRef.current = closeCardDetail;
    return () => {
      if (nestedCardDetailDismissRef.current === closeCardDetail) nestedCardDetailDismissRef.current = null;
    };
  }, [closeCardDetail, nestedCardDetailDismissRef]);
  useLayoutEffect(() => {
    const wasOpen = previousCardDetailRef.current !== null;
    previousCardDetailRef.current = selectedCardDetail;
    if (wasOpen && !selectedCardDetail && restoreSkillContextOnCloseRef.current) {
      restoreSkillContextOnCloseRef.current = false;
      previousDetailKeyRef.current = selectedDetailKey;
      if (expandedSkillName) {
        if (inspectDetailsRef.current) inspectDetailsRef.current.scrollTop = priorDetailsScrollTopRef.current;
        if (skillDescriptionRef.current) skillDescriptionRef.current.scrollTop = priorSkillScrollTopRef.current;
      }
      const trigger = lastCardTriggerRef.current;
      lastCardTriggerRef.current = null;
      trigger?.focus({ preventScroll: true });
      return;
    }
    if (previousDetailKeyRef.current !== selectedDetailKey) {
      previousDetailKeyRef.current = selectedDetailKey;
      if (inspectDetailsRef.current) inspectDetailsRef.current.scrollTop = 0;
      if (skillDescriptionRef.current) skillDescriptionRef.current.scrollTop = 0;
      if (cardRulesRef.current) cardRulesRef.current.scrollTop = 0;
    }
  }, [expandedSkillName, selectedCardDetail, selectedDetailKey]);
  useEffect(() => {
    const description = skillDescriptionRef.current;
    if (!description) return;
    const observer = new ResizeObserver(updateSkillDescriptionScrollable);
    observer.observe(description);
    if (description.parentElement) observer.observe(description.parentElement);
    const frame = requestAnimationFrame(updateSkillDescriptionScrollable);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [expandedSkill?.name, expandedSkill?.description, selectedCardDetail, updateSkillDescriptionScrollable]);
  const inspectorRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const inspector = inspectorRef.current;
    const shell = inspector?.closest<HTMLElement>(".opponent-inspection-floating-shell");
    const layer = shell?.parentElement;
    const stage = layer?.closest<HTMLElement>(".interaction-stage-inspect-only");
    const table = stage?.closest<HTMLElement>(".play-table");
    if (!inspector || !shell || !layer || !stage || !table) return;

    const dock = document.querySelector<HTMLElement>(".local-player-dock");
    const hand = document.querySelector<HTMLElement>(".local-hand-rail");
    const activityChip = table.querySelector<HTMLElement>(".public-activity-chip");
    const playerBoard = table.querySelector<HTMLElement>(".player-board");
    const obstacleSelectors = [
      ".public-activity-chip",
      ".stage-system-cluster",
      ".visible-countdown",
      ".effect-notice",
      ".turn-notice",
      "[data-public-card-announcement='true']",
      ".public-card-journey-card",
      ".played-card-stage",
      ".harvest-choice-panel",
      ".target-card-picker-overlay",
      ".target-card-picker-panel",
    ];
    const obstacleSelector = obstacleSelectors.join(",");
    // In the phone top-row layout, the owner-approved Inspector anchor may
    // cover H4 narration. Keep H4 observed and keep it as a side-column
    // obstacle, but don't push the top-row panel below it.
    const topRowObstacleSelector = obstacleSelectors
      .filter((selector) => selector !== "[data-public-card-announcement='true']")
      .join(",");
    let seats = Array.from(table.querySelectorAll<HTMLElement>(".player-board [data-player-anchor]"));
    const visualViewport = window.visualViewport;
    const mobilePhone = () => window.matchMedia("(max-width: 520px)").matches;
    const mobileFiveSeat = () => mobilePhone()
      && playerBoard?.dataset.playerCount === "5"
      && table.dataset.seatTopology === "side-column";
    let queuedFrame = 0;
    let observedResizeTargets = new Set<Element>();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => scheduleMeasure());
    const visibleRect = (element: HTMLElement | null | undefined) => {
      if (!element) return null;
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0
        || rect.width <= 0 || rect.height <= 0) return null;
      return rect;
    };
    let revealSuspended = false;
    let revealFocusReturn: HTMLElement | null = null;
    let revealFocusProxy: HTMLElement | null = null;
    const setRevealSuspended = (next: boolean) => {
      if (next === revealSuspended) return;
      if (next) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && shell.contains(active)) {
          revealFocusReturn = active;
          const currentSeat = Array.from(table.querySelectorAll<HTMLElement>(".player-board [data-player-anchor]"))
            .find((seat) => seat.dataset.playerAnchor === player.id);
          revealFocusProxy = currentSeat?.querySelector<HTMLElement>(
            ".opponent-seat-inspect-button:not([disabled]), .opponent-hero-target:not([disabled])",
          ) ?? null;
          if (revealFocusProxy) revealFocusProxy.focus({ preventScroll: true });
          else active.blur();
        }
        layer.dataset.publicRevealSuspended = "true";
        layer.setAttribute("aria-hidden", "true");
        layer.inert = true;
        revealSuspended = true;
        return;
      }
      delete layer.dataset.publicRevealSuspended;
      layer.removeAttribute("aria-hidden");
      layer.inert = false;
      revealSuspended = false;
      const currentInspector = layer.querySelector<HTMLElement>(".opponent-inspection-panel");
      if (revealFocusReturn?.isConnected && revealFocusProxy?.isConnected
        && document.activeElement === revealFocusProxy
        && currentInspector?.dataset.inspectPlayerId === player.id) {
        revealFocusReturn.focus({ preventScroll: true });
      }
      revealFocusReturn = null;
      revealFocusProxy = null;
    };
    const updateRevealPriority = () => {
      const shellStyle = window.getComputedStyle(shell);
      const shellRect = shell.getBoundingClientRect();
      const shellAvailable = shellStyle.display !== "none"
        && (revealSuspended || shellStyle.visibility !== "hidden" && Number(shellStyle.opacity) !== 0)
        && shellRect.width > 0 && shellRect.height > 0;
      const shouldSuspend = shellAvailable && Array.from(table.querySelectorAll<HTMLElement>(
        '.public-card-journey-card[data-public-card-journey-phase="reveal"]',
      )).some((card) => {
        const cardStyle = window.getComputedStyle(card);
        const cardRect = card.getBoundingClientRect();
        return cardStyle.display !== "none" && cardStyle.visibility !== "hidden" && Number(cardStyle.opacity) !== 0
          && cardRect.width > 0 && cardRect.height > 0
          && cardRect.left < shellRect.right && shellRect.left < cardRect.right
          && cardRect.top < shellRect.bottom && shellRect.top < cardRect.bottom;
      });
      setRevealSuspended(shouldSuspend);
    };
    const observeCurrentTargets = () => {
      seats = Array.from(table.querySelectorAll<HTMLElement>(".player-board [data-player-anchor]"));
      if (!observer) return;
      const targets = new Set<Element>([
        table,
        layer,
        stage,
        playerBoard,
        dock,
        hand,
        ...seats,
        ...Array.from(table.querySelectorAll<HTMLElement>(obstacleSelector)),
      ].filter((element): element is HTMLElement => Boolean(element)));
      for (const target of observedResizeTargets) if (!targets.has(target)) observer.unobserve(target);
      for (const target of targets) if (!observedResizeTargets.has(target)) observer.observe(target);
      observedResizeTargets = targets;
    };
    const scheduleMeasure = () => {
      if (queuedFrame) return;
      queuedFrame = requestAnimationFrame(() => {
        queuedFrame = 0;
        observeCurrentTargets();
        measure();
      });
    };
    const measure = () => {
      // TEST SWITCH can reuse the seat nodes while changing their projected
      // player anchors in place. Always resolve the selected Hero from the
      // current DOM instead of retaining a prior viewer's seat list.
      seats = Array.from(table.querySelectorAll<HTMLElement>(".player-board [data-player-anchor]"));
      const layerRect = layer.getBoundingClientRect();
      const viewportTop = visualViewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (visualViewport?.height ?? window.innerHeight);
      const targetSeat = seats.find((seat) => seat.dataset.playerAnchor === player.id) ?? null;
      const targetIsTopSeat = targetSeat?.dataset.sideColumn === "top"
        || Boolean(targetSeat && !targetSeat.dataset.sideColumn && table.dataset.seatTopology === "top-row");
      const mobileTopRowSeat = Boolean(mobilePhone() && playerCount >= 4 && playerCount <= 6 && targetSeat && targetIsTopSeat);
      if (mobileTopRowSeat && targetSeat) {
        shell.style.marginTop = "0px";
        shell.style.position = "absolute";
        shell.style.right = "auto";
        shell.style.bottom = "auto";
        shell.style.transform = "none";
        shell.style.height = "";
        shell.style.maxHeight = "";
        shell.style.maxWidth = "none";
        inspector.style.maxHeight = "";

        const tableRect = table.getBoundingClientRect();
        const seatRect = targetSeat.getBoundingClientRect();
        const viewLeft = visualViewport?.offsetLeft ?? 0;
        const viewRight = viewLeft + (visualViewport?.width ?? window.innerWidth);
        const safeLeft = Math.max(tableRect.left + 8, viewLeft + 8);
        const safeRight = Math.min(tableRect.right - 8, viewRight - 8);
        const safeWidth = Math.max(0, safeRight - safeLeft);
        shell.style.width = `${Math.min(280, safeWidth)}px`;

        const naturalShellRect = shell.getBoundingClientRect();
        const shellWidth = naturalShellRect.width;
        const preferredLeft = seatRect.left + seatRect.width / 2 - shellWidth / 2;
        const maxLeft = Math.max(safeLeft, safeRight - shellWidth);
        const shellLeft = Math.min(Math.max(preferredLeft, safeLeft), maxLeft);
        const preferredTop = seatRect.bottom + 8;
        const safeTop = Math.max(tableRect.top + 2, viewportTop + 2, preferredTop);
        const safeBottom = Math.max(safeTop, Math.min(
          tableRect.bottom - 4,
          viewportBottom - 4,
          (visibleRect(dock)?.top ?? Number.POSITIVE_INFINITY) - 8,
          (visibleRect(hand)?.top ?? Number.POSITIVE_INFINITY) - 8,
        ));
        const obstacleElements = [
          ...Array.from(table.querySelectorAll<HTMLElement>(topRowObstacleSelector)),
          ...seats.filter((seat) => seat !== targetSeat),
        ];
        const obstacles = obstacleElements.flatMap((element) => {
          const rect = visibleRect(element);
          return rect && rect.right > shellLeft + 2 && rect.left < shellLeft + shellWidth - 2 ? [rect] : [];
        });
        let verticalSpaces: Array<{ top: number; bottom: number }> = [{ top: safeTop, bottom: safeBottom }];
        for (const rect of obstacles) {
          const blockedTop = Math.max(safeTop, rect.top - 8);
          const blockedBottom = Math.min(safeBottom, rect.bottom + 8);
          if (blockedBottom <= blockedTop) continue;
          verticalSpaces = verticalSpaces.flatMap((space) => {
            if (blockedBottom <= space.top || blockedTop >= space.bottom) return [space];
            const remaining: Array<{ top: number; bottom: number }> = [];
            if (blockedTop > space.top) remaining.push({ top: space.top, bottom: blockedTop });
            if (blockedBottom < space.bottom) remaining.push({ top: blockedBottom, bottom: space.bottom });
            return remaining;
          });
        }
        const fullHeight = naturalShellRect.height;
        const fullPanelSpaces = verticalSpaces.filter((space) => space.bottom - space.top >= fullHeight);
        const placement = fullPanelSpaces.length
          ? fullPanelSpaces.map((space) => ({
            top: Math.min(Math.max(preferredTop, space.top), space.bottom - fullHeight),
            height: fullHeight,
          })).sort((a, b) => Math.abs(a.top - preferredTop) - Math.abs(b.top - preferredTop))[0]
          : verticalSpaces.map((space) => ({
            top: space.top,
            height: Math.max(0, space.bottom - space.top),
          })).sort((a, b) => b.height - a.height || Math.abs(a.top - preferredTop) - Math.abs(b.top - preferredTop))[0]
            ?? { top: safeTop, height: 0 };
        const safePanelHeight = Math.min(fullHeight, placement.height);
        shell.style.left = `${shellLeft - layerRect.left}px`;
        shell.style.top = `${placement.top - layerRect.top}px`;
        shell.style.maxHeight = `${safePanelHeight}px`;
        const shellStyle = window.getComputedStyle(shell);
        const shellVerticalInsets = [
          shellStyle.borderTopWidth,
          shellStyle.borderBottomWidth,
          shellStyle.paddingTop,
          shellStyle.paddingBottom,
        ].reduce((total, value) => total + (Number.parseFloat(value) || 0), 0);
        inspector.style.maxHeight = `${Math.max(0, safePanelHeight - shellVerticalInsets)}px`;
        updateRevealPriority();
        return;
      }

      if (mobileFiveSeat() && targetSeat && (targetSeat.dataset.sideColumn === "left" || targetSeat.dataset.sideColumn === "right")) {
        shell.style.marginTop = "0px";
        shell.style.position = "absolute";
        shell.style.right = "auto";
        shell.style.bottom = "auto";
        shell.style.transform = "none";
        shell.style.width = "";
        shell.style.maxWidth = "";
        shell.style.height = "";
        shell.style.maxHeight = "";
        inspector.style.maxHeight = "";

        const naturalShellRect = shell.getBoundingClientRect();
        const seatRect = targetSeat.getBoundingClientRect();
        const side = targetSeat.dataset.sideColumn;
        const inspectButtonRect = visibleRect(targetSeat.querySelector<HTMLElement>(".opponent-seat-inspect-button"));
        const viewLeft = visualViewport?.offsetLeft ?? 0;
        const viewRight = viewLeft + (visualViewport?.width ?? window.innerWidth);
        const safeLeft = Math.max(layerRect.left + 2, viewLeft + 2);
        const safeRight = Math.min(layerRect.right - 2, viewRight - 2);
        const safeTop = Math.max(layerRect.top - 8, viewportTop);
        const safeBottom = Math.min(
          layerRect.bottom,
          viewportBottom - 4,
          (visibleRect(dock)?.top ?? Number.POSITIVE_INFINITY) - 8,
          (visibleRect(hand)?.top ?? Number.POSITIVE_INFINITY) - 8,
        );
        const shellWidth = naturalShellRect.width;
        const horizontalGap = 6;
        const preferredLeft = side === "left"
          ? Math.max(seatRect.right, inspectButtonRect?.right ?? seatRect.right) + horizontalGap
          : Math.min(seatRect.left, inspectButtonRect?.left ?? seatRect.left) - horizontalGap - shellWidth;
        const minLeft = safeLeft;
        const maxLeft = safeRight - shellWidth;
        const shellLeft = Math.min(Math.max(preferredLeft, minLeft), maxLeft);
        const idealTop = seatRect.top + seatRect.height / 2 - naturalShellRect.height / 2;
        const obstacles = Array.from(table.querySelectorAll<HTMLElement>(obstacleSelector)).flatMap((element) => {
          const rect = visibleRect(element);
          return rect && rect.right > shellLeft + 2 && rect.left < shellLeft + shellWidth - 2 ? [rect] : [];
        });
        const fullHeight = naturalShellRect.height;
        const availableTop = Math.min(Math.max(safeTop, viewportTop), safeBottom);
        const availableBottom = Math.max(availableTop, safeBottom);
        let verticalSpaces: Array<{ top: number; bottom: number }> = [{ top: availableTop, bottom: availableBottom }];
        for (const rect of obstacles) {
          const blockedTop = Math.max(availableTop, rect.top - 8);
          const blockedBottom = Math.min(availableBottom, rect.bottom + 8);
          if (blockedBottom <= blockedTop) continue;
          verticalSpaces = verticalSpaces.flatMap((space) => {
            if (blockedBottom <= space.top || blockedTop >= space.bottom) return [space];
            const remaining: Array<{ top: number; bottom: number }> = [];
            if (blockedTop > space.top) remaining.push({ top: space.top, bottom: blockedTop });
            if (blockedBottom < space.bottom) remaining.push({ top: blockedBottom, bottom: space.bottom });
            return remaining;
          });
        }
        const fullPanelSpaces = verticalSpaces.filter((space) => space.bottom - space.top >= fullHeight);
        const placementOptions = fullPanelSpaces.length
          ? fullPanelSpaces.map((space) => ({
            top: Math.min(Math.max(idealTop, space.top), space.bottom - fullHeight),
            height: fullHeight,
          }))
          : verticalSpaces.map((space) => {
            const height = Math.max(0, space.bottom - space.top);
            return { top: Math.min(Math.max(idealTop, space.top), space.bottom - height), height };
          });
        const placement = placementOptions.sort((a, b) => (
          Math.abs(a.top - idealTop) - Math.abs(b.top - idealTop)
        ))[0] ?? { top: availableTop, height: 0 };
        const safePanelHeight = Math.min(fullHeight, placement.height);
        shell.style.left = `${shellLeft - layerRect.left}px`;
        shell.style.top = `${placement.top - layerRect.top}px`;
        shell.style.maxHeight = `${safePanelHeight}px`;
        const shellStyle = window.getComputedStyle(shell);
        const shellVerticalInsets = [
          shellStyle.borderTopWidth,
          shellStyle.borderBottomWidth,
          shellStyle.paddingTop,
          shellStyle.paddingBottom,
        ].reduce((total, value) => total + (Number.parseFloat(value) || 0), 0);
        inspector.style.maxHeight = `${Math.max(0, safePanelHeight - shellVerticalInsets)}px`;
        updateRevealPriority();
        return;
      }

      shell.style.position = "";
      shell.style.left = "";
      shell.style.top = "";
      shell.style.right = "";
      shell.style.bottom = "";
      shell.style.transform = "";
      shell.style.marginTop = "";
      shell.style.width = "";
      shell.style.maxWidth = "";
      let panelTop = Math.max(layerRect.top + 4, viewportTop + 12);
      if (table.dataset.seatTopology === "top-row") {
        for (const seat of seats) panelTop = Math.max(panelTop, seat.getBoundingClientRect().bottom + 12);
      }
      const shellRect = shell.getBoundingClientRect();
      const shellLeft = layerRect.left + (layerRect.width - shellRect.width) / 2;
      const shellRight = shellLeft + shellRect.width;
      const obstacleRects = [activityChip, ...table.querySelectorAll<HTMLElement>(".visible-countdown")].flatMap((element) => {
        const rect = visibleRect(element);
        if (!rect || rect.right <= shellLeft || rect.left >= shellRight) return [];
        return [rect];
      });
      for (const rect of obstacleRects) {
        if (rect.top < panelTop && rect.bottom + 8 > panelTop) panelTop = rect.bottom + 8;
      }
      const obstacleBottomLimit = obstacleRects.reduce((limit, rect) => (
        rect.top > panelTop ? Math.min(limit, rect.top - 8) : limit
      ), Number.POSITIVE_INFINITY);
      const safePanelBottom = Math.min(
        layerRect.bottom - 12,
        (dock?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY) - 12,
        (hand?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY) - 12,
        viewportBottom - 12,
        obstacleBottomLimit,
      );
      const safePanelHeight = Math.max(0, safePanelBottom - panelTop);
      shell.style.marginTop = `${Math.max(0, panelTop - (layerRect.top + 4))}px`;
      shell.style.maxHeight = `${safePanelHeight}px`;
      const shellStyle = window.getComputedStyle(shell);
      const shellVerticalInsets = [
        shellStyle.borderTopWidth,
        shellStyle.borderBottomWidth,
        shellStyle.paddingTop,
        shellStyle.paddingBottom,
      ].reduce((total, value) => total + (Number.parseFloat(value) || 0), 0);
      inspector.style.maxHeight = `${Math.max(0, safePanelHeight - shellVerticalInsets)}px`;
      updateRevealPriority();
    };

    const mutationObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => scheduleMeasure());
    if (playerBoard) {
      mutationObserver?.observe(playerBoard, {
        attributes: true,
        subtree: true,
        childList: true,
        attributeFilter: ["data-player-anchor", "data-player-count", "data-side-column", "data-side-row", "style"],
      });
    }
    mutationObserver?.observe(table, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-seat-topology", "data-public-card-journey-phase"],
    });
    measure();
    const frame = requestAnimationFrame(measure);
    observeCurrentTargets();
    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("orientationchange", scheduleMeasure);
    visualViewport?.addEventListener("resize", scheduleMeasure);
    visualViewport?.addEventListener("scroll", scheduleMeasure);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(queuedFrame);
      observer?.disconnect();
      mutationObserver?.disconnect();
      if (revealSuspended) {
        delete layer.dataset.publicRevealSuspended;
        layer.removeAttribute("aria-hidden");
        layer.inert = false;
        revealSuspended = false;
        revealFocusReturn = null;
        revealFocusProxy = null;
      }
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("orientationchange", scheduleMeasure);
      visualViewport?.removeEventListener("resize", scheduleMeasure);
      visualViewport?.removeEventListener("scroll", scheduleMeasure);
    };
  }, [player.id]);
  const inspectionEquipmentSlots = [
    { slot: "weapon", label: "Weapon" },
    { slot: "armor", label: "Armour" },
    { slot: "defensiveHorse", label: "+1 Horse" },
    { slot: "offensiveHorse", label: "−1 Horse" },
  ] as const;
  const inspectionEquipmentBySlot = new Map<string, Card>();
  const extraEquipmentCards: Card[] = [];
  for (const card of player.equipmentCards) {
    const slot = cardDefinition(card.kind).equipmentSlot;
    if (slot && !inspectionEquipmentBySlot.has(slot)) inspectionEquipmentBySlot.set(slot, card);
    else extraEquipmentCards.push(card);
  }
  const visibleJudgementCards = player.judgementCards.slice(0, 2);
  const overflowJudgementCards = player.judgementCards.slice(2);
  const renderInspectionCard = (card: Card, { hidden = false, equipmentMiniature = false, inspectionSlot }: { hidden?: boolean; equipmentMiniature?: boolean; inspectionSlot?: string } = {}) => {
    const selected = selectedCardDetail?.id === card.id;
    const arrivalPending = equipmentMiniature && Boolean(equipmentArrivalPendingIds?.has(card.id));
    return <button key={card.id} type="button" className={`opponent-inspection-card${equipmentMiniature ? " opponent-inspection-equipment-card" : ""}${arrivalPending ? " equipment-arrival-pending" : ""}`} data-inspector-slot={inspectionSlot} data-equipment-arrival-pending={arrivalPending ? "true" : undefined} style={{ visibility: hidden ? "hidden" : "visible" }} aria-label={`Explain ${cardDefinition(card.kind).name}`} aria-controls={detailsId} aria-pressed={selected} onClick={(event) => { event.stopPropagation(); openCardDetail(card, event.currentTarget); }}><CardFace card={card} density="miniature" /></button>;
  };
  const identityCaption = <div className="hero-focus-inspect-identity-caption">
    <div className="hero-focus-identity-row">
      <span className="hero-focus-identity-name hero-focus-identity-hero" aria-label={hero?.name ?? "Unknown Hero"} title={hero?.name ?? "Unknown Hero"}>{hero?.name ?? "Unknown Hero"}</span>
      <small className="hero-focus-identity-stat">HP {player.hp ?? "?"}/{player.maxHp ?? "?"}</small>
    </div>
    <div className="hero-focus-identity-row">
      <span className="hero-focus-identity-name hero-focus-identity-player" aria-label={player.name} title={player.name}>{player.name}</span>
      <small className="hero-focus-identity-stat" data-public-hand-count={player.handCount}>Hand · {player.handCount}</small>
    </div>
  </div>;
  return <section ref={inspectorRef} key={player.id} id={baseId} className="hero-focus hero-focus-inspect opponent-inspection-panel" aria-label={`${player.name} opponent inspection`} data-hero-focus-mode="INSPECT" data-inspect-player-id={player.id} data-inspector-layout="content-wrapped" data-inspector-player-count={playerCount}>
    <div className="hero-focus-body">
      <div className="hero-focus-inspect-portrait-column">
        <span className={hero ? "hero-focus-portrait" : "hero-focus-portrait hero-focus-portrait-empty"} data-hero-id={hero?.id}>{hero ? <HeroPortrait hero={hero} /> : "?"}</span>
      </div>
      <div className="hero-focus-inspect-main">
        <div className="hero-focus-inspect-upper">
          <div className="hero-focus-identity">
            <div className="hero-focus-inspect-profile">
              {identityCaption}
              <section className="opponent-inspection-zone hero-focus-inspect-public-skills" aria-label="Public Skills">
                <h3>Public Skills</h3>
                <div className="hero-focus-inspect-skills">{skills.length ? skills.map((skill) => {
                  const expanded = expandedSkillName === skill.name && !selectedCardDetail;
                  return <button type="button" className="hero-focus-inspect-skill" key={skill.name} aria-label={`Show ${skill.name} description`} aria-expanded={expanded} aria-pressed={expanded} aria-controls={detailsId} onClick={() => {
                    setSkillDescriptionScrollable(false);
                    if (cardDetailRef.current) {
                      cardDetailRef.current = null;
                      setSelectedCardDetail(null);
                      restoreSkillContextOnCloseRef.current = false;
                      lastCardTriggerRef.current = null;
                      setExpandedSkillName(skill.name);
                      return;
                    }
                    setExpandedSkillName(skill.name);
                  }}>{skill.name}</button>;
                }) : <span className="opponent-inspection-empty">None</span>}</div>
              </section>
            </div>
          </div>
        </div>
        <div className="hero-focus-inspect-public-zones">
          <section className="opponent-inspection-zone hero-focus-inspect-judgement" aria-label="Judgement Zone">
            <h3>Judgement</h3>
            <div className="opponent-inspection-card-row opponent-inspection-slot-row opponent-inspection-judgement-slots">
              {Array.from({ length: 2 }, (_, index) => {
                const card = visibleJudgementCards[index];
                return card
                  ? renderInspectionCard(card, { hidden: judgementInFlight?.has(card.id), inspectionSlot: `judgement-${index + 1}` })
                  : <span key={`judgement-empty-${index + 1}`} className="opponent-inspection-empty-slot" data-inspector-slot={`judgement-${index + 1}`} role="img" aria-label={`Empty Judgement slot ${index + 1}`} />;
              })}
            </div>
            {overflowJudgementCards.length > 0 && <details className="opponent-inspection-overflow">
              <summary aria-label={`Show ${overflowJudgementCards.length} more Judgement cards`}>+{overflowJudgementCards.length}</summary>
              <div className="opponent-inspection-overflow-row">
                {overflowJudgementCards.map((card) => renderInspectionCard(card, { hidden: judgementInFlight?.has(card.id) }))}
              </div>
            </details>}
          </section>
          <section className="opponent-inspection-zone hero-focus-inspect-equipment" aria-label="Equipment">
            <h3>Equipment</h3>
            <div className="opponent-inspection-card-row opponent-inspection-slot-row opponent-inspection-equipment-slots">
              {inspectionEquipmentSlots.map(({ slot, label }) => {
                const card = inspectionEquipmentBySlot.get(slot);
                return card
                  ? renderInspectionCard(card, { equipmentMiniature: true, inspectionSlot: slot })
                  : <span key={`equipment-empty-${slot}`} className="opponent-inspection-empty-slot" data-inspector-slot={slot} role="img" aria-label={`Empty ${label} slot`} />;
              })}
            </div>
            {extraEquipmentCards.length > 0 && <details className="opponent-inspection-overflow">
              <summary aria-label={`Show ${extraEquipmentCards.length} more Equipment cards`}>+{extraEquipmentCards.length}</summary>
              <div className="opponent-inspection-overflow-row">
                {extraEquipmentCards.map((card) => renderInspectionCard(card, { equipmentMiniature: true }))}
              </div>
            </details>}
          </section>
        </div>
      </div>
    </div>
    <div ref={inspectDetailsRef} id={detailsId} className="hero-focus-inspect-details hero-focus-context">
      {selectedCardDetail ? (() => {
        const definition = cardDefinition(selectedCardDetail.kind);
        return <section className="hero-focus-inspect-card-detail" data-inspector-card-detail="true" aria-label={`${definition.name} public card explanation`}>
          <small className="hero-focus-inspect-detail-kicker">PUBLIC CARD DETAILS</small>
          <small className="hero-focus-inspect-card-metadata">{selectedCardDetail.rank}{selectedCardDetail.suit} · {definition.category.toUpperCase()} CARD</small>
          <h4 className="hero-focus-inspect-card-name">{definition.name}</h4>
          <p ref={cardRulesRef} className="hero-focus-inspect-card-rules">{definition.rules}</p>
        </section>;
      })() : expandedSkill && <>
        <section className="hero-focus-inspect-skill-detail" aria-label={`${expandedSkill.name} skill details`}>
          <small className="hero-focus-inspect-detail-kicker">HERO SKILL</small>
          <h4 className="hero-focus-inspect-skill-name">{expandedSkill.name}</h4>
          {skillDescriptionScrollable && <small className="hero-focus-inspect-scroll-hint" aria-hidden="true">Scroll to read the full skill</small>}
          <p ref={skillDescriptionRef} className="hero-focus-inspect-skill-description" id={`${baseId}-skill-${expandedSkill.name.replace(/[^a-zA-Z0-9_-]/g, "-")}`} role="region" aria-label={`${expandedSkill.name} description`}>{expandedSkill.description}</p>
        </section>
      </>}
    </div>
  </section>;
}

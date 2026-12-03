import { useEffect, useRef, type MutableRefObject } from "react";
import { recordAttackDodgeUxTrace } from "../../attack-dodge-ux-trace";

export type PublicPresentationTraceSample = {
    identityKey: string;
    viewerId: string | null;
    layoutEpoch: string;
    visualPhase: string | null;
    actualCardRect: { left: number; top: number; width: number; height: number } | null;
    targetParkingRect: { left: number; top: number; width: number; height: number } | null;
    authorAnchorRect: { left: number; top: number; width: number; height: number } | null;
    monotonicMs: number;
  };

export function usePublicPresentationTraceSampleRef() {
  return useRef<PublicPresentationTraceSample | null>(null);
}

export function usePublicPresentationTrace(
  snapshotJson: string | null,
  roomCode: string,
  publicRootTraceLastSampleRef: MutableRefObject<PublicPresentationTraceSample | null>,
) {
  useEffect(() => {
    if (!snapshotJson) return;
    recordAttackDodgeUxTrace("pipeline-state", JSON.parse(snapshotJson) as Record<string, unknown>);
    const traceSnapshot = JSON.parse(snapshotJson) as {
      presentation?: {
        interaction?: {
          interactionId?: string | null;
          rootFrameId?: string | null;
          activeFrameId?: string | null;
          checkpointId?: string | null;
          presentationRevision?: number | null;
          stage?: string | null;
          currentParticipantId?: string | null;
        } | null;
        groupRootCardProof?: {
          server?: { semantics?: string; interactionId?: string; rootFrameId?: string; rootEventId?: string; rootCardId?: string; sourceId?: string } | null;
          client?: { semantics?: string; interactionId?: string; rootFrameId?: string; rootEventId?: string; rootCardId?: string; sourceId?: string } | null;
          settlement?: { semantics?: string; interactionId?: string; rootFrameId?: string; rootEventId?: string; rootCardId?: string; sourceId?: string } | null;
        } | null;
      };
      publicCardDisplay?: {
        eventId?: string | null;
        publicCardId?: string | null;
        publicActorId?: string | null;
        rootEventId?: string | null;
        rootCardId?: string | null;
        actualAuthorId?: string | null;
        interactionId?: string | null;
        rootFrameId?: string | null;
        publicViewerId?: string | null;
        currentParticipantId?: string | null;
        semanticStage?: string | null;
        phaseNotice?: string | null;
        rootCardKind?: string | null;
        candidateRendererKind?: string | null;
        candidateMotionType?: string | null;
        settlementOutcome?: string | null;
        responseEventId?: string | null;
      };
    };
    const shell = document.querySelector<HTMLElement>(".game-shell");
    if (!shell) return;
    let lastDomSignature = "";
    const displayTrace = traceSnapshot.publicCardDisplay ?? {};
    const serverInteraction = traceSnapshot.presentation?.interaction ?? null;
    const serverRootProof = traceSnapshot.presentation?.groupRootCardProof?.server
      ?? traceSnapshot.presentation?.groupRootCardProof?.settlement
      ?? null;
    const clientRootProof = traceSnapshot.presentation?.groupRootCardProof?.client ?? null;
    const traceRootEventId = serverRootProof?.rootEventId ?? clientRootProof?.rootEventId ?? displayTrace.rootEventId ?? null;
    const traceRootCardId = serverRootProof?.rootCardId ?? clientRootProof?.rootCardId ?? displayTrace.rootCardId ?? null;
    const traceRootAuthorId = serverRootProof?.sourceId ?? clientRootProof?.sourceId ?? displayTrace.actualAuthorId ?? null;
    const serverRootIdentity = serverRootProof ? {
      interactionId: serverRootProof.interactionId ?? null,
      rootFrameId: serverRootProof.rootFrameId ?? null,
      rootEventId: serverRootProof.rootEventId ?? null,
      physicalCardId: serverRootProof.rootCardId ?? null,
      actualAuthorId: serverRootProof.sourceId ?? null,
      semantics: serverRootProof.semantics ?? null,
      checkpointId: serverInteraction?.checkpointId ?? null,
      presentationRevision: serverInteraction?.presentationRevision ?? null,
    } : null;
    const clientRootIdentity = clientRootProof ? {
      interactionId: clientRootProof.interactionId ?? null,
      rootFrameId: clientRootProof.rootFrameId ?? null,
      rootEventId: clientRootProof.rootEventId ?? null,
      physicalCardId: clientRootProof.rootCardId ?? null,
      actualAuthorId: clientRootProof.sourceId ?? null,
      semantics: clientRootProof.semantics ?? null,
    } : null;
    const selectedPresenterIdentity = {
      interactionId: displayTrace.interactionId ?? null,
      rootFrameId: displayTrace.rootFrameId ?? null,
      checkpointId: displayTrace.checkpointId ?? null,
      presentationRevision: displayTrace.presentationRevision ?? null,
      rootEventId: displayTrace.rootEventId ?? null,
      physicalCardId: displayTrace.rootCardId ?? null,
      actualAuthorId: displayTrace.actualAuthorId ?? null,
      rendererKind: displayTrace.candidateRendererKind ?? null,
      motionType: displayTrace.candidateMotionType ?? null,
      semanticStage: displayTrace.semanticStage ?? null,
      currentParticipantId: displayTrace.currentParticipantId ?? null,
      viewerId: displayTrace.publicViewerId ?? null,
    };
    const rootIdentityComparison = {
      serverProofMatchesInteraction: serverRootProof && serverInteraction ? {
        interactionId: serverRootProof.interactionId === serverInteraction.interactionId,
        rootFrameId: serverRootProof.rootFrameId === serverInteraction.rootFrameId,
      } : null,
      clientProofMatchesServer: serverRootIdentity && clientRootIdentity ? {
        interactionId: clientRootIdentity.interactionId === serverRootIdentity.interactionId,
        rootFrameId: clientRootIdentity.rootFrameId === serverRootIdentity.rootFrameId,
        rootEventId: clientRootIdentity.rootEventId === serverRootIdentity.rootEventId,
        physicalCardId: clientRootIdentity.physicalCardId === serverRootIdentity.physicalCardId,
        actualAuthorId: clientRootIdentity.actualAuthorId === serverRootIdentity.actualAuthorId,
      } : null,
      presenterMatchesServer: serverRootIdentity ? {
        interactionId: selectedPresenterIdentity.interactionId === serverRootIdentity.interactionId,
        rootFrameId: selectedPresenterIdentity.rootFrameId === serverRootIdentity.rootFrameId,
        checkpointId: selectedPresenterIdentity.checkpointId === serverRootIdentity.checkpointId,
        presentationRevision: selectedPresenterIdentity.presentationRevision === serverRootIdentity.presentationRevision,
        rootEventId: selectedPresenterIdentity.rootEventId === serverRootIdentity.rootEventId,
        physicalCardId: selectedPresenterIdentity.physicalCardId === serverRootIdentity.physicalCardId,
        actualAuthorId: selectedPresenterIdentity.actualAuthorId === serverRootIdentity.actualAuthorId,
      } : null,
    };
    const trackedSelector = [
      ".interaction-stage",
      ".interaction-stage-inspect-only",
      ".opponent-inspection-floating-shell",
      ".table-resolution-layer",
      ".active-table-reveal",
      ".public-card-display",
      ".public-card-display .played-card",
      "[data-public-card-journey-event-id]",
      "[data-public-card-announcement='true']",
      ".effect-notice",
      ".public-activity-chip",
      ".opponent-player-card",
      ".local-player-dock",
      ".console-guidance",
      ".local-hand-rail",
      ".visible-countdown",
    ].join(",");
    const rectFor = (element: Element | null) => {
      if (!(element instanceof HTMLElement)) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: Math.round(rect.left * 10) / 10,
        top: Math.round(rect.top * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
        right: Math.round(rect.right * 10) / 10,
        bottom: Math.round(rect.bottom * 10) / 10,
      };
    };
    const safeAttributes = [
      "data-public-card-display", "data-public-card-renderer-kind", "data-public-card-visual-phase", "data-public-card-motion",
      "data-public-card-viewer-id", "data-public-card-interaction-id", "data-public-card-root-frame-id", "data-public-card-checkpoint-id",
      "data-public-card-presentation-revision", "data-public-card-event-id", "data-public-card-root-event-id", "data-public-card-id",
      "data-public-card-actor-id", "data-public-card-source-id", "data-public-card-target-id", "data-public-card-settlement-event-id",
      "data-public-card-settlement-outcome", "data-public-card-settlement-source-zone", "data-public-card-settlement-destination-zone",
      "data-public-card-settlement-affected-card-owner-id", "data-public-card-settlement-destination-owner-id",
      "data-public-card-settlement-card-id",
      "data-public-card-journey-event-id", "data-public-card-journey-actor-id", "data-public-card-journey-card-id",
      "data-public-card-journey-role", "data-public-card-journey-phase", "data-public-card-journey-size",
      "data-public-card-journey-layout-reason", "data-public-card-journey-reveal-started-at", "data-public-card-journey-target-left",
      "data-public-card-journey-target-top", "data-public-card-journey-target-width", "data-public-card-journey-target-height",
      "data-settlement-event-id", "data-settlement-card-id", "data-player-anchor",
      "data-public-card-announcement-key", "data-public-card-announcement-event-id", "data-public-card-copy-anchor-event-id",
      "data-public-h4-event-id", "data-public-h4-public-sequence", "data-public-h4-owner",
      "data-effect-notice-event-id", "data-seat-topology", "data-countdown-urgency",
    ];
    const attributesFor = (element: Element) => Object.fromEntries(safeAttributes.flatMap((name) => {
      const value = element.getAttribute(name);
      return value === null ? [] : [[name, value]];
    }));
    const parentPathFor = (element: HTMLElement) => {
      const path: Array<Record<string, unknown>> = [];
      let current: HTMLElement | null = element;
      while (current && shell.contains(current) && path.length < 12) {
        path.push({
          tag: current.tagName.toLowerCase(),
          classes: (current.getAttribute("class") ?? "").split(/\s+/u).filter(Boolean),
          attributes: attributesFor(current),
          rect: rectFor(current),
        });
        if (current.matches("[data-public-card-display], .active-table-reveal")) break;
        current = current.parentElement;
      }
      return path;
    };
    const measureDom = () => {
      const table = shell.querySelector<HTMLElement>(".play-table");
      const domNodes = Array.from(shell.querySelectorAll<HTMLElement>(trackedSelector)).slice(0, 96).map((element, index) => {
        const style = getComputedStyle(element);
        const owner = element.closest<HTMLElement>("[data-public-card-display]");
        return {
          index,
          classes: (element.getAttribute("class") ?? "").split(/\s+/u).filter(Boolean),
          attributes: attributesFor(element),
          ownerRendererKind: owner?.dataset.publicCardRendererKind ?? null,
          ownerEventId: owner?.dataset.publicCardEventId ?? null,
          rect: rectFor(element),
          connected: element.isConnected,
          clientRectCount: element.getClientRects().length,
          display: style.display,
          visibility: style.visibility,
          opacity: style.opacity,
          zIndex: style.zIndex,
        };
      });
      const cardElements = Array.from(shell.querySelectorAll<HTMLElement>([
        "[data-public-card-journey-event-id]",
        ".active-table-reveal [data-settlement-card-id]",
      ].join(",")));
      const cardInstances = cardElements.map((element) => {
        const journey = element.matches("[data-public-card-journey-event-id]");
        const activeReveal = element.closest(".active-table-reveal");
        const owner = element.closest<HTMLElement>("[data-public-card-display]");
        const face = element.matches(".played-card") ? element : element.querySelector<HTMLElement>(".played-card") ?? element;
        const actualRect = rectFor(face);
        const width = actualRect?.width ?? 0;
        const eventId = element.dataset.publicCardJourneyEventId
          ?? activeReveal?.getAttribute("data-settlement-event-id")
          ?? null;
        const cardId = element.dataset.publicCardJourneyCardId
          ?? element.dataset.settlementCardId
          ?? null;
        const visualPhase = element.dataset.publicCardJourneyPhase
          ?? owner?.dataset.publicCardVisualPhase
          ?? (activeReveal ? "ZONE_TRANSITION_REVEAL" : "UNKNOWN");
        const rendererKind = owner?.dataset.publicCardRendererKind
          ?? (activeReveal ? "public-zone-transition" : "unknown");
        const sizeClass = width >= 70 ? "FULL" : width <= 60 ? "PARKED" : "INTERMEDIATE";
        const targetRect = journey ? {
          left: Number(element.dataset.publicCardJourneyTargetLeft),
          top: Number(element.dataset.publicCardJourneyTargetTop),
          width: Number(element.dataset.publicCardJourneyTargetWidth),
          height: Number(element.dataset.publicCardJourneyTargetHeight),
        } : null;
        const instance = {
          eventId,
          publicCardId: cardId,
          publicActorId: element.dataset.publicCardJourneyActorId ?? owner?.dataset.publicCardActorId
            ?? owner?.dataset.publicCardSourceId ?? null,
          rendererKind,
          motionType: owner?.dataset.publicCardMotion ?? null,
          visualPhase,
          sizeClass,
          actualCardRect: actualRect,
          targetParkingRect: targetRect,
          ownerEventId: owner?.dataset.publicCardEventId ?? null,
          ownerIdentity: owner ? {
            interactionId: owner.dataset.publicCardInteractionId ?? null,
            rootFrameId: owner.dataset.publicCardRootFrameId ?? null,
            checkpointId: owner.dataset.publicCardCheckpointId ?? null,
            presentationRevision: owner.dataset.publicCardPresentationRevision
              ? Number(owner.dataset.publicCardPresentationRevision)
              : null,
            rootEventId: owner.dataset.publicCardRootEventId ?? null,
            physicalCardId: owner.dataset.publicCardId ?? null,
            actualAuthorId: owner.dataset.publicCardActorId ?? owner.dataset.publicCardSourceId ?? null,
          } : null,
          elementAttributes: attributesFor(element),
        };
        return eventId === traceRootEventId || Boolean(traceRootCardId && cardId === traceRootCardId)
          ? { ...instance, domPath: parentPathFor(element) }
          : instance;
      });
      const samePhysicalCardInstances = cardInstances.filter((instance) => Boolean(traceRootCardId && instance.publicCardId === traceRootCardId));
      const sameRootInstances = samePhysicalCardInstances.filter((instance) => instance.eventId === traceRootEventId
        && instance.publicActorId === traceRootAuthorId);
      const sameRootCounts = sameRootInstances.reduce((counts, instance) => {
        if (instance.sizeClass === "FULL") counts.fullSizeCount += 1;
        else if (instance.sizeClass === "PARKED") counts.parkedThumbnailCount += 1;
        else counts.intermediateCount += 1;
        return counts;
      }, { total: 0, fullSizeCount: 0, parkedThumbnailCount: 0, intermediateCount: 0 });
      sameRootCounts.total = sameRootInstances.length;
      const countsByCard = new Map<string, { fullSizeCount: number; parkedThumbnailCount: number; intermediateCount: number }>();
      for (const instance of cardInstances) {
        if (!instance.publicCardId) continue;
        const counts = countsByCard.get(instance.publicCardId) ?? { fullSizeCount: 0, parkedThumbnailCount: 0, intermediateCount: 0 };
        if (instance.sizeClass === "FULL") counts.fullSizeCount += 1;
        else if (instance.sizeClass === "PARKED") counts.parkedThumbnailCount += 1;
        else counts.intermediateCount += 1;
        countsByCard.set(instance.publicCardId, counts);
      }
      const announcementNodes = Array.from(shell.querySelectorAll<HTMLElement>("[data-public-card-announcement='true'], .effect-notice")).map((element) => ({
        kind: element.matches(".effect-notice") ? "effect-notice" : "public-card-announcement",
        key: element.getAttribute("data-public-card-announcement-key") ?? element.getAttribute("data-effect-notice-event-id"),
        eventId: element.getAttribute("data-public-card-announcement-event-id") ?? element.getAttribute("data-effect-notice-event-id"),
        semanticStage: traceSnapshot.presentation?.interaction?.stage ?? displayTrace.semanticStage ?? null,
        textKey: [
          displayTrace.rootCardKind ?? "unknown-card",
          traceSnapshot.presentation?.interaction?.stage ?? displayTrace.semanticStage ?? "unknown-stage",
          traceSnapshot.presentation?.interaction?.currentParticipantId ?? displayTrace.currentParticipantId ?? "no-participant",
          displayTrace.phaseNotice ?? "no-phase-notice",
          displayTrace.settlementOutcome ?? "no-settlement",
          displayTrace.responseEventId ?? "no-response",
        ].join("|"),
        rect: rectFor(element),
        visibility: getComputedStyle(element).visibility,
        display: getComputedStyle(element).display,
      }));
      const geometry = [
        { kind: "stage", selector: ".play-table" },
        { kind: "interaction-stage", selector: ".interaction-stage" },
        { kind: "opponent-seat", selector: ".opponent-player-card" },
        { kind: "local-dock", selector: ".local-player-dock" },
        { kind: "guidance", selector: ".console-guidance" },
        { kind: "hand-rail-bounds-only", selector: ".local-hand-rail" },
        { kind: "timer", selector: ".visible-countdown" },
        { kind: "activity-chip", selector: ".public-activity-chip" },
      ].flatMap(({ kind, selector }) => Array.from(shell.querySelectorAll<HTMLElement>(selector)).slice(0, 12).map((element) => ({
        kind,
        playerId: element.dataset.playerAnchor ?? null,
        rect: rectFor(element),
      })));
      const viewport = {
        width: Math.round(window.innerWidth * 10) / 10,
        height: Math.round(window.innerHeight * 10) / 10,
        devicePixelRatio: window.devicePixelRatio || 1,
        visualViewport: window.visualViewport ? {
          width: Math.round(window.visualViewport.width * 10) / 10,
          height: Math.round(window.visualViewport.height * 10) / 10,
          scale: Math.round(window.visualViewport.scale * 100) / 100,
        } : null,
      };
      const rootAuthorAnchor = geometry.find(({ kind, playerId }) => playerId === traceRootAuthorId
        && (kind === "opponent-seat" || kind === "local-dock")) ?? null;
      const currentRootInstance = sameRootInstances[0] ?? samePhysicalCardInstances[0] ?? null;
      const layoutEpoch = JSON.stringify({
        viewerId: displayTrace.publicViewerId ?? null,
        viewport,
        topology: table?.dataset.seatTopology ?? null,
        anchors: geometry.filter(({ kind }) => kind === "stage" || kind === "opponent-seat" || kind === "local-dock"),
      });
      const rootIdentityKey = [roomCode, traceRootEventId ?? "no-root-event", traceRootCardId ?? "no-root-card", traceRootAuthorId ?? "no-root-author"].join(":");
      const currentRootSample = traceRootEventId && traceRootCardId && traceRootAuthorId ? {
        identityKey: rootIdentityKey,
        viewerId: displayTrace.publicViewerId ?? null,
        layoutEpoch,
        visualPhase: currentRootInstance?.visualPhase ?? null,
        actualCardRect: currentRootInstance?.actualCardRect ?? null,
        targetParkingRect: currentRootInstance?.targetParkingRect ?? null,
        authorAnchorRect: rootAuthorAnchor?.rect ?? null,
        monotonicMs: Math.round(performance.now()),
      } : null;
      const priorRootSample = currentRootSample && publicRootTraceLastSampleRef.current?.identityKey === rootIdentityKey
        ? publicRootTraceLastSampleRef.current
        : null;
      const traceableRootSample = (sample: NonNullable<typeof currentRootSample>) => ({
        viewerId: sample.viewerId,
        layoutEpoch: sample.layoutEpoch,
        visualPhase: sample.visualPhase,
        actualCardRect: sample.actualCardRect,
        targetParkingRect: sample.targetParkingRect,
        authorAnchorRect: sample.authorAnchorRect,
        monotonicMs: sample.monotonicMs,
      });
      const layoutTransitionSample = currentRootSample ? {
        previous: priorRootSample ? traceableRootSample(priorRootSample) : null,
        current: traceableRootSample(currentRootSample),
        viewerChanged: priorRootSample ? priorRootSample.viewerId !== currentRootSample.viewerId : false,
        layoutEpochChanged: priorRootSample ? priorRootSample.layoutEpoch !== currentRootSample.layoutEpoch : false,
      } : null;
      if (currentRootSample) publicRootTraceLastSampleRef.current = currentRootSample;
      const domSnapshot = {
        viewport,
        topology: table?.dataset.seatTopology ?? null,
        stageBounds: rectFor(table),
        layoutEpoch,
        publicRootIdentity: {
          serverInteraction,
          serverProof: serverRootProof,
          clientProjection: clientRootProof,
          selectedPresenter: selectedPresenterIdentity,
          comparison: rootIdentityComparison,
        },
        layoutTransitionSample,
        stageMounted: Boolean(shell.querySelector(".interaction-stage")),
        publicZoneTransitionCount: shell.querySelectorAll(".public-zone-transition-layer").length,
        publicCardDisplayMounted: Boolean(shell.querySelector(".public-card-display")),
        geometry,
        cardInstances,
        sameRootInstances,
        sameRootCounts,
        samePhysicalCardInstances,
        sameCardSizeCounts: Object.fromEntries(countsByCard),
        announcements: announcementNodes,
        nodes: domNodes,
      };
      const signature = JSON.stringify(domSnapshot);
      if (signature === lastDomSignature) return;
      lastDomSignature = signature;
      recordAttackDodgeUxTrace("presentation-dom", domSnapshot);
    };
    measureDom();
    const interval = window.setInterval(measureDom, 500);
    return () => window.clearInterval(interval);
    // This ref is allocated by useRef at GameRoom's original early hook slot; preserve the original snapshot/room dependency contract.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshotJson, roomCode]);
}

"use client";

import { OpponentPublicInspector, type InspectorCardDetailDismissRef, type LocalOpponentInspectionPresentation } from "./opponent-public-inspector";
import { buildDyingHandoffView, buildInteractionStageView, type PresentationClientView } from "../../../game/presentation-client";
import type { PresentationTransitionKind } from "../../../game/presentation-transition";

export type InteractionStageProps = {
  view: PresentationClientView;
  transitionKind?: PresentationTransitionKind;
  resolvePlayerName: (playerId: string) => string | null | undefined;
  inspectPlayer?: LocalOpponentInspectionPresentation | null;
  deferCentralInspector?: boolean;
  inspectPlayerCount?: number;
  judgementInFlight?: ReadonlySet<string>;
  equipmentArrivalPendingIds?: ReadonlySet<string>;
  nestedCardDetailDismissRef?: InspectorCardDetailDismissRef;
};

export function InteractionStage({
  view,
  transitionKind = "NONE",
  resolvePlayerName,
  inspectPlayer = null,
  deferCentralInspector = false,
  inspectPlayerCount = 0,
  judgementInFlight,
  equipmentArrivalPendingIds,
  nestedCardDetailDismissRef,
}: InteractionStageProps) {
  if (inspectPlayer && !deferCentralInspector) {
    return <section className="interaction-stage interaction-stage-inspect-only" data-local-ui-mode="INSPECT" data-local-inspect-player-id={inspectPlayer.id}>
      <div className="opponent-inspection-layer">
        <div className="opponent-inspection-backdrop" aria-hidden="true" />
        <div className="opponent-inspection-floating-shell">
        <OpponentPublicInspector key={inspectPlayer.id} player={inspectPlayer} playerCount={inspectPlayerCount} judgementInFlight={judgementInFlight} equipmentArrivalPendingIds={equipmentArrivalPendingIds} nestedCardDetailDismissRef={nestedCardDetailDismissRef} />
        </div>
      </div>
    </section>;
  }

  const stage = buildInteractionStageView(view, resolvePlayerName);
  const dyingHandoff = buildDyingHandoffView(stage);
  if (!dyingHandoff.visible) return null;
  return <section
    className="interaction-stage interaction-stage-dying"
    aria-label="Dying rescue handoff"
    data-interaction-id={stage.interactionId ?? undefined}
    data-checkpoint-id={stage.checkpointId ?? undefined}
    data-presentation-revision={stage.presentationRevision ?? undefined}
    data-stage="DYING"
    data-continuity={dyingHandoff.continuity.relation}
    data-parent-frame-id={dyingHandoff.parentFrameId ?? undefined}
    data-presentation-transition={transitionKind}
  >
    <p className="dying-handoff-compact" data-dying-handoff="proven" data-dying-player-id={dyingHandoff.dyingPlayer.id ?? undefined} data-dying-decision-actor-id={dyingHandoff.decisionActor.id ?? undefined} data-dying-resolver-id={dyingHandoff.activeResolver.id ?? undefined} data-dying-continuity={dyingHandoff.continuity.relation} data-dying-parent-frame-id={dyingHandoff.parentFrameId ?? undefined}>
      <strong>{dyingHandoff.dyingPlayer.name}</strong>
      <span>{dyingHandoff.statusLabel}</span>
      {dyingHandoff.decisionActor.id && <small>{dyingHandoff.decisionActor.name} decides</small>}
      <small>{dyingHandoff.guidance}</small>
    </p>
  </section>;
}

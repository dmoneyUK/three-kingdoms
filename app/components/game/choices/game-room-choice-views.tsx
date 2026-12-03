"use client";

import type { CSSProperties, Ref } from "react";
import { BattlefieldChoiceStage, type BattlefieldChoiceInsets } from "../../../battlefield-choice-stage";
import { CardPoolPanel, type CardPoolPanelProps } from "../../../card-pool-panel";

type CombinedChoiceCardPoolProps = Omit<Extract<CardPoolPanelProps, { mode: "actor-target-select" }>, "selectionControls">;

export type HarvestChoiceViewProps = {
  stageKey: string;
  stageRef: Ref<HTMLDivElement>;
  canChoose: boolean;
  actorId: string;
  actionRevision?: string | number;
  rootEventId?: string;
  revealEventId?: string;
  accessibilityLabel: string;
  top: number | null;
  insets: BattlefieldChoiceInsets | null;
  panelProps: CardPoolPanelProps | null;
};

export function HarvestChoiceView({
  stageKey,
  stageRef,
  canChoose,
  actorId,
  actionRevision,
  rootEventId,
  revealEventId,
  accessibilityLabel,
  top,
  insets,
  panelProps,
}: HarvestChoiceViewProps) {
  return <BattlefieldChoiceStage
    key={stageKey}
    ref={stageRef}
    className="game-event-stage harvest-choice-stage"
    mode={canChoose ? "actor-select" : "public-readonly"}
    accessibilityLabel={accessibilityLabel}
    data-harvest-actor={canChoose ? actorId : undefined}
    data-harvest-readonly={canChoose ? undefined : "true"}
    data-harvest-choice-authorized={canChoose ? "true" : "false"}
    data-harvest-choice-action-revision={canChoose ? actionRevision : undefined}
    data-harvest-root-event-id={rootEventId}
    data-harvest-reveal-event-id={revealEventId}
    data-harvest-panel-top={top ?? undefined}
    style={{
      // The safe-placement hook computes this stage top as the panel's
      // actual top. Do not vertically recenter the panel in the remaining
      // full-height grid, or a 40px chooser footer shifts it by 20px.
      alignItems: "start",
      top: top === null ? undefined : top + "px",
      left: insets ? insets.left + "px" : undefined,
      right: insets ? insets.right + "px" : undefined,
    }}
  >
    {panelProps && <CardPoolPanel {...panelProps} />}
  </BattlefieldChoiceStage>;
}

export type CombinedChoiceSuitOption = { id: string; label: string };

export type CombinedChoiceViewProps = {
  stageKey: string;
  stageRef: Ref<HTMLDivElement>;
  actorId: string;
  actionRevision?: string | number;
  top: number | null;
  insets: BattlefieldChoiceInsets | null;
  maxHeight: number | null;
  ready: boolean;
  suitOptions: readonly CombinedChoiceSuitOption[];
  selectedSuit: string;
  onSelectSuit: (suit: string) => void;
  panelProps: CombinedChoiceCardPoolProps;
};

export function CombinedChoiceView({
  stageKey,
  stageRef,
  actorId,
  actionRevision,
  top,
  insets,
  maxHeight,
  ready,
  suitOptions,
  selectedSuit,
  onSelectSuit,
  panelProps,
}: CombinedChoiceViewProps) {
  const style: CSSProperties = {
    top: top === null ? undefined : top + "px",
    left: insets ? insets.left + "px" : undefined,
    right: insets?.width ? "auto" : insets ? insets.right + "px" : undefined,
    width: insets?.width ? insets.width + "px" : undefined,
    "--fanjian-combined-max-height": maxHeight === null ? undefined : maxHeight + "px",
  } as CSSProperties;
  return <BattlefieldChoiceStage
    key={stageKey}
    ref={stageRef}
    className="game-event-stage harvest-choice-stage card-pool-target-stage fanjian-combined-stage"
    mode="actor-target-select"
    accessibilityLabel="Sowing Distrust: choose a suit and one hidden card"
    data-fanjian-combined-choice="true"
    data-fanjian-choice-actor={actorId}
    data-fanjian-choice-action-revision={actionRevision ?? undefined}
    data-target-card-pool-layout="central"
    data-target-card-pool-top={top ?? undefined}
    data-target-card-pool-ready={ready ? "true" : "false"}
    aria-hidden={!ready}
    style={style}
  >
    <CardPoolPanel
      {...panelProps}
      selectionControls={<div className="fanjian-combined-controls">
        <fieldset className="fanjian-combined-suits">
          <legend className="card-details-sr-only">Choose a suit</legend>
          <div role="group" aria-label="Choose a suit" className="fanjian-combined-suit-options">
            {suitOptions.map((choice) => <button
              key={choice.id}
              type="button"
              data-suit-color={choice.id === "♥" || choice.id === "♦" ? "red" : "black"}
              className={selectedSuit === choice.id ? "selected" : ""}
              disabled={panelProps.disabled}
              aria-pressed={selectedSuit === choice.id}
              aria-label={choice.label.replace(/^[^\s]+\s*/, "")}
              onClick={() => onSelectSuit(choice.id)}
            >{choice.id}</button>)}
          </div>
        </fieldset>
      </div>}
    />
  </BattlefieldChoiceStage>;
}

export type TargetCardChoiceViewProps = {
  "aria-hidden": boolean;
  "data-target-card-pool-layout": "central";
  stageKey: string;
  stageRef: Ref<HTMLDivElement>;
  actorId: string;
  targetId: string;
  actionRevision?: string | number;
  accessibilityLabel: string;
  top: number | null;
  insets: BattlefieldChoiceInsets | null;
  rootCardOverlap: boolean;
  rootEventId?: string;
  mergeMiss?: string;
  ready: boolean;
  panelProps: Extract<CardPoolPanelProps, { mode: "actor-target-select" }>;
};

export function TargetCardChoiceView({
  "aria-hidden": ariaHidden,
  "data-target-card-pool-layout": targetPoolLayout,
  stageKey,
  stageRef,
  actorId,
  targetId,
  actionRevision,
  accessibilityLabel,
  top,
  insets,
  rootCardOverlap,
  rootEventId,
  mergeMiss,
  ready,
  panelProps,
}: TargetCardChoiceViewProps) {
  return <BattlefieldChoiceStage
    key={stageKey}
    ref={stageRef}
    className="game-event-stage harvest-choice-stage card-pool-target-stage"
    mode="actor-target-select"
    accessibilityLabel={accessibilityLabel}
    data-target-card-choice-actor={actorId}
    data-target-card-choice-target={targetId}
    data-target-card-choice-action-revision={actionRevision ?? undefined}
    data-target-card-pool-revision={actionRevision ?? undefined}
    data-target-card-pool-top={top ?? undefined}
    data-target-card-pool-layout={targetPoolLayout}
    data-target-card-pool-root-overlap={rootCardOverlap ? "true" : undefined}
    data-target-card-pool-root-event-id={rootEventId}
    data-target-card-pool-merge-miss={mergeMiss}
    data-target-card-pool-ready={ready ? "true" : "false"}
    aria-hidden={ariaHidden}
    style={{
      top: top === null ? undefined : top + "px",
      left: insets ? insets.left + "px" : undefined,
      right: insets
        ? insets.width ? "auto" : insets.right + "px"
        : undefined,
      width: insets?.width ? insets.width + "px" : undefined,
    }}
  >
    <CardPoolPanel {...panelProps} />
  </BattlefieldChoiceStage>;
}

export type EndTurnConfirmationViewProps = {
  ready: boolean;
  commitBlockReason?: string;
  confirmDisabled: boolean;
  submitting: boolean;
  cancelButtonRef: Ref<HTMLButtonElement>;
  onCancel: () => void;
  onConfirmPointerDown: () => void;
  onConfirm: () => void;
};

export function EndTurnConfirmationView({
  ready,
  commitBlockReason,
  confirmDisabled,
  submitting,
  cancelButtonRef,
  onCancel,
  onConfirmPointerDown,
  onConfirm,
}: EndTurnConfirmationViewProps) {
  return <BattlefieldChoiceStage
    className="game-event-stage harvest-choice-stage end-turn-confirmation-stage"
    mode="actor-select"
    accessibilityLabel="End turn confirmation"
    data-end-turn-confirmation="true"
    data-end-turn-confirmation-ready={ready ? "true" : "false"}
    data-end-turn-confirmation-placement="fixed-foreground"
    data-end-turn-placement-reason="fixed-foreground"
  >
    <section className="card-pool-panel card-pool-panel--end-turn-confirmation harvest-choice-panel harvest-choice-panel--actor end-turn-confirmation-panel" role="dialog" aria-modal="false" aria-labelledby="end-turn-confirmation-title">
      <header className="card-pool-panel__heading end-turn-confirmation__heading">
        <b id="end-turn-confirmation-title">End your Play Phase?</b>
      </header>
      <footer className="card-pool-panel__footer end-turn-confirmation__actions">
        <button ref={cancelButtonRef} type="button" className="end end-turn-confirmation__cancel" disabled={submitting} onClick={onCancel}>Cancel</button>
        <button type="button" className="primary end-turn-confirmation__confirm" data-next-operation-commit-block-reason={commitBlockReason} disabled={confirmDisabled} onPointerDown={onConfirmPointerDown} onClick={onConfirm}>Confirm End</button>
      </footer>
    </section>
  </BattlefieldChoiceStage>;
}

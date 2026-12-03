import type { ReactNode, Ref } from "react";
import type { VerifiedPlayerCopySegment } from "../../../game/verified-player-copy";
import { VerifiedPlayerCopy } from "../../verified-player-copy";

type VerifiedCopy = Readonly<{
  message: string;
  segments?: readonly VerifiedPlayerCopySegment[];
}>;

export type ConsoleGuidanceProps = Readonly<{
  decisionKind: string;
  controlsVisible: boolean;
  decisionCoherent: boolean;
  primaryLabel: string | null;
  primaryEnabled: boolean;
  selectionCount?: number;
  localCancelVisible: boolean;
  authoritativeDeclineAvailable: boolean;
  sharedNegationWindow: boolean;
  responsePresentationReady: boolean;
  responseDecisionReady: boolean;
  presentationBusy: boolean;
  presentationBusyCauses: readonly string[];
  ordinaryTurnPlayAuthorized: boolean;
  activeEventTimerEventId?: string;
  activeEventTimerKind?: string;
  activeEquipmentJourneyClaimId?: string;
  activeSkillSelectionBusy: boolean;
  networkBusy: boolean;
  nextOperationCommitBlockReason: string | null;
  pendingObligationCount?: number;
  lustLocalSelectionActive: boolean;
  localTargetNotice?: "stale" | "rejected";
  statusVisible: boolean;
  statusCopy: VerifiedCopy;
  instructionVisible: boolean;
  instructionCopy: VerifiedCopy;
  showLustOrder: boolean;
  lustCopy: VerifiedCopy | null;
  daqiaoDeflectionSelectionActive: boolean;
  daqiaoDeflectionCardCount: number;
  daqiaoDeflectionTargetCount: number;
  showSelectionSummary: boolean;
  selectionSummary: string | null;
  systemMenu: ReactNode;
  invalidResponse: boolean;
}>;

export function ConsoleGuidance({
  decisionKind,
  controlsVisible,
  decisionCoherent,
  primaryLabel,
  primaryEnabled,
  selectionCount,
  localCancelVisible,
  authoritativeDeclineAvailable,
  sharedNegationWindow,
  responsePresentationReady,
  responseDecisionReady,
  presentationBusy,
  presentationBusyCauses,
  ordinaryTurnPlayAuthorized,
  activeEventTimerEventId,
  activeEventTimerKind,
  activeEquipmentJourneyClaimId,
  activeSkillSelectionBusy,
  networkBusy,
  nextOperationCommitBlockReason,
  pendingObligationCount,
  lustLocalSelectionActive,
  localTargetNotice,
  statusVisible,
  statusCopy,
  instructionVisible,
  instructionCopy,
  showLustOrder,
  lustCopy,
  daqiaoDeflectionSelectionActive,
  daqiaoDeflectionCardCount,
  daqiaoDeflectionTargetCount,
  showSelectionSummary,
  selectionSummary,
  systemMenu,
  invalidResponse,
}: ConsoleGuidanceProps) {
  return <div className="console-guidance" data-console-guidance="true">
    <div className="console-guidance-row">
      <div
        className={`decision-status ${controlsVisible ? "decision-status-active" : ""}`}
        data-console-decision-kind={decisionKind}
        data-console-coherent={decisionCoherent ? "true" : "false"}
        data-console-primary={primaryLabel ?? "none"}
        data-console-primary-enabled={primaryEnabled ? "true" : "false"}
        data-console-selection-count={selectionCount ?? undefined}
        data-console-local-cancel={localCancelVisible ? "true" : "false"}
        data-console-authoritative-decline={authoritativeDeclineAvailable ? "true" : "false"}
        data-console-negation-window={sharedNegationWindow ? "true" : "false"}
        data-console-response-presentation-ready={responsePresentationReady ? "true" : "false"}
        data-console-response-decision-ready={responseDecisionReady ? "true" : "false"}
        data-console-presentation-busy={presentationBusy ? "true" : "false"}
        data-console-presentation-busy-causes={JSON.stringify(presentationBusyCauses)}
        data-console-ordinary-turn-play-authorized={ordinaryTurnPlayAuthorized ? "true" : "false"}
        data-console-active-event-id={activeEventTimerEventId || undefined}
        data-console-active-event-kind={activeEventTimerKind || undefined}
        data-console-active-event-timer-mode={activeEventTimerEventId ? activeEquipmentJourneyClaimId ? "equipment-arrival" : "timed-reveal" : "idle"}
        data-console-active-skill-selection-busy={activeSkillSelectionBusy ? "true" : "false"}
        data-console-network-busy={networkBusy ? "true" : "false"}
        data-next-operation-commit-block-reason={nextOperationCommitBlockReason ?? undefined}
        data-next-operation-pending-obligations={pendingObligationCount}
        data-lust-local-selection={lustLocalSelectionActive ? "true" : undefined}
        data-local-target-notice={localTargetNotice}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {statusVisible && <small>
          <VerifiedPlayerCopy message={statusCopy.message} segments={statusCopy.segments} />
        </small>}
        {instructionVisible && <strong>
          <VerifiedPlayerCopy message={instructionCopy.message} segments={instructionCopy.segments} />
        </strong>}
      {showLustOrder && <em className="lust-order-guidance" data-testid="lust-order-guidance">
          <VerifiedPlayerCopy
            message={lustCopy?.message ?? ""}
            segments={lustCopy?.segments}
            playerClassNameForOrdinal={(ordinal) => ordinal === 1 ? "lust-second-actor" : undefined}
          />
        </em>}
        {daqiaoDeflectionSelectionActive
          ? <div className="deflection-selection-guidance" data-testid="deflection-selection-guidance" role="group" aria-label="Deflection selections">
            <span data-daqiao-selection="card">Discard card: {daqiaoDeflectionCardCount}/1 {daqiaoDeflectionCardCount === 1 ? "✓" : "— Select an eligible hand or equipment card"}</span>
            <span data-daqiao-selection="target">Transfer target: {daqiaoDeflectionTargetCount}/1 {daqiaoDeflectionTargetCount === 1 ? "✓" : "— Tap an eligible hero portrait"}</span>
            {daqiaoDeflectionCardCount === 1 && daqiaoDeflectionTargetCount === 1 && <strong>Ready to redirect Attack</strong>}
          </div>
          : showSelectionSummary && selectionSummary && <em>{selectionSummary}</em>}
      </div>
      {systemMenu}
    </div>
    {invalidResponse && <p className="error" role="status">Waiting for the latest response state…</p>}
  </div>;
}

export type InlineChoiceControl = Readonly<{
  key: string;
  providerId: string;
  actionId: string;
  providerLabel: string;
  label: string;
  disabled: boolean;
  onClick: () => void;
}>;

export type TriggerActionControl = Readonly<{
  kind: "action";
  key: string;
  label: string;
  disabled: boolean;
  onClick: () => void;
}>;

export type TriggerSelectionControl = Readonly<{
  kind: "selection";
  key: string;
  label: string;
  active: boolean;
  description: string;
  disabled: boolean;
  providerId: string;
  onClick: () => void;
}>;

export type ResponseActionControl = Readonly<{
  kind: "action";
  key: string;
  label: string;
  disabled: boolean;
  busy: boolean;
  onClick: () => void;
}>;

export type ResponseSelectionControl = Readonly<{
  kind: "selection";
  key: string;
  label: string;
  active: boolean;
  description: string;
  disabled: boolean;
  providerId: string;
  onClick: () => void;
}>;

export type SerpentSpearControl = Readonly<{
  label: string;
  active: boolean;
  disabled: boolean;
  title: string;
  onClick: () => void;
}>;

export type ConsoleActionExtrasProps = Readonly<{
  inlineChoices: readonly InlineChoiceControl[];
  triggerOptions: readonly (TriggerActionControl | TriggerSelectionControl)[];
  responseOptions: readonly (ResponseActionControl | ResponseSelectionControl)[];
  serpentSpear: SerpentSpearControl | null;
}>;

export function ConsoleActionExtras({ inlineChoices, triggerOptions, responseOptions, serpentSpear }: ConsoleActionExtrasProps) {
  return <div data-action-extras="true">
    {inlineChoices.map((choice) => <button type="button" key={choice.key} className="serpent-control" data-trigger-choice-provider={choice.providerId} data-trigger-choice-action={choice.actionId} aria-label={`${choice.providerLabel}: ${choice.label}`} disabled={choice.disabled} onClick={choice.onClick}>{choice.label}</button>)}
    {triggerOptions.map((control) => control.kind === "action"
      ? <button key={control.key} className="serpent-control" disabled={control.disabled} onClick={control.onClick}>{`Use ${control.label}`}</button>
      : <button key={control.key} className={`serpent-control ${control.active ? "active" : ""}`} aria-label={control.label} aria-pressed={control.active} title={control.active ? "Tap again to cancel this selection." : control.description} data-precommit-provider={control.providerId} disabled={control.disabled} onClick={control.onClick}>{control.label}</button>)}
    {responseOptions.map((control) => control.kind === "action"
      ? <button key={control.key} className="serpent-control" disabled={control.disabled} onClick={control.onClick}>{control.busy ? "Resolving…" : control.label}</button>
      : <button key={control.key} className={`serpent-control ${control.active ? "active" : ""}`} aria-label={control.label} aria-pressed={control.active} title={control.active ? "Tap again to cancel this selection." : control.description} data-precommit-provider={control.providerId} disabled={control.disabled} onClick={control.onClick}>{control.label}</button>)}
    {serpentSpear && <button className={`serpent-control ${serpentSpear.active ? "active" : ""}`} data-serpent-spear-control="true" data-precommit-owner="serpent_spear_attack" aria-label={serpentSpear.label} title={serpentSpear.title} aria-pressed={serpentSpear.active} disabled={serpentSpear.disabled} onClick={serpentSpear.onClick}>{serpentSpear.label}</button>}
  </div>;
}

export type CancelButtonControl = Readonly<{
  disabled: boolean;
  label: string;
  onClick: () => void;
}>;

export type PrimaryButtonControl = Readonly<{
  disabled: boolean;
  label: string;
  sharedDyingPeach?: true;
  nextOperationCommitBlockReason?: string;
  onClick: () => void;
}>;

export type DeclineButtonControl = Readonly<{
  className: string;
  disabled: boolean;
  label: string;
  onClick: () => void;
}>;

export type EndTurnButtonControl = Readonly<{
  disabled: boolean;
  endTurnBlockReason: string;
  nextOperationCommitBlockReason?: string;
  label: string;
  onClick: () => void;
}>;

export type ConsoleActionSlotsProps = Readonly<{
  borrowedSwordCancel?: CancelButtonControl | null;
  targetCardPickerClear?: CancelButtonControl | null;
  triggerTargetCancel?: CancelButtonControl | null;
  activeSkillCancel?: CancelButtonControl | null;
  ordinaryTargetCancel?: CancelButtonControl | null;
  sharedDyingPeach?: PrimaryButtonControl | null;
  rescuePeach?: PrimaryButtonControl | null;
  firstAid?: PrimaryButtonControl | null;
  borrowedSwordTarget?: PrimaryButtonControl | null;
  targetCardPicker?: PrimaryButtonControl | null;
  triggerCards?: PrimaryButtonControl | null;
  triggerTarget?: PrimaryButtonControl | null;
  activeSkill?: PrimaryButtonControl | null;
  response?: PrimaryButtonControl | null;
  discard?: PrimaryButtonControl | null;
  ordinaryTurn?: PrimaryButtonControl | null;
  rescueDecline?: DeclineButtonControl | null;
  triggerDecline?: DeclineButtonControl | null;
  responseDecline?: DeclineButtonControl | null;
  endTurnRef: Ref<HTMLButtonElement>;
  endTurn?: EndTurnButtonControl | null;
}>;

export function ConsoleActionSlots({
  borrowedSwordCancel,
  targetCardPickerClear,
  triggerTargetCancel,
  activeSkillCancel,
  ordinaryTargetCancel,
  sharedDyingPeach,
  rescuePeach,
  firstAid,
  borrowedSwordTarget,
  targetCardPicker,
  triggerCards,
  triggerTarget,
  activeSkill,
  response,
  discard,
  ordinaryTurn,
  rescueDecline,
  triggerDecline,
  responseDecline,
  endTurnRef,
  endTurn,
}: ConsoleActionSlotsProps) {
  return <div data-action-slots="true">
    <div data-action-slot="cancel">
      {borrowedSwordCancel && <button className="end local-target-cancel" disabled={borrowedSwordCancel.disabled} onClick={borrowedSwordCancel.onClick}>{borrowedSwordCancel.label}</button>}
      {targetCardPickerClear && <button className="end local-target-cancel" disabled={targetCardPickerClear.disabled} onClick={targetCardPickerClear.onClick}>{targetCardPickerClear.label}</button>}
      {triggerTargetCancel && <button className="end local-target-cancel" disabled={triggerTargetCancel.disabled} onClick={triggerTargetCancel.onClick}>{triggerTargetCancel.label}</button>}
      {activeSkillCancel && <button className="end local-target-cancel" disabled={activeSkillCancel.disabled} onClick={activeSkillCancel.onClick}>{activeSkillCancel.label}</button>}
      {ordinaryTargetCancel && <button className="end local-target-cancel" disabled={ordinaryTargetCancel.disabled} onClick={ordinaryTargetCancel.onClick}>{ordinaryTargetCancel.label}</button>}
    </div>
    <div data-action-slot="primary">
      {sharedDyingPeach && <button className="primary" data-shared-dying-peach-confirm={sharedDyingPeach.sharedDyingPeach ? "true" : undefined} disabled={sharedDyingPeach.disabled} onClick={sharedDyingPeach.onClick}>{sharedDyingPeach.label}</button>}
      {rescuePeach && <button className="primary" disabled={rescuePeach.disabled} onClick={rescuePeach.onClick}>{rescuePeach.label}</button>}
      {firstAid && <button className="primary" disabled={firstAid.disabled} onClick={firstAid.onClick}>{firstAid.label}</button>}
      {borrowedSwordTarget && <button className="primary" disabled={borrowedSwordTarget.disabled} onClick={borrowedSwordTarget.onClick}>{borrowedSwordTarget.label}</button>}
      {targetCardPicker && <button className="primary" disabled={targetCardPicker.disabled} onClick={targetCardPicker.onClick}>{targetCardPicker.label}</button>}
      {triggerCards && <button className="primary" disabled={triggerCards.disabled} onClick={triggerCards.onClick}>{triggerCards.label}</button>}
      {triggerTarget && <button className="primary" disabled={triggerTarget.disabled} onClick={triggerTarget.onClick}>{triggerTarget.label}</button>}
      {activeSkill && <button className="primary" data-next-operation-commit-block-reason={activeSkill.nextOperationCommitBlockReason} disabled={activeSkill.disabled} onClick={activeSkill.onClick}>{activeSkill.label}</button>}
      {response && <button className="primary" disabled={response.disabled} onClick={response.onClick}>{response.label}</button>}
      {discard && <button className="primary" disabled={discard.disabled} onClick={discard.onClick}>{discard.label}</button>}
      {ordinaryTurn && <button className="primary" data-next-operation-commit-block-reason={ordinaryTurn.nextOperationCommitBlockReason} disabled={ordinaryTurn.disabled} onClick={ordinaryTurn.onClick}>{ordinaryTurn.label}</button>}
    </div>
    <div data-action-slot="decline">
      {rescueDecline && <button className={rescueDecline.className} disabled={rescueDecline.disabled} onClick={rescueDecline.onClick}>{rescueDecline.label}</button>}
      {triggerDecline && <button className={triggerDecline.className} disabled={triggerDecline.disabled} onClick={triggerDecline.onClick}>{triggerDecline.label}</button>}
      {responseDecline && <button className={responseDecline.className} disabled={responseDecline.disabled} onClick={responseDecline.onClick}>{responseDecline.label}</button>}
      {endTurn && <button ref={endTurnRef} className="end" data-next-operation-commit-block-reason={endTurn.nextOperationCommitBlockReason} data-end-turn-block-reason={endTurn.endTurnBlockReason} disabled={endTurn.disabled} onClick={endTurn.onClick}>{endTurn.label}</button>}
    </div>
  </div>;
}

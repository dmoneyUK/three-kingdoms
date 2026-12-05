"use client";

import { useBattlefieldChoicePlacement, BattlefieldChoiceStage } from "../../../battlefield-choice-stage";
import { useHorizontalOverflow, CardPoolDecisionFooter } from "../../../card-pool-panel";
import { CardFace } from "../../../card-face";
import { cardDefinition } from "../../../../game/cards";
import type { Card } from "../../../../game/model";
import type { TriggerOptionView } from "../../../../game/protocol";
import { isStauchnessConsequenceOption, stauchnessConsequenceLabel, type ChoiceTriggerSelection } from "./choice-semantics";

export function MandatoryChoiceDialog({ option, selection, hand, selectedChoice, selectedKeys, disabled, error, playerCount = 4, placementKey, onChoice, onToggle, onConfirm }: { option: TriggerOptionView; selection: ChoiceTriggerSelection; hand: Card[]; selectedChoice: string; selectedKeys: string[]; disabled: boolean; error: string; playerCount?: number; placementKey?: string; onChoice: (choice: string) => void; onToggle: (key: string) => void; onConfirm: (choice: string, cardKeys: string[]) => void }) {
  const compactStauchness = isStauchnessConsequenceOption(option);
  const { ref: stageRef, top: placementTop, ready: placementReady } = useBattlefieldChoicePlacement({
    enabled: compactStauchness,
    playerCount,
    placementKey: placementKey ?? option.effectId,
    requireSafePlacement: compactStauchness,
    protectSharedPublicStage: compactStauchness,
  });
  const validSelectedKeys = selectedKeys.filter((key) => selection.eligibleHandKeys.includes(key));
  const handKeys = selection.eligibleHandKeys
    .filter((key) => /^hand:\d+$/.test(key))
    .sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
  const [handRowRef, handRowOverflowing] = useHorizontalOverflow<HTMLDivElement>(`mandatory-choice:${option.effectId}:${handKeys.length}`);
  const requiredHandCount = selectedChoice ? selection.cardCountByChoice?.[selectedChoice] ?? (selectedChoice === "discard" ? 1 : 0) : 0;
  const needsHandCard = requiredHandCount > 0;
  const choiceAvailable = selection.choices.some((choice) => choice.id === selectedChoice);
  const complete = Boolean(choiceAvailable && selectedChoice && validSelectedKeys.length === requiredHandCount);
  const labelForChoice = (choice: { id: string; label: string }) => choice.label;
  if (compactStauchness) return <BattlefieldChoiceStage
    ref={stageRef}
    className="game-event-stage harvest-choice-stage stauchness-choice-stage"
    mode="actor-select"
    accessibilityLabel="Stauchness consequence choice"
    data-stauchness-choice="true"
    data-stauchness-choice-ready={placementReady ? "true" : "false"}
    aria-hidden={!placementReady}
    style={{ top: placementTop === null ? undefined : `${placementTop}px`, visibility: placementReady ? "visible" : "hidden" }}
  >
    <section className="card-pool-panel harvest-choice-panel harvest-choice-panel--actor stauchness-choice-panel" role="dialog" aria-modal="false" aria-label="Stauchness decision">
      <header className="card-pool-panel__heading harvest-choice-heading stauchness-choice-heading">
        <b className="card-pool-panel__title">STAUCHNESS</b>
        <span className="card-pool-panel__instruction">Choose one.</span>
      </header>
      <div className="choice-trigger-options stauchness-choice-options" role="group" aria-label="Choose a Stauchness consequence">
        {selection.choices.map((choice) => <button
          type="button"
          key={choice.id}
          data-stauchness-choice-option={choice.id}
          className={selectedChoice === choice.id ? "selected" : ""}
          disabled={disabled || !placementReady}
          tabIndex={placementReady ? 0 : -1}
          aria-pressed={selectedChoice === choice.id}
          onClick={() => onChoice(choice.id)}
        >{stauchnessConsequenceLabel(choice.id)}</button>)}
      </div>
      <CardPoolDecisionFooter
        className="stauchness-choice-footer"
        selectionCount={needsHandCard ? `${validSelectedKeys.length} / ${requiredHandCount} selected` : undefined}
        confirmAction={{
          accessibleLabel: needsHandCard ? "Confirm Stauchness card choice" : "Confirm Stauchness choice",
          disabled: disabled || !placementReady || !complete,
          pending: disabled,
          onClick: () => onConfirm(selectedChoice, validSelectedKeys),
        }}
      />
      {error && <p className="card-pool-panel__error" role="alert">{error}</p>}
    </section>
  </BattlefieldChoiceStage>;
  return <div className="target-card-picker-overlay" role="presentation"><section className="target-card-picker-panel choice-trigger-panel" role="dialog" aria-modal="false" aria-label={`${option.label} decision`}>
    <header><strong>{option.label.toUpperCase()}</strong><span>{option.description ?? "Choose one:"}</span></header>
    <div className="choice-trigger-options">{selection.choices.map((choice) => <button type="button" key={choice.id} className={selectedChoice === choice.id ? "selected" : ""} disabled={disabled} aria-pressed={selectedChoice === choice.id} onClick={() => onChoice(choice.id)}>{labelForChoice(choice)}</button>)}</div>
    {needsHandCard && <>
      {handRowOverflowing && <span className="target-card-picker-zone-scroll-hint">Swipe to see all hand cards</span>}
      <div ref={handRowRef} className="target-card-picker-card-row choice-trigger-card-row" aria-label="Eligible hand cards" data-hand-scrollable={handKeys.length > 4 ? "true" : undefined}>{handKeys.map((key) => { const index = Number(key.slice(5)); const card = hand[index]; if (!card) return null; const selected = validSelectedKeys.includes(key); return <button type="button" key={key} className={`target-card-picker-card ${selected ? "selected" : ""}`} disabled={disabled} aria-pressed={selected} aria-label={`${cardDefinition(card.kind).name} ${card.rank}${card.suit}`} onClick={() => onToggle(key)}><CardFace card={card} />{selected && <span className="target-card-picker-check" aria-hidden="true">✓</span>}</button>; })}</div>
    </>}
    {needsHandCard
      ? <CardPoolDecisionFooter selectionCount={`${validSelectedKeys.length} / ${requiredHandCount} selected`} confirmAction={{ accessibleLabel: `Confirm ${option.label} card choice`, disabled: disabled || !complete, pending: disabled, onClick: () => onConfirm(selectedChoice, validSelectedKeys) }} className="target-card-picker-actions" />
      : <div className="target-card-picker-actions"><button type="button" className="primary" disabled={disabled || !complete} onClick={() => onConfirm(selectedChoice, validSelectedKeys)}>Confirm choice</button></div>}
    {error && <p className="error" role="alert">{error}</p>}
  </section></div>;
}

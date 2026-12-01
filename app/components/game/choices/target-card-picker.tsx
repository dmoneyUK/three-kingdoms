"use client";

import type { CSSProperties } from "react";
import { cardDefinition } from "../../../../game/cards";
import type { Card } from "../../../../game/model";
import type { TriggerOptionView } from "../../../../game/protocol";
import type { Player } from "../player-types";
import { projectPublicEquipmentTargetPool } from "../../../public-equipment-target-pool";
import { CardFace } from "../../../card-face";
import { BattlefieldChoiceStage, useBattlefieldChoicePlacement } from "../../../battlefield-choice-stage";
import { CardPoolDecisionFooter, CardPoolPanel, useHorizontalOverflow, type PublicTargetPoolView, type TargetCardPoolChoice, type TargetCardPoolZone } from "../../../card-pool-panel";

type TargetCardSelection = Extract<NonNullable<TriggerOptionView["selection"]>, { type: "target_cards" }>;
export type PublicTargetCardSelection = Pick<TargetCardSelection, "targetId" | "min" | "max" | "eligibleKeys">;

export function supportsAuthoritativeTargetCardSelection(selection: PublicTargetCardSelection, target: Player) {
  if (!target.alive || !Number.isInteger(target.handCount) || target.handCount < 0 || selection.min < 1 || selection.max < selection.min) return false;
  if (new Set(selection.eligibleKeys).size !== selection.eligibleKeys.length || selection.eligibleKeys.length < selection.min) return false;
  const publicIds = new Set([...target.equipmentCards, ...target.judgementCards].map((card) => card.id));
  const hasRandomHandZone = selection.eligibleKeys.includes("hand");
  const hasPositionedHandCards = selection.eligibleKeys.some((key) => /^hand:\d+$/.test(key));
  if (hasRandomHandZone && hasPositionedHandCards) return false;
  const handPositions = new Set<number>();
  return selection.eligibleKeys.every((key) => {
    if (key === "hand") return target.handCount > 0;
    const handPosition = /^hand:(0|[1-9]\d*)$/.exec(key);
    if (handPosition) {
      const index = Number(handPosition[1]);
      if (index >= target.handCount || handPositions.has(index)) return false;
      handPositions.add(index);
      return true;
    }
    return publicIds.has(key);
  });
}

function TriggerTargetCardPool({ selection, publicTarget, selectedKeys, playerCount, scope, title, instruction, accessibilityLabel, confirmAccessibleLabel, skipAccessibleLabel, disabled, canDecline, error, isRetaliation = false, protectSharedPublicStage = false, compactDensity = false, compactControlSurfaces = false, scrollHint, onToggle, onConfirm, onDecline, onInfo }: {
  selection: PublicTargetCardSelection; publicTarget: PublicTargetPoolView; selectedKeys: string[]; playerCount: number; scope: string;
  title: string; instruction: string; accessibilityLabel: string; confirmAccessibleLabel: string; skipAccessibleLabel: string;
  disabled: boolean; canDecline: boolean; error: string; isRetaliation?: boolean; protectSharedPublicStage?: boolean; compactDensity?: boolean; compactControlSurfaces?: boolean; scrollHint?: string;
  onToggle: (key: string) => void; onConfirm: () => void; onDecline: () => void; onInfo: (card: Card, trigger: HTMLButtonElement) => void;
}) {
  const zones = publicTargetCardPoolZones(selection, publicTarget, selectedKeys);
  const { ref: stageRef, top, insets, ready, maxHeight } = useBattlefieldChoicePlacement({ enabled: zones.length > 0, playerCount,
    placementKey: [scope, selection.targetId].join("\u001f"), centralTargetLayout: true, requireSafePlacement: true, protectSharedPublicStage });
  if (!zones.length) return null;
  return <BattlefieldChoiceStage ref={stageRef} className="game-event-stage harvest-choice-stage card-pool-target-stage"
    mode="actor-target-select" accessibilityLabel={accessibilityLabel} data-trigger-target-pool="true" data-retaliation-pool={isRetaliation ? "true" : undefined} data-target-card-pool-layout="central"
    data-target-card-pool-ready={ready ? "true" : "false"} aria-hidden={!ready}
    style={{ top: top === null ? undefined : `${top}px`, left: insets ? `${insets.left}px` : undefined, right: insets?.width ? "auto" : insets ? `${insets.right}px` : undefined, width: insets?.width ? `${insets.width}px` : undefined, "--trigger-target-pool-max-height": maxHeight === null ? undefined : `${maxHeight}px` } as CSSProperties}>
    <CardPoolPanel mode="actor-target-select" title={title} instruction={instruction} accessibilityLabel={accessibilityLabel}
      publicTarget={publicTarget} zones={zones} scrollHint={scrollHint} compactDensity={compactDensity} compactControlSurfaces={compactControlSurfaces}
      compactSelectionCount={compactDensity ? `${selectedKeys.length}/${selection.max}` : undefined}
      stableMultiSelectTabs={selection.min > 1 && selection.max > 1}
      selectionCount={`${selectedKeys.length} / ${selection.max} selected`} confirmAccessibleLabel={confirmAccessibleLabel} disabled={disabled}
      confirmDisabled={disabled || selectedKeys.length < selection.min || selectedKeys.length > selection.max}
      skipAction={canDecline ? { accessibleLabel: skipAccessibleLabel, disabled, onClick: onDecline } : undefined}
      error={error} onToggle={onToggle} onConfirm={onConfirm} onInfo={onInfo} />
  </BattlefieldChoiceStage>;
}

function publicTargetCardPoolZones(selection: PublicTargetCardSelection, publicTarget: PublicTargetPoolView, selectedKeys: string[]): TargetCardPoolZone[] {
  const eligible = new Set(selection.eligibleKeys);
  const handChoices: TargetCardPoolChoice[] = eligible.has("hand")
    ? [{ type: "random-hand-zone", opaqueKey: "hand", accessibleLabel: `Choose one random Hand card, ${publicTarget.handCount} cards`, totalPublicHandCount: publicTarget.handCount, state: selectedKeys.includes("hand") ? "selected" : "available" }]
    : selection.eligibleKeys.filter((key) => /^hand:(0|[1-9]\d*)$/.test(key)).map((key) => ({ type: "concealed-position" as const, opaqueKey: key, position: Number(key.slice(5)), accessibleLabel: `Choose hidden Hand position ${Number(key.slice(5)) + 1}`, state: selectedKeys.includes(key) ? "selected" as const : "available" as const }));
  const publicChoices = (cards: readonly Card[], zone: string): TargetCardPoolChoice[] => cards.filter((card) => eligible.has(card.id)).map((card) => ({ type: "public-card", eligibleKey: card.id, publicCardFace: card, cardName: cardDefinition(card.kind).name, accessibleLabel: `${zone}: ${cardDefinition(card.kind).name}`, state: selectedKeys.includes(card.id) ? "selected" : "available" }));
  const equipment = publicChoices(publicTarget.equipmentCards, "Equipment");
  const judgement = publicChoices(publicTarget.judgementCards, "Judgement");
  return [
    ...(handChoices.length ? [{ id: "hand" as const, title: `HAND ${publicTarget.handCount}`, accessibleName: `Hand, ${publicTarget.handCount} cards`, choices: handChoices }] : []),
    ...(equipment.length ? [{ id: "equipment" as const, title: "EQUIPMENT", accessibleName: "Equipment", choices: equipment }] : []),
    ...(judgement.length ? [{ id: "judgement" as const, title: "JUDGEMENT", accessibleName: "Judgement", choices: judgement }] : []),
  ];
}

function RetaliationCardPool({ selection, target, selectedKeys, playerCount, scope, disabled, canDecline, error, onToggle, onConfirm, onDecline, onInfo }: {
  selection: PublicTargetCardSelection; target: Player; selectedKeys: string[]; playerCount: number; scope: string; disabled: boolean; canDecline: boolean; error: string;
  onToggle: (key: string) => void; onConfirm: () => void; onDecline: () => void; onInfo: (card: Card, trigger: HTMLButtonElement) => void;
}) {
  return <TriggerTargetCardPool selection={selection}
    publicTarget={{ handCount: target.handCount, equipmentCards: target.equipmentCards, judgementCards: target.judgementCards }}
    selectedKeys={selectedKeys} playerCount={playerCount} scope={scope} title="RETALIATION" instruction="Choose 1 card to obtain"
    accessibilityLabel="Retaliation target card selection" confirmAccessibleLabel="Confirm Retaliation selection" skipAccessibleLabel="Skip Retaliation"
    disabled={disabled} canDecline={canDecline} error={error} isRetaliation scrollHint={target.handCount > 4 ? "Swipe to see all" : undefined}
    onToggle={onToggle} onConfirm={onConfirm} onDecline={onDecline} onInfo={onInfo} />;
}

export function TargetCardPicker({ option, presentationCopy, compact = false, forceSharedPool = false, kirinBowPool = null, selection, target, selectedKeys, disabled, canDecline, showCancel, allowPublicCardInfo = false, error, onToggle, onUse, onCancel, onDecline, onInfoCard, poolPlayerCount = 0, poolScope = "" }: { poolPlayerCount?: number; poolScope?: string; option: TriggerOptionView | null; presentationCopy?: { title: string; accessibleName: string; instruction: string; actionLabel: string }; compact?: boolean; forceSharedPool?: boolean; kirinBowPool: ReturnType<typeof projectPublicEquipmentTargetPool> | null; selection: PublicTargetCardSelection; target: Player; selectedKeys: string[]; disabled: boolean; canDecline: boolean; showCancel: boolean; allowPublicCardInfo?: boolean; error: string; onToggle: (key: string) => void; onUse: (keys: string[]) => void; onCancel: () => void; onDecline: () => void; onInfoCard?: (card: Card, trigger: HTMLButtonElement) => void }) {
  const concealedHandCount = selection.eligibleKeys.filter((key) => /^hand:\d+$/.test(key)).length;
  const [handRowRef, handRowOverflowing] = useHorizontalOverflow<HTMLDivElement>(`target-card-picker:${target.id}:${concealedHandCount}`);
  if (option?.effectId === "frost_sword_damage_about_to_apply") {
    if (!compact || !supportsAuthoritativeTargetCardSelection(selection, target)) return null;
    const judgementIds = new Set(target.judgementCards.map((card) => card.id));
    const equipmentIds = new Set(target.equipmentCards.map((card) => card.id));
    if (selection.eligibleKeys.some((key) => judgementIds.has(key) || key !== "hand" && !/^hand:(0|[1-9]\d*)$/.test(key) && !equipmentIds.has(key))) return null;
    const publicTarget = { handCount: target.handCount, equipmentCards: target.equipmentCards, judgementCards: [] };
    const validSelectedKeys = selectedKeys.filter((key) => selection.eligibleKeys.includes(key));
    const zones = publicTargetCardPoolZones(selection, publicTarget, validSelectedKeys);
    const projectedKeys = zones.flatMap((zone) => zone.choices.map((choice) => choice.type === "public-card" ? choice.eligibleKey : choice.opaqueKey));
    if (!zones.length || zones.some((zone) => zone.id === "judgement")
      || projectedKeys.length !== selection.eligibleKeys.length
      || selection.eligibleKeys.some((key) => !projectedKeys.includes(key))) return null;
    const amount = selection.min === selection.max ? `${selection.min}` : `${selection.min}–${selection.max}`;
    return <TriggerTargetCardPool selection={selection} publicTarget={publicTarget} selectedKeys={validSelectedKeys}
      playerCount={poolPlayerCount} scope={poolScope} title="FROST SWORD" instruction={`Choose ${amount} card${selection.max === 1 ? "" : "s"} to discard`}
      accessibilityLabel="Frost Sword target card selection" confirmAccessibleLabel="Confirm Frost Sword selection" skipAccessibleLabel="Skip Frost Sword"
      disabled={disabled} canDecline={canDecline} error={error} scrollHint={target.handCount > 4 ? "Swipe to see all" : undefined} protectSharedPublicStage
      compactDensity compactControlSurfaces
      onToggle={onToggle} onConfirm={() => onUse(validSelectedKeys)} onDecline={onDecline} onInfo={(card, trigger) => onInfoCard?.(card, trigger)} />;
  }
  if (forceSharedPool) {
    if (option?.effectId !== "kirin_bow_damage_about_to_apply" || !compact || !kirinBowPool) return null;
    const validSelectedKeys = selectedKeys.filter((key) => kirinBowPool.eligibleKeys.includes(key));
    const zones = publicTargetCardPoolZones(selection, kirinBowPool.publicTarget, validSelectedKeys);
    if (zones.length !== 1 || zones[0].id !== "equipment") return null;
    return <TriggerTargetCardPool selection={selection} publicTarget={kirinBowPool.publicTarget} selectedKeys={validSelectedKeys}
      playerCount={poolPlayerCount} scope={poolScope} title="KIRIN BOW" instruction="Choose 1 Mount to discard"
      accessibilityLabel={`${target.name} · Kirin Bow Mount discard selection`} confirmAccessibleLabel="Confirm Kirin Bow selection" skipAccessibleLabel="Skip Kirin Bow"
      disabled={disabled} canDecline={canDecline} error={error} scrollHint={undefined} protectSharedPublicStage compactDensity
      onToggle={onToggle} onConfirm={() => onUse(validSelectedKeys)} onDecline={onDecline} onInfo={(card, trigger) => onInfoCard?.(card, trigger)} />;
  }
  if (option?.effectId === "sima_yi_fankui" && compact) return <RetaliationCardPool selection={selection} target={target}
    selectedKeys={selectedKeys.filter((key) => selection.eligibleKeys.includes(key))} playerCount={poolPlayerCount} scope={poolScope}
    disabled={disabled} canDecline={canDecline} error={error} onToggle={onToggle} onConfirm={() => onUse(selectedKeys.filter((key) => selection.eligibleKeys.includes(key)))}
    onDecline={onDecline} onInfo={(card, trigger) => onInfoCard?.(card, trigger)} />;
  const validSelectedKeys = selectedKeys.filter((key) => selection.eligibleKeys.includes(key));
  const randomHandZone = selection.eligibleKeys.includes("hand");
  const handKeys = selection.eligibleKeys
    .filter((key) => /^hand:\d+$/.test(key))
    .sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
  const eligiblePublicKeys = new Set(selection.eligibleKeys.filter((key) => key !== "hand" && !/^hand:\d+$/.test(key)));
  const publicCards = [
    ...target.equipmentCards.filter((item) => eligiblePublicKeys.has(item.id)).map((card) => ({ card, zone: "equipment" as const })),
    ...target.judgementCards.filter((item) => eligiblePublicKeys.has(item.id)).map((card) => ({ card, zone: "judgement" as const })),
  ];
  const items = [
    ...(randomHandZone ? [{ key: "hand", label: `Hand ×${target.handCount} · Random card`, hidden: true, randomHandZone: true, zone: "hand" as const, card: null }] : []),
    ...handKeys.map((key) => ({ key, label: `Hidden hand card ${Number(key.slice(5)) + 1}`, hidden: true, randomHandZone: false, zone: "hand-position" as const, card: null })),
    ...publicCards.map(({ card, zone }) => ({ key: card.id, label: `${zone === "equipment" ? "Equipment" : "Judgement"}: ${cardDefinition(card.kind).name}`, hidden: false, randomHandZone: false, zone, card })),
  ];
  const zones = [
    { id: "hand", title: `HAND · ${target.handCount}`, accessibleName: `Hand · ${target.handCount} cards`, items: items.filter((item) => item.zone === "hand" || item.zone === "hand-position") },
    { id: "equipment", title: "EQUIPMENT", accessibleName: "Equipment", items: items.filter((item) => item.zone === "equipment") },
    { id: "judgement", title: "JUDGMENT", accessibleName: "Judgment", items: items.filter((item) => item.zone === "judgement") },
  ].filter((zone) => zone.items.length > 0);
  const zoneComposition = zones.map((zone) => zone.id).join("-");
  const renderItem = (item: typeof items[number]) => {
    const selected = validSelectedKeys.includes(item.key);
    const atSelectionLimit = validSelectedKeys.length >= selection.max && !selected;
    const cardButton = <button key={item.key} type="button" data-target-card-zone={item.zone} className={`target-card-picker-card ${item.hidden ? "concealed-card" : "equipment"} ${item.randomHandZone ? "random-hand-zone" : ""} ${selected ? "selected" : ""}`} disabled={disabled || atSelectionLimit} aria-pressed={selected} aria-label={item.label} onClick={() => onToggle(item.key)}>{item.randomHandZone ? <span className="concealed-hand-zone-content"><span className="target-card-picker-hand-backs" aria-hidden="true">{Array.from({ length: Math.min(target.handCount, 6) }, (_, index) => <span className="target-card-picker-hand-back" key={index}>?</span>)}{target.handCount > 6 && <span className="target-card-picker-hand-overflow">+{target.handCount - 6}</span>}</span><span className="target-card-picker-hand-copy">Random card</span></span> : item.hidden ? <span className="target-card-picker-hidden-glyph" aria-hidden="true">?</span> : item.card && <CardFace card={item.card} />}{selected && <span className="target-card-picker-check" aria-hidden="true">✓</span>}</button>;
    if (!allowPublicCardInfo || !item.card || item.hidden) return cardButton;
    return <div className="target-card-picker-public-card" key={item.key} data-public-card-picker-item={item.key}>
      {cardButton}
      <button type="button" className="target-card-picker-info" aria-label={`Card details: ${item.label}`} title="Card details" onClick={(event) => { event.stopPropagation(); onInfoCard?.(item.card!, event.currentTarget); }}><span aria-hidden="true">i</span></button>
    </div>;
  };
  const effectLabel = presentationCopy?.title ?? option?.label.replace(/^Use\s+/i, "") ?? "Target card selection";
  const amount = selection.min === selection.max ? `${selection.min}` : `${selection.min}–${selection.max}`;
  const subtitle = presentationCopy?.instruction ?? (option?.effectId === "sima_yi_fankui"
    ? "Choose 1 card to obtain"
    : option?.effectId === "frost_sword_damage_about_to_apply"
      ? `Choose ${amount} card${selection.max === 1 ? "" : "s"} to discard`
      : option?.effectId === "kirin_bow_damage_about_to_apply"
        ? "Choose 1 Mount to discard"
    : randomHandZone && selection.min === 1 && selection.max === 1
    ? "Choose where to obtain 1 card"
    : `Choose ${amount} eligible card${selection.max === 1 ? "" : "s"}`);
  const complete = validSelectedKeys.length >= selection.min && validSelectedKeys.length <= selection.max;
  return <div className="target-card-picker-overlay" role="presentation"><section className={`target-card-picker-panel target-card-picker-panel--zones${presentationCopy || compact ? " target-card-picker-panel--compact" : ""}`} role="dialog" aria-modal="false" aria-label={presentationCopy?.accessibleName ?? `${effectLabel} target card selection`}>
    <header><strong>{effectLabel.toUpperCase()}</strong><span>{subtitle}</span></header>
    <div className="target-card-picker-zones" data-zone-count={zones.length} data-zone-composition={zoneComposition}>
      {zones.map((zone) => <section className={`target-card-picker-zone target-card-picker-zone-${zone.id}`} aria-label={zone.accessibleName} key={zone.id}>
        <div className="target-card-picker-zone-heading"><h3>{zone.title}</h3>{zone.id === "hand" && handRowOverflowing && <span className="target-card-picker-zone-scroll-hint">Swipe to see all</span>}</div>
        <div ref={zone.id === "hand" && handKeys.length > 4 ? handRowRef : undefined} className="target-card-picker-card-row" aria-label={`Eligible ${zone.accessibleName}`} data-hand-scrollable={zone.id === "hand" && handKeys.length > 4 ? "true" : undefined}>
          {zone.items.map(renderItem)}
        </div>
      </section>)}
    </div>
    <CardPoolDecisionFooter
      className="target-card-picker-actions"
      selectionCount={`${validSelectedKeys.length} / ${selection.max} selected`}
      cancelAction={showCancel ? { accessibleLabel: `Cancel ${effectLabel} selection`, disabled, onClick: onCancel } : undefined}
      skipAction={canDecline ? { accessibleLabel: `Skip ${effectLabel}`, disabled, onClick: onDecline } : undefined}
      confirmAction={{ accessibleLabel: `Confirm ${effectLabel} selection`, disabled: disabled || !complete, onClick: () => onUse(validSelectedKeys) }}
    />
    {error && <p className="error" role="alert">{error}</p>}
  </section></div>;
}

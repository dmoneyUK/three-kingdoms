import type { Ref } from "react";
import { cardDefinition } from "../../../game/cards";
import type { Card } from "../../../game/model";
import { CardRankSuit } from "../../card-face";
import { suitColorClass } from "./card-suit-style";

export type LocalHandCardViewModel = {
  item: Card;
  selected: boolean;
  singleSelected: boolean;
  multiSelected: boolean;
  detailsSelected: boolean;
  inspectFocused: boolean;
  cardActionDisabled: boolean;
  skillModeEligible: boolean;
  inspectionAvailable: boolean;
  inspectionDetailsSelected: boolean;
  detailsCard: Card | null;
  marginLeft: number | string;
  zIndex?: number;
  onSelect: () => void;
  onInspectionToggle: () => void;
  onDetails: (trigger: HTMLButtonElement) => void;
};

export type LocalHandLayoutView = { cardWidth: number; step: number; measured: boolean };

export type LocalHandViewProps = {
  viewerId: string;
  fiveSeatPhoneAttackMode: boolean;
  rainingArrowsHasHandDodgeProvider: boolean;
  railRef: Ref<HTMLDivElement>;
  onRailScroll: (rail: HTMLDivElement) => void;
  layout: LocalHandLayoutView;
  overflows: boolean;
  centerSingleCard: boolean;
  cards: readonly LocalHandCardViewModel[];
};

export function LocalHandView({ viewerId, fiveSeatPhoneAttackMode, rainingArrowsHasHandDodgeProvider, railRef, onRailScroll, layout, overflows, centerSingleCard, cards }: LocalHandViewProps) {
  return <div className="local-hand-section" data-five-seat-phone-attack-mode={fiveSeatPhoneAttackMode ? "true" : undefined} data-raining-arrows-dodge-providers={rainingArrowsHasHandDodgeProvider ? "available" : undefined}>
    <div className="local-hand" data-card-origin-anchor={viewerId} aria-label="Your hand">
      {/* The native scroll region needs keyboard focus; it has no custom selection role. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div ref={railRef} onScroll={(event) => onRailScroll(event.currentTarget)} className="local-hand-rail" data-hand-layout={layout.measured ? "measured" : "pending"} style={{ justifyContent: centerSingleCard ? "center" : "flex-start" }} data-hand-overflow={overflows ? "true" : "false"} tabIndex={overflows ? 0 : undefined} role="region" aria-label={overflows ? "Hand cards — scroll horizontally to browse" : "Hand cards"}>
        {cards.map(({ item, selected, singleSelected, multiSelected, detailsSelected, inspectFocused, cardActionDisabled, skillModeEligible, inspectionAvailable, inspectionDetailsSelected, detailsCard, marginLeft, zIndex, onSelect, onInspectionToggle, onDetails }) => {
          const definition = cardDefinition(item.kind);
          return <div className={`card-slot ${singleSelected ? "single-selected" : ""} ${multiSelected ? "multi-selected" : ""} ${detailsSelected ? "details-selected" : ""} ${inspectFocused ? "inspect-focused" : ""}`} data-hand-card-id={item.id} data-card-selected={selected ? "true" : "false"} data-card-inspect-focused={inspectFocused ? "true" : "false"} key={`rail-${item.id}`} style={{ marginLeft, ...(zIndex === undefined ? {} : { zIndex }) }}>
            {(detailsSelected || inspectionDetailsSelected) && <span className="hand-card-details-frame" aria-hidden="true" />}
            <div className="hand-card-visual">
              <button aria-pressed={selected} aria-label={`${selected ? "Deselect" : "Select"} ${definition.name}`} disabled={cardActionDisabled} onClick={() => { if (!cardActionDisabled) onSelect(); }} className={`game-card ${item.kind.toLowerCase()} ${suitColorClass(item.suit)} ${selected ? "selected" : ""} ${skillModeEligible ? "hero-skill-eligible" : ""}`}>
                <CardRankSuit card={item} hand /><span className="card-name-mark">{definition.name}</span><strong>{definition.category} card</strong>
              </button>
              {fiveSeatPhoneAttackMode && singleSelected && item.kind === "Attack" && <button type="button" className="hand-card-retap-extension" aria-label={`Deselect ${definition.name}`} onClick={() => { if (!cardActionDisabled) onSelect(); }} />}
              {inspectionAvailable && <button type="button" className="hand-card-inspection-action" data-testid="hand-card-inspection-action" aria-label={`Inspect ${definition.name}`} aria-pressed={inspectFocused} onClick={onInspectionToggle} />}
              {detailsCard && <button type="button" className="hand-card-details-action" data-testid="hand-card-details-action" aria-label={`Details for ${definition.name}`} onClick={(event) => onDetails(event.currentTarget)}><span className="hand-card-details-icon" aria-hidden="true">i</span></button>}
            </div>
          </div>;
        })}
      </div>
    </div>
  </div>;
}

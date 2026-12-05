"use client";

import { useState } from "react";
import type { Card } from "../../../../game/model";
import { CardPoolDecisionFooter } from "../../../card-pool-panel";
import { CardFace } from "../../../card-face";
import type { Player } from "../player-types";

function heroName(id?: string | null) { return id ? id.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ") : "Unknown"; }

export function PrivateCardDistributionDialog({ cards, players, disabled, error, onSubmit }: { cards: Card[]; players: Player[]; disabled: boolean; error: string; onSubmit: (assignments: Array<{ cardId: string; recipientId: string }>) => void }) {
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const complete = cards.length > 0 && cards.every((card) => Boolean(assignments[card.id]));
  const assignedCount = cards.filter((card) => Boolean(assignments[card.id])).length;
  const submit = () => onSubmit(cards.map((card) => ({ cardId: card.id, recipientId: assignments[card.id] })));
  return <div className="target-card-picker-overlay" role="presentation"><section className="target-card-picker-panel choice-trigger-panel" role="dialog" aria-modal="false" aria-label="Legacy card distribution">
    <header><strong>LEGACY</strong><span>Look at the top 2 cards, then give each card to any living character.</span></header>
    <div className="legacy-distribution-row">{cards.map((card) => <div className="legacy-distribution-card" key={card.id}><CardFace card={card} /><label>Give this card to<select value={assignments[card.id] ?? ""} disabled={disabled} onChange={(event) => setAssignments((current) => ({ ...current, [card.id]: event.target.value }))}><option value="">Choose a hero</option>{players.map((player) => <option value={player.id} key={player.id}>{heroName(player.hero)}</option>)}</select></label></div>)}</div>
    <CardPoolDecisionFooter className="target-card-picker-actions" selectionCount={`${assignedCount} / ${cards.length} assigned`} confirmAction={{ accessibleLabel: "Confirm card distribution", disabled: disabled || !complete, pending: disabled, onClick: submit }} />
    {error && <p className="error" role="alert">{error}</p>}
  </section></div>;
}

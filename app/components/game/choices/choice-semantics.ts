import type { TriggerOptionView } from "../../../../game/protocol";

export type ChoiceTriggerSelection = Extract<NonNullable<TriggerOptionView["selection"]>, { type: "choice" }>;

export function isStauchnessConsequenceOption(option: TriggerOptionView): option is TriggerOptionView & { selection: ChoiceTriggerSelection } {
  const selection = option.selection;
  if (option.effectId !== "xiahou_dun_ganglie" || option.allowDecline !== false || selection?.type !== "choice") return false;
  const ids = selection.choices.map((choice) => choice.id);
  return ids.includes("take_damage")
    && ids.every((id) => id === "take_damage" || id === "discard_two")
    && (!ids.includes("discard_two") || selection.cardCountByChoice?.discard_two === 2);
}

export function stauchnessConsequenceLabel(choiceId: string) {
  if (choiceId === "discard_two") return "Discard 2 Hand cards";
  if (choiceId === "take_damage") return "Take 1 damage from Xiahou Dun";
  return choiceId;
}

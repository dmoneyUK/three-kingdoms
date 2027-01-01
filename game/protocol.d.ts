import type { TriggerOrigin, TurnEndCostOrigin } from "./pending";
import type { Pending } from "./pending";
import type { CardKind } from "./model";

export const GAMEPLAY_ACTIONS: readonly ["draw", "play_card", "serpent_spear_attack", "end_turn", "discard_cards", "respond", "decline_response", "trigger", "decline_trigger", "preview_harvest", "choose_harvest", "choose_target_card", "choose_borrowed_sword_target", "start_response_timer", "start_rescue_timer", "give_peach", "skip_rescue", "advance_timers"];
export type GameplayAction = (typeof GAMEPLAY_ACTIONS)[number];
export type PendingKind = Pending["kind"];
export type ResponseRequirement = "attack" | "dodge" | "negate" | "peach";
export type ResponseSelection = { type: "cards"; min: number; max: number; eligibleCardIds: string[] } | null;
export type ResponseOptionView = { providerId: string; satisfies: ResponseRequirement; activation: "implicit" | "explicit"; label: string; selection: ResponseSelection; playedAs?: "attack" | "dodge" | "peach" };
export type TriggerOptionView = { effectId: string; label: string; description?: string; allowDecline?: boolean; timeoutChoiceId?: string; selection: { type: "cards"; min: number; max: number; eligibleCardIds: string[]; targetIds?: string[]; targetMin?: number; targetMax?: number } | { type: "target"; targetIds: string[]; min?: number; max?: number } | { type: "target_cards"; targetId: string; min: number; max: number; eligibleKeys: string[] } | { type: "choice"; choices: { id: string; label: string }[]; eligibleHandKeys: string[]; cardCountByChoice?: Record<string, number> } | { type: "choice_and_target_cards"; choices: { id: string; label: string }[]; targetId: string; min: number; max: number; eligibleKeys: string[] } | null };
export type PlayPhaseActionView = { cardId: string; canPlayAs: "attack" };
export type PlayTargetRejectionCode = "OUT_OF_RANGE" | "TARGET_RESTRICTED" | "NO_TARGETABLE_CARDS" | "DUPLICATE_DELAYED_CARD" | "NOT_ELIGIBLE" | "ACTION_UNAVAILABLE";
export type PlayTargetRejectionView = { targetId: string; code: PlayTargetRejectionCode; distance?: number; range?: number };
export type PlayTargetEligibilityView = { mode: "card"; cardId: string; effectiveKind: CardKind; eligibleTargetIds: string[]; rejections: PlayTargetRejectionView[] }
  | { mode: "serpent_spear_attack"; effectiveKind: "Attack"; eligibleTargetIds: string[]; rejections: PlayTargetRejectionView[] };
export type BorrowedSwordTargetView = { cardId: string; targetIds: string[] };
export type TargetCardSelectionView = { targetId: string; eligibleKeys: string[] };
export type CurrentAction = { version: 3; kind: PendingKind | "response" | "turn" | "none"; actorId: string | null; deadline: number; reason: string; legalActions: GameplayAction[]; negationWindowId?: string; sharedWindow?: { windowId: string; locked: boolean; choice: "pass" | "intent" | null }; canDeclareAttack?: boolean; playPhaseActions?: PlayPhaseActionView[]; playTargetEligibility?: PlayTargetEligibilityView[]; borrowedSwordTargets?: BorrowedSwordTargetView[]; targetCardSelection?: TargetCardSelectionView; triggerOrigin?: TriggerOrigin; turnEndCostOrigin?: TurnEndCostOrigin; requirement?: ResponseRequirement; options?: ResponseOptionView[]; triggerEvent?: "turn_start" | "turn_end" | "draw_phase" | "discard_phase" | "judgement_revealed" | "judgement_effective" | "attack_targeted" | "attack_dodged" | "damage_about_to_apply" | "damage_suffered" | "hero_choice" | "hand_lost" | "equipment_lost"; triggerOptions?: TriggerOptionView[]; declineAction?: GameplayAction; distribution?: { cards: CardView[]; eligibleRecipientIds: string[] }; deckReorder?: { cards: CardView[]; minTop: number; maxTop: number }; presentation?: { resolutionId: string | null; readyAfterEventId: string | null } };
export type CardView = { id: string; kind: string; suit: string; rank: string };
export function pendingKindOf(pending: Pick<Pending, "kind"> | null | undefined): PendingKind | null;
export function canUseAction(currentAction: CurrentAction | null | undefined, action: GameplayAction): boolean;

import type { CausalContext } from "../../../../game/causal-context";
import { judgementSucceeds } from "../../../../game/decisions/judgement";
import { CARD_KINDS, type Card, type GamePhase } from "../../../../game/model";
import type {
  AttackDodgedTriggerContinuation, AttackTargetedTriggerContinuation, DamageAboutToApplyTriggerContinuation,
  DamageSufferedTriggerContinuation, DyingPending, DyingResumeEffect, EquipmentLostRecord, EquipmentLostResume,
  GroupResponsePending, HandLossTriggerContinuation, JudgementContinuation, RecoveryRecord, RecoveryResume, StratagemUsedTriggerContinuation,
  TriggerPending,
  TurnEndTriggerContinuation, TurnStartTriggerContinuation,
} from "../../../../game/pending";
import { MAX_AVAILABLE_CLASSIC_PLAYERS } from "../../../../game/room-availability";
import { CANONICAL_PROTOCOL_VERSION, type CanonicalRoomRow } from "./contracts";

const CHECKPOINT_KIND = "canonical_paid_checkpoint";
const MAX_CHECKPOINT_BYTES = 100_000;
const MAX_CHECKPOINT_FRAMES = 32;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const PHASES: readonly GamePhase[] = ["draw", "draw-skip-play", "draw-skip-draw", "draw-skip-play-skip-draw",
  "play", "play-struck", "response", "dying", "resolving", "discard", "finished"];

type Guard = (value: unknown) => boolean;
type Fields = Readonly<Record<string, Guard>>;

export type PaidCheckpointRoom = Pick<CanonicalRoomRow, "id" | "write_protocol" | "phase" | "turn_epoch" | "turn_seat" | "pending_json">;

type CheckpointIdentity = {
  readonly kind: typeof CHECKPOINT_KIND;
  readonly version: 1;
  readonly id: string;
  readonly roomUuid: string;
  readonly turnEpoch: number;
  readonly turnSeat: number;
  readonly rootEventId: string | null;
  readonly paidEventId: string | null;
};

type StageTasks = {
  equipment_loss: { losses: EquipmentLostRecord[]; resume: EquipmentLostResume };
  recovery: { records: RecoveryRecord[]; resolvedEffectIds: string[]; resume: RecoveryResume };
  damage_suffered: { continuation: DamageSufferedTriggerContinuation; mode: "next" | "finish_point" };
  attack_targeted: { continuation: AttackTargetedTriggerContinuation };
  attack_dodged: { continuation: AttackDodgedTriggerContinuation };
  damage_about_to_apply: { continuation: DamageAboutToApplyTriggerContinuation };
  stratagem_use: { continuation: StratagemUsedTriggerContinuation };
  dying_resume: { pending: DyingPending; panFengNoRescue?: { windowId: string } };
  dying_draw: { effect: DyingResumeEffect; causal?: CausalContext; resumePhase?: "play" | "play-struck" };
  judgement_final: {
    judgement: JudgementContinuation; finalCard: Card; finalEventId: string;
    decision: "not_required" | "obtain" | "decline"; result: "satisfied" | "unsatisfied";
    originalDestination: "held" | "discard"; finalDestination: "held" | "hand" | "discard";
    destinationOwnerId?: string;
  };
  turn_start: { continuation: TurnStartTriggerContinuation };
  turn_end: { continuation: TurnEndTriggerContinuation; lostHand?: Card[] };
  group_step: { pending: GroupResponsePending; mode: "finish" | "advance" };
  forced_damage: { resume: Extract<EquipmentLostResume, { kind: "forced_damage" }> };
  phase_resume: { phase: GamePhase; playerId: string | null };
};

export type PaidCheckpoint = { [Stage in keyof StageTasks]: CheckpointIdentity & {
  readonly stage: Stage; readonly task: Readonly<StageTasks[Stage]>;
} }[keyof StageTasks];

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function shape(required: Fields, optional: Fields = {}): Guard {
  return (value) => object(value)
    && Object.entries(required).every(([key, guard]) => Object.hasOwn(value, key) && guard(value[key]))
    && Object.keys(value).every((key) => Object.hasOwn(required, key) || (Object.hasOwn(optional, key) && optional[key](value[key])));
}

const oneOf = (...values: readonly unknown[]): Guard => (candidate) => values.includes(candidate);
const id: Guard = (value) => typeof value === "string" && value.length !== 0;
const uuid: Guard = (value) => typeof value === "string" && UUID.test(value);
const nonNegative: Guard = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const seat: Guard = (value) => typeof value === "number" && nonNegative(value) && value < MAX_AVAILABLE_CLASSIC_PLAYERS;
const nullable = (guard: Guard): Guard => (value) => value === null || guard(value);
const phase = oneOf(...PHASES);
const checkpointIdentity = {
  kind: oneOf(CHECKPOINT_KIND), version: oneOf(1), id: uuid, roomUuid: uuid,
  turnEpoch: nonNegative, turnSeat: seat, rootEventId: nullable(id), paidEventId: nullable(id),
};

const text: Guard = (value) => typeof value === "string";
const boolean: Guard = (value) => typeof value === "boolean";
const positive: Guard = (value) => typeof value === "number" && nonNegative(value) && value > 0;
const list = (guard: Guard): Guard => (value) => Array.isArray(value) && value.every(guard);
const strings = list(id);
const cardKind = oneOf(...CARD_KINDS);
const suit = oneOf("♥", "♦", "♣", "♠");
const card = shape({ id, kind: cardKind, suit, rank: oneOf("A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K") });
const cards: Guard = (value) => Array.isArray(value) && value.every(card)
  && new Set(value.map((item: Card) => item.id)).size === value.length;
const borrowedSwordOriginFields = { roomUuid: uuid, turnEpoch: nonNegative, turnSeat: seat,
  borrowedSwordEventId: id, borrowedSwordResolutionId: id, borrowedSwordCardId: id,
  forcedInteractionId: id, forcedFrameId: id, borrowerId: id, holderId: id, targetId: id,
  attackEventId: id, attackResolutionId: id,
  providerId: oneOf("card", "guan_yu_red_card_attack", "zhao_yun_dodge_as_attack", "serpent_spear_attack"), materials: cards };
const borrowedSwordOrigin = shape(borrowedSwordOriginFields);
const borrowedSwordDamageOrigin = shape({ ...borrowedSwordOriginFields, damageEventId: id });
const causal = shape({ interactionId: id, frameId: id }, { parentFrameId: nullable(id), causeNodeId: id });
const origin = oneOf("card", "serpent_spear", "green_dragon", "halberd", "duel", "triggered", "borrowed_sword");
const attackPath = { sourceId: id, targetId: id, resumePhase: phase, sequenceStartCardId: id };
const optionalAttackPath = { resumePlayerId: id, rootEventId: id, origin };
const declaration = shape({ ...attackPath, origin, physicalCards: cards }, { ...optionalAttackPath,
  attackCard: card, ignoresArmor: boolean, requiredDodgeCount: positive, dodgeSuppressed: boolean, resolutionId: id, borrowedSwordOrigin, causal,
});

function tagged(key: string, variants: Fields): Guard {
  return (value) => {
    if (!object(value)) return false;
    const tag = value[key];
    return typeof tag === "string" && Object.hasOwn(variants, tag) && variants[tag](value);
  };
}

function variant(kind: string, fields: Fields, optional?: Fields): Guard {
  return shape({ kind: oneOf(kind), ...fields }, optional);
}

const requirement = tagged("kind", {
  dodge: variant("dodge", {}, { sourceId: id, targetId: id, count: positive,
    attack: shape({}, { cardId: id, suit, ignoresArmor: boolean }) }),
  attack: variant("attack", {}, { sourceId: id, actorId: id, count: positive,
    context: oneOf("duel", "barbarian_invasion", "green_dragon") }),
  negate: variant("negate", {}, { sourceId: id, targetId: id }),
  peach: variant("peach", { targetId: id }, { sourceId: id }),
});
const delegation = shape({ kind: oneOf("attack", "dodge"), requesterId: id, providerId: id, remainingActorIds: strings }, {
  publicEntourage: shape({ semantics: oneOf("PROVEN"), providerId: oneOf("cao_cao_hujia"), invocationEventId: id,
    requesterId: id, requesterHeroId: oneOf("cao-cao"), requesterRole: oneOf("Lord"), rootEventId: id,
    rootCardId: id, rootResolutionId: id, sourceId: id, interactionId: id, rootFrameId: id, helperActorId: id,
    helperHeroId: id, committedIdentity: shape({ interactionId: id, rootFrameId: id, checkpointId: id, presentationRevision: nonNegative }) }),
});
const responseFields = { actorId: id, requirement, reason: text };
const responseOptional = { deadline: nonNegative, resolutionId: id, readyAfterEventId: id,
  disabledProviderIds: strings, delegation, causal };
const groupProgress = shape({ version: oneOf(1), interactionId: id, groupFrameId: id,
  resolutionSemantics: oneOf("GROUP", "ORDERED"), participants: list(shape({ playerId: id,
    status: oneOf("PENDING", "CURRENT", "PAUSED", "RESOLVED", "NO_LONGER_APPLICABLE") }, {
    outcome: oneOf("AVOIDED", "DAMAGED", "NEGATED", "DEFEATED"),
  })),
});
const group = variant("group", { cardKind: oneOf("BarbarianInvasion", "RainingArrows", "SkyPiercingHalberdAttack"),
  sourceId: id, remainingIds: strings, requiredKind: oneOf("Attack", "Dodge"), resumePhase: phase,
}, { heldCards: cards, damageCards: cards, physicalSuit: suit, sequenceStartCardId: id, rootEventId: id,
  resolutionId: id, participantProgress: groupProgress, pendingDamageParticipantId: id, causal });
const groupResponse = variant("response", { ...responseFields, continuation: group }, responseOptional);
const negationHistory = list(shape({ nodeId: id, interactionId: id, frameId: id, causedByNodeId: nullable(id),
  actorId: id, physicalCardId: id, kind: oneOf("NEGATION_CARD") }, { publicEventId: id }));
const negationCausalResume = tagged("kind", {
  root: variant("root", {}),
  parent: variant("parent", { stage: oneOf("ATTACK_RESPONSE", "DUEL_EXCHANGE", "GROUP_RESOLUTION", "DAMAGE", "DYING",
    "JUDGEMENT", "NEGATION", "FORCED_ACTION", "SEQUENTIAL_CHOICE", "SETTLEMENT"),
  current: shape({ currentSourceId: nullable(id), currentEffect: id, currentTargetIds: strings, resolvingPlayerId: nullable(id) }),
  }),
});
const harvestProgress = shape({ version: oneOf(2), interactionId: id, rootFrameId: id, rootEventId: id,
  rootResolutionId: id, rootCardId: id, currentParticipantId: nullable(id),
  participants: list(shape({ playerId: id, status: oneOf("PENDING", "CURRENT", "RESOLVED", "NO_LONGER_APPLICABLE") },
    { outcome: oneOf("CHOSE_CARD", "NEGATED") })),
}, { publicNegationResponses: list(shape({ order: nonNegative, interactionId: id, rootFrameId: id, rootEventId: id,
  rootResolutionId: id, rootCardId: id, effectParticipantId: id, parentFrameId: id, frameId: id, nodeId: id,
  causedByNodeId: nullable(id), actorId: id, cardId: id, eventId: id, resolutionId: id })) });
const harvest = variant("harvest", { sourceId: id, actorId: id, remainingIds: strings, revealed: cards,
  resumePhase: phase, reason: text,
}, { revealEventId: id, availableIds: strings, choices: list(shape({ cardId: id, playerId: id, playerName: text })),
  participantProgress: harvestProgress, previewCardId: id, choiceDeadlineAt: nonNegative, completeAt: nonNegative,
  readyAfterEventId: id,
  heldCards: cards, causal });
const deferredStratagem = tagged("kind", {
  draw_two: variant("draw_two", { cardId: id }), oath: variant("oath", {}),
  harvest: variant("harvest", { chooserIds: strings, rootEventId: id, rootResolutionId: id, rootCardId: id }),
  harvest_target: variant("harvest_target", { pending: harvest }),
  borrowed_sword: variant("borrowed_sword", { targetId: id }),
  dismantle: variant("dismantle", { targetId: id }), steal: variant("steal", { targetId: id }),
  duel: variant("duel", { pending: (value) => response(value) }),
  group: variant("group", { pending: groupResponse }),
  overindulgence: variant("overindulgence", { targetId: id, cardId: id }),
  lightning: variant("lightning", { targetId: id, cardId: id }),
  rations_depleted: variant("rations_depleted", { targetId: id, cardId: id }),
  judgement: variant("judgement", { targetId: id, cardId: id }, { causalResume: negationCausalResume }),
});
const responseContinuation = tagged("kind", {
  attack: variant("attack", { sourceId: id, targetId: id }, { resumePhase: phase, sequenceStartCardId: id,
    ...optionalAttackPath, physicalCardId: id, physicalSuit: suit, damageCards: cards, ignoresArmor: boolean,
    requiredDodgeCount: positive, resolutionId: id, causal }),
  influencing_attack: variant("influencing_attack", { ...attackPath, origin: oneOf("triggered") }, { causal }),
  group,
  duel: variant("duel", { sourceId: id, targetId: id, opponentId: id, resumePhase: phase }, { resumePlayerId: id,
    rootEventId: id, damageCards: cards, requiredAttackCount: positive, attackResponseCount: nonNegative,
    negationHistory, wushuangPlayerId: id, lust: shape({ rootEventId: id, ownerId: id, firstParticipantId: id,
      secondParticipantId: id, firstActorId: id }), causal }),
  negation: variant("negation", { sourceId: id, remainingIds: strings, negated: boolean, cardName: text,
    effectTargetId: id, resumePhase: phase, effect: deferredStratagem }, { rootCardKind: cardKind, rootEventId: id,
    rootResolutionId: id, rootCardId: id, heldCards: cards, responseTarget: text, latestNegationPlayerId: id,
    latestNegationCardId: id, chainDepth: nonNegative, resolutionId: id, negationHistory, causal }),
  borrowed_sword_attack: variant("borrowed_sword_attack", { sourceId: id, holderId: id, targetId: id, resumePhase: phase,
    resumePlayerId: id, weaponId: id, origin: oneOf("borrowed_sword") }, { rootEventId: id, rootResolutionId: id,
    rootCardId: id, negationHistory, causal }),
});
const response = variant("response", { ...responseFields, continuation: responseContinuation }, responseOptional);

const targeted = variant("attack_targeted_event", { declaration }, { group: groupResponse, resolvedEffectIds: strings, causal });
const dodged = variant("attack_dodged_event", attackPath, { ...optionalAttackPath, originalAttackCards: cards,
  resolutionId: id, causal });
const incoming = variant("damage_about_to_apply_event", attackPath, { ...optionalAttackPath, physicalSuit: suit, causal });
const turnStart = variant("turn_start_event", { playerId: id }, { resolvedEffectIds: strings, causal });
const turnEnd = variant("turn_end_event", { endingPlayerId: id, endingSeat: seat, stage: oneOf("activation", "equipment") }, {
  sourceId: id, targetId: id, resolvedEffectIds: strings,
  discardHandoff: shape({ eventId: id, actorId: id, cardCount: nonNegative, deadline: nonNegative }),
});
const damage = variant("damage_suffered_event", { targetId: id, amount: positive, resumePhase: phase,
  sequenceStartCardId: id, stage: oneOf("reaction", "secondary") }, {
  ...optionalAttackPath, sourceId: id, damagePointIndex: nonNegative, damagePointCount: positive, damageCards: cards,
  damageCause: oneOf("attack", "duel", "other"), physicalSuit: suit, secondaryEffectId: id, resolvedEffectIds: strings,
  resolvedDamagePointEffectIds: strings, resumeGroup: groupResponse, resumeDamageSuffered: (value) => damage(value),
  resumeTurnEnd: turnEnd, judgementCard: card, resolutionId: id, causal,
});
const dyingEffect = variant("draw_cards", { playerId: id, amount: positive, label: text }, {
  publicOutcome: shape({ eventId: id, rootEventId: id, skillLabel: id, hpCostLost: positive }),
});
const dying = variant("dying", { sourceId: nullable(id), targetId: id, actorId: id, remainingIds: strings,
  deadline: nonNegative, resumePlayerId: id, reason: text }, {
  sharedRescue: shape({ round: positive }, { responseEventId: id }), resumePhase: phase, resumePending: groupResponse,
  resumeTrigger: damage, resumeEffect: dyingEffect, rootEventId: id, origin, borrowedSwordOrigin: borrowedSwordDamageOrigin,
  hpLossCause: oneOf("pan_feng_axe_of_insanity"), causal,
});
const loss = shape({ playerId: id, lostCards: cards }, { reason: text });
const beforeHand = shape({ playerId: id, beforeHand: cards });
const forcedDamage = variant("forced_damage", { ...attackPath, amount: positive, label: text }, {
  ...optionalAttackPath, damageCards: cards, damageDescription: text, handLoss: beforeHand, causal,
});
const equipmentResume = tagged("kind", {
  phase: variant("phase", { phase }, { playerId: id, handLoss: beforeHand }),
  lust_duel: variant("lust_duel", { ownerId: id, firstId: id, secondId: id, resumePhase: phase }, { rootEventId: id, handLoss: beforeHand }),
  attack_targeted: variant("attack_targeted", { continuation: targeted }, { handLoss: beforeHand }),
  attack_dodged: variant("attack_dodged", { continuation: dodged }, { handLoss: beforeHand }),
  forced_damage: forcedDamage,
  turn_end: variant("turn_end", { continuation: turnEnd }, { handLoss: beforeHand }),
  damage_about_to_apply: variant("damage_about_to_apply", { continuation: incoming }, { handLoss: beforeHand }),
  damage_suffered: variant("damage_suffered", { continuation: damage }, { handLoss: beforeHand }),
});
const recovery = shape({ playerId: id, amountRecovered: positive }, { sourceId: id, reason: text,
  publicOutcomeEventId: id, causal });
const recoveryResume = tagged("kind", {
  phase: variant("phase", { phase }, { playerId: id, handLoss: beforeHand }),
  turn_start: variant("turn_start", { continuation: turnStart }),
  dying: variant("dying", { pending: dying }, { handLoss: beforeHand }),
  damage_suffered: variant("damage_suffered", { continuation: damage }),
});
const stratagem = variant("stratagem_used_event", { sourceId: id, physicalCardId: id, effectiveCard: card, targetName: text,
  effectTargetId: id, effect: deferredStratagem, resume: oneOf("negation", "direct"), resumePhase: phase },
{ physicalCardWasDiscarded: boolean });
const judgementResume = tagged("kind", {
  luoshen: variant("luoshen", { playerId: id }),
  delayed: variant("delayed", { targetId: id, delayedCard: card, remainingDelayedCards: cards, resumePhase: phase }),
  attack_targeted: variant("attack_targeted", { declaration }, { group: groupResponse }),
  response: variant("response", { ...responseFields, continuation: responseContinuation }, {
    providerId: id, resolutionId: id, disabledProviderIds: strings, delegation,
  }),
  damage_suffered: variant("damage_suffered", { continuation: damage }),
});
const judgement = shape({ targetId: id, purpose: oneOf("luoshen", "overindulgence", "rations_depleted", "lightning",
  "eight_trigrams", "ganglie", "cavalry"), revealedCard: card, resume: judgementResume }, {
  revealedEventId: id, activationEventId: id, actionRootEventId: id, resolutionId: id, causal,
});
const judgementFinal = shape({ judgement, finalCard: card, finalEventId: id,
  decision: oneOf("not_required", "obtain", "decline"), result: oneOf("satisfied", "unsatisfied"),
  originalDestination: oneOf("held", "discard"), finalDestination: oneOf("held", "hand", "discard"),
}, { destinationOwnerId: id });

const stageTasks = {
  equipment_loss: shape({ losses: list(loss), resume: equipmentResume }),
  recovery: shape({ records: list(recovery), resolvedEffectIds: strings, resume: recoveryResume }),
  damage_suffered: shape({ continuation: damage, mode: oneOf("next", "finish_point") }),
  attack_targeted: shape({ continuation: targeted }),
  attack_dodged: shape({ continuation: dodged }),
  damage_about_to_apply: shape({ continuation: incoming }),
  stratagem_use: shape({ continuation: stratagem }),
  dying_resume: shape({ pending: dying }, { panFengNoRescue: shape({ windowId: id }) }),
  dying_draw: shape({ effect: dyingEffect }, { causal, resumePhase: oneOf("play", "play-struck") }),
  judgement_final: judgementFinal,
  turn_start: shape({ continuation: turnStart }),
  turn_end: shape({ continuation: turnEnd }, { lostHand: cards }),
  group_step: shape({ pending: groupResponse, mode: oneOf("finish", "advance") }),
  forced_damage: shape({ resume: forcedDamage }),
  phase_resume: shape({ phase, playerId: nullable(id) }),
} satisfies Record<keyof StageTasks, Guard>;

function withinFrameLimit(value: unknown, depth = 0): boolean {
  if (depth > MAX_CHECKPOINT_FRAMES) return false;
  if (Array.isArray(value)) return value.every((item) => withinFrameLimit(item, depth + 1));
  if (object(value)) return Object.values(value).every((item) => withinFrameLimit(item, depth + 1));
  return true;
}

const stage: Guard = (value) => typeof value === "string" && Object.hasOwn(stageTasks, value);
const checkpointEnvelope = shape({ ...checkpointIdentity, stage, task: object });

function hasPaidCheckpointShape(value: unknown): value is PaidCheckpoint {
  if (!object(value) || !checkpointEnvelope(value) || !withinFrameLimit(value)) return false;
  const { stage, task } = value;
  // A stratagem has already paid its physical root before this stage is stored.
  if (stage === "stratagem_use" && (!value.rootEventId || !value.paidEventId)) return false;
  return typeof stage === "string" && Object.hasOwn(stageTasks, stage) && stageTasks[stage as keyof StageTasks](task);
}

function judgementDestinationsAgree(task: StageTasks["judgement_final"]): boolean {
  const original = task.judgement.revealedCard;
  const final = task.finalCard;
  const sameCard = original.id === final.id;
  return (task.originalDestination === "held") === sameCard
    && (!sameCard || original.kind === final.kind && original.suit === final.suit && original.rank === final.rank)
    && (task.finalDestination === "hand" ? task.destinationOwnerId === task.judgement.targetId : task.destinationOwnerId === undefined)
    && (task.result === "satisfied") === judgementSucceeds(task.judgement.purpose, final);
}

/** Walk only owning continuation fields. Historical/cost card copies do not own cards. */
export function paidCheckpointHeldCardIds(checkpoint: PaidCheckpoint): ReadonlySet<string> | null {
  const ids = new Set<string>();
  function claim(cardId: string): boolean {
    if (ids.has(cardId)) return false;
    ids.add(cardId);
    return true;
  }
  function claimCards(values: unknown): boolean {
    return !Array.isArray(values) || values.every((value) => object(value) && typeof value.id === "string" && claim(value.id));
  }
  const overriddenHeldZones = new WeakSet<object>();
  function visit(value: unknown): boolean {
    if (Array.isArray(value)) return value.every(visit);
    if (!object(value)) return true;
    if (value.kind === "negation" && Array.isArray(value.heldCards) && object(value.effect)
      && object(value.effect.pending)) {
      // While Negation owns the held zone, its Group/Harvest continuation
      // retains the older copy for resumption, not a second physical zone.
      const pending = value.effect.pending;
      if (value.effect.kind === "harvest_target") overriddenHeldZones.add(pending);
      if (value.effect.kind === "group" && object(pending.continuation)) overriddenHeldZones.add(pending.continuation);
    }
    if (!overriddenHeldZones.has(value) && !claimCards(value.heldCards)) return false;
    if (value.kind === "harvest" && Array.isArray(value.revealed)) {
      const revealed = value.revealed;
      const availableIds = Array.isArray(value.availableIds) ? value.availableIds : null;
      const available = availableIds && new Set(availableIds);
      const chosen = new Set(Array.isArray(value.choices) ? value.choices.map((choice) => choice.cardId) : []);
      if (available && (available.size !== availableIds.length
        || [...available].some((cardId) => chosen.has(cardId) || !revealed.some((item) => item.id === cardId)))) return false;
      if (!claimCards(revealed.filter((item) => available ? available.has(item.id) : !chosen.has(item.id)))) return false;
    }
    return Object.entries(value).every(([key, child]) => key === "heldCards" || key === "revealed" || visit(child));
  }
  if (checkpoint.stage === "judgement_final") {
    const task = checkpoint.task;
    if (!judgementDestinationsAgree(task) || task.finalDestination === "held" && !claim(task.finalCard.id)) return null;
  }
  if (!visit(checkpoint.task)) return null;
  if (checkpoint.stage === "stratagem_use") {
    const { physicalCardId, physicalCardWasDiscarded } = checkpoint.task.continuation;
    if (physicalCardWasDiscarded === true && ids.has(physicalCardId)) return null;
    if (physicalCardWasDiscarded === false) ids.add(physicalCardId);
  }
  return ids;
}

function isPaidCheckpoint(value: unknown): value is PaidCheckpoint {
  return hasPaidCheckpointShape(value) && paidCheckpointHeldCardIds(value) !== null;
}

function boundedJson(value: string | null): unknown {
  if (value === null || value.length > MAX_CHECKPOINT_BYTES
    || new TextEncoder().encode(value).byteLength > MAX_CHECKPOINT_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed;
  } catch {
    return null;
  }
}

/** Only the protected room snapshot supplies the checkpoint and its byte fence. */
export function readPaidCheckpoint(room: PaidCheckpointRoom): { checkpoint: PaidCheckpoint; pendingJson: string } | null {
  if (room.write_protocol !== CANONICAL_PROTOCOL_VERSION || room.phase !== "resolving" || room.pending_json === null) return null;
  const checkpoint = boundedJson(room.pending_json);
  if (!isPaidCheckpoint(checkpoint) || checkpoint.roomUuid !== room.id
    || checkpoint.turnEpoch !== room.turn_epoch || checkpoint.turnSeat !== room.turn_seat) return null;
  return { checkpoint, pendingJson: room.pending_json };
}

/** A malformed reserved tag is private as well; callers must never project it. */
export function isPaidCheckpointRecord(value: unknown): boolean {
  return object(value) && value.kind === CHECKPOINT_KIND;
}

export function hasPaidHandLossResume(value: unknown): boolean {
  return object(value) && value.kind === "trigger"
    && object(value.continuation) && value.continuation.kind === "hand_loss_event"
    && Object.hasOwn(value.continuation, "canonicalResume");
}

/** Operates on an unshared, newly parsed JSON tree, never the revision input. */
export function removePrivatePaidContinuations(value: unknown): void {
  if (!object(value) && !Array.isArray(value)) return;
  const stack: unknown[] = [value];
  while (stack.length) {
    const entry = stack.pop();
    if (Array.isArray(entry)) {
      for (let index = 0; index < entry.length; index += 1) {
        if (isPaidCheckpointRecord(entry[index])) entry[index] = null;
        else stack.push(entry[index]);
      }
    } else if (object(entry)) {
      delete entry.canonicalResume;
      for (const [key, child] of Object.entries(entry)) {
        if (isPaidCheckpointRecord(child)) delete entry[key];
        else stack.push(child);
      }
    }
  }
}

type PaidHandLossTrigger = TriggerPending & {
  readonly event: "hand_lost";
  readonly continuation: HandLossTriggerContinuation & {
    readonly resumePhase: "resolving";
    readonly canonicalResume: PaidCheckpoint;
  };
};

const paidHandLossContinuation = variant("hand_loss_event", {
  playerId: id, lostCards: cards, resumePhase: oneOf("resolving"), resumeTurnSeat: seat, canonicalResume: isPaidCheckpoint,
});
const paidHandLossTrigger = variant("trigger", { actorId: id, event: oneOf("hand_lost"), reason: text,
  continuation: paidHandLossContinuation }, { deadline: nonNegative, resolutionId: id, readyAfterEventId: id,
  resolvedEffectIds: strings, causal });

function isPaidHandLossTrigger(value: unknown): value is PaidHandLossTrigger {
  return paidHandLossTrigger(value);
}

export function readPaidHandLossResume(room: PaidCheckpointRoom): PaidHandLossTrigger | null {
  if (room.write_protocol !== CANONICAL_PROTOCOL_VERSION || room.phase !== "response") return null;
  const trigger = boundedJson(room.pending_json);
  if (!withinFrameLimit(trigger) || !isPaidHandLossTrigger(trigger)) return null;
  const { canonicalResume, playerId, lostCards, resumeTurnSeat } = trigger.continuation;
  if (!lostCards.length || trigger.actorId !== playerId || canonicalResume.roomUuid !== room.id
    || canonicalResume.turnEpoch !== room.turn_epoch || canonicalResume.turnSeat !== room.turn_seat
    || resumeTurnSeat !== canonicalResume.turnSeat) return null;
  return trigger;
}

/** Attach to the existing hand-loss choice only after its rule has opened it. */
export function suspendPaidCheckpoint(trigger: TriggerPending, room: PaidCheckpointRoom): string | null {
  const current = readPaidCheckpoint(room);
  if (!current || trigger.event !== "hand_lost" || trigger.continuation.kind !== "hand_loss_event"
    || trigger.continuation.resumePending !== undefined || trigger.continuation.resumeRecovery !== undefined
    || Object.hasOwn(trigger.continuation, "canonicalResume")) return null;
  const suspended = { ...trigger, continuation: { ...trigger.continuation, canonicalResume: current.checkpoint } };
  if (!withinFrameLimit(suspended) || !isPaidHandLossTrigger(suspended)) return null;
  const pendingJson = JSON.stringify(suspended);
  return readPaidHandLossResume({ ...room, phase: "response", pending_json: pendingJson }) ? pendingJson : null;
}

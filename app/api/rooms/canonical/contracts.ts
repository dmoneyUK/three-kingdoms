import type { Card } from "../../../../game/model";

export const CANONICAL_PROTOCOL_VERSION = 1 as const;
export const CANONICAL_MAX_COUNTER = Number.MAX_SAFE_INTEGER;
export const CANONICAL_MAX_OUTSTANDING = 32;

export type CanonicalProtocol =
  | { kind: "legacy" }
  | { kind: "protected"; control: CanonicalControlRow }
  | { kind: "missing" }
  | { kind: "blocked"; reason: CanonicalBlockReason };

export type CanonicalBlockReason =
  | "schema_unavailable"
  | "protocol_mismatch"
  | "control_missing"
  | "control_invalid"
  | "room_missing"
  | "snapshot_invalid"
  | "unsupported_operation"
  | "stale_snapshot"
  | "attempt_unavailable"
  | "receipt_mismatch"
  | "transaction_ambiguous";

export type CanonicalControlRow = {
  room_uuid: string;
  protocol: number;
  lifecycle: string;
  scheduler_initialized: number;
  scheduling_revision: number;
  projection_revision: number;
  reserved_high: number;
  sealed_through: number;
  acked_through: number;
};

export type CanonicalRoomRow = {
  id: string;
  code: string;
  host_player_id: string;
  status: string;
  max_players: number;
  created_at: number;
  last_activity_at: number | null;
  turn_seat: number | null;
  turn_epoch: number;
  turn_start_public_sequence: number | null;
  phase: string | null;
  deck_json: string | null;
  discard_json: string | null;
  log_json: string | null;
  pending_json: string | null;
  shared_response_commit_id: string | null;
  skill_state_json: string | null;
  causal_envelope_json: string | null;
  test_room: number;
  test_hand_preset_json: string | null;
  test_hand_config_revision: number;
  write_protocol: number;
};

export type CanonicalPlayerRow = {
  id: string;
  room_id: string;
  name: string;
  token_hash: string;
  seat: number;
  role: string | null;
  ready: number;
  hero: string | null;
  hp: number | null;
  max_hp: number | null;
  hero_options_json: string | null;
  hand_json: string | null;
  judgement_json: string | null;
  equipment_json: string | null;
  alive: number;
  is_test_player: number;
  controller_type: string;
  controller_request_id: string | null;
  connected_at: number;
};

export type CanonicalSubmissionRow = {
  table_kind: "shared" | "negation";
  room_id: string;
  window_id: string;
  player_id: string;
  submission_json: string;
  created_at: number;
};

export type CanonicalWorkRow = {
  decision_id: string;
  room_id: string;
  bot_id: string;
  action_revision: string;
  status: string;
  attempts: number;
  available_at: number;
  lease_token: string | null;
  lease_until: number | null;
  budget_reserved: number;
  error_code: string | null;
  created_at: number;
  updated_at: number;
};

export type CanonicalSchedulerRow = {
  room_id: string;
  lease_token: string | null;
  lease_until: number;
  actions_reserved: number;
  created_at: number;
  updated_at: number;
};

export type CanonicalSnapshot = {
  protocol: CanonicalProtocol;
  room: CanonicalRoomRow;
  players: readonly CanonicalPlayerRow[];
  submissions: readonly CanonicalSubmissionRow[];
  /** Exact Negation rows left behind only when no persisted response window is active. */
  retiredNegationSubmissions?: readonly CanonicalSubmissionRow[];
  work: readonly CanonicalWorkRow[];
  scheduler: CanonicalSchedulerRow | null;
  scratchCount: number;
};

/** Snapshot fence for an inactive private restore; never a client command. */
export type CanonicalPaidHandLossAuthority = {
  readonly actorId: string;
  readonly tokenHash: string;
  readonly expectedPendingJson: string;
  readonly expectedSchedulingRevision: number;
};

export type CanonicalPaidHandLossRestoreInput = CanonicalPaidHandLossAuthority & {
  readonly kind: "w06_paid_hand_loss_restore";
  readonly choice: "apply" | "decline";
  readonly actionRevision: string;
  readonly expectedLogJson: string | null;
  readonly handJson: string | null;
  readonly deckJson: string | null;
  readonly discardJson: string | null;
  readonly logJson: string;
};

/** D101's private decision and its subsequent physical-card writes. */
export type CanonicalJudgementRecordInput = {
  kind: "w10_judgement_record";
  actorId: string;
  tokenHash: string;
  expectedPendingJson: string;
  checkpointJson: string;
};

/** The authenticated start or replacement of the single delayed D101 judgement. */
export type CanonicalJudgementStepInput = {
  kind: "w10_judgement_step";
  step: "open" | "replace" | "keep" | "eight_trigrams" | "extra_open" | "extra_decline" | "extra_replace" | "extra_keep" | "extra_obtain" | "extra_skip";
  actorId: string;
  tokenHash: string;
  seed: string;
  now: number;
  cardId: string | null;
  expectedPendingJson: string | null;
  expectedS: number;
  expectedP: number;
  phase: string;
  pendingJson: string | null;
  deckJson: string | null;
  discardJson: string | null;
  logJson: string;
  causalEnvelopeJson: string | null;
  playerChanges: readonly { playerId: string; handJson?: string | null; judgementJson?: string | null; hp?: number | null; alive?: number; equipmentJson?: string | null }[];
};

export type CanonicalJudgementDestinationInput = {
  kind: "w10_judgement_destination";
  actorId: string;
  expectedPendingJson: string;
  expectedS: number;
  expectedP: number;
  turnEpoch: number;
  turnSeat: number;
  checkpointJson: string;
  discardJson: string | null;
  logJson: string;
  handJson: string | null;
};

export type CanonicalJudgementResumeInput = {
  kind: "w10_judgement_resume";
  actorId: string;
  expectedPendingJson: string;
  expectedS: number;
  expectedP: number;
  turnEpoch: number;
  turnSeat: number;
  step: "delayed" | "resume_draw" | "cavalry_final" | "purpose" | "ganglie_final";
  purposeNow?: number;
  phase: string;
  pendingJson: string | null;
  deckJson: string | null;
  discardJson: string | null;
  logJson: string;
  causalEnvelopeJson: string | null;
  playerChanges: readonly { playerId: string; handJson?: string; judgementJson?: string }[];
};

/** Private, server-owned continuation of the selected paid Second Wind path. */
export type CanonicalPhaseResumeInput = {
  readonly kind: "phase_resume";
  readonly actorId: string;
  readonly checkpointId: string;
  readonly paidEventId: string;
  readonly expectedPendingJson: string;
  readonly expectedSchedulingRevision: number;
  readonly expectedProjectionRevision: number;
  readonly turnEpoch: number;
  readonly turnSeat: number;
  readonly phase: "play" | "play-struck";
};

export type CanonicalOperationKind =
  | "f1.w14.idle_expiry"
  | "f1.w01.join"
  | "f1.test.w19.ready"
  | "f1.test.w02.enable_all_bot"
  | "f1.test.w02.add_test_seats"
  | "f1.w02.add_bot"
  | "f1.w02.remove_bot"
  | "f1.test.w02.enable_test_room"
  | "f1.test.w02.configure_test_hands"
  | "f1.test.w07.shared_submission"
  | "f1.test.w07.negation_submission"
  | "f1.w03.start_heroes"
  | "f1.w03.choose_hero"
  | "f1.w03.initial_deal"
  | "f1.w04.transition"
  | "f1.w13.turn_reaction"
  | "f1.w13.turn_end"
  | "f1.w13.discard_open" | "f1.w13.discard_commit" | "f1.w13.handoff_wait" | "f1.w13.handoff_due" | "f1.w13.handoff_advance"
  | "f1.w05.play"
  | "f1.w11.ordinary_damage"
  | "f1.w11.damage"
  | "f1.w12.dying"
  | "f1.w12.continue"
  | "f1.w11.kirin"
  | "f1.w11.kirin_resume"
  | "f1.w11.frost"
  | "f1.w11.frost_resume"
  | "f1.w11.axe"
  | "f1.w11.axe_resume"
  | "f1.w05.yin_yang_choice"
  | "f1.w11.green_dragon"
  | "f1.w08.window_claim"
  | "f1.w09.window_settle"
  | "f1.w09.harvest_step"
  | "f1.w09.target_hand"
  | "f1.w09.target_card"
  | "f1.w09.private_choice"
  | "f1.w06.recovery"
  | "f1.w06.paid_hand_loss_restore"
  | "f1.w10.judgement_record"
  | "f1.w10.judgement_step"
  | "f1.w10.judgement_destination"
  | "f1.w10.judgement_resume"
  | "f1.phase_resume";

export type CanonicalHeroAssignment = {
  playerId: string;
  role: string;
  heroOptionIds: readonly string[];
};

export type CanonicalHeroRuntimeFence = {
  decisionId: string;
  actionRevision: string;
  workLeaseToken: string;
  roomLeaseToken: string;
  now: number;
};

export type CanonicalInitialDealPlayer = {
  playerId: string;
  seat: number;
  role: string;
  heroId: string;
  hp: number;
  maxHp: number;
  hand: readonly Card[];
};

export type CanonicalW04TransitionInput = {
  kind: "w04_transition";
  transition: "draw_open" | "draw_settle" | "draw_replacement" | "turn_start" | "turn_end"
    | "discard_open" | "discard_commit" | "handoff_wait" | "handoff_due" | "handoff_advance";
  handoff?: { seed: string; now: number; cardIds: string[]; deadOwner?: true };
  actorId: string;
  tokenHash: string;
  expectedTurnSeat: number | null;
  expectedTurnEpoch: number;
  expectedPhase: string | null;
  expectedPendingJson: string | null;
  expectedDeckJson: string | null;
  expectedDiscardJson: string | null;
  expectedLogJson: string | null;
  expectedSkillStateJson: string | null;
  expectedCausalEnvelopeJson: string | null;
  resumePhase: string;
  additionalCards: number;
  drawModifier: { effectId: "zhou_yu_yingzi" | "xu_chu_bared_bodied"; amount: 1 | -1; modifierId?: "bared_bodied" } | null;
  turnSeat: number | null;
  turnEpochIncrement: 0 | 1;
  turnStartPublicSequence: number | null;
  phase: string;
  pendingJson: string | null;
  deck: readonly Card[];
  discard: readonly Card[];
  log: readonly string[];
  skillStateJson: string | null;
  playerChanges: readonly { playerId: string; handJson: string }[];
  drawnCards: readonly Card[];
  transfers: readonly { sourceId: string; cardId: string }[];
  runtimeFence: CanonicalHeroRuntimeFence | null;
};

export type CanonicalW05PlayInput = {
  kind: "w05_play";
  mode: "equipment" | "peach" | "attack" | "jijiang_dodge" | "ordinary_dodge" | "yin_yang_dodge" | "cavalry_dodge";
  actorId: string;
  tokenHash: string;
  actionRevision: string;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPhase: string;
  expectedPendingJson: string | null;
  cardId: string;
  targetId: string | null;
  attackProviderId: string | null;
  observedAtMs: number;
  phase: string;
  pendingJson: string | null;
  discardJson: string;
  logJson: string;
  skillStateJson: string | null;
  causalEnvelopeJson: string | null;
  handJson: string;
  equipmentJson: string;
  hp: number | null;
  runtimeFence: CanonicalHeroRuntimeFence | null;
};

/** A complete, fixed-column result of the ordinary protected damage/rescue plan. */
export type CanonicalDyingInput = {
  kind: "w11_ordinary_damage" | "w12_dying" | "w12_continue";
  stage: "damage" | "peach" | "decline" | "continue";
  actorId: string;
  tokenHash: string;
  actionRevision: string;
  seed: string;
  now: number;
  providerId: string | null;
  cardId: string | null;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPhase: string;
  expectedPendingJson: string;
  turnSeat: number;
  turnEpoch: number;
  skillStateJson: string | null;
  turnStartPublicSequence: number | null;
  status: string;
  phase: string;
  pendingJson: string | null;
  deckJson: string | null;
  discardJson: string | null;
  logJson: string;
  causalEnvelopeJson: string | null;
  playerChanges: readonly {
    playerId: string; hp: number | null; alive: number; handJson: string | null;
    judgementJson: string | null; equipmentJson: string | null;
  }[];
};

/** One protected ordinary turn-boundary reaction or checkpoint traversal. */
export type CanonicalTurnReactionInput = Omit<CanonicalDyingInput,
  "kind" | "stage" | "providerId" | "cardId" | "expectedPendingJson"> & {
  kind: "w13_turn_reaction";
  stage: "open" | "advance" | "apply" | "decline" | "arm_composure";
  effectId: string | null;
  cardId: string | null;
  expectedPendingJson: string | null;
};

/** Exact, server-recomputed recovery choice or traversal. */
export type CanonicalRecoveryInput = Omit<CanonicalDyingInput, "kind" | "stage" | "providerId" | "cardId"> & {
  kind: "w06_recovery";
  stage: "advance" | "apply" | "decline";
  effectId: string | null;
  targetId: string | null;
};

export type CanonicalJijiangDamageInput = {
  kind: "w11_jijiang_damage" | "w11_yin_yang_damage";
  actorId: string;
  tokenHash: string;
  actionRevision: string;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPendingJson: string;
  observedAtMs: number;
  phase: "play" | "play-struck";
  hp: number;
  logJson: string;
};

/** The selected ordinary Attack's Kirin choice, or its already-paid damage resume. */
export type CanonicalKirinInput = {
  kind: "w11_kirin";
  stage: "open" | "apply" | "decline" | "resume";
  actorId: string;
  tokenHash: string;
  actionRevision: string;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPendingJson: string;
  observedAtMs: number;
  mountId: string | null;
  targetId: string;
  ids: { event: string; notice: string; finish: string; checkpoint: string };
  phase: "response" | "resolving" | "play" | "play-struck";
  pendingJson: string | null;
  discardJson: string;
  equipmentJson: string | null;
  hp: number | null;
  logJson: string;
  causalEnvelopeJson: string | null;
};

/** The selected ordinary Attack's Frost Sword choice, or its already-paid damage resume. */
export type CanonicalFrostSwordInput = {
  kind: "w11_frost";
  stage: "open" | "apply" | "decline" | "resume";
  actorId: string;
  tokenHash: string;
  actionRevision: string;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPendingJson: string;
  observedAtMs: number;
  cardKeys: string[] | null;
  targetId: string;
  ids: { event: string; notice: string; finish: string; checkpoint: string };
  phase: "response" | "resolving" | "play" | "play-struck";
  pendingJson: string | null;
  discardJson: string;
  handJson: string | null;
  equipmentJson: string | null;
  hp: number | null;
  logJson: string;
  causalEnvelopeJson: string | null;
};

export type CanonicalAxeInput = {
  kind: "w11_axe";
  stage: "open" | "apply" | "decline" | "resume";
  actorId: string;
  tokenHash: string;
  actionRevision: string;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPendingJson: string;
  observedAtMs: number;
  dodgeCardId: string | null;
  cardIds: string[] | null;
  targetId: string;
  ids: { event: string; notice: string; finish: string; checkpoint: string };
  phase: "response" | "resolving" | "play" | "play-struck";
  pendingJson: string | null;
  discardJson: string;
  handJson: string | null;
  equipmentJson: string | null;
  hp: number | null;
  logJson: string;
  causalEnvelopeJson: string | null;
};

export type CanonicalBorrowedSwordInput = {
  kind: "w05_borrowed_sword"; actorId: string; tokenHash: string; actionRevision: string;
  expectedTurnSeat: number; expectedTurnEpoch: number; expectedPendingJson: string;
  observedAtMs: number; seed: string; step: "choose" | "attack" | "decline"; targetId: string | null; cardId: string | null;
  providerId: string | null; cardIds: string[];
  phase: string; pendingJson: string | null; discardJson: string; logJson: string; causalEnvelopeJson: string | null;
  sourceHandJson: string; holderHandJson: string; holderEquipmentJson: string;
};

export type CanonicalDeflectionInput = {
  kind: "w05_deflection_choice";
  actorId: string; tokenHash: string; actionRevision: string;
  expectedTurnSeat: number; expectedTurnEpoch: number; expectedPendingJson: string; observedAtMs: number;
  sourceId: string; choice: "redirect" | "decline"; cardId: string | null; replacementId: string | null;
  costZone: "hand" | "equipment" | null; targetEquipmentJson: string;
  phase: "response" | "play" | "play-struck"; pendingJson: string | null;
  discardJson: string; targetHandJson: string; logJson: string; causalEnvelopeJson: string | null;
  ids: { event: string; notice: string; checkpoint: string };
};

export type CanonicalYinYangInput = {
  kind: "w05_yin_yang_choice";
  actorId: string; tokenHash: string; actionRevision: string;
  expectedTurnSeat: number; expectedTurnEpoch: number; expectedPendingJson: string; observedAtMs: number;
  sourceId: string; choice: "discard" | "draw"; cardId: string | null;
  phase: "response" | "play" | "play-struck"; pendingJson: string | null; deckJson: string; discardJson: string;
  sourceHandJson: string; targetHandJson: string; logJson: string; causalEnvelopeJson: string | null;
  ids: { event: string; notice: string; finish: string };
};

export type CanonicalGreenDragonInput = Omit<CanonicalAxeInput, "kind" | "stage" | "cardIds" | "equipmentJson" | "phase" | "ids"> & {
  kind: "w11_green_dragon";
  stage: "open" | "apply" | "decline" | "hit";
  ids: { event: string; notice: string; finish: string; checkpoint: string; frame: string; interaction: string };
  attackCardId: string | null;
  phase: "response" | "play" | "play-struck";
};

export type CanonicalW05InfluencingAttackInput = {
  kind: "w05_influencing_attack";
  mode?: "ENTOURAGE_DODGE";
  actorId: string;
  tokenHash: string;
  actionRevision: string;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPhase: string;
  expectedPendingJson: string | null;
  observedAtMs: number;
  targetId: string;
  phase: "response";
  pendingJson: string;
  logJson: string;
  skillStateJson: string | null;
  causalEnvelopeJson: string;
};

export type CanonicalFanjianOpenInput = Omit<CanonicalW05InfluencingAttackInput, "kind"> & {
  kind: "w05_fanjian";
  seed: string;
};

/** A paid Lust activation with an ordered pair of real Duel participants. */
export type CanonicalLustInput = Omit<CanonicalFanjianOpenInput, "kind"> & {
  kind: "w05_lust";
  secondTargetId: string;
  cardId: string;
  handJson: string;
  equipmentJson: string;
  discardJson: string;
};

export type CanonicalRendeInput = Omit<CanonicalFanjianOpenInput, "kind" | "phase" | "pendingJson" | "causalEnvelopeJson"> & {
  kind: "w05_rende";
  phase: "play" | "play-struck";
  pendingJson: null;
  causalEnvelopeJson: null;
  cardIds: readonly string[];
  sourceHandJson: string;
  sourceHp: number;
  targetHandJson: string;
};

export type CanonicalBetrothmentInput = Omit<CanonicalRendeInput,
  "kind" | "phase" | "pendingJson" | "causalEnvelopeJson" | "targetHandJson"> & {
  kind: "w05_betrothment";
  phase: "resolving";
  pendingJson: string;
  causalEnvelopeJson: string;
  discardJson: string;
  targetHp: number;
};

export type CanonicalZhihengInput = Omit<CanonicalRendeInput, "kind" | "sourceHandJson" | "sourceHp" | "targetHandJson"> & {
  kind: "w05_zhiheng";
  handJson: string;
  equipmentJson: string;
  deckJson: string;
  discardJson: string;
};

export type CanonicalSelfSacrificeInput = Omit<CanonicalFanjianOpenInput, "kind" | "phase"> & {
  kind: "w05_self_sacrifice";
  phase: "resolving" | "dying";
  hp: number;
};

export type CanonicalProdigalHealerInput = Omit<CanonicalFanjianOpenInput, "kind" | "phase"> & {
  kind: "w05_prodigal_healer";
  phase: "resolving";
  cardId: string;
  handJson: string;
  discardJson: string;
  hp: number;
};

export type CanonicalW08WindowClaimInput = {
  kind: "w08_window_claim";
  windowId: string;
  claimId: string;
  now: number;
  leaseUntil: number;
  claimedPendingJson: string;
};

export type CanonicalW09WindowSettleInput = {
  kind: "w09_window_settle";
  windowId: string;
  claimId: string;
  now: number;
  transitionKind: "shared_no_winner" | "shared_attack_winner" | "shared_dying_peach" | "shared_dying_no_winner" | "negation_no_winner" | "negation_winner";
  phase: string;
  pendingJson: string | null;
  deckJson: string | null;
  discardJson: string | null;
  logJson: string;
  skillStateJson: string | null;
  causalEnvelopeJson: string | null;
  playerChanges: readonly { playerId: string; handJson?: string | null; judgementJson?: string | null; equipmentJson?: string | null; hp?: number; alive?: number }[];
};

/** A protected Legacy or Stargazing choice. */
export type CanonicalPrivateChoiceInput = {
  kind: "w09_private_choice";
  step: "attack_damage" | "legacy_open" | "legacy_decline" | "legacy_assign" | "stargazing_open" | "stargazing_decline" | "stargazing_order"
    | "triumphant_recover" | "triumphant_draw" | "triumphant_decline" | "jianxiong_apply" | "jianxiong_decline"
    | "daredevil_apply" | "daredevil_decline" | "retaliation_apply" | "retaliation_decline"
    | "retaliation_hand_loss_apply" | "retaliation_hand_loss_decline" | "oath_hand_loss_apply" | "oath_hand_loss_decline"
    | "lust_attack" | "ganglie_discard" | "divine_apply" | "divine_decline" | "fanjian_combined" | "fanjian_suit" | "fanjian_card";
  actorId: string;
  tokenHash: string;
  seed: string;
  now: number;
  assignments: readonly { cardId: string; recipientId: string }[];
  topIds?: readonly string[];
  bottomIds?: readonly string[];
  targetCardKey?: string;
  guess?: "♥" | "♦" | "♣" | "♠";
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPhase: string;
  expectedPendingJson: string;
  phase: string;
  pendingJson: string | null;
  deckJson: string;
  discardJson: string;
  logJson: string;
  causalEnvelopeJson: string | null;
  playerChanges: readonly { playerId: string; handJson: string; hp: number | null; equipmentJson?: string; judgementJson?: string }[];
};

/** One actual Harvest selection or its due, server-owned completion. */
export type CanonicalHarvestStepInput = {
  kind: "w09_harvest_step";
  step: "choose" | "complete";
  actorId: string;
  tokenHash: string | null;
  cardId: string | null;
  seed: string;
  observedAtMs: number;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPendingJson: string;
  phase: string;
  pendingJson: string | null;
  deckJson: string;
  discardJson: string;
  logJson: string;
  skillStateJson: string | null;
  causalEnvelopeJson: string | null;
  handJson: string | null;
};

/** One authenticated selection from the target's current hidden hand. */
export type CanonicalTargetHandInput = {
  kind: "w09_target_hand";
  actorId: string;
  tokenHash: string;
  targetId: string;
  handIndex: number;
  seed: string;
  observedAtMs: number;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPendingJson: string;
  phase: string;
  deckJson: string;
  discardJson: string;
  logJson: string;
  skillStateJson: string | null;
  causalEnvelopeJson: null;
  sourceHandJson: string;
  targetHandJson: string;
};

/** One authenticated selection from a target's public Equipment or Judgement zone. */
export type CanonicalTargetCardInput = Omit<CanonicalTargetHandInput, "kind" | "handIndex" | "targetHandJson"> & {
  kind: "w09_target_card";
  pendingJson: string | null;
  zone: "equipment" | "judgement";
  cardId: string;
  targetHandJson: string;
  targetEquipmentJson: string;
  targetJudgementJson: string;
};

export type CanonicalW05StratagemEffectKind =
  | "draw_two" | "oath" | "harvest" | "borrowed_sword" | "dismantle" | "steal"
  | "duel" | "group" | "overindulgence" | "lightning" | "rations_depleted";

/** One protected Play root and its already-constructed first continuation. */
export type CanonicalW05StratagemRootInput = {
  kind: "w05_stratagem_root";
  effectKind: CanonicalW05StratagemEffectKind;
  destination: "discard" | "held" | "judgement";
  actorId: string;
  tokenHash: string;
  actionRevision: string;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPhase: string;
  expectedPendingJson: null;
  physicalCard: Card;
  effectiveCard: Card;
  targetId: string;
  observedAtMs: number;
  phase: string;
  pendingJson: string | null;
  deckJson: string;
  discardJson: string;
  logJson: string;
  skillStateJson: string | null;
  causalEnvelopeJson: string | null;
  handJson: string;
  judgementJson: string;
  runtimeFence: CanonicalHeroRuntimeFence | null;
  /** Private exact tuples observed in the same D1 snapshot before opening a fresh Negation window. */
  retiredNegationRows: readonly CanonicalSubmissionRow[];
};

/** Atomically records an accepted/declined Cultivation choice and resumes its paid Stratagem. */
export type CanonicalW05StratagemContinueInput = {
  kind: "w05_stratagem_continue";
  actorId: string;
  tokenHash: string;
  actionRevision: string;
  expectedTurnSeat: number;
  expectedTurnEpoch: number;
  expectedPhase: "response";
  expectedPendingJson: string;
  observedAtMs: number;
  choice: "apply" | "decline";
  phase: string;
  pendingJson: string | null;
  deckJson: string;
  discardJson: string;
  logJson: string;
  skillStateJson: string | null;
  causalEnvelopeJson: string | null;
  handJson: string;
  judgementJson: string;
  runtimeFence: CanonicalHeroRuntimeFence | null;
};

export type CanonicalTestHandPreset = {
  id: string;
  handsBySeat: Readonly<Record<number, readonly string[]>>;
};

export type CanonicalPrivateSubmission =
  | { kind: "pass" }
  | { kind: "intent"; providerId: string; cardIds: string[] };

export type CanonicalOperationInput =
  | { kind: "w14_idle_expiry"; actorId: string; tokenHash: string; now: number; eventId: string; logJson: string }
  | { kind: "w01_join"; playerId: string; playerName: string; tokenHash: string; seat: number; connectedAt: number }
  | { kind: "w19_ready"; actorId: string; tokenHash: string; ready: boolean }
  | { kind: "w02_enable_all_bot"; actorId: string; tokenHash: string }
  | { kind: "w02_add_test_seats"; actorId: string; tokenHash: string;
      requestedSeats: readonly { id: string; name: string; seat: number }[]; connectedAt: number }
  | { kind: "w02_add_bot"; actorId: string; hostTokenHash: string; requestId: string; botId: string;
      botName: string; botTokenHash: string; seat: number; connectedAt: number }
  | { kind: "w02_remove_bot"; actorId: string; tokenHash: string; botId: string }
  | { kind: "w02_enable_test_room"; actorId: string; tokenHash: string }
  | { kind: "w02_configure_test_hands"; actorId: string; tokenHash: string; expectedRevision: number;
      preset: CanonicalTestHandPreset }
  | { kind: "w07_shared_submission"; actorId: string; tokenHash: string; windowId: string; choice: CanonicalPrivateSubmission; authorizedAt: number; now: number }
  | { kind: "w07_negation_submission"; actorId: string; tokenHash: string; windowId: string; choice: CanonicalPrivateSubmission; authorizedAt: number; now: number }
  | { kind: "w03_start_heroes"; actorId: string; tokenHash: string; claim: string;
      assignments: readonly CanonicalHeroAssignment[]; activeRoomCutoff: number | null }
  | { kind: "w03_choose_hero"; actorId: string; tokenHash: string; heroId: string;
      expectedRevision: string; runtimeFence: CanonicalHeroRuntimeFence | null }
  | { kind: "w03_initial_deal"; actorId: string; tokenHash: string; claim: string; expectedTurnEpoch: number;
      expectedPhase: string | null; expectedPendingJson: string | null; expectedDeckJson: string | null;
      expectedDiscardJson: string | null; expectedLogJson: string | null; expectedSkillStateJson: string | null;
      expectedCausalEnvelopeJson: string | null; expectedTestHandPresetJson: string | null;
      expectedTestHandConfigRevision: number; expectedTurnSeat: number | null;
      expectedTurnStartPublicSequence: number | null; turnSeat: number; phase: string | null;
      pendingJson: string | null; deck: readonly Card[]; log: readonly string[];
      skillStateJson: string | null; turnStartPublicSequence: number | null;
      players: readonly CanonicalInitialDealPlayer[]; runtimeFence: CanonicalHeroRuntimeFence | null }
  | CanonicalW04TransitionInput
  | CanonicalW05PlayInput
  | CanonicalJijiangDamageInput
  | CanonicalDyingInput
  | CanonicalRecoveryInput
  | CanonicalTurnReactionInput
  | CanonicalKirinInput
  | CanonicalFrostSwordInput
  | CanonicalAxeInput
  | CanonicalBorrowedSwordInput
  | CanonicalDeflectionInput
  | CanonicalYinYangInput
  | CanonicalGreenDragonInput
  | CanonicalW05InfluencingAttackInput
  | CanonicalFanjianOpenInput
  | CanonicalLustInput
  | CanonicalRendeInput
  | CanonicalBetrothmentInput
  | CanonicalZhihengInput
  | CanonicalSelfSacrificeInput
  | CanonicalProdigalHealerInput
  | CanonicalW08WindowClaimInput
  | CanonicalW09WindowSettleInput
  | CanonicalHarvestStepInput
  | CanonicalTargetHandInput
  | CanonicalTargetCardInput
  | CanonicalPrivateChoiceInput
  | CanonicalW05StratagemRootInput
  | CanonicalW05StratagemContinueInput
  | CanonicalPaidHandLossRestoreInput
  | CanonicalJudgementRecordInput
  | CanonicalJudgementStepInput
  | CanonicalJudgementDestinationInput
  | CanonicalJudgementResumeInput
  | CanonicalPhaseResumeInput;

export type CanonicalPermit = {
  roomUuid: string;
  sequence: number;
  mutationId: string;
  intentDigest: string;
  operationKind: CanonicalOperationKind;
};

export type CanonicalPermitRow = CanonicalPermit & {
  state: "registered" | "committed" | "no_effect" | "sealed_uncommitted";
  effectId: string | null;
  reason: "identical" | "conflict" | "closed" | "stale" | "denied" | "cancelled" | null;
  committedS: number | null;
  committedP: number | null;
};

export type CanonicalOutcome =
  | { kind: "committed"; permit: CanonicalPermit; s: number; p: number; effectId: string }
  | { kind: "no_effect"; permit: CanonicalPermit; s: number; p: number; reason: "identical" | "conflict" | "closed" | "stale" | "denied" | "cancelled" }
  | { kind: "sealed_uncommitted"; permit: CanonicalPermit }
  | { kind: "retired_unknown"; roomUuid: string; sequence: number }
  | { kind: "unknown"; permit: CanonicalPermit }
  | { kind: "blocked"; code: CanonicalBlockReason };

export type CanonicalStatement = {
  readonly sql: string;
  readonly values: readonly (string | number | null)[];
};

export type CanonicalBootstrapInput = {
  roomUuid: string;
  roomCode: string;
  hostId: string;
  hostName: string;
  tokenHash: string;
  maxPlayers: number;
  now: number;
};

export type CanonicalSealEntry = { permit: CanonicalPermit; revoked: boolean };

export type CanonicalAckWitness = {
  roomUuid: string;
  oldAck: number;
  through: number;
  coveredS: number;
  permits: readonly CanonicalPermit[];
};

export function isSafeCounter(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= CANONICAL_MAX_COUNTER;
}

export function isCanonicalControl(value: CanonicalControlRow | null): value is CanonicalControlRow {
  if (!value || value.protocol !== CANONICAL_PROTOCOL_VERSION
    || !["bootstrap", "active", "retired"].includes(value.lifecycle)
    || ![0, 1].includes(value.scheduler_initialized)
    || !isSafeCounter(value.scheduling_revision) || !isSafeCounter(value.projection_revision)
    || !isSafeCounter(value.reserved_high) || !isSafeCounter(value.sealed_through)
    || !isSafeCounter(value.acked_through)) return false;
  return value.acked_through <= value.sealed_through
    && value.sealed_through <= value.reserved_high
    && value.reserved_high - value.acked_through <= CANONICAL_MAX_OUTSTANDING
    && (value.scheduler_initialized === 1 || value.reserved_high === 0)
    && (value.lifecycle !== "bootstrap" || value.scheduler_initialized === 0
      && value.scheduling_revision === 0 && value.projection_revision === 0 && value.reserved_high === 0);
}

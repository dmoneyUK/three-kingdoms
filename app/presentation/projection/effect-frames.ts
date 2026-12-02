import { PUBLIC_H4_CARD_KIND_REFERENCES, publicH4CardFaceReference } from "../../../game/public-h4-copy";
import type { PresentationSnapshot, PresentationSnapshotDiaoChanSkillNotice, PresentationSnapshotPublicCardEffect } from "../../../game/presentation-snapshot";
import type { PresentationAttackDodgeResponse, PresentationRootAction, PresentationV2 } from "../../../game/presentation-v2";
import type { Player } from "../../components/game/player-types";
import { createPublicCardEffectFrameView, type PublicCardDisplayAction } from "../../public-card-display";
import type { CanonicalPublicDiscardEffectFrameSeed } from "../../public-discard-presentation-owner";
import { compactLustDuelOrderMessage, compactLustDuelResultMessage } from "../../lust-public-copy";
import { uniquePublicH4Facts } from "../../public-presentation-routing";
import type { GameEvent } from "../../room-session/room-contracts";
import {
  type AttackConversionFrameSpec,
  verifiedAmbushmentConversionFrameForEvent,
  verifiedAttackConversionFrameForEvent,
  verifiedBetrothmentCostFrameForEvent,
  verifiedBraveheartDodgeResponseFrameForEvent,
  verifiedCaptivatingConversionFrameForEvent,
  verifiedDauntlessCostFrameForEvent,
  verifiedDauntlessEquipmentEffectFrameForEvent,
  verifiedDivineWisdomCostFrameForEvent,
  verifiedEmpressDowagerDodgeResponseFrameForEvent,
  verifiedEquilibriumCostFrameForEvent,
  verifiedFirstAidConversionFrameForEvent,
  verifiedLustCostFrameForEvent,
  verifiedProdigalHealerCostFrameForEvent,
  verifiedStauchnessCostFrameForEvent,
} from "../proofs/hero-skill-proofs";
import {
  latestSerpentSpearGroupResponseEventId,
} from "../../../game/serpent-spear-group-response-routing";
import {
  publicSerpentSpearAttackFrame,
  verifiedFrostSwordEffectFrameForEvent,
  verifiedGreenDragonBladeEffectFrameForEvent,
  verifiedKirinBowEffectFrameForEvent,
  verifiedRockCleavingAxeCostFrameForEvent,
  verifiedSerpentSpearAttackFrameForEvent,
  verifiedYinYangSwordsEffectFrameForEvent,
} from "../proofs/equipment-proofs";

type NamedPlayer = Pick<Player, "id" | "name">;
type LustCostCandidate = ReturnType<typeof verifiedLustCostFrameForEvent>;
type ProdigalHealerCandidate = ReturnType<typeof verifiedProdigalHealerCostFrameForEvent>;
type DivineWisdomCandidate = ReturnType<typeof verifiedDivineWisdomCostFrameForEvent>;
type DauntlessCandidate = ReturnType<typeof verifiedDauntlessCostFrameForEvent>;
type DauntlessEquipmentCandidate = ReturnType<typeof verifiedDauntlessEquipmentEffectFrameForEvent>;
type BetrothmentCandidate = ReturnType<typeof verifiedBetrothmentCostFrameForEvent>;
type EquilibriumCandidate = ReturnType<typeof verifiedEquilibriumCostFrameForEvent>;
type FirstAidCandidate = ReturnType<typeof verifiedFirstAidConversionFrameForEvent>;
type StauchnessCandidate = ReturnType<typeof verifiedStauchnessCostFrameForEvent>;
type RockCleavingAxeCandidate = ReturnType<typeof verifiedRockCleavingAxeCostFrameForEvent>;
type KirinBowCandidate = ReturnType<typeof verifiedKirinBowEffectFrameForEvent>;
type FrostSwordCandidate = ReturnType<typeof verifiedFrostSwordEffectFrameForEvent>;
type YinYangSwordsCandidate = ReturnType<typeof verifiedYinYangSwordsEffectFrameForEvent>;
type GreenDragonBladeCandidate = ReturnType<typeof verifiedGreenDragonBladeEffectFrameForEvent>;

export type PublicEffectFrameCandidates = Readonly<{
  lustCostFrameCandidate: LustCostCandidate;
  prodigalHealerCostFrameCandidate: ProdigalHealerCandidate;
  divineWisdomCostFrameCandidate: DivineWisdomCandidate;
  dauntlessCostFrameCandidate: DauntlessCandidate;
  dauntlessEquipmentEffectFrameCandidate: DauntlessEquipmentCandidate;
  betrothmentCostFrameCandidate: BetrothmentCandidate;
  equilibriumCostFrameCandidate: EquilibriumCandidate;
  firstAidConversionFrameCandidate: FirstAidCandidate;
  stauchnessCostFrameCandidate: StauchnessCandidate;
  rockCleavingAxeCostFrameCandidate: RockCleavingAxeCandidate;
  kirinBowEffectFrameCandidate: KirinBowCandidate;
  frostSwordEffectFrameCandidate: FrostSwordCandidate;
  yinYangSwordsEffectFrameCandidate: YinYangSwordsCandidate;
  greenDragonBladeEffectFrameCandidate: GreenDragonBladeCandidate;
}>;

function latestByTimeline<T>(timeline: readonly GameEvent[], candidates: readonly { value: T; event: GameEvent }[]): T | null {
  return [...candidates].sort((left, right) => timeline.indexOf(right.event) - timeline.indexOf(left.event))[0]?.value ?? null;
}

export function projectPublicEffectFrameCandidates(input: Readonly<{
  timeline: readonly GameEvent[];
  effects: readonly PresentationSnapshotPublicCardEffect[];
  players: readonly Player[];
  diaoChanSkillNotices: readonly PresentationSnapshotDiaoChanSkillNotice[];
  hasPendingDuel: boolean;
  pendingLustRootEventId: string | null;
}>): PublicEffectFrameCandidates {
  const { timeline, effects, players } = input;
  const settledLustRoots = new Set(input.diaoChanSkillNotices
    .filter((notice) => notice.effectId === "diao_chan_lust" && notice.notice === "DUEL_RESULT")
    .map((notice) => notice.rootEventId));
  const unsettledLustActivations = input.diaoChanSkillNotices.filter((notice) => notice.effectId === "diao_chan_lust"
    && notice.notice === "ACTIVATION" && !settledLustRoots.has(notice.eventId));
  const lustProofs = unsettledLustActivations.flatMap((notice) => {
    const proof = verifiedLustCostFrameForEvent(timeline, input.diaoChanSkillNotices, effects, players, notice.eventId);
    return proof ? [proof] : [];
  });
  const lustCostFrameCandidate = lustProofs.length === 1
    && (!input.hasPendingDuel || input.pendingLustRootEventId === lustProofs[0].activation.eventId)
    ? lustProofs[0] : null;

  const prodigalHealerCostFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "hua_tuo_prodigal_healer" && effect.effectClass === "COST")
    .flatMap((effect) => {
      const value = verifiedProdigalHealerCostFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.costEvent }] : [];
    }));
  const divineWisdomCostFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "lady_gan_divine_wisdom" && effect.effectClass === "COST")
    .flatMap((effect) => {
      const value = verifiedDivineWisdomCostFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.costEvent }] : [];
    }));
  const dauntlessCostFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "yue_jin_dauntless" && effect.effectClass === "COST")
    .flatMap((effect) => {
      const value = verifiedDauntlessCostFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.costEvent }] : [];
    }));
  const dauntlessEquipmentEffectFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "yue_jin_dauntless" && effect.effectClass === "EFFECT")
    .flatMap((effect) => {
      const value = verifiedDauntlessEquipmentEffectFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.effectEvent }] : [];
    }));
  const betrothmentCostFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "sun_shangxiang_betrothment" && effect.effectClass === "COST")
    .flatMap((effect) => {
      const value = verifiedBetrothmentCostFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.costEvent }] : [];
    }));
  const equilibriumCostFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "sun_quan_zhiheng" && effect.effectClass === "COST")
    .flatMap((effect) => {
      const value = verifiedEquilibriumCostFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.costEvent }] : [];
    }));
  const firstAidConversionFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "hua_tuo_first_aid")
    .flatMap((effect) => {
      const value = verifiedFirstAidConversionFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.conversionEvent }] : [];
    }));
  const stauchnessCostFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "xiahou_dun_ganglie" && effect.effectClass === "COST")
    .flatMap((effect) => {
      const value = verifiedStauchnessCostFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.costEvent }] : [];
    }));
  const rockCleavingAxeCostFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "rock_cleaving_axe_attack_dodged" && effect.effectClass === "COST")
    .flatMap((effect) => {
      const value = verifiedRockCleavingAxeCostFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.costEvent }] : [];
    }));
  const kirinBowEffectFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "kirin_bow_damage_about_to_apply" && effect.effectClass === "EFFECT")
    .flatMap((effect) => {
      const value = verifiedKirinBowEffectFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.effectEvent }] : [];
    }));
  const frostSwordEffectFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "frost_sword_damage_about_to_apply" && effect.effectClass === "EFFECT")
    .flatMap((effect) => {
      const value = verifiedFrostSwordEffectFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.effectEvent }] : [];
    }));
  const yinYangSwordsEffectFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "yin_yang_swords_attack_targeted" && effect.effectClass === "EFFECT")
    .flatMap((effect) => {
      const value = verifiedYinYangSwordsEffectFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.effectEvent }] : [];
    }));
  const greenDragonBladeEffectFrameCandidate = latestByTimeline(timeline, effects
    .filter((effect) => effect.effectId === "green_dragon_blade_attack_dodged" && effect.effectClass === "EFFECT")
    .flatMap((effect) => {
      const value = verifiedGreenDragonBladeEffectFrameForEvent(timeline, effects, players, effect.eventId);
      return value && value.effect.eventId === effect.eventId ? [{ value, event: value.effectEvent }] : [];
    }));

  return {
    lustCostFrameCandidate,
    prodigalHealerCostFrameCandidate,
    divineWisdomCostFrameCandidate,
    dauntlessCostFrameCandidate,
    dauntlessEquipmentEffectFrameCandidate,
    betrothmentCostFrameCandidate,
    equilibriumCostFrameCandidate,
    firstAidConversionFrameCandidate,
    stauchnessCostFrameCandidate,
    rockCleavingAxeCostFrameCandidate,
    kirinBowEffectFrameCandidate,
    frostSwordEffectFrameCandidate,
    yinYangSwordsEffectFrameCandidate,
    greenDragonBladeEffectFrameCandidate,
  };
}

export function canonicalPublicDiscardEffectFrameSeed(input: Readonly<{
  key: string;
  effect: PresentationSnapshotPublicCardEffect;
  ownerNamesById: Readonly<Record<string, string>>;
  sourceId: string;
  targetId: string | null;
  cardLabel: string;
  title: string;
  motionScopeKey: string;
  freshEventIds: readonly string[];
  titlePresentation?: "compact-single-line";
  showMaterialCount?: boolean;
  preferredLaneTopOffset?: number;
  suppressAnnouncement?: boolean;
  relatedDamageSettlement?: NonNullable<PublicCardDisplayAction["settlement"]>;
  motion?: PublicCardDisplayAction["motion"];
  lustCostFrame?: PublicCardDisplayAction["lustCostFrame"];
  interactionId?: string;
  rootFrameId?: string;
}>): CanonicalPublicDiscardEffectFrameSeed {
  return {
    effect: input.effect,
    key: input.key,
    sourceId: input.sourceId,
    targetId: input.targetId,
    cardLabel: input.cardLabel,
    visualTitle: input.title,
    motionScopeKey: input.motionScopeKey,
    freshEventIds: input.freshEventIds,
    ownerNamesById: input.ownerNamesById,
    ...(input.interactionId ?? input.effect.interactionId ? { interactionId: input.interactionId ?? input.effect.interactionId } : {}),
    ...(input.rootFrameId ?? input.effect.rootFrameId ? { rootFrameId: input.rootFrameId ?? input.effect.rootFrameId } : {}),
    ...(input.titlePresentation ? { titlePresentation: input.titlePresentation } : {}),
    ...(input.showMaterialCount !== undefined ? { showMaterialCount: input.showMaterialCount } : {}),
    ...(input.preferredLaneTopOffset !== undefined ? { preferredLaneTopOffset: input.preferredLaneTopOffset } : {}),
    ...(input.suppressAnnouncement ? { suppressAnnouncement: true } : {}),
    ...(input.relatedDamageSettlement ? { relatedDamageSettlement: input.relatedDamageSettlement } : {}),
    ...(input.motion ? { motion: input.motion } : {}),
    ...(input.lustCostFrame ? { lustCostFrame: input.lustCostFrame } : {}),
  };
}

export type KirinBowAttackHitCandidate = Readonly<{
  action: Readonly<{
    eventId: string;
    outcome: string;
    rootEventId: string;
    rootResolutionId: string;
    sourceId: string;
    targetId: string;
  }>;
  exiting: boolean;
}> | null;

export function kirinBowEffectFrameActions(
  candidate: KirinBowCandidate,
  snapshot: Pick<PresentationSnapshot, "publicEventFacts" | "retainedPublicEventFacts"> | null | undefined,
  players: readonly Player[],
  roomCode: string,
  seenEventIds: ReadonlySet<string>,
  attackHit: KirinBowAttackHitCandidate,
): { effectSeed: CanonicalPublicDiscardEffectFrameSeed | null; damageSeed: CanonicalPublicDiscardEffectFrameSeed | null } {
  if (!candidate) return { effectSeed: null, damageSeed: null };

  const effectFact = uniquePublicH4Facts([
    ...(snapshot?.publicEventFacts ?? []),
    ...(snapshot?.retainedPublicEventFacts ?? []),
  ]).find((fact) => fact.eventId === candidate.effect.eventId
    && fact.category === "EFFECT_APPLIED"
    && fact.rootEventId === candidate.effect.rootEventId
    && fact.resolutionId === candidate.effect.rootResolutionId);
  const effectSeed = canonicalPublicDiscardEffectFrameSeed({
    key: ["kirin-bow-effect", candidate.effectEvent.id].join(":"),
    effect: candidate.effect,
    ownerNamesById: Object.fromEntries(players.map((player) => [player.id, player.name])),
    sourceId: candidate.activationOwner.id,
    targetId: candidate.materialOwner.id,
    cardLabel: "KIRIN BOW · DISCARD",
    title: "KIRIN BOW · DISCARD",
    titlePresentation: "compact-single-line",
    showMaterialCount: false,
    interactionId: candidate.effect.interactionId ?? effectFact?.identity.interactionId,
    rootFrameId: candidate.effect.rootFrameId ?? effectFact?.identity.rootFrameId,
    motionScopeKey: [roomCode, "kirin_bow_damage_about_to_apply", candidate.effectEvent.id].join(":"),
    freshEventIds: seenEventIds.has(candidate.effectEvent.id) ? [] : [candidate.effectEvent.id],
  });
  const hit = attackHit?.action;
  if (!hit || hit.outcome !== "ATTACK_DAMAGE_APPLIED"
    || candidate.effect.rootEventId !== hit.rootEventId || candidate.effect.rootResolutionId !== hit.rootResolutionId
    || candidate.effect.activationOwnerId !== hit.sourceId || candidate.effect.targetId !== hit.targetId) {
    return { effectSeed, damageSeed: null };
  }
  return {
    effectSeed,
    damageSeed: {
      ...effectSeed,
      relatedDamageSettlement: { eventId: hit.eventId, outcome: hit.outcome, exiting: attackHit.exiting },
    },
  };
}

export function freshKirinBowEffectEventId(action: PublicCardDisplayAction | null | undefined): string | undefined {
  const effectFrame = action?.publicCardEffectFrame;
  return effectFrame?.effectId === "kirin_bow_damage_about_to_apply"
    && action.motion?.freshEventIds.includes(effectFrame.eventId) ? effectFrame.eventId : undefined;
}

function lustDuelOrderMessage(first: NamedPlayer, second: NamedPlayer, firstActor: NamedPlayer): string {
  return compactLustDuelOrderMessage(first, second, firstActor) ?? "LUST Duel order unavailable.";
}

function lustDuelOrderAccessibleMessage(first: NamedPlayer, second: NamedPlayer, firstActor: NamedPlayer): string {
  return `${first.name} vs. ${second.name} · ${firstActor.name} attacks first.`;
}

export function projectPublicEffectFrameActions(input: Readonly<{
  candidates: PublicEffectFrameCandidates;
  roomCode: string;
  players: readonly Player[];
  seenEventIds: ReadonlySet<string>;
  retiredProdigalHealerEventIds: ReadonlySet<string>;
  prodigalAnnouncementSuppressed: boolean;
  prodigalAnnouncementSuperseded: boolean;
  snapshot: Pick<PresentationSnapshot, "publicEventFacts" | "retainedPublicEventFacts"> | null | undefined;
  attackHit: KirinBowAttackHitCandidate;
  necromancyAction: PublicCardDisplayAction | null;
}>): Readonly<{
  canonicalDiscardEffectFrameSeeds: readonly CanonicalPublicDiscardEffectFrameSeed[];
  heroPublicCardEffectFrameActionCandidates: readonly PublicCardDisplayAction[];
}> {
  const { candidates, roomCode, players, seenEventIds } = input;
  const ownerNamesById = Object.fromEntries(players.map((player) => [player.id, player.name]));
  const { lustCostFrameCandidate, prodigalHealerCostFrameCandidate, divineWisdomCostFrameCandidate,
    dauntlessCostFrameCandidate, dauntlessEquipmentEffectFrameCandidate, betrothmentCostFrameCandidate,
    equilibriumCostFrameCandidate, firstAidConversionFrameCandidate, stauchnessCostFrameCandidate,
    rockCleavingAxeCostFrameCandidate, kirinBowEffectFrameCandidate, frostSwordEffectFrameCandidate,
    yinYangSwordsEffectFrameCandidate, greenDragonBladeEffectFrameCandidate } = candidates;

  const lustCostFrameSeed = lustCostFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["lust-cost", lustCostFrameCandidate.activation.eventId, lustCostFrameCandidate.costEvent.id].join(":"),
    effect: lustCostFrameCandidate.effect, ownerNamesById,
    sourceId: lustCostFrameCandidate.activation.sourceId, targetId: null,
    cardLabel: "LUST COST", title: "LUST",
    motionScopeKey: [roomCode, lustCostFrameCandidate.activation.eventId, lustCostFrameCandidate.costEvent.id].join(":"),
    freshEventIds: seenEventIds.has(lustCostFrameCandidate.costEvent.id) ? [] : [lustCostFrameCandidate.costEvent.id],
    motion: {
      type: "lust-cost",
      scopeKey: [roomCode, lustCostFrameCandidate.activation.eventId, lustCostFrameCandidate.costEvent.id].join(":"),
      freshEventIds: seenEventIds.has(lustCostFrameCandidate.costEvent.id) ? [] : [lustCostFrameCandidate.costEvent.id],
    },
    lustCostFrame: {
      activationEventId: lustCostFrameCandidate.activation.eventId,
      title: "LUST",
      message: lustDuelOrderMessage(lustCostFrameCandidate.firstParticipant, lustCostFrameCandidate.secondParticipant, lustCostFrameCandidate.firstActor),
      accessibleMessage: lustDuelOrderAccessibleMessage(lustCostFrameCandidate.firstParticipant, lustCostFrameCandidate.secondParticipant, lustCostFrameCandidate.firstActor),
      compactMessage: compactLustDuelOrderMessage(lustCostFrameCandidate.firstParticipant, lustCostFrameCandidate.secondParticipant, lustCostFrameCandidate.firstActor) ?? undefined,
    },
  }) : null;
  const prodigalHealerCostFrameSeed = prodigalHealerCostFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["prodigal-healer-cost", prodigalHealerCostFrameCandidate.costEvent.id].join(":"),
    effect: prodigalHealerCostFrameCandidate.effect, ownerNamesById,
    sourceId: prodigalHealerCostFrameCandidate.owner.id, targetId: prodigalHealerCostFrameCandidate.target.id,
    cardLabel: "PRODIGAL HEALER COST", title: "PRODIGAL HEALER",
    motionScopeKey: [roomCode, "hua_tuo_prodigal_healer", prodigalHealerCostFrameCandidate.costEvent.id].join(":"),
    freshEventIds: input.retiredProdigalHealerEventIds.has(prodigalHealerCostFrameCandidate.costEvent.id)
      ? [] : [prodigalHealerCostFrameCandidate.costEvent.id],
    suppressAnnouncement: input.prodigalAnnouncementSuppressed,
  }) : null;
  const divineWisdomCostFrameSeed = divineWisdomCostFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["divine-wisdom-cost", divineWisdomCostFrameCandidate.costEvent.id].join(":"),
    effect: divineWisdomCostFrameCandidate.effect, ownerNamesById,
    sourceId: divineWisdomCostFrameCandidate.owner.id, targetId: null,
    cardLabel: "DIVINE WISDOM COST", title: "DIVINE WISDOM",
    motionScopeKey: [roomCode, "lady_gan_divine_wisdom", divineWisdomCostFrameCandidate.costEvent.id].join(":"),
    freshEventIds: seenEventIds.has(divineWisdomCostFrameCandidate.costEvent.id) ? [] : [divineWisdomCostFrameCandidate.costEvent.id],
  }) : null;
  const dauntlessCostFrameSeed = dauntlessCostFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["dauntless-cost", dauntlessCostFrameCandidate.costEvent.id].join(":"),
    effect: dauntlessCostFrameCandidate.effect, ownerNamesById,
    sourceId: dauntlessCostFrameCandidate.owner.id, targetId: dauntlessCostFrameCandidate.target.id,
    cardLabel: "DAUNTLESS COST", title: "DAUNTLESS",
    motionScopeKey: [roomCode, "yue_jin_dauntless", dauntlessCostFrameCandidate.costEvent.id].join(":"),
    freshEventIds: seenEventIds.has(dauntlessCostFrameCandidate.costEvent.id) ? [] : [dauntlessCostFrameCandidate.costEvent.id],
  }) : null;
  const dauntlessEquipmentEffectFrameSeed = dauntlessEquipmentEffectFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["dauntless-equipment-effect", dauntlessEquipmentEffectFrameCandidate.effectEvent.id].join(":"),
    effect: dauntlessEquipmentEffectFrameCandidate.effect, ownerNamesById,
    sourceId: dauntlessEquipmentEffectFrameCandidate.materialOwner.id, targetId: null,
    cardLabel: "DAUNTLESS · EQUIPMENT EFFECT", title: "DAUNTLESS · EQUIPMENT EFFECT",
    motionScopeKey: [roomCode, "yue_jin_dauntless-equipment-effect", dauntlessEquipmentEffectFrameCandidate.effectEvent.id].join(":"),
    freshEventIds: seenEventIds.has(dauntlessEquipmentEffectFrameCandidate.effectEvent.id) ? [] : [dauntlessEquipmentEffectFrameCandidate.effectEvent.id],
  }) : null;
  const betrothmentCostFrameSeed = betrothmentCostFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["betrothment-cost", betrothmentCostFrameCandidate.costEvent.id].join(":"),
    effect: betrothmentCostFrameCandidate.effect, ownerNamesById,
    sourceId: betrothmentCostFrameCandidate.owner.id, targetId: betrothmentCostFrameCandidate.target.id,
    cardLabel: "BETROTHMENT COST", title: "BETROTHMENT",
    motionScopeKey: [roomCode, "sun_shangxiang_betrothment", betrothmentCostFrameCandidate.costEvent.id].join(":"),
    freshEventIds: seenEventIds.has(betrothmentCostFrameCandidate.costEvent.id) ? [] : [betrothmentCostFrameCandidate.costEvent.id],
  }) : null;
  const equilibriumCostFrameSeed = equilibriumCostFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["equilibrium-cost", equilibriumCostFrameCandidate.costEvent.id].join(":"),
    effect: equilibriumCostFrameCandidate.effect, ownerNamesById,
    sourceId: equilibriumCostFrameCandidate.owner.id, targetId: null,
    cardLabel: "EQUILIBRIUM COST", title: "EQUILIBRIUM",
    motionScopeKey: [roomCode, "sun_quan_zhiheng", equilibriumCostFrameCandidate.costEvent.id].join(":"),
    freshEventIds: seenEventIds.has(equilibriumCostFrameCandidate.costEvent.id) ? [] : [equilibriumCostFrameCandidate.costEvent.id],
  }) : null;
  const stauchnessCostFrameSeed = stauchnessCostFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["stauchness-cost", stauchnessCostFrameCandidate.costEvent.id].join(":"),
    effect: stauchnessCostFrameCandidate.effect, ownerNamesById,
    sourceId: stauchnessCostFrameCandidate.activationOwner.id, targetId: stauchnessCostFrameCandidate.materialOwner.id,
    cardLabel: "STAUCHNESS · TWO HAND CARDS", title: "STAUCHNESS",
    motionScopeKey: [roomCode, "xiahou_dun_ganglie", stauchnessCostFrameCandidate.costEvent.id].join(":"),
    freshEventIds: seenEventIds.has(stauchnessCostFrameCandidate.costEvent.id) ? [] : [stauchnessCostFrameCandidate.costEvent.id],
  }) : null;
  const rockCleavingAxeCostFrameSeed = rockCleavingAxeCostFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["rock-cleaving-axe-cost", rockCleavingAxeCostFrameCandidate.costEvent.id].join(":"),
    effect: rockCleavingAxeCostFrameCandidate.effect, ownerNamesById,
    sourceId: rockCleavingAxeCostFrameCandidate.activationOwner.id, targetId: rockCleavingAxeCostFrameCandidate.target.id,
    cardLabel: "ROCK CLEAVING AXE · TWO CARD COST", title: "ROCK CLEAVING AXE · FORCE HIT",
    motionScopeKey: [roomCode, "rock_cleaving_axe_attack_dodged", rockCleavingAxeCostFrameCandidate.costEvent.id].join(":"),
    freshEventIds: seenEventIds.has(rockCleavingAxeCostFrameCandidate.costEvent.id) ? [] : [rockCleavingAxeCostFrameCandidate.costEvent.id],
  }) : null;
  const { effectSeed: kirinBowEffectFrameSeed, damageSeed: kirinBowDamageFrameSeed } = kirinBowEffectFrameActions(
    kirinBowEffectFrameCandidate, input.snapshot, players, roomCode, seenEventIds, input.attackHit,
  );
  const frostSwordEffectFrameSeed = frostSwordEffectFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["frost-sword-effect", frostSwordEffectFrameCandidate.effectEvent.id].join(":"),
    effect: frostSwordEffectFrameCandidate.effect, ownerNamesById,
    sourceId: frostSwordEffectFrameCandidate.materialOwner.id, targetId: null,
    cardLabel: "FROST SWORD · DISCARD", title: "FROST SWORD · DISCARD",
    titlePresentation: "compact-single-line", showMaterialCount: false, preferredLaneTopOffset: 8,
    motionScopeKey: [roomCode, "frost_sword_damage_about_to_apply", frostSwordEffectFrameCandidate.effectEvent.id].join(":"),
    freshEventIds: seenEventIds.has(frostSwordEffectFrameCandidate.effectEvent.id) ? [] : [frostSwordEffectFrameCandidate.effectEvent.id],
  }) : null;
  const yinYangSwordsEffectFrameSeed = yinYangSwordsEffectFrameCandidate ? canonicalPublicDiscardEffectFrameSeed({
    key: ["yin-yang-swords-effect", yinYangSwordsEffectFrameCandidate.effectEvent.id].join(":"),
    effect: yinYangSwordsEffectFrameCandidate.effect, ownerNamesById,
    sourceId: yinYangSwordsEffectFrameCandidate.materialOwner.id, targetId: null,
    cardLabel: "YIN-YANG SWORDS · HAND DISCARD", title: "YIN-YANG SWORDS · TARGET DISCARD",
    motionScopeKey: [roomCode, "yin_yang_swords_attack_targeted", yinYangSwordsEffectFrameCandidate.effectEvent.id].join(":"),
    freshEventIds: seenEventIds.has(yinYangSwordsEffectFrameCandidate.effectEvent.id) ? [] : [yinYangSwordsEffectFrameCandidate.effectEvent.id],
  }) : null;

  const firstAidConversionFrameAction: PublicCardDisplayAction | null = firstAidConversionFrameCandidate ? {
    key: ["first-aid-conversion", firstAidConversionFrameCandidate.conversionEvent.id].join(":"),
    rootEventId: firstAidConversionFrameCandidate.conversionEvent.id,
    sourceId: firstAidConversionFrameCandidate.owner.id,
    targetId: firstAidConversionFrameCandidate.target.id,
    cardKind: "Peach",
    cardFace: firstAidConversionFrameCandidate.sourceCard,
    cardLabel: "FIRST AID · AS PEACH",
    ariaLabel: `${firstAidConversionFrameCandidate.owner.name} used First Aid to play ${publicH4CardFaceReference(firstAidConversionFrameCandidate.sourceCard, "a card")} as ${PUBLIC_H4_CARD_KIND_REFERENCES.Peach} for ${firstAidConversionFrameCandidate.target.name}'s Dying response.`,
    publicNotice: `${firstAidConversionFrameCandidate.owner.name} used First Aid to play ${publicH4CardFaceReference(firstAidConversionFrameCandidate.sourceCard, "a card")} AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Peach} for ${firstAidConversionFrameCandidate.target.name}.`,
    publicNoticeCompact: `First Aid: ${firstAidConversionFrameCandidate.owner.name} used ${publicH4CardFaceReference(firstAidConversionFrameCandidate.sourceCard, "a card")} AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Peach} for ${firstAidConversionFrameCandidate.target.name}.`,
    motion: {
      type: "single-target",
      scopeKey: [roomCode, "hua_tuo_first_aid", firstAidConversionFrameCandidate.conversionEvent.id].join(":"),
      freshEventIds: seenEventIds.has(firstAidConversionFrameCandidate.conversionEvent.id)
        ? [] : [firstAidConversionFrameCandidate.conversionEvent.id],
    },
    publicCardEffectFrame: createPublicCardEffectFrameView(firstAidConversionFrameCandidate.effect, {
      title: "FIRST AID · AS PEACH",
      titleParts: { skillName: "FIRST AID", effectLabel: "AS PEACH" },
      accessibleLabel: `${firstAidConversionFrameActionLabel(firstAidConversionFrameCandidate)}`,
      activationOwnerName: firstAidConversionFrameCandidate.owner.name,
      ownerNamesById,
    }) ?? undefined,
  } : null;
  const greenDragonBladeEffectFrameAction: PublicCardDisplayAction | null = greenDragonBladeEffectFrameCandidate ? {
    key: ["green-dragon-blade-follow-up", greenDragonBladeEffectFrameCandidate.effectEvent.id].join(":"),
    rootEventId: greenDragonBladeEffectFrameCandidate.effectEvent.id,
    sourceId: greenDragonBladeEffectFrameCandidate.activationOwner.id,
    targetId: greenDragonBladeEffectFrameCandidate.target.id,
    cardFace: greenDragonBladeEffectFrameCandidate.followUpAttack,
    cardLabel: "GREEN DRAGON BLADE · FOLLOW-UP ATTACK",
    ariaLabel: `${greenDragonBladeEffectFrameCandidate.activationOwner.name} used ${PUBLIC_H4_CARD_KIND_REFERENCES.GreenDragonBlade} after ${greenDragonBladeEffectFrameCandidate.target.name} dodged the original ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack}. The real ${publicH4CardFaceReference(greenDragonBladeEffectFrameCandidate.followUpAttack, "Attack")} is a new follow-up, not a cost, and keeps its ordinary ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge} response.`,
    publicNotice: `${greenDragonBladeEffectFrameCandidate.activationOwner.name} used ${PUBLIC_H4_CARD_KIND_REFERENCES.GreenDragonBlade} to play a new ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} on ${greenDragonBladeEffectFrameCandidate.target.name} after the original ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} was dodged.`,
    publicNoticeCompact: `${PUBLIC_H4_CARD_KIND_REFERENCES.GreenDragonBlade}: ${greenDragonBladeEffectFrameCandidate.activationOwner.name} played a new ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} on ${greenDragonBladeEffectFrameCandidate.target.name}.`,
    motion: {
      type: "single-target",
      scopeKey: [roomCode, "green_dragon_blade_attack_dodged", greenDragonBladeEffectFrameCandidate.effectEvent.id].join(":"),
      freshEventIds: seenEventIds.has(greenDragonBladeEffectFrameCandidate.effectEvent.id)
        ? [] : [greenDragonBladeEffectFrameCandidate.effectEvent.id],
    },
    publicCardEffectFrame: createPublicCardEffectFrameView(greenDragonBladeEffectFrameCandidate.effect, {
      title: "GREEN DRAGON BLADE · FOLLOW-UP ATTACK",
      accessibleLabel: `${greenDragonBladeEffectFrameCandidate.activationOwner.name} used ${PUBLIC_H4_CARD_KIND_REFERENCES.GreenDragonBlade} after ${greenDragonBladeEffectFrameCandidate.target.name} dodged the original ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack}. This is a new physical ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} card, not a weapon cost; it keeps its ordinary ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge} response.`,
      activationOwnerName: greenDragonBladeEffectFrameCandidate.activationOwner.name,
      ownerNamesById,
    }) ?? undefined,
  } : null;

  const canonicalDiscardEffectFrameSeeds = [
    lustCostFrameSeed, prodigalHealerCostFrameSeed, divineWisdomCostFrameSeed, dauntlessCostFrameSeed,
    dauntlessEquipmentEffectFrameSeed, betrothmentCostFrameSeed, equilibriumCostFrameSeed,
    stauchnessCostFrameSeed, rockCleavingAxeCostFrameSeed, kirinBowDamageFrameSeed ?? kirinBowEffectFrameSeed,
    frostSwordEffectFrameSeed, yinYangSwordsEffectFrameSeed,
  ].filter((seed): seed is CanonicalPublicDiscardEffectFrameSeed => seed !== null
    && !(seed.effect.eventId === prodigalHealerCostFrameCandidate?.costEvent.id
      && input.prodigalAnnouncementSuperseded));
  const heroPublicCardEffectFrameActionCandidates = [firstAidConversionFrameAction, input.necromancyAction, greenDragonBladeEffectFrameAction]
    .filter((action): action is PublicCardDisplayAction => action !== null);
  return { canonicalDiscardEffectFrameSeeds, heroPublicCardEffectFrameActionCandidates };
}

function firstAidConversionFrameActionLabel(candidate: NonNullable<FirstAidCandidate>): string {
  return `${candidate.owner.name} used First Aid. ${publicH4CardFaceReference(candidate.sourceCard, "a card")} was played as ${PUBLIC_H4_CARD_KIND_REFERENCES.Peach} for ${candidate.target.name}'s Dying response.`;
}

type AttackDodgeFrameCandidate = Readonly<{
  rootEvent: GameEvent;
  proof: Readonly<{ rootSourceId: string; targetId: string }>;
}> | null;

export function projectRootSerpentSpearFrames(input: Readonly<{
  rootAction: PresentationRootAction | null;
  rootActionEvent: GameEvent | null;
  attackDodgeCandidate: AttackDodgeFrameCandidate;
  attackHitSerpentSpearProof: ReturnType<typeof verifiedSerpentSpearAttackFrameForEvent>;
  timeline: readonly GameEvent[];
  effects: readonly PresentationSnapshotPublicCardEffect[];
  players: readonly Player[];
}>): Readonly<{
  rootActionSerpentSpearProof: ReturnType<typeof verifiedSerpentSpearAttackFrameForEvent>;
  rootActionMatchesAmbushmentProof: boolean;
  rootActionMatchesCaptivatingProof: boolean;
  rootActionSerpentSpearFrame: ReturnType<typeof publicSerpentSpearAttackFrame> | null;
  attackDodgeSerpentSpearProof: ReturnType<typeof verifiedSerpentSpearAttackFrameForEvent>;
  attackDodgeSerpentSpearFrame: ReturnType<typeof publicSerpentSpearAttackFrame> | null;
  attackHitSerpentSpearFrame: ReturnType<typeof publicSerpentSpearAttackFrame> | null;
}> {
  const { rootAction, rootActionEvent, timeline, effects, players } = input;
  const rootActionSerpentSpearProof = rootAction?.action === "ATTACK"
    && "conversionId" in rootAction && rootAction.conversionId === "serpent_spear_attack"
    ? verifiedSerpentSpearAttackFrameForEvent(timeline, effects, players, rootAction.rootEventId)
    : null;
  const rootActionMatchesSerpentSpearProof = Boolean(rootActionSerpentSpearProof && rootAction?.action === "ATTACK"
    && "conversionId" in rootAction && rootAction.conversionId === "serpent_spear_attack"
    && (rootAction.physicalActorId ?? rootAction.sourceId) === rootActionSerpentSpearProof.owner.id
    && rootAction.targetId === rootActionSerpentSpearProof.target?.id
    && rootAction.materialCardIds.length === 2
    && rootAction.materialCardIds.every((cardId, index) => cardId === rootActionSerpentSpearProof?.sourceCards[index]?.id));
  const rootActionAmbushmentProof = rootAction?.action === "STRATAGEM" && rootAction.cardKind === "Dismantle"
    && rootActionEvent?.type === "card"
    ? verifiedAmbushmentConversionFrameForEvent(timeline, effects, players, rootAction.rootEventId, rootActionEvent.card.id)
    : null;
  const rootActionCaptivatingProof = rootAction?.action === "STRATAGEM" && rootAction.cardKind === "Overindulgence"
    && rootActionEvent?.type === "card"
    ? verifiedCaptivatingConversionFrameForEvent(timeline, effects, players, rootAction.rootEventId, rootActionEvent.card.id)
    : null;
  const rootActionMatchesAmbushmentProof = Boolean(rootActionAmbushmentProof
    && rootActionAmbushmentProof.owner.id === rootAction?.sourceId
    && rootActionAmbushmentProof.target.id === rootAction?.targetId);
  const rootActionMatchesCaptivatingProof = Boolean(rootActionCaptivatingProof
    && rootActionCaptivatingProof.owner.id === rootAction?.sourceId
    && rootActionCaptivatingProof.target.id === rootAction?.targetId);
  const rootActionSerpentSpearFrame = rootActionMatchesSerpentSpearProof && rootActionSerpentSpearProof
    ? publicSerpentSpearAttackFrame(rootActionSerpentSpearProof, players) : null;
  const attackDodgeSerpentSpearProof = input.attackDodgeCandidate?.rootEvent.type === "cards"
    ? verifiedSerpentSpearAttackFrameForEvent(timeline, effects, players, input.attackDodgeCandidate.rootEvent.id)
    : null;
  const attackDodgeMatchesSerpentSpearProof = Boolean(attackDodgeSerpentSpearProof && input.attackDodgeCandidate
    && attackDodgeSerpentSpearProof.owner.id === input.attackDodgeCandidate.proof.rootSourceId
    && attackDodgeSerpentSpearProof.target?.id === input.attackDodgeCandidate.proof.targetId);
  const attackDodgeSerpentSpearFrame = attackDodgeMatchesSerpentSpearProof && attackDodgeSerpentSpearProof
    ? publicSerpentSpearAttackFrame(attackDodgeSerpentSpearProof, players) : null;
  const attackHitSerpentSpearFrame = input.attackHitSerpentSpearProof
    ? publicSerpentSpearAttackFrame(input.attackHitSerpentSpearProof, players) : null;
  return {
    rootActionSerpentSpearProof,
    rootActionMatchesAmbushmentProof, rootActionMatchesCaptivatingProof,
    rootActionSerpentSpearFrame, attackDodgeSerpentSpearProof,
    attackDodgeSerpentSpearFrame, attackHitSerpentSpearFrame,
  };
}

type PublicGroupResolution = NonNullable<PresentationV2["groupResolution"]>;

export function projectSerpentSpearGroupResponseDisplayAction(input: Readonly<{
  group: PublicGroupResolution | null;
  timeline: readonly GameEvent[];
  effects: readonly PresentationSnapshotPublicCardEffect[];
  players: readonly Player[];
  roomCode: string;
  seenEventIds: ReadonlySet<string>;
}>): PublicCardDisplayAction | null {
  const { group, timeline, effects, players, roomCode, seenEventIds } = input;
  if (!group || group.semantics !== "PROVEN" || group.cardKind !== "BarbarianInvasion"
    || !group.interactionId || !group.groupFrameId || !group.rootCardProof
    || group.rootCardProof.semantics !== "PROVEN" || group.rootCardProof.cardKind !== "BarbarianInvasion"
    || group.rootCardProof.interactionId !== group.interactionId || group.rootCardProof.groupFrameId !== group.groupFrameId) return null;
  const candidates = effects.filter((effect) => effect.effectId === "serpent_spear_attack"
    && effect.attackContext?.kind === "GROUP_RESPONSE"
    && effect.attackContext.groupCardKind === "BarbarianInvasion"
    && effect.rootEventId === group.rootCardProof?.rootEventId
    && effect.rootResolutionId === group.rootCardProof?.rootEventResolutionId
    && effect.interactionId === group.interactionId && effect.rootFrameId === group.groupFrameId
    && effect.attackContext.rootEventId === group.rootCardProof?.rootEventId
    && effect.attackContext.rootResolutionId === group.rootCardProof?.rootEventResolutionId
    && effect.attackContext.interactionId === group.interactionId
    && effect.attackContext.rootFrameId === group.groupFrameId
    && effect.attackContext.participantIds.length === group.targetIds.length
    && effect.attackContext.participantIds.every((id, index) => id === group.targetIds[index]));
  const latestResponseEventId = latestSerpentSpearGroupResponseEventId(timeline, effects, {
    interactionId: group.interactionId,
    groupFrameId: group.groupFrameId,
    rootEventId: group.rootCardProof.rootEventId,
    rootResolutionId: group.rootCardProof.rootEventResolutionId,
    participantIds: group.targetIds,
  });
  const candidate = candidates.find((effect) => effect.eventId === latestResponseEventId) ?? null;
  const proof = candidate ? verifiedSerpentSpearAttackFrameForEvent(timeline, effects, players, candidate.eventId) : null;
  if (!proof || proof.effect.attackContext?.kind !== "GROUP_RESPONSE"
    || proof.semanticActor.id !== proof.effect.targetId
    || !group.targetIds.includes(proof.semanticActor.id)
    || !group.participantProgress?.some((participant) => participant.playerId === proof.semanticActor.id)
    || proof.effect.attackContext.rootEventId !== group.rootCardProof.rootEventId
    || proof.effect.attackContext.rootResolutionId !== group.rootCardProof.rootEventResolutionId
    || proof.effect.attackContext.interactionId !== group.interactionId
    || proof.effect.attackContext.rootFrameId !== group.groupFrameId
    || proof.effect.attackContext.participantOrdinal !== group.targetIds.indexOf(proof.semanticActor.id) + 1) return null;
  const event = proof.conversionEvent;
  if (timeline.some((later) => later.presentation !== false && !later.privateToPlayerId
    && (later.type === "card" || later.type === "cards")
    && ["play", "equip", "activate"].includes(later.action)
    && (later.publicSequence ?? -1) > (event.publicSequence ?? -1))) return null;
  const frame = publicSerpentSpearAttackFrame(proof, players);
  if (!frame) return null;
  return {
    key: ["serpent-spear-group-response", group.interactionId, group.groupFrameId, event.id].join(":"),
    interactionId: group.interactionId,
    rootFrameId: group.groupFrameId,
    rootEventId: event.id,
    sourceId: proof.owner.id,
    targetId: null,
    cardFace: proof.sourceCards[0],
    cardKind: "Attack",
    cardLabel: "SERPENT SPEAR · AS ATTACK",
    ariaLabel: frame.accessibleLabel,
    publicNotice: frame.publicNotice,
    publicNoticeSegments: frame.publicNoticeSegments,
    publicNoticeCompact: frame.publicNoticeCompact,
    publicNoticeEventId: event.id,
    publicCardEffectFrame: frame.frame,
    motion: {
      type: "single-target",
      scopeKey: [roomCode, "serpent-spear-group-response", group.interactionId, group.groupFrameId, event.id].join(":"),
      freshEventIds: seenEventIds.has(event.id) ? [] : [event.id],
    },
  };
}

export function projectSelectedActionEffectFrames(input: Readonly<{
  selectedAction: PublicCardDisplayAction | null;
  timeline: readonly GameEvent[];
  effects: readonly PresentationSnapshotPublicCardEffect[];
  attackDodgeResponses: readonly PresentationAttackDodgeResponse[];
  players: readonly Player[];
}>): Readonly<{
  attackConversionFrameCandidate: ReturnType<typeof attackConversionFrameCandidate>;
  ambushmentConversionFrameCandidate: ReturnType<typeof ambushmentConversionFrameCandidate>;
  captivatingConversionFrameCandidate: ReturnType<typeof captivatingConversionFrameCandidate>;
  braveheartDodgeResponseFrameCandidate: ReturnType<typeof braveheartDodgeResponseFrameCandidate>;
  empressDowagerDodgeResponseFrameCandidate: ReturnType<typeof empressDowagerDodgeResponseFrameCandidate>;
}> {
  return {
    attackConversionFrameCandidate: attackConversionFrameCandidate(input),
    ambushmentConversionFrameCandidate: ambushmentConversionFrameCandidate(input),
    captivatingConversionFrameCandidate: captivatingConversionFrameCandidate(input),
    braveheartDodgeResponseFrameCandidate: braveheartDodgeResponseFrameCandidate(input),
    empressDowagerDodgeResponseFrameCandidate: empressDowagerDodgeResponseFrameCandidate(input),
  };
}

type SelectedActionFrameInput = Parameters<typeof projectSelectedActionEffectFrames>[0];
type AttackConversionFrameCandidate = {
  proof: NonNullable<ReturnType<typeof verifiedAttackConversionFrameForEvent>>;
  spec: AttackConversionFrameSpec;
  publicNotice: string;
  accessibleLabel: string;
  publicCardEffectFrame: NonNullable<ReturnType<typeof createPublicCardEffectFrameView>>;
} | null;
type SkillConversionFrameCandidate = {
  proof: NonNullable<ReturnType<typeof verifiedAmbushmentConversionFrameForEvent>>;
  publicNotice: string;
  accessibleLabel: string;
  publicCardEffectFrame: NonNullable<ReturnType<typeof createPublicCardEffectFrameView>>;
} | null;
type DodgeResponseFrameCandidate = {
  proof: NonNullable<ReturnType<typeof verifiedBraveheartDodgeResponseFrameForEvent>>;
  publicNotice: string;
  accessibleLabel: string;
  publicCardEffectFrame: NonNullable<ReturnType<typeof createPublicCardEffectFrameView>>;
} | null;

function attackConversionFrameCandidate(input: SelectedActionFrameInput): AttackConversionFrameCandidate {
  const selectedAction = input.selectedAction;
  if (!selectedAction || selectedAction.motion?.type !== "attack-dodge"
    || selectedAction.cardKind !== "Attack" || !selectedAction.cardFace) return null;
  const specs: readonly AttackConversionFrameSpec[] = [
    { effectId: "guan_yu_red_card_attack", hero: "guan-yu", skillName: "God of War", title: "GOD OF WAR · AS ATTACK", titleParts: { skillName: "GOD OF WAR", effectLabel: "AS ATTACK" }, sourceKind: "RED_NON_ATTACK" },
    { effectId: "zhao_yun_dodge_as_attack", hero: "zhao-yun", skillName: "Braveheart", title: "BRAVEHEART · DODGE AS ATTACK", titleParts: { skillName: "BRAVEHEART", effectLabel: "DODGE AS ATTACK" }, sourceKind: "DODGE" },
  ];
  const candidates = specs.flatMap((spec) => {
    const proof = verifiedAttackConversionFrameForEvent(
      input.timeline, input.effects, input.players, selectedAction.rootEventId, spec,
    );
    return proof && (selectedAction.physicalActorId ?? selectedAction.sourceId) === proof.owner.id
      && selectedAction.targetId === proof.target.id && selectedAction.cardFace?.id === proof.sourceCard.id
      ? [{ proof, spec }] : [];
  });
  if (candidates.length !== 1) return null;
  const { proof, spec } = candidates[0];
  const sourceCard = publicH4CardFaceReference(proof.sourceCard, "a card");
  const publicNotice = `${proof.owner.name} used ${spec.skillName}: ${sourceCard} AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack}, targeting ${proof.conversionEvent.target}.`;
  const accessibleLabel = `${proof.owner.name} used ${spec.skillName}. ${sourceCard} was played as ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} targeting ${proof.conversionEvent.target}.`;
  const publicCardEffectFrame = createPublicCardEffectFrameView(proof.effect, {
    title: spec.title, titleParts: spec.titleParts, accessibleLabel,
    activationOwnerName: proof.owner.name,
    ownerNamesById: Object.fromEntries(input.players.map((player) => [player.id, player.name])),
  });
  return publicCardEffectFrame ? { proof, spec, publicNotice, accessibleLabel, publicCardEffectFrame } : null;
}

function ambushmentConversionFrameCandidate(input: SelectedActionFrameInput): SkillConversionFrameCandidate {
  const selectedAction = input.selectedAction;
  if (!selectedAction || selectedAction.cardKind !== "Dismantle" || !selectedAction.cardFace) return null;
  const proof = verifiedAmbushmentConversionFrameForEvent(
    input.timeline, input.effects, input.players, selectedAction.rootEventId, selectedAction.cardFace.id,
  );
  if (!proof || selectedAction.sourceId !== proof.owner.id || selectedAction.targetId !== proof.target.id) return null;
  const sourceCard = publicH4CardFaceReference(proof.sourceCard, "a card");
  const publicNotice = `${proof.owner.name} used Ambushment AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Dismantle} on ${proof.target.name}.`;
  const accessibleLabel = `${proof.owner.name} used Ambushment. ${sourceCard} was played as ${PUBLIC_H4_CARD_KIND_REFERENCES.Dismantle} targeting ${proof.target.name}.`;
  const publicCardEffectFrame = createPublicCardEffectFrameView(proof.effect, {
    title: "AMBUSHMENT · AS BURNING BRIDGES",
    titleParts: { skillName: "AMBUSHMENT", effectLabel: "AS BURNING BRIDGES" },
    accessibleLabel,
    activationOwnerName: proof.owner.name,
    ownerNamesById: Object.fromEntries(input.players.map((player) => [player.id, player.name])),
  });
  return publicCardEffectFrame ? { proof, publicNotice, accessibleLabel, publicCardEffectFrame } : null;
}

function captivatingConversionFrameCandidate(input: SelectedActionFrameInput): SkillConversionFrameCandidate {
  const selectedAction = input.selectedAction;
  if (!selectedAction || selectedAction.cardKind !== "Overindulgence" || !selectedAction.cardFace) return null;
  const proof = verifiedCaptivatingConversionFrameForEvent(
    input.timeline, input.effects, input.players, selectedAction.rootEventId, selectedAction.cardFace.id,
  );
  if (!proof || selectedAction.sourceId !== proof.owner.id || selectedAction.targetId !== proof.target.id) return null;
  const sourceCard = publicH4CardFaceReference(proof.sourceCard, "a card");
  const publicNotice = `${proof.owner.name} used Captivating: ${sourceCard} AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Overindulgence} on ${proof.target.name}.`;
  const accessibleLabel = `${proof.owner.name} used Captivating. ${sourceCard} was played as ${PUBLIC_H4_CARD_KIND_REFERENCES.Overindulgence} targeting ${proof.target.name}.`;
  const publicCardEffectFrame = createPublicCardEffectFrameView(proof.effect, {
    title: "CAPTIVATING · AS OVERINDULGENCE",
    titleParts: { skillName: "CAPTIVATING", effectLabel: "AS OVERINDULGENCE" },
    accessibleLabel,
    activationOwnerName: proof.owner.name,
    ownerNamesById: Object.fromEntries(input.players.map((player) => [player.id, player.name])),
  });
  return publicCardEffectFrame ? { proof, publicNotice, accessibleLabel, publicCardEffectFrame } : null;
}

function braveheartDodgeResponseFrameCandidate(input: SelectedActionFrameInput): DodgeResponseFrameCandidate {
  const selectedAction = input.selectedAction;
  const response = selectedAction?.response;
  if (!selectedAction || selectedAction.motion?.type !== "attack-dodge" || !response?.cardFace) return null;
  const proof = verifiedBraveheartDodgeResponseFrameForEvent(
    input.timeline, input.effects, input.attackDodgeResponses, input.players,
    selectedAction.rootEventId, response.eventId, response.cardFace.id,
  );
  if (!proof || selectedAction.sourceId !== proof.attackSource.id
    || selectedAction.targetId !== proof.target.id || response.actorId !== proof.owner.id) return null;
  const sourceCard = publicH4CardFaceReference(proof.sourceCard, "a card");
  const publicNotice = `${proof.owner.name} used Braveheart: ${sourceCard} AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge} against ${proof.attackSource.name}'s ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack}.`;
  const accessibleLabel = `${proof.owner.name} used Braveheart. ${sourceCard} was played as ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge} against ${proof.attackSource.name}'s ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} on ${proof.target.name}.`;
  const publicCardEffectFrame = createPublicCardEffectFrameView(proof.effect, {
    title: "BRAVEHEART · ATTACK AS DODGE",
    titleParts: { skillName: "BRAVEHEART", effectLabel: "ATTACK AS DODGE" },
    accessibleLabel,
    activationOwnerName: proof.owner.name,
    ownerNamesById: Object.fromEntries(input.players.map((player) => [player.id, player.name])),
  });
  return publicCardEffectFrame ? { proof, publicNotice, accessibleLabel, publicCardEffectFrame } : null;
}

function empressDowagerDodgeResponseFrameCandidate(input: SelectedActionFrameInput): DodgeResponseFrameCandidate {
  const selectedAction = input.selectedAction;
  const response = selectedAction?.response;
  if (!selectedAction || selectedAction.motion?.type !== "attack-dodge" || !response?.cardFace) return null;
  const proof = verifiedEmpressDowagerDodgeResponseFrameForEvent(
    input.timeline, input.effects, input.attackDodgeResponses, input.players,
    selectedAction.rootEventId, response.eventId, response.cardFace.id,
  );
  if (!proof || selectedAction.sourceId !== proof.attackSource.id
    || selectedAction.targetId !== proof.target.id || response.actorId !== proof.owner.id) return null;
  const sourceCard = publicH4CardFaceReference(proof.sourceCard, "a card");
  const publicNotice = `${proof.owner.name} used Empress Dowager: ${sourceCard} AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge} against ${proof.attackSource.name}'s ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack}.`;
  const accessibleLabel = `${proof.owner.name} used Empress Dowager. ${sourceCard} was played as ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge} against ${proof.attackSource.name}'s ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} on ${proof.target.name}.`;
  const publicCardEffectFrame = createPublicCardEffectFrameView(proof.effect, {
    title: "EMPRESS DOWAGER · AS DODGE",
    titleParts: { skillName: "EMPRESS DOWAGER", effectLabel: "AS DODGE" },
    accessibleLabel,
    activationOwnerName: proof.owner.name,
    ownerNamesById: Object.fromEntries(input.players.map((player) => [player.id, player.name])),
  });
  return publicCardEffectFrame ? { proof, publicNotice, accessibleLabel, publicCardEffectFrame } : null;
}

export { compactLustDuelResultMessage };

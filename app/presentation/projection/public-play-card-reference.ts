import { CARD_DEFINITIONS } from "../../../game/cards";
import { publicH4CardFaceReference, publicH4CardKindReference, publicH4Copy, type PublicH4Segment } from "../../../game/public-h4-copy";
import { CARD_KINDS, type Card, type CardKind } from "../../../game/model";
import type { PresentationSnapshot } from "../../../game/presentation-snapshot";
import type { GameEvent } from "../../room-session/room-contracts";

type PublicCardFact = PresentationSnapshot["publicEventFacts"][number];
type TimelineCard = NonNullable<Extract<GameEvent, { type: "card" }>["card"]>;
type PublicTimelineEvent = GameEvent & { publicSequence?: number };

export type PublicNegationResponseCopyInput = {
  response: { actorId: string; actorName: string; cardFace: Card };
  countered: {
    actorId: string;
    actorName: string;
    cardFace: Card;
    effectiveKind: CardKind;
    /** Only supplied from the already verified Ambushment/Captivating proof. */
    conversionMaterial?: Card;
    /** Existing one-based Negation chain ordinal for a prior response node. */
    ordinal?: number;
  };
};

/**
 * Formats a Negation response only from the current, already validated chain
 * node and its exact root/prior-node counter target. The caller owns proof
 * validation; this helper refuses invalid physical faces and mismatched
 * conversion material before creating verified player spans.
 */
export function publicNegationResponseCopy(input: PublicNegationResponseCopyInput): {
  message: string;
  segments: readonly PublicH4Segment[];
} | null {
  const { response, countered } = input;
  const responseFace = response.cardFace;
  const counterFace = countered.conversionMaterial ?? countered.cardFace;
  if (!response.actorId.trim() || !response.actorName.trim() || !responseFace.id.trim()
    || responseFace.kind !== "Negation" || !countered.actorId.trim() || !countered.actorName.trim()
    || !countered.cardFace.id.trim()
    || countered.ordinal !== undefined && (!Number.isSafeInteger(countered.ordinal) || countered.ordinal < 1)) return null;
  if (countered.conversionMaterial) {
    if (countered.conversionMaterial.id !== countered.cardFace.id
      || countered.conversionMaterial.kind !== countered.cardFace.kind
      || countered.conversionMaterial.rank !== countered.cardFace.rank
      || countered.conversionMaterial.suit !== countered.cardFace.suit) return null;
  } else if (countered.cardFace.kind !== countered.effectiveKind) return null;

  const responseReference = publicH4CardFaceReference(responseFace);
  const counterReference = publicH4CardFaceReference(counterFace);
  if (!responseReference || !counterReference) return null;
  const counteredParts: (string | { id: string; name: string })[] = [
    { id: countered.actorId, name: countered.actorName.trim() }, "'s ", counterReference,
  ];
  if (countered.conversionMaterial) counteredParts.push(" as ", publicH4CardKindReference(countered.effectiveKind));
  else if (countered.cardFace.kind !== countered.effectiveKind) return null;
  if (countered.ordinal !== undefined) counteredParts.push(` ${countered.ordinal}`);
  const copy = publicH4Copy([
    { id: response.actorId, name: response.actorName.trim() }, " played ", responseReference,
    " to counter ", ...counteredParts, ".",
  ]);
  return { message: copy.message, segments: copy.segments };
}

const PUBLIC_CONVERSION_IDS = new Set([
  "guan_yu_red_card_attack",
  "zhao_yun_dodge_as_attack",
  "zhao_yun_attack_as_dodge",
  "serpent_spear_attack",
  "zhen_ji_black_card_dodge",
  "gan_ning_qixi",
  "daqiao_captivating",
  "hua_tuo_first_aid",
]);

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isViewerSafeTimelineEvent(event: PublicTimelineEvent): boolean {
  const raw = record(event);
  return event.presentation !== false && raw?.privateToPlayerId === undefined
    && raw?.privateHandTransfer === undefined && raw?.drawPlayerId === undefined;
}

function cardKindForFact(fact: PublicCardFact): CardKind | null {
  if (typeof fact.label !== "string" || !fact.label.trim() || fact.label !== fact.label.trim()) return null;
  const kind = CARD_KINDS.find((candidate) => candidate === fact.label || CARD_DEFINITIONS[candidate].name === fact.label);
  if (!kind) return null;
  const equipment = fact.category === "CARD_EQUIPPED";
  return equipment === (CARD_DEFINITIONS[kind].category === "equipment") ? kind : null;
}

function factMatchesTimelineProof(
  fact: PublicCardFact,
  event: PublicTimelineEvent,
  timeline: readonly PublicTimelineEvent[],
): boolean {
  const raw = event.publicFact === undefined || event.publicFact === null ? null : record(event.publicFact);
  if (event.publicFact !== undefined && event.publicFact !== null && !raw) return false;
  const factRootId = nonEmptyString(fact.rootEventId) ? fact.rootEventId : undefined;
  const rawRootId = nonEmptyString(raw?.rootEventId) ? raw.rootEventId : undefined;
  const eventActorId = nonEmptyString(event.actorId) ? event.actorId : undefined;
  const rawActorId = nonEmptyString(raw?.actorId) ? raw.actorId : undefined;

  if (raw) {
    const rawEffect = record(raw.effect);
    const factEffect = fact.effect;
    if (raw.semantics !== "PROVEN" || raw.visibility !== "PUBLIC"
      || raw.category !== fact.category || raw.interactionId !== fact.identity.interactionId
      || raw.frameId !== fact.frameId
      || raw.actorId !== undefined && raw.actorId !== fact.actorId
      || raw.label !== undefined && raw.label !== fact.label
      || rawRootId !== factRootId
      || raw.parentFrameId !== fact.parentFrameId
      || raw.effect !== undefined && (!rawEffect || rawEffect.kind !== factEffect?.kind
        || rawEffect.label !== factEffect?.label)) return false;
    const committedIdentity = record(raw.committedIdentity);
    if (committedIdentity && (committedIdentity.interactionId !== fact.identity.interactionId
      || committedIdentity.rootFrameId !== fact.identity.rootFrameId)) return false;
  }

  if (factRootId && factRootId !== fact.eventId) {
    const roots = timeline.filter((candidate) => candidate.id === factRootId);
    if (roots.length !== 1) return false;
    const root = roots[0]!;
    const rootSequence = root.publicSequence;
    if (!isViewerSafeTimelineEvent(root)
      || (root.type !== "card" && root.type !== "cards")
      || root.action !== "play" && root.action !== "equip"
      || !Number.isSafeInteger(rootSequence) || rootSequence! < 0
      || rootSequence! >= event.publicSequence!
      || timeline.filter((candidate) => candidate.publicSequence === rootSequence).length !== 1
      || (fact.resolutionId !== undefined || root.resolutionId !== undefined)
        && fact.resolutionId !== root.resolutionId) return false;
  }

  // Root facts can prove their own actor through the server-authored causal
  // projection when the compact public timeline omits actor metadata. A
  // response/non-root event still needs an event-bound actor identity.
  if (!fact.actorId || eventActorId && rawActorId && eventActorId !== rawActorId
    || eventActorId && eventActorId !== fact.actorId
    || rawActorId && rawActorId !== fact.actorId
    || !eventActorId && !rawActorId && factRootId !== fact.eventId) return false;
  if ((fact.resolutionId !== undefined || event.resolutionId !== undefined)
    && fact.resolutionId !== event.resolutionId) return false;
  return true;
}

function timelineEventMatchesFact(fact: PublicCardFact, event: PublicTimelineEvent): boolean {
  return event.id === fact.eventId && event.publicSequence === fact.order;
}

function publicRootEventForConversion(
  proof: Record<string, unknown>,
  fact: PublicCardFact,
  timeline: readonly PublicTimelineEvent[],
): PublicTimelineEvent | null | undefined {
  const context = record(proof.attackContext);
  const contextKind = context?.kind;
  const contextRootId = contextKind === "DUEL_RESPONSE" || contextKind === "GROUP_RESPONSE"
    ? context?.rootEventId
    : contextKind === "LUST_DUEL_RESPONSE" ? context?.activationEventId
      : contextKind === "BORROWED_SWORD" ? context?.borrowedSwordEventId
        : undefined;
  const contextRootResolutionId = contextKind === "DUEL_RESPONSE" || contextKind === "GROUP_RESPONSE"
    ? context?.rootResolutionId
    : contextKind === "LUST_DUEL_RESPONSE" ? context?.activationResolutionId
      : contextKind === "BORROWED_SWORD" ? context?.borrowedSwordResolutionId
        : undefined;
  const rootEventId = nonEmptyString(proof.rootEventId) ? proof.rootEventId
    : nonEmptyString(contextRootId) ? contextRootId
      : undefined;
  const rootResolutionId = nonEmptyString(proof.rootResolutionId) ? proof.rootResolutionId
    : nonEmptyString(contextRootResolutionId) ? contextRootResolutionId
      : undefined;
  if (!rootEventId && !rootResolutionId) return undefined;
  if (!rootEventId || rootEventId !== (fact.rootEventId ?? fact.eventId)) return null;
  const roots = timeline.filter((candidate) => candidate.id === rootEventId);
  if (roots.length !== 1) return null;
  const root = roots[0]!;
  if ((root.type !== "card" && root.type !== "cards") || root.action !== "play"
    || !isViewerSafeTimelineEvent(root)) return null;
  if (rootResolutionId && root.resolutionId !== rootResolutionId) return null;
  return root;
}

function physicalCardsFor(event: PublicTimelineEvent): readonly TimelineCard[] | null {
  if (event.type === "card") return event.card ? [event.card] : null;
  if (event.type === "cards") return Array.isArray(event.cards) ? event.cards : null;
  return null;
}

function cardFaceToken(card: TimelineCard): string | null {
  if (!nonEmptyString(card.id) || !CARD_KINDS.includes(card.kind)) return null;
  return publicH4CardFaceReference(card);
}

function conversionFaceReference(
  fact: PublicCardFact,
  event: PublicTimelineEvent,
  cards: readonly TimelineCard[],
  effectiveKind: CardKind,
  timeline: readonly PublicTimelineEvent[],
): string | null {
  const effects = Array.isArray(event.publicCardEffects) ? event.publicCardEffects.map(record) : [];
  const conversions = effects.filter((effect) => effect?.effectClass === "CONVERSION");
  if (conversions.length !== 1) return null;
  const proof = conversions[0]!;
  if (proof.semantics !== "PROVEN" || proof.eventId !== event.id
    || !PUBLIC_CONVERSION_IDS.has(String(proof.effectId))
    || proof.activationOwnerId !== fact.actorId || proof.resultingCardKind !== effectiveKind
    || proof.outcome !== `AS_${effectiveKind.toUpperCase()}`
    || typeof proof.targetId !== "string" || !fact.affectedPlayerIds.includes(proof.targetId)
    || proof.interactionId !== undefined && proof.interactionId !== fact.identity.interactionId
    || proof.rootFrameId !== undefined && proof.rootFrameId !== fact.identity.rootFrameId) return null;
  const materials = Array.isArray(proof.materials) ? proof.materials.map(record) : [];
  if (!cards.length || cards.length !== materials.length
    || new Set(cards.map((card) => card.id)).size !== cards.length
    || materials.some((material, index) => !material
      || material.cardId !== cards[index]?.id
      || material.ownerId !== fact.actorId
      || material.fromZone !== "HAND"
      || material.toZone !== "DISCARD")) return null;
  if (event.playedAs !== undefined && event.playedAs !== effectiveKind.toLowerCase()) return null;
  if (publicRootEventForConversion(proof, fact, timeline) === null) return null;
  const faces = cards.map(cardFaceToken);
  if (faces.some((face) => !face)) return null;
  return `${faces.join(" and ")} AS ${publicH4CardKindReference(effectiveKind)}`;
}

/**
 * Formats a fact only when its exact viewer-safe timeline event carries the
 * matching public card action. Ambiguous and unproved events fail closed.
 */
export function publicPlayCardFaceReferenceForFact(
  fact: PublicCardFact,
  timeline: readonly PublicTimelineEvent[],
): string | null {
  if (!fact || fact.semantics !== "PROVEN" || fact.visibility !== "PUBLIC"
    || !nonEmptyString(fact.eventId) || !Number.isSafeInteger(fact.order) || fact.order < 0
    || !fact.identity || !nonEmptyString(fact.identity.interactionId) || !nonEmptyString(fact.identity.rootFrameId)
    || fact.category !== "CARD_PLAYED" && fact.category !== "CARD_EQUIPPED") return null;
  const effectiveKind = cardKindForFact(fact);
  const expectedEffectKind = fact.category === "CARD_EQUIPPED" ? "equipment_play" : "card_play";
  if (!effectiveKind || fact.effect && (fact.effect.kind !== expectedEffectKind
    || fact.effect.label !== undefined && fact.effect.label !== fact.label)) return null;

  const matchingIds = timeline.filter((event) => event.id === fact.eventId);
  const matchingOrders = timeline.filter((event) => event.publicSequence === fact.order);
  if (matchingIds.length !== 1 || matchingOrders.length !== 1
    || !timelineEventMatchesFact(fact, matchingIds[0]!)) return null;
  const event = matchingIds[0]!;
  if (!isViewerSafeTimelineEvent(event) || !factMatchesTimelineProof(fact, event, timeline)) return null;

  const expectedAction = fact.category === "CARD_EQUIPPED" ? "equip" : "play";
  if (event.type !== "card" && event.type !== "cards") return null;
  if (event.action !== expectedAction) return null;
  const cards = physicalCardsFor(event);
  if (!cards?.length || cards.some((card) => !card || !nonEmptyString(card.id) || !CARD_KINDS.includes(card.kind))) return null;
  if (new Set(cards.map((card) => card.id)).size !== cards.length) return null;

  const conversionProofs = Array.isArray(event.publicCardEffects)
    ? event.publicCardEffects.map(record).filter((effect) => effect?.effectClass === "CONVERSION")
    : [];
  if (conversionProofs.length) {
    if (fact.category !== "CARD_PLAYED") return null;
    return conversionFaceReference(fact, event, cards, effectiveKind, timeline);
  }
  if (event.type !== "card" || cards.length !== 1 || cards[0]!.kind !== effectiveKind
    || event.playedAs !== undefined && event.playedAs !== effectiveKind.toLowerCase()) return null;
  return cardFaceToken(cards[0]!);
}

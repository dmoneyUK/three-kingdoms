import { cardDefinition } from "../../../game/cards";
import {
  validateRetainedPublicEvent,
  type CommittedPublicOutcomeChange,
  type PublicPresentationEvent,
} from "../../../game/presentation-semantics";

export type DrawJourneyScope = Readonly<{
  roomCode: string;
  viewerId: string;
  sessionEpoch: number;
  turnEpoch: number;
}>;

export type PublicDrawJourney = Readonly<{
  scope: DrawJourneyScope;
  eventId: string;
  rootEventId: string;
  recipientId: string;
  order: number;
  amount: 1 | 2 | 3;
  kind: "normal-draw" | "draw-two";
}>;

/** Narrow public metadata at the GameRoom ingress. Never pass a Card or private transfer. */
export type PublicDrawTimelineMetadata = Readonly<{
  id: string;
  type: "message" | "card" | "cards";
  publicSequence?: number;
  resolutionId?: string;
  presentation?: boolean;
  privateToPlayerId?: string;
  actorId?: string;
  action?: string;
  finalResult?: boolean;
  effectNotice?: boolean;
  initialDeal?: boolean;
  cardKind?: string;
  publicFact?: unknown;
  publicFactPresent?: boolean;
}>;

export type PublicDrawJourneyProjectionInput = Readonly<{
  scope: DrawJourneyScope;
  currentFacts: readonly unknown[];
  retainedFacts: readonly unknown[];
  timeline: readonly PublicDrawTimelineMetadata[];
  freshEventIds: ReadonlySet<string>;
  publicOpponentIds: ReadonlySet<string>;
}>;

type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : null;
}

function sameIdentity(left: unknown, right: unknown): boolean {
  const a = record(left);
  const b = record(right);
  return Boolean(a && b && a.interactionId === b.interactionId && a.rootFrameId === b.rootFrameId
    && a.checkpointId === b.checkpointId && a.presentationRevision === b.presentationRevision);
}

function sameCausalFrame(left: unknown, right: unknown): boolean {
  const a = record(left);
  const b = record(right);
  return Boolean(a && b && a.interactionId === b.interactionId && a.rootFrameId === b.rootFrameId
    && Number.isSafeInteger(a.presentationRevision) && Number.isSafeInteger(b.presentationRevision)
    && (a.presentationRevision as number) <= (b.presentationRevision as number));
}

function sameStringList(left: unknown, right: unknown): boolean {
  return Array.isArray(left) && Array.isArray(right) && left.length === right.length
    && left.every((item, index) => item === right[index]);
}

function sameOutcomeChange(left: unknown, right: unknown): boolean {
  const a = record(left);
  const b = record(right);
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind !== "CARD_DRAWN" || b.kind !== "CARD_DRAWN") return JSON.stringify(a) === JSON.stringify(b);
  return a.playerId === b.playerId && a.amount === b.amount && a.fromZone === b.fromZone && a.toZone === b.toZone;
}

function sameRelevantFact(left: PublicPresentationEvent, right: PublicPresentationEvent): boolean {
  const leftOutcome = left.committedOutcome;
  const rightOutcome = right.committedOutcome;
  return sameIdentity(left.identity, right.identity)
    && left.eventId === right.eventId && left.resolutionId === right.resolutionId && left.order === right.order
    && left.frameId === right.frameId && left.parentFrameId === right.parentFrameId
    && left.rootEventId === right.rootEventId && left.category === right.category
    && left.actorId === right.actorId && sameStringList(left.affectedPlayerIds, right.affectedPlayerIds)
    && left.effect?.kind === right.effect?.kind && left.effect?.label === right.effect?.label
    && Boolean(leftOutcome) === Boolean(rightOutcome)
    && (!leftOutcome || !rightOutcome || sameIdentity(leftOutcome.identity, rightOutcome.identity)
      && leftOutcome.eventId === rightOutcome.eventId && leftOutcome.order === rightOutcome.order
      && leftOutcome.rootEventId === rightOutcome.rootEventId && leftOutcome.frameId === rightOutcome.frameId
      && leftOutcome.category === rightOutcome.category && leftOutcome.actorId === rightOutcome.actorId
      && sameStringList(leftOutcome.affectedPlayerIds, rightOutcome.affectedPlayerIds)
      && leftOutcome.source.kind === rightOutcome.source.kind && leftOutcome.source.label === rightOutcome.source.label
      && leftOutcome.source.cardKind === rightOutcome.source.cardKind
      && leftOutcome.changes.length === rightOutcome.changes.length
      && leftOutcome.changes.every((change, index) => sameOutcomeChange(change, rightOutcome.changes[index])));
}

function exactPublicFactOnTimeline(event: PublicDrawTimelineMetadata, fact: PublicPresentationEvent): boolean {
  const raw = record(event.publicFact);
  const rawOutcome = record(raw?.committedOutcome);
  const bound = fact.committedOutcome;
  const rawIdentity = raw?.committedIdentity;
  if (!raw || !rawOutcome || !bound || raw.semantics !== "PROVEN" || raw.visibility !== "PUBLIC"
    || raw.interactionId !== fact.identity.interactionId || raw.frameId !== fact.frameId
    || raw.parentFrameId !== fact.parentFrameId || raw.rootEventId !== fact.rootEventId
    || raw.category !== fact.category || raw.actorId !== fact.actorId
    || !sameStringList(raw.affectedPlayerIds, fact.affectedPlayerIds)
    || raw.eventId !== undefined && raw.eventId !== fact.eventId
    || raw.resolutionId !== undefined && raw.resolutionId !== fact.resolutionId
    || raw.order !== undefined && raw.order !== fact.order
    || raw.identity !== undefined && !sameIdentity(raw.identity, fact.identity)
    || !sameIdentity(rawIdentity, bound.identity)
    || !sameIdentity(bound.identity, record(rawIdentity))) return false;
  const rawEffect = record(raw.effect);
  if (rawEffect?.kind !== fact.effect?.kind || rawEffect?.label !== fact.effect?.label) return false;
  const rawSource = record(rawOutcome.source);
  const rawOutcomeIdentity = rawOutcome.identity;
  return Boolean(rawSource && rawSource.kind === bound.source.kind && rawSource.label === bound.source.label
    && rawSource.cardKind === bound.source.cardKind
    && (rawOutcome.semantics === undefined || rawOutcome.semantics === bound.semantics)
    && (rawOutcome.visibility === undefined || rawOutcome.visibility === bound.visibility)
    && (rawOutcome.eventId === undefined || rawOutcome.eventId === bound.eventId)
    && (rawOutcome.order === undefined || rawOutcome.order === bound.order)
    && (rawOutcome.rootEventId === undefined || rawOutcome.rootEventId === bound.rootEventId)
    && (rawOutcome.frameId === undefined || rawOutcome.frameId === bound.frameId)
    && (rawOutcome.parentFrameId === undefined || rawOutcome.parentFrameId === bound.parentFrameId)
    && (rawOutcome.category === undefined || rawOutcome.category === bound.category)
    && (rawOutcome.actorId === undefined || rawOutcome.actorId === bound.actorId)
    && (rawOutcome.affectedPlayerIds === undefined || sameStringList(rawOutcome.affectedPlayerIds, bound.affectedPlayerIds))
    && (rawOutcomeIdentity === undefined || sameIdentity(rawOutcomeIdentity, bound.identity))
    && Array.isArray(rawOutcome.changes) && rawOutcome.changes.length === bound.changes.length
    && rawOutcome.changes.every((change, index) => sameOutcomeChange(change, bound.changes[index])));
}

function isBoundDrawChange(change: CommittedPublicOutcomeChange, actorId: string): change is Extract<CommittedPublicOutcomeChange, { kind: "CARD_DRAWN" }> {
  return change.kind === "CARD_DRAWN" && change.playerId === actorId
    && change.fromZone === "DECK" && change.toZone === "HAND"
    && Number.isSafeInteger(change.amount) && change.amount >= 1 && change.amount <= 3;
}

function hasUniquePublicTimelineIdentity(timeline: readonly PublicDrawTimelineMetadata[]): boolean {
  const publicEvents = timeline.filter((event) => event.presentation !== false && !event.privateToPlayerId);
  const ids = publicEvents.map((event) => event.id);
  const orders = publicEvents.flatMap((event) => Number.isSafeInteger(event.publicSequence) ? [event.publicSequence] : []);
  return new Set(ids).size === ids.length && new Set(orders).size === orders.length;
}

function samePublicRootFact(
  root: PublicDrawTimelineMetadata,
  fact: PublicPresentationEvent,
  actorId: string,
  projectedRootFact: PublicPresentationEvent | undefined,
  hasSnapshotFact: boolean,
): boolean {
  const raw = record(root.publicFact);
  if (root.publicFactPresent && !raw || hasSnapshotFact && !projectedRootFact) return false;
  const validated = raw ? validateRetainedPublicEvent(raw) : null;
  if (root.actorId !== undefined && root.actorId !== actorId
    || raw?.actorId !== undefined && raw.actorId !== actorId
    || raw?.eventId !== undefined && raw.eventId !== root.id
    || raw?.resolutionId !== undefined && raw.resolutionId !== root.resolutionId
    || raw?.order !== undefined && raw.order !== root.publicSequence
    || raw?.identity !== undefined && !sameCausalFrame(raw.identity, fact.committedOutcome?.identity)
    || raw?.frameId !== undefined && raw.frameId !== fact.committedOutcome?.identity.rootFrameId
    || raw?.rootEventId !== undefined && raw.rootEventId !== root.id
    || raw?.category !== undefined && raw.category !== "CARD_PLAYED") return false;
  if (raw && (raw.semantics !== "PROVEN" || raw.visibility !== "PUBLIC"
    || raw.interactionId !== fact.identity.interactionId
    || raw.category !== "CARD_PLAYED" || raw.rootEventId !== root.id
    || (typeof raw.actorId === "string" ? raw.actorId : root.actorId) !== actorId
    || typeof raw.frameId !== "string" || !raw.frameId
    || raw.committedIdentity !== undefined && !sameCausalFrame(raw.committedIdentity, fact.committedOutcome?.identity))) return false;
  if (projectedRootFact && (projectedRootFact.eventId !== root.id
    || projectedRootFact.order !== root.publicSequence || projectedRootFact.category !== "CARD_PLAYED"
    || projectedRootFact.actorId !== actorId || projectedRootFact.rootEventId !== root.id
    || !sameCausalFrame(projectedRootFact.identity, fact.committedOutcome?.identity)
    || root.resolutionId && projectedRootFact.resolutionId !== root.resolutionId)) return false;
  const validatedRootProvesActor = Boolean(validated && validated.eventId === root.id
    && validated.order === root.publicSequence && validated.category === "CARD_PLAYED"
    && validated.actorId === actorId && validated.rootEventId === root.id
    && sameCausalFrame(validated.identity, fact.committedOutcome?.identity));
  const projectedRootProvesActor = Boolean(projectedRootFact && projectedRootFact.eventId === root.id
    && projectedRootFact.order === root.publicSequence && projectedRootFact.category === "CARD_PLAYED"
    && projectedRootFact.actorId === actorId && projectedRootFact.rootEventId === root.id
    && sameCausalFrame(projectedRootFact.identity, fact.committedOutcome?.identity));
  return (root.actorId === actorId || validatedRootProvesActor || projectedRootProvesActor)
    && (!validated || validated.eventId === root.id && validated.order === root.publicSequence
    && validated.category === "CARD_PLAYED" && validated.actorId === actorId
    && sameCausalFrame(validated.identity, fact.committedOutcome?.identity)
    && validated.rootEventId === root.id);
}

function projectDrawResult(
  event: PublicDrawTimelineMetadata,
  fact: PublicPresentationEvent,
  input: PublicDrawJourneyProjectionInput,
  factById: ReadonlyMap<string, PublicPresentationEvent>,
  factsById: ReadonlyMap<string, readonly (PublicPresentationEvent | null)[]>,
): PublicDrawJourney | null {
  const outcome = fact.committedOutcome;
  const actorId = fact.actorId;
  if (!outcome || event.type !== "message" || event.id !== fact.eventId
    || event.presentation === false || event.privateToPlayerId || event.initialDeal === true
    || event.publicSequence !== fact.order || event.actorId !== actorId
    || !actorId || !input.publicOpponentIds.has(actorId) || actorId === input.scope.viewerId
    || fact.category !== "EFFECT_APPLIED" || outcome.category !== "EFFECT_APPLIED"
    || outcome.eventId !== event.id || outcome.order !== fact.order || outcome.rootEventId !== fact.rootEventId
    || outcome.actorId !== actorId || !sameStringList(outcome.affectedPlayerIds, [actorId])
    || !exactPublicFactOnTimeline(event, fact)
    || outcome.changes.length !== 1 || !isBoundDrawChange(outcome.changes[0], actorId)) return null;
  if (event.resolutionId && fact.resolutionId && event.resolutionId !== fact.resolutionId) return null;

  const change = outcome.changes[0];
  const amount = change.amount as 1 | 2 | 3;
  if (fact.effect?.kind === "draw_phase" && fact.rootEventId === event.id
    && outcome.source.kind === "phase" && outcome.source.label === "Draw Phase") {
    return {
      scope: { ...input.scope }, eventId: event.id, rootEventId: event.id,
      recipientId: actorId, order: fact.order, amount, kind: "normal-draw",
    };
  }

  const drawTwoName = cardDefinition("DrawTwo").name;
  if (fact.effect?.kind !== "draw" || fact.effect.label !== drawTwoName
    || outcome.source.kind !== "card" || outcome.source.label !== drawTwoName
    || event.finalResult !== true || !fact.rootEventId || fact.rootEventId === event.id) return null;
  const roots = input.timeline.filter((candidate) => candidate.id === fact.rootEventId);
  const root = roots.length === 1 ? roots[0] : null;
  if (!root || root.type !== "card" || root.action !== "play" || root.presentation === false
    || root.privateToPlayerId || root.cardKind !== "DrawTwo"
    || !Number.isSafeInteger(root.publicSequence) || (root.publicSequence as number) >= fact.order
    || root.actorId !== undefined && root.actorId !== actorId
    || !root.resolutionId || event.resolutionId !== root.resolutionId
    || fact.resolutionId !== root.resolutionId
    || !samePublicRootFact(root, fact, actorId, factById.get(root.id), factsById.has(root.id))) return null;
  return {
    scope: { ...input.scope }, eventId: event.id, rootEventId: root.id,
    recipientId: actorId, order: fact.order, amount, kind: "draw-two",
  };
}

function isNewerIncompatiblePublicAction(event: PublicDrawTimelineMetadata): boolean {
  if (event.presentation === false || event.privateToPlayerId) return false;
  if (event.type === "card" || event.type === "cards") {
    return ["play", "equip", "activate", "discard", "gain", "reveal", "draw"].includes(event.action ?? "");
  }
  const rawFact = record(event.publicFact);
  return Boolean(rawFact && typeof rawFact.category === "string") || event.finalResult === true;
}

export function projectPublicDrawJourney(input: PublicDrawJourneyProjectionInput): PublicDrawJourney | null {
  const { scope } = input;
  if (!scope.roomCode || !scope.viewerId || !Number.isSafeInteger(scope.sessionEpoch) || scope.sessionEpoch < 0
    || !Number.isSafeInteger(scope.turnEpoch) || scope.turnEpoch < 0
    || !hasUniquePublicTimelineIdentity(input.timeline)) return null;

  const factsById = new Map<string, PublicPresentationEvent[]>();
  for (const raw of [...input.currentFacts, ...input.retainedFacts]) {
    const rawId = record(raw)?.eventId;
    if (typeof rawId !== "string" || !rawId) continue;
    const validated = validateRetainedPublicEvent(raw);
    const bucket = factsById.get(rawId) ?? [];
    if (!validated) {
      factsById.set(rawId, [...bucket, null as unknown as PublicPresentationEvent]);
      continue;
    }
    factsById.set(rawId, [...bucket, validated]);
  }
  const factById = new Map<string, PublicPresentationEvent>();
  for (const [eventId, copies] of factsById) {
    if (!copies.length || copies.some((fact) => !fact)
      || copies.slice(1).some((fact) => !sameRelevantFact(copies[0], fact))) continue;
    factById.set(eventId, copies[0]);
  }
  const eligibleFresh = input.timeline.flatMap((event) => {
    if (!input.freshEventIds.has(event.id)) return [];
    const fact = factById.get(event.id);
    if (!fact) return [];
    const candidate = projectDrawResult(event, fact, input, factById, factsById);
    return candidate ? [candidate] : [];
  }).sort((left, right) => left.order - right.order);
  const candidate = eligibleFresh.at(-1);
  if (!candidate) return null;

  const newerIncompatible = input.timeline.some((event) => event.id !== candidate.eventId
    && input.freshEventIds.has(event.id) && Number.isSafeInteger(event.publicSequence)
    && (event.publicSequence as number) > candidate.order && isNewerIncompatiblePublicAction(event));
  if (newerIncompatible) return null;

  const sameOrderFacts = [...factById.values()].filter((fact) => fact.order === candidate.order);
  if (sameOrderFacts.length !== 1 || sameOrderFacts[0].eventId !== candidate.eventId) return null;
  return candidate;
}

export function samePublicDrawJourneyIdentity(left: PublicDrawJourney | null | undefined, right: PublicDrawJourney | null | undefined): boolean {
  return Boolean(left && right && left.scope.roomCode === right.scope.roomCode
    && left.scope.viewerId === right.scope.viewerId && left.scope.sessionEpoch === right.scope.sessionEpoch
    && left.scope.turnEpoch === right.scope.turnEpoch && left.eventId === right.eventId
    && left.rootEventId === right.rootEventId && left.recipientId === right.recipientId
    && left.order === right.order && left.amount === right.amount && left.kind === right.kind);
}

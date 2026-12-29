import type { CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { provenEntourageDecision } from "../../../../../game/entourage-presentation";
import { sharedResponseForPlayer, sharedResponsePriority } from "../../../../../game/shared-response-strategies";
import { SHARED_RESPONSE_WINDOW_MS } from "../../../../../game/shared-response-window";
import type { SharedResponseWindowPending } from "../../../../../game/pending";
import { CARD_KINDS } from "../../../../../game/model";

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function parse(value: string | null): unknown {
  try { return value === null ? null : JSON.parse(value); } catch { return undefined; }
}
function same(a: unknown, b: unknown) { return JSON.stringify(a) === JSON.stringify(b); }

/** A physical card must have one owner or location before a shared payment is lowered. */
export function canonicalWindowPhysicalZonesAreUnique(snapshot: CanonicalSnapshot) {
  const ids = new Set<string>();
  const add = (value: unknown) => {
    const card = object(value);
    if (!card || typeof card.id !== "string" || !card.id || ids.has(card.id)
      || !CARD_KINDS.includes(card.kind as typeof CARD_KINDS[number])
      || !["♥", "♦", "♣", "♠"].includes(String(card.suit))
      || !["A","2","3","4","5","6","7","8","9","10","J","Q","K"].includes(String(card.rank))) return false;
    ids.add(card.id);
    return true;
  };
  for (const raw of [snapshot.room.deck_json, snapshot.room.discard_json]) {
    const cards = raw === null ? [] : parse(raw);
    if (!Array.isArray(cards) || !cards.every(add)) return false;
  }
  for (const player of snapshot.players) {
    for (const raw of [player.hand_json, player.judgement_json]) {
      const cards = raw === null ? [] : parse(raw);
      if (!Array.isArray(cards) || !cards.every(add)) return false;
    }
    const equipment = player.equipment_json === null ? {} : object(parse(player.equipment_json));
    if (!equipment || Object.entries(equipment).some(([slot, card]) =>
      !["weapon", "armor", "offensiveHorse", "defensiveHorse"].includes(slot) || card !== null && !add(card))) return false;
  }
  return true;
}

/** Re-prove the persisted ordinary Attack and invocation; a window label alone grants no authority. */
export function readCanonicalEntourageWindow(snapshot: CanonicalSnapshot, value: unknown) {
  const { room, players, protocol } = snapshot;
  const w = object(value);
  const domain = object(w?.continuation);
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.write_protocol !== 1
    || room.status !== "playing" || !["response", "resolving"].includes(room.phase ?? "")
    || room.turn_seat === null || snapshot.work.length || snapshot.scheduler || snapshot.scratchCount
    || !judgementRosterIsHumanOrControlledTest(snapshot)
    || !w || w.kind !== "shared_response_window" || w.version !== 1 || domain?.mode !== "ENTOURAGE_DODGE"
    || typeof w.windowId !== "string" || !/^[0-9a-f-]{36}$/i.test(w.windowId)
    || !Number.isSafeInteger(w.openedAt) || (w.openedAt as number) < 0
    || w.deadline !== (w.openedAt as number) + SHARED_RESPONSE_WINDOW_MS || w.round !== 1
    || typeof w.requesterId !== "string" || w.targetId !== w.requesterId) return null;
  const requester = players.find(p => p.id === w.requesterId && p.alive === 1 && p.hero === "cao-cao" && p.role === "Lord");
  const response = object(domain.response);
  const attack = object(response?.continuation);
  const requirement = object(response?.requirement);
  if (!response?.causal || !same(w.causal, response.causal)) return null;
  const source = players.find(p => p.id === attack?.sourceId && p.alive === 1 && p.seat === room.turn_seat);
  if (!requester || !source || source.id === requester.id || response?.kind !== "response"
    || response.actorId !== requester.id || response.delegation !== undefined
    || requirement?.kind !== "dodge" || requirement.sourceId !== source.id || requirement.targetId !== requester.id
    || attack?.kind !== "attack" || attack.origin !== "card" || attack.targetId !== requester.id
    || attack.resumePlayerId !== source.id || attack.requiredDodgeCount !== 1
    || typeof attack.rootEventId !== "string" || typeof attack.sequenceStartCardId !== "string"
    || !Array.isArray(attack.damageCards) || attack.damageCards.length !== 1) return null;
  const priority = sharedResponsePriority([...players], requester.id, "ENTOURAGE_DODGE");
  if (!priority.length || !same(w.eligiblePlayerIds, priority) || !same(w.priorityPlayerIds, priority)) return null;
  const log = parse(room.log_json);
  const discard = parse(room.discard_json);
  if (!Array.isArray(log) || !log.every(entry => typeof entry === "string") || !Array.isArray(discard)) return null;
  const timeline: Record<string, unknown>[] = [];
  for (const entry of log as string[]) {
    const prefix = /^@(event|card|cards|history):/.exec(entry);
    if (!prefix) continue;
    const record = object(parse(entry.slice(prefix[0].length)));
    if (!record) return null;
    timeline.push({ ...record, type: prefix[1] === "history" ? "message" : prefix[1] === "event" ? "message" : prefix[1],
      ...(prefix[1] === "history" ? { presentation: false } : {}) });
  }
  const roots = timeline.filter(event => event.id === attack.rootEventId);
  const root = roots[0], card = object(root?.card), material = object(attack.damageCards[0]);
  const sameCard = (a: Record<string, unknown> | null, b: Record<string, unknown> | null) =>
    Boolean(a && b && ["id", "kind", "suit", "rank"].every(key => a[key] === b[key]));
  if (roots.length !== 1 || root?.type !== "card" || root.action !== "play" || root.player !== source.name
    || root.target !== requester.name || card?.kind !== "Attack" || card.id !== attack.sequenceStartCardId
    || !sameCard(card, material) || discard.filter(item => sameCard(object(item), card)).length !== 1) return null;
  const window = w as unknown as SharedResponseWindowPending;
  if (window.continuation.mode !== "ENTOURAGE_DODGE") return null;
  const helper = players.find(p => p.id === priority[0] && p.alive === 1);
  const decision = helper && sharedResponseForPlayer(window, { id: helper.id, hero: helper.hero, alive: true });
  const proof = decision && provenEntourageDecision(decision, parseCausalEnvelope(room.causal_envelope_json), timeline);
  if (!proof || proof.sourceId !== source.id || proof.requesterId !== requester.id
    || proof.rootEventId !== attack.rootEventId || proof.rootCardId !== card.id) return null;
  return { window, response: window.continuation.response, source, requester, priority, timeline };
}

/** H is frozen by the claim CAS. Check readiness at the actual claim time, not at a later retry. */
export function canonicalClaimMaterialIsCurrent(snapshot: CanonicalSnapshot, window: {
  openedAt: number; deadline: number; participantIds: string[]; rows: CanonicalSnapshot["submissions"];
}, leaseUntil: number, now: number, leaseMs: number) {
  const claimedAt = leaseUntil - leaseMs;
  if (!Number.isSafeInteger(claimedAt) || claimedAt < window.openedAt || claimedAt > now
    || window.deadline !== window.openedAt + SHARED_RESPONSE_WINDOW_MS
    || window.rows.some(row => row.created_at > claimedAt)) return false;
  return claimedAt >= window.deadline || window.participantIds.every(id => window.rows.some(row => row.player_id === id));
}

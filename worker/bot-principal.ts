import type { BotPolicy } from "../ai/decision-router";
import type { BotSchedulerDiagnosticContext } from "./bot-diagnostics";
import type { BotActionOutcome, BotActionOutcomeBase, BotCanonicalActionName, BotCommitProof } from "./bot-outcome";
import { createBotRuntimeCounters, type BotRuntimeCounters } from "./bot-runtime-counters";

const BOT_ACTION_CAPABILITY = Symbol("server-owned-bot-action");

export type BotActionPrincipalInput = {
  roomId: string;
  botId: string;
  actionRevision: string;
  decisionId: string;
  runtimeFence?: { runToken: string; roomLeaseToken: string; workLeaseToken: string };
  diagnostics?: BotSchedulerDiagnosticContext;
  mockPolicy?: BotPolicy;
  runtimeCounters?: BotRuntimeCounters;
};

export type BotActionPrincipal = BotActionPrincipalInput & {
  readonly [BOT_ACTION_CAPABILITY]: true;
};

/**
 * Private, in-process completion channel.  It is intentionally held in a
 * WeakMap rather than on the request body/principal so a public HTTP caller
 * cannot select compact mode or forge a completion proof.
 */
export type BotExecutionContext = {
  readonly correlation: BotActionOutcomeBase;
  readonly roomId: string;
  readonly roomCode: string;
  /** Opaque per-dispatch capability used only by nested in-process projections. */
  readonly projectionToken: string;
  outcome?: BotActionOutcome;
  commit?: BotCommitProof;
  canonicalAction?: BotCanonicalActionName;
  readonly diagnosticsDetailEnabled?: boolean;
  readonly runtimeCounters: BotRuntimeCounters;
  nestedCanonicalAction: boolean;
};

const EXECUTION_CONTEXTS = new WeakMap<object, BotExecutionContext>();

export function createBotActionPrincipal(input: BotActionPrincipalInput): BotActionPrincipal {
  const principal = {
    roomId: input.roomId,
    botId: input.botId,
    actionRevision: input.actionRevision,
    decisionId: input.decisionId,
    ...(input.runtimeFence ? { runtimeFence: input.runtimeFence } : {}),
    ...(input.diagnostics ? { diagnostics: input.diagnostics } : {}),
    ...(input.mockPolicy ? { mockPolicy: input.mockPolicy } : {}),
    [BOT_ACTION_CAPABILITY]: true as const,
  };
  return Object.freeze(principal) as BotActionPrincipal;
}

export function createBotExecutionContext(correlation: BotActionOutcomeBase, room: { roomId: string; roomCode: string },
  diagnosticsDetailEnabled = false, runtimeCounters?: BotRuntimeCounters): BotExecutionContext {
  return { correlation, roomId: room.roomId, roomCode: room.roomCode, projectionToken: crypto.randomUUID(),
    diagnosticsDetailEnabled, runtimeCounters: runtimeCounters ?? createBotRuntimeCounters(), nestedCanonicalAction: false };
}

/** Mark only an in-process nested canonical action; the flag is never request supplied. */
export async function withNestedCanonicalBotAction<T>(context: BotExecutionContext | null, action: () => Promise<T>): Promise<T> {
  if (!context || context.nestedCanonicalAction) return action();
  context.nestedCanonicalAction = true;
  try { return await action(); }
  finally { context.nestedCanonicalAction = false; }
}

export function attachBotExecutionContext(principal: BotActionPrincipal, context: BotExecutionContext) {
  EXECUTION_CONTEXTS.set(principal, context);
  return principal;
}

export function getBotExecutionContext(value: unknown): BotExecutionContext | null {
  return value && typeof value === "object" ? EXECUTION_CONTEXTS.get(value) ?? null : null;
}

export function isTrustedNestedBotCanonicalAction(value: unknown, input: { roomCode: string; action: string }) {
  if (!isBotActionPrincipal(value)) return false;
  const context = getBotExecutionContext(value);
  return Boolean(context?.nestedCanonicalAction && input.action === "choose_hero"
    && context.roomId === value.roomId && context.roomCode === input.roomCode
    && context.correlation.actorId === value.botId && context.correlation.decisionId === value.decisionId
    && context.correlation.actionRevision === value.actionRevision);
}

export function recordBotOutcome(context: BotExecutionContext, outcome: BotActionOutcome) {
  context.outcome = outcome;
}

export function recordBotCommit(context: BotExecutionContext, proof: BotCommitProof) {
  const { correlation } = context;
  if (proof.decisionId !== correlation.decisionId
    || proof.actorId !== correlation.actorId
    || proof.actionRevision !== correlation.actionRevision) return;
  // A terminal proof is the durable outcome of this dispatch.  Recovery and
  // nested continuation code may still report a later checkpoint/transition,
  // but that non-terminal proof must never downgrade the genuine terminal CAS.
  if (context.commit?.commitKind === "terminal") return;
  context.commit = proof;
}

export function isBotActionPrincipal(value: unknown): value is BotActionPrincipal {
  if (!value || typeof value !== "object") return false;
  const principal = value as Partial<BotActionPrincipal>;
  return principal[BOT_ACTION_CAPABILITY] === true
    && typeof principal.roomId === "string"
    && typeof principal.botId === "string"
    && typeof principal.actionRevision === "string"
    && typeof principal.decisionId === "string";
}

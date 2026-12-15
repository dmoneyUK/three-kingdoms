import { classifyRoomGetFailure, RoomGetError, type RoomGetFailure } from "../../game/room-poll-recovery";

export type RoomReadEntityTag = Readonly<{ weak: boolean; opaque: string }>;

export type IfNoneMatchParseResult =
  | Readonly<{ kind: "tags"; tags: readonly RoomReadEntityTag[] }>
  | Readonly<{ kind: "wildcard" }>
  | Readonly<{ kind: "invalid"; reason: "missing" | "empty" | "oversized" | "invalid-syntax" | "too-many-tags" }>;

export type NegotiatedReadHeaders =
  | Readonly<{ kind: "valid"; mode: "v1"; tag: RoomReadEntityTag; instance: string; serverNow: number }>
  | Readonly<{ kind: "invalid"; reason: "unreadable" | "not-advertised" | "partial" | "read-mode" | "etag" | "instance" | "server-time" }>;

const MAX_IF_NONE_MATCH_LENGTH = 4096;
const MAX_IF_NONE_MATCH_TAGS = 16;
const MAX_SCOPE_VALUE_LENGTH = 1024;
const MAX_OPAQUE_TAG_LENGTH = 4096;

type HeaderLookup = Pick<Headers, "get">;

function isEntityTagCharacter(code: number): boolean {
  return code === 0x21 || (code >= 0x23 && code <= 0x7e) || (code >= 0x80 && code <= 0xff);
}

function parseRequestEntityTag(value: string, start: number): { tag: RoomReadEntityTag; next: number } | null {
  let position = start;
  let weak = false;
  if (value.startsWith("W/", position)) {
    weak = true;
    position += 2;
  }
  if (value[position] !== '"') return null;
  position++;
  const opaqueStart = position;
  while (position < value.length && value[position] !== '"') {
    if (!isEntityTagCharacter(value.charCodeAt(position))) return null;
    position++;
  }
  if (position >= value.length) return null;
  const opaque = value.slice(opaqueStart, position);
  position++;
  if (opaque.length > MAX_OPAQUE_TAG_LENGTH) return null;
  return { tag: Object.freeze({ weak, opaque }), next: position };
}

/** Bounded structural parser for a request If-None-Match list. */
export function parseIfNoneMatch(value: string | null): IfNoneMatchParseResult {
  if (value === null) return { kind: "invalid", reason: "missing" };
  if (value.length > MAX_IF_NONE_MATCH_LENGTH) return { kind: "invalid", reason: "oversized" };
  if (value.length === 0) return { kind: "invalid", reason: "empty" };

  let position = 0;
  const skipOws = () => {
    while (value[position] === " " || value[position] === "\t") position++;
  };
  skipOws();
  if (value[position] === "*") {
    position++;
    skipOws();
    return position === value.length
      ? { kind: "wildcard" }
      : { kind: "invalid", reason: "invalid-syntax" };
  }

  const tags: RoomReadEntityTag[] = [];
  while (position < value.length) {
    skipOws();
    if (tags.length >= MAX_IF_NONE_MATCH_TAGS) return { kind: "invalid", reason: "too-many-tags" };
    const parsed = parseRequestEntityTag(value, position);
    if (!parsed) return { kind: "invalid", reason: "invalid-syntax" };
    tags.push(parsed.tag);
    position = parsed.next;
    skipOws();
    if (position === value.length) break;
    if (value[position] !== ",") return { kind: "invalid", reason: "invalid-syntax" };
    position++;
    skipOws();
    if (position === value.length || value[position] === "*") return { kind: "invalid", reason: "invalid-syntax" };
  }
  return tags.length > 0
    ? { kind: "tags", tags: Object.freeze(tags) }
    : { kind: "invalid", reason: "empty" };
}

/** Weak comparison uses only the opaque tag; wildcard is deliberately unusable for optimization. */
export function matchesIfNoneMatchTag(parsed: IfNoneMatchParseResult, tag: RoomReadEntityTag): boolean {
  return parsed.kind === "tags"
    && isValidTag(tag)
    && parsed.tags.some((candidate) => isValidTag(candidate) && sameEntityTag(candidate, tag));
}

function parseResponseTag(value: string | null): RoomReadEntityTag | null {
  if (value === null) return null;
  const match = /^W\/"(wtk1-[0-9a-f]{64})"$/.exec(value);
  return match ? Object.freeze({ weak: true, opaque: match[1] }) : null;
}

function parseInstance(value: string | null): string | null {
  return value !== null && value.length === 64 && /^[0-9a-f]+$/.test(value) ? value : null;
}

/** Parses only the inactive v1 response metadata; values are never logged or persisted. */
export function parseNegotiatedReadHeaders(headers: HeaderLookup): NegotiatedReadHeaders {
  let mode: string | null;
  let etag: string | null;
  let instance: string | null;
  let serverNow: string | null;
  try {
    mode = headers.get("X-WTK-Read-Mode");
    etag = headers.get("ETag");
    instance = headers.get("X-WTK-Room-Instance");
    serverNow = headers.get("X-WTK-Server-Now");
  } catch {
    return { kind: "invalid", reason: "unreadable" };
  }

  if (mode === null && etag === null && instance === null && serverNow === null) {
    return { kind: "invalid", reason: "not-advertised" };
  }
  if (mode !== "v1") return { kind: "invalid", reason: mode === null ? "partial" : "read-mode" };
  if (etag === null || instance === null || serverNow === null) return { kind: "invalid", reason: "partial" };

  const tag = parseResponseTag(etag);
  if (!tag) return { kind: "invalid", reason: "etag" };
  const parsedInstance = parseInstance(instance);
  if (!parsedInstance) return { kind: "invalid", reason: "instance" };
  if (!/^\d+$/.test(serverNow)) return { kind: "invalid", reason: "server-time" };
  const parsedServerNow = Number(serverNow);
  if (!Number.isSafeInteger(parsedServerNow) || parsedServerNow < 0) return { kind: "invalid", reason: "server-time" };

  return { kind: "valid", mode: "v1", tag, instance: parsedInstance, serverNow: parsedServerNow };
}

export type RoomReadScope = Readonly<{
  roomCode: string;
  effectiveViewerId: string;
  instance: string | null;
  epoch: number;
  generation: number;
  sessionIdentity: string;
}>;

export type AcceptedRoomReadBody = Readonly<{
  mode: "v1";
  tag: RoomReadEntityTag;
  instance: string;
  scope: RoomReadScope;
  body: object;
}>;

export type RoomReadBodyValidation =
  | Readonly<{ kind: "valid"; normalizedBody: object; roomCode: string; effectiveViewerId: string }>
  | Readonly<{ kind: "invalid"; reason: "not-normalized" | "room-mismatch" | "viewer-mismatch" | "invalid-body" }>;

export type NegotiatedRoomReadContext = Readonly<{
  captured: RoomReadScope;
  current: RoomReadScope | null;
  retired: boolean;
  activeWriteConflict: boolean;
  sentTag: RoomReadEntityTag | null;
  accepted: AcceptedRoomReadBody | null;
  fallbackAlreadyUsed: boolean;
  forceFresh: boolean;
  trace: boolean;
}>;

export type RoomReadResponseDecisionInput =
  | Readonly<{ kind: "legacy"; stage: "before-body" }>
  | Readonly<{ kind: "legacy"; stage: "after-body"; status: number; ok: boolean; bodyParsed: boolean; body?: unknown }>
  | Readonly<{ kind: "negotiated"; stage: "before-body"; status: number; ok: boolean; headers: NegotiatedReadHeaders; context: NegotiatedRoomReadContext }>
  | Readonly<{
    kind: "negotiated";
    stage: "after-body";
    status: number;
    ok: boolean;
    headers: NegotiatedReadHeaders;
    context: NegotiatedRoomReadContext;
    bodyParsed: boolean;
    body?: unknown;
    bodyValidation: RoomReadBodyValidation | null;
  }>;

export type RoomReadResponseDecision =
  | Readonly<{ kind: "read-body" }>
  | Readonly<{ kind: "legacy-body"; body: unknown }>
  | Readonly<{ kind: "legacy-error"; category: RoomGetFailure; status: number }>
  | Readonly<{ kind: "candidate-body"; body: object; mode: "v1"; tag: RoomReadEntityTag; instance: string; serverNow: number }>
  | Readonly<{ kind: "reuse-accepted-body"; body: object; mode: "v1"; tag: RoomReadEntityTag; instance: string; serverNow: number }>
  | Readonly<{ kind: "request-unconditional-fallback"; reason: string }>
  | Readonly<{ kind: "temporary-error"; status: number; reason: string }>
  | Readonly<{ kind: "ignore-stale" }>;

function isBoundedText(value: unknown, maxLength = MAX_SCOPE_VALUE_LENGTH): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x21 || code === 0x7f) return false;
  }
  return true;
}

function isValidInstance(value: unknown): value is string {
  return parseInstance(typeof value === "string" ? value : null) !== null;
}

function isValidTag(tag: RoomReadEntityTag | null): tag is RoomReadEntityTag {
  if (!tag || typeof tag.weak !== "boolean" || typeof tag.opaque !== "string" || tag.opaque.length === 0 || tag.opaque.length > MAX_OPAQUE_TAG_LENGTH) return false;
  for (let i = 0; i < tag.opaque.length; i++) if (!isEntityTagCharacter(tag.opaque.charCodeAt(i))) return false;
  return true;
}

function isValidScope(scope: RoomReadScope): boolean {
  return Boolean(scope
    && isBoundedText(scope.roomCode, 64)
    && isBoundedText(scope.effectiveViewerId)
    && (scope.instance === null || isValidInstance(scope.instance))
    && Number.isSafeInteger(scope.epoch) && scope.epoch >= 0
    && Number.isSafeInteger(scope.generation) && scope.generation >= 0
    && isBoundedText(scope.sessionIdentity));
}

function sameScope(left: RoomReadScope, right: RoomReadScope): boolean {
  return left.roomCode === right.roomCode
    && left.effectiveViewerId === right.effectiveViewerId
    && left.instance === right.instance
    && left.epoch === right.epoch
    && left.generation === right.generation
    && left.sessionIdentity === right.sessionIdentity;
}

function isCurrentScope(context: NegotiatedRoomReadContext): boolean {
  return !context.retired
    && !context.activeWriteConflict
    && context.current !== null
    && isValidScope(context.captured)
    && isValidScope(context.current)
    && sameScope(context.captured, context.current);
}

function sameEntityTag(left: RoomReadEntityTag, right: RoomReadEntityTag): boolean {
  return left.opaque === right.opaque;
}

function fallbackOrError(context: NegotiatedRoomReadContext, status: number, reason: string): RoomReadResponseDecision {
  return context.fallbackAlreadyUsed
    ? { kind: "temporary-error", status, reason }
    : { kind: "request-unconditional-fallback", reason };
}

function decideLegacy(input: Extract<RoomReadResponseDecisionInput, { kind: "legacy" }>): RoomReadResponseDecision {
  if (input.stage === "before-body") return { kind: "read-body" };
  if (!input.bodyParsed) return { kind: "legacy-error", category: "temporary", status: input.status };
  if (!input.ok) return { kind: "legacy-error", category: classifyRoomGetFailure(input.status, input.body), status: input.status };
  return { kind: "legacy-body", body: input.body };
}

function decideNegotiatedBeforeBody(input: Extract<RoomReadResponseDecisionInput, { kind: "negotiated"; stage: "before-body" }>): RoomReadResponseDecision {
  const { context, status, ok, headers } = input;
  if (!isCurrentScope(context)) return { kind: "ignore-stale" };
  if (!ok && headers.kind === "invalid" && headers.reason === "not-advertised") {
    if (status === 403) return { kind: "legacy-error", category: "invalid-session", status };
    if (status === 404) return { kind: "legacy-error", category: "missing-room", status };
  }
  if (status !== 304) return { kind: "read-body" };
  if (ok) return fallbackOrError(context, status, "invalid-not-modified-status");
  if (context.forceFresh || context.trace) return fallbackOrError(context, status, "fresh-read-required");
  if (headers.kind !== "valid") return fallbackOrError(context, status, `invalid-response-headers:${headers.reason}`);
  if (!isValidTag(context.sentTag)) return fallbackOrError(context, status, "missing-sent-tag");
  const accepted = context.accepted;
  if (!accepted || !accepted.body || typeof accepted.body !== "object" || Array.isArray(accepted.body)) {
    return fallbackOrError(context, status, "missing-accepted-body");
  }
  if (accepted.mode !== "v1" || !isValidTag(accepted.tag) || !isValidScope(accepted.scope)
    || !sameScope(accepted.scope, context.captured)) return fallbackOrError(context, status, "accepted-body-scope-mismatch");
  if (!context.captured.instance || accepted.instance !== headers.instance
    || context.captured.instance !== headers.instance) return fallbackOrError(context, status, "instance-mismatch");
  if (!sameEntityTag(headers.tag, context.sentTag) || !sameEntityTag(accepted.tag, context.sentTag)) {
    return fallbackOrError(context, status, "entity-tag-mismatch");
  }
  return {
    kind: "reuse-accepted-body",
    body: accepted.body,
    mode: headers.mode,
    tag: headers.tag,
    instance: headers.instance,
    serverNow: headers.serverNow,
  };
}

function decideNegotiatedAfterBody(input: Extract<RoomReadResponseDecisionInput, { kind: "negotiated"; stage: "after-body" }>): RoomReadResponseDecision {
  const { context, status, ok, headers, body, bodyParsed, bodyValidation } = input;
  if (!isCurrentScope(context)) return { kind: "ignore-stale" };
  if (status === 304) return { kind: "temporary-error", status, reason: "not-modified-must-be-decided-before-body" };
  if (!bodyParsed) {
    if (!ok) return { kind: "legacy-error", category: "temporary", status };
    return fallbackOrError(context, status, "unreadable-negotiated-body");
  }
  if (!ok) return { kind: "legacy-error", category: classifyRoomGetFailure(status, body), status };
  if (status !== 200) return fallbackOrError(context, status, "unexpected-success-status");
  if (headers.kind === "invalid" && headers.reason === "not-advertised") return { kind: "legacy-body", body };
  if (headers.kind !== "valid") return fallbackOrError(context, status, `invalid-response-headers:${headers.reason}`);
  if (bodyValidation?.kind !== "valid") return fallbackOrError(context, status, `invalid-body:${bodyValidation?.reason ?? "unvalidated"}`);
  if (!isValidText(bodyValidation.roomCode, 64) || bodyValidation.roomCode !== context.captured.roomCode) {
    return fallbackOrError(context, status, "room-mismatch");
  }
  if (!isBoundedText(bodyValidation.effectiveViewerId) || bodyValidation.effectiveViewerId !== context.captured.effectiveViewerId) {
    return fallbackOrError(context, status, "viewer-mismatch");
  }
  if (!bodyValidation.normalizedBody || typeof bodyValidation.normalizedBody !== "object" || Array.isArray(bodyValidation.normalizedBody)) {
    return fallbackOrError(context, status, "invalid-normalized-body");
  }
  if (context.captured.instance !== null && context.captured.instance !== headers.instance) {
    return fallbackOrError(context, status, "instance-mismatch");
  }
  return {
    kind: "candidate-body",
    body: bodyValidation.normalizedBody,
    mode: headers.mode,
    tag: headers.tag,
    instance: headers.instance,
    serverNow: headers.serverNow,
  };
}

function isValidText(value: unknown, maxLength: number): value is string {
  return isBoundedText(value, maxLength);
}

/** Pure response decision. In negotiated mode the caller supplies current/captured scope and validation facts. */
export function decideRoomReadResponse(input: RoomReadResponseDecisionInput): RoomReadResponseDecision {
  if (input.kind === "legacy") return decideLegacy(input);
  if (input.stage === "before-body") return decideNegotiatedBeforeBody(input);
  return decideNegotiatedAfterBody(input);
}

export type LegacyRoomReadResponseContext = Readonly<{ kind: "legacy" }>;
export type NegotiatedRoomReadResponseContext = Readonly<{
  kind: "negotiated";
  decision: NegotiatedRoomReadContext | (() => NegotiatedRoomReadContext);
  validateBody?: (body: unknown, serverNow: number) => RoomReadBodyValidation;
}>;
export type RoomReadResponseContext = LegacyRoomReadResponseContext | NegotiatedRoomReadResponseContext;

export type RoomReadResponseResult =
  | Readonly<{ kind: "legacy-body"; body: unknown }>
  | Readonly<{ kind: "legacy-error"; error: RoomGetError }>
  | Exclude<RoomReadResponseDecision, { kind: "read-body" | "legacy-error" }>;

export type LegacyRoomReadResponseResult =
  | Readonly<{ kind: "legacy-body"; body: unknown }>
  | Readonly<{ kind: "legacy-error"; error: RoomGetError }>;

function responseResult(decision: RoomReadResponseDecision): RoomReadResponseResult {
  if (decision.kind === "read-body") throw new Error("Room read body decision cannot escape the response adapter");
  if (decision.kind === "legacy-error") {
    return { kind: "legacy-error", error: new RoomGetError(decision.category, decision.status) };
  }
  return decision;
}

/** Thin body-reading adapter shared by legacy and explicitly opted-in reads. */
export async function interpretRoomReadResponse(response: Response, context: LegacyRoomReadResponseContext): Promise<LegacyRoomReadResponseResult>;
export async function interpretRoomReadResponse(response: Response, context: RoomReadResponseContext): Promise<RoomReadResponseResult>;
export async function interpretRoomReadResponse(response: Response, context: RoomReadResponseContext): Promise<RoomReadResponseResult> {
  if (context.kind === "legacy") {
    const beforeBody = decideRoomReadResponse({ kind: "legacy", stage: "before-body" });
    if (beforeBody.kind !== "read-body") return responseResult(beforeBody);
    let body: unknown;
    let bodyParsed = false;
    try {
      body = await response.json();
      bodyParsed = true;
    } catch {
      bodyParsed = false;
    }
    if (!bodyParsed) return responseResult(decideRoomReadResponse({ kind: "legacy", stage: "after-body", status: response.status, ok: false, bodyParsed, body }));
    return responseResult(decideRoomReadResponse({
      kind: "legacy",
      stage: "after-body",
      status: response.status,
      ok: response.ok,
      bodyParsed,
      body,
    }));
  }

  const status = response.status;
  const ok = response.ok;
  const headers = parseNegotiatedReadHeaders(response.headers);
  const currentDecision = () => typeof context.decision === "function" ? context.decision() : context.decision;
  const beforeBody = decideRoomReadResponse({ kind: "negotiated", stage: "before-body", status, ok, headers, context: currentDecision() });
  if (beforeBody.kind !== "read-body") return responseResult(beforeBody);

  let body: unknown;
  let bodyParsed = false;
  try {
    body = await response.json();
    bodyParsed = true;
  } catch {
    bodyParsed = false;
  }
  let bodyValidation: RoomReadBodyValidation | null = null;
  const decision = currentDecision();
  if (bodyParsed && status === 200 && ok && headers.kind === "valid" && isCurrentScope(decision)) {
    try {
      bodyValidation = context.validateBody?.(body, headers.serverNow) ?? { kind: "invalid", reason: "not-normalized" };
    } catch {
      bodyValidation = { kind: "invalid", reason: "not-normalized" };
    }
  }
  return responseResult(decideRoomReadResponse({
    kind: "negotiated",
    stage: "after-body",
    status,
    ok,
    headers,
    context: decision,
    bodyParsed,
    body,
    bodyValidation,
  }));
}

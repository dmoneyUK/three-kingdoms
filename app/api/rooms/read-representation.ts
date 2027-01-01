import { matchesIfNoneMatchTag, parseIfNoneMatch } from "../../room-session/room-read-response";
import { hasPrivateProofCandidate } from "./read-projection";
import type { ResolvedReadMetadata } from "./read-version";

// Serialize only JSON values, with the same omission/null rules used on the wire.
function canonicalJson(value: unknown, ancestors = new Set<object>()): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value !== "object" || ancestors.has(value)) throw new Error("Invalid room representation");
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new Error("Invalid room representation");
  }
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const items: string[] = [];
      for (let index = 0; index < value.length; index++) {
        items.push(value[index] === undefined ? "null" : canonicalJson(value[index], ancestors));
      }
      return `[${items.join(",")}]`;
    }
    const record = value as Record<string, unknown>;
    const fields: string[] = [];
    for (const key of Object.keys(record).sort()) {
      const item = record[key];
      if (item !== undefined) fields.push(`${JSON.stringify(key)}:${canonicalJson(item, ancestors)}`);
    }
    return `{${fields.join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}

async function digestComponents(components: readonly string[]): Promise<string> {
  const encoder = new TextEncoder();
  const encoded = components.map((component) => encoder.encode(component));
  let length = 0;
  for (const component of encoded) {
    if (component.byteLength > 0xffffffff) throw new Error("Invalid room representation");
    length += 4 + component.byteLength;
  }
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  for (const component of encoded) {
    view.setUint32(offset, component.byteLength, false);
    bytes.set(component, offset + 4);
    offset += 4 + component.byteLength;
  }
  const digest = await crypto.subtle.digest("SHA-256", bytes.buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A malformed log cannot prove that a timed private result is absent. */
export function hasRoomReadProofCandidate(log: string | null): boolean {
  if (log === null) return false;
  try {
    const entries: unknown = JSON.parse(log);
    return !Array.isArray(entries) || entries.some((entry) => typeof entry !== "string")
      || log.includes("canonicalPanFengDefeat")
      || hasPrivateProofCandidate(entries);
  } catch {
    return true;
  }
}

/** Build a v1 response only from the current authorized, visible projection. */
export async function createRoomReadRepresentation(
  request: Request,
  dto: Readonly<Record<string, unknown>>,
  metadata: ResolvedReadMetadata,
  proofCandidate: boolean,
  options: Readonly<{ forceFull?: boolean }> = {},
): Promise<Response> {
  const { serverNow, ...visible } = dto;
  if (!Number.isSafeInteger(serverNow) || (serverNow as number) < 0) throw new Error("Invalid room read time");
  const body = canonicalJson(visible);
  const instance = await digestComponents(["wtk-room-instance-v1", metadata.fence.roomUuid]);
  const grant = metadata.currentGrant;
  const grantTuple = JSON.stringify([grant.kind, grant.hostId, [...grant.controlledSeatIds].sort(), grant.viewerId, grant.visibilityClass]);
  const hash = await digestComponents([
    "wtk-room-etag-v1", instance, metadata.effectiveViewerId, grantTuple,
    metadata.projectionSchemaVersion, metadata.projectionMode, metadata.configVariant, body,
  ]);
  const tag = { weak: true, opaque: `wtk1-${hash}` } as const;
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-WTK-Read-Mode": "v1",
    "X-WTK-Server-Now": String(serverNow),
    "X-WTK-Room-Instance": instance,
    ETag: `W/"${tag.opaque}"`,
    Vary: "X-WTK-Read-Mode",
  });
  const matches = !options.forceFull && matchesIfNoneMatchTag(parseIfNoneMatch(request.headers.get("If-None-Match")), tag);
  const privateResult = dto.privateStealResult != null || dto.privateStealParticipantResult != null;
  return !proofCandidate && !privateResult && matches
    ? new Response(null, { status: 304, headers }) : new Response(body, { status: 200, headers });
}

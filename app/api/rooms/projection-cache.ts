export type ViewerCoreKey = Readonly<{
  roomUuid: string;
  protocol: number;
  projectionRevision: number;
  effectiveViewerId: string;
  visibilityScope: string;
  projectionSchemaVersion: string;
  projectionMode: string;
  configVariant: string;
}>;

export type ViewerCoreJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly ViewerCoreJsonValue[]
  | { readonly [key: string]: ViewerCoreJsonValue };

/** Opaque object identity. Tickets are valid only in the cache instance that created them. */
export type ViewerCoreTicket = object;

export type ViewerCoreCacheStats = Readonly<{
  slots: number;
  reservations: number;
  bytes: number;
}>;

export type ViewerCoreCacheOptions = Readonly<{
  maxSlots?: number;
  maxBytes?: number;
  maxReservations?: number;
}>;

type PreparedKey = Readonly<{
  familyKey: string;
  exactKey: string;
  revision: number;
  keyBytes: number;
}>;

type CacheSlot = {
  familyKey: string;
  exactKey: string;
  revision: number;
  ticket: ViewerCoreTicket;
  state: "reserved" | "complete";
  serializedValue: string | null;
  bytes: number;
  readonly keyBytes: number;
};

const MAX_SLOTS = 64;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_RESERVATIONS = 8;
const MAX_DIMENSION_BYTES = 1024;
const KEY_FIELDS = [
  "roomUuid",
  "protocol",
  "projectionRevision",
  "effectiveViewerId",
  "visibilityScope",
  "projectionSchemaVersion",
  "projectionMode",
  "configVariant",
] as const;

function serializedBytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function isWellFormedUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function isDimension(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && isWellFormedUnicode(value)
    && serializedBytes(value) <= MAX_DIMENSION_BYTES;
}

function prepareKey(value: unknown): PreparedKey | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== KEY_FIELDS.length || keys.some((key) => typeof key !== "string" || !KEY_FIELDS.includes(key as typeof KEY_FIELDS[number]))) return null;

    const dimensions = new Map<string, unknown>();
    for (const field of KEY_FIELDS) {
      const descriptor = Object.getOwnPropertyDescriptor(value, field);
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) return null;
      dimensions.set(field, descriptor.value);
    }

    const roomUuid = dimensions.get("roomUuid");
    const protocol = dimensions.get("protocol");
    const revision = dimensions.get("projectionRevision");
    const effectiveViewerId = dimensions.get("effectiveViewerId");
    const visibilityScope = dimensions.get("visibilityScope");
    const projectionSchemaVersion = dimensions.get("projectionSchemaVersion");
    const projectionMode = dimensions.get("projectionMode");
    const configVariant = dimensions.get("configVariant");

    if (!isDimension(roomUuid)
      || !Number.isSafeInteger(protocol) || (protocol as number) < 0
      || !Number.isSafeInteger(revision) || (revision as number) < 0
      || !isDimension(effectiveViewerId)
      || !isDimension(visibilityScope)
      || !isDimension(projectionSchemaVersion)
      || !isDimension(projectionMode)
      || !isDimension(configVariant)) return null;

    const exactKey = JSON.stringify([
      roomUuid,
      protocol,
      revision,
      effectiveViewerId,
      visibilityScope,
      projectionSchemaVersion,
      projectionMode,
      configVariant,
    ]);
    const familyKey = JSON.stringify([
      roomUuid,
      protocol,
      effectiveViewerId,
      visibilityScope,
      projectionSchemaVersion,
      projectionMode,
      configVariant,
    ]);
    if (!exactKey || !familyKey) return null;
    return Object.freeze({
      familyKey,
      exactKey,
      revision: revision as number,
      keyBytes: serializedBytes(exactKey) + serializedBytes(familyKey),
    });
  } catch {
    return null;
  }
}

type SnapshotResult = Readonly<{ valid: true; value: ViewerCoreJsonValue }> | Readonly<{ valid: false }>;

function snapshotJsonValue(value: unknown, ancestors: Set<object>): SnapshotResult {
  if (value === null || typeof value === "boolean") return { valid: true, value };
  if (typeof value === "string") return isWellFormedUnicode(value) ? { valid: true, value } : { valid: false };
  if (typeof value === "number") return Number.isFinite(value) ? { valid: true, value } : { valid: false };
  if (typeof value !== "object" || ancestors.has(value)) return { valid: false };

  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) return { valid: false };
      const ownKeys = Reflect.ownKeys(value);
      for (const key of ownKeys) {
        if (key === "length") continue;
        if (typeof key !== "string") return { valid: false };
        const index = Number(key);
        if (!Number.isSafeInteger(index) || index < 0 || index >= value.length || String(index) !== key) return { valid: false };
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) return { valid: false };
      }
      if (ownKeys.length !== value.length + 1) return { valid: false };
      ancestors.add(value);
      const snapshot = new Array(value.length);
      Object.setPrototypeOf(snapshot, null);
      for (let index = 0; index < value.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) {
          ancestors.delete(value);
          return { valid: false };
        }
        const child = snapshotJsonValue(descriptor.value, ancestors);
        if (!child.valid) {
          ancestors.delete(value);
          return { valid: false };
        }
        snapshot[index] = child.value;
      }
      ancestors.delete(value);
      return { valid: true, value: snapshot };
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return { valid: false };
    const ownKeys = Reflect.ownKeys(value);
    ancestors.add(value);
    const snapshot = Object.create(null) as Record<string, ViewerCoreJsonValue>;
    for (const key of ownKeys) {
      if (typeof key !== "string" || !isWellFormedUnicode(key)) {
        ancestors.delete(value);
        return { valid: false };
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) {
        ancestors.delete(value);
        return { valid: false };
      }
      const child = snapshotJsonValue(descriptor.value, ancestors);
      if (!child.valid) {
        ancestors.delete(value);
        return { valid: false };
      }
      Object.defineProperty(snapshot, key, {
        value: child.value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    ancestors.delete(value);
    return { valid: true, value: snapshot };
  } catch {
    ancestors.delete(value);
    return { valid: false };
  }
}

function serializeJsonValue(value: unknown): string | null {
  try {
    const snapshot = snapshotJsonValue(value, new Set());
    if (!snapshot.valid) return null;
    const serialized = JSON.stringify(snapshot.value);
    return typeof serialized === "string" ? serialized : null;
  } catch {
    return null;
  }
}

function boundedLimit(value: number | undefined, fallback: number, ceiling: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value <= 0 || value > ceiling) {
    throw new RangeError("ViewerCoreCache limits must be positive safe integers no larger than their defaults");
  }
  return value;
}

/**
 * Explicitly constructed pure in-memory cache core. Production routes and Workers do not instantiate it.
 * Values are serialized at admission; this class never retains caller-owned key or DTO references.
 */
export class ViewerCoreCache {
  private readonly slots = new Map<string, CacheSlot>();
  private readonly ticketSlots = new WeakMap<object, CacheSlot>();
  private readonly maxSlots: number;
  private readonly maxBytes: number;
  private readonly maxReservations: number;
  private reservations = 0;
  private bytes = 0;

  constructor(options: ViewerCoreCacheOptions = {}) {
    if (!options || typeof options !== "object" || Array.isArray(options)) {
      throw new RangeError("ViewerCoreCache limits must be a plain object");
    }
    try {
      const prototype = Object.getPrototypeOf(options);
      if (prototype !== Object.prototype && prototype !== null) throw new RangeError("ViewerCoreCache limits must be a plain object");
      for (const key of Reflect.ownKeys(options)) {
        if (typeof key !== "string" || (key !== "maxSlots" && key !== "maxBytes" && key !== "maxReservations")) {
          throw new RangeError("Unknown ViewerCoreCache limit");
        }
        const descriptor = Object.getOwnPropertyDescriptor(options, key);
        if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw new RangeError("ViewerCoreCache limits must be data properties");
      }
    } catch (error) {
      if (error instanceof RangeError) throw error;
      throw new RangeError("ViewerCoreCache limits must be a plain object");
    }
    this.maxSlots = boundedLimit(options.maxSlots, MAX_SLOTS, MAX_SLOTS);
    this.maxBytes = boundedLimit(options.maxBytes, MAX_BYTES, MAX_BYTES);
    this.maxReservations = boundedLimit(options.maxReservations, MAX_RESERVATIONS, MAX_RESERVATIONS);
  }

  get(key: ViewerCoreKey): string | null {
    const prepared = prepareKey(key);
    if (!prepared) return null;
    const slot = this.slots.get(prepared.familyKey);
    if (!slot || slot.revision !== prepared.revision || slot.exactKey !== prepared.exactKey || slot.state !== "complete") return null;
    this.touch(slot);
    return slot.serializedValue;
  }

  reserve(key: ViewerCoreKey): ViewerCoreTicket | null {
    const prepared = prepareKey(key);
    if (!prepared || prepared.keyBytes > this.maxBytes) return null;

    const current = this.slots.get(prepared.familyKey) ?? null;
    if (current && prepared.revision <= current.revision) return null;

    const retainedReservations = this.reservations - (current?.state === "reserved" ? 1 : 0);
    if (retainedReservations + 1 > this.maxReservations) return null;

    const projectedSlots = this.slots.size - (current ? 1 : 0) + 1;
    const projectedBytes = this.bytes - (current?.bytes ?? 0) + prepared.keyBytes;
    const evictions = this.planEvictions(current, projectedSlots, projectedBytes);
    if (!evictions) return null;

    if (current) this.removeSlot(current);
    for (const slot of evictions) this.removeSlot(slot);

    const ticket = Object.freeze({});
    const slot: CacheSlot = {
      familyKey: prepared.familyKey,
      exactKey: prepared.exactKey,
      revision: prepared.revision,
      ticket,
      state: "reserved",
      serializedValue: null,
      bytes: prepared.keyBytes,
      keyBytes: prepared.keyBytes,
    };
    this.slots.set(slot.familyKey, slot);
    this.ticketSlots.set(ticket, slot);
    this.reservations++;
    this.bytes += slot.bytes;
    return ticket;
  }

  publish(ticket: ViewerCoreTicket, value: ViewerCoreJsonValue): boolean {
    if (!ticket || typeof ticket !== "object") return false;
    const slot = this.ticketSlots.get(ticket);
    if (!slot || slot.ticket !== ticket || slot.state !== "reserved" || this.slots.get(slot.familyKey) !== slot) return false;

    const serializedValue = serializeJsonValue(value);
    if (this.slots.get(slot.familyKey) !== slot || this.ticketSlots.get(ticket) !== slot) return false;
    if (serializedValue === null) {
      this.removeSlot(slot);
      return false;
    }
    let valueBytes: number;
    try {
      valueBytes = serializedBytes(serializedValue);
    } catch {
      if (this.slots.get(slot.familyKey) === slot && this.ticketSlots.get(ticket) === slot) this.removeSlot(slot);
      return false;
    }
    if (slot.keyBytes + valueBytes > this.maxBytes) {
      this.removeSlot(slot);
      return false;
    }

    const evictions = this.planEvictions(slot, this.slots.size, this.bytes + valueBytes);
    if (!evictions) {
      this.removeSlot(slot);
      return false;
    }
    for (const other of evictions) this.removeSlot(other);

    if (this.slots.get(slot.familyKey) !== slot || this.ticketSlots.get(ticket) !== slot) return false;
    slot.state = "complete";
    slot.serializedValue = serializedValue;
    slot.bytes = slot.keyBytes + valueBytes;
    this.bytes += valueBytes;
    this.reservations--;
    this.ticketSlots.delete(ticket);
    return true;
  }

  abort(ticket: ViewerCoreTicket): void {
    if (!ticket || typeof ticket !== "object") return;
    const slot = this.ticketSlots.get(ticket);
    if (!slot || slot.ticket !== ticket || slot.state !== "reserved" || this.slots.get(slot.familyKey) !== slot) return;
    this.removeSlot(slot);
  }

  stats(): ViewerCoreCacheStats {
    return Object.freeze({ slots: this.slots.size, reservations: this.reservations, bytes: this.bytes });
  }

  private touch(slot: CacheSlot): void {
    this.slots.delete(slot.familyKey);
    this.slots.set(slot.familyKey, slot);
  }

  private removeSlot(slot: CacheSlot): void {
    if (this.slots.get(slot.familyKey) !== slot) return;
    this.slots.delete(slot.familyKey);
    this.bytes -= slot.bytes;
    if (slot.state === "reserved") {
      this.reservations--;
      this.ticketSlots.delete(slot.ticket);
    }
  }

  private planEvictions(excluded: CacheSlot | null, projectedSlots: number, projectedBytes: number): CacheSlot[] | null {
    if (projectedSlots <= this.maxSlots && projectedBytes <= this.maxBytes) return [];
    const evictions: CacheSlot[] = [];
    let slots = projectedSlots;
    let bytes = projectedBytes;
    for (const slot of this.slots.values()) {
      if (slot === excluded) continue;
      evictions.push(slot);
      slots--;
      bytes -= slot.bytes;
      if (slots <= this.maxSlots && bytes <= this.maxBytes) return evictions;
    }
    return slots <= this.maxSlots && bytes <= this.maxBytes ? evictions : null;
  }
}

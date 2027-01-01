/** Viewer-only proof of a Second Wind choice that restored an Oath window. */
type OathSecondWindBase = {
  semantics: "PROVEN";
  viewerId: string;
  paymentEventId: string;
  rootEventId: string;
  rootResolutionId: string;
  interactionId: string;
  frameId: string;
  triggerNoticeEventId: string;
  resultEventId: string;
  windowId: string;
  openedAt: number;
  deadline: number;
  turnEpoch: number;
  turnSeat: number;
};
export type PrivateOathSecondWindResult = OathSecondWindBase & (
  | { outcome: "draw"; transferEventId: string }
  | { outcome: "decline" | "empty"; transferEventId?: never }
);

export function parsePrivateOathSecondWindResult(value: unknown): PrivateOathSecondWindResult | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const p = value as Record<string, unknown>;
  const ids = ["viewerId", "paymentEventId", "rootEventId", "rootResolutionId", "interactionId", "frameId",
    "triggerNoticeEventId", "resultEventId", "windowId"] as const;
  const keys = ["semantics", ...ids, "openedAt", "deadline", "turnEpoch", "turnSeat", "outcome",
    ...(p.outcome === "draw" ? ["transferEventId"] : [])];
  if (Object.keys(p).length !== keys.length || keys.some(key => !Object.hasOwn(p, key))
    || p.semantics !== "PROVEN" || ids.some(key => typeof p[key] !== "string" || !p[key] || (p[key] as string).length > 128)
    || !["draw", "decline", "empty"].includes(String(p.outcome))
    || p.outcome === "draw" && (typeof p.transferEventId !== "string" || !p.transferEventId || p.transferEventId.length > 128)
    || !["openedAt", "deadline", "turnEpoch", "turnSeat"].every(key => Number.isSafeInteger(p[key]) && (p[key] as number) >= 0)
    || (p.deadline as number) - (p.openedAt as number) !== 8000
    || p.resultEventId === p.paymentEventId || p.resultEventId === p.triggerNoticeEventId
    || p.outcome === "draw" && [p.resultEventId, p.paymentEventId, p.triggerNoticeEventId].includes(p.transferEventId)) return null;
  return p as PrivateOathSecondWindResult;
}

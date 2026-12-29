/** Public proof of the physical Attack paid for a Borrowed Sword. */
export type BorrowedSwordAttackProvider = "card" | "guan_yu_red_card_attack" | "zhao_yun_dodge_as_attack" | "serpent_spear_attack";

export type PublicBorrowedSwordFollowUp = {
  semantics: "PROVEN";
  visibility: "PUBLIC";
  borrowedSwordEventId: string;
  borrowedSwordResolutionId: string;
  borrowedSwordCardId: string;
  attackEventId: string;
  attackResolutionId: string;
  borrowerId: string;
  holderId: string;
  forcedTargetId: string;
  providerId: BorrowedSwordAttackProvider;
  effectiveKind: "Attack";
  materials: readonly { cardId: string; ownerId: string; fromZone: "HAND"; toZone: "DISCARD" }[];
};

const providers: readonly string[] = ["card", "guan_yu_red_card_attack", "zhao_yun_dodge_as_attack", "serpent_spear_attack"];
const nonempty = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 160;
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

/** Copy only the public fields. The server additionally verifies the committed events and payment. */
export function parsePublicBorrowedSwordFollowUp(value: unknown): PublicBorrowedSwordFollowUp | null {
  const p = record(value);
  if (!p || p.semantics !== "PROVEN" || p.visibility !== "PUBLIC" || p.effectiveKind !== "Attack"
    || !nonempty(p.borrowedSwordEventId) || !nonempty(p.borrowedSwordResolutionId) || !nonempty(p.borrowedSwordCardId)
    || !nonempty(p.attackEventId) || !nonempty(p.attackResolutionId) || !nonempty(p.borrowerId)
    || !nonempty(p.holderId) || !nonempty(p.forcedTargetId) || p.borrowerId === p.holderId
    || p.holderId === p.forcedTargetId || p.borrowedSwordEventId === p.attackEventId
    || p.borrowedSwordResolutionId === p.attackResolutionId || typeof p.providerId !== "string"
    || !providers.includes(p.providerId) || !Array.isArray(p.materials)
    || p.materials.length !== (p.providerId === "serpent_spear_attack" ? 2 : 1)) return null;
  const materials: PublicBorrowedSwordFollowUp["materials"][number][] = [];
  for (const value of p.materials) {
    const m = record(value);
    if (!m || !nonempty(m.cardId) || m.ownerId !== p.holderId || m.fromZone !== "HAND" || m.toZone !== "DISCARD") return null;
    materials.push({ cardId: m.cardId, ownerId: p.holderId, fromZone: "HAND", toZone: "DISCARD" });
  }
  if (new Set(materials.map(m => m.cardId)).size !== materials.length || materials.some(m => m.cardId === p.borrowedSwordCardId)) return null;
  return { semantics: "PROVEN", visibility: "PUBLIC", borrowedSwordEventId: p.borrowedSwordEventId,
    borrowedSwordResolutionId: p.borrowedSwordResolutionId, borrowedSwordCardId: p.borrowedSwordCardId,
    attackEventId: p.attackEventId, attackResolutionId: p.attackResolutionId, borrowerId: p.borrowerId,
    holderId: p.holderId, forcedTargetId: p.forcedTargetId, providerId: p.providerId as BorrowedSwordAttackProvider,
    effectiveKind: "Attack", materials };
}

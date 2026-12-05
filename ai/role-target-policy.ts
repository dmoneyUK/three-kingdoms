import { publicTacticalTargetScore, targetTieRank, type TargetRanking, type TacticalTargetClass } from "./target-pressure";

export type RoleActionDisposition = "hostile" | "global_harm" | "delayed_harm" | "helpful" | "neutral" | "unknown";

export type RolePolicyContext = Readonly<{
  actorId: string;
  actorRole: string | null;
  /** The live Lord is public. No other player's role belongs in this context. */
  publicLordId: string | null;
  livingPlayerIds: readonly string[];
}>;

export type RoleActionIntent = Readonly<{
  disposition: RoleActionDisposition;
  targetIds?: readonly string[];
  /** The effect can hit every opponent or may later hit the Lord. */
  mayAffectLord?: boolean;
  /** A canonical continuation requires this action; it is not a voluntary play. */
  forced?: boolean;
  /** A continuation permits the acting player to choose a target. */
  targetDiscretion?: boolean;
  /** Comparable actions (same effective kind and cost) retain their normal order. */
  comparisonKey?: string;
  /** Narrow public-target heuristic for explicitly supported canonical action kinds. */
  tacticalTargetClass?: TacticalTargetClass;
}>;

export type RolePolicyDenialReason =
  | "loyalist_protect_lord"
  | "loyalist_aoe_endangers_lord"
  | "renegade_delay_lord"
  | "unknown_harm_requires_review"
  | "authority_gap_forced_harm";

export type RolePolicyAssessment = Readonly<{
  allowed: boolean;
  preference: 0 | 1;
  reason?: RolePolicyDenialReason | "rebel_prioritize_lord";
}>;

export function assessRoleAction(context: RolePolicyContext, intent: RoleActionIntent): RolePolicyAssessment {
  const lordAlive = Boolean(context.publicLordId && context.livingPlayerIds.includes(context.publicLordId));
  const targetsLord = Boolean(lordAlive && context.publicLordId && intent.targetIds?.includes(context.publicLordId));
  const canAffectLord = lordAlive && (intent.mayAffectLord === true || targetsLord);
  const hasHarmfulScope = intent.disposition === "hostile" || intent.disposition === "global_harm"
    || intent.disposition === "delayed_harm" || intent.disposition === "unknown";

  if (intent.forced && canAffectLord && hasHarmfulScope
    && (context.actorRole === "Loyalist" || context.actorRole === "Renegade" && context.livingPlayerIds.length > 2)) {
    return { allowed: false, preference: 0, reason: "authority_gap_forced_harm" };
  }

  if (lordAlive && context.actorRole === "Loyalist") {
    if (intent.disposition === "global_harm" || intent.disposition === "delayed_harm"
      || intent.mayAffectLord === true && intent.disposition !== "unknown") {
      return { allowed: false, preference: 0, reason: "loyalist_aoe_endangers_lord" };
    }
    if (targetsLord && intent.disposition === "hostile") {
      return { allowed: false, preference: 0, reason: "loyalist_protect_lord" };
    }
    if ((targetsLord || intent.mayAffectLord === true) && intent.disposition === "unknown") {
      return { allowed: false, preference: 0, reason: "unknown_harm_requires_review" };
    }
  }

  if (lordAlive && context.actorRole === "Renegade" && context.livingPlayerIds.length > 2) {
    if (intent.disposition === "global_harm" || intent.disposition === "delayed_harm"
      || intent.mayAffectLord === true && intent.disposition !== "unknown") {
      return { allowed: false, preference: 0, reason: "renegade_delay_lord" };
    }
    if (targetsLord && (intent.disposition === "hostile" || intent.disposition === "unknown")) {
      return { allowed: false, preference: 0,
        reason: intent.disposition === "unknown" ? "unknown_harm_requires_review" : "renegade_delay_lord" };
    }
    if (intent.mayAffectLord === true && intent.disposition === "unknown") {
      return { allowed: false, preference: 0, reason: "unknown_harm_requires_review" };
    }
  }

  const prefersLord = lordAlive && context.actorRole === "Rebel" && targetsLord && intent.disposition === "hostile";
  return prefersLord
    ? { allowed: true, preference: 1, reason: "rebel_prioritize_lord" }
    : { allowed: true, preference: 0 };
}

export function filterAndRankRoleActions<T>(
  context: RolePolicyContext,
  entries: readonly Readonly<{ value: T; intent: RoleActionIntent }>[],
  targeting?: TargetRanking,
): { allowed: T[]; rejected: Array<Readonly<{ value: T; reason: RolePolicyDenialReason }>> } {
  const allowedEntries: Array<{ value: T; intent: RoleActionIntent; preference: 0 | 1; groupKey: string }> = [];
  const rejected: Array<Readonly<{ value: T; reason: RolePolicyDenialReason }>> = [];
  const groups = new Map<string, { preferred: Array<typeof allowedEntries[number]>; ordinary: Array<typeof allowedEntries[number]> }>();

  for (const [index, entry] of entries.entries()) {
    const assessment = assessRoleAction(context, entry.intent);
    if (!assessment.allowed) {
      rejected.push({ value: entry.value, reason: assessment.reason ?? "unknown_harm_requires_review" });
      continue;
    }
    const groupKey = entry.intent.comparisonKey ?? `__role_policy_singleton_${index}`;
    const accepted = { ...entry, preference: assessment.preference, groupKey };
    allowedEntries.push(accepted);
    const group = groups.get(groupKey) ?? { preferred: [], ordinary: [] };
    (assessment.preference ? group.preferred : group.ordinary).push(accepted);
    groups.set(groupKey, group);
  }

  const rankTargets = (values: Array<typeof allowedEntries[number]>) => {
    if (!targeting || values.length < 2) return values;
    const byCount = new Map<number, Array<{ entry: typeof allowedEntries[number]; tactical: number; pressure: number; key: string; tie: number }>>();
    const targetCount = (intent: RoleActionIntent) => intent.disposition === "hostile" && (!intent.forced || intent.targetDiscretion)
      ? intent.targetIds?.length ?? 0 : 0;
    const scores = new Map<string, { pressure: number; tie: number }>();
    for (const entry of values) {
      const count = targetCount(entry.intent);
      if (!count) continue;
      const ids = [...new Set(entry.intent.targetIds)].sort();
      const key = JSON.stringify(ids);
      let score = scores.get(key);
      if (!score) {
        score = { pressure: ids.reduce((total, id) => total + (targeting.recentPressure.get(id) ?? 0), 0), tie: targetTieRank(targeting.seed, key) };
        scores.set(key, score);
      }
      const bucket = byCount.get(count) ?? [];
      bucket.push({ entry, key, tactical: 0, ...score });
      byCount.set(count, bucket);
    }
    for (const bucket of byCount.values()) {
      const firstClass = bucket[0]?.entry.intent.tacticalTargetClass;
      const sameSupportedClass = (firstClass === "damage" || firstClass === "card_removal")
        && bucket.every(({ entry }) => entry.intent.tacticalTargetClass === firstClass);
      const tacticalScores: Array<number | null> = [];
      if (sameSupportedClass && (firstClass === "damage" || firstClass === "card_removal")) {
        tacticalScores.push(...bucket.map(({ entry }) => publicTacticalTargetScore(
          entry.intent.targetIds ?? [], firstClass, targeting.publicTargetFacts,
        )));
      }
      const factsComplete = sameSupportedClass && tacticalScores.length === bucket.length
        && tacticalScores.every((value): value is number => value !== null);
      bucket.forEach((item, index) => { item.tactical = factsComplete ? tacticalScores[index] ?? 0 : 0; });
      // Arrays are consumed with pop() below, so sort worst-first and pop the best.
      bucket.sort((a, b) => a.tactical - b.tactical || b.pressure - a.pressure
        || b.tie - a.tie || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
    }
    return values.map((entry) => byCount.get(targetCount(entry.intent))?.pop()?.entry ?? entry);
  };
  const cursors = new Map<string, { values: Array<typeof allowedEntries[number]>; index: number }>();
  for (const [key, group] of groups) cursors.set(key, { values: [...rankTargets(group.preferred), ...rankTargets(group.ordinary)], index: 0 });
  const ordered = allowedEntries.map(({ groupKey }) => {
    const cursor = cursors.get(groupKey)!;
    return cursor.values[cursor.index++].value;
  });
  return { allowed: ordered, rejected };
}

import { BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP, runBotScheduler } from "./bot-driver";
import type { BotSchedulerDiagnosticContext, BotSchedulerOutcome } from "./bot-diagnostics";

type SchedulerDatabase = Pick<D1Database, "prepare">;

const MAX_POSTWRITE_SCHEDULER_PASSES = 3;

export type PostWriteBotScheduler = (
  db: SchedulerDatabase,
  options: { roomCode: string; maxStepsPerWakeup: number },
  diagnostics: BotSchedulerDiagnosticContext,
) => Promise<BotSchedulerOutcome>;

/**
 * Continue a room-scoped post-write wake through the existing bounded scheduler
 * allowance. Bot actions execute through the canonical route internally, so a
 * Bot commit does not create another Worker POST that could wake the next Bot
 * decision. Keeping the existing scheduler cap, room lease, revision/CAS and
 * action budget makes this a bounded continuation rather than a Cron recovery
 * loop or an unbounded waitUntil chain.
 */
export function runBoundedPostWriteBotScheduler(
  db: SchedulerDatabase,
  roomCode: string,
  diagnostics: BotSchedulerDiagnosticContext,
  scheduler: PostWriteBotScheduler = runBotScheduler,
): Promise<BotSchedulerOutcome> {
  return (async () => {
    const total: BotSchedulerOutcome = {
      roomsConsidered: 0,
      roomsLocked: 0,
      steps: 0,
      consumed: 0,
      unsupported: 0,
      stale: 0,
      failed: 0,
      retries: 0,
    };
    for (let pass = 0; pass < MAX_POSTWRITE_SCHEDULER_PASSES; pass += 1) {
      const outcome = await scheduler(db, { roomCode, maxStepsPerWakeup: BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP }, diagnostics);
      for (const key of Object.keys(total) as (keyof BotSchedulerOutcome)[]) total[key] += outcome[key];
      // A zero-step wake proves that the room is waiting for a human, terminal,
      // stale, or otherwise not currently eligible. A non-zero wake may have
      // exposed the next Bot-owned revision, so continue room-scoped delivery
      // up to this fixed cap without invoking Cron or sleeping in the Worker.
      if (outcome.steps === 0) break;
    }
    return total;
  })();
}

import { BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP, runBotScheduler } from "./bot-driver";
import type { BotSchedulerDiagnosticContext, BotSchedulerOutcome } from "./bot-diagnostics";

type SchedulerDatabase = Pick<D1Database, "prepare">;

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
  return scheduler(db, { roomCode, maxStepsPerWakeup: BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP }, diagnostics);
}

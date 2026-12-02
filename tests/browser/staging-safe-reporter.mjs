// The Staging smoke deliberately uses a summary-only reporter. Playwright's
// default error formatter may include a full request URL, POST body or stack;
// this reporter emits only categorical fields. It never serializes an error
// message, stack, URL, request body, headers, cookies or free-form assertion.
const SAFE_PROGRESS_FAILURE = /^staging_bot_progress_failure\s+code=([A-Za-z0-9_-]+)\s+phase=([A-Za-z0-9._~-]+)\s+status=([A-Za-z0-9._~-]+)\s+revision=([A-Za-z0-9._~-]+)\s+turnSeat=([A-Za-z0-9._~-]+)\s+actorSeat=([A-Za-z0-9._~-]+)\s+pending=([A-Za-z0-9._~-]+)\s+elapsedMs=(\d+)\s+label=([A-Za-z0-9._~-]+)$/;

export function summarizeSafeError(error) {
  const message = typeof error?.message === "string" ? error.message : "";
  const match = message.match(SAFE_PROGRESS_FAILURE);
  if (!match) return null;
  const [, code, phase, status, revision, turnSeat, actorSeat, pending, elapsedMs, label] = match;
  return `code=${code} phase=${phase} status=${status} revision=${revision} turnSeat=${turnSeat} actorSeat=${actorSeat} pending=${pending} elapsedMs=${elapsedMs} label=${label}`;
}

export default class StagingSafeReporter {
  constructor() {
    this.canary = process.env.STAGING_ARTIFACT_CANARY ?? "";
  }

  write(line) {
    if (this.canary && line.includes(this.canary)) throw new Error("staging reporter credential canary escaped");
    process.stdout.write(line);
  }

  onBegin(_config, suite) {
    this.total = suite.allTests().length;
    this.completed = 0;
  }

  onTestEnd(test, result) {
    this.completed += 1;
    const outcome = result.status === "passed" ? "passed" : result.status;
    const safeTitle = `test_${this.completed}`;
    const errorCount = Array.isArray(result.errors) ? result.errors.length : 0;
    const diagnostic = errorCount === 1 ? summarizeSafeError(result.errors[0]) : null;
    this.write(`[staging-safe] ${outcome} ${safeTitle} errors=${errorCount}${diagnostic ? ` ${diagnostic}` : ""}\n`);
  }

  onEnd(result) {
    const safeStatus = ["passed", "failed", "timedout", "interrupted"].includes(result.status) ? result.status : "unknown";
    this.write(`[staging-safe] ${safeStatus} ${this.completed}/${this.total ?? this.completed} ${safeStatus}\n`);
  }
}

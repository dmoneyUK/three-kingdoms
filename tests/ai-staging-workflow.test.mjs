import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");

test("feature Staging uses the public fixed target without run-bound access grants", () => {
  assert.doesNotMatch(workflow, /STAGING_AUTHORIZED_|STAGING_AUTHORIZATION_EXPIRES|STAGING_HISTORICAL_CREDENTIAL_DISPOSITION|STAGING_CONTROLLED_ACCESS|STAGING_ACCESS_|ai-staging-lifecycle|prepare-ai-staging-access/);
  assert.match(workflow, /STAGING_DEPLOY_TAG: aip-staging-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}-\$\{\{ github\.sha \}\}/);
  assert.match(workflow, /verify-ai-staging-deployment\.mjs/);
  assert.equal((workflow.match(/node scripts\/run-ai-staging-hosted-smoke\.mjs/g) ?? []).length, 1,
    "D86 requires one bounded normal-paced Staging Hosted run per material delivery");
  assert.doesNotMatch(workflow, /STAGING_EVIDENCE_RUN|four-Bot smoke [12] of 2/);
  assert.doesNotMatch(workflow, /four-bot-headless-integration\.mjs --run/);
  assert.doesNotMatch(workflow, /four-bot-headless-integration\.mjs --full-match/);
  assert.doesNotMatch(workflow, /staging-room-reconnect\.spec\.mjs|playwright test --config tests\/browser\/staging-playwright/);
  assert.doesNotMatch(workflow, /__test\/run-bot-scheduler|cdn-cgi\/local\/scheduled/);
  assert.doesNotMatch(workflow, /Contain Staging|post-closure|S1 |S2 |manual grant|environment:\n\s+name: ai-staging/);
  assert.match(workflow, /d1 migrations apply three-kingdoms-ai-staging-db --remote/);
  assert.match(workflow, /d1 migrations list three-kingdoms-ai-staging-db --remote/);
  assert.match(workflow, /refs\/heads\/feature\/smart-bot-player/);
});
test("keeps the Production deployment predicate and migration path unchanged", () => {
  assert.match(workflow, /github\.ref == 'refs\/heads\/main' \|\| github\.ref == 'refs\/heads\/ux-v2'/);
  assert.match(workflow, /d1 migrations apply three-kingdoms-db --remote/);
});

test("Hosted timing evidence is filtered to the one immutable smoke-room UUID", async () => {
  const script = await readFile(new URL("../scripts/run-ai-staging-hosted-smoke.mjs", import.meta.url), "utf8");
  assert.match(script, /smokeResult\.roomId !== smokeRoomId/);
  assert.match(script, /summarizeBotRuntimeTimings\(events, \{ roomId: smokeRoomId \}\)/);
  assert.match(script, /selection\.successorScheduleMs === null \|\| selection\.doCompletionMs === null/,
    "Hosted evidence requires each measured Hero choice to reach a successor obligation and Durable Object completion");
  assert.match(script, /summarizeBotRuntimeTimings\(events, \{ roomId: smokeCapture\.roomId \}\)/,
    "failure artifacts also retain the exact room scope");
  assert.match(script, /summarizeBotRuntimeTimings\(\[\]\)/,
    "an absent smoke room never serializes unrelated Staging room timings");
  assert.match(script, /postSetupStartToPlayingMs/,
    "the sanitized Staging report exposes the same-origin start-response-to-Playing interval");
  assert.match(script, /const timingPath = `\$\{evidenceDir\}\/bot-runtime-timing-summary\.json`;/,
    "the single Hosted run writes its room-scoped summary to the stable sanitized evidence path");
  assert.doesNotMatch(script, /STAGING_EVIDENCE_RUN|smokeRun\s*=/,
    "the single-run evidence format has no run-number selector or numbered artifact field");
});

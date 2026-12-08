import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const callerPath = fileURLToPath(new URL("../.github/workflows/staging-ci.yml", import.meta.url));
const caller = await readFile(callerPath, "utf8");
const reusableWorkflow = await readFile(new URL("../.github/workflows/staging-ci-reusable.yml", import.meta.url), "utf8");
const mainWorkflow = await readFile(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
const smokeScript = await readFile(new URL("../scripts/run-ai-staging-hosted-smoke.mjs", import.meta.url), "utf8");

test("UX3 Staging CI caller pins one immutable reusable workflow without inline deploy steps", () => {
  assert.match(caller, /^name: Staging CI$/m);
  assert.match(caller, /push:[\s\S]*branches: \[feature\/smart-bot-player, ux3\]/);
  assert.match(caller, /pull_request:[\s\S]*branches: \[main\]/);
  assert.match(caller, /uses: dmoneyUK\/three-kingdoms\/\.github\/workflows\/staging-ci-reusable\.yml@e42139d250572a1c28540a31e7e8a7472954afaf/);
  assert.equal((caller.match(/^\s+uses:/gm) ?? []).length, 1);
  assert.match(caller, /^\s+secrets:\s+inherit\s*$/m);
  assert.doesNotMatch(caller, /^\s+(?:run|with):|CLOUDFLARE|WRANGLER|STAGING_URL|hosted|smoke|room|cleanup|migration/im);
});

test("UX3 Shared Staging keeps the deployment lock and version checks without reading room state", () => {
  assert.match(reusableWorkflow, /group: cloudflare-deploy-refs\/heads\/feature\/smart-bot-player/);
  assert.match(reusableWorkflow, /queue: max/);
  assert.match(reusableWorkflow, /capture-baseline/);
  assert.match(reusableWorkflow, /assert-baseline/);
  assert.match(reusableWorkflow, /verify-published/);
  assert.match(reusableWorkflow, /verify-final/);
  assert.match(reusableWorkflow, /\/api\/health/);
  assert.doesNotMatch(reusableWorkflow, /active-room|active_room_count|verify-room-safety|SELECT[^\n]*FROM rooms/i);
});

test("the inherited Main workflow keeps its existing required checks and Production migration gate", () => {
  assert.match(mainWorkflow, /npm run lint[\s\S]*npm run build[\s\S]*npm run test:fast/);
  assert.match(mainWorkflow, /name: API tests[\s\S]*npm run build[\s\S]*npm run test:api/);
  assert.match(mainWorkflow, /name: Browser startup[\s\S]*npm run build[\s\S]*npm run test:browser:smoke/);
  assert.match(mainWorkflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(mainWorkflow, /d1 migrations apply three-kingdoms-db --remote/);
});

test("the retained hosted smoke helper is not an automated workflow step or performance benchmark", () => {
  assert.doesNotMatch(caller, /run-ai-staging-hosted-smoke|close-ai-staging-smoke-room|initialize-ai-staging-hosted-smoke-evidence/);
  assert.doesNotMatch(smokeScript, /wrangler tail|bot-runtime-timing|summarizeBotRuntimeTimings|\bP95\b|\bCPU\b/);
  assert.match(smokeScript, /normal Staging Bot game smoke/i);
  assert.match(smokeScript, /180_000/);
});

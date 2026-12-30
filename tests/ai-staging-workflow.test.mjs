import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const caller = await readFile(new URL("../.github/workflows/staging-ci.yml", import.meta.url), "utf8");
const mainWorkflow = await readFile(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");

test("both development branches use one moving Shared Staging workflow ref", () => {
  assert.match(caller, /^name: Staging CI$/m);
  assert.match(caller, /push:[\s\S]*branches: \[feature\/smart-bot-player, ux3\]/);
  assert.doesNotMatch(caller, /^\s+pull_request:/m);
  assert.match(caller, /uses: dmoneyUK\/three-kingdoms\/\.github\/workflows\/staging-ci-reusable\.yml@main/);
  assert.doesNotMatch(caller, /staging-ci-reusable\.yml@[0-9a-f]{40}/);
  assert.equal((caller.match(/^\s+uses:/gm) ?? []).length, 1);
  assert.match(caller, /^\s+secrets:\s+inherit\s*$/m);
  assert.doesNotMatch(caller, /^\s+(?:run|with):|CLOUDFLARE|WRANGLER|STAGING_URL|hosted|smoke|room|cleanup|migration/im);
});

test("the Shared Staging caller does not run hosted game or room lifecycle steps", () => {
  for (const legacyStep of [
    "run-ai-staging-hosted-smoke.mjs",
    "initialize-ai-staging-hosted-smoke-evidence.mjs",
    "close-ai-staging-smoke-room.mjs",
    "STAGING_PRIVATE_ROOM_CONTEXT",
  ]) {
    assert.equal(caller.includes(legacyStep), false, "Staging caller must not include " + legacyStep);
  }
  assert.doesNotMatch(caller, /Hosted Game Smoke|smoke room|room cleanup|normal idle expiry/i);
});

test("the inherited Main workflow keeps its required checks and Production migration gate", () => {
  assert.match(mainWorkflow, /npm run lint[\s\S]*npm run build[\s\S]*npm run test:fast/);
  assert.match(mainWorkflow, /api-legacy:[\s\S]*?npm run build[\s\S]*?npm run test:api -- --legacy[\s\S]*?api-runtime:[\s\S]*?npm run build[\s\S]*?npm run test:api -- --runtime[\s\S]*?name: API tests\n    needs: \[api-legacy, api-runtime\]/);
  assert.match(mainWorkflow, /name: Browser startup[\s\S]*npm run build[\s\S]*npm run test:browser:smoke/);
  assert.match(mainWorkflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(mainWorkflow, /d1 migrations apply three-kingdoms-db --remote/);
});

test("common workflow event routing has exactly one validation path", () => {
  assert.equal((mainWorkflow.match(/branches: \[main, ux-v2\]/g) ?? []).length, 2);
  assert.doesNotMatch(mainWorkflow, /deploy-staging:|feature\/smart-bot-player|run-ai-staging-hosted-smoke|close-ai-staging-smoke-room/);
  assert.match(mainWorkflow, /group: cloudflare-deploy-\$\{\{ github\.ref \}\}[\s\S]*queue: max/);
  assert.match(mainWorkflow, /needs: \[lint-fast, api, browser-smoke\]/);
  assert.match(mainWorkflow, /github\.event_name == 'push' && \(github\.ref == 'refs\/heads\/main' \|\| github\.ref == 'refs\/heads\/ux-v2'\)/);
  assert.match(mainWorkflow, /npm run db:generate[\s\S]*d1 migrations apply three-kingdoms-db --remote[\s\S]*npm run build[\s\S]*cloudflare\/wrangler-action@v4[\s\S]*\/api\/health/);
  assert.match(caller, /paths-ignore:\s*\n\s+- "\*\*\/\*\.md"/);
  assert.doesNotMatch(caller, /^\s+(?:workflow_dispatch|workflow_run|pull_request_target):/m);
});

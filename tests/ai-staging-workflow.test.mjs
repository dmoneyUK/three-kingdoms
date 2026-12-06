import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
const smokeScript = await readFile(new URL("../scripts/run-ai-staging-hosted-smoke.mjs", import.meta.url), "utf8");

test("the AI branch runs the same public CI checks as Main", () => {
  assert.match(workflow, /branches: \[main, ux-v2, feature\/smart-bot-player\]/);
  assert.match(workflow, /npm run lint[\s\S]*npm run build[\s\S]*npm run test:fast/);
  assert.match(workflow, /name: API tests[\s\S]*npm run build[\s\S]*npm run test:api/);
  assert.match(workflow, /name: Browser startup[\s\S]*npm run build[\s\S]*npm run test:browser:smoke/);
  assert.match(workflow, /group: cloudflare-deploy-\$\{\{ github\.ref \}\}[\s\S]*queue: max/);
});

test("only the AI feature push deploys Staging and Production keeps its original release gate", () => {
  const staging = workflow.slice(workflow.indexOf("  deploy-staging:"), workflow.indexOf("\n  deploy:"));
  assert.match(staging, /needs: \[lint-fast, api, browser-smoke\]/);
  assert.match(staging, /github\.event_name == 'push' && github\.ref == 'refs\/heads\/feature\/smart-bot-player'/);
  assert.match(staging, /timeout-minutes: 20/);
  assert.match(staging, /STAGING_WRANGLER_CONFIG: dist\/server\/wrangler\.json/);
  assert.match(staging, /verify-ai-staging-config\.mjs/);
  assert.match(staging, /rebuild-ai-staging-d1\.mjs --verify-canonical-prefix "\$STAGING_WRANGLER_CONFIG"[\s\S]*d1 migrations apply three-kingdoms-ai-staging-db --remote --config "\$STAGING_WRANGLER_CONFIG"[\s\S]*rebuild-ai-staging-d1\.mjs --verify-canonical "\$STAGING_WRANGLER_CONFIG"/);
  assert.doesNotMatch(staging, /--reset-if-legacy|--file|DELETE FROM|DROP TABLE/);
  assert.match(staging, /d1 migrations apply three-kingdoms-ai-staging-db --remote --config "\$STAGING_WRANGLER_CONFIG"/);
  assert.match(staging, /rebuild-ai-staging-d1\.mjs --verify-canonical "\$STAGING_WRANGLER_CONFIG"/);
  assert.doesNotMatch(staging, /prepare-ai-staging-config\.mjs/);
  assert.match(staging, /node scripts\/run-ai-staging-hosted-smoke\.mjs/);
  assert.match(staging, /Initialize sanitized Hosted smoke evidence before room creation[\s\S]*initialize-ai-staging-hosted-smoke-evidence\.mjs[\s\S]*Verify public Staging health/);
  assert.match(staging, /node scripts\/close-ai-staging-smoke-room\.mjs/);
  assert.match(staging, /Close the verified Staging game after normal idle expiry\s+if: always\(\)/);
  assert.match(staging, /STAGING_PRIVATE_ROOM_CONTEXT:\s+\$\{\{ runner\.temp \}\}\/ai-staging-room-context\.json/);
  const artifactStep = staging.slice(staging.indexOf("name: Upload Staging deployment and gameplay evidence"));
  assert.doesNotMatch(artifactStep, /runner\.temp|ai-staging-room-context/);
  assert.match(staging, /\.wrangler\/ai-staging\//);
  const jobEnvironment = staging.slice(0, staging.indexOf("    steps:"));
  assert.doesNotMatch(jobEnvironment, /runner\.temp/, "runner.temp is only available in step-level expressions");
  assert.equal((staging.match(/STAGING_PRIVATE_ROOM_CONTEXT:\s+\$\{\{ runner\.temp \}\}\/ai-staging-room-context\.json/g) ?? []).length, 2);
  assert.doesNotMatch(staging, /d1 migrations apply three-kingdoms-db/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main' \|\| github\.ref == 'refs\/heads\/ux-v2'/);
  assert.match(workflow, /d1 migrations apply three-kingdoms-db --remote/);
});

test("hosted smoke exercises an ordinary mixed game without Test Mode or performance sampling", () => {
  assert.match(workflow, /ordinary human plus three-Bot game smoke/);
  assert.doesNotMatch(workflow, /four-bot-headless-integration\.mjs --run/);
  assert.doesNotMatch(workflow, /four-bot-headless-integration\.mjs --full-match/);
  assert.doesNotMatch(workflow, /staging-room-reconnect\.spec\.mjs|playwright test --config tests\/browser\/staging-playwright/);
  assert.doesNotMatch(workflow, /__test\/run-bot-scheduler|cdn-cgi\/local\/scheduled/);
  assert.doesNotMatch(smokeScript, /wrangler tail|bot-runtime-timing|summarizeBotRuntimeTimings|\bP95\b|\bCPU\b/);
  assert.match(smokeScript, /normal Staging Bot game smoke/i);
  assert.match(smokeScript, /180_000/);
  assert.match(smokeScript, /Staging evidence/);
});

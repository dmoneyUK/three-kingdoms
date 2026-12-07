import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const aiCallerPath = fileURLToPath(new URL("../.github/workflows/ai-staging.yml", import.meta.url));
const uxCallerPath = fileURLToPath(new URL("../.github/workflows/ux3-ci.yml", import.meta.url));
const callers = [aiCallerPath, uxCallerPath].filter(existsSync);
assert.equal(callers.length, 1, "a development checkout must contain exactly one Shared Staging caller");
const callerPath = callers[0];
const branch = callerPath === aiCallerPath ? "feature/smart-bot-player" : "ux3";
const caller = await readFile(callerPath, "utf8");
const mainWorkflow = await readFile(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
const smokeScript = await readFile(new URL("../scripts/run-ai-staging-hosted-smoke.mjs", import.meta.url), "utf8");

test("the development branch delegates the same CI and Staging policy to one immutable reusable workflow", () => {
  assert.match(caller, new RegExp(`push:[\\s\\S]*branches: \\[${branch}\\]`));
  assert.match(caller, /pull_request:[\s\S]*branches: \[main\]/);
  assert.match(caller, /uses: dmoneyUK\/three-kingdoms\/\.github\/workflows\/shared-staging-reusable\.yml@5bb65e79da875ee24129fefc240cd0e7b762a107/);
  assert.equal((caller.match(/^\s+uses:/gm) ?? []).length, 1);
  assert.doesNotMatch(caller, /^\s+(?:run|with|secrets):|CLOUDFLARE|WRANGLER|STAGING_URL|hosted|smoke|room|cleanup|migration/im);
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

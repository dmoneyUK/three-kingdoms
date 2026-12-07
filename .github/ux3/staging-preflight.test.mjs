import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const WORKFLOW_PATH = fileURLToPath(new URL("../workflows/staging-ci.yml", import.meta.url));

test("both development branches use the same Staging CI caller", () => {
  const workflow = readFileSync(WORKFLOW_PATH, "utf8");
  assert.match(workflow, /^name: Staging CI$/m);
  assert.match(workflow, /push:[\s\S]*branches: \[feature\/smart-bot-player, ux3\]/);
  assert.match(workflow, /pull_request:[\s\S]*branches: \[main\]/);
  assert.match(workflow, /uses: dmoneyUK\/three-kingdoms\/\.github\/workflows\/staging-ci-reusable\.yml@703cf4c8432633865f28226733c033b229578fc0/);
  assert.equal((workflow.match(/^\s+uses:/gm) ?? []).length, 1);
  assert.doesNotMatch(workflow, /^\s+(?:run|with|secrets):|CLOUDFLARE|WRANGLER|STAGING_URL|hosted|smoke|room|cleanup|migration|baseline/im);
});

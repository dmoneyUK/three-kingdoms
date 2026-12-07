import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const WORKFLOW_PATH = fileURLToPath(new URL("../workflows/ux3-ci.yml", import.meta.url));

test("UX3 delegates its local checks and Staging publish to the pinned shared workflow", () => {
  const workflow = readFileSync(WORKFLOW_PATH, "utf8");
  assert.match(workflow, /push:[\s\S]*branches: \[ux3\]/);
  assert.match(workflow, /pull_request:[\s\S]*branches: \[main\]/);
  assert.match(workflow, /uses: dmoneyUK\/three-kingdoms\/\.github\/workflows\/shared-staging-reusable\.yml@[0-9a-f]{40}/);
  assert.equal((workflow.match(/^\s+uses:/gm) ?? []).length, 1);
  assert.doesNotMatch(workflow, /^\s+(?:run|with|secrets):|CLOUDFLARE|WRANGLER|STAGING_URL|hosted|smoke|room|cleanup|migration|baseline/im);
});

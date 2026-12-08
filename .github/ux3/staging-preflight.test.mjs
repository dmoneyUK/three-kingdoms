import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const WORKFLOW_PATH = fileURLToPath(new URL("../workflows/staging-ci.yml", import.meta.url));
const REUSABLE_WORKFLOW_PATH = fileURLToPath(new URL("../workflows/staging-ci-reusable.yml", import.meta.url));

test("UX3 Staging CI caller uses an immutable reusable workflow", () => {
  const workflow = readFileSync(WORKFLOW_PATH, "utf8");
  assert.match(workflow, /^name: Staging CI$/m);
  assert.match(workflow, /push:[\s\S]*branches: \[feature\/smart-bot-player, ux3\]/);
  assert.match(workflow, /pull_request:[\s\S]*branches: \[main\]/);
  assert.match(workflow, /uses: dmoneyUK\/three-kingdoms\/\.github\/workflows\/staging-ci-reusable\.yml@e42139d250572a1c28540a31e7e8a7472954afaf/);
  assert.match(workflow, /^\s+secrets:\s+inherit\s*$/m);
  assert.equal((workflow.match(/^\s+uses:/gm) ?? []).length, 1);
  assert.doesNotMatch(workflow, /^\s+(?:run|with):|CLOUDFLARE|WRANGLER|STAGING_URL|hosted|smoke|room|cleanup|migration|baseline/im);
});

test("UX3 publish serializes Staging writes and never checks active rooms", () => {
  const workflow = readFileSync(REUSABLE_WORKFLOW_PATH, "utf8");
  assert.match(workflow, /group: cloudflare-deploy-refs\/heads\/feature\/smart-bot-player/);
  assert.match(workflow, /capture-baseline/);
  assert.match(workflow, /assert-baseline/);
  assert.match(workflow, /verify-published/);
  assert.match(workflow, /verify-final/);
  assert.doesNotMatch(workflow, /active-room|active_room_count|verify-room-safety|SELECT[^\n]*FROM rooms/i);
});

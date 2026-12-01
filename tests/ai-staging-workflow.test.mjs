import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflow = await readFile(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");

test("feature Staging uses standing branch policy, not per-run manual grants", () => {
  assert.doesNotMatch(workflow, /STAGING_AUTHORIZED_|STAGING_AUTHORIZATION_EXPIRES|STAGING_HISTORICAL_CREDENTIAL_DISPOSITION|STAGING_CONTROLLED_ACCESS/);
  assert.match(workflow, /STAGING_DEPLOY_TAG: aip-staging-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}-\$\{\{ github\.sha \}\}/);
  assert.match(workflow, /STAGING_ACCESS_LEASE_READY/);
  assert.match(workflow, /STAGING_SAFETY_TESTS_PASSED/);
  assert.match(workflow, /d1 migrations list three-kingdoms-ai-staging-db --remote/);
  assert.doesNotMatch(workflow, /d1 migrations apply three-kingdoms-ai-staging-db/);
  assert.match(workflow, /refs\/heads\/feature\/smart-bot-player/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main' \|\| github\.ref == 'refs\/heads\/ux-v2'/);
});

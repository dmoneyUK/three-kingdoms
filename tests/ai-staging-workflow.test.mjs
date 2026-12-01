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

test("starts the Hosted lifecycle clock only after paused pre-activation build work", () => {
  const buildIndex = workflow.indexOf("- name: Build for the Staging environment");
  const clockIndex = workflow.indexOf("- name: Record Staging lifecycle budget before activation");
  const leaseIndex = workflow.indexOf("- name: Create run-bound Staging ingress lease");
  const injectIndex = workflow.indexOf("- name: Inject run-bound access into generated Staging config");
  assert.ok(buildIndex >= 0 && clockIndex > buildIndex, "lifecycle T0 follows the paused build");
  assert.ok(clockIndex < leaseIndex && leaseIndex < injectIndex, "lease/config generation is inside the owned lifecycle window");
  assert.doesNotMatch(workflow, /- name: Record Staging lifecycle budget\n/);
  assert.match(workflow, /steps\.staging_room_guard_baseline\.outcome == 'success' && steps\.staging_capture\.outcome == 'success'/);
});

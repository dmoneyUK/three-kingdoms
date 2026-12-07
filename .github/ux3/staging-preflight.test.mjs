import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { parseExpected, verifyBaseline, verifyUnchanged } from "./staging-preflight.mjs";

const HELPER_PATH = fileURLToPath(new URL("./staging-preflight.mjs", import.meta.url));
const WORKFLOW_PATH = fileURLToPath(new URL("../workflows/ux3-ci.yml", import.meta.url));
const HANDOVER_PATH = fileURLToPath(new URL("../../UX3_HANDOVER.md", import.meta.url));
const BASELINE_TIMESTAMP = "2026-12-06T09:05:44.659553Z";
const BASELINE_VERSION = "af9530d2-b382-4186-bd91-e989ba61581a";
const BASELINE_TAG = "aip-staging-47630560068-1-508ab3299cca1d845e1b0ecbf99db564448cb0e2";

function expectedLine(versionId = BASELINE_VERSION, tag = BASELINE_TAG) {
  return `STAGING_PREDEP_EXPECTED version=${versionId} tag=${tag}`;
}

function fixture(expected = { versionId: BASELINE_VERSION, tag: BASELINE_TAG }, options = {}) {
  const createdOn = options.createdOn ?? BASELINE_TIMESTAMP;
  const activeTraffic = options.traffic ?? [{ version_id: expected.versionId, percentage: 100 }];
  const deployment = {
    id: options.deploymentId ?? "6d3473f8-c30a-4a3d-a4c0-8c718d42ef35",
    created_on: createdOn,
    versions: activeTraffic,
  };
  const older = {
    id: "e6de9497-f42c-49f3-9016-0ab0ea9cb9be",
    created_on: "2026-12-06T08:33:24.772906Z",
    versions: [{ version_id: "bcc21f5b-44e8-4c79-a43c-4d00391d27ab", percentage: 100 }],
  };
  const activeMetadata = options.metadata ?? {
    id: expected.versionId,
    metadata: { created_on: "2026-12-06T09:05:44.1431Z" },
    annotations: { "workers/tag": expected.tag },
  };
  const previousMetadata = {
    id: "bcc21f5b-44e8-4c79-a43c-4d00391d27ab",
    annotations: { "workers/tag": "ux3-staging-47627594629-1-ce3be950fa72a89cd229148c99704e165c3d0d32" },
  };
  return {
    deployments: options.deployments ?? [older, deployment],
    versions: options.versions ?? [
      ...(expected.versionId === previousMetadata.id ? [] : [previousMetadata]),
      activeMetadata,
    ],
  };
}

function runCli(cwd, mode, options) {
  const args = [HELPER_PATH, mode];
  for (const [key, value] of Object.entries(options)) args.push(`--${key}`, value);
  return spawnSync(process.execPath, args, { cwd, encoding: "utf8" });
}

function makeCliDirectory(t, { handover = expectedLine() } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "ux3-staging-preflight-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, "UX3_HANDOVER.md"), `${handover}\nPRIVATE_ROOM_CONTEXT_MUST_NOT_BE_LOGGED\n`);
  const evidence = fixture();
  writeFileSync(join(cwd, "deployments.json"), JSON.stringify(evidence.deployments));
  writeFileSync(join(cwd, "versions.json"), JSON.stringify(evidence.versions));
  return cwd;
}

test("parses exactly one plain factual predeployment expectation", () => {
  assert.deepEqual(parseExpected(`# Current baseline\n\n${expectedLine()}\n`), {
    versionId: BASELINE_VERSION,
    tag: BASELINE_TAG,
  });
});

test("the repository Handover contains exactly one valid predeployment expectation", () => {
  assert.doesNotThrow(() => parseExpected(readFileSync(HANDOVER_PATH, "utf8")));
});

for (const [name, text, pattern] of [
  ["missing", "No baseline line", /exactly one/],
  ["duplicate", `${expectedLine()}\n${expectedLine()}`, /exactly one/],
  ["Markdown-wrapped", `- ${expectedLine()}`, /malformed/],
  ["extra fields", `${expectedLine()} note=ignored`, /malformed/],
  ["malformed UUID", expectedLine("not-a-uuid"), /UUID/],
  ["zero run ID", expectedLine(BASELINE_VERSION, `aip-staging-0-1-${"a".repeat(40)}`), /tag/],
  ["malformed SHA", expectedLine(BASELINE_VERSION, "ux3-staging-4-1-not-a-sha"), /tag/],
]) {
  test(`rejects ${name} Handover expectation`, () => {
    assert.throws(() => parseExpected(text), pattern);
  });
}

const knownBaselines = [
  ["original AI deployment", "21819c1d-8840-46fb-b871-aa5c0746bdd4", "aip-staging-47587084647-1-ff5f1645acbf0c3bfdcefe356f3e289952a29541"],
  ["integrated UX3 deployment", "bcc21f5b-44e8-4c79-a43c-4d00391d27ab", "ux3-staging-47627594629-1-ce3be950fa72a89cd229148c99704e165c3d0d32"],
  ["newer AI deployment", BASELINE_VERSION, BASELINE_TAG],
  ["independent future deployment", "c4ea1d39-961c-4c7a-904a-f12116963e25", "ux3-staging-99999999999-2-0123456789abcdef0123456789abcdef01234567"],
];

for (const [name, versionId, tag] of knownBaselines) {
  test(`accepts ${name} only when the actual full tuple matches`, () => {
    const expected = { versionId, tag };
    const value = fixture(expected);
    const result = verifyBaseline(value.deployments, { result: value.versions }, expected);
    assert.deepEqual(result, { versionId, tag, createdOn: BASELINE_TIMESTAMP, percentage: 100 });
  });
}

test("accepts one valid zero-traffic historical entry beside exactly one 100% active version", () => {
  const expected = { versionId: BASELINE_VERSION, tag: BASELINE_TAG };
  const value = fixture(expected, {
    traffic: [
      { version_id: "01c30779-b02f-4ca4-8844-5b8f3af2a581", percentage: 0 },
      { version_id: BASELINE_VERSION, percentage: 100 },
    ],
  });
  assert.equal(verifyBaseline(value.deployments, value.versions, expected).versionId, BASELINE_VERSION);
});

test("accepts Wrangler array and supported result/deployments/versions wrappers", () => {
  const expected = { versionId: BASELINE_VERSION, tag: BASELINE_TAG };
  const value = fixture(expected);
  assert.equal(verifyBaseline({ deployments: value.deployments }, { versions: value.versions }, expected).tag, BASELINE_TAG);
  assert.equal(verifyBaseline({ result: value.deployments }, { result: value.versions }, expected).versionId, BASELINE_VERSION);
  assert.equal(verifyBaseline(value.deployments, value.versions, expected).percentage, 100);
});

for (const [name, update, pattern] of [
  ["unknown deployment wrapper", (v) => ({ deployments: { data: v.deployments }, versions: v.versions }), /unknown response shape/],
  ["conflicting deployment wrappers", (v) => ({ deployments: { deployments: v.deployments, result: v.deployments }, versions: v.versions }), /conflicting/],
  ["empty deployment list", (v) => ({ deployments: [], versions: v.versions }), /empty/],
  ["missing deployment timestamp", (v) => ({ deployments: v.deployments.map((d, i) => i ? { ...d, created_on: undefined } : d), versions: v.versions }), /timestamp/],
  ["invalid deployment timestamp", (v) => ({ deployments: v.deployments.map((d, i) => i ? { ...d, created_on: "yesterday" } : d), versions: v.versions }), /timestamp/],
  ["ambiguous latest timestamp", (v) => ({ deployments: [...v.deployments, { ...v.deployments[1], id: "d32c0831-7a61-40b5-93f0-b018a1d31fea" }], versions: v.versions }), /ambiguous/],
  ["duplicate deployment IDs", (v) => ({ deployments: [...v.deployments, v.deployments[1]], versions: v.versions }), /duplicate/],
  ["no active traffic", (v) => ({ deployments: v.deployments.map((d, i) => i ? { ...d, versions: [{ ...d.versions[0], percentage: 0 }] } : d), versions: v.versions }), /100%/],
  ["split active traffic", (v) => ({ deployments: v.deployments.map((d, i) => i ? { ...d, versions: [...d.versions, { version_id: "01c30779-b02f-4ca4-8844-5b8f3af2a581", percentage: 10 }] } : d), versions: v.versions }), /100%/],
  ["string traffic percentage", (v) => ({ deployments: v.deployments.map((d, i) => i ? { ...d, versions: [{ ...d.versions[0], percentage: "100" }] } : d), versions: v.versions }), /percentage/],
  ["negative traffic percentage", (v) => ({ deployments: v.deployments.map((d, i) => i ? { ...d, versions: [{ ...d.versions[0], percentage: -1 }] } : d), versions: v.versions }), /percentage/],
  ["over-100 traffic percentage", (v) => ({ deployments: v.deployments.map((d, i) => i ? { ...d, versions: [{ ...d.versions[0], percentage: 101 }] } : d), versions: v.versions }), /percentage/],
  ["malformed active version ID", (v) => ({ deployments: v.deployments.map((d, i) => i ? { ...d, versions: [{ version_id: "bad-id", percentage: 100 }] } : d), versions: v.versions }), /UUID/],
  ["duplicate traffic entries", (v) => ({ deployments: v.deployments.map((d, i) => i ? { ...d, versions: [...d.versions, d.versions[0]] } : d), versions: v.versions }), /duplicate/],
  ["missing version metadata", (v) => ({ deployments: v.deployments, versions: v.versions.filter((x) => x.id !== BASELINE_VERSION) }), /missing or ambiguous/],
  ["duplicate matching metadata", (v) => ({ deployments: v.deployments, versions: [...v.versions, v.versions[1]] }), /duplicate/],
  ["malformed version metadata ID", (v) => ({ deployments: v.deployments, versions: [...v.versions, { id: "bad-id" }] }), /UUID/],
  ["expected version mismatch", (v) => ({ deployments: v.deployments, versions: v.versions, expected: { versionId: "01c30779-b02f-4ca4-8844-5b8f3af2a581", tag: BASELINE_TAG } }), /differs from the recorded baseline/],
  ["exact tag mismatch", (v) => ({ deployments: v.deployments, versions: v.versions.map((x) => x.id === BASELINE_VERSION ? { ...x, annotations: { "workers/tag": `${BASELINE_TAG.slice(0, -1)}0` } } : x), expected: { versionId: BASELINE_VERSION, tag: BASELINE_TAG } }), /differs from the recorded baseline/],
  ["unknown versions wrapper", (v) => ({ deployments: v.deployments, versions: { data: v.versions } }), /unknown response shape/],
]) {
  test(`rejects ${name}`, () => {
    const value = fixture();
    const changed = update(value);
    assert.throws(
      () => verifyBaseline(changed.deployments, changed.versions, changed.expected ?? { versionId: BASELINE_VERSION, tag: BASELINE_TAG }),
      pattern,
    );
  });
}

test("verifyUnchanged compares version ID, exact tag, timestamp and traffic percentage", () => {
  const initial = { versionId: BASELINE_VERSION, tag: BASELINE_TAG, createdOn: BASELINE_TIMESTAMP, percentage: 100 };
  assert.deepEqual(verifyUnchanged(initial, { ...initial }), initial);
  assert.throws(() => verifyUnchanged({ ...initial, sourceSha: "unexpected" }, { ...initial }), /unknown shape/);
  for (const current of [
    { ...initial, versionId: "01c30779-b02f-4ca4-8844-5b8f3af2a581" },
    { ...initial, tag: `${BASELINE_TAG.slice(0, -1)}0` },
    { ...initial, createdOn: "2026-12-06T09:05:45.659553Z" },
    { ...initial, percentage: 50 },
  ]) {
    assert.throws(() => verifyUnchanged(initial, current), /changed during predeployment checks|malformed/);
  }
});

test("the actual capture and compare CLI reads this checkout's Handover and writes sanitized receipts", (t) => {
  const cwd = makeCliDirectory(t);
  const capturePath = join(cwd, "baseline-receipt.json");
  const captured = runCli(cwd, "capture", {
    deployments: join(cwd, "deployments.json"),
    versions: join(cwd, "versions.json"),
    receipt: capturePath,
  });
  assert.equal(captured.status, 0, captured.stderr);
  assert.deepEqual(JSON.parse(readFileSync(capturePath, "utf8")), {
    versionId: BASELINE_VERSION,
    tag: BASELINE_TAG,
    createdOn: BASELINE_TIMESTAMP,
    percentage: 100,
  });
  assert.doesNotMatch(captured.stdout, /PRIVATE_ROOM_CONTEXT/);

  const comparedPath = join(cwd, "confirmed-receipt.json");
  const compared = runCli(cwd, "compare", {
    initial: capturePath,
    deployments: join(cwd, "deployments.json"),
    versions: join(cwd, "versions.json"),
    receipt: comparedPath,
  });
  assert.equal(compared.status, 0, compared.stderr);
  assert.deepEqual(JSON.parse(readFileSync(comparedPath, "utf8")), JSON.parse(readFileSync(capturePath, "utf8")));
  assert.doesNotMatch(compared.stdout, /PRIVATE_ROOM_CONTEXT/);
});

test("the CLI fails without writing a receipt when the second Stage read changes", (t) => {
  const cwd = makeCliDirectory(t);
  const initialPath = join(cwd, "initial.json");
  const captured = runCli(cwd, "capture", {
    deployments: join(cwd, "deployments.json"),
    versions: join(cwd, "versions.json"),
    receipt: initialPath,
  });
  assert.equal(captured.status, 0, captured.stderr);

  const changed = fixture({ versionId: BASELINE_VERSION, tag: BASELINE_TAG }, { createdOn: "2026-12-06T09:06:00.000000Z" });
  writeFileSync(join(cwd, "deployments.json"), JSON.stringify(changed.deployments));
  const outputPath = join(cwd, "must-not-exist.json");
  const result = runCli(cwd, "compare", {
    initial: initialPath,
    deployments: join(cwd, "deployments.json"),
    versions: join(cwd, "versions.json"),
    receipt: outputPath,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /baseline changed/);
  assert.equal(existsSync(outputPath), false);
  assert.doesNotMatch(result.stderr, /PRIVATE_ROOM_CONTEXT/);
});

test("the CLI rejects missing, duplicate, or malformed Handover lines without writing a receipt", (t) => {
  for (const handover of ["No expected baseline", `${expectedLine()}\n${expectedLine()}`, "STAGING_PREDEP_EXPECTED version=bad tag=bad"]) {
    const cwd = makeCliDirectory(t, { handover });
    const outputPath = join(cwd, "must-not-exist.json");
    const result = runCli(cwd, "capture", {
      deployments: join(cwd, "deployments.json"),
      versions: join(cwd, "versions.json"),
      receipt: outputPath,
    });
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(outputPath), false);
    assert.doesNotMatch(result.stderr, /PRIVATE_ROOM_CONTEXT/);
  }
});

test("the deploy job performs two exact baseline reads and final source freshness checks before its single publish", () => {
  const workflow = readFileSync(WORKFLOW_PATH, "utf8");
  const job = workflow.slice(workflow.indexOf("  deploy-staging:"));
  const firstRead = job.indexOf("Capture expected Shared Staging baseline");
  const ledgerRead = job.indexOf("Read and verify the canonical shared D1 migration history");
  const freshness = job.indexOf("Recheck current Main and UX3 source immediately before publish");
  const secondRead = job.indexOf("Confirm the Staging baseline is unchanged before deployment");
  const publish = job.indexOf("Deploy the exact integrated source to Shared Staging");
  const finalRead = job.indexOf("Re-read and verify final Staging version after cleanup");
  assert.ok(firstRead >= 0 && firstRead < ledgerRead && ledgerRead < freshness && freshness < secondRead && secondRead < publish && publish < finalRead);
  assert.equal((job.match(/Deploy the exact integrated source to Shared Staging/g) ?? []).length, 1);
  assert.match(job, /node \.github\/ux3\/staging-preflight\.mjs capture/);
  assert.match(job, /node \.github\/ux3\/staging-preflight\.mjs compare/);
  assert.match(job, /group: cloudflare-deploy-refs\/heads\/feature\/smart-bot-player\s+cancel-in-progress: false/);
  assert.match(job, /Run bounded ordinary Staging game smoke/);
  assert.match(job, /Close the smoke room through normal idle expiry/);
  assert.doesNotMatch(job, /21819c1d-8840-46fb-b871-aa5c0746bdd4|aip-staging-47587084647-1-ff5f1645acbf0c3bfdcefe356f3e289952a29541/);
  assert.doesNotMatch(job, /wrangler d1 (?:migrations apply|delete)|wrangler d1 .*reset/i);
  assert.doesNotMatch(job.slice(0, job.indexOf("    steps:")), /CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID|runner\.temp/);
});

test("the offline staging-config job runs these focused guards alongside unchanged common tests", () => {
  const workflow = readFileSync(WORKFLOW_PATH, "utf8");
  const job = workflow.slice(workflow.indexOf("  staging-config:"), workflow.indexOf("  lint-fast:"));
  assert.match(job, /node --test[^\n]*\.github\/ux3\/staging-preflight\.test\.mjs/);
  assert.match(job, /tests\/ai-staging-config\.test\.mjs/);
  assert.match(job, /tests\/ai-staging-deployment\.test\.mjs/);
});

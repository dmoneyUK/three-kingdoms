import { spawn, spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { buildLocalProcessEnvironment, inspectProductionBuild } from "./local-worker-config.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const requested = new Set(process.argv.slice(2));
const mode = requested.has("--hero-normal-paced") ? "hero-normal-paced"
  : requested.has("--d83-normal-paced") ? "d83-normal-paced"
  : requested.has("--runtime") ? "runtime" : requested.has("--cards") ? "cards" : "all";
if (process.env.GAME_TEST_PROFILE && process.env.GAME_TEST_PROFILE !== "bot-runtime") {
  throw new Error("The Bot Runtime runner requires the explicit bot-runtime profile.");
}
const files = mode === "d83-normal-paced"
  ? ["tests/d83-normal-paced-smoke.test.mjs"]
  : mode === "runtime" || mode === "hero-normal-paced"
    ? ["tests/api/bot-runtime-integration.test.mjs"]
    : mode === "cards"
      ? ["tests/api/bot-card-scenarios.test.mjs"]
      : ["tests/api/bot-runtime-integration.test.mjs", "tests/api/bot-card-scenarios.test.mjs"];
const testEnv = {
  ...buildLocalProcessEnvironment("bot-runtime", process.env),
  WRANGLER_LOG_PATH: process.env.WRANGLER_LOG_PATH ?? ".wrangler/bot-runtime-build.log",
  GAME_TEST_PROFILE: "bot-runtime",
};
const requestedNamePattern = process.env.GAME_TEST_NAME_PATTERN;
const protectedPortNames = "(?:FND-PORT-04B2 protected lethal Dauntless preserves the paid Discard handoff$|FND-PORT-04B2 protected lethal Dauntless rescues or defeats the ending player$|FND-PORT-02D2B protected Lust settles real ordered Duel responses$|FND-PORT-02D2B protected Liu Bei Rende transfers real cards and recovers once$|FND-PORT-03F2A protected Axe of Insanity resolves real draws and dying HP loss$|FND-PORT-02D2B PROTECTED: (?:Self Sacrifice pays HP once before its physical draw|lethal Self Sacrifice resolves real rescue or defeat without a second cost)$|FND-PORT-03F2C protected Oath and Negation suspend for actual Second Wind$|FND-PORT-01A PROTECTED:|FND-PORT-04C1 PROTECTED: idle lobby closes once through its canonical receipt$|FND-PORT-03D3 protected delayed Judgement resumes after real responses and card destinations$|FND-PORT-03D4B protected Lightning hit damages and resumes the turn$|FND-PORT-03D4B protected Eight Trigrams resolves red and black Dodge$|FND-PORT-03D4B protected Luoshen repeats after real Judgement replacement$|FND-PORT-03D4B protected Cavalry reuses the actual Judgement replacement$|FND-PORT-03F1 protected Retaliation proves Second Wind private hand loss$|FND-PORT-03F1 protected paid reactions preserve actual cards and resume$|FND-PORT-03D1 protected Bumper Harvest resolves real Negation and choices$|FND-PORT-03D2 protected Dismantle and Steal resolve a private hand choice$|FND-PORT-03C2A protected Borrowed Sword settles a real Attack or transfers the Weapon$|FND-PORT-03F2A protected Legacy distributes actual cards after damage and resumes Play$|FND-PORT-03F2A protected Jianxiong obtains or declines the physical Attack$|FND-PORT-03F2A protected Triumphant resolves the red Attack source choice$|FND-PORT-03F2B protected Stargazing orders the actual private deck and resumes Draw$|FND-PORT-03F2B PROTECTED: Fanjian and Divine Wisdom preserve real cards and resume$|FND-PORT-04A2B protected Borrowed Sword lethal Attack accepts real First Aid and resumes the borrower$|FND-PORT-03E2 PROTECTED: Deflection redirects a physical Attack or declines$|FND-PORT-03E2 PROTECTED: Deflection pays real Equipment and resumes the original Attack$|FND-PORT-04B2 protected turn reactions settle real cards and resume the next turn$|FND-PORT-03D4B protected Stauchness settles real Judgement and source choices$|FND-PORT-03D4B protected lethal Stauchness rescues or defeats the actual Attack source$|FND-PORT-02D2B protected Prodigal Healer pays a real Hand card and recovers a living target$|FND-PORT-03F2A protected Axe of Insanity advances after unrescued self-loss$|FND-PORT-02D2B protected Sun Shangxiang Betrothment pays two cards and recovers both$|FND-PORT-02D2B protected Sun Quan Equilibrium pays real Hand and Equipment and draws equally$)";
const protectedPortNamePattern = requestedNamePattern
  ? `^(?=[\\s\\S]*(?:${requestedNamePattern}))${protectedPortNames}`
  : `^${protectedPortNames}`;
const protectedPort01bNamePattern = requestedNamePattern
  ? `^(?=[\\s\\S]*(?:${requestedNamePattern}))FND-PORT-01B PROTECTED:`
  : "^FND-PORT-01B PROTECTED:";
const protectedPort02aNamePattern = requestedNamePattern
  ? `^(?=[\\s\\S]*(?:${requestedNamePattern}))FND-PORT-02A PROTECTED:`
  : "^FND-PORT-02A PROTECTED:";
const protectedPort02bNamePattern = requestedNamePattern
  ? `^(?=[\\s\\S]*(?:${requestedNamePattern}))FND-PORT-02B PROTECTED:`
  : "^FND-PORT-02B PROTECTED:";
const protectedPort01cNamePattern = requestedNamePattern
  ? `^(?=[\\s\\S]*(?:${requestedNamePattern}))FND-PORT-01C PROTECTED:`
  : "^FND-PORT-01C PROTECTED:";
const runGroups = mode === "all"
  ? [
    { label: "runtime-and-cards", files, namePattern: requestedNamePattern },
    { label: "port-01a-protected", files: ["tests/api/lobby-heroes-wei.test.mjs", "tests/api/concurrency.test.mjs", "tests/api/stratagems.test.mjs", "tests/api/ma-chao.test.mjs", "tests/api/equipment.test.mjs"],
      namePattern: protectedPortNamePattern },
    { label: "port-01c-protected", files: ["tests/api/four-bot-test-mode.test.mjs"],
      namePattern: protectedPort01cNamePattern },
    { label: "port-01c-protected-hourly-limit", files: ["tests/api/four-bot-test-mode.test.mjs"],
      namePattern: "^FND-PORT-01C PROTECTED: applies the shared twelve-add hourly limit before the thirteenth protected Bot$",
      envOverrides: { GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT: "false" } },
    { label: "port-01b-protected", files: ["tests/api/four-bot-test-mode.test.mjs", "tests/api/lobby-heroes-wei.test.mjs",
      "tests/api/lightning-overindulgence-preset.test.mjs", "tests/api/concurrency.test.mjs"],
      namePattern: protectedPort01bNamePattern },
    { label: "port-01b-bot-demo-disabled", files: ["tests/api/four-bot-test-mode.test.mjs"],
      namePattern: "^FND-PORT-01B FLAGS DISABLED: BOT_DEMO_ENABLED=false while BOT_TEST_MODE_ENABLED=true$",
      envOverrides: { GAME_TEST_BOT_FLAGS_VARIANT: "bot-demo-disabled" } },
    { label: "port-01b-test-mode-disabled", files: ["tests/api/four-bot-test-mode.test.mjs"],
      namePattern: "^FND-PORT-01B FLAGS DISABLED: BOT_TEST_MODE_ENABLED=false while BOT_DEMO_ENABLED=true$",
      envOverrides: { GAME_TEST_BOT_FLAGS_VARIANT: "bot-test-mode-disabled" } },
    { label: "port-02a-protected", files: ["tests/api/four-bot-test-mode.test.mjs"],
      namePattern: protectedPort02aNamePattern },
    { label: "port-02b-protected", files: ["tests/api/normal-draw-public-outcome.test.mjs"],
      namePattern: protectedPort02bNamePattern },
    { label: "port-02c-protected", files: ["tests/api/equipment.test.mjs"],
      namePattern: "^(?:FND-PORT-02C PROTECTED:|FND-PORT-04B1 PROTECTED: excess hand discard resumes the next living turn after same-store restart$|FND-PORT-03E1 PROTECTED: Jijiang declined Dodge commits one ordinary damage and resumes$|FND-PORT-03E2 PROTECTED:|FND-PORT-03F2C protected Oath recovers actual recipients and resumes Prudence$|FND-PORT-03F2C protected Prudence resolves real Peach recovery and resumes Play$|FND-PORT-04A2A PROTECTED: ordinary lethal damage settles sequential rescue and defeat$|FND-PORT-04A1 PROTECTED: ordinary defeat ends the Standard match with a Lord victory$|FND-PORT-04A1 PROTECTED: ordinary nonterminal defeat advances to the next living turn without discard$)" },
  ]
  : [{ label: mode, files, namePattern: requestedNamePattern }];

let buildStatus = inspectProductionBuild();
if (!buildStatus.valid) {
  console.log(`[bot-runtime-build] ${buildStatus.reason} Running the default Production build with Cloudflare credentials and environment selection removed.`);
  const buildStarted = performance.now();
  const build = spawnSync("npm", ["run", "build"], {
    cwd: root,
    env: testEnv,
    encoding: "utf8",
    timeout: 600_000,
  });
  process.stdout.write(build.stdout ?? "");
  process.stderr.write(build.stderr ?? "");
  if (build.status !== 0) {
    process.exitCode = build.status ?? 1;
    throw new Error(`The default Production Worker build failed (${build.error?.message ?? build.signal ?? build.status}).`);
  }
  buildStatus = inspectProductionBuild();
  if (!buildStatus.valid) throw new Error(`Refusing Bot Runtime tests after build: ${buildStatus.reason}`);
  console.log(`[bot-runtime-build] default Production build verified in ${(performance.now() - buildStarted).toFixed(0)}ms.`);
} else {
  console.log("[bot-runtime-build] reusing the current default Production build.");
}

const port = Number(testEnv.GAME_TEST_PORT ?? 3157);
const inspectorPort = Number(testEnv.GAME_TEST_INSPECTOR_PORT ?? 9257);

if (mode !== "d83-normal-paced" && mode !== "hero-normal-paced") testEnv.GAME_TEST_BOT_FAST_PACING = "true";
else delete testEnv.GAME_TEST_BOT_FAST_PACING;
// Keep the seeded local runtime scenarios deterministic while exercising the
// real Worker, D1, Durable Object, Queue consumer and DLQ bindings.
testEnv.GAME_TEST_BOT_DECK_SEED = "aip-d76-c07-v1";
testEnv.GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT = "true";
delete testEnv.GAME_TEST_BOT_SCHEDULER_AUTOMATIC;
if (process.env.GAME_TEST_NAME_PATTERN) testEnv.GAME_TEST_NAME_PATTERN = process.env.GAME_TEST_NAME_PATTERN;
if (mode === "d83-normal-paced") {
  testEnv.GAME_TEST_BOT_TIMING_SUMMARY = "true";
  testEnv.GAME_TEST_BOT_TIMING_EXPECT_HEROES = "8";
}
if (mode === "hero-normal-paced") testEnv.GAME_TEST_BOT_TIMING_SUMMARY = "true";
if (mode === "hero-normal-paced" && process.env.GAME_TEST_NAME_PATTERN ===
  "D95 screenshot repro: Lord Bot automatically settles Burning Bridges target_card against the human") {
  testEnv.GAME_TEST_EXPECT_TARGET_CARD_ISSUE_LOGS = "true";
}

console.log(`[bot-runtime-tests] profile=bot-runtime migration=drizzle/production files=${files.length}`);
let resultCode = 0;
for (const [index, group] of runGroups.entries()) {
  const groupPort = port + index;
  const groupEnv = {
    ...testEnv,
    ...(group.envOverrides ?? {}),
    GAME_TEST_FILES: group.files.join(","),
    GAME_TEST_PORT: String(groupPort),
    GAME_TEST_URL: `http://127.0.0.1:${groupPort}`,
    GAME_TEST_INSPECTOR_PORT: String(inspectorPort + index),
  };
  if (group.namePattern) groupEnv.GAME_TEST_NAME_PATTERN = group.namePattern;
  else delete groupEnv.GAME_TEST_NAME_PATTERN;
  console.log(`[bot-runtime-tests] profile=bot-runtime group=${group.label} files=${group.files.length}`);
  for (const path of group.files) console.log(`[bot-runtime-test-file] ${path}`);
  const runner = spawn(process.execPath, ["tests/run-tests.mjs"], { cwd: root, env: groupEnv, stdio: "inherit" });
  const code = await new Promise((resolve, reject) => {
    runner.once("error", reject);
    runner.once("exit", (status, signal) => resolve(status ?? (signal ? 1 : 0)));
  });
  if (Number(code) !== 0) resultCode = Number(code);
}
process.exit(resultCode);

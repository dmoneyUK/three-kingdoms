import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { performance } from "node:perf_hooks";

const fastTests = [
  "tests/equipment-arrival.test.mjs",
  "tests/dying.test.mjs",
  "tests/standard-deck.test.mjs",
  "tests/test-hand-presets.test.mjs",
  "tests/private-hand.test.mjs",
  "tests/private-hand-arrival-lifecycle.test.mjs",
  "tests/ux3-private-draw-composition.test.mjs",
  "tests/normal-draw-decision.test.mjs",
  "tests/ux3-automatic-command-lifecycle.test.mjs",
  "tests/game-messages.test.mjs",
  "tests/response-capabilities.test.mjs",
  "tests/distance-capabilities.test.mjs",
  "tests/deck-reorder.test.mjs",
  "tests/private-choice-dialog-boundaries.test.mjs",
  "tests/ux3-room-entry-views.test.mjs",
  "tests/ux3-home-session-assembly.test.mjs",
  "tests/ux3-system-diagnostics.test.mjs",
  "tests/ux3-public-trace-model.test.mjs",
  "tests/targeting-capabilities.test.mjs",
  "tests/public-equipment-target-pool.test.mjs",
  "tests/room-safety.test.mjs",
  "tests/component-boundaries.test.mjs",
  "tests/perf-baseline-metrics.test.mjs",
  "tests/room-poll-recovery.test.mjs",
  "tests/room-session-gateway.test.mjs",
  "tests/room-session-store.test.mjs",
  "tests/ux3-room-contracts.test.mjs",
  "tests/ux3-presentation-proofs.test.mjs",
  "tests/ux3-presentation-projections.test.mjs",
  "tests/ux3-effect-frames.test.mjs",
  "tests/ux3-public-action-projection.test.mjs",
  "tests/ux3-public-stage-model.test.mjs",
  "tests/ux3-console-controller.test.mjs",
  "tests/ux3-console-view.test.mjs",
  "tests/ux3-group-harvest-lifecycle.test.mjs",
  "tests/ux3-skill-notice-lifecycle.test.mjs",
  "tests/ux3-public-event-queue-lifecycle.test.mjs",
  "tests/ux3-target-card-lifecycle.test.mjs",
  "tests/ux3-attack-settlement-lifecycle.test.mjs",
  "tests/ux3-negation-read-lifecycle.test.mjs",
  "tests/ux3-negation-group-projections.test.mjs",
  "tests/ux3-acquisition-projections.test.mjs",
  "tests/end-turn-confirmation.test.mjs",
  "tests/game-screen-recovery.test.mjs",
  "tests/local-precommit-selection.test.mjs",
  "tests/hand-choice-selection.test.mjs",
  "tests/ordinary-turn-action.test.mjs",
  "tests/ordinary-play-draft.test.mjs",
  "tests/next-operation-commit-gate.test.mjs",
  "tests/response-draft.test.mjs",
  "tests/target-card-draft.test.mjs",
  "tests/target-card-picker.test.mjs",
  "tests/ux3-game-room-choice-views.test.mjs",
  "tests/ux3-game-room-composition.test.mjs",
  "tests/opponent-public-inspector.test.mjs",
  "tests/ux3-local-details-controller.test.mjs",
  "tests/shared-response-window.test.mjs",
  "tests/shared-response-commit.test.mjs",
  "tests/room-safety-render.test.mjs",
  "tests/ux3-local-hand-board-view.test.mjs",
  "tests/active-skill-interactions.test.mjs",
  "tests/active-skill-draft-controller.test.mjs",
  "tests/presentation-v2.test.mjs",
  "tests/public-judgement-presentation.test.mjs",
  "tests/ux3-zone-transition-views.test.mjs",
  "tests/entourage-presentation.test.mjs",
  "tests/presentation-snapshot.test.mjs",
  "tests/presentation-client.test.mjs",
  "tests/presentation-transition-store.test.mjs",
  "tests/mobile-seat-ring-layout.test.mjs",
  "tests/public-presentation-routing.test.mjs",
  "tests/public-presentation-turn.test.mjs",
  "tests/public-equipment-transition.test.mjs",
  "tests/public-discard-transition.test.mjs",
  "tests/public-discard-settlement.test.mjs",
  "tests/public-hand-reveal-transition.test.mjs",
  "tests/public-target-card-settlement-lifecycle.test.mjs",
  "tests/presentation-causality.test.mjs",
  "tests/causal-context.test.mjs",
  "tests/attack-dodge-ux-trace.test.mjs",
  "tests/public-card-announcement.test.mjs",
  "tests/ux3-public-journey-runtime.test.mjs",
  "tests/ux3-public-draw-journey.test.mjs",
  "tests/ux3-judgement-runtime-composition.test.mjs",
  "tests/public-h4-copy.test.mjs",
  "tests/public-play-card-reference.test.mjs",
  "tests/public-card-effect-frame-layout.test.mjs",
  "tests/public-stage-layout.test.mjs",
  "tests/verified-player-copy.test.mjs",
  "tests/public-card-effect-frame-view.test.mjs",
  "tests/wrangler-worker-supervisor.test.mjs",
  "tests/ux3-staging-config.test.mjs",
  "tests/shared-deploy-config.test.mjs",
];

// rendered-html exercises the built SSR bundle, so test:fast includes it when
// a build already exists (test:all builds first) while remaining build-free on
// a fresh checkout.
if (existsSync("dist/server/index.js")) fastTests.push("tests/rendered-html.test.mjs");

const startedAt = performance.now();
const child = spawn(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1", ...fastTests], {
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { const text = chunk.toString(); output += text; process.stdout.write(text); });

const exitCode = await new Promise((resolve) => child.on("exit", (code) => resolve(code ?? 1)));
const durationMs = performance.now() - startedAt;
const testCount = Number(output.match(/^\s*(?:#|ℹ)\s+tests\s+(\d+)\s*$/m)?.[1] ?? 0);
console.log(`\nTiming: fast tests=${testCount}, duration=${(durationMs / 1000).toFixed(2)}s, files=${fastTests.length}`);
process.exit(exitCode);

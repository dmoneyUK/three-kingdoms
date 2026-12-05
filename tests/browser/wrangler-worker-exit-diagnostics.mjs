import { createHash } from "node:crypto";
import { hasKnownProxyDisconnect } from "./wrangler-worker-restart-policy.mjs";

export const MAX_WORKER_LOG_TAIL_BYTES = 64 * 1024;
export const MAX_WORKER_DIAGNOSTIC_BYTES = 4 * 1024;

const ERROR_CLASSES = [
  "AggregateError",
  "ReferenceError",
  "RangeError",
  "SyntaxError",
  "TypeError",
  "URIError",
  "EvalError",
  "Error",
];

const KNOWN_SOURCE_FILES = new Set([
  "page.tsx",
  "worker.ts",
  "index.js",
  "route.ts",
  "worker-server.mjs",
  "wrangler-worker-exit-diagnostics.mjs",
  "public-card-announcement.tsx",
  "attack-dodge-card-journey.tsx",
  "single-target-card-journey.tsx",
]);

const KNOWN_MODULES = [
  ["workerd", /\bworkerd\b/i],
  ["miniflare", /\bminiflare\b/i],
  ["wrangler", /\bwrangler\b/i],
  ["vinext", /\bvinext\b/i],
  ["node:internal", /node:internal\//i],
  ["cloudflare-workers", /@cloudflare\/(?:workers|workers-shared|kv-asset-handler)/i],
];

const SAFE_SIGNALS = new Set([
  "SIGABRT", "SIGBUS", "SIGFPE", "SIGHUP", "SIGILL", "SIGINT", "SIGKILL",
  "SIGPIPE", "SIGQUIT", "SIGSEGV", "SIGTERM", "SIGTRAP", "SIGUSR1", "SIGUSR2",
]);

function safeInteger(value, fallback = 0) {
  if (!Number.isSafeInteger(value)) return fallback;
  return Math.max(0, value);
}

function boundedText(value) {
  if (typeof value !== "string") return { text: "", clipped: false };
  if (Buffer.byteLength(value, "utf8") <= MAX_WORKER_LOG_TAIL_BYTES) return { text: value, clipped: false };
  const bytes = Buffer.from(value.slice(-MAX_WORKER_LOG_TAIL_BYTES), "utf8");
  return {
    text: bytes.subarray(bytes.length - MAX_WORKER_LOG_TAIL_BYTES).toString("utf8"),
    clipped: true,
  };
}

function stripTerminalControls(text) {
  let output = "";
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 27 && text[index + 1] === "[") {
      index += 2;
      while (index < text.length) {
        const nextCode = text.charCodeAt(index);
        if (nextCode >= 0x40 && nextCode <= 0x7e) break;
        index += 1;
      }
      continue;
    }
    if (code !== 0) output += text[index];
  }
  return output;
}

function normalizedLines(text) {
  return stripTerminalControls(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function messageCategory(line) {
  if (/Network connection lost\./i.test(line)) return "NETWORK_CONNECTION_LOST";
  if (/Maximum call stack size exceeded/i.test(line)) return "MAXIMUM_CALL_STACK";
  if (/out of memory|heap out of memory|allocation failed/i.test(line)) return "OUT_OF_MEMORY";
  if (/no space left on device/i.test(line)) return "NO_SPACE_LEFT";
  if (/address already in use|\bEADDRINUSE\b/i.test(line)) return "ADDRESS_IN_USE";
  if (/\bSQLITE_BUSY\b|database is locked/i.test(line)) return "SQLITE_BUSY";
  if (/\bSQLITE_[A-Z0-9_]+\b/i.test(line)) return "SQLITE_ERROR";
  if (/cannot find (?:module|package)|module not found/i.test(line)) return "MODULE_NOT_FOUND";
  if (/unhandled promise rejection/i.test(line)) return "UNHANDLED_REJECTION";
  if (/\bworkerd\b.*\b(?:error|fail|exit|exception)\b/i.test(line)) return "WORKERD_FAILURE";
  if (/\bminiflare\b.*\b(?:error|fail|exit|exception)\b/i.test(line)) return "MINIFLARE_FAILURE";
  return "UNKNOWN";
}

function errorClass(line) {
  return ERROR_CLASSES.find((name) => new RegExp(`\\b${name}\\b`).test(line)) ?? null;
}

function errorCode(line) {
  for (const code of ["ENOMEM", "ENOSPC", "EADDRINUSE"]) {
    if (new RegExp(`\\b${code}\\b`).test(line)) return code;
  }
  const sqliteCode = line.match(/\bSQLITE_([A-Z0-9_]+)\b/i)?.[1]?.toUpperCase();
  if (sqliteCode) {
    const knownSqliteCodes = new Set(["BUSY", "READONLY", "CONSTRAINT", "MISMATCH", "ERROR"]);
    return knownSqliteCodes.has(sqliteCode) ? `SQLITE_${sqliteCode}` : "SQLITE_OTHER";
  }
  if (/\bworkerd\b/i.test(line)) return "WORKERD";
  if (/\bminiflare\b/i.test(line)) return "MINIFLARE";
  return null;
}

function knownModule(line) {
  return KNOWN_MODULES.find(([, pattern]) => pattern.test(line))?.[0] ?? null;
}

function sourceLocation(line) {
  const matches = line.matchAll(/([^\s()]+?):(\d+)(?::\d+)?(?=\s|$|[,)])/g);
  for (const match of matches) {
    const candidate = match[1].replace(/^file:\/\//, "");
    const basename = candidate.split(/[\\/]/).at(-1);
    if (!KNOWN_SOURCE_FILES.has(basename) || /(?:^|[\\/])node_modules(?:[\\/]|$)/.test(candidate)) continue;
    return { file: basename, line: safeInteger(Number(match[2])) };
  }
  return null;
}

function fingerprint(line) {
  return createHash("sha256").update(line, "utf8").digest("hex").slice(0, 16);
}

function isRelevant(line) {
  return /\b(?:error|fatal|panic|uncaught|unhandled)\b|✘/i.test(line)
    || ERROR_CLASSES.some((name) => new RegExp(`\\b${name}\\b`).test(line))
    || messageCategory(line) !== "UNKNOWN"
    || /^at\s/.test(line)
    || /(?:\.m?js|\.tsx?|\.cjs):\d+(?::\d+)?\b/.test(line);
}

function safeSignature(line) {
  const category = messageCategory(line);
  const kind = /^at\s/.test(line) || /(?:\.m?js|\.tsx?|\.cjs):\d+(?::\d+)?\b/.test(line)
    ? "STACK"
    : "ERROR";
  const summary = {
    kind,
    errorClass: errorClass(line),
    code: errorCode(line),
    category,
    module: knownModule(line),
    location: sourceLocation(line),
  };
  if (category === "UNKNOWN") summary.fingerprint = fingerprint(line);
  return summary;
}

function logEvidence(logText) {
  const lines = normalizedLines(logText);
  const relevant = lines.filter(isRelevant);
  const joined = lines.join("\n");
  const proxyMarker = "Error in ProxyController: Error inside ProxyWorker";
  const disconnectMarker = "Network connection lost.";
  const proxyIndex = joined.lastIndexOf(proxyMarker);
  const disconnectIndex = proxyIndex < 0 ? -1 : joined.indexOf(disconnectMarker, proxyIndex);
  const laterUnrelatedErrorMarker = disconnectIndex >= 0
    && joined.slice(disconnectIndex + disconnectMarker.length).includes("Error in ");
  const categories = relevant.map(messageCategory).filter((category) => category !== "UNKNOWN");
  const selectedCategory = categories[0] ?? "UNKNOWN";
  const firstErrorClass = relevant.map(errorClass).find(Boolean) ?? null;
  const firstErrorCode = relevant.map(errorCode).find(Boolean) ?? null;
  const firstModule = relevant.map(knownModule).find(Boolean) ?? null;

  return {
    status: logText.length === 0 ? "EMPTY" : relevant.length === 0 ? "NO_RELEVANT_MARKERS" : "RELEVANT_MARKERS",
    knownProxyControllerMarker: joined.includes(proxyMarker),
    networkDisconnectMarker: joined.includes(disconnectMarker),
    laterUnrelatedErrorMarker,
    knownProxyPolicyMatch: hasKnownProxyDisconnect(joined),
    errorClass: firstErrorClass,
    errorCode: firstErrorCode,
    dependency: firstModule,
    messageCategory: selectedCategory,
    lineCount: lines.length,
    unknownFingerprint: selectedCategory === "UNKNOWN" && lines.length
      ? fingerprint(relevant.at(-1) ?? lines.at(-1))
      : null,
    relevantLineCount: relevant.length,
    firstRelevant: relevant.length ? safeSignature(relevant[0]) : null,
    lastRelevant: relevant.length ? safeSignature(relevant.at(-1)) : null,
  };
}

export function computeWorkerLogWindow({
  baselineBytes = 0,
  currentBytes = 0,
  fileIdentityChanged = false,
  maxBytes = MAX_WORKER_LOG_TAIL_BYTES,
} = {}) {
  const baseline = safeInteger(baselineBytes);
  const current = safeInteger(currentBytes);
  const limit = Math.min(MAX_WORKER_LOG_TAIL_BYTES, Math.max(1, safeInteger(maxBytes, MAX_WORKER_LOG_TAIL_BYTES)));
  const truncated = Boolean(fileIdentityChanged) || current < baseline;
  const processStartOffsetBytes = truncated ? 0 : baseline;
  const availableBytes = Math.max(0, current - processStartOffsetBytes);
  const readOffsetBytes = Math.max(processStartOffsetBytes, current - limit);
  const readLengthBytes = Math.min(limit, Math.max(0, current - readOffsetBytes));

  return {
    processStartOffsetBytes,
    readOffsetBytes,
    readLengthBytes,
    availableBytes,
    truncated,
    empty: availableBytes === 0,
  };
}

export function formatWranglerWorkerExitDiagnostic(input = {}) {
  const bounded = boundedText(input.logText);
  const evidence = logEvidence(bounded.text);
  const signal = typeof input.exitSignal === "string" && SAFE_SIGNALS.has(input.exitSignal)
    ? input.exitSignal
    : input.exitSignal == null ? null : "OTHER";
  const diagnostic = {
    schema: "wrangler-worker-exit/v1",
    process: {
      generation: safeInteger(input.processGeneration),
      ready: input.wasReady === true,
      elapsedRuntimeMs: safeInteger(input.elapsedRuntimeMs),
      exitCode: Number.isSafeInteger(input.exitCode) ? input.exitCode : null,
      exitSignal: signal,
      restartCount: safeInteger(input.restartCount),
    },
    log: {
      present: typeof input.logFilePresent === "boolean" ? input.logFilePresent : null,
      readable: input.logFileReadable === true,
      baselineOffsetBytes: safeInteger(input.baselineOffsetBytes),
      readyOffsetBytes: input.readyOffsetBytes == null ? null : safeInteger(input.readyOffsetBytes),
      currentByteCount: safeInteger(input.currentByteCount),
      processStartOffsetBytes: safeInteger(input.processStartOffsetBytes),
      capturedOffsetBytes: safeInteger(input.capturedOffsetBytes),
      capturedByteCount: Math.min(MAX_WORKER_LOG_TAIL_BYTES, safeInteger(input.capturedByteCount)),
      truncated: input.logTruncated === true,
      empty: input.emptyCurrentProcessLog === true || bounded.text.length === 0,
      inputClippedToTailLimit: bounded.clipped,
    },
    policy: {
      knownProxyLogMatch: input.knownProxyLogMatch === true,
      ciRestartEnabled: input.ciRestartEnabled === true,
      restartEligibleUnderExistingPolicy: input.restartEligible === true,
    },
    evidence,
  };

  const json = JSON.stringify(diagnostic);
  if (Buffer.byteLength(json, "utf8") <= MAX_WORKER_DIAGNOSTIC_BYTES) return json;
  return JSON.stringify({ schema: "wrangler-worker-exit/v1", outputBounded: true });
}

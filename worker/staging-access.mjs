const ACCESS_HEADER = "x-aip-staging-access";
const HEX_DIGEST = /^[0-9a-f]{64}$/i;
const VERSION_TAG = /^aip-staging-[A-Za-z0-9-]{1,112}$/;

export const STAGING_ACCESS_HEADER = ACCESS_HEADER;

function denied(reason) {
  return Object.freeze({ allowed: false, reason });
}

function isPublicStaticAsset(url, method) {
  if (method !== "GET" && method !== "HEAD") return false;
  const path = url.pathname;
  if (["/favicon.ico", "/robots.txt", "/manifest.webmanifest"].includes(path)) return true;
  return /^\/(?:_next\/static|assets|images|fonts)\//.test(path);
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("");
}

function equalDigest(actual, expected) {
  if (!HEX_DIGEST.test(actual) || !HEX_DIGEST.test(expected)) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export function isStagingIngressRequired(env = {}) {
  return env.BOT_DIAGNOSTICS_PRIVATE_STAGING === "true" && env.STAGING_ACCESS_REQUIRED === "true";
}

/**
 * The generated AI Staging config contains only the digest, deadline and
 * deployment tag. The bearer never enters the Worker bundle or config.
 */
export async function verifyStagingIngress(request, env = {}, nowEpochMs = Date.now()) {
  const url = new URL(request.url);
  if (!isStagingIngressRequired(env) || isPublicStaticAsset(url, request.method)) {
    return Object.freeze({ allowed: true, reason: "not_required_or_public_static" });
  }

  const digest = typeof env.STAGING_ACCESS_DIGEST === "string" ? env.STAGING_ACCESS_DIGEST.toLowerCase() : "";
  const expectedTag = typeof env.STAGING_ACCESS_VERSION_TAG === "string" ? env.STAGING_ACCESS_VERSION_TAG : "";
  const expiresAt = Number(env.STAGING_ACCESS_EXPIRES_AT_EPOCH_MS);
  const deployedTag = typeof env.CF_VERSION_METADATA?.tag === "string" ? env.CF_VERSION_METADATA.tag : "";
  if (!HEX_DIGEST.test(digest) || !VERSION_TAG.test(expectedTag)
    || !Number.isSafeInteger(expiresAt) || expiresAt <= 0 || !Number.isSafeInteger(nowEpochMs)
    || deployedTag !== expectedTag) {
    return denied("staging_access_config_invalid");
  }
  if (nowEpochMs >= expiresAt) return denied("staging_access_expired");

  const bearer = request.headers.get(ACCESS_HEADER) ?? "";
  if (bearer.length < 32 || bearer.length > 256) return denied("staging_access_missing");
  const computed = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bearer)));
  if (!equalDigest(computed, digest)) return denied("staging_access_invalid");
  return Object.freeze({ allowed: true, reason: "staging_access_valid", versionTag: expectedTag, expiresAtEpochMs: expiresAt });
}

export function stagingIngressDeniedResponse(reason = "staging_access_required") {
  return Response.json({ error: "staging_access_required", reason: /^staging_access_[a-z_]+$/.test(reason) ? reason : "staging_access_required" }, {
    status: 403,
    headers: { "cache-control": "no-store", "content-type": "application/json" },
  });
}

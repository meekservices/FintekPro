#!/usr/bin/env node
/**
 * FintekPro @fintekpro YouTube OAuth2 Re-Authorization Helper (YT-SOP v3.6.0)
 *
 * Uses the already-registered redirect URI on YOUTUBE_CLIENT_ID
 * (`https://developers.google.com/oauthplayground`) to avoid `redirect_uri_mismatch`.
 *
 * Security & Compliance Invariants:
 *   - NEVER prints YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN, or access_token.
 *   - Enforces the Dual-Channel Firewall: hard-aborts unless the authorized channel ID
 *     strictly equals `UCmYaciIu5DxAZ5w0ydgjomg` (@fintekpro), preventing accidental
 *     overwrite with @fintekprogurukul (`UCzxXnlATkv0RTZFXV1BJC9A`).
 *   - Writes `.env.youtube` with mode 0o600 and mirrors the refresh token into GCP
 *     Secret Manager (`YOUTUBE_REFRESH_TOKEN` in project `fintekpro`).
 *
 * Usage:
 *   node scripts/reauthorize-youtube-oauth.mjs --print-url
 *   node scripts/reauthorize-youtube-oauth.mjs --open
 *   node scripts/reauthorize-youtube-oauth.mjs --code "<full_redirect_url_or_4/..._code>"
 *   node scripts/reauthorize-youtube-oauth.mjs --code "<code>" --skip-gcp
 */

import fs from "fs";
import path from "path";
import { execFileSync, spawnSync } from "child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const ENV_YOUTUBE_PATH = path.join(ROOT, ".env.youtube");
const ENV_PATH = path.join(ROOT, ".env");

const REDIRECT_URI = "https://developers.google.com/oauthplayground";
const EXPECTED_CHANNEL_ID = "UCmYaciIu5DxAZ5w0ydgjomg"; // @uprankbyfintekpro (formerly @fintekpro; UpRank CE)
const FORBIDDEN_GURUKUL_ID = "UCzxXnlATkv0RTZFXV1BJC9A"; // @fintekprogurukul (K-12)
const GCP_PROJECT = "fintekpro";
const SECRET_NAME = "YOUTUBE_REFRESH_TOKEN";

const SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.force-ssl",
];

/**
 * Parses a dotenv file safely without logging values.
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const map = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const eqIdx = line.indexOf("=");
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, "");
    map[key] = val;
  }
  return map;
}

/**
 * Reads CLI flag value (`--flag value` or `--flag=value`).
 * @param {string} flag
 * @returns {string | null}
 */
function getArgValue(flag) {
  const eqPrefix = `${flag}=`;
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === flag && i + 1 < process.argv.length) return process.argv[i + 1];
    if (arg.startsWith(eqPrefix)) return arg.slice(eqPrefix.length);
  }
  return null;
}

/**
 * Extracts raw authorization code from either a full redirect URL or raw code string.
 * @param {string} input
 * @returns {string}
 */
function extractAuthCode(input) {
  const trimmed = input.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    const parsed = new URL(trimmed);
    const code = parsed.searchParams.get("code");
    if (!code) {
      throw new Error("Redirect URL does not contain a `?code=` query parameter.");
    }
    return code;
  }
  try {
    return trimmed.includes("%") ? decodeURIComponent(trimmed) : trimmed;
  } catch {
    return trimmed;
  }
}

/**
 * Builds the Google OAuth2 authorization URL using the registered redirect URI.
 * @param {string} clientId
 * @returns {string}
 */
function buildAuthUrl(clientId) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

/**
 * Upserts key-value pairs into `.env.youtube` with restrictive `0o600` permissions.
 * @param {Record<string, string>} updates
 */
function writeEnvYoutube(updates) {
  const existing = fs.existsSync(ENV_YOUTUBE_PATH)
    ? fs.readFileSync(ENV_YOUTUBE_PATH, "utf8").split(/\r?\n/)
    : [];
  const remaining = new Map(Object.entries(updates));
  const outLines = [];

  for (const line of existing) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
      const key = trimmed.slice(0, trimmed.indexOf("=")).trim();
      if (remaining.has(key)) {
        outLines.push(`${key}=${remaining.get(key)}`);
        remaining.delete(key);
        continue;
      }
    }
    if (line !== "" || outLines.length > 0) outLines.push(line);
  }

  for (const [key, value] of remaining.entries()) {
    outLines.push(`${key}=${value}`);
  }

  const content = `${outLines.join("\n").replace(/\n+$/, "")}\n`;
  fs.writeFileSync(ENV_YOUTUBE_PATH, content, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(ENV_YOUTUBE_PATH, 0o600);
}

/**
 * Updates GCP Secret Manager `YOUTUBE_REFRESH_TOKEN` via stdin (zero stdout leakage).
 * @param {string} refreshToken
 */
function updateGcpSecret(refreshToken) {
  const prevMetrics = process.env.CLOUDSDK_METRICS_ENVIRONMENT || "";
  const metricsEnv = prevMetrics
    ? `${prevMetrics} datacloud.antigravity`
    : "datacloud.antigravity";

  const result = spawnSync(
    "gcloud",
    [
      "secrets",
      "versions",
      "add",
      SECRET_NAME,
      `--project=${GCP_PROJECT}`,
      "--data-file=-",
    ],
    {
      input: refreshToken,
      encoding: "utf8",
      env: { ...process.env, CLOUDSDK_METRICS_ENVIRONMENT: metricsEnv },
      stdio: ["pipe", "pipe", "pipe"],
    }
  );

  if (result.status !== 0) {
    const errText = (result.stderr || result.stdout || "unknown gcloud error").trim();
    throw new Error(`Failed to update GCP Secret Manager ${SECRET_NAME}: ${errText}`);
  }

  const versionMatch = `${result.stdout}\n${result.stderr}`.match(/Created version \[(\d+)\]/i);
  return versionMatch ? versionMatch[1] : "latest";
}

async function main() {
  const env = { ...loadEnvFile(ENV_PATH), ...loadEnvFile(ENV_YOUTUBE_PATH) };
  const clientId = env.YOUTUBE_CLIENT_ID || env.GOOGLE_CALENDAR_CLIENT_ID;
  const clientSecret = env.YOUTUBE_CLIENT_SECRET || env.GOOGLE_CALENDAR_CLIENT_SECRET;

  if (!clientId) {
    console.error("❌ Missing YOUTUBE_CLIENT_ID (or GOOGLE_CALENDAR_CLIENT_ID) in .env.youtube / .env.");
    process.exit(1);
  }

  const codeInput = getArgValue("--code");
  const shouldOpen = process.argv.includes("--open");
  const shouldPrintUrl = process.argv.includes("--print-url") || shouldOpen || !codeInput;
  const skipGcp = process.argv.includes("--skip-gcp");

  if (!codeInput && shouldPrintUrl) {
    const authUrl = buildAuthUrl(clientId);
    console.log("\n🔐 @uprankbyfintekpro YouTube OAuth2 Re-Authorization (YT-SOP v3.6.0)");
    console.log(`   Expected Channel : @uprankbyfintekpro (${EXPECTED_CHANNEL_ID})`);
    console.log(`   Redirect URI     : ${REDIRECT_URI}`);
    console.log(`   Scopes           : ${SCOPES.join(", ")}`);
    console.log("\nOpen this consent URL in your browser:\n");
    console.log(authUrl);
    console.log("\nNext steps:");
    console.log("  1. Sign in and select the UpRank by FintekPro (@uprankbyfintekpro) brand/channel account (NOT @fintekprogurukul).");
    console.log("  2. Click Allow / Continue.");
    console.log("  3. Copy the redirected https://developers.google.com/oauthplayground/?code=... URL");
    console.log("     from your browser address bar (do NOT click Exchange inside OAuth Playground).");
    console.log('  4. Run: node scripts/reauthorize-youtube-oauth.mjs --code "<PASTED_URL_OR_CODE>"\n');

    if (shouldOpen && process.platform === "darwin") {
      try {
        execFileSync("open", [authUrl], { stdio: "ignore" });
        console.log("🌐 Opened consent URL in your default browser.");
      } catch (err) {
        console.warn(`⚠️  Could not auto-open browser (${err.message}). Open the URL above manually.`);
      }
    }
    return;
  }

  if (!clientSecret) {
    console.error("❌ Missing YOUTUBE_CLIENT_SECRET (or GOOGLE_CALENDAR_CLIENT_SECRET) in .env.youtube / .env.");
    process.exit(1);
  }

  const authCode = extractAuthCode(codeInput);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: authCode,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT_URI,
      grant_type: "authorization_code",
    }),
  });

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    console.error(`❌ OAuth token exchange failed: ${tokenData.error || "unknown"} (${tokenData.error_description || tokenRes.status})`);
    process.exit(1);
  }
  if (!tokenData.refresh_token) {
    console.error("❌ Google did not return a refresh_token. Re-run with the --open URL (prompt=consent) and approve again.");
    process.exit(1);
  }

  // Dual-Channel Firewall verification (MUST be @fintekpro)
  const chRes = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const chData = await chRes.json();
  if (!chRes.ok || !Array.isArray(chData.items) || chData.items.length === 0) {
    console.error(`❌ Could not verify YouTube channel ownership (HTTP ${chRes.status}). Aborting before writing secrets.`);
    process.exit(1);
  }

  const channel = chData.items[0];
  const channelId = channel.id;
  const channelTitle = channel.snippet?.title || "(unknown)";
  const channelHandle = channel.snippet?.customUrl || "";

  if (channelId === FORBIDDEN_GURUKUL_ID) {
    console.error(`❌ DUAL-CHANNEL FIREWALL BLOCK: Authorized channel is ${channelTitle} (${channelId}, @fintekprogurukul).`);
    console.error(`   Refusing to overwrite @fintekpro (${EXPECTED_CHANNEL_ID}) credentials. Re-authorize and pick @fintekpro.`);
    process.exit(1);
  }
  if (channelId !== EXPECTED_CHANNEL_ID) {
    console.error(`❌ DUAL-CHANNEL FIREWALL BLOCK: Authorized channel is ${channelTitle} ${channelHandle} (${channelId}).`);
    console.error(`   Expected ${EXPECTED_CHANNEL_ID} (@fintekpro). Aborting before writing secrets.`);
    process.exit(1);
  }

  writeEnvYoutube({
    YOUTUBE_CLIENT_ID: clientId,
    YOUTUBE_CLIENT_SECRET: clientSecret,
    YOUTUBE_REFRESH_TOKEN: tokenData.refresh_token,
  });

  console.log(`✅ Verified YouTube channel : ${channelTitle} ${channelHandle} (${channelId})`);
  console.log(`✅ Updated .env.youtube     : mode 0600 (refresh_token length: ${tokenData.refresh_token.length} chars, redacted)`);

  if (skipGcp) {
    console.log("⏭️  Skipped GCP Secret Manager update (--skip-gcp).");
  } else {
    const ver = updateGcpSecret(tokenData.refresh_token);
    console.log(`✅ Updated GCP Secret       : ${SECRET_NAME} version ${ver} (project: ${GCP_PROJECT})`);
  }
}

main().catch((err) => {
  console.error(`❌ ${err.message}`);
  process.exit(1);
});

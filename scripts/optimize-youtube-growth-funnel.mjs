#!/usr/bin/env node
/**
 * FintekPro Autonomous YouTube Growth & Revenue Funnel Optimizer (YT-SOP v2.2.0)
 *
 * Fixes key live channel growth & monetization bottlenecks discovered in telemetry audit:
 *   1. Replaces legacy `partner.fintekpro.com` login-wall CTAs with direct public storefront
 *      `https://uprank.fintekpro.com` (deep-linked to NISM/IRDAI/CFP/FRM tracks + Free Sample Mocks).
 *   2. Injects valid `00:00`-anchored YouTube Chapters on any video missing them (for Google Key Moments).
 *   3. Upgrades channel branding keywords to include IRDAI, IC-38, BQP, CFP, FRM & all 16 NISM series.
 *   4. Seeds engaging 1-Mark Exam Quiz comments on comment-less videos to boost comment velocity.
 *
 * Usage:
 *   node scripts/optimize-youtube-growth-funnel.mjs --dry-run
 *   node scripts/optimize-youtube-growth-funnel.mjs --descriptions-only
 *   node scripts/optimize-youtube-growth-funnel.mjs --comments-only --max 25
 *   node scripts/optimize-youtube-growth-funnel.mjs --all --max-comments 30
 *
 * Compliant with YT-SOP v2.2.0, BRAND-POLICY v1.0 & GCR v1.0 (idempotent checkpointing, max-3 backoff retries).
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const STATE_PATH = path.join(ROOT, "exports/.yt_growth_opt_state.json");

const DRY_RUN = process.argv.includes("--dry-run");
const DESC_ONLY = process.argv.includes("--descriptions-only");
const COMMENTS_ONLY = process.argv.includes("--comments-only");
const RUN_ALL = process.argv.includes("--all") || (!DESC_ONLY && !COMMENTS_ONLY);
const MAX_COMMENTS = (() => {
  const i = process.argv.indexOf("--max-comments");
  if (i !== -1 && process.argv[i + 1]) return Number(process.argv[i + 1]) || 30;
  const j = process.argv.indexOf("--max");
  if (j !== -1 && process.argv[j + 1]) return Number(process.argv[j + 1]) || 30;
  return 30;
})();

const UPGRADED_CHANNEL_KEYWORDS = [
  '"UpRank by FintekPro"',
  '"Continuing Education"',
  '"CPE credits"',
  '"ICAI CPE"',
  '"ICSI"',
  '"ICMAI"',
  '"NISM exam prep"',
  '"NISM Series V-A"',
  '"NISM Series V-D"',
  '"NISM Series VIII"',
  '"NISM Series XV"',
  '"NISM Series X-A"',
  '"NISM Series X-B"',
  '"NISM Series XXI-A"',
  '"NISM Series XIX-A"',
  '"IRDAI POSP"',
  '"IC-38 exam"',
  '"Broker BQP"',
  '"CFP India"',
  '"CFA"',
  '"FRM Part 1"',
  '"IIBF"',
  '"IBBI"',
  '"SEBI certification"',
  '"MFD India"',
].join(" ");

/**
 * Loads env key-value pairs safely without exposing secrets.
 * @param {string} p
 * @returns {Record<string, string>}
 */
function loadEnvFile(p) {
  if (!fs.existsSync(p)) return {};
  const map = {};
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    map[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

/**
 * Retrying HTTP fetch with exponential backoff (GCR v1.0).
 * @param {string} url
 * @param {RequestInit} opts
 * @param {number} maxAttempts
 * @returns {Promise<Response>}
 */
async function fetchWithRetry(url, opts, maxAttempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fetch(url, opts);
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, attempt - 1)));
      }
    }
  }
  throw lastErr;
}

/**
 * Refreshes YouTube OAuth2 access token.
 * @returns {Promise<string>}
 */
async function getAccessToken() {
  const env = { ...loadEnvFile(path.join(ROOT, ".env")), ...loadEnvFile(path.join(ROOT, ".env.youtube")) };
  const res = await fetchWithRetry("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID || env.GOOGLE_CALENDAR_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET || env.GOOGLE_CALENDAR_CLIENT_SECRET,
      refresh_token: env.YOUTUBE_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
  });
  const tok = await res.json();
  if (!tok.access_token) throw new Error(`OAuth refresh failed: ${tok.error || "unknown"}`);
  return tok.access_token;
}

/**
 * Resolves the highest-converting FintekPro Academy storefront URL for a given video title.
 * @param {string} title
 * @returns {{ url: string, trackLabel: string }}
 */
function resolveAcademyTarget(title) {
  if (/Series\s+V-D|MF-SIF/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-vd-sif", trackLabel: "NISM Series V-D" };
  if (/Series\s+V-A/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-va-mfd", trackLabel: "NISM Series V-A" };
  if (/Series\s+VIII/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-viii-ed", trackLabel: "NISM Series VIII" };
  if (/Series\s+XV\b/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-xv-ra", trackLabel: "NISM Series XV" };
  if (/Series\s+X-A/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-xa-ia1", trackLabel: "NISM Series X-A" };
  if (/Series\s+X-B/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-xb-ia2", trackLabel: "NISM Series X-B" };
  if (/Series\s+XXI-A/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-xxia-pms", trackLabel: "NISM Series XXI-A" };
  if (/Series\s+XIX|AIF/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-xixa-aif1", trackLabel: "NISM Series XIX-A/B" };
  if (/Series\s+IV\b/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-iv-ird", trackLabel: "NISM Series IV" };
  if (/Series\s+I\b|Currency/i.test(title)) return { url: "https://uprank.fintekpro.com/nism/series-i-cd", trackLabel: "NISM Series I" };
  if (/IRDAI|POSP|IC-38|Broker\s+BQP/i.test(title)) return { url: "https://uprank.fintekpro.com/tracks/irdai", trackLabel: "IRDAI 2024 Suite" };
  if (/CFP/i.test(title)) return { url: "https://uprank.fintekpro.com/tracks/cfp-india", trackLabel: "CFP® India" };
  if (/CFA/i.test(title)) return { url: "https://uprank.fintekpro.com/tracks/cfa-level1", trackLabel: "CFA® Level 1" };
  if (/FRM/i.test(title)) return { url: "https://uprank.fintekpro.com/tracks/frm-part1", trackLabel: "FRM® Part 1" };
  if (/CPE|Continuing\s+Education/i.test(title)) return { url: "https://uprank.fintekpro.com/tracks/ce-nism-cpe-renewal", trackLabel: "UpRank CE Renewal" };
  return { url: "https://uprank.fintekpro.com/tracks/nism", trackLabel: "UpRank by FintekPro" };
}

/**
 * Rewrites description to fix the uprank.fintekpro.com revenue CTA and inject 00:00 chapters if absent.
 * Preserves existing disclaimers and avoids angle brackets (< / >).
 * @param {object} v
 * @returns {{ updated: boolean, newDesc: string, changes: string[] }}
 */
function optimizeDescription(v) {
  let desc = v.snippet.description || "";
  const changes = [];
  const { url, trackLabel } = resolveAcademyTarget(v.snippet.title || "");

  // 0. Migrate any existing academy.fintekpro.com links & legacy branding/coupons to UpRank by FintekPro
  if (/academy\.fintekpro\.com/i.test(desc)) {
    desc = desc.replace(/academy\.fintekpro\.com/gi, "uprank.fintekpro.com");
    changes.push("migrated_academy_to_uprank_url");
  }
  if (/FintekPro Academy|#FintekProAcademy|\bEARLYBIRD25\b/i.test(desc)) {
    desc = desc
      .replace(/Subscribe to FintekPro Academy/gi, "Subscribe to UpRank by FintekPro")
      .replace(/FintekPro Academy/gi, "UpRank by FintekPro")
      .replace(/#FintekProAcademy\b/gi, "#UpRankByFintekPro")
      .replace(/youtube\.com\/@fintekpro\b/gi, "youtube.com/@uprankbyfintekpro")
      .replace(/\bEARLYBIRD25\b/g, "UPRANK20")
      .replace(/25% OFF/g, "20% OFF");
    changes.push("updated_brand_copy_to_uprank");
  }

  // 1. Replace legacy partner.fintekpro.com link with public UpRank storefront link
  if (!/uprank\.fintekpro\.com/i.test(desc)) {
    if (/https?:\/\/partner\.fintekpro\.com[^\s]*/i.test(desc)) {
      desc = desc.replace(/https?:\/\/partner\.fintekpro\.com[^\s]*/gi, url);
      changes.push("upgraded_partner_to_uprank_url");
    } else {
      desc = `${desc.trim()}\n\nPractice Free ${trackLabel} Sample Mocks & Formula Sheets: ${url}`;
      changes.push("appended_uprank_url");
    }
  }

  // 2. Add top-of-description conversion CTA line if first 280 chars lack uprank.fintekpro.com
  const topFold = desc.slice(0, 280);
  if (!/uprank\.fintekpro\.com/i.test(topFold)) {
    const ctaBanner = `Free ${trackLabel} Mock Tests & Formula Cheat Sheets: ${url}\n\n`;
    desc = ctaBanner + desc.trim();
    changes.push("added_above_fold_uprank_cta");
  }

  // 3. Inject 00:00-anchored chapters if missing
  if (!/(?:^|\n)00?:00\s/.test(desc)) {
    const cleanTitle = (v.snippet.title || "Core Concept").replace(/[<>]/g, "").slice(0, 58);
    const chapterBlock = [
      "",
      "Chapters:",
      `00:00 ${cleanTitle}`,
      "00:30 Core Regulatory Formula & Worked Example",
      "01:05 High-Yield Exam Traps & Quick Revision",
    ].join("\n");
    desc = `${desc.trim()}\n${chapterBlock}`;
    changes.push("added_00_00_chapters");
  }

  // Sanitize any stray angle brackets per YouTube rule
  const sanitized = desc.replace(/[<>]/g, "").slice(0, 4950);
  return { updated: changes.length > 0 && sanitized !== (v.snippet.description || ""), newDesc: sanitized, changes };
}

/**
 * Generates an engaging, policy-compliant 1-Mark Exam Question comment for a video.
 * @param {object} v
 * @returns {string}
 */
function buildEngagementComment(v) {
  const title = v.snippet.title || "";
  const { url, trackLabel } = resolveAcademyTarget(title);

  if (/Series\s+XV\b/i.test(title)) {
    return [
      "1-MARK NISM SERIES XV QUICK CHECK:",
      "Under SEBI (Research Analysts) Reg 20 & BSE RAASB guidelines, what minimum historical daily closing price chart is required in a research report for stocks covered for >=1 year?",
      "A) 1 Year   B) 2 Years   C) 3 Years   D) 5 Years",
      "",
      `Reply A, B, C, or D below! Practice 100+ Free & Pro ${trackLabel} MCQs + Cheat Sheets here: ${url}`,
    ].join("\n");
  }
  if (/Series\s+VIII|Option|Derivatives/i.test(title)) {
    return [
      "1-MARK NISM SERIES VIII QUICK CHECK:",
      "Which Option Greek measures the rate of change of an option's Delta for a 1-point move in the underlying asset?",
      "A) Theta   B) Vega   C) Gamma   D) Rho",
      "",
      `Reply A, B, C, or D below! Take a Free ${trackLabel} CBT Mock Test here: ${url}`,
    ].join("\n");
  }
  if (/Series\s+X-A|Series\s+X-B/i.test(title)) {
    return [
      "1-MARK NISM INVESTMENT ADVISER QUICK CHECK:",
      "Under SEBI (IA) 2024-2025 amendments, what is the revised annual fixed-fee ceiling per client family (before CII revision) vs AUA ceiling?",
      "A) ₹1.25L or 2% AUA   B) ₹1.51L or 2.5% AUA   C) ₹2.00L or 3% AUA   D) No cap",
      "",
      `Reply A, B, C, or D below! Practice Free ${trackLabel} Caselet Mocks here: ${url}`,
    ].join("\n");
  }
  if (/Series\s+I\b|Currency/i.test(title)) {
    return [
      "1-MARK NISM SERIES I CURRENCY QUICK CHECK:",
      "What is the standard contract size of 1 lot of NSE/BSE USD-INR Currency Futures?",
      "A) USD 100   B) USD 500   C) USD 1,000   D) USD 10,000",
      "",
      `Reply A, B, C, or D below! Practice Free ${trackLabel} MCQs here: ${url}`,
    ].join("\n");
  }
  if (/CFP/i.test(title) || /TAX 2025-26/i.test(title)) {
    return [
      "1-MARK CFP® INDIA QUICK CHECK:",
      "If an Indian portfolio earns 12% nominal return and inflation is 6%, what is the EXACT Fisher real rate of return?",
      "A) 6.00%   B) 5.66%   C) 5.88%   D) 6.36%",
      "",
      `Reply A, B, C, or D below! Practice Free ${trackLabel} Sample Mocks & Formula Simulators: ${url}`,
    ].join("\n");
  }
  if (/IRDAI|IC-38|POSP|BQP/i.test(title)) {
    return [
      "1-MARK IRDAI 2024 QUICK CHECK:",
      "Under the IRDAI Policyholder Protection Regulations 2024, what is the uniform free-look period across life and health policies (>=1-year term, physical & electronic)?",
      "A) 15 days   B) 21 days   C) 30 days   D) 45 days",
      "",
      `Reply A, B, C, or D below! Practice Free ${trackLabel} Sample Mocks & Cheat Sheets: ${url}`,
    ].join("\n");
  }
  if (/Series\s+IV\b|Bond|Duration|Money Market/i.test(title)) {
    return [
      "1-MARK NISM SERIES IV IRD QUICK CHECK:",
      "If market yields fall by 50 bps (0.50%), what happens to the price of a bond with a Modified Duration of 6 years?",
      "A) Falls ~3%   B) Rises ~3%   C) Rises ~6%   D) Unchanged",
      "",
      `Reply A, B, C, or D below! Practice Free ${trackLabel} MCQs here: ${url}`,
    ].join("\n");
  }
  return [
    `1-MARK ${trackLabel.toUpperCase()} QUICK CHECK:`,
    "Under Finance (No. 2) Act 2024 (effective July 23, 2024), what is the LTCG tax rate on equity mutual funds held >12 months above the ₹1.25 Lakh annual exemption?",
    "A) 10%   B) 12.5%   C) 15%   D) 20%",
    "",
    `Reply A, B, C, or D below! Practice Free ${trackLabel} Sample Mocks & Formula Sheets here: ${url}`,
  ].join("\n");
}

function loadState() {
  if (fs.existsSync(STATE_PATH)) {
    return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  }
  return { descriptionsUpdated: {}, commentsSeeded: {}, channelKeywordsUpdated: false };
}

function saveState(st) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(st, null, 2) + "\n");
}

async function main() {
  const token = await getAccessToken();
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const state = loadState();

  // 1. Fetch channel + uploads playlist
  const chRes = await fetchWithRetry(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,brandingSettings&mine=true",
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const chJson = await chRes.json();
  if (!chRes.ok || !chJson.items?.length) throw new Error(`Channel fetch failed: ${JSON.stringify(chJson)}`);
  const ch = chJson.items[0];
  const uploadsPl = ch.contentDetails.relatedPlaylists.uploads;

  // 2. Fetch all uploaded video IDs
  const videoIds = [];
  let pageToken = "";
  while (videoIds.length < 350) {
    const r = await fetchWithRetry(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${uploadsPl}&maxResults=50${pageToken ? `&pageToken=${pageToken}` : ""}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const d = await r.json();
    if (!r.ok) throw new Error(`Uploads fetch failed: ${JSON.stringify(d)}`);
    for (const item of d.items || []) videoIds.push(item.contentDetails.videoId);
    if (!d.nextPageToken) break;
    pageToken = d.nextPageToken;
  }

  // 3. Batch fetch full video snippets & stats
  const videos = [];
  for (let i = 0; i < videoIds.length; i += 50) {
    const r = await fetchWithRetry(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,status&id=${videoIds.slice(i, i + 50).join(",")}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const d = await r.json();
    if (!r.ok) throw new Error(`Videos fetch failed: ${JSON.stringify(d)}`);
    for (const v of d.items || []) {
      const isScheduled = v.status?.privacyStatus === "private" && Boolean(v.status?.publishAt);
      if (v.status?.privacyStatus === "public" || isScheduled) videos.push(v);
    }
  }

  let descPlanned = 0;
  let descDone = 0;
  let commentsPlanned = 0;
  let commentsDone = 0;

  // 4. Upgrade channel branding keywords (once)
  if ((RUN_ALL || DESC_ONLY) && !state.channelKeywordsUpdated) {
    if (DRY_RUN) {
      console.log(JSON.stringify({ event: "YT_GROWTH_DRY_CHANNEL_KEYWORDS", keywordsLen: UPGRADED_CHANNEL_KEYWORDS.length }));
    } else {
      const updRes = await fetchWithRetry("https://www.googleapis.com/youtube/v3/channels?part=brandingSettings", {
        method: "PUT",
        headers,
        body: JSON.stringify({
          id: ch.id,
          brandingSettings: {
            ...ch.brandingSettings,
            channel: {
              ...(ch.brandingSettings?.channel || {}),
              keywords: UPGRADED_CHANNEL_KEYWORDS,
            },
          },
        }),
      });
      if (updRes.ok) {
        state.channelKeywordsUpdated = true;
        saveState(state);
        console.log(JSON.stringify({ event: "YT_GROWTH_CHANNEL_KEYWORDS_UPDATED", status: "ok" }));
      } else {
        console.warn(JSON.stringify({ event: "YT_GROWTH_CHANNEL_KEYWORDS_WARN", status: updRes.status, body: await updRes.text() }));
      }
    }
  }

  // 5. Upgrade descriptions & missing 00:00 chapters
  if (RUN_ALL || DESC_ONLY) {
    for (const v of videos) {
      if (state.descriptionsUpdated[v.id]) continue;
      const { updated, newDesc, changes } = optimizeDescription(v);
      if (!updated) {
        state.descriptionsUpdated[v.id] = "already_ok";
        if (!DRY_RUN) saveState(state);
        continue;
      }
      descPlanned++;
      if (DRY_RUN) continue;

      const body = {
        id: v.id,
        snippet: {
          title: v.snippet.title,
          description: newDesc,
          categoryId: v.snippet.categoryId || "27",
          tags: v.snippet.tags || [],
          defaultLanguage: v.snippet.defaultLanguage || "en-IN",
          defaultAudioLanguage: v.snippet.defaultAudioLanguage || "en-IN",
        },
      };
      const uRes = await fetchWithRetry("https://www.googleapis.com/youtube/v3/videos?part=snippet", {
        method: "PUT",
        headers,
        body: JSON.stringify(body),
      });
      if (!uRes.ok) {
        const errTxt = await uRes.text();
        console.warn(JSON.stringify({ event: "YT_GROWTH_DESC_STOP", videoId: v.id, status: uRes.status, err: errTxt.slice(0, 220) }));
        if (uRes.status === 403 && /quotaExceeded/i.test(errTxt)) break;
        continue;
      }
      state.descriptionsUpdated[v.id] = new Date().toISOString();
      saveState(state);
      descDone++;
      if (descDone % 10 === 0) {
        console.log(JSON.stringify({ event: "YT_GROWTH_DESC_PROGRESS", descDone, changes }));
      }
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  // 6. Seed interactive 1-Mark Exam Quiz comments on comment-less videos (sorted newest + highest-view first)
  if (RUN_ALL || COMMENTS_ONLY) {
    const candidates = videos
      .filter((v) => Number(v.statistics?.commentCount || 0) === 0 && !state.commentsSeeded[v.id])
      .sort((a, b) => Number(b.statistics?.viewCount || 0) - Number(a.statistics?.viewCount || 0));

    for (const v of candidates.slice(0, MAX_COMMENTS)) {
      commentsPlanned++;
      if (DRY_RUN) continue;
      const text = buildEngagementComment(v);
      const cRes = await fetchWithRetry("https://www.googleapis.com/youtube/v3/commentThreads?part=snippet", {
        method: "POST",
        headers,
        body: JSON.stringify({
          snippet: {
            videoId: v.id,
            topLevelComment: { snippet: { textOriginal: text } },
          },
        }),
      });
      if (!cRes.ok) {
        const errTxt = await cRes.text();
        console.warn(JSON.stringify({ event: "YT_GROWTH_COMMENT_STOP", videoId: v.id, status: cRes.status, err: errTxt.slice(0, 220) }));
        if (cRes.status === 403 && /quotaExceeded/i.test(errTxt)) break;
        continue;
      }
      state.commentsSeeded[v.id] = new Date().toISOString();
      saveState(state);
      commentsDone++;
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  console.log(
    JSON.stringify({
      event: "YT_GROWTH_OPT_SUMMARY",
      dryRun: DRY_RUN,
      totalPublicVideos: videos.length,
      descPlanned,
      descDone,
      commentsPlanned,
      commentsDone,
    })
  );
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_GROWTH_OPT_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

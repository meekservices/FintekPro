#!/usr/bin/env node
/**
 * FintekPro Phase B6 (YT-SOP v2.0.0) Automated Uploader: NISM Series XXI-A (PMS Distributors)
 * Units 7–12 (63% Core PMS + Units 1–6 $0 Reuse = 12/12 = 100/100 Marks!)
 *
 * YT-SOP v2.0.0 Enhancements:
 * - 8.5s thumbnail API pacing (eliminates YouTube 429 uploadRateLimitExceeded bursts)
 * - Auto-posts verified Active-Recall Quiz MCQ comment when token has youtube.force-ssl
 * - Strict angle-bracket / title-length / 00:00 chapter guard in --dry-run
 *
 * Usage:
 *   node scripts/upload-nism-phaseB6-youtube.mjs --dry-run
 *   node scripts/upload-nism-phaseB6-youtube.mjs
 *   node scripts/upload-nism-phaseB6-youtube.mjs --apply-thumbnails
 */

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXP = path.join(ROOT, "exports");
const THUMB_DIR = path.join(ROOT, "assets/youtube/thumbnails");
const ALL_IDS_PATH = path.join(ROOT, "server/services/nism-all-youtube-ids.json");
const DRY_RUN = process.argv.includes("--dry-run");
const APPLY_THUMBS_ONLY = process.argv.includes("--apply-thumbnails");

const SERIES_XXIA_PLAYLIST_TITLE = "NISM Series XXI-A: PMS Distributors | 2026 SEBI Regs & Quick Revision";
const SERIES_XXIA_PLAYLIST_DESC = [
  "Complete 12/12 above-institutional-grade quick revision & worked numericals for NISM Series XXI-A: Portfolio Management Services (PMS) Distributors Certification Examination.",
  "",
  "Aligned with SEBI (Portfolio Managers) Regulations, 2026 (eff. Apr 1, 2027), APMI TWRR/Benchmark/High Water Mark Circulars, ₹50L Standard vs ₹25L PRIM route, and Finance Act 2024–2026 Taxation.",
  "",
  "Practice 100+ PMS Distributor Mock Questions & Track LMS Progress: https://partner.fintekpro.com",
  "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
  "",
  "© FintekPro (fintekpro.com) — Educational material only. PMS & securities investments carry market risk.",
  "",
  "#NISMSeriesXXIA #PMSDistributors #FintekPro",
].join("\n");

const PHASE_B6_UNITS = [
  {
    unit: 7,
    file: "NISM_XXIA_U07_Role_of_PMS_50L_PRIM_25L_2026_16x9_v01",
    title: "NISM Series XXI-A Unit 7: ₹50L PMS vs ₹25L PRIM & 2026 Regs (2-Min)",
    summary: "Master 10 marks of NISM Series XXI-A updated for SEBI (Portfolio Managers) Regulations, 2026 (eff. Apr 1, 2027): Discretionary vs Non-Discretionary vs Advisory PMS, ₹50L Standard minimum vs new ₹25L PRIM mutual-fund-only route, segregated Demat custody, and expanded 2026 asset classes (IPOs, LRS foreign assets, derivatives up to 1.25x AUM).",
    chapters: [
      "00:00 7.1 Discretionary, Non-Discretionary, Advisory & ₹50L vs ₹25L PRIM",
      "00:55 7.2 Segregated Demat Custody & 2026 Expanded Asset Classes (1.25x)",
      "01:44 7.3 Ideal HNI Profile, Advisory Execution Trap & 1-Mark Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (Unit 7): B — ₹50 lakh for Standard PMS and ₹25 lakh for SEBI's new 2026 PRIM mutual-fund-only route (direct MF plans, ETFs & index funds). Practice full mocks at https://partner.fintekpro.com",
    tags: ["NISM Series XXI-A", "PMS Distributors Exam", "SEBI PMS Regulations 2026", "PRIM 25 Lakh PMS", "Discretionary vs Non Discretionary PMS", "Portfolio Management Services India", "FintekPro"],
  },
  {
    unit: 8,
    file: "NISM_XXIA_U08_PMS_Operations_Direct_HWM_Worked_16x9_v01",
    title: "NISM Series XXI-A Unit 8: High Water Mark ₹0 Trap & Direct PMS (2-Min)",
    summary: "Crack 13 marks of PMS Operations: mandatory zero-commission Direct Onboarding, SEBI Disclosure Document & independent Custodians, worked High Water Mark numeric (₹100L to ₹120L to ₹90L to ₹115L = ₹0 Year 3 fee!), quarterly performance fee billing floor, and 3%-2%-1%-0% exit load caps.",
    chapters: [
      "00:00 8.1 Zero-Commission Direct Onboarding, Disclosure Doc & Custodian",
      "00:46 8.2 Worked High Water Mark Numeric (₹120L Peak → ₹0 Y3 Fee)",
      "01:30 8.3 Quarterly Fee Floor, 3-2-1-0% Exit Load Cap & Cash Ban Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (Unit 8): C — ₹0 performance fee in Year 3! Under SEBI's High Water Mark rule over the life of the investment, no performance fee can be charged until value rises strictly above the ₹120L historical peak. Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XXI-A", "High Water Mark PMS Calculation", "PMS Direct Onboarding", "PMS Exit Load Cap SEBI", "SEBI Portfolio Manager Custodian", "Hurdle Rate PMS", "FintekPro"],
  },
  {
    unit: 9,
    file: "NISM_XXIA_U09_Portfolio_Process_IPS_Rebalancing_16x9_v01",
    title: "NISM Series XXI-A Unit 9: IPS (LLTTU), SAA & Rebalancing — 15 Marks",
    summary: "Master the #1 highest-weightage unit (15 marks) of NISM Series XXI-A: Investment Policy Statement (Return/Risk Objectives + LLTTU 5 constraints), Strategic vs Tactical Asset Allocation & Core-Satellite portfolios, Calendar vs ±5% Threshold Rebalancing, and client-level PMS churn tax/impact cost traps.",
    chapters: [
      "00:00 9.1 Investment Policy Statement (IPS) & 5 LLTTU Constraints",
      "00:43 9.2 Strategic (SAA) vs Tactical (TAA) & Core-Satellite Sleeves",
      "01:22 9.3 Calendar vs ±5% Threshold Rebalancing, Churn Tax & Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (Unit 9): B — LLTTU stands for Liquidity, Legal/Regulatory, Time Horizon, Tax Status, and Unique Client Preferences inside an institutional IPS. Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XXI-A", "Investment Policy Statement IPS", "LLTTU Constraints Portfolio", "Strategic vs Tactical Asset Allocation", "Core Satellite Portfolio PMS", "Threshold vs Calendar Rebalancing", "FintekPro"],
  },
  {
    unit: 10,
    file: "NISM_XXIA_U10_Performance_TWRR_APMI_Sharpe_Alpha_16x9_v01",
    title: "NISM Series XXI-A Unit 10: 32% Worked TWRR, APMI TRI & Ratios (2-Min)",
    summary: "Crack 10 marks of PMS Performance Evaluation: worked SEBI-mandated TWRR numeric (+10% & +20% = 32.0% exact vs XIRR cash-flow timing), APMI single-benchmark TRI standardization & annual performance audits, plus Sharpe, Treynor, Information Ratio & Jensen's Alpha exam traps.",
    chapters: [
      "00:00 10.1 Worked 32.0% TWRR Numeric vs MWRR / XIRR Cash-Flow Bias",
      "00:48 10.2 APMI Standardized TRI Benchmarks & Annual Performance Audits",
      "01:29 10.3 Sharpe vs Treynor vs Information Ratio, Jensen Alpha & Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (Unit 10): C — 32.0%! TWRR links sub-period returns multiplicatively: (1 + 0.10) × (1 + 0.20) − 1 = 32.0% (never add 10% + 20%!). Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XXI-A", "TWRR Formula PMS India", "TWRR vs XIRR MWRR", "APMI PMS Benchmarks TRI", "Sharpe vs Treynor Ratio", "Jensens Alpha Information Ratio", "FintekPro"],
  },
  {
    unit: 11,
    file: "NISM_XXIA_U11_PMS_Taxation_PassThrough_2026_Fees_16x9_v01",
    title: "NISM Series XXI-A Unit 11: PMS Tax 2026 & Non-Deductible Fees (2-Min)",
    summary: "Master 5 high-scoring marks of PMS Taxation updated for Finance Act 2024–2026: investor-level pass-through churn tax vs Mutual Fund deferral, 12.5% §112A LTCG above ₹1.25L, 20% §111A STCG, Union Budget 2026 Buyback Capital Gains reversal, and Section 48 non-deductibility of PMS management/performance fees & STT.",
    chapters: [
      "00:00 11.1 PMS Pass-Through Churn Tax vs Mutual Fund Tax Deferral",
      "00:37 11.2 2026 Equity Rates: 12.5% LTCG, 20% STCG & Budget 2026 Buybacks",
      "01:23 11.3 Section 48 Exam Killer: PMS Fees & STT NOT Deductible + Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (Unit 11): B — PMS Management Fees, Profit-Sharing Fees, GST & STT are NOT deductible under Section 48 when computing Capital Gains (only direct brokerage/transfer costs qualify). Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XXI-A", "PMS Taxation India 2026", "Are PMS Fees Tax Deductible", "PMS vs Mutual Fund Tax", "Section 112A 12.5 Percent LTCG", "Budget 2026 Buyback Tax", "FintekPro"],
  },
  {
    unit: 12,
    file: "NISM_XXIA_U12_SEBI_PMS_Regulations_2026_APMI_Ethics_16x9_v01",
    title: "NISM Series XXI-A Unit 12: ₹5Cr Net Worth, Trail-Only & APMI (2-Min)",
    summary: "Master 10 marks of SEBI Governance & Ethics: ₹5 crore continuous Net Worth, Principal & Compliance Officers, SEBI 2026 PMS Regulations, APMI APRN & 100% ban on upfront commissions (trail-only from client fees), 30%/20% associate investment caps with prior consent, SCORES 2.0 & SMART ODR, and the 10% negative marking rule.",
    chapters: [
      "00:00 12.1 ₹5 Crore Net Worth, APMI Membership & SEBI 2026 Governance",
      "00:44 12.2 APMI APRN, Zero Upfront Ban & Trail-Only Distributor Code",
      "01:22 12.3 30%/20% Associate Caps, SCORES/SMART ODR & 10% Neg Marking",
    ],
    quizComment: "1-Mark Quiz Verified Answer (Unit 12): B — SEBI bans upfront PMS commissions (trail-only paid strictly out of client fees) and mandates ₹5 crore continuous minimum Net Worth for Portfolio Managers. Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XXI-A", "SEBI PMS Net Worth 5 Crore", "APMI APRN Distributor Code", "PMS Trail Only Commission", "SEBI SCORES SMART ODR", "PMS Associate 30 Percent Cap", "FintekPro"],
  },
];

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

async function fetchWithRetry(url, opts, maxAttempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fetch(url, opts);
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        const delayMs = 1000 * Math.pow(2, attempt - 1);
        console.warn(JSON.stringify({ event: "YT_HTTP_RETRY", attempt, delayMs, message: err.message || String(err) }));
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

async function getAccessToken() {
  if (DRY_RUN) return "DRY_RUN_TOKEN";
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
  if (!tok.access_token) throw new Error(`OAuth refresh failed: ${JSON.stringify(tok)}`);
  return tok.access_token;
}

async function ensurePlaylist(token, title, description, existingId) {
  if (existingId) return existingId;
  const res = await fetchWithRetry("https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { title, description, defaultLanguage: "en-IN" }, status: { privacyStatus: "public" } }),
  });
  const pl = await res.json();
  if (!res.ok) throw new Error(`Playlist create failed: ${JSON.stringify(pl)}`);
  await new Promise((r) => setTimeout(r, 3000));
  return pl.id;
}

function buildDescription(item, playlistId) {
  return [
    item.summary,
    "",
    "Official NISM-Series-XXI-A: Portfolio Management Services (PMS) Distributors Certification",
    "Regulatory Alignment: SEBI (Portfolio Managers) Regulations, 2026 (eff. Apr 1, 2027) • APMI TWRR/HWM • Finance Act 2024–2026",
    "",
    "Chapters:",
    ...item.chapters,
    "",
    ...(playlistId ? [`Full Series XXI-A Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "Practice 100+ Series XXI-A Mock Questions & Track LMS Progress: https://partner.fintekpro.com",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
    "",
    "© FintekPro (fintekpro.com) — Educational material only. PMS & securities investments carry market risk.",
    "",
    "#NISMSeriesXXIA #PMSDistributors #SEBIPMS",
  ].join("\n");
}

async function main() {
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));
  allIds["nism-xxia"] = allIds["nism-xxia"] || { _playlistId: "" };

  if (DRY_RUN) {
    for (const item of PHASE_B6_UNITS) {
      if (item.title.length > 100) throw new Error(`Title >100 chars for Unit ${item.unit}`);
      if (/[<>]/.test(item.summary)) throw new Error(`Angle bracket in summary for Unit ${item.unit}`);
      if (!item.chapters[0].startsWith("00:00 ")) throw new Error(`Unit ${item.unit} must start at 00:00`);
      const mp4 = path.join(EXP, `${item.file}.mp4`);
      const srt = path.join(EXP, `${item.file}.srt`);
      const thumb = path.join(THUMB_DIR, `${item.file}.png`);
      console.log(JSON.stringify({
        dryRun: true,
        courseId: "nism-xxia",
        unit: item.unit,
        titleLen: item.title.length,
        mp4Exists: fs.existsSync(mp4),
        srtExists: fs.existsSync(srt),
        thumbExists: fs.existsSync(thumb),
      }));
    }
    return;
  }

  const token = await getAccessToken();

  if (APPLY_THUMBS_ONLY) {
    for (const item of PHASE_B6_UNITS) {
      const vid = allIds["nism-xxia"][String(item.unit)];
      const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
      if (!vid || vid.startsWith("reuse:") || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${vid}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      console.log(JSON.stringify({ event: "YT_B6_THUMB", unit: item.unit, videoId: vid, ok: tRes.ok, status: tRes.status }));
      await new Promise((r) => setTimeout(r, 8500)); // YT-SOP v2.0 thumbnail pacing (prevents 429 burst)
    }
    return;
  }

  const plId = await ensurePlaylist(token, SERIES_XXIA_PLAYLIST_TITLE, SERIES_XXIA_PLAYLIST_DESC, allIds["nism-xxia"]._playlistId);
  allIds["nism-xxia"]._playlistId = plId;
  fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));

  for (const item of PHASE_B6_UNITS) {
    if (allIds["nism-xxia"][String(item.unit)] && !allIds["nism-xxia"][String(item.unit)].startsWith("reuse:")) continue;
    const mp4Path = path.join(EXP, `${item.file}.mp4`);
    const srtPath = path.join(EXP, `${item.file}.srt`);
    const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
    if (!fs.existsSync(mp4Path)) {
      console.warn(JSON.stringify({ event: "YT_B6_SKIP_MISSING_MP4", unit: item.unit, mp4Path }));
      continue;
    }

    const stat = fs.statSync(mp4Path);
    const initRes = await fetchWithRetry("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(stat.size),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: {
          title: item.title,
          description: buildDescription(item, plId),
          tags: item.tags,
          categoryId: "27",
          defaultLanguage: "en-IN",
          defaultAudioLanguage: "en-IN",
        },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
      }),
    });
    if (!initRes.ok) throw new Error(`Upload init failed (${initRes.status}): ${await initRes.text()}`);
    const uploadUrl = initRes.headers.get("location");
    const putRes = await fetchWithRetry(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "Content-Length": String(stat.size) },
      body: fs.readFileSync(mp4Path),
    });
    const uploaded = await putRes.json();
    if (!putRes.ok) throw new Error(`Upload failed (${putRes.status}): ${JSON.stringify(uploaded)}`);

    await fetchWithRetry("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ snippet: { playlistId: plId, resourceId: { kind: "youtube#video", videoId: uploaded.id } } }),
    });

    if (fs.existsSync(thumbPath)) {
      await new Promise((r) => setTimeout(r, 8500)); // YT-SOP v2.0 thumbnail pacing
      const tRes = await fetchWithRetry(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      });
      if (!tRes.ok) console.warn(JSON.stringify({ event: "YT_B6_THUMB_WARN", unit: item.unit, status: tRes.status }));
    }

    if (fs.existsSync(srtPath)) {
      const capInit = await fetchWithRetry("https://www.googleapis.com/upload/youtube/v3/captions?uploadType=resumable&part=snippet", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ snippet: { videoId: uploaded.id, language: "en", name: "English (FintekPro Academy)", isDraft: false } }),
      });
      if (capInit.ok) {
        const capUrl = capInit.headers.get("location");
        await fetchWithRetry(capUrl, {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
          body: fs.readFileSync(srtPath),
        });
      } else {
        console.warn(JSON.stringify({ event: "YT_B6_CAPTION_WARN", unit: item.unit, status: capInit.status }));
      }
    }

    // YT-SOP v2.0: Auto-post verified Active-Recall Quiz answer comment if token permits
    if (item.quizComment) {
      const cRes = await fetchWithRetry("https://www.googleapis.com/youtube/v3/commentThreads?part=snippet", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ snippet: { videoId: uploaded.id, topLevelComment: { snippet: { textOriginal: item.quizComment } } } }),
      });
      if (!cRes.ok) console.warn(JSON.stringify({ event: "YT_B6_QUIZ_COMMENT_WARN", unit: item.unit, status: cRes.status }));
    }

    allIds["nism-xxia"][String(item.unit)] = uploaded.id;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));
    console.log(JSON.stringify({ event: "YT_B6_UPLOADED", unit: item.unit, videoId: uploaded.id, status: "ok" }));
  }

  execFileSync("node", [path.join(ROOT, "scripts/link-nism-all-youtube-chapters.mjs")], { stdio: "inherit" });
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_B6_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

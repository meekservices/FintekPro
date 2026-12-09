#!/usr/bin/env node
/**
 * FintekPro Phase B3 Automated Uploader: NISM Series X-B (Investment Adviser Level 2)
 *
 * Compliant with:
 * - YT-SOP v1.1.0 (FINTEK-POL-SOP-YT-2026-01 — Above Institutional Grade)
 * - SEBI Nomination Circular (May 29, 2026 eff. Sept 1, 2026 — 3-nominee cap)
 * - Finance Act 2025 (§87A ₹12L/₹12.75L rebate + special-rate trap; §50AA >65% debt)
 * - Union Budget 2026 (SGB secondary-market 12.5% LTCG; LRS/Tour 2% TCS eff. Apr 1, 2026)
 * - FintekPro Global Coding Rules (GCR v1.0: structured JSON logs, max-3 backoff retries)
 *
 * Usage:
 *   node scripts/upload-nism-phaseB3-youtube.mjs --dry-run
 *   node scripts/upload-nism-phaseB3-youtube.mjs
 *   node scripts/upload-nism-phaseB3-youtube.mjs --apply-thumbnails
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

const SERIES_XB_PLAYLIST_TITLE = "NISM Series X-B: Investment Adviser (Level 2) | 2026 Quick Revision & Caselets";
const SERIES_XB_PLAYLIST_DESC = [
  "Above-institutional-grade 7-unit quick revision & 2-mark caselet course for NISM Series X-B: Investment Adviser (Level 2) Certification Examination (2026).",
  "",
  "Updated for Finance Act 2025 (§87A ₹12L/₹12.75L rebate & special-rate trap, §50AA >65% debt carve-out), Union Budget 2026 (SGB secondary-market 12.5% LTCG & LRS/Tour 2% TCS), and SEBI's May 29, 2026 3-nominee circular.",
  "",
  "Practice Accredited Series X-B 2-Mark Caselets & Track LMS Progress: https://partner.fintekpro.com",
  "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
  "",
  "© FintekPro (fintekpro.com) — Educational material only. Securities & tax planning decisions carry market risk.",
  "",
  "#NISMSeriesXB #InvestmentAdviser #FintekPro",
].join("\n");

const PHASE_B3_NEW_CHAPTERS = [
  {
    ch: 1,
    file: "NISM_XB_Ch01_Securities_Markets_Indices_Performance_16x9_v01",
    title: "NISM Series X-B Unit 1: IPOs, Indices & Jensen's Alpha (2-Min | 2026)",
    summary: "Master 20% of NISM Series X-B: SEBI ICDR book-building quotas (Reg 6(1) 50/15/35 vs Reg 6(2)), Green Shoe (15%/30d), Free-Float indices, 10%/15%/20% circuit breakers, and worked Sharpe, Treynor & Jensen's Alpha (+1.60%).",
    chapters: [
      "00:00 1.1 SEBI ICDR Book Building (50/15/35) & Green Shoe",
      "00:40 1.2 Free-Float Indices & 10%/15%/20% Circuit Breakers",
      "01:14 1.3 Worked Numeric: Sharpe, Treynor & Jensen's Alpha",
    ],
    tags: ["NISM Series X-B", "Investment Adviser Level 2", "SEBI ICDR Book Building", "Green Shoe Option", "Market Wide Circuit Breaker", "Jensens Alpha", "Sharpe Treynor", "FintekPro"],
  },
  {
    ch: 2,
    file: "NISM_XB_Ch02_Operations_DDPI_NRI_LRS_TCS_2026_16x9_v01",
    title: "NISM Series X-B Unit 2: DDPI, NRI & 2026 LRS TCS (2-Min | 2026)",
    summary: "Master 12% of NISM Series X-B: T+1 clearing, 4-purpose DDPI vs PoA, SEBI May 29, 2026 3-nominee revision, FEMA NRE/NRO/FCNR(B) repatriation & TDS, and Budget 2026 LRS TCS (₹10L limit, 0% §80E, 2% edu/med/tour, 20% other).",
    chapters: [
      "00:00 2.1 T+1 Clearing, DDPI vs PoA & SEBI 2026 3-Nominee Cap",
      "00:47 2.2 FEMA NRI Accounts: NRE, NRO ($1M Cap) & FCNR(B)",
      "01:25 2.3 Union Budget 2026 LRS TCS Matrix (0% / 2% / 20%)",
    ],
    tags: ["NISM Series X-B", "DDPI SEBI", "SEBI Nomination 2026", "NRE NRO FCNR FEMA", "Budget 2026 LRS TCS 2 Percent", "SEBI RIA Level 2", "FintekPro"],
  },
  {
    ch: 3,
    file: "NISM_XB_Ch03_Tax_Planning_87A_12L_50AA_SGB_2026_16x9_v01",
    title: "NISM Series X-B Unit 3: §87A ₹12L Trap, §50AA & SGB 2026 (2-Min)",
    summary: "Master 2025–2026 personal tax planning for Series X-B: §115BAC ₹12L/₹12.75L §87A rebate & special-rate STCG/LTCG exclusion, §50AA 65%+ debt redefinition (Gold ETFs 12.5% LTCG), Budget 2026 SGB secondary-market 12.5% rule, §64 clubbing & 8-year loss carry-forward.",
    chapters: [
      "00:00 3.1 New Regime §87A ₹12L Rebate & Special-Rate Trap",
      "00:45 3.2 §111A/§112A & §50AA 65%+ Debt (Gold ETF Carve-Out)",
      "01:22 3.3 Budget 2026 SGB Secondary Rule, §64 Clubbing & Losses",
    ],
    tags: ["NISM Series X-B", "Section 87A 12 Lakh Special Rate", "Section 50AA 65 Percent Debt", "Gold ETF LTCG 12.5", "Budget 2026 SGB Secondary Market", "SEBI RIA Tax Planning", "FintekPro"],
  },
  {
    ch: 4,
    file: "NISM_XB_Ch04_Comprehensive_Financial_Estate_Trusts_16x9_v01",
    title: "NISM Series X-B Unit 4: Wills, Nomination & Family Trusts (2-Min)",
    summary: "Master 14% of NISM Series X-B: Why a nominee is strictly a trustee (never beneficial owner), §63 Will attestation & Probate (Mumbai/Kolkata/Chennai), Letter of Administration, and Private Family Trust taxation (Revocable §61–63 vs Irrevocable Specific vs Discretionary MMR §164).",
    chapters: [
      "00:00 4.1 Nomination vs Beneficial Ownership & Intestate Law",
      "00:40 4.2 §63 Unprivileged Will, Codicil & Mandatory Probate",
      "01:20 4.3 Private Family Trusts: Revocable vs Discretionary Tax",
    ],
    tags: ["NISM Series X-B", "Estate Planning India", "Nominee vs Will", "Indian Succession Act Section 63", "Private Family Trust Tax MMR", "SEBI RIA Level 2", "FintekPro"],
  },
  {
    ch: 5,
    file: "NISM_XB_Ch05_Product_Analysis_MPT_CAPM_Rebalancing_16x9_v01",
    title: "NISM Series X-B Unit 5: MPT, CAPM & CPPI Rebalancing (2-Min | 2026)",
    summary: "Master 20% of NISM Series X-B: Markowitz Efficient Frontier (ρ below +1), CML (σ) vs SML/CAPM (β), Strategic vs Tactical allocation, Buy-and-Hold vs Constant-Mix vs CPPI payoffs, worked ₹100L CPPI numeric, and Bullet/Ladder/Barbell bond strategies.",
    chapters: [
      "00:00 5.1 Markowitz Efficient Frontier, CML vs SML & CAPM",
      "00:46 5.2 Buy-and-Hold vs Constant-Mix vs CPPI Payoffs",
      "01:23 5.3 Worked ₹100L CPPI Numeric & Bond Ladder/Barbell",
    ],
    tags: ["NISM Series X-B", "Modern Portfolio Theory", "CAPM CML SML", "CPPI Rebalancing Numeric", "Constant Mix Strategy", "Bond Ladder Barbell Bullet", "FintekPro"],
  },
  {
    ch: 7,
    file: "NISM_XB_Ch07_RIA_Case_Studies_2Mark_Caselets_16x9_v01",
    title: "NISM Series X-B Unit 7: 64-Mark Caselet Masterclass (2-Min | 2026)",
    summary: "Crack the 64-mark 2-mark caselet section (8 caselets × 4 Qs, −0.50 negative mark) with 3 worked institutional problems: (1) 2-step ₹25L MBA inflation & ₹28,930/mo SIP, (2) Pre-Jul-2024 property 12.5% vs 20% CII 376 indexation choice, and (3) −0.47% post-tax real return FD trap.",
    chapters: [
      "00:00 7.1 Caselet 1: Multi-Goal MBA Inflation & ₹28,930/Mo SIP",
      "00:42 7.2 Caselet 2: Pre-2024 Property 12.5% vs 20% CII 376",
      "01:26 7.3 Caselet 3: 8% FD Post-Tax Exact Fisher (−0.47% Trap)",
    ],
    tags: ["NISM Series X-B Case Studies", "NISM X-B 2 Mark Caselets", "Property Indexation 12.5 vs 20 CII 376", "Post Tax Real Return Fisher", "SEBI RIA Level 2", "FintekPro"],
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
    "Official NISM-Series-X-B: Investment Adviser (Level 2) Certification",
    "Regulatory Alignment: SEBI 2026 Circulars • Finance Act 2025 (§87A/§50AA) • Union Budget 2026 (SGB & LRS TCS)",
    "",
    "Chapters:",
    ...item.chapters,
    "",
    ...(playlistId ? [`Full Series X-B Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "Accredited 2-Mark Caselets, Worked Numerics & RIA LMS Progress: https://partner.fintekpro.com",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
    "",
    "© FintekPro (fintekpro.com) — Educational material only. Securities investments & tax planning decisions are subject to market risk and statutory rules.",
    "",
    "#NISMSeriesXB #InvestmentAdviser #SEBIRIA",
  ].join("\n");
}

async function main() {
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));
  allIds["nism-xb"] = allIds["nism-xb"] || { _playlistId: "" };

  if (DRY_RUN) {
    for (const item of PHASE_B3_NEW_CHAPTERS) {
      if (item.title.length > 100) throw new Error(`Title >100 chars for Unit ${item.ch}`);
      if (!item.chapters[0].startsWith("00:00 ")) throw new Error(`Unit ${item.ch} must start at 00:00`);
      const mp4 = path.join(EXP, `${item.file}.mp4`);
      const srt = path.join(EXP, `${item.file}.srt`);
      const thumb = path.join(THUMB_DIR, `${item.file}.png`);
      console.log(JSON.stringify({
        dryRun: true,
        courseId: "nism-xb",
        unit: item.ch,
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
    for (const item of PHASE_B3_NEW_CHAPTERS) {
      const vid = allIds["nism-xb"][String(item.ch)];
      const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
      if (!vid || vid.startsWith("reuse:") || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${vid}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      console.log(JSON.stringify({ event: "YT_B3_THUMB", unit: item.ch, videoId: vid, ok: tRes.ok, status: tRes.status }));
    }
    return;
  }

  const plId = await ensurePlaylist(token, SERIES_XB_PLAYLIST_TITLE, SERIES_XB_PLAYLIST_DESC, allIds["nism-xb"]._playlistId);
  allIds["nism-xb"]._playlistId = plId;
  fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));

  for (const item of PHASE_B3_NEW_CHAPTERS) {
    if (allIds["nism-xb"][String(item.ch)] && !allIds["nism-xb"][String(item.ch)].startsWith("reuse:")) continue;
    const mp4Path = path.join(EXP, `${item.file}.mp4`);
    const srtPath = path.join(EXP, `${item.file}.srt`);
    const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
    if (!fs.existsSync(mp4Path)) {
      console.warn(JSON.stringify({ event: "YT_B3_SKIP_MISSING_MP4", unit: item.ch, mp4Path }));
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
      await new Promise((r) => setTimeout(r, 8500)); // YT-SOP v2.1 thumbnail pacing
      const tRes = await fetchWithRetry(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      });
      if (!tRes.ok) console.warn(JSON.stringify({ event: "YT_B3_THUMB_WARN", unit: item.ch, status: tRes.status }));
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
        console.warn(JSON.stringify({ event: "YT_B3_CAPTION_WARN", unit: item.ch, status: capInit.status }));
      }
    }

    allIds["nism-xb"][String(item.ch)] = uploaded.id;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));
    console.log(JSON.stringify({ event: "YT_B3_UPLOADED", unit: item.ch, videoId: uploaded.id, status: "ok" }));
  }

  execFileSync("node", [path.join(ROOT, "scripts/link-nism-all-youtube-chapters.mjs")], { stdio: "inherit" });
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_B3_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

#!/usr/bin/env node
/**
 * FintekPro Phase B5 Wave 2 Automated Uploader: NISM Series XV (Research Analyst)
 * Final 6 Chapters (Ch 1, 4, 5, 9, 11 Commodities, 13 Research Report = 26/100 Marks → Completes 15/15 = 100/100 Marks)
 *
 * Compliant with:
 * - YT-SOP v1.1.0 (FINTEK-POL-SOP-YT-2026-01 — Above Institutional Grade)
 * - Union Budget 2026 Buyback Tax Overhaul (eff. Apr 1, 2026), SEBI Bonus T+2 & SEBI RA Reg 19/20 (2025–2026)
 * - FintekPro Global Coding Rules (GCR v1.0: structured JSON logs, max-3 backoff retries)
 *
 * Usage:
 *   node scripts/upload-nism-phaseB5-w2-youtube.mjs --dry-run
 *   node scripts/upload-nism-phaseB5-w2-youtube.mjs
 *   node scripts/upload-nism-phaseB5-w2-youtube.mjs --apply-thumbnails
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

const SERIES_XV_PLAYLIST_TITLE = "NISM Series XV: Research Analyst | 2026 Quick Revision & RAASB Course";
const SERIES_XV_PLAYLIST_DESC = [
  "Complete 15/15 above-institutional-grade quick revision & worked numericals for NISM Series XV: Research Analyst Certification Examination (updated 15-chapter syllabus including Commodities & 15-mark Technical Analysis).",
  "",
  "Aligned with SEBI (Research Analysts) Third Amendment Regulations (Dec 16, 2024), 2025–2026 BSE RAASB Guidelines, SEBI Reg 19/20 Corroboration & AI Disclosures, and Union Budget 2026 Buyback Tax (eff. Apr 1, 2026).",
  "",
  "Practice 100+ Series XV Mock Questions & Track LMS Progress: https://partner.fintekpro.com",
  "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
  "",
  "© FintekPro (fintekpro.com) — Educational material only. Equity & commodity investments carry market risk.",
  "",
  "#NISMSeriesXV #ResearchAnalyst #FintekPro",
].join("\n");

const PHASE_B5_W2_CHAPTERS = [
  {
    ch: 1,
    file: "NISM_XV_Ch01_Research_Analyst_Profession_Buy_Sell_Side_16x9_v01",
    title: "NISM Series XV Ch 1: Buy-Side vs Sell-Side & UPSI Ethics (2-Min)",
    summary: "Kick off NISM Series XV: compare Sell-Side, Buy-Side (AMC/AIF/PMS), and Independent Research Analysts, combine Primary (channel checks, plant visits) with Secondary (Annual Reports, SEBI/RBI filings) research, and uphold SEBI PIT Chinese Walls against UPSI.",
    chapters: [
      "00:00 1.1 Sell-Side vs Buy-Side vs Independent Research Analysts",
      "00:39 1.2 Primary vs Secondary Research & Top Analyst Qualities",
      "01:11 1.3 SEBI UPSI Prohibition, Chinese Walls & Ethical Conduct",
    ],
    tags: ["NISM Series XV", "Research Analyst Profession", "Buy Side vs Sell Side Analyst", "Primary Secondary Equity Research", "SEBI UPSI Chinese Walls", "Research Analyst Exam", "FintekPro"],
  },
  {
    ch: 4,
    file: "NISM_XV_Ch04_Fundamentals_of_Research_TopDown_BottomUp_16x9_v01",
    title: "NISM Series XV Ch 4: Top-Down (EIC), Bottom-Up & Quant (2-Min)",
    summary: "Master 5 marks of research methodology: Top-Down EIC funnel (Economy, Industry, Company) vs Bottom-Up moat investing, Fundamental vs Technical vs Quantitative paradigms, and the 4-stage Institutional Investment Research Process (data gathering, 3-statement modeling, valuation, quarterly monitoring).",
    chapters: [
      "00:00 4.1 Top-Down (EIC Funnel) vs Bottom-Up Stock Selection",
      "00:33 4.2 Fundamental vs Technical vs Quantitative Research Lenses",
      "01:01 4.3 4-Stage Institutional Research Process & Monitoring",
    ],
    tags: ["NISM Series XV", "Top Down vs Bottom Up Investing", "EIC Framework Equity Research", "Fundamental Technical Quantitative", "Investment Research Process", "Research Analyst Exam", "FintekPro"],
  },
  {
    ch: 5,
    file: "NISM_XV_Ch05_Economic_Analysis_GDP_Inflation_RBI_Fiscal_16x9_v01",
    title: "NISM Series XV Ch 5: GDP, RBI 4%±2% CPI & Twin Deficits (2-Min)",
    summary: "Master 5 marks of macroeconomics: Real vs Nominal GDP (C+I+G+X-M & GDP Deflator), PMI above 50 & Business Cycles, RBI MPC 4% ± 2% Headline CPI targeting (Repo, CRR, SLR, OMO), Fiscal Deficit, Twin Deficits, and USD/INR plus Crude Oil impact across Indian sectors.",
    chapters: [
      "00:00 5.1 Real GDP Equation, PMI above 50, IIP & Business Cycles",
      "00:37 5.2 RBI MPC 4% ± 2% CPI Target, Repo, CRR, SLR & OMO",
      "01:08 5.3 Fiscal Deficit, Twin Deficits, USD/INR & Crude Oil Beta",
    ],
    tags: ["NISM Series XV", "Economic Analysis NISM XV", "RBI Monetary Policy CPI 4 Percent", "Fiscal Deficit Twin Deficit India", "GDP Deflator PMI Business Cycle", "Macroeconomics India", "FintekPro"],
  },
  {
    ch: 9,
    file: "NISM_XV_Ch09_Corporate_Actions_Bonus_Split_Buyback_2026_16x9_v01",
    title: "NISM Series XV Ch 9: ₹180 TERP, T+2 Bonus & 2026 Buybacks (2-Min)",
    summary: "Crack 5 marks of Corporate Actions updated for Union Budget 2026 (eff. Apr 1, 2026): 1:1 Bonus vs 1:2 Split balance-sheet mechanics (₹1,000 to ₹500), worked TERP Rights numeric (₹180), SEBI T+1 Ex-Date = Record Date & T+2 Bonus trading, plus Budget 2026 Capital Gains buyback tax (12.5% LTCG retail vs 22%/30% promoter levy).",
    chapters: [
      "00:00 9.1 1:1 Bonus Issue vs 1:2 Stock Split (FV & Reserves Test)",
      "00:39 9.2 Worked ₹180 TERP Rights Numeric, T+1 Ex-Date & T+2 Bonus",
      "01:16 9.3 Budget 2026 Buyback Tax (12.5% vs 22%/30%) & Demergers",
    ],
    tags: ["NISM Series XV", "Corporate Actions NISM", "TERP Rights Issue Formula", "Bonus Issue vs Stock Split", "Budget 2026 Buyback Tax India", "SEBI T+2 Bonus Trading", "FintekPro"],
  },
  {
    ch: 11,
    file: "NISM_XV_Ch11_Commodities_CostOfCarry_Contango_MCX_16x9_v01",
    title: "NISM Series XV Ch 11: Commodities, Cost of Carry & Contango (2-Min)",
    summary: "Master the brand-new 5-mark Chapter 11 of the updated 15-chapter Series XV syllabus: Hard (Crude, Gold, Copper) vs Soft/Agri commodities, MCX/NCDEX USD-INR & OPEC drivers, Cost-of-Carry formula with Convenience Yield (y), and Contango (worked ₹6,180 check, negative roll yield) vs Backwardation (scarcity, positive roll yield).",
    chapters: [
      "00:00 11.1 Hard vs Soft Commodities & Indian MCX Pricing Drivers",
      "00:38 11.2 Cost-of-Carry Model & Convenience Yield (Scarcity)",
      "01:10 11.3 Contango vs Backwardation, Roll Yield & ₹6,180 Check",
    ],
    tags: ["NISM Series XV", "NISM XV Chapter 11 Commodities", "Cost of Carry Commodity Formula", "Convenience Yield Contango Backwardation", "MCX Commodity Pricing India", "Roll Yield Futures", "FintekPro"],
  },
  {
    ch: 13,
    file: "NISM_XV_Ch13_Good_Research_Report_SEBI_Reg19_Reg20_16x9_v01",
    title: "NISM Series XV Ch 13: Research Report & SEBI Reg 19–20 (2-Min)",
    summary: "Master 5 marks of institutional research report writing updated for SEBI (RA) 2025–2026 Master Circular: gold-standard report anatomy, Reg 20(1)-(4) uniform rating definitions, explicit horizon/benchmark, 3-year daily closing price chart & data corroboration banning casual app tips, plus Reg 19 ≥1% ownership & AI tool disclosures.",
    chapters: [
      "00:00 13.1 Gold-Standard Institutional Equity Research Report Anatomy",
      "00:38 13.2 SEBI Reg 20(1)–(4): 3-Yr Price Chart & Data Corroboration",
      "01:13 13.3 SEBI Reg 19 Conflicts, AI Disclosures & Editorial Hygiene",
    ],
    tags: ["NISM Series XV", "Qualities of Good Research Report", "SEBI RA Regulation 19 20", "Research Report Price Chart 3 Years", "SEBI Reg 20 Corroboration", "SEBI AI Tool Disclosure RA", "FintekPro"],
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
    "Official NISM-Series-XV: Research Analyst Certification (Complete 15-Chapter Syllabus)",
    "Regulatory Alignment: SEBI (RA) Reg 19 & 20(1)–(4) • BSE RAASB 2025–2026 • Union Budget 2026 Buybacks",
    "",
    "Chapters:",
    ...item.chapters,
    "",
    ...(playlistId ? [`Full Series XV Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "Practice 100+ Series XV Mock Questions & Track LMS Progress: https://partner.fintekpro.com",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
    "",
    "© FintekPro (fintekpro.com) — Educational material only. Equity & commodity investments carry market risk.",
    "",
    "#NISMSeriesXV #ResearchAnalyst #SEBIRA",
  ].join("\n");
}

async function main() {
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));
  allIds["nism-xv"] = allIds["nism-xv"] || { _playlistId: "" };

  if (DRY_RUN) {
    for (const item of PHASE_B5_W2_CHAPTERS) {
      if (item.title.length > 100) throw new Error(`Title >100 chars for Ch ${item.ch}`);
      if (/[<>]/.test(item.summary)) throw new Error(`Angle bracket in summary for Ch ${item.ch}`);
      if (!item.chapters[0].startsWith("00:00 ")) throw new Error(`Ch ${item.ch} must start at 00:00`);
      const mp4 = path.join(EXP, `${item.file}.mp4`);
      const srt = path.join(EXP, `${item.file}.srt`);
      const thumb = path.join(THUMB_DIR, `${item.file}.png`);
      console.log(JSON.stringify({
        dryRun: true,
        courseId: "nism-xv",
        ch: item.ch,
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
    for (const item of PHASE_B5_W2_CHAPTERS) {
      const vid = allIds["nism-xv"][String(item.ch)];
      const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
      if (!vid || vid.startsWith("reuse:") || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${vid}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      console.log(JSON.stringify({ event: "YT_B5_W2_THUMB", ch: item.ch, videoId: vid, ok: tRes.ok, status: tRes.status }));
    }
    return;
  }

  const plId = await ensurePlaylist(token, SERIES_XV_PLAYLIST_TITLE, SERIES_XV_PLAYLIST_DESC, allIds["nism-xv"]._playlistId);
  allIds["nism-xv"]._playlistId = plId;
  fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));

  for (const item of PHASE_B5_W2_CHAPTERS) {
    if (allIds["nism-xv"][String(item.ch)] && !allIds["nism-xv"][String(item.ch)].startsWith("reuse:")) continue;
    const mp4Path = path.join(EXP, `${item.file}.mp4`);
    const srtPath = path.join(EXP, `${item.file}.srt`);
    const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
    if (!fs.existsSync(mp4Path)) {
      console.warn(JSON.stringify({ event: "YT_B5_W2_SKIP_MISSING_MP4", ch: item.ch, mp4Path }));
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
      const tRes = await fetchWithRetry(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      });
      if (!tRes.ok) console.warn(JSON.stringify({ event: "YT_B5_W2_THUMB_WARN", ch: item.ch, status: tRes.status }));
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
        console.warn(JSON.stringify({ event: "YT_B5_W2_CAPTION_WARN", ch: item.ch, status: capInit.status }));
      }
    }

    allIds["nism-xv"][String(item.ch)] = uploaded.id;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));
    console.log(JSON.stringify({ event: "YT_B5_W2_UPLOADED", ch: item.ch, videoId: uploaded.id, status: "ok" }));
  }

  execFileSync("node", [path.join(ROOT, "scripts/link-nism-all-youtube-chapters.mjs")], { stdio: "inherit" });
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_B5_W2_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

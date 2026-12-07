#!/usr/bin/env node
/**
 * FintekPro Phase B5 Wave 1 Automated Uploader: NISM Series XV (Research Analyst)
 * Updated 15-Chapter Syllabus (Ch 6, 7, 8, 10, 14, 15 = 63/100 Marks + 3 $0 Reuse = 74/100 Marks)
 *
 * Compliant with:
 * - YT-SOP v1.1.0 (FINTEK-POL-SOP-YT-2026-01 — Above Institutional Grade)
 * - SEBI (Research Analysts) (Third Amendment) Regulations (Dec 16, 2024) & 2025–2026 RAASB Guidelines
 * - FintekPro Global Coding Rules (GCR v1.0: structured JSON logs, max-3 backoff retries)
 *
 * Usage:
 *   node scripts/upload-nism-phaseB5-youtube.mjs --dry-run
 *   node scripts/upload-nism-phaseB5-youtube.mjs
 *   node scripts/upload-nism-phaseB5-youtube.mjs --apply-thumbnails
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
  "Above-institutional-grade quick revision & worked numericals for NISM Series XV: Research Analyst Certification Examination (updated 15-chapter syllabus including Commodities & 15-mark Technical Analysis).",
  "",
  "Aligned with SEBI (Research Analysts) Third Amendment Regulations (Dec 16, 2024) & 2025–2026 BSE RAASB Guidelines: ₹1L–₹10L deposit slabs, ₹1.51L/family/yr fee cap, AI tool disclosures, MITC, Model Portfolio audits, and Reg 16 30d/5d trading blackout.",
  "",
  "Practice 100+ Series XV Mock Questions & Track LMS Progress: https://partner.fintekpro.com",
  "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
  "",
  "© FintekPro (fintekpro.com) — Educational material only. Equity research & securities investments carry market risk.",
  "",
  "#NISMSeriesXV #ResearchAnalyst #FintekPro",
].join("\n");

const PHASE_B5_W1_CHAPTERS = [
  {
    ch: 6,
    file: "NISM_XV_Ch06_Industry_Analysis_Porter_BCG_16x9_v01",
    title: "NISM Series XV Ch 6: Porter's 5 Forces, BCG Matrix & Cycles (2-Min)",
    summary: "Master 8 marks of NISM Series XV: Michael Porter's Five Forces for structural ROCE protection, PESTLE & Structure-Conduct-Performance (SCP), BCG Growth-Share Matrix (Stars, Cash Cows, Question Marks, Dogs), and Industry Life Cycle plus Cyclical vs Defensive sectors.",
    chapters: [
      "00:00 6.1 Michael Porter's Five Forces & ROCE Durability",
      "00:38 6.2 PESTLE, SCP Framework & BCG Growth-Share Matrix",
      "01:08 6.3 4-Stage Industry Life Cycle & Cyclical vs Defensive",
    ],
    tags: ["NISM Series XV", "Research Analyst Certification", "Porters Five Forces", "BCG Matrix", "PESTLE SCP Industry Analysis", "Industry Life Cycle", "FintekPro"],
  },
  {
    ch: 7,
    file: "NISM_XV_Ch07_Company_Business_Governance_Moats_16x9_v01",
    title: "NISM Series XV Ch 7: Economic Moats, SEBI LODR & Red Flags (2-Min)",
    summary: "Master 6 marks of qualitative company analysis: 5 Economic Moat sources (Cost, Switching, Network, Brand/IP, Scale), SEBI LODR Independent Director quotas (one-third vs one-half) & Audit Committee RPT scrutiny, plus 5 forensic governance red flags (promoter pledging above 30%, auditor exits, receivables divergence).",
    chapters: [
      "00:00 7.1 5 Sources of Economic Moat & Pricing Power",
      "00:33 7.2 SEBI LODR Independent Directors & Audit Committee RPTs",
      "01:03 7.3 5 Forensic Governance Red Flags in Annual Reports",
    ],
    tags: ["NISM Series XV", "Economic Moat Equity Research", "SEBI LODR Independent Directors", "Corporate Governance Red Flags", "Promoter Pledging", "Research Analyst Exam", "FintekPro"],
  },
  {
    ch: 8,
    file: "NISM_XV_Ch08_Financial_Analysis_DuPont_CCC_16x9_v01",
    title: "NISM Series XV Ch 8: DuPont ROE (18%), 50d CCC & CFO Quality (2-Min)",
    summary: "Crack 12 marks of financial statement analysis with 2 worked institutional numerics: (1) 3-Step DuPont ROE decomposition (10% NPM × 1.2× AT × 1.5× EM = 18.0%), (2) Cash Conversion Cycle (DIO 60 + DSO 45 − DPO 55 = 50 days), and Ind AS earnings quality checks (CFO/EBITDA conversion & Interest Coverage above 3x).",
    chapters: [
      "00:00 8.1 Worked 3-Step DuPont ROE Numeric (18.0%)",
      "00:39 8.2 Worked Cash Conversion Cycle Numeric (50 Days)",
      "01:10 8.3 Ind AS Earnings Quality: CFO/EBITDA & Interest Coverage",
    ],
    tags: ["NISM Series XV", "DuPont Analysis ROE", "Cash Conversion Cycle CCC", "CFO EBITDA Earnings Quality", "Financial Statement Analysis", "Research Analyst Exam", "FintekPro"],
  },
  {
    ch: 10,
    file: "NISM_XV_Ch10_Valuation_DCF_DDM_Multiples_16x9_v01",
    title: "NISM Series XV Ch 10: ₹250 DDM, DCF (FCFF/WACC) & Multiples (2-Min)",
    summary: "Crack 12 marks of equity valuation: worked Gordon Growth DDM numeric (D1 ₹15, Ke 12%, g 6% = ₹250), strict DCF matching (FCFF at WACC for EV vs FCFE at Ke for Equity), and sector relative multiples (P/E, PEG below 1, EV/EBITDA, P/B-ROE for Banks/NBFCs & SOTP for conglomerates).",
    chapters: [
      "00:00 10.1 Worked Gordon Growth DDM Numeric (₹250 Intrinsic Value)",
      "00:38 10.2 DCF Cash Flow Discipline: FCFF at WACC vs FCFE at Ke",
      "01:06 10.3 Sector Multiples: PEG, EV/EBITDA, P/B-ROE & SOTP",
    ],
    tags: ["NISM Series XV", "Gordon Growth DDM", "DCF FCFF WACC FCFE", "EV EBITDA Valuation", "PEG Ratio Price to Book", "Equity Valuation India", "FintekPro"],
  },
  {
    ch: 14,
    file: "NISM_XV_Ch14_SEBI_RA_Regulations_RAASB_2026_16x9_v01",
    title: "NISM Series XV Ch 14: SEBI RA 2026 — RAASB, ₹1.51L Cap & AI (2-Min)",
    summary: "Master 10 marks updated for SEBI (Research Analysts) 3rd Amendment (Dec 16, 2024) & 2025–26 RAASB rules: BSE RAASB lien deposit slabs (₹1L/₹2L/₹5L/₹10L revised by Apr 30), ₹1.51L/family/yr fee cap, AI tool disclosures & sole human RA liability, MITC explicit consent, Model Portfolio audits & Reg 16 30-day pre / 5-day post trading blackout.",
    chapters: [
      "00:00 14.1 BSE RAASB & Client-Tiered Lien Deposit Slabs (₹1L–₹10L)",
      "00:44 14.2 ₹1.51L Family Fee Cap, MITC Consent, AI Disclosure & Audits",
      "01:19 14.3 Reg 16 Personal Trading Blackout (30d Pre / 5d Post) & PIT",
    ],
    tags: ["NISM Series XV", "SEBI RAASB 2025 2026", "SEBI Research Analyst 1.51 Lakh Cap", "RAASB Deposit Slabs", "SEBI AI Disclosure RA", "Reg 16 30 Days 5 Days", "FintekPro"],
  },
  {
    ch: 15,
    file: "NISM_XV_Ch15_Technical_Analysis_Candles_RSI_MACD_16x9_v01",
    title: "NISM Series XV Ch 15: Technical Analysis — 15 Marks #1 Hub (2-Min)",
    summary: "Master the #1 highest-weightage chapter (15 marks) of the updated 15-chapter Series XV syllabus: Dow Theory 3 trends & volume confirmation, Japanese Candlesticks (Doji, Hammer, Engulfing), Reversal (Head & Shoulders, Double Top) vs Continuation (Flags, Triangles) patterns, Golden/Death Cross (50/200 DMA), RSI 70/30 Divergence, MACD 12-26-9 & Bollinger Bands.",
    chapters: [
      "00:00 15.1 Dow Theory 3 Pillars & Hammer/Doji/Engulfing Candlesticks",
      "00:40 15.2 Reversal (H&S, Double Top) vs Continuation (Flags, Triangles)",
      "01:13 15.3 Golden/Death Cross, RSI 70/30 Divergence, MACD & Bollinger",
    ],
    tags: ["NISM Series XV", "NISM XV Chapter 15 Technical Analysis", "Dow Theory Candlesticks", "Head and Shoulders Pattern", "Golden Cross Death Cross", "RSI Divergence MACD Bollinger", "FintekPro"],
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
    "Official NISM-Series-XV: Research Analyst Certification (Updated 15-Chapter Syllabus)",
    "Regulatory Alignment: SEBI (RA) 3rd Amendment (Dec 2024) • BSE RAASB 2025–2026 Guidelines • SEBI LODR & PIT",
    "",
    "Chapters:",
    ...item.chapters,
    "",
    ...(playlistId ? [`Full Series XV Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "Practice 100+ Series XV Mock Questions & Track LMS Progress: https://partner.fintekpro.com",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
    "",
    "© FintekPro (fintekpro.com) — Educational material only. Equity research & securities investments carry market risk.",
    "",
    "#NISMSeriesXV #ResearchAnalyst #SEBIRA",
  ].join("\n");
}

async function main() {
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));
  allIds["nism-xv"] = allIds["nism-xv"] || { _playlistId: "" };

  if (DRY_RUN) {
    for (const item of PHASE_B5_W1_CHAPTERS) {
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
    for (const item of PHASE_B5_W1_CHAPTERS) {
      const vid = allIds["nism-xv"][String(item.ch)];
      const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
      if (!vid || vid.startsWith("reuse:") || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${vid}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      console.log(JSON.stringify({ event: "YT_B5_THUMB", ch: item.ch, videoId: vid, ok: tRes.ok, status: tRes.status }));
    }
    return;
  }

  const plId = await ensurePlaylist(token, SERIES_XV_PLAYLIST_TITLE, SERIES_XV_PLAYLIST_DESC, allIds["nism-xv"]._playlistId);
  allIds["nism-xv"]._playlistId = plId;
  fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));

  for (const item of PHASE_B5_W1_CHAPTERS) {
    if (allIds["nism-xv"][String(item.ch)] && !allIds["nism-xv"][String(item.ch)].startsWith("reuse:")) continue;
    const mp4Path = path.join(EXP, `${item.file}.mp4`);
    const srtPath = path.join(EXP, `${item.file}.srt`);
    const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
    if (!fs.existsSync(mp4Path)) {
      console.warn(JSON.stringify({ event: "YT_B5_SKIP_MISSING_MP4", ch: item.ch, mp4Path }));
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
      if (!tRes.ok) console.warn(JSON.stringify({ event: "YT_B5_THUMB_WARN", ch: item.ch, status: tRes.status }));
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
        console.warn(JSON.stringify({ event: "YT_B5_CAPTION_WARN", ch: item.ch, status: capInit.status }));
      }
    }

    allIds["nism-xv"][String(item.ch)] = uploaded.id;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));
    console.log(JSON.stringify({ event: "YT_B5_UPLOADED", ch: item.ch, videoId: uploaded.id, status: "ok" }));
  }

  execFileSync("node", [path.join(ROOT, "scripts/link-nism-all-youtube-chapters.mjs")], { stdio: "inherit" });
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_B5_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

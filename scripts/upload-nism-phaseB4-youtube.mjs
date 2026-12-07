#!/usr/bin/env node
/**
 * FintekPro Phase B4 Automated Uploader: 3-Course Derivatives Unlock
 * (NISM Series VIII Ch 10 + NISM Series IV Ch 2, 3, 4, 7, 10)
 * → Completes Series VIII (10/10), Series IV (10/10) & Series XIII Common Derivatives (28/28)
 *
 * Compliant with:
 * - YT-SOP v1.1.0 (FINTEK-POL-SOP-YT-2026-01 — Above Institutional Grade)
 * - Union Budget 2026 F&O STT Hike (eff. Apr 1, 2026: 0.05% Fut / 0.15% Opt)
 * - RBI (Rupee IRD) Directions 2025 (eff. Mar 1, 2026) & Sept 2026 OTC Novation
 * - FBIL SORR (Jul 7, 2025) & FIMMDA SORR-OIS (Dec 2025)
 * - RBI (Forward Contracts in Government Securities) Directions 2025 (eff. May 2, 2025)
 * - FintekPro Global Coding Rules (GCR v1.0: structured JSON logs, max-3 backoff retries)
 *
 * Usage:
 *   node scripts/upload-nism-phaseB4-youtube.mjs --dry-run
 *   node scripts/upload-nism-phaseB4-youtube.mjs
 *   node scripts/upload-nism-phaseB4-youtube.mjs --apply-thumbnails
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

const PLAYLIST_META = {
  "nism-viii": {
    title: "NISM Series VIII: Equity Derivatives Certification | 2026 Quick Revision",
    desc: "Above-institutional-grade 10-chapter quick revision & worked numericals for NISM Series VIII: Equity Derivatives Certification Examination (updated for Union Budget 2026 STT & SEBI SCORES 2.0 / SMART ODR).\n\nPractice Mock Exams & LMS Progress: https://partner.fintekpro.com\nSubscribe: https://www.youtube.com/@fintekpro\n\n© FintekPro (fintekpro.com) — Educational material only. Equity derivatives carry substantial leverage and market risk.\n\n#NISMSeriesVIII #EquityDerivatives #FintekPro",
    hashtags: "#NISMSeriesVIII #EquityDerivatives #FintekPro",
    seriesLine: "Official NISM-Series-VIII: Equity Derivatives Certification (also unlocks Series XIII Ch 10)",
    regLine: "Regulatory Alignment: Union Budget 2026 F&O STT (eff. Apr 1, 2026) • Sec 43(5)/44AB • SEBI SCORES 2.0 & SMART ODR",
  },
  "nism-iv": {
    title: "NISM Series IV: Interest Rate Derivatives | 2026 Quick Revision & Quant",
    desc: "Above-institutional-grade 10-chapter quick revision & worked fixed-income quant numericals for NISM Series IV: Interest Rate Derivatives (updated for RBI Rupee IRD Directions 2025 eff. Mar 1, 2026, FBIL SORR/SORR-OIS & RBI 2025 Bond Forwards).\n\nPractice Mock Exams & LMS Progress: https://partner.fintekpro.com\nSubscribe: https://www.youtube.com/@fintekpro\n\n© FintekPro (fintekpro.com) — Educational material only. Fixed income & interest rate derivatives carry rate and market risk.\n\n#NISMSeriesIV #InterestRateDerivatives #FintekPro",
    hashtags: "#NISMSeriesIV #InterestRateDerivatives #NISMSeriesXIII",
    seriesLine: "Official NISM-Series-IV: Interest Rate Derivatives Certification (also unlocks NISM Series XIII Common Derivatives)",
    regLine: "Regulatory Alignment: RBI Rupee IRD Directions 2025 (eff. Mar 1, 2026) • FBIL SORR (2025) • RBI Bond Forwards (May 2025) • SEBI IRF",
  },
};

const PHASE_B4_NEW_CHAPTERS = [
  {
    courseId: "nism-viii",
    ch: 10,
    file: "NISM_VIII_Ch10_Accounting_Tax_Sales_16x9_v01",
    title: "NISM Series VIII Ch 10: F&O §43(5) Tax, Budget 2026 STT & ODR (2-Min)",
    summary: "Master the Series VIII finale (10 marks): Section 43(5) non-speculative PGBP loss set-off (never vs Salary, 8-yr carry-forward), ICAI §44AB turnover (₹10 Cr digital threshold), Union Budget 2026 STT hike eff. Apr 1, 2026 (Futures 0.05%, Options sell & exercise 0.15%), RDD, AML, SCORES 2.0 & SMART ODR.",
    chapters: [
      "00:00 10.1 Section 43(5) Non-Speculative Business Income & Loss Carry-Forward",
      "00:43 10.2 ICAI §44AB Turnover & Union Budget 2026 STT Hike (0.05% / 0.15%)",
      "01:26 10.3 SEBI Sales Practices, RDD, PMLA AML, SCORES 2.0 & SMART ODR",
    ],
    tags: ["NISM Series VIII", "Section 43(5) F&O Tax", "Budget 2026 STT 0.05 0.15", "F&O Tax Audit Turnover 44AB", "SEBI SCORES 2.0 SMART ODR", "NISM Series XIII", "FintekPro"],
  },
  {
    courseId: "nism-iv",
    ch: 2,
    file: "NISM_IV_Ch02_Money_Market_Rates_16x9_v01",
    title: "NISM Series IV Ch 2: Money Markets, T-Bill Yield & FBIL SORR (2-Min)",
    summary: "Master India's short-term yield curve for Series IV & XIII: 91/182/364-day sovereign T-Bills (Actual/365), CP & CD (₹5L min), Call/Notice/Term Money & CCIL TREPS, worked 91-day T-Bill numeric (6.73% p.a.), Yield Curve Bear Flattening vs Bull Steepening, and FBIL SORR (Jul 2025) & FIMMDA SORR-OIS.",
    chapters: [
      "00:00 2.1 T-Bills (91/182/364d), CP/CD (₹5L) & Call/Notice/TREPS",
      "00:42 2.2 Worked Numeric: 91-Day T-Bill Annualized Yield (6.73% p.a.)",
      "01:17 2.3 Yield Curve Shifts & FBIL SORR / FIMMDA SORR-OIS (2025–26)",
    ],
    tags: ["NISM Series IV", "Interest Rate Derivatives", "T-Bill Yield Calculation", "FBIL SORR 2025", "SORR OIS FIMMDA", "CCIL TREPS", "NISM Series XIII", "FintekPro"],
  },
  {
    courseId: "nism-iv",
    ch: 3,
    file: "NISM_IV_Ch03_Bond_Valuation_Pricing_16x9_v01",
    title: "NISM Series IV Ch 3: Clean/Dirty Price, YTM & 2025 Bond Forwards",
    summary: "Master fixed-income valuation for Series IV & XIII: Clean vs Dirty Price with worked 7% G-Sec 30/360 Accrued Interest numeric (₹102.3667), Current Yield vs YTM vs Yield-to-Call (callable premium bonds), Spot Zero Rate bootstrapping, and RBI's Forward Contracts in G-Secs Directions (eff. May 2, 2025).",
    chapters: [
      "00:00 3.1 Clean vs Dirty Price & Worked 30/360 Accrued Interest (₹102.3667)",
      "00:46 3.2 Current Yield vs YTM vs Yield-to-Call (Callable Bonds)",
      "01:18 3.3 Spot Zero Rates & RBI 2025 OTC G-Sec Bond Forwards",
    ],
    tags: ["NISM Series IV", "Clean Price Dirty Price", "Accrued Interest 30/360 India", "YTM vs Yield to Call", "RBI Bond Forwards 2025", "Spot Zero Rates", "NISM Series XIII", "FintekPro"],
  },
  {
    courseId: "nism-iv",
    ch: 4,
    file: "NISM_IV_Ch04_Duration_Convexity_16x9_v01",
    title: "NISM Series IV Ch 4: Duration, ₹60K PVBP & Convexity Math (2-Min)",
    summary: "Solve 3 institutional fixed-income quant problems for Series IV & XIII: (1) Macaulay 6.21 yrs → Modified Duration 6.00 (7% semi-annual), (2) ₹10 Cr portfolio PVBP / Rupee DV01 = ₹60,000 per bps, and (3) Positive Convexity (C=50) adding +0.25% cushion on a +100 bps shock (−5.75% true loss) vs Callable Negative Convexity.",
    chapters: [
      "00:00 4.1 Macaulay vs Modified Duration Worked Numeric (D_mod = 6.00)",
      "00:43 4.2 Portfolio PVBP / Rupee DV01 Numeric (₹60,000 per 1 bps)",
      "01:20 4.3 Positive Convexity Cushion (−5.75%) & Callable Negative Convexity",
    ],
    tags: ["NISM Series IV", "Macaulay Modified Duration", "PVBP DV01 Calculation", "Bond Convexity Formula", "Negative Convexity Callable", "NISM Series XIII", "FintekPro"],
  },
  {
    courseId: "nism-iv",
    ch: 7,
    file: "NISM_IV_Ch07_IRF_Pricing_CTD_16x9_v01",
    title: "NISM Series IV Ch 7: IRF Specs, Conversion Factor, CTD & ₹99.75 Fair Value",
    summary: "Crack the 20% highest-weightage quant hub of Series IV & XIII: NSE/BSE G-Sec IRF contract specs (₹2L lot, ₹0.0025 tick, last Thursday), 6% Conversion Factor & Invoice Price, Cheapest-to-Deliver (CTD) lowest Net Basis / highest IRR (Yield above 6% high-duration rule), and worked ₹99.75 Cost-of-Carry Cash-and-Carry Arbitrage.",
    chapters: [
      "00:00 7.1 NSE G-Sec IRF Specs (₹2L Lot), 6% Conversion Factor & Invoice Price",
      "00:42 7.2 Cheapest-to-Deliver (CTD), Net Basis & Implied Repo Rate (IRR)",
      "01:17 7.3 Worked Cost-of-Carry Fair IRF Numeric (₹99.75) & Arbitrage",
    ],
    tags: ["NISM Series IV", "Interest Rate Futures NSE", "Conversion Factor Invoice Price", "Cheapest to Deliver CTD Bond", "Implied Repo Rate IRR", "Cash and Carry Arbitrage IRF", "NISM Series XIII", "FintekPro"],
  },
  {
    courseId: "nism-iv",
    ch: 10,
    file: "NISM_IV_Ch10_Clearing_Margins_Regs_16x9_v01",
    title: "NISM Series IV Ch 10: IRD Clearing, SPAN/ELM & RBI 2026 Rules (2-Min)",
    summary: "Complete NISM Series IV (10/10) & unlock Series XIII (28/28): Consolidated RBI (Rupee IRD) Directions 2025 (eff. Mar 1, 2026) + CCIL Trade Repository + Sept 2026 OTC Novation, 16-scenario SPAN + ELM margins, SEBI maturity-bucket OI limits (3%/₹200Cr; ₹400Cr in 8–11y bucket), last 2-hr NDS-OM Final Settlement Price, DDPI & SMART ODR.",
    chapters: [
      "00:00 10.1 RBI Rupee IRD Directions 2025 (Mar 1, 2026) & SEBI Governance",
      "00:46 10.2 CCP Novation, 99% VaR SPAN/ELM & Maturity-Bucket Position Limits",
      "01:29 10.3 Expiry Thursday NDS-OM 2-Hr FSP, DDPI, SCORES 2.0 & SMART ODR",
    ],
    tags: ["NISM Series IV", "RBI Rupee IRD Directions 2025", "IRF Position Limits 8-11 Year", "SPAN ELM Margin IRF", "NDS-OM Final Settlement Price", "NISM Series XIII", "FintekPro"],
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

async function ensurePlaylist(token, meta, existingId) {
  if (existingId) return existingId;
  const res = await fetchWithRetry("https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { title: meta.title, description: meta.desc, defaultLanguage: "en-IN" }, status: { privacyStatus: "public" } }),
  });
  const pl = await res.json();
  if (!res.ok) throw new Error(`Playlist create failed: ${JSON.stringify(pl)}`);
  await new Promise((r) => setTimeout(r, 3000));
  return pl.id;
}

function buildDescription(item, playlistId) {
  const meta = PLAYLIST_META[item.courseId];
  return [
    item.summary,
    "",
    meta.seriesLine,
    meta.regLine,
    "",
    "Chapters:",
    ...item.chapters,
    "",
    ...(playlistId ? [`Full Course Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "Practice Exam Numericals, Mock Tests & LMS Progress: https://partner.fintekpro.com",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
    "",
    "© FintekPro (fintekpro.com) — Educational material only. Derivatives & fixed-income instruments carry market, leverage, and interest rate risk.",
    "",
    meta.hashtags,
  ].join("\n");
}

async function main() {
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));

  if (DRY_RUN) {
    for (const item of PHASE_B4_NEW_CHAPTERS) {
      if (item.title.length > 100) throw new Error(`Title >100 chars for ${item.courseId}:${item.ch}`);
      if (!item.chapters[0].startsWith("00:00 ")) throw new Error(`${item.courseId}:${item.ch} must start at 00:00`);
      const mp4 = path.join(EXP, `${item.file}.mp4`);
      const srt = path.join(EXP, `${item.file}.srt`);
      const thumb = path.join(THUMB_DIR, `${item.file}.png`);
      console.log(JSON.stringify({
        dryRun: true,
        courseId: item.courseId,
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
    for (const item of PHASE_B4_NEW_CHAPTERS) {
      const vid = allIds[item.courseId]?.[String(item.ch)];
      const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
      if (!vid || vid.startsWith("reuse:") || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${vid}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      console.log(JSON.stringify({ event: "YT_B4_THUMB", courseId: item.courseId, ch: item.ch, videoId: vid, ok: tRes.ok, status: tRes.status }));
    }
    return;
  }

  for (const item of PHASE_B4_NEW_CHAPTERS) {
    allIds[item.courseId] = allIds[item.courseId] || { _playlistId: "" };
    if (allIds[item.courseId][String(item.ch)] && !allIds[item.courseId][String(item.ch)].startsWith("reuse:")) continue;

    const plId = await ensurePlaylist(token, PLAYLIST_META[item.courseId], allIds[item.courseId]._playlistId);
    allIds[item.courseId]._playlistId = plId;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));

    const mp4Path = path.join(EXP, `${item.file}.mp4`);
    const srtPath = path.join(EXP, `${item.file}.srt`);
    const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
    if (!fs.existsSync(mp4Path)) {
      console.warn(JSON.stringify({ event: "YT_B4_SKIP_MISSING_MP4", courseId: item.courseId, ch: item.ch, mp4Path }));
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

    // Add to course playlist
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
      if (!tRes.ok) console.warn(JSON.stringify({ event: "YT_B4_THUMB_WARN", courseId: item.courseId, ch: item.ch, status: tRes.status }));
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
        console.warn(JSON.stringify({ event: "YT_B4_CAPTION_WARN", courseId: item.courseId, ch: item.ch, status: capInit.status }));
      }
    }

    allIds[item.courseId][String(item.ch)] = uploaded.id;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));
    console.log(JSON.stringify({ event: "YT_B4_UPLOADED", courseId: item.courseId, ch: item.ch, videoId: uploaded.id, status: "ok" }));
  }

  // Sync Series VIII (10/10), Series IV (10/10) & Series XIII (28/28) LMS manifests
  execFileSync("node", [path.join(ROOT, "scripts/link-nism-all-youtube-chapters.mjs")], { stdio: "inherit" });
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_B4_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

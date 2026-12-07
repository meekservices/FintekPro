#!/usr/bin/env node
/**
 * FintekPro Phase B1 Automated Uploader: NISM Series I (Currency Derivatives)
 * & NISM Series XIII (Common Derivatives) Unified Playlist Sync
 *
 * Compliant with:
 * - YT-SOP v1.1.0 (FINTEK-POL-SOP-YT-2026-01 — Above Institutional Grade)
 * - FINTEK-POL-SOP-CDS-2026-01 (RBI FEMA ETCD Underlying Exposure & FBIL Rules)
 * - FintekPro Global Coding Rules (GCR v1.0: structured JSON logging, max-3 backoff retries)
 *
 * Usage:
 *   node scripts/upload-nism-phaseB1-youtube.mjs --dry-run
 *   node scripts/upload-nism-phaseB1-youtube.mjs
 *   node scripts/upload-nism-phaseB1-youtube.mjs --apply-thumbnails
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

const SERIES_I_PLAYLIST_TITLE = "NISM Series I: Currency Derivatives (ETCD) | 2026 Quick Revision Course";
const SERIES_I_PLAYLIST_DESC = [
  "Above-institutional-grade chapter-by-chapter quick revision course for NISM Series I: Currency Derivatives Certification Examination (2026).",
  "",
  "Aligned with RBI FEMA Foreign Exchange Derivative Contracts Directions, SEBI CDS Circulars, FBIL 12:30 PM T-2 Settlement Norms, Black-76 Option Pricing, and SPAN/ELM Margining.",
  "",
  "Also powers Module 3 of NISM Series XIII: Common Derivatives Certification.",
  "",
  "Practice Mock Exams & LMS Progress: https://partner.fintekpro.com",
  "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
  "",
  "© FintekPro (fintekpro.com) — Educational material only. Currency & securities derivatives involve high market risk.",
  "",
  "#NISMSeriesI #CurrencyDerivatives #FintekPro",
].join("\n");

const PHASE_B1_CHAPTERS = [
  {
    ch: 1,
    file: "NISM_I_Ch01_Currency_Markets_FX_Basics_16x9_v01",
    title: "NISM Series I Ch 1: Currency Markets & FX Quotations (2-Min Revision | 2026)",
    summary: "Master FX market fundamentals for NISM Series I & XIII: base vs quote currency, direct/indirect & cross-currency quotes, bid-ask spreads, spot/tom/cash/forward value dates & macroeconomic drivers.",
    chapters: [
      "00:00 1.1 Base vs Quote Currency & Direct/Indirect FX Quotations",
      "00:35 1.2 Cross-Currency Rates & Spot/Tom/Forward Value Dates",
      "01:03 1.3 Macroeconomic Drivers & India FX Market Evolution",
    ],
    tags: ["NISM Series I", "NISM Series XIII", "Currency Derivatives", "FX Quotations", "USDINR", "Cross Currency Rates", "RBI FEMA", "FintekPro", "FintekPro Academy", "SEBI Certification"],
  },
  {
    ch: 2,
    file: "NISM_I_Ch02_FX_Derivatives_Forwards_Futures_16x9_v01",
    title: "NISM Series I Ch 2: FX Forwards & Currency Futures (2-Min Revision | 2026)",
    summary: "Master Interest Rate Parity (IRP), forward premium vs discount computation, OTC FX forwards vs Exchange-Traded Currency Derivatives (ETCD) futures, and deterministic futures pricing.",
    chapters: [
      "00:00 2.1 OTC FX Forwards vs Exchange-Traded Currency Futures",
      "00:34 2.2 Covered Interest Rate Parity (IRP) & Forward Pricing Formula",
      "01:06 2.3 Forward Premium/Discount & Basis Convergence at Expiry",
    ],
    tags: ["NISM Series I", "NISM Series XIII", "Currency Futures", "Interest Rate Parity", "Forward Premium", "ETCD India", "NSE CDS", "FintekPro", "SEBI Certification"],
  },
  {
    ch: 3,
    file: "NISM_I_Ch03_ETCD_Contract_Specs_FBIL_16x9_v01",
    title: "NISM Series I Ch 3: ETCD Contracts & FBIL Settlement (2-Min Revision | 2026)",
    summary: "Master NSE/BSE CDS contract specifications: USDINR, EURINR, GBPINR, JPYINR lot sizes (1,000 / 1,00,000), ₹0.0025 tick value, cross-currency pairs & FBIL 12:30 PM T-2 final cash settlement.",
    chapters: [
      "00:00 3.1 INR & Cross-Currency Pair Specifications & Lot Sizes",
      "00:34 3.2 Tick Size (₹0.0025) & Rupee P&L per Tick Worked Example",
      "01:10 3.3 Final Expiry (T-2) & FBIL 12:30 PM Reference Rate Settlement",
    ],
    tags: ["NISM Series I", "NISM Series XIII", "ETCD Contract Specifications", "FBIL Reference Rate", "USDINR Lot Size", "NSE CDS", "BSE CDS", "FintekPro", "SEBI Certification"],
  },
  {
    ch: 4,
    file: "NISM_I_Ch04_Currency_Options_Black76_16x9_v01",
    title: "NISM Series I Ch 4: Currency Options & Black-76 Greeks (2-Min Revision | 2026)",
    summary: "Master European cash-settled currency options on NSE/BSE CDS: ITM/ATM/OTM moneyness, intrinsic vs time value, Put-Call Parity, and Black-76 option pricing & Greeks (Delta, Gamma, Vega, Theta).",
    chapters: [
      "00:00 4.1 European Currency Options, Moneyness & Payoff Profiles",
      "00:36 4.2 Black-76 Currency Option Pricing & Put-Call Parity",
      "01:06 4.3 Option Greeks (Delta, Gamma, Vega, Theta) & Implied Volatility",
    ],
    tags: ["NISM Series I", "NISM Series XIII", "Currency Options", "Black 76 Model", "Option Greeks", "Put Call Parity", "OPTCUR", "FintekPro", "SEBI Certification"],
  },
  {
    ch: 5,
    file: "NISM_I_Ch05_FX_Hedging_Trading_Strategies_16x9_v01",
    title: "NISM Series I Ch 5: FX Hedging & Arbitrage Strategies (2-Min Revision | 2026)",
    summary: "Master institutional exporter/importer hedging with USDINR futures & protective options, calendar spreads, cash-and-carry FX arbitrage, and hedge ratio effectiveness calculations.",
    chapters: [
      "00:00 5.1 Exporter Short Hedge & Importer Long Hedge Worked Examples",
      "00:39 5.2 Option-Based FX Hedging: Protective Put, Call & Zero-Cost Collar",
      "01:08 5.3 Calendar Spreads & Cash-Futures Interest Rate Arbitrage",
    ],
    tags: ["NISM Series I", "NISM Series XIII", "FX Hedging", "Exporter Importer Hedge", "Zero Cost Collar", "Currency Arbitrage", "USDINR Strategy", "FintekPro"],
  },
  {
    ch: 6,
    file: "NISM_I_Ch06_CDS_Trading_Clearing_Margins_16x9_v01",
    title: "NISM Series I Ch 6: CDS Clearing, SPAN & MTM Rules (2-Min Revision | 2026)",
    summary: "Master NSE/BSE CDS market hours (09:00 AM–05:00 PM IST), order matching, Clearing Corporation novation, SPAN + Extreme Loss Margin (ELM), daily MTM settlement & T+2 final settlement.",
    chapters: [
      "00:00 6.1 CDS Trading Hours (9 AM–5 PM IST) & Order Matching",
      "00:36 6.2 Clearing Corporation Novation, SPAN & ELM Margining",
      "01:03 6.3 Daily MTM Settlement & T+2 Final Cash Settlement",
    ],
    tags: ["NISM Series I", "NISM Series XIII", "CDS Clearing Settlement", "SPAN Margin", "ELM Margin", "MTM Settlement", "Currency Derivatives Hours", "FintekPro"],
  },
  {
    ch: 7,
    file: "NISM_I_Ch07_RBI_FEMA_ETCD_Underlying_Rules_16x9_v01",
    title: "NISM Series I Ch 7: RBI FEMA Rules & Exposure Limits (2-Min Revision | 2026)",
    summary: "High-weightage regulatory chapter: RBI FEMA Foreign Exchange Derivative Contracts Directions, mandatory underlying FX exposure attestation, USD 100M documentary proof cap & 6% OI / USD 10M client position limits.",
    chapters: [
      "00:00 7.1 RBI-SEBI Dual Governance & FEMA Underlying FX Exposure Mandate",
      "00:40 7.2 USD 100M Documentary Proof Threshold & Hedging Exemptions",
      "01:09 7.3 Client & Trading Member Position Limits (6% OI / USD 10M)",
    ],
    tags: ["NISM Series I", "NISM Series XIII", "RBI FEMA ETCD", "Underlying FX Exposure", "USD 100 Million Limit", "Currency Position Limits", "SEBI CDS Regulations", "FintekPro"],
  },
  {
    ch: 8,
    file: "NISM_I_Ch08_CDS_Accounting_Tax_Code_Conduct_16x9_v01",
    title: "NISM Series I Ch 8: FX Accounting, Tax & Compliance (2-Min Revision | 2026)",
    summary: "Master Ind AS / ICAI accounting for currency derivatives, Income Tax Sec 43(5) non-speculative business income rules, tax audit turnover calculation, SEBI Code of Conduct & SCORES grievance redressal.",
    chapters: [
      "00:00 8.1 Accounting for Currency Futures, Options & Daily MTM Margins",
      "00:38 8.2 Section 43(5) Non-Speculative Tax & Audit Turnover Rules",
      "01:12 8.3 SEBI Code of Conduct, Risk Disclosure & SCORES Redressal",
    ],
    tags: ["NISM Series I", "NISM Series XIII", "Currency Derivatives Tax", "Section 43(5)", "Ind AS Derivatives Accounting", "SEBI Code of Conduct", "SCORES", "FintekPro"],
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
  return pl.id;
}

function buildDescription(item, playlistId) {
  return [
    item.summary,
    "",
    "Official NISM-Series-I: Currency Derivatives Certification (Also covers Module 3 of NISM-Series-XIII: Common Derivatives)",
    "Regulatory Alignment: RBI FEMA Foreign Exchange Derivative Contracts Directions & SEBI CDS Framework (2026)",
    "",
    "Chapters:",
    ...item.chapters,
    "",
    ...(playlistId ? [`Full Series I Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "Interactive Mock Exams, Practice MCQs & LMS Progress: https://partner.fintekpro.com",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
    "",
    "© FintekPro (fintekpro.com) — Educational material only. Currency & securities derivatives are subject to high market risk and RBI FEMA underlying exposure rules.",
    "",
    "#NISMSeriesI #CurrencyDerivatives #NISMSeriesXIII",
  ].join("\n");
}

async function main() {
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));
  allIds["nism-i"] = allIds["nism-i"] || { _playlistId: "" };

  if (DRY_RUN) {
    for (const item of PHASE_B1_CHAPTERS) {
      if (item.title.length > 100) throw new Error(`Title >100 chars for Ch ${item.ch}`);
      if (!item.chapters[0].startsWith("00:00 ")) throw new Error(`Ch ${item.ch} must start at 00:00`);
      const mp4 = path.join(EXP, `${item.file}.mp4`);
      const srt = path.join(EXP, `${item.file}.srt`);
      const thumb = path.join(THUMB_DIR, `${item.file}.png`);
      console.log(JSON.stringify({
        dryRun: true,
        courseId: "nism-i",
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
    for (const item of PHASE_B1_CHAPTERS) {
      const vid = allIds["nism-i"][String(item.ch)];
      const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
      if (!vid || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${vid}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      console.log(JSON.stringify({ event: "YT_B1_THUMB", ch: item.ch, videoId: vid, ok: tRes.ok, status: tRes.status }));
    }
    return;
  }

  const plId = await ensurePlaylist(token, SERIES_I_PLAYLIST_TITLE, SERIES_I_PLAYLIST_DESC, allIds["nism-i"]._playlistId);
  allIds["nism-i"]._playlistId = plId;
  fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));

  for (const item of PHASE_B1_CHAPTERS) {
    if (allIds["nism-i"][String(item.ch)]) continue;
    const mp4Path = path.join(EXP, `${item.file}.mp4`);
    const srtPath = path.join(EXP, `${item.file}.srt`);
    const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
    if (!fs.existsSync(mp4Path)) {
      console.warn(JSON.stringify({ event: "YT_B1_SKIP_MISSING_MP4", ch: item.ch, mp4Path }));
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

    if (fs.existsSync(thumbPath)) {
      await new Promise((r) => setTimeout(r, 8500)); // YT-SOP v2.0 thumbnail pacing
      const tRes = await fetchWithRetry(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      });
      if (!tRes.ok) console.warn(JSON.stringify({ event: "YT_B1_THUMB_WARN", ch: item.ch, status: tRes.status, body: await tRes.text() }));
    }

    // Per YT-SOP v1.1.0: upload soft .srt ONLY for clean non-burned-in exports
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
        console.warn(JSON.stringify({ event: "YT_B1_CAPTION_WARN", ch: item.ch, status: capInit.status }));
      }
    }

    await fetchWithRetry("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ snippet: { playlistId: plId, resourceId: { kind: "youtube#video", videoId: uploaded.id } } }),
    });

    allIds["nism-i"][String(item.ch)] = uploaded.id;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));
    console.log(JSON.stringify({ event: "YT_B1_UPLOADED", ch: item.ch, videoId: uploaded.id, status: "ok" }));
  }

  execFileSync("node", [path.join(ROOT, "scripts/link-nism-all-youtube-chapters.mjs")], { stdio: "inherit" });
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_B1_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

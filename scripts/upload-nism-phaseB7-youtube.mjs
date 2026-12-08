#!/usr/bin/env node
/**
 * FintekPro Phase B7 (YT-SOP v2.0.0) Automated Uploader:
 * NISM Series XIX-A / XIX-B / XIX-C (Alternative Investment Funds Mega-Bundle)
 *
 * Usage:
 *   node scripts/upload-nism-phaseB7-youtube.mjs --dry-run
 *   node scripts/upload-nism-phaseB7-youtube.mjs
 *   node scripts/upload-nism-phaseB7-youtube.mjs --apply-thumbnails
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

const SERIES_XIX_PLAYLIST_TITLE = "NISM Series XIX-A/B/C: Alternative Investment Funds (AIF) | 2026 Quick Revision";
const SERIES_XIX_PLAYLIST_DESC = [
  "Complete above-institutional-grade quick revision & worked numericals for NISM Series XIX-A (Cat I & II Distributors), XIX-B (Cat I & II Managers), and XIX-C (Cat III Managers) Certification Examinations.",
  "",
  "Aligned with SEBI (AIF) Regulations 2012 & 2024–2026 Master Circular (Reg 29B Dissolution Period 75%/25% bids, Reg 20(21) Pro-Rata/Pari-Passu, Reg 17A CIV, Cat I/II 30-day Drawdown Borrowing, Sept 2025 Accredited-Only Angel Funds, Cat III 2x Leverage) and Finance Act Sec 2(14) / Sec 115UB / Sec 194LBB Taxation.",
  "",
  "Practice AIF Mock Exams & Track LMS Progress: https://partner.fintekpro.com",
  "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
  "",
  "© FintekPro (fintekpro.com) — Educational material only. AIF investments carry high market & illiquidity risk.",
  "",
  "#NISMSeriesXIX #AIFIndia #FintekPro",
].join("\n");

const PHASE_B7_UNITS = [
  {
    unit: 1,
    file: "NISM_XIX_U01_AIF_Categories_Corpus_Sponsor_2026_16x9_v01",
    title: "NISM Series XIX Unit 1: AIF Cat I/II/III, ₹20Cr Corpus & Sponsor Rule",
    summary: "Master AIF Categories I, II & III for NISM Series XIX-A/B/C: ₹20Cr min corpus (₹10Cr Social Impact, ₹5Cr Angel), ₹1Cr min ticket (₹25L employees), 1,000 investor cap, Sponsor Continuing Interest (Cat I/II lower of 2.5% or ₹5Cr vs Cat III lower of 5% or ₹10Cr), and SEBI's post-Sept 2025 Accredited-Only Angel Fund mandate (Mar 31, 2027 legacy cutoff).",
    chapters: [
      "00:00 1.1 Category I, II & III AIFs, ₹20Cr Corpus & ₹1Cr Ticket",
      "01:01 1.2 Sponsor Continuing Interest: 2.5%/₹5Cr vs 5%/₹10Cr Trap",
      "01:42 1.3 Post-Sept 2025 Accredited-Only Angel Funds & 1-Mark Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (AIF Unit 1): B — Lower of 5% of corpus or ₹10 crore for Category III AIFs (versus lower of 2.5% or ₹5 crore for Cat I & II). Practice mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XIX-A", "NISM Series XIX-B", "NISM Series XIX-C", "AIF Categories India", "Sponsor Continuing Interest AIF", "SEBI Angel Fund Accredited Investor 2026", "FintekPro"],
  },
  {
    unit: 2,
    file: "NISM_XIX_U02_AIF_Structuring_PPM_ProRata_Demat_16x9_v01",
    title: "NISM Series XIX Unit 2: AIF Trust, PPM, Reg 20(21) Pro-Rata & Demat",
    summary: "Decode Indian AIF fund structuring: why Trusts (Indian Trusts Act 1882) dominate over LLPs/Companies, Merchant Banker PPM filing & Custodian/RTA roles, SEBI Reg 20(21)-(22) Pro-Rata & Pari-Passu rights curbing discriminatory side letters, mandatory Demat of AIF investments & NSDL/CDSL unit reporting, and Reg 17A Co-Investment Vehicles (CIV).",
    chapters: [
      "00:00 2.1 Trust vs LLP vs Company & Merchant Banker PPM Filing",
      "00:48 2.2 SEBI Reg 20(21)-(22) Pro-Rata & Pari-Passu Rights Mandate",
      "01:27 2.3 Mandatory Demat Units, Reg 17A CIV & 1-Mark Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (AIF Unit 2): B — Under SEBI Reg 20(21)-(22), investor drawdowns and distributions must strictly follow Pro-Rata & Pari-Passu rights (with narrow excused/defaulting LP exceptions). Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XIX", "AIF Structuring Trust LLP", "SEBI Pro Rata Pari Passu AIF", "AIF Demat Units NSDL CDSL", "Co Investment Vehicle CIV Reg 17A", "AIF PPM Merchant Banker", "FintekPro"],
  },
  {
    unit: 3,
    file: "NISM_XIX_U03_AIF_Concentration_Borrowing_2x_Leverage_16x9_v01",
    title: "NISM Series XIX Unit 3: 25% Cap, 30-Day Borrowing & Cat III 2x Leverage",
    summary: "Master SEBI AIF investment caps & borrowing rules: single-company concentration (Cat I/II max 25% standard / 50% LVF; Cat III max 10% / 20% LVF), Cat I/II temporary drawdown-shortfall borrowing (lowest of 20% deal / 10% investable funds / undrawn commitments, ≤30 days, max 4x/yr, 30-day cooling-off, cost solely to defaulting LP), and Cat III 2x NAV leverage ceiling.",
    chapters: [
      "00:00 3.1 Single-Company Concentration Caps (25%/50% vs 10%/20%)",
      "00:48 3.2 Cat I/II 30-Day Drawdown-Shortfall Borrowing Guardrails",
      "01:35 3.3 Category III 2x NAV Leverage Ceiling Worked Check & Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (AIF Unit 3): B — 25% standard single-company cap for Cat I & II AIFs (50% for LVFs) and 2x NAV maximum leverage ceiling for Cat III AIFs with investor consent. Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XIX", "AIF Concentration Limit 25 Percent", "AIF Category II Borrowing 30 Days", "Category III AIF 2x Leverage", "Large Value Fund LVF SEBI", "Drawdown Shortfall AIF", "FintekPro"],
  },
  {
    unit: 4,
    file: "NISM_XIX_U04_AIF_Waterfall_IRR_TVPI_DPI_Valuation_16x9_v01",
    title: "NISM Series XIX Unit 4: 1.50x TVPI, European Waterfall & IPEV Valuation",
    summary: "Crack worked AIF numericals & valuation standards: ₹100Cr Paid-In, ₹60Cr Distributed (DPI 0.60x) + ₹90Cr Residual (RVPI 0.90x) = 1.50x TVPI, J-Curve & PME, European whole-fund waterfall (Capital → 8-10% Hurdle → GP Catch-Up → 80/20 Carry) vs American Clawback, and SEBI 6-month independent IPEV valuation + 7-month CRISIL/NSE/Preqin benchmarking.",
    chapters: [
      "00:00 4.1 Worked Multiples: DPI 0.60x + RVPI 0.90x = TVPI 1.50x & J-Curve",
      "00:58 4.2 European vs American Waterfall, 8% Hurdle, 80/20 Carry & Clawback",
      "01:39 4.3 SEBI 6-Month IPEV Valuation & 7-Month Benchmarking + Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (AIF Unit 4): C — TVPI = DPI + RVPI = (₹60Cr/₹100Cr) + (₹90Cr/₹100Cr) = 0.60x + 0.90x = 1.50x! Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XIX", "TVPI DPI RVPI Formula", "AIF European vs American Waterfall", "Carried Interest Hurdle Catch Up", "SEBI AIF IPEV Valuation", "AIF Benchmarking CRISIL Preqin", "FintekPro"],
  },
  {
    unit: 5,
    file: "NISM_XIX_U05_AIF_Taxation_115UB_Sec2_14_Cat3_2026_16x9_v01",
    title: "NISM Series XIX Unit 5: AIF Tax 2026 — Sec 115UB, Sec 2(14) & Cat III",
    summary: "Master high-weightage AIF taxation under Finance Act 2025-2026: Cat I & II statutory pass-through (Sec 10(23FBA) & Sec 115UB, 12.5% LTCG / 20% STCG, 12-month loss pass-through), Finance Act Sec 2(14) deeming all Cat I/II AIF securities Capital Assets, Sec 194LBB 10% resident TDS & Form 64C/64D, vs Cat III fund-level taxation (Sec 161/164 MMR & GIFT IFSC Sec 10(4D)).",
    chapters: [
      "00:00 5.1 Cat I & II Pass-Through (Sec 115UB), 12.5%/20% & Loss Rule",
      "01:02 5.2 Finance Act Sec 2(14) Capital Asset Shield & 10% Sec 194LBB TDS",
      "01:48 5.3 Cat III Fund-Level MMR, GIFT IFSC Sec 10(4D) & 1-Mark Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (AIF Unit 5): B — Under Section 194LBB, Cat I & II AIFs deduct 10% TDS for resident investors (and rates in force under DTAA for NRIs), issuing Form 64C to investors. Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XIX", "AIF Taxation India 2026", "Section 115UB Pass Through", "Section 2(14) AIF Capital Asset", "Section 194LBB TDS Form 64C", "Category III AIF Tax MMR", "GIFT IFSC Section 10(4D)", "FintekPro"],
  },
  {
    unit: 6,
    file: "NISM_XIX_U06_AIF_Dissolution_Period_75Pct_Governance_16x9_v01",
    title: "NISM Series XIX Unit 6: Reg 29B Dissolution (75%/25% Bids) & CTR Rules",
    summary: "Master SEBI's landmark Reg 29B Dissolution Period overhaul: permanent ban on new Liquidation Schemes, ≥75% investor approval by value, mandatory ≥25% manager-arranged bids for dissenting LP exit, Merchant Banker IM & original-tenure ceiling, 2026 Inoperative Fund rules, 30-day annual CTR filing, SCORES 2.0/SMART ODR & 25% negative marking exam strategy.",
    chapters: [
      "00:00 6.1 Liquidation Scheme Ban & Reg 29B Dissolution Period (≥75%)",
      "00:54 6.2 Mandatory ≥25% Bids Exit Guardrail & 2026 Inoperative Funds",
      "01:33 6.3 30-Day Annual CTR, SCORES/ODR, 25% Neg Marking & Quiz",
    ],
    quizComment: "1-Mark Quiz Verified Answer (AIF Unit 6): C — Entering a Reg 29B Dissolution Period requires ≥75% investor approval by value AND manager-arranged binding bids for ≥25% of unliquidated value for dissenting LPs. Full mocks: https://partner.fintekpro.com",
    tags: ["NISM Series XIX", "SEBI Reg 29B Dissolution Period", "AIF Liquidation Scheme Ban", "AIF 75 Percent Consent 25 Percent Bids", "AIF Compliance Test Report CTR", "SEBI Inoperative AIF 2026", "FintekPro"],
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
    "Official NISM Series XIX-A / XIX-B / XIX-C: Alternative Investment Funds (AIF) Certification",
    "Regulatory Alignment: SEBI (AIF) Regulations 2012 & 2024–2026 Master Circular • Finance Act Sec 2(14) & Sec 115UB",
    "",
    "Chapters:",
    ...item.chapters,
    "",
    ...(playlistId ? [`Full Series XIX AIF Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "Practice AIF Mock Questions & Track LMS Progress: https://partner.fintekpro.com",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
    "",
    "© FintekPro (fintekpro.com) — Educational material only. Alternative Investment Funds carry high market & illiquidity risk.",
    "",
    "#NISMSeriesXIX #AIFIndia #SEBIAIF",
  ].join("\n");
}

async function main() {
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));
  allIds["nism-xixa"] = allIds["nism-xixa"] || { _playlistId: "" };

  if (DRY_RUN) {
    for (const item of PHASE_B7_UNITS) {
      if (item.title.length > 100) throw new Error(`Title >100 chars for Unit ${item.unit}`);
      if (/[<>]/.test(item.summary)) throw new Error(`Angle bracket in summary for Unit ${item.unit}`);
      if (!item.chapters[0].startsWith("00:00 ")) throw new Error(`Unit ${item.unit} must start at 00:00`);
      const mp4 = path.join(EXP, `${item.file}.mp4`);
      const srt = path.join(EXP, `${item.file}.srt`);
      const thumb = path.join(THUMB_DIR, `${item.file}.png`);
      console.log(JSON.stringify({
        dryRun: true,
        courseId: "nism-xixa",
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
    for (const item of PHASE_B7_UNITS) {
      const vid = allIds["nism-xixa"][String(item.unit)];
      const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
      if (!vid || vid.startsWith("reuse:") || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${vid}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      console.log(JSON.stringify({ event: "YT_B7_THUMB", unit: item.unit, videoId: vid, ok: tRes.ok, status: tRes.status }));
      await new Promise((r) => setTimeout(r, 8500));
    }
    return;
  }

  const plId = await ensurePlaylist(token, SERIES_XIX_PLAYLIST_TITLE, SERIES_XIX_PLAYLIST_DESC, allIds["nism-xixa"]._playlistId);
  allIds["nism-xixa"]._playlistId = plId;
  if (allIds["nism-xixb"]) allIds["nism-xixb"]._playlistId = plId;
  if (allIds["nism-xixc"]) allIds["nism-xixc"]._playlistId = plId;
  fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));

  for (const item of PHASE_B7_UNITS) {
    if (allIds["nism-xixa"][String(item.unit)] && !allIds["nism-xixa"][String(item.unit)].startsWith("reuse:")) continue;
    const mp4Path = path.join(EXP, `${item.file}.mp4`);
    const srtPath = path.join(EXP, `${item.file}.srt`);
    const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
    if (!fs.existsSync(mp4Path)) {
      console.warn(JSON.stringify({ event: "YT_B7_SKIP_MISSING_MP4", unit: item.unit, mp4Path }));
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
      await new Promise((r) => setTimeout(r, 8500));
      const tRes = await fetchWithRetry(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      });
      if (!tRes.ok) console.warn(JSON.stringify({ event: "YT_B7_THUMB_WARN", unit: item.unit, status: tRes.status }));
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
        console.warn(JSON.stringify({ event: "YT_B7_CAPTION_WARN", unit: item.unit, status: capInit.status }));
      }
    }

    if (item.quizComment) {
      const cRes = await fetchWithRetry("https://www.googleapis.com/youtube/v3/commentThreads?part=snippet", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ snippet: { videoId: uploaded.id, topLevelComment: { snippet: { textOriginal: item.quizComment } } } }),
      });
      if (!cRes.ok) console.warn(JSON.stringify({ event: "YT_B7_QUIZ_COMMENT_WARN", unit: item.unit, status: cRes.status }));
    }

    allIds["nism-xixa"][String(item.unit)] = uploaded.id;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));
    console.log(JSON.stringify({ event: "YT_B7_UPLOADED", unit: item.unit, videoId: uploaded.id, status: "ok" }));
  }

  execFileSync("node", [path.join(ROOT, "scripts/link-nism-all-youtube-chapters.mjs")], { stdio: "inherit" });
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_B7_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

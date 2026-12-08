#!/usr/bin/env node
/**
 * FintekPro Phase B2 Automated Uploader: NISM Series X-A (Investment Adviser Level 1)
 *
 * Compliant with:
 * - YT-SOP v1.1.0 (FINTEK-POL-SOP-YT-2026-01 — Above Institutional Grade)
 * - SEBI (Investment Advisers) (Second Amendment) Regulations, 2024 (IAASB/BSE)
 * - IRDAI (Protection of Policyholders' Interests) Regulations, 2024
 * - FintekPro Global Coding Rules (GCR v1.0: structured JSON logs, max-3 backoff retries)
 *
 * Usage:
 *   node scripts/upload-nism-phaseB2-youtube.mjs --dry-run
 *   node scripts/upload-nism-phaseB2-youtube.mjs
 *   node scripts/upload-nism-phaseB2-youtube.mjs --apply-thumbnails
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

const SERIES_XA_PLAYLIST_TITLE = "NISM Series X-A: Investment Adviser (Level 1) | 2026 Quick Revision Course";
const SERIES_XA_PLAYLIST_DESC = [
  "Above-institutional-grade 12-chapter quick revision course for NISM Series X-A: Investment Adviser (Level 1) Certification Examination (2026).",
  "",
  "Updated for the SEBI (Investment Advisers) (Second Amendment) Regulations, 2024 (IAASB lien deposits, ₹1.51L fixed fee cap, Part-Time IAs, 300-client/₹3Cr corporatization), IRDAI 2024 30-day free-look rules, and Finance Act 14% employer NPS §80CCD(2).",
  "",
  "Practice 100 Accredited Series X-A Mock Questions & Track LMS Progress: https://partner.fintekpro.com",
  "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
  "",
  "© FintekPro (fintekpro.com) — Educational material only. Securities & financial planning decisions carry market risk.",
  "",
  "#NISMSeriesXA #InvestmentAdviser #FintekPro",
].join("\n");

const PHASE_B2_NEW_CHAPTERS = [
  {
    ch: 1,
    file: "NISM_XA_Ch01_Financial_Planning_TVM_Fisher_16x9_v01",
    title: "NISM Series X-A Ch 1: Financial Planning & TVM Math (2-Min Revision | 2026)",
    summary: "Master the 6-step personal financial planning process, Time Value of Money (PV/FV), exact Fisher Equation for inflation-adjusted real return (5.66% trap), Effective Annual Rate (EAR), Annuity Due, NPV & IRR.",
    chapters: [
      "00:00 1.1 Six-Step Personal Financial Planning Process & TVM",
      "00:39 1.2 Exact Fisher Real Return (5.66% Trap) & EAR",
      "01:17 1.3 Ordinary Annuity vs Annuity Due, NPV & IRR",
    ],
    tags: ["NISM Series X-A", "Investment Adviser Level 1", "SEBI RIA", "Time Value of Money", "Fisher Equation", "NPV IRR", "Financial Planning", "FintekPro", "FintekPro Academy"],
  },
  {
    ch: 3,
    file: "NISM_XA_Ch03_Financial_Ratios_CashFlow_NetWorth_16x9_v01",
    title: "NISM Series X-A Ch 3: Financial Ratios & Net Worth (2-Min Revision | 2026)",
    summary: "Master household balance-sheet diagnostics for NISM Series X-A: Market-Value Net Worth, Liquidity Ratio (3–6 months), Savings Ratio, Debt-to-Income (≤35–40%), Solvency vs Debt-to-Asset (100% identity), and Good vs Bad Debt.",
    chapters: [
      "00:00 3.1 Market-Value Net Worth & Liquidity Ratio (3–6 Mo)",
      "00:41 3.2 Savings Ratio, DTI (≤40%) & Solvency Identity",
      "01:15 3.3 Good Debt vs Bad Debt & Emergency Fund Sequencing",
    ],
    tags: ["NISM Series X-A", "Personal Financial Ratios", "Liquidity Ratio", "Solvency Ratio", "Debt to Income", "SEBI RIA", "FintekPro", "FintekPro Academy"],
  },
  {
    ch: 4,
    file: "NISM_XA_Ch04_Insurance_Planning_HLV_IRDAI_16x9_v01",
    title: "NISM Series X-A Ch 4: Insurance Planning & IRDAI 2024 (2-Min Revision | 2026)",
    summary: "Master life cover sizing (HLV vs Need-Based Gap), core insurance contract principles (Uberrimae Fidei, Indemnity), Pure Term vs ULIPs, Section 45 indisputability, and IRDAI 2024's uniform 30-day free-look update.",
    chapters: [
      "00:00 4.1 Human Life Value (HLV) vs Need-Based Cover Gap",
      "00:40 4.2 Insurance Principles & Pure Term vs ULIPs",
      "01:16 4.3 IRDAI 2024 Uniform 30-Day Free-Look & Sec 45",
    ],
    tags: ["NISM Series X-A", "Insurance Planning", "Human Life Value", "IRDAI 2024 Free Look 30 Days", "Section 45 Insurance Act", "SEBI RIA", "FintekPro"],
  },
  {
    ch: 5,
    file: "NISM_XA_Ch05_Retirement_Planning_NPS_Annuity_16x9_v01",
    title: "NISM Series X-A Ch 5: Retirement, NPS 14% & Annuity (2-Min Revision | 2026)",
    summary: "Master 2-step inflation-adjusted retirement corpus math, PFRDA NPS Tier I vs Tier II, Finance Act 14% private-sector employer §80CCD(2) deduction (New Regime), 60/40 age-60 exit rules & ₹7.5L perquisite cap.",
    chapters: [
      "00:00 5.1 Two-Step Inflation-Adjusted Retirement Corpus Math",
      "00:43 5.2 NPS Tier I/II & 14% Employer §80CCD(2) Tax Update",
      "01:26 5.3 Age-60 60/40 Exit Rules & ₹7.5L Perquisite Cap",
    ],
    tags: ["NISM Series X-A", "Retirement Planning", "NPS Section 80CCD2 14 Percent", "PFRDA NPS Exit", "Annuity Math", "SEBI RIA", "FintekPro"],
  },
  {
    ch: 8,
    file: "NISM_XA_Ch08_Direct_Equity_Debt_PMS_AIF_SIF_16x9_v01",
    title: "NISM Series X-A Ch 8: PMS, AIF, SIF & Bond Duration (2-Min Revision | 2026)",
    summary: "Master SEBI's managed asset ticket ladder (SIF ₹10L, PMS ₹50L, AIF ₹1Cr), bond YTM & Modified Duration sensitivity, P/E vs EV/EBITDA, REITs/InvITs 90% NDCF distribution & SGB 8-year Section 47 tax exemption.",
    chapters: [
      "00:00 8.1 SEBI Asset Ladder: SIF (₹10L), PMS (₹50L), AIF (₹1Cr)",
      "00:45 8.2 Bond YTM, Modified Duration & Equity Multiples",
      "01:23 8.3 REITs, InvITs (90% NDCF) & SGB Sec 47 Tax Rule",
    ],
    tags: ["NISM Series X-A", "SEBI SIF PMS AIF Minimum", "Modified Duration", "REITs InvITs 90 Percent", "Sovereign Gold Bonds", "SEBI RIA", "FintekPro"],
  },
  {
    ch: 10,
    file: "NISM_XA_Ch10_Behavioural_Finance_Client_Biases_16x9_v01",
    title: "NISM Series X-A Ch 10: Behavioural Finance & Biases (2-Min Revision | 2026)",
    summary: "Master Prospect Theory, 2x Loss Aversion, Disposition Effect, Cognitive Biases (Anchoring, Mental Accounting, Confirmation & Recency Bias), and fiduciary IPS safeguards for SEBI RIA client advisory.",
    chapters: [
      "00:00 10.1 Prospect Theory, 2x Loss Aversion & Disposition Effect",
      "00:43 10.2 Anchoring, Mental Accounting, Confirmation & Recency",
      "01:21 10.3 Fiduciary IPS, Auto-Rebalancing & Review Playbook",
    ],
    tags: ["NISM Series X-A", "Behavioural Finance", "Prospect Theory", "Loss Aversion", "Disposition Effect", "Cognitive Biases", "SEBI RIA", "FintekPro"],
  },
  {
    ch: 11,
    file: "NISM_XA_Ch11_SEBI_IA_Regulations_Fees_Deposits_16x9_v01",
    title: "NISM Series X-A Ch 11: SEBI IA Rules & ₹1.51L Fee Cap (2-Min Revision | 2026)",
    summary: "Highest-weightage chapter updated for Dec 2024 SEBI IA Amendments: Any-discipline Graduate eligibility, ₹1L–₹10L IAASB lien deposits replacing net worth, Part-Time IA (75 clients), 2.5% AUA vs ₹1.51L fixed fee cap, 300/₹3Cr corporatization & Reg 22 segregation.",
    chapters: [
      "00:00 11.1 Dec 2024 SEBI IA Overhaul: Deposits (₹1L–₹10L) & PTIA",
      "00:55 11.2 2.5% AUA vs ₹1.51L Fixed Fee & 300/₹3Cr Corporatization",
      "01:36 11.3 Regulation 22 Client-Level Segregation & Exemptions",
    ],
    tags: ["NISM Series X-A", "SEBI IA Regulations 2024 Amendment", "IAASB Deposit Slabs", "RIA Fee Cap 1.51 Lakh", "Part Time Investment Adviser", "Regulation 22 Segregation", "FintekPro"],
  },
  {
    ch: 12,
    file: "NISM_XA_Ch12_RIA_Compliance_Audit_SMART_ODR_16x9_v01",
    title: "NISM Series X-A Ch 12: RIA Compliance, Audit & ODR (2-Min Revision | 2026)",
    summary: "Master SEBI IA Regulations 16, 17 & 19: written IA Agreement, Risk Profiling, Suitability, 5-year record retention, zero client-fund holding, Annual ICAI/ICSI/ICMAI Compliance Audit (6 months), IAASB Ad approval, AI disclosures, SCORES 2.0 & SMART ODR.",
    chapters: [
      "00:00 12.1 Reg 16/17/19 Onboarding, Risk Profile & 5-Yr Records",
      "00:44 12.2 Zero Client Funds, 6-Mo IAASB Audit & AI Disclosures",
      "01:20 12.3 21-Day SLA, SEBI SCORES 2.0 & SMART ODR Ladder",
    ],
    tags: ["NISM Series X-A", "RIA Compliance Audit", "SEBI SCORES 2.0", "SMART ODR", "Regulation 19 Record Keeping", "SEBI Advertisement Code", "FintekPro"],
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
    "Official NISM-Series-X-A: Investment Adviser (Level 1) Certification",
    "Regulatory Alignment: SEBI (Investment Advisers) (Second Amendment) Regulations, 2024 • IAASB (BSE) • IRDAI 2024 • PFRDA NPS (2026)",
    "",
    "Chapters:",
    ...item.chapters,
    "",
    ...(playlistId ? [`Full Series X-A Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "100 Accredited Mock Qs, Worked Numerics & RIA LMS Progress: https://partner.fintekpro.com",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
    "",
    "© FintekPro (fintekpro.com) — Educational material only. Securities investments & advisory services are subject to market risk and SEBI regulations.",
    "",
    "#NISMSeriesXA #InvestmentAdviser #SEBIRIA",
  ].join("\n");
}

async function main() {
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));
  allIds["nism-xa"] = allIds["nism-xa"] || { _playlistId: "" };

  if (DRY_RUN) {
    for (const item of PHASE_B2_NEW_CHAPTERS) {
      if (item.title.length > 100) throw new Error(`Title >100 chars for Ch ${item.ch}`);
      if (!item.chapters[0].startsWith("00:00 ")) throw new Error(`Ch ${item.ch} must start at 00:00`);
      const mp4 = path.join(EXP, `${item.file}.mp4`);
      const srt = path.join(EXP, `${item.file}.srt`);
      const thumb = path.join(THUMB_DIR, `${item.file}.png`);
      console.log(JSON.stringify({
        dryRun: true,
        courseId: "nism-xa",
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
    for (const item of PHASE_B2_NEW_CHAPTERS) {
      const vid = allIds["nism-xa"][String(item.ch)];
      const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
      if (!vid || vid.startsWith("reuse:") || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${vid}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      console.log(JSON.stringify({ event: "YT_B2_THUMB", ch: item.ch, videoId: vid, ok: tRes.ok, status: tRes.status }));
    }
    return;
  }

  const plId = await ensurePlaylist(token, SERIES_XA_PLAYLIST_TITLE, SERIES_XA_PLAYLIST_DESC, allIds["nism-xa"]._playlistId);
  allIds["nism-xa"]._playlistId = plId;
  fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));

  for (const item of PHASE_B2_NEW_CHAPTERS) {
    if (allIds["nism-xa"][String(item.ch)] && !allIds["nism-xa"][String(item.ch)].startsWith("reuse:")) continue;
    const mp4Path = path.join(EXP, `${item.file}.mp4`);
    const srtPath = path.join(EXP, `${item.file}.srt`);
    const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
    if (!fs.existsSync(mp4Path)) {
      console.warn(JSON.stringify({ event: "YT_B2_SKIP_MISSING_MP4", ch: item.ch, mp4Path }));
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
      if (!tRes.ok) console.warn(JSON.stringify({ event: "YT_B2_THUMB_WARN", ch: item.ch, status: tRes.status }));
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
        console.warn(JSON.stringify({ event: "YT_B2_CAPTION_WARN", ch: item.ch, status: capInit.status }));
      }
    }

    allIds["nism-xa"][String(item.ch)] = uploaded.id;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));
    console.log(JSON.stringify({ event: "YT_B2_UPLOADED", ch: item.ch, videoId: uploaded.id, status: "ok" }));
  }

  execFileSync("node", [path.join(ROOT, "scripts/link-nism-all-youtube-chapters.mjs")], { stdio: "inherit" });
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_B2_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

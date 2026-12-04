#!/usr/bin/env node
/**
 * FintekPro YouTube Channel & Video Metadata Optimizer (Idempotent, Dry-Run Safe)
 *
 * Optimizes all already-uploaded NISM Series V-D (MF-SIF) videos via YouTube Data API v3:
 *  1. Verifies / repairs the Master Public Playlist and orders videos 0 -> 10 sequentially.
 *  2. Updates titles (mobile-safe, exam-intent, fixes "Preamble: Preamble:" typo).
 *  3. Fixes YouTube Scrubber Chapters (starts at 00:00, strictly unique ascending >=10s apart).
 *  4. Adds Prev/Next chapter navigation, Full Playlist link, 3 targeted hashtags, and 12-15 tags.
 *  5. Uploads custom high-CTR 1280x720 thumbnails from assets/youtube/thumbnails/.
 *  6. Attempts to upload clean .srt captions from exports/ (logs cleanly if scope lacks force-ssl).
 *
 * Usage:
 *   node scripts/optimize-existing-youtube-videos.mjs --dry-run
 *   node scripts/optimize-existing-youtube-videos.mjs
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const IDS_PATH = path.join(ROOT, "server/services/nism-vd-chapter-youtube-ids.json");
const THUMB_DIR = path.join(ROOT, "assets/youtube/thumbnails");
const QA_OVERRIDES_PATH = path.join(ROOT, "exports/nism_qa_overrides.json");
const CHANNEL_URL = "https://www.youtube.com/@fintekpro";
const DRY_RUN = process.argv.includes("--dry-run");
const CLEAN_PLAYLIST_ONLY = process.argv.includes("--clean-playlist");
const THUMBS_ONLY = process.argv.includes("--thumbs-only");
const FROM_CH = Number((process.argv.find((a) => a.startsWith("--from=")) || "").slice("--from=".length) || "0");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const map = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const idx = t.indexOf("=");
    map[t.slice(0, idx).trim()] = t.slice(idx + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

async function resolveAccessToken() {
  if (DRY_RUN) return "DRY_RUN_TOKEN";
  const env = {
    ...loadEnvFile(path.join(ROOT, ".env")),
    ...loadEnvFile(path.join(ROOT, ".env.youtube")),
  };
  if (process.env.YOUTUBE_OAUTH_ACCESS_TOKEN) return process.env.YOUTUBE_OAUTH_ACCESS_TOKEN;

  const clientId = process.env.YOUTUBE_CLIENT_ID || env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CALENDAR_CLIENT_ID || env.GOOGLE_CALENDAR_CLIENT_ID || "";
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET || env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CALENDAR_CLIENT_SECRET || env.GOOGLE_CALENDAR_CLIENT_SECRET || "";
  const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN || env.YOUTUBE_REFRESH_TOKEN || "";
  if (!refreshToken) throw new Error("Missing YOUTUBE_REFRESH_TOKEN in .env.youtube");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error(`OAuth token refresh failed (${res.status}): ${await res.text()}`);
  const tok = await res.json();
  return tok.access_token;
}

async function ytApi(token, url, method = "GET", body = undefined) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`YouTube API ${method} ${url} failed (${res.status}): ${text}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : {};
}

/**
 * Validated metadata & deduplicated 00:00-anchored YouTube Chapters for Chapters 0-10.
 * Every video strictly obeys YouTube's rules: starts at 00:00, >=3 chapters, >=10s apart.
 */
const CHAPTER_SPECS = [
  {
    ch: 0,
    thumb: "ch00_preamble.png",
    title: "NISM Series V-D Exam Blueprint & Syllabus (MF-SIF Sept 2026 Quick Overview)",
    summary: "Start your NISM Series V-D (MF-SIF) Distributors Certification prep with the complete Sept 2026 workbook scope, exam pattern, passing rules, and 22-chapter weightage blueprint.",
    chapters: [
      "00:00 0.1 Workbook Scope, Consolidated Modules & Effective Date (Pages 1–5)",
      "00:32 0.2 Examination Objectives, Format & Passing Rules (Pages 6–7)",
      "00:55 0.3 Syllabus Weightage Blueprint Across All 22 Chapters (Pages 15–16)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Syllabus", "MF-SIF", "NISM Exam Pattern", "Mutual Fund Distributor Exam", "NISM Sept 2026 Workbook", "SEBI Certification", "AMFI Exam", "FintekPro", "FintekPro Academy", "NISM V-D Blueprint", "MFD India"],
  },
  {
    ch: 1,
    thumb: "ch01.png",
    title: "NISM Series V-D Ch 1: Investment Landscape (3-Min Quick Revision | Sept 2026)",
    summary: "Quick 3-minute exam revision for Chapter 1 (Investment Landscape): financial goals, savings vs investments, asset classes, risk management, behavioural biases, risk profiling & asset allocation.",
    chapters: [
      "00:00 1.1 Investors and Financial Goals (Pages 17–21)",
      "00:28 1.2–1.3 Savings vs Investments & Asset Classes (Pages 21–27)",
      "00:53 1.4–1.5 Investment Risks & Risk Management Strategies (Pages 27–32)",
      "01:19 1.6 Behavioural Biases in Investment Decisions (Pages 32–34)",
      "01:38 1.7 Risk Profiling (Pages 34–35)",
      "01:59 1.8–1.9 Asset Allocation & DIY vs Professional Help (Pages 35–40)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 1", "Investment Landscape", "MF-SIF", "Asset Allocation", "Behavioural Biases", "Risk Profiling", "NISM Quick Revision", "Mutual Fund Distributor", "NISM Series V-A", "FintekPro", "SEBI Certification"],
  },
  {
    ch: 2,
    thumb: "ch02.png",
    title: "NISM Series V-D Ch 2: Concept & Role of Mutual Funds (2-Min Revision | 2026)",
    summary: "Quick 2-minute exam revision for Chapter 2: concept of a mutual fund, SEBI mutual fund scheme classification (equity, debt, hybrid, solution-oriented), and industry growth in India.",
    chapters: [
      "00:00 2.1 Concept & Role of a Mutual Fund (Pages 40–49)",
      "00:29 2.2 SEBI Classification of Mutual Fund Schemes (Pages 49–64)",
      "00:55 2.3 Growth of the Mutual Fund Industry in India (Pages 64–67)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 2", "Concept of Mutual Fund", "SEBI Mutual Fund Classification", "MF-SIF", "Mutual Fund Industry India", "NISM Quick Revision", "NISM Series V-A", "MFD Exam Prep", "FintekPro", "SEBI Certification"],
  },
  {
    ch: 3,
    thumb: "ch03.png",
    title: "NISM Series V-D Ch 3: Legal Structure of Mutual Funds (2-Min Revision | 2026)",
    summary: "Quick 2-minute exam revision for Chapter 3: India's 3-tier mutual fund trust structure, Sponsor, Trustees, AMC, Custodian, RTA service providers, and the role & functions of AMFI.",
    chapters: [
      "00:00 3.1–3.2 Structure & Key Constituents of Mutual Funds in India (Pages 67–72)",
      "00:28 3.3–3.4 AMC Organization Structure & Service Providers (Pages 72–78)",
      "00:57 3.5 Role and Functions of AMFI (Pages 78–81)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 3", "Legal Structure of Mutual Funds", "Sponsor Trustee AMC", "Role of AMFI", "Custodian RTA", "MF-SIF", "NISM Quick Revision", "NISM Series V-A", "FintekPro", "SEBI Certification"],
  },
  {
    ch: 4,
    thumb: "ch04.png",
    title: "NISM Series V-D Ch 4: Legal & Regulatory Framework (2-Min Revision | 2026)",
    summary: "Quick 2-minute exam revision for Chapter 4: Indian financial regulators, SEBI Mutual Fund regulations, AMC due diligence for distributors, SCORES grievance redressal & AMFI Code of Conduct.",
    chapters: [
      "00:00 4.1–4.2 Financial Regulators in India & Role of SEBI (Pages 81–97)",
      "00:30 4.3–4.4 AMC Due Diligence & Investor Grievance Redressal (Pages 97–99)",
      "00:57 4.5 AMFI Code of Conduct for Intermediaries (Pages 99–102)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 4", "SEBI Regulations", "AMFI Code of Conduct", "SCORES Grievance", "AMC Due Diligence", "MF-SIF", "NISM Quick Revision", "NISM Series V-A", "FintekPro", "SEBI Certification"],
  },
  {
    ch: 5,
    thumb: "ch05.png",
    title: "NISM Series V-D Ch 5: Scheme Info — SID, SAI, KIM & Factsheet (2-Min Revision)",
    summary: "Quick 2-minute exam revision for Chapter 5 (7-mark chapter): mandatory disclosures (SID, SAI, KIM), Total Expense Ratio (TER) & NAV valuation, and non-mandatory monthly Fund Factsheet.",
    chapters: [
      "00:00 5.1 Mandatory Scheme Documents: SID, SAI & KIM (Pages 102–119)",
      "00:32 Total Expense Ratio (TER) & Investor Valuation Verification",
      "00:56 5.2 Non-Mandatory Disclosures: Monthly Fund Factsheet (Pages 119–122)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 5", "SID SAI KIM", "Mutual Fund Factsheet", "Scheme Related Information", "TER Disclosure", "MF-SIF", "NISM Quick Revision", "NISM Series V-A", "FintekPro", "SEBI Certification"],
  },
  {
    ch: 6,
    thumb: "ch06.png",
    title: "NISM Series V-D Ch 6: Fund Distribution & Channels (2-Min Revision | 2026)",
    summary: "Quick 2-minute exam revision for Chapter 6: MFD prerequisites (ARN/EUIN), distribution channels, SEBI full-trail commission & disclosures, MFD vs RIA differences, nomination & distributor change.",
    chapters: [
      "00:00 6.1–6.4 Role, Types, Modes & Prerequisites for MF Distributors (Pages 122–131)",
      "00:32 6.5–6.7 Trail Commission, SEBI Disclosures & AMC Due Diligence (Pages 131–138)",
      "00:59 6.8–6.10 MFD vs RIA, Commission Nomination & Change of Distributor (Pages 138–145)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 6", "Mutual Fund Distributor", "ARN EUIN", "Trail Commission SEBI", "MFD vs RIA", "Fund Distribution Channels", "MF-SIF", "NISM Quick Revision", "NISM Series V-A", "FintekPro"],
  },
  {
    ch: 7,
    thumb: "ch07.png",
    title: "NISM Series V-D Ch 7: NAV, TER & Unit Pricing (2-Min Quick Revision | 2026)",
    summary: "Quick 2-minute exam revision for Chapter 7: fair valuation principles, Net Asset Value (NAV) computation, IDCW & distributable reserves, exit load impact, accounting & segregated portfolio pricing.",
    chapters: [
      "00:00 7.1–7.2 Fair Valuation Principles & NAV Computation (Pages 145–156)",
      "00:31 7.3–7.5 IDCW, Exit Load Impact & Key Accounting Rules (Pages 156–159)",
      "01:00 7.6 NAV, TER & Pricing for Segregated Portfolios (Pages 159–161)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 7", "NAV Calculation", "Total Expense Ratio", "Exit Load", "Segregated Portfolio", "Fair Valuation", "MF-SIF", "NISM Quick Revision", "NISM Series V-A", "FintekPro"],
  },
  {
    ch: 8,
    thumb: "ch08.png",
    title: "NISM Series V-D Ch 8: Mutual Fund Taxation Rules (2-Min Quick Revision | 2026)",
    summary: "Quick 2-minute exam revision for Chapter 8 (Taxation): Capital Gains (LTCG/STCG), IDCW tax, stamp duty, loss set-off rules, STT, Section 80C (ELSS), TDS & GST applicability on mutual funds.",
    chapters: [
      "00:00 8.1–8.2 Applicability of Taxes & Capital Gains on Mutual Funds (Pages 161–165)",
      "00:41 8.3–8.6 IDCW, Stamp Duty, Capital Loss Set-Off & STT (Pages 165–169)",
      "01:11 8.7–8.9 Section 80C (ELSS), TDS & GST Applicability (Pages 169–173)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 8", "Mutual Fund Taxation", "LTCG STCG Mutual Funds", "Section 112A", "STT Stamp Duty", "ELSS Section 80C", "MF-SIF", "NISM Quick Revision", "NISM Series V-A", "FintekPro"],
  },
  {
    ch: 9,
    thumb: "ch09.png",
    title: "NISM Series V-D Ch 9: Investor Services, KYC & Cut-Off (2-Min Revision | 2026)",
    summary: "Quick 2-minute exam revision for Chapter 9: NFO process, investment plans, account statements, KYC & cut-off time-stamping, SIP/STP/SWP systematic transactions, TAT, unclaimed assets & folio freeze.",
    chapters: [
      "00:00 9.1–9.4 NFO Process, Pricing, Plans & Unit Allotment (Pages 173–180)",
      "00:11 9.5 Account Statements & CAS for Investments (Pages 180–181)",
      "00:29 9.6–9.10 Investors, Forms, Cut-Off Timings & KYC Rules (Pages 181–212)",
      "00:56 9.11–9.12 Systematic Transactions: SIP, STP & SWP (Pages 212–220)",
      "01:23 9.13–9.17 Non-Financial Transactions, TAT, Unclaimed Assets & Lock-in (Pages 220–236)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 9", "Investor Services", "Mutual Fund Cut Off Time", "KYC Mutual Funds", "SIP STP SWP", "NFO Process", "MF-SIF", "NISM Quick Revision", "NISM Series V-A", "FintekPro"],
  },
  {
    ch: 10,
    thumb: "ch10.png",
    title: "NISM Series V-D Ch 10: Risk, Return & Performance (2-Min Revision | 2026)",
    summary: "Quick 2-minute exam revision for Chapter 10 (5-mark chapter): Simple Return, CAGR & XIRR norms, SEBI return representation rules, Standard Deviation, Beta, Modified Duration, Sharpe Ratio & 9-cell PRC Matrix.",
    chapters: [
      "00:00 10.1–10.4 Risk Factors, Performance Drivers & Return Measures (Pages 236–264)",
      "00:13 10.5 SEBI Norms for Representation of Returns — CAGR & XIRR (Pages 264–265)",
      "00:31 10.6–10.7 Investor Risks & Risk Metrics: SD, Beta, Duration & Sharpe (Pages 265–271)",
      "00:58 10.8 Credit Risk Provisions & 9-Cell PRC Matrix (Pages 271–279)",
    ],
    tags: ["NISM Series V-D", "NISM V-D Chapter 10", "CAGR vs XIRR", "Sharpe Ratio", "Standard Deviation Beta", "PRC Matrix SEBI", "Risk and Return Mutual Funds", "MF-SIF", "NISM Quick Revision", "NISM Series V-A", "FintekPro"],
  },
];

function buildDescription(spec, ids, playlistId) {
  const prevSpec = CHAPTER_SPECS.find((s) => s.ch === spec.ch - 1);
  const nextSpec = CHAPTER_SPECS.find((s) => s.ch === spec.ch + 1);
  const prevId = prevSpec ? ids[String(prevSpec.ch)] : "";
  const nextId = nextSpec ? ids[String(nextSpec.ch)] : "";

  const navLines = [];
  if (playlistId) {
    navLines.push(`Full Course Playlist (All Chapters): https://www.youtube.com/playlist?list=${playlistId}`);
  }
  if (prevId) {
    const label = prevSpec.ch === 0 ? "Preamble (Exam Blueprint)" : `Chapter ${prevSpec.ch}`;
    navLines.push(`Previous — ${label}: https://www.youtube.com/watch?v=${prevId}`);
  }
  if (nextId) {
    const label = `Chapter ${nextSpec.ch}`;
    navLines.push(`Next — ${label}: https://www.youtube.com/watch?v=${nextId}`);
  }

  return [
    spec.summary,
    "",
    "Official NISM-Series-V-D: Mutual Fund – Specialized Investment Fund (MF-SIF) Distributors Certification",
    "Workbook Version: September 2026 (Effective Nov 26, 2026)",
    "",
    "Chapters:",
    ...spec.chapters,
    "",
    ...(navLines.length ? ["Course Navigation:", ...navLines, ""] : []),
    "Interactive Mock Exams, Practice MCQs & LMS Progress: https://partner.fintekpro.com",
    `Subscribe to FintekPro Academy: ${CHANNEL_URL}`,
    "",
    "© FintekPro (fintekpro.com) — Educational material aligned with official NISM Sept 2026 Workbook. Mutual fund & securities investments are subject to market risks.",
    "",
    "#NISMSeriesVD #MFSIF #MutualFundDistributor",
  ].join("\n");
}

async function ensureMasterPlaylist(token, ids) {
  const targetTitle = "NISM Series V-D (MF-SIF) | Sept 2026 Complete Quick Revision Course";
  const targetDescription = [
    "Complete chapter-by-chapter quick revision course for NISM-Series-V-D: Mutual Fund – Specialized Investment Fund (MF-SIF) Distributors Certification (September 2026 Workbook, Effective Nov 26, 2026).",
    "",
    "Watch sequentially from Preamble through Chapter 22 to master Mutual Fund Distribution, Taxation, Risk-Return, Equity Derivatives & Interest Rate Derivatives.",
    "",
    "Interactive Mock Exams & LMS Tracking: https://partner.fintekpro.com",
    `Channel: ${CHANNEL_URL}`,
    "",
    "#NISMSeriesVD #MFSIF #MutualFundDistributor",
  ].join("\n");

  if (DRY_RUN) {
    return ids._playlistId || "DRY_PLAYLIST_ID";
  }

  // 1. Check all existing playlists on the channel
  const listRes = await ytApi(
    token,
    "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status,contentDetails&mine=true&maxResults=50"
  );
  const existing = listRes.items || [];
  console.log(JSON.stringify({ event: "YT_PLAYLISTS_FOUND", count: existing.length, ids: existing.map((p) => ({ id: p.id, title: p.snippet.title, privacy: p.status.privacyStatus, items: p.contentDetails.itemCount })) }));

  let playlist = existing.find((p) => p.id === ids._playlistId) || existing.find((p) => /NISM Series V-D/i.test(p.snippet.title));

  if (!playlist) {
    playlist = await ytApi(token, "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", "POST", {
      snippet: { title: targetTitle, description: targetDescription, defaultLanguage: "en-IN" },
      status: { privacyStatus: "public" },
    });
    console.log(JSON.stringify({ event: "YT_PLAYLIST_CREATED", playlistId: playlist.id, status: "public" }));
  } else {
    await ytApi(token, "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", "PUT", {
      id: playlist.id,
      snippet: { title: targetTitle, description: targetDescription, defaultLanguage: "en-IN" },
      status: { privacyStatus: "public" },
    });
    console.log(JSON.stringify({ event: "YT_PLAYLIST_UPDATED", playlistId: playlist.id, status: "public" }));
  }

  const playlistId = playlist.id;
  if (ids._playlistId !== playlistId) {
    ids._playlistId = playlistId;
    fs.writeFileSync(IDS_PATH, JSON.stringify(ids, null, 2));
  }

  // 2. Ensure all 11 videos (0..10) are in the playlist in exact sequential order,
  //    and remove any stale/superseded/private items not in the active chapterIds map.
  const itemsRes = await ytApi(
    token,
    `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${playlistId}&maxResults=50`
  );
  const existingItems = itemsRes.items || [];
  const activeVideoIds = new Set(
    Object.entries(ids)
      .filter(([k, v]) => !k.startsWith("_") && typeof v === "string" && v.length === 11)
      .map(([, v]) => v)
  );
  const seenActive = new Set();
  let removedStale = 0;
  for (const it of existingItems) {
    const vid = it.snippet?.resourceId?.videoId;
    if (!vid || !activeVideoIds.has(vid) || seenActive.has(vid)) {
      await ytApi(token, `https://www.googleapis.com/youtube/v3/playlistItems?id=${it.id}`, "DELETE");
      removedStale++;
      console.log(JSON.stringify({ event: "YT_PLAYLIST_STALE_REMOVED", itemId: it.id, videoId: vid || "unknown", title: it.snippet?.title }));
    } else {
      seenActive.add(vid);
    }
  }
  console.log(JSON.stringify({ event: "YT_PLAYLIST_CLEANUP_DONE", removedStale, remainingActive: seenActive.size }));

  const freshRes = await ytApi(
    token,
    `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${playlistId}&maxResults=50`
  );
  const itemByVideoId = new Map((freshRes.items || []).map((it) => [it.snippet.resourceId.videoId, it]));

  for (let pos = 0; pos < CHAPTER_SPECS.length; pos++) {
    const spec = CHAPTER_SPECS[pos];
    const vid = ids[String(spec.ch)];
    if (!vid) continue;
    const found = itemByVideoId.get(vid);
    if (!found) {
      await ytApi(token, "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", "POST", {
        snippet: {
          playlistId,
          position: pos,
          resourceId: { kind: "youtube#video", videoId: vid },
        },
      });
      console.log(JSON.stringify({ event: "YT_PLAYLIST_ITEM_ADDED", ch: spec.ch, videoId: vid, position: pos }));
    } else if (found.snippet.position !== pos) {
      await ytApi(token, "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", "PUT", {
        id: found.id,
        snippet: {
          playlistId,
          position: pos,
          resourceId: { kind: "youtube#video", videoId: vid },
        },
      });
      console.log(JSON.stringify({ event: "YT_PLAYLIST_ITEM_REORDERED", ch: spec.ch, videoId: vid, position: pos }));
    }
  }

  return playlistId;
}

async function main() {
  const ids = JSON.parse(fs.readFileSync(IDS_PATH, "utf8"));
  const qaOverrides = fs.existsSync(QA_OVERRIDES_PATH) ? JSON.parse(fs.readFileSync(QA_OVERRIDES_PATH, "utf8")) : {};
  const token = await resolveAccessToken();
  const playlistId = THUMBS_ONLY ? (ids._playlistId || "") : await ensureMasterPlaylist(token, ids);
  if (CLEAN_PLAYLIST_ONLY) {
    console.log(JSON.stringify({ event: "YT_CLEAN_PLAYLIST_COMPLETE", playlistId }));
    return;
  }

  let updatedVideos = 0;
  let updatedThumbs = 0;
  let uploadedCaptions = 0;
  let captionScopeBlocked = false;

  for (const spec of CHAPTER_SPECS) {
    if (spec.ch < FROM_CH) continue;
    const videoId = ids[String(spec.ch)];
    if (!videoId) continue;

    const description = buildDescription(spec, ids, playlistId);
    const thumbPath = path.join(THUMB_DIR, spec.thumb);
    const srtPath = qaOverrides[String(spec.ch)]?.srtPath || "";

    // Validate constraints
    if (spec.title.length > 100) throw new Error(`Title too long (${spec.title.length}) for Ch ${spec.ch}`);
    if (!spec.chapters[0].startsWith("00:00 ")) throw new Error(`Ch ${spec.ch} chapters must start at 00:00`);
    if (spec.chapters.length < 3) throw new Error(`Ch ${spec.ch} must have >=3 chapters`);
    const tagCharLen = spec.tags.join(",").length;
    if (tagCharLen > 480) throw new Error(`Ch ${spec.ch} tags too long (${tagCharLen})`);
    if (!fs.existsSync(thumbPath)) throw new Error(`Missing thumbnail: ${thumbPath}`);

    if (DRY_RUN) {
      console.log(JSON.stringify({
        dryRun: true,
        ch: spec.ch,
        videoId,
        titleLen: spec.title.length,
        title: spec.title,
        chaptersCount: spec.chapters.length,
        tagCount: spec.tags.length,
        thumbExists: fs.existsSync(thumbPath),
        srtExists: Boolean(srtPath && fs.existsSync(srtPath)),
      }));
      continue;
    }

    // 1. Update snippet (title, description, tags, categoryId, language)
    if (!THUMBS_ONLY) {
      await ytApi(token, "https://www.googleapis.com/youtube/v3/videos?part=snippet", "PUT", {
        id: videoId,
        snippet: {
          title: spec.title,
          description,
          tags: spec.tags,
          categoryId: "27",
          defaultLanguage: "en-IN",
          defaultAudioLanguage: "en-IN",
        },
      });
      updatedVideos++;
    }

    // 2. Upload custom 1280x720 thumbnail
    const tRes = await fetch(
      `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${videoId}&uploadType=media`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      }
    );
    if (tRes.ok) {
      updatedThumbs++;
    } else {
      console.warn(JSON.stringify({ event: "YT_THUMB_WARN", ch: spec.ch, videoId, status: tRes.status, body: await tRes.text() }));
    }

    // 3. Upload clean .srt captions (if scope allows)
    if (!captionScopeBlocked && srtPath && fs.existsSync(srtPath)) {
      const capInit = await fetch(
        "https://www.googleapis.com/upload/youtube/v3/captions?uploadType=resumable&part=snippet",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": "application/octet-stream",
          },
          body: JSON.stringify({
            snippet: { videoId, language: "en", name: "English (FintekPro Academy)", isDraft: false },
          }),
        }
      );
      if (capInit.ok) {
        const capUrl = capInit.headers.get("location");
        const putCap = await fetch(capUrl, {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
          body: fs.readFileSync(srtPath),
        });
        if (putCap.ok) {
          uploadedCaptions++;
        } else {
          console.warn(JSON.stringify({ event: "YT_CAPTION_PUT_WARN", ch: spec.ch, videoId, status: putCap.status, body: await putCap.text() }));
        }
      } else {
        const errBody = await capInit.text();
        console.warn(JSON.stringify({ event: "YT_CAPTION_INIT_WARN", ch: spec.ch, videoId, status: capInit.status, body: errBody }));
        if (capInit.status === 403 && /insufficientPermissions|forbidden/i.test(errBody)) {
          captionScopeBlocked = true;
        }
      }
    }

    console.log(JSON.stringify({ event: "YT_VIDEO_OPTIMIZED", ch: spec.ch, videoId, status: "ok" }));
  }

  console.log(JSON.stringify({
    event: "YT_OPTIMIZATION_COMPLETE",
    dryRun: DRY_RUN,
    playlistId,
    updatedVideos,
    updatedThumbs,
    uploadedCaptions,
    captionScopeBlocked,
  }));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_OPTIMIZATION_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

#!/usr/bin/env node
/**
 * FintekPro $0 YouTube Playlist Synchronizer for Reuse-Based NISM Courses
 *
 * Creates/updates Public YouTube Playlists for NISM Series V-B (MF Foundation),
 * NISM CPE (Mutual Funds Refresher), and any other course in nism-all-youtube-ids.json
 * using already-uploaded videos (0 upload quota, $0 cost), strictly obeying YT-SOP v1.0.0.
 *
 * Usage:
 *   node scripts/sync-nism-reuse-playlists.mjs --dry-run
 *   node scripts/sync-nism-reuse-playlists.mjs --only=nism-vb,nism-cpe-mf
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const VD_IDS_PATH = path.join(ROOT, "server/services/nism-vd-chapter-youtube-ids.json");
const ALL_IDS_PATH = path.join(ROOT, "server/services/nism-all-youtube-ids.json");
const DRY_RUN = process.argv.includes("--dry-run");
const ONLY_ARG = (process.argv.find((a) => a.startsWith("--only=")) || "").slice("--only=".length);
const ONLY_SET = new Set(ONLY_ARG ? ONLY_ARG.split(",").map((s) => s.trim()).filter(Boolean) : ["nism-vb", "nism-cpe-mf"]);

const PLAYLIST_META = {
  "nism-vb": {
    title: "NISM Series V-B: Mutual Fund Foundation | 2026 Quick Revision Course",
    description: [
      "Complete chapter-by-chapter quick revision playlist for NISM Series V-B: Mutual Fund Foundation Certification Examination (2026).",
      "",
      "Covers Mutual Fund Concepts, Legal Structure, SEBI Regulations, SID/SAI/KIM, Distribution Channels, NAV/TER, Taxation, Investor Services, Risk-Return & Scheme Selection.",
      "",
      "Practice Mock Exams & LMS Tracking: https://partner.fintekpro.com",
      "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
      "",
      "© FintekPro (fintekpro.com) — Educational material only. Mutual fund & securities investments are subject to market risks.",
      "",
      "#NISMSeriesVB #MutualFundFoundation #FintekPro",
    ].join("\n"),
  },
  "nism-cpe-mf": {
    title: "NISM CPE Mutual Funds Refresher | 2026 MFD Renewal Quick Revision",
    description: [
      "Fast-track NISM Continuing Professional Education (CPE) Mutual Funds Refresher for ARN-renewing Mutual Fund Distributors (2026).",
      "",
      "Revises SEBI Regulations, Scheme Disclosures (SID/SAI/KIM & Factsheet), Trail Commission, NAV/TER & Segregated Portfolios, Post-Budget 2024 Mutual Fund Taxation, Cut-Off/KYC, Risk-Return Metrics (CAGR/XIRR/Sharpe/PRC) & Scheme Selection.",
      "",
      "Practice Mock Exams & LMS Tracking: https://partner.fintekpro.com",
      "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
      "",
      "© FintekPro (fintekpro.com) — Educational material only. Mutual fund & securities investments are subject to market risks.",
      "",
      "#NISMCPE #MutualFundDistributor #FintekPro",
    ].join("\n"),
  },
  "nism-va": {
    title: "NISM Series V-A: Mutual Fund Distributors | 2026 Quick Revision Course",
    description: [
      "Complete chapter-by-chapter quick revision course for NISM Series V-A: Mutual Fund Distributors Certification Examination (2026).",
      "",
      "Practice 500+ Accredited Mock Questions & LMS Tracking: https://partner.fintekpro.com",
      "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
      "",
      "#NISMSeriesVA #MutualFundDistributor #FintekPro",
    ].join("\n"),
  },
  "nism-xiii": {
    title: "NISM Series XIII: Common Derivatives | Equity, Interest Rate & Currency",
    description: [
      "Unified NISM Series XIII: Common Derivatives Certification Course combining Equity Derivatives (Series VIII), Interest Rate Derivatives (Series IV), and Currency Derivatives (Series I).",
      "",
      "Practice Mock Exams & LMS Tracking: https://partner.fintekpro.com",
      "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
      "",
      "#NISMSeriesXIII #CommonDerivatives #FintekPro",
    ].join("\n"),
  },
};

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
  if (!tok.access_token) throw new Error(`OAuth token refresh failed: ${JSON.stringify(tok)}`);
  return tok.access_token;
}

async function ytApi(token, url, method = "GET", body = undefined) {
  const res = await fetchWithRetry(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`YouTube API ${method} ${url} failed (${res.status}): ${text}`);
  return text ? JSON.parse(text) : {};
}

function resolveVideoId(vdIds, allIds, rawVal, depth = 0) {
  if (depth > 4) return "";
  const val = String(rawVal || "").trim();
  if (!val) return "";
  if (val.startsWith("reuse:")) {
    const [, srcCourse, srcCh] = val.split(":");
    if (srcCourse === "nism-vd") return String(vdIds[srcCh] || "").trim();
    return resolveVideoId(vdIds, allIds, allIds[srcCourse]?.[srcCh], depth + 1);
  }
  return val;
}

async function main() {
  const vdIds = JSON.parse(fs.readFileSync(VD_IDS_PATH, "utf8"));
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));
  const token = await getAccessToken();

  let existingPlaylists = [];
  if (!DRY_RUN) {
    const list = await ytApi(token, "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status&mine=true&maxResults=50");
    existingPlaylists = list.items || [];
  }

  for (const courseId of ONLY_SET) {
    const entries = allIds[courseId];
    const meta = PLAYLIST_META[courseId];
    if (!entries || !meta) continue;

    const orderedKeys = Object.keys(entries)
      .filter((k) => !k.startsWith("_"))
      .sort((a, b) => Number(a) - Number(b));
    const videoIds = orderedKeys
      .map((k) => resolveVideoId(vdIds, allIds, entries[k]))
      .filter((id) => id.length === 11);

    if (DRY_RUN) {
      console.log(JSON.stringify({ dryRun: true, courseId, title: meta.title, resolvedVideos: videoIds.length }));
      continue;
    }

    let existingItems = [];
    let isNew = false;
    let pl = existingPlaylists.find((p) => p.id === entries._playlistId) || existingPlaylists.find((p) => p.snippet.title === meta.title);
    if (!pl) {
      pl = await ytApi(token, "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", "POST", {
        snippet: { title: meta.title, description: meta.description, defaultLanguage: "en-IN" },
        status: { privacyStatus: "public" },
      });
      isNew = true;
      console.log(JSON.stringify({ event: "YT_PLAYLIST_CREATED", courseId, playlistId: pl.id }));
      // Wait briefly for YouTube playlist propagation before inserting items
      await new Promise((r) => setTimeout(r, 3000));
    } else {
      await ytApi(token, "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", "PUT", {
        id: pl.id,
        snippet: { title: meta.title, description: meta.description, defaultLanguage: "en-IN" },
        status: { privacyStatus: "public" },
      });
      console.log(JSON.stringify({ event: "YT_PLAYLIST_UPDATED", courseId, playlistId: pl.id }));
    }

    allIds[courseId]._playlistId = pl.id;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));

    if (!isNew) {
      const itemsRes = await ytApi(token, `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${pl.id}&maxResults=50`);
      existingItems = itemsRes.items || [];
    }
    const byVid = new Map(existingItems.map((it) => [it.snippet?.resourceId?.videoId, it]));

    for (let pos = 0; pos < videoIds.length; pos++) {
      const vid = videoIds[pos];
      if (!byVid.has(vid)) {
        await ytApi(token, "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", "POST", {
          snippet: { playlistId: pl.id, position: pos, resourceId: { kind: "youtube#video", videoId: vid } },
        });
      }
    }
    console.log(JSON.stringify({ event: "YT_REUSE_PLAYLIST_SYNCED", courseId, playlistId: pl.id, videos: videoIds.length }));
  }
}

main().catch((e) => {
  console.error(JSON.stringify({ event: "YT_REUSE_PLAYLIST_ERROR", message: e.message || String(e) }));
  process.exit(1);
});

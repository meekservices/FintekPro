#!/usr/bin/env node
/**
 * Upload Phase A delta NISM chapter videos (Series V-A, VIII, IV) + captions
 * to YouTube and sync `server/services/nism-all-youtube-ids.json`.
 */
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const ROOT = "/Users/sangrammohanty/Documents/GitHub/FintekPro";
const EXP = path.join(ROOT, "exports");
const THUMB_DIR = path.join(ROOT, "assets/youtube/thumbnails");
const ALL_IDS_PATH = path.join(ROOT, "server/services/nism-all-youtube-ids.json");
const DRY_RUN = process.argv.includes("--dry-run");
const APPLY_THUMBS_ONLY = process.argv.includes("--apply-thumbnails");

const PHASE_A_DELTAS = [
  { courseId: "nism-va", ch: 11, file: "NISM_VA_Ch11_Financial_Planning_16x9_v01", playlist: "NISM Series V-A: Mutual Fund Distributors", title: "NISM Series V-A Ch 11: Financial Planning & Asset Allocation | Institutional Q&A" },
  { courseId: "nism-va", ch: 12, file: "NISM_VA_Ch12_Choosing_Right_Schemes_16x9_v01", playlist: "NISM Series V-A: Mutual Fund Distributors", title: "NISM Series V-A Ch 12: Helping Investors Choose Right Schemes | Institutional Q&A" },
  { courseId: "nism-viii", ch: 6, file: "NISM_VIII_Ch06_Option_Pricing_Greeks_16x9_v01", playlist: "NISM Series VIII: Equity Derivatives Certification", title: "NISM Series VIII Ch 6: Option Pricing & Option Greeks | Institutional Q&A" },
  { courseId: "nism-viii", ch: 7, file: "NISM_VIII_Ch07_Trading_Systems_16x9_v01", playlist: "NISM Series VIII: Equity Derivatives Certification", title: "NISM Series VIII Ch 7: Trading Systems & Order Matching | Institutional Q&A" },
  { courseId: "nism-viii", ch: 8, file: "NISM_VIII_Ch08_Clearing_Settlement_16x9_v01", playlist: "NISM Series VIII: Equity Derivatives Certification", title: "NISM Series VIII Ch 8: Clearing, Settlement & SPAN/Physical Delivery | Institutional Q&A" },
  { courseId: "nism-viii", ch: 9, file: "NISM_VIII_Ch09_Legal_Regulatory_16x9_v01", playlist: "NISM Series VIII: Equity Derivatives Certification", title: "NISM Series VIII Ch 9: Legal, SCRA, Committees & MWPL 95% Ban | Institutional Q&A" },
  { courseId: "nism-viii", ch: 10, file: "NISM_VIII_Ch10_Accounting_Tax_Sales_16x9_v01", playlist: "NISM Series VIII: Equity Derivatives Certification", title: "NISM Series VIII Ch 10: F&O Sec 43(5) Tax, Audit Turnover & Sales Practices" },
  { courseId: "nism-iv", ch: 2, file: "NISM_IV_Ch02_Money_Market_Rates_16x9_v01", playlist: "NISM Series IV: Interest Rate Derivatives Certification", title: "NISM Series IV Ch 2: Interest Rates & Money Market Instruments | Institutional Q&A" },
  { courseId: "nism-iv", ch: 3, file: "NISM_IV_Ch03_Bond_Valuation_Pricing_16x9_v01", playlist: "NISM Series IV: Interest Rate Derivatives Certification", title: "NISM Series IV Ch 3: Bond Valuation, Clean/Dirty Price & YTM | Institutional Q&A" },
  { courseId: "nism-iv", ch: 4, file: "NISM_IV_Ch04_Duration_Convexity_16x9_v01", playlist: "NISM Series IV: Interest Rate Derivatives Certification", title: "NISM Series IV Ch 4: Bond Risks, Macaulay/Modified Duration & Convexity" },
  { courseId: "nism-iv", ch: 7, file: "NISM_IV_Ch07_IRF_Pricing_CTD_16x9_v01", playlist: "NISM Series IV: Interest Rate Derivatives Certification", title: "NISM Series IV Ch 7: IRF Pricing, Conversion Factor & CTD Bond | Institutional Q&A" },
  { courseId: "nism-iv", ch: 10, file: "NISM_IV_Ch10_Clearing_Margins_Regs_16x9_v01", playlist: "NISM Series IV: Interest Rate Derivatives Certification", title: "NISM Series IV Ch 10: IRD Clearing, SPAN/ELM Margins & RBI-SEBI Governance" },
];

function loadEnv(p) {
  const out = {};
  if (!fs.existsSync(p)) return out;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return out;
}

async function getAccessToken() {
  const env = { ...loadEnv(path.join(ROOT, ".env")), ...loadEnv(path.join(ROOT, ".env.youtube")) };
  const res = await fetch("https://oauth2.googleapis.com/token", {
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
  if (!tok.access_token) throw new Error("OAuth refresh failed: " + JSON.stringify(tok));
  return tok.access_token;
}

async function ensurePlaylist(token, title, existingId) {
  if (existingId) return existingId;
  const res = await fetch("https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { title }, status: { privacyStatus: "public" } }),
  });
  const pl = await res.json();
  if (!res.ok) throw new Error("Playlist create failed: " + JSON.stringify(pl));
  return pl.id;
}

async function uploadVideo(token, item) {
  const mp4Path = path.join(EXP, `${item.file}.mp4`);
  const srtPath = path.join(EXP, `${item.file}.srt`);
  const stat = fs.statSync(mp4Path);
  const initRes = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(stat.size),
      "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify({
      snippet: {
        title: item.title.slice(0, 100),
        description: [
          item.title,
          "",
          `Series: ${item.playlist}`,
          "FintekPro Academy — SEBI & NISM Certification Quick Revision & Institutional Q&A.",
          "",
          "Interactive Mock Exams, Practice MCQs & LMS Progress: https://partner.fintekpro.com",
          "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
          "",
          "© FintekPro (fintekpro.com) — Educational purposes only; mutual fund and securities investments are subject to market risks.",
          "",
          item.courseId === "nism-va"
            ? "#NISMSeriesVA #MutualFundDistributor #FintekPro"
            : item.courseId === "nism-viii"
              ? "#NISMSeriesVIII #EquityDerivatives #FintekPro"
              : "#NISMSeriesIV #InterestRateDerivatives #FintekPro",
        ].join("\n"),
        tags: ["NISM", item.playlist, "SEBI Certification", "NISM Exam Prep", "FintekPro", "FintekPro Academy", `Chapter ${item.ch}`],
        categoryId: "27",
        defaultLanguage: "en-IN",
        defaultAudioLanguage: "en-IN",
      },
      status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
    }),
  });
  if (!initRes.ok) throw new Error(`Upload init failed (${initRes.status}): ${await initRes.text()}`);
  const uploadUrl = initRes.headers.get("location");
  const vidRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(stat.size) },
    body: fs.readFileSync(mp4Path),
  });
  const uploaded = await vidRes.json();
  if (!vidRes.ok) throw new Error(`Upload failed (${vidRes.status}): ${JSON.stringify(uploaded)}`);

  const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
  if (fs.existsSync(thumbPath)) {
    const tRes = await fetch(
      `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      }
    );
    if (!tRes.ok) console.warn(`Thumbnail warning for ${uploaded.id} (${tRes.status}): ${await tRes.text()}`);
  }

  if (fs.existsSync(srtPath)) {
    const capRes = await fetch("https://www.googleapis.com/upload/youtube/v3/captions?uploadType=resumable&part=snippet", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ snippet: { videoId: uploaded.id, language: "en", name: "English CC", isDraft: false } }),
    });
    if (capRes.ok) {
      const capUrl = capRes.headers.get("location");
      const capPut = await fetch(capUrl, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "text/plain" },
        body: fs.readFileSync(srtPath),
      });
      if (!capPut.ok) console.warn(`Caption PUT warning for ${uploaded.id} (${capPut.status}): ${await capPut.text()}`);
    } else {
      console.warn(`Caption init warning for ${uploaded.id} (${capRes.status}): ${await capRes.text()}`);
    }
  }
  return uploaded.id;
}

async function main() {
  const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));
  const pending = PHASE_A_DELTAS.filter((d) => !allIds[d.courseId]?.[String(d.ch)]);
  if (DRY_RUN) {
    for (const d of PHASE_A_DELTAS) {
      const mp4 = path.join(EXP, `${d.file}.mp4`);
      const srt = path.join(EXP, `${d.file}.srt`);
      const thumb = path.join(THUMB_DIR, `${d.file}.png`);
      console.log(`[dry-run] ${d.courseId} Ch ${d.ch}: mp4=${fs.existsSync(mp4)} srt=${fs.existsSync(srt)} thumb=${fs.existsSync(thumb)} (${d.file})`);
    }
    return;
  }
  if (APPLY_THUMBS_ONLY) {
    const token = await getAccessToken();
    for (const item of PHASE_A_DELTAS) {
      const vid = allIds[item.courseId]?.[String(item.ch)];
      const thumbPath = path.join(THUMB_DIR, `${item.file}.png`);
      if (!vid || vid.startsWith("reuse:") || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetch(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${vid}&uploadType=media`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
          body: fs.readFileSync(thumbPath),
        }
      );
      console.log(tRes.ok ? `Applied thumbnail ${item.courseId} Ch ${item.ch} (${vid})` : `Thumb error ${item.courseId} Ch ${item.ch} (${tRes.status}): ${await tRes.text()}`);
    }
    return;
  }
  if (!pending.length) {
    console.log("All 12 Phase A delta videos already uploaded.");
    return;
  }
  const token = await getAccessToken();
  for (const item of pending) {
    const plId = await ensurePlaylist(token, item.playlist, allIds[item.courseId]._playlistId);
    allIds[item.courseId]._playlistId = plId;
    const vid = await uploadVideo(token, item);
    allIds[item.courseId][String(item.ch)] = vid;
    fs.writeFileSync(ALL_IDS_PATH, JSON.stringify(allIds, null, 2));
    await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ snippet: { playlistId: plId, resourceId: { kind: "youtube#video", videoId: vid } } }),
    });
    console.log(`Uploaded ${item.courseId} Ch ${item.ch} -> ${vid}`);
  }
  execFileSync("node", [path.join(ROOT, "scripts/link-nism-all-youtube-chapters.mjs")], { stdio: "inherit" });
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });

#!/usr/bin/env node
/**
 * FintekPro Flagship One-Shot Marathon YouTube Uploader (YT-SOP v2.2.0)
 * Publishes high-watch-time full-syllabus One-Shot Marathon videos with exact 00:00 chapters
 * assembled at $0.00 cost by scripts/build-marathon-oneshot.swift.
 *
 * Usage:
 *   node scripts/upload-marathons-youtube.mjs --dry-run
 *   node scripts/upload-marathons-youtube.mjs
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXP = path.join(ROOT, "exports");
const THUMB_DIR = path.join(ROOT, "assets/youtube/thumbnails");
const STATE_PATH = path.join(ROOT, "exports/.yt_marathons_state.json");
const DRY_RUN = process.argv.includes("--dry-run");

const MARATHONS = [
  {
    id: "marathon-irdai-2024-all5",
    stem: "IRDAI_2024_Complete_All5Exams_OneShot_Marathon_16x9_v01",
    title: "IRDAI 2024 Complete One-Shot Revision: POSP, IC-38 (Life/Health/Gen) & BQP",
    academyUrl: "https://academy.fintekpro.com/tracks/irdai",
    summary:
      "Complete 11-minute One-Shot Mega Revision covering ALL 5 IRDAI insurance licensing exams in one uninterrupted video — POSP (15-Hr), IC-38 Life, IC-38 Health, IC-38 General & Broker Qualified Person (BQP) — 100% updated for IRDAI Policyholder Protection Regulations 2024 & May/June 2024 Master Circulars.",
    tags: [
      "IRDAI 2024 One Shot Revision",
      "IC-38 Full Course One Video",
      "IRDAI POSP Exam 2024",
      "IC-38 Life Health General",
      "Insurance Broker BQP Exam",
      "IRDAI 30 Day Free Look 36 Month PED",
      "FintekPro Academy",
    ],
    hashtags: "#IRDAI2024 #IC38OneShot #FintekProAcademy",
    disclaimer:
      "© FintekPro (fintekpro.com) — Independent educational exam preparation only. Not affiliated with IRDAI or Insurance Institute of India (III).",
  },
  {
    id: "marathon-nism-xv-2026",
    stem: "NISM_XV_Research_Analyst_Complete_OneShot_Marathon_2026_16x9_v01",
    title: "NISM Series XV Research Analyst Complete One-Shot Revision (2026 Syllabus)",
    academyUrl: "https://academy.fintekpro.com/nism/series-xv-ra",
    summary:
      "Complete 22-minute One-Shot Marathon Revision for NISM Series XV: Research Analyst Certification Examination (2026 syllabus) — covering Economics, Industry & Business Moats, DuPont & Financial Ratios, Budget 2026 Buybacks & TERP ₹180, DCF Valuation, MCX Commodities, SEBI Reg 19/20, BSE RAASB 2026 & Technical Analysis.",
    tags: [
      "NISM Series XV One Shot",
      "NISM Series XV Full Course 2026",
      "Research Analyst Exam Revision",
      "SEBI RA Regulations RAASB 2026",
      "NISM XV Commodities Technical Analysis",
      "Budget 2026 Buyback Tax NISM",
      "FintekPro Academy",
    ],
    hashtags: "#NISMSeriesXV #ResearchAnalyst #FintekProAcademy",
    disclaimer:
      "© FintekPro (fintekpro.com) — Independent educational material only. Not affiliated with NISM or SEBI. Securities market investments carry market risk.",
  },
  {
    id: "marathon-cfp-india-2026",
    stem: "CFP_India_2026_Complete_All4Pathways_OneShot_Marathon_16x9_v01",
    title: "CFP India 2026 Complete One-Shot Revision: All 4 Pathways & Capstone",
    academyUrl: "https://academy.fintekpro.com/tracks/cfp",
    summary:
      "Complete 11-minute One-Shot Mega Revision covering ALL 4 FPSB India CFP Certification pathways — TVM Calculator, Investment Planning (MPT/CAPM/Duration), Retirement & 14% NPS, Tax Planning (Finance Act 2025 & Budget 2026 §87A/LTCG/SGB), Risk & Estate (MWP §6/Trusts), and Integrated Capstone Ethics.",
    tags: [
      "CFP India One Shot Revision",
      "CFP India Full Course 2026",
      "FPSB India CFP Exam Prep",
      "CFP Tax Planning 2026",
      "CFP Retirement Corpus NPS 14 Percent",
      "CFP Capstone Financial Plan",
      "FintekPro Academy",
    ],
    hashtags: "#CFPIndia #FinancialPlanning #FintekProAcademy",
    disclaimer:
      "© FintekPro (fintekpro.com) — Independent educational exam preparation only. CFP® is a registered trademark owned outside the U.S. by FPSB Ltd. FintekPro is not affiliated with or endorsed by FPSB Ltd. or FPSB India.",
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

async function getAccessToken() {
  if (DRY_RUN) return "DRY_RUN";
  const env = { ...loadEnvFile(path.join(ROOT, ".env")), ...loadEnvFile(path.join(ROOT, ".env.youtube")) };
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
  if (!tok.access_token) throw new Error(`OAuth failed: ${tok.error || "unknown"}`);
  return tok.access_token;
}

async function main() {
  const state = fs.existsSync(STATE_PATH) ? JSON.parse(fs.readFileSync(STATE_PATH, "utf8")) : {};

  if (DRY_RUN) {
    for (const m of MARATHONS) {
      const mp4 = path.join(EXP, `${m.stem}.mp4`);
      const chPath = path.join(EXP, `${m.stem}.chapters.json`);
      const thumb = path.join(THUMB_DIR, `${m.stem}.png`);
      const ch = fs.existsSync(chPath) ? JSON.parse(fs.readFileSync(chPath, "utf8")) : null;
      if (m.title.length > 100) throw new Error(`Title too long: ${m.id}`);
      if (!ch || !ch.chapters?.length || ch.chapters[0].timestamp !== "00:00") throw new Error(`Invalid chapters: ${m.id}`);
      console.log(
        JSON.stringify({
          event: "YT_MARATHON_DRY_RUN",
          id: m.id,
          titleLen: m.title.length,
          chapters: ch.chapters.length,
          durationSec: Number(ch.totalDurationSec.toFixed(1)),
          mp4MB: fs.existsSync(mp4) ? Number((fs.statSync(mp4).size / (1024 * 1024)).toFixed(1)) : 0,
          thumbExists: fs.existsSync(thumb),
          status: fs.existsSync(mp4) && fs.existsSync(thumb) ? "pass" : "fail",
        })
      );
    }
    return;
  }

  const token = await getAccessToken();
  for (const m of MARATHONS) {
    if (state[m.id]) continue;
    const mp4Path = path.join(EXP, `${m.stem}.mp4`);
    const chPath = path.join(EXP, `${m.stem}.chapters.json`);
    const thumbPath = path.join(THUMB_DIR, `${m.stem}.png`);
    const ch = JSON.parse(fs.readFileSync(chPath, "utf8"));
    const chaptersLines = ch.chapters.map((c) => `${c.timestamp} ${c.label.replace(/[<>]/g, "")}`);
    const description = [
      `Practice Free Sample Mocks & Watermarked Formula Cheat Sheets: ${m.academyUrl}`,
      "",
      m.summary.replace(/[<>]/g, ""),
      "",
      "Chapters:",
      ...chaptersLines,
      "",
      "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro?sub_confirmation=1",
      "Disclosure: Produced with AI-assisted voice synthesis for educational clarity.",
      m.disclaimer,
      "",
      m.hashtags,
    ].join("\n");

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
          title: m.title,
          description,
          tags: m.tags,
          categoryId: "27",
          defaultLanguage: "en-IN",
          defaultAudioLanguage: "en-IN",
        },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
      }),
    });
    if (!initRes.ok) throw new Error(`Marathon init failed (${initRes.status}): ${await initRes.text()}`);
    const putRes = await fetch(initRes.headers.get("location"), {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "Content-Length": String(stat.size) },
      body: fs.readFileSync(mp4Path),
    });
    const uploaded = await putRes.json();
    if (!putRes.ok) throw new Error(`Marathon upload failed: ${JSON.stringify(uploaded)}`);

    await new Promise((r) => setTimeout(r, 8500));
    if (fs.existsSync(thumbPath)) {
      await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      });
    }
    state[m.id] = uploaded.id;
    fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + "\n");
    console.log(JSON.stringify({ event: "YT_MARATHON_UPLOADED", id: m.id, videoId: uploaded.id, status: "ok" }));
    await new Promise((r) => setTimeout(r, 8500));
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_MARATHON_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

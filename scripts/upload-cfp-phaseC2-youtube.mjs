#!/usr/bin/env node
/**
 * FintekPro Phase C2 Automated YouTube Uploader: CFP® India 2026 Mastery Suite
 * 6 Broadcast-Grade 30fps Videos + 6 Companion 9:16 Shorts covering all 4 FPSB India CFP Pathways
 *
 * Compliant with YT-SOP v3.0.0, BRAND-POLICY v1.0 (FPSB Ltd. trademark attribution) & GCR v1.0
 *
 * Usage:
 *   node scripts/upload-cfp-phaseC2-youtube.mjs --dry-run
 *   node scripts/upload-cfp-phaseC2-youtube.mjs --schedule-ist
 *   node scripts/upload-cfp-phaseC2-youtube.mjs --shorts --max 6
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const PACK_PATH = path.join(ROOT, "scripts/phaseC2-cfp-pack.json");
const IDS_PATH = path.join(ROOT, "server/services/cfp-youtube-ids.json");

const DRY_RUN = process.argv.includes("--dry-run");
const SHORTS_MODE = process.argv.includes("--shorts");
const APPLY_THUMBS_ONLY = process.argv.includes("--apply-thumbnails");
const SCHEDULE_IST = process.argv.includes("--schedule-ist");
const MAX_ITEMS = (() => {
  const i = process.argv.indexOf("--max");
  return i !== -1 && process.argv[i + 1] ? Number(process.argv[i + 1]) || 99 : 99;
})();
const THUMB_PACING_MS = 8500;

function fmtMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function computePeakIstPublishAt(slotIdx) {
  const istSlots = [{ h: 8, m: 0 }, { h: 13, m: 15 }, { h: 19, m: 30 }];
  const nowUtcMs = Date.now();
  const istOffsetMs = 5.5 * 3600 * 1000;
  const nowIst = new Date(nowUtcMs + istOffsetMs);
  const candidates = [];
  for (let dayOffset = 0; dayOffset <= 5; dayOffset++) {
    for (const s of istSlots) {
      const dIst = new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate() + dayOffset, s.h, s.m, 0));
      const utcMs = dIst.getTime() - istOffsetMs;
      if (utcMs > nowUtcMs + 20 * 60 * 1000) candidates.push(new Date(utcMs).toISOString());
    }
  }
  return candidates[slotIdx] || candidates[0];
}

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
      if (attempt < maxAttempts) await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, attempt - 1)));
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
  if (!tok.access_token) throw new Error(`OAuth refresh failed: ${tok.error || "unknown"}`);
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

function buildChapters(video, timings) {
  const seenSeg = new Set();
  const raw = [];
  for (let i = 0; i < timings.turns.length; i++) {
    const tt = timings.turns[i];
    const turn = video.turns[i];
    if (!seenSeg.has(tt.segmentIdx)) {
      seenSeg.add(tt.segmentIdx);
      const sec = seenSeg.size === 1 ? 0 : Math.floor(tt.startSec);
      raw.push({ sec, label: `${fmtMMSS(sec)} ${turn.headline.replace(/[<>]/g, "")}` });
    }
  }
  if (typeof timings.quizStartSec === "number" && timings.quizStartSec > 20) {
    const qSec = Math.floor(timings.quizStartSec);
    raw.push({ sec: qSec, label: `${fmtMMSS(qSec)} 1-Mark Interactive Exam Quiz` });
  }
  const chapters = [];
  let prev = -999;
  for (const item of raw) {
    if (item.sec - prev >= 10 || chapters.length === 0) {
      chapters.push(item.label);
      prev = item.sec;
    }
  }
  return chapters;
}

function buildDescription(video, chapters, playlistId) {
  return [
    "Free CFP India Exam Calculator, Sample Mocks & Formula Sheets (use EARLYBIRD25 for 25% OFF): https://academy.fintekpro.com/tracks/cfp",
    "",
    video.summary.replace(/[<>]/g, ""),
    "",
    `Course Track: ${video.seriesLabel} (${video.weightLabel})`,
    "Indian Regulatory Alignment: Finance Act 2025 • Union Budget 2026 • IRDAI 2024 • SEBI RIA & NPS §80CCD(2) 14%",
    "",
    "Chapters:",
    ...chapters,
    "",
    `Interactive Quiz Question: ${video.quiz.question.replace(/[<>]/g, "")}`,
    "Drop A, B, C, or D in the comments below!",
    "",
    ...(playlistId ? [`Full CFP India 2026 Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro?sub_confirmation=1",
    "",
    "Disclosure: Produced with AI-assisted voice synthesis for educational clarity.",
    "© FintekPro (fintekpro.com) — Independent educational exam preparation only. CFP® and CERTIFIED FINANCIAL PLANNER® are registered trademarks owned outside the U.S. by FPSB Ltd. FintekPro is not affiliated with or endorsed by FPSB Ltd. or FPSB India.",
    "",
    "#CFPIndia #FinancialPlanning #FintekProAcademy",
  ].join("\n");
}

function buildShortMeta(video, mainVideoId) {
  const title = `${video.shortSpec.hookLine1} ${video.shortSpec.hookLine2} | ${video.thumbBadge} #Shorts`.replace(/[<>]/g, "").slice(0, 98);
  const description = [
    "Free CFP Exam Calculator & Mocks: https://academy.fintekpro.com/tracks/cfp",
    "",
    video.shortSpec.formula.replace(/[<>]/g, ""),
    "",
    ...video.shortSpec.bullets.map((b) => `- ${b.replace(/[<>]/g, "")}`),
    "",
    video.shortSpec.trapText.replace(/[<>]/g, ""),
    ...(mainVideoId ? ["", `Watch Full 2-Min Masterclass: https://www.youtube.com/watch?v=${mainVideoId}`] : []),
    "",
    "Disclosure: AI-assisted educational voiceover. Independent prep — not affiliated with FPSB Ltd. or FPSB India.",
    "#Shorts #CFPIndia #FinancialPlanning #FintekProAcademy",
  ].join("\n");
  return { title, description };
}

function loadIdsStore() {
  if (fs.existsSync(IDS_PATH)) return JSON.parse(fs.readFileSync(IDS_PATH, "utf8"));
  return { _playlistId: "", _updatedAt: new Date().toISOString(), videos: {}, shorts: {} };
}

function saveIdsStore(store) {
  store._updatedAt = new Date().toISOString();
  fs.writeFileSync(IDS_PATH, JSON.stringify(store, null, 2) + "\n");
}

async function main() {
  const pack = JSON.parse(fs.readFileSync(PACK_PATH, "utf8"));
  const expDir = path.join(ROOT, pack.videoOutDir);
  const shortsDir = path.join(ROOT, pack.shortsOutDir);
  const thumbDir = path.join(ROOT, pack.thumbOutDir);
  const audioDir = path.join(ROOT, pack.audioOutDir);
  const store = loadIdsStore();

  // Zero-GCP-Video-Hosting guard (YT-SOP v3.0.0)
  const clientPublicDir = path.join(ROOT, "client/public");
  if (fs.existsSync(clientPublicDir)) {
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (/\.(mp4|mov|webm|mkv)$/i.test(entry.name)) {
          throw new Error(`ZERO-GCP-VIDEO-HOSTING VIOLATION: ${p}`);
        }
      }
    };
    walk(clientPublicDir);
  }

  if (DRY_RUN) {
    let passed = 0;
    for (const v of pack.videos) {
      const mp4 = path.join(expDir, `${v.stem}.mp4`);
      const srt = path.join(expDir, `${v.stem}.srt`);
      const thumb = path.join(thumbDir, `${v.stem}.png`);
      const shortMp4 = path.join(shortsDir, `${v.shortStem}.mp4`);
      const timings = JSON.parse(fs.readFileSync(path.join(audioDir, v.id, "timings.json"), "utf8"));
      const chapters = buildChapters(v, timings);
      const desc = buildDescription(v, chapters, "PL_DRY_RUN");
      if (v.title.length > 100) throw new Error(`Title >100 chars: ${v.id}`);
      if (/[<>]/.test(v.title) || /[<>]/.test(desc)) throw new Error(`Angle brackets in ${v.id}`);
      if (!chapters[0]?.startsWith("00:00 ")) throw new Error(`Missing 00:00 chapter: ${v.id}`);
      const ok = fs.existsSync(mp4) && fs.existsSync(shortMp4) && fs.existsSync(srt) && fs.existsSync(thumb);
      if (ok) passed++;
      console.log(JSON.stringify({
        event: "YT_PHASEC2_DRY_RUN",
        videoId: v.id,
        titleLen: v.title.length,
        chaptersCount: chapters.length,
        durationSec: timings.totalDurationSec,
        mp4MB: fs.existsSync(mp4) ? Number((fs.statSync(mp4).size / (1024 * 1024)).toFixed(2)) : 0,
        shortMB: fs.existsSync(shortMp4) ? Number((fs.statSync(shortMp4).size / (1024 * 1024)).toFixed(2)) : 0,
        status: ok ? "pass" : "incomplete",
      }));
    }
    console.log(JSON.stringify({ event: "YT_PHASEC2_DRY_RUN_SUMMARY", passed, total: pack.videos.length, zeroGcpVideoCheck: "pass" }));
    if (passed !== pack.videos.length) process.exit(1);
    return;
  }

  const token = await getAccessToken();

  if (SHORTS_MODE) {
    let uploadedCount = 0;
    for (const v of pack.videos) {
      if (uploadedCount >= MAX_ITEMS) break;
      if (store.shorts[v.id]) continue;
      const shortMp4 = path.join(shortsDir, `${v.shortStem}.mp4`);
      if (!fs.existsSync(shortMp4)) continue;
      const stat = fs.statSync(shortMp4);
      const meta = buildShortMeta(v, store.videos[v.id] || "");
      const initRes = await fetchWithRetry("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(stat.size),
          "X-Upload-Content-Type": "video/mp4",
        },
        body: JSON.stringify({
          snippet: { title: meta.title, description: meta.description, tags: [...v.tags, "Shorts"], categoryId: "27", defaultLanguage: "en-IN", defaultAudioLanguage: "en-IN" },
          status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
        }),
      });
      if (!initRes.ok) throw new Error(`Short init failed: ${await initRes.text()}`);
      const putRes = await fetchWithRetry(initRes.headers.get("location"), { method: "PUT", headers: { "Content-Type": "video/mp4", "Content-Length": String(stat.size) }, body: fs.readFileSync(shortMp4) });
      const uploaded = await putRes.json();
      if (!putRes.ok) throw new Error(`Short upload failed: ${JSON.stringify(uploaded)}`);
      store.shorts[v.id] = uploaded.id;
      saveIdsStore(store);
      uploadedCount++;
      console.log(JSON.stringify({ event: "YT_PHASEC2_SHORT_UPLOADED", videoId: v.id, ytId: uploaded.id, status: "ok" }));
      await new Promise((r) => setTimeout(r, THUMB_PACING_MS));
    }
    return;
  }

  const plId = await ensurePlaylist(token, pack.playlist.title, pack.playlist.description, store._playlistId);
  store._playlistId = plId;
  saveIdsStore(store);

  let slotIdx = 0;
  for (const v of pack.videos) {
    if (store.videos[v.id]) continue;
    const mp4Path = path.join(expDir, `${v.stem}.mp4`);
    const srtPath = path.join(expDir, `${v.stem}.srt`);
    const thumbPath = path.join(thumbDir, `${v.stem}.png`);
    const timings = JSON.parse(fs.readFileSync(path.join(audioDir, v.id, "timings.json"), "utf8"));
    const chapters = buildChapters(v, timings);
    const stat = fs.statSync(mp4Path);
    const statusPayload = SCHEDULE_IST
      ? { privacyStatus: "private", publishAt: computePeakIstPublishAt(slotIdx++), selfDeclaredMadeForKids: false }
      : { privacyStatus: "public", selfDeclaredMadeForKids: false };

    const initRes = await fetchWithRetry("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(stat.size),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: { title: v.title, description: buildDescription(v, chapters, plId), tags: v.tags, categoryId: "27", defaultLanguage: "en-IN", defaultAudioLanguage: "en-IN" },
        status: statusPayload,
      }),
    });
    if (!initRes.ok) throw new Error(`Upload init failed: ${await initRes.text()}`);
    const putRes = await fetchWithRetry(initRes.headers.get("location"), { method: "PUT", headers: { "Content-Type": "video/mp4", "Content-Length": String(stat.size) }, body: fs.readFileSync(mp4Path) });
    const uploaded = await putRes.json();
    if (!putRes.ok) throw new Error(`Upload failed: ${JSON.stringify(uploaded)}`);

    await fetchWithRetry("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ snippet: { playlistId: plId, resourceId: { kind: "youtube#video", videoId: uploaded.id } } }),
    });

    if (fs.existsSync(thumbPath)) {
      await new Promise((r) => setTimeout(r, THUMB_PACING_MS));
      await fetchWithRetry(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      });
    }

    if (fs.existsSync(srtPath)) {
      const capInit = await fetchWithRetry("https://www.googleapis.com/upload/youtube/v3/captions?uploadType=resumable&part=snippet", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ snippet: { videoId: uploaded.id, language: "en", name: "English (FintekPro Academy)", isDraft: false } }),
      });
      if (capInit.ok) {
        await fetchWithRetry(capInit.headers.get("location"), { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" }, body: fs.readFileSync(srtPath) });
      }
    }

    store.videos[v.id] = uploaded.id;
    saveIdsStore(store);
    console.log(JSON.stringify({ event: "YT_PHASEC2_UPLOADED", videoId: v.id, ytId: uploaded.id, status: "ok" }));
    await new Promise((r) => setTimeout(r, THUMB_PACING_MS));
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_PHASEC2_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

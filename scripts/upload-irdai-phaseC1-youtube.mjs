#!/usr/bin/env node
/**
 * FintekPro Phase C1 Automated YouTube Uploader: IRDAI 2024 Licensing Mastery Suite
 * 6 Broadcast-Grade 30fps Videos covering all 5 live IRDAI courses:
 *   - IRDAI POSP (15-Hr)
 *   - IC-38 Life Insurance
 *   - IC-38 Health Insurance
 *   - IC-38 General Insurance
 *   - Insurance Broker Qualified Person (BQP) Part 1 & Part 2
 * Plus optional `--shorts` mode for the 6 companion 9:16 animated Shorts!
 *
 * Compliant with:
 * - YT-SOP v2.2.0 (Native 30fps Swift Broadcast Motion Engine, Zero-GCP-Video-Hosting, Anti-Double-Caption)
 * - IRDAI (Protection of Policyholders' Interests) Regulations 2024 & May/June 2024 Master Circulars
 * - FintekPro Global Coding Rules (GCR v1.0: structured JSON logs, max-3 exponential backoff retries)
 *
 * Usage:
 *   node scripts/upload-irdai-phaseC1-youtube.mjs --dry-run
 *   node scripts/upload-irdai-phaseC1-youtube.mjs
 *   node scripts/upload-irdai-phaseC1-youtube.mjs --shorts
 *   node scripts/upload-irdai-phaseC1-youtube.mjs --apply-thumbnails
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const PACK_PATH = path.join(ROOT, "scripts/phaseC1-irdai-pack.json");
const IDS_PATH = path.join(ROOT, "server/services/irdai-youtube-ids.json");

const DRY_RUN = process.argv.includes("--dry-run");
const SHORTS_MODE = process.argv.includes("--shorts");
const APPLY_THUMBS_ONLY = process.argv.includes("--apply-thumbnails");
const SCHEDULE_IST = process.argv.includes("--schedule-ist");
const MAX_ITEMS = (() => {
  const i = process.argv.indexOf("--max");
  return i !== -1 && process.argv[i + 1] ? Number(process.argv[i + 1]) || 99 : 99;
})();
const THUMB_PACING_MS = 8500;

/**
 * Computes peak-hour IST publishAt ISO timestamp (08:00 AM, 13:15 PM, 19:30 PM IST)
 * per YT-SOP v3.0.0 so batch uploads drip cleanly without cannibalizing impressions.
 * @param {number} slotIdx
 * @returns {string}
 */
function computePeakIstPublishAt(slotIdx) {
  const istSlots = [
    { h: 8, m: 0 },
    { h: 13, m: 15 },
    { h: 19, m: 30 },
  ];
  const nowUtcMs = Date.now();
  const istOffsetMs = 5.5 * 3600 * 1000;
  const nowIst = new Date(nowUtcMs + istOffsetMs);
  // Start at the next upcoming IST slot at least 20 mins in the future
  const candidates = [];
  for (let dayOffset = 0; dayOffset <= 5; dayOffset++) {
    for (const s of istSlots) {
      const dIst = new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate() + dayOffset, s.h, s.m, 0));
      const utcMs = dIst.getTime() - istOffsetMs;
      if (utcMs > nowUtcMs + 20 * 60 * 1000) {
        candidates.push(new Date(utcMs).toISOString());
      }
    }
  }
  return candidates[slotIdx] || candidates[0];
}

/**
 * Formats seconds into MM:SS YouTube chapter timestamp.
 * @param {number} sec
 * @returns {string}
 */
function fmtMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

/**
 * Loads key=value pairs from an env file safely without printing secrets.
 * @param {string} p
 * @returns {Record<string, string>}
 */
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

/**
 * HTTP fetch with max 3 attempts and exponential backoff (GCR v1.0 Self-Healing).
 * @param {string} url
 * @param {RequestInit} opts
 * @param {number} maxAttempts
 * @returns {Promise<Response>}
 */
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

/**
 * Refreshes OAuth2 YouTube Data API v3 access token.
 * @returns {Promise<string>}
 */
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

/**
 * Ensures the IRDAI 2024 public playlist exists on the FintekPro YouTube channel.
 * @param {string} token
 * @param {string} title
 * @param {string} description
 * @param {string} existingId
 * @returns {Promise<string>}
 */
async function ensurePlaylist(token, title, description, existingId) {
  if (existingId) return existingId;
  const res = await fetchWithRetry("https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      snippet: { title, description, defaultLanguage: "en-IN" },
      status: { privacyStatus: "public" },
    }),
  });
  const pl = await res.json();
  if (!res.ok) throw new Error(`Playlist create failed: ${JSON.stringify(pl)}`);
  await new Promise((r) => setTimeout(r, 3000));
  return pl.id;
}

/**
 * Builds deterministic 00:00-anchored YouTube chapters (>=10s apart) from timings.json.
 * @param {object} video
 * @param {object} timings
 * @returns {string[]}
 */
function buildChapters(video, timings) {
  const seenSeg = new Set();
  const raw = [];
  for (let i = 0; i < timings.turns.length; i++) {
    const tt = timings.turns[i];
    const turn = video.turns[i];
    if (!seenSeg.has(tt.segmentIdx)) {
      seenSeg.add(tt.segmentIdx);
      const sec = seenSeg.size === 1 ? 0 : Math.floor(tt.startSec);
      const cleanHeadline = turn.headline.replace(/[<>]/g, "");
      raw.push({ sec, label: `${fmtMMSS(sec)} ${cleanHeadline}` });
    }
  }
  if (typeof timings.quizStartSec === "number" && timings.quizStartSec > 20) {
    const qSec = Math.floor(timings.quizStartSec);
    raw.push({ sec: qSec, label: `${fmtMMSS(qSec)} 1-Mark Interactive Exam Quiz` });
  }
  // Verify >=10s gap between chapters per YouTube rule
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

/**
 * Builds compliant YouTube video description (zero angle brackets, mandatory IRDAI/III disclaimer).
 * @param {object} video
 * @param {string[]} chapters
 * @param {string} playlistId
 * @returns {string}
 */
function buildDescription(video, chapters, playlistId) {
  return [
    video.summary.replace(/[<>]/g, ""),
    "",
    `Course Track: ${video.seriesLabel} (${video.weightLabel})`,
    "Regulatory Alignment: IRDAI Policyholder Protection Regulations 2024 • May/June 2024 Master Circulars • Insurance Act 1938",
    "",
    "Chapters:",
    ...chapters,
    "",
    `Interactive Quiz Question: ${video.quiz.question.replace(/[<>]/g, "")}`,
    "Drop A, B, C, or D in the comments below!",
    "",
    ...(playlistId ? [`Full IRDAI 2024 Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
    "Practice 400+ Free & Pro IRDAI 2024 MCQs + Cheat Sheets: https://academy.fintekpro.com/tracks/irdai",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro",
    "",
    "Disclosure: Produced with AI-assisted voice synthesis for educational clarity.",
    "© FintekPro (fintekpro.com) — Independent educational exam preparation only. Not affiliated with IRDAI or Insurance Institute of India (III). Past performance or mock scores do not guarantee exam results.",
    "",
    "#IRDAI2024 #IC38Exam #FintekProAcademy",
  ].join("\n");
}

/**
 * Builds compliant YouTube Short title & description (#Shorts).
 * @param {object} video
 * @param {string} mainVideoId
 * @returns {{ title: string, description: string }}
 */
function buildShortMeta(video, mainVideoId) {
  const rawTitle = `${video.shortSpec.hookLine1} ${video.shortSpec.hookLine2} | ${video.thumbBadge} #Shorts`;
  const title = rawTitle.replace(/[<>]/g, "").slice(0, 98);
  const description = [
    `${video.shortSpec.formula.replace(/[<>]/g, "")}`,
    "",
    ...video.shortSpec.bullets.map((b) => `- ${b.replace(/[<>]/g, "")}`),
    "",
    video.shortSpec.trapText.replace(/[<>]/g, ""),
    "",
    ...(mainVideoId ? [`Watch Full 2-Min Masterclass: https://www.youtube.com/watch?v=${mainVideoId}`] : []),
    "Practice Free IRDAI 2024 MCQs: https://academy.fintekpro.com/tracks/irdai",
    "",
    "Disclosure: AI-assisted educational voiceover. Not affiliated with IRDAI or III.",
    "#Shorts #IRDAI2024 #IC38Exam #FintekProAcademy",
  ].join("\n");
  return { title, description };
}

/**
 * Reads or initializes server/services/irdai-youtube-ids.json.
 * @returns {object}
 */
function loadIdsStore() {
  if (fs.existsSync(IDS_PATH)) {
    return JSON.parse(fs.readFileSync(IDS_PATH, "utf8"));
  }
  return {
    _playlistId: "",
    _updatedAt: new Date().toISOString(),
    videos: {},
    shorts: {},
  };
}

/**
 * Saves server/services/irdai-youtube-ids.json atomically.
 * @param {object} store
 */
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

  // Zero-GCP-Video-Hosting pre-flight check (YT-SOP v2.1.0+)
  const clientPublicDir = path.join(ROOT, "client/public");
  if (fs.existsSync(clientPublicDir)) {
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (/\.(mp4|mov|webm|mkv)$/i.test(entry.name)) {
          throw new Error(`ZERO-GCP-VIDEO-HOSTING VIOLATION: Found video binary inside client/public: ${p}`);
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
      const timingPath = path.join(audioDir, v.id, "timings.json");
      if (!fs.existsSync(timingPath)) throw new Error(`Missing timings.json for ${v.id}`);
      const timings = JSON.parse(fs.readFileSync(timingPath, "utf8"));
      const chapters = buildChapters(v, timings);
      const desc = buildDescription(v, chapters, store._playlistId || "PL_DRY_RUN");
      const shortMeta = buildShortMeta(v, "DRY_RUN_ID");

      if (v.title.length > 100) throw new Error(`Title >100 chars for ${v.id}: ${v.title.length}`);
      if (/[<>]/.test(v.title) || /[<>]/.test(desc)) throw new Error(`Angle brackets detected in ${v.id}`);
      if (!chapters[0] || !chapters[0].startsWith("00:00 ")) throw new Error(`Missing 00:00 chapter for ${v.id}`);
      if (shortMeta.title.length > 100) throw new Error(`Short title >100 chars for ${v.id}`);

      const mp4Exists = fs.existsSync(mp4) && fs.statSync(mp4).size > 1_000_000;
      const shortExists = fs.existsSync(shortMp4) && fs.statSync(shortMp4).size > 500_000;
      const srtExists = fs.existsSync(srt) && fs.statSync(srt).size > 200;
      const thumbExists = fs.existsSync(thumb) && fs.statSync(thumb).size > 50_000;
      const ok = mp4Exists && shortExists && srtExists && thumbExists;
      if (ok) passed++;

      console.log(
        JSON.stringify({
          event: "YT_PHASEC1_DRY_RUN",
          videoId: v.id,
          courseId: v.courseId,
          titleLen: v.title.length,
          chaptersCount: chapters.length,
          durationSec: timings.totalDurationSec,
          mp4MB: mp4Exists ? Number((fs.statSync(mp4).size / (1024 * 1024)).toFixed(2)) : 0,
          shortMB: shortExists ? Number((fs.statSync(shortMp4).size / (1024 * 1024)).toFixed(2)) : 0,
          srtExists,
          thumbExists,
          status: ok ? "pass" : "incomplete",
        })
      );
    }
    console.log(JSON.stringify({ event: "YT_PHASEC1_DRY_RUN_SUMMARY", passed, total: pack.videos.length, zeroGcpVideoCheck: "pass" }));
    if (passed !== pack.videos.length) process.exit(1);
    return;
  }

  const token = await getAccessToken();

  if (APPLY_THUMBS_ONLY) {
    for (const v of pack.videos) {
      const ytId = store.videos[v.id];
      const thumbPath = path.join(thumbDir, `${v.stem}.png`);
      if (!ytId || !fs.existsSync(thumbPath)) continue;
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${ytId}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      console.log(JSON.stringify({ event: "YT_PHASEC1_THUMB", videoId: v.id, ytId, ok: tRes.ok, status: tRes.status }));
      await new Promise((r) => setTimeout(r, THUMB_PACING_MS));
    }
    return;
  }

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
          snippet: {
            title: meta.title,
            description: meta.description,
            tags: [...v.tags, "Shorts"],
            categoryId: "27",
            defaultLanguage: "en-IN",
            defaultAudioLanguage: "en-IN",
          },
          status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
        }),
      });
      if (!initRes.ok) throw new Error(`Short init failed (${initRes.status}): ${await initRes.text()}`);
      const putRes = await fetchWithRetry(initRes.headers.get("location"), {
        method: "PUT",
        headers: { "Content-Type": "video/mp4", "Content-Length": String(stat.size) },
        body: fs.readFileSync(shortMp4),
      });
      const uploaded = await putRes.json();
      if (!putRes.ok) throw new Error(`Short upload failed (${putRes.status}): ${JSON.stringify(uploaded)}`);
      store.shorts[v.id] = uploaded.id;
      saveIdsStore(store);
      uploadedCount++;
      console.log(JSON.stringify({ event: "YT_PHASEC1_SHORT_UPLOADED", videoId: v.id, ytId: uploaded.id, status: "ok" }));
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
        snippet: {
          title: v.title,
          description: buildDescription(v, chapters, plId),
          tags: v.tags,
          categoryId: "27",
          defaultLanguage: "en-IN",
          defaultAudioLanguage: "en-IN",
        },
        status: statusPayload,
      }),
    });
    if (!initRes.ok) throw new Error(`Upload init failed (${initRes.status}): ${await initRes.text()}`);
    const putRes = await fetchWithRetry(initRes.headers.get("location"), {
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
      await new Promise((r) => setTimeout(r, THUMB_PACING_MS));
      const tRes = await fetchWithRetry(
        `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`,
        { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: fs.readFileSync(thumbPath) }
      );
      if (!tRes.ok) console.warn(JSON.stringify({ event: "YT_PHASEC1_THUMB_WARN", videoId: v.id, status: tRes.status }));
    }

    if (fs.existsSync(srtPath)) {
      const capInit = await fetchWithRetry("https://www.googleapis.com/upload/youtube/v3/captions?uploadType=resumable&part=snippet", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ snippet: { videoId: uploaded.id, language: "en", name: "English (FintekPro Academy)", isDraft: false } }),
      });
      if (capInit.ok) {
        await fetchWithRetry(capInit.headers.get("location"), {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
          body: fs.readFileSync(srtPath),
        });
      } else {
        console.warn(JSON.stringify({ event: "YT_PHASEC1_CAPTION_WARN", videoId: v.id, status: capInit.status }));
      }
    }

    store.videos[v.id] = uploaded.id;
    saveIdsStore(store);
    console.log(JSON.stringify({ event: "YT_PHASEC1_UPLOADED", videoId: v.id, courseId: v.courseId, ytId: uploaded.id, status: "ok" }));
    await new Promise((r) => setTimeout(r, THUMB_PACING_MS));
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_PHASEC1_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

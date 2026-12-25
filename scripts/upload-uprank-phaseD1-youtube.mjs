#!/usr/bin/env node
/**
 * UpRank by FintekPro Phase D1 YouTube Uploader (YT-SOP v3.6.0)
 *
 * Quota-safe execution order (preserves general units & maximizes dedicated video_insert):
 *   1. Upload Channel Trailer (`uprank-trailer-2026`, 16:9) as PUBLIC
 *      -> set custom 1280x720 thumbnail (50 general units)
 *      -> bind `brandingSettings.channel.unsubscribedTrailer` (50 general units)
 *   2. Upload all 6 companion 9:16 Shorts as private + publishAt (`0` general units each!)
 *   3. Upload up to 5 scheduled 16:9 CE & NISM masterclasses as private + publishAt
 *      -> set custom 1280x720 thumbnail (50 general units each, >=8.5s pacing)
 *
 * Enforces Dual-Channel Firewall (`UCmYaciIu5DxAZ5w0ydgjomg` ONLY), `selfDeclaredMadeForKids: false`,
 * `containsSyntheticMedia: true`, idempotent checkpointing (`exports/.yt_phaseD1_state.json`),
 * and clean exit on `uploadLimitExceeded` / `quotaExceeded`. Zero secrets printed.
 */
import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const PACK_PATH = path.join(ROOT, "scripts/phaseD1-uprank-ce-pack.json");
const STATE_PATH = path.join(ROOT, "exports/.yt_phaseD1_state.json");
const EXPECTED_CHANNEL_ID = "UCmYaciIu5DxAZ5w0ydgjomg";
const THUMB_PACING_MS = 8500;
const DRY_RUN = process.argv.includes("--dry-run");

const SHORT_SLOTS_UTC = {
  "nism-viii-stt-greeks-2026": "2026-12-26T02:30:00Z", // Dec 26 08:00 IST
  "ce-01-nism-cpe-2026": "2026-12-26T07:45:00Z",       // Dec 26 13:15 IST
  "ce-02-pmla-cscrf-dpdp": "2026-12-27T02:30:00Z",     // Dec 27 08:00 IST
  "ce-03-icsi-lodr-pit": "2026-12-27T07:45:00Z",       // Dec 27 13:15 IST
  "ce-04-icai-schedule-fa-lrs": "2026-12-28T02:30:00Z",// Dec 28 08:00 IST
  "uprank-trailer-2026": "2026-12-28T07:45:00Z",       // Dec 28 13:15 IST
};

const MAIN_SLOTS_UTC = {
  "ce-01-nism-cpe-2026": "2026-12-26T14:00:00Z",       // Dec 26 19:30 IST (Dec 25 occupied by i7INVvkXz3M)
  "ce-02-pmla-cscrf-dpdp": "2026-12-27T14:00:00Z",     // Dec 27 19:30 IST
  "ce-03-icsi-lodr-pit": "2026-12-28T14:00:00Z",       // Dec 28 19:30 IST
  "ce-04-icai-schedule-fa-lrs": "2026-12-29T14:00:00Z",// Dec 29 19:30 IST
  "nism-viii-stt-greeks-2026": "2026-12-30T14:00:00Z", // Dec 30 19:30 IST
};

const SHORT_TITLES = {
  "uprank-trailer-2026": "34 CE & Exam Tracks in One Platform! | UpRank by FintekPro #Shorts",
  "nism-viii-stt-greeks-2026": "F&O STT Hiked to 0.05% & 0.15% in 2026! | NISM Series VIII #Shorts",
  "ce-01-nism-cpe-2026": "Renewing NISM ARN or RIA? 3 New 2026 Traps! | NISM CPE #Shorts",
  "ce-02-pmla-cscrf-dpdp": "7 Days for STR vs 15th for CTR! | PMLA & CSCRF CE #Shorts",
  "ce-03-icsi-lodr-pit": "₹1,000 Cr or 10% Turnover — Material RPT Rule! | ICSI CE #Shorts",
  "ce-04-icai-schedule-fa-lrs": "Forgot Schedule FA? ₹10 Lakh Penalty/Yr! | ICAI CE #Shorts",
};

const TRACK_URLS = {
  "uprank-trailer-2026": "https://uprank.fintekpro.com",
  "ce-01-nism-cpe-2026": "https://uprank.fintekpro.com/tracks/ce-nism-cpe-renewal",
  "ce-02-pmla-cscrf-dpdp": "https://uprank.fintekpro.com/tracks/ce-pmla-aml-cscrf",
  "ce-03-icsi-lodr-pit": "https://uprank.fintekpro.com/tracks/ce-icsi-lodr-rpt-pit",
  "ce-04-icai-schedule-fa-lrs": "https://uprank.fintekpro.com/tracks/ce-us-equities-schedule-fa",
  "nism-viii-stt-greeks-2026": "https://uprank.fintekpro.com/nism/series-viii-ed",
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

async function getAccessToken() {
  if (DRY_RUN) return "DRY_RUN_TOKEN";
  const env = { ...loadEnvFile(path.join(ROOT, ".env")), ...loadEnvFile(path.join(ROOT, ".env.youtube")) };
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET,
      refresh_token: env.YOUTUBE_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
  });
  const tok = await res.json();
  if (!tok.access_token) throw new Error(`OAuth failed: ${tok.error || "unknown"}`);
  return tok.access_token;
}

function loadState() {
  if (fs.existsSync(STATE_PATH)) return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  return { mains: {}, shorts: {}, thumbs: {}, trailerBound: false };
}
function saveState(s) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(s, null, 2) + "\n");
}

function buildMainDescription(video, pack) {
  const url = TRACK_URLS[video.id] || "https://uprank.fintekpro.com";
  const timingsPath = path.join(ROOT, pack.audioOutDir, video.id, "timings.json");
  const chapters = fs.existsSync(timingsPath)
    ? (JSON.parse(fs.readFileSync(timingsPath, "utf8")).chapters || ["00:00 Overview"])
    : ["00:00 Overview"];
  return [
    `Free Sample Mocks & Formula Cheat Sheets (use UPRANK20 for 20% OFF): ${url}`,
    "",
    video.summary.replace(/[<>]/g, ""),
    "",
    `Track: ${video.seriesLabel} (${video.weightLabel})`,
    "",
    "Chapters:",
    ...chapters.map((c) => c.replace(/[<>]/g, "")),
    "",
    `1-Mark Check: ${video.quiz.question.replace(/[<>]/g, "")}`,
    "Drop A, B, C, or D in the comments below!",
    "",
    "Subscribe to UpRank by FintekPro: https://www.youtube.com/@uprankbyfintekpro?sub_confirmation=1",
    "",
    "Disclosure: Produced with AI-assisted voice synthesis for educational clarity.",
    "Disclaimer: Independent continuing education & exam-preparation content only. Not investment, tax, or legal advice. Not affiliated with or endorsed by SEBI, NISM, IRDAI, ICAI, ICSI, ICMAI, FPSB, CFA Institute, GARP, IIBF, or IBBI.",
    "",
    "#UpRankByFintekPro #ContinuingEducation #IndianFinance",
  ].join("\n").slice(0, 4950);
}

function buildShortDescription(video) {
  const url = TRACK_URLS[video.id] || "https://uprank.fintekpro.com";
  return [
    `Free Mocks & Cheat Sheets (code UPRANK20): ${url}`,
    "",
    `${video.shortSpec.hookLine1} ${video.shortSpec.hookLine2}`,
    `${video.shortSpec.formula}`,
    ...video.shortSpec.bullets.map((b) => `• ${b}`),
    "",
    video.shortSpec.trapText,
    "",
    "Subscribe: https://www.youtube.com/@uprankbyfintekpro?sub_confirmation=1",
    "Disclosure: AI-assisted voice synthesis. Educational prep only — not affiliated with SEBI/NISM/IRDAI/ICAI/ICSI/ICMAI.",
    "",
    "#Shorts #UpRankByFintekPro #ContinuingEducation",
  ].join("\n").replace(/[<>]/g, "").slice(0, 4950);
}

async function uploadVideoResumable(token, mp4Path, snippet, status) {
  const bytes = fs.readFileSync(mp4Path);
  const initRes = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(bytes.length),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({ snippet, status }),
    }
  );
  if (!initRes.ok) {
    const errTxt = await initRes.text();
    const err = new Error(`Init upload failed (${initRes.status}): ${errTxt.slice(0, 260)}`);
    err.status = initRes.status;
    err.body = errTxt;
    throw err;
  }
  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) throw new Error("Missing resumable upload location header");

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(bytes.length) },
    body: bytes,
  });
  const txt = await putRes.text();
  if (!putRes.ok) {
    const err = new Error(`PUT upload failed (${putRes.status}): ${txt.slice(0, 260)}`);
    err.status = putRes.status;
    err.body = txt;
    throw err;
  }
  const json = JSON.parse(txt);
  return json.id;
}

async function setThumbnail(token, videoId, pngPath) {
  const bytes = fs.readFileSync(pngPath);
  const res = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
      body: bytes,
    }
  );
  if (!res.ok) {
    const txt = await res.text();
    const err = new Error(`Thumbnail failed (${res.status}): ${txt.slice(0, 220)}`);
    err.status = res.status;
    err.body = txt;
    throw err;
  }
}

async function main() {
  const pack = JSON.parse(fs.readFileSync(PACK_PATH, "utf8"));
  const state = loadState();
  const token = await getAccessToken();

  if (DRY_RUN) {
    console.log(JSON.stringify({ dryRun: true, videos: pack.videos.map((v) => v.id), shortSlots: SHORT_SLOTS_UTC, mainSlots: MAIN_SLOTS_UTC }, null, 2));
    return;
  }

  // Dual-Channel Firewall check
  const chRes = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,brandingSettings&mine=true", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const ch = (await chRes.json()).items?.[0];
  if (!ch || ch.id !== EXPECTED_CHANNEL_ID) {
    throw new Error(`DUAL-CHANNEL FIREWALL: got ${ch?.id}, expected ${EXPECTED_CHANNEL_ID}`);
  }

  let stoppedReason = null;

  // ── 1. Public Channel Trailer + unsubscribedTrailer binding ───────────────
  const trailer = pack.videos.find((v) => v.id === "uprank-trailer-2026");
  if (trailer) {
    if (!state.mains[trailer.id]) {
      const mp4 = path.join(ROOT, pack.videoOutDir, `${trailer.stem}.mp4`);
      const vidId = await uploadVideoResumable(
        token,
        mp4,
        {
          title: trailer.title,
          description: buildMainDescription(trailer, pack),
          categoryId: "27",
          defaultLanguage: "en-IN",
          defaultAudioLanguage: "en-IN",
          tags: ["UpRank by FintekPro", "Continuing Education India", "NISM exam prep", "CPE credits", "ICAI CPE", "IRDAI 2024", "CFP India"],
        },
        { privacyStatus: "public", selfDeclaredMadeForKids: false, containsSyntheticMedia: true }
      );
      state.mains[trailer.id] = { videoId: vidId, privacy: "public", uploadedAt: new Date().toISOString() };
      saveState(state);
      console.log(JSON.stringify({ event: "TRAILER_UPLOADED", videoId: vidId }));
    }

    const trailerId = state.mains[trailer.id].videoId;
    if (!state.thumbs[trailerId]) {
      const thumbPath = path.join(ROOT, pack.thumbOutDir, `${trailer.stem}.png`);
      if (fs.existsSync(thumbPath)) {
        await setThumbnail(token, trailerId, thumbPath);
        state.thumbs[trailerId] = true;
        saveState(state);
        console.log(JSON.stringify({ event: "TRAILER_THUMB_SET", videoId: trailerId }));
      }
    }

    if (!state.trailerBound) {
      const updRes = await fetch("https://www.googleapis.com/youtube/v3/channels?part=brandingSettings", {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          id: ch.id,
          brandingSettings: {
            ...ch.brandingSettings,
            channel: { ...(ch.brandingSettings?.channel || {}), unsubscribedTrailer: trailerId },
          },
        }),
      });
      if (updRes.ok) {
        state.trailerBound = true;
        saveState(state);
        console.log(JSON.stringify({ event: "TRAILER_BOUND", unsubscribedTrailer: trailerId }));
      } else {
        console.warn(JSON.stringify({ event: "TRAILER_BIND_WARN", status: updRes.status, body: (await updRes.text()).slice(0, 220) }));
      }
    }
  }

  // ── 2. All 6 Companion 9:16 Shorts (0 general quota units) ───────────────
  for (const v of pack.videos) {
    if (state.shorts[v.id]) continue;
    const shortMp4 = path.join(ROOT, pack.shortsOutDir, `${v.shortStem}.mp4`);
    if (!fs.existsSync(shortMp4)) continue;
    try {
      const publishAt = SHORT_SLOTS_UTC[v.id];
      const vidId = await uploadVideoResumable(
        token,
        shortMp4,
        {
          title: (SHORT_TITLES[v.id] || `${v.shortSpec.hookLine1} #Shorts`).slice(0, 100),
          description: buildShortDescription(v),
          categoryId: "27",
          defaultLanguage: "en-IN",
          defaultAudioLanguage: "en-IN",
          tags: ["Shorts", "UpRank by FintekPro", "Continuing Education", "NISM", "CPE"],
        },
        { privacyStatus: "private", publishAt, selfDeclaredMadeForKids: false, containsSyntheticMedia: true }
      );
      state.shorts[v.id] = { videoId: vidId, publishAt };
      saveState(state);
      console.log(JSON.stringify({ event: "SHORT_SCHEDULED", id: v.id, videoId: vidId, publishAt }));
    } catch (err) {
      console.warn(JSON.stringify({ event: "SHORT_UPLOAD_STOP", id: v.id, status: err.status, message: err.message }));
      if (/uploadLimitExceeded|quotaExceeded/i.test(err.body || err.message)) {
        stoppedReason = `short_${v.id}_${err.status}`;
        break;
      }
    }
  }

  // ── 3. Scheduled 16:9 CE & NISM Masterclasses ─────────────────────────────
  if (!stoppedReason) {
    for (const v of pack.videos) {
      if (v.id === "uprank-trailer-2026") continue;
      if (!state.mains[v.id]) {
        const mp4 = path.join(ROOT, pack.videoOutDir, `${v.stem}.mp4`);
        if (!fs.existsSync(mp4)) continue;
        try {
          const publishAt = MAIN_SLOTS_UTC[v.id];
          const vidId = await uploadVideoResumable(
            token,
            mp4,
            {
              title: v.title.slice(0, 100),
              description: buildMainDescription(v, pack),
              categoryId: "27",
              defaultLanguage: "en-IN",
              defaultAudioLanguage: "en-IN",
              tags: ["UpRank by FintekPro", "Continuing Education", "NISM", "CPE", "Indian Finance"],
            },
            { privacyStatus: "private", publishAt, selfDeclaredMadeForKids: false, containsSyntheticMedia: true }
          );
          state.mains[v.id] = { videoId: vidId, publishAt };
          saveState(state);
          console.log(JSON.stringify({ event: "MAIN_SCHEDULED", id: v.id, videoId: vidId, publishAt }));
        } catch (err) {
          console.warn(JSON.stringify({ event: "MAIN_UPLOAD_STOP", id: v.id, status: err.status, message: err.message }));
          if (/uploadLimitExceeded|quotaExceeded/i.test(err.body || err.message)) {
            stoppedReason = `main_${v.id}_${err.status}`;
            break;
          }
          continue;
        }
      }

      const vidId = state.mains[v.id]?.videoId;
      if (vidId && !state.thumbs[vidId]) {
        const thumbPath = path.join(ROOT, pack.thumbOutDir, `${v.stem}.png`);
        if (fs.existsSync(thumbPath)) {
          await new Promise((r) => setTimeout(r, THUMB_PACING_MS));
          try {
            await setThumbnail(token, vidId, thumbPath);
            state.thumbs[vidId] = true;
            saveState(state);
            console.log(JSON.stringify({ event: "MAIN_THUMB_SET", id: v.id, videoId: vidId }));
          } catch (err) {
            console.warn(JSON.stringify({ event: "MAIN_THUMB_STOP", id: v.id, status: err.status, message: err.message }));
            if (/quotaExceeded/i.test(err.body || err.message)) {
              stoppedReason = `thumb_${v.id}`;
            }
          }
        }
      }
    }
  }

  console.log(JSON.stringify({ event: "PHASE_D1_SUMMARY", state, stoppedReason }, null, 2));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "PHASE_D1_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

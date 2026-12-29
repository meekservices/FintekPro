#!/usr/bin/env node
/**
 * UpRank by FintekPro Phase D2 High-Profit Wave Uploader (YT-SOP v3.6.0)
 *
 * Actions:
 *   1. Enforce Dual-Channel Firewall (`UCmYaciIu5DxAZ5w0ydgjomg` ONLY)
 *   2. Retire 0-second duplicate upload `zZc7-I4q2HE` -> `unlisted`
 *   3. Schedule 3 new proven-winner 9:16 Shorts (Dec 29 13:15, Dec 30 08:00, Dec 30 13:15 IST)
 *   4. Schedule 3 new 16:9 Blueprint & Practice With Me Masterclasses (Dec 31, Jan 1, Jan 2 @ 19:30 IST) + custom 1280x720 thumbnails
 *
 * Idempotent checkpoint file: `exports/.yt_phaseD2_state.json`. Zero secrets printed.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const PACK_PATH = path.join(ROOT, "scripts/phaseD2-uprank-profit-wave-pack.json");
const STATE_PATH = path.join(ROOT, "exports/.yt_phaseD2_state.json");
const EXPECTED_CHANNEL_ID = "UCmYaciIu5DxAZ5w0ydgjomg";
const DUPLICATE_ZERO_SEC_ID = "zZc7-I4q2HE";
const THUMB_PACING_MS = 8500;
const DRY_RUN = process.argv.includes("--dry-run");

const SHORT_SLOTS_UTC = {
  "nism-va-blueprint-2026": "2026-12-29T07:45:00Z", // Dec 29 13:15 IST
  "ce-tax-2026-traps-drill": "2026-12-30T02:30:00Z", // Dec 30 08:00 IST
  "irdai-ic38-blueprint-2026": "2026-12-30T07:45:00Z", // Dec 30 13:15 IST
};

const MAIN_SLOTS_UTC = {
  "nism-va-blueprint-2026": "2026-12-31T14:00:00Z", // Dec 31 19:30 IST
  "ce-tax-2026-traps-drill": "2027-01-01T14:00:00Z", // Jan 1 19:30 IST
  "irdai-ic38-blueprint-2026": "2027-01-02T14:00:00Z", // Jan 2 19:30 IST
};

const SHORT_TITLES = {
  "nism-va-blueprint-2026": "Passing NISM V-A in 48 Hours? Hit These 3 Chapters First! #Shorts",
  "ce-tax-2026-traps-drill": "₹12L Tax Rebate EXCLUDES Equity Gains! §87A 2026 Trap #Shorts",
  "irdai-ic38-blueprint-2026": "Only 35% Needed to Pass IRDAI IC-38 — Master These 3 Rules! #Shorts",
};

const TRACK_URLS = {
  "nism-va-blueprint-2026": "https://uprank.fintekpro.com/tracks/nism-va?coupon=UPRANK20",
  "ce-tax-2026-traps-drill": "https://uprank.fintekpro.com/tracks/ce-us-equities-schedule-fa?coupon=UPRANK20",
  "irdai-ic38-blueprint-2026": "https://uprank.fintekpro.com/tracks/irdai?coupon=UPRANK20",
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

function safeFuturePublishAt(iso) {
  const minMs = Date.now() + 30 * 60 * 1000;
  const targetMs = Date.parse(iso);
  if (Number.isFinite(targetMs) && targetMs > minMs) return iso;
  // Fall back to next 08:00 or 13:15 or 19:30 IST slot
  return new Date(Date.now() + 2 * 3600 * 1000).toISOString();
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
  return { duplicateUnlisted: false, mains: {}, shorts: {}, thumbs: {} };
}
function saveState(s) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(s, null, 2) + "\n");
}

function buildMainDescription(video, pack) {
  const url = TRACK_URLS[video.id] || "https://uprank.fintekpro.com?coupon=UPRANK20";
  const timingsPath = path.join(ROOT, pack.audioOutDir, video.id, "timings.json");
  const chapters = fs.existsSync(timingsPath)
    ? (JSON.parse(fs.readFileSync(timingsPath, "utf8")).chapters || ["00:00 Overview"])
    : ["00:00 Overview"];
  return [
    `Free 10-Q Diagnostic + ₹199 7-Day Crash Pass (20% OFF code UPRANK20): ${url}`,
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
    "#UpRankByFintekPro #NISM #IRDAI #ContinuingEducation #IndianFinance",
  ].join("\n").slice(0, 4950);
}

function buildShortDescription(video) {
  const url = TRACK_URLS[video.id] || "https://uprank.fintekpro.com?coupon=UPRANK20";
  return [
    `Free 10-Q Diagnostic & ₹199 Crash Pass (code UPRANK20): ${url}`,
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
    "#Shorts #UpRankByFintekPro #NISM #IRDAI #ContinuingEducation",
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
    },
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
  return JSON.parse(txt).id;
}

async function setThumbnail(token, videoId, pngPath) {
  const bytes = fs.readFileSync(pngPath);
  const res = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
      body: bytes,
    },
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
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          duplicateToUnlist: DUPLICATE_ZERO_SEC_ID,
          videos: pack.videos.map((v) => v.id),
          shortSlots: SHORT_SLOTS_UTC,
          mainSlots: MAIN_SLOTS_UTC,
        },
        null,
        2,
      ),
    );
    return;
  }

  // Dual-Channel Firewall check
  const chRes = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const ch = (await chRes.json()).items?.[0];
  if (!ch || ch.id !== EXPECTED_CHANNEL_ID) {
    throw new Error(`DUAL-CHANNEL FIREWALL: got ${ch?.id}, expected ${EXPECTED_CHANNEL_ID}`);
  }

  // 1. Move 0-second duplicate trailer upload zZc7-I4q2HE -> unlisted
  if (!state.duplicateUnlisted) {
    const getRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=${DUPLICATE_ZERO_SEC_ID}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (getRes.ok) {
      const vid = (await getRes.json()).items?.[0];
      if (vid && vid.status?.privacyStatus !== "unlisted") {
        const updRes = await fetch("https://www.googleapis.com/youtube/v3/videos?part=snippet,status", {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            id: DUPLICATE_ZERO_SEC_ID,
            snippet: {
              title: vid.snippet.title,
              description: vid.snippet.description || "",
              categoryId: vid.snippet.categoryId || "27",
              defaultLanguage: vid.snippet.defaultLanguage || "en-IN",
            },
            status: {
              privacyStatus: "unlisted",
              selfDeclaredMadeForKids: false,
            },
          }),
        });
        if (updRes.ok) {
          state.duplicateUnlisted = true;
          saveState(state);
          console.log(JSON.stringify({ event: "DUPLICATE_UNLISTED", videoId: DUPLICATE_ZERO_SEC_ID }));
        } else {
          console.warn(
            JSON.stringify({ event: "DUPLICATE_UNLIST_WARN", status: updRes.status, body: (await updRes.text()).slice(0, 220) }),
          );
        }
      } else {
        state.duplicateUnlisted = true;
        saveState(state);
        console.log(JSON.stringify({ event: "DUPLICATE_ALREADY_UNLISTED", videoId: DUPLICATE_ZERO_SEC_ID }));
      }
    }
  }

  let stoppedReason = null;

  // 2. Schedule 3 Proven-Winner 9:16 Shorts (0 general quota units)
  for (const v of pack.videos) {
    if (state.shorts[v.id]) continue;
    const shortMp4 = path.join(ROOT, pack.shortsOutDir, `${v.shortStem}.mp4`);
    if (!fs.existsSync(shortMp4)) continue;
    try {
      const publishAt = safeFuturePublishAt(SHORT_SLOTS_UTC[v.id]);
      const vidId = await uploadVideoResumable(
        token,
        shortMp4,
        {
          title: (SHORT_TITLES[v.id] || `${v.shortSpec.hookLine1} #Shorts`).slice(0, 100),
          description: buildShortDescription(v),
          categoryId: "27",
          defaultLanguage: "en-IN",
          defaultAudioLanguage: "en-IN",
          tags: ["Shorts", "UpRank by FintekPro", "NISM", "IRDAI", "Tax CE", "Continuing Education"],
        },
        { privacyStatus: "private", publishAt, selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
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

  // 3. Schedule 3 Blueprint & Practice With Me 16:9 Masterclasses + Custom Thumbnails
  if (!stoppedReason) {
    for (const v of pack.videos) {
      if (!state.mains[v.id]) {
        const mp4 = path.join(ROOT, pack.videoOutDir, `${v.stem}.mp4`);
        if (!fs.existsSync(mp4)) continue;
        try {
          const publishAt = safeFuturePublishAt(MAIN_SLOTS_UTC[v.id]);
          const vidId = await uploadVideoResumable(
            token,
            mp4,
            {
              title: v.title.slice(0, 100),
              description: buildMainDescription(v, pack),
              categoryId: "27",
              defaultLanguage: "en-IN",
              defaultAudioLanguage: "en-IN",
              tags: ["UpRank by FintekPro", "NISM V-A", "IRDAI IC-38", "Tax Traps 2026", "Continuing Education"],
            },
            { privacyStatus: "private", publishAt, selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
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

  console.log(JSON.stringify({ event: "PHASE_D2_SUMMARY", state, stoppedReason }, null, 2));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "PHASE_D2_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

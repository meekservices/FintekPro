#!/usr/bin/env node
/**
 * FintekPro Automated YouTube Channel Uploader & Academy Sync (23 Chapter Videos + Platform Tutorial)
 *
 * Uses your GCP project (fintekpro / 124901641600) YouTube Data API v3.
 * Resumable & quota-safe: saves each uploaded Video ID immediately into
 * server/services/nism-vd-chapter-youtube-ids.json and syncs all 175 subchapter
 * timestamps into server/services/nism-vd-youtube-links.json.
 *
 * Usage:
 *   1. Dry-run verification:
 *        node scripts/upload-nism-vd-chapters-youtube.mjs --dry-run
 *   2. Print 1-time Google OAuth URL (if no token yet):
 *        node scripts/upload-nism-vd-chapters-youtube.mjs --auth-url
 *   3. Exchange auth code & upload:
 *        node scripts/upload-nism-vd-chapters-youtube.mjs --code="4/0A..."
 *   4. Or pass token directly:
 *        YOUTUBE_OAUTH_ACCESS_TOKEN="ya29..." node scripts/upload-nism-vd-chapters-youtube.mjs
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const ART_DIR = "/Users/sangrammohanty/.gemini/antigravity/brain/f99f675b-e25c-47d2-a55e-eb4ee45479be";
const CH_DIR = path.join(ART_DIR, "youtube-nism-vd-chapters");
const CH_MANIFEST_PATH = path.join(CH_DIR, "chapters_manifest.json");
const SUB_PATH = path.join(ROOT, "server/services/nism-vd-subchapters.json");
const IDS_PATH = path.join(ROOT, "server/services/nism-vd-chapter-youtube-ids.json");
const LINKS_PATH = path.join(ROOT, "server/services/nism-vd-youtube-links.json");

function loadEnv() {
  const envPath = path.join(ROOT, ".env");
  if (!fs.existsSync(envPath)) return {};
  const map = {};
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, "");
    map[k] = v;
  }
  return map;
}

const envFile = loadEnv();
const YT_ENV_PATH = path.join(ROOT, ".env.youtube");
if (fs.existsSync(YT_ENV_PATH)) {
  for (const line of fs.readFileSync(YT_ENV_PATH, "utf8").split("\n")) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    envFile[line.slice(0, idx).trim()] = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, "");
  }
}
const clientId = process.env.GOOGLE_CALENDAR_CLIENT_ID || envFile.GOOGLE_CALENDAR_CLIENT_ID || "";
const clientSecret = process.env.GOOGLE_CALENDAR_CLIENT_SECRET || envFile.GOOGLE_CALENDAR_CLIENT_SECRET || "";
const redirectUri = process.env.GOOGLE_CALENDAR_REDIRECT_URI || envFile.GOOGLE_CALENDAR_REDIRECT_URI || "https://developers.google.com/oauthplayground";
const channelUrl = process.env.FINTEKPRO_YOUTUBE_CHANNEL_URL || "https://www.youtube.com/channel/UCmYaciIu5DxAZ5w0ydgjomg";
const privacyStatus = process.env.YOUTUBE_PRIVACY_STATUS || "public";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const showAuthUrl = args.includes("--auth-url");
const applyThumbnailsOnly = args.includes("--apply-thumbnails");
const codeArg = (args.find((a) => a.startsWith("--code=")) || "").slice("--code=".length);
const onlySet = new Set(
  args
    .filter((a) => a.startsWith("--only="))
    .flatMap((a) => a.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean))
);
const replaceSet = new Set(
  args
    .filter((a) => a.startsWith("--replace="))
    .flatMap((a) => a.slice("--replace=".length).split(",").map((s) => s.trim()).filter(Boolean))
);
const qaOverridesPath = path.join(ROOT, "exports/nism_qa_overrides.json");
const qaOverrides = fs.existsSync(qaOverridesPath) ? JSON.parse(fs.readFileSync(qaOverridesPath, "utf8")) : {};

if (showAuthUrl) {
  const scopes = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube",
    "https://www.googleapis.com/auth/youtube.force-ssl",
  ].join(" ");
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", scopes);
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent");
  console.log("\nAuthorize FintekPro YouTube upload scope at:\n");
  console.log(u.toString());
  console.log("\nThen pass the returned authorization code via --code=\"...\" or paste the access token into YOUTUBE_OAUTH_ACCESS_TOKEN.\n");
  process.exit(0);
}

async function resolveAccessToken() {
  if (dryRun) return "DRY_RUN_TOKEN";
  if (process.env.YOUTUBE_OAUTH_ACCESS_TOKEN) return process.env.YOUTUBE_OAUTH_ACCESS_TOKEN;

  if (codeArg) {
    const body = new URLSearchParams({
      code: codeArg,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });
    const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body });
    if (!res.ok) throw new Error(`OAuth code exchange failed (${res.status}): ${await res.text()}`);
    const tok = await res.json();
    if (tok.refresh_token) {
      fs.writeFileSync(YT_ENV_PATH, `YOUTUBE_REFRESH_TOKEN=${tok.refresh_token}\n`, { mode: 0o600 });
      console.log("Saved YOUTUBE_REFRESH_TOKEN securely to .env.youtube (gitignored) for future quota resumes.");
    }
    return tok.access_token;
  }

  const refreshTok = process.env.YOUTUBE_REFRESH_TOKEN || envFile.YOUTUBE_REFRESH_TOKEN || "";
  if (refreshTok) {
    const body = new URLSearchParams({
      refresh_token: refreshTok,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
    });
    const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body });
    if (!res.ok) throw new Error(`Refresh token exchange failed (${res.status}): ${await res.text()}`);
    const tok = await res.json();
    return tok.access_token;
  }

  console.error("No YouTube OAuth token found. Run with --auth-url to authorize, or pass YOUTUBE_OAUTH_ACCESS_TOKEN.");
  process.exit(1);
}

async function ytJson(token, url, method, body) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`YouTube API ${method} ${url} failed (${res.status}): ${await res.text()}`);
  return res.json();
}

async function uploadVideoWithThumb(token, mp4Path, thumbPath, snippet, srtPath = "") {
  if (dryRun) return `dry_${path.basename(mp4Path, ".mp4")}`;
  const stat = fs.statSync(mp4Path);
  const initRes = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(stat.size),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet,
        status: { privacyStatus, selfDeclaredMadeForKids: false },
      }),
    }
  );
  if (!initRes.ok) throw new Error(`Upload init failed (${initRes.status}): ${await initRes.text()}`);
  const uploadUrl = initRes.headers.get("location");
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(stat.size) },
    body: fs.readFileSync(mp4Path),
  });
  if (!putRes.ok) throw new Error(`Upload PUT failed (${putRes.status}): ${await putRes.text()}`);
  const uploaded = await putRes.json();

  if (thumbPath && fs.existsSync(thumbPath)) {
    const tRes = await fetch(
      `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${uploaded.id}&uploadType=media`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
        body: fs.readFileSync(thumbPath),
      }
    );
    if (!tRes.ok) console.warn(`Thumbnail warning for ${uploaded.id}: ${await tRes.text()}`);
  }

  if (srtPath && fs.existsSync(srtPath)) {
    try {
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
            snippet: { videoId: uploaded.id, language: "en", name: "English (FintekPro Studio)", isDraft: false },
          }),
        }
      );
      if (capInit.ok) {
        const capUrl = capInit.headers.get("location");
        const capPut = await fetch(capUrl, {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
          body: fs.readFileSync(srtPath),
        });
        if (!capPut.ok) {
          console.warn(`Caption PUT warning for ${uploaded.id} (${capPut.status}): ${await capPut.text()}`);
        }
      } else {
        console.warn(`Caption init warning for ${uploaded.id} (${capInit.status}): ${await capInit.text()}`);
      }
    } catch (e) {
      console.warn(`Caption upload warning for ${uploaded.id}: ${e.message}`);
    }
  }
  return uploaded.id;
}

async function setVideoPrivacy(token, videoId, status) {
  try {
    await ytJson(token, "https://www.googleapis.com/youtube/v3/videos?part=status", "PUT", {
      id: videoId,
      status: { privacyStatus: status, selfDeclaredMadeForKids: false },
    });
  } catch (e) {
    console.warn(`Privacy update warning for ${videoId}: ${e.message}`);
  }
}

function syncSubchaptersToAcademy(chapterIds) {
  const subCatalog = JSON.parse(fs.readFileSync(SUB_PATH, "utf8"));
  const chManifest = JSON.parse(fs.readFileSync(CH_MANIFEST_PATH, "utf8"));
  const exactStartByCode = new Map();
  for (const ch of chManifest) {
    for (const s of ch.subchapters || []) exactStartByCode.set(s.code, s.startSec);
  }
  const links = {};
  let mapped = 0;
  for (const ch of [subCatalog.preamble, ...subCatalog.chapters]) {
    const m = String(chapterIds[String(ch.chapterNumber)] || "").match(/([a-zA-Z0-9_-]{11})/);
    if (!m) continue;
    const ytId = m[1];
    for (const sub of ch.subchapters) {
      const startSec = exactStartByCode.get(sub.code) ?? 0;
      links[sub.code] = {
        youtubeVideoId: ytId,
        youtubeStartSec: startSec,
        youtubeUrl: `https://www.youtube.com/watch?v=${ytId}&t=${startSec}s`,
      };
      mapped++;
    }
  }
  fs.writeFileSync(LINKS_PATH, JSON.stringify(links, null, 2));
  return mapped;
}

/**
 * Build valid YouTube Scrubber Chapters from manifest subchapters:
 * - Always anchors the first chapter to 00:00
 * - Deduplicates identical timestamps and merges gaps <10s so YouTube activates chapters
 */
function buildValidYouTubeChapters(subchapters) {
  if (!Array.isArray(subchapters) || subchapters.length === 0) return [];
  const groups = [];
  for (const s of subchapters) {
    const rawSec = Number.isFinite(s.startSec) ? s.startSec : 0;
    const sec = groups.length === 0 ? 0 : rawSec;
    const prev = groups[groups.length - 1];
    if (prev && sec - prev.sec < 10) {
      prev.items.push(s);
    } else {
      groups.push({ sec, items: [s] });
    }
  }
  const fmt = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
  return groups.map((g) => {
    const first = g.items[0];
    const last = g.items[g.items.length - 1];
    if (g.items.length === 1) {
      return `${fmt(g.sec)} ${first.code} ${first.title} (${first.pageRange})`;
    }
    const summaryTitle = g.items.map((x) => x.title).join(" & ").slice(0, 78);
    return `${fmt(g.sec)} ${first.code}–${last.code} ${summaryTitle}`;
  });
}

async function main() {
  const token = await resolveAccessToken();
  const chManifest = JSON.parse(fs.readFileSync(CH_MANIFEST_PATH, "utf8"));
  const chapterIds = fs.existsSync(IDS_PATH) ? JSON.parse(fs.readFileSync(IDS_PATH, "utf8")) : {};

  // Ensure Master Playlist
  let playlistId = chapterIds._playlistId || "";
  if (!playlistId) {
    if (dryRun) {
      playlistId = "dry_playlist_master";
    } else {
      const pl = await ytJson(token, "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", "POST", {
        snippet: {
          title: "NISM Series V-D (MF-SIF) | September 2026 Complete Course",
          description: `Official FintekPro Academy chapter-wise masterclasses for NISM-Series-V-D (Sept 2026 Workbook). Study notes & mocks: https://partner.fintekpro.com | Channel: ${channelUrl}`,
        },
        status: { privacyStatus },
      });
      playlistId = pl.id;
      chapterIds._playlistId = playlistId;
      fs.writeFileSync(IDS_PATH, JSON.stringify(chapterIds, null, 2));
    }
  }

  for (const ch of chManifest) {
    const key = String(ch.chapterNumber);
    if (onlySet.size > 0 && !onlySet.has(key)) continue;
    const thumbFile = ch.chapterNumber === 0 ? "ch00_preamble.png" : `ch${String(ch.chapterNumber).padStart(2, "0")}.png`;
    const customThumbPath = path.join(ROOT, "assets/youtube/thumbnails", thumbFile);
    const thumbPath = fs.existsSync(customThumbPath) ? customThumbPath : path.join(CH_DIR, "thumbnails", thumbFile);

    if (applyThumbnailsOnly) {
      const existingId = chapterIds[key];
      if (existingId && fs.existsSync(thumbPath)) {
        const tRes = await fetch(
          `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${existingId}&uploadType=media`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
            body: fs.readFileSync(thumbPath),
          }
        );
        console.log(tRes.ok ? `Applied thumbnail for Ch ${key} (${existingId})` : `Thumbnail Ch ${key} error (${tRes.status}): ${await tRes.text()}`);
      }
      continue;
    }

    const shouldReplace = replaceSet.has(key) || replaceSet.has("all");
    if (chapterIds[key] && !dryRun && !shouldReplace) {
      console.log(`Already uploaded Ch ${key}: ${chapterIds[key]}`);
      continue;
    }
    const ov = qaOverrides[key] || {};
    const mp4Path = ov.mp4Path && fs.existsSync(ov.mp4Path) ? ov.mp4Path : path.join(CH_DIR, ch.fileName);
    const defaultSrt = path.join(CH_DIR, "captions", `${ch.chapterNumber === 0 ? "ch00_preamble" : `ch${String(ch.chapterNumber).padStart(2, "0")}`}.srt`);
    const srtPath = ov.srtPath && fs.existsSync(ov.srtPath) ? ov.srtPath : defaultSrt;
    const chLabel = ch.chapterNumber === 0 ? "Preamble" : `Ch ${ch.chapterNumber}`;
    const cleanTitle = ch.title.replace(/^Preamble:\s*/i, "").trim();
    const minLabel = Math.max(2, Math.round((ch.durationSec || 90) / 60));
    const title = ch.chapterNumber === 0
      ? `NISM Series V-D Exam Blueprint & Syllabus (MF-SIF Sept 2026 Quick Overview)`.slice(0, 99)
      : `NISM Series V-D ${chLabel}: ${cleanTitle} (${minLabel}-Min Revision | 2026)`.slice(0, 99);
    const validChapters = buildValidYouTubeChapters(ch.subchapters);
    const description = [
      `Quick ${minLabel}-minute exam revision for NISM Series V-D (${chLabel}: ${cleanTitle}).`,
      "",
      `Official NISM-Series-V-D: Mutual Fund – Specialized Investment Fund (MF-SIF) Distributors Certification`,
      `Workbook Version: September 2026 (Effective Nov 26, 2026)`,
      "",
      "Chapters:",
      ...validChapters,
      "",
      ...(playlistId ? [`Full Course Playlist: https://www.youtube.com/playlist?list=${playlistId}`] : []),
      `Interactive Mock Exams, Practice MCQs & LMS Progress: https://partner.fintekpro.com`,
      `Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro`,
      "",
      "© FintekPro (fintekpro.com) — Educational material aligned with official NISM Sept 2026 Workbook. Mutual fund & securities investments are subject to market risks.",
      "",
      "#NISMSeriesVD #MFSIF #MutualFundDistributor",
    ].join("\n");

    const oldId = chapterIds[key];
    const ytId = await uploadVideoWithThumb(token, mp4Path, thumbPath, {
      title,
      description,
      tags: ["NISM Series V-D", "MF-SIF", "Mutual Fund Distributor", "NISM Quick Revision", "NISM Sept 2026", "FintekPro", "FintekPro Academy", "SEBI Certification", chLabel, cleanTitle.slice(0, 40)],
      categoryId: "27",
      defaultLanguage: "en-IN",
      defaultAudioLanguage: "en-IN",
    }, srtPath);

    if (!dryRun) {
      await ytJson(token, "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", "POST", {
        snippet: { playlistId, resourceId: { kind: "youtube#video", videoId: ytId } },
      });
      if (shouldReplace && oldId && oldId !== ytId) {
        await setVideoPrivacy(token, oldId, "private");
        console.log(`Set superseded Ch ${key} (${oldId}) to private.`);
      }
      chapterIds[key] = ytId;
      fs.writeFileSync(IDS_PATH, JSON.stringify(chapterIds, null, 2));
      const mappedCount = syncSubchaptersToAcademy(chapterIds);
      console.log(`Uploaded Ch ${key} -> ${ytId} (Academy synced: ${mappedCount} subchapters)`);
    } else {
      console.log(`[dry-run] Ready Ch ${key}: ${path.basename(mp4Path)} + ${thumbFile}${fs.existsSync(srtPath) ? " + .srt" : ""} (${ch.subchapters.length} timestamps)`);
    }
  }

  // Also upload the FintekPro Partner Portal Tutorial if not yet uploaded
  const tutKey = "_platformTutorialId";
  const tutMp4 = path.join(ART_DIR, "fintekpro-advisor-tutorial-1080p.mp4");
  const tutThumb = path.join(ART_DIR, "youtube-thumbnail.png");
  const tutSrt = path.join(ART_DIR, "captions.srt");
  if (!applyThumbnailsOnly && !chapterIds[tutKey] && fs.existsSync(tutMp4) && (onlySet.size === 0 || onlySet.has("tutorial"))) {
    const tutTitle = "FintekPro Partner Portal Tutorial (2026) | Complete Walkthrough for MFDs, RIAs, IFAs & CA Partners";
    const tutDesc = [
      "Complete walkthrough of the FintekPro Financial Advisor & Partner Portal (partner.fintekpro.com).",
      "",
      "Chapters:",
      "00:00 Welcome to FintekPro Partner Portal",
      "00:30 Partner Onboarding & Overview Cockpit (ARN/EUIN & MFCentral AUM Tracker)",
      "01:14 Prospect Intelligence, Lead Pipeline & AI Deal Matcher",
      "01:44 Guided 5-Step Client Onboarding, Digital KYC & Rejection Recovery",
      "02:14 Financial Planning, Proposal Builder, Stock Overlap & Digital E-Sign",
      "03:02 Product Store, KFintech IRIS Hub, Alpaca US Equities & 1-Click Trade Dispatch",
      "03:48 Operations: SIP Health Monitor, Portfolio Drift & Revenue / Payout Cockpit",
      "04:19 Ask Clara AI Co-Pilot (FASP-AI v1.0), Knowledge Hub & NISM CPE Training",
      "04:55 Regulatory Compliance & Getting Started",
      "",
      `Register: https://partner.fintekpro.com/partner/register | Channel: ${channelUrl}`,
      "",
      "Disclaimer: Mutual fund and securities investments are subject to market risks. FASP-AI provides deterministic decision support only.",
    ].join("\n");

    const tutId = await uploadVideoWithThumb(token, tutMp4, tutThumb, {
      title: tutTitle,
      description: tutDesc,
      tags: ["FintekPro", "FintekPro Partner Portal", "MFD Software India", "SEBI RIA Platform", "IFA CRM India"],
      categoryId: "27",
      defaultLanguage: "en-IN",
    }, tutSrt);
    if (!dryRun) {
      chapterIds[tutKey] = tutId;
      fs.writeFileSync(IDS_PATH, JSON.stringify(chapterIds, null, 2));
      console.log(`Uploaded FintekPro Partner Portal Tutorial -> ${tutId}`);
    } else {
      console.log("[dry-run] Ready Platform Tutorial: fintekpro-advisor-tutorial-1080p.mp4 + youtube-thumbnail.png");
    }
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

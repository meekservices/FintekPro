#!/usr/bin/env node
/**
 * FintekPro YouTube Channel Bulk Uploader — NISM Series V-D (September 2026 Workbook)
 *
 * Uploads all 175 watermarked micro-videos (Preamble 0.1–0.3 + Chapters 1–22 / Subchapters 1.1–22.7)
 * to FintekPro's YouTube channel, organizes them into 23 Chapter Playlists, and writes
 * server/services/nism-vd-youtube-links.json so the NISM & IRDAI Academy automatically embeds
 * and links every subchapter to FintekPro's YouTube channel.
 *
 * Prerequisites:
 *   export YOUTUBE_OAUTH_ACCESS_TOKEN="<OAuth2 token with youtube.upload + youtube scope>"
 *   export FINTEKPRO_YOUTUBE_CHANNEL_URL="https://www.youtube.com/@FintekPro"
 *   export YOUTUBE_PRIVACY_STATUS="unlisted" # or "public"
 *
 * Usage:
 *   node scripts/upload-nism-vd-youtube.mjs --dry-run
 *   node scripts/upload-nism-vd-youtube.mjs
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const MANIFEST_PATH = path.join(ROOT, "server/services/nism-vd-subchapters.json");
const VIDEO_DIR = path.join(ROOT, "client/public/videos/nism-vd");
const LINKS_OUT_PATH = path.join(ROOT, "server/services/nism-vd-youtube-links.json");

const dryRun = process.argv.includes("--dry-run");
const token = process.env.YOUTUBE_OAUTH_ACCESS_TOKEN || "";
const privacyStatus = process.env.YOUTUBE_PRIVACY_STATUS || "public";
const channelUrl = process.env.FINTEKPRO_YOUTUBE_CHANNEL_URL || "https://www.youtube.com/channel/UCmYaciIu5DxAZ5w0ydgjomg";

if (!dryRun && !token) {
  console.error("Missing YOUTUBE_OAUTH_ACCESS_TOKEN. Run with --dry-run to preview or export an OAuth token.");
  process.exit(1);
}

const catalog = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
const existingLinks = fs.existsSync(LINKS_OUT_PATH)
  ? JSON.parse(fs.readFileSync(LINKS_OUT_PATH, "utf8"))
  : {};

async function ytJson(url, method, body) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`YouTube API ${method} ${url} failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

async function createPlaylist(title, description) {
  if (dryRun) return `dry_playlist_${title.slice(0, 12)}`;
  const data = await ytJson("https://www.googleapis.com/youtube/v3/playlists?part=snippet,status", "POST", {
    snippet: { title, description },
    status: { privacyStatus },
  });
  return data.id;
}

async function uploadVideo(filePath, metadata) {
  if (dryRun) return `dry_${path.basename(filePath, ".mp4")}`;
  const stat = fs.statSync(filePath);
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
      body: JSON.stringify(metadata),
    }
  );
  if (!initRes.ok) {
    throw new Error(`Upload init failed (${initRes.status}): ${await initRes.text()}`);
  }
  const uploadUrl = initRes.headers.get("location");
  const fileBuffer = fs.readFileSync(filePath);
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(stat.size) },
    body: fileBuffer,
  });
  if (!putRes.ok) {
    throw new Error(`Upload PUT failed (${putRes.status}): ${await putRes.text()}`);
  }
  const uploaded = await putRes.json();
  return uploaded.id;
}

async function addToPlaylist(playlistId, videoId) {
  if (dryRun) return;
  await ytJson("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", "POST", {
    snippet: {
      playlistId,
      resourceId: { kind: "youtube#video", videoId },
    },
  });
}

async function main() {
  const chapters = [
    {
      chapterNumber: 0,
      title: catalog.preamble.title,
      subchapters: catalog.preamble.subchapters,
    },
    ...catalog.chapters,
  ];

  console.log(`Preparing ${chapters.length} Chapter Playlists for FintekPro YouTube (${channelUrl}) [dryRun=${dryRun}]`);

  for (const ch of chapters) {
    const chLabel = ch.chapterNumber === 0 ? "Preamble" : `Chapter ${ch.chapterNumber}`;
    const playlistTitle = `NISM Series V-D | ${chLabel}: ${ch.title} (Sept 2026)`;
    const playlistDesc = `Official FintekPro Academy micro-lessons for NISM-Series-V-D (${chLabel}). Channel: ${channelUrl}`;
    const playlistId = await createPlaylist(playlistTitle.slice(0, 145), playlistDesc);

    for (const sub of ch.subchapters) {
      if (existingLinks[sub.code]?.youtubeVideoId && !dryRun) {
        continue;
      }
      const mp4Name = path.basename(sub.videoUrl);
      const mp4Path = path.join(VIDEO_DIR, mp4Name);
      if (!fs.existsSync(mp4Path)) {
        console.warn(`Skipping ${sub.code}: missing ${mp4Path}`);
        continue;
      }

      const title = `NISM V-D ${sub.code} | ${sub.title} (${chLabel})`.slice(0, 99);
      const description = [
        `${catalog.workbookTitle} (Workbook Version: ${catalog.workbookVersion})`,
        `${chLabel}: ${ch.title}`,
        `Section ${sub.code}: ${sub.title} (${sub.pageRange})`,
        "",
        "Key Workbook Takeaways:",
        ...sub.keyPoints.map((pt) => `• ${pt}`),
        "",
        `Learn interactively inside FintekPro NISM & IRDAI Academy: https://partner.fintekpro.com`,
        `FintekPro YouTube Channel: ${channelUrl}`,
        "",
        "© fintekpro.com — Educational material aligned with NISM Sept 2026 Workbook. Mutual fund & securities investments are subject to market risks.",
      ].join("\n");

      const videoId = await uploadVideo(mp4Path, {
        snippet: {
          title,
          description,
          tags: ["NISM Series V-D", "MF-SIF", "FintekPro", `NISM ${sub.code}`, "SEBI Certification"],
          categoryId: "27",
        },
        status: { privacyStatus, selfDeclaredMadeForKids: false },
      });

      await addToPlaylist(playlistId, videoId);
      existingLinks[sub.code] = {
        youtubeVideoId: videoId,
        youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
        youtubePlaylistId: playlistId,
      };
      if (!dryRun) {
        fs.writeFileSync(LINKS_OUT_PATH, JSON.stringify(existingLinks, null, 2));
      }
      console.log(`Synced ${sub.code} -> ${videoId}`);
    }
  }

  console.log(`Completed. Total mapped subchapters: ${Object.keys(existingLinks).length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

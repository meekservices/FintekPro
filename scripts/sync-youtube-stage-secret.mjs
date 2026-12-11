#!/usr/bin/env node
/**
 * FintekPro Option 2 Stage-Queue Generator:
 * Builds a compact (<64 KB) JSON manifest from a rendered video pack + invideo Space signed CDN URLs
 * ready to be synced into GCP Secret Manager `YOUTUBE_STAGE_QUEUE_JSON`, which Cloud Run Job
 * `fintekpro-youtube-publisher` ingests idempotently into PostgreSQL `academy_youtube_videos`
 * and publishes to YouTube on the Recommended Growth Cadence (1 Long-Form/day @ 19:30 IST,
 * 2 Shorts/day @ 08:00 & 13:15 IST, Sunday 11:00 IST Marathon) while the MacBook is asleep.
 *
 * Usage:
 *   node scripts/sync-youtube-stage-secret.mjs scripts/phaseC1-irdai-pack.json exports/.invideo_phaseC1_urls.json exports/.yt_stage_queue.json
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");

function fmtMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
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

function buildDescription(pack, video, chapters) {
  const isIrdai = pack.trackSlug === "irdai";
  const ctaLine = isIrdai
    ? "Practice 400+ Free & Pro IRDAI 2024 MCQs + Cheat Sheets: https://academy.fintekpro.com/tracks/irdai"
    : `Practice Free Sample Mocks & Formula Sheets (EARLYBIRD25 for 25% OFF): https://academy.fintekpro.com/tracks/${pack.trackSlug}`;
  const disclaimer = isIrdai
    ? "© FintekPro (fintekpro.com) — Independent educational exam preparation only. Not affiliated with IRDAI or Insurance Institute of India (III)."
    : "© FintekPro (fintekpro.com) — Independent educational exam preparation only. Not affiliated with FPSB Ltd., GARP, or CFA Institute.";

  return [
    ctaLine,
    "",
    video.summary.replace(/[<>]/g, ""),
    "",
    `Course Track: ${video.seriesLabel} (${video.weightLabel})`,
    "",
    "Chapters:",
    ...chapters,
    "",
    `Interactive Quiz Question: ${video.quiz.question.replace(/[<>]/g, "")}`,
    "Drop A, B, C, or D in the comments below!",
    "",
    "Subscribe to FintekPro Academy: https://www.youtube.com/@fintekpro?sub_confirmation=1",
    "",
    "Disclosure: Produced with AI-assisted voice synthesis for educational clarity.",
    disclaimer,
    "",
    isIrdai ? "#IRDAI2024 #IC38Exam #FintekProAcademy" : "#CFPIndia #FinancialPlanning #FintekProAcademy",
  ].join("\n");
}

function main() {
  const [packArg, mapArg, outArg] = process.argv.slice(2);
  if (!packArg || !mapArg || !outArg) {
    console.error("Usage: node scripts/sync-youtube-stage-secret.mjs <pack.json> <invideo-urls.json> <out.json>");
    process.exit(1);
  }
  const pack = JSON.parse(fs.readFileSync(path.resolve(packArg), "utf8"));
  const invMap = JSON.parse(fs.readFileSync(path.resolve(mapArg), "utf8"));
  const audioDir = path.join(ROOT, pack.audioOutDir);
  const expDir = path.join(ROOT, pack.videoOutDir);

  const items = [];
  for (let idx = 0; idx < pack.videos.length; idx++) {
    const v = pack.videos[idx];
    const entry = invMap.items[v.id];
    if (!entry?.downloadUrl) continue;

    const timings = JSON.parse(fs.readFileSync(path.join(audioDir, v.id, "timings.json"), "utf8"));
    const chapters = buildChapters(v, timings);
    const description = buildDescription(pack, v, chapters);
    const srtPath = path.join(expDir, `${v.stem}.srt`);
    const srtContent = fs.existsSync(srtPath) ? fs.readFileSync(srtPath, "utf8") : null;

    items.push({
      packId: pack.packId,
      trackSlug: pack.trackSlug,
      courseId: v.courseId,
      videoKey: v.id,
      kind: "main",
      sortOrder: idx + 1,
      badge: v.thumbBadge,
      durationLabel: fmtMMSS(timings.totalDurationSec),
      title: v.title,
      description,
      tags: v.tags || [],
      playlistTitle: pack.playlist?.title || null,
      playlistDescription: pack.playlist?.description || null,
      invideoProjectUrl: invMap.projectUrl || null,
      invideoSequenceUrl: entry.sequenceUrl || null,
      mediaDownloadUrl: entry.downloadUrl,
      thumbnailUrl: entry.thumbnailUrl || null,
      srtContent,
      scheduleIstPeak: true,
    });
  }

  const json = JSON.stringify({ items });
  const byteSize = Buffer.byteLength(json, "utf8");
  fs.writeFileSync(path.resolve(outArg), json, "utf8");
  console.log(
    JSON.stringify({
      event: "YT_STAGE_MANIFEST_BUILT",
      packId: pack.packId,
      itemCount: items.length,
      byteSize,
      fits64kSecret: byteSize < 64000,
    }),
  );
  if (byteSize >= 64000) {
    console.error("Manifest exceeds 64 KB GCP Secret Manager env-var limit!");
    process.exit(1);
  }
}

main();

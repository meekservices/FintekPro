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
 *   node scripts/sync-youtube-stage-secret.mjs <pack.json> <invideo-urls.json> <out.json> [--shorts]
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

function buildShortMeta(pack, video, parentYoutubeId) {
  const isIrdai = pack.trackSlug === "irdai";
  const rawTitle = `${video.shortSpec.hookLine1} ${video.shortSpec.hookLine2} | ${video.thumbBadge} #Shorts`;
  const title = rawTitle.replace(/[<>]/g, "").slice(0, 98);
  const trackUrl = `https://academy.fintekpro.com/tracks/${pack.trackSlug}`;
  const disclaimer = isIrdai
    ? "Disclosure: AI-assisted educational voiceover. Independent educational prep — not affiliated with IRDAI or III."
    : "Disclosure: AI-assisted educational voiceover. Independent educational prep — not affiliated with FPSB Ltd., GARP, or CFA Institute.";
  const description = [
    video.shortSpec.formula.replace(/[<>]/g, ""),
    "",
    ...video.shortSpec.bullets.map((b) => `- ${b.replace(/[<>]/g, "")}`),
    "",
    video.shortSpec.trapText.replace(/[<>]/g, ""),
    "",
    ...(parentYoutubeId ? [`Watch Full 2-Min Masterclass: https://www.youtube.com/watch?v=${parentYoutubeId}`] : []),
    `Practice Free Mocks & Formula Sheets: ${trackUrl}`,
    "",
    disclaimer,
    isIrdai ? "#Shorts #IRDAI2024 #IC38Exam #FintekProAcademy" : "#Shorts #CFPIndia #FintekProAcademy",
  ].join("\n");
  return { title, description };
}

function main() {
  const args = process.argv.slice(2);
  const shortsFlag = args.includes("--shorts");
  const pos = args.filter((a) => !a.startsWith("--"));
  const [packArg, mapArg, outArg] = pos;
  if (!packArg || !mapArg || !outArg) {
    console.error("Usage: node scripts/sync-youtube-stage-secret.mjs <pack.json> <invideo-urls.json> <out.json> [--shorts]");
    process.exit(1);
  }
  const pack = JSON.parse(fs.readFileSync(path.resolve(packArg), "utf8"));
  const invMap = JSON.parse(fs.readFileSync(path.resolve(mapArg), "utf8"));
  const audioDir = path.join(ROOT, pack.audioOutDir);
  const expDir = path.join(ROOT, pack.videoOutDir);

  const items = [];
  for (let idx = 0; idx < pack.videos.length; idx++) {
    const v = pack.videos[idx];
    const entry = invMap.items?.[v.id];
    if (!entry?.downloadUrl) continue;

    const kind = entry.kind || (shortsFlag ? "short" : "main");
    if (kind === "short") {
      const { title, description } = buildShortMeta(pack, v, entry.parentYoutubeId || null);
      items.push({
        packId: pack.packId,
        trackSlug: pack.trackSlug,
        courseId: v.courseId,
        videoKey: v.id,
        kind: "short",
        sortOrder: idx + 1,
        badge: v.thumbBadge,
        durationLabel: "0:48",
        title,
        description,
        tags: [...(v.tags || []).slice(0, 8), "Shorts"],
        playlistTitle: null,
        playlistDescription: null,
        invideoProjectUrl: invMap.projectUrl || null,
        invideoSequenceUrl: entry.sequenceUrl || null,
        mediaDownloadUrl: entry.downloadUrl,
        thumbnailUrl: null,
        srtContent: null,
        scheduleIstPeak: true,
      });
    } else {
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
  }

  // Optional One-Shot Marathons included in invMap.marathons[]
  for (const m of invMap.marathons || []) {
    if (!m?.downloadUrl || !m?.chaptersFile) continue;
    const ch = JSON.parse(fs.readFileSync(path.resolve(ROOT, m.chaptersFile), "utf8"));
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
      "",
      "Disclosure: Produced with AI-assisted voice synthesis for educational clarity.",
      m.disclaimer,
      "",
      m.hashtags,
    ].join("\n");

    items.push({
      packId: m.packId || pack.packId,
      trackSlug: m.trackSlug || pack.trackSlug,
      courseId: m.courseId || pack.trackSlug,
      videoKey: m.id,
      kind: "marathon",
      sortOrder: 99,
      badge: m.badge || "ONE-SHOT",
      durationLabel: fmtMMSS(ch.totalDurationSec),
      title: m.title,
      description,
      tags: m.tags || [],
      playlistTitle: pack.playlist?.title || null,
      playlistDescription: pack.playlist?.description || null,
      invideoProjectUrl: invMap.projectUrl || null,
      invideoSequenceUrl: m.sequenceUrl || null,
      mediaDownloadUrl: m.downloadUrl,
      thumbnailUrl: m.thumbnailUrl || null,
      srtContent: null,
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
      kinds: items.map((i) => `${i.videoKey}:${i.kind}`),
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

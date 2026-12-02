#!/usr/bin/env node
/**
 * Syncs uploaded Chapter-level FintekPro YouTube Video IDs across all 175 subchapters
 * with exact subchapter start timestamps (`startSec`) so Partner Portal -> Knowledge Hub ->
 * NISM & IRDAI Academy plays every subchapter directly from FintekPro's YouTube channel.
 *
 * Usage:
 *   1. Edit server/services/nism-vd-chapter-youtube-ids.json:
 *      { "0": "YOUTUBE_ID_FOR_PREAMBLE", "1": "YOUTUBE_ID_FOR_CH1", ... "22": "YOUTUBE_ID_FOR_CH22" }
 *   2. Run: node scripts/link-nism-vd-youtube-chapters.mjs
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const IDS_PATH = path.join(ROOT, "server/services/nism-vd-chapter-youtube-ids.json");
const SUB_PATH = path.join(ROOT, "server/services/nism-vd-subchapters.json");
const MANIFEST_PATH = "/Users/sangrammohanty/.gemini/antigravity/brain/f99f675b-e25c-47d2-a55e-eb4ee45479be/youtube-nism-vd-chapters/chapters_manifest.json";
const OUT_PATH = path.join(ROOT, "server/services/nism-vd-youtube-links.json");

if (!fs.existsSync(IDS_PATH)) {
  const template = {};
  for (let i = 0; i <= 22; i++) template[String(i)] = "";
  fs.writeFileSync(IDS_PATH, JSON.stringify(template, null, 2));
  console.log(`Created template ${IDS_PATH}. Fill in YouTube video IDs (0..22) and re-run.`);
  process.exit(0);
}

const chapterIds = JSON.parse(fs.readFileSync(IDS_PATH, "utf8"));
const subCatalog = JSON.parse(fs.readFileSync(SUB_PATH, "utf8"));
const exactManifest = fs.existsSync(MANIFEST_PATH)
  ? JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"))
  : [];
const exactStartByCode = new Map();
for (const ch of exactManifest) {
  for (const s of ch.subchapters || []) {
    exactStartByCode.set(s.code, s.startSec);
  }
}
const allChapters = [subCatalog.preamble, ...subCatalog.chapters];

const links = {};
let mapped = 0;

for (const ch of allChapters) {
  const rawVal = (chapterIds[String(ch.chapterNumber)] || "").trim();
  const m = rawVal.match(/([a-zA-Z0-9_-]{11})/);
  if (!m) continue;
  const ytId = m[1];
  let cursorSec = 0;
  for (const sub of ch.subchapters) {
    const startSec = exactStartByCode.has(sub.code) ? exactStartByCode.get(sub.code) : cursorSec;
    links[sub.code] = {
      youtubeVideoId: ytId,
      youtubeStartSec: startSec,
      youtubeUrl: `https://www.youtube.com/watch?v=${ytId}&t=${startSec}s`,
    };
    cursorSec += sub.durationSeconds || 35;
    mapped++;
  }
}

fs.writeFileSync(OUT_PATH, JSON.stringify(links, null, 2));
console.log(`Mapped ${mapped} subchapters to FintekPro YouTube videos in ${OUT_PATH}`);

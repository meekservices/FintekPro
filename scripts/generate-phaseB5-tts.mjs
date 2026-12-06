#!/usr/bin/env node
/**
 * FintekPro Phase B5 Wave 1 Studio TTS Generator & Exact SRT Timing Synchronizer
 *
 * Uses OpenAI tts-1 (nova = Meera, onyx = Arjun) at ~$0.15 total for all 6 Wave 1
 * NISM Series XV (Research Analyst — 15-Chapter Syllabus) high-weightage chapters (63/100 marks).
 *
 * Usage:
 *   node scripts/generate-phaseB5-tts.mjs --dry-run
 *   node scripts/generate-phaseB5-tts.mjs
 */

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXP_DIR = path.join(ROOT, "exports");
const OUT_DIR = path.join(ROOT, "assets/youtube/phaseB5-audio");
const DRY_RUN = process.argv.includes("--dry-run");

const CHAPTERS = [
  { ch: 6, dir: "xv_ch06", stem: "NISM_XV_Ch06_Industry_Analysis_Porter_BCG_16x9_v01" },
  { ch: 7, dir: "xv_ch07", stem: "NISM_XV_Ch07_Company_Business_Governance_Moats_16x9_v01" },
  { ch: 8, dir: "xv_ch08", stem: "NISM_XV_Ch08_Financial_Analysis_DuPont_CCC_16x9_v01" },
  { ch: 10, dir: "xv_ch10", stem: "NISM_XV_Ch10_Valuation_DCF_DDM_Multiples_16x9_v01" },
  { ch: 14, dir: "xv_ch14", stem: "NISM_XV_Ch14_SEBI_RA_Regulations_RAASB_2026_16x9_v01" },
  { ch: 15, dir: "xv_ch15", stem: "NISM_XV_Ch15_Technical_Analysis_Candles_RSI_MACD_16x9_v01" },
];

const TURN_META = [
  { name: "t01_meera", voice: "nova", cuePair: [0, 1] },
  { name: "t02_arjun", voice: "onyx", cuePair: [2, 3] },
  { name: "t03_meera", voice: "nova", cuePair: [4, 5] },
  { name: "t04_arjun", voice: "onyx", cuePair: [6, 7] },
  { name: "t05_meera", voice: "nova", cuePair: [8, 9] },
  { name: "t06_arjun", voice: "onyx", cuePair: [10, 11] },
];

function loadEnv(p) {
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

function parseSrtTexts(srtPath) {
  const raw = fs.readFileSync(srtPath, "utf8").trim();
  return raw.split(/\r?\n\r?\n/).map((blk) => blk.split(/\r?\n/).slice(2).join(" ").trim());
}

function fmtSrtTime(sec) {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(msTotal / 3600000);
  const m = Math.floor((msTotal % 3600000) / 60000);
  const s = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function measureDurationSec(filePath) {
  const out = execFileSync("/usr/bin/afinfo", [filePath], { encoding: "utf8" });
  const m = out.match(/estimated duration:\s*([0-9.]+)\s*sec/i);
  if (!m) throw new Error(`Could not parse duration from afinfo for ${filePath}`);
  return Number(m[1]);
}

async function synthesizeOpenAi(apiKey, text, voice, outPath) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "tts-1", voice, input: text, response_format: "aac", speed: 1.03 }),
      });
      if (!res.ok) throw new Error(`OpenAI TTS ${res.status}: ${await res.text()}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(outPath, buf);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw lastErr;
}

async function main() {
  const env = loadEnv(path.join(ROOT, ".env"));
  const apiKey = process.env.OPENAI_API_KEY || env.OPENAI_API_KEY || "";
  if (!DRY_RUN && !apiKey) throw new Error("OPENAI_API_KEY missing in .env");

  let totalChars = 0;
  const manifest = [];

  for (const ch of CHAPTERS) {
    const srtPath = path.join(EXP_DIR, `${ch.stem}.srt`);
    const cues = parseSrtTexts(srtPath);
    if (cues.length !== 12) throw new Error(`Expected 12 cues in ${srtPath}, got ${cues.length}`);

    const chDir = path.join(OUT_DIR, ch.dir);
    if (!DRY_RUN) fs.mkdirSync(chDir, { recursive: true });

    const turns = [];
    let cursorSec = 3.2;

    for (let idx = 0; idx < TURN_META.length; idx++) {
      const tm = TURN_META[idx];
      const c1 = cues[tm.cuePair[0]];
      const c2 = cues[tm.cuePair[1]];
      const spokenText = `${c1} ${c2}`;
      totalChars += spokenText.length;

      const audioPath = path.join(chDir, `${tm.name}.aac`);
      if (!DRY_RUN) {
        if (!fs.existsSync(audioPath) || fs.statSync(audioPath).size < 1000) {
          await synthesizeOpenAi(apiKey, spokenText, tm.voice, audioPath);
        }
        const durSec = measureDurationSec(audioPath);
        const startSec = Number(cursorSec.toFixed(3));
        const endSec = Number((startSec + durSec).toFixed(3));
        turns.push({ name: tm.name, voice: tm.voice, audioPath, startSec, endSec, durSec, c1, c2 });
        const gap = idx === 1 || idx === 3 ? 0.65 : 0.35;
        cursorSec = endSec + gap;
      }
    }

    if (!DRY_RUN) {
      const outroStartSec = Number(cursorSec.toFixed(3));
      const totalDurationSec = Number((outroStartSec + 3.8).toFixed(3));
      const srtLines = [];
      let cueIndex = 1;
      for (const t of turns) {
        const w1 = Math.max(1, t.c1.length);
        const w2 = Math.max(1, t.c2.length);
        const splitSec = t.startSec + (t.durSec * w1) / (w1 + w2);
        srtLines.push(`${cueIndex++}\n${fmtSrtTime(t.startSec)} --> ${fmtSrtTime(splitSec - 0.04)}\n${t.c1}`);
        srtLines.push(`${cueIndex++}\n${fmtSrtTime(splitSec)} --> ${fmtSrtTime(t.endSec)}\n${t.c2}`);
      }
      fs.writeFileSync(srtPath, srtLines.join("\n\n") + "\n");

      const chapterStarts = [0, Math.floor(turns[2].startSec), Math.floor(turns[4].startSec)];
      manifest.push({
        courseId: "nism-xv",
        ch: ch.ch,
        dir: ch.dir,
        stem: ch.stem,
        outroStartSec,
        totalDurationSec,
        chapterStarts,
        turns: turns.map(({ name, voice, startSec, endSec, durSec }) => ({ name, voice, startSec, endSec, durSec })),
      });
      console.log(JSON.stringify({ event: "TTS_B5_CHAPTER_DONE", ch: ch.ch, totalDurationSec, chapterStarts }));
    }
  }

  const estUsd = Number(((totalChars / 1_000_000) * 15).toFixed(4));
  if (DRY_RUN) {
    console.log(JSON.stringify({ dryRun: true, chapters: CHAPTERS.length, clips: CHAPTERS.length * 6, totalChars, estUsd }));
    return;
  }

  fs.writeFileSync(path.join(OUT_DIR, "timing_manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ event: "TTS_B5_ALL_DONE", chapters: CHAPTERS.length, totalChars, estUsd }));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "TTS_B5_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

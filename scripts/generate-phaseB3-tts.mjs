#!/usr/bin/env node
/**
 * FintekPro Phase B3 Studio TTS Generator & Exact SRT Timing Synchronizer
 *
 * Uses OpenAI tts-1 (nova = Meera, onyx = Arjun) at ~$0.15 total for all 6 net-new
 * NISM Series X-B chapters (36 narration clips) into assets/youtube/phaseB3-audio/.
 *
 * Usage:
 *   node scripts/generate-phaseB3-tts.mjs --dry-run
 *   node scripts/generate-phaseB3-tts.mjs
 */

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXP_DIR = path.join(ROOT, "exports");
const OUT_DIR = path.join(ROOT, "assets/youtube/phaseB3-audio");
const DRY_RUN = process.argv.includes("--dry-run");

const CHAPTERS = [
  { ch: 1, dir: "ch01", stem: "NISM_XB_Ch01_Securities_Markets_Indices_Performance_16x9_v01" },
  { ch: 2, dir: "ch02", stem: "NISM_XB_Ch02_Operations_DDPI_NRI_LRS_TCS_2026_16x9_v01" },
  { ch: 3, dir: "ch03", stem: "NISM_XB_Ch03_Tax_Planning_87A_12L_50AA_SGB_2026_16x9_v01" },
  { ch: 4, dir: "ch04", stem: "NISM_XB_Ch04_Comprehensive_Financial_Estate_Trusts_16x9_v01" },
  { ch: 5, dir: "ch05", stem: "NISM_XB_Ch05_Product_Analysis_MPT_CAPM_Rebalancing_16x9_v01" },
  { ch: 7, dir: "ch07", stem: "NISM_XB_Ch07_RIA_Case_Studies_2Mark_Caselets_16x9_v01" },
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
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "tts-1",
          voice,
          input: text,
          response_format: "aac",
          speed: 1.03,
        }),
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
      const totalDurationSec = Number((cursorSec + 3.8).toFixed(3));
      const newSrtLines = [];
      let cueNum = 1;
      for (const t of turns) {
        const w1 = t.c1.length;
        const w2 = t.c2.length;
        const splitSec = t.startSec + (t.durSec * w1) / (w1 + w2);
        newSrtLines.push(`${cueNum++}\n${fmtSrtTime(t.startSec)} --> ${fmtSrtTime(splitSec - 0.04)}\n${t.c1}`);
        newSrtLines.push(`${cueNum++}\n${fmtSrtTime(splitSec)} --> ${fmtSrtTime(t.endSec)}\n${t.c2}`);
      }
      fs.writeFileSync(srtPath, newSrtLines.join("\n\n") + "\n");
      manifest.push({
        ch: ch.ch,
        dir: ch.dir,
        stem: ch.stem,
        totalDurationSec,
        chapterStarts: [0, Math.floor(turns[2].startSec), Math.floor(turns[4].startSec)],
        turns: turns.map(({ name, voice, audioPath, startSec, endSec, durSec }) => ({
          name,
          voice,
          audioPath,
          startSec,
          endSec,
          durSec,
        })),
      });
      console.log(JSON.stringify({ event: "TTS_B3_CH_OK", ch: ch.ch, totalDurationSec }));
    }
  }

  const estCostUsd = ((totalChars / 1_000_000) * 15).toFixed(4);
  if (DRY_RUN) {
    console.log(JSON.stringify({ dryRun: true, chapters: CHAPTERS.length, clips: CHAPTERS.length * 6, totalChars, estCostUsd: Number(estCostUsd) }));
    return;
  }
  const manifestPath = path.join(OUT_DIR, "timing_manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ event: "TTS_B3_DONE", chapters: manifest.length, totalChars, estCostUsd: Number(estCostUsd), manifestPath }));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "TTS_B3_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

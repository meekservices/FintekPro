#!/usr/bin/env node
/**
 * FintekPro Phase B1 Studio TTS Generator & Exact SRT Timing Synchronizer
 *
 * Uses OpenAI tts-1 (nova = Meera, onyx = Arjun) at ~$0.024/video (~$0.19 total for all 8 videos)
 * to generate 48 broadcast-grade narration clips into assets/youtube/phaseB1-audio/ch01..ch08/,
 * measures exact audio durations via macOS `afinfo`, outputs timing_manifest.json, and
 * auto-aligns exports/NISM_I_Ch01..Ch08_*.srt to exact millisecond voiceover boundaries.
 *
 * Usage:
 *   node scripts/generate-phaseB1-tts.mjs --dry-run
 *   node scripts/generate-phaseB1-tts.mjs
 */

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXP_DIR = path.join(ROOT, "exports");
const OUT_DIR = path.join(ROOT, "assets/youtube/phaseB1-audio");
const DRY_RUN = process.argv.includes("--dry-run");

const CHAPTERS = [
  { ch: 1, dir: "ch01", stem: "NISM_I_Ch01_Currency_Markets_FX_Basics_16x9_v01" },
  { ch: 2, dir: "ch02", stem: "NISM_I_Ch02_FX_Derivatives_Forwards_Futures_16x9_v01" },
  { ch: 3, dir: "ch03", stem: "NISM_I_Ch03_ETCD_Contract_Specs_FBIL_16x9_v01" },
  { ch: 4, dir: "ch04", stem: "NISM_I_Ch04_Currency_Options_Black76_16x9_v01" },
  { ch: 5, dir: "ch05", stem: "NISM_I_Ch05_FX_Hedging_Trading_Strategies_16x9_v01" },
  { ch: 6, dir: "ch06", stem: "NISM_I_Ch06_CDS_Trading_Clearing_Margins_16x9_v01" },
  { ch: 7, dir: "ch07", stem: "NISM_I_Ch07_RBI_FEMA_ETCD_Underlying_Rules_16x9_v01" },
  { ch: 8, dir: "ch08", stem: "NISM_I_Ch08_CDS_Accounting_Tax_Code_Conduct_16x9_v01" },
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
    for (const tm of TURN_META) {
      const text = `${cues[tm.cuePair[0]]} ${cues[tm.cuePair[1]]}`;
      totalChars += text.length;
      const audioPath = path.join(chDir, `${tm.name}.aac`);
      if (!DRY_RUN) {
        if (!fs.existsSync(audioPath) || fs.statSync(audioPath).size < 1000) {
          await synthesizeOpenAi(apiKey, text, tm.voice, audioPath);
        }
        const durSec = measureDurationSec(audioPath);
        turns.push({ ...tm, audioPath, text, c1: cues[tm.cuePair[0]], c2: cues[tm.cuePair[1]], durSec });
      }
    }

    if (!DRY_RUN) {
      // Exact timeline layout: Intro 3.2s -> 6 turns with 0.4s breath gaps (0.6s between Q&A pairs) -> Outro 3.5s
      let cursor = 3.2;
      const alignedCues = [];
      const chapterStarts = [];
      for (let i = 0; i < turns.length; i++) {
        const t = turns[i];
        t.startSec = Number(cursor.toFixed(3));
        t.endSec = Number((cursor + t.durSec).toFixed(3));
        if (i === 0 || i === 2 || i === 4) {
          chapterStarts.push(i === 0 ? 0 : Math.floor(t.startSec));
        }
        const ratio = t.c1.length / (t.c1.length + t.c2.length);
        const mid = t.startSec + t.durSec * ratio;
        alignedCues.push({ idx: i * 2 + 1, start: t.startSec, end: mid - 0.04, text: t.c1 });
        alignedCues.push({ idx: i * 2 + 2, start: mid, end: t.endSec, text: t.c2 });
        cursor = t.endSec + (i % 2 === 1 ? 0.65 : 0.35);
      }
      const totalDurationSec = Number((cursor + 3.5).toFixed(3));

      // Write exact millisecond-aligned SRT back to exports/
      const srtOut = alignedCues
        .map((c) => `${c.idx}\n${fmtSrtTime(c.start)} --> ${fmtSrtTime(c.end)}\n${c.text}`)
        .join("\n\n") + "\n";
      fs.writeFileSync(srtPath, srtOut);

      manifest.push({
        ch: ch.ch,
        dir: ch.dir,
        stem: ch.stem,
        totalDurationSec,
        chapterStarts,
        turns: turns.map(({ name, voice, audioPath, startSec, endSec, durSec }) => ({ name, voice, audioPath, startSec, endSec, durSec })),
      });
      console.log(JSON.stringify({ event: "TTS_CHAPTER_DONE", ch: ch.ch, totalDurationSec, chapterStarts }));
    }
  }

  const estUsd = Number(((totalChars / 1_000_000) * 15).toFixed(4));
  if (DRY_RUN) {
    console.log(JSON.stringify({ dryRun: true, chapters: CHAPTERS.length, clips: CHAPTERS.length * 6, totalChars, estimatedOpenAiCostUsd: estUsd }));
  } else {
    fs.writeFileSync(path.join(OUT_DIR, "timing_manifest.json"), JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify({ event: "TTS_ALL_COMPLETE", chapters: manifest.length, totalChars, estimatedOpenAiCostUsd: estUsd }));
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "TTS_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

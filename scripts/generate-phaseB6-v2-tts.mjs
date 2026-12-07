#!/usr/bin/env node
/**
 * FintekPro Phase B6 (YT-SOP v2.0.0) Phonetic Studio TTS Generator & Exact SRT Synchronizer
 *
 * Upgrades over v1.1:
 * - Uses OpenAI `gpt-4o-mini-tts` with Indian-English financial educator `instructions`
 *   (automatic self-healing fallback to `tts-1` on transient model error).
 * - Dual-Text Phonetic Preprocessor: keeps `.srt` display text 100% formal (`SEBI`, `APMI`,
 *   `TWRR`, `₹50 lakh`, `PRIM`, `HWM`) while passing pronunciation-tuned text to TTS.
 * - Zero-Delay Cold Hook: `t01` starts at `0.20s` (no 3.5s static intro wall!), and every
 *   Arjun turn records exact Beat-A / Beat-B split point for progressive multi-beat cards.
 *
 * Usage:
 *   node scripts/generate-phaseB6-v2-tts.mjs --dry-run
 *   node scripts/generate-phaseB6-v2-tts.mjs
 */

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXP_DIR = path.join(ROOT, "exports");
const OUT_DIR = path.join(ROOT, "assets/youtube/phaseB6-v2-audio");
const DRY_RUN = process.argv.includes("--dry-run");

const CHAPTERS = [
  { unit: 7, dir: "pms_u07", stem: "NISM_XXIA_U07_Role_of_PMS_50L_PRIM_25L_2026_16x9_v01" },
  { unit: 8, dir: "pms_u08", stem: "NISM_XXIA_U08_PMS_Operations_Direct_HWM_Worked_16x9_v01" },
  { unit: 9, dir: "pms_u09", stem: "NISM_XXIA_U09_Portfolio_Process_IPS_Rebalancing_16x9_v01" },
  { unit: 10, dir: "pms_u10", stem: "NISM_XXIA_U10_Performance_TWRR_APMI_Sharpe_Alpha_16x9_v01" },
  { unit: 11, dir: "pms_u11", stem: "NISM_XXIA_U11_PMS_Taxation_PassThrough_2026_Fees_16x9_v01" },
  { unit: 12, dir: "pms_u12", stem: "NISM_XXIA_U12_SEBI_PMS_Regulations_2026_APMI_Ethics_16x9_v01" },
];

const TURN_META = [
  { name: "t01_meera", voice: "nova", role: "host", cuePair: [0, 1] },
  { name: "t02_arjun", voice: "onyx", role: "faculty", cuePair: [2, 3] },
  { name: "t03_meera", voice: "nova", role: "host", cuePair: [4, 5] },
  { name: "t04_arjun", voice: "onyx", role: "faculty", cuePair: [6, 7] },
  { name: "t05_meera", voice: "nova", role: "host", cuePair: [8, 9] },
  { name: "t06_arjun", voice: "onyx", role: "faculty", cuePair: [10, 11] },
];

const VOICE_INSTRUCTIONS = {
  host: "Speak as an articulate, engaging Indian financial education host on YouTube. Crisp studio delivery, slightly energetic pacing, clear natural pronunciation of Indian financial terms like Seb-ee, N-I-S-M, lakh, and crore. Slight emphasis on exam hooks.",
  faculty: "Speak as an authoritative, warm senior Indian wealth management faculty member explaining NISM concepts. Crystal-clear diction, confident institutional cadence, emphasize numbers and exam traps naturally without rushing.",
};

/**
 * Dual-Text Phonetic Preprocessor: keeps formal .srt untouched while helping TTS
 * pronounce Indian financial acronyms and rupee figures authentically.
 */
function toPhoneticTts(text) {
  return text
    .replace(/\bSEBI\b/g, "Seb-ee")
    .replace(/\bNISM\b/g, "N-I-S-M")
    .replace(/\bXXI-A\b/g, "twenty-one A")
    .replace(/\bAPMI\b/g, "A-P-M-I")
    .replace(/\bAPRN\b/g, "A-P-R-N")
    .replace(/\bTWRR\b/g, "T-W-R-R")
    .replace(/\bMWRR\b/g, "M-W-R-R")
    .replace(/\bXIRR\b/g, "X-I-R-R")
    .replace(/\bLRS\b/g, "L-R-S")
    .replace(/\bAUM\b/g, "A-U-M")
    .replace(/\bSTT\b/g, "S-T-T")
    .replace(/\bTDS\b/g, "T-D-S")
    .replace(/\bLTCG\b/g, "L-T-C-G")
    .replace(/\bSTCG\b/g, "S-T-C-G")
    .replace(/\bLLTTU\b/g, "L-L-T-T-U")
    .replace(/\bSCORES\b/g, "SCORES")
    .replace(/\bSMART ODR\b/g, "Smart O-D-R")
    .replace(/₹1\.25 lakh/g, "one point two five lakh rupees")
    .replace(/₹10,000/g, "ten thousand rupees")
    .replace(/₹(\d+)\s*lakh/gi, "$1 lakh rupees")
    .replace(/₹(\d+)\s*crore/gi, "$1 crore rupees")
    .replace(/₹(\d+)/g, "$1 rupees");
}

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

async function synthesizeOpenAi(apiKey, text, voice, role, outPath) {
  const phoneticInput = toPhoneticTts(text);
  const models = [
    { model: "gpt-4o-mini-tts", payload: { model: "gpt-4o-mini-tts", voice, input: phoneticInput, instructions: VOICE_INSTRUCTIONS[role], response_format: "aac", speed: 1.03 } },
    { model: "tts-1", payload: { model: "tts-1", voice, input: phoneticInput, response_format: "aac", speed: 1.03 } },
  ];

  let lastErr;
  for (const cfg of models) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch("https://api.openai.com/v1/audio/speech", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(cfg.payload),
        });
        if (!res.ok) {
          const errTxt = await res.text();
          if (res.status === 400 || res.status === 404) {
            lastErr = new Error(`${cfg.model} ${res.status}: ${errTxt}`);
            break; // fall back immediately to secondary model
          }
          throw new Error(`${cfg.model} ${res.status}: ${errTxt}`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(outPath, buf);
        return cfg.model;
      } catch (err) {
        lastErr = err;
        if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }
  throw lastErr;
}

async function main() {
  const env = loadEnv(path.join(ROOT, ".env"));
  const apiKey = process.env.OPENAI_API_KEY || env.OPENAI_API_KEY || "";
  if (!DRY_RUN && !apiKey) throw new Error("OPENAI_API_KEY missing in .env");

  let totalChars = 0;
  let totalAudioSec = 0;
  const modelsUsed = new Set();
  const manifest = [];

  for (const ch of CHAPTERS) {
    const srtPath = path.join(EXP_DIR, `${ch.stem}.srt`);
    const cues = parseSrtTexts(srtPath);
    if (cues.length !== 12) throw new Error(`Expected 12 cues in ${srtPath}, got ${cues.length}`);

    const chDir = path.join(OUT_DIR, ch.dir);
    if (!DRY_RUN) fs.mkdirSync(chDir, { recursive: true });

    const turns = [];
    // YT-SOP v2.0: 0:00 Zero-Delay Cold Hook starts voice at 0.20s!
    let cursorSec = 0.2;

    for (let idx = 0; idx < TURN_META.length; idx++) {
      const tm = TURN_META[idx];
      const c1 = cues[tm.cuePair[0]];
      const c2 = cues[tm.cuePair[1]];
      const spokenText = `${c1} ${c2}`;
      totalChars += spokenText.length;

      const audioPath = path.join(chDir, `${tm.name}.aac`);
      if (!DRY_RUN) {
        if (!fs.existsSync(audioPath) || fs.statSync(audioPath).size < 1000) {
          const used = await synthesizeOpenAi(apiKey, spokenText, tm.voice, tm.role, audioPath);
          modelsUsed.add(used);
        }
        const durSec = measureDurationSec(audioPath);
        totalAudioSec += durSec;
        const startSec = +cursorSec.toFixed(3);
        const endSec = +(startSec + durSec).toFixed(3);
        const gapSec = tm.name === "t02_arjun" || tm.name === "t04_arjun" ? 0.65 : 0.35;
        const w1 = Math.max(1, c1.length);
        const w2 = Math.max(1, c2.length);
        const beatSplitSec = +(startSec + (durSec * w1) / (w1 + w2)).toFixed(3);
        turns.push({ id: tm.name, voice: tm.voice, startSec, durSec: +durSec.toFixed(3), endSec, beatSplitSec, c1, c2 });
        cursorSec = endSec + gapSec;
      }
    }

    if (!DRY_RUN) {
      const srtOut = [];
      let cueNum = 1;
      for (const t of turns) {
        srtOut.push(`${cueNum++}\n${fmtSrtTime(t.startSec)} --> ${fmtSrtTime(t.beatSplitSec - 0.04)}\n${t.c1}`);
        srtOut.push(`${cueNum++}\n${fmtSrtTime(t.beatSplitSec)} --> ${fmtSrtTime(t.endSec)}\n${t.c2}`);
      }
      fs.writeFileSync(srtPath, srtOut.join("\n\n") + "\n");
      // YT-SOP v2.0: 8.0s Interactive Quiz Outro!
      const totalDurationSec = +(cursorSec + 8.0).toFixed(2);
      manifest.push({
        id: ch.dir,
        unit: ch.unit,
        stem: ch.stem,
        totalDurationSec,
        turns: turns.map(({ id, voice, startSec, durSec, endSec, beatSplitSec }) => ({ id, voice, startSec, durSec, endSec, beatSplitSec })),
      });
      console.log(JSON.stringify({ event: "TTS_B6_V2_OK", dir: ch.dir, totalDurationSec, clips: 6 }));
    }
  }

  const estCostUsd = +((totalAudioSec > 0 ? (totalAudioSec / 60) * 0.015 : (totalChars / 1_000_000) * 15)).toFixed(4);
  if (DRY_RUN) {
    console.log(JSON.stringify({ dryRun: true, chapters: CHAPTERS.length, clips: CHAPTERS.length * 6, totalChars, estCostUsd }));
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "timing_manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ event: "TTS_B6_V2_DONE", chapters: CHAPTERS.length, totalChars, totalAudioMin: +(totalAudioSec / 60).toFixed(2), modelsUsed: [...modelsUsed], estCostUsd }));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "TTS_B6_V2_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

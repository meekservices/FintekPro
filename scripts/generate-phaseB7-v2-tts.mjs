#!/usr/bin/env node
/**
 * FintekPro Phase B7 (YT-SOP v2.0.0) Phonetic Studio TTS Generator & Exact SRT Synchronizer
 * NISM Series XIX-A / XIX-B / XIX-C: Alternative Investment Funds (AIF Mega-Bundle)
 */

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXP_DIR = path.join(ROOT, "exports");
const OUT_DIR = path.join(ROOT, "assets/youtube/phaseB7-v2-audio");
const DRY_RUN = process.argv.includes("--dry-run");

const CHAPTERS = [
  { unit: 1, dir: "aif_u01", stem: "NISM_XIX_U01_AIF_Categories_Corpus_Sponsor_2026_16x9_v01" },
  { unit: 2, dir: "aif_u02", stem: "NISM_XIX_U02_AIF_Structuring_PPM_ProRata_Demat_16x9_v01" },
  { unit: 3, dir: "aif_u03", stem: "NISM_XIX_U03_AIF_Concentration_Borrowing_2x_Leverage_16x9_v01" },
  { unit: 4, dir: "aif_u04", stem: "NISM_XIX_U04_AIF_Waterfall_IRR_TVPI_DPI_Valuation_16x9_v01" },
  { unit: 5, dir: "aif_u05", stem: "NISM_XIX_U05_AIF_Taxation_115UB_Sec2_14_Cat3_2026_16x9_v01" },
  { unit: 6, dir: "aif_u06", stem: "NISM_XIX_U06_AIF_Dissolution_Period_75Pct_Governance_16x9_v01" },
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
  host: "Speak as an articulate, engaging Indian financial education host on YouTube. Crisp studio delivery, slightly energetic pacing, clear natural pronunciation of Indian financial terms like Seb-ee, N-I-S-M, A-I-F, lakh, and crore. Slight emphasis on exam hooks.",
  faculty: "Speak as an authoritative, warm senior Indian alternative investments and private equity faculty member explaining NISM AIF regulations. Crystal-clear diction, confident institutional cadence, emphasize statutory percentages and exam traps naturally without rushing.",
};

function toPhoneticTts(text) {
  return text
    .replace(/\bSEBI\b/g, "Seb-ee")
    .replace(/\bNISM\b/g, "N-I-S-M")
    .replace(/\bAIFs\b/g, "A-I-Fs")
    .replace(/\bAIF\b/g, "A-I-F")
    .replace(/\bXIX\b/g, "nineteen")
    .replace(/\bPPM\b/g, "P-P-M")
    .replace(/\bLLP\b/g, "L-L-P")
    .replace(/\bLLPs\b/g, "L-L-Ps")
    .replace(/\bRTA\b/g, "R-T-A")
    .replace(/\bNSDL\b/g, "N-S-D-L")
    .replace(/\bCDSL\b/g, "C-D-S-L")
    .replace(/\bCIVs\b/g, "C-I-Vs")
    .replace(/\bCIV\b/g, "C-I-V")
    .replace(/\bLVFs\b/g, "L-V-Fs")
    .replace(/\bLVF\b/g, "L-V-F")
    .replace(/\bDPI\b/g, "D-P-I")
    .replace(/\bRVPI\b/g, "R-V-P-I")
    .replace(/\bTVPI\b/g, "T-V-P-I")
    .replace(/\bIRR\b/g, "I-R-R")
    .replace(/\bPME\b/g, "P-M-E")
    .replace(/\bIPEV\b/g, "I-P-E-V")
    .replace(/\bCTR\b/g, "C-T-R")
    .replace(/\bMMR\b/g, "M-M-R")
    .replace(/\bTDS\b/g, "T-D-S")
    .replace(/\bDTAA\b/g, "D-T-A-A")
    .replace(/\bIFSC\b/g, "I-F-S-C")
    .replace(/\bLTCG\b/g, "L-T-C-G")
    .replace(/\bSTCG\b/g, "S-T-C-G")
    .replace(/\bNAV\b/g, "N-A-V")
    .replace(/\bLPs\b/g, "L-Ps")
    .replace(/\bGP\b/g, "G-P")
    .replace(/\bPE\b/g, "P-E")
    .replace(/\bSMEs\b/g, "S-M-Es")
    .replace(/\bSMART ODR\b/g, "Smart O-D-R")
    .replace(/₹(\d+)\s*crore/gi, "$1 crore rupees")
    .replace(/₹(\d+)\s*lakh/gi, "$1 lakh rupees");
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
            break;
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
      const totalDurationSec = +(cursorSec + 8.0).toFixed(2);
      manifest.push({
        id: ch.dir,
        unit: ch.unit,
        stem: ch.stem,
        totalDurationSec,
        turns: turns.map(({ id, voice, startSec, durSec, endSec, beatSplitSec }) => ({ id, voice, startSec, durSec, endSec, beatSplitSec })),
      });
      console.log(JSON.stringify({ event: "TTS_B7_V2_OK", dir: ch.dir, totalDurationSec, clips: 6 }));
    }
  }

  const estCostUsd = +((totalAudioSec > 0 ? (totalAudioSec / 60) * 0.015 : (totalChars / 1_000_000) * 15)).toFixed(4);
  if (DRY_RUN) {
    console.log(JSON.stringify({ dryRun: true, chapters: CHAPTERS.length, clips: CHAPTERS.length * 6, totalChars, estCostUsd }));
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "timing_manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ event: "TTS_B7_V2_DONE", chapters: CHAPTERS.length, totalChars, totalAudioMin: +(totalAudioSec / 60).toFixed(2), modelsUsed: [...modelsUsed], estCostUsd }));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "TTS_B7_V2_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

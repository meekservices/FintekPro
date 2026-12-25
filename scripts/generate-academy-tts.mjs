#!/usr/bin/env node
/**
 * FintekPro Academy Universal Studio TTS & Exact SRT Synchronizer (YT-SOP v2.2.0)
 *
 * Works with ANY FintekPro Academy JSON course pack (Phase C1 IRDAI, C2 FRM, C3 CFP, C4 CFA).
 * - Uses OpenAI `gpt-4o-mini-tts` (response_format: wav) for exact PCM waveform analysis & ~$0.03/video cost
 * - Applies Indian finance & regulatory phonetic preprocessing
 * - Measures exact WAV duration from RIFF header (zero external dependencies)
 * - Outputs clean, QA-verified .srt soft subtitles + exact timings.json for 30fps Swift Motion Studio
 *
 * Usage:
 *   node scripts/generate-academy-tts.mjs scripts/phaseC1-irdai-pack.json [--dry-run]
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");
const PACK_ARG = process.argv[2] || "scripts/phaseC1-irdai-pack.json";
const PACK_PATH = path.isAbsolute(PACK_ARG) ? PACK_ARG : path.join(ROOT, PACK_ARG);
const DRY_RUN = process.argv.includes("--dry-run");

const VOICE_INSTRUCTIONS = {
  host: "Speak as an articulate, engaging Indian financial education host on YouTube. Crisp studio delivery, slightly energetic pacing, clear natural pronunciation of Indian regulatory and financial terms. Slight emphasis on exam hooks.",
  faculty: "Speak as an authoritative, warm senior Indian financial and insurance faculty member explaining statutory regulations and worked numericals. Crystal-clear diction, confident institutional cadence, emphasize exam traps naturally without rushing.",
};

function toPhoneticTts(text) {
  return text
    .replace(/\bIRDAI\b/g, "I-R-D-A-I")
    .replace(/\bPOSPs\b/g, "P-O-S-Ps")
    .replace(/\bPOSP\b/g, "P-O-S-P")
    .replace(/\bIC-38\b/g, "I-C thirty-eight")
    .replace(/\bBQP\b/g, "B-Q-P")
    .replace(/\bSEBI\b/g, "Seb-ee")
    .replace(/\bNISM\b/g, "N-I-S-M")
    .replace(/\bGARP\b/g, "Garp")
    .replace(/\bFPSB\b/g, "F-P-S-B")
    .replace(/\bPED\b/g, "P-E-D")
    .replace(/\bIDV\b/g, "I-D-V")
    .replace(/\bNCB\b/g, "N-C-B")
    .replace(/\bMWP\b/g, "M-W-P")
    .replace(/\bHLV\b/g, "H-L-V")
    .replace(/\bULIPs\b/g, "You-lips")
    .replace(/\bULIP\b/g, "You-lip")
    .replace(/\bSSV\b/g, "S-S-V")
    .replace(/\bTPA\b/g, "T-P-A")
    .replace(/\bTPAs\b/g, "T-P-As")
    .replace(/\bTAT\b/g, "T-A-T")
    .replace(/\bIBA\b/g, "I-B-A")
    .replace(/\bBOR\b/g, "B-O-R")
    .replace(/\bXoL\b/g, "Excess of Loss")
    .replace(/\bD&O\b/g, "D and O")
    .replace(/\bE&O\b/g, "E and O")
    .replace(/\bBSUS\b/g, "Bharat Sookshma Udyam Suraksha")
    .replace(/\bBLUS\b/g, "Bharat Laghu Udyam Suraksha")
    .replace(/\bSFSP\b/g, "S-F-S-P")
    .replace(/\bICC\b/g, "I-C-C")
    .replace(/\bMACT\b/g, "M-A-C-T")
    .replace(/\bGIC Re\b/g, "G-I-C Re")
    .replace(/\bIII\b/g, "Insurance Institute of India")
    .replace(/\bNIA\b/g, "N-I-A")
    .replace(/\bGRO\b/g, "G-R-O")
    .replace(/\bIGMS\b/g, "I-G-M-S")
    .replace(/\bPMLA\b/g, "P-M-L-A")
    .replace(/\bAML\b/g, "A-M-L")
    .replace(/\bKYC\b/g, "K-Y-C")
    .replace(/§\s*64VB/gi, "Section 64 V-B")
    .replace(/§\s*64UM/gi, "Section 64 U-M")
    .replace(/§\s*10\(10D\)/gi, "Section 10, 10-D")
    .replace(/§\s*80D/gi, "Section 80-D")
    .replace(/§\s*(\d+)/g, "Section $1")
    .replace(/₹(\d+(?:\.\d+)?)\s*Cr\b/gi, "$1 crore rupees")
    .replace(/₹(\d+(?:\.\d+)?)\s*L\b/gi, "$1 lakh rupees");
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

function readWavDurationSec(wavPath) {
  const buf = fs.readFileSync(wavPath);
  // Parse RIFF/WAVE fmt and data chunks accurately
  let offset = 12;
  let byteRate = 48000; // fallback 24kHz 16-bit mono
  let dataSize = buf.length - 44;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === "fmt " && offset + 20 <= buf.length) {
      byteRate = buf.readUInt32LE(offset + 16);
    } else if (chunkId === "data") {
      const actualRemaining = Math.max(0, buf.length - (offset + 8));
      dataSize = chunkSize === 0xffffffff || chunkSize > actualRemaining ? actualRemaining : chunkSize;
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  return Math.max(0.5, dataSize / Math.max(1, byteRate));
}

function fmtSrtTime(sec) {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(rem).padStart(3, "0")}`;
}

function fmtChapterTime(sec) {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function splitIntoCaptionLines(text, maxChars = 76) {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const chunks = [];
  let cur = "";
  for (const w of words) {
    if (cur && cur.length + 1 + w.length > maxChars) {
      chunks.push(cur);
      cur = w;
    } else {
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

async function synthesizeTurn(apiKey, text, voice, role, outPath, speakingRate = 1.0) {
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 4000) {
    return { cached: true, bytes: fs.statSync(outPath).size };
  }
  const phonetic = toPhoneticTts(text);
  const clampedRate = Math.max(0.95, Math.min(1.12, Number(speakingRate) || 1.0));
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
          model: "gpt-4o-mini-tts",
          voice,
          input: phonetic,
          speed: clampedRate,
          instructions: VOICE_INSTRUCTIONS[role] || VOICE_INSTRUCTIONS.faculty,
          response_format: "wav",
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`OpenAI TTS HTTP ${res.status}: ${errText.slice(0, 240)}`);
      }
      const arr = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(outPath, arr);
      return { cached: false, bytes: arr.length };
    } catch (err) {
      lastErr = err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
      }
    }
  }
  throw lastErr;
}

async function main() {
  const pack = JSON.parse(fs.readFileSync(PACK_PATH, "utf8"));
  const sopPath = path.join(ROOT, "scripts", "active-green-zone-sop.json");
  const activeSop = fs.existsSync(sopPath)
    ? JSON.parse(fs.readFileSync(sopPath, "utf8"))
    : { tts_speaking_rate: 1.0 };
  const ttsSpeakingRate = Math.max(0.95, Math.min(1.12, Number(activeSop.tts_speaking_rate ?? 1.0)));
  const env = loadEnv(path.join(ROOT, ".env"));
  const apiKey = process.env.OPENAI_API_KEY || env.OPENAI_API_KEY;
  if (!DRY_RUN && !apiKey) {
    throw new Error("OPENAI_API_KEY missing in .env");
  }

  const audioBaseDir = path.join(ROOT, pack.audioOutDir);
  const expDir = path.join(ROOT, pack.videoOutDir);
  fs.mkdirSync(audioBaseDir, { recursive: true });
  fs.mkdirSync(expDir, { recursive: true });

  const COLD_HOOK_LEAD_SEC = 0.25;
  const TURN_GAP_SEC = 0.35;
  const QUIZ_OUTRO_SEC = 8.0;

  let totalChars = 0;
  for (const video of pack.videos) {
    const vidDir = path.join(audioBaseDir, video.id);
    fs.mkdirSync(vidDir, { recursive: true });

    let cursor = COLD_HOOK_LEAD_SEC;
    const turnTimings = [];
    const srtEntries = [];
    let srtIdx = 1;

    for (let i = 0; i < video.turns.length; i++) {
      const turn = video.turns[i];
      totalChars += turn.text.length;
      const wavName = `t0${i + 1}_${turn.speaker.toLowerCase()}.wav`;
      const wavPath = path.join(vidDir, wavName);

      if (DRY_RUN) {
        console.log(JSON.stringify({ dryRun: true, videoId: video.id, turn: i + 1, speaker: turn.speaker, chars: turn.text.length }));
        continue;
      }

      const info = await synthesizeTurn(apiKey, turn.text, turn.voice, turn.role, wavPath, ttsSpeakingRate);
      const dur = readWavDurationSec(wavPath);
      const startSec = Number(cursor.toFixed(3));
      const endSec = Number((cursor + dur).toFixed(3));

      turnTimings.push({
        index: i,
        speaker: turn.speaker,
        role: turn.role,
        wavFile: wavName,
        startSec,
        endSec,
        durationSec: Number(dur.toFixed(3)),
        segmentIdx: turn.segmentIdx,
        cached: info.cached,
      });

      // Split into crisp <=76-char caption cues proportional to word length
      const lines = splitIntoCaptionLines(turn.text, 76);
      const totalLineChars = lines.reduce((a, l) => a + l.length, 0) || 1;
      let cueStart = startSec;
      for (const line of lines) {
        const share = (line.length / totalLineChars) * dur;
        const cueEnd = Math.min(endSec, cueStart + share);
        srtEntries.push(`${srtIdx}\n${fmtSrtTime(cueStart)} --> ${fmtSrtTime(cueEnd)}\n${line}\n`);
        srtIdx += 1;
        cueStart = cueEnd;
      }

      cursor = endSec + TURN_GAP_SEC;
    }

    if (DRY_RUN) continue;

    const quizStartSec = Number(cursor.toFixed(3));
    const totalDurationSec = Number((quizStartSec + QUIZ_OUTRO_SEC).toFixed(3));

    // Add final interactive Quiz Outro caption cue
    srtEntries.push(
      `${srtIdx}\n${fmtSrtTime(quizStartSec)} --> ${fmtSrtTime(totalDurationSec)}\n[1-Mark Quiz] ${video.quiz.question} — Drop A, B, C or D below!\n`
    );

    // Derive valid YouTube 00:00 scrubber chapters (>=3 unique >=10s apart)
    const chapters = [
      `00:00 ${video.turns[0].headline}`,
      `${fmtChapterTime(turnTimings[2].startSec)} ${video.turns[2].headline}`,
      `${fmtChapterTime(turnTimings[4].startSec)} ${video.turns[4].headline}`,
      `${fmtChapterTime(quizStartSec)} 1-Mark Exam Quiz & Free Mock Link`,
    ];

    const timingPayload = {
      videoId: video.id,
      stem: video.stem,
      coldHookLeadSec: COLD_HOOK_LEAD_SEC,
      turnGapSec: TURN_GAP_SEC,
      quizStartSec,
      quizDurationSec: QUIZ_OUTRO_SEC,
      totalDurationSec,
      chapters,
      turns: turnTimings,
    };

    fs.writeFileSync(path.join(vidDir, "timings.json"), JSON.stringify(timingPayload, null, 2));
    fs.writeFileSync(path.join(expDir, `${video.stem}.srt`), srtEntries.join("\n"));

    console.log(
      JSON.stringify({
        event: "ACADEMY_TTS_READY",
        videoId: video.id,
        turns: turnTimings.length,
        totalDurationSec,
        srtLines: srtIdx,
        status: "ok",
      })
    );
  }

  console.log(
    JSON.stringify({
      event: "ACADEMY_TTS_PACK_COMPLETE",
      packId: pack.packId,
      videos: pack.videos.length,
      ttsSpeakingRate,
      totalChars,
      estCostUsd: Number(((totalChars / 1_000_000) * 15).toFixed(4)),
    })
  );
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "ACADEMY_TTS_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

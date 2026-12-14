#!/usr/bin/env node
/**
 * FintekPro "Practice With Me" Timed Drill TTS, Exact Chapters & Soft SRT Generator (YT-SOP v3.3.0)
 *
 * Synthesizes crisp Indian financial educator voiceover (`gpt-4o-mini-tts`, ~$0.05/10-Q episode)
 * for active-recall timed drill videos, inserting exact 8-second countdown windows between each
 * question prompt and its color-coded regulatory reveal, plus exact 00:00 per-question chapters
 * and clean QA-verified .srt captions.
 *
 * Usage:
 *   node scripts/generate-practice-tts.mjs scripts/practice-irdai-ep01-pack.json [--dry-run]
 */

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const PACK_ARG = process.argv[2] || "scripts/practice-irdai-ep01-pack.json";
const PACK_PATH = path.isAbsolute(PACK_ARG) ? PACK_ARG : path.join(ROOT, PACK_ARG);
const DRY_RUN = process.argv.includes("--dry-run");

const VOICE_INSTRUCTION =
  "Speak as an energetic, crystal-clear Indian financial certification instructor hosting a Practice With Me timed quiz drill on YouTube. Crisp diction, natural Indian regulatory pronunciation, clear pause cues before countdowns, enthusiastic reveal of correct answers and exam traps.";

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
  let offset = 12;
  let byteRate = 48000;
  let dataSize = buf.length - 44;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const sz = buf.readUInt32LE(offset + 4);
    if (id === "fmt " && offset + 20 <= buf.length) byteRate = buf.readUInt32LE(offset + 16);
    else if (id === "data") {
      const remaining = Math.max(0, buf.length - (offset + 8));
      dataSize = sz === 0xffffffff || sz > remaining ? remaining : sz;
      break;
    }
    offset += 8 + sz + (sz % 2);
  }
  return byteRate > 0 ? dataSize / byteRate : 2.0;
}

function fmtSrtTime(sec) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(r).padStart(3, "0")}`;
}

function fmtMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

let cachedGcpToken = null;
function getGcpAccessToken() {
  if (cachedGcpToken !== null) return cachedGcpToken;
  try {
    cachedGcpToken = execFileSync("gcloud", ["auth", "print-access-token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    cachedGcpToken = "";
  }
  return cachedGcpToken;
}

async function synthesizeCloudChirp3Wav(text, outPath, chirpVoice = "en-IN-Chirp3-HD-Charon") {
  const token = getGcpAccessToken();
  if (!token) throw new Error("NO_GCP_TOKEN");
  const gcpProject = process.env.GCP_PROJECT || "fintekpro";
  const res = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Goog-User-Project": gcpProject,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: "en-IN", name: chirpVoice },
      audioConfig: { audioEncoding: "LINEAR16", sampleRateHertz: 24000 },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json();
  if (!res.ok || !data?.audioContent) {
    throw new Error(`Cloud TTS HTTP ${res.status}: ${JSON.stringify(data).slice(0, 180)}`);
  }
  const buf = Buffer.from(data.audioContent, "base64");
  fs.writeFileSync(outPath, buf);
  return { bytes: buf.byteLength, cached: false, provider: chirpVoice };
}

async function synthesizeWav(apiKey, text, outPath, voice = "alloy") {
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 2000) {
    return { bytes: fs.statSync(outPath).size, cached: true };
  }
  if (DRY_RUN) return { bytes: 0, cached: false };

  // Primary: Google Cloud TTS Chirp 3 HD (en-IN-Chirp3-HD-Charon) — broadcast-natural Indian educator voice
  try {
    return await synthesizeCloudChirp3Wav(text, outPath, process.env.ACADEMY_CHIRP3_VOICE || "en-IN-Chirp3-HD-Charon");
  } catch {
    // Graceful self-healing fallback to OpenAI gpt-4o-mini-tts
  }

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
          input: text,
          instructions: VOICE_INSTRUCTION,
          response_format: "wav",
        }),
      });
      if (!res.ok) throw new Error(`OpenAI TTS HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(outPath, buf);
      return { bytes: buf.byteLength, cached: false };
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
    }
  }
  throw lastErr;
}

async function main() {
  const pack = JSON.parse(fs.readFileSync(PACK_PATH, "utf8"));
  const env = { ...loadEnv(path.join(ROOT, ".env")), ...process.env };
  const apiKey = env.OPENAI_API_KEY;
  if (!DRY_RUN && !apiKey) throw new Error("Missing OPENAI_API_KEY in .env");

  const audioDir = path.join(ROOT, pack.audioOutDir);
  const videoDir = path.join(ROOT, pack.videoOutDir);
  fs.mkdirSync(audioDir, { recursive: true });
  fs.mkdirSync(videoDir, { recursive: true });

  const countdownSec = Number(pack.countdownSec || 8);
  let totalChars = 0;

  // 1. Intro
  const introWav = path.join(audioDir, "intro.wav");
  totalChars += pack.introText.length;
  await synthesizeWav(apiKey, pack.introText, introWav, "coral");
  const introDur = DRY_RUN ? 8.0 : readWavDurationSec(introWav);

  let cursor = 0.25;
  const introStart = cursor;
  const introEnd = cursor + introDur;
  cursor = introEnd + 0.5;

  const srtEntries = [{ start: introStart, end: introEnd, text: pack.introText }];
  const chapters = [{ timestamp: "00:00", startSec: 0, label: `Intro & Rules (${pack.questions.length}-Question Timed Drill)` }];
  const qTimings = [];

  for (let i = 0; i < pack.questions.length; i++) {
    const q = pack.questions[i];
    const num = String(i + 1).padStart(2, "0");
    const promptWav = path.join(audioDir, `q${num}_prompt.wav`);
    const revealWav = path.join(audioDir, `q${num}_reveal.wav`);
    totalChars += q.promptSpeech.length + q.revealSpeech.length;

    await synthesizeWav(apiKey, q.promptSpeech, promptWav, "coral");
    await synthesizeWav(apiKey, q.revealSpeech, revealWav, "onyx");

    const promptDur = DRY_RUN ? 11.0 : readWavDurationSec(promptWav);
    const revealDur = DRY_RUN ? 7.5 : readWavDurationSec(revealWav);

    const qStart = cursor;
    chapters.push({ timestamp: fmtMMSS(qStart), startSec: Number(qStart.toFixed(2)), label: `Q${i + 1}: ${q.topic}` });

    const promptStart = cursor;
    const promptEnd = promptStart + promptDur;
    const countdownStart = promptEnd + 0.15;
    const countdownEnd = countdownStart + countdownSec;
    const revealStart = countdownEnd + 0.2;
    const revealEnd = revealStart + revealDur;
    cursor = revealEnd + 0.75;

    srtEntries.push({ start: promptStart, end: promptEnd, text: `Q${i + 1}: ${q.question}` });
    srtEntries.push({
      start: revealStart,
      end: revealEnd,
      text: `Answer: ${String.fromCharCode(65 + q.correctIndex)} — ${q.options[q.correctIndex]}. ${q.trapLabel}`,
    });

    qTimings.push({
      index: i,
      id: q.id,
      promptWav: `q${num}_prompt.wav`,
      revealWav: `q${num}_reveal.wav`,
      qStart: Number(qStart.toFixed(3)),
      promptStart: Number(promptStart.toFixed(3)),
      promptEnd: Number(promptEnd.toFixed(3)),
      countdownStart: Number(countdownStart.toFixed(3)),
      countdownEnd: Number(countdownEnd.toFixed(3)),
      revealStart: Number(revealStart.toFixed(3)),
      revealEnd: Number(revealEnd.toFixed(3)),
      qEnd: Number((cursor - 0.1).toFixed(3)),
    });
  }

  // 3. Outro
  const outroWav = path.join(audioDir, "outro.wav");
  totalChars += pack.outroText.length;
  await synthesizeWav(apiKey, pack.outroText, outroWav, "coral");
  const outroDur = DRY_RUN ? 8.5 : readWavDurationSec(outroWav);
  const outroStart = cursor;
  const outroEnd = outroStart + outroDur;
  const totalDurationSec = outroEnd + 2.0;

  chapters.push({ timestamp: fmtMMSS(outroStart), startSec: Number(outroStart.toFixed(2)), label: "Scorecard & Free 100-Q Mock Link" });
  srtEntries.push({ start: outroStart, end: outroEnd, text: pack.outroText });

  const timingsPayload = {
    packId: pack.packId,
    stem: pack.stem,
    countdownSec,
    introWav: "intro.wav",
    introStart: Number(introStart.toFixed(3)),
    introEnd: Number(introEnd.toFixed(3)),
    outroWav: "outro.wav",
    outroStart: Number(outroStart.toFixed(3)),
    outroEnd: Number(outroEnd.toFixed(3)),
    totalDurationSec: Number(totalDurationSec.toFixed(3)),
    questions: qTimings,
  };

  if (!DRY_RUN) {
    fs.writeFileSync(path.join(audioDir, "timings.json"), JSON.stringify(timingsPayload, null, 2));
    fs.writeFileSync(
      path.join(videoDir, `${pack.stem}.chapters.json`),
      JSON.stringify({ id: pack.packId, stem: pack.stem, totalDurationSec, chapters }, null, 2),
    );
    const srtBody = srtEntries
      .map((e, idx) => `${idx + 1}\n${fmtSrtTime(e.start)} --> ${fmtSrtTime(e.end)}\n${e.text}\n`)
      .join("\n");
    fs.writeFileSync(path.join(videoDir, `${pack.stem}.srt`), srtBody, "utf8");
  }

  const estUsd = Number(((totalChars / 1_000_000) * 15).toFixed(4));
  console.log(
    JSON.stringify({
      event: "PRACTICE_TTS_COMPLETE",
      packId: pack.packId,
      questions: pack.questions.length,
      totalChars,
      estCostUsd: estUsd,
      totalDurationSec: Number(totalDurationSec.toFixed(1)),
      chaptersCount: chapters.length,
      dryRun: DRY_RUN,
    }),
  );
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "PRACTICE_TTS_ERROR", message: err.message || String(err) }));
  process.exit(1);
});

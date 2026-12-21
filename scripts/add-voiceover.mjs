import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const VIDEO_IN = path.resolve("docs/demo/twiggy-genie-hackathon-demo.webm");
const VIDEO_OUT = path.resolve("docs/demo/twiggy-genie-hackathon-demo.mp4");
const WORK_DIR = path.resolve("docs/demo/_voice");
const VOICE = process.env.VOICE_NAME || "Aman";
const RATE = process.env.VOICE_RATE || "190";

fs.mkdirSync(WORK_DIR, { recursive: true });

// Timestamp-synced narration script matching docs/demo/twiggy-genie-hackathon-demo.webm (72.16s)
const SEGMENTS = [
  {
    id: "01_intro",
    startMs: 300,
    maxSec: 3.7,
    text: "Meet Twiggy Genie: safety-first AI food ordering powered by MCP.",
  },
  {
    id: "02_auth",
    startMs: 4200,
    maxSec: 3.8,
    text: "Judges can launch an isolated demo session in a single click.",
  },
  {
    id: "03_prompt",
    startMs: 8400,
    maxSec: 7.4,
    text: "Ask in plain English for spicy veg under 300 rupees, peanut free, and fast. Every prompt calls our remote MCP server.",
  },
  {
    id: "04_explain",
    startMs: 16200,
    maxSec: 7.6,
    text: "Expand Why this meal to audit every filter live: closed kitchens excluded, diet and allergen checks, plus full MCP tool traces.",
  },
  {
    id: "05_cart",
    startMs: 24200,
    maxSec: 3.8,
    text: "Adding two dosas hits 544 rupees and flags the budget warning.",
  },
  {
    id: "06_checkout",
    startMs: 28200,
    maxSec: 3.8,
    text: "Checkout locks a five-minute, version-bound confirmation ID.",
  },
  {
    id: "07_tracking",
    startMs: 32300,
    maxSec: 7.4,
    text: "Once confirmed, live tracking streams status updates over SSE from PostgreSQL, surviving server restarts.",
  },
  {
    id: "08_hinglish",
    startMs: 40200,
    maxSec: 7.5,
    text: "It handles Hinglish requests like sweets under 150 rupees, enforcing the exact same backend dietary and allergen policies.",
  },
  {
    id: "09_discover",
    startMs: 48100,
    maxSec: 7.6,
    text: "In Discover, menus highlight eligible items and block conflicting or allergen-flagged dishes directly at the API layer.",
  },
  {
    id: "10_mcp",
    startMs: 56200,
    maxSec: 3.8,
    text: "External clients connect to all eight MCP tools with Bearer auth.",
  },
  {
    id: "11_evals",
    startMs: 60300,
    maxSec: 7.5,
    text: "Our evaluation dashboard tracks 160 test cases with zero safety violations, including flagged dataset anomalies.",
  },
  {
    id: "12_outro",
    startMs: 68100,
    maxSec: 3.9,
    text: "Twiggy Genie: verified, explainable, and ready to order safely.",
  },
];

function getDurationSec(filePath) {
  const out = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath],
    { encoding: "utf8" },
  ).trim();
  return Number.parseFloat(out);
}

console.log(`Synthesizing ${SEGMENTS.length} voiceover segments with "${VOICE}" (rate ${RATE})...`);
const wavInputs = [];
for (const seg of SEGMENTS) {
  const aiffPath = path.join(WORK_DIR, `${seg.id}.aiff`);
  const wavPath = path.join(WORK_DIR, `${seg.id}.wav`);
  execFileSync("say", ["-v", VOICE, "-r", RATE, seg.text, "-o", aiffPath]);
  const rawDur = getDurationSec(aiffPath);

  // Speed up slightly only if a line exceeds its scene window (keeps pitch natural via atempo)
  const tempo = rawDur > seg.maxSec ? Math.min(1.38, rawDur / seg.maxSec) : 1.0;
  const filter = tempo > 1.01 ? `atempo=${tempo.toFixed(3)},apad=pad_dur=0.05` : "apad=pad_dur=0.05";
  execFileSync("ffmpeg", [
    "-y",
    "-i",
    aiffPath,
    "-ar",
    "48000",
    "-ac",
    "2",
    "-af",
    filter,
    wavPath,
  ], { stdio: "ignore" });

  const finalDur = getDurationSec(wavPath);
  const endSec = (seg.startMs / 1000) + finalDur;
  console.log(`  [${seg.id}] start=${(seg.startMs / 1000).toFixed(1)}s dur=${finalDur.toFixed(2)}s end=${endSec.toFixed(2)}s (tempo=${tempo.toFixed(2)})`);
  wavInputs.push({ ...seg, wavPath });
}

// Build single mixed audio track aligned with adelay + loudnorm
const filterParts = [];
const amixInputs = [];
const ffmpegArgs = ["-y", "-i", VIDEO_IN];

wavInputs.forEach((seg, idx) => {
  const inputIdx = idx + 1; // 0 is video
  ffmpegArgs.push("-i", seg.wavPath);
  filterParts.push(`[${inputIdx}:a]adelay=${seg.startMs}|${seg.startMs}[a${idx}]`);
  amixInputs.push(`[a${idx}]`);
});

filterParts.push(
  `${amixInputs.join("")}amix=inputs=${wavInputs.length}:duration=longest:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`,
);

ffmpegArgs.push(
  "-filter_complex",
  filterParts.join(";"),
  "-map",
  "0:v:0",
  "-map",
  "[aout]",
  "-c:v",
  "libx264",
  "-preset",
  "medium",
  "-crf",
  "22",
  "-pix_fmt",
  "yuv420p",
  "-c:a",
  "aac",
  "-b:a",
  "160k",
  "-ar",
  "48000",
  "-shortest",
  "-movflags",
  "+faststart",
  VIDEO_OUT,
);

console.log("Muxing synced H.264 + AAC voiceover into MP4...");
execFileSync("ffmpeg", ffmpegArgs, { stdio: "inherit" });

fs.rmSync(WORK_DIR, { recursive: true, force: true });
console.log("Done! Narrated video saved to:", VIDEO_OUT);

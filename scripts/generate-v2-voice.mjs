import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const UVX = "/Users/dhaanish/Library/Python/3.9/bin/uvx";
const OUT_DIR = path.resolve("docs/demo/_v2_voice");
const VOICE = process.env.EDGE_VOICE || "en-IN-PrabhatNeural";
const RATE = process.env.EDGE_RATE || "+10%";

fs.mkdirSync(OUT_DIR, { recursive: true });

// Concise, natural product-only narration timed for ~2m 35s - 2m 50s total
export const SCENES = [
  {
    id: "01_landing",
    caption: "Instant demo · Isolated profile",
    text: "This is Twiggy Genie, a safety-first AI food ordering app. You can jump straight into a fresh isolated demo session in one click.",
  },
  {
    id: "02_home_picks",
    caption: "Time-aware picks · Voice & city controls",
    text: "Right away, Genie applies your city, vegetarian diet, peanut exclusion, and budget. It shows time-aware picks with dish photos plus English and Hindi voice controls.",
  },
  {
    id: "03_english_order",
    caption: "Natural ordering via remote MCP",
    text: "Let's ask for spicy veg under three hundred rupees, peanut free, arriving in thirty minutes. Genie calls our authenticated MCP server to return verified dishes.",
  },
  {
    id: "04_why_meal",
    caption: "Explainable AI & live MCP tool traces",
    text: "Expanding Why this meal shows every check it passed, including diet, allergen, price, ETA, and spice. Right below, you can inspect the exact MCP tool trace.",
  },
  {
    id: "05_hinglish",
    caption: "Hinglish support · Same safety engine",
    text: "It handles Hinglish too. Typing bhai kuch meetha one fifty ke andar finds desserts within budget while keeping every dietary guardrail enforced.",
  },
  {
    id: "06_cart_budget",
    caption: "Live cart & budget guardrails",
    text: "Adding Kadai Paneer updates the live cart with ETA, zero hidden fees, and our three hundred rupee limit. Clicking plus to order two is strictly blocked because five forty four rupees exceeds that limit.",
  },
  {
    id: "07_checkout",
    caption: "5-minute version-bound confirmation",
    text: "Review Order Preview locks a five-minute confirmation ID in PostgreSQL bound to your cart, profile, and address. Orders above two thousand rupees require double approval.",
  },
  {
    id: "08_tracking",
    caption: "Live SSE order lifecycle tracking",
    text: "Placing the order runs inside a transactional row lock to prevent duplicates. Live tracking streams status changes over Server-Sent Events directly from the database.",
  },
  {
    id: "09_orders_history",
    caption: "Persisted order history",
    text: "In Orders, your complete order history stays persisted across refreshes and restarts, with live status badges and one-click tracking.",
  },
  {
    id: "10_discover_menu",
    caption: "Discover · Blocked allergen & diet items",
    text: "Discover filters open kitchens with live counts of closed kitchens, diet conflicts, and allergen exclusions. Turning off Matches only reveals restricted dishes blocked directly on the menu.",
  },
  {
    id: "11_preferences",
    caption: "Preferences, addresses & learned memory",
    text: "Preferences controls your diet, allergens, city, budget, spice level, and delivery addresses. Changing anything invalidates stale previews. Learned favorites can be reset anytime.",
  },
  {
    id: "12_group_orders",
    caption: "Group ordering · Per-person rules",
    text: "Group Orders creates a shared table with an invite link. Each friend gets their own dietary checks and subtotal, while only the host can place checkout.",
  },
  {
    id: "13_mcp_evals",
    caption: "MCP Docs & 160-case Evaluation Suite",
    text: "MCP Docs exposes setup for Claude, Cursor, and Inspector with all eight required tools. Evaluations shows all one hundred sixty test cases with zero safety violations, including flagged dataset anomalies.",
  },
];

function getDuration(file) {
  return Number.parseFloat(
    execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file],
      { encoding: "utf8" },
    ).trim(),
  );
}

async function generateAll() {
  console.log(`Generating ${SCENES.length} neural voiceover clips with ${VOICE} (${RATE})...`);
  const manifest = [];
  let totalSec = 0;

  for (const scene of SCENES) {
    const mp3 = path.join(OUT_DIR, `${scene.id}.mp3`);
    const wav = path.join(OUT_DIR, `${scene.id}.wav`);
    if (!fs.existsSync(mp3) || fs.statSync(mp3).size < 1000) {
      let ok = false;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          execFileSync(
            UVX,
            ["--from", "edge-tts", "edge-tts", "--voice", VOICE, `--rate=${RATE}`, "--text", scene.text, "--write-media", mp3],
            { stdio: "pipe" },
          );
          if (fs.existsSync(mp3) && fs.statSync(mp3).size > 1000) {
            ok = true;
            break;
          }
        } catch (err) {
          console.warn(`  retry ${attempt}/4 for ${scene.id}: ${String(err.stderr || err.message).slice(0, 120)}`);
          await new Promise((r) => setTimeout(r, 1500 * attempt));
        }
      }
      if (!ok) throw new Error(`Failed to synthesize ${scene.id} after 4 attempts`);
    }
    execFileSync("ffmpeg", ["-y", "-i", mp3, "-ar", "48000", "-ac", "2", wav], { stdio: "ignore" });
    const dur = getDuration(wav);
    totalSec += dur;
    console.log(`  [${scene.id}] ${dur.toFixed(2)}s`);
    manifest.push({ ...scene, mp3, wav, durationSec: dur });
    await new Promise((r) => setTimeout(r, 400));
  }

  fs.writeFileSync(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`Total narration speech duration: ${totalSec.toFixed(1)}s (~${(totalSec + SCENES.length * 0.65).toFixed(1)}s video)`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  generateAll().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

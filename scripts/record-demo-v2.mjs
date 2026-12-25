import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";

const PORT = 3013;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const VOICE_DIR = path.resolve("docs/demo/_v2_voice");
const OUT_DIR = path.resolve("docs/demo");
const RAW_DIR = path.join(OUT_DIR, "_v2_raw");
const FINAL_WEBM = path.join(OUT_DIR, "twiggy-genie-product-demo.webm");
const FINAL_MP4 = path.join(OUT_DIR, "twiggy-genie-product-demo.mp4");
const REHEARSE = process.argv.includes("--rehearse");

const manifest = JSON.parse(fs.readFileSync(path.join(VOICE_DIR, "manifest.json"), "utf8"));
const byId = Object.fromEntries(manifest.map((m) => [m.id, m]));

fs.mkdirSync(RAW_DIR, { recursive: true });

async function waitForServer(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server not healthy at ${url}`);
}

async function injectOverlays(page) {
  await page.evaluate(() => {
    if (!document.getElementById("demo-cursor")) {
      const cursor = document.createElement("div");
      cursor.id = "demo-cursor";
      cursor.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <path d="M5 3L19 12L12 13.2L9 20L5 3Z" fill="#1C1917" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"/>
      </svg>`;
      cursor.style.cssText = `
        position: fixed; z-index: 999999; pointer-events: none;
        width: 24px; height: 24px; left: 640px; top: 360px;
        filter: drop-shadow(0 2px 5px rgba(0,0,0,0.32));
        transition: transform 0.08s ease;
      `;
      document.body.appendChild(cursor);
      document.addEventListener("mousemove", (e) => {
        cursor.style.left = `${e.clientX}px`;
        cursor.style.top = `${e.clientY}px`;
      });
      document.addEventListener("mousedown", (e) => {
        cursor.style.transform = "scale(0.84)";
        const ring = document.createElement("div");
        ring.style.cssText = `
          position: fixed; z-index: 999998; pointer-events: none;
          left: ${e.clientX - 16}px; top: ${e.clientY - 16}px;
          width: 32px; height: 32px; border-radius: 999px;
          border: 2.5px solid #EA580C; opacity: 0.9;
          transform: scale(0.4); transition: transform 0.4s ease-out, opacity 0.4s ease-out;
        `;
        document.body.appendChild(ring);
        requestAnimationFrame(() => {
          ring.style.transform = "scale(1.45)";
          ring.style.opacity = "0";
        });
        setTimeout(() => ring.remove(), 420);
      });
      document.addEventListener("mouseup", () => {
        cursor.style.transform = "scale(1)";
      });
    }

    if (!document.getElementById("demo-pill")) {
      const pill = document.createElement("div");
      pill.id = "demo-pill";
      pill.style.cssText = `
        position: fixed; bottom: 14px; right: 16px; z-index: 999997; pointer-events: none;
        padding: 6px 12px; border-radius: 999px;
        background: rgba(28, 25, 23, 0.82); color: #FAF8F4;
        font-family: "Plus Jakarta Sans", system-ui, sans-serif;
        font-size: 11.5px; font-weight: 600; letter-spacing: 0.15px;
        border: 1px solid rgba(255,255,255,0.14);
        backdrop-filter: blur(8px);
        opacity: 0; transition: opacity 0.25s ease;
      `;
      document.body.appendChild(pill);
    }
  });
}

async function setPill(page, text) {
  await page.evaluate((t) => {
    const el = document.getElementById("demo-pill");
    if (!el) return;
    if (!t) {
      el.style.opacity = "0";
      return;
    }
    el.textContent = t;
    el.style.opacity = "1";
  }, text);
}

async function moveTo(page, locator, label) {
  await locator.waitFor({ state: "visible", timeout: 12_000 });
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 });
    await page.waitForTimeout(180);
  }
  console.log(`  move: ${label}`);
}

async function moveAndClick(page, locator, label, postDelay = 450) {
  await moveTo(page, locator, label);
  await locator.click();
  console.log(`  click: ${label}`);
  if (postDelay > 0) await page.waitForTimeout(postDelay);
}

async function typeSlowly(page, locator, text, label, delay = 28) {
  await moveAndClick(page, locator, label, 150);
  await locator.fill("");
  await locator.pressSequentially(text, { delay: REHEARSE ? 0 : delay });
  await page.waitForTimeout(REHEARSE ? 50 : 300);
}

async function runFlow(page, rehearseOnly) {
  const timeline = [];
  const recStart = Date.now();

  async function runScene(id, fn) {
    const scene = byId[id];
    const startMs = Date.now() - recStart;
    timeline.push({ id, wav: scene.wav, startMs, durationSec: scene.durationSec });
    console.log(`\n[Scene ${id}] start=${(startMs / 1000).toFixed(1)}s (audio=${scene.durationSec.toFixed(2)}s)`);
    await setPill(page, scene.caption);
    const sceneStartWall = Date.now();
    await fn();
    if (!rehearseOnly) {
      const targetMs = scene.durationSec * 1000 + 650;
      const elapsed = Date.now() - sceneStartWall;
      if (elapsed < targetMs) {
        await page.waitForTimeout(targetMs - elapsed);
      }
    }
  }

  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await injectOverlays(page);

  // 01: Landing auth page with hero food photo -> click Instant Demo
  await runScene("01_landing", async () => {
    if (!rehearseOnly) {
      await page.mouse.move(320, 320, { steps: 18 });
      await page.waitForTimeout(1600);
      await page.mouse.move(1050, 320, { steps: 16 });
      await page.waitForTimeout(1200);
    }
    await moveAndClick(page, page.getByRole("button", { name: /Try Instant Demo/i }), "Try Instant Demo", 700);
    await page.getByText("What are you craving today?").waitFor({ state: "visible" });
  });

  // 02: Home chat screen with time-aware food picks, city pill, voice controls
  await runScene("02_home_picks", async () => {
    if (!rehearseOnly) {
      await page.mouse.move(400, 72, { steps: 12 });
      await page.waitForTimeout(1200);
      await page.mouse.move(760, 72, { steps: 12 });
      await page.waitForTimeout(1200);
      const scroller = page.locator("main div.overflow-y-auto").first();
      await scroller.evaluate((el) => el.scrollTo({ top: 320, behavior: "smooth" }));
      await page.waitForTimeout(2200);
      await scroller.evaluate((el) => el.scrollTo({ top: 0, behavior: "smooth" }));
      await page.waitForTimeout(1000);
    }
  });

  // 03: Natural English ordering request via remote /mcp server
  const composer = page.getByPlaceholder("Ask Genie in English or Hinglish...");
  await runScene("03_english_order", async () => {
    await typeSlowly(
      page,
      composer,
      "Order something spicy under 300 that arrives in 30 minutes, no peanuts",
      "Chat composer",
      30,
    );
    await moveAndClick(page, page.getByRole("button", { name: "Send message" }), "Send message", 900);
    await page.getByText("Why this meal?").first().waitFor({ state: "visible", timeout: 15_000 });
    if (!rehearseOnly) {
      await page.waitForTimeout(1200);
      await moveTo(page, page.getByText("Mysore Masala Dosa (Regular)").first(), "Hover Mysore Masala Dosa");
    }
  });

  // 04: Expand Why this meal? + MCP tool trace
  await runScene("04_why_meal", async () => {
    await moveAndClick(page, page.getByText("Why this meal?").first(), "Expand Why this meal?", 1400);
    if (!rehearseOnly) await page.waitForTimeout(2200);
    const traceBtn = page.getByRole("button", { name: /MCP tool call/i }).first();
    if (await traceBtn.isVisible().catch(() => false)) {
      await moveAndClick(page, traceBtn, "Expand MCP tool trace", 1800);
    }
    const scroller = page.locator("main div.overflow-y-auto").first();
    if (!rehearseOnly) {
      await scroller.evaluate((el) => el.scrollBy({ top: 240, behavior: "smooth" }));
      await page.waitForTimeout(2200);
    }
  });

  // 06: Add Mysore Masala Dosa & bump quantity to 2 -> amber budget warning
  await runScene("06_cart_budget", async () => {
    const scroller = page.locator("main div.overflow-y-auto").first();
    await scroller.evaluate((el) => el.scrollTo({ top: 0, behavior: "smooth" }));
    await page.waitForTimeout(rehearseOnly ? 100 : 700);
    await moveAndClick(page, page.getByRole("button", { name: "Add", exact: true }).first(), "Add Mysore Masala Dosa", 1000);
    if (!rehearseOnly) await page.waitForTimeout(2000);
    await moveAndClick(page, page.locator('button[aria-label^="Increase quantity"]').first(), "Increase quantity to 2", 1400);
    if (!rehearseOnly) {
      await moveTo(page, page.getByRole("button", { name: "Review Order Preview" }), "Hover Preview button");
    }
  });

  // 07: Confirmation preview modal (5:00 timer, version-bound, budget warning)
  await runScene("07_checkout", async () => {
    await moveAndClick(page, page.getByRole("button", { name: "Review Order Preview" }), "Review Order Preview", 1000);
    await page.getByText("Confirm your order").waitFor({ state: "visible" });
    if (!rehearseOnly) {
      await page.waitForTimeout(2400);
      await page.mouse.move(640, 390, { steps: 12 });
      await page.waitForTimeout(2200);
    }
  });

  // 08: Place order -> live SSE order tracking transitioning PLACED -> ACCEPTED -> PREPARING
  await runScene("08_tracking", async () => {
    await moveAndClick(page, page.getByRole("button", { name: /Place Order/i }), "Place Order", 900);
    await page.getByText("Live Tracking").waitFor({ state: "visible" });
    if (!rehearseOnly) {
      // Wait so viewer sees PLACED -> ACCEPTED -> PREPARING advance live via SSE (4s step interval)!
      await page.waitForTimeout(9500);
    }
    await moveAndClick(page, page.getByRole("button", { name: "Done" }), "Close Tracking modal", 500);
  });

  // 09: Orders tab showing persisted order history
  await runScene("09_orders_history", async () => {
    await moveAndClick(page, page.getByRole("button", { name: "Orders", exact: true }), "Orders tab", 1000);
    if (!rehearseOnly) {
      await page.mouse.move(600, 220, { steps: 12 });
      await page.waitForTimeout(2000);
    }
  });

  // 05: Hinglish ordering in a fresh New Order Chat (exact same backend safety guardrails!)
  await runScene("05_hinglish", async () => {
    await moveAndClick(page, page.getByRole("button", { name: /New Order Chat/i }), "New Order Chat", 700);
    const freshComposer = page.getByPlaceholder("Ask Genie in English or Hinglish...");
    await typeSlowly(page, freshComposer, "Bhai kuch meetha 150 ke andar", "Hinglish composer", 34);
    await moveAndClick(page, page.getByRole("button", { name: "Send message" }), "Send Hinglish", 1200);
    if (!rehearseOnly) {
      await page.waitForTimeout(2200);
      const scroller = page.locator("main div.overflow-y-auto").first();
      await scroller.evaluate((el) => el.scrollBy({ top: 260, behavior: "smooth" }));
      await page.waitForTimeout(2200);
    }
  });

  // 10: Discover tab + Sweet Corner 85 menu -> toggle "Matches only" OFF to show blocked dishes!
  await runScene("10_discover_menu", async () => {
    await moveAndClick(page, page.getByRole("button", { name: "Discover", exact: true }), "Discover tab", 1100);
    if (!rehearseOnly) {
      await page.mouse.move(560, 280, { steps: 14 });
      await page.waitForTimeout(2200);
    }
    await moveAndClick(page, page.getByRole("button", { name: /Sweet Corner 85/i }).first(), "Open Sweet Corner 85", 1200);
    // Toggle off "Matches only" checkbox to reveal blocked allergen/diet dishes!
    const matchesOnly = page.getByRole("checkbox").first();
    if (await matchesOnly.isVisible().catch(() => false)) {
      const checked = await matchesOnly.isChecked();
      if (checked) {
        await moveAndClick(page, matchesOnly, "Toggle off Matches only", 900);
      }
    }
    const menuScroller = page.locator("main div.overflow-y-auto").first();
    if (!rehearseOnly) {
      await menuScroller.evaluate((el) => el.scrollTo({ top: 900, behavior: "smooth" }));
      await page.waitForTimeout(2600);
      await menuScroller.evaluate((el) => el.scrollTo({ top: 1800, behavior: "smooth" }));
      await page.waitForTimeout(2200);
    }
  });

  // 11: Preferences, spice level, delivery addresses & learned memory
  await runScene("11_preferences", async () => {
    await moveAndClick(page, page.getByRole("button", { name: "Preferences", exact: true }), "Preferences tab", 1100);
    const scroller = page.locator("main div.overflow-y-auto").first();
    if (!rehearseOnly) {
      await page.waitForTimeout(2200);
      await scroller.evaluate((el) => el.scrollTo({ top: 500, behavior: "smooth" }));
      await page.waitForTimeout(2500);
    }
  });

  // 12: Live Group Orders ("Share a table") creation + add compatible dish
  await runScene("12_group_orders", async () => {
    await moveAndClick(page, page.getByRole("button", { name: "Group Orders", exact: true }), "Group Orders tab", 900);
    const hostInput = page.getByPlaceholder("Host");
    if (await hostInput.isVisible().catch(() => false)) {
      await typeSlowly(page, hostInput, "Dhaanish", "Host name input", 45);
    }
    await moveAndClick(page, page.getByRole("button", { name: "Create shared order" }), "Create shared order", 1200);
    await page.getByRole("button", { name: "Copy invite link" }).waitFor({ state: "visible", timeout: 10_000 });
    const addGroupBtn = page.getByRole("button", { name: "Add to group" });
    if (await addGroupBtn.isVisible().catch(() => false)) {
      await moveAndClick(page, addGroupBtn, "Add dish to group", 1400);
    }
    const scroller = page.locator("main div.overflow-y-auto").first();
    if (!rehearseOnly) {
      await scroller.evaluate((el) => el.scrollTo({ top: 380, behavior: "smooth" }));
      await page.waitForTimeout(2000);
    }
  });

  // 13: MCP Docs + Evaluations Dashboard (160/160 + OFF-05 anomaly)
  await runScene("13_mcp_evals", async () => {
    await moveAndClick(page, page.getByRole("button", { name: "MCP Docs", exact: true }), "MCP Docs tab", 1200);
    const mcpScroller = page.locator("main div.overflow-y-auto").first();
    if (!rehearseOnly) {
      await page.waitForTimeout(2000);
      await mcpScroller.evaluate((el) => el.scrollTo({ top: 500, behavior: "smooth" }));
      await page.waitForTimeout(2400);
    }
    await moveAndClick(page, page.getByRole("button", { name: "Evaluations", exact: true }), "Evaluations tab", 1400);
    await page.getByText("160 / 160 passed").waitFor({ state: "visible", timeout: 10_000 });
    if (!rehearseOnly) await page.waitForTimeout(1600);
    await moveAndClick(page, page.getByText(/order 10 paneer biryanis/i).first(), "Expand OFF-05 anomaly", 2200);
    await setPill(page, "");
  });

  return timeline;
}

function muxAudio(webmPath, timeline, outMp4) {
  const filterParts = [];
  const amixInputs = [];
  const args = ["-y", "-i", webmPath];

  timeline.forEach((t, idx) => {
    args.push("-i", t.wav);
    const delay = Math.max(0, Math.round(t.startMs));
    filterParts.push(`[${idx + 1}:a]adelay=${delay}|${delay}[a${idx}]`);
    amixInputs.push(`[a${idx}]`);
  });

  filterParts.push(
    `${amixInputs.join("")}amix=inputs=${timeline.length}:duration=longest:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`,
  );

  args.push(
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
    "21",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-ar",
    "48000",
    "-shortest",
    "-movflags",
    "+faststart",
    outMp4,
  );

  console.log(`\nMuxing ${timeline.length} synced neural voiceover tracks into ${outMp4}...`);
  execFileSync("ffmpeg", args, { stdio: "inherit" });
}

(async () => {
  const server = spawn("node", ["apps/server/dist/index.js"], {
    env: {
      ...process.env,
      PORT: String(PORT),
      PUBLIC_APP_URL: BASE_URL,
      BETTER_AUTH_URL: BASE_URL,
      DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://dhaanish@localhost:5432/twiggy_genie_dev",
      ORDER_STEP_INTERVAL_MS: "4000",
      LOG_LEVEL: "warn",
    },
    stdio: "inherit",
  });

  let browser;
  try {
    await waitForServer(BASE_URL);
    console.log(`Server healthy on ${BASE_URL}`);

    browser = await chromium.launch({ headless: true });
    const context = REHEARSE
      ? await browser.newContext({ viewport: { width: 1280, height: 720 } })
      : await browser.newContext({
          viewport: { width: 1280, height: 720 },
          recordVideo: { dir: RAW_DIR, size: { width: 1280, height: 720 } },
        });
    const page = await context.newPage();

    const timeline = await runFlow(page, REHEARSE);
    fs.writeFileSync(path.join(VOICE_DIR, "timeline.json"), JSON.stringify(timeline, null, 2));

    await context.close();
    if (!REHEARSE) {
      const vid = page.video();
      if (vid) {
        const src = await vid.path();
        fs.copyFileSync(src, FINAL_WEBM);
        console.log("Raw WebM saved:", FINAL_WEBM);
        muxAudio(FINAL_WEBM, timeline, FINAL_MP4);
      }
      fs.rmSync(RAW_DIR, { recursive: true, force: true });
      console.log("DONE! Final 2-3 min narrated product video:", FINAL_MP4);
    } else {
      console.log("\nREHEARSAL PASSED — all 13 product scenes verified!");
    }
  } finally {
    if (browser) await browser.close();
    server.kill("SIGTERM");
  }
})();

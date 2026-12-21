import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";

const PORT = 3012;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OUT_DIR = path.resolve("docs/demo");
const RAW_DIR = path.join(OUT_DIR, "_raw");
const FINAL_WEBM = path.join(OUT_DIR, "twiggy-genie-hackathon-demo.webm");
const FINAL_MP4 = path.join(OUT_DIR, "twiggy-genie-hackathon-demo.mp4");
const REHEARSE = process.argv.includes("--rehearse");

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
  throw new Error(`Server did not become healthy at ${url}`);
}

async function injectOverlays(page) {
  await page.evaluate(() => {
    if (!document.getElementById("demo-cursor")) {
      const cursor = document.createElement("div");
      cursor.id = "demo-cursor";
      cursor.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none">
        <path d="M5 3L19 12L12 13.2L9 20L5 3Z" fill="#1C1917" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"/>
      </svg>`;
      cursor.style.cssText = `
        position: fixed; z-index: 999999; pointer-events: none;
        width: 26px; height: 26px; left: 640px; top: 360px;
        filter: drop-shadow(0 2px 6px rgba(0,0,0,0.35));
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
          left: ${e.clientX - 18}px; top: ${e.clientY - 18}px;
          width: 36px; height: 36px; border-radius: 999px;
          border: 2.5px solid #EA580C; opacity: 0.9;
          transform: scale(0.4); transition: transform 0.42s ease-out, opacity 0.42s ease-out;
        `;
        document.body.appendChild(ring);
        requestAnimationFrame(() => {
          ring.style.transform = "scale(1.4)";
          ring.style.opacity = "0";
        });
        setTimeout(() => ring.remove(), 450);
      });
      document.addEventListener("mouseup", () => {
        cursor.style.transform = "scale(1)";
      });
    }

    if (!document.getElementById("demo-caption")) {
      const wrap = document.createElement("div");
      wrap.id = "demo-caption";
      wrap.style.cssText = `
        position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%);
        z-index: 999997; pointer-events: none;
        display: flex; align-items: center; gap: 10px;
        padding: 10px 18px; border-radius: 999px;
        background: rgba(28, 25, 23, 0.92);
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 12px 30px rgba(0,0,0,0.28);
        color: #FAF8F4; font-family: "Plus Jakarta Sans", system-ui, sans-serif;
        font-size: 13.5px; font-weight: 500; letter-spacing: 0.1px;
        opacity: 0; transition: opacity 0.28s ease;
        max-width: 92vw; white-space: nowrap;
      `;
      wrap.innerHTML = `<span id="demo-badge" style="
        background: #EA580C; color: #fff; font-weight: 700; font-size: 11px;
        padding: 3px 9px; border-radius: 999px; letter-spacing: 0.4px; text-transform: uppercase;
      "></span><span id="demo-text"></span>`;
      document.body.appendChild(wrap);
    }
  });
}

async function setCaption(page, badge, text, pauseMs = 900) {
  await page.evaluate(
    ([b, t]) => {
      const wrap = document.getElementById("demo-caption");
      const bEl = document.getElementById("demo-badge");
      const tEl = document.getElementById("demo-text");
      if (!wrap || !bEl || !tEl) return;
      if (!t) {
        wrap.style.opacity = "0";
        return;
      }
      bEl.textContent = b;
      tEl.textContent = t;
      wrap.style.opacity = "1";
    },
    [badge, text],
  );
  if (pauseMs > 0) await page.waitForTimeout(pauseMs);
}

async function showTitleCard(page, config) {
  await page.evaluate((cfg) => {
    const existing = document.getElementById("demo-card");
    if (existing) existing.remove();
    const card = document.createElement("div");
    card.id = "demo-card";
    card.style.cssText = `
      position: fixed; inset: 0; z-index: 999996;
      background: linear-gradient(135deg, #FAF8F4 0%, #F4EFE6 55%, #FFF7ED 100%);
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 48px; text-align: center;
      font-family: "Plus Jakarta Sans", system-ui, sans-serif;
      opacity: 0; transition: opacity 0.4s ease;
    `;
    const chipsHtml = cfg.chips
      .map(
        (c) => `<span style="
          background: #FFFFFF; border: 1px solid #E7DFD1; color: #1C1917;
          padding: 8px 16px; border-radius: 999px; font-size: 13px; font-weight: 600;
          box-shadow: 0 2px 8px rgba(28,25,23,0.05);
        ">${c}</span>`,
      )
      .join("");
    card.innerHTML = `
      <div style="
        display: inline-flex; align-items: center; gap: 8px;
        background: #FFF7ED; border: 1px solid #FDBA74; color: #C2410C;
        padding: 6px 14px; border-radius: 999px; font-size: 12px; font-weight: 700;
        letter-spacing: 0.6px; text-transform: uppercase; margin-bottom: 22px;
      ">${cfg.eyebrow}</div>
      <div style="
        font-family: 'Fraunces', Georgia, serif; font-size: 62px; font-weight: 600;
        color: #1C1917; letter-spacing: -1.5px; line-height: 1.05; margin-bottom: 18px;
      ">${cfg.title}</div>
      <p style="
        font-size: 19px; color: #57534E; max-width: 680px; line-height: 1.5; margin: 0 0 30px 0;
      ">${cfg.subtitle}</p>
      <div style="display: flex; flex-wrap: wrap; gap: 10px; justify-content: center;">${chipsHtml}</div>
    `;
    document.body.appendChild(card);
    requestAnimationFrame(() => {
      card.style.opacity = "1";
    });
  }, config);

  await page.waitForTimeout(config.durationMs);
  await page.evaluate(() => {
    const card = document.getElementById("demo-card");
    if (!card) return;
    card.style.opacity = "0";
    setTimeout(() => card.remove(), 420);
  });
  await page.waitForTimeout(450);
}

async function moveAndClick(page, locator, label, postClickDelay = 900) {
  await locator.waitFor({ state: "visible", timeout: 12_000 });
  await locator.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const box = await locator.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 });
    await page.waitForTimeout(260);
  }
  await locator.click();
  console.log(`OK: clicked "${label}"`);
  await page.waitForTimeout(postClickDelay);
}

async function typeSlowly(page, locator, text, label, delay = 28) {
  await moveAndClick(page, locator, label, 200);
  await locator.fill("");
  await locator.pressSequentially(text, { delay });
  await page.waitForTimeout(400);
}

async function runDemo(page, rehearseOnly) {
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await injectOverlays(page);

  if (!rehearseOnly) {
    await showTitleCard(page, {
      eyebrow: "India AI Open 2026 · Round 2 Build",
      title: `Twiggy <span style="color:#EA580C">Genie</span>`,
      subtitle:
        "A safety-first conversational AI food-ordering platform with deterministic dietary guardrails, two-stage checkout confirmations, and an authenticated remote MCP server.",
      chips: ["Remote Streamable HTTP MCP", "120 Restaurants · 3,000 Dishes", "160/160 Eval Suite", "Hinglish + Voice + Live SSE"],
      durationMs: 3600,
    });
  }

  // Scene 1: Entry & Instant Demo
  await setCaption(page, "01 · Start", "One-click isolated demo session — no friction for judges", rehearseOnly ? 100 : 1200);
  await page.mouse.move(320, 480, { steps: 14 });
  if (!rehearseOnly) await page.waitForTimeout(900);
  await moveAndClick(page, page.getByRole("button", { name: /Try Instant Demo/i }), "Try Instant Demo", rehearseOnly ? 300 : 1400);
  await page.getByText("What are you craving today?").waitFor({ state: "visible" });

  // Scene 2: Natural English Ordering + Explainable Recommendations + Tool Trace
  const composer = page.getByPlaceholder("Ask Genie in English or Hinglish...");
  await setCaption(page, "02 · Genie Chat", "Every prompt runs through the authenticated /mcp server", rehearseOnly ? 100 : 700);
  await typeSlowly(
    page,
    composer,
    "Order something spicy under 300 that arrives in 30 minutes, no peanuts",
    "Chat Composer",
    rehearseOnly ? 0 : 26,
  );
  await moveAndClick(page, page.getByRole("button", { name: "Send message" }), "Send message", rehearseOnly ? 500 : 1200);
  await page.getByText("Why this meal?").first().waitFor({ state: "visible", timeout: 15_000 });

  await setCaption(page, "03 · Explainable AI", "Live dynamic filtering audit proves every safety check ran", rehearseOnly ? 100 : 900);
  await moveAndClick(page, page.getByText("Why this meal?").first(), "Expand Why this meal?", rehearseOnly ? 200 : 2400);

  // Expand MCP tool trace
  const traceBtn = page.getByRole("button", { name: /MCP tool call/i }).first();
  if (await traceBtn.isVisible().catch(() => false)) {
    await moveAndClick(page, traceBtn, "Expand MCP Tool Trace", rehearseOnly ? 200 : 2200);
  }

  // Scene 3: Add to Cart & Live Budget Guard
  await setCaption(page, "04 · Live Cart", "Instant updates with real-time budget & dietary validation", rehearseOnly ? 100 : 700);
  await moveAndClick(page, page.getByRole("button", { name: "Add", exact: true }).first(), "Add Mysore Masala Dosa", rehearseOnly ? 200 : 1100);
  await moveAndClick(page, page.locator('button[aria-label^="Increase quantity"]').first(), "Increase Qty to 2", rehearseOnly ? 300 : 2100);

  // Scene 4: Order Preview & Two-Stage Confirmation Contract
  await setCaption(page, "05 · Safe Checkout", "Expiring version-bound confirmation ID prevents accidental orders", rehearseOnly ? 100 : 800);
  await moveAndClick(page, page.getByRole("button", { name: "Review Order Preview" }), "Review Order Preview", rehearseOnly ? 300 : 2600);
  await page.getByText("Confirm your order").waitFor({ state: "visible" });

  // Place Order -> Live SSE Tracking (wait long enough to watch PLACED -> ACCEPTED!)
  await moveAndClick(page, page.getByRole("button", { name: /Place Order/i }), "Place Order", rehearseOnly ? 300 : 1200);
  await page.getByText("Live Tracking").waitFor({ state: "visible" });
  await setCaption(page, "06 · Live SSE Tracking", "Persisted order lifecycle updates live — survives restarts", rehearseOnly ? 100 : 4800);
  await moveAndClick(page, page.getByRole("button", { name: "Done" }), "Close Tracking Modal", rehearseOnly ? 200 : 800);

  // Scene 5: Hinglish Support
  await setCaption(page, "07 · Hinglish", "Same strict backend guardrails for Romanised Hindi queries", rehearseOnly ? 100 : 600);
  await typeSlowly(page, composer, "Bhai kuch meetha 150 ke andar", "Hinglish Composer", rehearseOnly ? 0 : 32);
  await moveAndClick(page, page.getByRole("button", { name: "Send message" }), "Send Hinglish", rehearseOnly ? 400 : 2400);

  // Scene 6: Discover & Policy-Blocked Dishes
  await setCaption(page, "08 · Policy Engine", "Incompatible & allergen dishes are blocked right on the menu", rehearseOnly ? 100 : 700);
  await moveAndClick(page, page.getByRole("button", { name: "Discover" }), "Discover Tab", rehearseOnly ? 300 : 1500);
  await moveAndClick(page, page.getByRole("button", { name: /Sweet Corner 85/i }).first(), "Open Sweet Corner 85 Menu", rehearseOnly ? 300 : 2600);

  // Scroll smoothly to show blocked dishes if any
  const menuScroller = page.locator("main > div").first();
  await menuScroller.evaluate((el) => el.scrollTo({ top: 380, behavior: "smooth" }));
  if (!rehearseOnly) await page.waitForTimeout(1600);

  // Scene 7: Developers / MCP Server Guide
  await setCaption(page, "09 · Remote MCP", "All 8 required tools exposed at POST /mcp with Bearer auth", rehearseOnly ? 100 : 700);
  await moveAndClick(page, page.getByRole("button", { name: "MCP Docs" }), "MCP Docs Tab", rehearseOnly ? 300 : 2500);
  await page.locator("main > div").first().evaluate((el) => el.scrollTo({ top: 420, behavior: "smooth" }));
  if (!rehearseOnly) await page.waitForTimeout(1800);

  // Scene 8: Evaluation Dashboard (160/160 + Dataset Anomalies)
  await setCaption(page, "10 · Evaluations", "40 official intents + 120 independent cases — 0 violations", rehearseOnly ? 100 : 800);
  await moveAndClick(page, page.getByRole("button", { name: "Evaluations" }), "Evaluations Tab", rehearseOnly ? 300 : 2200);
  await page.getByText("160 / 160 passed").waitFor({ state: "visible" });
  await moveAndClick(page, page.getByText(/order 10 paneer biryanis/i).first(), "Expand OFF-05 Anomaly Case", rehearseOnly ? 200 : 2200);

  await setCaption(page, "", "", 200);
  if (!rehearseOnly) {
    await showTitleCard(page, {
      eyebrow: "Built for India AI Open 2026",
      title: `Ready to <span style="color:#059669">Order Safely</span>`,
      subtitle:
        "One shared TypeScript monorepo · Remote MCP Server · Version-bound PostgreSQL confirmations · Live SSE Tracking · Hinglish & Voice",
      chips: ["160 / 160 Eval Passed", "0 Safety Violations", "30 / 30 Automated Tests", "Playwright Verified"],
      durationMs: 3600,
    });
  }
}

(async () => {
  const server = spawn(
    "node",
    ["apps/server/dist/index.js"],
    {
      env: {
        ...process.env,
        PORT: String(PORT),
        DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://dhaanish@localhost:5432/twiggy_genie_dev",
        ORDER_STEP_INTERVAL_MS: "4000",
        LOG_LEVEL: "warn",
      },
      stdio: "inherit",
    },
  );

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

    await runDemo(page, REHEARSE);

    await context.close();
    if (!REHEARSE) {
      const vid = page.video();
      if (vid) {
        const src = await vid.path();
        fs.copyFileSync(src, FINAL_WEBM);
        console.log("Raw WebM saved:", FINAL_WEBM);
      }
    } else {
      console.log("REHEARSAL PASSED — all demo selectors verified!");
    }
  } finally {
    if (browser) await browser.close();
    server.kill("SIGTERM");
  }
})();

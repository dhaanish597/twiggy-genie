import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const SHOT_DIR = path.resolve("docs/screenshots");
fs.mkdirSync(SHOT_DIR, { recursive: true });

test.describe("Twiggy Genie End-to-End Browser Journeys", () => {
  test("Auth screen, Instant Demo, Chat recommendation, Cart, Preview, Order & Live Tracking + Screenshots", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    // 1. Auth screen
    await expect(page.getByText("Order food you can trust")).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, "01-auth-desktop.png"), fullPage: true });

    // 2. Public Evaluation Dashboard (unauthenticated judge access)
    await page.getByRole("button", { name: "Evaluations" }).first().click();
    await expect(page.getByText("Reliability & Evaluation Dashboard")).toBeVisible();
    await expect(page.getByText("160 / 160 passed")).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, "02-evaluations-dashboard.png"), fullPage: false });

    // 3. Public MCP Docs page
    await page.getByRole("button", { name: "MCP Docs" }).first().click();
    await expect(page.getByText("MCP Server & Developer Guide")).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, "03-developers-mcp.png"), fullPage: false });

    // 4. Launch isolated Demo Guest session
    await page.getByRole("button", { name: "Launch App" }).click();
    await page.getByRole("button", { name: /Try Instant Demo/i }).click();
    await expect(page.getByText("What are you craving today?")).toBeVisible();

    // 5. Ask Genie for spicy veg under 300, no peanuts
    const composer = page.getByPlaceholder("Ask Genie in English or Hinglish...");
    await composer.fill("Order something spicy under 300 that arrives in 30 minutes, no peanuts");
    await page.getByRole("button", { name: "Send message" }).click();

    await expect(page.getByText("Why this meal?").first()).toBeVisible({ timeout: 15_000 });
    // Expand "Why this meal?" to verify dynamic filter summary
    await page.getByText("Why this meal?").first().click();
    await expect(page.getByText("Restaurants checked").first()).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, "04-chat-explainable-desktop.png"), fullPage: false });

    // 6. Add dish to cart
    await page.getByRole("button", { name: "Add", exact: true }).first().click();
    await expect(page.getByRole("button", { name: "Review Order Preview" })).toBeVisible({ timeout: 10_000 });

    // 7. Increase quantity
    await page.locator('button[aria-label^="Increase quantity"]').first().click();
    await page.waitForTimeout(400);

    // 8. Open order preview modal
    await page.getByRole("button", { name: "Review Order Preview" }).click();
    await expect(page.getByText("Confirm your order")).toBeVisible();
    await expect(page.getByText("confirmation_id")).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOT_DIR, "05-checkout-confirmation.png"), fullPage: false });

    // 9. Place order explicitly -> opens Live SSE Tracking
    await page.getByRole("button", { name: /Place Order/i }).click();
    await expect(page.getByText("Live Tracking")).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOT_DIR, "06-live-tracking.png"), fullPage: false });

    // Close modal and check Discover view
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Discover" }).click();
    await expect(page.getByText(/Discover in Bengaluru/i)).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, "07-discover-desktop.png"), fullPage: false });

    // Multi-viewport responsive check (no horizontal overflow!)
    for (const vp of [
      { width: 1280, height: 800, name: "08-laptop-1280.png" },
      { width: 768, height: 1024, name: "09-tablet-768.png" },
      { width: 390, height: 844, name: "10-mobile-390.png" },
      { width: 360, height: 800, name: "11-mobile-360.png" },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(250);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
      );
      expect(hasOverflow, `Horizontal overflow at ${vp.width}px`).toBe(false);
      await page.screenshot({ path: path.join(SHOT_DIR, vp.name), fullPage: false });
    }
  });
});

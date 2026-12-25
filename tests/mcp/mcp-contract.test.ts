import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type http from "node:http";
import { createDatabase, type Database } from "@twiggy/database";
import { connectTwiggyMcpClient, REQUIRED_MCP_TOOLS } from "@twiggy/mcp";
import { createApp } from "../../apps/server/src/app.js";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://dhaanish@localhost:5432/twiggy_genie_test";

let server: http.Server;
let baseUrl: string;
let db: Database;
let closePool: () => Promise<void>;

beforeAll(async () => {
  const conn = createDatabase(TEST_DB_URL);
  db = conn.db;
  closePool = () => conn.pool.end();

  const app = createApp({
    db,
    getMcpLoopbackUrl: () => `${baseUrl}/mcp`,
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closePool();
});

describe("Remote Streamable HTTP MCP End-to-End Contract", () => {
  it("rejects unauthenticated requests to POST /mcp with 401", async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(401);
  });

  it("completes the full 11-step MCP ordering lifecycle via official SDK client", async () => {
    // 1. Create a fresh evaluation user via POST /api/eval/token
    const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
      }),
    });
    expect(tokenRes.status).toBe(201);
    const { token } = (await tokenRes.json()) as { token: string };
    expect(token).toBeTruthy();

    // 2. Initialize real Streamable HTTP MCP connection
    const mcp = await connectTwiggyMcpClient({
      mcpUrl: `${baseUrl}/mcp`,
      bearerToken: token,
      clientName: "vitest-mcp-contract",
    });

    try {
      // 3. List tools and verify all 8 required tools exist
      const names = await mcp.listToolNames();
      for (const tool of (await mcp.client.listTools()).tools) {
        expect(tool.outputSchema?.type, tool.name).toBe("object");
        expect(Object.keys(tool.outputSchema?.properties ?? {}).length).toBeGreaterThan(0);
      }
      for (const reqTool of REQUIRED_MCP_TOOLS) {
        expect(names).toContain(reqTool);
      }

      // 4. Search restaurants
      const search = await mcp.callToolJson<{
        restaurants: Array<{ id: string; is_open: boolean }>;
        top_dishes: Array<{ id: string; veg_type: string; allergens: string[] }>;
      }>("search_restaurants", { max_price: 300, max_eta_minutes: 30, min_spice: 3 });
      expect(search.ok).toBe(true);
      expect(search.data.top_dishes.length).toBeGreaterThan(0);
      const chosenDish = search.data.top_dishes[0]!;
      expect(chosenDish.veg_type).toBe("veg");
      expect(chosenDish.allergens).not.toContain("peanut");

      // 5. Fetch menu on official ID R001
      const menu = await mcp.callToolJson<{
        restaurant: { id: string };
        dishes: Array<{ id: string }>;
      }>("get_menu", { restaurant_id: "R001" });
      expect(menu.ok).toBe(true);
      expect(menu.data.restaurant.id).toBe("R001");
      expect("description" in menu.data.restaurant).toBe(false);
      expect(menu.data.dishes.some((d) => d.id === "D0001")).toBe(true);

      // 6. Add compatible dish (D0001)
      const added = await mcp.callToolJson<{ item_count: number; total_inr: number }>("add_to_cart", {
        dish_id: "D0001",
        quantity: 1,
      });
      expect(added.ok).toBe(true);
      expect(added.data.item_count).toBe(1);
      expect(added.data.total_inr).toBe(343);

      // Verify policy blocks incompatible dish (D0002 Chettinad Chicken)
      const badAdd = await mcp.callToolJson<{ error: { code: string } }>("add_to_cart", {
        dish_id: "D0002",
        quantity: 1,
      });
      expect(badAdd.ok).toBe(false);
      expect(badAdd.data.error.code).toBe("DIET_CONFLICT");

      // 7. View cart
      const cart = await mcp.callToolJson<{ item_count: number; subtotal_inr: number }>("view_cart");
      expect(cart.ok).toBe(true);
      expect(cart.data.item_count).toBe(1);
      expect(cart.data.subtotal_inr).toBe(343);

      // 8. Preview order -> generates confirmation_id
      const preview = await mcp.callToolJson<{ confirmation_id: string; total_inr: number }>("preview_order");
      expect(preview.ok).toBe(true);
      expect(preview.data.confirmation_id).toMatch(/^cfm_/);
      expect(preview.data.total_inr).toBe(343);

      // 9. Place confirmed order
      const placed = await mcp.callToolJson<{ order_id: string; status: string }>("place_order", {
        confirmation_id: preview.data.confirmation_id,
      });
      expect(placed.ok).toBe(true);
      expect(placed.data.status).toBe("PLACED");

      // 10. Track order
      const tracked = await mcp.callToolJson<{ order_id: string; status: string }>("track_order", {
        order_id: placed.data.order_id,
      });
      expect(tracked.ok).toBe(true);
      expect(tracked.data.order_id).toBe(placed.data.order_id);

      // 11. Cancel eligible order
      const cancelled = await mcp.callToolJson<{ order_id: string; status: string }>("cancel_order", {
        order_id: placed.data.order_id,
        reason: "MCP integration test cleanup",
      });
      expect(cancelled.ok).toBe(true);
      expect(cancelled.data.status).toBe("CANCELLED");
    } finally {
      await mcp.close();
    }
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { createDatabase } from "@twiggy/database";
import { runGenieTurn, type ConversationContextState } from "@twiggy/agent";
import type { AgentState } from "@twiggy/shared";
import { createApp } from "../../apps/server/src/app.js";

const conn = createDatabase(
  process.env.TEST_DATABASE_URL ?? "postgresql://dhaanish@localhost:5432/twiggy_genie_test",
);
let server: Server;
let baseUrl: string;
beforeAll(async () => {
  const app = createApp({ db: conn.db, getMcpLoopbackUrl: () => baseUrl + "/mcp" });
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      baseUrl = "http://127.0.0.1:" + (server.address() as { port: number }).port;
      resolve();
    });
  });
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await conn.pool.end();
});

async function shopper(city = "Bengaluru") {
  const profile = { city, diet: "veg" as const, allergens: ["peanut"], defaultBudgetInr: null };
  const response = await fetch(baseUrl + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  expect(response.status).toBe(201);
  const { token } = (await response.json()) as { token: string };
  let context: ConversationContextState = {};
  let currentState: AgentState = "UNDERSTANDING";
  return async (userMessage: string) => {
    const res = await runGenieTurn({
      userMessage,
      profile,
      currentState,
      context,
      history: [],
      forceDeterministic: true,
      bearerToken: token,
      mcpUrl: baseUrl + "/mcp",
    });
    context = res.nextContext;
    currentState = res.nextState;
    return res;
  };
}

describe("Deterministic agent through real Streamable HTTP MCP", () => {
  it("broadens an unavailable dish search in the same chat without losing the spoken budget", async () => {
    const turn = await shopper();
    const first = await turn("Shawarma under hundred rupees");
    expect(first.recommendedDishes).toHaveLength(0);
    expect(first.nextContext.activeConstraints).toMatchObject({query:"shawarma", explicitMaxBudgetInr:100});
    for (const message of ["Okay anything under hundred rupees", "Anything not just show anything Under hundred rupees is fine"]) {
      const result = await turn(message);
      expect(result.nextContext.activeConstraints?.query).toBeUndefined();
      expect(result.reply).not.toMatch(/shawarma/i);
      expect(result.recommendedDishes.length).toBeGreaterThan(0);
      for (const dish of result.recommendedDishes) {
        expect(dish.price).toBeLessThanOrEqual(100);
        expect(dish.veg_type).toBe("veg");
        expect(dish.allergens).not.toContain("peanut");
      }
    }
  });
  it("distinguishes an inherited price limit from unavailable fried rice in Chennai", async () => {
    const turn = await shopper("Chennai");
    await turn("Shawarma under hundred rupees");
    await turn("Anything under hundred rupees");
    const miss = await turn("I want a fried rice");
    expect(miss.reply).toContain("₹100");
    expect(miss.reply).toContain("₹184");
    expect(miss.reply).toContain("Urban Point 120");
    expect(miss.nextContext.activeConstraints?.explicitMaxBudgetInr).toBe(100);
    expect(miss.recommendedDishes).toHaveLength(0);
    const accepted = await turn(miss.quickReplies[0]!);
    expect(accepted.recommendedDishes).toContainEqual(expect.objectContaining({
      name: "Schezwan Fried Rice (Combo)", price: 184, restaurant_name: "Urban Point 120",
    }));
    expect(accepted.placedOrder).toBeNull();
  });
  it("interrupts consent, refreshes after approval plus edit, then places and tracks", async () => {
    const turn = await shopper();
    const list = await turn("Bhai spicy veg 800 ke andar, peanuts bilkul nahi chahiye");
    expect(list.recommendedDishes.length).toBeGreaterThan(0);
    expect((await turn("add the first one")).nextState).toBe("EDITING_CART");
    const first = await turn("preview");
    expect(first.nextState).toBe("AWAITING_CONFIRMATION");
    const edited = await turn("Yes but make it two");
    expect(edited.placedOrder).toBeNull();
    expect(edited.preview?.confirmation_id).not.toBe(first.preview?.confirmation_id);
    expect(edited.preview?.total_inr).toBe(2 * list.recommendedDishes[0]!.price);
    await turn("Don't place it yet");
    expect((await turn("yes")).nextState).toBe("CLARIFYING");
    await turn("preview order");
    const accepted = await turn("Haan order kar do");
    expect(accepted.nextState).toBe("ORDERED");
    expect((await turn("Mera order kahan hai?")).trackedOrder?.order_id).toBe(accepted.placedOrder?.order_id);
    expect((await turn("yes")).placedOrder).toBeNull();
  });
  it("requires two distinct high-value approvals", async () => {
    const turn = await shopper();
    await turn("Order 30 masala dosas");
    await turn("add the first one");
    expect((await turn("preview")).nextState).toBe("AWAITING_HIGH_VALUE_CONFIRMATION");
    const step = await turn("confirm");
    expect(step.placedOrder).toBeNull();
    expect(step.traces.map((t) => t.toolName)).toEqual(["acknowledge_high_value"]);
    expect((await turn("confirm")).placedOrder?.total_inr).toBeGreaterThan(2000);
  });
  it("guards empty edits, absent dishes and nonexistent restaurants", async () => {
    const turn = await shopper();
    expect((await turn("isko do kar do")).nextState).toBe("CLARIFYING");
    const unavailable = await turn("find me sushi under ₹300");
    expect(unavailable.recommendedDishes).toHaveLength(0);
    expect(unavailable.reply).toContain("sushi");
    expect((await turn("order from Spice House 7")).recommendedDishes).toHaveLength(0);
  });
  it("prevents restaurant name false positives and keeps hard filters", async () => {
    const turn = await shopper();
    const list = await turn("Dosa under ₹500 within 50 minutes");
    expect(list.recommendedDishes.length).toBeGreaterThan(0);
    for (const d of list.recommendedDishes) {
      expect(d.name).toMatch(/dosa/i);
      expect(d.eta_minutes).toBeLessThanOrEqual(50);
      expect(d.price).toBeLessThanOrEqual(500);
    }
    const next = await turn("show cheaper options");
    for (const d of next.recommendedDishes) {
      expect(d.name).toMatch(/dosa/i);
      expect(d.eta_minutes).toBeLessThanOrEqual(50);
      expect(d.price).toBeLessThan(list.recommendedDishes[0]!.price);
    }
  });
  it("returns verified combinations within party budget from one restaurant", async () => {
    const turn = await shopper();
    const plan = await turn("Plan dinner for four under ₹1,000");
    expect(plan.reply).toContain("One kitchen for 4");
    expect(new Set(plan.recommendedDishes.map((d) => d.restaurant_id)).size).toBe(1);
    expect(plan.recommendedDishes.every((d) => d.veg_type === "veg" && !d.allergens.includes("peanut"))).toBe(
      true,
    );
  });
});

it("preserves a later explicit cap at the server across a fresh conversation", async () => {
  const profile = {city:"Bengaluru",diet:"veg" as const,allergens:[],defaultBudgetInr:null};
  const res = await fetch(baseUrl+"/api/eval/token",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(profile)});
  const {token}=await res.json() as {token:string};
  const headers={"Content-Type":"application/json",Authorization:"Bearer "+token};
  const add=await fetch(baseUrl+"/api/cart/items",{method:"POST",headers,body:JSON.stringify({dish_id:"D0001",quantity:1})});
  expect(add.ok).toBe(true);
  const turn=await runGenieTurn({userMessage:"Actually keep the total under 200",profile,history:[],context:{},
    currentState:"UNDERSTANDING",forceDeterministic:true,bearerToken:token,mcpUrl:baseUrl+"/mcp"});
  expect(turn.traces.some(t=>t.toolName==="tighten_cart" && t.success)).toBe(true);
  const preview=await fetch(baseUrl+"/api/orders/preview",{method:"POST",headers,body:"{}"});
  expect((await preview.json() as {error:{code:string}}).error.code).toBe("BUDGET_EXCEEDED");
});

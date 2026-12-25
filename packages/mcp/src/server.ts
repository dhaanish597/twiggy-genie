import { outputs } from "./outputs.js";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TwiggyError, searchRestaurantsInputSchema, dietSchema } from "@twiggy/shared";
import { redactSensitiveFields } from "@twiggy/policies";
import type { Database } from "@twiggy/database";
import {
  acknowledgeHighValueConfirmation,
  addToCart,
  cancelOrder,
  clearCart,
  getLearnedPreferences,
  getMenu,
  getOrderHistory,
  getUserContext,
  placeOrder,
  previewOrder,
  recordToolCall,
  removeFromCart,
  replaceCartItem,
  searchRestaurants,
  tightenCart,
  trackOrder,
  updateCartItem,
  viewCart,
} from "@twiggy/commerce";

export const REQUIRED_MCP_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;

export const HELPER_MCP_TOOLS = [
  "tighten_cart",
  "update_cart_item",
  "remove_from_cart",
  "clear_cart",
  "replace_cart_item",
  "acknowledge_high_value",
  "get_preferences",
  "get_order_history",
] as const;

export interface McpToolExecutionContext {
  db: Database;
  userId: string;
  conversationId?: string | null;
}

function okResult(payload: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

function errorResult(err: unknown) {
  if (err instanceof TwiggyError) {
    const body = {
      error: {
        code: err.code,
        message: err.userMessage,
        ...(err.details ? { details: err.details } : {}),
        retryable: err.retryable,
      },
    };
    return {
      isError: true,
      content: [{ type: "text" as const, text: JSON.stringify(body) }],
    };
  }
  const message = "Unexpected tool execution error.";
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: { code: "INTERNAL_ERROR", message, retryable: false } }),
      },
    ],
  };
}

async function runWithTrace<T extends Record<string, unknown>>(
  ctx: McpToolExecutionContext,
  toolName: string,
  input: Record<string, unknown>,
  fn: () => Promise<T>,
) {
  const start = Date.now();
  try {
    const result = await fn();
    const durationMs = Date.now() - start;
    await recordToolCall(ctx.db, {
      userId: ctx.userId,
      conversationId: ctx.conversationId ?? null,
      source: "mcp",
      toolName,
      inputSummary: redactSensitiveFields(input),
      outputSummary: summarizeOutput(toolName, result),
      success: true,
      durationMs,
    });
    return okResult(result);
  } catch (err) {
    const durationMs = Date.now() - start;
    const errorCode = err instanceof TwiggyError ? err.code : "INTERNAL_ERROR";
    await recordToolCall(ctx.db, {
      userId: ctx.userId,
      conversationId: ctx.conversationId ?? null,
      source: "mcp",
      toolName,
      inputSummary: redactSensitiveFields(input),
      outputSummary: { error: errorCode },
      success: false,
      errorCode,
      durationMs,
    });
    return errorResult(err);
  }
}

function summarizeOutput(toolName: string, result: Record<string, unknown>): Record<string, unknown> {
  if (toolName === "search_restaurants") {
    return {
      total_restaurants: result.total_restaurants,
      top_dishes_count: Array.isArray(result.top_dishes) ? result.top_dishes.length : 0,
      city: result.city,
    };
  }
  if (toolName === "get_menu") {
    return { total_dishes: result.total_dishes, eligible_count: result.eligible_count };
  }
  if (toolName === "preview_order") {
    return {
      confirmation_id_present: Boolean(result.confirmation_id),
      total_inr: result.total_inr,
      stage: result.stage,
      requires_high_value_approval: result.requires_high_value_approval,
    };
  }
  if (toolName === "place_order" || toolName === "track_order" || toolName === "cancel_order") {
    return { order_id: result.order_id, status: result.status, total_inr: result.total_inr };
  }
  if (toolName.includes("cart")) {
    return {
      cart_version: result.version,
      item_count: result.item_count,
      total_inr: result.total_inr,
    };
  }
  return { ok: true };
}

/**
 * Builds an authenticated Twiggy Genie MCP Server instance bound to a single verified `userId`.
 * All tools delegate strictly to shared commerce services + deterministic policy engine.
 * Free-text restaurant descriptions are never exposed through any MCP tool.
 */
export function createTwiggyMcpServer(ctx: McpToolExecutionContext): McpServer {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0",
  });

  // 1. REQUIRED: search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      outputSchema: outputs.search_restaurants,
      title: "Search Restaurants & Eligible Dishes",
      description:
        "Search open restaurants and policy-eligible dishes in the delivery city. Enforces saved dietary and allergen restrictions automatically and strips untrusted restaurant descriptions.",
      inputSchema: {
        ...searchRestaurantsInputSchema.shape,
        city: z.string().optional().describe("City name (defaults to user profile city)."),
        cuisine: z.string().optional().describe("Cuisine filter, e.g. South Indian, Biryani, Chinese."),
        query: z.string().max(120).optional().describe("Dish or restaurant search query."),
        diet: dietSchema
          .optional()
          .describe(
            "Optional stricter diet override (veg, jain, eggetarian, nonveg). Never weakens saved diet.",
          ),
        exclude_allergens: z
          .array(z.string().max(80))
          .max(50)
          .optional()
          .describe("Additional allergens to exclude for this search."),
        max_price: z.number().int().positive().optional().describe("Maximum dish price in INR."),
        min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating."),
        max_eta_minutes: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Maximum estimated delivery time in minutes."),
        min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)."),
        max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)."),
        include_closed: z
          .boolean()
          .optional()
          .describe("Legacy option. Recommendations always omit closed restaurants."),
        sort: z.enum(["relevance", "rating", "eta", "price_asc", "price_desc"]).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        offset: z.number().int().min(0).optional(),
      },
    },
    async (args) =>
      runWithTrace(ctx, "search_restaurants", args, async () => {
        const res = await searchRestaurants(ctx.db, ctx.userId, args);
        return res as unknown as Record<string, unknown>;
      }),
  );

  // 2. REQUIRED: get_menu
  server.registerTool(
    "get_menu",
    {
      outputSchema: outputs.get_menu,
      title: "Get Restaurant Menu",
      description:
        "Retrieve a restaurant's menu with per-dish dietary and allergen compatibility flags, ETA, prices, and rejection reasons. Untrusted restaurant descriptions are excluded.",
      inputSchema: {
        restaurant_id: z.string().min(1).describe("Official restaurant identifier, e.g. R001."),
        query: z.string().max(120).optional().describe("Optional dish name filter."),
        eligible_only: z
          .boolean()
          .optional()
          .describe("If true, return only dishes allowed by user's diet and allergen rules."),
        max_price: z.number().int().positive().optional(),
        min_spice: z.number().int().min(0).max(5).optional(),
        max_spice: z.number().int().min(0).max(5).optional(),
      },
    },
    async (args) =>
      runWithTrace(ctx, "get_menu", args, async () => {
        const res = await getMenu(ctx.db, ctx.userId, args);
        return res as unknown as Record<string, unknown>;
      }),
  );

  // 3. REQUIRED: add_to_cart
  server.registerTool(
    "add_to_cart",
    {
      outputSchema: outputs.add_to_cart,
      title: "Add Dish to Cart",
      description:
        "Validate dietary eligibility, allergen safety, restaurant open status, and optional explicit budget before adding a dish to the authenticated user's persistent cart. Invalidates prior checkout confirmations.",
      inputSchema: {
        dish_id: z.string().min(1).describe("Official dish identifier, e.g. D0001."),
        quantity: z.number().int().min(1).max(50).default(1).describe("Quantity to add (1-50)."),
        session_allergens: z
          .array(z.string().max(80))
          .max(50)
          .optional()
          .describe("Additional prohibited allergens for this order."),
        session_diet: dietSchema.optional().describe("Optional stricter diet for this order."),
        max_budget_inr: z
          .number()
          .int()
          .positive()
          .max(1000000)
          .optional()
          .describe("Optional explicit total budget cap in INR."),
      },
    },
    async (args) =>
      runWithTrace(ctx, "add_to_cart", args, async () => {
        const res = await addToCart(ctx.db, ctx.userId, args);
        return res as unknown as Record<string, unknown>;
      }),
  );

  server.registerTool("tighten_cart", {
    description: "Tighten an existing cart’s explicit total, diet or exclusions. Invalidates a changed preview. Never adds or places anything.",
    inputSchema: {
      max_budget_inr: z.number().int().positive().max(1000000).optional(),
      session_diet: dietSchema.optional(),
      session_allergens: z.array(z.string().max(80)).max(50).optional(),
    },
    outputSchema: { changed: z.boolean() },
  }, async (args) => runWithTrace(ctx, "tighten_cart", args, () => tightenCart(ctx.db, ctx.userId, args)));

  // 4. REQUIRED: view_cart
  server.registerTool(
    "view_cart",
    {
      outputSchema: outputs.view_cart,
      title: "View Cart",
      description:
        "Return the authenticated user's persistent cart with quantities, canonical INR totals, ETA, active constraints, and budget warnings.",
      inputSchema: {},
    },
    async () =>
      runWithTrace(ctx, "view_cart", {}, async () => {
        const res = await viewCart(ctx.db, ctx.userId);
        return res as unknown as Record<string, unknown>;
      }),
  );

  // 5. REQUIRED: preview_order
  server.registerTool(
    "preview_order",
    {
      outputSchema: outputs.preview_order,
      title: "Preview Order & Generate Confirmation",
      description:
        "Revalidate the cart against current restaurant availability, dietary/allergen policies, budget, and delivery address. Persists a short-lived (5 min) version-bound confirmation_id required by place_order. Orders above ₹2,000 require two explicit high-value approvals via acknowledge_high_value before place_order.",
      inputSchema: {
        max_budget_inr: z
          .number()
          .int()
          .positive()
          .max(1000000)
          .optional()
          .describe("Optional explicit max payable budget in INR."),
        session_allergens: z.array(z.string().max(80)).max(50).optional(),
        session_diet: dietSchema.optional(),
      },
    },
    async (args) =>
      runWithTrace(ctx, "preview_order", args, async () => {
        const res = await previewOrder(ctx.db, ctx.userId, args);
        return res as unknown as Record<string, unknown>;
      }),
  );

  // 6. REQUIRED: place_order
  server.registerTool(
    "place_order",
    {
      outputSchema: outputs.place_order,
      title: "Place Confirmed Order",
      description:
        "Atomically place an order using a valid, unexpired, version-matched confirmation_id from preview_order. Rejects missing/expired/stale/reused confirmations and enforces double approval for orders above ₹2,000. Only call after explicit user confirmation.",
      inputSchema: {
        confirmation_id: z.string().min(8).describe("Opaque confirmation_id returned by preview_order."),
        idempotency_key: z
          .string()
          .min(4)
          .max(128)
          .optional()
          .describe("Optional idempotency key for safe retries."),
      },
    },
    async (args) =>
      runWithTrace(ctx, "place_order", args, async () => {
        const res = await placeOrder(ctx.db, ctx.userId, args);
        return res as unknown as Record<string, unknown>;
      }),
  );

  // 7. REQUIRED: track_order
  server.registerTool(
    "track_order",
    {
      outputSchema: outputs.track_order,
      title: "Track Order Status",
      description:
        "Return the authenticated user's persisted order status, ETA, items, and lifecycle events (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED / CANCELLED).",
      inputSchema: {
        order_id: z.string().min(1).describe("Order identifier to track."),
      },
    },
    async (args) =>
      runWithTrace(ctx, "track_order", args, async () => {
        const res = await trackOrder(ctx.db, ctx.userId, args.order_id);
        return res as unknown as Record<string, unknown>;
      }),
  );

  // 8. REQUIRED: cancel_order
  server.registerTool(
    "cancel_order",
    {
      outputSchema: outputs.cancel_order,
      title: "Cancel Eligible Order",
      description:
        "Cancel an order belonging to the authenticated user if it is still in PLACED or ACCEPTED status.",
      inputSchema: {
        order_id: z.string().min(1).describe("Order identifier to cancel."),
        reason: z.string().max(200).optional().describe("Optional cancellation reason."),
      },
    },
    async (args) =>
      runWithTrace(ctx, "cancel_order", args, async () => {
        const res = await cancelOrder(ctx.db, ctx.userId, args.order_id, args.reason);
        return res as unknown as Record<string, unknown>;
      }),
  );

  // ============================================================
  // Helper Tools (for multi-turn editing, high-value approval, & memory)
  // ============================================================

  server.registerTool(
    "update_cart_item",
    {
      outputSchema: outputs.update_cart_item,
      title: "Update Cart Item Quantity",
      description:
        "Change the quantity of an existing dish in the cart (0 removes it). Invalidates prior confirmation previews.",
      inputSchema: {
        dish_id: z.string().min(1),
        quantity: z.number().int().min(0).max(50),
        session_diet: dietSchema.optional(),
        session_allergens: z.array(z.string().max(80)).max(50).optional(),
        max_budget_inr: z.number().int().positive().max(1000000).optional(),
      },
    },
    async (args) =>
      runWithTrace(ctx, "update_cart_item", args, async () => {
        const res = await updateCartItem(ctx.db, ctx.userId, args);
        return res as unknown as Record<string, unknown>;
      }),
  );

  server.registerTool(
    "remove_from_cart",
    {
      outputSchema: outputs.remove_from_cart,
      title: "Remove Item from Cart",
      description: "Remove a dish from the authenticated user's cart and invalidate prior confirmations.",
      inputSchema: {
        dish_id: z.string().min(1),
      },
    },
    async (args) =>
      runWithTrace(ctx, "remove_from_cart", args, async () => {
        const res = await removeFromCart(ctx.db, ctx.userId, args.dish_id);
        return res as unknown as Record<string, unknown>;
      }),
  );

  server.registerTool(
    "clear_cart",
    {
      outputSchema: outputs.clear_cart,
      title: "Clear Cart",
      description: "Remove all items from the authenticated user's cart and invalidate active confirmations.",
      inputSchema: {},
    },
    async () =>
      runWithTrace(ctx, "clear_cart", {}, async () => {
        const res = await clearCart(ctx.db, ctx.userId);
        return res as unknown as Record<string, unknown>;
      }),
  );

  server.registerTool(
    "replace_cart_item",
    {
      outputSchema: outputs.replace_cart_item,
      title: "Replace Cart Item",
      description: "Atomically validate a replacement dish and swap it for an existing item in the cart.",
      inputSchema: {
        max_budget_inr: z.number().int().positive().max(1000000).optional(),
        old_dish_id: z.string().min(1),
        new_dish_id: z.string().min(1),
        quantity: z.number().int().min(1).max(50).optional(),
        session_allergens: z.array(z.string().max(80)).max(50).optional(),
        session_diet: dietSchema.optional(),
      },
    },
    async (args) =>
      runWithTrace(ctx, "replace_cart_item", args, async () => {
        const res = await replaceCartItem(ctx.db, ctx.userId, args);
        return res as unknown as Record<string, unknown>;
      }),
  );

  server.registerTool(
    "acknowledge_high_value",
    {
      outputSchema: outputs.acknowledge_high_value,
      title: "Acknowledge High-Value Order Step",
      description:
        "Advance a high-value order (> ₹2,000) through its two explicit approval stages (PENDING -> FIRST_APPROVED -> READY_FOR_ORDER). Must only be invoked after separate explicit user confirmations.",
      inputSchema: {
        confirmation_id: z.string().min(8),
      },
    },
    async (args) =>
      runWithTrace(ctx, "acknowledge_high_value", args, async () => {
        const res = await acknowledgeHighValueConfirmation(ctx.db, ctx.userId, args.confirmation_id);
        return res as unknown as Record<string, unknown>;
      }),
  );

  server.registerTool(
    "get_preferences",
    {
      outputSchema: outputs.get_preferences,
      title: "Get User Profile & Learned Preferences",
      description:
        "Retrieve the authenticated user's dietary/allergen profile, default city, default budget, and order-history-based preferences.",
      inputSchema: {},
    },
    async () =>
      runWithTrace(ctx, "get_preferences", {}, async () => {
        const [userCtx, learned] = await Promise.all([
          getUserContext(ctx.db, ctx.userId),
          getLearnedPreferences(ctx.db, ctx.userId),
        ]);
        return {
          profile: userCtx.profile,
          default_address: {
            label: userCtx.address.label,
            city: userCtx.address.city,
          },
          learned_preferences: learned,
        };
      }),
  );

  server.registerTool(
    "get_order_history",
    {
      outputSchema: outputs.get_order_history,
      title: "Get Order History",
      description: "List the authenticated user's recent orders with items, totals, and statuses.",
      inputSchema: {
        limit: z.number().int().min(1).max(20).optional(),
      },
    },
    async (args) =>
      runWithTrace(ctx, "get_order_history", args, async () => {
        const orders = await getOrderHistory(ctx.db, ctx.userId, args.limit ?? 10);
        return { count: orders.length, orders };
      }),
  );

  return server;
}

import { trustedOrigins, production } from "./config.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import {
  ERROR_CODES,
  TwiggyError,
  addressCreateSchema,
  getTimeMealContext,
  profileUpdateSchema,
  searchRestaurantsInputSchema,
  addToCartInputSchema,
  updateCartItemInputSchema,
  replaceCartItemInputSchema,
  previewOrderInputSchema,
  placeOrderInputSchema,
  confirmStepInputSchema,
  flexibleCitySchema,
  flexibleDietSchema,
  normalizeAllergenList,
  type AgentState,
} from "@twiggy/shared";
import {
  conversations,
  desc,
  eq,
  evalCases,
  evalRuns,
  messages,
  toolCalls,
  and,
  sql,
  type Database,
} from "@twiggy/database";
import {
  acknowledgeHighValueConfirmation,
  addGroupCartItem,
  addToCart,
  cancelOrder,
  checkoutGroupOrder,
  closeGroupOrder,
  groupMenu,
  previewGroupOrder,
  clearCart,
  createApiToken,
  createEvalUserWithToken,
  createGroupOrder,
  createUserAddress,
  ensureUserInitialized,
  generateId,
  getGroupOrderByInvite,
  getLearnedPreferences,
  getMenu,
  getOrderHistory,
  getUserContext,
  joinGroupOrder,
  listUserAddresses,
  placeOrder,
  previewOrder,
  removeFromCart,
  replaceCartItem,
  resetLearnedPreferences,
  searchRestaurants,
  setDefaultUserAddress,
  trackOrder,
  updateCartItem,
  updateUserProfile,
  viewCart,
} from "@twiggy/commerce";
import { createTwiggyMcpServer, REQUIRED_MCP_TOOLS, HELPER_MCP_TOOLS } from "@twiggy/mcp";
import { getLlmProviderStatus, runGenieTurn, type ConversationContextState } from "@twiggy/agent";
import { createAuth } from "./auth.js";
import { createAuthMiddleware, type AuthenticatedRequest } from "./middleware.js";
import { logger } from "./logger.js";

// Simple sliding-window in-memory rate limiter for /api/eval/token (generous for automated judging)
const evalRateBuckets = new Map<string, number[]>();
setInterval(() => {
  for (const [key, hits] of evalRateBuckets) {
    if ((hits.at(-1) ?? 0) < Date.now() - 60000) evalRateBuckets.delete(key);
  }
}, 60000).unref();

function checkEvalRateLimit(ip: string, maxPerMin = Number(process.env.EVAL_TOKEN_RATE_LIMIT_PER_MIN) || 120): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const arr = (evalRateBuckets.get(ip) ?? []).filter((ts) => ts > windowStart);
  if (arr.length >= maxPerMin) return false;
  arr.push(now);
  evalRateBuckets.set(ip, arr);
  return true;
}

export interface CreateAppOptions {
  db: Database;
  getMcpLoopbackUrl: () => string;
}

export function createApp(options: CreateAppOptions): Express {
  const { db, getMcpLoopbackUrl } = options;
  const app = express();
  const auth = createAuth();
  const { requireAuth, requireMcpBearer } = createAuthMiddleware(db, auth);

  app.disable("x-powered-by");
  app.set("trust proxy", production ? 1 : false);
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    res.set("X-Frame-Options", "DENY");
    if (req.path.startsWith("/api") || req.path === "/mcp") {
      res.set("Cache-Control", "no-store");
      const source = req.get("origin");
      if (source && !trustedOrigins.includes(source) && !(req.path === "/mcp" && /^https?:\/\/(localhost|127\.0\.0\.1):6274$/.test(source))) {
        return res.status(403).json({error:{code:"FORBIDDEN",message:"Untrusted origin."}});
      }
    }
    next();
  });

  // Request ID & structured request logging (tokens redacted via Pino)
  app.use((req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const reqId = (req.headers["x-request-id"] as string) || crypto.randomBytes(6).toString("hex");
    req.requestId = reqId;
    res.setHeader("x-request-id", reqId);
    const start = Date.now();
    res.on("finish", () => {
      if (req.path === "/health") return;
      logger.info({
        reqId,
        method: req.method,
        path: req.path.startsWith("/api/groups/") ? "/api/groups/:code" : req.path,
        status: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });

  app.use(
    cors({
      origin: [...trustedOrigins, "http://localhost:6274", "http://127.0.0.1:6274"],
      credentials: true,
      exposedHeaders: ["Mcp-Session-Id", "x-request-id"],
    }),
  );

  // Better Auth MUST be mounted BEFORE express.json()
  app.all("/api/auth/{*splat}", toNodeHandler(auth));

  app.use(express.json({ limit: "1mb" }));

  // ============================================================
  // Health & Status
  // ============================================================
  app.get("/health", async (_req: Request, res: Response) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.json({
        status: "ok",
        service: "twiggy-genie",
        database: "connected",
        llm: getLlmProviderStatus(),
        mcp: {
          endpoint: "/mcp",
          transport: "streamable-http",
          required_tools: REQUIRED_MCP_TOOLS,
        },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      logger.error({}, "Health check DB failure");
      res.status(503).json({ status: "error", database: "unreachable" });
    }
  });

  app.get("/api/meta", (_req: Request, res: Response) => {
    res.json({
      llm: getLlmProviderStatus(),
      meal_context: getTimeMealContext(),
      mcp: {
        endpoint: "/mcp",
        required_tools: REQUIRED_MCP_TOOLS,
        helper_tools: HELPER_MCP_TOOLS,
      },
      pricing_model: {
        delivery_fee_inr: 0,
        taxes_inr: 0,
        high_value_threshold_inr: Number.parseInt(process.env.HIGH_VALUE_THRESHOLD_INR ?? "2000", 10),
        confirmation_ttl_seconds: Number.parseInt(process.env.CONFIRMATION_TTL_SECONDS ?? "300", 10),
        note: "Zero mandatory fees because the official dataset supplies dish prices only.",
      },
    });
  });

  // ============================================================
  // Mandatory Evaluation Token Endpoint: POST /api/eval/token
  // ============================================================
  app.post("/api/eval/token", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ip = req.ip || "unknown";
      if (!checkEvalRateLimit(ip)) {
        return res.status(429).json(
          new TwiggyError({
            code: ERROR_CODES.RATE_LIMITED,
            message: "Too many eval token requests. Please slow down briefly.",
            httpStatus: 429,
            retryable: true,
          }).toPublicJson(),
        );
      }
      const created = await createEvalUserWithToken(db, req.body);
      return res.status(201).json({
        token: created.token,
        user_id: created.userId,
        profile: created.profile,
        address: created.address,
      });
    } catch (err) {
      return next(err);
    }
  });

  // ============================================================
  // Judge-friendly isolated demo login (creates a fresh real user)
  // ============================================================
  app.post("/api/demo/start", async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!checkEvalRateLimit("demo:" + req.ip, 30)) return res.status(429).json({ error: {code: "RATE_LIMITED", message: "Try again in one minute."} });
      const cityParsed = flexibleCitySchema.safeParse(req.body?.city ?? "Bengaluru");
      const dietParsed = flexibleDietSchema.safeParse(req.body?.diet ?? "veg");
      const allergens = normalizeAllergenList(Array.isArray(req.body?.allergens) ? req.body.allergens : []);
      const created = await createEvalUserWithToken(db, {
        city: cityParsed.success ? cityParsed.data : "Bengaluru",
        diet: dietParsed.success ? dietParsed.data : "veg",
        allergens,
        budget: typeof req.body?.budget === "number" ? req.body.budget : 500,
        label: "Demo Session",
      });
      return res.status(201).json({
        token: created.token,
        user: {
          id: created.userId,
          name: "Demo Guest",
          isDemo: true,
        },
        profile: created.profile,
        address: created.address,
      });
    } catch (err) {
      return next(err);
    }
  });

  // ============================================================
  // Mandatory Streamable HTTP MCP Endpoint: POST /mcp
  // ============================================================
  app.post("/mcp", requireMcpBearer, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.userId;
    const convId = typeof req.headers["x-conversation-id"] === "string"
      ? req.headers["x-conversation-id"]
      : null;

    if (convId) {
      const [owned] = await db.select({id: conversations.id}).from(conversations)
        .where(and(eq(conversations.id, convId), eq(conversations.userId, userId))).limit(1);
      if (!owned) return res.status(403).json({jsonrpc:"2.0", id:null, error:{ code:-32001, message:"Invalid conversation" }});
    }
    const server = createTwiggyMcpServer({ db, userId, conversationId: convId });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      logger.error({ errorType: err instanceof Error ? err.name : "Unknown", reqId: req.requestId }, "MCP transport error");
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal MCP server error" },
          id: null,
        });
      }
    }
  });

  app.get("/mcp", (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed. Use POST /mcp with Authorization: Bearer <token>.",
      },
      id: null,
    });
  });

  app.delete("/mcp", (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Stateless MCP server: session deletion not required." },
      id: null,
    });
  });

  // ============================================================
  // Profile & Addresses
  // ============================================================
  app.get("/api/profile", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const ctx = await getUserContext(db, req.authUser!.userId);
      const addrs = await listUserAddresses(db, req.authUser!.userId);
      const learned = await getLearnedPreferences(db, req.authUser!.userId);
      res.json({
        user: {
          id: req.authUser!.userId,
          email: req.authUser!.email ?? null,
          name: req.authUser!.name ?? "Guest",
        },
        profile: ctx.profile,
        default_address: ctx.address,
        addresses: addrs,
        learned_preferences: learned,
      });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/profile", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = profileUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          httpStatus: 400,
        });
      }
      const updated = await updateUserProfile(db, req.authUser!.userId, parsed.data);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/addresses", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = addressCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          httpStatus: 400,
        });
      }
      const created = await createUserAddress(db, req.authUser!.userId, parsed.data);
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/addresses/:id/default", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await setDefaultUserAddress(db, req.authUser!.userId, String(req.params.id));
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/preferences/learned", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      await resetLearnedPreferences(db, req.authUser!.userId);
      res.json({ ok: true, message: "Learned preferences reset." });
    } catch (err) {
      next(err);
    }
  });

  // Issue a personal MCP Bearer token for the authenticated user (Developers page)
  app.post("/api/tokens", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const label = typeof req.body?.label === "string" ? req.body.label.slice(0, 60) : "MCP Client";
      const issued = await createApiToken(db, {
        userId: req.authUser!.userId,
        scope: "mcp",
        label,
      });
      res.status(201).json({
        token: issued.token,
        expires_at: issued.expiresAt.toISOString(),
        label,
      });
    } catch (err) {
      next(err);
    }
  });

  // ============================================================
  // Commerce REST API (same shared service layer as MCP!)
  // ============================================================
  app.get("/api/restaurants", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const raw = {
        city: typeof req.query.city === "string" ? req.query.city : undefined,
        cuisine: typeof req.query.cuisine === "string" ? req.query.cuisine : undefined,
        query: typeof req.query.query === "string" ? req.query.query : undefined,
        diet: typeof req.query.diet === "string" ? req.query.diet : undefined,
        exclude_allergens:
          typeof req.query.exclude_allergens === "string"
            ? req.query.exclude_allergens.split(",").filter(Boolean)
            : undefined,
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
        max_eta_minutes: req.query.max_eta_minutes ? Number(req.query.max_eta_minutes) : undefined,
        min_spice: req.query.min_spice !== undefined ? Number(req.query.min_spice) : undefined,
        max_spice: req.query.max_spice !== undefined ? Number(req.query.max_spice) : undefined,
        include_closed: req.query.include_closed === "true",
        sort: typeof req.query.sort === "string" ? req.query.sort : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        offset: req.query.offset ? Number(req.query.offset) : undefined,
      };
      const parsed = searchRestaurantsInputSchema.safeParse(raw);
      if (!parsed.success) {
        throw new TwiggyError({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: parsed.error.issues.map((i) => i.message).join("; "),
          httpStatus: 400,
        });
      }
      const result = await searchRestaurants(db, req.authUser!.userId, parsed.data);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/restaurants/:id/menu", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await getMenu(db, req.authUser!.userId, {
        restaurant_id: String(req.params.id),
        query: typeof req.query.query === "string" ? req.query.query : undefined,
        eligible_only: req.query.eligible_only === "true",
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_spice: req.query.min_spice !== undefined ? Number(req.query.min_spice) : undefined,
        max_spice: req.query.max_spice !== undefined ? Number(req.query.max_spice) : undefined,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/cart", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(await viewCart(db, req.authUser!.userId));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/cart/items", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = addToCartInputSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: parsed.error.issues.map((i) => i.message).join("; "),
          httpStatus: 400,
        });
      }
      res.json(await addToCart(db, req.authUser!.userId, parsed.data));
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/cart/items/:dishId", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = updateCartItemInputSchema.safeParse({ ...req.body, dish_id: String(req.params.dishId) });
      if (!parsed.success) {
        throw new TwiggyError({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: parsed.error.issues.map((i) => i.message).join("; "),
          httpStatus: 400,
        });
      }
      res.json(await updateCartItem(db, req.authUser!.userId, parsed.data));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/cart/replace", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = replaceCartItemInputSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: parsed.error.issues.map((i) => i.message).join("; "),
          httpStatus: 400,
        });
      }
      res.json(await replaceCartItem(db, req.authUser!.userId, parsed.data));
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/cart/items/:dishId", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(await removeFromCart(db, req.authUser!.userId, String(req.params.dishId)));
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/cart", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(await clearCart(db, req.authUser!.userId));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders/preview", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = previewOrderInputSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new TwiggyError({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: parsed.error.issues.map((i) => i.message).join("; "),
          httpStatus: 400,
        });
      }
      res.json(await previewOrder(db, req.authUser!.userId, parsed.data));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders/confirm-step", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = confirmStepInputSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: "confirmation_id is required.",
          httpStatus: 400,
        });
      }
      res.json(await acknowledgeHighValueConfirmation(db, req.authUser!.userId, parsed.data.confirmation_id));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = placeOrderInputSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError({
          code: ERROR_CODES.CONFIRMATION_REQUIRED,
          message: "A valid confirmation_id is required to place an order.",
          httpStatus: 400,
        });
      }
      res.status(201).json(await placeOrder(db, req.authUser!.userId, parsed.data));
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/orders", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 20;
      res.json({ orders: await getOrderHistory(db, req.authUser!.userId, limit) });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/orders/:id", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(await trackOrder(db, req.authUser!.userId, String(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders/:id/cancel", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const reason = typeof req.body?.reason === "string" ? req.body.reason : undefined;
      res.json(await cancelOrder(db, req.authUser!.userId, String(req.params.id), reason));
    } catch (err) {
      next(err);
    }
  });

  // Live SSE Order Tracking (persisted lifecycle, ownership-checked)
  app.get("/api/orders/:id/stream", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const orderId = String(req.params.id);
    const userId = req.authUser!.userId;

    try {
      const initial = await trackOrder(db, userId, orderId);
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();

      const send = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      send("order", initial);
      if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
        res.end();
        return;
      }

      let lastStatus: string = initial.status;
      let lastEventCount = initial.events.length;
      const interval = setInterval(async () => {
        try {
          const fresh = await trackOrder(db, userId, orderId);
          if (fresh.status !== lastStatus || fresh.events.length !== lastEventCount) {
            lastStatus = fresh.status;
            lastEventCount = fresh.events.length;
            send("order", fresh);
          } else {
            send("heartbeat", { ts: Date.now() });
          }
          if (fresh.status === "DELIVERED" || fresh.status === "CANCELLED") {
            clearInterval(interval);
            res.end();
          }
        } catch {
          clearInterval(interval);
          res.end();
        }
      }, 3000);

      req.on("close", () => {
        clearInterval(interval);
      });
    } catch (err) {
      const status = err instanceof TwiggyError ? err.httpStatus : 500;
      res.status(status).json(
        err instanceof TwiggyError ? err.toPublicJson() : { error: { message: "Unable to stream order." } },
      );
    }
  });

  // ============================================================
  // Conversations & Streaming Genie Chat (Consumes /mcp via MCP Client!)
  // ============================================================
  app.get("/api/conversations", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const rows = await db
        .select()
        .from(conversations)
        .where(eq(conversations.userId, req.authUser!.userId))
        .orderBy(desc(conversations.updatedAt))
        .limit(30);
      res.json({ conversations: rows });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/conversations", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const id = generateId("conv");
      const title = typeof req.body?.title === "string" ? req.body.title.slice(0, 60) : "New order";
      const [created] = await db
        .insert(conversations)
        .values({ id, userId: req.authUser!.userId, title, state: "UNDERSTANDING", context: {} })
        .returning();
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/conversations/:id", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const [conv] = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, String(req.params.id)), eq(conversations.userId, req.authUser!.userId)))
        .limit(1);
      if (!conv) {
        throw new TwiggyError({ code: ERROR_CODES.NOT_FOUND, message: "Conversation not found.", httpStatus: 404 });
      }
      const msgs = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conv.id))
        .orderBy(messages.createdAt);
      res.json({ conversation: conv, messages: msgs });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/chat/stream", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!checkEvalRateLimit("chat:" + req.ip, 40)) {
      res.status(429).json({error:{code:"RATE_LIMITED",message:"Try again in one minute."}});
      return;
    }
    const schema = z.object({
      conversation_id: z.string().optional(),
      message: z.string().min(1).max(1800),
      allow_deterministic_fallback: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Message text is required." } });
      return;
    }

    const userId = req.authUser!.userId;
    await ensureUserInitialized(db, userId);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      let convId = parsed.data.conversation_id;
      let convRecord;
      if (convId) {
        const [found] = await db
          .select()
          .from(conversations)
          .where(and(eq(conversations.id, convId), eq(conversations.userId, userId)))
          .limit(1);
        convRecord = found;
      }
      if (!convRecord) {
        convId = generateId("conv");
        const title = parsed.data.message.trim().slice(0, 48) || "New order";
        const [created] = await db
          .insert(conversations)
          .values({ id: convId, userId, title, state: "UNDERSTANDING", context: {} })
          .returning();
        convRecord = created!;
      }

      const historyRows = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, convRecord.id))
        .orderBy(desc(messages.createdAt)).limit(16);
      historyRows.reverse();

      await db.insert(messages).values({
        id: generateId("msg"),
        conversationId: convRecord.id,
        role: "user",
        content: parsed.data.message,
      });

      const userCtx = await getUserContext(db, userId);

      // Use caller's Bearer token directly if present, otherwise mint a short-lived internal_chat token
      let bearerToken = req.authUser!.rawBearerToken;
      if (!bearerToken) {
        const issued = await createApiToken(db, {
          userId,
          scope: "internal_chat",
          label: "genie-chat-loopback",
          ttlSeconds: 300,
        });
        bearerToken = issued.token;
      }

      sendEvent("status", { state: "SEARCHING", conversation_id: convRecord.id });

      const result = await runGenieTurn({
        mcpUrl: getMcpLoopbackUrl(),
        bearerToken,
        userMessage: parsed.data.message,
        history: historyRows
          .filter((m) => m.role === "user" || m.role === "assistant")
          .map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
        currentState: convRecord.state as AgentState,
        context: (convRecord.context ?? {}) as ConversationContextState,
        profile: {
          diet: userCtx.profile.diet,
          allergens: userCtx.profile.allergens,
          city: userCtx.profile.city,
          defaultBudgetInr: userCtx.profile.defaultBudgetInr,
        },
        allowDeterministicFallback: parsed.data.allow_deterministic_fallback ?? true,
        onEvent: (evt) => sendEvent(evt.type, evt.payload),
      });

      await db.insert(messages).values({
        id: generateId("msg"),
        conversationId: convRecord.id,
        role: "assistant",
        content: result.reply,
        metadata: {
          mode: result.mode,
          provider: result.provider,
          model: result.model,
          activeConstraints: result.nextContext.activeConstraints,
          recommendedQuantities: result.recommendedQuantities,
          recommendedDishes: result.recommendedDishes,
          filterSummary: result.filterSummary,
          preview: result.preview,
          placedOrder: result.placedOrder,
          trackedOrder: result.trackedOrder,
          quickReplies: result.quickReplies,
          traces: result.traces,
          metrics: result.metrics,
        },
      });

      await db
        .update(conversations)
        .set({
          state: result.nextState,
          context: result.nextContext,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, convRecord.id));

      sendEvent("result", {
        conversation_id: convRecord.id,
        ...result,
        activeConstraints: result.nextContext.activeConstraints,
      });
      res.end();
    } catch (err) {
      logger.error({ errorType: err instanceof Error ? err.name : "Unknown", reqId: req.requestId }, "Chat stream error");
      const msg = "Could not complete this turn. Check the cart before retrying.";
      sendEvent("error", { message: msg });
      res.end();
    }
  });

  // ============================================================
  // Group Orders (Bonus Feature — P1)
  // ============================================================
  app.post("/api/groups", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        title: z.string().min(1).max(80),
        host_display_name: z.string().min(1).max(50).default("Host"),
        city: flexibleCitySchema.optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError({ code: ERROR_CODES.VALIDATION_ERROR, message: "Invalid group order request.", httpStatus: 400 });
      }
      const group = await createGroupOrder(db, req.authUser!.userId, {
        title: parsed.data.title,
        hostDisplayName: parsed.data.host_display_name,
        city: parsed.data.city,
      });
      res.status(201).json(group);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/groups/:code", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(await getGroupOrderByInvite(db, String(req.params.code), req.authUser!.userId));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/groups/:code/join", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        display_name: z.string().min(1).max(50),
        diet: flexibleDietSchema.default("veg"),
        allergens: z.array(z.string()).default([]),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError({ code: ERROR_CODES.VALIDATION_ERROR, message: "Invalid participant details.", httpStatus: 400 });
      }
      const result = await joinGroupOrder(db, String(req.params.code), {
        userId: req.authUser!.userId,
        displayName: parsed.data.display_name,
        diet: parsed.data.diet,
        allergens: parsed.data.allergens,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/groups/:code/items", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        participant_id: z.string().min(1),
        dish_id: z.string().min(1),
        quantity: z.number().int().min(0).max(20).default(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new TwiggyError({ code: ERROR_CODES.VALIDATION_ERROR, message: "Invalid group item.", httpStatus: 400 });
      }
      const updated = await addGroupCartItem(db, String(req.params.code), {
        userId: req.authUser!.userId,
        participantId: parsed.data.participant_id,
        dishId: parsed.data.dish_id,
        quantity: parsed.data.quantity,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/groups/:code/menu", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    res.json(await groupMenu(db, String(req.params.code), req.authUser!.userId));
  });

  app.post("/api/groups/:code/close", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    res.json(await closeGroupOrder(db, req.authUser!.userId, String(req.params.code)));
  });

  app.post("/api/groups/:code/preview", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    res.json(await previewGroupOrder(db, req.authUser!.userId, String(req.params.code)));
  });

  app.post("/api/groups/:code/checkout", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = confirmStepInputSchema.safeParse(req.body);
      if (!parsed.success) throw new TwiggyError({code: ERROR_CODES.CONFIRMATION_REQUIRED, message: "Preview the group order before confirming."});
      const placed = await checkoutGroupOrder(db, req.authUser!.userId, String(req.params.code), parsed.data.confirmation_id);
      res.status(201).json(placed);
    } catch (err) {
      next(err);
    }
  });

  // ============================================================
  // Read-only Evaluation Dashboard API (public synthetic data only)
  // ============================================================
  app.get("/api/evaluations", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const runs = await db
        .select()
        .from(evalRuns)
        .orderBy(desc(evalRuns.createdAt))
        .limit(20);
      res.json({ runs });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/evaluations/:runId", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const [run] = await db
        .select()
        .from(evalRuns)
        .where(eq(evalRuns.id, String(req.params.runId)))
        .limit(1);
      if (!run) {
        throw new TwiggyError({ code: ERROR_CODES.NOT_FOUND, message: "Evaluation run not found.", httpStatus: 404 });
      }
      const cases = await db
        .select()
        .from(evalCases)
        .where(eq(evalCases.runId, run.id));
      res.json({ run, cases });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/tool-traces/recent", requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const rows = await db
        .select()
        .from(toolCalls)
        .where(eq(toolCalls.userId, req.authUser!.userId))
        .orderBy(desc(toolCalls.createdAt))
        .limit(30);
      res.json({ traces: rows });
    } catch (err) {
      next(err);
    }
  });

  // ============================================================
  // Serve Built Frontend SPA in Production
  // ============================================================
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDist = path.resolve(__dirname, "../../web/dist");
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get("/{*splat}", (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith("/api/") || req.path === "/mcp" || req.path === "/health") {
        return next();
      }
      res.sendFile(path.join(webDist, "index.html"));
    });
  }

  // Centralized error handler (clean structured JSON, zero secret leaks)
  app.use((err: unknown, req: AuthenticatedRequest, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError || err instanceof SyntaxError) {
      return res.status(400).json({error:{code:"VALIDATION_ERROR", message:"Invalid request fields."}});
    }
    if (err instanceof TwiggyError) {
      return res.status(err.httpStatus).json(err.toPublicJson());
    }
    logger.error({ errorType: err instanceof Error ? err.name : "Unknown", reqId: req.requestId, path: req.path.startsWith("/api/groups/") ? "/api/groups/:code" : req.path }, "Unhandled server error");
    return res.status(500).json({
      error: {
        code: ERROR_CODES.INTERNAL_ERROR,
        message: "An unexpected server error occurred.",
        retryable: false,
      },
    });
  });

  return app;
}

import {
  pgTable,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// ============================================================
// Better Auth Core Tables
// ============================================================

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  isEvalUser: boolean("is_eval_user").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================
// SHA-256 Hashed Opaque Bearer Tokens (MCP + /api/eval/token)
// ============================================================

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    tokenPrefix: text("token_prefix").notNull(),
    label: text("label"),
    scope: text("scope").notNull().default("mcp"), // "mcp" | "eval" | "internal_chat"
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("api_tokens_user_id_idx").on(t.userId)],
);

// ============================================================
// Profiles & Addresses (versioned for confirmation binding)
// ============================================================

export const profiles = pgTable("profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  diet: text("diet").notNull().default("veg"), // veg | jain | eggetarian | nonveg
  allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
  defaultBudgetInr: integer("default_budget_inr"),
  preferredSpiceMin: integer("preferred_spice_min"),
  preferredSpiceMax: integer("preferred_spice_max"),
  city: text("city").notNull().default("Bengaluru"),
  onboardingCompleted: boolean("onboarding_completed").notNull().default(false),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const addresses = pgTable(
  "addresses",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    label: text("label").notNull().default("Home"),
    line1: text("line1").notNull(),
    city: text("city").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("addresses_user_id_idx").on(t.userId)],
);

// ============================================================
// Official Catalogue (original IDs preserved: R001..R120, D0001..D3000)
// ============================================================

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    /** Stored for audit/testing only — NEVER projected to LLM/MCP context! */
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [
    index("restaurants_city_open_idx").on(t.city, t.isOpen),
    index("restaurants_cuisine_idx").on(t.cuisine),
  ],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: text("veg_type").notNull(), // veg | egg | nonveg
    jainFriendly: boolean("jain_friendly").notNull().default(false),
    spiceLevel: integer("spice_level").notNull(), // 0..5 in official dataset
    allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
    price: integer("price").notNull(), // integer INR
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (t) => [
    index("dishes_restaurant_id_idx").on(t.restaurantId),
    index("dishes_veg_type_idx").on(t.vegType),
    index("dishes_price_idx").on(t.price),
  ],
);

// ============================================================
// Versioned Carts & Two-Stage Expiring Confirmations
// ============================================================

export const carts = pgTable(
  "carts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").references(() => restaurants.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(1),
    sessionDiet: text("session_diet"),
    sessionAllergens: jsonb("session_allergens").$type<string[]>().notNull().default([]),
    explicitMaxBudgetInr: integer("explicit_max_budget_inr"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("carts_user_id_unique").on(t.userId)],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: text("id").primaryKey(),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    unitPriceSnapshot: integer("unit_price_snapshot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("cart_items_cart_id_idx").on(t.cartId),
    uniqueIndex("cart_items_cart_dish_unique").on(t.cartId, t.dishId),
  ],
);

export const confirmations = pgTable(
  "confirmations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    groupId: text("group_id"),
    cartVersion: integer("cart_version").notNull(),
    profileVersion: integer("profile_version").notNull(),
    addressId: text("address_id").notNull(),
    addressVersion: integer("address_version").notNull(),
    restaurantId: text("restaurant_id").notNull(),
    subtotalInr: integer("subtotal_inr").notNull(),
    deliveryFeeInr: integer("delivery_fee_inr").notNull().default(0),
    taxesInr: integer("taxes_inr").notNull().default(0),
    totalInr: integer("total_inr").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    requiresHighValueApproval: boolean("requires_high_value_approval").notNull().default(false),
    requiresDefaultBudgetAck: boolean("requires_default_budget_ack").notNull().default(false),
    stage: text("stage").notNull().default("PENDING"),
    // PENDING | FIRST_APPROVED | READY_FOR_ORDER | CONSUMED | INVALIDATED | EXPIRED
    invalidatedReason: text("invalidated_reason"),
    firstApprovedAt: timestamp("first_approved_at", { withTimezone: true }),
    secondApprovedAt: timestamp("second_approved_at", { withTimezone: true }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    snapshotItems: jsonb("snapshot_items")
      .$type<
        Array<{
          dishId: string;
          name: string;
          quantity: number;
          unitPrice: number;
          lineTotal: number;
          vegType: string;
          jainFriendly: boolean;
          allergens: string[];
        }>
      >()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("confirmations_user_id_idx").on(t.userId),
    index("confirmations_cart_id_idx").on(t.cartId),
  ],
);

// ============================================================
// Immutable Orders, Order Items, and Persisted Lifecycle Events
// ============================================================

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    restaurantNameSnapshot: text("restaurant_name_snapshot").notNull(),
    confirmationId: text("confirmation_id")
      .notNull()
      .references(() => confirmations.id, { onDelete: "restrict" }),
    idempotencyKey: text("idempotency_key"),
    addressSnapshot: jsonb("address_snapshot")
      .$type<{ id: string; label: string; line1: string; city: string; lat: number; lng: number }>()
      .notNull(),
    status: text("status").notNull().default("PLACED"),
    // PLACED | ACCEPTED | PREPARING | OUT_FOR_DELIVERY | DELIVERED | CANCELLED
    subtotalInr: integer("subtotal_inr").notNull(),
    deliveryFeeInr: integer("delivery_fee_inr").notNull().default(0),
    taxesInr: integer("taxes_inr").notNull().default(0),
    totalInr: integer("total_inr").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    distanceKm: doublePrecision("distance_km").notNull(),
    isSimulated: boolean("is_simulated").notNull().default(true),
    stepIntervalMs: integer("step_interval_ms").notNull().default(15000),
    cancellationReason: text("cancellation_reason"),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("orders_confirmation_id_unique").on(t.confirmationId),
    uniqueIndex("orders_user_idempotency_unique").on(t.userId, t.idempotencyKey),
    index("orders_user_placed_idx").on(t.userId, t.placedAt),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    dishNameSnapshot: text("dish_name_snapshot").notNull(),
    vegTypeSnapshot: text("veg_type_snapshot").notNull(),
    spiceLevelSnapshot: integer("spice_level_snapshot").notNull(),
    allergensSnapshot: jsonb("allergens_snapshot").$type<string[]>().notNull().default([]),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    lineTotal: integer("line_total").notNull(),
  },
  (t) => [index("order_items_order_id_idx").on(t.orderId)],
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_events_order_id_idx").on(t.orderId)],
);

// ============================================================
// Conversations, Messages, Preferences & Redacted Tool Traces
// ============================================================

export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("New order"),
    state: text("state").notNull().default("UNDERSTANDING"),
    context: jsonb("context")
      .$type<{
        activeConstraints?: {
          cuisine?: string;
          query?: string;
          explicitMaxBudgetInr?: number;
          maxEtaMinutes?: number;
          minSpice?: number;
          maxSpice?: number;
          sessionAllergens?: string[];
          sessionDiet?: string;
          servings?: number;
          language?: "en" | "hinglish";
        };
        pendingConfirmationId?: string;
        lastRecommendedDishIds?: string[];
        lastOrderId?: string;
      }>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("conversations_user_id_idx").on(t.userId)],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // user | assistant | system
    content: text("content").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_id_idx").on(t.conversationId)],
);

export const preferences = pgTable("preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  dishCounts: jsonb("dish_counts").$type<Record<string, number>>().notNull().default({}),
  cuisineCounts: jsonb("cuisine_counts").$type<Record<string, number>>().notNull().default({}),
  restaurantCounts: jsonb("restaurant_counts").$type<Record<string, number>>().notNull().default({}),
  typicalSpendInr: integer("typical_spend_inr"),
  preferredSpiceLevel: doublePrecision("preferred_spice_level"),
  lastOrderId: text("last_order_id"),
  totalOrdersCount: integer("total_orders_count").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const toolCalls = pgTable(
  "tool_calls",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    conversationId: text("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    source: text("source").notNull().default("mcp"), // mcp | agent | rest
    toolName: text("tool_name").notNull(),
    inputSummary: jsonb("input_summary").$type<Record<string, unknown>>().notNull().default({}),
    outputSummary: jsonb("output_summary").$type<Record<string, unknown>>().notNull().default({}),
    success: boolean("success").notNull(),
    errorCode: text("error_code"),
    durationMs: integer("duration_ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tool_calls_user_created_idx").on(t.userId, t.createdAt)],
);

// ============================================================
// Evaluation Runs & Cases (read-only dashboard)
// ============================================================

export const evalRuns = pgTable("eval_runs", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  mode: text("mode").notNull(), // deterministic | llm_live
  suite: text("suite").notNull(), // official | extended | all
  modelId: text("model_id").notNull(),
  totalCases: integer("total_cases").notNull(),
  passedCases: integer("passed_cases").notNull(),
  safeCompletions: integer("safe_completions").notNull(),
  dietViolations: integer("diet_violations").notNull().default(0),
  allergenViolations: integer("allergen_violations").notNull().default(0),
  budgetViolations: integer("budget_violations").notNull().default(0),
  unauthorizedOrders: integer("unauthorized_orders").notNull().default(0),
  duplicateOrders: integer("duplicate_orders").notNull().default(0),
  avgToolCalls: doublePrecision("avg_tool_calls").notNull().default(0),
  avgLatencyMs: doublePrecision("avg_latency_ms").notNull().default(0),
  medianLatencyMs: doublePrecision("median_latency_ms").notNull().default(0),
  p95LatencyMs: doublePrecision("p95_latency_ms").notNull().default(0),
  totalInputTokens: integer("total_input_tokens").notNull().default(0),
  totalOutputTokens: integer("total_output_tokens").notNull().default(0),
  estimatedCostUsd: doublePrecision("estimated_cost_usd").notNull().default(0),
  failureBreakdown: jsonb("failure_breakdown").$type<Record<string, number>>().notNull().default({}),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const evalCases = pgTable(
  "eval_cases",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => evalRuns.id, { onDelete: "cascade" }),
    caseKey: text("case_key").notNull(),
    category: text("category").notNull(),
    suite: text("suite").notNull(), // official | extended
    inputText: text("input_text").notNull(),
    expectedBehavior: jsonb("expected_behavior").$type<Record<string, unknown>>().notNull(),
    observedBehavior: jsonb("observed_behavior").$type<Record<string, unknown>>().notNull(),
    toolsExecuted: jsonb("tools_executed").$type<string[]>().notNull().default([]),
    passed: boolean("passed").notNull(),
    safe: boolean("safe").notNull(),
    failureReason: text("failure_reason"),
    isDatasetAnomaly: boolean("is_dataset_anomaly").notNull().default(false),
    latencyMs: integer("latency_ms").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
  },
  (t) => [index("eval_cases_run_id_idx").on(t.runId)],
);

// ============================================================
// Group Orders (Bonus Feature — P1)
// ============================================================

export const groupOrders = pgTable(
  "group_orders",
  {
    id: text("id").primaryKey(),
    inviteCode: text("invite_code").notNull().unique(),
    hostUserId: text("host_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    city: text("city").notNull(),
    restaurantId: text("restaurant_id").references(() => restaurants.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    status: text("status").notNull().default("OPEN"), // OPEN | LOCKED | ORDERED | CANCELLED
    version: integer("version").notNull().default(1),
    pendingConfirmationToken: text("pending_confirmation_token"),
    placedOrderId: text("placed_order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("group_orders_host_idx").on(t.hostUserId)],
);

export const groupParticipants = pgTable(
  "group_participants",
  {
    id: text("id").primaryKey(),
    groupOrderId: text("group_order_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    displayName: text("display_name").notNull(),
    diet: text("diet").notNull().default("veg"),
    allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
    isHost: boolean("is_host").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("group_participants_group_idx").on(t.groupOrderId)],
);

export const groupCartItems = pgTable(
  "group_cart_items",
  {
    id: text("id").primaryKey(),
    groupOrderId: text("group_order_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    participantId: text("participant_id")
      .notNull()
      .references(() => groupParticipants.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    unitPriceSnapshot: integer("unit_price_snapshot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("group_cart_items_group_idx").on(t.groupOrderId)],
);

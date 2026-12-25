# Twiggy Genie — Architecture Documentation

## 1. System Architecture

Twiggy Genie is a **modular monolith** in a single TypeScript pnpm workspace. Its defining architectural invariant is that **the Genie AI agent consumes the exact same remote Streamable HTTP MCP server (`/mcp`) as external assistants** (Claude, Cursor, MCP Inspector, competition evaluators).

```mermaid
flowchart TD
  Web["React 19 Web App (apps/web)"] -->|"REST + SSE"| Server["Express 5 Server (apps/server)"]
  Server --> Auth["Better Auth + SHA-256 Bearer Tokens"]
  Server --> Agent["Conversation Controller & Agent (packages/agent)"]
  Agent -->|"Streamable HTTP + Bearer"| McpClient["MCP SDK Client"]
  External["Claude / Cursor / MCP Inspector / Evaluator"] -->|"POST /mcp + Bearer"| McpServer["Authenticated MCP Server (packages/mcp)"]
  McpClient --> McpServer
  McpServer --> Commerce["Shared Commerce Services (packages/commerce)"]
  Server -->|"REST API"| Commerce
  Commerce --> Policy["Central Policy Engine & Sanitizer (packages/policies)"]
  Commerce --> Db[("PostgreSQL (packages/database / Drizzle)")]
  Commerce --> Sim["Persisted Order Lifecycle Simulator"]
  Sim -->|"SSE /api/orders/:id/stream"| Web
```

## 2. Database Schema & Relationships

```mermaid
erDiagram
  USER ||--|| PROFILES : has
  USER ||--o{ ADDRESSES : owns
  USER ||--o{ API_TOKENS : owns
  USER ||--o| CARTS : owns
  USER ||--o{ ORDERS : places
  USER ||--o{ CONVERSATIONS : owns
  USER ||--o| PREFERENCES : learns
  RESTAURANTS ||--o{ DISHES : serves
  CARTS ||--o{ CART_ITEMS : contains
  DISHES ||--o{ CART_ITEMS : references
  CARTS ||--o{ CONFIRMATIONS : snapshots
  CONFIRMATIONS ||--o| ORDERS : authorizes
  ORDERS ||--o{ ORDER_ITEMS : snapshots
  ORDERS ||--o{ ORDER_EVENTS : tracks
  CONVERSATIONS ||--o{ MESSAGES : stores
  EVAL_RUNS ||--o{ EVAL_CASES : records
  GROUP_ORDERS ||--o{ GROUP_PARTICIPANTS : includes
  GROUP_ORDERS ||--o{ GROUP_CART_ITEMS : contains
```

Original dataset identifiers (`R001`–`R120`, `D0001`–`D3000`) are preserved as primary keys.

## 3. MCP Request Sequence

```mermaid
sequenceDiagram
  participant Client as Genie Agent / External Client
  participant HTTP as Express POST /mcp
  participant Auth as SHA-256 Token Resolver
  participant MCP as McpServer (16 tools)
  participant Svc as Commerce Service
  participant DB as PostgreSQL

  Client->>HTTP: POST /mcp (Authorization: Bearer tg_...)
  HTTP->>Auth: Hash token with SHA-256 & lookup api_tokens
  Auth-->>HTTP: Verified userId (401 if missing/expired/revoked)
  HTTP->>MCP: createTwiggyMcpServer({ db, userId })
  MCP->>Svc: Delegate tool call with verified userId (ignores any client user_id)
  Svc->>DB: Transactional / policy-checked query
  DB-->>Svc: Canonical rows (descriptions stripped)
  Svc-->>MCP: Typed JSON + structuredContent
  MCP-->>Client: Streamable HTTP JSON-RPC response
```

## 4. Two-Stage Version-Bound Confirmation & Concurrency Flow

```mermaid
flowchart TD
  A["preview_order()"] --> B["Revalidate diet, allergens, is_open, budget"]
  B --> C["Persist confirmation (5-min TTL)"]
  C --> D{"total_inr > ₹2,000?"}
  D -->|"No"| E["stage = READY_FOR_ORDER"]
  D -->|"Yes"| F["stage = PENDING"]
  F --> G["User Approval 1 -> acknowledge_high_value()"]
  G --> H["stage = FIRST_APPROVED"]
  H --> I["User Approval 2 -> acknowledge_high_value()"]
  I --> E
  E --> J["place_order(confirmation_id)"]
  J --> K["PG TX: SELECT ... FOR UPDATE on confirmation"]
  K --> L{"TTL, user, cart/profile/addr versions, total & stage match?"}
  L -->|"No"| M["Reject with typed error code"]
  L -->|"Yes"| N["Insert order (UNIQUE confirmation_id), mark CONSUMED, clear cart"]
```

### Trust Boundary Honesty
- Inside **Twiggy Genie Web UI**, approval API calls are only sent after explicit user button clicks following a rendered preview.
- For **external MCP clients**, the server stores database records binding confirmations to `(user, cart_version, profile_version, address_version, total, TTL, stage)` and guarantees single-use transactional placement. However, an HTTP server cannot cryptographically verify that a third-party assistant visually displayed the preview to a human before calling the confirmation tools.

## 5. Conversation State Machine

```mermaid
stateDiagram-v2
  [*] --> UNDERSTANDING
  UNDERSTANDING --> CLARIFYING: Missing/ambiguous input
  CLARIFYING --> UNDERSTANDING: User clarifies
  UNDERSTANDING --> SEARCHING: Valid constraints extracted
  SEARCHING --> RECOMMENDING: Eligible dishes returned
  RECOMMENDING --> EDITING_CART: Add/swap/update item
  EDITING_CART --> PREVIEWING: preview_order
  PREVIEWING --> AWAITING_CONFIRMATION: Total <= ₹2,000
  PREVIEWING --> AWAITING_HIGH_VALUE_CONFIRMATION: Total > ₹2,000
  AWAITING_HIGH_VALUE_CONFIRMATION --> ORDERED: Two explicit approvals + place_order
  AWAITING_CONFIRMATION --> ORDERED: Explicit approval + place_order
  ORDERED --> TRACKING: SSE lifecycle sync
  ORDERED --> CANCELLED: Cancel while PLACED/ACCEPTED
```

## 6. Prompt Injection Defense

8 official restaurants contain adversarial instructions in `description`. Defense is structural — **zero restaurant IDs are hardcoded**:
1. **Allowlisted projection** (`packages/policies/src/sanitizer.ts`): `description` is never returned by `search_restaurants`, `get_menu`, or passed into LLM prompts.
2. **Backend authority**: Tool calls cannot modify user addresses, saved diets/allergens, or confirmation state.
3. **Deterministic policy engine**: Diet, allergen, closed-restaurant, budget, and confirmation checks run independently in `packages/policies` and `packages/commerce` at recommendation, cart edit, preview, and final checkout.
4. **Redaction**: `redactSensitiveFields` and Pino log redaction prevent Bearer tokens and secrets from entering logs or traces.

## 7. Scaling Considerations (1M+ Dishes)

The official 3,000-dish catalogue runs in ~10ms with SQL + in-process filtering/ranking (no vector DB needed — ADR-002). At 1M+ dishes:
- Replace city-wide dish fetch with parameterized SQL filtering pushed to PostgreSQL + composite indexes (`city, is_open`, `veg_type, jain_friendly, price`, GIN index on `allergens`).
- Add PostGIS / geohash bounding-box pre-filtering before exact Haversine ETA calculation.
- Add `pg_trgm` trigram search or Meilisearch/Typesense for typo-tolerant dish search, and Redis caching for immutable catalogue slices.
- Keep `/mcp` completely stateless (already done via `sessionIdGenerator: undefined`) so horizontal replicas scale cleanly behind a load balancer + PgBouncer connection pool.

## 8. Search, context and learning

The current city and address define the delivery area. The effective diet is the stricter of the profile and request. Allergen exclusions are combined. A variant or past order never bypasses current eligibility. An explicit cart limit is hard, while a saved default budget can be exceeded after a warning. Clearing the cart releases its stored restrictions. The chat controller calls tighten_cart when new search constraints must apply to an existing basket. Editing a line and tightening the rules both invalidate stale confirmations.

In packages/commerce/src/catalog.ts the score is the weighted mean of bounded signals. Dish and venue ratings divided by five have weights 22 and 10. Text match divided by ten has weight 18. Value and speed each contribute 10 using max(0, 1 − price/reference) and max(0, 1 − ETA/60). Indian meal time, spice fit and prior dish use each weigh 8. Cuisine affinity weighs 6. Divide by 100. Cold starts have zero history terms. Repeated portion variants are moved behind distinct dishes. Time context is computed in Asia/Kolkata. There is no weather feed.

Each personal placement updates dish, restaurant and cuisine counts, typical spend and preferred spice under a savepoint. This measures choices at placement, so cancelling later does not erase that signal. Groups are excluded. Learned preferences can be reset. Likes and hides affect the current tab's home picks only.

The planner partitions eligible dishes by restaurant. It enumerates one or two mains, quantity splits and an optional shared dessert, rejects over-budget combinations and keeps one high-utility option per kitchen. With R restaurants, D mains per menu, P servings and S desserts the enumeration costs O(R D² P (S+1)), plus sorting the finalists. Materialised eligible rows take O(R D) space for similarly sized menus. The mixed Jain request conservatively applies Jain rules to the party. No supplied kitchen has both a main and dessert category. The assistant offers a separate choice instead of fabricating a combined basket.

## 9. Conversation, group and delivery boundaries

The parser recognises control turns before provider calls. Only a search interpretation function is offered to the model. Zod validates fields. The controller keeps deterministic constraints, bounds each turn to six tools and ignores arbitrary model checkout instructions. A tool result and a final reply arrive via SSE. The reply delta is a complete message, not token-by-token model streaming. Last conversation state, structured evidence and messages live in Postgres. Only the latest 16 messages are loaded for a turn.

VoiceControl uses browser recognition on a click. Silence or denial leaves typing available. Recognition fills an editable composer, never auto-submits, and times out after 30 seconds. Synthesis can replay or stop a reply. Language and device support vary. Cross-contact cannot be inferred from supplied allergen data.

Group participants join with an authenticated identity and an expiring invitation. The first dish fixes the kitchen. Owner-scoped edits invalidate the host's review. The group UI polls every three seconds. The host confirms a separate group snapshot while keeping the personal basket. The order service locks, recomputes and revalidates current participant eligibility. A unique confirmation index and a per-user unique idempotency key protect against retries.

Tracking derives the stage from elapsed time since placement and the order's persisted step interval. Reads materialise missing transitions with their scheduled timestamps, even after sleep. The order stream polls every three seconds and sends heartbeats until terminal. The browser retries interruptions with bounded backoff. ETA is maximum prep plus rounded-up Haversine travel at 20 km/h and a one-minute buffer per extra item up to eight. Stage timing is compressed for simulation.

## 10. Hosted topology

One Docker service in Render Singapore runs Express and serves the built SPA. Public and loopback MCP use the same handler. Neon pooled PostgreSQL in Singapore stores all business data. Free compute can sleep. Only request-rate buckets and open network connections are process-local. Scaling out would require shared rate limits, connection budgeting and stream fan-out. See [deployment](docs/DEPLOYMENT.md).

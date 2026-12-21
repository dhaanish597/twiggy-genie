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
  Commerce --> Db[("PostgreSQL 16 (packages/database / Drizzle)")]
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
  participant MCP as McpServer (15 tools)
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
- For **external MCP clients**, the server cryptographically binds confirmations to `(user, cart_version, profile_version, address_version, total, TTL, stage)` and guarantees single-use transactional placement. However, an HTTP server cannot cryptographically verify that a third-party assistant visually displayed the preview to a human before calling the confirmation tools.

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

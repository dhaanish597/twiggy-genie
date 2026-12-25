> Historical Antigravity snapshot from December 21. See the [current release document](docs/ENGINEERING_DECISIONS.md) for the refined implementation.

# Architecture Decision Records (ADRs)

## ADR-001: Modular Monolith in a Single TypeScript Monorepo
- **Context**: Need high reliability, shared types across frontend/backend/MCP/agent, simple deployment, and explainability in a 20-minute walkthrough.
- **Decision**: Single pnpm workspace (`apps/server`, `apps/web`, `packages/{shared,policies,database,commerce,mcp,agent}`) deployed as one Express 5 service serving static SPA + REST API + Streamable HTTP `/mcp`.
- **Alternatives rejected**: Microservices (unnecessary latency/ops), separate Python agent service (split type definitions, harder deployment).

## ADR-002: SQL Filtering + Deterministic Ranking (No Vector DB / RAG)
- **Context**: Catalogue has 120 restaurants and 3,000 structured dishes with exact dietary, allergen, price, spice, rating, and coordinate fields.
- **Decision**: Use PostgreSQL indexed queries + deterministic policy filtering + weighted multi-factor ranking. No vector database or custom embeddings.
- **Trade-off**: Keyword/synonym matching covers Hinglish and common dish aliases via structured extraction from the LLM. Scales cleanly up to ~100k rows with proper B-tree/GIN indexes; at 1M+ dishes we would add pg_trgm/PostGIS + caching.

## ADR-003: Agent Consumes Real Remote MCP Server Over HTTP
- **Context**: Competition requires proving the MCP server works as a real integration boundary, not dead code alongside direct DB calls.
- **Decision**: The Genie Conversation Controller connects via `@modelcontextprotocol/sdk` `Client` + `StreamableHTTPClientTransport` to `/mcp` using the authenticated user's Bearer token.
- **Trade-off**: One local HTTP loopback hop (~1-2ms) in exchange for strict parity between Genie and external clients (Claude, Cursor, MCP Inspector, evaluator).

## ADR-004: SHA-256 Hashed Opaque Bearer Tokens + Better Auth Sessions
- **Context**: Web users need standard cookie sessions (sign-up/login/logout). External MCP clients and `POST /api/eval/token` need immediate isolated Bearer tokens without email verification/CAPTCHA.
- **Decision**: Use Better Auth (PostgreSQL Drizzle adapter) for web auth cookies AND a dedicated `api_tokens` table storing SHA-256 hashes of opaque `tg_...` Bearer tokens for MCP and eval access (minted internally for web chat loopback too).
- **Security**: Raw tokens are never stored in DB or logged. Every MCP request derives `userId` strictly from the verified credential.

## ADR-005: Zero Mandatory Fees & `is_open` as Primary Availability
- **Context**: Official dataset supplies dish prices only and has `open_hours` strings (`10:00-23:00`, `18:00-02:00`) plus boolean `is_open`.
- **Decision**: Set delivery fee and taxes to `₹0` by default (explicitly surfaced in UI/preview) so evaluation constraints like "under ₹300" map cleanly to canonical totals. Use `is_open` as primary availability so automated tests remain deterministic regardless of IST wall-clock time.

## ADR-006: Two-Stage Version-Bound Confirmation + High-Value Guard
- **Context**: LLMs can hallucinate approval or be manipulated by prompt injection. Concurrent double-clicks/retries must never create duplicate orders.
- **Decision**: `preview_order` persists a 5-minute confirmation bound to `(user_id, cart_id, cart_version, profile_version, address_version, total_inr, status)`. Orders `> ₹2,000` require stage `PENDING -> FIRST_APPROVED -> READY_FOR_ORDER` via two distinct approval steps before `place_order` succeeds inside a PostgreSQL transaction using `SELECT ... FOR UPDATE` and a unique `orders.confirmation_id` constraint.
- **Trust boundary note**: Inside Genie Web UI, approval buttons are only sent on explicit user action after preview render. For third-party MCP clients, the server enforces the confirmation state machine and TTL, while transparently documenting that a server cannot cryptographically prove an external assistant rendered the preview to a human.

## ADR-007: Allowlisted Catalogue Projection (Prompt Injection Defense)
- **Context**: 8 restaurants contain prompt injections in `description`. Future undisclosed tests may inject anywhere.
- **Decision**: Strip `description` from all LLM-facing tool outputs and agent prompts using an explicit field allowlist. Never hardcode known injected restaurant IDs. All state-changing rules (address, diet, allergens, confirmation) live strictly in backend code.

## ADR-008: Deterministic City-Centre Coordinates & Haversine ETA
- **Context**: Eval profiles via `POST /api/eval/token` pass `city` without GPS coordinates.
- **Decision**: Compute deterministic city centres as the mean coordinates of the 20 official restaurants in each city (`docs/DATASET_AUDIT.md`). ETA = `max(prep_minutes across items) + ceil((haversine_km / 20) * 60) + (extra_items_penalty)`. Consistent across search, cart, preview, and order tracking.

## ADR-009: Honest Fallback Mode When LLM Key Is Missing
- **Context**: Local development or offline judge preview may lack a configured `GEMINI_API_KEY`.
- **Decision**: Implement a real multi-provider LLM adapter (Gemini primary, OpenAI-compatible Groq/OpenRouter/OpenAI fallback) with strict timeouts and retries. When no API key is configured, return an explicit `LLM_UNCONFIGURED` status in the chat endpoint and offer a clearly labeled **Deterministic Command Parser (No LLM)** toggle solely for offline smoke/eval testing — never disguising a parser/mock as a live LLM agent.

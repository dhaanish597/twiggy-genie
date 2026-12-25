> Historical Antigravity snapshot from December 21. See the [current release document](docs/REFINEMENT_PLAN.md) for the refined implementation.

# Twiggy Genie — Execution Plan

Internal submission target: **26 December 2026, 6:00 PM IST** (public rules note 26 Dec 11:59 PM IST; dashboard shows 27 Dec 11:59 PM IST).
Operational availability target: through **31 January 2027**.

## Phases

1. **Phase 0 — Research & Preparation** ✅
   - Inspect workspace, toolchain, and local Postgres.
   - Download and audit official v1 dataset (`docs/DATASET_AUDIT.md`).
   - Verify package compatibility and design modular monolith.
2. **Phase 1 — Foundation**
   - `packages/shared`: Types, Zod schemas, constants, city centres, ETA math, allergen normalizer, error codes.
   - `packages/policies`: Deterministic dietary, allergen, budget, availability, confirmation, and prompt-injection policy engine.
   - `packages/database`: Drizzle ORM PostgreSQL schema, migrations, idempotent seed script preserving original IDs.
   - Auth & profiles (Better Auth + SHA-256 hashed opaque bearer tokens + `POST /api/eval/token`).
3. **Phase 2 — Commerce & MCP Server**
   - `packages/commerce`: Restaurant search, menu, cart (versioned), confirmation (2-stage high-value > ₹2,000), atomic order placement, persisted lifecycle simulator, cancellation, preference memory, group orders.
   - `packages/mcp`: Official MCP SDK Streamable HTTP server (`POST /mcp`), 8 required tools + 6 supporting tools, MCP Client factory.
   - Automated MCP 11-step contract test + concurrency/expiry/isolation integration tests.
4. **Phase 3 — AI Agent & Web Frontend**
   - `packages/agent`: LLM provider abstraction (Gemini primary + OpenAI-compatible fallback), controlled conversation state machine, MCP-client tool loop (never bypasses `/mcp`), explainable recommendations, Hinglish support, clarification policy.
   - `apps/server`: Express 5 server integrating auth, REST API, `/mcp`, `/api/eval/token`, SSE order tracking, chat streaming, static web serving, structured logging, health checks.
   - `apps/web`: Polished React 19 + Vite + Tailwind v4 + Motion consumer UI with all 13 screens (Auth, Onboarding, Chat, Discovery, Menu, Live Cart, Checkout Preview, Tracking, History, Preferences, Group Orders, Evaluation Dashboard, Developer/MCP Guide).
5. **Phase 4 — Evaluation & Reliability**
   - Official 40 intents adapter + 120 independent extended cases (160 total across 11 categories).
   - Separate deterministic policy/commerce/MCP evaluation vs live LLM end-to-end evaluation.
   - JSON/CSV/Markdown reporting & read-only Evaluation Dashboard.
6. **Phase 5 — Bonus Features**
   - Hinglish conversation support (P0)
   - Voice input/output with editable transcript & explicit confirmation (P0)
   - Context-aware time-of-day recommendations (P0)
   - Group ordering with per-participant dietary checks & host-only checkout (P1)
7. **Phase 6 — Production Readiness & Walkthrough**
   - Dockerfile, `.dockerignore`, `docker-compose.yml`, GitHub Actions CI.
   - Playwright E2E journeys + multi-viewport screenshot review (`1440px`, `1280px`, `768px`, `390px`, `360px`).
   - `README.md`, `ARCHITECTURE.md`, `WALKTHROUGH_PREP.md` (60+ Q&A + 20-min script).
   - Final honest verification report (no secrets committed, no unverified claims).

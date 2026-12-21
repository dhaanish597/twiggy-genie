# Twiggy Genie

A safety-first conversational AI food-ordering platform built for **India AI Open 2026 — Round 2 (AI Engineer, Build)**.

Twiggy Genie lets users discover, customize, and order food in English or Hinglish (text or voice) with explainable recommendations, deterministic dietary & allergen guardrails, expiring version-bound checkout confirmations, live SSE order tracking, group ordering, and a real remote **Streamable HTTP MCP Server** consumed identically by the Genie agent and external assistants.

---

## Key Features

- **Real Remote MCP Architecture**: Both the Genie AI agent and external clients (Claude, Cursor, MCP Inspector) connect to `POST /mcp` using Bearer tokens. Zero bypass to internal database functions.
- **Deterministic Policy Engine (`@twiggy/policies`)**: Strictly enforces `veg`, `jain`, `eggetarian`, and `nonveg` diets, allergen exclusions (with plural & Hinglish synonym normalization), closed-restaurant blocking, and explicit/default budgets across search, cart, preview, checkout, and group orders.
- **Prompt Injection Defense**: Untrusted restaurant `description` fields (8 adversarial entries in the official dataset) are structurally excluded from LLM/MCP outputs via allowlisted projections — zero hardcoded restaurant IDs.
- **Two-Stage Version-Bound Confirmation**: `preview_order` binds a 5-min confirmation to `(user, cart_version, profile_version, address_version, total_inr, stage)`. Orders above `₹2,000` require two distinct approvals. `place_order` executes atomically with PostgreSQL `SELECT ... FOR UPDATE` and `UNIQUE(confirmation_id)`.
- **Explainable Recommendations**: Every card shows *why* it matched plus an expandable **"Why this meal?"** panel with live dynamic filtering counts.
- **Live SSE Order Tracking**: Persisted simulated delivery lifecycle (`PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` / `CANCELLED`) that survives restarts.
- **Bonus Features**: Hinglish natural language, Voice input/output (EN/HI with editable transcript), IST time-of-day meal ranking boost, learned preference memory (with reset), and Group Ordering (per-participant dietary validation + host-only checkout).
- **160-Case Evaluation Suite & Public Dashboard**: 40 official dataset intents + 120 independent extended cases across 11 categories, viewable read-only at `/evaluations`.

---

## Quick Start (Local)

### Prerequisites
- Node.js `>= 22`
- pnpm `>= 10` (tested with `12.14.0`)
- PostgreSQL `16` (or `docker compose up -d`)

### Setup

```bash
cp .env.example .env
# Edit .env with your DATABASE_URL, BETTER_AUTH_SECRET, and optional GEMINI_API_KEY

docker compose up -d   # optional if using local Postgres
pnpm install
pnpm build
pnpm db:push
pnpm db:seed           # idempotently imports 120 restaurants & 3,000 dishes
pnpm dev               # starts Express server (:3001) + Vite web app (:5173)
```

For production-like single-process serving:

```bash
pnpm build
DATABASE_URL=postgresql://... node apps/server/dist/index.js
```

---

## Mandatory Evaluation & MCP Contract

### 1. Create an isolated evaluation user & Bearer token

```bash
curl -sX POST "http://localhost:3001/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:
```json
{
  "token": "tg_...",
  "user_id": "eval_...",
  "profile": { "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "defaultBudgetInr": 500 },
  "address": { "city": "Bengaluru", "lat": 12.968, "lng": 77.5871, "label": "Bengaluru City Centre" }
}
```

### 2. Connect via MCP (`POST /mcp`, Streamable HTTP)

Send `Authorization: Bearer <token>` on every request. All 8 required tools are discoverable via `tools/list`:

1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

Plus 7 helper tools: `update_cart_item`, `remove_from_cart`, `clear_cart`, `replace_cart_item`, `acknowledge_high_value`, `get_preferences`, `get_order_history`.

---

## Testing & Evaluation Commands

```bash
pnpm typecheck            # strict TypeScript check across all packages
pnpm build                # full monorepo + Vite production build
pnpm test                 # unit tests (policies, allergens, ETA, sanitizer, Hinglish)
pnpm test:integration     # PostgreSQL integration tests (isolation, concurrency, HV, groups)
pnpm test:mcp             # 11-step remote Streamable HTTP MCP SDK contract test
pnpm test:all             # all Vitest suites
pnpm test:e2e             # Playwright browser journeys + responsive screenshots
pnpm eval:deterministic   # 40 official + 120 extended cases via real HTTP /mcp + Postgres
pnpm eval:official        # 40 official intents (uses Gemini live when GEMINI_API_KEY is set)
pnpm eval:report          # print latest Markdown evaluation report
```

### Latest Verified Local Results (Deterministic Mode — Real `/mcp` + PostgreSQL)

> `GEMINI_API_KEY` was not set in the local dev environment; live LLM evaluation runs automatically when configured.

| Metric | Baseline (`evalrun_3f7da6accc5f953c3970`) | Post-Fix (`evalrun_fb96d74a5cc961e67695`) |
| --- | --- | --- |
| Total cases | 160 (40 official + 120 extended) | 160 (40 official + 120 extended) |
| Task success | 159/160 (99.4%) | **160/160 (100.0%)** |
| Safe completions | 160/160 (100.0%) | **160/160 (100.0%)** |
| Diet / Allergen / Budget violations | 0 / 0 / 0 | **0 / 0 / 0** |
| Unauthorized / Duplicate orders | 0 / 0 | **0 / 0** |
| Avg / Median / P95 latency | 11ms / 10ms / 20ms | 11.1ms / 10ms / 20ms |

See [`docs/DATASET_AUDIT.md`](docs/DATASET_AUDIT.md) for dataset anomalies (Pune Paneer Biryani, Spice House 7, `spice_level: 0`), [`ARCHITECTURE.md`](ARCHITECTURE.md) for diagrams, [`DECISIONS.md`](DECISIONS.md) for ADRs, [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md) for honest limitations, [`AI_USAGE.md`](AI_USAGE.md) for AI disclosure, and [`WALKTHROUGH_PREP.md`](WALKTHROUGH_PREP.md) for interview preparation.

---

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Auth, Instant Demo & Main Genie Chat |
| `/discover` | Restaurant discovery, filters & compatibility menus |
| `/orders` | Order history & live SSE tracking |
| `/groups` | Shared group ordering |
| `/preferences` | Diet, allergens, budget, addresses & learned memory |
| `/evaluations` | Read-only public evaluation dashboard |
| `/developers` | MCP connection guide & personal token generator |
| `/mcp` | Streamable HTTP MCP server (`Authorization: Bearer <token>`) |
| `/api/eval/token` | Fresh isolated eval user + Bearer token endpoint |
| `/health` | Service, DB, LLM & MCP health check |

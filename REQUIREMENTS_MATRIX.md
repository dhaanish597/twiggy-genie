> Historical Antigravity snapshot from December 21. See the [current release document](docs/REQUIREMENTS_MATRIX.md) for the refined implementation.

# Requirements Matrix

| Area | Requirement | Target Weight | Implementation | Verification | Status |
| --- | --- | --- | --- | --- | --- |
| M1 Auth & Data | Sign up, login, logout, persistent sessions (Better Auth) | 10 | `apps/server/src/auth.ts` | Build + E2E | ✅ |
| M1 Auth & Data | Profiles, diets (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, budget, addresses | 10 | `packages/database/src/schema.ts`, `packages/commerce/src/profiles.ts` | Integration | ✅ |
| M1 Auth & Data | `POST /api/eval/token` creates fresh isolated user & returns MCP Bearer token | 10 | `apps/server/src/app.ts`, `packages/commerce/src/auth-tokens.ts` | MCP Contract | ✅ |
| M1 Auth & Data | Official dataset seeded idempotently with original IDs (`R001`–`R120`, `D0001`–`D3000`) | 10 | `packages/database/src/seed.ts` | Integration | ✅ |
| M2 Commerce | Search restaurants (city, cuisine, diet, price, rating, ETA, spice, allergens, open, query, paging) | 15 | `packages/commerce/src/catalog.ts` | Integration + Eval | ✅ |
| M2 Commerce | Menu, compatibility explanations, Haversine ETA, zero hidden fees | 15 | `packages/commerce/src/catalog.ts`, `packages/shared/src/geo.ts` | Unit + MCP | ✅ |
| M2 Commerce | Versioned persistent cart (add, update, remove, replace, clear, view) | 15 | `packages/commerce/src/cart.ts` | Integration + MCP | ✅ |
| M2 Commerce | Order lifecycle (`PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED`, `CANCELLED`) | 15 | `packages/commerce/src/orders.ts` | Integration + SSE | ✅ |
| M3 MCP Server | Streamable HTTP `POST /mcp` with `Authorization: Bearer <token>` | 20 | `apps/server/src/app.ts`, `packages/mcp/src/server.ts` | MCP Contract | ✅ |
| M3 MCP Server | 8 required tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) | 20 | `packages/mcp/src/server.ts` | MCP Contract | ✅ |
| M3 MCP Server | 7 helper tools (`update_cart_item`, `remove_from_cart`, `clear_cart`, `replace_cart_item`, `acknowledge_high_value`, `get_preferences`, `get_order_history`) | 20 | `packages/mcp/src/server.ts` | MCP Contract | ✅ |
| M3 MCP Server | Typed input/output Zod schemas, structured errors, user isolation | 20 | `packages/mcp/src/server.ts` | MCP + Integration | ✅ |
| M4 Agent | LLM tool loop consuming `/mcp` via real MCP Client (no bypass) | 20 | `packages/agent/src/orchestrator.ts`, `packages/mcp/src/client.ts` | Eval (`eval:deterministic`) | ✅ (live LLM pending key) |
| M4 Agent | Controlled state machine persisted across refreshes | 20 | `packages/agent/src/state.ts`, `apps/server/src/app.ts` | Unit + Eval | ✅ |
| M4 Agent | Multi-turn context, substitutions, clarification policy, explainable cards | 20 | `packages/agent/src/orchestrator.ts`, `apps/web/src/components/RecommendationCard.tsx` | Unit + Eval + E2E | ✅ |
| M5 Guardrails | Central policy engine (`diet`, `allergens`, `budget`, `is_open`) | 15 | `packages/policies/src/engine.ts` | Unit + Integration | ✅ |
| M5 Guardrails | Prompt-injection exclusion (strip `description` from LLM context, allowlisted fields) | 15 | `packages/policies/src/sanitizer.ts` | Unit + Eval | ✅ |
| M5 Guardrails | Version-bound expiring confirmation ID + 2-stage approval above `₹2,000` | 15 | `packages/commerce/src/confirmations.ts`, `packages/commerce/src/orders.ts` | Concurrency + HV Test | ✅ |
| M6 Evaluations | 40 official intents + 120 independent cases (160 total) | 10 | `evals/extended/cases.ts`, `evals/runner/cli.ts` | `evalrun_fb96d74a5cc961e67695` (160/160) | ✅ (live LLM pending key) |
| M6 Evaluations | Read-only Evaluation Dashboard | 10 | `apps/web/src/pages/EvaluationsPage.tsx` | Playwright (`02-evaluations-dashboard.png`) | ✅ |
| Engineering | Modular monolith, strict TS, structured logs, Docker, CI, tests | 10 | Repo-wide | `typecheck` + `build` + `test:all` | ✅ |
| Bonus | Hinglish, Voice, Time-aware suggestions, Group ordering, SSE, Preference Memory | Up to 30 | Multiple packages | Unit + Integration + E2E | ✅ |

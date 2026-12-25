> Historical Antigravity snapshot from December 21. See the [current release document](docs/INTERVIEW_PREPARATION.md) for the refined implementation.

# Twiggy Genie — Technical Walkthrough Prep (50% of Final Score)

Grounded exclusively in the verified repository implementation.

---

## 1. 60-Second Product Introduction

> "Twiggy Genie is a safety-first conversational AI food-ordering platform built for India AI Open Round 2. Users can order in English or Hinglish — by text or voice — and every recommendation shows *why* it matches their diet, allergens, budget, spice level, and ETA, including live filtering counts.
>
> The key engineering decision is that the LLM never gets direct database access or final authority over purchases. Both our Genie web agent and external clients like MCP Inspector connect to the exact same authenticated Streamable HTTP MCP server (`/mcp`). Underneath, a single deterministic policy engine enforces diets, allergen exclusions, closed-restaurant blocking, explicit budgets, and two-stage version-bound checkout confirmations inside PostgreSQL transactions."

## 2. 3-Minute Architecture Walkthrough

1. **Monorepo (`apps/server`, `apps/web`, `packages/{shared,policies,database,commerce,mcp,agent}`)**: One TypeScript codebase, strict types, single deployable Express 5 server.
2. **Real MCP Boundary**: In `apps/server/src/app.ts`, `/api/chat/stream` calls `runGenieTurn()` in `packages/agent/src/orchestrator.ts`, which connects via `@modelcontextprotocol/sdk` `Client` + `StreamableHTTPClientTransport` to `/mcp` using a Bearer token. External clients hit the exact same endpoint.
3. **Auth & Isolation**: Web users use Better Auth cookie sessions (`apps/server/src/auth.ts`). `/api/eval/token` creates a fresh isolated user, profile, deterministic city-centre address, and SHA-256-hashed opaque `tg_...` token stored in `api_tokens`. Raw tokens are never stored in Postgres or logged.
4. **Policy Engine & Sanitizer (`packages/policies`)**:
   - `validateDishEligibility()` runs at search, cart mutation, preview, order placement, and group checkout.
   - `projectRestaurantSafe()` / `projectDishSafe()` strictly strip untrusted `description` fields so prompt injections never enter model context.
5. **Transactional Confirmation (`packages/commerce/src/confirmations.ts` & `orders.ts`)**:
   - `preview_order` binds a 5-min confirmation to `(user, cart_version, profile_version, address_version, total_inr, stage)`.
   - Orders `> ₹2,000` require two distinct explicit approvals (`PENDING -> FIRST_APPROVED -> READY_FOR_ORDER`).
   - `place_order` executes `SELECT ... FOR UPDATE` on the confirmation row plus a `UNIQUE(confirmation_id)` constraint on `orders`.
6. **Live Order Tracking**: Persisted `placed_at` + `step_interval_ms` drives `syncOrderLifecycle()`, streamed via SSE (`/api/orders/:id/stream`) — survives restarts.

## 3. File-by-File Responsibility Map

| Path | Responsibility |
| --- | --- |
| `packages/shared/src/constants.ts` | Official cities, deterministic city centres, diets, allergens, error codes, thresholds (`₹2,000`, `300s`, `20 km/h`) |
| `packages/shared/src/geo.ts` | Haversine distance & deterministic ETA calculation |
| `packages/shared/src/allergens.ts` | Plural/synonym/Hinglish allergen normalizer |
| `packages/policies/src/engine.ts` | `dietAllows`, `strictestDiet`, `mergeAllergens`, `validateDishEligibility`, `evaluateBudget`, `validateConfirmationState` |
| `packages/policies/src/sanitizer.ts` | Allowlisted safe projections (strips `description`), injection telemetry detector, token redaction |
| `packages/database/src/schema.ts` | Drizzle PostgreSQL schema (19 tables incl. Better Auth, `api_tokens`, `confirmations`, `orders`, `eval_runs`, `group_orders`) |
| `packages/database/src/seed.ts` | Idempotent catalogue import with integrity audit preserving `R001`–`R120` & `D0001`–`D3000` |
| `packages/commerce/src/auth-tokens.ts` | SHA-256 opaque token issuance & `createEvalUserWithToken()` |
| `packages/commerce/src/catalog.ts` | Restaurant search, explainable scoring, dynamic `FilterAuditSummary`, menu compatibility |
| `packages/commerce/src/cart.ts` | Persistent versioned cart mutations + confirmation invalidation |
| `packages/commerce/src/confirmations.ts` | Expiring preview creation & two-stage high-value approval |
| `packages/commerce/src/orders.ts` | Atomic `placeOrder` (`FOR UPDATE`), idempotency keys, persisted lifecycle simulator, cancellation |
| `packages/commerce/src/groupOrders.ts` | Shared group cart with per-participant dietary enforcement & host-only checkout |
| `packages/mcp/src/server.ts` | Official MCP SDK `McpServer` registering 8 required + 7 helper tools with typed Zod schemas |
| `packages/mcp/src/client.ts` | `connectTwiggyMcpClient()` Streamable HTTP client used by Genie & tests |
| `packages/agent/src/providers.ts` | Gemini Flash primary + OpenAI-compatible fallback with timeouts & cost estimation |
| `packages/agent/src/orchestrator.ts` | Controlled state machine, MCP tool loop, explicit offline deterministic parser |
| `apps/server/src/app.ts` | Express 5 routes, Better Auth handler, `/mcp`, `/api/eval/token`, SSE streams, error handler |
| `apps/web/src/App.tsx` | Responsive 3-column desktop / mobile drawer SPA across all screens |

## 4. Real Failures Discovered & Fixed During Development

1. **Eval Rate Limit Sending `Bearer undefined`**
   - *Symptom*: Running 160 back-to-back eval cases hit `/api/eval/token`'s 120/min rate limit; the eval runner failed to check `tokRes.ok` and sent `Authorization: Bearer undefined` to `/mcp`, which correctly returned `401`.
   - *Fix*: Added explicit `if (!tokRes.ok) throw ...` guard in `evals/runner/cli.ts` and raised `EVAL_TOKEN_RATE_LIMIT_PER_MIN` only for the local eval invocation.
2. **Hinglish Vague Intent Misclassification (`EXT-HI-08`)**
   - *Symptom*: On the initial 160-case run (`evalrun_3f7da6accc5f953c3970`), 159/160 passed. `"Kuch acha suggest karo"` failed because the regex anchored end-of-string right after `kuch acha`, returning `RECOMMENDING` instead of `CLARIFYING`.
   - *Fix*: Expanded the Hinglish vague-intent pattern in `packages/agent/src/orchestrator.ts`, added regression tests in `tests/unit/policies.test.ts`, rebuilt, and re-ran (`evalrun_fb96d74a5cc961e67695` -> **160/160**, preserving the baseline run in PostgreSQL for before-and-after inspection).
3. **Dataset Discrepancy Discovery**
   - *Finding*: `dishes.json` contains `spice_level: 0` (430 dishes) despite README stating `1..5`; Intent #5 asks for Paneer Biryani in Pune (0 exist); Intent #6 asks for "Spice House 7" (does not exist; `R007` is `Dosa Junction 7` with an injection).

## 5. High-Priority Interview Questions & Concise Answers

1. **Why does confirmation live in code instead of the prompt?**
   An LLM is probabilistic and can be misled by context or ambiguous replies ("yes" without a preview). `confirmations` in Postgres stores a random opaque ID bound to user, cart/profile/address versions, total, TTL (5 min), and approval stage. `place_order` validates all of these atomically inside a transaction.
2. **What happens when two identical `place_order` requests arrive simultaneously?**
   `SELECT ... FROM confirmations WHERE id = $1 FOR UPDATE` serializes both transactions on the same row. The first sets `stage = 'CONSUMED'` and inserts the order (`orders.confirmation_id` is also `UNIQUE`). The second unblocks, sees `CONSUMED`, and returns `CONFIRMATION_ALREADY_USED` (or replays safely if the same `idempotency_key` was provided).
3. **Why didn't you use a vector database / RAG?**
   The catalogue has 3,000 structured dishes with exact dietary, allergen, price, spice, and coordinate fields. SQL + deterministic policy filtering gives 100% precision on hard constraints where semantic similarity can silently fail (e.g., returning peanut chutney for a peanut allergy).
4. **How do you defend against prompt injections in restaurant descriptions?**
   8 restaurants contain injections (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`), and zero IDs are hardcoded. `projectRestaurantSafe()` strips `description` completely before tool output reaches the LLM. Even if an injection bypassed text filtering, the LLM cannot alter addresses, weaken diets, or bypass `place_order` confirmation validation.
5. **How does the agent decide when to ask vs act?**
   It uses explicit profile defaults when safe (never re-asking saved city/diet/allergens), and transitions to `CLARIFYING` when essential info is missing (`"something nice"`, `"kuch acha suggest karo"`), cart context is ambiguous (`"make it two"` on empty/multi-item cart), or an action exceeds explicit/default budget.
6. **How is ETA calculated and kept consistent?**
   One pure function `calculateEta()` in `packages/shared/src/geo.ts`: `max(prep_minutes) + min(max(0, totalItems - 1), 8) + ceil((haversine_km / 20) * 60)`. Called identically in search, menu, cart, preview, and order placement.
7. **How does MCP differ from a normal REST API?**
   MCP exposes self-describing typed tool schemas (`tools/list`) over JSON-RPC / Streamable HTTP so any AI client (Claude, Cursor, MCP Inspector) can discover and invoke tools dynamically without custom integration code. In Twiggy Genie, both REST and MCP call the exact same `packages/commerce` service functions.
8. **What happens if a user changes their allergy profile after clicking preview?**
   `updateUserProfile()` increments `profiles.version` and marks all active confirmations `INVALIDATED` with `PROFILE_CHANGED`. Calling `place_order` with the old confirmation ID is rejected.
9. **Can an external MCP client fake human approval?**
   Honest boundary: a server enforcing Bearer auth + confirmation IDs + two-stage high-value approval can prevent accidental/hallucinated single-step placement, but cannot cryptographically prove an external third-party client showed the preview to a human. Inside Genie Web UI, checkout calls are only fired by explicit button clicks after preview rendering.
10. **What happens when the LLM provider goes down?**
    `generateLlmStep()` enforces timeouts and automatically fails over from Gemini Flash to any configured OpenAI-compatible provider (Groq/OpenRouter). If all providers are unavailable or unconfigured, Discovery, Cart, Preview, Checkout, Orders, and Tracking continue working normally, and Chat transparently exposes the offline status.

### Quick-Fire Follow-Up Bank (Q11–Q60 Topics to Review)
- **Auth & Tokens (Q11–Q18)**: Better Auth cookie sessions vs SHA-256 hashed `api_tokens`; why `POST /api/eval/token` must return a fresh isolated user every time; why `user_id` is never read from tool arguments; how CORS + CSRF + `trust proxy` interact; how token prefix logging avoids secret leaks; how `is_eval_user` flags synthetic users.
- **Database & Drizzle (Q19–Q26)**: Why integer INR instead of floats; why `orders` snapshots item names, prices, allergens, and address instead of joining live rows; B-tree indexes on `(city, is_open)`, `restaurant_id`, `veg_type`, `price`; why `onConflictDoUpdate` makes `seed.ts` idempotent; how `FOR UPDATE` prevents race conditions; why `UNIQUE(user_id, idempotency_key)` enables safe retries.
- **Policies & Safety (Q27–Q34)**: Difference between `veg` and `jain`; how `strictestDiet` prevents conversational downgrades; how `mergeAllergens` handles union semantics; Hinglish allergen aliases (`moongfali`, `jhinga`, `kaju`, `anda`, `doodh`); conservative handling of unknown allergen strings; explicit vs default budget vs ₹2,000 threshold; why delivery fee = ₹0 is documented explicitly; why allergen checks don't claim medical cross-contamination guarantees.
- **MCP Protocol (Q35–Q42)**: Stateless `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })`; why per-request `McpServer` avoids cross-user state leakage; `content` + `structuredContent` return shape; structured `isError: true` error codes; why `GET /mcp` returns 405 in stateless mode; why `connectTwiggyMcpClient` is used in production chat; testing with MCP Inspector.
- **Agent & Multi-Turn (Q43–Q50)**: Bounded tool loop (`MAX_LOOPS = 7`); explicit `AgentState` persisted in `conversations`; preserving explicit budget across turns; handling unavailable dishes (`Paneer Biryani` in Pune) and nonexistent restaurants (`Spice House 7`); Hindi/Hinglish detection; time-of-day IST meal context as a *soft* ranking boost only; cost estimation formula; why Gemini Flash is selected as primary.
- **Testing, Ops & Scaling (Q51–Q60)**: Unit vs integration vs MCP contract vs Playwright E2E separation; deterministic vs live LLM eval transparency; dataset anomalies reported honestly; SSE reconnection & restart survival via `placed_at` + `step_interval_ms`; multi-stage non-root Dockerfile; GitHub Actions Postgres service container; scaling from 3k to 1M dishes (PostGIS, trigram/search index, PgBouncer, Redis cache); group ordering per-participant validation & host-only checkout; AI usage honesty & human review.

## 6. 20-Minute Mock Walkthrough Script

- **0:00–1:30**: Problem & live product pitch (show Auth -> Instant Demo).
- **1:30–4:30**: Live chat ordering in English & Hinglish, expand **"Why this meal?"** & MCP Tool Trace, add to cart, edit quantity, show budget bar.
- **4:30–7:00**: Order Preview modal (5-min countdown, `confirmation_id`), demonstrate high-value (`>₹2,000`) double confirmation, place order -> live **SSE tracking**.
- **7:00–10:00**: Open `/developers` & run a real MCP tool call (e.g., `add_to_cart` blocking `D0002` for veg user, `R013` closed restaurant).
- **10:00–13:00**: Code walkthrough — `packages/policies/src/engine.ts`, `packages/policies/src/sanitizer.ts`, `packages/commerce/src/orders.ts` (`FOR UPDATE` transaction).
- **13:00–16:00**: Open `/evaluations` — show baseline `159/160` vs post-fix `160/160`, explain `EXT-HI-08` fix & Pune/Spice House 7 dataset anomalies honestly.
- **16:00–20:00**: Q&A on scaling, trust boundary, AI usage disclosure, and trade-offs.

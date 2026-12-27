# Twiggy Genie

[Try an isolated demo](https://twiggy-genie-9zhk.onrender.com/) · [Results](https://twiggy-genie-9zhk.onrender.com/evaluations) · [MCP guide](https://twiggy-genie-9zhk.onrender.com/developers) · [Architecture](ARCHITECTURE.md) · [Walkthrough](docs/INTERVIEW_PREPARATION.md)

Ask for a spicy vegetarian dinner under ₹300, see why each dish qualified, change the quantity and confirm a simulated delivery. Twiggy Genie uses the India AI Open 2026 catalogue of 3,000 dishes at 120 restaurants across six cities. No payment or real order is sent. The free host can take a minute to wake.

![Guided ordering with personalised picks](docs/after/chat.jpg)

| Find a meal | Review the bill | Follow delivery |
|---|---|---|
| ![Recommendations](docs/after/mobile-results.jpg) | ![Review](docs/after/mobile-checkout.jpg) | ![Tracking](docs/after/mobile-tracking.jpg) |

## Try it

Select **Try Instant Demo** for a fresh vegetarian Bengaluru profile excluding peanut. Or sign up with email and password to save preferences. Try “Bhai kuch spicy veg 900 ke andar”, “add the first one”, “isko do kar do”, then “preview order”. Check the total before approving. Ask “Mera order kahan hai?” or open Orders. Group Orders accepts separate diners through a shared invitation.

The deployed assistant uses Gemini 3.1 Flash-Lite for request interpretation, with English and Hinglish fallback rules and real MCP calls. Some Hindi phrases are recognised. Browser dictation requires permission and supported speech services. Always review the transcript. Menu allergen flags cannot verify kitchen practices or cross-contact. Images are [generated illustrations](docs/ASSETS.md).

## How it runs

React, Vite and Tailwind build the interface. Express serves the SPA, Better Auth sessions, REST, chat and tracking streams, and an authenticated MCP SDK endpoint. Chat uses a loopback Streamable HTTP client. Commerce and policy packages validate every purchase against PostgreSQL via Drizzle. The same origin hosts all public endpoints.

Use Node 24, pnpm 12.14.0 and PostgreSQL 16 or compatible. Create separate empty development and test databases. The optional Compose service creates the development database only. Set both URLs in a private root .env and generate an independent auth secret. Export these variables before running commands in workspace subdirectories.

```sh
cp .env.example .env
# Edit .env, using quoted shell-compatible values.
set -a
. ./.env
set +a
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate
pnpm db:seed
DATABASE_URL="$TEST_DATABASE_URL" pnpm db:migrate
DATABASE_URL="$TEST_DATABASE_URL" pnpm db:seed
pnpm dev
```

Open http://localhost:5173. For existing pre-refinement databases see [deployment and upgrades](docs/DEPLOYMENT.md). The optional GEMINI_API_KEY and GEMINI_MODEL enable interpretation. An alternative provider needs LLM_FALLBACK_API_KEY, LLM_FALLBACK_BASE_URL and LLM_FALLBACK_MODEL. Keep secrets out of the frontend.

## Connect an assistant

```sh
export RELEASE_URL=https://twiggy-genie-9zhk.onrender.com
curl -fsS -X POST "$RELEASE_URL/api/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Keep the returned token private. Connect to [the direct MCP endpoint](https://twiggy-genie-9zhk.onrender.com/mcp) with Streamable HTTP and an Authorization header containing Bearer followed by the token. Use the [developer guide](https://twiggy-genie-9zhk.onrender.com/developers) for copyable examples. In Inspector choose Connect, list tools and inspect the generated schemas. The SDK negotiates JSON and event streams. Stateless POST needs no session ID. Standalone GET and DELETE respond 405.

| Tool | Example arguments and result |
|---|---|
| search_restaurants | `{"query":"dosa","max_price":400}` returns eligible picks and exclusions |
| get_menu | `{"restaurant_id":"R001","eligible_only":true}` lists menu items |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` validates and updates one kitchen's cart |
| view_cart | `{}` returns limits, total and ETA |
| preview_order | `{}` revalidates and creates an expiring confirmation |
| place_order | `{"confirmation_id":"<approved preview>"}` places once |
| track_order | `{"order_id":"<placed id>"}` returns persisted events |
| cancel_order | Same ID, only during PLACED or ACCEPTED |

Above ₹2,000 collect two approvals and call acknowledge_high_value once for each before placement. A changed cart or expired preview needs a new review. Other helpers tighten restrictions, update, replace, remove or clear lines, and read history and preferences. The server cannot observe an external assistant's consent UI.

## Verification

```sh
pnpm typecheck
pnpm test:all
pnpm eval:deterministic
pnpm test:e2e
# Optional, with authorised model quota and local test data
pnpm eval:official
# Isolated simulated orders against the authorised release only
node packages/mcp/release-check.mjs
pnpm exec playwright test --config playwright.release.config.ts
node scripts/release-browser.mjs
```

[Recorded deterministic run](evals/results/latest.md) · [Case details](evals/results/latest.json) · [Acceptance evidence](docs/RELEASE_CHECKLIST.md)

175 Vitest checks and four browser journeys passed locally. All 40 official and 120 extended cases passed their assertions. Of these, 135 exercise conversation logic and 25 check services. This baseline uses the offline parser. Provider-enabled reports are written separately to evals/results/provider. This measures specific assertions, including justified refusals. There are 13 distinct official texts. Results do not predict hidden-task performance. No public endpoint runs paid evaluations.

[Requirements](docs/REQUIREMENTS_MATRIX.md) · [Known limits](docs/JUDGING.md) · [AI disclosure](AI_USAGE.md) · [Before](docs/before/) · [After](docs/after/)

The initial application was built with Google Antigravity. Codex assisted the refinement, test execution and deployment. Historical videos and screenshots in docs/demo and docs/screenshots predate this interface.

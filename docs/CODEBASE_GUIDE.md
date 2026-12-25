# Read the code in request order

Follow a single “spicy veg under ₹300” request and put a breakpoint at each handoff. Start in apps/web/src and follow the relative paths below.

| Files | Responsibility |
|---|---|
| main.tsx, App.tsx, index.css | Mount React, own navigation and query state, coordinate demo, cart, checkout and order dialogs, and define visual tokens. |
| pages/AuthPage.tsx, OnboardingPage.tsx, PreferencesPage.tsx | Demo, account forms, dietary requirements, addresses, budget and preference reset. |
| pages/ChatPage.tsx, components/VoiceControl.tsx | Compose text, edit speech results, parse streamed events, persist messages through the server and replay responses. |
| components/MealPicks.tsx, RecommendationCard.tsx, DishImage.tsx, lib/food.ts | Contextual picks, tab feedback, audit counts and normalized image mapping. |
| pages/DiscoverPage.tsx, GroupsPage.tsx, OrdersPage.tsx | Catalogue and menus, invite polling and contribution controls, order history. |
| components/CartPanel.tsx, CheckoutModal.tsx, OrderTrackingModal.tsx, Dialog.tsx | Line controls, budget, high-value approval, SSE reconnection and accessible dialogs. |
| pages/DevelopersPage.tsx, EvaluationsPage.tsx | Mint isolated test credentials and inspect read-only recorded cases. |
| lib/api.ts, lib/types.ts, components/BrandMark.tsx | Bearer storage and requests, response contracts and identity. |

From the repository root, each package's implementation lives in src/.

| Files | What to inspect |
|---|---|
| apps/server/src/index.ts, config.ts, auth.ts, middleware.ts, logger.ts | Listen on PORT, require production settings, create Better Auth, resolve a bearer or cookie, redact logs. |
| apps/server/src/app.ts | createApp mounts token, MCP, profile, cart, chat, orders, groups, results and static routes. Chat loads owned history, issues an internal bearer for a signed-in browser and stores result metadata. |
| packages/agent/src/parser.ts, state.ts | parseDeterministicConstraints extracts filters and control phrases. deriveNextAgentState maps actual results to UI state. |
| packages/agent/src/prompt.ts, providers.ts, orchestrator.ts | applyProposal checks a bounded interpretation. generateLlmStep manages optional provider calls. runGenieTurn coordinates tools and consent. |
| packages/mcp/src/client.ts, server.ts, outputs.ts | connectTwiggyMcpClient uses StreamableHTTPClientTransport. createTwiggyMcpServer registers tools scoped to one user. runWithTrace records results. |
| packages/commerce/src/auth-tokens.ts, profiles.ts | Create isolated users, hash opaque tokens and version profile and address edits. |
| packages/commerce/src/catalog.ts, ranking.ts, preferences.ts | searchRestaurants filters and ranks, diversify separates variants, planMeals enumerates single-kitchen combinations, updatePreferencesFromOrder records personal choices. |
| packages/commerce/src/cart.ts, transactions.ts | cartRestrictions combines strict limits. tightenCart, quantity changes and replacement serialize through a stable user lock. |
| packages/commerce/src/confirmations.ts, orders.ts | previewOrder persists snapshots. acknowledgeHighValueConfirmation advances one stage. placeOrder validates under lock. syncOrderLifecycle catches up events. |
| packages/commerce/src/groupOrders.ts, groupLines.ts, toolLog.ts | Check ownership, revalidate guest and host rules, and store tool telemetry. |
| packages/database/src/schema.ts, client.ts, seed.ts | Drizzle tables, foreign keys and unique indexes, pooled database connection and official ID upserts. |
| packages/policies/src/engine.ts, sanitizer.ts | Diet intersection, exclusions, budgets, public catalogue projection and trace redaction. |
| packages/shared/src/constants.ts, schemas.ts, geo.ts, allergens.ts, timeContext.ts, errors.ts | Shared contracts, city centres, ETA, alias normalization, IST context and public error vocabulary. |
| evals/runner/cli.ts, oracle.ts, publish.ts, report.ts and evals/extended/cases.ts | Run local HTTP and service checks, compare source catalogue, publish reviewed evidence and display Markdown. |

Study tests/integration/agent.test.ts for conversation examples, safety.test.ts and commerce.test.ts for checkout invariants, tests/mcp for SDK contracts and tests/e2e for complete browser paths. packages/mcp/release-check.mjs deliberately avoids the application's client wrapper.

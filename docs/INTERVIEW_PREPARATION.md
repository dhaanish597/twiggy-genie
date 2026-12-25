# Twiggy Genie technical rehearsal

Use this as a study script. Check the actual release status before the interview. Describe a local run as local. Only claim live model, microphone or public deployment results if you have separately verified those paths.

## First minute

> Twiggy Genie turns a food request into a reviewable, simulated order across six Indian cities. Try asking for a spicy vegetarian meal under ₹300 within half an hour, with no peanuts listed. The app checks the menu, estimates travel from the delivery address, and shows why each recommendation survived the filters. The web assistant calls the same authenticated MCP tools as an external evaluator. An optional language model interprets food requests. The application controls cart writes, calculates the bill, and requires a fresh preview before accepting confirmation. An order above ₹2,000 needs another approval. PostgreSQL stores the order, so reopening the page can recover its simulated delivery progress. The interesting engineering question is how to keep those promises when a user changes their mind or clicks twice.

## Three-minute architecture explanation

**Minute one — identity and transport.** Open [app.ts](../apps/server/src/app.ts). React talks to Express. Web sign-in uses Better Auth. An evaluator can create an isolated profile through `POST /api/eval/token`. The chat route resolves identity, reads conversation context and calls [runGenieTurn](../packages/agent/src/orchestrator.ts). Its SDK client uses authenticated HTTP even when the client and server run on the same machine. Show `tools/list` in the developer workflow.

**Minute two — choice and policy.** A deterministic parser recognizes explicit commands and constraints. A configured model may supply additional search filters through a limited structured function. Walk through [applyProposal](../packages/agent/src/prompt.ts), [searchRestaurants](../packages/commerce/src/catalog.ts) and [validateDishEligibility](../packages/policies/src/engine.ts). Explain one rejection, then explain how the survivors are sorted. Point out why a restaurant description never becomes an instruction.

**Minute three — money and state.** A cart mutation changes its version. [previewOrder](../packages/commerce/src/confirmations.ts) takes a snapshot. [placeOrder](../packages/commerce/src/orders.ts) locks the account and confirmation, rechecks live data, writes the order and consumes the confirmation in one transaction. A transaction makes these changes succeed together or roll back together. Delivery stages are simulated from stored timestamps. Streaming lets the browser display changes without a manual refresh.

## Five-minute live demonstration

| Time | Action and evidence |
| --- | --- |
| 0–1 min | Open a fresh demo. Check city, diet and allergens. In Bengaluru try “Bhai spicy veg 800 ke andar, peanuts bilkul nahi chahiye”. Show the returned restaurant, ETA and menu evidence. |
| 1–2 min | Expand the explanation and real tool activity. Ask “Show cheaper options”. If none qualify, explain the preserved constraints and return to a fresh search. |
| 2–3 min | Send “Add the first one”, then “Preview order”. Read the quantity, address and total. Try “Yes but make it two”. Show a changed preview or the explicit budget rejection. |
| 3–4 min | Send “Don't place it yet”, then “yes”. Show that nothing is bought. Ask for a new preview, deliberately confirm and ask “Mera order kahan hai?”. Reopen Orders to show persistence. |
| 4–5 min | Open `/developers` and `/evaluations`. Explain how independent clients connect. Pick one real result, identify the mode and read its evidence. Keep tokens off camera. |

Use the remaining eleven minutes for the transaction, recommendation maths, regressions and questions. If speech is available, dictate a search, correct the transcript and deliberately send it. Keep the keyboard path ready. For a high-value demonstration start a fresh, uncapped cart, request “Order 30 masala dosas” in Bengaluru, add the first result, check the total and deliberately send two separate approvals only if it exceeds ₹2,000.

## Questions and follow-ups

### System and identity

Read [auth.ts](../apps/server/src/auth.ts), [middleware.ts](../apps/server/src/middleware.ts), [auth-tokens.ts](../packages/commerce/src/auth-tokens.ts) and [schema.ts](../packages/database/src/schema.ts).

1. **Why keep TypeScript throughout?** React, Express and the SDK can share field definitions. Zod still validates incoming JSON at runtime because TypeScript types disappear at build time.
2. **Why a modular monolith?** One server simplifies routing, deployment and streaming. Separating policy, commerce, transport and orchestration into packages gives each boundary its own tests.
3. **Why PostgreSQL?** An order spans multiple rows. Transactions, row locks, foreign keys and unique indexes let the database enforce invariants even across different app processes.
4. **What connects a user to a meal?** A user has a profile and addresses. A cart points to a user and restaurant. Cart lines reference dishes. An order keeps line snapshots that survive menu changes.
5. **What does Better Auth handle?** Email/password login and session management. The server uses the authenticated identity to scope business queries.
6. **How does an evaluator get a clean cart?** `createEvalUserWithToken` creates a separate user for each request with that user's diet, allergens, city and optional budget. Identical inputs still produce separate identities.
7. **Why send a bearer token?** External clients need an authentication mechanism independent of browser cookies. Possession conveys access, so use HTTPS and protect the token.
8. **What does the database store for that token?** `createApiToken` generates 24 random bytes and stores a SHA-256 digest, a short prefix and metadata. Lookup checks the digest, expiry and revocation.
9. **Is that a password storage recipe?** No. A uniformly random token and a human password have different properties. Password management belongs to the authentication library.
10. **Can a tool choose another customer's user ID?** Tool handlers receive the authenticated user from server context. Order, profile and cart lookups must still verify ownership. Refer to [commerce integration tests](../tests/integration/commerce.test.ts).
11. **What if the evaluation request has no coordinates?** The address uses the selected city's representative centre from [constants.ts](../packages/shared/src/constants.ts). This makes estimates reproducible but approximate.
12. **Where are the official IDs preserved?** [seed.ts](../packages/database/src/seed.ts) imports restaurants and dishes using their original IDs. Reseeding updates catalogue records by key. Never run a destructive reset against production.

### MCP and the conversational agent

Read [server.ts](../packages/mcp/src/server.ts), [outputs.ts](../packages/mcp/src/outputs.ts), [client.ts](../packages/mcp/src/client.ts), [parser.ts](../packages/agent/src/parser.ts), [orchestrator.ts](../packages/agent/src/orchestrator.ts) and [providers.ts](../packages/agent/src/providers.ts).

13. **Why MCP alongside REST?** A generic client can discover named operations and schemas at runtime through `tools/list` and invoke them through `tools/call`. The web UI can still use conventional REST for controls.
14. **Which tools are required?** Search with `search_restaurants`, inspect `get_menu`, mutate `add_to_cart`, read `view_cart`, then `preview_order`, `place_order`, `track_order` and `cancel_order`.
15. **How would you demonstrate actual MCP use?** Trace the chat route to `connectTwiggyMcpClient` and its Streamable HTTP transport. Run [the SDK contract test](../tests/mcp/mcp-contract.test.ts) against a listening server.
16. **Does a stateless endpoint forget the cart?** Only transport objects are request-scoped. The authenticated user's cart, previews and messages are persisted in PostgreSQL.
17. **Why might GET on MCP return 405?** This implementation accepts client messages by POST without a separate long-lived server-initiated message stream. The order status SSE route is separate.
18. **What does a tool return?** Successful responses carry structured data plus JSON text for text consumers. Zod output schemas check core fields. Policy failures identify the specific rejection so the caller can recover.
19. **Where is the LLM useful?** A configured provider can translate varied phrasing into a structured meal proposal. `applyProposal` validates fields, merges restrictions and preserves explicit constraints already parsed.
20. **Can the model place a purchase?** The model's only declared function is `interpret_meal`. Its arguments cannot name a write tool or confirmation ID. The orchestrator separately recognizes user actions and invokes MCP.
21. **Why give the model so little context?** The current message and structured filters are sufficient for many requests. Excluding raw menus, delivery addresses and checkout IDs reduces unnecessary token use and exposure. Users can still type private information, so this is no guarantee of anonymity.
22. **Is every turn model-driven?** No. Confirmation, edits and tracking follow explicit commands. A deterministic search parser is also available. Read the mode on the individual response before claiming a live inference.
23. **What happens if Gemini times out?** The adapter aborts after the configured request timeout and can try a configured OpenAI-compatible fallback. Where permitted, the orchestrator falls back to deterministic parsing. Strict mode reports a failure.
24. **How is the workload bounded?** The orchestrator limits tool calls to six per turn and requests one structured interpretation on applicable turns. A provider retry can still add latency.
25. **When should Genie ask a question?** A vague craving needs a direction. A quantity edit without a target needs a dish. A specific search with sufficient filters can proceed immediately.
26. **How does “Isko do kar do” work?** The parser identifies a quantity edit. The agent reads the cart, resolves the target, then asks the commerce service to update it under active limits. If the target is unclear, it asks.
27. **What does “Yes but make it two” authorize?** A quantity change. The anchored confirmation grammar cannot accept that full sentence as consent. A successful edit following a preview produces a new preview.
28. **What happens to “Don't place it yet” followed by “yes”?** A hold clears the conversational pending ID. An unqualified yes needs a fresh preview. This does not revoke another client's independent credentials.
29. **Can the app handle arbitrary Hinglish?** The parser covers common Romanized phrases and aliases. Free-form language still has gaps. Native Hindi transcription support depends on the browser and model interpretation.
30. **What is stored between turns?** [state.ts](../packages/agent/src/state.ts) defines filters, previously suggested IDs, quantities, the top candidate, pending confirmation and last order reference. Conversation context is distinct from the authoritative cart.

### Recommendations and planning

Read [catalog.ts](../packages/commerce/src/catalog.ts), [preferences.ts](../packages/commerce/src/preferences.ts), [ranking.ts](../packages/commerce/src/ranking.ts), [geo.ts](../packages/shared/src/geo.ts) and [timeContext.ts](../packages/shared/src/timeContext.ts).

31. **What runs before ranking?** The service narrows the city and open kitchens, applies requested cuisine and restaurant restrictions, checks diet and allergens, then checks exclusions, price, ETA, spice and query match.
32. **What is the scoring equation?** Divide the weighted sum by 100. The weights are 22 for dish rating, 10 for venue rating, 18 for query match, 10 each for price and speed, 8 each for IST context, spice and repeat purchases, and 6 for cuisine history.
33. **What makes the terms comparable?** Divide ratings by five and query points by ten. Value is `max(0, 1 − price / reference)` and speed is `max(0, 1 − ETA / 60)`. Repeat and cuisine shares are capped at one.
34. **What is the price reference?** In priority order, the explicit cap, profile budget, learned typical spend or ₹500. Only an explicit cap is a hard ceiling. The fallback is a ranking parameter.
35. **How do you handle cold start?** History terms contribute zero. Ratings, price, ETA, current meal window and any explicit taste preferences still distinguish options.
36. **What does “personalized” mean here?** `updatePreferencesFromOrder` accumulates dish quantities, cuisine counts, mean spend and average spice. This is deterministic memory. Resetting learned preferences removes the aggregate and preserves order history.
37. **How does feedback affect the next request?** “Cheaper” sets a cap below the previous top option. “Faster” reduces the ETA limit. “Show alternatives” excludes recent IDs. These are conversation-level signals.
38. **Could timing make an unsafe dish appear?** IST slot matching adds at most eight points to a surviving candidate. A filtered dish never enters that calculation.
39. **Why do two similarly named dishes appear at different ranks?** `diversify` promotes one variant of each base name before repeats in relevance mode. Explicit price or speed sorting retains its selected order.
40. **Is the filtering breakdown a partition?** A dish may violate both diet and allergen rules. Those counters can overlap. The actual survivor count is incremented separately.
41. **What is the travel formula?** The Haversine formula estimates distance on a sphere. Travel minutes are rounded up at 20 km/h, then added to the longest preparation time and a one-minute-per-extra-item buffer capped at eight minutes.
42. **Give a worked ETA.** At 4 km, travel takes 12 minutes. Two portions with maximum prep of 15 minutes take an estimated `12 + 15 + 1 = 28` minutes. Traffic and real couriers are outside the simulation.
43. **How does meal planning work?** `planMeals` groups eligible dishes by restaurant and tries one or two main dishes with integer quantity splits, plus one shared dessert when requested. It compares average utility with a small bonus for balanced variety.
44. **What is its complexity?** For R kitchens, D mains per kitchen, P servings and S eligible sweets, time is bounded by `O(R × D² × P × (S + 1))`. Grouping uses linear storage in the candidates. The search keeps one best plan per kitchen.
45. **Is the planner globally optimal?** Only within its bounded menu template and score. It cannot choose three different mains or combine restaurants. A Jain request for one diner conservatively restricts the whole suggested meal.
46. **Why skip a vector database?** Most filters are exact structured fields on 3,000 records. Embeddings could later help retrieve unusual dish synonyms. Any semantic shortlist would still pass through the same policy checks.

### Safety and transactions

Read [engine.ts](../packages/policies/src/engine.ts), [sanitizer.ts](../packages/policies/src/sanitizer.ts), [transactions.ts](../packages/commerce/src/transactions.ts), [cart.ts](../packages/commerce/src/cart.ts), [confirmations.ts](../packages/commerce/src/confirmations.ts) and [orders.ts](../packages/commerce/src/orders.ts).

47. **Why must confirmation live in application code?** Every client can call the server independently. A prompt can describe expected behavior, while a transaction can actually reject an expired, stale or unauthorized checkout.
48. **How are diets combined?** `strictestDiet` retains the more restrictive profile or session setting. Jain requires both vegetarian classification and the Jain-friendly flag. Eggetarian permits veg and egg.
49. **How are allergies combined?** Normalize aliases and union saved and conversational exclusions. Compare that set to the supplied dish allergen list. Missing metadata and kitchen cross-contact remain real limits.
50. **How does prompt injection fail here?** Search selects allowed fields and safe projections omit descriptions. Model interpretation runs without catalogue descriptions. A hostile instruction in restaurant text cannot supply a checkout action.
51. **Can a lower price bypass a changed preview?** No. Final checkout compares line-level IDs, names, quantities, prices and dietary snapshots. Even two offsetting price changes can invalidate the preview.
52. **What does the preview bind?** It records the user, cart and version, profile version, address and version, restaurant, lines, totals, stage and expiration. A new preview supersedes previous active ones.
53. **Is ₹2,000 itself high value?** The additional rule starts above ₹2,000. The approval stages are `PENDING → FIRST_APPROVED → READY_FOR_ORDER`. A high-value boolean alone cannot substitute for these transitions.
54. **How do concurrent checkouts avoid duplicates?** A user-row lock serializes competing operations and `FOR UPDATE` locks the confirmation. The transaction consumes it once. A unique index on the order's confirmation is a second safeguard.
55. **What if the response disappears after commit?** Retry the same personal confirmation with the original idempotency key if one was supplied, or query history. Reuse of that key for a different confirmation is rejected.
56. **What is the external client's trust boundary?** The server checks identity, validity, stage and current data. It cannot prove a separate external client displayed the preview or obtained genuine human consent. A real payment system would need stronger trusted authorization.
57. **What if an edit fails halfway through replacement?** The remove and add run inside the outer serialized transaction. An invalid replacement rolls back the removal.
58. **When can an order be cancelled?** The simulator permits cancellation while placed or accepted. It advances persisted state before deciding, so a stale browser cannot extend that window.

### Product, testing and operations

Read [VoiceControl.tsx](../apps/web/src/components/VoiceControl.tsx), [OrderTrackingModal.tsx](../apps/web/src/components/OrderTrackingModal.tsx), [groupLines.ts](../packages/commerce/src/groupLines.ts), [groupOrders.ts](../packages/commerce/src/groupOrders.ts), [cli.ts](../evals/runner/cli.ts), [Dockerfile](../Dockerfile) and [AI usage](../AI_USAGE.md).

59. **Could background speech buy dinner?** Speech recognition fills editable text. Users must send it deliberately, and the same checkout grammar still applies. Starting recognition stops synthesis to reduce feedback.
60. **What if the microphone fails?** The hook checks browser support, exposes errors, allows stopping and times out after 30 seconds. Typing remains available. A mocked transcript cannot verify a real microphone.
61. **What is streamed?** Chat sends status, tool activity and a completed text delta/result over SSE. This is distinct from token-by-token model streaming. Tracking streams order updates separately.
62. **What survives a restart?** PostgreSQL stores placed time and the step interval. `syncOrderLifecycle` reconstructs elapsed stages. The browser can reconnect with backoff and fetch state again.
63. **Can group participants edit another contribution?** Membership ties each contribution to an authenticated user. Group mutation checks ownership. `groupLines` rechecks each participant before merging duplicate dish IDs. The host's restrictions apply too.
64. **What invalidates a group checkout?** Basket changes clear the pending token. Checkout checks the group, host, invite validity and current contributions. Invitations expire after 24 hours.
65. **How do you measure success?** Read each official expectation next to the observed response, tool results and failure reason. Report safety violations separately. A safe refusal to an impossible request still needs a useful explanation.
66. **What was a genuine failure?** During refinement a nested async preview returned its promise and the surrounding `finally` closed the MCP connection early. Awaiting the nested operation before cleanup fixed it. [Integration tests](../tests/integration/agent.test.ts) exercise preview, edits and approval through HTTP.
67. **What did the earlier evaluation miss?** An empty recommendation list could pass checks that only looped over returned dishes. The earlier runner also hit a token rate limit during a full run. See [the audit](FINAL_AUDIT.md). Inspect individual cases before quoting a percentage.
68. **How should model cost be reported?** Multiply input and output token counts by their respective model rate estimates per million, then divide by one million. This is an estimate. Deterministic runs provide no evidence of model cost or live model latency.
69. **Which code did AI produce?** Antigravity assisted the original implementation. Codex assisted refinement, review, tests and documentation. Cite the usage log and describe only human work you personally performed.
70. **How was generated code checked?** Separate pure parser and policy tests, PostgreSQL integration tests, SDK traffic, browser flows and recorded evaluations. State which checks ran in the target environment and which remain unverified.
71. **How would a million dishes change search?** Push more filtering into indexed SQL, shortlist by region and text, paginate results, benchmark query plans and retain final eligibility checks. Measure ranking quality before reducing candidate counts.
72. **How would 100,000 simultaneous users change deployment?** Benchmark first. Replicate stateless HTTP workers, bound database connections, coordinate shared rate limits, distribute tracking updates and isolate inference queues. A per-user lock preserves checkout consistency across workers.
73. **Why deploy frontend and backend together?** Express can serve the built SPA, MCP and both streams on one origin. That simplifies cookie handling and routing. Persistent PostgreSQL remains external to the app process.
74. **What would you monitor?** Public health and database latency, anonymous token creation, SDK discovery, provider errors, stream reconnects, certificate validity, quotas and storage. Use synthetic accounts and keep secrets out of monitoring logs.
75. **What are the largest remaining limits?** Simulated fulfillment, supplied allergen metadata, bounded natural-language coverage, browser-specific speech and limited planner templates. Check the current release checklist before describing hosting or live inference availability.

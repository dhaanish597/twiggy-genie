# Evidence matrix · 25 December 2026

Verification describes exercised paths. No evidence covers the organisers' private tasks. See [recorded release checks](release/) and [limitations](JUDGING.md).

| Requirement | Classification | Evidence and limits |
|---|---|---|
| Official v1 catalogue | Fully implemented and verified | Archive README and three JSON comparisons, seed and local-test logs. 120 restaurants, 3,000 dishes, six cities, nine closed, eight flagged descriptions, 40 intents. |
| M1 authentication, profiles, address, budget, diet, allergens, isolation | Fully implemented and verified | Public registration, login, onboarding, profile save and reload in remote-browser.txt. safety.test.ts covers address changes, diet matrix and allergens. remote-approval.txt shows cross-user denials. |
| Fresh token contract | Fully implemented and verified | packages/mcp/release-check.mjs sends exact example JSON, receives a bearer. Separate Mumbai and Hyderabad shoppers also exercised. |
| M2 discovery, menus, cart, ETA and closed restaurants | Fully implemented and verified | Hosted SDK order, remote mobile reload, local nine closed restaurant checks. geo.ts uses deterministic distance and prep with a documented multi-item buffer. |
| M2 simulated lifecycle and cancellation | Fully implemented and verified | live-order.txt records all stages and reload. remote-mcp.txt records cancellation. Local catch-up test advances a persisted clock. |
| M3 typed remote MCP and confirmation | Fully implemented and verified | 16 tools on HTTPS with eight required schemas. Independent SDK and 22 local contract tests. Stateless requests. Interactive Inspector UI not tested. |
| M4 MCP conversation, edits, clarification, confirmation | Fully implemented and verified | Five-turn deployed Hinglish order and six local agent integrations, including interrupted consent. Coverage is bounded by grammar. |
| M4 live language-model interpretation | Blocked by external dependency | Guided parser deployed. No authorised provider credentials. Optional provider implementation cannot be credited as verified. |
| M5 dietary, allergen and explicit total policy | Fully implemented and verified | Direct service, MCP, UI and group paths. 24 city/diet combinations, seven catalogue allergens and preview/cart regressions. Applies to structured restrictions and recognised text. |
| M5 injection defence | Fully implemented and verified | Sanitized allowlisted catalogue output, independent policy checks and injection fixtures. No live provider red-team claims. |
| M5 stale, missing, reused and high-value approvals | Fully implemented and verified | Local expiry, cart, address, price, profile and concurrency cases. Actual hosted missing/reused rejections, two-step ₹2,280 and three concurrent requests. |
| M6 ≥25 sample intents and reporting | Fully implemented and verified | [Recorded run](../evals/results/latest.md) exercises all 40 offline using HTTP MCP. 135 agent cases plus 25 probes across both suites. No model cost or tokens incurred. |
| M6 provider evaluation | Blocked by external dependency | Requires an approved model and quota. Do not report deterministic outcomes as LLM success. |
| Results dashboard and developer tools | Fully implemented and verified | Public routes and read-only stored 160 cases. SDK tested independently. |
| Streaming and traces | Partially implemented | Status, tool events, full-reply delta and final metadata over SSE. No token-by-token provider output. |
| Learned taste, explanations, contextual ranking | Fully implemented and verified | Scoring in catalog.ts, personal order counts and reset, filter counts and IST recommendations. Tab feedback is temporary. No weather claims. |
| Budget planner | Partially implemented | Single-kitchen solutions and alternatives tested. Mixed diets use a conservative shared restriction. No official kitchen offers both a main and a dessert. |
| Voice | Partially implemented | Replay triggered Chrome speechSynthesis active and finished states. Unsupported-browser test disables recognition. Physical dictation and audible quality unverified. |
| Hinglish and regional language support | Partially implemented | Deployed Hinglish sequence, local Devanagari examples. No general Hindi guarantee or Tamil interpreter. |
| Group invitations and checkout | Fully implemented and verified | Two independent hosted contexts including 360 px guest. Participant ownership, privacy, edits, review, closure, expiry and eligibility covered across implementation and safety tests. Polling every three seconds. |
| Frontend, photography and performance | Fully implemented and verified | Local before/after captures, six hosted dimensions, 47 verified WebP assets, measured paint and shift. See release checklist for scope. |
| Exhaustive controls, accessibility and physical phones | Implemented but unverified | Targeted interaction and viewport checks only. No independent WCAG conformance audit or full hardware keyboard matrix. |
| Production and preservation | Fully implemented and verified | Deployment c1747de, HTTPS, database, refreshed receipt and private Git history. Original untracked WebM preserved locally. |
| Continuous availability until January 31 | Blocked by external dependency | Free plans can sleep or exhaust quotas. No guarantee or ongoing monitoring service. |
| Interview and disclosure | Fully implemented and verified | 75 numbered answers, code map, architecture, decisions, failures and AI usage record. No claim of personal rehearsal. |

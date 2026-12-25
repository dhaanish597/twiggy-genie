# Release gate · December 25, 2026

**Deployed in guided mode.** [Application](https://twiggy-genie-9zhk.onrender.com/) · [Developer guide](https://twiggy-genie-9zhk.onrender.com/developers) · [Dashboard](https://twiggy-genie-9zhk.onrender.com/evaluations). Application revision c1747de. Later changes concern tests, configuration examples and documentation. The remote service uses the same origin for /api/eval/token and /mcp.

## Verified

- [x] Preserved original commits and local untracked video. Checked official JSON and README against the archive. See FINAL_AUDIT.md and DATASET_AUDIT.md.
- [x] Production build, all package type checks and 173 Vitest cases. Breakdown is 67 unit, 84 integration and 22 MCP. See [local evidence](release/local-tests.txt).
- [x] Four local Playwright tests and [four independent hosted journeys](release/remote-browser.txt) using fresh contexts. Email signup, onboarding, profile, login and sign-out, instant demo, desktop order, mobile cart, budget denial, unsupported recognition and two group sessions.
- [x] Public bearer issuance, SDK discovery, all eight calls, missing and reused ID denial, tracking and cancellation. [SDK log](release/remote-mcp.txt).
- [x] Hosted ₹2,280 checkout with two separate approvals, three concurrent calls and one placement. Another user could neither place nor track. [Approval log](release/remote-approval.txt).
- [x] Local tests for closure, diet, allergens, budget, versioning, expiry, price changes, session limits, group ownership and replay. Confirmed user-scoped pending previews and retained limits.
- [x] [Hosted five-turn conversation](release/live-order.txt), actual MCP traces, “Isko do kar do”, explicit confirmation, reload, every simulated delivery stage over SSE and delivered receipt after a second reload.
- [x] Recommendation evidence, preference memory, party planner, IST slots and clarification. Checked safe refusal when constraints conflict. Seven catalogue allergen types only.
- [x] Public dashboard record evalrun_bcd75a94299c17a2524d matches the final local 160-case report. All 40 official and 120 extended passed recorded assertions with zero flagged diet, allergen, budget, unauthorised or duplicate-order events. 1.83 MCP calls per conversational case. All-case mean 13 ms, median 12 ms, p95 28 ms on local PostgreSQL. Zero model input and output tokens and $0 inference. See [JSON](../evals/results/latest.json). Deterministic evaluation cannot establish provider performance.
- [x] Six hosted viewport checks and screenshot review. 47 hosted WebPs matched their local bytes including all 46 normalized dish families and the welcome photo. No missing loaded image or horizontal overflow in measured demo states.
- [x] Dependency audit, redacted secret scan, CI automation, Render build, Neon migration, seed, release instructions, rollback, architecture, AI disclosure and interview guide. No paid resources purchased. [GitHub CI](https://github.com/dhaanish597/twiggy-genie/actions/runs/51803987312).

## Browser measurements

Two sequential headless Chromium passes against a running public service. Each dimension used a new context without simulated CPU or network throttling. Observers covered initial welcome paint to network idle. Picks measures elapsed time from demo click to the first visible Add control. These are individual lab samples, not Lighthouse or real-user percentiles. In the first pass some photos were still decoding when captured. The repeat explicitly awaited image decode. [First measurements](release/browser-first.jsonl) · [repeat](release/browser.jsonl).

| Pixels | LCP first / repeat ms | CLS both | Demo to picks first / repeat ms |
|---|---:|---:|---:|
| 1920 × 1080 | 1764 / 756 | 0 | 1859 / 826 |
| 1440 × 900 | 1336 / 864 | 0 | 1328 / 843 |
| 1280 × 800 | 1616 / 860 | 0 | 1350 / 837 |
| 768 × 1024 | 952 / 676 | 0 | 1334 / 833 |
| 390 × 844 | 952 / 784 | 0 | 836 / 847 |
| 360 × 800 | 780 / 692 | 0 | 1347 / 845 |

Vite entry JS grew from 475.48 to 490.58 kB, gzip from 147.48 to 154.11 kB. A separate cold request exceeded 12 seconds. No baseline LCP was captured. [Hosted screenshots](release/) · [original](before/) · [refinement](after/).

## Remaining verification and external dependencies

- [ ] Authorised provider key and free or approved quota for real-model evaluation, model selection and HTTPS conversation. Inspect per-turn mode, including fallbacks. The public app currently runs the controller and MCP without inference.
- [ ] Physical speech input, transcript accuracy, microphone permission UX and audible quality on a supported device. Headless Chrome exposed 180 voices and transitioned through speaking and finished after Replay. Chromium also passed the explicit unsupported-browser fallback test.
- [ ] Full physical-device accessibility, every possible button state and long-running load/availability testing. No universal no-defect or secret-free guarantee. A stable service through January 31 depends on quotas and host availability. Use [operations guidance](DEPLOYMENT.md).
- [ ] Human walkthrough and competition form. No submission has been made. Repository access is private. Provide reviewer access if required by the organisers.

See [independent review](JUDGING.md) for the earlier 76 base + 13 bonus estimate. Since that review, the application added explicit negative ingredient parsing and script clarification, tightened existing carts, separated probe steps from MCP calls, expanded repeated conversational cases, corrected selected-card price comparisons and explained infeasible dessert plans. No score increase is assumed.

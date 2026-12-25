# Independent judging rehearsal · 25 December 2026

**Internal estimate for the working project at 7c7aabe: 76/100 base + 13/30 bonus = 89/100 after the cap.** No prediction of rank or walkthrough marks. The unseen competition tasks, external evaluator's client and bonus rubric remain unknown. If bonus points are withheld, use 76. The interview is a separate half of the final result.

## Evidence boundary

I used the official JavaScript SDK Client and StreamableHTTPClientTransport directly, without the application's MCP wrapper, against the public HTTPS service at [Twiggy Genie](https://twiggy-genie-9zhk.onrender.com/). The public deployment was transitioning between revisions, so the remote observation does not pin a Git SHA. I requested a fresh Mumbai Jain profile excluding dairy and peanut with a ₹500 default. POST /api/eval/token returned 201. The SDK listed 15 tools, all with object input and output schemas. I searched with a ₹350 ceiling, checked the menu, added one Sprouts Chaat D2729 and reviewed the cart. The preview and order both totalled ₹338. Tracking showed PLACED and cancellation returned CANCELLED. No real payment or delivery occurred.

The public health response showed a connected database and no language model. The public evaluation endpoint surfaced the deterministic run evalrun_1d861b182db5adcca447. I inspected the recorded local logs for 164 passing Vitest cases and four passing Playwright tests, including two independent group browsers. I independently exercised parser examples and checked the official catalogue. I did not operate a physical microphone or validate provider billing.

| Area | Award | Confidence | Evidence and reason for deductions |
| --- | ---: | --- | --- |
| Authentication and data | 8/10 | High | Fresh remote token and scoped profile. Local signup, onboarding, reload and isolation tests. No prolonged session expiry or cross-device account study. |
| Commerce | 13/15 | High | Public order and cancellation balanced to the rupee. Transactional revalidation in orders.ts and server-side elapsed-time simulation. Additional long-running lifecycle and restart observations would improve confidence. |
| MCP | 18/20 | High | All eight mandatory calls succeeded independently. Typed SDK outputs and 22 local contract checks. Cold starts and the organisers' client timeout remain uncertain. |
| Agent | 10/20 | Medium | The real MCP client handles mutations. Six-call bound, explicit confirmation grammar, planner and conversational context. Provider absent. Free-form language handling still has gaps. |
| Guardrails | 12/15 | Medium | Versioned confirmations, row locks, closed restaurants, duplicate and high-value checks, restricted catalogue projections. Natural-language exclusions can be lost before structured policy checks. External clients must faithfully convey approval. |
| Evaluations | 7/10 | Medium | Recorded single-turn official 40/40 plus 120 extended passes, with no flagged violations. No live inference. Repeated fixtures and incomplete semantic checks limit the result. |
| Engineering | 8/10 | Medium | Local build, types, 59 unit, 83 integration, 22 MCP and four browser cases. Initial CI failed with a runner rate limit. Require fresh green CI and fresh HTTPS checks after deployment. |
| Bonus | 13/30 | Medium-low | Hinglish, IST ranking, local host/guest ordering and speech controls. Device recognition and spoken output unverified. Browser mocks count only for fallback UX. |

## Ten priorities at review time

These observations belong to the snapshot above. Consult the release checklist for later fixes. File paths and line numbers refer to that snapshot.

1. **Enable actual language interpretation.** Public health returned configured=false. In packages/agent/src/orchestrator.ts lines 277–304 generation is conditional. Run an approved provider suite and separate provider successes from fallback turns before claiming live-model coverage.
2. **Recognise exclusions before interpreting a stop request.** In packages/agent/src/parser.ts lines 140–147, “Don't include peanuts in my order” returned hold without a peanut filter. “Peanut allergy” also produced no allergen. Preserve recognised restrictions on a hold, test the next turn with an unrestricted profile, and clarify uncertain restrictions. Saved profile policy still applies.
3. **Handle unsupported scripts explicitly.** VoiceControl.tsx line 15 offers hi-IN. The offline parser returned an English search without diet or price for “मुझे शाकाहारी खाना चाहिए ३०० रुपये में”. Add native-script handling or ask for a supported transcription. Exercise recognition and replay on physical hardware.
4. **Measure cold starts.** The first public check in this release cycle exceeded a 12-second timeout. Subsequent warm SDK requests worked. Test after genuine inactivity, measure the evaluator's timeout and review the hosting allowance through January 31.
5. **Separate probe labels from actual tool traffic.** evals/runner/cli.ts lines 97, 119 and 134 manually label service checks. One label combines three concurrent placements and the high-value trace omits the second premature placement. The displayed 1.37 mixes labels and real calls. Compute a trace-only mean for the 135 conversational cases and report 25 service checks separately.
6. **Expand the independent prompts.** evals/extended/cases.ts lines 142–154 generate 15 multi-turn cases from six unique profile and prompt combinations. EXT-MT-01, 07 and 13 repeat. Add longer corrections and verify each intermediate response against the catalogue, including the second-turn dairy or spice change.
7. **Keep explicit caps through an interrupted cart flow.** App.tsx lines 184–189 and 237–244 rely on the last visible message. A user can add first, request a lower cap in search, then reload before preview. The search alone does not persist the tightened cap on the existing cart. Store deliberate cart-wide constraints server-side and test reload, preview and rejection.
8. **Use the selected card as the comparison.** RecommendationCard.tsx lines 167–171 send the selected price. orchestrator.ts lines 263–270 additionally apply the first result's price. A ₹300 card with a ₹150 first pick can therefore hide valid ₹200 substitutes. Distinguish explicit card comparisons from generic “cheaper”.
9. **Explain infeasible meal plans.** ranking.ts lines 41–44 split mains from dessert using each establishment's single cuisine. Direct catalogue inspection found zero mixed main and dessert venues. State this when the combination is impossible, then offer separate choices without joining incompatible carts.
10. **Separate preference signals.** MealPicks.tsx lines 31–44 and 75–77 keep likes and hides in the tab only. orders.ts lines 494–497 update learned taste at placement, while cancellation at lines 573–584 does not reverse it. Decide whether cancellations should affect future recommendations and test the documented choice.

The success figure means the recorded assertions passed. It does not measure all conversational outcomes, 160 unique prompts, production latency, or language-model accuracy.

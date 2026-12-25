# Failure cases for the walkthrough

## A passing evaluation can hide an empty answer

The original deterministic report was 160/160. The scorer iterated over returned dishes. An empty array satisfied that loop even for a feasible request. The new evals/runner/oracle.ts independently filters original files, checks price, availability, requested portions, ordering attempts and clarification, and expects a successful search for an unavailable named dish. For example, Pune has no Paneer Biryani. The correct answer explains the absence and the two-approval policy. That case does not demonstrate high-value placement. A separate Hyderabad D0087 × 10 case tests ₹2,280. This oracle still cannot evaluate the quality of every sentence.

## Enforcing city boundaries broke 13 fixtures

After restricting delivery to the saved city the intermediate deterministic run passed 147/160. Several isolation and lifecycle checks tried to add a Bengaluru item for a different city. Those requests failed before reaching the intended test. The fixtures now select an open local vegetarian item from source JSON. No official request changed. This distinguishes invalid setup from an agent failure.

## Limits could disappear between searches and checkout

A direct add followed by “actually keep the total under 200” could leave the previous, higher total in the server cart. Reloading the browser discarded in-memory limits. tighten_cart now takes the user lock and persists tighter limits on a nonempty cart. Changed limits invalidate pending previews. The new HTTP integration test adds D0001 for ₹343, changes the cap and attempts a fresh preview without browser constraints. The server returns BUDGET_EXCEEDED.

## An approval is also a language problem

A model-generated purchase instruction previously had too much authority. The only model proposal is now interpret_meal. Exact approval phrases require uninterrupted preview context. “Yes but make it two” updates quantity and generates a different preview. “Don't place it yet” clears pending chat consent. “Don't include peanuts” once hit the same stop branch. The parser now normalises common negative ingredient forms before checking for a hold. Unsupported language asks for clarification. Do not promise exhaustive allergy recognition from free text.

## Group checkout must preserve identity

The original group path could clear personal lines, accept guest identifiers without authenticating their owner and advance high-value approval on its own. The host and guests now have distinct authenticated identities. Group lines are rechecked separately from the personal cart. Two independent HTTPS sessions verified that a guest quantity change closed the host's old confirmation and produced a ₹686 total. The host had to review again.

## Two CI failures revealed different problems

[Run 51758375222](https://github.com/dhaanish597/twiggy-genie/actions/runs/51758375222) returned 429 during token creation. The isolated evaluation server now permits 300 requests a minute. Production keeps its 120-token default. [Run 51803450758](https://github.com/dhaanish597/twiggy-genie/actions/runs/51803450758) found two status elements while recommendations loaded and a speech warning appeared. Scope the assertion to the voice notice and retain both accessible statuses. No artificial delay was added.

## Cold service

A public health request timed out after 12 seconds following hours of inactivity. A subsequent call succeeded. Warm LCP cannot represent this delay. Monitor free allowances and discuss a paid always-on instance if the organiser has a short first-request timeout. No purchase was made.

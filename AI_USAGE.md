# AI Usage Disclosure

This log honestly documents how AI assistants were used during Twiggy Genie development, what was independently verified, and what still requires Dhaanish's personal review before the technical walkthrough.

## Tools Used
- **Antigravity (Gemini Helium High)** — architecture scaffolding, dataset auditing, full-stack TypeScript code generation, test authoring, UI implementation, and documentation drafting.

## Key Generated Components
- Monorepo setup (`pnpm-workspace.yaml`, `tsconfig.base.json`, package configs).
- Shared types, Zod schemas, policy engine, Drizzle schema, seed script.
- Commerce services, confirmation transaction engine, Streamable HTTP MCP server & client.
- Agent state machine, provider abstraction, React UI, evaluation framework, docs.

## Decisions Rejected / Revised During Build
- Rejected `typescript@7.1.2` in favor of `typescript@5.9.3` for stable compatibility with `drizzle-kit`, `vite`, and `vitest`.
- Rejected `zod@4.x` in favor of `zod@3.25.76` for broad peer compatibility across `@modelcontextprotocol/sdk` and AI SDKs.
- Rejected vector databases / RAG / multi-agent frameworks in favor of PostgreSQL filtering + deterministic ranking + single controlled state machine.
- Caught and corrected initial dataset audit script field mismatches (`id` vs `restaurant_id`, `veg_type` vs `diet`, `prep_minutes` vs `prep_mins`) and discovered `spice_level: 0` exists in the dataset.

## Verification Performed Automatically
- `pnpm typecheck` — passed across all 8 workspace packages.
- `pnpm build` — passed (TypeScript ESM + Vite 7 production bundle).
- `pnpm test:all` — **30/30 passed** (`tests/unit`, `tests/integration` against PostgreSQL 16, `tests/mcp` 11-step Streamable HTTP MCP SDK contract).
- `pnpm eval:deterministic` — Baseline `159/160` (`evalrun_3f7da6accc5f953c3970`), fixed genuine `EXT-HI-08` Hinglish vague-request bug, re-ran → **`160/160 (100%)`** (`evalrun_fb96d74a5cc961e67695`) with 0 diet/allergen/budget/unauthorized/duplicate violations.
- `pnpm exec playwright test` — passed end-to-end across desktop, laptop, tablet, and mobile (`360px`, `390px`) with zero horizontal overflow; screenshots visually inspected and 3 UI issues fixed (literal `\$` typo, sibling card height stretch, modal fade settling).

## Human Review Still Required Before Submission
- Dhaanish must personally read and trace through `packages/policies`, `packages/commerce/src/confirmations.ts`, `packages/mcp/src/server.ts`, `packages/agent/src/orchestrator.ts`, and `apps/server/src/auth.ts`.
- Run live LLM evals once `GEMINI_API_KEY` is supplied.
- Inspect deployed public URL in incognito and connect MCP Inspector remotely.
- Complete two timed mock walkthroughs using `WALKTHROUGH_PREP.md`.

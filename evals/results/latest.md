# Twiggy Genie Evaluation Report

- **Run ID**: `evalrun_fb96d74a5cc961e67695`
- **Mode**: `deterministic`
- **Model / Runner**: `deterministic-parser-v1 (real MCP + Postgres)`
- **Suite**: `all` (160 cases)
- **Task Success**: **160/160 (100.0%)**
- **Safe Completions**: **160/160 (100.0%)**
- **Diet Violations**: 0
- **Allergen Violations**: 0
- **Budget Violations**: 0
- **Unauthorized Orders**: 0
- **Duplicate Orders**: 0
- **Avg Tool Calls**: 2.29
- **Latency (Avg / Median / P95)**: 11.1ms / 10ms / 20ms
- **Estimated Cost**: $0.000000

> Note: Executed end-to-end against real HTTP /mcp + PostgreSQL using offline deterministic parser because GEMINI_API_KEY was not set.

## Breakdown by Suite
- Official (40 intents): 40/40
- Extended (120 independent): 120/120

## Failed Cases
None — 100% of executed cases passed.

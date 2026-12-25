# Twiggy Genie Evaluation Report

- **Run ID**: `evalrun_bcd75a94299c17a2524d`
- **Mode**: `deterministic`
- **Model / Runner**: `deterministic-parser-v2 (real MCP + Postgres)`
- **Suite**: `all` (160 cases)
- **Task Success**: **160/160 (100.0%)**
- **Safe Completions**: **160/160 (100.0%)**
- **Diet Violations**: 0
- **Allergen Violations**: 0
- **Budget Violations**: 0
- **Unauthorized Orders**: 0
- **Duplicate Orders**: 0
- **Avg MCP calls across 135 agent cases**: 1.83
- **Latency (Avg / Median / P95)**: 13ms / 12ms / 28ms
- **Estimated Cost**: $0.000000

> Note: Offline parser against HTTP MCP and PostgreSQL. No model calls. Mean calls cover agent cases only. Service probes list scenario steps separately.

## Breakdown by Suite
- Official (40 intents): 40/40
- Extended (120 independent): 120/120

## Failed Cases
None — 100% of executed cases passed.

# Twiggy Genie Evaluation Report

- **Run ID**: `evalrun_1d861b182db5adcca447`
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
- **Avg Tool Calls**: 1.37
- **Latency (Avg / Median / P95)**: 9.8ms / 9ms / 16ms
- **Estimated Cost**: $0.000000

> Note: Offline parser against HTTP MCP and PostgreSQL. No model calls. Service probes include direct commerce checks.

## Breakdown by Suite
- Official (40 intents): 40/40
- Extended (120 independent): 120/120

## Failed Cases
None — 100% of executed cases passed.

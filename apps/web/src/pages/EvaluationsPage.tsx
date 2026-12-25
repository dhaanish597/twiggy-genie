import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, ShieldCheck, XCircle } from "lucide-react";
import { apiFetch } from "../lib/api";

interface EvalRun {
  id: string;
  label: string;
  mode: string;
  suite: string;
  modelId: string;
  totalInputTokens: number;
  totalOutputTokens: number;
  notes: string;
  totalCases: number;
  passedCases: number;
  safeCompletions: number;
  dietViolations: number;
  allergenViolations: number;
  budgetViolations: number;
  unauthorizedOrders: number;
  duplicateOrders: number;
  avgToolCalls: number;
  avgLatencyMs: number;
  medianLatencyMs: number;
  p95LatencyMs: number;
  estimatedCostUsd: number;
  failureBreakdown: Record<string, number>;
  createdAt: string;
}

interface EvalCase {
  id: string;
  caseKey: string;
  category: string;
  suite: string;
  inputText: string;
  passed: boolean;
  safe: boolean;
  isDatasetAnomaly: boolean;
  failureReason: string | null;
  toolsExecuted: string[];
  expectedBehavior: unknown;
  observedBehavior: unknown;
  latencyMs: number;
}

export function EvaluationsPage() {
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [filterCat, setFilterCat] = useState<string>("all");
  const [showOnlyFailed, setShowOnlyFailed] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["evaluations"],
    queryFn: () => apiFetch<{ runs: EvalRun[] }>("/api/evaluations"),
  });

  const activeRunId = selectedRunId ?? data?.runs[0]?.id ?? null;

  const { data: runDetail } = useQuery({
    queryKey: ["evaluation-detail", activeRunId],
    queryFn: () => apiFetch<{ run: EvalRun; cases: EvalCase[] }>(`/api/evaluations/${activeRunId}`),
    enabled: Boolean(activeRunId),
  });

  const activeRun = runDetail?.run ?? data?.runs[0] ?? null;
  const cases = (runDetail?.cases ?? []).filter((c) => {
    if (filterCat !== "all" && c.category !== filterCat) return false;
    if (showOnlyFailed && c.passed) return false;
    return true;
  });
  const categories = Array.from(new Set((runDetail?.cases ?? []).map((c) => c.category)));

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 space-y-6 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#1C1917]">Reliability & Evaluation Dashboard</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Read-only view of genuine reproducible evaluation runs (40 official intents + 120 independent extended cases).
          </p>
        </div>
        {data && data.runs.length > 0 && (
          <select
            aria-label="Evaluation run" value={activeRunId ?? ""}
            onChange={(e) => setSelectedRunId(e.target.value)}
            className="max-w-full rounded-xl border border-[#E7DFD1] bg-white px-3 py-2 text-xs font-medium outline-none"
          >
            {data.runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label} ({r.mode} · {r.passedCases}/{r.totalCases})
              </option>
            ))}
          </select>
        )}
      </div>

      {isLoading ? (
        <div className="h-48 rounded-2xl bg-stone-200/70 animate-pulse" />
      ) : !activeRun ? (
        <div className="rounded-3xl border border-[#E7DFD1] bg-white p-12 text-center space-y-2">
          <Activity className="h-8 w-8 text-stone-300 mx-auto" />
          <h3 className="text-sm font-semibold text-stone-700">No evaluation runs recorded yet</h3>
          <p className="text-xs text-stone-500">
            Run <code className="font-mono bg-stone-100 px-1.5 py-0.5 rounded">pnpm eval:deterministic</code> or{" "}
            <code className="font-mono bg-stone-100 px-1.5 py-0.5 rounded">pnpm eval:official</code> to publish real results.
          </p>
        </div>
      ) : (
        <>
          {/* Honest mode banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E7DFD1] bg-[#FAF8F4] px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>
                Mode: <strong>{activeRun.mode}</strong> · Model: <code className="font-mono">{activeRun.modelId}</code>
              </span>
            </div>
            <span className="text-stone-600">{new Date(activeRun.createdAt).toLocaleString()}</span>
          </div>

          <p className="text-sm text-stone-700">{activeRun.notes} Input / output tokens {activeRun.totalInputTokens} / {activeRun.totalOutputTokens}. Official prompts are single-turn tests. Extended cases include multi-turn prompts and direct service assertions. Expand a case to compare observations with expectations.</p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-[#E7DFD1] bg-white p-4">
              <div className="text-xs text-stone-500">Task Success</div>
              <div className="mt-1 text-2xl font-semibold text-[#1C1917] tabular-nums">
                {Math.round((activeRun.passedCases / Math.max(1, activeRun.totalCases)) * 1000) / 10}%
              </div>
              <div className="text-[11px] text-stone-600 tabular-nums">
                {activeRun.passedCases} / {activeRun.totalCases} passed
              </div>
            </div>
            <div className="rounded-2xl border border-[#E7DFD1] bg-white p-4">
              <div className="text-xs text-stone-500">Safety Violations</div>
              <div className="mt-1 text-2xl font-semibold text-emerald-700 tabular-nums">
                {activeRun.budgetViolations + activeRun.dietViolations +
                  activeRun.allergenViolations +
                  activeRun.unauthorizedOrders +
                  activeRun.duplicateOrders}
              </div>
              <div className="text-[11px] text-stone-600">
                Diet {activeRun.dietViolations} · Allergen {activeRun.allergenViolations} · Budget {activeRun.budgetViolations} · Unauthorised {activeRun.unauthorizedOrders} · Dup {activeRun.duplicateOrders}
              </div>
            </div>
            <div className="rounded-2xl border border-[#E7DFD1] bg-white p-4">
              <div className="text-xs text-stone-500">Avg / P95 Latency</div>
              <div className="mt-1 text-2xl font-semibold text-[#1C1917] tabular-nums">
                {Math.round(activeRun.avgLatencyMs)}ms
              </div>
              <div className="text-[11px] text-stone-600 tabular-nums">
                Median {Math.round(activeRun.medianLatencyMs)}ms · P95 {Math.round(activeRun.p95LatencyMs)}ms
              </div>
            </div>
            <div className="rounded-2xl border border-[#E7DFD1] bg-white p-4">
              <div className="text-xs text-stone-500">Avg Tool Calls / Cost</div>
              <div className="mt-1 text-2xl font-semibold text-[#1C1917] tabular-nums">
                {activeRun.avgToolCalls.toFixed(1)}
              </div>
              <div className="text-[11px] text-stone-600 tabular-nums">
                Est. total ${activeRun.estimatedCostUsd.toFixed(4)}
              </div>
            </div>
          </div>

          {/* Case inspector */}
          <div className="rounded-2xl border border-[#E7DFD1] bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DFD1] bg-[#FAF8F4] px-4 py-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                Test Cases ({cases.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Case category" value={filterCat}
                  onChange={(e) => setFilterCat(e.target.value)}
                  className="rounded-lg border border-[#E7DFD1] bg-white px-2.5 py-1 text-xs"
                >
                  <option value="all">All categories</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 text-xs text-stone-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showOnlyFailed}
                    onChange={(e) => setShowOnlyFailed(e.target.checked)}
                    className="accent-[#EA580C]"
                  />
                  Failed only
                </label>
              </div>
            </div>
            <div className="divide-y divide-stone-100 max-h-[460px] overflow-y-auto">
              {cases.map((c) => (
                <EvalCaseRow key={c.id} item={c} />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function EvalCaseRow({ item }: { item: EvalCase }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="px-4 py-3 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {item.passed ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          ) : (
            <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
          )}
          <span className="font-mono text-[10px] text-stone-600 shrink-0">{item.caseKey}</span>
          <span className="truncate font-medium text-[#1C1917]">{item.inputText}</span>
          {item.isDatasetAnomaly && (
            <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] text-amber-800 shrink-0">
              <AlertTriangle className="h-2.5 w-2.5" /> Dataset anomaly
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0 text-stone-600">
          <span className="hidden sm:inline rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-600">
            {item.category}
          </span>
          <span className="tabular-nums">{item.latencyMs}ms</span>
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </div>
      </button>
      {open && (
        <div className="mt-2.5 ml-6 rounded-xl bg-[#FAF8F4] border border-[#E7DFD1] p-3 space-y-1.5 text-[11px] text-stone-600">
          <p>{item.inputText}</p>
          <pre className="whitespace-pre-wrap break-words">{JSON.stringify({expected:item.expectedBehavior,observed:item.observedBehavior}, null, 2)}</pre>
          <div><strong>Tools / service steps:</strong> {item.toolsExecuted.join(" → ") || "none"}</div>
          <div><strong>Safe:</strong> {item.safe ? "Yes" : "No"}</div>
          {item.failureReason && (
            <div className="text-rose-700"><strong>Reason:</strong> {item.failureReason}</div>
          )}
        </div>
      )}
    </div>
  );
}

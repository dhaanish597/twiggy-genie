import { useState } from "react";
import { Check, Copy, KeyRound, ShieldCheck, Terminal } from "lucide-react";
import { apiFetch } from "../lib/api";

const REQUIRED_TOOLS = [
  { name: "search_restaurants", desc: "Filter by city, cuisine, diet, allergen exclusions, price, rating, ETA, and spice." },
  { name: "get_menu", desc: "Return structured menu with per-dish compatibility & rejection reasons (no descriptions)." },
  { name: "add_to_cart", desc: "Validate eligibility and add item to persistent versioned cart." },
  { name: "view_cart", desc: "Return quantities, canonical INR totals, ETA, and budget warnings." },
  { name: "preview_order", desc: "Revalidate cart and persist a 5-min version-bound confirmation_id." },
  { name: "place_order", desc: "Atomically place order via PostgreSQL FOR UPDATE lock; requires confirmation_id." },
  { name: "track_order", desc: "Return persisted lifecycle state and timestamps." },
  { name: "cancel_order", desc: "Cancel eligible orders (PLACED / ACCEPTED)." },
];

export function DevelopersPage({ isAuthenticated }: { isAuthenticated: boolean }) {
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3001";
  const evalCurl = `curl -sX POST "${origin}/api/eval/token" \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`;

  const mcpSnippet = `{
  "mcpServers": {
    "twiggy-genie": {
      "url": "${origin}/mcp",
      "headers": {
        "Authorization": "Bearer ${issuedToken ?? "<TOKEN_FROM_EVAL_ENDPOINT>"}"
      }
    }
  }
}`;

  const copy = (key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const generateToken = async () => {
    const res = await apiFetch<{ token: string }>("/api/tokens", {
      method: "POST",
      body: JSON.stringify({ label: "Developer UI Token" }),
    });
    setIssuedToken(res.token);
  };

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 space-y-6 max-w-4xl">
      <div>
        <h2 className="font-display text-2xl font-semibold text-[#1C1917]">MCP Server & Developer Guide</h2>
        <p className="text-xs text-stone-500 mt-0.5">
          Twiggy Genie itself consumes this exact remote Streamable HTTP MCP server over Bearer authentication.
        </p>
      </div>

      <section className="rounded-2xl border border-[#E7DFD1] bg-white p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
            <Terminal className="h-4 w-4 text-[#EA580C]" /> Endpoint
          </div>
          <code className="rounded-lg bg-[#FAF8F4] border border-[#E7DFD1] px-2.5 py-1 text-xs font-mono text-[#C2410C]">
            POST {origin}/mcp
          </code>
        </div>
        <div className="relative rounded-xl bg-[#1C1917] p-4 text-xs font-mono text-stone-100 overflow-x-auto">
          <button
            type="button"
            onClick={() => copy("curl", evalCurl)}
            className="absolute right-3 top-3 rounded-lg bg-white/10 p-1.5 text-stone-200 hover:bg-white/20"
          >
            {copiedKey === "curl" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
          <pre>{evalCurl}</pre>
        </div>

        {isAuthenticated && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={generateToken}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C]"
            >
              <KeyRound className="h-3.5 w-3.5" /> Mint Personal MCP Token
            </button>
            {issuedToken && (
              <code className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-mono text-emerald-800">
                {issuedToken}
              </code>
            )}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#E7DFD1] bg-white p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#1C1917]">Claude / Cursor / MCP Inspector Config</h3>
          <button
            type="button"
            onClick={() => copy("cfg", mcpSnippet)}
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-[#EA580C]"
          >
            {copiedKey === "cfg" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy JSON
          </button>
        </div>
        <pre className="rounded-xl bg-[#FAF8F4] border border-[#E7DFD1] p-4 text-xs font-mono text-stone-700 overflow-x-auto">
          {mcpSnippet}
        </pre>
      </section>

      <section className="rounded-2xl border border-[#E7DFD1] bg-white overflow-hidden">
        <div className="border-b border-[#E7DFD1] bg-[#FAF8F4] px-5 py-3 text-xs font-semibold uppercase tracking-wide text-stone-600">
          8 Required MCP Tools (+ 7 Helper Tools)
        </div>
        <div className="divide-y divide-stone-100">
          {REQUIRED_TOOLS.map((t) => (
            <div key={t.name} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-xs">
              <code className="font-mono font-semibold text-[#C2410C] w-44 shrink-0">{t.name}</code>
              <span className="text-stone-600">{t.desc}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3 text-xs text-emerald-900">
        <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-semibold">Honest Trust Boundary</div>
          <p>
            Inside Twiggy Genie Web UI, checkout buttons are only dispatched on explicit user clicks after preview
            rendering. For third-party MCP clients, the server enforces version-bound expiring confirmations and
            two-stage high-value approval (&gt;₹2,000), while documenting that an HTTP server cannot cryptographically
            prove an external assistant displayed the preview to a human.
          </p>
        </div>
      </div>
    </div>
  );
}

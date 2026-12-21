import { useState } from "react";
import { ArrowRight, CheckCircle2, ShieldCheck, Sparkles, Terminal } from "lucide-react";
import { apiFetch, setStoredToken } from "../lib/api";
import { BrandMark } from "../components/BrandMark";

export function AuthPage({
  onAuthenticated,
  onOpenPublicRoute,
}: {
  onAuthenticated: (isDemo?: boolean) => void;
  onOpenPublicRoute: (route: "evaluations" | "developers") => void;
}) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === "signup" ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email";
      const body = mode === "signup" ? { name: name.trim() || "Foodie", email, password } : { email, password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { token?: string; message?: string; error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.message ?? json.error?.message ?? "Authentication failed.");
      }
      if (json.token) setStoredToken(json.token);
      else setStoredToken(null);
      onAuthenticated(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not authenticate.");
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setDemoLoading(true);
    try {
      const res = await apiFetch<{ token: string }>("/api/demo/start", {
        method: "POST",
        body: JSON.stringify({ city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 }),
      });
      setStoredToken(res.token);
      onAuthenticated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start demo session.");
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] flex flex-col lg:flex-row">
      {/* Left editorial showcase */}
      <div className="lg:w-[54%] bg-[#F4EFE6] border-b lg:border-b-0 lg:border-r border-[#E7DFD1] p-8 sm:p-12 lg:p-16 flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <BrandMark size="lg" />
          <div className="hidden sm:flex items-center gap-3 text-xs font-medium text-stone-600">
            <button onClick={() => onOpenPublicRoute("evaluations")} className="hover:text-[#EA580C] transition">
              Evaluations
            </button>
            <button onClick={() => onOpenPublicRoute("developers")} className="inline-flex items-center gap-1 hover:text-[#EA580C] transition">
              <Terminal className="h-3.5 w-3.5" /> MCP Docs
            </button>
          </div>
        </div>

        <div className="my-10 lg:my-0 max-w-xl">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#E7DFD1] px-3 py-1 text-xs font-medium text-[#C2410C] shadow-xs mb-5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Deterministic dietary & checkout guardrails
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight text-[#1C1917] leading-[1.12]">
            Order food you can trust, explained dish by dish.
          </h1>
          <p className="mt-4 text-base text-stone-600 leading-relaxed">
            Tell Twiggy Genie what you’re craving in English or Hinglish. Every recommendation, cart edit, and order
            passes through the same authenticated MCP server and backend policy engine.
          </p>

          {/* Compact preview card (real dataset dish D2114) */}
          <div className="mt-8 rounded-2xl border border-[#E7DFD1] bg-white p-4 shadow-sm max-w-md">
            <div className="flex items-center justify-between text-xs text-stone-500 mb-1.5">
              <span>Sweet Corner 85 · Bengaluru</span>
              <span className="font-semibold text-[#1C1917] tabular-nums">₹272</span>
            </div>
            <div className="font-semibold text-[#1C1917]">Mysore Masala Dosa (Regular)</div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {["Vegetarian", "No peanut listed", "Under ₹300", "~20 min ETA"].map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-800"
                >
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-stone-500">
          <span>120 restaurants · 3,000 dishes</span>
          <span>Remote Streamable HTTP MCP</span>
          <span>Two-stage approval above ₹2,000</span>
        </div>
      </div>

      {/* Right auth card */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-6">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
              {mode === "signin" ? "Welcome back" : "Create your account"}
            </h2>
            <p className="mt-1 text-sm text-stone-500">
              {mode === "signin"
                ? "Sign in to access your dietary profile, live cart, and orders."
                : "Set up your persistent profile and start ordering safely."}
            </p>
          </div>

          <button
            type="button"
            disabled={demoLoading}
            onClick={handleDemo}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#EA580C] py-3 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#C2410C] active:scale-[0.99] disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            {demoLoading ? "Starting isolated session..." : "Try Instant Demo (Veg · No Peanut · Bengaluru)"}
            <ArrowRight className="h-4 w-4" />
          </button>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-[#E7DFD1]" />
            </div>
            <div className="relative flex justify-center text-xs uppercase tracking-wider">
              <span className="bg-[#FAF8F4] px-3 text-stone-400 font-medium">Or use email</span>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Dhaanish"
                  className="w-full rounded-xl border border-[#E7DFD1] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-orange-100"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#E7DFD1] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-orange-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl border border-[#E7DFD1] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-orange-100"
              />
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#1C1917] py-2.5 text-sm font-semibold text-white hover:bg-stone-800 transition disabled:opacity-50"
            >
              {loading ? "Please wait..." : mode === "signin" ? "Sign in" : "Create account"}
            </button>
          </form>

          <p className="text-center text-xs text-stone-500">
            {mode === "signin" ? "New to Twiggy Genie?" : "Already have an account?"}{" "}
            <button
              type="button"
              onClick={() => {
                setMode(mode === "signin" ? "signup" : "signin");
                setError(null);
              }}
              className="font-semibold text-[#EA580C] hover:underline"
            >
              {mode === "signin" ? "Sign up" : "Sign in"}
            </button>
          </p>

          <div className="flex sm:hidden justify-center gap-4 pt-2 text-xs font-medium text-stone-600">
            <button onClick={() => onOpenPublicRoute("evaluations")} className="hover:text-[#EA580C]">
              Evaluations
            </button>
            <button onClick={() => onOpenPublicRoute("developers")} className="hover:text-[#EA580C]">
              MCP Docs
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

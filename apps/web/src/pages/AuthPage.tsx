import { useState } from "react";
import { ArrowRight, ShieldCheck, Sparkles, Terminal } from "lucide-react";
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
      const body =
        mode === "signup" ? { name: name.trim() || "Foodie", email, password } : { email, password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as {
        token?: string;
        message?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.message ?? json.error?.message ?? "Authentication failed.");
      }
      setStoredToken(null);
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
    <main className="min-h-dvh bg-ivory md:grid md:grid-cols-[minmax(0,1.13fr)_minmax(390px,1fr)]">
      <section className="relative isolate flex min-h-[260px] flex-col justify-between overflow-hidden bg-stone-900 p-6 text-white md:min-h-dvh md:p-10 lg:p-14">
        <img
          fetchPriority="high"
          src="/food/hero.webp"
          alt="Illustration of a shared Indian vegetarian meal"
          className="absolute inset-0 -z-20 h-full w-full object-cover"
        />
        <div className="absolute inset-0 -z-10 bg-linear-to-t from-[#211408]/95 via-[#211408]/20 to-[#211408]/40" />
        <div className="w-fit rounded-full bg-ivory py-1.5 pr-4 pl-2 text-charcoal">
          <BrandMark size="sm" />
        </div>
        <div className="mt-12 max-w-xl">
          <p className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[.16em] text-orange-100">
            <Sparkles size={16} /> Your AI ordering assistant
          </p>
          <h1 className="font-display text-4xl font-bold leading-[1.04] tracking-tight sm:text-5xl lg:text-6xl">
            Order food you can trust<span className="text-orange-300">.</span>
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-orange-50 md:text-base">
            Tell Genie what sounds good in English or Hinglish. Explore dishes that fit your diet and budget,
            then review every order before it goes through.
          </p>
        </div>
      </section>
      <section className="flex flex-col px-6 py-6 md:px-10 md:py-8">
        <nav className="order-last mt-5 flex justify-center gap-7 text-sm font-semibold text-stone-600 md:order-first md:mt-0 md:justify-end">
          <button onClick={() => onOpenPublicRoute("evaluations")} className="hover:text-brand-dark">
            Evaluations
          </button>
          <button
            onClick={() => onOpenPublicRoute("developers")}
            className="inline-flex items-center gap-1.5 hover:text-brand-dark"
          >
            <Terminal size={16} /> MCP Docs
          </button>
        </nav>
        <div className="mx-auto my-auto w-full max-w-[390px] space-y-5 md:py-10">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-tight">
              {new URLSearchParams(location.search).has("group")
                ? "Join a group order"
                : mode === "signin"
                  ? "Welcome to Twiggy"
                  : "Create your account"}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Try a fresh demo or sign in to keep your preferences.
            </p>
          </div>
          <div>
            <button
              type="button"
              disabled={demoLoading || loading}
              onClick={handleDemo}
              className="flex min-h-13 w-full items-center justify-between gap-2 rounded-xl bg-brand-dark px-5 font-bold text-white shadow-sm hover:bg-orange-900 disabled:opacity-60"
            >
              <Sparkles size={19} />
              {demoLoading ? "Preparing your demo…" : "Try Instant Demo"}
              <ArrowRight size={19} />
            </button>
            <div className="mt-2.5 flex items-center justify-center gap-1.5 text-xs font-medium text-stone-600">
              <ShieldCheck size={16} className="text-emerald-700" /> Bengaluru · Vegetarian · Avoid peanuts
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs font-medium text-stone-500">
            <span className="h-px flex-1 bg-sand" /> or use email <span className="h-px flex-1 bg-sand" />
          </div>
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <div>
                <label htmlFor="Name" className="block text-sm font-semibold text-stone-700 mb-1.5">
                  Name
                </label>
                <input
                  type="text"
                  required
                  id="Name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  className="w-full rounded-xl border border-[#E7DFD1] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-orange-100"
                />
              </div>
            )}
            <div>
              <label htmlFor="Email" className="block text-sm font-semibold text-stone-700 mb-1.5">
                Email
              </label>
              <input
                type="email"
                required
                id="Email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#E7DFD1] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-orange-100"
              />
            </div>
            <div>
              <label htmlFor="Password" className="block text-sm font-semibold text-stone-700 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                id="Password"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl border border-[#E7DFD1] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-orange-100"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || demoLoading}
              className="w-full rounded-xl bg-[#1C1917] py-3 text-sm font-semibold text-white hover:bg-stone-800 transition disabled:opacity-50"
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
        </div>
        <p className="mt-5 text-center text-xs leading-relaxed text-stone-600">
          Simulated orders only. No payments or real deliveries.
        </p>
      </section>
    </main>
  );
}

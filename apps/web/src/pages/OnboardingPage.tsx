import { useState } from "react";
import { ArrowRight, MapPin, ShieldCheck } from "lucide-react";
import { ALLERGENS, CITIES, type Diet } from "../lib/types";
import { apiFetch, formatAllergen, formatDiet } from "../lib/api";
import { BrandMark } from "../components/BrandMark";

export function OnboardingPage({ onComplete }: { onComplete: () => void }) {
  const [city, setCity] = useState<string>("Bengaluru");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState<string>("500");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          city,
          diet,
          allergens,
          defaultBudgetInr: budget ? Number(budget) : null,
          onboardingCompleted: true,
        }),
      });
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-3xl border border-[#E7DFD1] bg-white p-6 sm:p-10 shadow-sm space-y-6">
        <BrandMark />
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
            Personalise your food safety rules
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            Genie checks these preferences against the menu when you search, add dishes and check out.
          </p>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold uppercase tracking-wide text-stone-500 flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" /> City
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {CITIES.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={city === c}
                onClick={() => setCity(c)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  city === c
                    ? "border-[#EA580C] bg-[#FFF7ED] text-[#C2410C]"
                    : "border-[#E7DFD1] bg-[#FAF8F4] text-stone-700 hover:border-stone-300"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold uppercase tracking-wide text-stone-500 flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> Diet
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(["veg", "jain", "eggetarian", "nonveg"] as Diet[]).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={diet === d}
                onClick={() => setDiet(d)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  diet === d
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-[#E7DFD1] bg-[#FAF8F4] text-stone-700 hover:border-stone-300"
                }`}
              >
                {formatDiet(d)}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            Allergens to avoid
          </label>
          <div className="flex flex-wrap gap-2">
            {ALLERGENS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleAllergen(a)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "border-rose-400 bg-rose-50 text-rose-800"
                      : "border-[#E7DFD1] bg-white text-stone-600 hover:border-stone-300"
                  }`}
                >
                  {active ? `Avoid ${formatAllergen(a)}` : formatAllergen(a)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            Default meal budget (₹)
          </label>
          <input
            type="number"
            aria-label="Default meal budget in rupees"
            min={1}
            max={50000}
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            className="w-40 rounded-xl border border-[#E7DFD1] bg-[#FAF8F4] px-3.5 py-2 text-sm font-medium outline-none focus:border-[#EA580C]"
          />
          <p className="text-[11px] text-stone-400">
            Genie will ask before exceeding your default budget, and always double-confirm orders above
            ₹2,000.
          </p>
        </div>

        {error && (
          <p role="alert" className="text-sm text-rose-800">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#EA580C] py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#C2410C] transition disabled:opacity-60"
        >
          {saving ? "Saving..." : "Start ordering with Genie"}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

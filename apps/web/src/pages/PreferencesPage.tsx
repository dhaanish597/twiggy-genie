import { feedbackKey } from "../components/MealPicks";
import { useEffect, useState } from "react";
import { Check, MapPin, RotateCcw, Save } from "lucide-react";
import { ALLERGENS, CITIES, type Diet, type ProfileResponse } from "../lib/types";
import { apiFetch, formatAllergen, formatDiet } from "../lib/api";

export function PreferencesPage({
  profile,
  onUpdated,
}: {
  profile: ProfileResponse | null;
  onUpdated: () => void;
}) {
  const [diet, setDiet] = useState<Diet>(profile?.profile.diet ?? "veg");
  const [allergens, setAllergens] = useState<string[]>(profile?.profile.allergens ?? []);
  const [city, setCity] = useState<string>(profile?.profile.city ?? "Bengaluru");
  const [budget, setBudget] = useState<string>(
    profile?.profile.defaultBudgetInr ? String(profile.profile.defaultBudgetInr) : "",
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const [newLabel, setNewLabel] = useState("Office");
  const [newLine1, setNewLine1] = useState("");
  const [error, setError] = useState("");
  const [spice, setSpice] = useState("");

  useEffect(() => {
    if (!profile) return;
    setDiet(profile.profile.diet);
    setSpice(profile.profile.preferredSpiceMax?.toString() ?? "");
    setAllergens(profile.profile.allergens);
    setCity(profile.profile.city);
    setBudget(profile.profile.defaultBudgetInr ? String(profile.profile.defaultBudgetInr) : "");
  }, [profile?.profile.version, profile?.user.id]);

  const saveProfile = async () => {
    setSaving(true);
    setError("");
    setSavedNotice(false);
    try {
      await apiFetch("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          diet,
          allergens,
          city,
          defaultBudgetInr: budget ? Number(budget) : null,
          preferredSpiceMin: spice ? Number(spice) : null,
          preferredSpiceMax: spice ? Number(spice) : null,
        }),
      });
      setSavedNotice(true);
      onUpdated();
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your profile.");
    } finally {
      setSaving(false);
    }
  };

  const runUpdate = async (action: () => Promise<void>) => {
    setError("");
    setSaving(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const addAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLine1.trim()) return;
    await apiFetch("/api/addresses", {
      method: "POST",
      body: JSON.stringify({ label: newLabel, line1: newLine1, city, isDefault: true }),
    });
    setNewLine1("");
    onUpdated();
  };

  const resetMemory = async () => {
    await apiFetch("/api/preferences/learned", { method: "DELETE" });
    if (profile) {
      try {
        sessionStorage.removeItem(feedbackKey(profile.user.id));
      } catch {
        /* Tab feedback is optional. */
      }
    }
    onUpdated();
  };

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 mx-auto space-y-6 max-w-3xl">
      <div>
        <h2 className="font-display text-3xl font-bold tracking-tight text-[#1C1917]">Food preferences</h2>
        <p className="text-sm text-stone-600 mt-2">
          Changes to your diet or address require a new order preview.
        </p>
      </div>

      {error && (
        <p role="alert" className="sticky top-0 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      <section className="rounded-2xl border border-[#E7DFD1] bg-white p-5 space-y-5">
        <div className="space-y-2">
          <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">Diet</label>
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
                    : "border-[#E7DFD1] bg-[#FAF8F4] text-stone-700"
                }`}
              >
                {formatDiet(d)}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            Allergens to exclude
          </label>
          <div className="flex flex-wrap gap-2">
            {ALLERGENS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]))
                  }
                  className={`rounded-full min-h-10 border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "border-rose-400 bg-rose-50 text-rose-800"
                      : "border-[#E7DFD1] bg-white text-stone-600"
                  }`}
                >
                  {active ? `Avoid ${formatAllergen(a)}` : formatAllergen(a)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-stone-500 mb-1.5">
              City
            </label>
            <select
              aria-label="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-[#E7DFD1] bg-[#FAF8F4] px-3 py-2 text-sm outline-none focus:border-[#EA580C]"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-stone-500 mb-1.5">
              Default budget (₹)
            </label>
            <input
              type="number"
              aria-label="Default budget in rupees"
              min={1}
              max={100000}
              placeholder="No default"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-full rounded-xl border border-[#E7DFD1] bg-[#FAF8F4] px-3 py-2 text-sm outline-none focus:border-[#EA580C]"
            />
          </div>
        </div>

        <label className="flex flex-wrap items-center gap-3 text-sm font-semibold">
          Preferred spice level
          <select
            className="min-h-10 rounded-xl border border-sand bg-ivory px-3 text-sm"
            value={spice}
            onChange={(e) => setSpice(e.target.value)}
          >
            <option value="">Any level</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}/5
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={saveProfile}
            className="inline-flex items-center gap-2 rounded-xl bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition"
          >
            {savedNotice ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {saving ? "Saving..." : savedNotice ? "Saved!" : "Save Profile"}
          </button>
        </div>
      </section>

      {/* Addresses */}
      <section className="rounded-2xl border border-[#E7DFD1] bg-white p-5 space-y-4">
        <h3 className="font-semibold text-sm text-[#1C1917] flex items-center gap-2">
          <MapPin className="h-4 w-4 text-[#EA580C]" /> Delivery Addresses
        </h3>
        <div className="space-y-2">
          {profile?.addresses.map((addr) => (
            <div
              key={addr.id}
              className="flex items-center justify-between rounded-xl border border-[#E7DFD1] bg-[#FAF8F4] px-3.5 py-2.5 text-xs"
            >
              <div>
                <div className="font-semibold text-[#1C1917]">
                  {addr.label}{" "}
                  {addr.isDefault && (
                    <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-800">
                      Default
                    </span>
                  )}
                </div>
                <div className="text-stone-500">
                  {addr.line1}, {addr.city}
                </div>
              </div>
              {!addr.isDefault && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    runUpdate(async () => {
                      await apiFetch(`/api/addresses/${addr.id}/default`, { method: "POST" });
                      onUpdated();
                    })
                  }
                  className="text-xs font-semibold text-[#EA580C] hover:underline"
                >
                  Set default
                </button>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runUpdate(() => addAddress(e));
          }}
          className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-stone-100"
        >
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            aria-label="Address label"
            required
            maxLength={60}
            placeholder="Label"
            className="rounded-xl border border-[#E7DFD1] px-3 py-2 text-xs outline-none focus:border-[#EA580C]"
          />
          <input
            type="text"
            value={newLine1}
            onChange={(e) => setNewLine1(e.target.value)}
            aria-label="Street or landmark"
            required
            minLength={2}
            maxLength={200}
            placeholder="Street / landmark"
            className="sm:col-span-2 rounded-xl border border-[#E7DFD1] px-3 py-2 text-xs outline-none focus:border-[#EA580C]"
          />
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#1C1917] text-white px-3 py-2 text-xs font-semibold hover:bg-stone-800"
          >
            Add & Use
          </button>
        </form>
      </section>

      {/* Learned preference memory */}
      <section className="rounded-2xl border border-[#E7DFD1] bg-white p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-sm text-[#1C1917]">Your usuals</h3>
            <p className="text-xs text-stone-500">Based on your orders. Reset to start fresh.</p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => runUpdate(resetMemory)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E7DFD1] px-2.5 py-1 text-xs font-medium text-stone-600 hover:text-rose-600"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        </div>

        {profile && profile.learned_preferences.total_orders > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs pt-1">
            <div className="rounded-xl bg-[#FAF8F4] p-3">
              <div className="text-stone-400">Orders tracked</div>
              <div className="text-base font-semibold text-[#1C1917] tabular-nums">
                {profile.learned_preferences.total_orders}
              </div>
            </div>
            <div className="rounded-xl bg-[#FAF8F4] p-3">
              <div className="text-stone-400">Typical spend</div>
              <div className="text-base font-semibold text-[#1C1917] tabular-nums">
                {profile.learned_preferences.typical_spend_inr
                  ? `₹${profile.learned_preferences.typical_spend_inr}`
                  : "—"}
              </div>
            </div>
            <div className="rounded-xl bg-[#FAF8F4] p-3">
              <div className="text-stone-400">Top cuisine</div>
              <div className="text-sm font-semibold text-[#1C1917]">
                {profile.learned_preferences.top_cuisines[0]?.cuisine ?? "—"}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-stone-400">
            Place an order to start learning your favourite cuisines, dishes, and spice comfort level.
          </p>
        )}
      </section>
    </div>
  );
}

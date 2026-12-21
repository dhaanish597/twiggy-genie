import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Clock, Plus, Search, ShieldAlert, Star } from "lucide-react";
import { CUISINES, type FilterSummary, type SafeDish, type SafeRestaurant } from "../lib/types";
import { apiFetch, getCuisineGradient } from "../lib/api";
import { DietDot, SpicePips } from "../components/BrandMark";

export function DiscoverPage({
  onAddToCart,
  addingDishId,
}: {
  onAddToCart: (dish: SafeDish) => void;
  addingDishId: string | null;
}) {
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState("relevance");
  const [selectedRestId, setSelectedRestId] = useState<string | null>(null);
  const [eligibleOnly, setEligibleOnly] = useState(false);

  const searchParams = new URLSearchParams();
  if (query.trim()) searchParams.set("query", query.trim());
  if (cuisine) searchParams.set("cuisine", cuisine);
  if (maxPrice) searchParams.set("max_price", maxPrice);
  searchParams.set("sort", sort);
  searchParams.set("limit", "24");

  const { data, isLoading } = useQuery({
    queryKey: ["restaurants", searchParams.toString()],
    queryFn: () =>
      apiFetch<{
        city: string;
        total_restaurants: number;
        restaurants: SafeRestaurant[];
        filter_summary: FilterSummary;
      }>(`/api/restaurants?${searchParams.toString()}`),
  });

  const { data: menuData, isLoading: menuLoading } = useQuery({
    queryKey: ["menu", selectedRestId, eligibleOnly],
    queryFn: () =>
      apiFetch<{
        restaurant: SafeRestaurant;
        dishes: SafeDish[];
        eligible_count: number;
        total_dishes: number;
      }>(`/api/restaurants/${selectedRestId}/menu?eligible_only=${eligibleOnly}`),
    enabled: Boolean(selectedRestId),
  });

  if (selectedRestId) {
    return (
      <div className="h-full overflow-y-auto p-4 sm:p-6 space-y-5">
        <button
          type="button"
          onClick={() => setSelectedRestId(null)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-[#EA580C]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to restaurants
        </button>

        {menuLoading || !menuData ? (
          <div className="space-y-3">
            <div className="h-24 rounded-2xl bg-stone-200/70 animate-pulse" />
            <div className="h-16 rounded-2xl bg-stone-200/70 animate-pulse" />
          </div>
        ) : (
          <>
            <div className={`rounded-3xl border border-[#E7DFD1] bg-gradient-to-r ${getCuisineGradient(menuData.restaurant.cuisine)} p-6`}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                    {menuData.restaurant.cuisine} · {menuData.restaurant.city} · {menuData.restaurant.id}
                  </div>
                  <h2 className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-[#1C1917]">
                    {menuData.restaurant.name}
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-stone-700">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {menuData.restaurant.rating}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />~{menuData.restaurant.eta_minutes} min ({menuData.restaurant.distance_km} km)
                    </span>
                    <span className={`font-semibold ${menuData.restaurant.is_open ? "text-emerald-700" : "text-rose-700"}`}>
                      {menuData.restaurant.is_open ? "Open now" : "Closed"}
                    </span>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 rounded-xl bg-white/90 border border-[#E7DFD1] px-3 py-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={eligibleOnly}
                    onChange={(e) => setEligibleOnly(e.target.checked)}
                    className="accent-[#EA580C]"
                  />
                  Eligible only ({menuData.eligible_count}/{menuData.total_dishes})
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {menuData.dishes.map((dish) => (
                <div
                  key={dish.id}
                  className={`rounded-2xl border p-4 bg-white flex flex-col justify-between gap-3 ${
                    dish.eligible ? "border-[#E7DFD1]" : "border-rose-200/70 bg-rose-50/25 opacity-85"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <DietDot vegType={dish.veg_type} jainFriendly={dish.jain_friendly} />
                        <span className="text-[10px] font-mono text-stone-400">{dish.id}</span>
                      </div>
                      <h4 className="mt-1 text-sm font-semibold text-[#1C1917]">{dish.name}</h4>
                      <div className="mt-1 flex items-center gap-3 text-xs text-stone-600">
                        <span className="font-semibold text-[#1C1917] tabular-nums">₹{dish.price}</span>
                        <SpicePips level={dish.spice_level} />
                        <span className="tabular-nums">★ {dish.rating}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!dish.eligible || addingDishId === dish.id}
                      onClick={() => onAddToCart(dish)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#EA580C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C2410C] disabled:bg-stone-200 disabled:text-stone-500 disabled:cursor-not-allowed transition"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {dish.eligible ? (addingDishId === dish.id ? "..." : "Add") : "Blocked"}
                    </button>
                  </div>
                  {!dish.eligible && dish.rejection_reasons.length > 0 && (
                    <div className="flex items-start gap-1.5 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-[11px] text-rose-800">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5 text-rose-600" />
                      <span>{dish.rejection_reasons[0]}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 space-y-5">
      <div>
        <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
          Discover {data?.city ? `in ${data.city}` : "Restaurants"}
        </h2>
        <p className="text-xs text-stone-500 mt-0.5">
          All listings are pre-filtered by your saved diet, allergen exclusions, and live open status.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search dishes or restaurants..."
            className="w-full rounded-xl border border-[#E7DFD1] bg-white pl-9 pr-3 py-2 text-sm outline-none focus:border-[#EA580C]"
          />
        </div>
        <input
          type="number"
          min={50}
          placeholder="Max ₹"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          className="w-24 rounded-xl border border-[#E7DFD1] bg-white px-3 py-2 text-sm outline-none focus:border-[#EA580C]"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="rounded-xl border border-[#E7DFD1] bg-white px-3 py-2 text-sm outline-none focus:border-[#EA580C]"
        >
          <option value="relevance">Best match</option>
          <option value="rating">Highest rated</option>
          <option value="eta">Fastest ETA</option>
          <option value="price_asc">Lowest price</option>
        </select>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setCuisine("")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition ${
            !cuisine ? "bg-[#1C1917] text-white border-[#1C1917]" : "bg-white text-stone-600 border-[#E7DFD1]"
          }`}
        >
          All cuisines
        </button>
        {CUISINES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCuisine(cuisine === c ? "" : c)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition ${
              cuisine === c ? "bg-[#EA580C] text-white border-[#EA580C]" : "bg-white text-stone-600 border-[#E7DFD1]"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {data?.filter_summary && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-stone-500 bg-white border border-[#E7DFD1] rounded-xl px-3.5 py-2">
          <span>{data.filter_summary.restaurantsConsidered} restaurants checked</span>
          <span>{data.filter_summary.closedRestaurantsExcluded} closed excluded</span>
          <span>{data.filter_summary.dietExcluded} diet conflicts</span>
          <span>{data.filter_summary.allergenExcluded} allergen conflicts</span>
          <span className="font-semibold text-emerald-700">{data.filter_summary.eligibleDishesRemaining} eligible dishes</span>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-36 rounded-2xl bg-stone-200/70 animate-pulse" />
          ))}
        </div>
      ) : data && data.restaurants.length === 0 ? (
        <div className="rounded-2xl border border-[#E7DFD1] bg-white p-10 text-center text-sm text-stone-500">
          No open restaurants matched your filters in {data.city}. Try broadening your search or max price.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {data?.restaurants.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedRestId(r.id)}
              className="text-left overflow-hidden rounded-2xl border border-[#E7DFD1] bg-white shadow-xs transition hover:shadow-md hover:border-orange-300"
            >
              <div className={`h-16 w-full bg-gradient-to-br ${getCuisineGradient(r.cuisine)} p-3 flex items-end justify-between`}>
                <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[10px] font-semibold text-stone-700">
                  {r.cuisine}
                </span>
                <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-mono text-stone-500">
                  {r.id}
                </span>
              </div>
              <div className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-sm text-[#1C1917] leading-snug">{r.name}</h3>
                  <span className="inline-flex items-center gap-0.5 rounded-lg bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0 tabular-nums">
                    <Star className="h-3 w-3 fill-emerald-600 text-emerald-600" />
                    {r.rating}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-stone-500">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3.5 w-3.5" />~{r.eta_minutes} min · {r.distance_km} km
                  </span>
                  <span className="font-medium text-emerald-700">
                    {r.eligible_dish_count} eligible
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

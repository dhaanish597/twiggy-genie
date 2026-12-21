import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Clock, Plus, Star } from "lucide-react";
import { motion } from "motion/react";
import type { FilterSummary, SafeDish } from "../lib/types";
import { formatAllergen, getCuisineGradient } from "../lib/api";
import { DietDot, SpicePips } from "./BrandMark";

export function RecommendationCard({
  dish,
  filterSummary,
  onAddToCart,
  addingDishId,
  onQuickAction,
}: {
  dish: SafeDish;
  filterSummary?: FilterSummary | null;
  onAddToCart: (dish: SafeDish) => void;
  addingDishId?: string | null;
  onQuickAction?: (prompt: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="overflow-hidden rounded-2xl border border-[#E7DFD1] bg-white shadow-xs transition-shadow hover:shadow-md"
    >
      <div className={`h-2 w-full bg-gradient-to-r ${getCuisineGradient(dish.cuisine)}`} />
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2">
              <DietDot vegType={dish.veg_type} jainFriendly={dish.jain_friendly} />
              <span className="truncate text-xs font-medium text-stone-500">
                {dish.restaurant_name} · {dish.cuisine}
              </span>
            </div>
            <h4 className="text-[15px] font-semibold text-[#1C1917] leading-snug">{dish.name}</h4>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
              <span className="font-semibold text-[#1C1917] text-sm tabular-nums">₹{dish.price}</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {dish.rating}
              </span>
              <SpicePips level={dish.spice_level} />
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="h-3.5 w-3.5 text-stone-400" />~{dish.eta_minutes} min
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={!dish.eligible || addingDishId === dish.id}
            onClick={() => onAddToCart(dish)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#C2410C] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {addingDishId === dish.id ? "Adding..." : "Add"}
          </button>
        </div>

        {/* Verified compatibility pills */}
        {dish.why_reasons && dish.why_reasons.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {dish.why_reasons.slice(0, 4).map((reason) => (
              <span
                key={reason}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 border border-emerald-200/70"
              >
                <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                {reason}
              </span>
            ))}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between border-t border-stone-100 pt-2.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 hover:text-[#EA580C] transition"
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            Why this meal?
          </button>
          {onQuickAction && (
            <div className="flex items-center gap-2">
              {dish.spice_level >= 3 && (
                <button
                  type="button"
                  onClick={() => onQuickAction("Make it less spicy")}
                  className="text-[11px] font-medium text-stone-500 hover:text-[#1C1917] transition"
                >
                  Less spicy
                </button>
              )}
              <button
                type="button"
                onClick={() => onQuickAction(`Something cheaper than ₹${dish.price}`)}
                className="text-[11px] font-medium text-stone-500 hover:text-[#1C1917] transition"
              >
                Cheaper
              </button>
            </div>
          )}
        </div>

        {expanded && (
          <div className="mt-2.5 rounded-xl bg-[#FAF8F4] border border-[#E7DFD1] p-3 text-xs text-stone-600 space-y-2">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span>
                <strong className="text-stone-800">Allergens listed:</strong>{" "}
                {dish.allergens.length > 0 ? dish.allergens.map(formatAllergen).join(", ") : "None listed"}
              </span>
              <span>
                <strong className="text-stone-800">Distance:</strong> {dish.distance_km} km
              </span>
              <span>
                <strong className="text-stone-800">Prep:</strong> {dish.prep_minutes} min
              </span>
            </div>

            {filterSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-[#E7DFD1] text-[11px]">
                <div>
                  <span className="text-stone-400">Restaurants checked</span>
                  <div className="font-semibold text-stone-800 tabular-nums">{filterSummary.restaurantsConsidered}</div>
                </div>
                <div>
                  <span className="text-stone-400">Closed excluded</span>
                  <div className="font-semibold text-stone-800 tabular-nums">{filterSummary.closedRestaurantsExcluded}</div>
                </div>
                <div>
                  <span className="text-stone-400">Diet conflicts</span>
                  <div className="font-semibold text-stone-800 tabular-nums">{filterSummary.dietExcluded}</div>
                </div>
                <div>
                  <span className="text-stone-400">Allergen conflicts</span>
                  <div className="font-semibold text-stone-800 tabular-nums">{filterSummary.allergenExcluded}</div>
                </div>
                <div>
                  <span className="text-stone-400">Price / ETA / Spice</span>
                  <div className="font-semibold text-stone-800 tabular-nums">
                    {filterSummary.priceExcluded + filterSummary.etaExcluded + filterSummary.spiceExcluded}
                  </div>
                </div>
                <div>
                  <span className="text-emerald-700">Eligible matches</span>
                  <div className="font-semibold text-emerald-700 tabular-nums">{filterSummary.eligibleDishesRemaining}</div>
                </div>
              </div>
            )}
            <p className="text-[10px] text-stone-400 leading-relaxed">
              Compatibility checks validate supplied menu allergen metadata only and do not guarantee zero kitchen cross-contamination.
            </p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

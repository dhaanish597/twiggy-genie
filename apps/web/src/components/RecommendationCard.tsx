import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Clock, Plus, Star, Heart, EyeOff } from "lucide-react";
import { motion } from "motion/react";
import type { FilterSummary, SafeDish } from "../lib/types";
import { DishImage } from "./DishImage";
import { formatAllergen } from "../lib/api";
import { DietDot, SpicePips } from "./BrandMark";

export function RecommendationCard({
  dish,
  filterSummary,
  onAddToCart,
  addingDishId,
  onQuickAction,
  onDouble,
  portions = 1,
  liked,
  onLike,
  onHide,
}: {
  dish: SafeDish;
  filterSummary?: FilterSummary | null;
  onAddToCart: (dish: SafeDish) => void;
  addingDishId?: string | null;
  portions?: number;
  liked?: boolean;
  onLike?: () => void;
  onHide?: () => void;
  onDouble?: () => void;
  onQuickAction?: (prompt: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="group min-w-0 overflow-hidden rounded-2xl border border-sand bg-white transition-shadow hover:shadow-md"
    >
      <div className="relative">
        <DishImage name={dish.name} className="aspect-[1.82] w-full" />
        {onLike && (
          <button
            aria-label={`Like ${dish.name}`}
            aria-pressed={liked}
            onClick={onLike}
            className="absolute right-2 top-2 grid size-10 place-items-center rounded-full bg-white text-brand-dark shadow-sm"
          >
            <Heart size={18} fill={liked ? "currentColor" : "none"} />
          </button>
        )}
        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-xs font-semibold">
          <Clock size={13} /> ~{dish.eta_minutes} min
        </span>
        <button
          type="button"
          disabled={!dish.eligible || !!addingDishId}
          onClick={() => onAddToCart(dish)}
          className="absolute -bottom-4 right-3 inline-flex h-10 items-center gap-1 rounded-xl bg-brand-dark px-4 text-sm font-bold text-white shadow-sm hover:bg-orange-900 disabled:opacity-70"
        >
          <Plus size={16} />
          {addingDishId === dish.id ? "Adding…" : portions > 1 ? `Add ${portions}` : "Add"}
        </button>
      </div>
      <div className="px-4 pb-2 pt-6">
        <div className="mb-1.5 flex items-center gap-2">
          <DietDot vegType={dish.veg_type} jainFriendly={dish.jain_friendly} />
          <span className="truncate text-xs font-medium text-stone-600">{dish.restaurant_name}</span>
        </div>
        <h4 className="text-base font-bold leading-snug tracking-tight">{dish.name}</h4>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-stone-600">
          <strong className="mr-auto text-base tabular-nums text-charcoal">
            {portions > 1 ? `${portions} × ₹${dish.price} = ₹${dish.price * portions}` : `₹${dish.price}`}
          </strong>
          <span className="inline-flex items-center gap-1">
            <Star size={14} className="fill-amber-500 text-amber-500" />
            {dish.rating}
          </span>
          <SpicePips level={dish.spice_level} />
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="mt-2 flex h-10 w-full items-center justify-between border-t border-sand text-xs font-semibold text-emerald-800 hover:text-brand-dark"
        >
          Why this meal? {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
        {expanded && (
          <div className="pb-3 text-xs leading-relaxed text-stone-600 space-y-3">
            <ul className="space-y-1">
              {dish.why_reasons?.map((reason) => (
                <li key={reason} className="flex items-center gap-2 text-emerald-800">
                  <CheckCircle2 size={14} className="shrink-0" />
                  {reason}
                </li>
              ))}
            </ul>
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
              <div className="grid grid-cols-2  gap-2 pt-2 border-t border-[#E7DFD1] text-[11px]">
                <div>
                  <span className="text-stone-400">Restaurants checked</span>
                  <div className="font-semibold text-stone-800 tabular-nums">
                    {filterSummary.restaurantsConsidered}
                  </div>
                </div>
                <div>
                  <span className="text-stone-400">Closed excluded</span>
                  <div className="font-semibold text-stone-800 tabular-nums">
                    {filterSummary.closedRestaurantsExcluded}
                  </div>
                </div>
                <div>
                  <span className="text-stone-400">Diet conflicts</span>
                  <div className="font-semibold text-stone-800 tabular-nums">
                    {filterSummary.dietExcluded}
                  </div>
                </div>
                <div>
                  <span className="text-stone-400">Allergen conflicts</span>
                  <div className="font-semibold text-stone-800 tabular-nums">
                    {filterSummary.allergenExcluded}
                  </div>
                </div>
                <div>
                  <span className="text-stone-400">Budget conflicts</span>
                  <div className="font-semibold text-stone-800 tabular-nums">
                    {filterSummary.priceExcluded}
                  </div>
                </div>
                <div>
                  <span className="text-emerald-700">Eligible matches</span>
                  <div className="font-semibold text-emerald-700 tabular-nums">
                    {filterSummary.eligibleDishesRemaining}
                  </div>
                </div>
              </div>
            )}
            <p className="text-xs text-stone-600 leading-relaxed">
              Allergens are based on menu listings. Cross-contact is possible.
            </p>
            {onHide && (
              <button
                onClick={onHide}
                className="flex min-h-10 items-center gap-2 font-semibold text-stone-700"
              >
                <EyeOff size={16} /> Not interested
              </button>
            )}
            {onQuickAction && (
              <div className="flex flex-wrap gap-2">
                {[
                  ["Cheaper", `Something cheaper than ₹${dish.price}`],
                  ["Less spicy", "Less spicy"],
                  ["More spicy", "More spicy"],
                  ["Faster", `Under ${Math.max(1, dish.eta_minutes - 1)} minutes`],
                  ["Alternatives", "Show alternatives"],
                ].map(([label, prompt]) => (
                  <button
                    key={label}
                    className="min-h-10 rounded-lg bg-cream px-3 font-semibold hover:bg-orange-100"
                    onClick={() => onQuickAction(prompt)}
                  >
                    {label}
                  </button>
                ))}
                {onDouble && (
                  <button
                    disabled={!!addingDishId}
                    className="min-h-10 rounded-lg bg-cream px-3 font-semibold hover:bg-orange-100"
                    onClick={onDouble}
                  >
                    Add two · ₹{dish.price * 2}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}

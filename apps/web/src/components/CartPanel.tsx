import { AlertTriangle, Clock, Minus, Plus, ShieldCheck, ShoppingBag, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { CartView } from "../lib/types";
import { formatAllergen, formatDiet } from "../lib/api";
import { DietDot } from "./BrandMark";

export function CartPanel({
  cart,
  loading,
  busy,
  onUpdateQty,
  onClear,
  onPreview,
}: {
  cart: CartView | null;
  loading?: boolean;
  busy?: boolean;
  onUpdateQty: (dishId: string, quantity: number) => void;
  onClear: () => void;
  onPreview: () => void;
}) {
  const budgetRef = cart?.budget.explicit_max_inr ?? cart?.budget.default_budget_inr ?? null;
  const pct = budgetRef && cart ? Math.min(100, Math.round((cart.total_inr / budgetRef) * 100)) : 0;

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-[#E7DFD1] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-4.5 w-4.5 text-[#EA580C]" />
          <h2 className="font-semibold text-sm text-[#1C1917]">Live Cart</h2>
          {cart && cart.item_count > 0 && (
            <span className="rounded-full bg-[#FFF7ED] border border-orange-200 px-2 py-0.5 text-[11px] font-semibold text-[#C2410C] tabular-nums">
              {cart.item_count}
            </span>
          )}
        </div>
        {cart && cart.items.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onClear}
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-400 hover:text-rose-600 transition"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>

      {/* Active guardrails strip */}
      {cart && (
        <div className="border-b border-stone-100 bg-[#FAF8F4] px-4 py-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            {formatDiet(cart.constraints.diet)}
          </span>
          {cart.constraints.allergens.length > 0 && (
            <span className="text-stone-500">
              · Avoid: {cart.constraints.allergens.map(formatAllergen).join(", ")}
            </span>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {loading && !cart ? (
          <div className="space-y-3 py-4">
            <div className="h-14 rounded-xl bg-stone-100 animate-pulse" />
            <div className="h-14 rounded-xl bg-stone-100 animate-pulse" />
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-12 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF8F4] border border-[#E7DFD1]">
              <ShoppingBag className="h-5 w-5 text-stone-400" />
            </div>
            <p className="text-sm font-medium text-stone-700">Your cart is empty</p>
            <p className="mt-1 max-w-[200px] text-xs text-stone-500 leading-relaxed">
              Ask Genie for a meal or pick dishes from Discover to build a verified order.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {cart.restaurant && (
              <div className="rounded-xl border border-[#E7DFD1] bg-[#FAF8F4] px-3 py-2">
                <div className="text-xs font-semibold text-[#1C1917]">{cart.restaurant.name}</div>
                <div className="mt-0.5 flex items-center gap-2 text-[11px] text-stone-500">
                  <span>{cart.restaurant.cuisine}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3 w-3" />~{cart.eta_minutes} min
                  </span>
                  {!cart.restaurant.is_open && (
                    <span className="font-semibold text-rose-600">CLOSED</span>
                  )}
                </div>
              </div>
            )}

            <AnimatePresence initial={false}>
              {cart.items.map((item) => (
                <motion.div
                  key={item.dish_id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  className="rounded-xl border border-stone-200/80 bg-white p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <DietDot vegType={item.veg_type} jainFriendly={item.jain_friendly} />
                        <span className="truncate text-xs font-semibold text-[#1C1917]">{item.name}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-stone-500 tabular-nums">
                        ₹{item.unit_price} each
                      </div>
                      {!item.eligible && (
                        <div className="mt-1 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                          {item.rejection_reasons[0]}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1.5">
                      <span className="text-xs font-semibold text-[#1C1917] tabular-nums">₹{item.line_total}</span>
                      <div className="inline-flex items-center rounded-lg border border-[#E7DFD1] bg-[#FAF8F4]">
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Decrease quantity of ${item.name}`}
                          onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                          className="p-1 text-stone-600 hover:text-[#EA580C] disabled:opacity-40"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-6 text-center text-xs font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Increase quantity of ${item.name}`}
                          onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                          className="p-1 text-stone-600 hover:text-[#EA580C] disabled:opacity-40"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>

            {/* Budget warnings */}
            {cart.budget.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1">
                {cart.budget.warnings.map((w) => (
                  <div key={w} className="flex items-start gap-2 text-[11px] text-amber-900">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {cart && cart.items.length > 0 && (
        <div className="border-t border-[#E7DFD1] bg-[#FAF8F4] px-4 py-3.5 space-y-3">
          {budgetRef !== null && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-stone-500">
                  {cart.budget.explicit_max_inr ? "Explicit limit" : "Default budget"}
                </span>
                <span
                  className={`font-semibold tabular-nums ${
                    cart.total_inr > budgetRef ? "text-amber-700" : "text-emerald-700"
                  }`}
                >
                  ₹{cart.total_inr} / ₹{budgetRef}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E7DFD1]">
                <div
                  className={`h-full rounded-full transition-all ${
                    cart.total_inr > budgetRef ? "bg-amber-500" : "bg-emerald-500"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-stone-600">
              <span>Item subtotal</span>
              <span className="tabular-nums">₹{cart.subtotal_inr}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Delivery & taxes</span>
              <span className="text-emerald-700 font-medium">₹0</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-[#E7DFD1] text-sm font-semibold text-[#1C1917]">
              <span>Total payable</span>
              <span className="tabular-nums">₹{cart.total_inr}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={busy || !cart.all_items_eligible || cart.restaurant?.is_open === false}
            onClick={onPreview}
            className="w-full rounded-xl bg-[#EA580C] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#C2410C] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Review Order Preview
          </button>
          <p className="text-center text-[10px] text-stone-400">
            Cart v{cart.version} · Confirmation required before placing
          </p>
        </div>
      )}
    </div>
  );
}

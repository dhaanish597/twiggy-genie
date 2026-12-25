import { Dialog } from "./Dialog";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, MapPin, ShieldCheck, X } from "lucide-react";
import { motion } from "motion/react";
import type { OrderPreview } from "../lib/types";

export function CheckoutModal({
  preview,
  busy,
  error,
  onClose,
  onAcknowledgeHighValue,
  onPlaceOrder,
}: {
  preview: OrderPreview;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onAcknowledgeHighValue: () => void;
  onPlaceOrder: () => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.round((new Date(preview.expires_at).getTime() - Date.now()) / 1000)),
  );

  useEffect(() => {
    const id = setInterval(() => {
      setSecondsLeft(Math.max(0, Math.round((new Date(preview.expires_at).getTime() - Date.now()) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [preview.expires_at]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, "0");
  const isExpired = secondsLeft === 0;
  const needsHvAck = preview.requires_high_value_approval && preview.stage !== "READY_FOR_ORDER";

  return (
    <Dialog label="Checkout" onClose={onClose} className="items-center justify-center p-3">
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.16 }}
        className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#E7DFD1] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E7DFD1] bg-[#FAF8F4] px-5 py-4">
          <div>
            <h3 className="font-display text-xl font-semibold text-[#1C1917]">Confirm your order</h3>
            <p className="text-xs text-stone-500">
              {preview.restaurant.name} · {preview.restaurant.city}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close confirmation dialog"
            onClick={onClose}
            className="size-11 grid place-items-center rounded-xl text-stone-500 hover:bg-stone-200/60 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Menu checks passed
            </span>
            <span
              className={`font-mono font-medium tabular-nums ${isExpired ? "text-rose-600" : "text-emerald-700"}`}
            >
              {isExpired ? "EXPIRED" : `${mins}:${secs} left`}
            </span>
          </div>

          <div className="space-y-2 rounded-xl border border-[#E7DFD1] p-3">
            {preview.items.map((item) => (
              <div key={item.dish_id} className="flex justify-between text-xs">
                <span className="text-stone-700">
                  <strong className="tabular-nums">{item.quantity}×</strong> {item.name}
                </span>
                <span className="font-medium text-[#1C1917] tabular-nums">₹{item.line_total}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-stone-100 pt-2 text-xs text-stone-500">
              <span>Delivery fee & taxes</span>
              <span className="text-emerald-700 font-medium">
                ₹{preview.delivery_fee_inr + preview.taxes_inr}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#E7DFD1] pt-2 text-sm font-semibold text-[#1C1917]">
              <span>Total payable</span>
              <span className="tabular-nums">₹{preview.total_inr}</span>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-stone-600">
            <MapPin className="h-4 w-4 shrink-0 text-[#EA580C] mt-0.5" />
            <div>
              <div className="font-semibold text-stone-800">{preview.delivery_address.label}</div>
              <div>
                {preview.delivery_address.line1}, {preview.delivery_address.city}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-stone-600">
            <Clock className="h-4 w-4 text-stone-400" />
            Estimated arrival: <strong className="text-stone-800">~{preview.eta_minutes} min</strong> (
            {preview.distance_km} km)
          </div>

          {preview.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1.5">
              {preview.warnings.map((w) => (
                <div key={w} className="flex items-start gap-2 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {preview.requires_high_value_approval && (
            <div className="rounded-xl border border-orange-200 bg-[#FFF7ED] p-3 text-xs text-[#9A3412] space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2
                  className={`h-4 w-4 ${preview.stage !== "PENDING" ? "text-emerald-600" : "text-orange-400"}`}
                />
                Step 1:{" "}
                {preview.stage === "PENDING" ? "Pending high-value approval" : "First approval recorded"}
              </div>
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2
                  className={`h-4 w-4 ${preview.stage === "READY_FOR_ORDER" ? "text-emerald-600" : "text-orange-300"}`}
                />
                Step 2:{" "}
                {preview.stage === "READY_FOR_ORDER"
                  ? "Ready to place order"
                  : "Requires second explicit confirmation"}
              </div>
            </div>
          )}

          <p className="text-xs text-stone-600">This is a simulated order. No payment will be taken.</p>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            >
              {error}
            </div>
          )}
        </div>

        <div className="border-t border-[#E7DFD1] bg-[#FAF8F4] px-4 py-3.5 flex shrink-0 gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-[#E7DFD1] bg-white py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50 transition"
          >
            Edit cart
          </button>
          {needsHvAck ? (
            <button
              type="button"
              disabled={busy || isExpired}
              onClick={onAcknowledgeHighValue}
              className="flex-[1.5] rounded-xl bg-amber-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-700 transition disabled:opacity-50"
            >
              {busy
                ? "Confirming..."
                : preview.stage === "PENDING"
                  ? `Approve ₹${preview.total_inr} (1/2)`
                  : `Final Approve ₹${preview.total_inr} (2/2)`}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || isExpired}
              onClick={onPlaceOrder}
              className="flex-[1.5] rounded-xl bg-[#EA580C] py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#C2410C] transition disabled:opacity-50"
            >
              {busy ? "Placing order..." : `Place Order · ₹${preview.total_inr}`}
            </button>
          )}
        </div>
      </motion.div>
    </Dialog>
  );
}

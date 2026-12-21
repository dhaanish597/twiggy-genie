import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Radio, X, XCircle } from "lucide-react";
import { motion } from "motion/react";
import type { OrderView } from "../lib/types";
import { getStoredToken } from "../lib/api";

const STEPS = [
  { key: "PLACED", label: "Order placed" },
  { key: "ACCEPTED", label: "Restaurant accepted" },
  { key: "PREPARING", label: "Preparing fresh" },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { key: "DELIVERED", label: "Delivered" },
] as const;

export function OrderTrackingModal({
  initialOrder,
  onClose,
  onCancel,
  cancelling,
}: {
  initialOrder: OrderView;
  onClose: () => void;
  onCancel: (orderId: string) => void;
  cancelling: boolean;
}) {
  const [order, setOrder] = useState<OrderView>(initialOrder);
  const [connected, setConnected] = useState(false);

  // Connect to live SSE stream for real-time updates
  useEffect(() => {
    setOrder(initialOrder);
    if (initialOrder.status === "DELIVERED" || initialOrder.status === "CANCELLED") return;

    const controller = new AbortController();
    const token = getStoredToken();

    (async () => {
      try {
        const res = await fetch(`/api/orders/${initialOrder.order_id}/stream`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: "include",
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;
        setConnected(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() ?? "";
          for (const block of blocks) {
            const eventLine = block.split("\n").find((l) => l.startsWith("event:"));
            const dataLine = block.split("\n").find((l) => l.startsWith("data:"));
            if (eventLine?.includes("order") && dataLine) {
              try {
                setOrder(JSON.parse(dataLine.slice(5).trim()) as OrderView);
              } catch {
                // ignore malformed frame
              }
            }
          }
        }
      } catch {
        setConnected(false);
      }
    })();

    return () => controller.abort();
  }, [initialOrder.order_id]);

  const currentIdx = STEPS.findIndex((s) => s.key === order.status);
  const isCancelled = order.status === "CANCELLED";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-xs">
      <motion.div
        initial={{ opacity: 0, y: 8, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.16 }}
        className="w-full max-w-md overflow-hidden rounded-3xl border border-[#E7DFD1] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E7DFD1] bg-[#FAF8F4] px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-lg font-semibold text-[#1C1917]">Live Tracking</h3>
              {connected && !isCancelled && order.status !== "DELIVERED" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                  <Radio className="h-3 w-3 animate-pulse" /> SSE Live
                </span>
              )}
            </div>
            <p className="font-mono text-[11px] text-stone-500">{order.order_id}</p>
          </div>
          <button
            type="button"
            aria-label="Close tracking dialog"
            onClick={onClose}
            className="rounded-xl p-1.5 text-stone-400 hover:bg-stone-200/60 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto px-5 py-4 space-y-5">
          <div className="rounded-2xl border border-[#E7DFD1] bg-[#FAF8F4] p-3.5 flex items-center justify-between">
            <div>
              <div className="text-xs text-stone-500">{order.restaurant_name}</div>
              <div className={`text-sm font-semibold ${isCancelled ? "text-rose-600" : "text-[#1C1917]"}`}>
                {order.status.replace(/_/g, " ")}
              </div>
            </div>
            <div className="text-right">
              <div className="inline-flex items-center gap-1 text-xs font-medium text-stone-700 tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#EA580C]" />~{order.eta_minutes} min
              </div>
              <div className="text-xs font-semibold text-stone-900 tabular-nums">₹{order.total_inr}</div>
            </div>
          </div>

          {isCancelled ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 flex items-start gap-2.5 text-xs text-rose-800">
              <XCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Order cancelled</div>
                <div>{order.cancellation_reason ?? "Cancelled by user"}</div>
              </div>
            </div>
          ) : (
            <ol className="space-y-3 pl-1">
              {STEPS.map((step, idx) => {
                const done = idx <= currentIdx;
                const active = idx === currentIdx;
                const evt = order.events.find((e) => e.status === step.key);
                return (
                  <li key={step.key} className="flex items-start gap-3">
                    <div className="mt-0.5">
                      <CheckCircle2
                        className={`h-4.5 w-4.5 ${
                          done ? "text-emerald-600" : "text-stone-300"
                        } ${active ? "ring-4 ring-emerald-100 rounded-full" : ""}`}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className={`text-xs font-semibold ${done ? "text-[#1C1917]" : "text-stone-400"}`}>
                        {step.label}
                      </div>
                      {evt && (
                        <div className="text-[11px] text-stone-500">
                          {new Date(evt.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="rounded-xl border border-stone-200 p-3 space-y-1.5">
            {order.items.map((item) => (
              <div key={item.dish_id} className="flex justify-between text-xs">
                <span className="text-stone-600">
                  <strong>{item.quantity}×</strong> {item.name}
                </span>
                <span className="tabular-nums text-stone-800">₹{item.line_total}</span>
              </div>
            ))}
          </div>

          <p className="text-[10px] text-stone-400 text-center">
            Simulated delivery lifecycle persisted in PostgreSQL — survives server restarts.
          </p>
        </div>

        <div className="border-t border-[#E7DFD1] bg-[#FAF8F4] px-5 py-3.5 flex gap-2.5">
          {order.cancellable && (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => onCancel(order.order_id)}
              className="flex-1 rounded-xl border border-rose-200 bg-white py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition disabled:opacity-50"
            >
              {cancelling ? "Cancelling..." : "Cancel Order"}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl bg-[#1C1917] py-2.5 text-xs font-semibold text-white hover:bg-stone-800 transition"
          >
            Done
          </button>
        </div>
      </motion.div>
    </div>
  );
}

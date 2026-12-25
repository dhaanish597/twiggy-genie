import { useQuery } from "@tanstack/react-query";
import { Clock, Package, Radio } from "lucide-react";
import type { OrderView } from "../lib/types";
import { apiFetch } from "../lib/api";

const STATUS_STYLES: Record<string, string> = {
  PLACED: "bg-amber-50 text-amber-800 border-amber-200",
  ACCEPTED: "bg-sky-50 text-sky-800 border-sky-200",
  PREPARING: "bg-orange-50 text-orange-800 border-orange-200",
  OUT_FOR_DELIVERY: "bg-indigo-50 text-indigo-800 border-indigo-200",
  DELIVERED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  CANCELLED: "bg-rose-50 text-rose-800 border-rose-200",
};

export function OrdersPage({ onTrackOrder }: { onTrackOrder: (order: OrderView) => void }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["orders"],
    queryFn: () => apiFetch<{ orders: OrderView[] }>("/api/orders"),
    refetchInterval: (query) =>
      query.state.data?.orders.some((o) => !["DELIVERED", "CANCELLED"].includes(o.status)) ? 8000 : false,
  });

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 space-y-5 mx-auto max-w-4xl">
      <div>
        <h2 className="font-display text-3xl font-bold tracking-tight text-[#1C1917]">
          Orders & Live Tracking
        </h2>
        <p className="text-xs text-stone-500 mt-0.5">
          Open an order to follow each stage of its simulated delivery.
        </p>
      </div>

      {isError ? (
        <button onClick={() => refetch()}>Couldn’t load orders. Retry</button>
      ) : isLoading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div key={n} className="h-28 rounded-2xl bg-stone-200/70 animate-pulse" />
          ))}
        </div>
      ) : !data || data.orders.length === 0 ? (
        <div className="rounded-3xl border border-[#E7DFD1] bg-white p-12 text-center space-y-2">
          <Package className="h-8 w-8 text-stone-300 mx-auto" />
          <p className="text-sm font-semibold text-stone-700">No orders yet</p>
          <p className="text-xs text-stone-500">
            Ask Genie or add dishes from Discover to place your first order.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {data.orders.map((ord) => (
            <div
              key={ord.order_id}
              className="rounded-2xl border border-[#E7DFD1] bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-sm text-[#1C1917]">{ord.restaurant_name}</h3>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[ord.status] ?? "bg-stone-100"}`}
                  >
                    {ord.status.replace(/_/g, " ")}
                  </span>
                </div>
                <div className="text-xs text-stone-600">
                  {ord.items.map((i) => `${i.quantity}× ${i.name}`).join(" · ")}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-stone-400">
                  <span className="font-mono">{ord.order_id}</span>
                  <span>{new Date(ord.placed_at).toLocaleString()}</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3 w-3" />~{ord.eta_minutes} min
                  </span>
                </div>
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2">
                <span className="text-base font-semibold text-[#1C1917] tabular-nums">₹{ord.total_inr}</span>
                <button
                  type="button"
                  onClick={() => onTrackOrder(ord)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FAF8F4] border border-[#E7DFD1] px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:border-[#EA580C] hover:text-[#C2410C] transition"
                >
                  <Radio className="h-3.5 w-3.5 text-emerald-600" />
                  {ord.status === "DELIVERED" || ord.status === "CANCELLED" ? "View Receipt" : "Track Live"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

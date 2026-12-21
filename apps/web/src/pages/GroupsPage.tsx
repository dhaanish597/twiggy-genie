import { useState } from "react";
import { Copy, Plus, ShieldCheck, Users } from "lucide-react";
import { ALLERGENS, type Diet, type OrderView } from "../lib/types";
import { apiFetch, formatAllergen, formatDiet } from "../lib/api";

interface GroupView {
  id: string;
  invite_code: string;
  title: string;
  city: string;
  status: string;
  version: number;
  total_inr: number;
  restaurant: { id: string; name: string; is_open: boolean } | null;
  participants: Array<{
    id: string;
    display_name: string;
    diet: Diet;
    allergens: string[];
    is_host: boolean;
    subtotal_inr: number;
    items: Array<{ id: string; dish_id: string; name: string; quantity: number; line_total: number }>;
  }>;
}

export function GroupsPage({ onOrderPlaced }: { onOrderPlaced: (ord: OrderView) => void }) {
  const [title, setTitle] = useState("Team Lunch");
  const [hostName, setHostName] = useState("Host");
  const [joinCode, setJoinCode] = useState("");
  const [group, setGroup] = useState<GroupView | null>(null);
  const [activeParticipantId, setActiveParticipantId] = useState<string | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestDiet, setGuestDiet] = useState<Diet>("veg");
  const [guestAllergens, setGuestAllergens] = useState<string[]>([]);
  const [dishId, setDishId] = useState("D0001");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const createGroup = async () => {
    setError(null);
    setBusy(true);
    try {
      const g = await apiFetch<GroupView>("/api/groups", {
        method: "POST",
        body: JSON.stringify({ title, host_display_name: hostName }),
      });
      setGroup(g);
      setActiveParticipantId(g.participants[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create group.");
    } finally {
      setBusy(false);
    }
  };

  const loadGroup = async () => {
    if (!joinCode.trim()) return;
    setError(null);
    try {
      const g = await apiFetch<GroupView>(`/api/groups/${joinCode.trim().toUpperCase()}`);
      setGroup(g);
      setActiveParticipantId(g.participants[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Group not found.");
    }
  };

  const addGuest = async () => {
    if (!group || !guestName.trim()) return;
    setError(null);
    try {
      const res = await apiFetch<{ participant_id: string; group: GroupView }>(`/api/groups/${group.invite_code}/join`, {
        method: "POST",
        body: JSON.stringify({ display_name: guestName, diet: guestDiet, allergens: guestAllergens }),
      });
      setGroup(res.group);
      setActiveParticipantId(res.participant_id);
      setGuestName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join group.");
    }
  };

  const addItem = async () => {
    if (!group || !activeParticipantId) return;
    setError(null);
    try {
      const updated = await apiFetch<GroupView>(`/api/groups/${group.invite_code}/items`, {
        method: "POST",
        body: JSON.stringify({ participant_id: activeParticipantId, dish_id: dishId.trim(), quantity: 1 }),
      });
      setGroup(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dish blocked by participant safety policy.");
    }
  };

  const checkout = async () => {
    if (!group) return;
    setError(null);
    setBusy(true);
    try {
      const ord = await apiFetch<OrderView>(`/api/groups/${group.invite_code}/checkout`, {
        method: "POST",
      });
      onOrderPlaced(ord);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 space-y-6 max-w-4xl">
      <div>
        <h2 className="font-display text-2xl font-semibold text-[#1C1917]">Group Ordering</h2>
        <p className="text-xs text-stone-500 mt-0.5">
          Every participant’s dish is validated against their own dietary & allergen rules. Only the host can place the final order.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">{error}</div>
      )}

      {!group ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#E7DFD1] bg-white p-5 space-y-3">
            <h3 className="font-semibold text-sm text-[#1C1917] flex items-center gap-2">
              <Users className="h-4 w-4 text-[#EA580C]" /> Create a Group Cart
            </h3>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Group title"
              className="w-full rounded-xl border border-[#E7DFD1] px-3 py-2 text-sm outline-none focus:border-[#EA580C]"
            />
            <input
              type="text"
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              placeholder="Your display name"
              className="w-full rounded-xl border border-[#E7DFD1] px-3 py-2 text-sm outline-none focus:border-[#EA580C]"
            />
            <button
              type="button"
              disabled={busy}
              onClick={createGroup}
              className="w-full rounded-xl bg-[#EA580C] py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] transition"
            >
              Create Shared Order
            </button>
          </div>

          <div className="rounded-2xl border border-[#E7DFD1] bg-white p-5 space-y-3">
            <h3 className="font-semibold text-sm text-[#1C1917]">Join with Invite Code</h3>
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="e.g. A1B2C3D4"
              className="w-full rounded-xl border border-[#E7DFD1] px-3 py-2 text-sm font-mono uppercase outline-none focus:border-[#EA580C]"
            />
            <button
              type="button"
              onClick={loadGroup}
              className="w-full rounded-xl bg-[#1C1917] py-2.5 text-sm font-semibold text-white hover:bg-stone-800 transition"
            >
              Open Group Cart
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#E7DFD1] bg-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs text-stone-500">{group.city} · v{group.version} · {group.status}</div>
              <h3 className="font-display text-xl font-semibold text-[#1C1917]">{group.title}</h3>
              {group.restaurant && (
                <div className="text-xs text-emerald-700 font-medium mt-0.5">Locked to {group.restaurant.name}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(group.invite_code)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#E7DFD1] bg-[#FAF8F4] px-3.5 py-2 font-mono text-xs font-semibold text-[#1C1917] hover:border-[#EA580C]"
            >
              Code: {group.invite_code} <Copy className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-[#E7DFD1] bg-white p-4 space-y-3">
              <h4 className="font-semibold text-xs uppercase tracking-wide text-stone-500">Add Participant</h4>
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Friend's name"
                className="w-full rounded-xl border border-[#E7DFD1] px-3 py-2 text-xs outline-none focus:border-[#EA580C]"
              />
              <select
                value={guestDiet}
                onChange={(e) => setGuestDiet(e.target.value as Diet)}
                className="w-full rounded-xl border border-[#E7DFD1] px-3 py-2 text-xs"
              >
                {(["veg", "jain", "eggetarian", "nonveg"] as Diet[]).map((d) => (
                  <option key={d} value={d}>{formatDiet(d)}</option>
                ))}
              </select>
              <div className="flex flex-wrap gap-1.5">
                {ALLERGENS.slice(0, 5).map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setGuestAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]))}
                    className={`rounded-full px-2 py-0.5 text-[10px] border ${
                      guestAllergens.includes(a) ? "bg-rose-50 border-rose-300 text-rose-800" : "border-stone-200 text-stone-600"
                    }`}
                  >
                    {formatAllergen(a)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={addGuest}
                className="w-full rounded-xl bg-[#1C1917] py-2 text-xs font-semibold text-white"
              >
                Join Group
              </button>
            </div>

            <div className="rounded-2xl border border-[#E7DFD1] bg-white p-4 space-y-3">
              <h4 className="font-semibold text-xs uppercase tracking-wide text-stone-500">Add Dish (Validated Per Person)</h4>
              <select
                value={activeParticipantId ?? ""}
                onChange={(e) => setActiveParticipantId(e.target.value)}
                className="w-full rounded-xl border border-[#E7DFD1] px-3 py-2 text-xs"
              >
                {group.participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name} ({formatDiet(p.diet)})
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={dishId}
                  onChange={(e) => setDishId(e.target.value)}
                  placeholder="Dish ID e.g. D0001"
                  className="flex-1 rounded-xl border border-[#E7DFD1] px-3 py-2 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={addItem}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#EA580C] px-3 py-2 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {group.participants.map((p) => (
              <div key={p.id} className="rounded-2xl border border-[#E7DFD1] bg-white p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
                    {p.display_name}
                    {p.is_host && <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] text-[#C2410C]">Host</span>}
                    <span className="inline-flex items-center gap-1 text-[11px] font-normal text-emerald-700">
                      <ShieldCheck className="h-3 w-3" /> {formatDiet(p.diet)}
                    </span>
                  </div>
                  <span className="text-sm font-semibold tabular-nums">₹{p.subtotal_inr}</span>
                </div>
                {p.items.length > 0 && (
                  <div className="space-y-1 text-xs text-stone-600">
                    {p.items.map((it) => (
                      <div key={it.id} className="flex justify-between">
                        <span>{it.quantity}× {it.name} ({it.dish_id})</span>
                        <span className="tabular-nums">₹{it.line_total}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-[#E7DFD1] bg-[#FAF8F4] p-4">
            <div>
              <div className="text-xs text-stone-500">Group Total</div>
              <div className="text-xl font-semibold text-[#1C1917] tabular-nums">₹{group.total_inr}</div>
            </div>
            <button
              type="button"
              disabled={busy || group.total_inr === 0}
              onClick={checkout}
              className="rounded-xl bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] disabled:opacity-50"
            >
              Host Checkout
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

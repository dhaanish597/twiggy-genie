import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Minus, Plus, Users } from "lucide-react";
import { ALLERGENS, type Diet, type OrderView, type OrderPreview } from "../lib/types";
import { apiFetch, formatAllergen, formatDiet } from "../lib/api";
import { CheckoutModal } from "../components/CheckoutModal";

interface GroupView {
  invite_code: string;
  title: string;
  city: string;
  status: string;
  version: number;
  my_id: string | null;
  total_inr: number;
  restaurant: { id: string; name: string } | null;
  participants: Array<{
    id: string;
    display_name: string;
    is_host: boolean;
    subtotal_inr: number;
    items: Array<{ id: string; dish_id: string; name: string; quantity: number; line_total: number }>;
  }>;
}
type Choice = { id: string; name: string; restaurant: string; price: number; allergens: string[] };
const panel = "rounded-2xl border border-stone-200 bg-white p-5 space-y-4 min-w-0";
const field = "block w-full min-w-0 border border-stone-300 rounded-xl py-2.5 px-3 bg-white mt-1";
const primary = "min-h-11 px-4 py-2 rounded-xl bg-[#b73b0c] text-white font-bold disabled:opacity-50";
const secondary = "min-h-11 px-3 py-2 rounded-xl bg-stone-100 font-semibold hover:bg-stone-200";
const post = <T,>(path: string, data: object = {}) =>
  apiFetch<T>(path, { method: "POST", body: JSON.stringify(data) });

export function GroupsPage({ onOrderPlaced }: { onOrderPlaced: (ord: OrderView) => void }) {
  const qc = useQueryClient();
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get("group") ?? "");
  const [invite, setInvite] = useState("");
  const [title, setTitle] = useState("Team lunch");
  const [name, setName] = useState("");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [dishId, setDishId] = useState("");
  const [review, setReview] = useState<(OrderPreview & { version: number }) | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const path = "/api/groups/" + encodeURIComponent(code);
  const key = ["group", code];
  const { data: group, error: loadError } = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<GroupView>(path),
    enabled: !!code,
    refetchInterval: (query) => (query.state.data?.status === "OPEN" ? 3000 : false),
    retry: false,
  });
  const me = group?.participants.find((p) => p.id === group.my_id);
  const open = group?.status === "OPEN";
  const { data: choices, error: menuError } = useQuery({
    queryKey: ["group-menu", code, group?.restaurant?.id, me?.id],
    queryFn: () => apiFetch<Choice[]>(path + "/menu"),
    enabled: !!me && open,
    retry: false,
  });
  const selected = choices?.find((d) => d.id === dishId) ?? choices?.[0];
  const selectGroup = (next: string) => {
    setCode(next);
    setReview(null);
    setCopied(false);
    setError("");
    setDishId("");
    history.replaceState({}, "", next ? "/groups?group=" + encodeURIComponent(next) : "/groups");
  };
  const act = async (fn: () => Promise<void>) => {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const change = (dish_id: string, quantity: number) =>
    act(async () => {
      await post(path + "/items", { participant_id: me?.id, dish_id, quantity });
      await refresh();
    });
  const link = location.origin + "/groups?group=" + encodeURIComponent(code);
  return (
    <div className="h-full overflow-y-auto text-sm text-stone-900">
      <div className="mx-auto max-w-4xl space-y-5 p-4 pb-28 sm:p-7">
        <header className="space-y-2">
          <div className="flex items-center gap-2 font-semibold text-[#b73b0c]">
            <Users size={18} /> Group orders
          </div>
          <h1 className="font-display text-3xl tracking-tight font-bold break-words">
            {group?.title ?? "Share a table"}
          </h1>
          <p className="text-stone-600">
            {group
              ? `${group.city} · ${group.restaurant?.name ?? "First dish sets the restaurant"} · ${group.status.toLowerCase()}`
              : "One restaurant, one delivery. Everyone picks their own dishes and the host reviews the bill."}
          </p>
        </header>
        {(error || loadError || menuError) && (
          <p role="alert" className="text-rose-800">
            {error || loadError?.message || menuError?.message}
          </p>
        )}
        {!code ? (
          <div className="grid gap-4 md:grid-cols-2">
            <section className={panel}>
              <h2 className="font-bold text-lg">Start a group</h2>
              <label className="block">
                Occasion
                <input
                  className={field}
                  maxLength={80}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label className="block">
                Your name
                <input
                  className={field}
                  maxLength={50}
                  placeholder="Host"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <button
                className={primary}
                disabled={busy || !title.trim()}
                onClick={() =>
                  act(async () => {
                    const created = await post<GroupView>("/api/groups", {
                      title,
                      host_display_name: name.trim() || "Host",
                    });
                    selectGroup(created.invite_code);
                  })
                }
              >
                Create shared order
              </button>
            </section>
            <section className={panel}>
              <h2 className="font-bold text-lg">Already invited?</h2>
              <label className="block">
                Invitation link or code
                <input className={field} value={invite} onChange={(e) => setInvite(e.target.value)} />
              </label>
              <button
                className={secondary}
                disabled={!invite.trim()}
                onClick={() => {
                  const value = invite.trim();
                  try {
                    selectGroup(new URL(value).searchParams.get("group") || value);
                  } catch {
                    selectGroup(value);
                  }
                }}
              >
                Open group
              </button>
            </section>
          </div>
        ) : (
          <>
            <div className="flex gap-2 flex-wrap">
              <button disabled={busy} className={secondary} onClick={() => selectGroup("")}>
                Back to groups
              </button>
              {open && me && (
                <button
                  className={secondary + " flex items-center gap-2"}
                  onClick={() =>
                    act(async () => {
                      await navigator.clipboard.writeText(link);
                      setCopied(true);
                    })
                  }
                >
                  <Copy size={16} />
                  {copied ? "Link copied" : "Copy invite link"}
                </button>
              )}
            </div>
            {!group && !loadError && <p role="status">Opening group…</p>}
            {group && open && !me && (
              <section className={panel}>
                <h2 className="font-bold text-lg">Join this order</h2>
                <p>
                  Only your chosen name, items and subtotal are shared. Your saved restrictions still apply.
                </p>
                <label className="block">
                  Your name
                  <input
                    className={field}
                    maxLength={50}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label className="block">
                  Diet
                  <select className={field} value={diet} onChange={(e) => setDiet(e.target.value as Diet)}>
                    {(["veg", "jain", "eggetarian", "nonveg"] as const).map((d) => (
                      <option key={d} value={d}>
                        {formatDiet(d)}
                      </option>
                    ))}
                  </select>
                </label>
                <fieldset className="flex flex-wrap gap-2">
                  <legend className="mb-2">Additional allergens to avoid</legend>
                  {ALLERGENS.map((a) => (
                    <button
                      key={a}
                      aria-pressed={allergens.includes(a)}
                      className={secondary + " aria-pressed:bg-rose-100 aria-pressed:text-rose-800"}
                      onClick={() =>
                        setAllergens(
                          allergens.includes(a) ? allergens.filter((v) => v !== a) : [...allergens, a],
                        )
                      }
                    >
                      {formatAllergen(a)}
                    </button>
                  ))}
                </fieldset>
                <button
                  className={primary}
                  disabled={busy || !name.trim()}
                  onClick={() =>
                    act(async () => {
                      await post(path + "/join", { display_name: name, diet, allergens });
                      await refresh();
                    })
                  }
                >
                  Join group
                </button>
              </section>
            )}
            {group && me && (
              <>
                {open && (
                  <section className={panel}>
                    <h2 className="font-bold text-lg">Your contribution</h2>
                    <p className="text-stone-600">
                      Invites last 24 hours. The host’s dietary rules also apply to the combined bill.
                    </p>
                    <label className="block">
                      Compatible dishes
                      <select
                        className={field}
                        value={selected?.id ?? ""}
                        onChange={(e) => setDishId(e.target.value)}
                      >
                        {choices?.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} · ₹{d.price} · {d.restaurant}
                          </option>
                        ))}
                      </select>
                    </label>
                    {selected ? (
                      <p>
                        {selected.restaurant} ·{" "}
                        {selected.allergens.length
                          ? "Lists " + selected.allergens.map(formatAllergen).join(", ")
                          : "No allergens listed"}
                      </p>
                    ) : (
                      choices && <p>No eligible dishes at this restaurant. Ask the group to pick another.</p>
                    )}
                    <button
                      className={primary}
                      disabled={!selected || busy}
                      onClick={() => {
                        if (selected)
                          void change(
                            selected.id,
                            (me.items.find((i) => i.dish_id === selected.id)?.quantity ?? 0) + 1,
                          );
                      }}
                    >
                      Add to group
                    </button>
                  </section>
                )}
                <section className={panel}>
                  <h2 className="font-bold text-lg">Shared bill</h2>
                  {group.participants.map((p) => (
                    <div key={p.id} className="border-b border-stone-200 pb-3 space-y-2">
                      <div className="flex gap-2 justify-between font-bold">
                        <span className="break-all">
                          {p.display_name}
                          {p.is_host && " · Host"}
                          {me.id === p.id && " · You"}
                        </span>
                        ₹{p.subtotal_inr}
                      </div>
                      {p.items.map((it) => (
                        <div key={it.id} className="flex justify-between items-center gap-2 flex-wrap">
                          <span>
                            {it.quantity} × {it.name} · ₹{it.line_total}
                          </span>
                          {me.id === p.id && open && (
                            <div className="flex gap-2">
                              <button
                                aria-label={"Decrease " + it.name}
                                disabled={busy}
                                className={secondary}
                                onClick={() => change(it.dish_id, it.quantity - 1)}
                              >
                                <Minus size={16} />
                              </button>
                              <button
                                aria-label={"Increase " + it.name}
                                disabled={busy || it.quantity >= 20}
                                className={secondary}
                                onClick={() => change(it.dish_id, it.quantity + 1)}
                              >
                                <Plus size={16} />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                  <p className="font-bold text-lg" aria-live="polite">
                    Group total · ₹{group.total_inr}
                  </p>
                  {open && me.is_host && (
                    <div className="flex gap-3 flex-wrap">
                      <button
                        className={primary}
                        disabled={busy || !group.total_inr}
                        onClick={() =>
                          act(async () => {
                            const preview = await post<OrderPreview>(path + "/preview");
                            setReview({ ...preview, version: group.version });
                          })
                        }
                      >
                        Review group order
                      </button>
                      <button
                        className={secondary}
                        disabled={busy}
                        onClick={() => {
                          if (confirm("Close the group without ordering?"))
                            void act(async () => {
                              await post(path + "/close");
                              await refresh();
                            });
                        }}
                      >
                        Close group
                      </button>
                    </div>
                  )}
                </section>
              </>
            )}
            {review && open && group?.version === review.version && (
              <CheckoutModal
                preview={review}
                busy={busy}
                error={error}
                onClose={() => setReview(null)}
                onAcknowledgeHighValue={() =>
                  act(async () => {
                    const result = await post<{ stage: string }>("/api/orders/confirm-step", {
                      confirmation_id: review.confirmation_id,
                    });
                    setReview({ ...review, stage: result.stage });
                  })
                }
                onPlaceOrder={() =>
                  act(async () => {
                    const order = await post<OrderView>(path + "/checkout", {
                      confirmation_id: review.confirmation_id,
                    });
                    setReview(null);
                    await refresh();
                    onOrderPlaced(order);
                  })
                }
              />
            )}
            {review && group && group.version !== review.version && (
              <p role="alert">The group changed. Review the updated bill before ordering.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

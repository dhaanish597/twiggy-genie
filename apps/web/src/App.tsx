import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Compass,
  LogOut,
  MapPin,
  Menu,
  MessageSquarePlus,
  Package,
  Settings,
  ShoppingBag,
  Sparkles,
  Terminal,
  Users,
  X,
} from "lucide-react";
import { apiFetch, getStoredToken, setStoredToken } from "./lib/api";
import type { CartView, OrderPreview, OrderView, ProfileResponse, SafeDish } from "./lib/types";
import { BrandMark } from "./components/BrandMark";
import { CartPanel } from "./components/CartPanel";
import { CheckoutModal } from "./components/CheckoutModal";
import { OrderTrackingModal } from "./components/OrderTrackingModal";
import { AuthPage } from "./pages/AuthPage";
import { OnboardingPage } from "./pages/OnboardingPage";
import { ChatPage, type ChatBubble } from "./pages/ChatPage";
import { DiscoverPage } from "./pages/DiscoverPage";
import { OrdersPage } from "./pages/OrdersPage";
import { PreferencesPage } from "./pages/PreferencesPage";
import { GroupsPage } from "./pages/GroupsPage";
import { EvaluationsPage } from "./pages/EvaluationsPage";
import { DevelopersPage } from "./pages/DevelopersPage";

type RouteKey = "chat" | "discover" | "orders" | "groups" | "preferences" | "evaluations" | "developers";

function getInitialRoute(): RouteKey {
  const path = window.location.pathname.toLowerCase();
  if (path.startsWith("/evaluations")) return "evaluations";
  if (path.startsWith("/developers")) return "developers";
  if (path.startsWith("/discover")) return "discover";
  if (path.startsWith("/orders")) return "orders";
  if (path.startsWith("/groups")) return "groups";
  if (path.startsWith("/preferences")) return "preferences";
  return "chat";
}

export default function App() {
  const qc = useQueryClient();
  const [route, setRoute] = useState<RouteKey>(getInitialRoute);
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatBubble[]>([]);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [activePreview, setActivePreview] = useState<OrderPreview | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [trackingOrder, setTrackingOrder] = useState<OrderView | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  const showToast = (text: string, kind: "ok" | "err" = "ok") => {
    setToast({ text, kind });
    setTimeout(() => setToast(null), 3200);
  };

  const navigate = (next: RouteKey) => {
    setRoute(next);
    setMobileMenuOpen(false);
    const nextPath = next === "chat" ? "/" : `/${next}`;
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
  };

  const { data: meta } = useQuery({
    queryKey: ["meta"],
    queryFn: () => apiFetch<{ llm: { configured: boolean } }>("/api/meta"),
  });

  const checkSession = async () => {
    try {
      const prof = await apiFetch<ProfileResponse>("/api/profile");
      setAuthenticated(true);
      setNeedsOnboarding(!prof.profile.onboardingCompleted);
      qc.setQueryData(["profile"], prof);
    } catch {
      setAuthenticated(false);
      setNeedsOnboarding(false);
    } finally {
      setAuthChecked(true);
    }
  };

  useEffect(() => {
    checkSession();
  }, []);

  const { data: profile } = useQuery({
    queryKey: ["profile"],
    queryFn: () => apiFetch<ProfileResponse>("/api/profile"),
    enabled: authenticated,
  });

  const { data: cart, isLoading: cartLoading } = useQuery({
    queryKey: ["cart"],
    queryFn: () => apiFetch<CartView>("/api/cart"),
    enabled: authenticated,
  });

  const { data: conversationsData } = useQuery({
    queryKey: ["conversations"],
    queryFn: () => apiFetch<{ conversations: Array<{ id: string; title: string; updatedAt: string }> }>("/api/conversations"),
    enabled: authenticated,
  });

  const handleLogout = async () => {
    try {
      if (!getStoredToken()) {
        await fetch("/api/auth/sign-out", { method: "POST", credentials: "include" });
      }
    } catch {
      // ignore
    }
    setStoredToken(null);
    setAuthenticated(false);
    setNeedsOnboarding(false);
    setChatMessages([]);
    setConversationId(null);
    qc.clear();
  };

  const handleAddToCart = async (dish: SafeDish) => {
    setAddingDishId(dish.id);
    try {
      const updated = await apiFetch<CartView>("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dish_id: dish.id, quantity: 1 }),
      });
      qc.setQueryData(["cart"], updated);
      showToast(`Added ${dish.name} to cart`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not add dish", "err");
    } finally {
      setAddingDishId(null);
    }
  };

  const handleUpdateQty = async (dishId: string, quantity: number) => {
    setCartBusy(true);
    try {
      const updated = await apiFetch<CartView>(`/api/cart/items/${dishId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity }),
      });
      qc.setQueryData(["cart"], updated);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed", "err");
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    setCartBusy(true);
    try {
      const updated = await apiFetch<CartView>("/api/cart", { method: "DELETE" });
      qc.setQueryData(["cart"], updated);
      showToast("Cart cleared");
    } finally {
      setCartBusy(false);
    }
  };

  const handleOpenPreview = async () => {
    setCartBusy(true);
    setCheckoutError(null);
    try {
      const preview = await apiFetch<OrderPreview>("/api/orders/preview", { method: "POST", body: "{}" });
      setActivePreview(preview);
      setMobileCartOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not generate preview", "err");
    } finally {
      setCartBusy(false);
    }
  };

  const handleAckHighValue = async () => {
    if (!activePreview) return;
    setCheckoutBusy(true);
    setCheckoutError(null);
    try {
      const res = await apiFetch<{ stage: string }>("/api/orders/confirm-step", {
        method: "POST",
        body: JSON.stringify({ confirmation_id: activePreview.confirmation_id }),
      });
      setActivePreview({ ...activePreview, stage: res.stage });
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!activePreview) return;
    setCheckoutBusy(true);
    setCheckoutError(null);
    try {
      const placed = await apiFetch<OrderView>("/api/orders", {
        method: "POST",
        body: JSON.stringify({ confirmation_id: activePreview.confirmation_id }),
      });
      setActivePreview(null);
      setTrackingOrder(placed);
      qc.invalidateQueries({ queryKey: ["cart"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["profile"] });
      showToast(`Order ${placed.order_id} placed!`);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : "Could not place order");
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setCancellingOrder(true);
    try {
      const updated = await apiFetch<OrderView>(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Cancelled from live tracking" }),
      });
      setTrackingOrder(updated);
      qc.invalidateQueries({ queryKey: ["orders"] });
      showToast("Order cancelled");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Cannot cancel order", "err");
    } finally {
      setCancellingOrder(false);
    }
  };

  // Allow judges to view /evaluations and /developers directly without logging in
  if (!authenticated && (route === "evaluations" || route === "developers")) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex flex-col">
        <header className="flex items-center justify-between border-b border-[#E7DFD1] bg-white px-5 py-3">
          <button onClick={() => navigate("chat")}><BrandMark size="sm" /></button>
          <div className="flex items-center gap-4 text-xs font-semibold">
            <button onClick={() => navigate("evaluations")} className={route === "evaluations" ? "text-[#EA580C]" : "text-stone-600"}>
              Evaluations
            </button>
            <button onClick={() => navigate("developers")} className={route === "developers" ? "text-[#EA580C]" : "text-stone-600"}>
              MCP Docs
            </button>
            <button onClick={() => navigate("chat")} className="rounded-xl bg-[#EA580C] px-3 py-1.5 text-white">
              Launch App
            </button>
          </div>
        </header>
        <div className="flex-1 mx-auto w-full max-w-6xl">
          {route === "evaluations" ? <EvaluationsPage /> : <DevelopersPage isAuthenticated={false} />}
        </div>
      </div>
    );
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center">
        <BrandMark size="lg" />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AuthPage
        onAuthenticated={async (isDemo) => {
          setAuthenticated(true);
          if (isDemo) {
            setNeedsOnboarding(false);
            await qc.invalidateQueries({ queryKey: ["profile"] });
          } else {
            await checkSession();
          }
          navigate("chat");
        }}
        onOpenPublicRoute={(r) => navigate(r)}
      />
    );
  }

  if (needsOnboarding) {
    return (
      <OnboardingPage
        onComplete={() => {
          setNeedsOnboarding(false);
          qc.invalidateQueries({ queryKey: ["profile"] });
          qc.invalidateQueries({ queryKey: ["cart"] });
        }}
      />
    );
  }

  const navItems: Array<{ key: RouteKey; label: string; icon: typeof Sparkles }> = [
    { key: "chat", label: "Genie Chat", icon: Sparkles },
    { key: "discover", label: "Discover", icon: Compass },
    { key: "orders", label: "Orders", icon: Package },
    { key: "groups", label: "Group Orders", icon: Users },
    { key: "preferences", label: "Preferences", icon: Settings },
    { key: "evaluations", label: "Evaluations", icon: Activity },
    { key: "developers", label: "MCP Docs", icon: Terminal },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#F4EFE6] border-r border-[#E7DFD1]">
      <div className="p-4 flex items-center justify-between">
        <BrandMark size="sm" />
        <button onClick={() => setMobileMenuOpen(false)} className="lg:hidden p-1 text-stone-500">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="px-3 mb-3">
        <button
          type="button"
          onClick={() => {
            setConversationId(null);
            setChatMessages([]);
            navigate("chat");
          }}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-white border border-[#E7DFD1] py-2 text-xs font-semibold text-[#1C1917] shadow-2xs hover:border-[#EA580C] hover:text-[#C2410C] transition"
        >
          <MessageSquarePlus className="h-4 w-4 text-[#EA580C]" />
          New Order Chat
        </button>
      </div>

      {profile && (
        <div className="mx-3 mb-3 rounded-xl bg-white/70 border border-[#E7DFD1]/80 px-3 py-2 text-[11px] flex items-center gap-2 text-stone-600">
          <MapPin className="h-3.5 w-3.5 text-[#EA580C] shrink-0" />
          <span className="truncate font-medium">{profile.default_address.line1}, {profile.profile.city}</span>
        </div>
      )}

      <nav className="px-2 space-y-0.5">
        {navItems.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => navigate(key)}
            className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              route === key
                ? "bg-white text-[#C2410C] shadow-2xs border border-[#E7DFD1]"
                : "text-stone-600 hover:bg-white/60 hover:text-[#1C1917]"
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </nav>

      {conversationsData && conversationsData.conversations.length > 0 && (
        <div className="mt-5 px-3 flex-1 overflow-y-auto">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 px-1 mb-1.5">
            Recent Chats
          </div>
          <div className="space-y-1">
            {conversationsData.conversations.slice(0, 6).map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={async () => {
                  const res = await apiFetch<{
                    messages: Array<{ id: string; role: "user" | "assistant"; content: string; metadata?: Record<string, unknown> }>;
                  }>(`/api/conversations/${c.id}`);
                  setConversationId(c.id);
                  setChatMessages(
                    res.messages.map((m) => ({
                      id: m.id,
                      role: m.role,
                      content: m.content,
                      ...(m.metadata ?? {}),
                    })) as ChatBubble[],
                  );
                  navigate("chat");
                }}
                className="w-full truncate rounded-lg px-2 py-1.5 text-left text-[11px] text-stone-600 hover:bg-white/70 transition"
              >
                {c.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-auto border-t border-[#E7DFD1] p-3">
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-stone-500 hover:bg-white hover:text-rose-700 transition"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#FAF8F4]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 h-full">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 h-full shadow-2xl">{sidebarContent}</div>
          <div className="flex-1 bg-stone-950/35" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex flex-1 min-w-0 flex-col h-full">
        {/* Compact mobile header */}
        <header className="lg:hidden flex items-center justify-between border-b border-[#E7DFD1] bg-white px-3.5 py-2.5 shrink-0">
          <button type="button" aria-label="Open menu" onClick={() => setMobileMenuOpen(true)} className="p-1 text-stone-600">
            <Menu className="h-5 w-5" />
          </button>
          <BrandMark size="sm" />
          <button
            type="button"
            aria-label="Open cart"
            onClick={() => setMobileCartOpen(true)}
            className="relative rounded-xl p-1.5 text-stone-700 hover:bg-stone-100"
          >
            <ShoppingBag className="h-5 w-5" />
            {cart && cart.item_count > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#EA580C] text-[9px] font-bold text-white">
                {cart.item_count}
              </span>
            )}
          </button>
        </header>

        <main className="flex-1 min-h-0 overflow-hidden">
          {route === "chat" && (
            <ChatPage
              profile={profile ?? null}
              conversationId={conversationId}
              messages={chatMessages}
              setMessages={setChatMessages}
              onConversationCreated={(id) => {
                setConversationId(id);
                qc.invalidateQueries({ queryKey: ["conversations"] });
              }}
              onAddToCart={handleAddToCart}
              addingDishId={addingDishId}
              onCartUpdated={() => qc.invalidateQueries({ queryKey: ["cart"] })}
              onOpenPreview={(p) => {
                setCheckoutError(null);
                setActivePreview(p);
              }}
              onTrackOrder={(o) => setTrackingOrder(o)}
              llmConfigured={Boolean(meta?.llm.configured)}
            />
          )}
          {route === "discover" && <DiscoverPage onAddToCart={handleAddToCart} addingDishId={addingDishId} />}
          {route === "orders" && <OrdersPage onTrackOrder={(o) => setTrackingOrder(o)} />}
          {route === "groups" && <GroupsPage onOrderPlaced={(o) => setTrackingOrder(o)} />}
          {route === "preferences" && (
            <PreferencesPage
              profile={profile ?? null}
              onUpdated={() => {
                qc.invalidateQueries({ queryKey: ["profile"] });
                qc.invalidateQueries({ queryKey: ["cart"] });
                qc.invalidateQueries({ queryKey: ["restaurants"] });
              }}
            />
          )}
          {route === "evaluations" && <EvaluationsPage />}
          {route === "developers" && <DevelopersPage isAuthenticated={authenticated} />}
        </main>
      </div>

      {/* Desktop Right Live Cart */}
      {(route === "chat" || route === "discover") && (
        <aside className="hidden xl:block w-80 shrink-0 h-full border-l border-[#E7DFD1]">
          <CartPanel
            cart={cart ?? null}
            loading={cartLoading}
            busy={cartBusy}
            onUpdateQty={handleUpdateQty}
            onClear={handleClearCart}
            onPreview={handleOpenPreview}
          />
        </aside>
      )}

      {/* Mobile Cart Sheet */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end xl:hidden bg-stone-950/40">
          <div className="h-[80vh] w-full rounded-t-3xl overflow-hidden bg-white shadow-2xl flex flex-col">
            <div className="flex justify-end px-4 pt-2">
              <button onClick={() => setMobileCartOpen(false)} className="p-1 text-stone-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <CartPanel
                cart={cart ?? null}
                loading={cartLoading}
                busy={cartBusy}
                onUpdateQty={handleUpdateQty}
                onClear={handleClearCart}
                onPreview={handleOpenPreview}
              />
            </div>
          </div>
        </div>
      )}

      {/* Checkout Preview Modal */}
      {activePreview && (
        <CheckoutModal
          preview={activePreview}
          busy={checkoutBusy}
          error={checkoutError}
          onClose={() => setActivePreview(null)}
          onAcknowledgeHighValue={handleAckHighValue}
          onPlaceOrder={handlePlaceOrder}
        />
      )}

      {/* Live SSE Order Tracking Modal */}
      {trackingOrder && (
        <OrderTrackingModal
          initialOrder={trackingOrder}
          onClose={() => setTrackingOrder(null)}
          onCancel={handleCancelOrder}
          cancelling={cancellingOrder}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] rounded-2xl px-4 py-2.5 text-xs font-semibold shadow-lg ${
            toast.kind === "err" ? "bg-rose-700 text-white" : "bg-[#1C1917] text-white"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

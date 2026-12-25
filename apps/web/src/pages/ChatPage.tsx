import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ArrowUp,
  MapPin,
  SlidersHorizontal,
  Volume2,
  Flame,
  Users,
  Timer,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import { motion } from "motion/react";
import type {
  ChatConstraints,
  FilterSummary,
  OrderPreview,
  OrderView,
  ProfileResponse,
  SafeDish,
  ToolTrace,
} from "../lib/types";
import { formatAllergen, formatDiet, getStoredToken } from "../lib/api";
import { RecommendationCard } from "../components/RecommendationCard";
import { MealPicks } from "../components/MealPicks";
import { VoiceControl, useVoice } from "../components/VoiceControl";

export interface ChatBubble {
  id: string;
  role: "user" | "assistant";
  content: string;
  activeConstraints?: ChatConstraints;
  recommendedQuantities?: Record<string, number>;
  mode?: string;
  recommendedDishes?: SafeDish[];
  filterSummary?: FilterSummary | null;
  preview?: OrderPreview | null;
  placedOrder?: OrderView | null;
  quickReplies?: string[];
  traces?: ToolTrace[];
  latencyMs?: number;
}

const SUGGESTIONS = [
  { icon: Flame, text: "Bhai spicy veg ₹300 ke andar" },
  { icon: Timer, text: "Ready in 30 minutes" },
  { icon: Users, text: "Plan dinner for four under ₹1,000" },
];

function renderBoldText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={idx} className="font-semibold text-[#1C1917]">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export function ChatPage({
  profile,
  conversationId,
  messages,
  setMessages,
  onConversationCreated,
  onAddToCart,
  addingDishId,
  onCartUpdated,
  onOpenPreview,
  onTrackOrder,
  llmConfigured,
  onEditPreferences,
  onDiscover,
  activeOrder,
}: {
  profile: ProfileResponse | null;
  conversationId: string | null;
  messages: ChatBubble[];
  setMessages: React.Dispatch<React.SetStateAction<ChatBubble[]>>;
  onConversationCreated: (id: string) => void;
  onAddToCart: (dish: SafeDish, rules?: ChatConstraints, quantity?: number) => void;
  addingDishId: string | null;
  onCartUpdated: () => void;
  onOpenPreview: (preview: OrderPreview) => void;
  onTrackOrder: (order: OrderView) => void;
  llmConfigured: boolean;
  activeOrder?: OrderView;
  onEditPreferences: () => void;
  onDiscover: () => void;
}) {
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const voice = useVoice(input, setInput);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const stream = bottomRef.current?.parentElement;
    if (!stream || !messages.length) return;
    const recent = stream.querySelector<HTMLElement>("[data-recent]");
    if (recent)
      stream.scrollTop += recent.getBoundingClientRect().top - stream.getBoundingClientRect().top - 16;
    else stream.scrollTop = stream.scrollHeight;
  }, [messages, liveStatus]);

  const sendMessage = async (textToSend?: string) => {
    const content = (textToSend ?? input).trim();
    if (!content || streaming || voice.listening) return;
    voice.silence();
    const controller = new AbortController();
    request.current = controller;
    let complete = false;
    setInput("");
    setStreaming(true);
    setLiveStatus("Checking your request…");

    const userMsg: ChatBubble = { id: `u_${Date.now()}`, role: "user", content };
    setMessages((prev) => [...prev, userMsg]);

    try {
      const token = getStoredToken();
      const res = await fetch("/api/chat/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({
          conversation_id: conversationId ?? undefined,
          message: content,
          allow_deterministic_fallback: true,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`Chat failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let liveTraces: ToolTrace[] = [];

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";

        for (const block of blocks) {
          const eventLine = block.split("\n").find((l) => l.startsWith("event:"));
          const dataLine = block.split("\n").find((l) => l.startsWith("data:"));
          if (!eventLine || !dataLine) continue;
          const evtName = eventLine.slice(6).trim();
          let data: Record<string, unknown> = {};
          try {
            data = JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>;
          } catch {
            continue;
          }

          if (controller.signal.aborted) return;
          if (evtName === "delta" && typeof data.text === "string") {
            setLiveStatus(data.text);
          } else if (evtName === "tool_start") {
            setLiveStatus(String(data.label ?? data.toolName ?? "Running tool..."));
          } else if (evtName === "tool_end" && data.trace) {
            liveTraces = [...liveTraces, data.trace as ToolTrace];
          } else if (evtName === "result") {
            complete = true;
            if (typeof data.conversation_id === "string" && !conversationId) {
              onConversationCreated(data.conversation_id);
            }
            const replyText = String(data.reply ?? "");
            const bubble: ChatBubble = {
              id: `a_${Date.now()}`,
              role: "assistant",
              content: replyText,
              recommendedQuantities: data.recommendedQuantities as Record<string, number> | undefined,
              mode: String(data.mode ?? ""),
              activeConstraints: data.activeConstraints as ChatConstraints | undefined,
              recommendedDishes: (data.recommendedDishes as SafeDish[]) ?? [],
              filterSummary: (data.filterSummary as FilterSummary | null) ?? null,
              preview: (data.preview as OrderPreview | null) ?? null,
              placedOrder: ((data.placedOrder ?? data.trackedOrder) as OrderView | null) ?? null,
              quickReplies: (data.quickReplies as string[]) ?? [],
              traces: (data.traces as ToolTrace[]) ?? liveTraces,
              latencyMs: (data.metrics as { latencyMs?: number } | undefined)?.latencyMs,
            };
            setMessages((prev) => [...prev, bubble]);
            onCartUpdated();

            if (voice.enabled && replyText) voice.speak(replyText);
          } else if (evtName === "error") {
            complete = true;
            setMessages((prev) => [
              ...prev,
              {
                id: `e_${Date.now()}`,
                role: "assistant",
                content: `Sorry, something went wrong: ${String(data.message ?? "Unknown error")}`,
              },
            ]);
          }
        }
      }
      if (!complete) throw new Error("The connection closed. Check your cart and orders before retrying.");
    } catch (err) {
      if (controller.signal.aborted) return;
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          content: err instanceof Error ? err.message : "Network error communicating with Genie.",
        },
      ]);
    } finally {
      setStreaming(false);
      setLiveStatus(null);
    }
  };

  const composer = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void sendMessage();
      }}
      className="mx-auto max-w-4xl rounded-[22px] border border-stone-300 bg-white p-3 shadow-[0_6px_28px_#4f31090b] transition focus-within:border-orange-600 focus-within:ring-2 focus-within:ring-orange-100"
    >
      <textarea
        rows={messages.length ? 1 : 2}
        value={input}
        maxLength={1800}
        readOnly={voice.listening}
        aria-label="Ask Genie in English or Hinglish"
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void sendMessage();
          }
        }}
        placeholder="Ask Genie in English or Hinglish..."
        className="block w-full resize-none rounded-lg px-2 py-1 text-base placeholder:text-stone-500"
      />
      <div className="mt-1 flex items-center justify-between gap-1">
        <VoiceControl voice={voice} busy={streaming} />
        <button
          type="submit"
          disabled={streaming || voice.listening || !input.trim()}
          aria-label="Send message"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-dark text-white transition hover:bg-orange-900 disabled:bg-stone-200 disabled:text-stone-600"
        >
          <ArrowUp size={22} />
        </button>
      </div>
      {(voice.notice || voice.listening) && (
        <p role="status" className="px-2 pt-2 text-xs text-stone-700">
          {voice.listening ? "Listening… Review your words before sending." : voice.notice}
        </p>
      )}
    </form>
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-sand bg-white px-4 sm:min-h-16 sm:px-7">
        <button
          onClick={onEditPreferences}
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 text-sm font-bold"
        >
          <MapPin size={17} className="text-brand-dark" />
          {profile?.profile.city ?? "Location"}
          <ChevronDown size={14} />
        </button>
        {profile && (
          <button
            onClick={onEditPreferences}
            aria-label="Edit food preferences"
            className="inline-flex min-h-10 min-w-0 items-center gap-2 text-xs font-semibold text-emerald-800"
          >
            <ShieldCheck size={16} className="shrink-0" />
            <span className="truncate">
              {formatDiet(profile.profile.diet)}
              {profile.profile.allergens.length
                ? " · Avoid " + profile.profile.allergens.map(formatAllergen).join(", ")
                : ""}
              {profile.profile.defaultBudgetInr ? " · ₹" + profile.profile.defaultBudgetInr : ""}
            </span>
            <SlidersHorizontal size={15} className="shrink-0" />
          </button>
        )}
      </header>
      {activeOrder && (
        <button
          onClick={() => onTrackOrder(activeOrder)}
          className="flex min-h-11 items-center justify-between gap-3 bg-emerald-50 px-5 text-xs font-semibold text-emerald-900"
        >
          <span aria-live="polite" className="truncate">
            {activeOrder.restaurant_name} · {activeOrder.status.replaceAll("_", " ").toLowerCase()}
          </span>
          <span className="shrink-0">Track order →</span>
        </button>
      )}

      <div className="flex-1 space-y-6 overflow-y-auto px-4 py-5 sm:px-7 sm:py-7">
        {messages.length === 0 ? (
          <div className="mx-auto max-w-4xl pb-4 sm:pt-4">
            <p className="mb-2 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.12em] text-brand-dark">
              <Sparkles size={16} /> {llmConfigured ? "Ask Genie" : "Genie · Guided mode"}
            </p>
            <h1 className="mb-5 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
              What are you craving today?
            </h1>
            {composer}
            <div className="mt-4 flex flex-wrap gap-2">
              {SUGGESTIONS.map(({ text, icon: Icon }) => (
                <button
                  key={text}
                  type="button"
                  onClick={() => sendMessage(text)}
                  disabled={voice.listening}
                  className="inline-flex min-h-10 items-center gap-2 rounded-full border border-sand bg-white px-3 text-left text-xs font-semibold hover:border-orange-400 hover:text-brand-dark"
                >
                  <Icon size={15} className="shrink-0 text-brand-dark" />
                  {text}
                </button>
              ))}
            </div>
            {profile && (
              <MealPicks
                profile={profile}
                onAdd={onAddToCart}
                adding={addingDishId}
                onDiscover={onDiscover}
              />
            )}
          </div>
        ) : (
          messages.map((msg, index) => (
            <motion.div
              key={msg.id}
              data-recent={index === messages.length - 1 && !streaming ? "" : undefined}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className={`mx-auto max-w-4xl flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`min-w-0 max-w-full space-y-3 wrap-anywhere ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-[#1C1917] text-white rounded-br-md"
                      : "bg-white border border-[#E7DFD1] text-stone-700 shadow-xs rounded-bl-md"
                  }`}
                >
                  {msg.role === "user" ? msg.content : renderBoldText(msg.content)}
                </div>

                {msg.role === "assistant" && (
                  <button
                    aria-label="Replay response"
                    disabled={voice.listening}
                    onClick={() => voice.speak(msg.content)}
                    className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-brand-dark"
                  >
                    <Volume2 size={15} /> Listen
                  </button>
                )}

                {/* Explainable recommendation cards */}
                {msg.recommendedDishes && msg.recommendedDishes.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-3 w-full">
                    {msg.recommendedDishes.map((dish) => {
                      const portions =
                        msg.recommendedQuantities?.[dish.id] ??
                        (msg.activeConstraints?.plan ? 1 : (msg.activeConstraints?.servings ?? 1));
                      return (
                        <RecommendationCard
                          key={dish.id}
                          dish={dish}
                          portions={portions}
                          filterSummary={msg.filterSummary}
                          onAddToCart={(d) =>
                            onAddToCart(
                              d,
                              messages.at(-1)?.activeConstraints ?? msg.activeConstraints,
                              portions,
                            )
                          }
                          onDouble={() =>
                            onAddToCart(dish, messages.at(-1)?.activeConstraints ?? msg.activeConstraints, 2)
                          }
                          addingDishId={streaming ? "busy" : addingDishId}
                          onQuickAction={(q) => sendMessage(q)}
                        />
                      );
                    })}
                  </div>
                )}

                {/* Action buttons for preview / tracking */}
                {index === messages.length - 1 && msg.preview && (
                  <button
                    type="button"
                    onClick={() => onOpenPreview(msg.preview!)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#C2410C] transition"
                  >
                    Open Confirmation Preview · ₹{msg.preview.total_inr}
                  </button>
                )}

                {msg.placedOrder && (
                  <button
                    type="button"
                    onClick={() => onTrackOrder(msg.placedOrder!)}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 transition"
                  >
                    Track Live Order ({msg.placedOrder.order_id})
                  </button>
                )}

                {/* Quick replies */}
                {index === messages.length - 1 && msg.quickReplies && msg.quickReplies.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.quickReplies.map((qr) => (
                      <button
                        key={qr}
                        type="button"
                        disabled={streaming || voice.listening}
                        onClick={() => sendMessage(qr)}
                        className="rounded-full border border-[#E7DFD1] bg-[#FAF8F4] px-3 py-1 text-xs font-medium text-stone-700 hover:border-[#EA580C] hover:text-[#C2410C] transition"
                      >
                        {qr}
                      </button>
                    ))}
                  </div>
                )}

                {/* Expandable MCP Tool Trace */}
                {msg.traces && msg.traces.length > 0 && (
                  <div className="text-[11px]">
                    <button
                      type="button"
                      onClick={() => setExpandedTraceId((cur) => (cur === msg.id ? null : msg.id))}
                      className="inline-flex items-center gap-1.5 text-stone-400 hover:text-stone-700 transition font-medium"
                    >
                      <Wrench className="h-3 w-3" />
                      {msg.traces.length} MCP tool call{msg.traces.length > 1 ? "s" : ""}
                      {msg.latencyMs !== undefined ? ` · ${msg.latencyMs} ms` : ""}
                      {msg.mode === "deterministic_parser" ? " · Offline parser" : ""}
                      {expandedTraceId === msg.id ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>

                    {expandedTraceId === msg.id && (
                      <div className="mt-2 space-y-1.5 rounded-xl border border-[#E7DFD1] bg-[#FAF8F4] p-2.5 font-mono text-[10px]">
                        {msg.traces.map((t, i) => (
                          <div
                            key={`${t.toolName}-${i}`}
                            className="flex items-start justify-between gap-2 border-b border-stone-200/70 pb-1.5 last:border-b-0 last:pb-0"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                {t.success ? (
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                                ) : (
                                  <XCircle className="h-3 w-3 text-rose-600 shrink-0" />
                                )}
                                <span className="font-semibold text-stone-800">{t.toolName}</span>
                              </div>
                              <div className="mt-0.5 text-stone-500 whitespace-pre-wrap wrap-anywhere">
                                in: {JSON.stringify(t.input)}
                              </div>
                              <div className="text-stone-600 whitespace-pre-wrap wrap-anywhere">
                                out: {JSON.stringify(t.outputSummary)}
                              </div>
                            </div>
                            <span className="shrink-0 text-stone-400 tabular-nums">{t.durationMs}ms</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          ))
        )}

        {liveStatus && (
          <div role="status" className="mx-auto flex max-w-4xl items-center gap-2 text-xs text-stone-500">
            <span className="h-2 w-2 rounded-full bg-[#EA580C] animate-pulse" />
            <span>{liveStatus}</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {messages.length > 0 && <div className="shrink-0 bg-ivory px-3 pb-3 sm:px-7 sm:pb-5">{composer}</div>}
    </div>
  );
}

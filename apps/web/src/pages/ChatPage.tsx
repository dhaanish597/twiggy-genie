import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import { motion } from "motion/react";
import type { FilterSummary, OrderPreview, OrderView, ProfileResponse, SafeDish, ToolTrace } from "../lib/types";
import { formatAllergen, formatDiet, getStoredToken } from "../lib/api";
import { RecommendationCard } from "../components/RecommendationCard";
import { VoiceControl } from "../components/VoiceControl";

export interface ChatBubble {
  id: string;
  role: "user" | "assistant";
  content: string;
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
  "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts",
  "Bhai kuch veg mangwa do 250 ke andar, peanuts nahi chahiye",
  "Light Jain lunch options",
  "Dessert under ₹150",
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
}: {
  profile: ProfileResponse | null;
  conversationId: string | null;
  messages: ChatBubble[];
  setMessages: React.Dispatch<React.SetStateAction<ChatBubble[]>>;
  onConversationCreated: (id: string) => void;
  onAddToCart: (dish: SafeDish) => void;
  addingDishId: string | null;
  onCartUpdated: () => void;
  onOpenPreview: (preview: OrderPreview) => void;
  onTrackOrder: (order: OrderView) => void;
  llmConfigured: boolean;
}) {
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const [speakEnabled, setSpeakEnabled] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveStatus]);

  const sendMessage = async (textToSend?: string) => {
    const content = (textToSend ?? input).trim();
    if (!content || streaming) return;
    setInput("");
    setStreaming(true);
    setLiveStatus("Connecting to Genie via MCP...");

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

          if (evtName === "tool_start") {
            setLiveStatus(String(data.label ?? data.toolName ?? "Running tool..."));
          } else if (evtName === "tool_end" && data.trace) {
            liveTraces = [...liveTraces, data.trace as ToolTrace];
          } else if (evtName === "result") {
            if (typeof data.conversation_id === "string" && !conversationId) {
              onConversationCreated(data.conversation_id);
            }
            const replyText = String(data.reply ?? "");
            const bubble: ChatBubble = {
              id: `a_${Date.now()}`,
              role: "assistant",
              content: replyText,
              mode: String(data.mode ?? ""),
              recommendedDishes: (data.recommendedDishes as SafeDish[]) ?? [],
              filterSummary: (data.filterSummary as FilterSummary | null) ?? null,
              preview: (data.preview as OrderPreview | null) ?? null,
              placedOrder: (data.placedOrder as OrderView | null) ?? null,
              quickReplies: (data.quickReplies as string[]) ?? [],
              traces: (data.traces as ToolTrace[]) ?? liveTraces,
              latencyMs: (data.metrics as { latencyMs?: number } | undefined)?.latencyMs,
            };
            setMessages((prev) => [...prev, bubble]);
            onCartUpdated();

            if (speakEnabled && "speechSynthesis" in window && replyText) {
              try {
                const utter = new SpeechSynthesisUtterance(replyText.replace(/\*\*/g, ""));
                utter.lang = "en-IN";
                window.speechSynthesis.speak(utter);
              } catch {
                // ignore speech errors
              }
            }
          } else if (evtName === "error") {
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
    } catch (err) {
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

  return (
    <div className="flex h-full flex-col">
      {/* Subtle status banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DFD1] bg-white/80 px-4 sm:px-6 py-2.5 backdrop-blur-xs">
        <div className="flex items-center gap-2 text-xs text-stone-600">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <span>
            {profile ? (
              <>
                <strong className="text-[#1C1917]">{formatDiet(profile.profile.diet)}</strong>
                {profile.profile.allergens.length > 0 && (
                  <> · Avoid {profile.profile.allergens.map(formatAllergen).join(", ")}</>
                )}
                {" · "}
                {profile.profile.city}
                {profile.profile.defaultBudgetInr ? ` · ₹${profile.profile.defaultBudgetInr} budget` : ""}
              </>
            ) : (
              "Loading safety profile..."
            )}
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold border ${
            llmConfigured
              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
              : "bg-amber-50 border-amber-200 text-amber-800"
          }`}
        >
          <Cpu className="h-3 w-3" />
          {llmConfigured ? "Live LLM + MCP" : "Offline Deterministic Parser + MCP"}
        </span>
      </div>

      {/* Message stream */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-6">
        {messages.length === 0 ? (
          <div className="mx-auto max-w-xl py-8 sm:py-14 text-center space-y-6">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFF7ED] border border-orange-200">
              <Sparkles className="h-7 w-7 text-[#EA580C]" />
            </div>
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#1C1917]">
                What are you craving today?
              </h2>
              <p className="mt-2 text-sm text-stone-500">
                Ask in English or Hinglish. Every action goes through the authenticated MCP server with strict
                dietary, allergen, budget, and confirmation checks.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
              {SUGGESTIONS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="rounded-2xl border border-[#E7DFD1] bg-white p-3.5 text-xs font-medium text-stone-700 shadow-xs hover:border-[#EA580C] hover:text-[#C2410C] transition"
                >
                  “{prompt}”
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div className={`max-w-[92%] sm:max-w-[82%] space-y-3 ${msg.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-[#1C1917] text-white rounded-br-md"
                      : "bg-white border border-[#E7DFD1] text-stone-700 shadow-xs rounded-bl-md"
                  }`}
                >
                  {msg.role === "user" ? msg.content : renderBoldText(msg.content)}
                </div>

                {/* Explainable recommendation cards */}
                {msg.recommendedDishes && msg.recommendedDishes.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-3 w-full">
                    {msg.recommendedDishes.map((dish) => (
                      <RecommendationCard
                        key={dish.id}
                        dish={dish}
                        filterSummary={msg.filterSummary}
                        onAddToCart={onAddToCart}
                        addingDishId={addingDishId}
                        onQuickAction={(q) => sendMessage(q)}
                      />
                    ))}
                  </div>
                )}

                {/* Action buttons for preview / tracking */}
                {msg.preview && (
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
                {msg.quickReplies && msg.quickReplies.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.quickReplies.map((qr) => (
                      <button
                        key={qr}
                        type="button"
                        disabled={streaming}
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
                      {expandedTraceId === msg.id ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </button>

                    {expandedTraceId === msg.id && (
                      <div className="mt-2 space-y-1.5 rounded-xl border border-[#E7DFD1] bg-[#FAF8F4] p-2.5 font-mono text-[10px]">
                        {msg.traces.map((t, i) => (
                          <div key={`${t.toolName}-${i}`} className="flex items-start justify-between gap-2 border-b border-stone-200/70 pb-1.5 last:border-b-0 last:pb-0">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                {t.success ? (
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                                ) : (
                                  <XCircle className="h-3 w-3 text-rose-600 shrink-0" />
                                )}
                                <span className="font-semibold text-stone-800">{t.toolName}</span>
                              </div>
                              <div className="mt-0.5 text-stone-500 truncate max-w-[340px]">
                                in: {JSON.stringify(t.input)}
                              </div>
                              <div className="text-stone-600 truncate max-w-[340px]">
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
          <div className="flex items-center gap-2 text-xs text-stone-500">
            <span className="h-2 w-2 rounded-full bg-[#EA580C] animate-pulse" />
            <span>{liveStatus}</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Sticky Composer */}
      <div className="border-t border-[#E7DFD1] bg-white p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="mx-auto flex max-w-4xl items-center gap-2 rounded-2xl border border-[#E7DFD1] bg-[#FAF8F4] px-2 py-1.5 focus-within:border-[#EA580C] focus-within:ring-2 focus-within:ring-orange-100 transition"
        >
          <VoiceControl
            onTranscript={(t) => setInput((prev) => (prev ? `${prev} ${t}` : t))}
            speakEnabled={speakEnabled}
            onToggleSpeak={() => setSpeakEnabled((v) => !v)}
          />
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Genie in English or Hinglish..."
            className="flex-1 bg-transparent py-2 px-1 text-sm text-[#1C1917] placeholder:text-stone-400 outline-none"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            aria-label="Send message"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EA580C] text-white transition hover:bg-[#C2410C] disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}

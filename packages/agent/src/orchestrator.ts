import { type AgentState, type Diet, type FilterAuditSummary, type SafeDishView } from "@twiggy/shared";
import { connectTwiggyMcpClient, type TwiggyMcpClientHandle } from "@twiggy/mcp";
import { applyProposal, buildSystemPrompt, interpretationTool } from "./prompt.js";
import { estimateCostUsd, generateLlmStep, getLlmProviderStatus } from "./providers.js";
import { deriveNextAgentState, type ConversationContextState } from "./state.js";

export interface AgentToolTrace {
  toolName: string;
  label: string;
  input: Record<string, unknown>;
  outputSummary: Record<string, unknown>;
  success: boolean;
  durationMs: number;
  errorCode?: string;
}

export interface AgentRunResult {
  reply: string;
  nextState: AgentState;
  nextContext: ConversationContextState;
  mode: "llm" | "deterministic_parser";
  provider: string;
  model: string;
  recommendedDishes: SafeDishView[];
  recommendedQuantities?: Record<string, number>;
  filterSummary: FilterAuditSummary | null;
  preview: Record<string, unknown> | null;
  placedOrder: Record<string, unknown> | null;
  trackedOrder: Record<string, unknown> | null;
  quickReplies: string[];
  traces: AgentToolTrace[];
  metrics: {
    toolCallsCount: number;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  };
}

export interface AgentStreamEvent {
  type: "status" | "tool_start" | "tool_end" | "delta" | "result" | "error";
  payload: Record<string, unknown>;
}

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Finding compatible restaurants",
  get_menu: "Checking menu & allergens",
  add_to_cart: "Updating your cart",
  update_cart_item: "Adjusting item quantity",
  remove_from_cart: "Removing item from cart",
  replace_cart_item: "Swapping dish safely",
  clear_cart: "Clearing cart",
  view_cart: "Reviewing your cart",
  tighten_cart: "Applying your limits to any current cart",
  preview_order: "Preparing transparent order preview",
  acknowledge_high_value: "Recording high-value confirmation step",
  place_order: "Placing verified order",
  track_order: "Checking live order status",
  cancel_order: "Cancelling eligible order",
  get_preferences: "Loading dietary & taste preferences",
  get_order_history: "Checking past orders",
};

export { parseDeterministicConstraints } from "./parser.js";
import { parseDeterministicConstraints } from "./parser.js";

function makeTrace(
  toolName: string,
  input: Record<string, unknown>,
  res: { ok: boolean; data: Record<string, unknown> },
  durationMs: number,
): AgentToolTrace {
  const errObj = res.data.error as { code?: string; message?: string } | undefined;
  return {
    toolName,
    label: TOOL_LABELS[toolName] ?? toolName,
    input: "confirmation_id" in input ? { ...input, confirmation_id: "[redacted]" } : input,
    outputSummary: res.ok
      ? summarizeForUi(toolName, res.data)
      : { error: errObj?.code ?? "ERROR", message: errObj?.message ?? "Rejected by policy" },
    success: res.ok,
    durationMs,
    ...(errObj?.code ? { errorCode: errObj.code } : {}),
  };
}

function summarizeForUi(toolName: string, data: Record<string, unknown>): Record<string, unknown> {
  if (toolName === "search_restaurants") {
    return {
      restaurants: data.total_restaurants ?? 0,
      eligibleDishes:
        (data.filter_summary as { eligibleDishesRemaining?: number } | undefined)?.eligibleDishesRemaining ??
        0,
      closedExcluded:
        (data.filter_summary as { closedRestaurantsExcluded?: number } | undefined)
          ?.closedRestaurantsExcluded ?? 0,
    };
  }
  if (toolName === "preview_order") {
    return { total_inr: data.total_inr, stage: data.stage, high_value: data.requires_high_value_approval };
  }
  if (toolName === "place_order" || toolName === "track_order" || toolName === "cancel_order") {
    return { order_id: data.order_id, status: data.status, total_inr: data.total_inr };
  }
  if (toolName.includes("cart")) {
    return { items: data.item_count, total_inr: data.total_inr, version: data.version };
  }
  return { ok: true };
}

export async function runGenieTurn(params: {
  mcpUrl: string;
  bearerToken: string;
  userMessage: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  currentState: AgentState;
  context: ConversationContextState;
  profile: {
    diet: Diet;
    allergens: string[];
    city: string;
    defaultBudgetInr: number | null;
  };
  allowDeterministicFallback?: boolean;
  forceDeterministic?: boolean;
  onEvent?: (evt: AgentStreamEvent) => void;
}): Promise<AgentRunResult> {
  const startTime = Date.now();
  const llmStatus = getLlmProviderStatus();

  if (!params.forceDeterministic && !llmStatus.configured && !params.allowDeterministicFallback) {
    throw new Error(
      "LLM_UNCONFIGURED: Configure GEMINI_API_KEY (or fallback provider) to run the live LLM agent.",
    );
  }

  let mcp: TwiggyMcpClientHandle | null = null;
  try {
    mcp = await connectTwiggyMcpClient({
      mcpUrl: params.mcpUrl,
      bearerToken: params.bearerToken,
      clientName: "twiggy-genie-agent",
    });

    const { userMessage, context, profile, onEvent } = params;
    const parsed = parseDeterministicConstraints(userMessage, context.activeConstraints);
    const c = parsed.constraints;
    const text = userMessage.toLowerCase();
    const hi = c.language === "hinglish";
    const traces: AgentToolTrace[] = [];
    const client = mcp;
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      if (traces.length >= 6) throw new Error("Tool limit reached. Check the cart before continuing.");
      onEvent?.({ type: "tool_start", payload: { toolName: name, label: TOOL_LABELS[name] } });
      const t0 = Date.now();
      const res = await client.callToolJson<Record<string, unknown>>(name, args);
      const trace = makeTrace(name, args, res, Date.now() - t0);
      traces.push(trace);
      onEvent?.({ type: "tool_end", payload: { trace } });
      return res;
    };

    const nextContext: ConversationContextState = { ...context, activeConstraints: c };
    // Only the immediately preceding, uninterrupted preview can be accepted.
    delete nextContext.pendingConfirmationId;
    delete nextContext.highValuePending;
    const result: AgentRunResult = {
      nextContext,
      nextState: "UNDERSTANDING",
      reply: "",
      mode: "deterministic_parser",
      model: "deterministic-parser-v2",
      provider: "offline-deterministic",
      recommendedDishes: [],
      filterSummary: null,
      preview: null,
      placedOrder: null,
      trackedOrder: null,
      quickReplies: [],
      traces,
      metrics: { toolCallsCount: 0, latencyMs: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 },
    };
    const finish = (reply: string, quickReplies: string[] = [], clarify = false) => {
      result.reply = reply;
      result.quickReplies = quickReplies;
      result.nextState = deriveNextAgentState({
        currentState: "UNDERSTANDING",
        toolsCalled: traces.filter((t) => t.success).map((t) => t.toolName),
        hasPendingConfirmation: Boolean(nextContext.pendingConfirmationId),
        requiresHighValueApproval: Boolean(nextContext.highValuePending),
        askedClarification: clarify,
        orderPlaced: Boolean(result.placedOrder),
        orderCancelled: traces.some((t) => t.toolName === "cancel_order" && t.success),
        orderTracked: Boolean(result.trackedOrder),
      });
      result.metrics.toolCallsCount = traces.length;
      result.metrics.latencyMs = Date.now() - startTime;
      onEvent?.({ type: "delta", payload: { text: reply } });
      return result;
    };
    const ask = (message: string, options: string[] = []) => finish(message, options, true);
    const rejected = (res: Awaited<ReturnType<typeof call>>) =>
      finish(
        (res.data.error as { message?: string } | undefined)?.message ??
          "That request was rejected. Please check your cart.",
        ["View cart"],
      );
    const clarify = () =>
      ask(hi ? "Spicy ya mild, kya pasand hai?" : "What sounds good, something spicy or mild?", [
        "Spicy under ₹300",
        "Mild South Indian",
      ]);
    const intent = parsed.intent;
    if (intent === "clarify_language")
      return ask("I couldn't verify all your requirements. Could you restate them in English or Hinglish? The catalogue only labels peanut, tree nuts, dairy, gluten, soy, egg and shellfish.");
    if (intent === "greeting")
      return finish(
        hi
          ? "Namaste! Kya khana hai?"
          : "Tell me a dish, a budget or a delivery time and I’ll check the menus.",
        ["Spicy veg under ₹300", "Plan dinner for four under ₹1,000"],
      );
    if (intent === "hold")
      return finish(
        hi
          ? "Theek hai, order place nahi kiya."
          : "I’ve paused checkout. Your cart is unchanged. Review a new preview when ready.",
        ["View cart", "Preview order"],
      );
    if (intent === "confirm") {
      const id = context.pendingConfirmationId;
      if (!id)
        return ask(
          hi
            ? "Abhi preview nahi hai. Cart dikhaun?"
            : "There’s no active preview. Would you like to review your cart?",
          ["Preview order", "View cart"],
        );
      if (context.highValuePending) {
        const ack = await call("acknowledge_high_value", { confirmation_id: id });
        if (!ack.ok) return rejected(ack);
        if (!ack.data.ready_to_place) {
          nextContext.pendingConfirmationId = id;
          nextContext.highValuePending = true;
          return finish(`First approval recorded. Confirm again to place the ₹${ack.data.total_inr} order.`, [
            "Confirm order",
            "Stop",
          ]);
        }
      }
      const placed = await call("place_order", { confirmation_id: id });
      if (!placed.ok) return rejected(placed);
      result.placedOrder = placed.data;
      nextContext.lastOrderId = String(placed.data.order_id);
      delete nextContext.lastRecommendedDishIds;
      delete nextContext.lastQuantities;
      delete nextContext.lastTop;
      delete nextContext.activeConstraints;
      return finish(
        `${hi ? "Order ho gaya" : "Order placed"} · ₹${placed.data.total_inr} · ~${placed.data.eta_minutes} min (simulated delivery).`,
        ["Where is my food?"],
      );
    }

    const previous = context.activeConstraints;
    const cardPrice = text.match(/cheaper than ₹(\d+)/);
    if (cardPrice) {
      c.explicitMaxBudgetInr = Math.min(previous?.explicitMaxBudgetInr ?? Infinity,
        Number(cardPrice[1]) * (c.servings ?? 1) - 1);
    }
    const top = context.lastTop;
    if (top) {
      if (!cardPrice && /cheaper|sasta/.test(text))
        c.explicitMaxBudgetInr = Math.min(
          c.explicitMaxBudgetInr ?? Infinity,
          top.price * (c.servings ?? 1) - 1,
        );
      if (/faster|jaldi/.test(text)) c.maxEtaMinutes = Math.min(c.maxEtaMinutes ?? Infinity, top.eta - 1);
      if (/similar/.test(text)) c.cuisine ??= top.cuisine;
      if (/alternatives|different|not interested|similar/.test(text))
        c.excludedIds = [
          ...new Set([...(c.excludedIds ?? []), ...(context.lastRecommendedDishIds ?? [])]),
        ].slice(-50);
    }
    if (
      (intent === "search" || intent === "clarify_vague") &&
      !params.forceDeterministic &&
      llmStatus.configured
    ) {
      try {
        const llm = await generateLlmStep({
          systemPrompt: buildSystemPrompt(parsed.broadenSearch ? { activeConstraints: c } : context),
          messages: [{ role: "user", content: userMessage }],
          tools: [interpretationTool],
          timeoutMs: 8000,
        });
        result.metrics.inputTokens = llm.inputTokens;
        result.metrics.outputTokens = llm.outputTokens;
        result.metrics.estimatedCostUsd = estimateCostUsd(llm.model, llm.inputTokens, llm.outputTokens);
        const proposal = llm.toolCalls[0];
        if (!proposal || proposal.name !== interpretationTool.name) throw new Error("Invalid interpretation");
        const vague = applyProposal(c, proposal.args, previous, parsed.broadenSearch);
        result.mode = "llm";
        result.model = llm.model;
        result.provider = llm.provider;
        if (vague && !parsed.broadenSearch && !c.restaurantName && !c.query && !c.cuisine && !c.explicitMaxBudgetInr) return clarify();
      } catch {
        if (!params.allowDeterministicFallback)
          throw new Error("LLM_ERROR: No valid interpretation received.");
        onEvent?.({ type: "status", payload: { state: "USING_OFFLINE_PARSER" } });
      }
    }
    if (intent === "clarify_vague") return clarify();
    if (
      (c.explicitMaxBudgetInr ?? 1) < 1 ||
      (c.maxEtaMinutes ?? 1) < 1 ||
      (c.servings ?? 1) > 50 ||
      (c.servings ?? 1) < 1 ||
      (parsed.requestedQty ?? 1) > 50 ||
      parsed.requestedQty === 0
    )
      return ask("Please use positive prices and times, with 1–50 portions. What should I use?");
    const rules = {
      session_diet: c.sessionDiet,
      session_allergens: c.sessionAllergens,
      max_budget_inr: c.explicitMaxBudgetInr,
    };
    if (intent === "search" && (
      c.sessionDiet !== previous?.sessionDiet ||
      JSON.stringify(c.sessionAllergens) !== JSON.stringify(previous?.sessionAllergens) ||
      (c.explicitMaxBudgetInr !== previous?.explicitMaxBudgetInr && !/cheaper|sasta/.test(text))
    )) {
      const tightened = await call("tighten_cart", rules);
      if (!tightened.ok) return rejected(tightened);
    }
    const searchArgs = () => ({
      dish_only: true,
      query: c.query,
      cuisine: c.cuisine,
      restaurant_name: c.restaurantName,
      sort: c.sort,
      limit: 4,
      exclude_allergens: c.sessionAllergens,
      diet: c.sessionDiet,
      max_price: c.explicitMaxBudgetInr,
      min_price: c.minPrice,
      max_eta_minutes: c.maxEtaMinutes,
      min_spice: c.minSpice,
      max_spice: c.maxSpice,
      exclude_terms: c.excludedTerms,
      exclude_ids: c.excludedIds,
      portions: c.servings,
      plan: c.plan,
      dessert: c.dessert,
    });
    const preview = async () => {
      const res = await call("preview_order", rules);
      if (!res.ok) return rejected(res);
      const p = res.data;
      if (c.maxEtaMinutes && Number(p.eta_minutes) > c.maxEtaMinutes)
        return finish(
          `This cart takes ~${p.eta_minutes} min, beyond your ${c.maxEtaMinutes} min limit. Choose a faster option.`,
        );
      result.preview = p;
      nextContext.pendingConfirmationId = String(p.confirmation_id);
      nextContext.highValuePending = Boolean(p.requires_high_value_approval);
      const dest = p.delivery_address as { line1: string; city: string };
      const items = (p.items as Line[]).map((i) => `${i.quantity} × ${i.name} (₹${i.line_total})`).join(", ");
      const warnings = ((p.warnings as string[]) ?? []).join(" ");
      return finish(
        `${(p.restaurant as { name: string }).name} · ${items}. Total ₹${p.total_inr} · ~${p.eta_minutes} min to ${dest.line1}, ${dest.city}. ${warnings} ${nextContext.highValuePending ? "Confirm twice in separate messages for this high-value order." : "Confirm to place this simulated order."}`,
        ["Confirm order", "Stop"],
      );
    };
    if (intent === "preview") return await preview();

    type Line = { dish_id: string; name: string; quantity: number; line_total: number; unit_price: number };
    type History = { order_id: string; placed_at: string; items: Line[]; status: string };
    const recent = async (limit: number) => {
      const hist = await call("get_order_history", { limit });
      return (hist.data.orders ?? []) as History[];
    };
    if (intent === "track_order" || intent === "cancel_order" || (intent === "eta" && context.lastOrderId)) {
      const id = (await recent(1))[0]?.order_id;
      if (!id) return finish("I couldn’t find a recent order.");
      const r = await call(intent === "cancel_order" ? "cancel_order" : "track_order", { order_id: id });
      if (!r.ok) return rejected(r);
      result.trackedOrder = r.data;
      nextContext.lastOrderId = id;
      return finish(
        `${hi ? "Aapka order" : "Latest order"} · ${r.data.status} · original estimate ~${r.data.eta_minutes} min (simulation).`,
      );
    }
    const edited = async (res: Awaited<ReturnType<typeof call>>) => {
      if (!res.ok) return rejected(res);
      if (res.data.item_count === 0) return finish("Your cart is now empty.");
      if (context.pendingConfirmationId || /\b(yes|confirm|haan|checkout|preview)\b/.test(text))
        return await preview();
      return finish(
        `${hi ? "Cart update ho gaya" : "Cart updated"} · ₹${res.data.total_inr} · ~${res.data.eta_minutes} min.`,
        ["Preview order", "View cart"],
      );
    };
    const ordinal = ["first", "second", "third", "fourth"].findIndex((word) => text.includes(word));
    if (["edit_qty", "remove", "replace", "view_cart", "eta"].includes(intent)) {
      const cart = await call("view_cart");
      if (!cart.ok) return rejected(cart);
      const items = cart.data.items as Line[];
      if (intent === "view_cart" || intent === "eta") {
        if (!items.length)
          return finish(top && intent === "eta" ? `Top pick: ~${top.eta} min.` : "Your cart is empty.");
        return finish(
          `${items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} · ₹${cart.data.total_inr} · ~${cart.data.eta_minutes} min.`,
          ["Preview order"],
        );
      }
      if (!items.length)
        return ask(
          hi ? "Cart khaali hai. Kaunsi dish chahiye?" : "Your cart is empty. Which dish would you like?",
        );
      const targetName = text
        .replace(/^(?:.*?\b(?:remove|delete|take out|replace|swap)\s+)(?:the\s+)?/, "")
        .split(/\s+(?:with|for|first|please|and|before)\b/)[0]!
        .replace(/[!.?]+$/, "")
        .trim();
      const matches = items.filter((i) =>
        targetName === "dessert"
          ? /gulab|rasmalai|brownie|chikki|custard/i.test(i.name)
          : i.name.toLowerCase().includes(targetName),
      );
      const target =
        ordinal >= 0 && /first one|second|third|fourth|the first$/.test(text)
          ? items[ordinal]
          : matches.length === 1
            ? matches[0]
            : items.length === 1 && (intent === "edit_qty" || /^(it|that|this|one)$/.test(targetName))
              ? items[0]
              : undefined;
      if (!target) return ask(`Which cart item should I change: ${items.map((i) => i.name).join(", ")}?`);
      if (intent === "remove")
        return await edited(await call("remove_from_cart", { dish_id: target.dish_id }));
      if (intent === "edit_qty")
        return await edited(
          await call("update_cart_item", {
            dish_id: target.dish_id,
            quantity: parsed.requestedQty,
            ...rules,
          }),
        );
      const replacement = await call("search_restaurants", {
        ...searchArgs(),
        restaurant_name:
          items.length > 1 ? (cart.data.restaurant as { name: string }).name : c.restaurantName,
        exclude_ids: [...(c.excludedIds ?? []), target.dish_id].slice(-50),
        portions: target.quantity,
      });
      if (!replacement.ok) return rejected(replacement);
      const alternative = (replacement.data.top_dishes as SafeDishView[])[0];
      if (!alternative) return finish("No matching replacement is available. Your cart is unchanged.");
      const swap = await call("replace_cart_item", {
        old_dish_id: target.dish_id,
        new_dish_id: alternative.id,
        quantity: target.quantity,
        ...rules,
      });
      if (!swap.ok) return rejected(swap);
      return await preview();
    }
    if (intent === "reorder_usual") {
      const isYesterday = text.includes("yesterday");
      const dateIst = (date: Date) => date.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
      const yesterday = dateIst(new Date(Date.now() - 86400000));
      const orders = await recent(isYesterday ? 20 : 5);
      const previous = orders.find(
        (o) => o.status !== "CANCELLED" && (!isYesterday || dateIst(new Date(o.placed_at)) === yesterday),
      );
      if (!previous) return ask("I couldn’t find a matching recent order. What would you like instead?");
      if (previous.items.length !== 1)
        return ask(
          `That order contained several items: ${previous.items.map((i) => i.name).join(", ")}. Which one should I add?`,
        );
      const line = previous.items[0]!;
      const add = await call("add_to_cart", { dish_id: line.dish_id, quantity: line.quantity, ...rules });
      return add.ok ? await preview() : rejected(add);
    }
    if (
      intent === "add" &&
      (ordinal >= 0 ||
        (/\b(it|that|this|to cart|daal do)\b/.test(text) &&
          !parseDeterministicConstraints(text).constraints.query))
    ) {
      const id = context.lastRecommendedDishIds?.[Math.max(ordinal, 0)];
      if (c.query !== context.activeConstraints?.query || c.cuisine !== context.activeConstraints?.cuisine)
        return ask("Which dish would you like me to look up?");
      if (!id) return ask("Which dish should I add?");
      const add = await call("add_to_cart", {
        dish_id: id,
        quantity: c.plan ? (context.lastQuantities?.[id] ?? 1) : (c.servings ?? 1),
        ...rules,
      });
      return await edited(add);
    }

    const search = await call("search_restaurants", searchArgs());
    if (!search.ok) return rejected(search);
    result.filterSummary = search.data.filter_summary as FilterAuditSummary;
    delete nextContext.lastTop;
    delete nextContext.lastRecommendedDishIds;
    delete nextContext.lastQuantities;
    const dishes = (search.data.top_dishes as SafeDishView[]).slice(0, 4);
    const portions = c.servings ?? 1;
    if (c.plan) {
      type Plan = {
        items: { dish: SafeDishView; quantity: number }[];
        total_inr: number;
        eta_minutes: number;
      };
      const plans = (search.data.meal_plans ?? []) as Plan[];
      if (!plans.length)
        return finish(
          c.dessert
            ? "No eligible kitchen offers both mains and dessert together. This cart supports one kitchen. Would you like mains only or a separate dessert order?"
            : "I couldn’t find a single open kitchen with that combination. Try another budget or dish mix.",
          c.dessert ? ["Mains only", "Dessert only"] : [],
        );
      const plan = plans[0]!;
      result.recommendedDishes = plan.items.map((i) => i.dish);
      result.recommendedQuantities = Object.fromEntries(plan.items.map((i) => [i.dish.id, i.quantity]));
      nextContext.lastQuantities = result.recommendedQuantities;
      nextContext.lastRecommendedDishIds = result.recommendedDishes.map((d) => d.id);
      const describe = (p: Plan) =>
        `${p.items[0]!.dish.restaurant_name}: ${p.items.map((i) => `${i.quantity} × ${i.dish.name}`).join(", ")} · ₹${p.total_inr} (₹${(p.total_inr / portions).toFixed(2)} each) · ~${p.eta_minutes} min${c.explicitMaxBudgetInr ? ` · ₹${c.explicitMaxBudgetInr - p.total_inr} left` : ""}`;
      return finish(
        `${hi ? "Ek hi restaurant se" : "One kitchen for"} ${portions} · ${c.sessionDiet === "jain" ? "all portions Jain-friendly · " : ""}${describe(plan)}. ${plans[1] ? "Alternative: " + describe(plans[1]) + ". " : ""}Add each dish in the quantities above.`,
        ["View cart"],
      );
    }
    if (!dishes.length) {
      const name = c.restaurantName ?? c.query ?? c.cuisine ?? "these filters";
      const notice =
        portions >= 5 ? ` For ${portions} portions, any total above ₹2,000 requires two confirmations.` : "";
      const cap = c.explicitMaxBudgetInr;
      // Diagnose a price miss without relaxing the cart or offering out-of-budget cards.
      if (cap && intent === "search" && traces.length < 6) {
        const prices = await call("search_restaurants", {
          ...searchArgs(), max_price: undefined, sort: "price_asc", limit: 1,
        });
        const lowest = prices.ok ? (prices.data.top_dishes as SafeDishView[])[0] : undefined;
        if (lowest && lowest.price * portions > cap) {
          const total = lowest.price * portions;
          const target = c.query ?? c.cuisine ?? "dishes";
          const quantity = portions > 1 ? `${portions} × ` : "";
          return finish(
            `I found ${target} in ${profile.city}, but none within your ₹${cap} limit. ` +
            `The lowest matching price is ₹${total} for ${quantity}**${lowest.name}** from ${lowest.restaurant_name}. ` +
            `Raise the limit by ₹${total - cap}?${notice}`,
            [`Set budget to ₹${total}`, ...(c.query || c.cuisine || c.restaurantName ? [`Anything under ₹${cap}`] : [])],
          );
        }
      }
      const budget = cap ? ` within ₹${cap}` : "";
      const hasTarget = c.restaurantName || c.query || c.cuisine;
      return finish(
        `I couldn’t find a compatible match for ${name}${budget} in ${profile.city} at an open restaurant.${notice} ` +
          (hasTarget ? "Want to see other dishes that fit your preferences?" : "Which filter would you like to change?"),
        hasTarget ? [cap ? `Anything under ₹${cap}` : "Show me anything else"] : [],
      );
    }
    const first = dishes[0]!;
    if (intent === "add" && c.query && first.name.toLowerCase().includes(c.query.toLowerCase())) {
      const add = await call("add_to_cart", { dish_id: first.id, quantity: portions, ...rules });
      return await edited(add);
    }
    result.recommendedDishes = dishes;
    result.recommendedQuantities = Object.fromEntries(dishes.map((d) => [d.id, portions]));
    nextContext.lastRecommendedDishIds = dishes.map((d) => d.id);
    nextContext.lastTop = {
      price: first.price,
      eta: first.eta_minutes,
      cuisine: first.cuisine,
      spice: first.spice_level,
    };
    const total = first.price * portions;
    const warning =
      total > 2000
        ? " Above ₹2,000, I’ll ask for confirmation twice."
        : profile.defaultBudgetInr && total > profile.defaultBudgetInr
          ? ` This exceeds your saved ₹${profile.defaultBudgetInr} budget.`
          : "";
    return finish(
      `${hi ? "Meri pehli pasand" : "Top pick"} · **${first.name}** from ${first.restaurant_name} · ${portions > 1 ? `${portions} × ₹${first.price} = ` : ""}₹${total} · ~${first.eta_minutes} min.${warning}`,
      ["Add the first one", "Show cheaper options", "Less spicy", "Faster delivery", "Show alternatives"],
    );
  } finally {
    if (mcp) await mcp.close().catch(() => {});
  }
}

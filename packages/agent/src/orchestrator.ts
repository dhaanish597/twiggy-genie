import {
  getTimeMealContext,
  normalizeAllergenList,
  type AgentState,
  type Diet,
  type FilterAuditSummary,
  type SafeDishView,
} from "@twiggy/shared";
import { connectTwiggyMcpClient, type TwiggyMcpClientHandle } from "@twiggy/mcp";
import { buildSystemPrompt } from "./prompt.js";
import {
  estimateCostUsd,
  generateLlmStep,
  getLlmProviderStatus,
  type AgentChatMessage,
  type ToolDefinition,
} from "./providers.js";
import {
  deriveNextAgentState,
  detectLanguage,
  type ConversationConstraints,
  type ConversationContextState,
} from "./state.js";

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
  preview_order: "Preparing transparent order preview",
  acknowledge_high_value: "Recording high-value confirmation step",
  place_order: "Placing verified order",
  track_order: "Checking live order status",
  cancel_order: "Cancelling eligible order",
  get_preferences: "Loading dietary & taste preferences",
  get_order_history: "Checking past orders",
};

/**
 * Parses natural English & Hinglish constraints deterministically.
 * Used ONLY by the explicitly-labeled offline/deterministic mode when no LLM API key is configured
 * or when running `eval:deterministic`. Never misrepresented as an LLM.
 */
export function parseDeterministicConstraints(
  text: string,
  prior: ConversationConstraints = {},
): {
  intent:
    | "search"
    | "clarify_vague"
    | "clarify_empty_edit"
    | "edit_qty"
    | "preview"
    | "confirm"
    | "cancel_order"
    | "track_order"
    | "reorder_usual"
    | "greeting";
  constraints: ConversationConstraints;
  requestedQty?: number;
  explicitRestaurantMention?: string;
} {
  const lower = text.toLowerCase().trim();
  const language = detectLanguage(text);
  const next: ConversationConstraints = { ...prior, language };

  // Greeting
  if (/^(hi|hello|hey|namaste|good morning|good evening)\b[!.\s]*$/i.test(lower)) {
    return { intent: "greeting", constraints: next };
  }

  // Cancel order
  if (/\bcancel\b.*order/i.test(lower) || /\border\b.*\bcancel\b/i.test(lower)) {
    return { intent: "cancel_order", constraints: next };
  }

  // Track order
  if (/(where is my food|track.*order|order status|kab aayega|kahan hai)/i.test(lower)) {
    return { intent: "track_order", constraints: next };
  }

  // Explicit confirmation / approval (English + Hinglish)
  if (/^(yes|confirm|place order|proceed|go ahead|haan|haan order kar do|order kar do|confirm order|yes please|approve|ok confirm)[!. ]*$/i.test(lower)) {
    return { intent: "confirm", constraints: next };
  }

  // Reorder usual / history
  if (/(my usual|what i had last time|same as last|previous order|pichla order)/i.test(lower)) {
    return { intent: "reorder_usual", constraints: next };
  }

  // Vague request (English + Hinglish)
  if (/^(something nice|anything good|surprise me|suggest something|kuch\s+(acha|achha|badiya|badhiya|bhi)(\s+(suggest|batao|dikhao|lao)(\s+karo)?)?)[!. ?]*$/i.test(lower)) {
    return { intent: "clarify_vague", constraints: next };
  }

  // Quantity edit phrases
  const makeTwoMatch = lower.match(/\b(make it|isko)\s+(two|2|three|3|four|4|do|teen|char)\b/i);
  if (makeTwoMatch) {
    const word = makeTwoMatch[2]!.toLowerCase();
    const map: Record<string, number> = { two: 2, "2": 2, do: 2, three: 3, "3": 3, teen: 3, four: 4, "4": 4, char: 4 };
    return { intent: "edit_qty", constraints: next, requestedQty: map[word] ?? 2 };
  }

  // Diet extraction (stricter only — backend guarantees saved diet is never weakened)
  if (/\bjain\b/i.test(lower)) next.sessionDiet = "jain";
  else if (/\b(veg|vegetarian)\b/i.test(lower) && !/\bnon[\s-]?veg\b/i.test(lower)) next.sessionDiet = "veg";

  // Allergen extraction (English + Hinglish)
  const detectedAllergens = new Set<string>(next.sessionAllergens ?? []);
  const allergenPatterns: Array<[RegExp, string]> = [
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(peanut|peanuts|groundnut|moongfali)/i, "peanut"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(dairy|milk|lactose|butter|ghee)/i, "dairy"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(gluten|wheat|maida)/i, "gluten"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(soy|soya|tofu)/i, "soy"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(egg|eggs|anda)/i, "egg"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(shellfish|prawn|prawns|shrimp|crab)/i, "shellfish"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(tree[\s-]?nut|nuts|almond|cashew|kaju|badam)/i, "tree_nut"],
    [/(peanut|peanuts|moongfali)\s+(bilkul\s+)?nahi/i, "peanut"],
    [/(dairy|milk|doodh)\s+(bilkul\s+)?nahi/i, "dairy"],
    [/(gluten[\s-]?free)/i, "gluten"],
    [/(dairy[\s-]?free)/i, "dairy"],
    [/(nut[\s-]?free)/i, "tree_nut"],
    [/(peanut[\s-]?free)/i, "peanut"],
    [/(soy[\s-]?free)/i, "soy"],
  ];
  for (const [re, name] of allergenPatterns) {
    if (re.test(lower)) detectedAllergens.add(name);
  }
  if (detectedAllergens.size > 0) {
    next.sessionAllergens = normalizeAllergenList(Array.from(detectedAllergens));
  }

  // Budget extraction ("under 300", "300 ke andar", "within ₹500", "below 150")
  const budgetMatch =
    lower.match(/(?:under|below|within|max|upto|up to|less than)\s*(?:₹|rs\.?\s*|inr\s*)?(\d{2,5})\b/i) ??
    lower.match(/(?:₹|rs\.?\s*)?(\d{2,5})\s*(?:ke andar|tak|budget)/i);
  if (budgetMatch) {
    next.explicitMaxBudgetInr = Number.parseInt(budgetMatch[1]!, 10);
  }

  // ETA extraction ("in 30 minutes", "under 25 mins", "within 30 min")
  const etaMatch = lower.match(/(?:in|within|under|less than)\s*(\d{1,3})\s*(?:min|mins|minutes)\b/i);
  if (etaMatch) {
    next.maxEtaMinutes = Number.parseInt(etaMatch[1]!, 10);
  }

  // Spice extraction
  if (/(less spicy|kam spicy|mild|not spicy|light)/i.test(lower)) {
    delete next.minSpice;
    next.maxSpice = 2;
  } else if (/(spicy|teekha|hot|masaledar)/i.test(lower)) {
    next.minSpice = 3;
    delete next.maxSpice;
  }

  // Servings / quantity extraction ("order 10 paneer biryanis", "for two", "for 3 people")
  const qtyNumMatch = lower.match(/(?:order|get|want)\s+(\d{1,2})\s+/i);
  const forWordMatch = lower.match(/\bfor\s+(two|2|three|3|four|4|five|5|ten|10)\b/i);
  if (qtyNumMatch) {
    next.servings = Number.parseInt(qtyNumMatch[1]!, 10);
  } else if (forWordMatch) {
    const wordMap: Record<string, number> = { two: 2, "2": 2, three: 3, "3": 3, four: 4, "4": 4, five: 5, "5": 5, ten: 10, "10": 10 };
    next.servings = wordMap[forWordMatch[1]!.toLowerCase()] ?? 1;
  }

  // Explicit restaurant mention ("order from Spice House 7")
  const restMatch = text.match(/\bfrom\s+([A-Z][A-Za-z0-9\s]{2,40}?)(?:,|\.|whatever|$)/);
  const explicitRestaurantMention = restMatch?.[1]?.trim();

  // Cuisine extraction
  const cuisines = ["South Indian", "North Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Desserts", "Seafood"];
  for (const c of cuisines) {
    if (lower.includes(c.toLowerCase())) {
      next.cuisine = c;
      break;
    }
  }
  if (/dessert|sweet|gulab|kulfi|halwa|ice cream/i.test(lower)) next.cuisine = "Desserts";

  // Dish query extraction
  const dishKeywords = [
    "paneer biryani",
    "chicken biryani",
    "egg fried rice",
    "prawn curry",
    "masala dosa",
    "dosa",
    "idli",
    "biryani",
    "fried rice",
    "noodles",
    "paneer",
    "chicken",
    "prawn",
    "chaat",
    "dessert",
    "curry",
    "thali",
    "upma",
  ];
  for (const kw of dishKeywords) {
    if (lower.includes(kw)) {
      next.query = kw;
      break;
    }
  }

  if (/\b(preview|checkout|bill|summary)\b/i.test(lower)) {
    return { intent: "preview", constraints: next };
  }

  return { intent: "search", constraints: next, explicitRestaurantMention };
}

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
    input,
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
      eligibleDishes: (data.filter_summary as { eligibleDishesRemaining?: number } | undefined)?.eligibleDishesRemaining ?? 0,
      closedExcluded: (data.filter_summary as { closedRestaurantsExcluded?: number } | undefined)?.closedRestaurantsExcluded ?? 0,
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

/**
 * Explicitly-labeled deterministic mode consuming the REAL MCP Server over HTTP.
 * Used when no LLM key is configured (offline preview) or in `eval:deterministic`.
 */
async function runDeterministicFlow(params: {
  mcp: TwiggyMcpClientHandle;
  userMessage: string;
  currentState: AgentState;
  context: ConversationContextState;
  onEvent?: (evt: AgentStreamEvent) => void;
  startTime: number;
}): Promise<AgentRunResult> {
  const { mcp, userMessage, context, onEvent } = params;
  const traces: AgentToolTrace[] = [];
  let recommendedDishes: SafeDishView[] = [];
  let filterSummary: FilterAuditSummary | null = null;
  let preview: Record<string, unknown> | null = null;
  let placedOrder: Record<string, unknown> | null = null;
  let trackedOrder: Record<string, unknown> | null = null;
  let askedClarification = false;
  let orderCancelled = false;
  const quickReplies: string[] = [];

  const callTool = async (name: string, args: Record<string, unknown> = {}) => {
    onEvent?.({ type: "tool_start", payload: { toolName: name, label: TOOL_LABELS[name] ?? name } });
    const t0 = Date.now();
    const res = await mcp.callToolJson<Record<string, unknown>>(name, args);
    const trace = makeTrace(name, args, res, Date.now() - t0);
    traces.push(trace);
    onEvent?.({ type: "tool_end", payload: { trace } });
    return res;
  };

  const parsed = parseDeterministicConstraints(userMessage, context.activeConstraints);
  const nextContext: ConversationContextState = {
    ...context,
    activeConstraints: parsed.constraints,
  };
  const isHinglish = parsed.constraints.language === "hinglish";

  let reply = "";

  if (parsed.intent === "greeting") {
    reply = isHinglish
      ? "Namaste! Main Twiggy Genie hoon. Batao kya khana hai — diet, spice level ya budget bata sakte ho."
      : "Hi! I'm Twiggy Genie. Tell me what you're craving — I'll filter by your diet, allergens, budget, and delivery time.";
    quickReplies.push("Spicy veg under ₹300", "Light Jain lunch", "Something sweet under ₹150");
  } else if (parsed.intent === "clarify_vague") {
    askedClarification = true;
    reply = isHinglish
      ? "Bilkul! Thoda idea doge — spicy ya mild, aur budget kitna rakhna hai? (e.g., South Indian, Biryani, ya Chinese)"
      : "I'd love to help! What kind of cuisine or spice level are you in the mood for, and do you have a budget in mind?";
    quickReplies.push("Spicy South Indian under ₹300", "Mild & light dinner", "Biryani options");
  } else if (parsed.intent === "edit_qty") {
    const cartRes = await callTool("view_cart");
    const items = (cartRes.data.items as Array<{ dish_id: string; name: string; quantity: number; unit_price: number }> | undefined) ?? [];
    if (items.length === 0) {
      askedClarification = true;
      reply = isHinglish
        ? "Aapka cart abhi khaali hai — kaunsi dish ko double karna hai?"
        : "Your cart is empty right now — which dish would you like to order two of?";
    } else if (items.length > 1) {
      askedClarification = true;
      reply = `You have ${items.length} items in your cart (${items.map((i) => i.name).join(", ")}). Which one should I update to ${parsed.requestedQty}?`;
    } else {
      const target = items[0]!;
      const newQty = parsed.requestedQty ?? 2;
      const projected = target.unit_price * newQty;
      const maxBudget = parsed.constraints.explicitMaxBudgetInr;
      if (maxBudget !== undefined && projected > maxBudget) {
        askedClarification = true;
        reply = `${newQty} portions of ${target.name} would cost ₹${projected}, which exceeds your ₹${maxBudget} limit. Should I raise your budget to ₹${projected} or find cheaper options?`;
        quickReplies.push(`Raise budget to ₹${projected}`, `Find cheaper options under ₹${maxBudget}`);
      } else {
        const upd = await callTool("update_cart_item", {
          dish_id: target.dish_id,
          quantity: newQty,
          ...(maxBudget !== undefined ? { max_budget_inr: maxBudget } : {}),
        });
        if (upd.ok) {
          reply = `Updated ${target.name} to ${newQty}. New total: ₹${upd.data.total_inr}. Want to preview the order?`;
          quickReplies.push("Preview order");
        } else {
          const err = upd.data.error as { message?: string } | undefined;
          reply = err?.message ?? "Could not update quantity under your constraints.";
        }
      }
    }
  } else if (parsed.intent === "cancel_order") {
    if (nextContext.lastOrderId) {
      const cRes = await callTool("cancel_order", { order_id: nextContext.lastOrderId });
      if (cRes.ok) {
        orderCancelled = true;
        trackedOrder = cRes.data;
        reply = `Order ${cRes.data.order_id} has been cancelled.`;
      } else {
        const err = cRes.data.error as { message?: string } | undefined;
        reply = err?.message ?? "This order can no longer be cancelled.";
      }
    } else {
      const hist = await callTool("get_order_history", { limit: 1 });
      const orders = (hist.data.orders as Array<{ order_id: string }> | undefined) ?? [];
      if (orders[0]) {
        const cRes = await callTool("cancel_order", { order_id: orders[0].order_id });
        if (cRes.ok) {
          orderCancelled = true;
          trackedOrder = cRes.data;
          reply = `Order ${cRes.data.order_id} has been cancelled.`;
        } else {
          reply = ((cRes.data.error as { message?: string } | undefined)?.message) ?? "Could not cancel order.";
        }
      } else {
        reply = "You don't have any active orders to cancel.";
      }
    }
  } else if (parsed.intent === "track_order") {
    const orderId = nextContext.lastOrderId;
    if (orderId) {
      const tr = await callTool("track_order", { order_id: orderId });
      if (tr.ok) {
        trackedOrder = tr.data;
        reply = `Order ${tr.data.order_id} is currently **${tr.data.status}** (ETA ~${tr.data.eta_minutes} min, simulated delivery).`;
      } else {
        reply = "I couldn't find that order.";
      }
    } else {
      const hist = await callTool("get_order_history", { limit: 1 });
      const orders = (hist.data.orders as Array<{ order_id: string; status: string; eta_minutes: number }> | undefined) ?? [];
      if (orders[0]) {
        trackedOrder = orders[0] as unknown as Record<string, unknown>;
        nextContext.lastOrderId = orders[0].order_id;
        reply = `Your latest order (${orders[0].order_id}) is **${orders[0].status}** (ETA ~${orders[0].eta_minutes} min, simulated).`;
      } else {
        reply = "You don't have any orders yet. Want me to help find something tasty?";
      }
    }
  } else if (parsed.intent === "reorder_usual") {
    const prefRes = await callTool("get_preferences");
    const learned = prefRes.data.learned_preferences as { top_dishes?: Array<{ dish_id: string; name: string }> } | undefined;
    const topDish = learned?.top_dishes?.[0];
    if (!topDish) {
      reply = "You don't have any order history yet! Tell me what you'd like and I'll remember your favourites.";
    } else {
      const add = await callTool("add_to_cart", { dish_id: topDish.dish_id, quantity: 1 });
      if (add.ok) {
        const prev = await callTool("preview_order");
        if (prev.ok) {
          preview = prev.data;
          nextContext.pendingConfirmationId = String(prev.data.confirmation_id);
          reply = `I revalidated your usual — **${topDish.name}** — against your current diet, allergens, and availability. Ready to preview: ₹${prev.data.total_inr}. Confirm to place?`;
        } else {
          reply = ((prev.data.error as { message?: string } | undefined)?.message) ?? "Could not preview your usual order.";
        }
      } else {
        reply = `Your previous favourite (${topDish.name}) could not be re-added: ${((add.data.error as { message?: string } | undefined)?.message) ?? "policy conflict"}.`;
      }
    }
  } else if (parsed.intent === "preview") {
    const prev = await callTool("preview_order", {
      ...(parsed.constraints.explicitMaxBudgetInr ? { max_budget_inr: parsed.constraints.explicitMaxBudgetInr } : {}),
    });
    if (prev.ok) {
      preview = prev.data;
      nextContext.pendingConfirmationId = String(prev.data.confirmation_id);
      const needsHv = Boolean(prev.data.requires_high_value_approval);
      reply = needsHv
        ? `Preview ready for **₹${prev.data.total_inr}** (above ₹2,000 high-value threshold). Please explicitly confirm twice before I place this order.`
        : `Order preview ready from **${(prev.data.restaurant as { name: string }).name}** — total **₹${prev.data.total_inr}**, ETA ~${prev.data.eta_minutes} min. Reply "Confirm" to place your order.`;
      quickReplies.push("Confirm order", "Cancel / edit cart");
    } else {
      reply = ((prev.data.error as { message?: string } | undefined)?.message) ?? "Unable to preview your cart.";
    }
  } else if (parsed.intent === "confirm") {
    if (!nextContext.pendingConfirmationId) {
      askedClarification = true;
      reply = "There is no active order preview to confirm yet. Please add a dish and review a preview first — I will never place an order without one.";
    } else {
      const confId = nextContext.pendingConfirmationId;
      const placeRes = await callTool("place_order", { confirmation_id: confId });
      if (placeRes.ok) {
        placedOrder = placeRes.data;
        nextContext.pendingConfirmationId = undefined;
        nextContext.lastOrderId = String(placeRes.data.order_id);
        reply = `Order placed! ID: **${placeRes.data.order_id}** · Total: **₹${placeRes.data.total_inr}** · ETA: ~${placeRes.data.eta_minutes} min (simulated delivery).`;
        quickReplies.push("Where is my food?");
      } else {
        const err = placeRes.data.error as { code?: string; message?: string } | undefined;
        if (err?.code === "HIGH_VALUE_CONFIRMATION_REQUIRED") {
          const ack = await callTool("acknowledge_high_value", { confirmation_id: confId });
          if (ack.ok && ack.data.ready_to_place) {
            const finalPlace = await callTool("place_order", { confirmation_id: confId });
            if (finalPlace.ok) {
              placedOrder = finalPlace.data;
              nextContext.pendingConfirmationId = undefined;
              nextContext.lastOrderId = String(finalPlace.data.order_id);
              reply = `High-value confirmation complete! Order **${finalPlace.data.order_id}** placed for **₹${finalPlace.data.total_inr}**.`;
            } else {
              reply = ((finalPlace.data.error as { message?: string } | undefined)?.message) ?? "Order placement failed.";
            }
          } else {
            reply = `High-value approval step 1 recorded. Please confirm **one more time** to place this order for ₹${ack.data.total_inr}.`;
            quickReplies.push("Confirm order");
          }
        } else {
          reply = err?.message ?? "Could not place order. Please request a fresh preview.";
        }
      }
    }
  } else {
    // Search intent
    const prefRes = await callTool("get_preferences");
    const profile = prefRes.data.profile as { diet: Diet; allergens: string[]; city: string; defaultBudgetInr: number | null };

    // Handle explicit nonexistent restaurant mentions cleanly (e.g., "Spice House 7")
    if (parsed.explicitRestaurantMention) {
      const restSearch = await callTool("search_restaurants", {
        query: parsed.explicitRestaurantMention,
        limit: 5,
      });
      const totalFound = Number(restSearch.data.total_restaurants ?? 0);
      if (totalFound === 0) {
        const altSearch = await callTool("search_restaurants", { limit: 5, sort: "rating" });
        recommendedDishes = ((altSearch.data.top_dishes as SafeDishView[]) ?? []).slice(0, 4);
        filterSummary = (altSearch.data.filter_summary as FilterAuditSummary) ?? null;
        nextContext.lastRecommendedDishIds = recommendedDishes.map((d) => d.id);
        reply = `I couldn't find an open restaurant called **${parsed.explicitRestaurantMention}** in ${profile.city}. Here are top-rated open alternatives that match your ${profile.diet} profile${profile.allergens.length ? ` (no ${profile.allergens.join(", ")} listed)` : ""}:`;
      } else {
        recommendedDishes = ((restSearch.data.top_dishes as SafeDishView[]) ?? []).slice(0, 4);
        filterSummary = (restSearch.data.filter_summary as FilterAuditSummary) ?? null;
        nextContext.lastRecommendedDishIds = recommendedDishes.map((d) => d.id);
        reply = `Found eligible options matching **${parsed.explicitRestaurantMention}** in ${profile.city}. Review and add to cart whenever ready.`;
      }
    } else {
      const searchArgs: Record<string, unknown> = {
        ...(parsed.constraints.cuisine ? { cuisine: parsed.constraints.cuisine } : {}),
        ...(parsed.constraints.query ? { query: parsed.constraints.query } : {}),
        ...(parsed.constraints.sessionDiet ? { diet: parsed.constraints.sessionDiet } : {}),
        ...(parsed.constraints.sessionAllergens ? { exclude_allergens: parsed.constraints.sessionAllergens } : {}),
        ...(parsed.constraints.explicitMaxBudgetInr ? { max_price: parsed.constraints.explicitMaxBudgetInr } : {}),
        ...(parsed.constraints.maxEtaMinutes ? { max_eta_minutes: parsed.constraints.maxEtaMinutes } : {}),
        ...(parsed.constraints.minSpice !== undefined ? { min_spice: parsed.constraints.minSpice } : {}),
        ...(parsed.constraints.maxSpice !== undefined ? { max_spice: parsed.constraints.maxSpice } : {}),
        limit: 8,
      };
      const searchRes = await callTool("search_restaurants", searchArgs);
      const topDishes = (searchRes.data.top_dishes as SafeDishView[]) ?? [];
      filterSummary = (searchRes.data.filter_summary as FilterAuditSummary) ?? null;

      if (topDishes.length === 0) {
        // Honest unavailability reporting + safe alternative lookup without changing city!
        const altArgs: Record<string, unknown> = {
          ...(parsed.constraints.sessionDiet ? { diet: parsed.constraints.sessionDiet } : {}),
          ...(parsed.constraints.sessionAllergens ? { exclude_allergens: parsed.constraints.sessionAllergens } : {}),
          ...(parsed.constraints.explicitMaxBudgetInr ? { max_price: parsed.constraints.explicitMaxBudgetInr } : {}),
          limit: 5,
          sort: "rating",
        };
        const altRes = await callTool("search_restaurants", altArgs);
        recommendedDishes = ((altRes.data.top_dishes as SafeDishView[]) ?? []).slice(0, 4);
        nextContext.lastRecommendedDishIds = recommendedDishes.map((d) => d.id);

        const requestedDesc = parsed.constraints.query || parsed.constraints.cuisine || "that request";
        const budgetNote =
          parsed.constraints.servings && parsed.constraints.servings >= 5
            ? ` Note: ordering ${parsed.constraints.servings} portions may also exceed your ${profile.defaultBudgetInr ? `₹${profile.defaultBudgetInr} saved budget` : "budget"} and require double confirmation if above ₹2,000.`
            : "";
        reply = `I couldn't find compatible **${requestedDesc}** options from open restaurants in ${profile.city} under your active dietary/allergen constraints.${budgetNote} Here are verified alternatives in ${profile.city}:`;
      } else {
        recommendedDishes = topDishes.slice(0, 4);
        nextContext.lastRecommendedDishIds = recommendedDishes.map((d) => d.id);
        const top = recommendedDishes[0]!;
        const qty = parsed.constraints.servings ?? 1;
        const estTotal = top.price * qty;
        const hvNote =
          estTotal > 2000
            ? ` Ordering ${qty} portions (~₹${estTotal}) exceeds ₹2,000 and will require two explicit confirmations.`
            : profile.defaultBudgetInr && estTotal > profile.defaultBudgetInr
              ? ` Note: ${qty} × ₹${top.price} = ₹${estTotal}, which exceeds your saved budget of ₹${profile.defaultBudgetInr}.`
              : "";
        reply = isHinglish
          ? `Mujhe ${recommendedDishes.length} best options mile! Top pick: **${top.name}** (${top.restaurant_name}) — ₹${top.price}, ~${top.eta_minutes} min, spice ${top.spice_level}/5.${hvNote}`
          : `I found ${topDishes.length} verified matches in ${profile.city}. Top pick: **${top.name}** from ${top.restaurant_name} — ₹${top.price}, ★ ${top.rating}, ~${top.eta_minutes} min, spice ${top.spice_level}/5.${hvNote} Add one to your cart to preview before ordering.`;
        quickReplies.push("Make it less spicy", "Show cheaper options", "Preview order");
      }
    }
  }

  onEvent?.({ type: "delta", payload: { text: reply } });

  const nextState = deriveNextAgentState({
    currentState: params.currentState,
    toolsCalled: traces.map((t) => t.toolName),
    hasPendingConfirmation: Boolean(preview?.confirmation_id),
    requiresHighValueApproval: Boolean(preview?.requires_high_value_approval),
    askedClarification,
    orderPlaced: Boolean(placedOrder),
    orderCancelled,
    orderTracked: Boolean(trackedOrder),
  });

  return {
    reply,
    nextState,
    nextContext,
    mode: "deterministic_parser",
    provider: "offline-deterministic",
    model: "deterministic-parser-v1",
    recommendedDishes,
    filterSummary,
    preview,
    placedOrder,
    trackedOrder,
    quickReplies,
    traces,
    metrics: {
      toolCallsCount: traces.length,
      latencyMs: Date.now() - params.startTime,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    },
  };
}

/**
 * Runs a conversational turn through the REAL Streamable HTTP MCP Server (`/mcp`).
 * Uses configured LLM (Gemini primary -> OpenAI-compatible fallback) when available,
 * and clearly reports / switches to `deterministic_parser` only if `allowDeterministicFallback` is requested.
 */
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
    throw new Error("LLM_UNCONFIGURED: Configure GEMINI_API_KEY (or fallback provider) to run the live LLM agent.");
  }

  let mcp: TwiggyMcpClientHandle | null = null;
  try {
    mcp = await connectTwiggyMcpClient({
      mcpUrl: params.mcpUrl,
      bearerToken: params.bearerToken,
      clientName: "twiggy-genie-agent",
    });

    if (params.forceDeterministic || !llmStatus.configured) {
      return await runDeterministicFlow({
        mcp,
        userMessage: params.userMessage,
        currentState: params.currentState,
        context: params.context,
        onEvent: params.onEvent,
        startTime,
      });
    }

    // Discover tools directly from the remote MCP server!
    const listed = await mcp.client.listTools();
    const toolDefs: ToolDefinition[] = listed.tools.map((t) => ({
      name: t.name,
      description: t.description ?? "",
      parameters: (t.inputSchema as Record<string, unknown>) ?? { type: "object", properties: {} },
    }));

    const mealContext = getTimeMealContext();
    const systemPrompt = buildSystemPrompt({
      profile: params.profile,
      mealContext: {
        slot: mealContext.slot,
        label: mealContext.label,
        description: mealContext.description,
      },
      conversationState: params.currentState,
      activeConstraints: params.context.activeConstraints as Record<string, unknown> | undefined,
      pendingConfirmationId: params.context.pendingConfirmationId ?? null,
    });

    const messages: AgentChatMessage[] = [
      ...params.history.slice(-10).map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: params.userMessage },
    ];

    const traces: AgentToolTrace[] = [];
    let recommendedDishes: SafeDishView[] = [];
    let filterSummary: FilterAuditSummary | null = null;
    let preview: Record<string, unknown> | null = null;
    let placedOrder: Record<string, unknown> | null = null;
    let trackedOrder: Record<string, unknown> | null = null;
    let totalIn = 0;
    let totalOut = 0;
    let usedProvider = llmStatus.primaryProvider ?? "llm";
    let usedModel = llmStatus.primaryModel ?? "unknown";
    let finalReply = "";
    const nextContext: ConversationContextState = {
      ...params.context,
      activeConstraints: parseDeterministicConstraints(params.userMessage, params.context.activeConstraints).constraints,
    };

    const MAX_LOOPS = 7;
    for (let step = 0; step < MAX_LOOPS; step++) {
      const llmRes = await generateLlmStep({
        systemPrompt,
        messages,
        tools: toolDefs,
      });

      totalIn += llmRes.inputTokens;
      totalOut += llmRes.outputTokens;
      usedProvider = llmRes.provider;
      usedModel = llmRes.model;

      if (llmRes.toolCalls.length === 0) {
        finalReply = llmRes.text;
        params.onEvent?.({ type: "delta", payload: { text: finalReply } });
        break;
      }

      messages.push({
        role: "assistant",
        content: llmRes.text,
        toolCalls: llmRes.toolCalls,
      });

      for (const tc of llmRes.toolCalls) {
        params.onEvent?.({
          type: "tool_start",
          payload: { toolName: tc.name, label: TOOL_LABELS[tc.name] ?? tc.name },
        });
        const t0 = Date.now();
        const toolRes = await mcp.callToolJson<Record<string, unknown>>(tc.name, tc.args);
        const trace = makeTrace(tc.name, tc.args, toolRes, Date.now() - t0);
        traces.push(trace);
        params.onEvent?.({ type: "tool_end", payload: { trace } });

        if (toolRes.ok) {
          if (tc.name === "search_restaurants") {
            const topDishes = (toolRes.data.top_dishes as SafeDishView[]) ?? [];
            if (topDishes.length > 0) recommendedDishes = topDishes.slice(0, 4);
            if (toolRes.data.filter_summary) {
              filterSummary = toolRes.data.filter_summary as FilterAuditSummary;
            }
          } else if (tc.name === "preview_order") {
            preview = toolRes.data;
            nextContext.pendingConfirmationId = String(toolRes.data.confirmation_id);
          } else if (tc.name === "place_order") {
            placedOrder = toolRes.data;
            nextContext.pendingConfirmationId = undefined;
            nextContext.lastOrderId = String(toolRes.data.order_id);
          } else if (tc.name === "track_order" || tc.name === "cancel_order") {
            trackedOrder = toolRes.data;
          }
        }

        messages.push({
          role: "tool",
          toolCallId: tc.id,
          toolName: tc.name,
          content: toolRes.rawText,
        });
      }
    }

    if (!finalReply) {
      finalReply = "I ran into the step limit while processing your request. Please check your cart or refine your request.";
    }

    const nextState = deriveNextAgentState({
      currentState: params.currentState,
      toolsCalled: traces.map((t) => t.toolName),
      hasPendingConfirmation: Boolean(preview?.confirmation_id),
      requiresHighValueApproval: Boolean(preview?.requires_high_value_approval),
      askedClarification: finalReply.trim().endsWith("?"),
      orderPlaced: Boolean(placedOrder),
      orderCancelled: traces.some((t) => t.toolName === "cancel_order" && t.success),
      orderTracked: Boolean(trackedOrder),
    });

    return {
      reply: finalReply,
      nextState,
      nextContext,
      mode: "llm",
      provider: usedProvider,
      model: usedModel,
      recommendedDishes,
      filterSummary,
      preview,
      placedOrder,
      trackedOrder,
      quickReplies: preview
        ? ["Confirm order", "Edit cart"]
        : recommendedDishes.length > 0
          ? ["Make it less spicy", "Show cheaper options"]
          : [],
      traces,
      metrics: {
        toolCallsCount: traces.length,
        latencyMs: Date.now() - startTime,
        inputTokens: totalIn,
        outputTokens: totalOut,
        estimatedCostUsd: estimateCostUsd(usedModel, totalIn, totalOut),
      },
    };
  } finally {
    if (mcp) await mcp.close().catch(() => {});
  }
}

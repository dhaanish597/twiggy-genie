import type { AgentState } from "@twiggy/shared";

export interface ConversationConstraints {
  cuisine?: string;
  query?: string;
  explicitMaxBudgetInr?: number;
  maxEtaMinutes?: number;
  minSpice?: number;
  maxSpice?: number;
  sessionAllergens?: string[];
  sessionDiet?: string;
  servings?: number;
  minPrice?: number;
  excludedTerms?: string[];
  excludedIds?: string[];
  restaurantName?: string;
  plan?: boolean;
  dessert?: boolean;
  sort?: "price_asc" | "eta" | "rating";
  language?: "en" | "hinglish";
}

export interface ConversationContextState {
  activeConstraints?: ConversationConstraints;
  pendingConfirmationId?: string;
  lastRecommendedDishIds?: string[];
  lastOrderId?: string;
  lastQuantities?: Record<string, number>;
  highValuePending?: boolean;
  lastTop?: { price: number; eta: number; cuisine: string; spice: number };
}

const HINGLISH_MARKERS = [
  /\bbhai\b/i,
  /\bmangwa\b/i,
  /\bchahiye\b/i,
  /\bnahi\b/i,
  /\bkar\s*do\b/i,
  /\bkaro\b/i,
  /\bisko\b/i,
  /\bthoda\b/i,
  /\bkam\b/i,
  /\bzyada\b/i,
  /\bandar\b/i,
  /\bke\s*andar\b/i,
  /\bhata\b/i,
  /\bdaal\b/i,
  /\bjagah\b/i,
  /\bdikhao\b/i,
  /\bhaan\b/i,
  /\bmera\b/i,
  /\bkhana\b/i,
  /\bkuch\b/i,
  /\bdo\s+kar\b/i,
];

export function detectLanguage(text: string): "en" | "hinglish" {
  let hits = 0;
  for (const re of HINGLISH_MARKERS) {
    if (re.test(text)) hits++;
  }
  return hits >= 1 ? "hinglish" : "en";
}

/**
 * Transitions the explicit conversation state machine based on observed MCP tool outcomes.
 */
export function deriveNextAgentState(params: {
  currentState: AgentState;
  toolsCalled: readonly string[];
  hasPendingConfirmation: boolean;
  requiresHighValueApproval: boolean;
  askedClarification: boolean;
  orderPlaced: boolean;
  orderCancelled: boolean;
  orderTracked: boolean;
}): AgentState {
  if (params.orderCancelled) return "CANCELLED";
  if (params.orderPlaced) return "ORDERED";
  if (params.orderTracked) return "TRACKING";
  if (params.askedClarification) return "CLARIFYING";
  if (params.hasPendingConfirmation) {
    return params.requiresHighValueApproval ? "AWAITING_HIGH_VALUE_CONFIRMATION" : "AWAITING_CONFIRMATION";
  }
  if (params.toolsCalled.includes("preview_order")) return "PREVIEWING";
  if (
    params.toolsCalled.some((t) =>
      ["add_to_cart", "update_cart_item", "remove_from_cart", "replace_cart_item", "clear_cart"].includes(t),
    )
  ) {
    return "EDITING_CART";
  }
  if (params.toolsCalled.includes("search_restaurants") || params.toolsCalled.includes("get_menu")) {
    return "RECOMMENDING";
  }
  return params.currentState;
}

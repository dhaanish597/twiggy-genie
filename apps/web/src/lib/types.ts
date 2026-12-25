export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"] as const;
export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export const CUISINES = [
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
] as const;

export interface SafeDish {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  cuisine: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
  distance_km: number;
  is_open: boolean;
  eligible: boolean;
  rejection_reasons: string[];
  score?: number;
  why_reasons?: string[];
}

export interface SafeRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  eligible_dish_count?: number;
  matching_dishes?: SafeDish[];
}

export interface FilterSummary {
  restaurantsConsidered: number;
  closedRestaurantsExcluded: number;
  dishesConsidered: number;
  dietExcluded: number;
  allergenExcluded: number;
  priceExcluded: number;
  etaExcluded: number;
  spiceExcluded: number;
  eligibleDishesRemaining: number;
}

export interface ToolTrace {
  toolName: string;
  label: string;
  input: Record<string, unknown>;
  outputSummary: Record<string, unknown>;
  success: boolean;
  durationMs: number;
  errorCode?: string;
}

export interface CartItem {
  dish_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
  eligible: boolean;
  rejection_reasons: string[];
}

export interface CartView {
  cart_id: string;
  version: number;
  restaurant: { id: string; name: string; city: string; cuisine: string; is_open: boolean } | null;
  items: CartItem[];
  item_count: number;
  subtotal_inr: number;
  delivery_fee_inr: number;
  taxes_inr: number;
  total_inr: number;
  eta_minutes: number | null;
  distance_km: number | null;
  budget: {
    default_budget_inr: number | null;
    explicit_max_inr: number | null;
    exceeds_default_budget: boolean;
    exceeds_explicit_max: boolean;
    requires_high_value_confirmation: boolean;
    warnings: string[];
  };
  all_items_eligible: boolean;
  constraints: { diet: Diet; allergens: string[] };
}

export interface OrderPreview {
  confirmation_id: string;
  stage: string;
  expires_at: string;
  ttl_seconds: number;
  restaurant: { id: string; name: string; city: string; is_open: boolean };
  delivery_address: { id: string; label: string; line1: string; city: string };
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    veg_type: string;
    jain_friendly: boolean;
    allergens: string[];
  }>;
  subtotal_inr: number;
  delivery_fee_inr: number;
  taxes_inr: number;
  total_inr: number;
  eta_minutes: number;
  distance_km: number;
  requires_high_value_approval: boolean;
  requires_default_budget_ack: boolean;
  warnings: string[];
  next_step: string;
}

export interface OrderView {
  order_id: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  address: { id: string; label: string; line1: string; city: string };
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  subtotal_inr: number;
  delivery_fee_inr: number;
  taxes_inr: number;
  total_inr: number;
  eta_minutes: number;
  distance_km: number;
  is_simulated: boolean;
  cancellable: boolean;
  cancellation_reason: string | null;
  placed_at: string;
  events: Array<{ status: string; message: string; timestamp: string }>;
}

export interface ProfileResponse {
  user: { id: string; email: string | null; name: string };
  profile: {
    diet: Diet;
    allergens: string[];
    defaultBudgetInr: number | null;
    preferredSpiceMin: number | null;
    preferredSpiceMax: number | null;
    city: string;
    onboardingCompleted: boolean;
    version: number;
  };
  default_address: {
    id: string;
    label: string;
    line1: string;
    city: string;
    lat: number;
    lng: number;
    version: number;
  };
  addresses: Array<{
    id: string;
    label: string;
    line1: string;
    city: string;
    lat: number;
    lng: number;
    isDefault: boolean;
  }>;
  learned_preferences: {
    total_orders: number;
    typical_spend_inr: number | null;
    preferred_spice_level: number | null;
    top_cuisines: Array<{ cuisine: string; count: number }>;
    top_dishes: Array<{ dish_id: string; name: string; restaurant_id: string; count: number; price: number }>;
    top_restaurants: Array<{ restaurant_id: string; name: string; count: number }>;
    last_order_id: string | null;
  };
}

export interface ChatConstraints {
  sessionDiet?: Diet;
  sessionAllergens?: string[];
  explicitMaxBudgetInr?: number;
  servings?: number;
  plan?: boolean;
}

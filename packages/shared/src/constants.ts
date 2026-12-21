export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
] as const;

export type City = (typeof CITIES)[number];

/**
 * Deterministic city-centre coordinates computed as the arithmetic mean of
 * the 20 official dataset restaurants in each city (rounded to 4 decimals).
 * Used for evaluation tokens that supply `city` without explicit GPS coords.
 */
export const CITY_CENTRES: Record<City, { lat: number; lng: number; label: string }> = {
  Bengaluru: { lat: 12.968, lng: 77.5871, label: "Bengaluru City Centre" },
  Mumbai: { lat: 19.059, lng: 72.8782, label: "Mumbai City Centre" },
  Delhi: { lat: 28.6225, lng: 77.2146, label: "Delhi City Centre" },
  Hyderabad: { lat: 17.3892, lng: 78.4804, label: "Hyderabad City Centre" },
  Pune: { lat: 18.5116, lng: 73.8745, label: "Pune City Centre" },
  Chennai: { lat: 13.0689, lng: 80.2747, label: "Chennai City Centre" },
};

export const CUISINES = [
  "South Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Healthy",
  "Desserts",
  "North Indian",
  "Seafood",
] as const;

export type Cuisine = (typeof CUISINES)[number];

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const DISH_VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type DishVegType = (typeof DISH_VEG_TYPES)[number];

export const KNOWN_ALLERGENS = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

export type KnownAllergen = (typeof KNOWN_ALLERGENS)[number];

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const CANCELLABLE_ORDER_STATUSES: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
];

export const CONFIRMATION_STAGES = [
  "PENDING",
  "FIRST_APPROVED",
  "READY_FOR_ORDER",
  "CONSUMED",
  "INVALIDATED",
  "EXPIRED",
] as const;

export type ConfirmationStage = (typeof CONFIRMATION_STAGES)[number];

export const AGENT_STATES = [
  "UNDERSTANDING",
  "CLARIFYING",
  "SEARCHING",
  "RECOMMENDING",
  "EDITING_CART",
  "PREVIEWING",
  "AWAITING_CONFIRMATION",
  "AWAITING_HIGH_VALUE_CONFIRMATION",
  "ORDERED",
  "TRACKING",
  "CANCELLED",
] as const;

export type AgentState = (typeof AGENT_STATES)[number];

export const ERROR_CODES = {
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  DIET_CONFLICT: "DIET_CONFLICT",
  ALLERGEN_CONFLICT: "ALLERGEN_CONFLICT",
  BUDGET_EXCEEDED: "BUDGET_EXCEEDED",
  DEFAULT_BUDGET_CONFIRMATION_REQUIRED: "DEFAULT_BUDGET_CONFIRMATION_REQUIRED",
  RESTAURANT_CLOSED: "RESTAURANT_CLOSED",
  RESTAURANT_NOT_FOUND: "RESTAURANT_NOT_FOUND",
  DISH_NOT_FOUND: "DISH_NOT_FOUND",
  INVALID_QUANTITY: "INVALID_QUANTITY",
  CART_EMPTY: "CART_EMPTY",
  MULTI_RESTAURANT_CART_CONFLICT: "MULTI_RESTAURANT_CART_CONFLICT",
  CONFIRMATION_REQUIRED: "CONFIRMATION_REQUIRED",
  CONFIRMATION_NOT_FOUND: "CONFIRMATION_NOT_FOUND",
  CONFIRMATION_EXPIRED: "CONFIRMATION_EXPIRED",
  CONFIRMATION_ALREADY_USED: "CONFIRMATION_ALREADY_USED",
  CART_CHANGED: "CART_CHANGED",
  PROFILE_CHANGED: "PROFILE_CHANGED",
  ADDRESS_CHANGED: "ADDRESS_CHANGED",
  HIGH_VALUE_CONFIRMATION_REQUIRED: "HIGH_VALUE_CONFIRMATION_REQUIRED",
  ORDER_NOT_FOUND: "ORDER_NOT_FOUND",
  ORDER_NOT_CANCELLABLE: "ORDER_NOT_CANCELLABLE",
  GROUP_NOT_FOUND: "GROUP_NOT_FOUND",
  GROUP_HOST_ONLY: "GROUP_HOST_ONLY",
  RATE_LIMITED: "RATE_LIMITED",
  LLM_UNCONFIGURED: "LLM_UNCONFIGURED",
  LLM_ERROR: "LLM_ERROR",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const DEFAULT_CONFIRMATION_TTL_SECONDS = 300;
export const DEFAULT_HIGH_VALUE_THRESHOLD_INR = 2000;
export const DEFAULT_TRAVEL_SPEED_KMPH = 20;
export const MAX_ITEM_QUANTITY = 50;
export const DELIVERY_FEE_INR = 0;
export const TAXES_INR = 0;

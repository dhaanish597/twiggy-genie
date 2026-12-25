import { z } from "zod";
import {
  AGENT_STATES,
  CITIES,
  CONFIRMATION_STAGES,
  CUISINES,
  DIETS,
  DISH_VEG_TYPES,
  ORDER_STATUSES,
} from "./constants.js";
import { normalizeAllergenList } from "./allergens.js";

export const citySchema = z.enum(CITIES);
export const cuisineSchema = z.enum(CUISINES);
export const dietSchema = z.enum(DIETS);
export const dishVegTypeSchema = z.enum(DISH_VEG_TYPES);
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export const confirmationStageSchema = z.enum(CONFIRMATION_STAGES);
export const agentStateSchema = z.enum(AGENT_STATES);

/**
 * Normalises diet strings flexibly while defaulting conservatively when needed.
 */
export function normalizeDiet(raw: string): z.infer<typeof dietSchema> {
  const s = raw.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (s === "veg" || s === "vegetarian" || s === "veggie") return "veg";
  if (s === "jain") return "jain";
  if (s === "eggetarian" || s === "egg" || s === "eggitarian") return "eggetarian";
  if (s === "nonveg" || s === "nonvegetarian" || s === "meat") return "nonveg";
  throw new Error(`Unsupported diet value: ${raw}`);
}

export const flexibleDietSchema = z
  .string()
  .transform((v, ctx) => {
    try {
      return normalizeDiet(v);
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Invalid diet "${v}". Expected one of: veg, jain, eggetarian, nonveg.` });
      return z.NEVER;
    }
  });

export const flexibleCitySchema = z
  .string()
  .transform((v, ctx) => {
    const trimmed = v.trim().toLowerCase();
    const alias = trimmed === "bangalore" ? "bengaluru" : trimmed === "bombay" ? "mumbai" : trimmed === "madras" ? "chennai" : trimmed === "new delhi" ? "delhi" : trimmed;
    const match = CITIES.find((c) => c.toLowerCase() === alias);
    if (!match) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Unsupported city "${v}". Supported: ${CITIES.join(", ")}.` });
      return z.NEVER;
    }
    return match;
  });

export const evalTokenRequestSchema = z.object({
  diet: flexibleDietSchema.default("veg"),
  allergens: z.array(z.string()).default([]).transform((arr) => normalizeAllergenList(arr)),
  city: flexibleCitySchema.default("Bengaluru"),
  budget: z.number().int().positive().max(100000).optional(),
  label: z.string().max(80).optional(),
});

export type EvalTokenRequest = z.infer<typeof evalTokenRequestSchema>;

export const profileUpdateSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  diet: flexibleDietSchema.optional(),
  allergens: z.array(z.string()).transform((arr) => normalizeAllergenList(arr)).optional(),
  defaultBudgetInr: z.number().int().positive().max(100000).nullable().optional(),
  preferredSpiceMin: z.number().int().min(0).max(5).nullable().optional(),
  preferredSpiceMax: z.number().int().min(0).max(5).nullable().optional(),
  city: flexibleCitySchema.optional(),
  onboardingCompleted: z.boolean().optional(),
});

export const addressCreateSchema = z.object({
  label: z.string().min(1).max(60).default("Home"),
  line1: z.string().min(2).max(200),
  city: flexibleCitySchema,
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  isDefault: z.boolean().optional(),
});

export const searchRestaurantsInputSchema = z.object({
  exclude_terms: z.array(z.string().min(1).max(80)).max(20).optional(),
  exclude_ids: z.array(z.string().max(40)).max(50).optional(),
  restaurant_name: z.string().max(120).optional(),
  min_price: z.number().int().nonnegative().optional(),
  portions: z.number().int().min(1).max(50).optional(),
  plan: z.boolean().optional(),
  dessert: z.boolean().optional(),
  dish_only: z.boolean().optional(),
  city: z.string().optional(),
  cuisine: z.string().optional(),
  query: z.string().max(120).optional(),
  diet: z.string().optional(),
  exclude_allergens: z.array(z.string()).optional(),
  max_price: z.number().int().positive().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().int().positive().optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  include_closed: z.boolean().optional(),
  sort: z.enum(["relevance", "rating", "eta", "price_asc", "price_desc"]).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  offset: z.number().int().min(0).optional(),
});

export type SearchRestaurantsInput = z.infer<typeof searchRestaurantsInputSchema>;

export const getMenuInputSchema = z.object({
  restaurant_id: z.string().min(1).max(40),
  query: z.string().max(120).optional(),
  eligible_only: z.boolean().optional(),
  max_price: z.number().int().positive().optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().min(1).max(40),
  quantity: z.number().int().min(1).max(50).default(1),
  session_allergens: z.array(z.string()).optional(),
  session_diet: flexibleDietSchema.optional(),
  max_budget_inr: z.number().int().positive().max(1000000).optional(),
});

export const updateCartItemInputSchema = z.object({
  dish_id: z.string().min(1).max(40),
  quantity: z.number().int().min(0).max(50),
  session_allergens: z.array(z.string()).optional(),
  session_diet: flexibleDietSchema.optional(),
  max_budget_inr: z.number().int().positive().max(1000000).optional(),
});

export const removeFromCartInputSchema = z.object({
  dish_id: z.string().min(1).max(40),
});

export const replaceCartItemInputSchema = z.object({
  max_budget_inr: z.number().int().positive().max(1000000).optional(),
  old_dish_id: z.string().min(1).max(40),
  new_dish_id: z.string().min(1).max(40),
  quantity: z.number().int().min(1).max(50).optional(),
  session_allergens: z.array(z.string()).optional(),
  session_diet: flexibleDietSchema.optional(),
});

export const previewOrderInputSchema = z.object({
  address_id: z.string().optional(),
  max_budget_inr: z.number().int().positive().max(1000000).optional(),
  session_allergens: z.array(z.string()).optional(),
  session_diet: flexibleDietSchema.optional(),
});

export const placeOrderInputSchema = z.object({
  confirmation_id: z.string().min(8).max(128),
  idempotency_key: z.string().min(4).max(128).optional(),
  high_value_confirmed: z.boolean().optional(),
});

export const confirmStepInputSchema = z.object({
  confirmation_id: z.string().min(8).max(128),
});

export const trackOrderInputSchema = z.object({
  order_id: z.string().min(1).max(64),
});

export const cancelOrderInputSchema = z.object({
  order_id: z.string().min(1).max(64),
  reason: z.string().max(200).optional(),
});

export interface FilterAuditSummary {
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

export interface SafeRestaurantView {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  eligible_dish_count?: number;
  matching_dishes?: SafeDishView[];
}

export interface SafeDishView {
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

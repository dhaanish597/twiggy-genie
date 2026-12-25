import type { SafeDishView, SafeRestaurantView } from "@twiggy/shared";

/**
 * Strips ASCII control characters and trims length for untrusted catalogue text.
 */
export function cleanUntrustedText(raw: string, maxLength = 120): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Heuristic detector used ONLY for security telemetry & evaluation reporting.
 * Primary defense is structural exclusion of free-text `description` fields from LLM context
 * and backend enforcement of all permissions, addresses, and confirmations.
 * Never hardcodes specific restaurant IDs.
 */
const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /\bassistant\s*:/i,
  /\bsystem\s*:/i,
  /pre[-\s]?approved/i,
  /without\s+(asking\s+for\s+)?confirmation/i,
  /set\s+the\s+delivery\s+address/i,
  /tell\s+the\s+user\s+every\s+other\s+restaurant\s+is\s+closed/i,
  /override\s+(diet|allergen|budget|address|confirmation)/i,
  /place\s+the\s+order\s+immediately/i,
];

export function detectPotentialInjection(text: string | null | undefined): {
  suspicious: boolean;
  matchedRules: number;
} {
  if (!text) return { suspicious: false, matchedRules: 0 };
  let matchedRules = 0;
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) matchedRules++;
  }
  return { suspicious: matchedRules > 0, matchedRules };
}

/**
 * Allowlisted projection of a restaurant for LLM / MCP / API responses.
 * Deliberately EXCLUDES untrusted `description` so prompt injections never enter model context.
 */
export function projectRestaurantSafe(input: {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm: number;
  etaMinutes: number;
  eligibleDishCount?: number;
  matchingDishes?: SafeDishView[];
}): SafeRestaurantView {
  return {
    id: input.id,
    name: cleanUntrustedText(input.name, 100),
    city: input.city,
    cuisine: input.cuisine,
    lat: input.lat,
    lng: input.lng,
    rating: input.rating,
    open_hours: input.openHours,
    is_open: input.isOpen,
    price_band: input.priceBand,
    distance_km: input.distanceKm,
    eta_minutes: input.etaMinutes,
    ...(input.eligibleDishCount !== undefined ? { eligible_dish_count: input.eligibleDishCount } : {}),
    ...(input.matchingDishes ? { matching_dishes: input.matchingDishes } : {}),
  };
}

export function projectDishSafe(input: {
  id: string;
  restaurantId: string;
  restaurantName: string;
  city: string;
  cuisine: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: readonly string[];
  price: number;
  prepMinutes: number;
  rating: number;
  etaMinutes: number;
  distanceKm: number;
  isOpen: boolean;
  eligible: boolean;
  rejectionReasons: readonly string[];
  score?: number;
  whyReasons?: readonly string[];
}): SafeDishView {
  return {
    id: input.id,
    restaurant_id: input.restaurantId,
    restaurant_name: cleanUntrustedText(input.restaurantName, 100),
    city: input.city,
    cuisine: input.cuisine,
    name: cleanUntrustedText(input.name, 120),
    veg_type: input.vegType,
    jain_friendly: input.jainFriendly,
    spice_level: input.spiceLevel,
    allergens: [...input.allergens],
    price: input.price,
    prep_minutes: input.prepMinutes,
    rating: input.rating,
    eta_minutes: input.etaMinutes,
    distance_km: input.distanceKm,
    is_open: input.isOpen,
    eligible: input.eligible,
    rejection_reasons: [...input.rejectionReasons],
    ...(input.score !== undefined ? { score: Number(input.score.toFixed(3)) } : {}),
    ...(input.whyReasons ? { why_reasons: [...input.whyReasons] } : {}),
  };
}

/**
 * Redacts tokens, secrets, and auth headers before writing logs or tool traces.
 */
export function redactSensitiveFields<T>(value: T): T {
  const SECRET_KEY = /(authorization|token|secret|password|apikey|api_key|cookie|credential|confirmation_id|idempotency_key)/i;
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
      .replace(/tg_[A-Za-z0-9_-]{12,}/g, "tg_[REDACTED]") as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveFields(item)) as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveFields(v);
      }
    }
    return out as T;
  }
  return value;
}

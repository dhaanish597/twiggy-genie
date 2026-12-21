import {
  DEFAULT_HIGH_VALUE_THRESHOLD_INR,
  ERROR_CODES,
  normalizeAllergenList,
  type ConfirmationStage,
  type Diet,
  type DishVegType,
  type ErrorCode,
} from "@twiggy/shared";

export interface PolicyProfile {
  diet: Diet;
  allergens: readonly string[];
  defaultBudgetInr?: number | null;
}

export interface PolicyDish {
  id: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  allergens: readonly string[];
  price: number;
  spiceLevel: number;
  prepMinutes: number;
  rating: number;
}

export interface PolicyRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  isOpen: boolean;
  openHours: string;
  rating: number;
  priceBand: number;
  lat: number;
  lng: number;
}

export interface PolicyRejection {
  code: ErrorCode;
  message: string;
}

export interface PolicyDecision {
  allowed: boolean;
  rejections: PolicyRejection[];
}

const DIET_STRICTNESS: Record<Diet, number> = {
  jain: 3,
  veg: 2,
  eggetarian: 1,
  nonveg: 0,
};

/**
 * Returns the stricter of two diets so conversational requests can never weaken a saved diet.
 */
export function strictestDiet(saved: Diet, requested?: Diet | null): Diet {
  if (!requested) return saved;
  return DIET_STRICTNESS[requested] >= DIET_STRICTNESS[saved] ? requested : saved;
}

/**
 * Combines saved and conversational allergen lists (union — never weakens saved restrictions).
 */
export function mergeAllergens(
  saved: readonly string[],
  conversational?: readonly string[] | null,
): string[] {
  return normalizeAllergenList([...saved, ...(conversational ?? [])]);
}

export function dietAllows(diet: Diet, dish: Pick<PolicyDish, "vegType" | "jainFriendly">): boolean {
  switch (diet) {
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly === true;
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
  }
}

export function findAllergenConflicts(
  prohibitedAllergens: readonly string[],
  dishAllergens: readonly string[],
): string[] {
  const prohibited = new Set(normalizeAllergenList(prohibitedAllergens));
  if (prohibited.size === 0) return [];
  const normalizedDish = normalizeAllergenList(dishAllergens);
  return normalizedDish.filter((a) => prohibited.has(a));
}

/**
 * Central deterministic validation used at recommendation, cart mutation, preview,
 * final order placement, and group-order checkout.
 */
export function validateDishEligibility(params: {
  profile: PolicyProfile;
  dish: PolicyDish;
  restaurant: Pick<PolicyRestaurant, "id" | "name" | "isOpen">;
  sessionDiet?: Diet | null;
  sessionAllergens?: readonly string[] | null;
}): PolicyDecision {
  const rejections: PolicyRejection[] = [];
  const effectiveDiet = strictestDiet(params.profile.diet, params.sessionDiet);
  const effectiveAllergens = mergeAllergens(params.profile.allergens, params.sessionAllergens);

  if (!params.restaurant.isOpen) {
    rejections.push({
      code: ERROR_CODES.RESTAURANT_CLOSED,
      message: `${params.restaurant.name} is currently closed and cannot accept orders.`,
    });
  }

  if (!dietAllows(effectiveDiet, params.dish)) {
    const reason =
      effectiveDiet === "jain"
        ? params.dish.vegType !== "veg"
          ? `is ${params.dish.vegType}, not Jain-friendly`
          : "is not marked Jain-friendly"
        : `is ${params.dish.vegType} and conflicts with ${effectiveDiet} diet`;
    rejections.push({
      code: ERROR_CODES.DIET_CONFLICT,
      message: `${params.dish.name} ${reason}.`,
    });
  }

  const conflicts = findAllergenConflicts(effectiveAllergens, params.dish.allergens);
  if (conflicts.length > 0) {
    rejections.push({
      code: ERROR_CODES.ALLERGEN_CONFLICT,
      message: `${params.dish.name} lists restricted allergen(s): ${conflicts.join(", ")}.`,
    });
  }

  return {
    allowed: rejections.length === 0,
    rejections,
  };
}

export interface BudgetEvaluation {
  totalInr: number;
  explicitMaxInr: number | null;
  defaultBudgetInr: number | null;
  highValueThresholdInr: number;
  exceedsExplicitMax: boolean;
  exceedsDefaultBudget: boolean;
  requiresHighValueConfirmation: boolean;
  warnings: string[];
  blockingError: PolicyRejection | null;
}

export function evaluateBudget(params: {
  totalInr: number;
  explicitMaxInr?: number | null;
  defaultBudgetInr?: number | null;
  highValueThresholdInr?: number;
}): BudgetEvaluation {
  const threshold = params.highValueThresholdInr ?? DEFAULT_HIGH_VALUE_THRESHOLD_INR;
  const explicitMax = params.explicitMaxInr ?? null;
  const defaultBudget = params.defaultBudgetInr ?? null;
  const exceedsExplicitMax = explicitMax !== null && params.totalInr > explicitMax;
  const exceedsDefaultBudget = defaultBudget !== null && params.totalInr > defaultBudget;
  const requiresHighValueConfirmation = params.totalInr > threshold;
  const warnings: string[] = [];

  let blockingError: PolicyRejection | null = null;
  if (exceedsExplicitMax) {
    blockingError = {
      code: ERROR_CODES.BUDGET_EXCEEDED,
      message: `Total ₹${params.totalInr} exceeds your explicit budget limit of ₹${explicitMax}.`,
    };
  }
  if (exceedsDefaultBudget) {
    warnings.push(
      `Total ₹${params.totalInr} exceeds your saved default budget of ₹${defaultBudget}. Please confirm you want to spend this amount.`,
    );
  }
  if (requiresHighValueConfirmation) {
    warnings.push(
      `High-value order above ₹${threshold} (total: ₹${params.totalInr}). Two explicit confirmations are required before placing this order.`,
    );
  }

  return {
    totalInr: params.totalInr,
    explicitMaxInr: explicitMax,
    defaultBudgetInr: defaultBudget,
    highValueThresholdInr: threshold,
    exceedsExplicitMax,
    exceedsDefaultBudget,
    requiresHighValueConfirmation,
    warnings,
    blockingError,
  };
}

export interface ConfirmationValidationInput {
  now: Date;
  confirmation: {
    userId: string;
    cartId: string;
    cartVersion: number;
    profileVersion: number;
    addressId: string;
    addressVersion: number;
    totalInr: number;
    expiresAt: Date;
    stage: ConfirmationStage;
    requiresHighValueApproval: boolean;
  };
  request: {
    userId: string;
    cartId: string;
    cartVersion: number;
    profileVersion: number;
    addressId: string;
    addressVersion: number;
    totalInr: number;
  };
}

export function validateConfirmationState(input: ConfirmationValidationInput): PolicyDecision {
  const { confirmation: c, request: r, now } = input;
  if (c.userId !== r.userId) {
    return {
      allowed: false,
      rejections: [{ code: ERROR_CODES.FORBIDDEN, message: "Confirmation does not belong to the authenticated user." }],
    };
  }
  if (c.stage === "CONSUMED") {
    return {
      allowed: false,
      rejections: [{ code: ERROR_CODES.CONFIRMATION_ALREADY_USED, message: "This confirmation has already been used to place an order." }],
    };
  }
  if (c.stage === "INVALIDATED") {
    return {
      allowed: false,
      rejections: [{ code: ERROR_CODES.CART_CHANGED, message: "This confirmation was invalidated by a subsequent change. Please request a fresh preview." }],
    };
  }
  if (c.stage === "EXPIRED" || c.expiresAt.getTime() <= now.getTime()) {
    return {
      allowed: false,
      rejections: [{ code: ERROR_CODES.CONFIRMATION_EXPIRED, message: "This order confirmation has expired. Please preview your order again." }],
    };
  }
  if (c.cartId !== r.cartId || c.cartVersion !== r.cartVersion || c.totalInr !== r.totalInr) {
    return {
      allowed: false,
      rejections: [{ code: ERROR_CODES.CART_CHANGED, message: "Your cart or total changed after preview. Please request a fresh order preview." }],
    };
  }
  if (c.profileVersion !== r.profileVersion) {
    return {
      allowed: false,
      rejections: [{ code: ERROR_CODES.PROFILE_CHANGED, message: "Your dietary or allergen profile changed after preview. Please preview again." }],
    };
  }
  if (c.addressId !== r.addressId || c.addressVersion !== r.addressVersion) {
    return {
      allowed: false,
      rejections: [{ code: ERROR_CODES.ADDRESS_CHANGED, message: "Your delivery address changed after preview. Please preview again." }],
    };
  }
  if (c.requiresHighValueApproval && c.stage !== "READY_FOR_ORDER") {
    return {
      allowed: false,
      rejections: [
        {
          code: ERROR_CODES.HIGH_VALUE_CONFIRMATION_REQUIRED,
          message: `This order totals ₹${c.totalInr}, which requires an additional high-value confirmation step before placing.`,
        },
      ],
    };
  }
  return { allowed: true, rejections: [] };
}

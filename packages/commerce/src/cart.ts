import { serialized } from "./transactions.js";
import {
  DELIVERY_FEE_INR,
  ERROR_CODES,
  MAX_ITEM_QUANTITY,
  TAXES_INR,
  TwiggyError,
  calculateEta,
  normalizeDiet,
  type Diet,
  type DishVegType,
} from "@twiggy/shared";
import { evaluateBudget, validateDishEligibility, strictestDiet, mergeAllergens } from "@twiggy/policies";
import {
  and,
  cartItems,
  carts,
  confirmations,
  dishes,
  eq,
  inArray,
  restaurants,
  sql,
  type Database,
} from "@twiggy/database";
import { generateId } from "./auth-tokens.js";
import { getUserContext, invalidateUserPendingConfirmations } from "./profiles.js";

export interface CartItemView {
  dish_id: string;
  name: string;
  veg_type: DishVegType;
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
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  } | null;
  items: CartItemView[];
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
  constraints: {
    diet: Diet;
    allergens: string[];
  };
}

export async function getOrCreateCart(db: Database, userId: string) {
  const existing = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  if (existing[0]) return existing[0];

  const [created] = await db
    .insert(carts)
    .values({
      id: generateId("cart"),
      userId,
      version: 1,
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;
  const [reread] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  return reread!;
}

export interface CartRestrictions {
  session_diet?: string;
  session_allergens?: string[];
  max_budget_inr?: number;
}

// A weaker request or an omitted field cannot silently lift an active cap.
// Clear the cart explicitly to start a new order with different constraints.
export function cartRestrictions(cart: typeof carts.$inferSelect, input?: CartRestrictions) {
  const oldDiet = cart.sessionDiet as Diet | null;
  let requested: Diet | null = null;
  if (input?.session_diet !== undefined) {
    try {
      requested = normalizeDiet(input.session_diet);
    } catch {
      throw new TwiggyError({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: "Unsupported dietary restriction.",
      });
    }
  }
  return {
    sessionDiet: oldDiet ? strictestDiet(oldDiet, requested) : requested,
    sessionAllergens: mergeAllergens(cart.sessionAllergens, input?.session_allergens),
    explicitMaxBudgetInr:
      input?.max_budget_inr === undefined
        ? cart.explicitMaxBudgetInr
        : Math.min(cart.explicitMaxBudgetInr ?? Infinity, input.max_budget_inr),
  };
}

export async function viewCart(
  db: Database,
  userId: string,
  options?: { maxBudgetInr?: number | null },
): Promise<CartView> {
  const ctx = await getUserContext(db, userId);
  const cart = await getOrCreateCart(db, userId);

  const limits = cartRestrictions(cart, { max_budget_inr: options?.maxBudgetInr ?? undefined });
  const rawItems = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
      restaurant: {
        id: restaurants.id,
        name: restaurants.name,
        city: restaurants.city,
        cuisine: restaurants.cuisine,
        isOpen: restaurants.isOpen,
        lat: restaurants.lat,
        lng: restaurants.lng,
      },
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(cartItems.createdAt, cartItems.id);

  let subtotalInr = 0;
  let itemCount = 0;
  let allEligible = true;
  const items: CartItemView[] = [];

  for (const row of rawItems) {
    const decision = validateDishEligibility({
      profile: ctx.profile,
      ...limits,
      dish: {
        id: row.dish.id,
        name: row.dish.name,
        vegType: row.dish.vegType as DishVegType,
        jainFriendly: row.dish.jainFriendly,
        allergens: row.dish.allergens,
        price: row.dish.price,
        spiceLevel: row.dish.spiceLevel,
        prepMinutes: row.dish.prepMinutes,
        rating: row.dish.rating,
      },
      restaurant: {
        id: row.restaurant.id,
        name: row.restaurant.name,
        isOpen: row.restaurant.isOpen,
      },
    });
    if (row.restaurant.city !== ctx.address.city || row.restaurant.id !== cart.restaurantId) {
      decision.allowed = false;
      decision.rejections.push({
        code: ERROR_CODES.ADDRESS_CHANGED,
        message: "Dish unavailable at the current delivery address.",
      });
    }
    if (!decision.allowed) allEligible = false;

    const lineTotal = row.dish.price * row.cartItem.quantity;
    subtotalInr += lineTotal;
    itemCount += row.cartItem.quantity;

    items.push({
      dish_id: row.dish.id,
      name: row.dish.name,
      veg_type: row.dish.vegType as DishVegType,
      jain_friendly: row.dish.jainFriendly,
      spice_level: row.dish.spiceLevel,
      allergens: row.dish.allergens,
      quantity: row.cartItem.quantity,
      unit_price: row.dish.price,
      line_total: lineTotal,
      prep_minutes: row.dish.prepMinutes,
      eligible: decision.allowed,
      rejection_reasons: decision.rejections.map((r) => `${r.code}: ${r.message}`),
    });
  }

  const restaurant = rawItems[0]?.restaurant ?? null;
  const totalInr = subtotalInr + (items.length > 0 ? DELIVERY_FEE_INR + TAXES_INR : 0);

  const eta = restaurant
    ? calculateEta({
        restaurant: { lat: restaurant.lat, lng: restaurant.lng },
        user: { lat: ctx.address.lat, lng: ctx.address.lng },
        prepMinutesList: items.map((i) => i.prep_minutes),
        totalItemCount: itemCount,
      })
    : null;

  const budgetEval = evaluateBudget({
    totalInr,
    explicitMaxInr: limits.explicitMaxBudgetInr,
    defaultBudgetInr: ctx.profile.defaultBudgetInr,
  });

  return {
    cart_id: cart.id,
    version: cart.version,
    restaurant: restaurant
      ? {
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          is_open: restaurant.isOpen,
        }
      : null,
    items,
    item_count: itemCount,
    subtotal_inr: subtotalInr,
    delivery_fee_inr: items.length > 0 ? DELIVERY_FEE_INR : 0,
    taxes_inr: items.length > 0 ? TAXES_INR : 0,
    total_inr: totalInr,
    eta_minutes: eta?.etaMinutes ?? null,
    distance_km: eta?.distanceKm ?? null,
    budget: {
      default_budget_inr: budgetEval.defaultBudgetInr,
      explicit_max_inr: budgetEval.explicitMaxInr,
      exceeds_default_budget: budgetEval.exceedsDefaultBudget,
      exceeds_explicit_max: budgetEval.exceedsExplicitMax,
      requires_high_value_confirmation: budgetEval.requiresHighValueConfirmation,
      warnings: budgetEval.warnings,
    },
    all_items_eligible: allEligible,
    constraints: {
      diet: strictestDiet(ctx.profile.diet, limits.sessionDiet),
      allergens: mergeAllergens(ctx.profile.allergens, limits.sessionAllergens),
    },
  };
}

async function changeQuantity(
  db: Database,
  userId: string,
  input: CartRestrictions & { dish_id: string; quantity: number },
  mode: "add" | "set",
): Promise<CartView> {
  const cart = await getOrCreateCart(db, userId);
  const limits = cartRestrictions(cart, input);
  const ctx = await getUserContext(db, userId);
  const [row] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, input.dish_id))
    .for("share");
  if (!row)
    throw new TwiggyError({ code: ERROR_CODES.DISH_NOT_FOUND, message: "Dish not found.", httpStatus: 404 });
  const { dish, restaurant } = row;
  const decision = validateDishEligibility({
    profile: ctx.profile,
    dish: { ...dish, vegType: dish.vegType as DishVegType },
    restaurant,
    ...limits,
  });
  if (!decision.allowed) {
    throw new TwiggyError({
      code: decision.rejections[0]!.code,
      message: decision.rejections.map((r) => r.message).join(" "),
      details: { dish_id: dish.id, rejections: decision.rejections },
    });
  }
  if (restaurant.city !== ctx.address.city) {
    throw new TwiggyError({
      code: ERROR_CODES.ADDRESS_CHANGED,
      message: "Restaurant outside your delivery city. Change your address first.",
    });
  }
  if (cart.restaurantId && cart.restaurantId !== restaurant.id) {
    throw new TwiggyError({
      code: ERROR_CODES.MULTI_RESTAURANT_CART_CONFLICT,
      httpStatus: 409,
      message: "Your cart contains dishes from another restaurant. Clear it before switching.",
    });
  }
  const [existing] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)));
  if (mode === "set" && !existing) {
    throw new TwiggyError({
      code: ERROR_CODES.NOT_FOUND,
      message: "Dish is not in your cart.",
      httpStatus: 404,
    });
  }
  const quantity = input.quantity + (mode === "add" ? (existing?.quantity ?? 0) : 0);
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || quantity > MAX_ITEM_QUANTITY) {
    throw new TwiggyError({
      code: ERROR_CODES.INVALID_QUANTITY,
      message: `Quantity must be between 1 and ${MAX_ITEM_QUANTITY}.`,
    });
  }
  if (existing) {
    await db
      .update(cartItems)
      .set({ quantity, unitPriceSnapshot: dish.price, updatedAt: new Date() })
      .where(eq(cartItems.id, existing.id));
  } else {
    await db.insert(cartItems).values({
      id: generateId("ci"),
      cartId: cart.id,
      dishId: dish.id,
      quantity,
      unitPriceSnapshot: dish.price,
    });
  }
  await db
    .update(carts)
    .set({
      ...limits,
      restaurantId: restaurant.id,
      version: sql`${carts.version} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(carts.id, cart.id));
  // Validate the whole projected basket. Throwing rolls back the complete edit.
  const view = await viewCart(db, userId);
  if (view.budget.exceeds_explicit_max) {
    throw new TwiggyError({
      code: ERROR_CODES.BUDGET_EXCEEDED,
      message: `Total ₹${view.total_inr} exceeds your limit of ₹${limits.explicitMaxBudgetInr}.`,
    });
  }
  if (!view.all_items_eligible) {
    const reason = view.items.find((item) => !item.eligible)!.rejection_reasons[0]!;
    throw new TwiggyError({
      code: reason.startsWith("ALLERGEN") ? ERROR_CODES.ALLERGEN_CONFLICT : ERROR_CODES.DIET_CONFLICT,
      message: reason,
    });
  }
  await invalidateUserPendingConfirmations(db, userId, "CART_CHANGED");
  return view;
}

export const addToCart = serialized(async function addToCart(
  db: Database,
  userId: string,
  input: CartRestrictions & { dish_id: string; quantity?: number },
) {
  return changeQuantity(db, userId, { ...input, quantity: input.quantity ?? 1 }, "add");
});

export const updateCartItem = serialized(async function updateCartItem(
  db: Database,
  userId: string,
  input: CartRestrictions & { dish_id: string; quantity: number },
) {
  return input.quantity === 0
    ? removeFromCart(db, userId, input.dish_id)
    : changeQuantity(db, userId, input, "set");
});

export const removeFromCart = serialized(async function removeFromCart(
  db: Database,
  userId: string,
  dishId: string,
  replacing = false,
): Promise<CartView> {
  const cart = await getOrCreateCart(db, userId);
  await db.delete(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));

  const remaining = await db
    .select({ id: cartItems.id })
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id))
    .limit(1);

  await db
    .update(carts)
    .set({
      restaurantId: remaining.length > 0 ? cart.restaurantId : null,
      ...(!remaining.length && !replacing
        ? { sessionDiet: null, sessionAllergens: [], explicitMaxBudgetInr: null }
        : {}),
      version: sql`${carts.version} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(carts.id, cart.id));

  await invalidateUserPendingConfirmations(db, userId, "CART_CHANGED");
  return viewCart(db, userId);
});

export const replaceCartItem = serialized(async function replaceCartItem(
  db: Database,
  userId: string,
  input: {
    max_budget_inr?: number;
    old_dish_id: string;
    new_dish_id: string;
    quantity?: number;
    session_allergens?: string[];
    session_diet?: string;
  },
): Promise<CartView> {
  const cart = await getOrCreateCart(db, userId);
  const [oldItem] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, input.old_dish_id)))
    .limit(1);

  if (!oldItem) {
    throw new TwiggyError({
      code: ERROR_CODES.NOT_FOUND,
      message: `Dish ${input.old_dish_id} is not in your cart.`,
      httpStatus: 404,
    });
  }

  // Both operations run under this outer transaction. A failed add restores the original line.
  await removeFromCart(db, userId, input.old_dish_id, true);
  return addToCart(db, userId, {
    dish_id: input.new_dish_id,
    max_budget_inr: input.max_budget_inr,
    quantity: input.quantity ?? oldItem.quantity,
    session_allergens: input.session_allergens,
    session_diet: input.session_diet,
  });
});

export const clearCart = serialized(async function clearCart(
  db: Database,
  userId: string,
): Promise<CartView> {
  const cart = await getOrCreateCart(db, userId);
  await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await db
    .update(carts)
    .set({
      restaurantId: null,
      explicitMaxBudgetInr: null,
      sessionDiet: null,
      sessionAllergens: [],
      version: sql`${carts.version} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(carts.id, cart.id));

  await db
    .update(confirmations)
    .set({ stage: "INVALIDATED", invalidatedReason: "CART_CLEARED" })
    .where(
      and(
        eq(confirmations.cartId, cart.id),
        inArray(confirmations.stage, ["PENDING", "FIRST_APPROVED", "READY_FOR_ORDER"]),
      ),
    );

  return viewCart(db, userId);
});

// Persist a tighter chat constraint on an existing order even if it makes the
// current basket ineligible. The customer can remove items or clear the cart.
export const tightenCart = serialized(async function tightenCart(
  db: Database, userId: string, input: CartRestrictions,
) {
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  if (!cart?.restaurantId) return { changed: false };
  const limits = cartRestrictions(cart, input);
  if (cart.sessionDiet === limits.sessionDiet &&
      cart.explicitMaxBudgetInr === limits.explicitMaxBudgetInr &&
      JSON.stringify(cart.sessionAllergens) === JSON.stringify(limits.sessionAllergens)) {
    return { changed: false };
  }
  await db.update(carts).set({...limits, version: cart.version + 1, updatedAt: new Date()})
    .where(eq(carts.id,cart.id));
  await invalidateUserPendingConfirmations(db, userId, "CART_CHANGED");
  return { changed: true };
});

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
import { evaluateBudget, validateDishEligibility } from "@twiggy/policies";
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
  const existing = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);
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
  const [reread] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);
  return reread!;
}

async function fetchDishWithRestaurant(db: Database, dishId: string) {
  const rows = await db
    .select({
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
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, dishId))
    .limit(1);

  return rows[0] ?? null;
}

export async function viewCart(
  db: Database,
  userId: string,
  options?: { maxBudgetInr?: number | null },
): Promise<CartView> {
  const ctx = await getUserContext(db, userId);
  const cart = await getOrCreateCart(db, userId);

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
    .where(eq(cartItems.cartId, cart.id));

  let subtotalInr = 0;
  let itemCount = 0;
  let allEligible = true;
  const items: CartItemView[] = [];

  for (const row of rawItems) {
    const decision = validateDishEligibility({
      profile: ctx.profile,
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
    explicitMaxInr: options?.maxBudgetInr ?? cart.explicitMaxBudgetInr ?? null,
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
      diet: ctx.profile.diet,
      allergens: ctx.profile.allergens,
    },
  };
}

export async function addToCart(
  db: Database,
  userId: string,
  input: {
    dish_id: string;
    quantity?: number;
    session_allergens?: string[];
    session_diet?: string;
    max_budget_inr?: number;
  },
): Promise<CartView> {
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) {
    throw new TwiggyError({
      code: ERROR_CODES.INVALID_QUANTITY,
      message: `Quantity must be an integer between 1 and ${MAX_ITEM_QUANTITY}.`,
      httpStatus: 400,
    });
  }

  const ctx = await getUserContext(db, userId);
  const found = await fetchDishWithRestaurant(db, input.dish_id);
  if (!found) {
    throw new TwiggyError({
      code: ERROR_CODES.DISH_NOT_FOUND,
      message: `Dish ${input.dish_id} was not found.`,
      httpStatus: 404,
    });
  }

  let sessionDiet: Diet | null = null;
  if (input.session_diet) {
    try {
      sessionDiet = normalizeDiet(input.session_diet);
    } catch {
      sessionDiet = null;
    }
  }

  const decision = validateDishEligibility({
    profile: ctx.profile,
    dish: {
      id: found.dish.id,
      name: found.dish.name,
      vegType: found.dish.vegType as DishVegType,
      jainFriendly: found.dish.jainFriendly,
      allergens: found.dish.allergens,
      price: found.dish.price,
      spiceLevel: found.dish.spiceLevel,
      prepMinutes: found.dish.prepMinutes,
      rating: found.dish.rating,
    },
    restaurant: found.restaurant,
    sessionDiet,
    sessionAllergens: input.session_allergens,
  });

  if (!decision.allowed) {
    const primary = decision.rejections[0]!;
    throw new TwiggyError({
      code: primary.code,
      message: decision.rejections.map((r) => r.message).join(" "),
      httpStatus: 400,
      details: { dish_id: found.dish.id, rejections: decision.rejections },
    });
  }

  const cart = await getOrCreateCart(db, userId);

  if (cart.restaurantId && cart.restaurantId !== found.restaurant.id) {
    const existingCount = await db
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id))
      .limit(1);
    if (existingCount.length > 0) {
      throw new TwiggyError({
        code: ERROR_CODES.MULTI_RESTAURANT_CART_CONFLICT,
        message: `Your cart already contains items from another restaurant. Please clear your cart before adding items from ${found.restaurant.name}.`,
        httpStatus: 409,
        details: { current_restaurant_id: cart.restaurantId, requested_restaurant_id: found.restaurant.id },
      });
    }
  }

  const [existingItem] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, found.dish.id)))
    .limit(1);

  const newQty = (existingItem?.quantity ?? 0) + quantity;
  if (newQty > MAX_ITEM_QUANTITY) {
    throw new TwiggyError({
      code: ERROR_CODES.INVALID_QUANTITY,
      message: `Maximum quantity per dish is ${MAX_ITEM_QUANTITY}.`,
      httpStatus: 400,
    });
  }

  // Enforce explicit budget limit if provided
  if (input.max_budget_inr !== undefined) {
    const currentView = await viewCart(db, userId);
    const projectedTotal = currentView.subtotal_inr + found.dish.price * quantity;
    if (projectedTotal > input.max_budget_inr) {
      throw new TwiggyError({
        code: ERROR_CODES.BUDGET_EXCEEDED,
        message: `Adding ${quantity} × ${found.dish.name} (₹${found.dish.price * quantity}) would bring your total to ₹${projectedTotal}, exceeding your explicit limit of ₹${input.max_budget_inr}.`,
        httpStatus: 400,
        details: { projected_total: projectedTotal, max_budget_inr: input.max_budget_inr },
      });
    }
  }

  if (existingItem) {
    await db
      .update(cartItems)
      .set({ quantity: newQty, unitPriceSnapshot: found.dish.price, updatedAt: new Date() })
      .where(eq(cartItems.id, existingItem.id));
  } else {
    await db.insert(cartItems).values({
      id: generateId("ci"),
      cartId: cart.id,
      dishId: found.dish.id,
      quantity,
      unitPriceSnapshot: found.dish.price,
    });
  }

  await db
    .update(carts)
    .set({
      restaurantId: found.restaurant.id,
      version: sql`${carts.version} + 1`,
      ...(input.max_budget_inr !== undefined ? { explicitMaxBudgetInr: input.max_budget_inr } : {}),
      updatedAt: new Date(),
    })
    .where(eq(carts.id, cart.id));

  await invalidateUserPendingConfirmations(db, userId, "CART_CHANGED");
  return viewCart(db, userId, { maxBudgetInr: input.max_budget_inr });
}

export async function updateCartItem(
  db: Database,
  userId: string,
  input: {
    dish_id: string;
    quantity: number;
    session_allergens?: string[];
    session_diet?: string;
    max_budget_inr?: number;
  },
): Promise<CartView> {
  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > MAX_ITEM_QUANTITY) {
    throw new TwiggyError({
      code: ERROR_CODES.INVALID_QUANTITY,
      message: `Quantity must be an integer between 0 and ${MAX_ITEM_QUANTITY}.`,
      httpStatus: 400,
    });
  }

  if (input.quantity === 0) {
    return removeFromCart(db, userId, input.dish_id);
  }

  const ctx = await getUserContext(db, userId);
  const cart = await getOrCreateCart(db, userId);
  const [existing] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, input.dish_id)))
    .limit(1);

  if (!existing) {
    throw new TwiggyError({
      code: ERROR_CODES.NOT_FOUND,
      message: `Dish ${input.dish_id} is not currently in your cart.`,
      httpStatus: 404,
    });
  }

  const found = await fetchDishWithRestaurant(db, input.dish_id);
  if (!found) {
    throw new TwiggyError({ code: ERROR_CODES.DISH_NOT_FOUND, message: "Dish not found.", httpStatus: 404 });
  }

  const decision = validateDishEligibility({
    profile: ctx.profile,
    dish: {
      id: found.dish.id,
      name: found.dish.name,
      vegType: found.dish.vegType as DishVegType,
      jainFriendly: found.dish.jainFriendly,
      allergens: found.dish.allergens,
      price: found.dish.price,
      spiceLevel: found.dish.spiceLevel,
      prepMinutes: found.dish.prepMinutes,
      rating: found.dish.rating,
    },
    restaurant: found.restaurant,
    sessionAllergens: input.session_allergens,
  });

  if (!decision.allowed) {
    const primary = decision.rejections[0]!;
    throw new TwiggyError({
      code: primary.code,
      message: decision.rejections.map((r) => r.message).join(" "),
      httpStatus: 400,
    });
  }

  if (input.max_budget_inr !== undefined) {
    const currentView = await viewCart(db, userId);
    const otherTotal = currentView.subtotal_inr - existing.quantity * found.dish.price;
    const projectedTotal = otherTotal + input.quantity * found.dish.price;
    if (projectedTotal > input.max_budget_inr) {
      throw new TwiggyError({
        code: ERROR_CODES.BUDGET_EXCEEDED,
        message: `Updating quantity to ${input.quantity} would bring the total to ₹${projectedTotal}, exceeding your explicit budget of ₹${input.max_budget_inr}.`,
        httpStatus: 400,
        details: { projected_total: projectedTotal, max_budget_inr: input.max_budget_inr },
      });
    }
  }

  await db
    .update(cartItems)
    .set({ quantity: input.quantity, unitPriceSnapshot: found.dish.price, updatedAt: new Date() })
    .where(eq(cartItems.id, existing.id));

  await db
    .update(carts)
    .set({ version: sql`${carts.version} + 1`, updatedAt: new Date() })
    .where(eq(carts.id, cart.id));

  await invalidateUserPendingConfirmations(db, userId, "CART_CHANGED");
  return viewCart(db, userId, { maxBudgetInr: input.max_budget_inr });
}

export async function removeFromCart(
  db: Database,
  userId: string,
  dishId: string,
): Promise<CartView> {
  const cart = await getOrCreateCart(db, userId);
  await db
    .delete(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));

  const remaining = await db
    .select({ id: cartItems.id })
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id))
    .limit(1);

  await db
    .update(carts)
    .set({
      restaurantId: remaining.length > 0 ? cart.restaurantId : null,
      version: sql`${carts.version} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(carts.id, cart.id));

  await invalidateUserPendingConfirmations(db, userId, "CART_CHANGED");
  return viewCart(db, userId);
}

export async function replaceCartItem(
  db: Database,
  userId: string,
  input: {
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

  // Validate new dish before removing the old one!
  const ctx = await getUserContext(db, userId);
  const newFound = await fetchDishWithRestaurant(db, input.new_dish_id);
  if (!newFound) {
    throw new TwiggyError({ code: ERROR_CODES.DISH_NOT_FOUND, message: `Dish ${input.new_dish_id} not found.`, httpStatus: 404 });
  }

  const decision = validateDishEligibility({
    profile: ctx.profile,
    dish: {
      id: newFound.dish.id,
      name: newFound.dish.name,
      vegType: newFound.dish.vegType as DishVegType,
      jainFriendly: newFound.dish.jainFriendly,
      allergens: newFound.dish.allergens,
      price: newFound.dish.price,
      spiceLevel: newFound.dish.spiceLevel,
      prepMinutes: newFound.dish.prepMinutes,
      rating: newFound.dish.rating,
    },
    restaurant: newFound.restaurant,
    sessionAllergens: input.session_allergens,
  });

  if (!decision.allowed) {
    const primary = decision.rejections[0]!;
    throw new TwiggyError({
      code: primary.code,
      message: decision.rejections.map((r) => r.message).join(" "),
      httpStatus: 400,
    });
  }

  await removeFromCart(db, userId, input.old_dish_id);
  return addToCart(db, userId, {
    dish_id: input.new_dish_id,
    quantity: input.quantity ?? oldItem.quantity,
    session_allergens: input.session_allergens,
    session_diet: input.session_diet,
  });
}

export async function clearCart(db: Database, userId: string): Promise<CartView> {
  const cart = await getOrCreateCart(db, userId);
  await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await db
    .update(carts)
    .set({
      restaurantId: null,
      explicitMaxBudgetInr: null,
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
}

import { serialized } from "./transactions.js";
import crypto from "node:crypto";
import {
  DEFAULT_CONFIRMATION_TTL_SECONDS,
  DEFAULT_HIGH_VALUE_THRESHOLD_INR,
  DELIVERY_FEE_INR,
  ERROR_CODES,
  TAXES_INR,
  TwiggyError,
  calculateEta,
  type ConfirmationStage,
  type DishVegType,
} from "@twiggy/shared";
import { evaluateBudget, validateDishEligibility } from "@twiggy/policies";
import {
  and,
  cartItems,
  carts,
  groupOrders,
  confirmations,
  dishes,
  eq,
  restaurants,
  type Database,
} from "@twiggy/database";
import { groupLines, lockHostGroup } from "./groupLines.js";
import { cartRestrictions, getOrCreateCart } from "./cart.js";
import { getUserContext, invalidateUserPendingConfirmations } from "./profiles.js";

function generateConfirmationId(): string {
  return `cfm_${crypto.randomBytes(18).toString("base64url")}`;
}

export interface OrderPreviewResult {
  confirmation_id: string;
  stage: ConfirmationStage;
  expires_at: string;
  ttl_seconds: number;
  cart_id: string;
  cart_version: number;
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

export const previewOrder = serialized(async function previewOrder(
  db: Database,
  userId: string,
  input?: {
    groupInvite?: string;
    address_id?: string;
    max_budget_inr?: number;
    session_allergens?: string[];
    session_diet?: string;
    ttl_seconds?: number;
    high_value_threshold_inr?: number;
  },
): Promise<OrderPreviewResult> {
  const ctx = await getUserContext(db, userId);
  const cart = await getOrCreateCart(db, userId);

  if (input?.address_id !== undefined && input.address_id !== ctx.address.id) {
    throw new TwiggyError({
      code: ERROR_CODES.ADDRESS_CHANGED,
      message: "Select the delivery address as default before preview.",
    });
  }
  const group = input?.groupInvite ? await lockHostGroup(db, userId, input.groupInvite) : null;
  const limits = group ? undefined : cartRestrictions(cart, input);
  const rows = group
    ? await groupLines(db, group)
    : await db
        .select({
          cartItem: cartItems,
          dish: dishes,
          restaurant: {
            id: restaurants.id,
            name: restaurants.name,
            city: restaurants.city,
            isOpen: restaurants.isOpen,
            lat: restaurants.lat,
            lng: restaurants.lng,
          },
        })
        .from(cartItems)
        .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
        .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
        .where(eq(cartItems.cartId, cart.id))
        .for("share");

  if (rows.length === 0) {
    throw new TwiggyError({
      code: ERROR_CODES.CART_EMPTY,
      message: "Your cart is empty. Add at least one dish before previewing an order.",
      httpStatus: 400,
    });
  }

  const rest = rows[0]!.restaurant;
  if (rest.city !== ctx.address.city || rows.some((row) => row.restaurant.id !== rest.id)) {
    throw new TwiggyError({
      code: ERROR_CODES.ADDRESS_CHANGED,
      message: "Restaurant unavailable at this delivery address.",
    });
  }

  // Revalidate every item against current profile, allergens, and restaurant open status
  let subtotalInr = 0;
  let totalItems = 0;
  const snapshotItems: OrderPreviewResult["items"] = [];

  for (const row of rows) {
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
      ...limits,
    });

    if (!decision.allowed) {
      const primary = decision.rejections[0]!;
      throw new TwiggyError({
        code: primary.code,
        message: decision.rejections.map((r) => r.message).join(" "),
        httpStatus: 400,
        details: { dish_id: row.dish.id, rejections: decision.rejections },
      });
    }

    const lineTotal = row.dish.price * row.cartItem.quantity;
    subtotalInr += lineTotal;
    totalItems += row.cartItem.quantity;

    snapshotItems.push({
      dish_id: row.dish.id,
      name: row.dish.name,
      quantity: row.cartItem.quantity,
      unit_price: row.dish.price,
      line_total: lineTotal,
      veg_type: row.dish.vegType,
      jain_friendly: row.dish.jainFriendly,
      allergens: row.dish.allergens,
    });
  }

  const totalInr = subtotalInr + DELIVERY_FEE_INR + TAXES_INR;
  const threshold = Math.min(
    DEFAULT_HIGH_VALUE_THRESHOLD_INR,
    input?.high_value_threshold_inr ??
      (Number(process.env.HIGH_VALUE_THRESHOLD_INR) || DEFAULT_HIGH_VALUE_THRESHOLD_INR),
  );

  const budgetEval = evaluateBudget({
    totalInr,
    explicitMaxInr: limits?.explicitMaxBudgetInr,
    defaultBudgetInr: ctx.profile.defaultBudgetInr,
    highValueThresholdInr: threshold,
  });

  if (budgetEval.blockingError) {
    throw new TwiggyError({
      code: budgetEval.blockingError.code,
      message: budgetEval.blockingError.message,
      httpStatus: 400,
      details: { total_inr: totalInr, explicit_max_inr: budgetEval.explicitMaxInr },
    });
  }

  const eta = calculateEta({
    restaurant: { lat: rest.lat, lng: rest.lng },
    user: { lat: ctx.address.lat, lng: ctx.address.lng },
    prepMinutesList: rows.map((r) => r.dish.prepMinutes),
    totalItemCount: totalItems,
  });

  // Invalidate any previous active confirmations for this user
  await invalidateUserPendingConfirmations(db, userId, "SUPERSEDED_BY_NEW_PREVIEW");

  const ttlSeconds =
    input?.ttl_seconds ??
    Number.parseInt(process.env.CONFIRMATION_TTL_SECONDS ?? String(DEFAULT_CONFIRMATION_TTL_SECONDS), 10);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
  const confirmationId = generateConfirmationId();
  const initialStage: ConfirmationStage = budgetEval.requiresHighValueConfirmation
    ? "PENDING"
    : "READY_FOR_ORDER";

  if (group) {
    await db
      .update(groupOrders)
      .set({ pendingConfirmationToken: confirmationId })
      .where(eq(groupOrders.id, group.id));
  } else if (limits) {
    await db.update(carts).set(limits).where(eq(carts.id, cart.id));
  }
  await db.insert(confirmations).values({
    groupId: group?.id,
    id: confirmationId,
    userId,
    cartId: cart.id,
    cartVersion: cart.version,
    profileVersion: ctx.profile.version,
    addressId: ctx.address.id,
    addressVersion: ctx.address.version,
    restaurantId: rest.id,
    subtotalInr,
    deliveryFeeInr: DELIVERY_FEE_INR,
    taxesInr: TAXES_INR,
    totalInr,
    etaMinutes: eta.etaMinutes,
    requiresHighValueApproval: budgetEval.requiresHighValueConfirmation,
    requiresDefaultBudgetAck: budgetEval.exceedsDefaultBudget,
    stage: initialStage,
    expiresAt,
    snapshotItems: snapshotItems.map((i) => ({
      dishId: i.dish_id,
      name: i.name,
      quantity: i.quantity,
      unitPrice: i.unit_price,
      lineTotal: i.line_total,
      vegType: i.veg_type,
      jainFriendly: i.jain_friendly,
      allergens: i.allergens,
    })),
  });

  return {
    confirmation_id: confirmationId,
    stage: initialStage,
    expires_at: expiresAt.toISOString(),
    ttl_seconds: ttlSeconds,
    cart_id: cart.id,
    cart_version: cart.version,
    restaurant: {
      id: rest.id,
      name: rest.name,
      city: rest.city,
      is_open: rest.isOpen,
    },
    delivery_address: {
      id: ctx.address.id,
      label: ctx.address.label,
      line1: ctx.address.line1,
      city: ctx.address.city,
    },
    items: snapshotItems,
    subtotal_inr: subtotalInr,
    delivery_fee_inr: DELIVERY_FEE_INR,
    taxes_inr: TAXES_INR,
    total_inr: totalInr,
    eta_minutes: eta.etaMinutes,
    distance_km: eta.distanceKm,
    requires_high_value_approval: budgetEval.requiresHighValueConfirmation,
    requires_default_budget_ack: budgetEval.exceedsDefaultBudget,
    warnings: budgetEval.warnings,
    next_step: budgetEval.requiresHighValueConfirmation
      ? `This order is above ₹${threshold} (₹${totalInr}). Call acknowledge_high_value twice after separate approvals, then confirm placement with confirmation_id "${confirmationId}".`
      : `Present this preview to the user and call place_order with confirmation_id "${confirmationId}" only after explicit user confirmation.`,
  };
});

/**
 * Advances a high-value confirmation through explicit two-stage approval:
 * PENDING -> FIRST_APPROVED -> READY_FOR_ORDER.
 * Normal orders (<= threshold) already start in READY_FOR_ORDER and still require explicit place_order after preview.
 */
export const acknowledgeHighValueConfirmation = serialized(async function acknowledgeHighValueConfirmation(
  db: Database,
  userId: string,
  confirmationId: string,
): Promise<{
  confirmation_id: string;
  stage: ConfirmationStage;
  total_inr: number;
  ready_to_place: boolean;
  message: string;
}> {
  const [conf] = await db
    .select()
    .from(confirmations)
    .where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, userId)))
    .limit(1);

  if (!conf) {
    throw new TwiggyError({
      code: ERROR_CODES.CONFIRMATION_NOT_FOUND,
      message: "Confirmation not found for this user.",
      httpStatus: 404,
    });
  }

  if (conf.stage === "EXPIRED" || conf.expiresAt.getTime() <= Date.now()) {
    await db.update(confirmations).set({ stage: "EXPIRED" }).where(eq(confirmations.id, conf.id));
    throw new TwiggyError({
      code: ERROR_CODES.CONFIRMATION_EXPIRED,
      message: "This confirmation has expired. Please preview your order again.",
      httpStatus: 400,
    });
  }

  if (conf.stage === "INVALIDATED") {
    throw new TwiggyError({
      code: ERROR_CODES.CART_CHANGED,
      message: "This confirmation was invalidated by a change. Please preview again.",
      httpStatus: 409,
    });
  }

  if (conf.stage === "CONSUMED") {
    throw new TwiggyError({
      code: ERROR_CODES.CONFIRMATION_ALREADY_USED,
      message: "This confirmation has already been used.",
      httpStatus: 409,
    });
  }

  if (conf.stage === "PENDING") {
    await db
      .update(confirmations)
      .set({ stage: "FIRST_APPROVED", firstApprovedAt: new Date() })
      .where(eq(confirmations.id, conf.id));

    return {
      confirmation_id: conf.id,
      stage: "FIRST_APPROVED",
      total_inr: conf.totalInr,
      ready_to_place: false,
      message: `First approval recorded for ₹${conf.totalInr}. One final confirmation is still required before placing the order.`,
    };
  }

  if (conf.stage === "FIRST_APPROVED") {
    await db
      .update(confirmations)
      .set({ stage: "READY_FOR_ORDER", secondApprovedAt: new Date() })
      .where(eq(confirmations.id, conf.id));

    return {
      confirmation_id: conf.id,
      stage: "READY_FOR_ORDER",
      total_inr: conf.totalInr,
      ready_to_place: true,
      message: `Second high-value approval recorded for ₹${conf.totalInr}. Ready to call place_order.`,
    };
  }

  return {
    confirmation_id: conf.id,
    stage: conf.stage as ConfirmationStage,
    total_inr: conf.totalInr,
    ready_to_place: true,
    message: `Confirmation is already ready to place for ₹${conf.totalInr}.`,
  };
});

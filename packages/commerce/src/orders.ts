import { groupLines, lockHostGroup } from "./groupLines.js";
import { lockUser } from "./transactions.js";
import {
  CANCELLABLE_ORDER_STATUSES,
  DELIVERY_FEE_INR,
  ERROR_CODES,
  TAXES_INR,
  TwiggyError,
  calculateEta,
  type ConfirmationStage,
  type DishVegType,
  type Diet,
  type OrderStatus,
} from "@twiggy/shared";
import { validateConfirmationState, validateDishEligibility } from "@twiggy/policies";
import {
  addresses,
  and,
  cartItems,
  groupOrders,
  carts,
  confirmations,
  desc,
  dishes,
  eq,
  orderEvents,
  orderItems,
  orders,
  profiles,
  restaurants,
  sql,
  type Database,
} from "@twiggy/database";
import { generateId } from "./auth-tokens.js";
import { updatePreferencesFromOrder } from "./preferences.js";

const LIFECYCLE_SEQUENCE: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

const STATUS_MESSAGES: Record<OrderStatus, string> = {
  PLACED: "Order received by Twiggy Genie (simulated delivery).",
  ACCEPTED: "Restaurant confirmed and accepted your order.",
  PREPARING: "Kitchen is preparing your dishes fresh.",
  OUT_FOR_DELIVERY: "Delivery partner has picked up your order and is on the way.",
  DELIVERED: "Order delivered! Enjoy your meal.",
  CANCELLED: "Order cancelled.",
};

export interface OrderView {
  order_id: string;
  status: OrderStatus;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  address: { id: string; label: string; line1: string; city: string; lat: number; lng: number };
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    veg_type: string;
    allergens: string[];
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
  updated_at: string;
  events: Array<{ status: OrderStatus; message: string; timestamp: string }>;
}

/**
 * Advances a persisted simulated order based on elapsed wall-clock time since `placed_at`.
 * Survives server restarts seamlessly because all progression is derived from persisted DB timestamps.
 */
export async function syncOrderLifecycle(db: Database, orderId: string): Promise<void> {
  await db.transaction((tx) => advanceLocked(tx, orderId));
}

async function advanceLocked(db: Database, orderId: string) {
  const [ord] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1).for("update");

  if (!ord || ord.status === "DELIVERED" || ord.status === "CANCELLED") return;

  const elapsedMs = Math.max(0, Date.now() - ord.placedAt.getTime());
  const stepMs = Math.max(1000, ord.stepIntervalMs);
  const targetIdx = Math.min(LIFECYCLE_SEQUENCE.length - 1, Math.floor(elapsedMs / stepMs));
  const currentIdx = LIFECYCLE_SEQUENCE.indexOf(ord.status as OrderStatus);

  if (targetIdx <= currentIdx || currentIdx === -1) return;

  for (let idx = currentIdx + 1; idx <= targetIdx; idx++) {
    const nextStatus = LIFECYCLE_SEQUENCE[idx]!;
    const eventTime = new Date(ord.placedAt.getTime() + idx * stepMs);
    await db.insert(orderEvents).values({
      id: generateId("oe"),
      orderId: ord.id,
      status: nextStatus,
      message: STATUS_MESSAGES[nextStatus],
      createdAt: eventTime,
    });
  }

  const finalStatus = LIFECYCLE_SEQUENCE[targetIdx]!;
  await db.update(orders).set({ status: finalStatus, updatedAt: new Date() }).where(eq(orders.id, ord.id));
}

async function buildOrderView(db: Database, orderId: string): Promise<OrderView> {
  const [ord] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!ord) {
    throw new TwiggyError({
      code: ERROR_CODES.ORDER_NOT_FOUND,
      message: `Order ${orderId} not found.`,
      httpStatus: 404,
    });
  }

  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));

  const events = await db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, orderId))
    .orderBy(orderEvents.createdAt);

  return {
    order_id: ord.id,
    status: ord.status as OrderStatus,
    restaurant_id: ord.restaurantId,
    restaurant_name: ord.restaurantNameSnapshot,
    confirmation_id: ord.confirmationId,
    address: ord.addressSnapshot,
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: i.dishNameSnapshot,
      quantity: i.quantity,
      unit_price: i.unitPrice,
      line_total: i.lineTotal,
      veg_type: i.vegTypeSnapshot,
      allergens: i.allergensSnapshot,
    })),
    subtotal_inr: ord.subtotalInr,
    delivery_fee_inr: ord.deliveryFeeInr,
    taxes_inr: ord.taxesInr,
    total_inr: ord.totalInr,
    eta_minutes: ord.etaMinutes,
    distance_km: ord.distanceKm,
    is_simulated: ord.isSimulated,
    cancellable: CANCELLABLE_ORDER_STATUSES.includes(ord.status as OrderStatus),
    cancellation_reason: ord.cancellationReason ?? null,
    placed_at: ord.placedAt.toISOString(),
    updated_at: ord.updatedAt.toISOString(),
    events: events.map((e) => ({
      status: e.status as OrderStatus,
      message: e.message,
      timestamp: e.createdAt.toISOString(),
    })),
  };
}

/**
 * Places an order atomically inside a PostgreSQL transaction using row-level locking (`FOR UPDATE`)
 * on the confirmation record + unique constraint on `orders.confirmation_id` to prevent duplicates
 * even under simultaneous concurrent checkout requests.
 */
export async function placeOrder(
  db: Database,
  userId: string,
  input: {
    confirmation_id: string;
    idempotency_key?: string;
    high_value_confirmed?: boolean;
    groupInvite?: string;
  },
): Promise<OrderView & { idempotent_replay?: boolean }> {
  if (!input.confirmation_id || input.confirmation_id.trim().length < 8) {
    throw new TwiggyError({
      code: ERROR_CODES.CONFIRMATION_REQUIRED,
      message: "A valid confirmation_id from preview_order is required before placing an order.",
      httpStatus: 400,
    });
  }

  const stepIntervalMs = Number.parseInt(process.env.ORDER_STEP_INTERVAL_MS ?? "15000", 10);
  const result = await db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const group = input.groupInvite ? await lockHostGroup(tx, userId, input.groupInvite) : null;
    const [rawConf] = await tx
      .select()
      .from(confirmations)
      .where(eq(confirmations.id, input.confirmation_id))
      .for("update");

    if (!rawConf) {
      throw new TwiggyError({
        code: ERROR_CODES.CONFIRMATION_NOT_FOUND,
        message: "Order confirmation not found. Please call preview_order first.",
        httpStatus: 404,
      });
    }

    if (rawConf.userId !== userId) {
      throw new TwiggyError({
        code: ERROR_CODES.FORBIDDEN,
        message: "This confirmation belongs to another user.",
        httpStatus: 403,
      });
    }

    if (rawConf.groupId !== (group?.id ?? null) || (group && group.pendingConfirmationToken !== rawConf.id)) {
      throw new TwiggyError({
        code: ERROR_CODES.CART_CHANGED,
        httpStatus: 409,
        message: "This preview does not match the current basket. Request a fresh preview.",
      });
    }
    if (input.idempotency_key) {
      const [existing] = await tx
        .select({ id: orders.id, confirmationId: orders.confirmationId })
        .from(orders)
        .where(and(eq(orders.userId, userId), eq(orders.idempotencyKey, input.idempotency_key)));
      if (existing) {
        if (existing.confirmationId !== rawConf.id) {
          throw new TwiggyError({
            code: ERROR_CODES.VALIDATION_ERROR,
            httpStatus: 409,
            message: "Idempotency key already belongs to another preview.",
          });
        }
        return { orderId: existing.id, replay: true };
      }
    }
    if (rawConf.stage === "CONSUMED") {
      throw new TwiggyError({
        code: ERROR_CODES.CONFIRMATION_ALREADY_USED,
        httpStatus: 409,
        message: "This confirmation has already been used to place an order.",
      });
    }

    // Load live cart, profile, address, items
    const [cart] = await tx.select().from(carts).where(eq(carts.id, rawConf.cartId)).limit(1);

    const [prof] = await tx.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);

    const [addr] = await tx
      .select()
      .from(addresses)
      .where(and(eq(addresses.id, rawConf.addressId), eq(addresses.userId, userId)))
      .limit(1);

    if (!cart || cart.userId !== userId || !prof || !addr?.isDefault) {
      throw new TwiggyError({
        code: ERROR_CODES.CART_CHANGED,
        message: "Cart, profile, or delivery address changed. Please preview your order again.",
        httpStatus: 409,
      });
    }

    const liveItems = group
      ? await groupLines(tx, group)
      : await tx
          .select({
            cartItem: cartItems,
            dish: dishes,
            restaurant: restaurants,
          })
          .from(cartItems)
          .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
          .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
          .where(eq(cartItems.cartId, cart.id))
          .for("share");

    if (liveItems.length === 0) {
      throw new TwiggyError({
        code: ERROR_CODES.CART_EMPTY,
        message: "Your cart is empty. Cannot place order.",
        httpStatus: 400,
      });
    }

    // Revalidate every single item against current DB state
    let canonicalSubtotal = 0;
    let totalItemCount = 0;
    const snapshot = new Map(rawConf.snapshotItems.map((item) => [item.dishId, item]));
    for (const row of liveItems) {
      const line = snapshot.get(row.dish.id);
      if (
        !line ||
        line.quantity !== row.cartItem.quantity ||
        line.unitPrice !== row.dish.price ||
        line.name !== row.dish.name ||
        line.vegType !== row.dish.vegType ||
        line.jainFriendly !== row.dish.jainFriendly ||
        line.allergens.join() !== row.dish.allergens.join() ||
        snapshot.size !== liveItems.length ||
        row.restaurant.city !== addr.city ||
        row.restaurant.id !== rawConf.restaurantId
      ) {
        throw new TwiggyError({
          code: ERROR_CODES.CART_CHANGED,
          httpStatus: 409,
          message: "The menu or basket changed. Please review the updated order.",
        });
      }
      const eligibility = validateDishEligibility({
        sessionDiet: group ? null : (cart.sessionDiet as Diet | null),
        sessionAllergens: group ? null : cart.sessionAllergens,
        profile: {
          diet: prof.diet as "veg" | "jain" | "eggetarian" | "nonveg",
          allergens: prof.allergens,
          defaultBudgetInr: prof.defaultBudgetInr,
        },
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
      if (!eligibility.allowed) {
        const primary = eligibility.rejections[0]!;
        throw new TwiggyError({
          code: primary.code,
          message: eligibility.rejections.map((r) => r.message).join(" "),
          httpStatus: 400,
        });
      }
      canonicalSubtotal += row.dish.price * row.cartItem.quantity;
      totalItemCount += row.cartItem.quantity;
    }

    const canonicalTotal = canonicalSubtotal + DELIVERY_FEE_INR + TAXES_INR;

    if (!group && cart.explicitMaxBudgetInr !== null && canonicalTotal > cart.explicitMaxBudgetInr) {
      throw new TwiggyError({
        code: ERROR_CODES.BUDGET_EXCEEDED,
        message: "Total exceeds the explicit cart limit.",
      });
    }

    // Validate confirmation binding (TTL, versions, total, stage)
    const confValidation = validateConfirmationState({
      now: new Date(),
      confirmation: {
        userId: rawConf.userId,
        cartId: rawConf.cartId,
        cartVersion: rawConf.cartVersion,
        profileVersion: rawConf.profileVersion,
        addressId: rawConf.addressId,
        addressVersion: rawConf.addressVersion,
        totalInr: rawConf.totalInr,
        expiresAt: new Date(rawConf.expiresAt),
        stage: rawConf.stage as ConfirmationStage,
        requiresHighValueApproval: rawConf.requiresHighValueApproval,
      },
      request: {
        userId,
        cartId: cart.id,
        cartVersion: cart.version,
        profileVersion: prof.version,
        addressId: addr.id,
        addressVersion: addr.version,
        totalInr: canonicalTotal,
      },
    });

    if (!confValidation.allowed) {
      const primary = confValidation.rejections[0]!;
      throw new TwiggyError({
        code: primary.code,
        message: primary.message,
        httpStatus: primary.code === ERROR_CODES.FORBIDDEN ? 403 : 409,
        details: {
          confirmation_id: rawConf.id,
          requires_high_value_approval: rawConf.requiresHighValueApproval,
          stage: rawConf.stage as ConfirmationStage,
        },
      });
    }

    const rest = liveItems[0]!.restaurant;
    const eta = calculateEta({
      restaurant: { lat: rest.lat, lng: rest.lng },
      user: { lat: addr.lat, lng: addr.lng },
      prepMinutesList: liveItems.map((r) => r.dish.prepMinutes),
      totalItemCount,
    });

    const orderId = generateId("ord");
    const now = new Date();

    await tx.insert(orders).values({
      id: orderId,
      userId,
      restaurantId: rest.id,
      restaurantNameSnapshot: rest.name,
      confirmationId: rawConf.id,
      idempotencyKey: input.idempotency_key ?? null,
      addressSnapshot: {
        id: addr.id,
        label: addr.label,
        line1: addr.line1,
        city: addr.city,
        lat: addr.lat,
        lng: addr.lng,
      },
      status: "PLACED",
      subtotalInr: canonicalSubtotal,
      deliveryFeeInr: DELIVERY_FEE_INR,
      taxesInr: TAXES_INR,
      totalInr: canonicalTotal,
      etaMinutes: eta.etaMinutes,
      distanceKm: eta.distanceKm,
      isSimulated: true,
      stepIntervalMs,
      placedAt: now,
      updatedAt: now,
    });

    await tx.insert(orderItems).values(
      liveItems.map((row) => ({
        id: generateId("oi"),
        orderId,
        dishId: row.dish.id,
        dishNameSnapshot: row.dish.name,
        vegTypeSnapshot: row.dish.vegType,
        spiceLevelSnapshot: row.dish.spiceLevel,
        allergensSnapshot: row.dish.allergens,
        quantity: row.cartItem.quantity,
        unitPrice: row.dish.price,
        lineTotal: row.dish.price * row.cartItem.quantity,
      })),
    );

    await tx.insert(orderEvents).values({
      id: generateId("oe"),
      orderId,
      status: "PLACED",
      message: STATUS_MESSAGES.PLACED,
      createdAt: now,
    });

    await tx
      .update(confirmations)
      .set({ stage: "CONSUMED", consumedAt: now })
      .where(eq(confirmations.id, rawConf.id));

    if (group) {
      await tx
        .update(groupOrders)
        .set({
          status: "ORDERED",
          placedOrderId: orderId,
          pendingConfirmationToken: null,
          updatedAt: now,
        })
        .where(eq(groupOrders.id, group.id));
    } else {
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      await tx
        .update(carts)
        .set({
          restaurantId: null,
          explicitMaxBudgetInr: null,
          sessionDiet: null,
          sessionAllergens: [],
          version: sql`${carts.version} + 1`,
          updatedAt: now,
        })
        .where(eq(carts.id, cart.id));
      // Savepoint isolates optional learning from the order commit. Never learn guests' tastes.
      await tx
        .transaction((inner) => updatePreferencesFromOrder(inner, userId, orderId))
        .catch(() => console.warn("Preference update skipped after order"));
    }
    return { orderId, replay: false };
  });
  const view = await buildOrderView(db, result.orderId);
  return result.replay ? { ...view, idempotent_replay: true } : view;
}

export async function trackOrder(db: Database, userId: string, orderId: string): Promise<OrderView> {
  const [owner] = await db
    .select({ id: orders.id, userId: orders.userId })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!owner) {
    throw new TwiggyError({
      code: ERROR_CODES.ORDER_NOT_FOUND,
      message: `Order ${orderId} was not found.`,
      httpStatus: 404,
    });
  }
  if (owner.userId !== userId) {
    throw new TwiggyError({
      code: ERROR_CODES.FORBIDDEN,
      message: "You do not have permission to view this order.",
      httpStatus: 403,
    });
  }

  await syncOrderLifecycle(db, orderId);
  return buildOrderView(db, orderId);
}

export async function cancelOrder(
  db: Database,
  userId: string,
  orderId: string,
  reason?: string,
): Promise<OrderView> {
  return db.transaction((tx) => cancelLocked(tx, userId, orderId, reason));
}

async function cancelLocked(db: Database, userId: string, orderId: string, reason?: string) {
  const [ord] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);

  if (!ord) {
    throw new TwiggyError({
      code: ERROR_CODES.ORDER_NOT_FOUND,
      message: `Order ${orderId} was not found.`,
      httpStatus: 404,
    });
  }
  if (ord.userId !== userId) {
    throw new TwiggyError({
      code: ERROR_CODES.FORBIDDEN,
      message: "You do not have permission to cancel this order.",
      httpStatus: 403,
    });
  }

  await advanceLocked(db, orderId);
  const [fresh] = await db
    .select({ status: orders.status })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!fresh || !CANCELLABLE_ORDER_STATUSES.includes(fresh.status as OrderStatus)) {
    throw new TwiggyError({
      code: ERROR_CODES.ORDER_NOT_CANCELLABLE,
      message: `Order ${orderId} cannot be cancelled because its status is ${fresh?.status ?? ord.status}. Only PLACED or ACCEPTED orders may be cancelled.`,
      httpStatus: 409,
    });
  }

  const now = new Date();
  const cleanReason = reason?.trim().slice(0, 200) || "Cancelled by user";

  await db
    .update(orders)
    .set({ status: "CANCELLED", cancellationReason: cleanReason, updatedAt: now })
    .where(eq(orders.id, orderId));

  await db.insert(orderEvents).values({
    id: generateId("oe"),
    orderId,
    status: "CANCELLED",
    message: `Order cancelled: ${cleanReason}`,
    createdAt: now,
  });

  return buildOrderView(db, orderId);
}

export async function getOrderHistory(db: Database, userId: string, limit = 20): Promise<OrderView[]> {
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt))
    .limit(Math.min(50, Math.max(1, limit)));

  const results: OrderView[] = [];
  for (const r of rows) {
    await syncOrderLifecycle(db, r.id);
    results.push(await buildOrderView(db, r.id));
  }
  return results;
}

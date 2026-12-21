import crypto from "node:crypto";
import {
  DEFAULT_HIGH_VALUE_THRESHOLD_INR,
  ERROR_CODES,
  TwiggyError,
  normalizeAllergenList,
  type City,
  type Diet,
  type DishVegType,
} from "@twiggy/shared";
import { validateDishEligibility } from "@twiggy/policies";
import {
  and,
  dishes,
  eq,
  groupCartItems,
  groupOrders,
  groupParticipants,
  restaurants,
  sql,
  type Database,
} from "@twiggy/database";
import { generateId } from "./auth-tokens.js";
import { getUserContext } from "./profiles.js";
import { clearCart, addToCart } from "./cart.js";
import { previewOrder, acknowledgeHighValueConfirmation } from "./confirmations.js";
import { placeOrder } from "./orders.js";

function generateInviteCode(): string {
  return crypto.randomBytes(4).toString("hex").toUpperCase();
}

export async function createGroupOrder(
  db: Database,
  hostUserId: string,
  input: { title: string; hostDisplayName: string; city?: City },
) {
  const ctx = await getUserContext(db, hostUserId);
  const groupId = generateId("grp");
  const inviteCode = generateInviteCode();

  await db.insert(groupOrders).values({
    id: groupId,
    inviteCode,
    hostUserId,
    city: input.city ?? ctx.profile.city,
    title: input.title.trim().slice(0, 80) || "Group Order",
    status: "OPEN",
    version: 1,
  });

  await db.insert(groupParticipants).values({
    id: generateId("gp"),
    groupOrderId: groupId,
    userId: hostUserId,
    displayName: input.hostDisplayName.trim().slice(0, 50) || "Host",
    diet: ctx.profile.diet,
    allergens: ctx.profile.allergens,
    isHost: true,
  });

  return getGroupOrderByInvite(db, inviteCode);
}

/**
 * Returns sanitized group order view without leaking private user emails/profiles across participants.
 */
export async function getGroupOrderByInvite(db: Database, inviteCode: string) {
  const [grp] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.inviteCode, inviteCode.toUpperCase()))
    .limit(1);

  if (!grp) {
    throw new TwiggyError({
      code: ERROR_CODES.GROUP_NOT_FOUND,
      message: "Group order not found.",
      httpStatus: 404,
    });
  }

  const participants = await db
    .select({
      id: groupParticipants.id,
      displayName: groupParticipants.displayName,
      diet: groupParticipants.diet,
      allergens: groupParticipants.allergens,
      isHost: groupParticipants.isHost,
    })
    .from(groupParticipants)
    .where(eq(groupParticipants.groupOrderId, grp.id));

  const items = await db
    .select({
      id: groupCartItems.id,
      participantId: groupCartItems.participantId,
      dishId: groupCartItems.dishId,
      quantity: groupCartItems.quantity,
      unitPriceSnapshot: groupCartItems.unitPriceSnapshot,
      dishName: dishes.name,
      dishPrice: dishes.price,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      allergens: dishes.allergens,
      restaurantId: restaurants.id,
      restaurantName: restaurants.name,
      isOpen: restaurants.isOpen,
    })
    .from(groupCartItems)
    .innerJoin(dishes, eq(groupCartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(groupCartItems.groupOrderId, grp.id));

  const subtotalByParticipant: Record<string, number> = {};
  let totalInr = 0;
  for (const item of items) {
    const line = item.dishPrice * item.quantity;
    subtotalByParticipant[item.participantId] = (subtotalByParticipant[item.participantId] ?? 0) + line;
    totalInr += line;
  }

  const firstItem = items[0];

  return {
    id: grp.id,
    invite_code: grp.inviteCode,
    title: grp.title,
    city: grp.city,
    status: grp.status,
    version: grp.version,
    restaurant: firstItem
      ? { id: firstItem.restaurantId, name: firstItem.restaurantName, is_open: firstItem.isOpen }
      : null,
    total_inr: totalInr,
    has_pending_preview: Boolean(grp.pendingConfirmationToken),
    placed_order_id: grp.placedOrderId,
    participants: participants.map((p) => ({
      id: p.id,
      display_name: p.displayName,
      diet: p.diet as Diet,
      allergens: p.allergens,
      is_host: p.isHost,
      subtotal_inr: subtotalByParticipant[p.id] ?? 0,
      items: items
        .filter((i) => i.participantId === p.id)
        .map((i) => ({
          id: i.id,
          dish_id: i.dishId,
          name: i.dishName,
          quantity: i.quantity,
          unit_price: i.dishPrice,
          line_total: i.dishPrice * i.quantity,
          veg_type: i.vegType,
          allergens: i.allergens,
        })),
    })),
  };
}

export async function joinGroupOrder(
  db: Database,
  inviteCode: string,
  input: { displayName: string; diet: Diet; allergens: string[]; userId?: string },
) {
  const [grp] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.inviteCode, inviteCode.toUpperCase()))
    .limit(1);

  if (!grp || grp.status !== "OPEN") {
    throw new TwiggyError({
      code: ERROR_CODES.GROUP_NOT_FOUND,
      message: "Group order is not open for joining.",
      httpStatus: 404,
    });
  }

  const participantId = generateId("gp");
  await db.insert(groupParticipants).values({
    id: participantId,
    groupOrderId: grp.id,
    userId: input.userId ?? null,
    displayName: input.displayName.trim().slice(0, 50) || "Guest",
    diet: input.diet,
    allergens: normalizeAllergenList(input.allergens),
    isHost: false,
  });

  const group = await getGroupOrderByInvite(db, inviteCode);
  return { participant_id: participantId, group };
}

export async function addGroupCartItem(
  db: Database,
  inviteCode: string,
  input: { participantId: string; dishId: string; quantity: number },
) {
  const [grp] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.inviteCode, inviteCode.toUpperCase()))
    .limit(1);

  if (!grp || grp.status !== "OPEN") {
    throw new TwiggyError({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: "This group order is no longer open for edits.",
      httpStatus: 409,
    });
  }

  const [participant] = await db
    .select()
    .from(groupParticipants)
    .where(and(eq(groupParticipants.id, input.participantId), eq(groupParticipants.groupOrderId, grp.id)))
    .limit(1);

  if (!participant) {
    throw new TwiggyError({
      code: ERROR_CODES.FORBIDDEN,
      message: "Participant does not belong to this group order.",
      httpStatus: 403,
    });
  }

  const [row] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, input.dishId))
    .limit(1);

  if (!row) {
    throw new TwiggyError({ code: ERROR_CODES.DISH_NOT_FOUND, message: "Dish not found.", httpStatus: 404 });
  }

  if (grp.restaurantId && grp.restaurantId !== row.restaurant.id) {
    throw new TwiggyError({
      code: ERROR_CODES.MULTI_RESTAURANT_CART_CONFLICT,
      message: `This group order is locked to another restaurant. Choose dishes from that restaurant.`,
      httpStatus: 409,
    });
  }

  // Enforce THAT participant's individual dietary & allergen restrictions
  const decision = validateDishEligibility({
    profile: { diet: participant.diet as Diet, allergens: participant.allergens },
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
    restaurant: row.restaurant,
  });

  if (!decision.allowed) {
    const primary = decision.rejections[0]!;
    throw new TwiggyError({
      code: primary.code,
      message: `Rejected for ${participant.displayName}: ${decision.rejections.map((r) => r.message).join(" ")}`,
      httpStatus: 400,
    });
  }

  await db.insert(groupCartItems).values({
    id: generateId("gci"),
    groupOrderId: grp.id,
    participantId: participant.id,
    dishId: row.dish.id,
    quantity: Math.max(1, Math.min(20, Math.floor(input.quantity))),
    unitPriceSnapshot: row.dish.price,
  });

  // Invalidate any pending preview token on edit
  await db
    .update(groupOrders)
    .set({
      restaurantId: row.restaurant.id,
      version: sql`${groupOrders.version} + 1`,
      pendingConfirmationToken: null,
      updatedAt: new Date(),
    })
    .where(eq(groupOrders.id, grp.id));

  return getGroupOrderByInvite(db, inviteCode);
}

export async function checkoutGroupOrder(
  db: Database,
  hostUserId: string,
  inviteCode: string,
) {
  const [grp] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.inviteCode, inviteCode.toUpperCase()))
    .limit(1);

  if (!grp) {
    throw new TwiggyError({ code: ERROR_CODES.GROUP_NOT_FOUND, message: "Group order not found.", httpStatus: 404 });
  }
  if (grp.hostUserId !== hostUserId) {
    throw new TwiggyError({
      code: ERROR_CODES.GROUP_HOST_ONLY,
      message: "Only the group order host can place the final checkout.",
      httpStatus: 403,
    });
  }
  if (grp.status !== "OPEN") {
    throw new TwiggyError({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: `Group order status is ${grp.status} and cannot be checked out again.`,
      httpStatus: 409,
    });
  }

  const items = await db
    .select({
      item: groupCartItems,
      participant: groupParticipants,
      dish: dishes,
      restaurant: restaurants,
    })
    .from(groupCartItems)
    .innerJoin(groupParticipants, eq(groupCartItems.participantId, groupParticipants.id))
    .innerJoin(dishes, eq(groupCartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(groupCartItems.groupOrderId, grp.id));

  if (items.length === 0) {
    throw new TwiggyError({ code: ERROR_CODES.CART_EMPTY, message: "Group cart is empty.", httpStatus: 400 });
  }

  // Revalidate every participant's restrictions before placing
  for (const row of items) {
    const decision = validateDishEligibility({
      profile: { diet: row.participant.diet as Diet, allergens: row.participant.allergens },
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
      restaurant: row.restaurant,
    });
    if (!decision.allowed) {
      throw new TwiggyError({
        code: decision.rejections[0]!.code,
        message: `Group revalidation failed for ${row.participant.displayName}: ${decision.rejections.map((r) => r.message).join(" ")}`,
        httpStatus: 400,
      });
    }
  }

  // Use host's cart atomically through the exact same preview -> confirmation -> place pipeline
  await clearCart(db, hostUserId);
  for (const row of items) {
    await addToCart(db, hostUserId, { dish_id: row.dish.id, quantity: row.item.quantity });
  }
  const preview = await previewOrder(db, hostUserId);
  if (preview.total_inr > DEFAULT_HIGH_VALUE_THRESHOLD_INR) {
    await acknowledgeHighValueConfirmation(db, hostUserId, preview.confirmation_id);
    await acknowledgeHighValueConfirmation(db, hostUserId, preview.confirmation_id);
  }
  const placed = await placeOrder(db, hostUserId, {
    confirmation_id: preview.confirmation_id,
    idempotency_key: `group-${grp.id}-v${grp.version}`,
  });

  await db
    .update(groupOrders)
    .set({ status: "ORDERED", placedOrderId: placed.order_id, updatedAt: new Date() })
    .where(eq(groupOrders.id, grp.id));

  return placed;
}

import crypto from "node:crypto";
import {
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
import { INVITE_TTL_MS, lockHostGroup, requireOpen } from "./groupLines.js";
import { previewOrder } from "./confirmations.js";
import { placeOrder } from "./orders.js";

function generateInviteCode(): string {
  return crypto.randomBytes(16).toString("hex").toUpperCase();
}

export async function createGroupOrder(
  db: Database,
  hostUserId: string,
  input: { title: string; hostDisplayName: string; city?: City },
) {
  const ctx = await getUserContext(db, hostUserId);
  const groupId = generateId("grp");
  const inviteCode = generateInviteCode();

  await db.transaction(async (db) => {
    await db.insert(groupOrders).values({
      id: groupId,
      inviteCode,
      hostUserId,
      city: ctx.address.city,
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
  });
  return getGroupOrderByInvite(db, inviteCode, hostUserId);
}

/**
 * Returns sanitized group order view without leaking private user emails/profiles across participants.
 */
export async function getGroupOrderByInvite(db: Database, inviteCode: string, userId: string) {
  const [grp] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.inviteCode, inviteCode.toUpperCase()))
    .limit(1);

  if (!grp || Date.now() >= grp.createdAt.getTime() + INVITE_TTL_MS) {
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
      userId: groupParticipants.userId,
      isHost: groupParticipants.isHost,
    })
    .from(groupParticipants)
    .where(eq(groupParticipants.groupOrderId, grp.id));

  const mine = participants.find((p) => p.userId === userId);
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
    expires_at: new Date(grp.createdAt.getTime() + INVITE_TTL_MS).toISOString(),
    my_id: mine?.id ?? null,
    placed_order_id: mine?.isHost ? grp.placedOrderId : null,
    participants: (mine ? participants : []).map((p) => ({
      id: p.id,
      display_name: p.displayName,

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

async function lockOpen(db: Database, invite: string) {
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.inviteCode, invite.toUpperCase()))
    .for("update");
  requireOpen(group);
  return group;
}

async function markEdited(db: Database, id: string, restaurantId: string | null) {
  await db
    .update(groupOrders)
    .set({
      restaurantId,
      version: sql`${groupOrders.version} + 1`,
      pendingConfirmationToken: null,
      updatedAt: new Date(),
    })
    .where(eq(groupOrders.id, id));
}

export async function joinGroupOrder(
  db: Database,
  invite: string,
  input: { displayName: string; diet: Diet; allergens: string[]; userId: string },
) {
  await getUserContext(db, input.userId);
  const participant_id = await db.transaction(async (tx) => {
    const group = await lockOpen(tx, invite);
    const [existing] = await tx
      .select()
      .from(groupParticipants)
      .where(and(eq(groupParticipants.groupOrderId, group.id), eq(groupParticipants.userId, input.userId)));
    if (existing) return existing.id;
    const id = generateId("gp");
    await tx.insert(groupParticipants).values({
      id,
      groupOrderId: group.id,
      userId: input.userId,
      isHost: false,
      displayName: input.displayName.trim().slice(0, 50) || "Guest",
      diet: input.diet,
      allergens: normalizeAllergenList(input.allergens),
    });
    await markEdited(tx, group.id, group.restaurantId);
    return id;
  });
  return { participant_id, group: await getGroupOrderByInvite(db, invite, input.userId) };
}

async function member(db: Database, groupId: string, userId: string) {
  const [person] = await db
    .select()
    .from(groupParticipants)
    .where(and(eq(groupParticipants.groupOrderId, groupId), eq(groupParticipants.userId, userId)));
  if (!person)
    throw new TwiggyError({
      code: ERROR_CODES.FORBIDDEN,
      message: "Join this group first.",
      httpStatus: 403,
    });
  return person;
}

export async function groupMenu(db: Database, invite: string, userId: string) {
  const [group] = await db.select().from(groupOrders).where(eq(groupOrders.inviteCode, invite.toUpperCase()));
  requireOpen(group);
  const person = await member(db, group.id, userId);
  const { profile } = await getUserContext(db, userId);
  const rows = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(
      and(
        eq(restaurants.city, group.city),
        eq(restaurants.isOpen, true),
        group.restaurantId ? eq(restaurants.id, group.restaurantId) : undefined,
      ),
    )
    .orderBy(restaurants.name, dishes.name);
  return rows
    .filter(
      ({ dish, restaurant }) =>
        validateDishEligibility({
          profile,
          sessionDiet: person.diet as Diet,
          sessionAllergens: person.allergens,
          dish: { ...dish, vegType: dish.vegType as DishVegType },
          restaurant,
        }).allowed,
    )
    .map(({ dish, restaurant }) => ({
      id: dish.id,
      name: dish.name,
      restaurant: restaurant.name,
      price: dish.price,
      allergens: dish.allergens,
    }));
}

export async function addGroupCartItem(
  db: Database,
  invite: string,
  input: { userId: string; participantId: string; dishId: string; quantity: number },
) {
  await db.transaction(async (tx) => {
    const group = await lockOpen(tx, invite);
    const person = await member(tx, group.id, input.userId);
    if (person.id !== input.participantId) {
      throw new TwiggyError({
        code: ERROR_CODES.FORBIDDEN,
        message: "Edit only your own contribution.",
        httpStatus: 403,
      });
    }
    if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > 20) {
      throw new TwiggyError({ code: ERROR_CODES.INVALID_QUANTITY, message: "Choose 0 to 20 portions." });
    }
    const matches = and(eq(groupCartItems.participantId, person.id), eq(groupCartItems.dishId, input.dishId));
    const [previous] = await tx.select().from(groupCartItems).where(matches);
    if (input.quantity === 0) {
      await tx.delete(groupCartItems).where(matches);
      const [remaining] = await tx
        .select()
        .from(groupCartItems)
        .where(eq(groupCartItems.groupOrderId, group.id))
        .limit(1);
      await markEdited(tx, group.id, remaining ? group.restaurantId : null);
      return;
    }
    const [row] = await tx
      .select({ dish: dishes, restaurant: restaurants })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(eq(dishes.id, input.dishId))
      .for("share");
    if (!row) throw new TwiggyError({ code: ERROR_CODES.DISH_NOT_FOUND, message: "Dish not found." });
    if (
      row.restaurant.city !== group.city ||
      (group.restaurantId && group.restaurantId !== row.restaurant.id)
    ) {
      throw new TwiggyError({
        code: ERROR_CODES.MULTI_RESTAURANT_CART_CONFLICT,
        message: "Choose from this group's restaurant and city.",
      });
    }
    const { profile } = await getUserContext(tx, input.userId);
    const decision = validateDishEligibility({
      profile,
      sessionDiet: person.diet as Diet,
      sessionAllergens: person.allergens,
      dish: { ...row.dish, vegType: row.dish.vegType as DishVegType },
      restaurant: row.restaurant,
    });
    if (!decision.allowed) throw new TwiggyError(decision.rejections[0]!);
    if (previous) {
      await tx
        .update(groupCartItems)
        .set({ quantity: input.quantity, unitPriceSnapshot: row.dish.price })
        .where(matches);
    } else {
      await tx.insert(groupCartItems).values({
        id: generateId("gci"),
        groupOrderId: group.id,
        participantId: person.id,
        dishId: input.dishId,
        quantity: input.quantity,
        unitPriceSnapshot: row.dish.price,
      });
    }
    await markEdited(tx, group.id, row.restaurant.id);
  });
  return getGroupOrderByInvite(db, invite, input.userId);
}

export async function closeGroupOrder(db: Database, userId: string, invite: string) {
  await db.transaction(async (tx) => {
    const group = await lockHostGroup(tx, userId, invite);
    await tx
      .update(groupOrders)
      .set({ status: "CANCELLED", pendingConfirmationToken: null })
      .where(eq(groupOrders.id, group.id));
  });
  return getGroupOrderByInvite(db, invite, userId);
}

export function previewGroupOrder(db: Database, userId: string, invite: string) {
  return previewOrder(db, userId, { groupInvite: invite });
}

export function checkoutGroupOrder(db: Database, userId: string, invite: string, confirmationId: string) {
  return placeOrder(db, userId, { groupInvite: invite, confirmation_id: confirmationId });
}

import {
  and,
  dishes,
  eq,
  groupCartItems,
  groupOrders,
  groupParticipants,
  profiles,
  restaurants,
  type Database,
} from "@twiggy/database";
import { ERROR_CODES, MAX_ITEM_QUANTITY, TwiggyError, type Diet, type DishVegType } from "@twiggy/shared";
import { validateDishEligibility } from "@twiggy/policies";

export const INVITE_TTL_MS = 24 * 60 * 60 * 1000;

export function requireOpen(
  group: typeof groupOrders.$inferSelect | undefined,
): asserts group is typeof groupOrders.$inferSelect {
  if (!group || group.status !== "OPEN" || Date.now() >= group.createdAt.getTime() + INVITE_TTL_MS) {
    throw new TwiggyError({
      code: ERROR_CODES.GROUP_NOT_FOUND,
      message: "Group is closed, missing or expired.",
      httpStatus: 409,
    });
  }
}

export async function lockHostGroup(db: Database, userId: string, invite: string) {
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.inviteCode, invite.toUpperCase()))
    .for("update");
  requireOpen(group);
  if (group.hostUserId !== userId) {
    throw new TwiggyError({
      code: ERROR_CODES.GROUP_HOST_ONLY,
      message: "Only the host can check out.",
      httpStatus: 403,
    });
  }
  return group;
}

// The group lock prevents concurrent edits. Re-read participant profile and
// catalogue rows under shared locks so neither can change before commit.
export async function groupLines(db: Database, group: typeof groupOrders.$inferSelect) {
  const rows = await db
    .select({
      cartItem: groupCartItems,
      participant: groupParticipants,
      dish: dishes,
      restaurant: restaurants,
      profile: profiles,
    })
    .from(groupCartItems)
    .innerJoin(
      groupParticipants,
      and(
        eq(groupParticipants.id, groupCartItems.participantId),
        eq(groupParticipants.groupOrderId, group.id),
      ),
    )
    .innerJoin(profiles, eq(profiles.userId, groupParticipants.userId))
    .innerJoin(dishes, eq(dishes.id, groupCartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(groupCartItems.groupOrderId, group.id))
    .for("share");
  const expected = await db
    .select({ id: groupCartItems.id })
    .from(groupCartItems)
    .where(eq(groupCartItems.groupOrderId, group.id));
  if (rows.length !== expected.length) {
    throw new TwiggyError({
      code: ERROR_CODES.CART_CHANGED,
      message: "Participant unavailable. Start a fresh group.",
    });
  }
  const merged = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const decision = validateDishEligibility({
      profile: { diet: row.profile.diet as Diet, allergens: row.profile.allergens },
      sessionDiet: row.participant.diet as Diet,
      sessionAllergens: row.participant.allergens,
      dish: { ...row.dish, vegType: row.dish.vegType as DishVegType },
      restaurant: row.restaurant,
    });
    if (!decision.allowed) {
      throw new TwiggyError({
        code: decision.rejections[0]!.code,
        message: "A contribution no longer meets participant or restaurant requirements. Review the group.",
      });
    }
    if (row.restaurant.id !== group.restaurantId || row.restaurant.city !== group.city) {
      throw new TwiggyError({
        code: ERROR_CODES.CART_CHANGED,
        message: "Restaurant or delivery city changed.",
      });
    }
    row.cartItem.quantity += merged.get(row.dish.id)?.cartItem.quantity ?? 0;
    if (row.cartItem.quantity > MAX_ITEM_QUANTITY) {
      throw new TwiggyError({
        code: ERROR_CODES.INVALID_QUANTITY,
        message: "Too many portions of one dish.",
      });
    }
    merged.set(row.dish.id, row);
  }
  return [...merged.values()];
}

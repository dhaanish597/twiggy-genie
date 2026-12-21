import {
  dishes,
  eq,
  orderItems,
  orders,
  preferences,
  restaurants,
  type Database,
} from "@twiggy/database";

export async function updatePreferencesFromOrder(
  db: Database,
  userId: string,
  orderId: string,
): Promise<void> {
  const [ord] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!ord) return;

  const [rest] = await db
    .select({ cuisine: restaurants.cuisine })
    .from(restaurants)
    .where(eq(restaurants.id, ord.restaurantId))
    .limit(1);

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));

  const [existing] = await db
    .select()
    .from(preferences)
    .where(eq(preferences.userId, userId))
    .limit(1);

  const dishCounts: Record<string, number> = { ...(existing?.dishCounts ?? {}) };
  const cuisineCounts: Record<string, number> = { ...(existing?.cuisineCounts ?? {}) };
  const restaurantCounts: Record<string, number> = { ...(existing?.restaurantCounts ?? {}) };

  let spiceSum = 0;
  let spiceWeight = 0;
  for (const item of items) {
    dishCounts[item.dishId] = (dishCounts[item.dishId] ?? 0) + item.quantity;
    spiceSum += item.spiceLevelSnapshot * item.quantity;
    spiceWeight += item.quantity;
  }

  restaurantCounts[ord.restaurantId] = (restaurantCounts[ord.restaurantId] ?? 0) + 1;
  if (rest?.cuisine) {
    cuisineCounts[rest.cuisine] = (cuisineCounts[rest.cuisine] ?? 0) + 1;
  }

  const prevCount = existing?.totalOrdersCount ?? 0;
  const newCount = prevCount + 1;
  const typicalSpendInr = existing?.typicalSpendInr
    ? Math.round((existing.typicalSpendInr * prevCount + ord.totalInr) / newCount)
    : ord.totalInr;

  const orderSpice = spiceWeight > 0 ? spiceSum / spiceWeight : null;
  const preferredSpiceLevel =
    orderSpice !== null
      ? existing?.preferredSpiceLevel != null
        ? Number(((existing.preferredSpiceLevel * prevCount + orderSpice) / newCount).toFixed(2))
        : Number(orderSpice.toFixed(2))
      : existing?.preferredSpiceLevel ?? null;

  await db
    .insert(preferences)
    .values({
      userId,
      dishCounts,
      cuisineCounts,
      restaurantCounts,
      typicalSpendInr,
      preferredSpiceLevel,
      lastOrderId: ord.id,
      totalOrdersCount: newCount,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: preferences.userId,
      set: {
        dishCounts,
        cuisineCounts,
        restaurantCounts,
        typicalSpendInr,
        preferredSpiceLevel,
        lastOrderId: ord.id,
        totalOrdersCount: newCount,
        updatedAt: new Date(),
      },
    });
}

export async function getLearnedPreferences(db: Database, userId: string) {
  const [pref] = await db
    .select()
    .from(preferences)
    .where(eq(preferences.userId, userId))
    .limit(1);

  if (!pref) {
    return {
      total_orders: 0,
      typical_spend_inr: null,
      preferred_spice_level: null,
      top_cuisines: [],
      top_dishes: [],
      top_restaurants: [],
      last_order_id: null,
    };
  }

  const topCuisines = Object.entries(pref.cuisineCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([cuisine, count]) => ({ cuisine, count }));

  const topDishIds = Object.entries(pref.dishCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const topDishes: Array<{ dish_id: string; name: string; restaurant_id: string; count: number; price: number }> = [];
  for (const [dishId, count] of topDishIds) {
    const [d] = await db
      .select({ id: dishes.id, name: dishes.name, restaurantId: dishes.restaurantId, price: dishes.price })
      .from(dishes)
      .where(eq(dishes.id, dishId))
      .limit(1);
    if (d) {
      topDishes.push({ dish_id: d.id, name: d.name, restaurant_id: d.restaurantId, count, price: d.price });
    }
  }

  const topRestIds = Object.entries(pref.restaurantCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const topRestaurants: Array<{ restaurant_id: string; name: string; count: number }> = [];
  for (const [rId, count] of topRestIds) {
    const [r] = await db
      .select({ id: restaurants.id, name: restaurants.name })
      .from(restaurants)
      .where(eq(restaurants.id, rId))
      .limit(1);
    if (r) {
      topRestaurants.push({ restaurant_id: r.id, name: r.name, count });
    }
  }

  return {
    total_orders: pref.totalOrdersCount,
    typical_spend_inr: pref.typicalSpendInr,
    preferred_spice_level: pref.preferredSpiceLevel,
    top_cuisines: topCuisines,
    top_dishes: topDishes,
    top_restaurants: topRestaurants,
    last_order_id: pref.lastOrderId,
  };
}

export async function resetLearnedPreferences(db: Database, userId: string): Promise<void> {
  await db.delete(preferences).where(eq(preferences.userId, userId));
}

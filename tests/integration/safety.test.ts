import sourceDishes from "../../data/dishes.json";
import sourceRestaurants from "../../data/restaurants.json";
import { CITIES, DIETS, KNOWN_ALLERGENS } from "@twiggy/shared";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  createDatabase,
  dishes,
  eq,
  groupOrders,
  orders,
  restaurants,
  type Database,
} from "@twiggy/database";
import { seedCatalog } from "../../packages/database/src/seed.js";
import {
  acknowledgeHighValueConfirmation,
  addGroupCartItem,
  addToCart,
  cancelOrder,
  checkoutGroupOrder,
  clearCart,
  closeGroupOrder,
  createEvalUserWithToken,
  createGroupOrder,
  createUserAddress,
  searchRestaurants,
  getMenu,
  getGroupOrderByInvite,
  getLearnedPreferences,
  getUserContext,
  groupMenu,
  joinGroupOrder,
  listUserAddresses,
  placeOrder,
  previewGroupOrder,
  previewOrder,
  replaceCartItem,
  trackOrder,
  updateCartItem,
  updateUserProfile,
  viewCart,
} from "@twiggy/commerce";

const url = process.env.TEST_DATABASE_URL ?? "postgresql://dhaanish@localhost:5432/twiggy_genie_test";
const { db, pool } = createDatabase(url);
beforeAll(async () => {
  await seedCatalog(url);
});
afterAll(async () => {
  await pool.end();
});
const diner = async () => (await createEvalUserWithToken(db, { diet: "nonveg", city: "Bengaluru" })).userId;
const dosa = { dish_id: "D0001" };
async function basket() {
  const user = await diner();
  await addToCart(db, user, dosa);
  return user;
}
async function checkout() {
  const user = await basket();
  const { confirmation_id } = await previewOrder(db, user);
  return { user, confirmation_id };
}

it("requires a nonempty confirmation even if a caller sets a high value flag", async () => {
  await expect(
    placeOrder(db, await basket(), { confirmation_id: "", high_value_confirmed: true }),
  ).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });
});

it("cannot replace a delivery address without invalidating the quote", async () => {
  const { user, confirmation_id } = await checkout();
  await createUserAddress(db, user, {
    label: "Office",
    line1: "Test Avenue",
    city: "Bengaluru",
    isDefault: true,
  });
  await expect(placeOrder(db, user, { confirmation_id })).rejects.toMatchObject({ code: "CART_CHANGED" });
});

it("retains the original address on a city change", async () => {
  const user = await diner();
  await createUserAddress(db, user, {
    label: "Office",
    line1: "Test Avenue",
    city: "Bengaluru",
    isDefault: true,
  });
  await updateUserProfile(db, user, { city: "Mumbai" });
  expect((await getUserContext(db, user)).address.city).toBe("Mumbai");
  expect((await listUserAddresses(db, user)).some((a) => a.line1 === "Test Avenue" && !a.isDefault)).toBe(
    true,
  );
});

it("refuses delivery from another city", async () => {
  await expect(addToCart(db, await diner(), { dish_id: "D0087" })).rejects.toMatchObject({
    code: "ADDRESS_CHANGED",
  });
});

it("rejects a fresh but unknown address ID", async () => {
  await expect(previewOrder(db, await basket(), { address_id: "unknown" })).rejects.toMatchObject({
    code: "ADDRESS_CHANGED",
  });
});

it("prevents session dietary weakening on later adds", async () => {
  const user = await diner();
  await addToCart(db, user, { ...dosa, session_diet: "veg" });
  await expect(addToCart(db, user, { dish_id: "D0002", session_diet: "nonveg" })).rejects.toMatchObject({
    code: "DIET_CONFLICT",
  });
});

it("retains conversational allergens after preview", async () => {
  const user = await basket();
  await previewOrder(db, user, { session_allergens: ["groundnuts"] });
  await expect(addToCart(db, user, { dish_id: "D0010" })).rejects.toMatchObject({
    code: "ALLERGEN_CONFLICT",
  });
});

it("rejects session constraints that conflict with earlier lines and rolls back", async () => {
  const user = await diner();
  await addToCart(db, user, { dish_id: "D0010" });
  await expect(addToCart(db, user, { ...dosa, session_allergens: ["peanut"] })).rejects.toMatchObject({
    code: "ALLERGEN_CONFLICT",
  });
  expect((await viewCart(db, user)).items.map((i) => i.dish_id)).toEqual(["D0010"]);
});

it("rolls back a failed replacement and retains a valid prior preview", async () => {
  const { user, confirmation_id } = await checkout();
  await expect(
    replaceCartItem(db, user, { old_dish_id: "D0001", new_dish_id: "D9999" }),
  ).rejects.toMatchObject({ code: "DISH_NOT_FOUND" });
  expect((await placeOrder(db, user, { confirmation_id })).total_inr).toBe(343);
});

it.each(["add", "update", "replace"] as const)("retains a ₹350 cap during %s", async (mode) => {
  const user = await diner();
  await addToCart(db, user, { ...dosa, max_budget_inr: 350 });
  const action =
    mode === "add"
      ? addToCart(db, user, dosa)
      : mode === "update"
        ? updateCartItem(db, user, { ...dosa, quantity: 2, max_budget_inr: 5000 })
        : replaceCartItem(db, user, { old_dish_id: "D0001", new_dish_id: "D0005", quantity: 2 });
  await expect(action).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
  expect((await viewCart(db, user)).total_inr).toBe(343);
});

it("clears session-only restrictions on explicit reset", async () => {
  const user = await diner();
  await addToCart(db, user, { ...dosa, max_budget_inr: 350, session_diet: "veg" });
  await clearCart(db, user);
  expect((await addToCart(db, user, { dish_id: "D0002", quantity: 2 })).total_inr).toBe(572);
});

it("serializes additions to a newly created cart", async () => {
  const user = await diner();
  await Promise.all(Array.from({ length: 6 }, () => addToCart(db, user, dosa)));
  expect((await viewCart(db, user)).item_count).toBe(6);
});

it("serializes concurrent restaurant selection", async () => {
  const user = await diner();
  const attempts = await Promise.allSettled([
    addToCart(db, user, dosa),
    addToCart(db, user, { dish_id: "D2114" }),
  ]);
  expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
  expect((await viewCart(db, user)).item_count).toBe(1);
});

it("idempotent retries return one order and increment learned counts only once", async () => {
  const { user, confirmation_id } = await checkout();
  const responses = await Promise.all(
    Array.from({ length: 5 }, () => placeOrder(db, user, { confirmation_id, idempotency_key: "retry" })),
  );
  expect(new Set(responses.map((r) => r.order_id)).size).toBe(1);
  expect(responses.filter((r) => r.idempotent_replay)).toHaveLength(4);
  expect((await getLearnedPreferences(db, user)).total_orders).toBe(1);
});

it("rejects a key reused for a different confirmation", async () => {
  const { user, confirmation_id } = await checkout();
  await placeOrder(db, user, { confirmation_id, idempotency_key: "retry" });
  await addToCart(db, user, dosa);
  const next = await previewOrder(db, user);
  await expect(
    placeOrder(db, user, { confirmation_id: next.confirmation_id, idempotency_key: "retry" }),
  ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
});

// Catalogue edits live inside a transaction that is deliberately rolled back.
async function temporary(change: (tx: Database) => Promise<void>) {
  const rollback = new Error("rollback catalogue fixture");
  try {
    await db.transaction(async (tx) => {
      await change(tx);
      throw rollback;
    });
  } catch (err) {
    if (err !== rollback) throw err;
  }
}

it("rechecks restaurant closure at checkout", async () => {
  const { user, confirmation_id } = await checkout();
  await temporary(async (tx) => {
    await tx.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, "R001"));
    await expect(placeOrder(tx, user, { confirmation_id })).rejects.toMatchObject({
      code: "RESTAURANT_CLOSED",
    });
  });
});

it("rejects offsetting price changes even when the total matches", async () => {
  const user = await basket();
  await addToCart(db, user, { dish_id: "D0005" });
  const { confirmation_id } = await previewOrder(db, user);
  await temporary(async (tx) => {
    await tx.update(dishes).set({ price: 342 }).where(eq(dishes.id, "D0001"));
    await tx.update(dishes).set({ price: 287 }).where(eq(dishes.id, "D0005"));
    await expect(placeOrder(tx, user, { confirmation_id })).rejects.toMatchObject({ code: "CART_CHANGED" });
  });
});

it("preserves exactly one lifecycle event per stage during parallel catch-up", async () => {
  const { user, confirmation_id } = await checkout();
  const { order_id } = await placeOrder(db, user, { confirmation_id });
  await db
    .update(orders)
    .set({ placedAt: new Date(Date.now() - 120000), stepIntervalMs: 1000 })
    .where(eq(orders.id, order_id));
  await Promise.all(Array.from({ length: 5 }, () => trackOrder(db, user, order_id)));
  expect((await trackOrder(db, user, order_id)).events.map((e) => e.status).sort()).toEqual([
    "ACCEPTED",
    "DELIVERED",
    "OUT_FOR_DELIVERY",
    "PLACED",
    "PREPARING",
  ]);
  await expect(cancelOrder(db, user, order_id)).rejects.toMatchObject({ code: "ORDER_NOT_CANCELLABLE" });
});

it("concurrent cancellations yield one cancellation event", async () => {
  const { user, confirmation_id } = await checkout();
  const { order_id } = await placeOrder(db, user, { confirmation_id });
  await Promise.allSettled([cancelOrder(db, user, order_id), cancelOrder(db, user, order_id)]);
  expect((await trackOrder(db, user, order_id)).events.filter((e) => e.status === "CANCELLED")).toHaveLength(
    1,
  );
});

async function party() {
  const host = await diner(),
    guest = await diner();
  const group = await createGroupOrder(db, host, { title: "Lunch", hostDisplayName: "H" });
  const invite = group.invite_code;
  const { participant_id } = await joinGroupOrder(db, invite, {
    displayName: "G",
    userId: guest,
    diet: "veg",
    allergens: ["peanut"],
  });
  const item = { userId: guest, participantId: participant_id, dishId: "D0001", quantity: 1 };
  await addGroupCartItem(db, invite, item);
  return { host, guest, invite, item };
}
it("rejects edits to another participant's items", async () => {
  const { host, invite, item } = await party();
  await expect(addGroupCartItem(db, invite, { ...item, userId: host, quantity: 0 })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
});
it("hides participant restrictions and account identifiers", async () => {
  const { host, invite } = await party();
  const group = await getGroupOrderByInvite(db, invite, host);
  for (const person of group.participants) {
    for (const field of ["diet", "allergens", "userId", "email"]) expect(person).not.toHaveProperty(field);
  }
  expect((await getGroupOrderByInvite(db, invite, await diner())).participants).toHaveLength(0);
});
it("excludes incompatible choices from the participant menu", async () => {
  const { guest, invite } = await party();
  const menu = await groupMenu(db, invite, guest);
  expect(menu.some((item) => item.id === "D0001")).toBe(true);
  expect(menu.some((item) => ["D0010", "D0002"].includes(item.id))).toBe(false);
});
it("invalidates an existing group preview when a participant changes quantity", async () => {
  const { host, invite, item } = await party();
  const preview = await previewGroupOrder(db, host, invite);
  await addGroupCartItem(db, invite, { ...item, quantity: 2 });
  await expect(checkoutGroupOrder(db, host, invite, preview.confirmation_id)).rejects.toMatchObject({
    code: "CART_CHANGED",
  });
});
it("rejects group previews on the private checkout path", async () => {
  const { host, invite } = await party();
  const { confirmation_id } = await previewGroupOrder(db, host, invite);
  await expect(placeOrder(db, host, { confirmation_id })).rejects.toMatchObject({ code: "CART_CHANGED" });
});
it("enforces guest profile changes even after group preview", async () => {
  const { host, guest, invite, item } = await party();
  await addGroupCartItem(db, invite, { ...item, dishId: "D0003" });
  const preview = await previewGroupOrder(db, host, invite);
  await updateUserProfile(db, guest, { allergens: ["gluten"] });
  await expect(checkoutGroupOrder(db, host, invite, preview.confirmation_id)).rejects.toMatchObject({
    code: "ALLERGEN_CONFLICT",
  });
});
it("requires two high-value approvals on group checkout while preserving the host cart", async () => {
  const { host, invite, item } = await party();
  await addToCart(db, host, { dish_id: "D2114" });
  await addGroupCartItem(db, invite, { ...item, quantity: 6 });
  const { confirmation_id } = await previewGroupOrder(db, host, invite);
  for (let step = 0; step < 2; step++) {
    await expect(checkoutGroupOrder(db, host, invite, confirmation_id)).rejects.toMatchObject({
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
    });
    await acknowledgeHighValueConfirmation(db, host, confirmation_id);
  }
  expect((await checkoutGroupOrder(db, host, invite, confirmation_id)).total_inr).toBe(2058);
  expect((await viewCart(db, host)).items[0]?.dish_id).toBe("D2114");
});
it("rejects changes to a closed group", async () => {
  const { host, invite, item } = await party();
  await closeGroupOrder(db, host, invite);
  await expect(addGroupCartItem(db, invite, item)).rejects.toMatchObject({ code: "GROUP_NOT_FOUND" });
});
it("expires day-old invitations", async () => {
  const { guest, invite } = await party();
  await db
    .update(groupOrders)
    .set({ createdAt: new Date(Date.now() - 86401000) })
    .where(eq(groupOrders.inviteCode, invite));
  await expect(getGroupOrderByInvite(db, invite, guest)).rejects.toMatchObject({ code: "GROUP_NOT_FOUND" });
});

// Independent oracle uses the original JSON rather than reusing the policy functions.
const byId = new Map(sourceRestaurants.map((row) => [row.id, row]));
for (const city of CITIES) {
  it.each(DIETS)(city + " %s catalogue eligibility and cart parity", async (diet) => {
    const { userId } = await createEvalUserWithToken(db, { city, diet, allergens: ["peanut"] });
    const expected = sourceDishes.filter((dish) => {
      const restaurant = byId.get(dish.restaurant_id)!;
      if (restaurant.city !== city || !restaurant.is_open || dish.price > 350) return false;
      if (dish.allergens.includes("peanut") || dish.allergens.includes("egg")) return false;
      if (diet === "nonveg") return true;
      if (diet === "eggetarian") return dish.veg_type !== "nonveg";
      return dish.veg_type === "veg" && (diet !== "jain" || dish.jain_friendly);
    });
    const result = await searchRestaurants(db, userId, {
      max_price: 350,
      exclude_allergens: ["egg"],
      limit: 50,
    });
    expect(result.filter_summary.eligibleDishesRemaining).toBe(expected.length);
    expect(result.total_restaurants).toBe(new Set(expected.map((d) => d.restaurant_id)).size);
    for (const recommendation of result.top_dishes) {
      expect(expected.find((d) => d.id === recommendation.id)?.price).toBe(recommendation.price);
      expect(recommendation.why_reasons?.length).toBeGreaterThan(0);
    }
    const top = result.top_dishes[0]!;
    const cart = await addToCart(db, userId, {
      dish_id: top.id,
      session_allergens: ["egg"],
      max_budget_inr: 350,
    });
    expect(cart.total_inr).toBe(top.price);
    expect(cart.eta_minutes).toBe(top.eta_minutes);
  });
}
it.each(KNOWN_ALLERGENS)("blocks a real dish listing %s in menu and basket", async (allergen) => {
  const dish = sourceDishes.find(
    (d) => d.allergens.includes(allergen) && byId.get(d.restaurant_id)?.is_open,
  )!;
  const { userId } = await createEvalUserWithToken(db, {
    city: byId.get(dish.restaurant_id)?.city,
    diet: "nonveg",
    allergens: [allergen],
  });
  const menu = await getMenu(db, userId, { restaurant_id: dish.restaurant_id });
  expect(menu.dishes.find((d) => d.id === dish.id)?.eligible).toBe(false);
  await expect(addToCart(db, userId, { dish_id: dish.id })).rejects.toMatchObject({
    code: "ALLERGEN_CONFLICT",
  });
});
it.each(sourceRestaurants.filter((r) => !r.is_open).map((r) => r.id))(
  "rejects closed restaurant %s even on direct item request",
  async (id) => {
    const { userId } = await createEvalUserWithToken(db, { city: byId.get(id)?.city, diet: "nonveg" });
    const menu = await getMenu(db, userId, { restaurant_id: id });
    expect(menu.eligible_count).toBe(0);
    expect(menu.dishes.length).toBe(25);
    await expect(addToCart(db, userId, { dish_id: menu.dishes[0]!.id })).rejects.toMatchObject({
      code: "RESTAURANT_CLOSED",
    });
  },
);

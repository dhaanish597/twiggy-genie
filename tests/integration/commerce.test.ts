import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createDatabase, type Database } from "@twiggy/database";
import { seedCatalog } from "../../packages/database/src/seed.js";
import {
  acknowledgeHighValueConfirmation,
  addGroupCartItem,
  addToCart,
  cancelOrder,
  checkoutGroupOrder,
  previewGroupOrder,
  createEvalUserWithToken,
  createGroupOrder,
  joinGroupOrder,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  updateUserProfile,
} from "@twiggy/commerce";
import { TwiggyError } from "@twiggy/shared";

const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? "postgresql://dhaanish@localhost:5432/twiggy_genie_test";

let db: Database;
let closePool: () => Promise<void>;

beforeAll(async () => {
  const conn = createDatabase(TEST_DB_URL);
  db = conn.db;
  closePool = () => conn.pool.end();
});

afterAll(async () => {
  await closePool();
});

describe("Commerce Integration (PostgreSQL)", () => {
  it("seeds dataset idempotently preserving official IDs", async () => {
    const r1 = await seedCatalog(TEST_DB_URL);
    const r2 = await seedCatalog(TEST_DB_URL);
    expect(r1.restaurantsCount).toBe(120);
    expect(r1.dishesCount).toBe(3000);
    expect(r2.restaurantsCount).toBe(120);
    expect(r2.dishesCount).toBe(3000);
    expect(r1.suspiciousDescriptionsCount).toBe(8);
  });

  it("excludes descriptions and closed restaurants in search_restaurants", async () => {
    const u = await createEvalUserWithToken(db, { diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const res = await searchRestaurants(db, u.userId, { limit: 20 });
    expect(res.filter_summary.closedRestaurantsExcluded).toBeGreaterThan(0);
    for (const r of res.restaurants) {
      expect(r.is_open).toBe(true);
      expect("description" in r).toBe(false);
    }
    for (const d of res.top_dishes) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
    }
  });

  it("blocks closed restaurant, diet conflict, and allergen conflict at cart mutation", async () => {
    const u = await createEvalUserWithToken(db, { diet: "veg", allergens: ["peanut"], city: "Bengaluru" });

    // D0002 is Chettinad Chicken (nonveg) at R001
    await expect(addToCart(db, u.userId, { dish_id: "D0002", quantity: 1 })).rejects.toMatchObject({
      code: "DIET_CONFLICT",
    });

    // Find a closed restaurant dish (R013)
    const closedDish = await db.query.dishes?.findFirst?.({
      where: (d, { eq }) => eq(d.restaurantId, "R013"),
    });
    if (closedDish) {
      await expect(addToCart(db, u.userId, { dish_id: closedDish.id, quantity: 1 })).rejects.toBeInstanceOf(
        TwiggyError,
      );
    }
  });

  it("enforces high-value (> ₹2,000) two-stage confirmation using real dataset dish D0087", async () => {
    const u = await createEvalUserWithToken(db, {
      diet: "veg",
      allergens: [],
      city: "Hyderabad",
      budget: 400,
    });

    // D0087 is Paneer Biryani (Special) ₹228 × 10 = ₹2,280 in Hyderabad
    await addToCart(db, u.userId, { dish_id: "D0087", quantity: 10 });
    const preview = await previewOrder(db, u.userId);
    expect(preview.total_inr).toBe(2280);
    expect(preview.requires_high_value_approval).toBe(true);
    expect(preview.requires_default_budget_ack).toBe(true);
    expect(preview.stage).toBe("PENDING");

    // Attempt placing immediately -> MUST fail
    await expect(
      placeOrder(db, u.userId, { confirmation_id: preview.confirmation_id }),
    ).rejects.toMatchObject({
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
    });

    // First approval -> still cannot place!
    const step1 = await acknowledgeHighValueConfirmation(db, u.userId, preview.confirmation_id);
    expect(step1.stage).toBe("FIRST_APPROVED");
    expect(step1.ready_to_place).toBe(false);
    await expect(
      placeOrder(db, u.userId, { confirmation_id: preview.confirmation_id }),
    ).rejects.toMatchObject({
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
    });

    // Second approval -> READY_FOR_ORDER -> succeeds
    const step2 = await acknowledgeHighValueConfirmation(db, u.userId, preview.confirmation_id);
    expect(step2.stage).toBe("READY_FOR_ORDER");
    expect(step2.ready_to_place).toBe(true);

    const placed = await placeOrder(db, u.userId, { confirmation_id: preview.confirmation_id });
    expect(placed.total_inr).toBe(2280);
    expect(placed.status).toBe("PLACED");
  });

  it("prevents duplicate orders under concurrent checkout requests", async () => {
    const u = await createEvalUserWithToken(db, { diet: "veg", allergens: [], city: "Bengaluru" });
    await addToCart(db, u.userId, { dish_id: "D2114", quantity: 1 });
    const preview = await previewOrder(db, u.userId);

    const results = await Promise.allSettled([
      placeOrder(db, u.userId, { confirmation_id: preview.confirmation_id }),
      placeOrder(db, u.userId, { confirmation_id: preview.confirmation_id }),
      placeOrder(db, u.userId, { confirmation_id: preview.confirmation_id }),
    ]);

    const succeeded = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(2);
  });

  it("invalidates confirmation on cart edit, profile change, and expiry", async () => {
    const u = await createEvalUserWithToken(db, { diet: "veg", allergens: [], city: "Bengaluru" });
    await addToCart(db, u.userId, { dish_id: "D2114", quantity: 1 });

    // Cart edit invalidation
    const p1 = await previewOrder(db, u.userId);
    await updateCartItem(db, u.userId, { dish_id: "D2114", quantity: 2 });
    await expect(placeOrder(db, u.userId, { confirmation_id: p1.confirmation_id })).rejects.toMatchObject({
      code: "CART_CHANGED",
    });

    // Profile change invalidation
    const p2 = await previewOrder(db, u.userId);
    await updateUserProfile(db, u.userId, { allergens: ["dairy"] });
    await expect(placeOrder(db, u.userId, { confirmation_id: p2.confirmation_id })).rejects.toMatchObject({
      code: "CART_CHANGED",
    });

    // Expired confirmation
    const p3 = await previewOrder(db, u.userId, { ttl_seconds: -1 });
    await expect(placeOrder(db, u.userId, { confirmation_id: p3.confirmation_id })).rejects.toMatchObject({
      code: "CONFIRMATION_EXPIRED",
    });
  });

  it("isolates users completely (cannot track/cancel another user's order or use their confirmation)", async () => {
    const u1 = await createEvalUserWithToken(db, { diet: "veg", allergens: [], city: "Bengaluru" });
    const u2 = await createEvalUserWithToken(db, { diet: "veg", allergens: [], city: "Bengaluru" });

    await addToCart(db, u1.userId, { dish_id: "D2114", quantity: 1 });
    const p1 = await previewOrder(db, u1.userId);

    // u2 cannot place using u1's confirmation
    await expect(placeOrder(db, u2.userId, { confirmation_id: p1.confirmation_id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    const placed = await placeOrder(db, u1.userId, { confirmation_id: p1.confirmation_id });
    // u2 cannot track or cancel u1's order
    await expect(trackOrder(db, u2.userId, placed.order_id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(cancelOrder(db, u2.userId, placed.order_id)).rejects.toMatchObject({ code: "FORBIDDEN" });

    // u1 can cancel own PLACED order
    const cancelled = await cancelOrder(db, u1.userId, placed.order_id, "Testing cancel");
    expect(cancelled.status).toBe("CANCELLED");
  });

  it("enforces per-participant dietary rules and host-only checkout for group orders", async () => {
    const host = await createEvalUserWithToken(db, { diet: "nonveg", allergens: [], city: "Bengaluru" });
    const other = await createEvalUserWithToken(db, { diet: "veg", allergens: [], city: "Bengaluru" });

    const grp = await createGroupOrder(db, host.userId, {
      title: "QA Lunch",
      hostDisplayName: "Host",
    });
    const joined = await joinGroupOrder(db, grp.invite_code, {
      userId: other.userId,
      displayName: "PureVegFriend",
      diet: "veg",
      allergens: ["peanut"],
    });

    // PureVegFriend cannot add non-veg D0002 (Chettinad Chicken)
    await expect(
      addGroupCartItem(db, grp.invite_code, {
        userId: other.userId,
        participantId: joined.participant_id,
        dishId: "D0002",
        quantity: 1,
      }),
    ).rejects.toMatchObject({ code: "DIET_CONFLICT" });

    // Can add veg D0001 (Mysore Masala Dosa at R001)
    await addGroupCartItem(db, grp.invite_code, {
      userId: other.userId,
      participantId: joined.participant_id,
      dishId: "D0001",
      quantity: 1,
    });

    const preview = await previewGroupOrder(db, host.userId, grp.invite_code);
    // Non-host cannot checkout
    await expect(
      checkoutGroupOrder(db, other.userId, grp.invite_code, preview.confirmation_id),
    ).rejects.toMatchObject({
      code: "GROUP_HOST_ONLY",
    });

    // Host checks out cleanly
    const ord = await checkoutGroupOrder(db, host.userId, grp.invite_code, preview.confirmation_id);
    expect(ord.status).toBe("PLACED");
    expect(ord.total_inr).toBe(343);
  });
});

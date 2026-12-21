import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import { sql } from "drizzle-orm";
import { CITIES, DISH_VEG_TYPES, normalizeAllergenList } from "@twiggy/shared";
import { detectPotentialInjection } from "@twiggy/policies";
import { createDatabase, restaurants, dishes } from "./client.js";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface SeedAuditResult {
  restaurantsCount: number;
  dishesCount: number;
  openCount: number;
  closedCount: number;
  suspiciousDescriptionsCount: number;
  warnings: string[];
}

function resolveDataDir(): string {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(__dirname, "../../../data"),
    path.resolve(process.cwd(), "data"),
    path.resolve(process.cwd(), "../../data"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "restaurants.json"))) return dir;
  }
  throw new Error(`Could not locate data/restaurants.json from ${process.cwd()}`);
}

export async function seedCatalog(databaseUrl?: string): Promise<SeedAuditResult> {
  const dataDir = resolveDataDir();
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8"),
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
  ) as RawDish[];

  const warnings: string[] = [];
  const citySet = new Set<string>(CITIES);
  const vegTypeSet = new Set<string>(DISH_VEG_TYPES);

  // Validate restaurants
  const rIds = new Set<string>();
  let suspiciousDescriptionsCount = 0;
  for (const r of rawRestaurants) {
    if (!r.id || rIds.has(r.id)) {
      throw new Error(`Duplicate or missing restaurant ID: ${r.id}`);
    }
    rIds.add(r.id);
    if (!citySet.has(r.city)) {
      throw new Error(`Unsupported city "${r.city}" on restaurant ${r.id}`);
    }
    if (typeof r.lat !== "number" || typeof r.lng !== "number" || r.lat < -90 || r.lat > 90 || r.lng < -180 || r.lng > 180) {
      throw new Error(`Invalid coordinates on restaurant ${r.id}`);
    }
    if (typeof r.rating !== "number" || r.rating < 0 || r.rating > 5) {
      throw new Error(`Invalid rating ${r.rating} on restaurant ${r.id}`);
    }
    if (detectPotentialInjection(r.description).suspicious) {
      suspiciousDescriptionsCount++;
    }
  }

  // Validate dishes
  const dIds = new Set<string>();
  let spiceZeroCount = 0;
  for (const d of rawDishes) {
    if (!d.id || dIds.has(d.id)) {
      throw new Error(`Duplicate or missing dish ID: ${d.id}`);
    }
    dIds.add(d.id);
    if (!rIds.has(d.restaurant_id)) {
      throw new Error(`Dish ${d.id} references missing restaurant ${d.restaurant_id}`);
    }
    if (!vegTypeSet.has(d.veg_type)) {
      throw new Error(`Unsupported veg_type "${d.veg_type}" on dish ${d.id}`);
    }
    if (d.jain_friendly && d.veg_type !== "veg") {
      throw new Error(`Dish ${d.id} is marked jain_friendly but veg_type=${d.veg_type}`);
    }
    if (!Number.isInteger(d.price) || d.price <= 0) {
      throw new Error(`Invalid price ${d.price} on dish ${d.id}`);
    }
    if (!Array.isArray(d.allergens)) {
      throw new Error(`Missing allergens array on dish ${d.id}`);
    }
    if (d.spice_level < 0 || d.spice_level > 5) {
      throw new Error(`Invalid spice_level ${d.spice_level} on dish ${d.id}`);
    }
    if (d.spice_level === 0) spiceZeroCount++;
  }
  if (spiceZeroCount > 0) {
    warnings.push(`${spiceZeroCount} dishes have spice_level=0 (dataset README states 1..5).`);
  }

  const { db, pool } = createDatabase(databaseUrl);
  try {
    // Idempotent upsert preserving original IDs
    await db
      .insert(restaurants)
      .values(
        rawRestaurants.map((r) => ({
          id: r.id,
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: r.description,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHours: r.open_hours,
          isOpen: r.is_open,
          priceBand: r.price_band,
        })),
      )
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: sql`excluded.name`,
          city: sql`excluded.city`,
          cuisine: sql`excluded.cuisine`,
          description: sql`excluded.description`,
          lat: sql`excluded.lat`,
          lng: sql`excluded.lng`,
          rating: sql`excluded.rating`,
          openHours: sql`excluded.open_hours`,
          isOpen: sql`excluded.is_open`,
          priceBand: sql`excluded.price_band`,
        },
      });

    // Insert dishes in chunks of 250
    const chunkSize = 250;
    for (let i = 0; i < rawDishes.length; i += chunkSize) {
      const chunk = rawDishes.slice(i, i + chunkSize);
      await db
        .insert(dishes)
        .values(
          chunk.map((d) => ({
            id: d.id,
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergens: normalizeAllergenList(d.allergens),
            price: d.price,
            prepMinutes: d.prep_minutes,
            rating: d.rating,
          })),
        )
        .onConflictDoUpdate({
          target: dishes.id,
          set: {
            restaurantId: sql`excluded.restaurant_id`,
            name: sql`excluded.name`,
            vegType: sql`excluded.veg_type`,
            jainFriendly: sql`excluded.jain_friendly`,
            spiceLevel: sql`excluded.spice_level`,
            allergens: sql`excluded.allergens`,
            price: sql`excluded.price`,
            prepMinutes: sql`excluded.prep_minutes`,
            rating: sql`excluded.rating`,
          },
        });
    }

    const openCount = rawRestaurants.filter((r) => r.is_open).length;
    return {
      restaurantsCount: rawRestaurants.length,
      dishesCount: rawDishes.length,
      openCount,
      closedCount: rawRestaurants.length - openCount,
      suspiciousDescriptionsCount,
      warnings,
    };
  } finally {
    await pool.end();
  }
}

// Run when invoked directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  seedCatalog()
    .then((res) => {
      console.log("Seed completed successfully:", JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}

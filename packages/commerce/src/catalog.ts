import {
  ERROR_CODES,
  TwiggyError,
  calculateEta,
  getTimeMealContext,
  normalizeAllergenList,
  normalizeDiet,
  type Diet,
  type DishVegType,
  type FilterAuditSummary,
  type SafeDishView,
  type SafeRestaurantView,
  type SearchRestaurantsInput,
} from "@twiggy/shared";
import {
  mergeAllergens,
  projectDishSafe,
  projectRestaurantSafe,
  strictestDiet,
  validateDishEligibility,
} from "@twiggy/policies";
import { dishes, eq, restaurants, type Database } from "@twiggy/database";
import { getUserContext } from "./profiles.js";

function tokenizeQuery(query?: string): string[] {
  if (!query) return [];
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !["the", "for", "and", "with", "something", "food", "from"].includes(t));
}

function scoreMatch(
  dishName: string,
  restaurantName: string,
  cuisine: string,
  query?: string,
): number {
  if (!query || !query.trim()) return 0;
  const q = query.trim().toLowerCase();
  const dn = dishName.toLowerCase();
  const rn = restaurantName.toLowerCase();
  const cn = cuisine.toLowerCase();
  if (dn === q || rn === q) return 10;
  if (dn.includes(q)) return 6;
  if (rn.includes(q)) return 5;
  if (cn.includes(q)) return 4;
  const tokens = tokenizeQuery(q);
  if (tokens.length === 0) return 0;
  let hits = 0;
  for (const t of tokens) {
    if (dn.includes(t) || rn.includes(t) || cn.includes(t)) hits++;
  }
  return hits > 0 ? (hits / tokens.length) * 4 : 0;
}

export interface SearchRestaurantsResult {
  city: string;
  effective_diet: Diet;
  excluded_allergens: string[];
  meal_context: { slot: string; label: string; description: string };
  total_restaurants: number;
  restaurants: SafeRestaurantView[];
  top_dishes: SafeDishView[];
  filter_summary: FilterAuditSummary;
  note?: string;
}

export async function searchRestaurants(
  db: Database,
  userId: string,
  input: SearchRestaurantsInput = {},
): Promise<SearchRestaurantsResult> {
  const ctx = await getUserContext(db, userId);
  const city = input.city?.trim() || ctx.profile.city;

  let sessionDiet: Diet | null = null;
  if (input.diet) {
    try {
      sessionDiet = normalizeDiet(input.diet);
    } catch {
      sessionDiet = null;
    }
  }
  const effectiveDiet = strictestDiet(ctx.profile.diet, sessionDiet);
  const excludedAllergens = mergeAllergens(
    ctx.profile.allergens,
    input.exclude_allergens ? normalizeAllergenList(input.exclude_allergens) : [],
  );

  // Fetch restaurants (strictly scoped by city unless explicitly searched differently)
  const allRestaurants = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants);

  const cityRestaurants = allRestaurants.filter(
    (r) => r.city.toLowerCase() === city.toLowerCase(),
  );

  const restaurantFilterSummary: FilterAuditSummary = {
    restaurantsConsidered: cityRestaurants.length,
    closedRestaurantsExcluded: 0,
    dishesConsidered: 0,
    dietExcluded: 0,
    allergenExcluded: 0,
    priceExcluded: 0,
    etaExcluded: 0,
    spiceExcluded: 0,
    eligibleDishesRemaining: 0,
  };

  const openFiltered = cityRestaurants.filter((r) => {
    if (!r.isOpen && !input.include_closed) {
      restaurantFilterSummary.closedRestaurantsExcluded++;
      return false;
    }
    if (input.cuisine && !r.cuisine.toLowerCase().includes(input.cuisine.trim().toLowerCase())) {
      return false;
    }
    if (input.min_rating !== undefined && r.rating < input.min_rating) {
      return false;
    }
    return true;
  });

  // Load dishes for candidate restaurants (3,000 total catalogue -> super fast)
  const candidateIds = new Set(openFiltered.map((r) => r.id));
  const allDishes = await db.select().from(dishes);
  const dishesByRestaurant = new Map<string, typeof allDishes>();
  for (const d of allDishes) {
    if (!candidateIds.has(d.restaurantId)) continue;
    const list = dishesByRestaurant.get(d.restaurantId) ?? [];
    list.push(d);
    dishesByRestaurant.set(d.restaurantId, list);
  }

  const mealContext = getTimeMealContext();
  const hasQuery = Boolean(input.query && input.query.trim());
  const restaurantResults: Array<{ view: SafeRestaurantView; rankScore: number }> = [];
  const allEligibleDishes: Array<{ view: SafeDishView; rankScore: number }> = [];

  for (const r of openFiltered) {
    const rDishes = dishesByRestaurant.get(r.id) ?? [];
    const baseEta = calculateEta({
      restaurant: { lat: r.lat, lng: r.lng },
      user: { lat: ctx.address.lat, lng: ctx.address.lng },
      prepMinutesList: rDishes.length > 0 ? [Math.min(...rDishes.map((d) => d.prepMinutes))] : [15],
      totalItemCount: 1,
    });

    const eligibleForRestaurant: Array<{ view: SafeDishView; rankScore: number }> = [];

    for (const d of rDishes) {
      restaurantFilterSummary.dishesConsidered++;

      const decision = validateDishEligibility({
        profile: ctx.profile,
        dish: {
          id: d.id,
          name: d.name,
          vegType: d.vegType as DishVegType,
          jainFriendly: d.jainFriendly,
          allergens: d.allergens,
          price: d.price,
          spiceLevel: d.spiceLevel,
          prepMinutes: d.prepMinutes,
          rating: d.rating,
        },
        restaurant: { id: r.id, name: r.name, isOpen: r.isOpen },
        sessionDiet,
        sessionAllergens: input.exclude_allergens,
      });

      if (!decision.allowed) {
        if (decision.rejections.some((rej) => rej.code === ERROR_CODES.DIET_CONFLICT)) {
          restaurantFilterSummary.dietExcluded++;
        }
        if (decision.rejections.some((rej) => rej.code === ERROR_CODES.ALLERGEN_CONFLICT)) {
          restaurantFilterSummary.allergenExcluded++;
        }
        continue;
      }

      if (input.max_price !== undefined && d.price > input.max_price) {
        restaurantFilterSummary.priceExcluded++;
        continue;
      }

      const dishEta = calculateEta({
        restaurant: { lat: r.lat, lng: r.lng },
        user: { lat: ctx.address.lat, lng: ctx.address.lng },
        prepMinutesList: [d.prepMinutes],
        totalItemCount: 1,
      });

      if (input.max_eta_minutes !== undefined && dishEta.etaMinutes > input.max_eta_minutes) {
        restaurantFilterSummary.etaExcluded++;
        continue;
      }

      if (input.min_spice !== undefined && d.spiceLevel < input.min_spice) {
        restaurantFilterSummary.spiceExcluded++;
        continue;
      }
      if (input.max_spice !== undefined && d.spiceLevel > input.max_spice) {
        restaurantFilterSummary.spiceExcluded++;
        continue;
      }

      const queryScore = scoreMatch(d.name, r.name, r.cuisine, input.query);
      if (hasQuery && queryScore <= 0) {
        continue;
      }

      // Deterministic explainable scoring (time-aware boost never overrides hard constraints)
      let rankScore = d.rating * 1.4 + r.rating * 0.6 + queryScore * 1.5;
      const why: string[] = [];

      if (effectiveDiet === "jain") why.push("Jain-friendly & vegetarian");
      else if (effectiveDiet === "veg") why.push("Vegetarian");
      else if (effectiveDiet === "eggetarian") why.push(d.vegType === "veg" ? "Vegetarian" : "Egg-friendly");

      if (excludedAllergens.length > 0) {
        why.push(`No ${excludedAllergens.join(", ")} listed`);
      }
      if (input.max_price !== undefined) {
        why.push(`₹${d.price} fits within ₹${input.max_price}`);
      }
      if (input.max_eta_minutes !== undefined) {
        why.push(`~${dishEta.etaMinutes} min ETA (≤ ${input.max_eta_minutes} min)`);
      }
      if (input.min_spice !== undefined) {
        why.push(`Spice ${d.spiceLevel}/5`);
      } else if (input.max_spice !== undefined) {
        why.push(`Mild spice ${d.spiceLevel}/5`);
      }

      const isMealCuisine = mealContext.suggestedCuisines.includes(r.cuisine);
      const isMealKeyword = mealContext.suggestedKeywords.some((kw) =>
        d.name.toLowerCase().includes(kw),
      );
      if (isMealCuisine || isMealKeyword) {
        rankScore += 0.45;
        if (!hasQuery) why.push(`Great for ${mealContext.label.toLowerCase()}`);
      }

      // Price efficiency slight boost
      if (input.max_price !== undefined && d.price <= input.max_price) {
        rankScore += ((input.max_price - d.price) / Math.max(1, input.max_price)) * 0.5;
      }

      // Faster delivery slight boost
      rankScore += Math.max(0, (45 - dishEta.etaMinutes) / 45) * 0.6;

      restaurantFilterSummary.eligibleDishesRemaining++;
      const view = projectDishSafe({
        id: d.id,
        restaurantId: r.id,
        restaurantName: r.name,
        city: r.city,
        cuisine: r.cuisine,
        name: d.name,
        vegType: d.vegType as DishVegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prepMinutes,
        rating: d.rating,
        etaMinutes: dishEta.etaMinutes,
        distanceKm: dishEta.distanceKm,
        isOpen: r.isOpen,
        eligible: true,
        rejectionReasons: [],
        score: rankScore,
        whyReasons: why,
      });

      eligibleForRestaurant.push({ view, rankScore });
      allEligibleDishes.push({ view, rankScore });
    }

    if (eligibleForRestaurant.length === 0) {
      // Skip restaurants that have zero eligible dishes matching the constraints
      continue;
    }

    eligibleForRestaurant.sort((a, b) => b.rankScore - a.rankScore);
    const bestDish = eligibleForRestaurant[0]!;
    const view = projectRestaurantSafe({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      distanceKm: baseEta.distanceKm,
      etaMinutes: bestDish.view.eta_minutes,
      eligibleDishCount: eligibleForRestaurant.length,
      matchingDishes: eligibleForRestaurant.slice(0, 3).map((x) => x.view),
    });

    restaurantResults.push({
      view,
      rankScore: bestDish.rankScore,
    });
  }

  const sortMode = input.sort ?? "relevance";
  restaurantResults.sort((a, b) => {
    switch (sortMode) {
      case "rating":
        return b.view.rating - a.view.rating;
      case "eta":
        return a.view.eta_minutes - b.view.eta_minutes;
      case "price_asc":
        return (a.view.matching_dishes?.[0]?.price ?? 0) - (b.view.matching_dishes?.[0]?.price ?? 0);
      case "price_desc":
        return (b.view.matching_dishes?.[0]?.price ?? 0) - (a.view.matching_dishes?.[0]?.price ?? 0);
      default:
        return b.rankScore - a.rankScore;
    }
  });

  allEligibleDishes.sort((a, b) => {
    switch (sortMode) {
      case "rating":
        return b.view.rating - a.view.rating;
      case "eta":
        return a.view.eta_minutes - b.view.eta_minutes;
      case "price_asc":
        return a.view.price - b.view.price;
      case "price_desc":
        return b.view.price - a.view.price;
      default:
        return b.rankScore - a.rankScore;
    }
  });

  const offset = input.offset ?? 0;
  const limit = input.limit ?? 15;
  const pagedRestaurants = restaurantResults.slice(offset, offset + limit).map((x) => x.view);

  let note: string | undefined;
  if (pagedRestaurants.length === 0) {
    note = hasQuery
      ? `No open restaurants in ${city} matched "${input.query}" under your active dietary, allergen, and filter constraints.`
      : `No open restaurants in ${city} matched all active filters.`;
  }

  return {
    city,
    effective_diet: effectiveDiet,
    excluded_allergens: excludedAllergens,
    meal_context: {
      slot: mealContext.slot,
      label: mealContext.label,
      description: mealContext.description,
    },
    total_restaurants: restaurantResults.length,
    restaurants: pagedRestaurants,
    top_dishes: allEligibleDishes.slice(0, 10).map((x) => x.view),
    filter_summary: restaurantFilterSummary,
    ...(note ? { note } : {}),
  };
}

export interface GetMenuResult {
  restaurant: SafeRestaurantView;
  effective_diet: Diet;
  excluded_allergens: string[];
  total_dishes: number;
  eligible_count: number;
  dishes: SafeDishView[];
}

export async function getMenu(
  db: Database,
  userId: string,
  input: {
    restaurant_id: string;
    query?: string;
    eligible_only?: boolean;
    max_price?: number;
    min_spice?: number;
    max_spice?: number;
  },
): Promise<GetMenuResult> {
  const ctx = await getUserContext(db, userId);

  const [rest] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurant_id))
    .limit(1);

  if (!rest) {
    throw new TwiggyError({
      code: ERROR_CODES.RESTAURANT_NOT_FOUND,
      message: `Restaurant ${input.restaurant_id} was not found.`,
      httpStatus: 404,
    });
  }

  const rDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, rest.id));

  const baseEta = calculateEta({
    restaurant: { lat: rest.lat, lng: rest.lng },
    user: { lat: ctx.address.lat, lng: ctx.address.lng },
    prepMinutesList: rDishes.length > 0 ? [Math.min(...rDishes.map((d) => d.prepMinutes))] : [15],
    totalItemCount: 1,
  });

  const q = input.query?.trim().toLowerCase();
  const projected: SafeDishView[] = [];
  let eligibleCount = 0;

  for (const d of rDishes) {
    if (q && !d.name.toLowerCase().includes(q)) continue;
    if (input.max_price !== undefined && d.price > input.max_price) continue;
    if (input.min_spice !== undefined && d.spiceLevel < input.min_spice) continue;
    if (input.max_spice !== undefined && d.spiceLevel > input.max_spice) continue;

    const decision = validateDishEligibility({
      profile: ctx.profile,
      dish: {
        id: d.id,
        name: d.name,
        vegType: d.vegType as DishVegType,
        jainFriendly: d.jainFriendly,
        allergens: d.allergens,
        price: d.price,
        spiceLevel: d.spiceLevel,
        prepMinutes: d.prepMinutes,
        rating: d.rating,
      },
      restaurant: { id: rest.id, name: rest.name, isOpen: rest.isOpen },
    });

    if (decision.allowed) eligibleCount++;
    if (input.eligible_only && !decision.allowed) continue;

    const dishEta = calculateEta({
      restaurant: { lat: rest.lat, lng: rest.lng },
      user: { lat: ctx.address.lat, lng: ctx.address.lng },
      prepMinutesList: [d.prepMinutes],
      totalItemCount: 1,
    });

    projected.push(
      projectDishSafe({
        id: d.id,
        restaurantId: rest.id,
        restaurantName: rest.name,
        city: rest.city,
        cuisine: rest.cuisine,
        name: d.name,
        vegType: d.vegType as DishVegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prepMinutes,
        rating: d.rating,
        etaMinutes: dishEta.etaMinutes,
        distanceKm: dishEta.distanceKm,
        isOpen: rest.isOpen,
        eligible: decision.allowed,
        rejectionReasons: decision.rejections.map((x) => `${x.code}: ${x.message}`),
      }),
    );
  }

  projected.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return b.rating - a.rating;
  });

  return {
    restaurant: projectRestaurantSafe({
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      lat: rest.lat,
      lng: rest.lng,
      rating: rest.rating,
      openHours: rest.openHours,
      isOpen: rest.isOpen,
      priceBand: rest.priceBand,
      distanceKm: baseEta.distanceKm,
      etaMinutes: baseEta.etaMinutes,
      eligibleDishCount: eligibleCount,
    }),
    effective_diet: ctx.profile.diet,
    excluded_allergens: ctx.profile.allergens,
    total_dishes: projected.length,
    eligible_count: eligibleCount,
    dishes: projected,
  };
}

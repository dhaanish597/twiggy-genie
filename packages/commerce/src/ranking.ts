import type { SafeDishView } from "@twiggy/shared";

export interface MealPlan {
  items: { dish: SafeDishView; quantity: number }[];
  servings: number;
  total_inr: number;
  eta_minutes: number;
}

const family = (dish: SafeDishView) => dish.name.toLowerCase().split(" (")[0]!;

/** Prefer distinct dishes across the first page without dropping variants from the result set. */
export function diversify(dishes: SafeDishView[]) {
  const seen = new Set<string>();
  const unique: SafeDishView[] = [];
  const variants: SafeDishView[] = [];
  for (const dish of dishes) {
    const key = family(dish);
    (seen.has(key) ? variants : unique).push(dish);
    seen.add(key);
  }
  return unique.concat(variants);
}

/**
 * Given eligible dishes with ETA calculated for the whole party, enumerate
 * one or two mains per kitchen, optionally with one shared dessert.
 * O(R * D² * P * (S+1)) time and O(D + R) extra space for D mains,
 * S desserts and P servings per restaurant. Retain one plan per restaurant.
 */
export function planMeals(dishes: SafeDishView[], servings: number, cap?: number, dessert = false) {
  const kitchens = new Map<string, SafeDishView[]>();
  for (const dish of dishes) {
    if (!dish.eligible || !dish.is_open) continue;
    const menu = kitchens.get(dish.restaurant_id) ?? [];
    menu.push(dish);
    kitchens.set(dish.restaurant_id, menu);
  }
  const results: Array<MealPlan & { utility: number }> = [];
  for (const menu of kitchens.values()) {
    const mains = menu.filter((d) => d.cuisine !== "Desserts");
    const sides = dessert ? menu.filter((d) => d.cuisine === "Desserts") : [undefined];
    let best: (typeof results)[number] | undefined;
    for (const side of sides) {
      for (let i = 0; i < mains.length; i++) {
        const a = mains[i]!;
        for (let j = i; j < mains.length; j++) {
          const b = mains[j]!;
          if (i !== j && family(a) === family(b)) continue;
          for (let n = i === j ? servings : 1; n <= (i === j ? servings : servings - 1); n++) {
            const m = servings - n;
            const total = n * a.price + m * b.price + (side?.price ?? 0);
            if (cap !== undefined && total > cap) continue;
            const quality =
              ((a.score ?? 0) * n + (b.score ?? 0) * m + (side?.score ?? 0)) / (servings + Number(dessert));
            const utility = quality + (0.1 * Math.min(n, m) * 2) / servings;
            if (best && (utility < best.utility || (utility === best.utility && total >= best.total_inr)))
              continue;
            const items = [{ dish: a, quantity: n }];
            if (m) items.push({ dish: b, quantity: m });
            if (side) items.push({ dish: side, quantity: 1 });
            best = {
              items,
              servings,
              total_inr: total,
              utility,
              eta_minutes: Math.max(...items.map((item) => item.dish.eta_minutes)),
            };
          }
        }
      }
    }
    if (best) results.push(best);
  }
  return results
    .sort((a, b) => b.utility - a.utility || a.total_inr - b.total_inr)
    .slice(0, 3)
    .map(({ utility, ...plan }) => plan);
}

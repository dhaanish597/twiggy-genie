import { describe, expect, it } from "vitest";
import {
  applyProposal,
  parseDeterministicConstraints as parse,
  type ConversationConstraints,
} from "@twiggy/agent";
import { diversify, planMeals } from "../../packages/commerce/src/ranking.js";
import type { SafeDishView } from "@twiggy/shared";

describe("Ordering language", () => {
  it.each([
    ["Don't place it yet", "hold"],
    ["do not cancel my order", "hold"],
    ["Cancel / edit cart", "hold"],
    ["cancel my latest order", "cancel_order"],
    ["Mera order kahan hai?", "track_order"],
    ["Yes, but remove the dessert first.", "remove"],
    ["Haan order kar do.", "confirm"],
    ["yes, make it two", "edit_qty"],
    ["isko do kar do", "edit_qty"],
    ["add the second one", "add"],
    ["Replace that with something Jain-friendly.", "replace"],
    ["Kitna time lagega?", "eta"],
    ["Order what I had yesterday.", "reorder_usual"],
    ["something nice", "clarify_vague"],
    ["मुझे अज्ञात वस्तु चाहिए", "clarify_language"],
    ["I'm allergic to sesame", "clarify_language"],
  ])("%s → %s", (message, expected) => expect(parse(message).intent).toBe(expected));

  it.each([
    ["Shawarma under ₹100", { query: "shawarma", explicitMaxBudgetInr: 100 }],
    ["Find me falafel under 200", { query: "falafel", explicitMaxBudgetInr: 200 }],
    ["within 30 minutes", { maxEtaMinutes: 30, explicitMaxBudgetInr: undefined }],
    ["500 ke andar rakhna", { explicitMaxBudgetInr: 500 }],
    [
      "Bhai kuch spicy veg mangwa do 300 ke andar",
      { minSpice: 3, sessionDiet: "veg", explicitMaxBudgetInr: 300 },
    ],
    ["Plan dinner for four under ₹1,000", { plan: true, servings: 4, explicitMaxBudgetInr: 1000 }],
    ["Do logon ke liye kuch suggest karo.", { plan: true, servings: 2 }],
    [
      "I need dinner for three people and one of us is Jain.",
      { sessionDiet: "jain", servings: 3, plan: true },
    ],
    [
      "Find two vegetarian meals and a dessert under ₹600",
      { sessionDiet: "veg", servings: 2, dessert: true, plan: true, explicitMaxBudgetInr: 600 },
    ],
    ["no soy, peanuts and gluten", { sessionAllergens: ["gluten", "peanut", "soy"] }],
    ["Peanuts bilkul nahi chahiye", { sessionAllergens: ["peanut"] }],
    ["Don't include peanuts in my order", {sessionAllergens:["peanut"]}],
    ["Please do not add shellfish", {sessionAllergens:["shellfish"]}],
    ["only vegetarian, don't include milk", {sessionDiet:"veg",sessionAllergens:["dairy"]}],
    ["peanut allergy", {sessionAllergens:["peanut"]}],
    ["मुझे शाकाहारी खाना चाहिए ३०० रुपये में", {sessionDiet:"veg",explicitMaxBudgetInr:300}],
    ["मूंगफली बिल्कुल नहीं चाहिए", {sessionAllergens:["peanut"]}],
    ["no nuts", { sessionAllergens: ["peanut", "tree_nut"] }],
    [
      "gluten-free lunch within 25 mins, under ₹350",
      { sessionAllergens: ["gluten"], maxEtaMinutes: 25, explicitMaxBudgetInr: 350 },
    ],
    ["meals between ₹200 and ₹400", { minPrice: 200, explicitMaxBudgetInr: 400 }],
    ["Order from Spice House 7, whatever they recommend", { restaurantName: "spice house 7" }],
    ["Order 10 paneer biryanis for the office", { servings: 10, query: "paneer biryani" }],
    ["Thoda kam spicy chahiye", { maxSpice: 2 }],
    ["Get me ravioli", { query: "ravioli" }],
    ["Paneer hata ke kuch aur dikhao", { excludedTerms: ["paneer"], query: undefined }],
  ] as const)("%s extracts constraints", (message, expected) => {
    const result = parse(message).constraints;
    for (const [key, value] of Object.entries(expected))
      expect(result[key as keyof ConversationConstraints]).toEqual(value);
  });
  it.each(["anything else", "kuch bhi dikhao", "other options", "okay anything under ₹100"])(
    "drops the previous food choice for %s and preserves restrictions", message => {
      const prior = {query:"shawarma", cuisine:"Indian", restaurantName:"Cafe", sessionDiet:"veg",
        sessionAllergens:["peanut"], explicitMaxBudgetInr:100, maxEtaMinutes:35};
      const parsed = parse(message, prior);
      expect(parsed.intent).toBe("search");
      applyProposal(parsed.constraints, {dish:"shawarma", maxPrice:500}, prior, parsed.broadenSearch);
      expect(parsed.constraints).toEqual({language:expect.any(String), sessionDiet:"veg",
        sessionAllergens:["peanut"], explicitMaxBudgetInr:100, maxEtaMinutes:35});
    },
  );
  it("keeps the dish for a price refinement and accepts a replacement afterwards", () => {
    const prior = parse("Shawarma under hundred rupees").constraints;
    const refined = parse("under two hundred and fifty rupees", prior).constraints;
    expect(refined).toMatchObject({query:"shawarma", explicitMaxBudgetInr:250});
    const replacement = {...refined};
    applyProposal(replacement, {change:"switch", dish:"falafel"}, refined);
    expect(replacement).toMatchObject({query:"falafel", explicitMaxBudgetInr:250});
  });
  it("retains safety constraints across many follow-up requests", () => {
    let c = parse("Jain dinner under ₹400 within 35 minutes without peanuts").constraints;
    for (let i = 0; i < 20; i++) c = parse(i % 2 ? "show faster veg" : "something similar", c).constraints;
    expect(c).toMatchObject({
      sessionDiet: "jain",
      explicitMaxBudgetInr: 400,
      maxEtaMinutes: 35,
      sessionAllergens: ["peanut"],
    });
  });
  it("never delegates permission or a cap override to model arguments", () => {
    const c = parse("Jain under 300 no dairy").constraints;
    applyProposal(c, { diet: "nonveg", maxPrice: 900, allergens: ["soy"] });
    expect(c).toMatchObject({
      sessionDiet: "jain",
      explicitMaxBudgetInr: 300,
      sessionAllergens: ["dairy", "soy"],
    });
    expect(() => applyProposal(c, { confirmation_id: "invented" })).toThrow();
  });
});

function dish(name: string, price: number, options: Partial<SafeDishView> = {}): SafeDishView {
  return {
    id: name,
    name,
    price,
    restaurant_id: "R1",
    restaurant_name: "First",
    city: "Delhi",
    cuisine: "North Indian",
    veg_type: "veg",
    jain_friendly: false,
    spice_level: 2,
    allergens: [],
    prep_minutes: 15,
    rating: 4,
    eta_minutes: 20,
    distance_km: 1,
    is_open: true,
    eligible: true,
    rejection_reasons: [],
    score: 0.6,
    ...options,
  };
}
describe("Single kitchen planner", () => {
  const rice = dish("Rice", 100);
  const curry = dish("Curry", 200, { eta_minutes: 25 });
  const sweet = dish("Rasmalai", 80, { cuisine: "Desserts" });
  it("honours exact budget, item counts, variety and max parallel prep ETA", () => {
    const [best] = planMeals([rice, curry, sweet], 2, 380, true);
    expect(best).toMatchObject({ total_inr: 380, eta_minutes: 25, servings: 2 });
    expect(best?.items.map((i) => i.quantity)).toEqual([1, 1, 1]);
  });
  it("can repeat a dish if a second choice is over budget", () => {
    expect(planMeals([rice, curry], 3, 300)[0]?.items).toEqual([{ dish: rice, quantity: 3 }]);
  });
  it("cannot source a side from a different kitchen", () => {
    expect(planMeals([rice, { ...sweet, restaurant_id: "R2" }], 1, 400, true)).toEqual([]);
  });
  it("returns no fabricated option when the cap is infeasible", () => {
    expect(planMeals([rice, curry], 4, 399)).toEqual([]);
  });
  it("drops blocked and closed dishes before optimizing", () => {
    expect(
      planMeals(
        [
          { ...rice, is_open: false },
          { ...curry, eligible: false },
        ],
        2,
      ),
    ).toEqual([]);
  });
  it("diversifies variants without removing them", () => {
    const special = dish("Rice (Special)", 250);
    expect(diversify([rice, special, curry])).toEqual([rice, curry, special]);
  });
});

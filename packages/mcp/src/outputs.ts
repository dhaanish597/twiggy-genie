import { z } from "zod";
import { confirmationStageSchema, dietSchema, dishVegTypeSchema, orderStatusSchema } from "@twiggy/shared";

// Open objects permit additional metadata while validating core fields on every tool result.
const text = z.string();
const count = z.number().int().nonnegative();
const money = count;
const flag = z.boolean();
const strings = z.array(text);
const name = { id: text, name: text };
const restaurant = z.looseObject({ ...name, city: text, is_open: flag });
const dish = z.looseObject({
  ...name,
  restaurant_id: text,
  restaurant_name: text,
  city: text,
  cuisine: text,
  veg_type: dishVegTypeSchema,
  jain_friendly: flag,
  spice_level: count,
  allergens: strings,
  price: money,
  prep_minutes: count,
  rating: z.number(),
  eta_minutes: count,
  eligible: flag,
  rejection_reasons: strings,
  why_reasons: strings.optional(),
});
const eligibility = { effective_diet: dietSchema, excluded_allergens: strings };
const line = z.looseObject({
  dish_id: text,
  name: text,
  quantity: count,
  unit_price: money,
  line_total: money,
  veg_type: dishVegTypeSchema,
  allergens: strings,
});
const bill = {
  items: z.array(line),
  subtotal_inr: money,
  delivery_fee_inr: money,
  taxes_inr: money,
  total_inr: money,
};
const cart = z.looseObject({
  ...bill,
  cart_id: text,
  version: count,
  restaurant: restaurant.nullable(),
  item_count: count,
  eta_minutes: count.nullable(),
  all_items_eligible: flag,
  budget: z.looseObject({
    explicit_max_inr: money.nullable(),
    requires_high_value_confirmation: flag,
    warnings: strings,
  }),
  constraints: z.looseObject({ diet: dietSchema, allergens: strings }),
});
const confirmation = { confirmation_id: text, stage: confirmationStageSchema, total_inr: money };
const order = z.looseObject({
  ...bill,
  order_id: text,
  restaurant_id: text,
  restaurant_name: text,
  status: orderStatusSchema,
  eta_minutes: count,
  is_simulated: flag,
  cancellable: flag,
  placed_at: text,
  updated_at: text,
  events: z.array(z.looseObject({ status: orderStatusSchema, message: text, timestamp: text })),
});

export const outputs = {
  search_restaurants: z.looseObject({
    ...eligibility,
    city: text,
    total_restaurants: count,
    restaurants: z.array(restaurant),
    top_dishes: z.array(dish),
    filter_summary: z.looseObject({
      restaurantsConsidered: count,
      closedRestaurantsExcluded: count,
      dietExcluded: count,
      allergenExcluded: count,
      priceExcluded: count,
      eligibleDishesRemaining: count,
    }),
    meal_plans: z
      .array(
        z.looseObject({
          items: z.array(z.looseObject({ dish, quantity: count })),
          total_inr: money,
          eta_minutes: count,
          servings: count,
        }),
      )
      .optional(),
  }),
  get_menu: z.looseObject({
    ...eligibility,
    restaurant,
    total_dishes: count,
    eligible_count: count,
    dishes: z.array(dish),
  }),
  add_to_cart: cart,
  view_cart: cart,
  update_cart_item: cart,
  remove_from_cart: cart,
  clear_cart: cart,
  replace_cart_item: cart,
  preview_order: z.looseObject({
    ...bill,
    ...confirmation,
    expires_at: text,
    cart_version: count,
    restaurant,
    eta_minutes: count,
    delivery_address: z.looseObject({ id: text, label: text, line1: text, city: text }),
    requires_high_value_approval: flag,
    warnings: strings,
    next_step: text,
  }),
  place_order: order,
  track_order: order,
  cancel_order: order,
  acknowledge_high_value: z.looseObject({ ...confirmation, ready_to_place: flag, message: text }),
  get_order_history: z.looseObject({ count, orders: z.array(order) }),
  get_preferences: z.looseObject({
    profile: z.looseObject({ diet: dietSchema, allergens: strings, city: text }),
    default_address: z.looseObject({ label: text, city: text }),
    learned_preferences: z.looseObject({ total_orders: count }),
  }),
};

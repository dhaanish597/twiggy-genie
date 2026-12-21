export type MealSlot = "breakfast" | "lunch" | "snacks" | "dinner" | "late_night";

export interface TimeMealContext {
  slot: MealSlot;
  label: string;
  hourIst: number;
  suggestedCuisines: readonly string[];
  suggestedKeywords: readonly string[];
  description: string;
}

/**
 * Computes meal-slot context using local IST (Asia/Kolkata) clock.
 * Ranking boost only — never overrides dietary, allergen, or explicit user constraints.
 */
export function getTimeMealContext(now: Date = new Date()): TimeMealContext {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    hour12: false,
  });
  const parsed = Number.parseInt(formatter.format(now), 10);
  const hourIst = Number.isNaN(parsed) ? now.getHours() : parsed % 24;

  if (hourIst >= 6 && hourIst < 11) {
    return {
      slot: "breakfast",
      label: "Breakfast",
      hourIst,
      suggestedCuisines: ["South Indian", "Healthy"],
      suggestedKeywords: ["idli", "dosa", "upma", "pongal", "uttapam", "poha"],
      description: "Morning South Indian & light breakfast picks",
    };
  }
  if (hourIst >= 11 && hourIst < 15) {
    return {
      slot: "lunch",
      label: "Lunch",
      hourIst,
      suggestedCuisines: ["Biryani", "North Indian", "South Indian", "Healthy"],
      suggestedKeywords: ["biryani", "thali", "rice", "dal", "pulao", "bowl"],
      description: "Midday biryanis, thalis & hearty bowls",
    };
  }
  if (hourIst >= 15 && hourIst < 18) {
    return {
      slot: "snacks",
      label: "Evening Snacks",
      hourIst,
      suggestedCuisines: ["Street Food", "Desserts", "South Indian"],
      suggestedKeywords: ["chaat", "samosa", "tikki", "dosa", "pakora", "vada", "pav"],
      description: "Light chaat, snacks & sweet bites",
    };
  }
  if (hourIst >= 18 && hourIst < 23) {
    return {
      slot: "dinner",
      label: "Dinner",
      hourIst,
      suggestedCuisines: ["North Indian", "Biryani", "Chinese", "Seafood"],
      suggestedKeywords: ["biryani", "curry", "paneer", "chicken", "noodles", "fried rice", "naan"],
      description: "Comfort curries, biryanis & dinner favourites",
    };
  }
  return {
    slot: "late_night",
    label: "Late Night",
    hourIst,
    suggestedCuisines: ["Biryani", "Chinese", "Street Food", "Desserts"],
    suggestedKeywords: ["biryani", "noodles", "roll", "rice", "dessert"],
    description: "Late-night comfort food & quick bites",
  };
}

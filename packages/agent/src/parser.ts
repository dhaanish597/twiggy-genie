import { CUISINES, isKnownAllergen, normalizeAllergen, normalizeAllergenList } from "@twiggy/shared";
import { detectLanguage, type ConversationConstraints } from "./state.js";

const counts: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
};
const numberOf = (text: string) => counts[text] ?? Number(text);
const tens: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const dishNames = [
  "hyderabadi chicken biryani",
  "mysore masala dosa",
  "paneer butter masala",
  "paneer tikka salad",
  "egg fried rice",
  "schezwan fried rice",
  "veg hakka noodles",
  "chicken kathi roll",
  "grilled chicken bowl",
  "paneer biryani",
  "chicken biryani",
  "egg biryani",
  "mutton biryani",
  "veg dum biryani",
  "chettinad chicken",
  "rava upma",
  "idli sambar",
  "medu vada",
  "masala dosa",
  "lemon rice",
  "veg manchurian",
  "kung pao chicken",
  "chilli paneer",
  "pav bhaji",
  "vada pav",
  "pani puri",
  "dabeli",
  "bhel puri",
  "sprouts chaat",
  "millet khichdi",
  "quinoa salad",
  "rasmalai",
  "fruit custard",
  "peanut chikki",
  "gulab jamun",
  "chocolate brownie",
  "jeera rice",
  "chole bhature",
  "dal makhani",
  "aloo paratha",
  "rogan josh",
  "butter chicken",
  "kadai paneer",
  "veg thali",
  "fish fry",
  "crab masala",
  "prawn curry",
  "egg curry",
  "fried rice",
  "noodles",
  "dosa",
  "idli",
  "biryani",
  "paneer",
  "chicken",
  "prawn",
  "chaat",
  "curry",
  "thali",
  "upma",
  "khichdi",
  "salad",
  "paratha",
  "mutton",
  "manchurian",
  "brownie",
  "pizza",
  "pasta",
  "burger",
  "sushi",
  "momos",
  "tacos",
  "ramen",
  "sandwich",
  "ice cream",
  "kulfi",
  "halwa",
];

/** Deterministic consent grammar and explicit constraints shared by both execution modes. */
export function parseDeterministicConstraints(
  text: string,
  prior: ConversationConstraints = {},
): {
  intent:
    | "search"
    | "clarify_language"
    | "clarify_vague"
    | "hold"
    | "remove"
    | "replace"
    | "add"
    | "view_cart"
    | "eta"
    | "edit_qty"
    | "preview"
    | "confirm"
    | "cancel_order"
    | "track_order"
    | "reorder_usual"
    | "greeting";
  constraints: ConversationConstraints;
  requestedQty?: number;
  explicitRestaurantMention?: string;
  broadenSearch?: boolean;
} {
  // Unresolved scripts must not become unrestricted searches.
  const hindi: Record<string, string> = {
    "शाकाहारी":"veg", "जैन":"jain", "वेज":"veg", "तीखा":"spicy", "तीखी":"spicy",
    "मुझे":"", "खाना":"food", "चाहिए":"chahiye", "में":"tak", "रुपये":"rupees", "रुपए":"rupees",
    "के":"ke", "अंदर":"andar", "दिखाओ":"dikhao", "नहीं":"nahi", "बिना":"without",
    "मूंगफली":"peanut", "मूँगफली":"peanut", "दूध":"milk", "अंडा":"egg", "बिल्कुल":"bilkul",
    "पनीर":"paneer", "डोसा":"dosa", "बिरयानी":"biryani", "इडली":"idli", "कुछ":"kuch",
    "कम":"kam", "दो":"do", "लोगों":"logon", "लिए":"liye", "मेरा":"mera", "ऑर्डर":"order",
    "कहाँ":"kahan", "कहां":"kahan", "है":"hai", "इसको":"isko", "कर":"kar", "मत":"mat karo"
  };
  const lower = text
    .replace(/[०-९]/g, d=>String(d.charCodeAt(0)-0x966))
    .replace(/[\u0900-\u097f]+/g, word=>hindi[word] ?? word)
    .toLowerCase()
    .trim()
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/\b(?:(a|one|two|three|four|five|six|seven|eight|nine) )?hundred\b(?: (?:and )?(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b(?:[ -](one|two|three|four|five|six|seven|eight|nine)\b)?)?/g,
      (_, n: string, t: string, u: string) => String((counts[n] ?? 1) * 100 + (tens[t] ?? 0) + (counts[u] ?? 0)))
    .replace(/’/g, "'")
    .replace(/\b(?:don't|do not|never)\s+(?:include|add|use|put)\s+(?:any\s+)?(tree nuts?|[a-z_]+)/g,
      (phrase, word:string) => isKnownAllergen(normalizeAllergen(word)) ? "without "+word : phrase)
    .replace(/\b(tree nuts?|[a-z_]+)[ -]+(?:allergy|allergies|intolerance)\b/g,
      (phrase, word:string) => isKnownAllergen(normalizeAllergen(word)) ? "avoid "+word : phrase)
    .replace(/\s+/g," ").trim();
  const language = detectLanguage(text);
  const next: ConversationConstraints = { ...prior, language };

  if (/[^\p{Script=Latin}\p{Number}\p{Punctuation}\p{Separator}\p{Symbol}\s]/u.test(lower))
    return {intent:"clarify_language", constraints:next};

  if (lower === "mains only") {
    delete next.dessert;
    delete next.cuisine;
    next.plan = true;
  }
  if (lower === "dessert only") {
    delete next.plan;
    delete next.servings;
    delete next.dessert;
  }

  // Greeting
  if (/^(hi|hello|hey|namaste|good morning|good evening)\b[!.\s]*$/i.test(lower)) {
    return { intent: "greeting", constraints: next };
  }

  if (
    /\b(don't|do not|never|not yet|hold off|stop|wait|mat karo|cancel\s*\/\s*edit|edit cart|no thanks)\b/.test(
      lower,
    ) ||
    /^(no|nahi|cancel)[!. ]*$/.test(lower)
  ) {
    return { intent: "hold", constraints: next };
  }
  if (
    /^(?:please )?(?:cancel (?:my |the )?(?:latest |last |recent )?order|(?:mera |my )?order cancel(?: kar do)?)(?: please)?[!. ]*$/.test(
      lower,
    )
  ) {
    return { intent: "cancel_order", constraints: next };
  }
  if (/\bcancel\b/.test(lower)) return { intent: "hold", constraints: next };
  if (/kitna time|how long|(?:what.s|what is) (?:the )?eta/.test(lower))
    return { intent: "eta", constraints: next };
  if (/^(?:view|show|open|review|what.s in) (?:my |the )?cart/.test(lower))
    return { intent: "view_cart", constraints: next };
  // Track order
  if (/(where is my food|track.*order|order status|kab aayega|kahan hai)/i.test(lower)) {
    return { intent: "track_order", constraints: next };
  }

  // Explicit confirmation / approval (English + Hinglish)
  if (
    /^(yes|confirm|place order|proceed|go ahead|haan|haan order kar do|order kar do|confirm order|yes please|approve|ok confirm)[!. ]*$/i.test(
      lower,
    )
  ) {
    return { intent: "confirm", constraints: next };
  }

  // A change of food preference does not cancel safety, quantity, time or price limits.
  const broadenSearch = /\b(anything|any (?:food|dish|meal|cuisine)|something else|whatever is available|kuch (?:bhi|aur)|forget (?:that|it)|other options)\b/.test(lower)
    && !/\b(?:not|avoid|without|exclude) anything\b|\banything (?:with|like|similar to)\b/.test(lower);
  if (broadenSearch) {
    delete next.query;
    delete next.cuisine;
    delete next.restaurantName;
    delete next.excludedIds;
    delete next.minPrice;
  }
  if (/\bany restaurant\b/.test(lower)) delete next.restaurantName;

  // Vague request (English + Hinglish)
  if (
    !(broadenSearch && (prior.explicitMaxBudgetInr || prior.query || prior.cuisine || prior.restaurantName)) &&
    /^(something nice|anything good|surprise me|suggest something|kuch\s+(acha|achha|badiya|badhiya|bhi)(\s+(suggest|batao|dikhao|lao)(\s+karo)?)?)[!. ?]*$/i.test(
      lower,
    )
  ) {
    return { intent: "clarify_vague", constraints: next };
  }

  // Quantity edit phrases
  const edit = lower.match(
    /\b(?:make (?:it|that)|isko|change (?:it|quantity) to)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|do|teen|chaar|char|ek)\b/,
  );

  // Diet extraction (stricter only — backend guarantees saved diet is never weakened)
  if (next.sessionDiet === "jain" || /\bjain\b/i.test(lower)) next.sessionDiet = "jain";
  else if (/\b(veg|vegetarian)\b/i.test(lower) && !/\bnon[\s-]?veg\b/i.test(lower)) next.sessionDiet = "veg";
  else if (!next.sessionDiet && /eggetarian/.test(lower)) next.sessionDiet = "eggetarian";

  // Allergen extraction (English + Hinglish)
  const detectedAllergens = new Set<string>(next.sessionAllergens ?? []);
  const allergenPatterns: Array<[RegExp, string]> = [
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(peanut|peanuts|groundnut|moongfali)/i, "peanut"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(dairy|milk|lactose|butter|ghee)/i, "dairy"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(gluten|wheat|maida)/i, "gluten"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(soy|soya|tofu)/i, "soy"],
    [/(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(egg|eggs|anda)/i, "egg"],
    [
      /(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(shellfish|prawn|prawns|shrimp|crab)/i,
      "shellfish",
    ],
    [
      /(no|without|allergic to|avoid|nahi)\s+(?:\w+\s+){0,2}(tree[\s-]?nut|nuts|almond|cashew|kaju|badam)/i,
      "tree_nut",
    ],
    [/(peanut|peanuts|moongfali)\s+(bilkul\s+)?nahi/i, "peanut"],
    [/(dairy|milk|doodh)\s+(bilkul\s+)?nahi/i, "dairy"],
    [/(gluten[\s-]?free)/i, "gluten"],
    [/(dairy[\s-]?free)/i, "dairy"],
    [/\b(nut[\s-]?free)/i, "tree_nut"],
    [/(jhinga|prawns?|shellfish)\s+(bilkul\s+)?nahi/i, "shellfish"],
    [/(eggs?|anda)\s+(bilkul\s+)?nahi|egg[\s-]?free/i, "egg"],
    [/\b(nuts?|almonds?|cashews?)\s+(bilkul\s+)?nahi/i, "tree_nut"],
    [/(peanut[\s-]?free)/i, "peanut"],
    [/(soy[\s-]?free)/i, "soy"],
  ];
  for (const [re, name] of allergenPatterns) {
    if (re.test(lower)) detectedAllergens.add(name);
  }
  // Recognise multi-allergen lists, including comma-separated aliases.
  for (const list of lower.matchAll(
    /\b(?:avoid|allergic to|no|without|allergies?:?)\s+([a-z ,_-]{1,100})/g,
  )) {
    for (const token of list[1]!.split(/\s*(?:,|\band\b|\bor\b)\s*/)) {
      const canonical = normalizeAllergen(token.trim().split(" ").slice(0, 2).join(" "));
      const first = normalizeAllergen(token.trim().split(" ")[0]!);
      if (isKnownAllergen(canonical)) detectedAllergens.add(canonical);
      else if (isKnownAllergen(first)) detectedAllergens.add(first);
    }
  }
  if (/\b(?:no|avoid|without|allergic to) nuts?\b|\bnut[- ]free\b|\bnuts bilkul nahi\b/.test(lower)) {
    detectedAllergens.add("tree_nut");
    detectedAllergens.add("peanut");
  }
  if (detectedAllergens.size > 0) {
    next.sessionAllergens = normalizeAllergenList(Array.from(detectedAllergens));
  }

  if (/\b(?:allerg(?:ic|y|ies)|intolerance)\b/.test(lower) &&
      !allergenPatterns.some(([re])=>re.test(lower)) && !lower.split(/\W+/).some(w=>isKnownAllergen(normalizeAllergen(w)))) {
    return {intent:"clarify_language", constraints:next};
  }

  // Parse durations separately, so "within 30 minutes" never becomes a ₹30 cap.
  const eta = lower.match(/\b(\d{1,3})\s*(?:minutes?|mins?)\b/);
  if (eta) next.maxEtaMinutes = Number(eta[1]);
  const moneyText = lower.replace(/\d+\s*(?:minutes?|mins?)\b/g, "");
  const range = moneyText.match(/(?:between\s+)?₹?(\d+)\s*(?:-|to|and)\s*₹?(\d+)\b/);
  const budget =
    moneyText.match(
      /(?:under|below|within|max(?:imum)?|upto|up to|less than|no more than|budget(?: of| to| is)?)\s*(?:₹|rs\.?|inr)?\s*(\d+)\b/,
    ) ??
    moneyText.match(/(\d+)\s*(?:rupees?\s*)?(?:ke andar|tak|budget)/) ??
    moneyText.match(/₹\s*(\d+)\b/);
  if (range) {
    next.minPrice = Number(range[1]);
    next.explicitMaxBudgetInr = Number(range[2]);
  } else if (budget) {
    next.explicitMaxBudgetInr = Number(budget[1]);
  }

  if (/less spicy|kam spicy|mild|not spicy|light|too spicy/.test(lower)) {
    delete next.minSpice;
    next.maxSpice = 2;
  } else if (/spicy|teekha|hot|masaledar|spicier/.test(lower)) {
    next.minSpice = /more spicy|spicier|zyada/.test(lower) ? 4 : 3;
    delete next.maxSpice;
  }
  if (/cheap|affordable|sasta/.test(lower)) next.sort = "price_asc";
  else if (/quick|fast|jaldi/.test(lower)) next.sort = "eta";
  else if (/best rated|top rated/.test(lower)) next.sort = "rating";

  const qty =
    lower.match(
      /\b(?:order|get|add|want|for|find|plan)\s+(?:me\s+)?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b(?!\s*(?:minutes?|mins?))/,
    ) ?? lower.match(/\b(ek|do|teen|char|chaar|\d+)\s+logon?\b/);
  if (qty) next.servings = numberOf(qty[1]!);
  const restaurant = lower
    .match(
      /\bfrom\s+([a-z][a-z0-9 ]{1,70}?)(?=\s+(?:under|within|whatever|that|and|without|immediately)\b|[,!.?—]|$)/,
    )?.[1]
    ?.trim();
  if (restaurant) next.restaurantName = restaurant;
  const foodText = restaurant ? lower.replace("from " + restaurant, "") : lower;
  const excluded = new Set(next.excludedTerms);
  for (const term of dishNames) {
    const pos = foodText.indexOf(term);
    if (pos === -1) continue;
    if (
      /\b(?:no|not|avoid|exclude|without|except|skip)\s+$/.test(foodText.slice(0, pos)) ||
      /^\s+(?:hata|nahi|mat)\b/.test(foodText.slice(pos + term.length))
    ) {
      excluded.add(term);
    }
  }
  if (excluded.size) next.excludedTerms = [...excluded];
  if (next.query && [...excluded].some((term) => next.query!.includes(term))) delete next.query;

  const requestedCuisine = CUISINES.find((c) => foodText.includes(c.toLowerCase()));
  const requestedDish = dishNames.find(
    (k) => foodText.includes(k) && ![...excluded].some((t) => k.includes(t) || t.includes(k)),
  );
  if (requestedCuisine) {
    if (requestedCuisine !== next.cuisine) delete next.query;
    next.cuisine = requestedCuisine;
  }
  if (requestedDish) {
    if (requestedDish !== prior.query && !requestedCuisine) delete next.cuisine;
    next.query = requestedDish;
  }
  // Preserve short dish names outside the catalog so an empty search stays empty.
  const subject = foodText.replace(/\s+(?:under|below|within|up to)\s*(?:₹|rs\.?)?\s*[\d,]+(?:\s*rupees)?[.!?]?$/i, "");
  const name = subject
    .replace(/^(?:order|add|get me|find me|i want|show me)\s+(?:a\s+|an\s+)?/, "")
    .replace(/[.!?]$/, "");
  if (
    !broadenSearch && !requestedDish && !requestedCuisine &&
    (subject !== foodText || /^(?:order|add|get me|find me|i want|show me)\s+/.test(subject)) &&
    /^[a-z-]+(?:\s+[a-z-]+)?$/.test(name) &&
    !/\b(something|anything|meals?|breakfast|dinner|lunch|snacks?|spicy|mild|healthy|veg|vegetarian|non|jain|food|desserts?|sweet|one|it|that|this|first|second|third|fourth|usual|order|from|cart|cheap|options?|dishes|kuch|no|without|avoid|allergy|faster|more|keep|make|show|only|delivery|high|protein)\b/.test(name)
  ) {
    if (name !== prior.query) delete next.cuisine;
    next.query = name;
  }
  if (
    /\b(?:plan|complete lunch|meals?|dinner|lunch|logon?)\b/.test(lower) &&
    (next.servings || /plan|complete lunch/.test(lower))
  )
    next.plan = true;
  if (/dessert|sweet|meetha/.test(foodText) && !/remove|delete|skip/.test(foodText)) {
    if (next.plan) next.dessert = true;
    else {
      next.cuisine = "Desserts";
      if (!requestedDish) delete next.query;
    }
  }

  if (
    /\b(my usual|what i had last time|what i had yesterday|reorder|my last order|same as last|previous order|pichla order)\b/i.test(
      lower,
    )
  ) {
    return { intent: "reorder_usual", constraints: next };
  }
  if (edit) return { intent: "edit_qty", requestedQty: numberOf(edit[1]!), constraints: next };
  if (/\b(remove|delete|take out)\b/.test(lower)) return { intent: "remove", constraints: next };
  if (/\b(replace|swap)\b/.test(lower)) return { intent: "replace", constraints: next };
  if (
    /\b(add|choose|pick|take the|order the|add to cart|daal do)\b/.test(lower) &&
    !/\b(show|suggest|find|recommend|without|ignore)\b/.test(lower)
  )
    return { intent: "add", constraints: next };
  if (/\b(preview|checkout|bill|summary)\b/.test(lower)) return { intent: "preview", constraints: next };
  return { intent: "search", constraints: next, broadenSearch, explicitRestaurantMention: restaurant };
}

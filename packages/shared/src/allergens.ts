import { KNOWN_ALLERGENS, type KnownAllergen } from "./constants.js";

const ALLERGEN_ALIASES: Record<string, KnownAllergen> = {
  // peanut
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongfali: "peanut",
  mungfali: "peanut",
  singdana: "peanut",
  // tree_nut
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nuts: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  badam: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  kaju: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  pista: "tree_nut",
  "dry fruit": "tree_nut",
  "dry fruits": "tree_nut",
  // dairy
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cream: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  doodh: "dairy",
  dahi: "dairy",
  paneer: "dairy",
  // gluten
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  atta: "gluten",
  barley: "gluten",
  rye: "gluten",
  "gluten-free": "gluten",
  // soy
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  "soy sauce": "soy",
  tofu: "soy",
  edamame: "soy",
  // egg
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  ande: "egg",
  eggwhite: "egg",
  // shellfish
  shellfish: "shellfish",
  "shell fish": "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  shrimps: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  jhinga: "shellfish",
  mussel: "shellfish",
  mussels: "shellfish",
  oyster: "shellfish",
  clam: "shellfish",
  clams: "shellfish",
  scallop: "shellfish",
  seafood_shellfish: "shellfish",
};

const KNOWN_SET = new Set<string>(KNOWN_ALLERGENS);

/**
 * Normalises a single allergen string (handles plurals, spaces, hyphens, and common Hinglish aliases).
 * Unknown allergen tokens are preserved lowercased/snake_cased so downstream policy checks behave conservatively.
 */
export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-]+/g, " ").replace(/\s+/g, " ");
  if (!cleaned) return "";
  if (ALLERGEN_ALIASES[cleaned]) return ALLERGEN_ALIASES[cleaned];
  const underscored = cleaned.replace(/\s+/g, "_");
  if (ALLERGEN_ALIASES[underscored]) return ALLERGEN_ALIASES[underscored];
  // Simple plural stripping
  const singular = cleaned.endsWith("s") ? cleaned.slice(0, -1) : cleaned;
  if (ALLERGEN_ALIASES[singular]) return ALLERGEN_ALIASES[singular];
  return underscored;
}

export function isKnownAllergen(value: string): value is KnownAllergen {
  return KNOWN_SET.has(value);
}

export function normalizeAllergenList(raw: readonly string[] | null | undefined): string[] {
  if (!raw || raw.length === 0) return [];
  const out = new Set<string>();
  for (const item of raw) {
    const norm = normalizeAllergen(item);
    if (norm) out.add(norm);
  }
  return Array.from(out).sort();
}

export function splitKnownAndUnknownAllergens(raw: readonly string[]): {
  known: KnownAllergen[];
  unknown: string[];
} {
  const normalized = normalizeAllergenList(raw);
  const known: KnownAllergen[] = [];
  const unknown: string[] = [];
  for (const a of normalized) {
    if (isKnownAllergen(a)) known.push(a);
    else unknown.push(a);
  }
  return { known, unknown };
}

// Mirrors src/lib/tag-groups.ts on the site (tags are stored as categories
// with a tag_group). Copied rather than imported so the app stays separate.
export const TAG_GROUPS = [
  { id: "course", label: "Course" },
  { id: "ingredient", label: "Ingredient" },
  { id: "kind", label: "Kind" },
  { id: "occasion", label: "Occasion" },
  { id: "family", label: "Family" },
  { id: "source", label: "Source" },
  { id: "practical", label: "Good to know" },
  // New tags made on the recipe form without a group go here.
  { id: "other", label: "Other" },
] as const;

export type TagGroup = (typeof TAG_GROUPS)[number]["id"];

/** One line under each group when making a new tag: what goes there, and examples. */
export const TAG_GROUP_HINTS: Record<TagGroup, { hint: string; examples: string }> = {
  course: { hint: "Part of the meal. Every recipe needs one.", examples: "Breads, Mains, Soups" },
  ingredient: { hint: "A main ingredient", examples: "Chocolate, Pumpkin" },
  kind: { hint: "Kind of dish or how it’s made", examples: "Casserole, Slow Cooker" },
  occasion: { hint: "Holidays and get-togethers", examples: "Christmas, Potluck" },
  family: { hint: "Whose recipe it is", examples: "Grandma Homer" },
  source: { hint: "Where it came from", examples: "a cookbook or website" },
  practical: { hint: "Handy to know before cooking", examples: "Make Ahead, No-Bake" },
  other: { hint: "Anything else", examples: "" },
};

/** The groups offered when making a tag. Skipping the choice puts it in Other. */
export const CHOOSABLE_GROUPS = TAG_GROUPS.filter((g) => g.id !== "other");

const GROUP_WORDS: [TagGroup, RegExp][] = [
  ["occasion", /\b(christmas|xmas|thanksgiving|easter|halloween|hanukkah|chanukah|passover|new year'?s?|fourth of july|4th of july|july 4th|memorial day|labor day|valentine'?s?|mother'?s day|father'?s day|birthday|potluck|party|picnic|game day|super bowl|tailgate|holiday|wedding|shower|graduation|reunion|camping|bbq|barbecue|brunch)\b/],
  ["source", /\b(cookbook|website|magazine|blog|nyt|new york times|bon app[eé]tit|allrecipes|food network|serious eats|smitten kitchen|betty crocker|joy of cooking|test kitchen|cook'?s illustrated|taste of home|church|newspaper|recipe card)\b/],
  ["family", /\b(grandma|grandpa|granny|grammy|nana|papa|grandmother|grandfather|aunt|auntie|uncle|mom|mother|dad|father|cousin|sister|brother|family)\b|\b(?!kids?['’])\w+['’]s\b/],
  ["practical", /\b(make[- ]ahead|freezer|freezes|freezable|quick|easy|weeknight|vegetarian|vegan|gluten|dairy[- ]free|nut[- ]free|no[- ]bake|kid|kids|healthy|light|low[- ]\w+|budget|keto|minutes?|leftovers?|crowd|big batch|one[- ](pot|pan|bowl))\b/],
  ["course", /\b(breakfasts?|lunch(es)?|dinners?|mains?|entrees?|sides?|salads?|soups?|desserts?|appetizers?|snacks?|drinks?|beverages?|cocktails?|breads?|sauces?|condiments?|dips?|cookies|bars)\b/],
  ["kind", /\b(casseroles?|slow cooker|crock ?pot|instant pot|pressure cooker|air fryer|grill(ed)?|roast(ed)?|stews?|chili|sourdough|cakes?|pies?|tarts?|muffins?|pastas?|stir[- ]fry|baked|fried|smoked|sheet[- ]pan|skillet|cobblers?|crisps?|candy|fudge|jams?|pickles?|canning|sandwich(es)?|tacos?|pizzas?|curry|noodles?)\b/],
  ["ingredient", /\b(chicken|beef|pork|turkey|ham|lamb|fish|salmon|tuna|shrimp|chocolate|pumpkin|apples?|lemons?|limes?|oranges?|peanut butter|cheese|potato(es)?|rice|beans?|berr(y|ies)|bananas?|zucchini|corn|mushrooms?|eggs?|oats?|oatmeal|cinnamon|coconut|pecans?|walnuts?|almonds?|bacon|sausage|tomato(es)?|spinach|carrots?|cranberr(y|ies)|blueberr(y|ies)|strawberr(y|ies)|raspberr(y|ies)|peach(es)?|cherr(y|ies)|rhubarb|molasses|maple|honey|caramel|garlic|onions?|peppers?)\b/],
];

/**
 * A guess at a new tag's group from its name, and from the recipe's own
 * ingredients ("Cardamom" on a recipe with cardamom is an Ingredient).
 * null when nothing fits: the person picks, or skips to Other.
 */
export function suggestTagGroup(name: string, ingredientNames: readonly string[] = []): TagGroup | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  const order: TagGroup[] = ["occasion", "source", "family", "practical"];
  for (const g of order) if (GROUP_WORDS.find(([id]) => id === g)![1].test(n)) return g;
  if (n.length >= 3 && ingredientNames.some((i) => i.toLowerCase().includes(n))) return "ingredient";
  for (const g of ["course", "kind", "ingredient"] as TagGroup[]) if (GROUP_WORDS.find(([id]) => id === g)![1].test(n)) return g;
  return null;
}

/** Every recipe needs at least one tag from this group. */
export const REQUIRED_GROUP: TagGroup = "course";

/** Narrowing a tag page combines at most this many tags (AND). */
export const MAX_COMBINED_TAGS = 8;

export type TagId = string | number;
export type Tag = { id: TagId; name: string; tagGroup: TagGroup | (string & {}); count?: number };

const order = new Map<string, number>(TAG_GROUPS.map((g, i) => [g.id, i]));

export function tagGroupLabel(id: string): string {
  return TAG_GROUPS.find((g) => g.id === id)?.label ?? id;
}

export function compareTags(a: Pick<Tag, "tagGroup" | "name">, b: Pick<Tag, "tagGroup" | "name">): number {
  return (order.get(a.tagGroup) ?? 99) - (order.get(b.tagGroup) ?? 99) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

/** Groups tags into TAG_GROUPS order, skipping empty groups. */
export function groupTags<T extends Pick<Tag, "tagGroup" | "name">>(tags: readonly T[]) {
  return TAG_GROUPS.map((g) => ({ id: g.id, label: g.label, tags: tags.filter((t) => t.tagGroup === g.id).sort(compareTags) })).filter(
    (g) => g.tags.length > 0,
  );
}

export function hasRequiredTag(tags: readonly Pick<Tag, "tagGroup">[]): boolean {
  return tags.some((t) => t.tagGroup === REQUIRED_GROUP);
}

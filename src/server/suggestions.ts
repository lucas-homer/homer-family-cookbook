import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import type { SessionUser } from "./auth/current-user";

// "Suggested for you" on the Library. Recipes are linked by the tags and the
// main ingredients they share; rarer links count more (a shared "Citrus" says
// more than a shared "Desserts"). The seeds are the person's favorites, or
// their recently viewed recipes when they have no favorites yet.

export interface Suggestion {
  readonly id: string;
  readonly title: string;
  readonly firstName: string;
  readonly lastName: string | null;
  readonly coverMediaId?: string | null;
  /** The favorite (or viewed recipe) this one is most like: "Like Lemon Bars". */
  readonly because: { readonly id: string; readonly title: string };
}

export interface Suggestions {
  /** What the suggestions came from; null when there was nothing to go on. */
  readonly basis: "favorites" | "recent" | null;
  readonly recipes: ReadonlyArray<Suggestion>;
}

export const SUGGESTION_LIMIT = 10;
/** At most this many suggestions share one "because", so a lemon fan doesn't get only lemon. */
const PER_REASON = 2;
/** Recently viewed recipes used as seeds when there are no favorites. */
const RECENT_SEEDS = 12;
/** The newest views are already on screen in Recently viewed, so don't suggest them. */
const SKIP_RECENT = 8;

/** How much a shared tag counts, by its group. Course is broad; ingredient and kind say the most. */
const GROUP_WEIGHT: Record<string, number> = {
  course: 0.5,
  ingredient: 1.5,
  kind: 1.5,
  occasion: 1,
  family: 1,
  source: 0.5,
  practical: 0.75,
  other: 1,
};
const INGREDIENT_WEIGHT = 0.6;
const SAME_COOK = 0.4;

// Words that say nothing about what a dish is like.
const STOP = new Set(
  "a an and or of the to for in on with into at by as fresh large small medium chopped diced minced sliced cut cup cups tbsp tsp teaspoon teaspoons tablespoon tablespoons oz ounce ounces lb lbs pound pounds pkg package can cans stick sticks pinch dash optional divided softened melted room temperature cold warm hot taste whole ground plus more about each into finely roughly packed light dark".split(
    " ",
  ),
);

/** Ingredient words worth matching on: "2 cups fresh lemon juice" → lemon, juice. */
export const ingredientWords = (name: string): string[] =>
  name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => (w.length > 4 && w.endsWith("es") && !w.endsWith("ses") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));

export interface RecipeFeatures {
  readonly id: string;
  readonly authorId: string;
  /** Tag ids with their group. */
  readonly tags: ReadonlyArray<{ readonly id: string; readonly group: string }>;
  readonly words: ReadonlyArray<string>;
}

export interface Seed {
  readonly id: string;
  /** 1 for a favorite; recently viewed seeds count less the older they are. */
  readonly weight: number;
}

/**
 * Scores every recipe against the seeds and picks the best, at most
 * PER_REASON per seed. Pure, so it can be tested without a database.
 */
export const rankSuggestions = (
  recipes: ReadonlyArray<RecipeFeatures>,
  seeds: ReadonlyArray<Seed>,
  exclude: ReadonlySet<string>,
  limit = SUGGESTION_LIMIT,
): Array<{ id: string; because: string; score: number }> => {
  const n = recipes.length;
  if (n === 0 || seeds.length === 0) return [];
  const byId = new Map(recipes.map((r) => [r.id, r]));

  // Inverse document frequency: a link most recipes share is worth little.
  const tagDf = new Map<string, number>();
  const wordDf = new Map<string, number>();
  for (const r of recipes) {
    for (const t of r.tags) tagDf.set(t.id, (tagDf.get(t.id) ?? 0) + 1);
    for (const w of new Set(r.words)) wordDf.set(w, (wordDf.get(w) ?? 0) + 1);
  }
  const idf = (df: number) => Math.log((n + 1) / (df + 1));
  // Pantry staples (in over a quarter of recipes) never count.
  const wordIdf = (w: string) => {
    const df = wordDf.get(w) ?? 0;
    return df > Math.max(3, n / 4) ? 0 : idf(df);
  };

  const seedFeatures = seeds.flatMap((s) => {
    const r = byId.get(s.id);
    return r ? [{ seed: s, tags: new Set(r.tags.map((t) => t.id)), words: new Set(r.words), authorId: r.authorId }] : [];
  });
  if (seedFeatures.length === 0) return [];

  const scored: Array<{ id: string; because: string; score: number }> = [];
  for (const c of recipes) {
    if (exclude.has(c.id)) continue;
    const words = new Set(c.words);
    let total = 0;
    let best = { id: "", score: 0 };
    let specific = false;
    for (const s of seedFeatures) {
      let score = 0;
      for (const t of c.tags) {
        if (!s.tags.has(t.id)) continue;
        score += (GROUP_WEIGHT[t.group] ?? 1) * idf(tagDf.get(t.id) ?? 0);
        if (t.group !== "course") specific = true;
      }
      for (const w of words) {
        if (!s.words.has(w)) continue;
        const v = wordIdf(w);
        if (v > 0) specific = true;
        score += INGREDIENT_WEIGHT * v;
      }
      if (score > 0 && c.authorId === s.authorId) score += SAME_COOK;
      score *= s.seed.weight;
      total += score;
      if (score > best.score || (score === best.score && score > 0 && s.seed.id < best.id)) best = { id: s.seed.id, score };
    }
    // Sharing only a Course tag ("Desserts") isn't enough to call it alike.
    if (total > 0 && specific) scored.push({ id: c.id, because: best.id, score: total });
  }
  scored.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));

  const picked: typeof scored = [];
  const perReason = new Map<string, number>();
  for (const s of scored) {
    if (picked.length >= limit) break;
    const count = perReason.get(s.because) ?? 0;
    if (count >= PER_REASON) continue;
    perReason.set(s.because, count + 1);
    picked.push(s);
  }
  return picked;
};

export const listSuggestions = (user: SessionUser, hidden: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const favorites = yield* sql<{ recipeId: string }>`
      SELECT recipe_id FROM favorites WHERE user_id = ${user.id} ORDER BY created_at DESC, recipe_id`;
    const recent = yield* sql<{ recipeId: string }>`
      SELECT recipe_id FROM recipe_reads WHERE user_id = ${user.id} ORDER BY updated_at DESC, recipe_id LIMIT ${RECENT_SEEDS}`;

    const basis: Suggestions["basis"] = favorites.length ? "favorites" : recent.length ? "recent" : null;
    if (!basis) return { basis, recipes: [] } satisfies Suggestions;
    const seeds: Seed[] =
      basis === "favorites"
        ? favorites.map((f) => ({ id: f.recipeId, weight: 1 }))
        : recent.map((r, i) => ({ id: r.recipeId, weight: 1 - i / (RECENT_SEEDS * 2) }));

    const recipes = yield* sql<{ id: string; userId: string }>`SELECT id, user_id FROM recipes`;
    const tags = yield* sql<{ recipeId: string; categoryId: string; tagGroup: string }>`
      SELECT rc.recipe_id, rc.category_id, c.tag_group FROM recipe_categories rc JOIN categories c ON c.id = rc.category_id`;
    const ingredients = yield* sql<{ recipeId: string; name: string }>`SELECT recipe_id, name FROM ingredients`;

    const features = new Map<string, { id: string; authorId: string; tags: Array<{ id: string; group: string }>; words: string[] }>(
      recipes.map((r) => [r.id, { id: r.id, authorId: r.userId, tags: [], words: [] }]),
    );
    for (const t of tags) features.get(t.recipeId)?.tags.push({ id: t.categoryId, group: t.tagGroup });
    for (const i of ingredients) features.get(i.recipeId)?.words.push(...ingredientWords(i.name));

    const exclude = new Set<string>([...hidden, ...favorites.map((f) => f.recipeId), ...recent.slice(0, SKIP_RECENT).map((r) => r.recipeId)]);
    for (const r of recipes) if (r.userId === user.id) exclude.add(r.id);
    for (const s of seeds) exclude.add(s.id);
    // Seeds by someone this person hid still count, but they're never named as the reason.
    const ranked = rankSuggestions([...features.values()], seeds.filter((s) => !hidden.has(s.id)), exclude);
    if (ranked.length === 0) return { basis, recipes: [] } satisfies Suggestions;

    const ids = [...new Set(ranked.flatMap((r) => [r.id, r.because]))];
    const rows = yield* sql<{ id: string; title: string; firstName: string; lastName: string | null; coverMediaId: string | null }>`
      SELECT r.id, r.title, u.first_name, u.last_name, (SELECT m.id FROM recipe_media m WHERE m.recipe_id = r.id AND m.kind = 'photo' ORDER BY m.position, m.id LIMIT 1) AS cover_media_id
      FROM recipes r JOIN users u ON u.id = r.user_id WHERE ${sql.in("r.id", ids)}`;
    const row = new Map(rows.map((r) => [r.id, r]));
    const out: Suggestion[] = [];
    for (const r of ranked) {
      const recipe = row.get(r.id);
      const because = row.get(r.because);
      if (recipe && because) out.push({ ...recipe, because: { id: because.id, title: because.title } });
    }
    return { basis, recipes: out } satisfies Suggestions;
  });

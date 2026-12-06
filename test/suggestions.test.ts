import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setFavorite } from "~/server/favorites";
import { recordRead } from "~/server/reads";
import { createRecipe } from "~/server/recipes/write";
import { ingredientWords, listSuggestions, rankSuggestions, type RecipeFeatures } from "~/server/suggestions";
import { alice, bob, query, run, seed, validRecipe } from "./edit-fixtures";

const recipe = (id: string, tags: Array<[string, string]>, words: string[] = [], authorId = "x"): RecipeFeatures => ({
  id,
  authorId,
  tags: tags.map(([tagId, group]) => ({ id: tagId, group })),
  words,
});

describe("ingredientWords", () => {
  it("keeps the words that say what a dish is", () => {
    expect(ingredientWords("2 cups fresh lemon juice")).toEqual(["lemon", "juice"]);
    expect(ingredientWords("Pecans, finely chopped (optional)")).toEqual(["pecan"]);
    expect(ingredientWords("tomatoes")).toEqual(["tomato"]);
  });
});

describe("rankSuggestions", () => {
  const recipes = [
    recipe("lemon-bars", [["dessert", "course"], ["citrus", "ingredient"]], ["lemon"]),
    recipe("key-lime", [["dessert", "course"], ["citrus", "ingredient"], ["pie", "kind"]], ["lime"]),
    recipe("lemon-bread", [["bread", "course"], ["citrus", "ingredient"]], ["lemon", "poppyseed"]),
    recipe("brownies", [["dessert", "course"]], ["cocoa"]),
    recipe("fudge", [["dessert", "course"], ["chocolate", "ingredient"]], ["cocoa"]),
    recipe("roast", [["main", "course"]], ["beef"]),
    recipe("stew", [["main", "course"]], ["beef", "carrot"]),
    recipe("salad", [["side", "course"]], ["lettuce"]),
  ];

  it("ranks by shared specific tags and ingredients, and names the reason", () => {
    const out = rankSuggestions(recipes, [{ id: "lemon-bars", weight: 1 }, { id: "roast", weight: 1 }], new Set(["lemon-bars", "roast"]));
    expect(out.map((r) => r.id)).toEqual(["lemon-bread", "key-lime", "stew"]);
    expect(out.find((r) => r.id === "stew")?.because).toBe("roast");
    expect(out.find((r) => r.id === "key-lime")?.because).toBe("lemon-bars");
  });

  it("needs more than a shared Course tag", () => {
    const out = rankSuggestions(recipes, [{ id: "brownies", weight: 1 }], new Set(["brownies"]));
    // Fudge shares cocoa; lemon bars and key lime only share "dessert".
    expect(out.map((r) => r.id)).toEqual(["fudge"]);
  });

  it("allows at most two per reason, and leaves out excluded recipes", () => {
    const out = rankSuggestions(recipes, [{ id: "lemon-bars", weight: 1 }], new Set(["lemon-bars", "key-lime"]));
    expect(out.map((r) => r.id)).toEqual(["lemon-bread"]);
    const many = [...recipes, recipe("lemon-cake", [["dessert", "course"], ["citrus", "ingredient"]], ["lemon"])];
    expect(rankSuggestions(many, [{ id: "lemon-bars", weight: 1 }], new Set(["lemon-bars"]))).toHaveLength(2);
  });

  it("returns nothing without seeds", () => {
    expect(rankSuggestions(recipes, [], new Set())).toEqual([]);
  });
});

describe("listSuggestions", () => {
  const ids: Record<string, string> = {};
  const add = async (who: typeof alice, title: string, categoryIds: string[], ingredients: string[]) => {
    ids[title] = (await run(createRecipe(who, { ...validRecipe, title, categoryIds, ingredients: ingredients.map((name) => ({ name, quantity: null })) }))).id;
  };

  beforeAll(async () => {
    await seed();
    await query`INSERT INTO categories (id, name, tag_group) VALUES ('cat-citrus', 'Citrus', 'ingredient')`;
    await add(alice, "Lemon Bars", ["cat-dessert", "cat-citrus"], ["lemon juice", "flour"]);
    await add(alice, "Key Lime Pie", ["cat-dessert", "cat-citrus"], ["lime juice", "graham crackers"]);
    await add(alice, "Fudge", ["cat-dessert", "cat-xmas"], ["chocolate chips"]);
    await add(alice, "Peppermint Bark", ["cat-dessert", "cat-xmas"], ["chocolate chips", "peppermint"]);
    await add(alice, "Pot Roast", ["cat-dinner"], ["chuck roast", "carrots"]);
    await add(alice, "Beef Stew", ["cat-dinner"], ["chuck roast", "carrots", "potatoes"]);
    await add(bob, "Lemon Bread", ["cat-dessert", "cat-citrus"], ["lemon zest", "flour"]);
  });
  beforeEach(async () => {
    await query`DELETE FROM favorites`;
    await query`DELETE FROM recipe_reads`;
  });

  it("is empty with nothing to go on", async () => {
    expect(await run(listSuggestions(bob, new Set()))).toEqual({ basis: null, recipes: [] });
  });

  it("suggests from favorites, never a favorite or the person's own recipe", async () => {
    await run(setFavorite(bob, { recipeId: ids["Lemon Bars"]!, favorite: true }));
    const out = await run(listSuggestions(bob, new Set()));
    expect(out.basis).toBe("favorites");
    expect(out.recipes.map((r) => r.title)).toEqual(["Key Lime Pie"]);
    expect(out.recipes[0]).toMatchObject({ firstName: "ALICE", because: { id: ids["Lemon Bars"], title: "Lemon Bars" } });
  });

  it("falls back to recently viewed, skipping the ones on screen", async () => {
    await run(recordRead(bob.id, ids["Pot Roast"]!, "2026-01-01T00:00:00.000Z"));
    await run(recordRead(bob.id, ids["Fudge"]!, "2026-01-02T00:00:00.000Z"));
    const out = await run(listSuggestions(bob, new Set()));
    expect(out.basis).toBe("recent");
    expect(out.recipes.map((r) => [r.title, r.because.title])).toEqual([
      ["Peppermint Bark", "Fudge"],
      ["Beef Stew", "Pot Roast"],
    ]);
  });

  it("leaves out recipes from people this person hid", async () => {
    await run(setFavorite(alice, { recipeId: ids["Key Lime Pie"]!, favorite: true }));
    expect((await run(listSuggestions(alice, new Set()))).recipes.map((r) => r.title)).toEqual(["Lemon Bread"]);
    expect((await run(listSuggestions(alice, new Set([ids["Lemon Bread"]!])))).recipes).toEqual([]);
  });
});

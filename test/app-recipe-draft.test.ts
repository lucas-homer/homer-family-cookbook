import { describe, expect, it } from "vitest";
import { splitSteps } from "~/lib/recipe-steps";
import {
  checkDraft,
  draftFromRecipe,
  emptyDraft,
  newIngredient,
  newStep,
  parseIngredientLine,
  parseIngredientList,
  sameDraft,
  toInput,
} from "../apps/app/src/lib/recipe-draft";

// The app's recipe form state (apps/app/src/lib/recipe-draft.ts) and the body
// it sends to POST/PUT /api/v1/recipes.

describe("app recipe draft", () => {
  it("turns rows into one step per line, with timers lined up with the server's steps", () => {
    const draft = {
      ...emptyDraft(),
      title: "  Biscuits ",
      ingredients: [newIngredient("2 cups", "flour"), newIngredient("", ""), newIngredient("", "salt")],
      steps: [
        newStep("Heat the oven to 450°F."),
        newStep("   "),
        newStep("1."),
        newStep("Bake 12 minutes,\nuntil golden."),
        newStep("Cool 5 minutes.", [600]),
      ],
    };
    const input = toInput(draft);
    expect(input.title).toBe("Biscuits");
    expect(input.ingredients).toEqual([{ name: "flour", quantity: "2 cups" }, { name: "salt", quantity: "" }]);
    expect(input.instructions).toBe("Heat the oven to 450°F.\nBake 12 minutes, until golden.\nCool 5 minutes.");
    expect(splitSteps(input.instructions)).toHaveLength(input.stepTimers.length);
    expect(input.stepTimers).toEqual([[], [720], [600]]);
  });

  it("reads a saved recipe back, keeping saved timers only when they match the steps", () => {
    const base = { id: "r", title: "T", servings: null, background: "Story", categoryIds: ["c"], ingredients: [{ name: "egg", quantity: null }] };
    const saved = draftFromRecipe({ ...base, instructions: "Mix.\nBake 30 minutes.", stepTimers: [[], [1200]] });
    expect(saved.steps.map((s) => s.timers)).toEqual([[], [1200]]);
    expect(saved.ingredients[0]).toMatchObject({ quantity: "", name: "egg" });
    expect(toInput(saved).stepTimers).toEqual([[], [1200]]);
    const stale = draftFromRecipe({ ...base, instructions: "Mix.\nBake 30 minutes.", stepTimers: [[60]] });
    expect(toInput(stale).stepTimers).toEqual([[], [1800]]);
    expect(sameDraft(saved, draftFromRecipe({ ...base, instructions: "Mix.\nBake 30 minutes.", stepTimers: [[], [1200]] }))).toBe(true);
  });

  it("checks the same things the server does", () => {
    expect(Object.keys(checkDraft(toInput(emptyDraft()), false)).sort()).toEqual(["categoryIds", "ingredients", "instructions", "title"]);
    const named = toInput({ ...emptyDraft(), ingredients: [newIngredient("2", "")] });
    expect(checkDraft(named, true).ingredients).toBe("Each ingredient must have a name");
  });

  it("splits ingredient lines into amount and name", () => {
    expect(parseIngredientLine("2 cups flour")).toEqual({ quantity: "2 cups", name: "flour" });
    expect(parseIngredientLine("1 1/2 tsp baking soda")).toEqual({ quantity: "1 1/2 tsp", name: "baking soda" });
    expect(parseIngredientLine("¾ cup buttermilk")).toEqual({ quantity: "¾ cup", name: "buttermilk" });
    expect(parseIngredientLine("3 eggs")).toEqual({ quantity: "3", name: "eggs" });
    expect(parseIngredientLine("a pinch of salt")).toEqual({ quantity: "a pinch", name: "salt" });
    expect(parseIngredientLine("Salt and pepper")).toEqual({ quantity: "", name: "Salt and pepper" });
    expect(parseIngredientLine("- 2-3 lb chuck roast")).toEqual({ quantity: "2-3 lb", name: "chuck roast" });
    expect(parseIngredientList("2 cups flour\n\n 1 tbsp baking powder \n")).toHaveLength(2);
  });
});

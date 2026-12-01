import { describe, expect, it } from "vitest";
import { stepTimers, toInput } from "../apps/app/src/lib/recipe-draft";
import { draftFromImport, importBanner, importProblem, setPendingImport, takePendingImport, type ImportedRecipe } from "../apps/app/src/lib/recipe-import";

// The app side of recipe import (apps/app/src/lib/recipe-import.ts): what the
// server read becomes the New recipe form, with its banner and problem text.

const TAGS = [
  { id: 7, name: "Breads", tagGroup: "course" },
  { id: 9, name: "Christmas", tagGroup: "occasion" },
];

const biscuits: ImportedRecipe = {
  title: "Buttermilk Biscuits",
  makes: "12",
  story: "From the kitchen of Aunt Ruth.",
  tags: ["breads", "Christmas", "Breads", "Unknown"],
  ingredients: [
    { qty: "2 cups", item: "flour" },
    { qty: "", item: "salt" },
  ],
  steps: ["Heat the oven to 450°F.", "Bake about 12 minutes."],
  via: "photos",
};

describe("app recipe import", () => {
  it("fills in the form, matching tag names to ids and finding timers in the steps", () => {
    const draft = draftFromImport(biscuits, TAGS);
    expect(draft.title).toBe("Buttermilk Biscuits");
    expect(draft.servings).toBe("12");
    expect(draft.background).toBe("From the kitchen of Aunt Ruth.");
    expect(draft.categoryIds).toEqual(["7", "9"]);
    expect(draft.ingredients.map((i) => [i.quantity, i.name])).toEqual([
      ["2 cups", "flour"],
      ["", "salt"],
    ]);
    expect(draft.steps.map((s) => s.text)).toEqual(biscuits.steps);
    expect(stepTimers(draft.steps[1]!)).toHaveLength(1);
    expect(toInput(draft).instructions).toContain("Bake about 12 minutes.");
  });

  it("leaves one empty row when nothing was read for a list", () => {
    const draft = draftFromImport({ ...biscuits, ingredients: [], steps: [] }, []);
    expect(draft.ingredients).toHaveLength(1);
    expect(draft.steps).toHaveLength(1);
    expect(draft.categoryIds).toEqual([]);
  });

  it("says where the form came from", () => {
    expect(importBanner(biscuits, 2)).toMatch(/^Filled in from your 2 photos\. /);
    expect(importBanner(biscuits, 1)).toMatch(/^Filled in from your photo\. /);
    expect(importBanner({ ...biscuits, via: "recipe-data" })).toMatch(/^Filled in from the link\. /);
  });

  it("explains each kind of failure", () => {
    expect(importProblem({ status: 0 }, "link").title).toBe("You're offline");
    expect(importProblem({ status: 400, fieldErrors: { url: "That isn't a web address" } }, "link")).toEqual({ title: "That link didn't work", detail: "That isn't a web address" });
    expect(importProblem({ status: 422 }, "link").title).toBe("We couldn't find a recipe there");
    expect(importProblem({ status: 422 }, "photos").title).toBe("We couldn't read that");
    expect(importProblem({ status: 503 }, "photos").title).toBe("Reading recipes is down right now");
    expect(importProblem(new Error("x"), "photos").title).toBe("Something went wrong");
    expect(importProblem({ status: 422 }, "link", "https://cooking.nytimes.com/recipes/1017-cornbread").title).toBe("That recipe needs a subscription");
    expect(importProblem({ status: 422 }, "link", "cooking.nytimes.com/recipes/1017?unlocked_article_code=abc").title).toBe("We couldn't find a recipe there");
  });

  it("hands the result over once", () => {
    setPendingImport({ draft: draftFromImport(biscuits, TAGS), banner: "b", photos: [] });
    expect(takePendingImport()?.banner).toBe("b");
    expect(takePendingImport()).toBeNull();
  });
});

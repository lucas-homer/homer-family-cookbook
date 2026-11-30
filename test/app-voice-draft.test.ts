import { describe, expect, it } from "vitest";
import { emptyDraft, newIngredient, newStep } from "../apps/app/src/lib/recipe-draft";
import { applyVoiceForm, toVoiceForm } from "../apps/app/src/lib/voice-draft";

// The app's "Talk it through" glue: Draft ⇄ the voice endpoint's form.

const tags = [
  { id: "t-breads", name: "Breads", tagGroup: "course" },
  { id: "t-xmas", name: "Christmas", tagGroup: "occasion" },
];

describe("app voice draft", () => {
  it("sends tags by name, timers in minutes, and leaves out empty rows", () => {
    const draft = {
      ...emptyDraft(),
      title: "Biscuits",
      categoryIds: ["t-breads"],
      ingredients: [newIngredient("2 cups", "flour"), newIngredient()],
      steps: [newStep("Bake 12 minutes."), newStep("Cool.", [90]), newStep("")],
    };
    expect(toVoiceForm(draft, tags)).toEqual({
      title: "Biscuits",
      tags: ["Breads"],
      makes: "",
      story: "",
      ingredients: [{ qty: "2 cups", item: "flour" }],
      steps: [{ text: "Bake 12 minutes.", timerMinutes: 12 }, { text: "Cool.", timerMinutes: 1.5 }],
    });
  });

  it("applies an answer, keeping unchanged rows and reporting what changed", () => {
    const flour = newIngredient("2 cups", "flour");
    const bake = newStep("Bake 12 minutes.");
    const draft = { ...emptyDraft(), title: "Biscuits", ingredients: [flour], steps: [bake] };
    const { draft: next, changed } = applyVoiceForm(
      draft,
      {
        title: "Biscuits",
        tags: ["breads", "Nope"],
        makes: "12",
        story: "",
        ingredients: [{ qty: "2 cups", item: "flour" }, { qty: "¾ cup", item: "buttermilk" }],
        steps: [{ text: "Bake 12 minutes.", timerMinutes: null }, { text: "Cool on a rack.", timerMinutes: 5 }],
      },
      tags,
    );
    expect(next.categoryIds).toEqual(["t-breads"]);
    expect(next.servings).toBe("12");
    expect(next.ingredients[0]).toBe(flour);
    expect(next.steps[0]).toBe(bake);
    expect(next.steps[1]).toMatchObject({ text: "Cool on a rack.", timers: [300] });
    expect([...changed].sort()).toEqual(["categoryIds", "servings", next.ingredients[1]!.key, next.steps[1]!.key].sort());
  });
});

import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { beforeAll, describe, expect, it } from "vitest";
import { AiFailed, answerOf, type AskJson } from "~/server/ai";
import { applyVoicePhrase, cleanAnswer, voicePrompt, type VoiceForm } from "~/server/recipes/voice";
import { alice, run, runError } from "./edit-fixtures";

const blank: VoiceForm = { title: "", tags: [], makes: "", story: "", ingredients: [], steps: [] };

beforeAll(() =>
  run(
    Effect.gen(function* () {
      const sql = yield* SqlClient;
      yield* sql`INSERT INTO categories (id, name, tag_group) VALUES ('v-breads', 'Breads', 'course'), ('v-xmas', 'Christmas', 'occasion')`;
    }),
  ),
);

describe("talk it through", () => {
  it("sends the phrase, form and tag names, and returns the cleaned answer", async () => {
    let seen: Parameters<AskJson>[0] | undefined;
    const ask: AskJson = (req) => {
      seen = req;
      return Effect.succeed({
        form: { ...blank, title: "Grandma's Biscuits", tags: ["breads", "Pastries"], makes: "12" },
        section: "basics",
        command: null,
        heard: "Title and makes",
      });
    };
    const result = await run(applyVoicePhrase(alice, { phrase: " It's Grandma's biscuits, a bread, makes a dozen ", section: "basics", form: blank }, ask));
    expect(result).toEqual({ form: { ...blank, title: "Grandma's Biscuits", tags: ["Breads"], makes: "12" }, section: "basics", command: null, heard: "Title and makes" });
    expect(seen!.messages[0]!.content).toContain("Course tags: Breads");
    expect(seen!.messages[0]!.content).toContain("Other tags: Christmas");
    expect(seen!.messages[1]!.content).toContain('"""It\'s Grandma\'s biscuits, a bread, makes a dozen"""');
  });

  it("rejects an empty phrase before asking the model", async () => {
    const ask: AskJson = () => Effect.die("should not be called");
    const error = await runError(applyVoicePhrase(alice, { phrase: "  ", section: "basics", form: blank }, ask));
    expect(error).toMatchObject({ _tag: "InvalidInput" });
  });

  it("passes model failures through for the route to answer 503", async () => {
    const ask: AskJson = () => Effect.fail(new AiFailed({ reason: "unavailable" }));
    expect(await runError(applyVoicePhrase(alice, { phrase: "two cups flour", section: "ingredients", form: blank }, ask))).toMatchObject({ _tag: "AiFailed" });
  });

  it("cleans a sloppy answer: bad timers, unknown section, missing fields", () => {
    const sent = { section: "steps" as const, form: { ...blank, title: "Kept" } };
    const out = cleanAnswer(
      {
        form: { steps: [{ text: "Bake", timerMinutes: "12" }, { text: "Rest", timerMinutes: -1 }, { text: "", timerMinutes: 3 }], ingredients: [{ qty: 2, item: "eggs" }] },
        section: "dessert",
        command: "jump",
      },
      sent,
      [],
    );
    expect(out.form.title).toBe("Kept");
    expect(out.form.steps).toEqual([{ text: "Bake", timerMinutes: 12 }, { text: "Rest", timerMinutes: null }]);
    expect(out.form.ingredients).toEqual([{ qty: "2", item: "eggs" }]);
    expect(out).toMatchObject({ section: "steps", command: null, heard: "Updated" });
  });

  it("reads JSON from the shapes Workers AI answers in", () => {
    expect(answerOf({ response: { a: 1 } })).toEqual({ a: 1 });
    expect(answerOf({ response: '```json\n{"a":2}\n```' })).toEqual({ a: 2 });
    expect(answerOf({ choices: [{ message: { content: 'Sure! {"a":3} Hope that helps' } }] })).toEqual({ a: 3 });
  });

  it("answers bare commands without the model", async () => {
    const ask: AskJson = () => Effect.die("should not be called");
    const form = { ...blank, title: "Lemon Bars" };
    const say = (phrase: string, section: "basics" | "ingredients" | "steps") => run(applyVoicePhrase(alice, { phrase, section, form }, ask));
    expect(await say("Okay, next.", "basics")).toEqual({ form, section: "ingredients", command: "next", heard: "On to Ingredients" });
    expect(await say("next", "ingredients")).toMatchObject({ section: "steps", command: "next" });
    expect(await say("Next step.", "steps")).toEqual({ form, section: "steps", command: null, heard: "Ready for the next step" });
    expect(await say("go back to ingredients", "steps")).toMatchObject({ section: "ingredients", command: "back" });
    expect(await say("That's it.", "steps")).toMatchObject({ section: "steps", command: "done" });
    expect(await say("done", "ingredients")).toMatchObject({ command: "done" });
  });

  it("asks the model when a command comes with more words", async () => {
    let asked = 0;
    const ask: AskJson = () => {
      asked++;
      return Effect.succeed({ form: {}, section: "steps", command: null, heard: "" });
    };
    await run(applyVoicePhrase(alice, { phrase: "next step, bake it twenty minutes", section: "steps", form: blank }, ask));
    await run(applyVoicePhrase(alice, { phrase: "oh, add the zest of one lemon", section: "ingredients", form: blank }, ask));
    expect(asked).toBe(2);
  });

  it("keeps fields the model leaves out of a partial answer", () => {
    const sent = { section: "ingredients" as const, form: { ...blank, title: "Kept", ingredients: [{ qty: "1 cup", item: "flour" }] } };
    const out = cleanAnswer({ form: { ingredients: [{ qty: "1 cup", item: "flour" }, { qty: "2", item: "eggs" }] }, section: "ingredients", command: null, heard: "Added eggs" }, sent, []);
    expect(out.form).toEqual({ ...sent.form, ingredients: [{ qty: "1 cup", item: "flour" }, { qty: "2", item: "eggs" }] });
  });

  it("adds new ingredient and step rows after the ones already there", () => {
    const sent = { section: "ingredients" as const, form: { ...blank, ingredients: [{ qty: "2 cups", item: "flour" }], steps: [{ text: "Mix.", timerMinutes: null }] } };
    const out = cleanAnswer({ form: { ingredientsAdd: [{ qty: "1 ½ cups", item: "milk" }], stepsAdd: [{ text: "Bake.", timerMinutes: 20 }] } }, sent, []);
    expect(out.form.ingredients).toEqual([{ qty: "2 cups", item: "flour" }, { qty: "1 ½ cups", item: "milk" }]);
    expect(out.form.steps).toEqual([{ text: "Mix.", timerMinutes: null }, { text: "Bake.", timerMinutes: 20 }]);
    const fixed = cleanAnswer({ form: { ingredients: [{ qty: "2 cups", item: "bread flour" }] } }, { ...sent, phrase: "actually make that bread flour" }, []);
    expect(fixed.form.ingredients).toEqual([{ qty: "2 cups", item: "bread flour" }]);
  });

  it("never lets a shorter list wipe rows unless the cook asked to remove", () => {
    const form = { ...blank, ingredients: [{ qty: "1", item: "onion" }, { qty: "2", item: "carrots" }] };
    expect(cleanAnswer({ form: { ingredients: [] } }, { section: "ingredients", form, phrase: "diced" }, []).form.ingredients).toEqual(form.ingredients);
    expect(cleanAnswer({ form: { ingredients: [{ qty: "1", item: "onion" }] } }, { section: "ingredients", form, phrase: "take out the carrots" }, []).form.ingredients).toEqual([
      { qty: "1", item: "onion" },
    ]);
    expect(cleanAnswer({ form: { ingredients: [{ qty: "1", item: "onion" }, { qty: "2", item: "carrots, diced" }] } }, { section: "ingredients", form, phrase: "diced" }, []).form.ingredients[1]).toEqual({
      qty: "2",
      item: "carrots, diced",
    });
  });

  it("adds a whole list's new rows instead of replacing rows when nothing was corrected", () => {
    const oil = { qty: "2 tbsp", item: "olive oil" };
    const form = { ...blank, ingredients: [oil] };
    // The model answered "1 small onion" with a one-row list that dropped the oil.
    expect(cleanAnswer({ form: { ingredients: [{ qty: "1", item: "small onion" }] } }, { section: "ingredients", form, phrase: "1 small onion" }, []).form.ingredients).toEqual([
      oil,
      { qty: "1", item: "small onion" },
    ]);
    // Rows repeated from the form aren't added twice.
    const onion = { qty: "1", item: "small onion" };
    const two = { ...blank, ingredients: [oil, onion] };
    expect(
      cleanAnswer({ form: { ingredients: [oil, onion, { qty: "2", item: "carrots" }] } }, { section: "ingredients", form: two, phrase: "2 carrots" }, []).form.ingredients,
    ).toEqual([oil, onion, { qty: "2", item: "carrots" }]);
    // It can still finish the last row.
    expect(
      cleanAnswer({ form: { ingredients: [oil, { qty: "1", item: "small onion, diced" }] } }, { section: "ingredients", form: two, phrase: "diced" }, []).form.ingredients,
    ).toEqual([oil, { qty: "1", item: "small onion, diced" }]);
    // A correction takes the list as written.
    expect(
      cleanAnswer({ form: { ingredients: [{ qty: "3 tbsp", item: "olive oil" }, onion] } }, { section: "ingredients", form: two, phrase: "actually 3 tablespoons of oil" }, []).form.ingredients,
    ).toEqual([{ qty: "3 tbsp", item: "olive oil" }, onion]);
  });

  it("keeps earlier steps when a dictated step says remove or not (Dec 1 log)", () => {
    const step = (text: string) => ({ text, timerMinutes: null });
    const steps = [
      step("In a medium bowl, combine the flour, baking powder and salt. Set aside."),
      step("To the bowl of a stand mixer fitted with the paddle attachment, add the butter and sugar."),
      step("Mix on medium speed until combined, about 1 minute."),
      step("Divide in half and refrigerate for 1 hour."),
      step("Flour a large piece of parchment paper and remove the red dough from the fridge."),
      step("Place the white dough on a second piece of parchment and chill for 10 more minutes."),
    ];
    const form = { ...blank, steps };
    const added = step("Remove both sheets of chilled dough from the fridge. Brush the egg white mixture lightly across the red dough.");
    const phrase =
      "minutes. Remove both sheets of chilled dough from the fridge using a pastry brush brush the egg white mixture, very lightly across the top of the red dough refrigerate when not using";
    // The model answered with a "whole" steps list holding only the new step.
    expect(cleanAnswer({ form: { steps: [added] } }, { section: "steps", form, phrase }, []).form.steps).toEqual([...steps, added]);
    // Or with the old steps minus one, plus the new one.
    expect(cleanAnswer({ form: { steps: [...steps.slice(0, 5), added] } }, { section: "steps", form, phrase }, []).form.steps).toEqual([...steps, added]);
    // A real removal still works.
    expect(cleanAnswer({ form: { steps: steps.slice(0, 5) } }, { section: "steps", form, phrase: "remove that last step" }, []).form.steps).toEqual(steps.slice(0, 5));
    expect(cleanAnswer({ form: { steps: [] } }, { section: "steps", form, phrase: "remove all the steps" }, []).form.steps).toEqual([]);
    // And so does a correction to one step.
    const fixed = step("Mix on low speed until combined, about 1 minute.");
    const corrected = [...steps.slice(0, 2), fixed, ...steps.slice(3)];
    expect(cleanAnswer({ form: { steps: corrected } }, { section: "steps", form, phrase: "actually mix on low speed" }, []).form.steps).toEqual(corrected);
  });

  it("edits one row in place on an already-filled (imported) recipe", () => {
    const step = (text: string, timerMinutes: number | null = null) => ({ text, timerMinutes });
    const steps = [
      step("Preheat the oven to 350°F and grease a 9x13 pan."),
      step("Whisk the flour, sugar, baking soda and salt together."),
      step("Stir in the buttermilk and melted butter until just combined."),
      step("Bake for 20 minutes, until golden.", 20),
    ];
    const ingredients = [
      { qty: "2 cups", item: "flour" },
      { qty: "1 cup", item: "sugar" },
      { qty: "1 cup", item: "buttermilk" },
    ];
    const form = { ...blank, title: "Buttermilk Cake", steps, ingredients };
    const swap = <T,>(rows: readonly T[], i: number, row: T) => rows.map((r, j) => (j === i ? row : r));

    // "instead" corrects without "actually": the changed step stays in its place, not added at the end.
    const hotter = swap(steps, 0, step("Preheat the oven to 375°F and grease a 9x13 pan."));
    expect(cleanAnswer({ form: { steps: hotter } }, { section: "steps", form, phrase: "preheat to 375 instead" }, []).form.steps).toEqual(hotter);

    // Naming the step is enough, with no correcting word at all.
    const longer = swap(steps, 3, step("Bake for 25 minutes, until golden.", 25));
    expect(cleanAnswer({ form: { steps: longer } }, { section: "steps", form, phrase: "for step four bake it 25 minutes" }, []).form.steps).toEqual(longer);
    expect(cleanAnswer({ form: { steps: longer } }, { section: "steps", form, phrase: "the last step is 25 minutes" }, []).form.steps).toEqual(longer);

    // An amount: same ingredient, new quantity.
    const more = swap(ingredients, 0, { qty: "3 cups", item: "flour" });
    expect(cleanAnswer({ form: { ingredients: more } }, { section: "ingredients", form, phrase: "make it three cups of flour" }, []).form.ingredients).toEqual(more);
    expect(cleanAnswer({ form: { ingredients: more } }, { section: "ingredients", form, phrase: "three cups of flour not two" }, []).form.ingredients).toEqual(more);

    // A new step that only shares a position with an old one is still added, never swapped in (the Dec 1 bug).
    const unrelated = swap(steps, 3, step("Let it cool in the pan, then remove and slice."));
    expect(cleanAnswer({ form: { steps: unrelated } }, { section: "steps", form, phrase: "let it cool in the pan then remove and slice" }, []).form.steps).toEqual([
      ...steps,
      step("Let it cool in the pan, then remove and slice."),
    ]);
  });

  it("puts a correction answered as only the changed step back in its place (Dec 1 NYT white beans log)", () => {
    const step = (text: string, timerMinutes: number | null = null) => ({ text, timerMinutes });
    const pressure = (n: number) =>
      `Add the stock, using 7 cups if you have a 6-quart pressure cooker or 8 cups if you have an 8-quart pressure cooker. Season with ½ teaspoon salt. Stir in the beans, wheat berries and Parmesan rind. Cover and set steam valve to sealed position. Pressure cook on high for ${n} minutes.`;
    const steps = [
      step("Using the sauté function, heat the oil. Add the onion, carrot and celery and cook, stirring, until softened, about 5 minutes.", 5),
      step(pressure(70), 70),
      step("Allow the pressure to release naturally for 15 minutes, then manually release the remaining pressure.", 15),
      step("Before serving, discard the Parmesan rind, season with salt and pepper, and drizzle with olive oil."),
    ];
    const form = { ...blank, title: "Pressure Cooker White Beans", steps };
    const fixed = [steps[0]!, step(pressure(80), 80), steps[2]!, steps[3]!];
    // The model answered steps with only the edited step; it used to be added as a fifth step.
    for (const phrase of ["Instead of 70 minutes, I always do 80 minutes", "Instead of 70 minutes I usually do 80 minutes upfront"]) {
      expect(cleanAnswer({ form: { steps: [step(pressure(80), 80)] } }, { section: "steps", form, phrase }, []).form.steps).toEqual(fixed);
    }
    // A changed number the cook didn't say isn't taken.
    expect(cleanAnswer({ form: { steps: [step(pressure(90), 90)] } }, { section: "steps", form, phrase: "Instead of 70 minutes, I always do 80 minutes" }, []).form.steps).toEqual(steps);
  });

  it("corrects one detail on an imported-size recipe and leaves every other row as it was", () => {
    const step = (text: string, timerMinutes: number | null = null) => ({ text, timerMinutes });
    const ingredients = [
      ["2 ½ cups", "all-purpose flour"], ["1 tbsp", "baking powder"], ["1 tsp", "baking soda"], ["1 tsp", "kosher salt"],
      ["2 tbsp", "sugar"], ["1 cup", "cold unsalted butter, cubed"], ["1 ¼ cups", "buttermilk, cold"], ["1", "large egg"],
      ["2 tbsp", "heavy cream"], ["1 tbsp", "honey"], ["", "flaky salt"], ["2 tbsp", "melted butter"],
    ].map(([qty, item]) => ({ qty: qty!, item: item! }));
    const steps = [
      step("Preheat the oven to 425°F and line a baking sheet with parchment."),
      step("Whisk the flour, baking powder, baking soda, salt and sugar in a large bowl."),
      step("Cut in the cold butter with a pastry cutter until it looks like coarse crumbs."),
      step("Stir in the buttermilk with a fork until a shaggy dough forms."),
      step("Turn the dough out onto a floured counter and pat it into a rectangle."),
      step("Fold it in thirds like a letter, then pat it out again. Repeat twice."),
      step("Pat the dough 1 inch thick and cut out rounds with a floured cutter."),
      step("Place the biscuits on the baking sheet so they just touch."),
      step("Chill for 15 minutes.", 15),
      step("Brush the tops with the egg beaten with the cream."),
      step("Bake for 15 minutes, until tall and golden.", 15),
      step("Brush with honey butter and sprinkle with flaky salt."),
    ];
    const form = { ...blank, title: "Buttermilk Biscuits", tags: ["Breads", "Christmas"], makes: "10", story: "From the back of the flour bag.", ingredients, steps };
    const swap = <T,>(rows: readonly T[], i: number, row: T) => rows.map((r, j) => (j === i ? row : r));
    const tags = [{ name: "Breads" }, { name: "Christmas" }, { name: "Easter" }];

    // Change one step. The model also "tidied" step 2 on the way; that rewording is put back.
    const hotter = swap(steps, 0, step("Preheat the oven to 450°F and line a baking sheet with parchment."));
    const tidied = swap(hotter, 1, step("Whisk together the flour, baking powder, baking soda, salt and sugar in a big bowl."));
    expect(cleanAnswer({ form: { steps: tidied } }, { section: "steps", form, phrase: "change the oven to 450" }, tags).form).toEqual({ ...form, steps: hotter });

    // Change one step by its number, with a new timer.
    const longer = swap(steps, 10, step("Bake for 18 minutes, until tall and golden.", 18));
    expect(cleanAnswer({ form: { steps: longer } }, { section: "steps", form, phrase: "step eleven should be 18 minutes" }, tags).form).toEqual({ ...form, steps: longer });

    // Fix one amount. The model also rewrote another row's amount; that is put back.
    const more = swap(ingredients, 6, { qty: "1 ½ cups", item: "buttermilk, cold" });
    const sloppy = swap(more, 0, { qty: "2.5 cups", item: "all-purpose flour" });
    expect(cleanAnswer({ form: { ingredients: sloppy } }, { section: "ingredients", form, phrase: "make the buttermilk one and a half cups" }, tags).form).toEqual({ ...form, ingredients: more });

    // Spoken units and number words match the row's short form.
    const sweeter = swap(ingredients, 9, { qty: "2 tbsp", item: "honey" });
    expect(cleanAnswer({ form: { ingredients: sweeter } }, { section: "ingredients", form, phrase: "actually two tablespoons of honey" }, tags).form.ingredients).toEqual(sweeter);

    // Swap a tag: the other tag and the rest of the recipe stay.
    expect(
      cleanAnswer({ form: { tagsRemove: ["Christmas"], tagsAdd: ["Easter"] } }, { section: "basics", form, phrase: "not Christmas, Easter" }, tags).form,
    ).toEqual({ ...form, tags: ["Breads", "Easter"] });

    // A list that rewords rows nobody mentioned changes nothing.
    const reworded = swap(steps, 7, step("Put the biscuits on the sheet so they just touch."));
    expect(cleanAnswer({ form: { steps: reworded } }, { section: "steps", form, phrase: "and serve them warm" }, tags).form.steps).toEqual(steps);
  });

  it("doesn't let a misheard word clear fields or take tags off", async () => {
    const tags = [{ name: "Mains" }, { name: "Appetizers" }, { name: "Desserts" }];
    const form = { ...blank, title: "Escarole Soup", tags: ["Mains", "Appetizers"], story: "Found it." };
    const sent = { section: "basics" as const, form, phrase: "it yields 4 to 6" };
    const out = cleanAnswer({ form: { title: "", story: "", tagsRemove: ["Mains", "Appetizers"], makes: "4 to 6 servings" } }, sent, tags);
    expect(out.form).toMatchObject({ title: "Escarole Soup", story: "Found it.", tags: ["Mains", "Appetizers"], makes: "4 to 6 servings" });
    expect(cleanAnswer({ form: { tagsRemove: ["Appetizers"] } }, { ...sent, phrase: "not an appetizer" }, tags).form.tags).toEqual(["Mains"]);
    expect(cleanAnswer({ form: { tagsRemove: ["Mains", "Appetizers"] } }, { ...sent, phrase: "remove all the tags" }, tags).form.tags).toEqual([]);
    expect(cleanAnswer({ form: { title: "" } }, { ...sent, phrase: "clear the title" }, tags).form.title).toBe("");
    const ask: AskJson = () => Effect.die("should not be called");
    expect(await run(applyVoicePhrase(alice, { phrase: "No.", section: "basics", form }, ask))).toMatchObject({ form, heard: "Didn't catch that" });
  });

  it("adds and removes tags without dropping the others", () => {
    const tags = [{ name: "Breads" }, { name: "Christmas" }, { name: "Desserts" }];
    const sent = { section: "basics" as const, form: { ...blank, tags: ["Desserts", "Christmas"] }, phrase: "not a dessert, it's a bread" };
    expect(cleanAnswer({ form: { tagsAdd: ["breads"], tagsRemove: ["Desserts"] } }, sent, tags).form.tags).toEqual(["Christmas", "Breads"]);
    expect(cleanAnswer({ form: { tagsAdd: ["Christmas", "Nope"] } }, sent, tags).form.tags).toEqual(["Desserts", "Christmas"]);
    expect(cleanAnswer({ form: {} }, sent, tags).form.tags).toEqual(["Desserts", "Christmas"]);
  });

  it("adds storyAdd to the end of the story", () => {
    const sent = { section: "basics" as const, form: { ...blank, story: "Grandma made these." } };
    expect(cleanAnswer({ form: { storyAdd: "Every Sunday." }, section: "basics" }, sent, []).form.story).toBe("Grandma made these. Every Sunday.");
    expect(cleanAnswer({ form: { story: "Mom made these.", storyAdd: "" }, section: "basics" }, sent, []).form.story).toBe("Mom made these.");
    expect(cleanAnswer({ form: { storyAdd: "From the NYT." }, section: "basics" }, { ...sent, form: blank }, []).form.story).toBe("From the NYT.");
  });

  it("builds a prompt with the section and form", () => {
    const [, user] = voicePrompt({ phrase: "next", section: "ingredients", form: blank }, []);
    expect(user!.content).toContain("Current section: ingredients");
  });
});

describe("suggesting a new tag's group", () => {
  it("asks with the cookbook's tags as examples and keeps only a real group", async () => {
    const { suggestTagGroup } = await import("~/server/categories/suggest-group");
    let prompt = "";
    const ask = (group: string): AskJson => (req) => {
      prompt = String(req.messages[0]!.content);
      return Effect.succeed({ group });
    };
    expect(await run(suggestTagGroup(alice, { name: "Brioche" }, ask("course")))).toEqual({ tagGroup: "course" });
    expect(prompt).toContain("- course (Course): Breads");
    expect(prompt).toContain("- occasion (Occasion): Christmas");
    expect(prompt).not.toContain("other");
    expect(prompt).toContain('new tag called "Brioche"');
    expect(await run(suggestTagGroup(alice, { name: "Brioche" }, ask("none")))).toEqual({ tagGroup: null });
    expect(await run(suggestTagGroup(alice, { name: "Brioche" }, ask("other")))).toEqual({ tagGroup: null });
    const error = await runError(suggestTagGroup(alice, { name: " " }, ask("course")));
    expect(error._tag).toBe("InvalidInput");
  });
});

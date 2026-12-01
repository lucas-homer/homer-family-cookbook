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

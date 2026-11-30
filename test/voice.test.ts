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
    expect(await runError(applyVoicePhrase(alice, { phrase: "next", section: "basics", form: blank }, ask))).toMatchObject({ _tag: "AiFailed" });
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

  it("builds a prompt with the section and form", () => {
    const [, user] = voicePrompt({ phrase: "next", section: "ingredients", form: blank }, []);
    expect(user!.content).toContain("Current section: ingredients");
  });
});

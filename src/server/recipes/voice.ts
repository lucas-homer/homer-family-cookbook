import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import type { AskJson, ChatMessage } from "../ai";
import type { SessionUser } from "../auth/current-user";
import { decodeInput } from "../input";

// "Talk it through": the app hears one phrase at a time and sends it here with
// the form so far. A model applies the phrase to the form and says which
// section the cook is in now. The prompt is the one tried in the Voice Recipe
// Lab. Nothing is saved: the app shows the result, and the cook saves it.

export const MAX_PHRASE = 1_000;
const MAX_ROWS = 100;

const Str = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const Section = Schema.Literals(["basics", "ingredients", "steps"]);
export type VoiceSection = typeof Section.Type;

const VoiceForm = Schema.Struct({
  title: Str(200),
  tags: Schema.Array(Str(100)).check(Schema.isMaxLength(40)),
  makes: Str(100),
  story: Str(10_000),
  ingredients: Schema.Array(Schema.Struct({ qty: Str(100), item: Str(200) })).check(Schema.isMaxLength(MAX_ROWS)),
  steps: Schema.Array(Schema.Struct({ text: Str(2_000), timerMinutes: Schema.NullOr(Schema.Number) })).check(Schema.isMaxLength(MAX_ROWS)),
});
export type VoiceForm = typeof VoiceForm.Type;

const VoiceInput = Schema.Struct({
  phrase: Schema.Trim.check(Schema.isMinLength(1, { message: "Say something first" }), Schema.isMaxLength(MAX_PHRASE)),
  section: Section,
  form: VoiceForm,
});

export type VoiceResult = {
  form: VoiceForm;
  section: VoiceSection;
  command: "next" | "back" | "done" | null;
  heard: string;
};

const INGREDIENT_ROWS = { type: "array", items: { type: "object", properties: { qty: { type: "string" }, item: { type: "string" } }, required: ["qty", "item"] } };
const STEP_ROWS = { type: "array", items: { type: "object", properties: { text: { type: "string" }, timerMinutes: { type: ["number", "null"] } }, required: ["text", "timerMinutes"] } };

// What the model must answer. Kept small: Workers AI checks it in JSON mode.
const ANSWER_SCHEMA = {
  type: "object",
  properties: {
    form: {
      type: "object",
      properties: {
        title: { type: "string" },
        tagsAdd: { type: "array", items: { type: "string" } },
        tagsRemove: { type: "array", items: { type: "string" } },
        makes: { type: "string" },
        story: { type: "string" },
        storyAdd: { type: "string" },
        ingredients: INGREDIENT_ROWS,
        ingredientsAdd: INGREDIENT_ROWS,
        steps: STEP_ROWS,
        stepsAdd: STEP_ROWS,
      },
    },
    section: { type: "string", enum: ["basics", "ingredients", "steps"] },
    command: { type: ["string", "null"], enum: ["next", "back", "done", null] },
    heard: { type: "string" },
  },
  required: ["form", "section", "command", "heard"],
};

export function voicePrompt(input: { phrase: string; section: VoiceSection; form: VoiceForm }, tags: ReadonlyArray<{ name: string; tagGroup: string }>): ChatMessage[] {
  const courses = tags.filter((t) => t.tagGroup === "course").map((t) => t.name);
  const others = tags.filter((t) => t.tagGroup !== "course").map((t) => t.name);
  const system = `You turn what a home cook says out loud into updates to a recipe form in a family cookbook app. The cook talks one phrase at a time while the app listens.

Rules:
- Apply the phrase to the form. Keep everything already there unless the phrase changes or removes it.
- In "form", return only the fields this phrase changes, each in full (a changed list comes back whole, every row). Leave out fields that stay the same: {} when nothing changed.
- Basics: title (Title Case), tags (only names from the lists below, spelled exactly; see Tags), makes (servings or count as short text, e.g. "16" or "6 to 8 servings"), story (where the recipe came from and who made it, written as clean cookbook sentences in the cook's voice: keep every fact and name, drop asides and filler like "there's not much of a story", "um", "so"). E.g. "and there's not much of a story Chelsea just found it on the New York Times cooking app" → "Chelsea found this on the New York Times Cooking app."
- Story grows: put new story sentences in "storyAdd" (just the new words) and the app adds them to the end. In Basics, a sentence that isn't a title, tag or amount is more story. Use "story" (the whole new text) only when the cook corrects or removes what's there.
- Spell food words correctly (escarole, not "escarle").
- A phrase that is only "no", "yes", "okay" or a fragment you can't place changes nothing: return "form": {} and say so in heard.
- If the cook names a tag that isn't in the lists, don't add anything for it and say so in heard (e.g. "No Soup tag").
- The phrase comes from speech recognition and can mishear words. Fix a word that is clearly misheard for a cooking context ("lagoons" → "legumes", "time" → "thyme"), and leave anything you're unsure of as heard.
- Tags: never send the tag list. Send "tagsAdd" (tags to add) and "tagsRemove" (tags to take off); the app keeps every other tag. A recipe can have many tags: add every tag the cook names, several at once if they say several.
- Every recipe needs at least one Course tag. Pick the Course the cook names or clearly means (a bread → Breads). Add other tags only when the cook says the tag's name or a clear synonym (never guess a Holiday, Ingredient or person tag from the title).
- Tag corrections: "not Desserts, Breads" or "take off Christmas" → tagsRemove the wrong one, tagsAdd the right one. "Remove all the tags" → tagsRemove every current tag.
- Lists grow: put new rows in "ingredientsAdd" / "stepsAdd" (only the new rows) and the app adds them to the end. Send the whole "ingredients" or "steps" list only to change or remove rows already there.
- Ingredients: rows of {qty, item}. qty is every amount the cook said, written short: "2 cups", "1 tbsp", "1 ½ cups", "¾ cup", "3 lb", "2 to 3", "1 (14-ounce) can", "1 large or 2 small" (alternatives stay in one row), "" only when no amount was said (e.g. salt and pepper). Never drop or round an amount. item is the ingredient with its prep words, as said: "cold butter, cubed", "large eggs, beaten". One ingredient per row; split lists.
- Speech arrives in pieces, so a phrase may finish the last row: if the last ingredient has an amount but no item, or the phrase starts mid-ingredient ("of flour", "chopped"), complete that row (send the whole list) instead of adding a new one.
- Steps: rows of {text, timerMinutes}. text is a clean imperative sentence or two. timerMinutes is a number when the step names a cooking, baking, resting or chilling time (use the lower end of a range), else null. Keep times in text as said, ranges too ("bake 20 to 25 minutes"). Oven temps as "450°F".
- Words inside a dictated step are cooking instructions, not edits: "Remove the dough from the fridge", "drop spoonfuls", "do not overmix" are new step text. Only remove or change rows when the cook talks about the form itself ("remove that last step", "scratch the second step").
- Corrections ("actually", "wait, no", "make that", "scratch that") change the earlier value instead of adding a new one.
- Commands: "next" moves basics → ingredients → steps. "next step" while in steps just means the following words are a new step (no command). "go back to X" moves to that section (command "back"). "that's it" / "done" / "we're done" finishes (command "done"). Return the command and the resulting section.
- Put new ingredients and steps in the section the cook is in, unless the phrase clearly belongs elsewhere.
- Ignore filler words. Never invent details the cook did not say.
- heard: a few words on what changed, e.g. "Added 3 ingredients".

Course tags: ${courses.join(", ") || "(none)"}
Other tags: ${others.join(", ") || "(none)"}

Reply with only JSON, e.g. {"form":{"ingredientsAdd":[{"qty":"2 cups","item":"flour"}]},"section":"ingredients","command":null,"heard":"Added flour"}`;
  const user = `Current section: ${input.section}
Current form (JSON):
${JSON.stringify(input.form)}

New phrase the cook just said:
"""${input.phrase}"""`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : v == null ? "" : String(v).slice(0, max));

/** The model's answer, made safe: only known tags, sane timers, known sections. Falls back to the form as sent. */
export function cleanAnswer(answer: unknown, sent: { section: VoiceSection; form: VoiceForm; phrase?: string }, tags: ReadonlyArray<{ name: string }>): VoiceResult {
  const a = (answer ?? {}) as Record<string, unknown>;
  const f = (a.form ?? {}) as Record<string, unknown>;
  // A whole list that comes back shorter loses rows. Take it only when the
  // cook asked to remove something; otherwise keep the rows as they were (a
  // model once answered [] to "diced" and wiped every ingredient).
  const removing = /\b(remove|delete|take (it |that |them )?(out|off)|scratch|get rid|drop|clear|no more|leave out|without)\b/i.test(sent.phrase ?? "");
  // Clearing a field or taking tags off needs the cook to have said so: a
  // misheard "No" once cleared the title and every tag.
  const clearing = removing || /\b(clear|erase|blank|empty|start over)\b/i.test(sent.phrase ?? "");
  const said = (name: string) => {
    const p = (sent.phrase ?? "").toLowerCase();
    const n = name.toLowerCase();
    return p.includes(n) || p.includes(n.replace(/s$/, "")) || n.split(/[ &]+/).some((w) => w.length > 3 && p.includes(w.replace(/s$/, "")));
  };
  const keepText = (next: string, old: string) => (next === "" && old !== "" && !clearing ? old : next);
  // The model sometimes answers a new ingredient with the whole list instead
  // of ingredientsAdd, and gets that list wrong ("1 small onion" once replaced
  // the olive oil row). Take a whole list as written only when the cook
  // corrected or removed something; otherwise keep every row there and add
  // the list's new rows, letting it finish only the last row ("diced").
  // Words that plainly revise what's on the form, for replacing a row (not
  // "wait" or "instead", which recipe steps use: "wait 10 minutes").
  const revising = /\b(actually|scratch that|make (that|it)|change|i meant|meant to say|replace|should be|wrong|fix|correction)\b|\b(no|wait),? (no|wait)\b/i.test(sent.phrase ?? "");
  const correcting = removing || /\b(actually|instead|make (that|it)|change|wait|scratch|correct|not|no|meant|replace|rather|fix|should be|wrong)\b/i.test(sent.phrase ?? "");
  // Two keys name the same row when one holds the other (a light rewording).
  const near = (a: string, b: string) => a === b || a.includes(b) || b.includes(a);
  const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
  // Editing a filled form (an imported recipe, or the edit screen): "preheat
  // to 375 instead", "for step four bake it 25 minutes", "make it three cups
  // of flour". The model answers the whole list with one row changed. Take a
  // changed row only in its own place, only when it still reads like the row
  // it replaces, and only when what changed is something the cook said; put
  // any other row the model reworded back as it was.
  const NUMBERS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12", fifteen: "15", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60", half: "½", quarter: "¼", tablespoon: "tbsp", teaspoon: "tsp", ounce: "oz", pound: "lb", minute: "min", hour: "hr", degree: "°" };
  const word = (w: string) => NUMBERS[w] ?? NUMBERS[w.replace(/s$/, "")] ?? (w.length > 3 ? w.replace(/s$/, "") : w);
  const wordSet = (s: string) => new Set(words(s).split(" ").filter(Boolean).map(word));
  const saidWords = wordSet(sent.phrase ?? "");
  const inPlace = <T,>(next: readonly T[], old: readonly T[], text: (r: T) => string): readonly T[] | null => {
    if (next.length !== old.length || !old.length) return null;
    let unlike = false;
    let asked = 0;
    const out = old.map((o, i) => {
      const n = next[i]!;
      if (text(n) === text(o)) return o;
      const before = wordSet(text(o));
      const after = wordSet(text(n));
      const shared = [...after].filter((w) => before.has(w)).length;
      const alike = shared / Math.max(before.size, after.size, 1) >= 0.5;
      const added = [...after].filter((w) => !before.has(w));
      if (!alike) unlike = true;
      if (!alike || !added.some((w) => saidWords.has(w))) return o;
      asked++;
      return n;
    });
    // A row that reads nothing like the one it replaces is a new row the
    // model put in the wrong place (the Dec 1 bug): leave it to the merge.
    // An explicit "actually…" whose words we can't match (the model may
    // paraphrase) keeps the older rule below.
    return unlike || (!asked && revising) ? null : out;
  };
  // The model sometimes answers a correction with only the row it changed
  // (Dec 1: "instead of 70 minutes, I always do 80" came back as a one-step
  // list, and the merge below added it as a copy of step 2). Put each such
  // row in the place of the row it reads like, when what changed is
  // something the cook said; a change they didn't say is dropped. Only for a
  // correction ("instead", "actually"): otherwise a new step that reads like
  // an old one ("bake 10 more minutes") is just new. Any row that matches
  // nothing leaves it to the merge.
  const patch = <T,>(next: readonly T[], old: readonly T[], text: (r: T) => string): readonly T[] | null => {
    if (!correcting || !next.length || next.length >= old.length) return null;
    const out = [...old];
    const used = new Set<number>();
    let changed = 0;
    for (const n of next) {
      const after = wordSet(text(n));
      let best = -1;
      let bestScore = 0;
      old.forEach((o, i) => {
        if (used.has(i)) return;
        const before = wordSet(text(o));
        const shared = [...after].filter((w) => before.has(w)).length;
        const score = shared / Math.max(before.size, after.size, 1);
        if (score > bestScore) [best, bestScore] = [i, score];
      });
      if (best < 0 || bestScore < 0.5) return null;
      used.add(best);
      if (text(n) === text(old[best]!)) continue;
      changed++;
      const before = wordSet(text(old[best]!));
      if ([...after].some((w) => !before.has(w) && saidWords.has(w))) out[best] = n;
    }
    // Rows that all came back as they were are a removal, below.
    return changed ? out : null;
  };
  const mergeRows = <T,>(next: T[], given: boolean, old: readonly T[], key: (r: T) => string, finishes: (last: T, r: T) => boolean, text: (r: T) => string = key): readonly T[] => {
    if (!given) return old;
    // Rows taken out ("remove the salt") are a removal, below; otherwise a
    // same-length list is an edit in place or nothing.
    const edited = inPlace(next, old, text) ?? patch(next, old, text);
    if (edited) return edited;
    if (correcting) {
      // Recipe steps are full of these words ("Remove the dough from the
      // fridge", "refrigerate when not using"), and the model sometimes
      // answers a new step with a "whole" list holding only that step. Taken
      // as written, that wiped steps 1–6 on Dec 1. So a list may drop rows
      // only as a real removal (every row it keeps was already there) or when
      // the cook plainly revised the form ("actually", "make that"). A list
      // with nothing in common with two or more rows is just new rows.
      const kept = next.filter((r) => old.some((o) => near(key(o), key(r))));
      const dropped = old.filter((o) => !next.some((r) => near(key(o), key(r))));
      const fresh = old.length >= 2 && next.length > 0 && kept.length === 0;
      if (!fresh) {
        if (!dropped.length) return next;
        if (removing && kept.length === next.length) return next;
        if (revising && next.length >= old.length) return next;
      }
    }
    const out = [...old];
    next.forEach((r, i) => {
      const k = key(r);
      if (out.some((o) => key(o) === k)) return;
      const last = out.length - 1;
      const lastRow = out[last];
      if (lastRow !== undefined && last === old.length - 1 && finishes(lastRow, r)) {
        out[last] = r;
        return;
      }
      // A light rewording of a row already there (same place, overlapping words).
      const same = old[i];
      if (same && near(key(same), k)) return;
      out.push(r);
    });
    return out;
  };
  const byName = new Map(tags.map((t) => [t.name.toLowerCase(), t.name]));
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, MAX_ROWS) : []);
  const pickedTags = [...new Set(list(f.tags).map((t) => byName.get(str(t, 100).toLowerCase())).filter((t): t is string => !!t))];
  const minutes = (v: unknown) => {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    return Number.isFinite(n) && n > 0 && n <= 24 * 60 ? Math.round(n * 60) / 60 : null;
  };
  const form: VoiceForm = {
    title: "title" in f ? keepText(str(f.title, 200), sent.form.title) : sent.form.title,
    tags: (() => {
      const pick = (v: unknown) => list(v).map((t) => byName.get(str(t, 100).toLowerCase())).filter((t): t is string => !!t);
      const remove = new Set(
        pick(f.tagsRemove)
          .filter((t) => said(t) || (clearing && /\btags?\b/i.test(sent.phrase ?? "")))
          .map((t) => t.toLowerCase()),
      );
      const base = "tags" in f ? pickedTags : sent.form.tags;
      return [...new Set([...base.filter((t) => !remove.has(t.toLowerCase())), ...pick(f.tagsAdd)])];
    })(),
    makes: "makes" in f ? keepText(str(f.makes, 100), sent.form.makes) : sent.form.makes,
    story: (() => {
      const base = "story" in f ? keepText(str(f.story, 10_000), sent.form.story) : sent.form.story;
      const add = str(f.storyAdd, 10_000);
      return add ? [base, add].filter(Boolean).join(" ").slice(0, 10_000) : base;
    })(),
    ingredients: (() => {
      const rows = (v: unknown) =>
        list(v)
          .map((r) => ({ qty: str((r as Record<string, unknown>)?.qty, 100), item: str((r as Record<string, unknown>)?.item, 200) }))
          .filter((r) => r.item || r.qty);
      const merged = mergeRows(
        rows(f.ingredients),
        "ingredients" in f,
        sent.form.ingredients,
        (r) => words(r.item) || `qty ${words(r.qty)}`,
        (last, r) => r.item !== last.item && (!words(last.item) || words(r.item).startsWith(words(last.item))),
        (r) => `${r.qty} ${r.item}`,
      );
      return [...merged, ...rows(f.ingredientsAdd)].slice(0, MAX_ROWS);
    })(),
    steps: (() => {
      const rows = (v: unknown) =>
        list(v)
          .map((r) => ({ text: str((r as Record<string, unknown>)?.text, 2_000), timerMinutes: minutes((r as Record<string, unknown>)?.timerMinutes) }))
          .filter((r) => r.text);
      const merged = mergeRows(
        rows(f.steps),
        "steps" in f,
        sent.form.steps,
        (r) => words(r.text),
        (last, r) => r.text !== last.text && words(r.text).startsWith(words(last.text)),
        (r) => `${r.text} ${r.timerMinutes ?? ""}`,
      );
      return [...merged, ...rows(f.stepsAdd)].slice(0, MAX_ROWS);
    })(),
  };
  const section = a.section === "basics" || a.section === "ingredients" || a.section === "steps" ? a.section : sent.section;
  const command = a.command === "next" || a.command === "back" || a.command === "done" ? a.command : null;
  return { form, section, command, heard: str(a.heard, 200) || "Updated" };
}

const SECTION_NAMES: Record<VoiceSection, string> = { basics: "Basics", ingredients: "Ingredients", steps: "Steps" };
const NEXT: Record<VoiceSection, VoiceSection> = { basics: "ingredients", ingredients: "steps", steps: "steps" };

/**
 * A phrase that is only a command ("next", "next step", "go back to steps",
 * "that's it") answered without the model, which took 6–30 s for these.
 */
export function commandOnly(sent: { phrase: string; section: VoiceSection; form: VoiceForm }): VoiceResult | null {
  const words = sent.phrase
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z' ]+/g, " ")
    .replace(/\b(okay|ok|alright|all right|so|um|uh|and|now|then|please)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const same = (command: VoiceResult["command"], section: VoiceSection, heard: string): VoiceResult => ({ form: sent.form, section, command, heard });
  if (/^(next step|new step|another step)$/.test(words) && sent.section === "steps") return same(null, "steps", "Ready for the next step");
  if (/^(next|next section|next step|go on|moving on|move on)$/.test(words)) {
    const to = NEXT[sent.section];
    return to === sent.section ? same(null, to, "Ready for the next step") : same("next", to, `On to ${SECTION_NAMES[to]}`);
  }
  const back = /^(?:go |let's go )?back to (?:the )?(basics|ingredients|steps)$/.exec(words);
  if (back) return same("back", back[1] as VoiceSection, `Back to ${SECTION_NAMES[back[1] as VoiceSection]}`);
  if (/^(no|nope|yes|yeah|yep|okay|ok|hmm|wait|huh)?$/.test(words)) return same(null, sent.section, "Didn't catch that");
  if (/^(that's it|that is it|done|we're done|i'm done|all done|finished|that's all)$/.test(words)) return same("done", sent.section, "All done");
  return null;
}

export const applyVoicePhrase = (_user: SessionUser, input: unknown, ask: AskJson) =>
  Effect.gen(function* () {
    const sent = yield* decodeInput(VoiceInput)(input);
    const quick = commandOnly(sent);
    if (quick) {
      console.log("voice phrase", JSON.stringify({ at: new Date().toISOString(), section: sent.section, phrase: sent.phrase, quick: true, result: { section: quick.section, command: quick.command } }));
      return quick;
    }
    const sql = yield* SqlClient;
    const tags = yield* sql<{ name: string; tagGroup: string }>`SELECT name, tag_group FROM categories ORDER BY name COLLATE NOCASE`;
    const answer = yield* ask({ messages: voicePrompt(sent, tags), schema: ANSWER_SCHEMA });
    // For tuning the prompt from real use: what was heard and what the model did with it.
    const result = cleanAnswer(answer, sent, tags);
    console.log("voice phrase", JSON.stringify({ at: new Date().toISOString(), section: sent.section, phrase: sent.phrase, sent: sent.form, answer, result }));
    return result;
  });

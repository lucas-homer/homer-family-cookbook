import { findTimers, MAX_TIMERS_PER_STEP, splitSteps } from "@shared/recipe-steps";
import type { RecipeForEdit, RecipeInput } from "./api";

// The recipe form's state, and how it turns into what the API saves.
//
// The API stores steps as one block of text (one step per line) plus one list
// of timer seconds per line. The form keeps them as rows, each with its own
// timers, so adding or removing a step keeps every timer with its step.

export type DraftIngredient = { key: string; quantity: string; name: string };
export type DraftStep = {
  key: string;
  text: string;
  /** Seconds. null until the author changes them: then the timers found in the text are used. */
  timers: number[] | null;
};
export type Draft = {
  title: string;
  servings: string;
  background: string;
  categoryIds: string[];
  ingredients: DraftIngredient[];
  steps: DraftStep[];
};

let next = 0;
const key = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${next++}`;

export const newIngredient = (quantity = "", name = ""): DraftIngredient => ({ key: key("i"), quantity, name });
export const newStep = (text = "", timers: number[] | null = null): DraftStep => ({ key: key("s"), text, timers });

export function emptyDraft(): Draft {
  return { title: "", servings: "", background: "", categoryIds: [], ingredients: [newIngredient()], steps: [newStep()] };
}

export function draftFromRecipe(recipe: RecipeForEdit): Draft {
  const lines = splitSteps(recipe.instructions);
  const saved = recipe.stepTimers && recipe.stepTimers.length === lines.length ? recipe.stepTimers : null;
  return {
    title: recipe.title,
    servings: recipe.servings ?? "",
    background: recipe.background ?? "",
    categoryIds: [...recipe.categoryIds],
    ingredients: recipe.ingredients.length
      ? recipe.ingredients.map((i) => newIngredient(i.quantity ?? "", i.name))
      : [newIngredient()],
    steps: lines.length ? lines.map((text, i) => newStep(text, saved ? [...saved[i]!] : null)) : [newStep()],
  };
}

/** The timers a step offers: the author's, or the ones found in its text. */
export function stepTimers(step: Pick<DraftStep, "text" | "timers">): number[] {
  return step.timers ?? findTimers(step.text).map((t) => t.seconds).slice(0, MAX_TIMERS_PER_STEP);
}

/** One line per step, as the API stores them. Empty steps are left out. */
function cleanSteps(steps: readonly DraftStep[]) {
  return steps
    .map((s) => ({ step: s, line: s.text.replace(/\s*\r?\n\s*/g, " ").trim() }))
    // The server takes "1." or "Step 2:" off the start of each line; a step
    // that is only a number would vanish there and shift every timer after it.
    .filter(({ line }) => splitSteps(line).length === 1);
}

export function toInput(draft: Draft): RecipeInput {
  const steps = cleanSteps(draft.steps);
  return {
    title: draft.title.trim(),
    servings: draft.servings.trim(),
    background: draft.background.trim(),
    instructions: steps.map((s) => s.line).join("\n"),
    categoryIds: draft.categoryIds,
    ingredients: draft.ingredients
      .map((i) => ({ name: i.name.trim(), quantity: i.quantity.trim() }))
      .filter((i) => i.name || i.quantity),
    stepTimers: steps.map(({ step, line }) => stepTimers({ text: line, timers: step.timers })),
  };
}

export type Section = "Basics" | "Ingredients" | "Steps";
export const SECTIONS: readonly Section[] = ["Basics", "Ingredients", "Steps"];

/** Which tab each server field error belongs on. */
export function sectionOf(field: string): Section {
  if (field.startsWith("ingredients")) return "Ingredients";
  if (field === "instructions" || field.startsWith("stepTimers")) return "Steps";
  return "Basics";
}

/**
 * Quick checks before saving, in the server's words. The server checks
 * everything again; this only saves a round trip.
 */
export function checkDraft(input: RecipeInput, hasCourse: boolean): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.title) errors.title = "Title required";
  if (!hasCourse) errors.categoryIds = "Pick at least one Course tag";
  if (!input.ingredients.length) errors.ingredients = "This recipe needs at least ONE ingredient";
  else if (input.ingredients.some((i) => !i.name)) errors.ingredients = "Each ingredient must have a name";
  if (input.instructions.replace(/[^\p{L}]/gu, "").length < 3) errors.instructions = "At least three letters please :)";
  return errors;
}

/** True when the draft holds anything worth asking about before throwing it away. */
export function sameDraft(a: Draft, b: Draft): boolean {
  return JSON.stringify(toInput(a)) === JSON.stringify(toInput(b));
}

// "2 cups flour", "1½ tsp salt", "a pinch of salt", "3 eggs".
const UNIT_WORDS =
  "cups?|c|tablespoons?|tbsps?|tbs|T|teaspoons?|tsps?|t|pounds?|lbs?|ounces?|oz|grams?|g|kilograms?|kg|ml|milliliters?|liters?|l|quarts?|qts?|pints?|pts?|gallons?|sticks?|cans?|packages?|pkgs?|cloves?|pinch(?:es)?|dash(?:es)?|slices?|large|medium|small|whole|handfuls?|bunch(?:es)?|heads?|sprigs?|envelopes?|jars?|bottles?|boxes?|dozen";
const AMOUNT = String.raw`(?:\d+(?:[.,]\d+)?(?:\s+\d+\/\d+|\s*[½¼¾⅓⅔⅛])?|\d+\/\d+|[½¼¾⅓⅔⅛]|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|half(?:\s+a)?)`;
const LINE = new RegExp(
  String.raw`^\s*(?:[-•*]\s*)?(${AMOUNT}(?:\s*(?:-|–|to)\s*${AMOUNT})?(?:\s+(?:${UNIT_WORDS})\b\.?)?)\s+(?:of\s+)?(.+)$`,
  "i",
);

/** Splits "2 cups flour" into quantity and name. A line with no amount is all name. */
export function parseIngredientLine(line: string): { quantity: string; name: string } {
  const text = line.trim().replace(/^[-•*]\s*/, "");
  const m = LINE.exec(text);
  if (!m) return { quantity: "", name: text };
  return { quantity: m[1]!.trim(), name: m[2]!.trim() };
}

/** A pasted list: one ingredient per non-empty line. */
export function parseIngredientList(text: string): { quantity: string; name: string }[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map(parseIngredientLine);
}

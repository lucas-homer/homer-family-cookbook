import { newIngredient, newStep, stepTimers, type Draft, type Section } from "./recipe-draft";
import type { Tag } from "./tags";

// "Talk it through" sends the form to POST /api/v1/recipe-voice in the shape
// the voice prompt uses (tags by name, timers in minutes), and gets it back
// changed. These turn a Draft into that shape and back, keeping each row's
// key (and any timers the cook set by hand) when the row didn't change.

export type VoiceSection = "basics" | "ingredients" | "steps";
export type VoiceForm = {
  title: string;
  tags: string[];
  makes: string;
  story: string;
  ingredients: { qty: string; item: string }[];
  steps: { text: string; timerMinutes: number | null }[];
};
export type VoiceResult = { form: VoiceForm; section: VoiceSection; command: "next" | "back" | "done" | null; heard: string };

export const toVoiceSection = (s: Section): VoiceSection => s.toLowerCase() as VoiceSection;
export const fromVoiceSection = (s: VoiceSection): Section => (s === "basics" ? "Basics" : s === "ingredients" ? "Ingredients" : "Steps");

export function toVoiceForm(draft: Draft, tags: readonly Tag[]): VoiceForm {
  const names = new Map(tags.map((t) => [String(t.id), t.name]));
  return {
    title: draft.title,
    tags: draft.categoryIds.map((id) => names.get(id)).filter((n): n is string => !!n),
    makes: draft.servings,
    story: draft.background,
    ingredients: draft.ingredients.filter((i) => i.name.trim() || i.quantity.trim()).map((i) => ({ qty: i.quantity, item: i.name })),
    steps: draft.steps
      .filter((s) => s.text.trim())
      .map((s) => {
        const first = stepTimers(s)[0];
        return { text: s.text, timerMinutes: first ? Math.round((first / 60) * 100) / 100 : null };
      }),
  };
}

/**
 * The draft after a voice answer, plus the keys of what changed (fields by
 * name, rows by key) so the form can flash them butter.
 */
export function applyVoiceForm(draft: Draft, form: VoiceForm, tags: readonly Tag[]): { draft: Draft; changed: Set<string> } {
  const changed = new Set<string>();
  const ids = new Map(tags.map((t) => [t.name.toLowerCase(), String(t.id)]));
  const categoryIds = [...new Set(form.tags.map((n) => ids.get(n.toLowerCase())).filter((id): id is string => !!id))];
  const next: Draft = { ...draft };
  const set = <K extends "title" | "servings" | "background">(field: K, value: Draft[K]) => {
    if (value === draft[field]) return;
    next[field] = value;
    changed.add(field);
  };
  set("title", form.title);
  set("servings", form.makes);
  set("background", form.story);
  if ([...categoryIds].sort().join() !== [...draft.categoryIds].sort().join()) {
    next.categoryIds = categoryIds;
    changed.add("categoryIds");
  }

  const oldIngredients = draft.ingredients.filter((i) => i.name.trim() || i.quantity.trim());
  next.ingredients = form.ingredients.map((r, i) => {
    const old = oldIngredients[i];
    if (old && old.name === r.item && old.quantity === r.qty) return old;
    const row = old ? { ...old, quantity: r.qty, name: r.item } : newIngredient(r.qty, r.item);
    changed.add(row.key);
    return row;
  });
  if (!next.ingredients.length) next.ingredients = [newIngredient()];

  const oldSteps = draft.steps.filter((s) => s.text.trim());
  next.steps = form.steps.map((r, i) => {
    const old = oldSteps[i];
    const seconds = r.timerMinutes ? Math.round(r.timerMinutes * 60) : null;
    // No timer from the model leaves the timers found in the text.
    if (old && old.text === r.text) {
      const first = stepTimers(old)[0] ?? null;
      if (seconds === null || first === seconds) return old;
      changed.add(old.key);
      return { ...old, timers: [seconds, ...stepTimers(old).slice(1)] };
    }
    const timers = seconds ? [seconds] : null;
    const row = old ? { ...old, text: r.text, timers } : newStep(r.text, timers);
    changed.add(row.key);
    return row;
  });
  if (!next.steps.length) next.steps = [newStep()];
  return { draft: next, changed };
}

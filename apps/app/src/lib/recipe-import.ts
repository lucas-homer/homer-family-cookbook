import type * as ImagePicker from "expo-image-picker";
import { newIngredient, newStep, type Draft } from "./recipe-draft";
import type { Tag } from "./tags";

// Add a recipe from a link or photos (POST /api/v1/recipe-import/*). The
// server sends back a filled-in form; the New recipe screen opens with it,
// and nothing is saved until the cook taps Save.

export const MAX_IMPORT_PHOTOS = 4;

/** What the server read. Mirrors ImportedRecipe in src/server/recipes/import.ts. */
export type ImportedRecipe = {
  title: string;
  makes: string;
  story: string;
  tags: string[];
  ingredients: { qty: string; item: string }[];
  steps: string[];
  via: "recipe-data" | "page-text" | "photos";
};

/** The New recipe form, filled in from an import. Tags are matched by name. */
export function draftFromImport(recipe: ImportedRecipe, tags: readonly Tag[]): Draft {
  const ids = new Map(tags.map((t) => [t.name.toLowerCase(), String(t.id)]));
  return {
    title: recipe.title,
    servings: recipe.makes,
    background: recipe.story,
    categoryIds: [...new Set(recipe.tags.map((n) => ids.get(n.toLowerCase())).filter((id): id is string => !!id))],
    ingredients: recipe.ingredients.length ? recipe.ingredients.map((i) => newIngredient(i.qty, i.item)) : [newIngredient()],
    // Timers aren't sent: the form finds them in each step's text, as it does for typed steps.
    steps: recipe.steps.length ? recipe.steps.map((s) => newStep(s)) : [newStep()],
  };
}

/** The banner above an imported form. */
export function importBanner(recipe: ImportedRecipe, pages = 0): string {
  if (recipe.via === "photos") return `Filled in from your ${pages === 1 ? "photo" : `${pages} photos`}. Give it a read, fix anything we got wrong, then Save.`;
  return "Filled in from the link. Give it a read, fix anything we got wrong, then Save.";
}

/** What the screens say when an import doesn't work, by the server's answer. */
export function importProblem(e: unknown, kind: "link" | "photos", url = ""): { title: string; detail: string } {
  const err = e as { status?: number; code?: string; fieldErrors?: Record<string, string> };
  if (err.status === 0) return { title: "You're offline", detail: "Check your connection and try again." };
  if (err.status === 400) {
    const first = Object.values(err.fieldErrors ?? {})[0];
    return { title: kind === "link" ? "That link didn't work" : "Those photos didn't work", detail: first ?? "Try again." };
  }
  if (err.status === 422) {
    // NYT Cooking shows recipes to subscribers only; a gift link opens for anyone.
    if (kind === "link" && /(^|\.)nytimes\.com$/i.test(hostOf(url)) && !/unlocked_article_code|gift/i.test(url)) {
      return { title: "That recipe needs a subscription", detail: "New York Times Cooking only opens recipes for subscribers. Use Give on the recipe to make a gift link, and paste that instead." };
    }
    return kind === "link"
      ? { title: "We couldn't find a recipe there", detail: "That page might need a sign-in, or the recipe is in a video. Try a screenshot of the recipe instead." }
      : { title: "We couldn't read that", detail: "Try again in better light, a little closer, with the whole card in the picture." };
  }
  if (err.status === 503) return { title: "Reading recipes is down right now", detail: "Try again in a minute, or type it in yourself." };
  return { title: "Something went wrong", detail: "Try again in a moment." };
}

// The import screen hands its result to the New recipe screen through here,
// since a recipe (and its photos) is too big for the route's params.
export type PendingImport = { draft: Draft; banner: string; photos: ImagePicker.ImagePickerAsset[] };
let pending: PendingImport | null = null;
export const setPendingImport = (p: PendingImport) => void (pending = p);
export function takePendingImport(): PendingImport | null {
  const p = pending;
  pending = null;
  return p;
}

function hostOf(url: string): string {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname;
  } catch {
    return "";
  }
}

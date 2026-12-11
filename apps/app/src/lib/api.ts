import Constants from "expo-constants";
import { Platform } from "react-native";
import { recipeSteps } from "@shared/recipe-steps";
import type { ImportedRecipe } from "./recipe-import";

// Client for the Worker's JSON API (src/server/api/handler.ts in the site).
// Shapes mirror what the handler returns; keep them in step with it.

const DEFAULT_API = "https://homerfamilycookbook.com";
// EXPO_PUBLIC_API_URL points a dev build at a local Worker (npm run dev in the repo root).
// The web build is served by the Worker itself, so it calls its own origin.
const webOrigin = Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : undefined;
export const API_URL: string =
  process.env.EXPO_PUBLIC_API_URL || webOrigin || (Constants.expoConfig?.extra?.apiUrl as string | undefined) || DEFAULT_API;

/**
 * The website's address, for links people share. Always the real site in the
 * apps (a dev build's API_URL can be a Mac on the home network); the website
 * shares its own address.
 */
export const SITE_URL: string = webOrigin || DEFAULT_API;
/** A recipe's shareable address. On a phone with the app it opens the app. */
export const recipeUrl = (id: string) => `${SITE_URL}/recipe/${encodeURIComponent(id)}`;

export type Role = "ADMIN" | "MEMBER";
export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string | null;
  role: Role;
}
export interface RecipeSummary {
  id: string;
  title: string;
  firstName: string;
  lastName: string | null;
  /** The recipe's first photo, if it has one. */
  coverMediaId?: string | null;
}
export interface RecipeMedia {
  id: string;
  kind: "photo" | "video";
  contentType: string;
  width: number | null;
  height: number | null;
}
export interface LibraryRecipe extends RecipeSummary {
  courses: string[];
  /** When it was added (for "What's new"). Missing from copies cached by older versions. */
  createdAt?: string;
}
/** "Suggested for you": each recipe says which favorite (or viewed recipe) it's like. */
export interface Suggestion extends RecipeSummary {
  because: { id: string; title: string };
}
export interface Suggestions {
  basis: "favorites" | "recent" | null;
  recipes: Suggestion[];
}
export interface ApiTag {
  id: string;
  name: string;
  tagGroup: string;
  recipeCount?: number;
  description?: string | null;
}
export interface StepTimer {
  seconds: number;
  label: string;
}
export interface RecipeStep {
  text: string;
  timers: StepTimer[];
  /** true when the author saved this step's timers; false when the server found them in the text. */
  reviewed: boolean;
}
export interface Recipe extends RecipeSummary {
  instructions: string;
  /** Older cached copies don't have this; use recipeStepsOf(). */
  steps?: RecipeStep[];
  servings: string | null;
  background: string | null;
  ingredients: { id: string; name: string; quantity: string | null; position: number }[];
  categories: ApiTag[];
  media: RecipeMedia[];
}
export interface RecipeNote {
  id: string;
  content: string;
  createdAt: string;
  authorName: string;
  canEdit: boolean;
}
export interface RecipeResponse {
  recipe: Recipe;
  viewer: {
    isFavorite: boolean;
    canEditRecipe: boolean;
    notes: RecipeNote[];
    /** Signed in and didn't add it: may report it or hide its author. Absent from older servers. */
    canReport?: boolean;
    authorId?: string | null;
    isAuthorHidden?: boolean;
  };
}
export type ReportReason = "offensive" | "spam" | "private-info" | "other";
export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "offensive", label: "Not family-friendly" },
  { value: "spam", label: "Spam or not a recipe" },
  { value: "private-info", label: "Someone else's private information" },
  { value: "other", label: "Something else" },
];
export interface HiddenPerson {
  id: string;
  firstName: string;
  lastName: string | null;
}
export interface AdminReport {
  id: string;
  recipeId: string | null;
  recipeTitle: string;
  authorId: string | null;
  authorName: string | null;
  reporterName: string | null;
  reason: ReportReason;
  details: string | null;
  status: "open" | "dismissed" | "recipe-deleted" | "member-removed";
  createdAt: string;
  resolvedAt: string | null;
}
/** What POST /recipes and PUT /recipes/:id take (RecipeInput in src/server/recipes/write.ts). */
export interface RecipeInput {
  title: string;
  servings: string;
  background: string;
  /** Steps, one per line. */
  instructions: string;
  categoryIds: string[];
  ingredients: { name: string; quantity: string }[];
  /** Seconds per timer, one list per line of `instructions`. */
  stepTimers: number[][];
}
/** GET /recipes/:id/edit: the recipe as stored, for the edit screen. */
export interface RecipeForEdit {
  id: string;
  title: string;
  instructions: string;
  stepTimers: number[][] | null;
  servings: string | null;
  background: string | null;
  ingredients: { name: string; quantity: string | null }[];
  categoryIds: string[];
}
export interface TagPage {
  category: ApiTag;
  selected: ApiTag[];
  recipes: RecipeSummary[];
  related: (ApiTag & { recipeCount: number })[];
}

/** A failed request. `status` 0 means the network failed. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(fieldErrors.form ?? code);
  }
}

export function authorName(r: Pick<RecipeSummary, "firstName" | "lastName">) {
  return [r.firstName, r.lastName].filter(Boolean).join(" ");
}

type Options = { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; token?: string | null; signal?: AbortSignal };

export async function request<T>(path: string, { method = "GET", body, token, signal }: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "Offline");
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string; fieldErrors?: Record<string, string> };
  if (!res.ok) throw new ApiError(res.status, data.error ?? "ServerError", data.fieldErrors ?? (data.message ? { form: data.message } : {}));
  return data as T;
}

/** The token from an invite link (https://…/join/<token>, familycookbook://join/<token>) or a bare token. */
export function inviteTokenFrom(text: string): string | null {
  const m = /(?:^|\/join\/)([A-Za-z0-9_-]{43})(?:[/?#]|$)/.exec(text.trim());
  return m?.[1] ?? null;
}

/** Where a photo or video is served from. Public, like the recipe. */
export function mediaUrl(id: string) {
  return `${API_URL}/api/v1/media/${encodeURIComponent(id)}`;
}

/** A list row's thumbnail: the recipe's first photo, or nothing. */
/** The photo before any crop (itself when never cropped), for the crop screen. */
export function originalMediaUrl(id: string) {
  return `${mediaUrl(id)}/original`;
}

export function coverOf(r: Pick<RecipeSummary, "coverMediaId">) {
  return r.coverMediaId ? { uri: mediaUrl(r.coverMediaId) } : undefined;
}

/** Endpoints, by name. Each takes the token when the endpoint uses one. */
export type InviteStatus = "pending" | "used" | "expired";
export interface AdminInvite {
  id: string;
  email: string | null;
  role: Role;
  status: InviteStatus;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  maxUses: number;
  useCount: number;
  createdByName: string | null;
  usedByName: string | null;
}
export type InviteSendResult =
  | { email: string; status: "sent" | "not-sent"; link: string; expiresAt: string }
  | { email: string; status: "has-account" | "invalid" };
export interface AdminPerson {
  id: string;
  email: string;
  firstName: string;
  lastName: string | null;
  role: Role;
  createdAt: string;
  recipeCount: number;
  favoriteCount: number;
  lastActiveAt: string | null;
  sessionCount: number;
}
export interface AdminTag {
  id: string;
  name: string;
  description: string | null;
  tagGroup: string;
  recipeCount: number;
}
export interface AdminOverview {
  counts: { recipes: number; people: number; photos: number; recipesThisMonth: number; openInvites: number; recipesWithoutPhotos: number };
  recentRecipes: (RecipeSummary & { createdAt: string })[];
  newestPeople: { id: string; firstName: string; lastName: string | null; createdAt: string }[];
}

/** Admin dashboard calls. Every one needs an admin's token. */
export const adminApi = {
  overview: (token: string) => request<AdminOverview>("admin/overview", { token }),
  people: (token: string) => request<{ people: AdminPerson[] }>("admin/people", { token }),
  setRole: (token: string, userId: string, role: Role) =>
    request<{ id: string; role: Role }>(`admin/people/${encodeURIComponent(userId)}/role`, { method: "PUT", token, body: { role } }),
  signOutEverywhere: (token: string, userId: string) =>
    request<{ signedOut: number }>(`admin/people/${encodeURIComponent(userId)}/sessions`, { method: "DELETE", token }),
  sendPasswordReset: (token: string, userId: string) =>
    request<{ ok: true }>(`admin/people/${encodeURIComponent(userId)}/password-reset`, { method: "POST", token }),
  removeMember: (token: string, userId: string) =>
    request<{ userId: string }>(`admin/people/${encodeURIComponent(userId)}`, { method: "DELETE", token }),
  reports: (token: string) => request<{ reports: AdminReport[] }>("admin/reports", { token }),
  resolveReport: (token: string, id: string, action: "dismiss" | "delete-recipe" | "remove-member") =>
    request<{ id: string; status: AdminReport["status"] }>(`admin/reports/${encodeURIComponent(id)}/resolve`, { method: "POST", token, body: { action } }),
  recipesWithoutPhotos: (token: string) => request<{ recipes: (RecipeSummary & { createdAt: string })[] }>("admin/recipes/without-photos", { token }),
  invites: (token: string) => request<{ invites: AdminInvite[] }>("admin/invites", { token }),
  createInvite: (token: string, body: { email: string; role: Role; expiresInDays: number; maxUses?: number }) =>
    request<{ id: string; expiresAt: string; url: string }>("admin/invites", { method: "POST", token, body }),
  sendInvites: (token: string, body: { emails: string; role: Role; expiresInDays: number; message: string }) =>
    request<{ results: InviteSendResult[] }>("admin/invites/send", { method: "POST", token, body }),
  revokeInvite: (token: string, id: string) => request<void>(`admin/invites/${encodeURIComponent(id)}`, { method: "DELETE", token }),
  tags: (token: string) => request<{ tags: AdminTag[] }>("admin/tags", { token }),
  createTag: (token: string, body: { name: string; description: string; tagGroup: string }) =>
    request<{ id: string; name: string }>("admin/tags", { method: "POST", token, body }),
  updateTag: (token: string, id: string, body: { name: string; description: string; tagGroup: string }) =>
    request<{ id: string; name: string }>(`admin/tags/${encodeURIComponent(id)}`, { method: "PUT", token, body }),
  /** Only tags no recipe uses. */
  deleteTag: (token: string, id: string) => request<{ id: string }>(`admin/tags/${encodeURIComponent(id)}`, { method: "DELETE", token }),
};

export const api = {
  signIn: (email: string, password: string) =>
    request<{ token: string; expiresAt: string; user: User }>("auth/token", { method: "POST", body: { email, password } }),
  signOut: (token: string) => request<void>("auth/token", { method: "DELETE", token }),
  invite: (token: string) =>
    request<{ invite: { email: string | null; role: Role; expiresAt: string } }>(`invites/${encodeURIComponent(token)}`),
  join: (body: { token: string; email: string; firstName: string; lastName: string; password: string }) =>
    request<{ token: string; expiresAt: string; user: User }>("auth/join", { method: "POST", body }),
  requestPasswordReset: (email: string) => request<{ ok: true }>("auth/password-reset", { method: "POST", body: { email } }),
  resetLinkOpen: (resetToken: string) => request<{ open: boolean }>(`auth/password-reset/${encodeURIComponent(resetToken)}`),
  resetPassword: (resetToken: string, password: string) =>
    request<{ token: string; expiresAt: string; user: User }>(`auth/password-reset/${encodeURIComponent(resetToken)}`, { method: "POST", body: { password } }),
  me: (token: string) => request<{ user: User }>("me", { token }),
  /** Deletes the signed-in account (needs the password again). */
  deleteAccount: (token: string, password: string) => request<void>("me", { method: "DELETE", token, body: { password } }),
  /** Signed in, recipes by people you hid are left out of the Library, search and tags. */
  library: (token?: string | null) => request<{ recipes: LibraryRecipe[] }>("recipes", { token }),
  reportRecipe: (token: string, recipeId: string, body: { reason: ReportReason; details?: string }) =>
    request<{ id: string }>(`recipes/${encodeURIComponent(recipeId)}/report`, { method: "POST", token, body }),
  hiddenPeople: (token: string) => request<{ people: HiddenPerson[] }>("me/hidden", { token }),
  hidePerson: (token: string, authorId: string) => request<unknown>(`me/hidden/${encodeURIComponent(authorId)}`, { method: "PUT", token }),
  showPerson: (token: string, authorId: string) => request<unknown>(`me/hidden/${encodeURIComponent(authorId)}`, { method: "DELETE", token }),
  recipe: (id: string, token: string | null) => request<RecipeResponse>(`recipes/${encodeURIComponent(id)}`, { token }),
  tags: () => request<{ tags: (ApiTag & { recipeCount: number })[] }>("tags"),
  /** Makes a tag, or returns the existing one with the same name (created: false). Anyone signed in. */
  createTag: (token: string, body: { name: string; tagGroup: string | null }) =>
    request<{ tag: ApiTag; created: boolean }>("tags", { method: "POST", token, body }),
  /** The model's guess at a new tag's group (null: no guess), for names the word rules can't place. */
  suggestTagGroup: (token: string, name: string) => request<{ tagGroup: string | null }>("tags/suggest-group", { method: "POST", token, body: { name } }),
  tag: (id: string, opts: { sort?: "asc" | "desc"; with?: string[]; token?: string | null } = {}) => {
    const q = new URLSearchParams();
    if (opts.sort) q.set("sort", opts.sort);
    if (opts.with?.length) q.set("with", opts.with.join(","));
    const qs = q.toString();
    return request<TagPage>(`tags/${encodeURIComponent(id)}${qs ? `?${qs}` : ""}`, { token: opts.token });
  },
  search: (q: string, signal?: AbortSignal, token?: string | null) =>
    request<{ results: (RecipeSummary & { snippet: string })[] }>(`search?q=${encodeURIComponent(q)}`, { signal, token }),
  favorites: (token: string, tag?: string | null) =>
    request<{ categoryName: string | null; courses: { id: string; name: string }[]; recipes: RecipeSummary[] }>(
      `favorites${tag ? `?tag=${encodeURIComponent(tag)}` : ""}`,
      { token },
    ),
  recentlyViewed: (token: string) => request<{ recipes: RecipeSummary[] }>("recently-viewed", { token }),
  suggestions: (token: string) => request<Suggestions>("suggestions", { token }),
  /** Every photo and video of the recipe, in the new order. */
  reorderMedia: (token: string, recipeId: string, ids: string[]) =>
    request<{ media: RecipeMedia[] }>(`recipes/${encodeURIComponent(recipeId)}/media/order`, { method: "PUT", token, body: { ids } }),
  deleteMedia: (token: string, recipeId: string, mediaId: string) =>
    request<{ id: string }>(`recipes/${encodeURIComponent(recipeId)}/media/${encodeURIComponent(mediaId)}`, { method: "DELETE", token }),
  /** Dictate: one heard phrase applied to the form (see lib/voice-draft.ts). */
  voice: (token: string, body: { phrase: string; section: import("./voice-draft").VoiceSection; form: import("./voice-draft").VoiceForm }, signal?: AbortSignal) =>
    request<import("./voice-draft").VoiceResult>("recipe-voice", { method: "POST", token, body, signal }),
  recipeForEdit: (token: string, id: string) => request<{ recipe: RecipeForEdit }>(`recipes/${encodeURIComponent(id)}/edit`, { token }),
  createRecipe: (token: string, body: RecipeInput) => request<{ id: string }>("recipes", { method: "POST", token, body }),
  updateRecipe: (token: string, id: string, body: RecipeInput) =>
    request<{ id: string }>(`recipes/${encodeURIComponent(id)}`, { method: "PUT", token, body }),
  deleteRecipe: (token: string, id: string) => request<{ id: string }>(`recipes/${encodeURIComponent(id)}`, { method: "DELETE", token }),
  setFavorite: (token: string, recipeId: string, favorite: boolean) =>
    request<{ recipeId: string; favorite: boolean }>(`favorites/${encodeURIComponent(recipeId)}`, { method: "PUT", token, body: { favorite } }),
};

/**
 * Recipe instructions are one block of text. Steps are its non-empty lines,
 * with any "1." or "Step 1:" numbering taken off.
 */
export function splitSteps(instructions: string): string[] {
  return instructions
    .split(/\r?\n+/)
    .map((line) => line.replace(/^\s*(?:step\s*)?\d+\s*[.):-]\s*/i, "").trim())
    .filter(Boolean);
}

/**
 * The recipe's steps with timers, from the API. When the server is older (or
 * the copy was cached before steps existed), the same rules the server uses
 * find the timers here instead.
 */
export function recipeStepsOf(recipe: Recipe): RecipeStep[] {
  return recipe.steps ?? recipeSteps(recipe.instructions, null).map((s) => ({ ...s, timers: [...s.timers] }));
}

/** An API tag as the design system's Tag (count = recipes with it). */
export function toTag(t: ApiTag): import("./tags").Tag {
  return { id: t.id, name: t.name, tagGroup: t.tagGroup, count: t.recipeCount };
}

/** Add a recipe from a link or photos: the server sends back a filled-in form (src/lib/recipe-import.ts). */
export const importApi = {
  link: (token: string, url: string, signal?: AbortSignal) =>
    request<{ recipe: ImportedRecipe }>("recipe-import/link", { method: "POST", token, body: { url }, signal }),
  photos: (token: string, photos: readonly string[], signal?: AbortSignal) =>
    request<{ recipe: ImportedRecipe }>("recipe-import/photos", { method: "POST", token, body: { photos: photos.map((data) => ({ type: "image/jpeg", data })) }, signal }),
};

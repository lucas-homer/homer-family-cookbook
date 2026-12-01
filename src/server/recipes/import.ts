import { Data, Effect, Schema } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { parseIngredientLine } from "~/lib/ingredient-line";
import type { AskJson, ChatMessage, ContentPart } from "../ai";
import type { SessionUser } from "../auth/current-user";
import { decodeInput } from "../input";

// Add a recipe from a link or from photos. Nothing is saved here: the app
// opens the New recipe form filled in with what comes back, and the cook
// checks it and saves it.
//
// Links: the recipe data most sites publish for search engines (schema.org
// Recipe in JSON-LD) when the page has it, else the model reads the page's
// text. Photos: the model reads the pictures (handwriting too).

export const MAX_PHOTOS = 4;
// Base64 of a photo the app has already shrunk to ~1600 px JPEG (~300–600 KB).
const MAX_PHOTO_BASE64 = 4_000_000;
const MAX_PAGE_BYTES = 3_000_000;
const MAX_PAGE_TEXT = 24_000;
const MAX_ROWS = 100;

export type ImportedRecipe = {
  title: string;
  makes: string;
  story: string;
  /** Tag names, spelled as in the cookbook. */
  tags: string[];
  ingredients: { qty: string; item: string }[];
  steps: string[];
  /** Where it came from: the page's recipe data, the page read by the model, or photos. */
  via: "recipe-data" | "page-text" | "photos";
};

/** No recipe to be had: the page wouldn't load, had no recipe, or the photos couldn't be read. */
export class NoRecipe extends Data.TaggedError("NoRecipe")<{ readonly reason: "unreachable" | "not_found" | "unreadable"; readonly detail?: unknown }> {}

type Tag = { name: string; tagGroup: string };

// ---------- Links ----------

const LinkInput = Schema.Struct({
  url: Schema.Trim.check(Schema.isMinLength(1, { message: "Paste a link first" }), Schema.isMaxLength(2_000)),
});

/** A public http(s) URL, or null. Hosts on the local network and IP literals are refused. */
export function publicUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || (url.port && url.port !== "80" && url.port !== "443")) return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".local") || host.endsWith(".internal") || host === "localhost" || host.endsWith(".localhost")) return null;
  if (/^[\d.]+$/.test(host) || host.startsWith("[")) return null;
  return url;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", frac12: "½", frac14: "¼", frac34: "¾", deg: "°", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Text with tags taken out and spaces tidied. */
const plain = (s: unknown): string =>
  typeof s === "string" || typeof s === "number"
    ? decodeEntities(String(s).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim()
    : "";

const isRecipe = (node: unknown): node is Record<string, unknown> => {
  const type = (node as { "@type"?: unknown } | null)?.["@type"];
  return Array.isArray(type) ? type.some((t) => String(t).toLowerCase() === "recipe") : String(type ?? "").toLowerCase() === "recipe";
};

/** The first schema.org Recipe in the page's JSON-LD blocks, if any. */
export function findJsonLdRecipe(html: string): Record<string, unknown> | null {
  const blocks = html.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi);
  for (const [, body] of blocks) {
    let data: unknown;
    try {
      data = JSON.parse((body ?? "").trim().replace(/^<!--|-->$/g, ""));
    } catch {
      continue;
    }
    const queue: unknown[] = [data];
    for (let seen = 0; queue.length && seen < 500; seen++) {
      const node = queue.shift();
      if (Array.isArray(node)) queue.push(...node);
      else if (node && typeof node === "object") {
        if (isRecipe(node)) return node as Record<string, unknown>;
        const n = node as Record<string, unknown>;
        if (n["@graph"]) queue.push(n["@graph"]);
        if (n.mainEntity) queue.push(n.mainEntity);
      }
    }
  }
  return null;
}

const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);

/** Steps from recipeInstructions: a string, HowToSteps, or HowToSections of steps. */
function instructionSteps(v: unknown): string[] {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (out.length >= MAX_ROWS) return;
    if (typeof node === "string") {
      // One block of text: a step per line (or per paragraph).
      for (const line of decodeEntities(node).replace(/<\/(p|li|div)>|<br\s*\/?>/gi, "\n").split(/\n+/)) {
        const text = plain(line).replace(/^(step\s*)?\d+[.):]\s*/i, "");
        if (text) out.push(text);
      }
    } else if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === "object") {
      const n = node as Record<string, unknown>;
      if (n.itemListElement) walk(n.itemListElement);
      else walk(n.text ?? n.name ?? "");
    }
  };
  walk(v);
  return out;
}

function yieldText(v: unknown): string {
  const values = asList(v).map(plain).filter(Boolean);
  // Sites often send ["4", "4 servings"]: keep the most telling one.
  const best = values.find((s) => /[a-z]/i.test(s)) ?? values[0] ?? "";
  return /^\d+$/.test(best) ? `${best} servings` : best;
}

const COURSE_WORDS: ReadonlyArray<[RegExp, RegExp]> = [
  [/dessert|cake|cookie|pie|sweet|baking/i, /dessert/i],
  [/bread|biscuit|muffin|roll|loaf/i, /bread/i],
  [/breakfast|brunch/i, /breakfast/i],
  [/appetizer|starter|snack|dip/i, /appetizer|snack/i],
  [/soup|stew|chili/i, /soup/i],
  [/salad/i, /salad/i],
  [/side/i, /side/i],
  [/main|dinner|entree|entrée|lunch/i, /main|dinner|entr/i],
  [/drink|beverage|cocktail/i, /drink|beverage/i],
  [/sauce|condiment|dressing/i, /sauce|condiment/i],
];

/** Tag names this recipe's categories and keywords point to. */
export function tagsFromWords(words: readonly string[], tags: readonly Tag[]): string[] {
  const out = new Set<string>();
  const byName = new Map(tags.map((t) => [t.name.toLowerCase(), t.name]));
  const singular = (s: string) => s.toLowerCase().replace(/ies$/, "y").replace(/s$/, "");
  for (const word of words) {
    const w = word.trim().toLowerCase();
    if (!w) continue;
    const exact = byName.get(w) ?? tags.find((t) => singular(t.name) === singular(w))?.name;
    if (exact) out.add(exact);
  }
  if (!tags.some((t) => t.tagGroup === "course" && out.has(t.name))) {
    const courses = tags.filter((t) => t.tagGroup === "course");
    const joined = words.join(" ");
    for (const [said, name] of COURSE_WORDS) {
      if (!said.test(joined)) continue;
      const course = courses.find((c) => name.test(c.name));
      if (course) {
        out.add(course.name);
        break;
      }
    }
  }
  return [...out].slice(0, 20);
}

/** Where a page says it's from: its site name, else its host without www. */
export function siteName(html: string, url: URL, recipe: Record<string, unknown> | null): string {
  const og = /<meta[^>]+property\s*=\s*["']og:site_name["'][^>]*content\s*=\s*["']([^"']+)["']/i.exec(html) ?? /<meta[^>]+content\s*=\s*["']([^"']+)["'][^>]*property\s*=\s*["']og:site_name["']/i.exec(html);
  const publisher = plain((recipe?.publisher as { name?: unknown } | undefined)?.name);
  return plain(og?.[1]) || publisher || url.hostname.replace(/^www\./, "");
}

const sourceStory = (site: string, url: URL) => `From ${site}: ${url.href}`;

const FRACTIONS: ReadonlyArray<[number, string]> = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
  [7 / 8, "⅞"],
];

/**
 * Decimal amounts written the way a cook writes them: "0.25 teaspoon" → "¼
 * teaspoon", "2.3333332538605 cups" → "2 ⅓ cups" (some sites store amounts
 * as floats). A decimal that isn't a kitchen fraction is just rounded: "1.4".
 */
export function tidyAmount(qty: string): string {
  return qty.replace(/\d*\.\d+/g, (m) => {
    const n = Number(m);
    if (!Number.isFinite(n)) return m;
    const whole = Math.floor(n);
    const rest = n - whole;
    if (rest < 0.02) return String(whole);
    if (rest > 0.98) return String(whole + 1);
    const near = FRACTIONS.find(([v]) => Math.abs(v - rest) < 0.02);
    if (!near) return String(Math.round(n * 100) / 100);
    return whole ? `${whole} ${near[1]}` : near[1];
  });
}

export function recipeFromJsonLd(recipe: Record<string, unknown>, tags: readonly Tag[]): Omit<ImportedRecipe, "story" | "via"> | null {
  const title = plain(recipe.name).slice(0, 200);
  const ingredients = asList(recipe.recipeIngredient ?? recipe.ingredients)
    .map(plain)
    .filter(Boolean)
    .slice(0, MAX_ROWS)
    .map((line) => {
      const { quantity, name } = parseIngredientLine(line);
      return { qty: tidyAmount(quantity).slice(0, 100), item: name.slice(0, 200) };
    });
  const steps = instructionSteps(recipe.recipeInstructions).map((s) => s.slice(0, 2_000));
  if (!title || !ingredients.length || !steps.length) return null;
  const words = [...asList(recipe.recipeCategory), ...asList(recipe.recipeCuisine), ...String(asList(recipe.keywords).join(",")).split(",")].map(plain);
  return { title, makes: yieldText(recipe.recipeYield).slice(0, 100), tags: tagsFromWords(words, tags), ingredients, steps };
}

/** The readable words of a page: no scripts, styles, menus or footers. */
export function pageText(html: string): string {
  return plain(
    html
      .replace(/<(script|style|noscript|svg|nav|footer|header|aside|form|iframe)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<\/(p|div|li|h\d|tr|br)>/gi, "\n"),
  ).slice(0, MAX_PAGE_TEXT);
}

export type FetchPage = (url: URL) => Effect.Effect<{ html: string; url: URL }, NoRecipe>;

/** Fetches a page's HTML, following redirects only to other public URLs, up to 3 MB. */
export const fetchPage: FetchPage = (start) =>
  Effect.tryPromise({
    try: async () => {
      let url = start;
      for (let hop = 0; hop < 5; hop++) {
        const res = await fetch(url.href, {
          redirect: "manual",
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; HomerFamilyCookbook/1.0; +https://homerfamilycookbook.com)",
            Accept: "text/html,application/xhtml+xml",
            "Accept-Language": "en-US,en;q=0.8",
          },
          signal: AbortSignal.timeout(10_000),
        });
        if (res.status >= 300 && res.status < 400) {
          const next = publicUrl(new URL(res.headers.get("Location") ?? "", url).href);
          await res.body?.cancel();
          if (!next) throw new Error("redirect to a non-public URL");
          url = next;
          continue;
        }
        if (!res.ok) throw new Error(`status ${res.status}`);
        if (!/html|xml/i.test(res.headers.get("Content-Type") ?? "text/html")) throw new Error("not a web page");
        const reader = res.body?.getReader();
        if (!reader) return { html: "", url };
        const chunks: Uint8Array[] = [];
        let size = 0;
        while (size < MAX_PAGE_BYTES) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          size += value.byteLength;
        }
        await reader.cancel().catch(() => {});
        const all = new Uint8Array(size);
        let at = 0;
        for (const c of chunks) all.set(c.subarray(0, Math.min(c.byteLength, size - at)), at), (at += c.byteLength);
        return { html: new TextDecoder().decode(all), url };
      }
      throw new Error("too many redirects");
    },
    catch: (detail) => new NoRecipe({ reason: "unreachable", detail: String(detail) }),
  });

// ---------- The model ----------

const ANSWER_SCHEMA = {
  type: "object",
  properties: {
    found: { type: "boolean" },
    title: { type: "string" },
    makes: { type: "string" },
    story: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
    ingredients: { type: "array", items: { type: "object", properties: { qty: { type: "string" }, item: { type: "string" } }, required: ["qty", "item"] } },
    steps: { type: "array", items: { type: "string" } },
  },
  required: ["found", "title", "makes", "story", "tags", "ingredients", "steps"],
};

function rules(tags: readonly Tag[], from: "page" | "photos") {
  const courses = tags.filter((t) => t.tagGroup === "course").map((t) => t.name);
  const others = tags.filter((t) => t.tagGroup !== "course").map((t) => t.name);
  return `You copy a recipe into a family cookbook app's form. ${from === "photos" ? "The recipe is in the photos (a recipe card, cookbook page or screenshot; handwriting is common). Photos in order are pages in order." : "The recipe is somewhere in the text of a web page, among ads, comments and the writer's life story."}

Rules:
- Copy, don't invent. Keep every amount exactly as written. If something isn't there, leave it "" (or []).
- found: false when there is no recipe ${from === "photos" ? "or you can't read it" : "on the page"}; then leave everything else empty.
- title: the recipe's name in Title Case.
- makes: servings or count as short text ("12", "6 to 8 servings"), "" if not given.
- ingredients: one row per ingredient, {qty, item}. qty is the amount with its unit, written short ("2 cups", "1 tbsp", "¾ cup", "1 (14-ounce) can", "" for "salt to taste"). Expand old shorthand: "c." → "cup(s)", "T" → "tbsp", "t"/"tsp." → "tsp". item keeps its prep words ("cold butter, cubed"). Section headings like "For the crust" are not ingredients: skip them.
- steps: the method as clean imperative steps, one or two sentences each, in order. Split a run-on paragraph at natural breaks. Keep times and temperatures as written, ranges too ("bake 20 to 25 minutes", "350°F"). Leave out serving suggestions that aren't steps only if they're clearly not part of the method.
- story: ${from === "photos" ? 'only who the recipe is from or a note written on the card (e.g. "From the kitchen of Aunt Ruth."), as one short sentence; "" if none. Never describe the photo.' : '""'}
- tags: pick tag names from the lists below, spelled exactly. Always pick the one Course tag that fits best (a cake → Desserts, biscuits → Breads). Add other tags only when the recipe plainly is one (an ingredient tag for the main ingredient, a holiday the recipe names). Never invent tags.

Course tags: ${courses.join(", ") || "(none)"}
Other tags: ${others.join(", ") || "(none)"}

Reply with only JSON.`;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v).slice(0, max) : "");

/** The model's answer made safe: known tags only, rows trimmed. Null when it found no recipe. */
export function cleanImport(answer: unknown, tags: readonly Tag[]): Omit<ImportedRecipe, "via"> | null {
  const a = (answer ?? {}) as Record<string, unknown>;
  const byName = new Map(tags.map((t) => [t.name.toLowerCase(), t.name]));
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, MAX_ROWS) : []);
  const ingredients = list(a.ingredients)
    .map((r) => ({ qty: tidyAmount(str((r as Record<string, unknown>)?.qty, 100)), item: str((r as Record<string, unknown>)?.item, 200) }))
    .filter((r) => r.item);
  const steps = list(a.steps)
    .map((s) => str(typeof s === "object" && s ? (s as { text?: unknown }).text : s, 2_000).replace(/^(step\s*)?\d+[.):]\s*/i, ""))
    .filter(Boolean);
  const title = str(a.title, 200);
  if (a.found === false || !title || (!ingredients.length && !steps.length)) return null;
  return {
    title,
    makes: str(a.makes, 100),
    story: str(a.story, 1_000),
    tags: [...new Set(list(a.tags).map((t) => byName.get(str(t, 100).toLowerCase())).filter((t): t is string => !!t))].slice(0, 20),
    ingredients,
    steps,
  };
}

const readTags = Effect.gen(function* () {
  const sql = yield* SqlClient;
  return yield* sql<Tag>`SELECT name, tag_group FROM categories ORDER BY name COLLATE NOCASE`;
});

const hasCourse = (names: readonly string[], tags: readonly Tag[]) => tags.some((t) => t.tagGroup === "course" && names.includes(t.name));

// The page's recipe data rarely names one of our Course tags. A quick text-only
// question picks one (and a few obvious tags) from the title and ingredients.
const pickTags = (recipe: Omit<ImportedRecipe, "story" | "via">, tags: readonly Tag[], ask: AskJson) =>
  Effect.gen(function* () {
    if (hasCourse(recipe.tags, tags)) return recipe.tags;
    const answer = yield* ask({
      messages: [
        { role: "system", content: rules(tags, "page") },
        { role: "user", content: `Only choose tags for this recipe (copy the rest as given):\n${JSON.stringify({ title: recipe.title, ingredients: recipe.ingredients.map((i) => i.item) })}` },
      ],
      schema: ANSWER_SCHEMA,
      maxTokens: 1024,
    });
    const picked = cleanImport({ ...(answer as object), found: true, title: recipe.title, steps: ["x"] }, tags)?.tags ?? [];
    return [...new Set([...recipe.tags, ...picked])].slice(0, 20);
  }).pipe(Effect.orElseSucceed(() => recipe.tags));

export const importFromLink = (_user: SessionUser, input: unknown, ask: AskJson, fetcher: FetchPage = fetchPage) =>
  Effect.gen(function* () {
    const { url: raw } = yield* decodeInput(LinkInput)(input);
    const start = publicUrl(raw);
    if (!start) return yield* Effect.fail(new NoRecipe({ reason: "unreachable", detail: "not a public web address" }));
    const { html, url } = yield* fetcher(start);
    const tags = yield* readTags;
    const data = findJsonLdRecipe(html);
    const site = siteName(html, url, data);
    const story = sourceStory(site, start);
    const fromData = data ? recipeFromJsonLd(data, tags) : null;
    if (fromData) {
      const result: ImportedRecipe = { ...fromData, tags: yield* pickTags(fromData, tags, ask), story, via: "recipe-data" };
      console.log("recipe import", JSON.stringify({ via: result.via, host: url.hostname, ingredients: result.ingredients.length, steps: result.steps.length }));
      return result;
    }
    const text = pageText(html);
    if (text.length < 80) return yield* Effect.fail(new NoRecipe({ reason: "not_found", detail: "page has no text" }));
    const answer = yield* ask({
      messages: [
        { role: "system", content: rules(tags, "page") },
        { role: "user", content: `Page: ${url.href}\n\n"""${text}"""` },
      ],
      schema: ANSWER_SCHEMA,
      maxTokens: 4096,
      timeoutSeconds: 40,
    });
    const cleaned = cleanImport(answer, tags);
    console.log("recipe import", JSON.stringify({ via: "page-text", host: url.hostname, found: !!cleaned, ingredients: cleaned?.ingredients.length ?? 0, steps: cleaned?.steps.length ?? 0 }));
    if (!cleaned) return yield* Effect.fail(new NoRecipe({ reason: "not_found" }));
    return { ...cleaned, story, via: "page-text" } satisfies ImportedRecipe;
  });

// ---------- Photos ----------

const Photo = Schema.Struct({
  type: Schema.Literals(["image/jpeg", "image/png", "image/webp"]),
  data: Schema.String.check(
    Schema.isMinLength(100, { message: "That photo is empty" }),
    Schema.isMaxLength(MAX_PHOTO_BASE64, { message: "That photo is too big" }),
    Schema.isPattern(/^[A-Za-z0-9+/]+={0,2}$/, { message: "That photo didn't come through" }),
  ),
});
const PhotosInput = Schema.Struct({
  photos: Schema.Array(Photo).check(
    Schema.isMinLength(1, { message: "Add a photo first" }),
    Schema.isMaxLength(MAX_PHOTOS, { message: `Up to ${MAX_PHOTOS} photos` }),
  ),
});

export function photoPrompt(photos: ReadonlyArray<{ type: string; data: string }>, tags: readonly Tag[]): ChatMessage[] {
  const parts: ContentPart[] = [
    { type: "text", text: photos.length === 1 ? "Here is the recipe." : `Here is the recipe, ${photos.length} pages in order.` },
    ...photos.map((p): ContentPart => ({ type: "image_url", image_url: { url: `data:${p.type};base64,${p.data}` } })),
  ];
  return [
    { role: "system", content: rules(tags, "photos") },
    { role: "user", content: parts },
  ];
}

export const importFromPhotos = (_user: SessionUser, input: unknown, ask: AskJson) =>
  Effect.gen(function* () {
    const { photos } = yield* decodeInput(PhotosInput)(input);
    const tags = yield* readTags;
    const started = Date.now();
    const answer = yield* ask({ messages: photoPrompt(photos, tags), schema: ANSWER_SCHEMA, maxTokens: 4096, timeoutSeconds: 45 });
    const cleaned = cleanImport(answer, tags);
    console.log("recipe import", JSON.stringify({ via: "photos", pages: photos.length, ms: Date.now() - started, found: !!cleaned, ingredients: cleaned?.ingredients.length ?? 0, steps: cleaned?.steps.length ?? 0 }));
    if (!cleaned) return yield* Effect.fail(new NoRecipe({ reason: "unreadable" }));
    return { ...cleaned, via: "photos" } satisfies ImportedRecipe;
  });

import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { beforeAll, describe, expect, it } from "vitest";
import { AiFailed, type AskJson } from "~/server/ai";
import {
  cleanImport,
  decodeEntities,
  type FetchPage,
  findJsonLdRecipe,
  importFromLink,
  importFromPhotos,
  NoRecipe,
  pageText,
  photoPrompt,
  publicUrl,
  recipeFromJsonLd,
  tidyAmount,
  tagsFromWords,
} from "~/server/recipes/import";
import { alice, run, runError } from "./edit-fixtures";

const TAGS = [
  { name: "Breads", tagGroup: "course" },
  { name: "Desserts", tagGroup: "course" },
  { name: "Main Dishes", tagGroup: "course" },
  { name: "Christmas", tagGroup: "occasion" },
  { name: "Chicken", tagGroup: "ingredient" },
];

beforeAll(() =>
  run(
    Effect.gen(function* () {
      const sql = yield* SqlClient;
      yield* sql`INSERT INTO categories (id, name, tag_group) VALUES ('i-breads', 'Breads', 'course'), ('i-desserts', 'Desserts', 'course'), ('i-xmas', 'Christmas', 'occasion')`;
    }),
  ),
);

const page = (ld: unknown, extra = "") => `<html><head>
<meta property="og:site_name" content="Skillet Kitchen">
<script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>${extra}<p>My grandmother's porch...</p></body></html>`;

const cornbread = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebPage", name: "Cornbread" },
    {
      "@type": ["Recipe", "NewsArticle"],
      name: "Skillet Cornbread &amp; Honey Butter",
      recipeYield: ["8", "8 wedges"],
      recipeCategory: "Bread",
      keywords: "cornbread, southern",
      recipeIngredient: ["1 cup cornmeal", "1 &frac12; cups buttermilk", "Salt to taste"],
      recipeInstructions: [
        { "@type": "HowToSection", name: "Batter", itemListElement: [{ "@type": "HowToStep", text: "Heat the oven to 425°F." }, { "@type": "HowToStep", text: "<p>Whisk everything.</p>" }] },
        { "@type": "HowToStep", text: "Bake 20 to 25 minutes." },
      ],
    },
  ],
};

const fetched = (html: string): FetchPage => (url) => Effect.succeed({ html, url });

describe("recipe import: links", () => {
  it("only accepts public web addresses", () => {
    expect(publicUrl("cooking.nytimes.com/recipes/1")?.href).toBe("https://cooking.nytimes.com/recipes/1");
    expect(publicUrl("http://example.com/a")?.protocol).toBe("http:");
    for (const bad of ["ftp://example.com", "http://localhost:5173", "http://127.0.0.1/x", "http://[::1]/", "https://example.com:8443/", "https://user:pw@example.com/", "http://router/", "https://printer.local/"]) {
      expect(publicUrl(bad), bad).toBeNull();
    }
  });

  it("finds a Recipe inside @graph with a list @type, and maps it", () => {
    const recipe = findJsonLdRecipe(page(cornbread));
    expect(recipe).not.toBeNull();
    expect(recipeFromJsonLd(recipe!, TAGS)).toEqual({
      title: "Skillet Cornbread & Honey Butter",
      makes: "8 wedges",
      tags: ["Breads"],
      ingredients: [
        { qty: "1 cup", item: "cornmeal" },
        { qty: "1 ½ cups", item: "buttermilk" },
        { qty: "", item: "Salt to taste" },
      ],
      steps: ["Heat the oven to 425°F.", "Whisk everything.", "Bake 20 to 25 minutes."],
    });
  });

  it("splits a single block of instructions into numbered steps", () => {
    const recipe = recipeFromJsonLd({ name: "X", recipeIngredient: ["1 egg"], recipeInstructions: "1. Beat the egg.\n2. Fry it.<br>3) Eat." }, TAGS);
    expect(recipe?.steps).toEqual(["Beat the egg.", "Fry it.", "Eat."]);
    expect(recipe?.makes).toBe("");
  });

  it("matches tag names and falls back to a Course from category words", () => {
    expect(tagsFromWords(["christmas", "Dessert"], TAGS)).toEqual(["Christmas", "Desserts"]);
    expect(tagsFromWords(["Cookies"], TAGS)).toEqual(["Desserts"]);
    expect(tagsFromWords(["dinner", "chicken"], TAGS)).toEqual(["Chicken", "Main Dishes"]);
    expect(tagsFromWords([], TAGS)).toEqual([]);
  });

  it("uses the recipe data without the model when it names a Course, and says where it came from", async () => {
    const ask: AskJson = () => Effect.die("should not be called");
    const result = await run(importFromLink(alice, { url: "https://skillet.example.com/cornbread" }, ask, fetched(page(cornbread))));
    expect(result).toMatchObject({ title: "Skillet Cornbread & Honey Butter", tags: ["Breads"], via: "recipe-data", story: "From Skillet Kitchen: https://skillet.example.com/cornbread" });
  });

  it("asks the model only for tags when the recipe data names no Course", async () => {
    let asked = 0;
    const ask: AskJson = () => {
      asked++;
      return Effect.succeed({ found: true, title: "", makes: "", story: "", tags: ["desserts", "Made Up"], ingredients: [], steps: [] });
    };
    const ld = { "@type": "Recipe", name: "Lemon Bars", recipeIngredient: ["1 cup flour"], recipeInstructions: "Bake." };
    const result = await run(importFromLink(alice, { url: "https://bars.example.com/" }, ask, fetched(page(ld))));
    expect(asked).toBe(1);
    expect(result.tags).toEqual(["Desserts"]);
    expect(result.story).toBe("From Skillet Kitchen: https://bars.example.com/");
  });

  it("reads the page text with the model when there's no recipe data", async () => {
    let seen: Parameters<AskJson>[0] | undefined;
    const ask: AskJson = (req) => {
      seen = req;
      return Effect.succeed({ found: true, title: "pot roast", makes: "6", story: "ignored", tags: ["Main Dishes"], ingredients: [{ qty: "3 lb", item: "chuck roast" }], steps: ["1. Brown the roast.", "Braise 3 hours."] });
    };
    const html = `<html><head><title>Pot roast</title><script>var ads=1</script></head><body><nav>Home Recipes</nav><h1>Sunday Pot Roast</h1><p>${"We love this roast. ".repeat(10)}</p><ul><li>3 lb chuck roast</li></ul></body></html>`;
    const result = await run(importFromLink(alice, { url: "roast.example.org/sunday" }, ask, fetched(html)));
    expect(result).toEqual({ title: "pot roast", makes: "6", story: "From roast.example.org: https://roast.example.org/sunday", tags: [], ingredients: [{ qty: "3 lb", item: "chuck roast" }], steps: ["Brown the roast.", "Braise 3 hours."], via: "page-text" });
    const user = seen!.messages[1]!.content as string;
    expect(user).toContain("Sunday Pot Roast");
    expect(user).not.toContain("var ads");
    expect(user).not.toContain("Home Recipes");
  });

  it("says there's no recipe when the model finds none, and refuses non-public links", async () => {
    const ask: AskJson = () => Effect.succeed({ found: false, title: "", makes: "", story: "", tags: [], ingredients: [], steps: [] });
    const html = `<html><body><p>${"Just a blog post about my week. ".repeat(10)}</p></body></html>`;
    expect(await runError(importFromLink(alice, { url: "https://blog.example.com/" }, ask, fetched(html)))).toMatchObject({ _tag: "NoRecipe", reason: "not_found" });
    expect(await runError(importFromLink(alice, { url: "http://localhost/" }, ask, fetched(html)))).toMatchObject({ _tag: "NoRecipe", reason: "unreachable" });
    expect(await runError(importFromLink(alice, { url: "  " }, ask, fetched(html)))).toMatchObject({ _tag: "InvalidInput" });
    const down: FetchPage = () => Effect.fail(new NoRecipe({ reason: "unreachable" }));
    expect(await runError(importFromLink(alice, { url: "https://example.com/" }, ask, down))).toMatchObject({ reason: "unreachable" });
  });

  it("writes decimal amounts as kitchen fractions", () => {
    expect(["0.25 teaspoon", "0.75 cup", "2.3333332538605 cups", "1.5 lb", "1.0 cup", "1.4 kg", "2 to 2.5 cups", "350 g"].map(tidyAmount)).toEqual([
      "¼ teaspoon",
      "¾ cup",
      "2 ⅓ cups",
      "1 ½ lb",
      "1 cup",
      "1.4 kg",
      "2 to 2 ½ cups",
      "350 g",
    ]);
    expect(recipeFromJsonLd({ name: "Banana Bread", recipeIngredient: ["2.3333332538605 cups mashed bananas"], recipeInstructions: "Bake." }, TAGS)?.ingredients).toEqual([{ qty: "2 ⅓ cups", item: "mashed bananas" }]);
  });

  it("decodes entities and strips page chrome", () => {
    expect(decodeEntities("1 &frac12; cups &amp; 350&deg;F &#8211; &#x2019;")).toBe("1 ½ cups & 350°F – ’");
    expect(pageText("<header>Menu</header><p>Hello <b>there</b></p><footer>©</footer>")).toBe("Hello there");
  });
});

describe("recipe import: photos", () => {
  const photo = { type: "image/jpeg", data: "A".repeat(200) };

  it("sends every page as an image, in order, and keeps only known tags", async () => {
    let seen: Parameters<AskJson>[0] | undefined;
    const ask: AskJson = (req) => {
      seen = req;
      return Effect.succeed({ found: true, title: "Buttermilk Biscuits", makes: "12", story: "From the kitchen of Aunt Ruth.", tags: ["breads", "Christmas", "Nope"], ingredients: [{ qty: "2 cups", item: "flour" }, { qty: "", item: "" }], steps: ["Bake at 450°F about 12 minutes."] });
    };
    const result = await run(importFromPhotos(alice, { photos: [photo, { ...photo, type: "image/png" }] }, ask));
    expect(result).toEqual({ title: "Buttermilk Biscuits", makes: "12", story: "From the kitchen of Aunt Ruth.", tags: ["Breads", "Christmas"], ingredients: [{ qty: "2 cups", item: "flour" }], steps: ["Bake at 450°F about 12 minutes."], via: "photos" });
    const parts = seen!.messages[1]!.content as ReadonlyArray<{ type: string; image_url?: { url: string } }>;
    expect(parts.map((p) => p.type)).toEqual(["text", "image_url", "image_url"]);
    expect(parts[2]!.image_url!.url.startsWith("data:image/png;base64,AAAA")).toBe(true);
    expect(seen!.timeoutSeconds).toBeGreaterThan(12);
  });

  it("checks the photos before asking the model", async () => {
    const ask: AskJson = () => Effect.die("should not be called");
    expect(await runError(importFromPhotos(alice, { photos: [] }, ask))).toMatchObject({ _tag: "InvalidInput", fieldErrors: { photos: "Add a photo first" } });
    expect(await runError(importFromPhotos(alice, { photos: Array(5).fill(photo) }, ask))).toMatchObject({ _tag: "InvalidInput" });
    expect(await runError(importFromPhotos(alice, { photos: [{ type: "image/gif", data: photo.data }] }, ask))).toMatchObject({ _tag: "InvalidInput" });
    expect(await runError(importFromPhotos(alice, { photos: [{ type: "image/jpeg", data: "not base64!".repeat(20) }] }, ask))).toMatchObject({ _tag: "InvalidInput" });
  });

  it("says it couldn't read the photos, and passes model outages through", async () => {
    const none: AskJson = () => Effect.succeed({ found: false, title: "", makes: "", story: "", tags: [], ingredients: [], steps: [] });
    expect(await runError(importFromPhotos(alice, { photos: [photo] }, none))).toMatchObject({ _tag: "NoRecipe", reason: "unreadable" });
    const down: AskJson = () => Effect.fail(new AiFailed({ reason: "unavailable" }));
    expect(await runError(importFromPhotos(alice, { photos: [photo] }, down))).toMatchObject({ _tag: "AiFailed" });
  });

  it("cleanImport drops answers with no title or no rows", () => {
    expect(cleanImport({ found: true, title: "X", ingredients: [], steps: [] }, TAGS)).toBeNull();
    expect(cleanImport({ found: true, title: "", ingredients: [{ qty: "1", item: "egg" }], steps: [] }, TAGS)).toBeNull();
    expect(photoPrompt([photo], TAGS)[0]!.content).toContain("Course tags: Breads, Desserts, Main Dishes");
  });
});

import { describe, expect, it } from "vitest";
import { APP_STORE_ID, headTags, legacyRedirect, recipeCardTitle } from "~/server/web-app";

describe("old site addresses", () => {
  it("redirect to the app's", () => {
    expect(legacyRedirect("/recipes/abc")).toBe("/recipe/abc");
    expect(legacyRedirect("/recipes/abc/")).toBe("/recipe/abc");
    expect(legacyRedirect("/recipes/abc/edit")).toBe("/edit-recipe/abc");
    expect(legacyRedirect("/recipes/new")).toBe("/new-recipe");
    expect(legacyRedirect("/login")).toBe("/sign-in");
    expect(legacyRedirect("/forgot-password")).toBe("/sign-in");
    expect(legacyRedirect("/profile")).toBe("/sign-in");
    expect(legacyRedirect("/categories")).toBe("/tags");
    expect(legacyRedirect("/categories/t1")).toBe("/tag/t1");
    expect(legacyRedirect("/favorites/t1")).toBe("/favorites");
    expect(legacyRedirect("/admin/categories")).toBe("/admin/tags");
    expect(legacyRedirect("/recently-viewed")).toBe("/");
    expect(legacyRedirect("/preview/recipe/abc")).toBe("/recipe/abc");
    expect(legacyRedirect("/preview")).toBe("/");
  });

  it("never point off the site", () => {
    expect(legacyRedirect("/preview//evil.example")).toBe("/evil.example");
    expect(legacyRedirect("/preview/\\evil.example")).toBe("/evil.example");
  });

  it("leave the app's own addresses alone", () => {
    for (const path of ["/", "/recipe/abc", "/favorites", "/search", "/tags", "/tag/t1", "/admin/invites", "/join/tok", "/reset-password/tok", "/sign-in", "/new-recipe"]) {
      expect(legacyRedirect(path)).toBeNull();
    }
  });
});

describe("link cards and the app banner", () => {
  const preview = {
    title: "Snowballs | Homer Family Cookbook",
    cardTitle: "Snowballs",
    description: 'June\'s "best" cookies',
    image: { url: "https://x.test/api/v1/media/m1", width: 1200, height: 900, alt: "Snowballs" },
  };

  it("name the recipe, the site and the photo", () => {
    const tags = headTags(preview, new URL("https://x.test/recipe/r1?utm=1"), false);
    expect(tags).toContain('<meta property="og:title" content="Snowballs">');
    expect(tags).toContain('<meta property="og:site_name" content="Homer Family Cookbook">');
    expect(tags).toContain('<meta property="og:url" content="https://x.test/recipe/r1">');
    expect(tags).toContain('<meta property="og:image" content="https://x.test/api/v1/media/m1">');
    expect(tags).toContain('<meta property="og:image:width" content="1200">');
    expect(tags).toContain("&#34;best&#34;");
    expect(tags).toContain(`<meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}, app-argument=https://x.test/recipe/r1">`);
  });

  it("leave out unknown photo sizes", () => {
    const tags = headTags({ ...preview, image: { ...preview.image, width: null, height: null } }, new URL("https://x.test/recipe/r1"), false);
    expect(tags).not.toContain("og:image:width");
  });

  it("keep invite tokens out of the card's address", () => {
    const tags = headTags(preview, new URL("https://x.test/join/secret"), true);
    expect(tags).toContain('<meta property="og:url" content="https://x.test/">');
  });
});

describe("shared recipe card titles", () => {
  it("name the author when there is one", () => {
    expect(recipeCardTitle("Snowballs", "June Homer")).toBe("Snowballs by June Homer");
    expect(recipeCardTitle("Snowballs", "")).toBe("Snowballs");
  });
});

import { describe, expect, it } from "vitest";
import { legacyRedirect } from "~/server/web-app";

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

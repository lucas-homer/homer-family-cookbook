import { describe, expect, it } from "vitest";
import * as site from "~/lib/tag-names";
import * as app from "../apps/app/src/lib/tag-names";

const tags = [{ name: "Cookies & Bars" }, { name: "Casserole" }, { name: "Berries" }, { name: "Potatoes" }, { name: "Christmas" }, { name: "Pie" }];

describe.each([
  ["site", site],
  ["app", app],
])("tag names (%s)", (_, lib) => {
  it("treats case, spacing, & / and, accents and plurals as the same tag", () => {
    expect(lib.findSameTag(tags, " cookie  and bar ")?.name).toBe("Cookies & Bars");
    expect(lib.findSameTag(tags, "COOKIES&BARS")?.name).toBe("Cookies & Bars");
    expect(lib.findSameTag(tags, "berry")?.name).toBe("Berries");
    expect(lib.findSameTag(tags, "Potato")?.name).toBe("Potatoes");
    expect(lib.findSameTag(tags, "christmas")?.name).toBe("Christmas");
    expect(lib.findSameTag(tags, "Pies")?.name).toBe("Pie");
    expect(lib.findSameTag([...tags, { name: "4th of July" }], "Fourth of July")?.name).toBe("4th of July");
    expect(lib.findSameTag([{ name: "Three Ingredients" }], "3 ingredient")?.name).toBe("Three Ingredients");
    expect(lib.findSameTag(tags, "Crème")).toBeUndefined();
    expect(lib.findSameTag(tags, "Sourdough")).toBeUndefined();
    expect(lib.findSameTag(tags, "  ")).toBeUndefined();
  });

  it("suggests close spellings but not the same tag or short words", () => {
    expect(lib.similarTags(tags, "Casarole").map((t) => t.name)).toEqual(["Casserole"]);
    expect(lib.similarTags(tags, "Christmass").map((t) => t.name)).toEqual(["Christmas"]);
    expect(lib.similarTags(tags, "cookie bar")).toEqual([]); // the same tag, not a close one
    expect(lib.similarTags(tags, "Chrismas").map((t) => t.name)).toEqual(["Christmas"]);
    expect(lib.similarTags(tags, "Pea")).toEqual([]);
    expect(lib.similarTags(tags, "Sourdough")).toEqual([]);
  });

  it("cleans a new name", () => {
    expect(lib.cleanTagName("  sourdough   starter ")).toBe("Sourdough starter");
  });
});

describe("app: guessing a new tag's group", async () => {
  const { suggestTagGroup } = await import("../apps/app/src/lib/tags");
  it.each([
    ["Fourth of July", "occasion"],
    ["Mother's Day", "occasion"],
    ["Grandma Hiller", "family"],
    ["Aunt Jo’s", "family"],
    ["Joy of Cooking", "source"],
    ["Make Ahead", "practical"],
    ["Kid's favorite", "practical"],
    ["Gluten free", "practical"],
    ["Breakfast", "course"],
    ["Sourdough", "kind"],
    ["Cookies", "course"],
    ["Pound cake", "kind"],
    ["Rhubarb", "ingredient"],
    ["Brioche", null],
  ])("%s -> %s", (name, group) => {
    expect(suggestTagGroup(name)).toBe(group);
  });
  it("uses the recipe's ingredients", () => {
    expect(suggestTagGroup("Cardamom", ["2 tsp ground cardamom", "flour"])).toBe("ingredient");
    expect(suggestTagGroup("Cardamom", ["flour"])).toBeNull();
  });
});

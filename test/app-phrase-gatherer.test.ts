import { describe, expect, it } from "vitest";
import { PhraseGatherer } from "../apps/app/src/lib/phrase-gatherer";

describe("phrase gatherer", () => {
  it("sends interim speech on a pause even when iOS never says final", () => {
    const g = new PhraseGatherer();
    g.result("Escarole", false);
    expect(g.result("Escarole soup it's a main", false)).toBe("Escarole soup it's a main");
    expect(g.take()).toBe("Escarole soup it's a main");
    // The interim keeps growing with everything since the start.
    expect(g.result("Escarole soup it's a main it yields 4 to 6 servings", false)).toBe("it yields 4 to 6 servings");
    expect(g.take()).toBe("it yields 4 to 6 servings");
    expect(g.take()).toBeNull();
  });

  it("doesn't resend words when a final arrives after they were sent", () => {
    const g = new PhraseGatherer();
    g.result("two cups flour", false);
    expect(g.take()).toBe("two cups flour");
    expect(g.result("Two cups flour.", true)).toBe("");
    expect(g.take()).toBeNull();
    expect(g.result("a pinch of salt", false)).toBe("a pinch of salt");
    expect(g.take()).toBe("a pinch of salt");
  });

  it("joins finals said across short pauses into one phrase", () => {
    const g = new PhraseGatherer();
    g.result("Recipe is", true);
    g.result("escarole soup", false);
    g.result("escarole soup.", true);
    expect(g.take()).toBe("Recipe is escarole soup.");
  });
});

describe("phrase gatherer with cumulative transcripts", () => {
  it("doesn't resend the whole session when iOS repeats it after a final", () => {
    const g = new PhraseGatherer();
    g.result("Two tablespoons olive oil", false);
    expect(g.take()).toBe("Two tablespoons olive oil");
    g.result("Two tablespoons olive oil.", true);
    expect(g.take()).toBeNull();
    // The next transcript starts again from the top.
    expect(g.result("Two tablespoons olive oil. 1 small onion", false)).toBe("1 small onion");
    expect(g.take()).toBe("1 small onion");
    g.result("Two tablespoons olive oil. 1 small onion, diced.", true);
    expect(g.take()).toBe("diced.");
    expect(g.result("2 tablespoons olive oil. 1 small onion, diced. 2 carrots", false)).toBe("2 carrots");
    expect(g.take()).toBe("2 carrots");
    expect(g.take()).toBeNull();
  });

  it("starts afresh after the mic stops", () => {
    const g = new PhraseGatherer();
    g.result("lemon bars", true);
    expect(g.take()).toBe("lemon bars");
    g.reset();
    expect(g.result("a dessert", false)).toBe("a dessert");
  });
});

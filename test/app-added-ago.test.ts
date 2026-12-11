import { describe, expect, it } from "vitest";
import { addedAgo } from "../apps/app/src/lib/added-ago";

describe("addedAgo", () => {
  const now = new Date(2026, 11, 6, 14, 0);
  const at = (y: number, m: number, d: number, h = 9) => new Date(y, m, d, h).toISOString();
  it("says how long ago a recipe was added", () => {
    expect(addedAgo(at(2026, 11, 6), now)).toBe("today");
    expect(addedAgo(at(2026, 11, 5, 23), now)).toBe("yesterday");
    expect(addedAgo(at(2026, 11, 1), now)).toBe("5 days ago");
    expect(addedAgo(at(2026, 10, 28), now)).toBe("last week");
    expect(addedAgo(at(2026, 10, 15), now)).toBe("3 weeks ago");
    expect(addedAgo(at(2026, 9, 2), now)).toBe("Oct 2");
    expect(addedAgo(at(2025, 2, 4), now)).toBe("Mar 4, 2025");
  });
});

// How tag names are compared, so a new tag never duplicates an existing one.
// "Cookies & Bars", "cookie and bar" and " COOKIES  &  BARS " are the same tag.
// Copy of src/lib/tag-names.ts on the site (the app does not import site code):
// keep the two in step. test/tag-names.test.ts checks both.

export const TAG_NAME_MAX = 40;

// "Fourth of July" and "4th of July" are the same tag.
const NUMBER_WORDS: Record<string, string> = {
  first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th", sixth: "6th", seventh: "7th", eighth: "8th", ninth: "9th", tenth: "10th",
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", twelve: "12",
};

function singular(word: string): string {
  if (NUMBER_WORDS[word]) return NUMBER_WORDS[word];
  let w = word;
  if (w.length > 3 && w.endsWith("ies")) w = w.slice(0, -1); // berries -> berrie, cookies -> cookie
  else if (w.length > 3 && /(ch|sh|x|z|ss|o)es$/.test(w)) w = w.slice(0, -2); // dishes, glasses, tomatoes
  else if (w.length > 2 && w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us")) w = w.slice(0, -1);
  // berry and berries both end up as "berrie"
  if (w.length > 2 && /[^aeiou]y$/.test(w)) w = `${w.slice(0, -1)}ie`;
  return w;
}

/** The comparison key: lower case, no accents or punctuation, "&" = "and", singular words, numbers as digits. */
export function tagKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map(singular)
    .join(" ");
}

/** What a new tag is saved as: trimmed, single spaces, first letter capitalized. */
export function cleanTagName(name: string): string {
  const t = name.trim().replace(/\s+/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** The existing tag that a new name would duplicate, if any. */
export function findSameTag<T extends { readonly name: string }>(tags: readonly T[], name: string): T | undefined {
  const key = tagKey(name);
  return key ? tags.find((t) => tagKey(t.name) === key) : undefined;
}

function distance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length]!;
}

/** Tags spelled close to `name` ("Casarole" -> Casserole), closest first, at most `limit`. */
export function similarTags<T extends { readonly name: string }>(tags: readonly T[], name: string, limit = 3): T[] {
  const key = tagKey(name);
  if (key.length < 4) return [];
  const allowed = key.length >= 7 ? 2 : 1;
  return tags
    .map((t) => ({ t, d: distance(key, tagKey(t.name)) }))
    .filter(({ d }) => d > 0 && d <= allowed)
    .sort((a, b) => a.d - b.d || a.t.name.localeCompare(b.t.name))
    .slice(0, limit)
    .map(({ t }) => t);
}

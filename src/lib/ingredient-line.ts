// Splitting an ingredient line into amount and name. Plain TypeScript with no
// imports, shared by the Worker (recipe import) and the app (pasted lists).

// "2 cups flour", "1½ tsp salt", "a pinch of salt", "3 eggs".
const UNIT_WORDS =
  "cups?|c|tablespoons?|tbsps?|tbs|T|teaspoons?|tsps?|t|pounds?|lbs?|ounces?|oz|grams?|g|kilograms?|kg|ml|milliliters?|liters?|l|quarts?|qts?|pints?|pts?|gallons?|sticks?|cans?|packages?|pkgs?|cloves?|pinch(?:es)?|dash(?:es)?|slices?|large|medium|small|whole|handfuls?|bunch(?:es)?|heads?|sprigs?|envelopes?|jars?|bottles?|boxes?|dozen";
const AMOUNT = String.raw`(?:\d+(?:[.,]\d+)?(?:\s+\d+\/\d+|\s*[½¼¾⅓⅔⅛])?|\d+\/\d+|[½¼¾⅓⅔⅛]|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|half(?:\s+a)?)`;
const LINE = new RegExp(
  String.raw`^\s*(?:[-•*]\s*)?(${AMOUNT}(?:\s*(?:-|–|to)\s*${AMOUNT})?(?:\s+(?:${UNIT_WORDS})\b\.?)?)\s+(?:of\s+)?(.+)$`,
  "i",
);

/** Splits "2 cups flour" into quantity and name. A line with no amount is all name. */
export function parseIngredientLine(line: string): { quantity: string; name: string } {
  const text = line.trim().replace(/^[-•*]\s*/, "");
  const m = LINE.exec(text);
  if (!m) return { quantity: "", name: text };
  return { quantity: m[1]!.trim(), name: m[2]!.trim() };
}

/** A pasted list: one ingredient per non-empty line. */
export function parseIngredientList(text: string): { quantity: string; name: string }[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map(parseIngredientLine);
}

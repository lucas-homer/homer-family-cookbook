import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { TAG_NAME_MAX } from "~/lib/tag-names";
import { TAG_GROUPS, type TagGroup } from "~/lib/tag-groups";
import type { AskJson } from "../ai";
import type { SessionUser } from "../auth/current-user";
import { decodeInput, Text } from "../input";

// When the app's word rules can't place a new tag's name, the recipe model
// guesses its group, using the cookbook's own tags in each group as examples.
// Only a suggestion: the person can change it or Skip.

const SuggestInput = Schema.Struct({ name: Text(1, TAG_NAME_MAX, "Name required") });
const CHOICES = TAG_GROUPS.filter((g) => g.id !== "other");
const IDS = CHOICES.map((g) => g.id) as string[];

export function suggestPrompt(name: string, tags: ReadonlyArray<{ name: string; tagGroup: string }>): string {
  const lines = CHOICES.map((g) => {
    const examples = tags.filter((t) => t.tagGroup === g.id).map((t) => t.name).slice(0, 12);
    return `- ${g.id} (${g.label}): ${examples.length ? examples.join(", ") : "no tags yet"}`;
  });
  return [
    "A family cookbook groups its recipe tags. Here are the groups, with the tags already in each:",
    ...lines,
    `Which group fits a new tag called "${name}"? Answer "none" if no group fits well.`,
  ].join("\n");
}

const schema = {
  type: "object",
  properties: { group: { type: "string", enum: [...IDS, "none"] } },
  required: ["group"],
};

export const suggestTagGroup = (_user: SessionUser, input: unknown, ask: AskJson) =>
  Effect.gen(function* () {
    const { name } = yield* decodeInput(SuggestInput)(input);
    const sql = yield* SqlClient;
    const tags = yield* sql<{ name: string; tagGroup: string }>`SELECT name, tag_group FROM categories ORDER BY name COLLATE NOCASE`;
    const answer = yield* ask({ messages: [{ role: "user", content: suggestPrompt(name, tags) }], schema, maxTokens: 30, timeoutSeconds: 6 });
    const group = (answer as { group?: unknown } | null)?.group;
    return { tagGroup: typeof group === "string" && IDS.includes(group) ? (group as TagGroup) : null };
  });

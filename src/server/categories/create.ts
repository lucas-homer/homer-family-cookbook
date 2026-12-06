import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { cleanTagName, findSameTag, TAG_NAME_MAX } from "~/lib/tag-names";
import { TAG_GROUP_IDS } from "~/lib/tag-groups";
import type { SessionUser } from "../auth/current-user";
import { decodeInput, Text } from "../input";
import type { TagData } from "./read";

// Anyone signed in can make a tag from the recipe form (Lucas, Dec 2026).
// A name that matches an existing tag (case, spacing, "&"/"and", plurals:
// see tagKey) returns that tag instead of making a second one.

const CreateTagInput = Schema.Struct({
  name: Text(1, TAG_NAME_MAX, "Name required"),
  // Left out ("Skip" on the form): the tag goes in Other.
  tagGroup: Schema.optional(Schema.NullOr(Schema.Literals(TAG_GROUP_IDS))),
});

export const createTag = (_user: SessionUser, input: unknown) =>
  Effect.gen(function* () {
    const { name: raw, tagGroup: picked } = yield* decodeInput(CreateTagInput)(input);
    const tagGroup = picked ?? "other";
    const name = cleanTagName(raw);
    const sql = yield* SqlClient;
    const existing = yield* sql<TagData>`SELECT id, name, tag_group FROM categories`;
    const same = findSameTag(existing, name);
    if (same) return { tag: same, created: false };
    const id = crypto.randomUUID();
    // The NOT EXISTS covers someone saving the same name at the same moment.
    const rows = yield* sql<{ id: string }>`
      INSERT INTO categories (id, name, tag_group)
      SELECT ${id}, ${name}, ${tagGroup}
      WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = ${name} COLLATE NOCASE)
      RETURNING id`;
    if (rows.length === 0) {
      const [other] = yield* sql<TagData>`SELECT id, name, tag_group FROM categories WHERE name = ${name} COLLATE NOCASE`;
      if (other) return { tag: other, created: false };
    }
    return { tag: { id, name, tagGroup } satisfies TagData, created: true };
  });

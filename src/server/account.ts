import { D1Client } from "@effect/sql-d1/D1Client";
import { Clock, Effect, Schema } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import type { SessionUser } from "./auth/current-user";
import { authenticate } from "./auth/password";
import { InvalidInput } from "./errors";
import { decodeInput } from "./input";

// Deleting your own account, from the website's profile page or the app.
// Lucas's decision (Nov 2026): the recipes, notes and photos the person added
// stay in the cookbook, credited to the name they used. Everything that is
// about them alone goes: email, password, sessions, reset links, favorites,
// recently viewed and invite records. The email becomes a placeholder, so it
// can't sign in and can be invited again later.

const DeleteAccountInput = Schema.Struct({
  password: Schema.String.check(Schema.isMinLength(1, { message: "Enter your password to confirm" })),
});

const invalid = (fieldErrors: Record<string, string>) => new InvalidInput({ fieldErrors });

export const deletedEmail = (userId: string) => `deleted-${userId}@deleted.invalid`;

/**
 * The statements that erase someone's personal data and stop them signing in,
 * keeping their name on what they added. Used by deleting your own account
 * and by an admin removing someone (moderation.ts). Run them as one batch.
 */
export const eraseAccountStatements = (db: D1Client, userId: string, now: string) => [
  db`DELETE FROM sessions WHERE user_id = ${userId}`,
  db`DELETE FROM password_resets WHERE user_id = ${userId}`,
  db`DELETE FROM favorites WHERE user_id = ${userId}`,
  db`DELETE FROM recipe_reads WHERE user_id = ${userId}`,
  db`DELETE FROM invite_uses WHERE user_id = ${userId}`,
  db`DELETE FROM hidden_authors WHERE user_id = ${userId}`,
  db`UPDATE invites SET expires_at = '1970-01-01T00:00:00.000Z'
    WHERE created_by = ${userId} AND used_at IS NULL AND expires_at > ${now}`,
  db`UPDATE users SET email = ${deletedEmail(userId)}, password_hash = NULL, role = 'MEMBER',
      deleted_at = ${now}, updated_at = ${now}
    WHERE id = ${userId}`,
] as const;

export const deleteAccount = (
  user: SessionUser,
  input: unknown,
): Effect.Effect<void, InvalidInput | SqlError, D1Client> =>
  Effect.gen(function* () {
    const { password } = yield* decodeInput(DeleteAccountInput)(input);
    const db = yield* D1Client;

    yield* authenticate({ email: user.email, password }).pipe(
      Effect.provideService(SqlClient, db),
      Effect.catchTag("InvalidCredentials", () => Effect.fail(invalid({ password: "That password isn't right" }))),
    );

    if (user.role === "ADMIN") {
      const others = yield* db`SELECT 1 FROM users WHERE role = 'ADMIN' AND deleted_at IS NULL AND id != ${user.id} LIMIT 1`;
      if (others.length === 0) {
        return yield* invalid({ form: "You're the only admin. Make someone else an admin before deleting your account." });
      }
    }

    const now = new Date(yield* Clock.currentTimeMillis).toISOString();
    // One batch, all or nothing.
    yield* db.batch(eraseAccountStatements(db, user.id, now));
  });

import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import type { SessionUser } from "./auth/current-user";
import { Forbidden, InvalidInput, NotFound } from "./errors";
import { decodeInput, Id, isAdmin } from "./input";

// The admin dashboard's reads and its tools for people: change a role, sign
// someone out everywhere. Invites and tags have their own modules
// (auth/invites.ts, categories-admin.ts). Every function checks the caller is
// an admin itself.

export const assertAdmin = (user: SessionUser) =>
  isAdmin(user) ? Effect.void : Effect.fail(new Forbidden({ reason: "Admins only" }));

export interface AdminOverview {
  readonly counts: {
    readonly recipes: number;
    readonly people: number;
    readonly photos: number;
    readonly recipesThisMonth: number;
    readonly openInvites: number;
    readonly recipesWithoutPhotos: number;
  };
  readonly recentRecipes: ReadonlyArray<{ id: string; title: string; firstName: string; lastName: string | null; createdAt: string }>;
  readonly newestPeople: ReadonlyArray<{ id: string; firstName: string; lastName: string | null; createdAt: string }>;
}

export const adminOverview = (user: SessionUser) =>
  Effect.gen(function* () {
    yield* assertAdmin(user);
    const sql = yield* SqlClient;
    const now = new Date();
    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const [counts] = yield* sql<AdminOverview["counts"]>`
      SELECT
        (SELECT count(*) FROM recipes) AS recipes,
        (SELECT count(*) FROM users WHERE deleted_at IS NULL) AS people,
        (SELECT count(*) FROM recipe_media WHERE kind = 'photo') AS photos,
        (SELECT count(*) FROM recipes WHERE created_at >= ${monthAgo}) AS recipes_this_month,
        (SELECT count(*) FROM invites WHERE used_at IS NULL AND expires_at > ${now.toISOString()}) AS open_invites,
        (SELECT count(*) FROM recipes r WHERE NOT EXISTS (
          SELECT 1 FROM recipe_media m WHERE m.recipe_id = r.id AND m.kind = 'photo')) AS recipes_without_photos`;
    const recentRecipes = yield* sql<AdminOverview["recentRecipes"][number]>`
      SELECT r.id, r.title, u.first_name, u.last_name, r.created_at
      FROM recipes r JOIN users u ON u.id = r.user_id
      ORDER BY r.created_at DESC, r.id LIMIT 6`;
    const newestPeople = yield* sql<AdminOverview["newestPeople"][number]>`
      SELECT id, first_name, last_name, created_at FROM users WHERE deleted_at IS NULL ORDER BY created_at DESC, id LIMIT 6`;
    return { counts: counts!, recentRecipes, newestPeople } satisfies AdminOverview;
  });

export interface AdminPerson {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string | null;
  readonly role: "ADMIN" | "MEMBER";
  readonly createdAt: string;
  readonly recipeCount: number;
  readonly favoriteCount: number;
  /** Latest sign-in or recipe read, whichever is newer. */
  readonly lastActiveAt: string | null;
  /** Devices and browsers signed in now. */
  readonly sessionCount: number;
}

export const listPeople = (user: SessionUser) =>
  Effect.gen(function* () {
    yield* assertAdmin(user);
    const sql = yield* SqlClient;
    const now = new Date().toISOString();
    return yield* sql<AdminPerson>`
      SELECT u.id, u.email, u.first_name, u.last_name, u.role, u.created_at,
        (SELECT count(*) FROM recipes r WHERE r.user_id = u.id) AS recipe_count,
        (SELECT count(*) FROM favorites f WHERE f.user_id = u.id) AS favorite_count,
        (SELECT count(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ${now}) AS session_count,
        nullif(max(
          coalesce((SELECT max(s.created_at) FROM sessions s WHERE s.user_id = u.id), ''),
          coalesce((SELECT max(rr.updated_at) FROM recipe_reads rr WHERE rr.user_id = u.id), '')
        ), '') AS last_active_at
      FROM users u
      WHERE u.deleted_at IS NULL
      ORDER BY u.first_name COLLATE NOCASE, u.last_name COLLATE NOCASE, u.id`;
  });

const SetRoleInput = Schema.Struct({ userId: Id, role: Schema.Literals(["ADMIN", "MEMBER"]) });

/** Make someone an admin, or a member again. Admins can't change their own role, so there is always one left. */
export const setRole = (user: SessionUser, input: unknown) =>
  Effect.gen(function* () {
    yield* assertAdmin(user);
    const { userId, role } = yield* decodeInput(SetRoleInput)(input);
    if (userId === user.id) {
      return yield* Effect.fail(new InvalidInput({ fieldErrors: { role: "You can't change your own role." } }));
    }
    const sql = yield* SqlClient;
    const rows = yield* sql<{ id: string }>`
      UPDATE users SET role = ${role}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ${userId} RETURNING id`;
    if (!rows[0]) return yield* Effect.fail(new NotFound({ entity: "User", id: userId }));
    return { id: userId, role };
  });

/** Signs someone out on every phone and browser, for a lost phone or a shared computer. */
export const signOutEverywhere = (user: SessionUser, input: unknown) =>
  Effect.gen(function* () {
    yield* assertAdmin(user);
    const { userId } = yield* decodeInput(Schema.Struct({ userId: Id }))(input);
    const sql = yield* SqlClient;
    const found = yield* sql<{ id: string }>`SELECT id FROM users WHERE id = ${userId}`;
    if (!found[0]) return yield* Effect.fail(new NotFound({ entity: "User", id: userId }));
    const removed = yield* sql<{ id: string }>`DELETE FROM sessions WHERE user_id = ${userId} RETURNING id`;
    return { signedOut: removed.length };
  });

/** The email address to send a reset link to, for "Email a reset link". */
export const emailOf = (user: SessionUser, input: unknown) =>
  Effect.gen(function* () {
    yield* assertAdmin(user);
    const { userId } = yield* decodeInput(Schema.Struct({ userId: Id }))(input);
    const sql = yield* SqlClient;
    const rows = yield* sql<{ email: string }>`SELECT email FROM users WHERE id = ${userId}`;
    if (!rows[0]) return yield* Effect.fail(new NotFound({ entity: "User", id: userId }));
    return rows[0].email;
  });

/** Recipes with no photo yet, newest first, so someone can add one. */
export const recipesWithoutPhotos = (user: SessionUser) =>
  Effect.gen(function* () {
    yield* assertAdmin(user);
    const sql = yield* SqlClient;
    return yield* sql<{ id: string; title: string; firstName: string; lastName: string | null; createdAt: string }>`
      SELECT r.id, r.title, u.first_name, u.last_name, r.created_at
      FROM recipes r JOIN users u ON u.id = r.user_id
      WHERE NOT EXISTS (SELECT 1 FROM recipe_media m WHERE m.recipe_id = r.id AND m.kind = 'photo')
      ORDER BY r.created_at DESC, r.id LIMIT 200`;
  });

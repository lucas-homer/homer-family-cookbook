import bcrypt from "bcryptjs";
import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { describe, expect, it } from "vitest";
import { deleteAccount, deletedEmail } from "~/server/account";
import { authenticate } from "~/server/auth/password";
import { createSession, validateSession } from "~/server/auth/session";
import { runtime } from "~/server/runtime";

type Services = Parameters<typeof runtime.runPromise>[0] extends Effect.Effect<any, any, infer R> ? R : never;
const run = <A, E>(effect: Effect.Effect<A, E, Services>) => runtime.runPromise(effect);
const sql = <A extends object = Record<string, unknown>>(build: (sql: SqlClient) => Effect.Effect<ReadonlyArray<A>, unknown>) =>
  run(Effect.flatMap(SqlClient, build));

const PASSWORD = "a fine password";
const hash = bcrypt.hashSync(PASSWORD, 4);

const makeUser = async (id: string, role: "ADMIN" | "MEMBER" = "MEMBER") => {
  await sql((s) => s`INSERT INTO users (id, email, first_name, last_name, role, password_hash) VALUES (${id}, ${`${id}@example.test`}, 'June', 'Homer', ${role}, ${hash})`);
  return { id, email: `${id}@example.test`, firstName: "June", lastName: "Homer", role } as const;
};

const fieldErrorsOf = async (effect: Effect.Effect<unknown, { _tag: string }, Services>) => {
  const error = await run(Effect.flip(effect));
  return "fieldErrors" in error ? (error.fieldErrors as Record<string, string>) : {};
};

describe("deleting your account", () => {
  it("removes personal data, keeps recipes and notes, and ends every session", async () => {
    const user = await makeUser("del-1");
    await sql((s) => s`INSERT INTO recipes (id, title, instructions, user_id) VALUES ('del-r', 'Pie', 'Bake', ${user.id})`);
    await sql((s) => s`INSERT INTO notes (id, recipe_id, user_id, content) VALUES ('del-n', 'del-r', ${user.id}, 'Great pie')`);
    await sql((s) => s`INSERT INTO favorites (recipe_id, user_id) VALUES ('del-r', ${user.id})`);
    const session = await run(createSession(user.id));

    await run(deleteAccount(user, { password: PASSWORD }));

    const [row] = await sql<{ email: string; passwordHash: string | null; deletedAt: string | null; firstName: string }>(
      (s) => s`SELECT email, password_hash, deleted_at, first_name FROM users WHERE id = ${user.id}`,
    );
    expect(row).toMatchObject({ email: deletedEmail(user.id), passwordHash: null, firstName: "June" });
    expect(row!.deletedAt).not.toBeNull();
    expect(await run(validateSession(session.token))).toBeFalsy();
    expect(await sql((s) => s`SELECT 1 FROM favorites WHERE user_id = ${user.id}`)).toHaveLength(0);
    expect(await sql((s) => s`SELECT 1 FROM recipes WHERE id = 'del-r' AND user_id = ${user.id}`)).toHaveLength(1);
    expect(await sql((s) => s`SELECT 1 FROM notes WHERE id = 'del-n'`)).toHaveLength(1);
    const login = await run(Effect.flip(authenticate({ email: user.email, password: PASSWORD })));
    expect(login._tag).toBe("InvalidCredentials");
  });

  it("needs the right password", async () => {
    const user = await makeUser("del-2");
    expect(await fieldErrorsOf(deleteAccount(user, { password: "wrong one" }))).toHaveProperty("password");
    expect(await fieldErrorsOf(deleteAccount(user, {}))).toHaveProperty("password");
    expect(await sql((s) => s`SELECT 1 FROM users WHERE id = ${user.id} AND deleted_at IS NULL`)).toHaveLength(1);
  });

  it("won't delete the last admin", async () => {
    await sql((s) => s`UPDATE users SET role = 'MEMBER' WHERE role = 'ADMIN'`);
    const admin = await makeUser("del-admin", "ADMIN");
    expect(await fieldErrorsOf(deleteAccount(admin, { password: PASSWORD }))).toHaveProperty("form");
    await makeUser("del-admin-2", "ADMIN");
    await run(deleteAccount(admin, { password: PASSWORD }));
    expect(await sql((s) => s`SELECT role FROM users WHERE id = ${admin.id}`)).toEqual([{ role: "MEMBER" }]);
  });
});

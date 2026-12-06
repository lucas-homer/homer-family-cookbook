import bcrypt from "bcryptjs";
import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { beforeAll, describe, expect, it } from "vitest";
import { handleApiRequest } from "~/server/api/handler";
import { generateToken, hashToken } from "~/server/auth/tokens";
import { runtime } from "~/server/runtime";

const BASE = "https://cookbook.example/api/v1/";

const call = async (path: string, init: { method?: string; token?: string; body?: unknown } = {}) => {
  const headers = new Headers();
  if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await runtime.runPromise(
    handleApiRequest(
      new Request(BASE + path, { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }),
    ),
  );
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as Record<string, any>) : null };
};

const PASSWORD = "correct horse battery";
const signIn = async (email: string) => {
  const res = await call("auth/token", { method: "POST", body: { email, password: PASSWORD } });
  return res.body!.token as string;
};

const sql = <A extends object>(build: (sql: SqlClient) => Effect.Effect<ReadonlyArray<A>, unknown>) =>
  runtime.runPromise(Effect.flatMap(SqlClient, build) as Effect.Effect<ReadonlyArray<A>, unknown, never>);

let admin = "";
let member = "";

beforeAll(async () => {
  const hash = bcrypt.hashSync(PASSWORD, 4);
  await sql(
    (s) => s`INSERT INTO users (id, email, role, first_name, last_name, password_hash) VALUES
      ('ad-admin', 'boss@example.test', 'ADMIN', 'Ada', 'Homer', ${hash}),
      ('ad-member', 'kid@example.test', 'MEMBER', 'Kit', NULL, ${hash})`,
  );
  await sql((s) => s`INSERT INTO categories (id, name, tag_group) VALUES ('ad-course', 'Mains', 'course'), ('ad-occ', 'Easter', 'occasion')`);
  await sql((s) => s`INSERT INTO recipes (id, title, instructions, user_id) VALUES ('ad-r1', 'Ham', 'Bake', 'ad-member')`);
  await sql((s) => s`INSERT INTO recipe_categories (recipe_id, category_id) VALUES ('ad-r1', 'ad-course'), ('ad-r1', 'ad-occ')`);
  admin = await signIn("boss@example.test");
  member = await signIn("kid@example.test");
});

describe("admin API access", () => {
  it("needs a token, and refuses members", async () => {
    for (const path of ["admin/overview", "admin/people", "admin/invites", "admin/tags", "admin/recipes/without-photos"]) {
      expect((await call(path)).status).toBe(401);
      expect((await call(path, { token: member })).status).toBe(403);
    }
    expect((await call("admin/people/ad-admin/role", { method: "PUT", token: member, body: { role: "MEMBER" } })).status).toBe(403);
    expect((await call("admin/invites", { method: "POST", token: member, body: { email: "", role: "ADMIN", expiresInDays: 7 } })).status).toBe(403);
  });
});

describe("admin overview and people", () => {
  it("counts recipes, people and recipes without photos", async () => {
    const res = await call("admin/overview", { token: admin });
    expect(res.status).toBe(200);
    expect(res.body!.counts).toMatchObject({ recipes: 1, people: 2, photos: 0, recipesWithoutPhotos: 1 });
    expect(res.body!.recentRecipes[0]).toMatchObject({ id: "ad-r1", title: "Ham", firstName: "Kit" });
    const none = await call("admin/recipes/without-photos", { token: admin });
    expect(none.body!.recipes.map((r: { id: string }) => r.id)).toEqual(["ad-r1"]);
  });

  it("lists people without password hashes", async () => {
    const res = await call("admin/people", { token: admin });
    expect(res.status).toBe(200);
    const kit = res.body!.people.find((p: { id: string }) => p.id === "ad-member");
    expect(kit).toMatchObject({ email: "kid@example.test", role: "MEMBER", recipeCount: 1 });
    expect(kit.sessionCount).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
  });

  it("changes someone's role, but never the admin's own", async () => {
    const own = await call("admin/people/ad-admin/role", { method: "PUT", token: admin, body: { role: "MEMBER" } });
    expect(own.status).toBe(400);
    expect(own.body!.fieldErrors.role).toMatch(/own role/);

    expect((await call("admin/people/ad-member/role", { method: "PUT", token: admin, body: { role: "BOSS" } })).status).toBe(400);
    expect((await call("admin/people/nobody/role", { method: "PUT", token: admin, body: { role: "ADMIN" } })).status).toBe(404);

    const up = await call("admin/people/ad-member/role", { method: "PUT", token: admin, body: { role: "ADMIN" } });
    expect(up.body).toEqual({ id: "ad-member", role: "ADMIN" });
    expect((await call("admin/overview", { token: member })).status).toBe(200);
    await call("admin/people/ad-member/role", { method: "PUT", token: admin, body: { role: "MEMBER" } });
    expect((await call("admin/overview", { token: member })).status).toBe(403);
  });

  it("signs someone out everywhere", async () => {
    const extra = await signIn("kid@example.test");
    const res = await call("admin/people/ad-member/sessions", { method: "DELETE", token: admin });
    expect(res.status).toBe(200);
    expect(res.body!.signedOut).toBeGreaterThanOrEqual(2);
    expect((await call("me", { token: extra })).status).toBe(401);
    expect((await call("me", { token: member })).status).toBe(401);
    member = await signIn("kid@example.test");
  });

  it("asks for a reset email for someone, with 202", async () => {
    expect((await call("admin/people/ad-member/password-reset", { method: "POST", token: admin })).status).toBe(202);
    expect((await call("admin/people/nobody/password-reset", { method: "POST", token: admin })).status).toBe(404);
  });
});

describe("admin invites", () => {
  it("makes a family link, lists it and revokes it", async () => {
    const made = await call("admin/invites", { method: "POST", token: admin, body: { email: "", role: "MEMBER", expiresInDays: 14, maxUses: 20 } });
    expect(made.status).toBe(201);
    expect(made.body!.url).toMatch(/^https:\/\/homerfamilycookbook\.com\/join\/[A-Za-z0-9_-]{43}$/);

    const list = await call("admin/invites", { token: admin });
    const invite = list.body!.invites.find((i: { id: string }) => i.id === made.body!.id);
    expect(invite).toMatchObject({ status: "pending", maxUses: 20, useCount: 0, createdByName: "Ada Homer" });

    expect((await call(`admin/invites/${made.body!.id}`, { method: "DELETE", token: admin })).status).toBe(204);
    const again = await call(`admin/invites/${made.body!.id}`, { method: "DELETE", token: admin });
    expect(again.status).toBe(400);
  });

  it("refuses a family link for admins", async () => {
    const res = await call("admin/invites", { method: "POST", token: admin, body: { email: "", role: "ADMIN", expiresInDays: 14, maxUses: 5 } });
    expect(res.status).toBe(400);
    expect(res.body!.fieldErrors.role).toBeTruthy();
  });

  it("reports people who already have an account when sending email invites", async () => {
    const res = await call("admin/invites/send", { method: "POST", token: admin, body: { emails: "kid@example.test, not-an-email", role: "MEMBER", expiresInDays: 7, message: "" } });
    expect(res.status).toBe(200);
    expect(res.body!.results).toEqual([
      { email: "kid@example.test", status: "has-account" },
      { email: "not-an-email", status: "invalid" },
    ]);
  });
});

describe("admin tags", () => {
  it("adds, renames and lists tags, and keeps every recipe's Course", async () => {
    const add = await call("admin/tags", { method: "POST", token: admin, body: { name: "Soups", description: "", tagGroup: "course" } });
    expect(add.status).toBe(201);
    const dup = await call("admin/tags", { method: "POST", token: admin, body: { name: "soups", description: "", tagGroup: "kind" } });
    expect(dup.status).toBe(400);

    const rename = await call(`admin/tags/${add.body!.id}`, { method: "PUT", token: admin, body: { name: "Soups & stews", description: "Warm", tagGroup: "course" } });
    expect(rename.status).toBe(200);

    // Mains is Ham's only Course tag, so it can't leave the Course group.
    const move = await call("admin/tags/ad-course", { method: "PUT", token: admin, body: { name: "Mains", description: "", tagGroup: "kind" } });
    expect(move.status).toBe(400);
    expect(move.body!.fieldErrors.tagGroup).toBeTruthy();

    const list = await call("admin/tags", { token: admin });
    expect(list.body!.tags.find((t: { id: string }) => t.id === add.body!.id)).toMatchObject({ name: "Soups & stews", description: "Warm", recipeCount: 0 });
  });
});

describe("password reset from a link", () => {
  it("checks the link, sets the password and returns a fresh token", async () => {
    const token = generateToken();
    const hash = await runtime.runPromise(hashToken(token));
    const expires = new Date(Date.now() + 60_000).toISOString();
    await sql((s) => s`INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (${hash}, 'ad-member', ${expires})`);

    expect((await call(`auth/password-reset/${token}`)).body).toEqual({ open: true });
    expect((await call(`auth/password-reset/${"x".repeat(43)}`)).body).toEqual({ open: false });

    const short = await call(`auth/password-reset/${token}`, { method: "POST", body: { password: "x" } });
    expect(short.status).toBe(400);

    const res = await call(`auth/password-reset/${token}`, { method: "POST", body: { password: "a brand new password" } });
    expect(res.status).toBe(201);
    expect(res.body!.user).toMatchObject({ id: "ad-member" });
    expect((await call("me", { token: res.body!.token })).status).toBe(200);
    expect((await call("me", { token: member })).status).toBe(401);
    expect((await call(`auth/password-reset/${token}`)).body).toEqual({ open: false });
  });
});

describe("making tags from the recipe form", () => {
  // Kit's sign-ins are used up by the tests above (rate limit), so a second member.
  let cook = "";
  beforeAll(async () => {
    const hash = bcrypt.hashSync(PASSWORD, 4);
    await sql((s) => s`INSERT INTO users (id, email, role, first_name, password_hash) VALUES ('ad-cook', 'cook@example.test', 'MEMBER', 'Cook', ${hash})`);
    cook = await signIn("cook@example.test");
  });

  it("lets any signed-in person make a tag, and returns the existing one for the same name", async () => {
    expect((await call("tags", { method: "POST", body: { name: "Sourdough", tagGroup: "kind" } })).status).toBe(401);
    const made = await call("tags", { method: "POST", token: cook, body: { name: "  sourdough ", tagGroup: "kind" } });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ created: true, tag: { name: "Sourdough", tagGroup: "kind" } });
    const again = await call("tags", { method: "POST", token: cook, body: { name: "SOURDOUGHS", tagGroup: "course" } });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ created: false, tag: { id: made.body!.tag.id, name: "Sourdough", tagGroup: "kind" } });
    const easter = await call("tags", { method: "POST", token: cook, body: { name: "easter", tagGroup: "kind" } });
    expect(easter.body).toMatchObject({ created: false, tag: { id: "ad-occ" } });
    const bad = await call("tags", { method: "POST", token: cook, body: { name: "x".repeat(41), tagGroup: "kind" } });
    expect(bad.status).toBe(400);
    expect((await call("tags", { method: "POST", token: cook, body: { name: "Nope", tagGroup: "made-up" } })).status).toBe(400);
    // Skipping the group puts the tag in Other.
    const skipped = await call("tags", { method: "POST", token: cook, body: { name: "Weird stuff", tagGroup: null } });
    expect(skipped.body).toMatchObject({ created: true, tag: { name: "Weird stuff", tagGroup: "other" } });
    const left = await call("tags", { method: "POST", token: cook, body: { name: "Odd things" } });
    expect(left.body).toMatchObject({ created: true, tag: { tagGroup: "other" } });
  });

  it("lets admins delete only tags no recipe uses", async () => {
    const made = await call("tags", { method: "POST", token: cook, body: { name: "Leftovers", tagGroup: "practical" } });
    const id = made.body!.tag.id as string;
    expect((await call(`admin/tags/${id}`, { method: "DELETE", token: cook })).status).toBe(403);
    const used = await call("admin/tags/ad-occ", { method: "DELETE", token: admin });
    expect(used.status).toBe(400);
    expect(used.body!.fieldErrors.form).toMatch(/1 recipe uses this tag/);
    expect((await call(`admin/tags/${id}`, { method: "DELETE", token: admin })).status).toBe(200);
    expect((await call(`admin/tags/${id}`, { method: "DELETE", token: admin })).status).toBe(404);
  });
});

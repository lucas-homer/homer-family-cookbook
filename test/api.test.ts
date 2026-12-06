import bcrypt from "bcryptjs";
import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { beforeAll, describe, expect, it } from "vitest";
import { handleApiRequest } from "~/server/api/handler";
import { createInvite } from "~/server/auth/invites";
import { createSession } from "~/server/auth/session";
import { runtime } from "~/server/runtime";

const BASE = "https://cookbook.example/api/v1/";

const call = async (path: string, init: RequestInit & { token?: string; body?: string } = {}) => {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await runtime.runPromise(handleApiRequest(new Request(BASE + path, { ...init, headers })));
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as Record<string, any>) : null, headers: response.headers };
};

const signIn = async (email = "api@example.test", password = "correct horse battery") =>
  call("auth/token", { method: "POST", body: JSON.stringify({ email, password }) });

beforeAll(async () => {
  const hash = bcrypt.hashSync("correct horse battery", 4);
  await runtime.runPromise(
    Effect.gen(function* () {
      const sql = yield* SqlClient;
      yield* sql`INSERT INTO users (id, email, first_name, last_name, password_hash) VALUES
        ('api-user', 'api@example.test', 'Ada', 'Homer', ${hash}),
        ('api-other', 'other@example.test', 'Ben', NULL, ${hash})`;
      yield* sql`INSERT INTO categories (id, name, tag_group) VALUES
        ('api-breads', 'Breads', 'course'), ('api-desserts', 'Desserts', 'course'), ('api-xmas', 'Christmas', 'occasion')`;
      yield* sql`INSERT INTO recipes (id, title, instructions, user_id) VALUES
        ('api-1', 'Buttermilk Biscuits', 'Bake hot', 'api-user'),
        ('api-2', 'apple cake', 'Bake slow', 'api-other')`;
      yield* sql`INSERT INTO recipe_categories (recipe_id, category_id) VALUES
        ('api-1', 'api-breads'), ('api-1', 'api-xmas'), ('api-2', 'api-desserts'), ('api-2', 'api-breads')`;
    }),
  );
});

describe("API auth", () => {
  it("issues a bearer token for a correct password and resolves /me with it", async () => {
    const res = await signIn();
    expect(res.status).toBe(201);
    expect(res.body?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(res.body?.user).toMatchObject({ id: "api-user", firstName: "Ada" });
    expect(res.body?.user).not.toHaveProperty("passwordHash");

    const me = await call("me", { token: res.body!.token });
    expect(me.status).toBe(200);
    expect(me.body?.user.id).toBe("api-user");
  });

  it("rejects a wrong password with a form error and no token", async () => {
    const res = await signIn("api@example.test", "nope");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "InvalidInput", fieldErrors: { form: "Invalid email or password" } });
  });

  it("ignores the session cookie and needs a bearer token", async () => {
    const { body } = await signIn();
    const res = await call("me", { headers: { Cookie: `session=${body!.token}` } });
    expect(res.status).toBe(401);
    expect((await call("me", { token: "x".repeat(43) })).status).toBe(401);
  });

  it("signs out by deleting the token", async () => {
    const { body } = await signIn();
    expect((await call("auth/token", { method: "DELETE", token: body!.token })).status).toBe(204);
    expect((await call("me", { token: body!.token })).status).toBe(401);
  });
});

describe("API reads", () => {
  it("lists the library A to Z with Course tags only", async () => {
    const res = await call("recipes");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.body?.recipes).toEqual([
      { id: "api-2", title: "apple cake", firstName: "Ben", lastName: null, coverMediaId: null, courses: ["Breads", "Desserts"], createdAt: expect.any(String) },
      { id: "api-1", title: "Buttermilk Biscuits", firstName: "Ada", lastName: "Homer", coverMediaId: null, courses: ["Breads"], createdAt: expect.any(String) },
    ]);
  });

  it("reads a recipe publicly, and adds favorite and edit rights when signed in", async () => {
    const anon = await call("recipes/api-1");
    expect(anon.body?.recipe.title).toBe("Buttermilk Biscuits");
    expect(anon.body?.viewer).toEqual({ isFavorite: false, canEditRecipe: false, canReport: false, authorId: null, isAuthorHidden: false, notes: [] });

    const { body } = await signIn();
    const mine = await call("recipes/api-1", { token: body!.token });
    expect(mine.body?.viewer.canEditRecipe).toBe(true);
    const theirs = await call("recipes/api-2", { token: body!.token });
    expect(theirs.body?.viewer.canEditRecipe).toBe(false);
  });

  it("returns 404 JSON for a missing recipe or route, and 405 for a wrong method", async () => {
    expect(await call("recipes/nope")).toMatchObject({ status: 404, body: { error: "NotFound", entity: "Recipe" } });
    expect((await call("nothing-here")).status).toBe(404);
    const wrong = await call("recipes", { method: "PATCH" });
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get("Allow")).toBe("GET, POST");
  });

  it("narrows a tag page with ?with= and sorts it", async () => {
    const res = await call("tags/api-breads?sort=desc");
    expect(res.body?.recipes.map((r: { id: string }) => r.id)).toEqual(["api-1", "api-2"]);
    const narrowed = await call("tags/api-breads?with=api-xmas");
    expect(narrowed.body?.recipes.map((r: { id: string }) => r.id)).toEqual(["api-1"]);
    expect(narrowed.body?.selected.map((t: { id: string }) => t.id)).toEqual(["api-xmas"]);
  });

  it("lists tags with counts and searches", async () => {
    const tags = await call("tags");
    expect(tags.body?.tags.find((t: { id: string }) => t.id === "api-breads").recipeCount).toBe(2);
    const search = await call("search?q=biscuit");
    expect(search.status).toBe(200);
    expect(Array.isArray(search.body?.results)).toBe(true);
  });
});

describe("API favorites", () => {
  it("needs a token", async () => {
    expect((await call("favorites")).status).toBe(401);
    expect((await call("favorites/api-1", { method: "PUT", body: JSON.stringify({ favorite: true }) })).status).toBe(401);
  });

  it("sets and lists the signed-in user's favorites, with Course tabs", async () => {
    const { body } = await signIn();
    const token = body!.token;
    expect((await call("favorites/api-2", { method: "PUT", token, body: JSON.stringify({ favorite: true }) })).body).toEqual({
      recipeId: "api-2",
      favorite: true,
    });
    const list = await call("favorites", { token });
    expect(list.body?.recipes.map((r: { id: string }) => r.id)).toEqual(["api-2"]);
    expect(list.body?.courses.map((c: { name: string }) => c.name)).toEqual(["Breads", "Desserts"]);
    expect((await call("recipes/api-2", { token })).body?.viewer.isFavorite).toBe(true);

    const bad = await call("favorites/api-2", { method: "PUT", token, body: JSON.stringify({ favorite: "yes" }) });
    expect(bad.status).toBe(400);
  });

  it("records reads for recently viewed", async () => {
    const { body } = await signIn("other@example.test");
    await call("recipes/api-1", { token: body!.token });
    const recent = await call("recently-viewed", { token: body!.token });
    expect(recent.body?.recipes.map((r: { id: string }) => r.id)).toEqual(["api-1"]);
  });
});

describe("API invites", () => {
  it("shows an open invite, joins with it, and then reports it used", async () => {
    const invite = await runtime.runPromise(createInvite({ email: "new@example.test", role: "MEMBER", expiresInDays: 14, createdBy: "api-user" }));
    const open = await call(`invites/${invite.token}`);
    expect(open).toMatchObject({ status: 200, body: { invite: { email: "new@example.test", role: "MEMBER" } } });

    const wrong = await call("auth/join", {
      method: "POST",
      body: JSON.stringify({ token: invite.token, email: "someone@example.test", firstName: "Cy", password: "long enough password" }),
    });
    expect(wrong.body?.fieldErrors).toHaveProperty("email");

    const joined = await call("auth/join", {
      method: "POST",
      body: JSON.stringify({ token: invite.token, email: "new@example.test", firstName: "Cy", password: "long enough password" }),
    });
    expect(joined.status).toBe(201);
    expect((await call("me", { token: joined.body!.token })).body?.user.firstName).toBe("Cy");

    expect(await call(`invites/${invite.token}`)).toMatchObject({ status: 410, body: { reason: "used" } });
  });

  it("rejects an unknown invite token", async () => {
    expect((await call(`invites/${"z".repeat(43)}`)).body?.reason).toBe("invalid");
  });
});

describe("API password reset", () => {
  it("accepts a request with 202 whether or not the email has an account", async () => {
    for (const email of ["api@example.test", "nobody@example.test"]) {
      const res = await call("auth/password-reset", { method: "POST", body: JSON.stringify({ email }) });
      expect(res).toMatchObject({ status: 202, body: { ok: true } });
    }
    expect((await call("auth/password-reset", { method: "POST", body: JSON.stringify({ email: "nope" }) })).status).toBe(400);
  });
});

describe("API recipe writes", () => {
  const recipe = {
    title: "Spoon Bread",
    servings: "6",
    background: "From Aunt May",
    instructions: "Mix it all.\n\nBake 30 minutes.",
    categoryIds: ["api-breads", "api-xmas"],
    ingredients: [{ name: "cornmeal", quantity: "1 cup" }, { name: "milk", quantity: "" }],
    stepTimers: [[], [1800]],
  };

  it("needs a token", async () => {
    expect((await call("recipes", { method: "POST", body: JSON.stringify(recipe) })).status).toBe(401);
  });

  it("creates, reads for edit, updates and deletes a recipe", async () => {
    const { body } = await signIn();
    const token = body!.token;
    const created = await call("recipes", { method: "POST", token, body: JSON.stringify(recipe) });
    expect(created.status).toBe(201);
    const id = created.body!.id as string;

    const edit = await call(`recipes/${id}/edit`, { token });
    expect(edit.status).toBe(200);
    expect(edit.body?.recipe).toMatchObject({
      id,
      title: "Spoon Bread",
      instructions: recipe.instructions,
      stepTimers: [[], [1800]],
      ingredients: [{ name: "cornmeal", quantity: "1 cup" }, { name: "milk", quantity: null }],
    });
    expect(edit.body?.recipe).not.toHaveProperty("userId");
    expect([...edit.body!.recipe.categoryIds].sort()).toEqual(["api-breads", "api-xmas"]);

    const updated = await call(`recipes/${id}`, { method: "PUT", token, body: JSON.stringify({ ...recipe, title: "Spoonbread" }) });
    expect(updated).toMatchObject({ status: 200, body: { id } });
    expect((await call(`recipes/${id}`)).body?.recipe.title).toBe("Spoonbread");

    expect((await call(`recipes/${id}`, { method: "DELETE", token })).status).toBe(200);
    expect((await call(`recipes/${id}`)).status).toBe(404);
  });

  it("returns field errors, including a missing Course tag", async () => {
    const { body } = await signIn();
    const res = await call("recipes", {
      method: "POST",
      token: body!.token,
      body: JSON.stringify({ ...recipe, title: "", categoryIds: ["api-xmas"] }),
    });
    expect(res.status).toBe(400);
    expect(res.body?.fieldErrors.title).toBe("Title required");
    const noCourse = await call("recipes", { method: "POST", token: body!.token, body: JSON.stringify({ ...recipe, categoryIds: ["api-xmas"] }) });
    expect(noCourse.body?.fieldErrors.categoryIds).toBe("Pick at least one Course tag");
  });

  it("won't let someone else edit, read for edit or delete a recipe", async () => {
    const { body } = await signIn();
    const token = body!.token;
    expect((await call("recipes/api-2/edit", { token })).status).toBe(403);
    expect((await call("recipes/api-2", { method: "PUT", token, body: JSON.stringify(recipe) })).status).toBe(403);
    expect((await call("recipes/api-2", { method: "DELETE", token })).status).toBe(403);
    expect((await call("recipes/api-2")).body?.recipe.title).toBe("apple cake");
  });
});

describe("API talk it through", () => {
  const body = JSON.stringify({ phrase: "lemon bars", section: "basics", form: { title: "", tags: [], makes: "", story: "", ingredients: [], steps: [] } });
  it("needs a token, and answers 503 when the model can't be reached", async () => {
    expect((await call("recipe-voice", { method: "POST", body })).status).toBe(401);
    // A session made directly: this file has used up the login limiter by now.
    const session = await runtime.runPromise(createSession("api-other"));
    const res = await call("recipe-voice", { method: "POST", token: session.token, body });
    expect(res).toMatchObject({ status: 503, body: { error: "AiUnavailable" } });
  });
});

describe("API recipe import", () => {
  it("needs a token, refuses local links, and answers 503 for photos when the model can't be reached", async () => {
    const link = JSON.stringify({ url: "http://localhost/recipe" });
    expect((await call("recipe-import/link", { method: "POST", body: link })).status).toBe(401);
    const session = await runtime.runPromise(createSession("api-other"));
    expect(await call("recipe-import/link", { method: "POST", token: session.token, body: link })).toMatchObject({ status: 422, body: { error: "NoRecipe", reason: "unreachable" } });
    expect((await call("recipe-import/photos", { method: "POST", token: session.token, body: JSON.stringify({ photos: [] }) })).status).toBe(400);
    const photos = JSON.stringify({ photos: [{ type: "image/jpeg", data: "A".repeat(200) }] });
    expect(await call("recipe-import/photos", { method: "POST", token: session.token, body: photos })).toMatchObject({ status: 503, body: { error: "AiUnavailable" } });
  });
});

const tokenFor = async (userId: string) => (await runtime.runPromise(createSession(userId))).token;

describe("API report and hide", () => {
  it("hides a person's recipes from the Library, search and tags for that viewer only", async () => {
    const token = await tokenFor("api-user");
    expect((await call("me/hidden/api-other", { method: "PUT", token })).status).toBe(200);
    const ids = (list: Array<{ id: string }>) => list.map((r) => r.id);
    expect(ids((await call("recipes", { token })).body!.recipes)).not.toContain("api-2");
    expect(ids((await call("recipes")).body!.recipes)).toContain("api-2");
    expect(ids((await call("search?q=apple", { token })).body!.results)).not.toContain("api-2");
    expect(ids((await call("tags/api-breads", { token })).body!.recipes)).toEqual(["api-1"]);
    expect((await call("me/hidden", { token })).body!.people).toEqual([{ id: "api-other", firstName: "Ben", lastName: null }]);
    const viewer = (await call("recipes/api-2", { token })).body!.viewer;
    expect(viewer).toMatchObject({ canReport: true, authorId: "api-other", isAuthorHidden: true });
    expect(ids((await call("recently-viewed", { token })).body!.recipes)).not.toContain("api-2");

    expect((await call("me/hidden/api-other", { method: "DELETE", token })).status).toBe(200);
    expect(ids((await call("recipes", { token })).body!.recipes)).toContain("api-2");
    expect(ids((await call("recently-viewed", { token })).body!.recipes)).toContain("api-2");
  });

  it("reports a recipe, and needs a sign-in", async () => {
    const token = await tokenFor("api-user");
    expect((await call("recipes/api-2/report", { method: "POST", body: JSON.stringify({ reason: "spam" }) })).status).toBe(401);
    const res = await call("recipes/api-2/report", { method: "POST", token, body: JSON.stringify({ reason: "spam", details: "x" }) });
    expect(res.status).toBe(201);
    expect(res.body?.id).toBeTruthy();
    const own = await call("recipes/api-1/report", { method: "POST", token, body: JSON.stringify({ reason: "spam" }) });
    expect(own.status).toBe(400);
  });

  it("keeps admin reports and removing people for admins", async () => {
    const token = await tokenFor("api-user");
    expect((await call("admin/reports", { token })).status).toBe(403);
    expect((await call("admin/people/api-other", { method: "DELETE", token })).status).toBe(403);
  });
});

describe("API suggestions", () => {
  it("suggests recipes for the signed-in person only", async () => {
    expect((await call("suggestions")).status).toBe(401);
    const res = await call("suggestions", { token: await tokenFor("api-user") });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ basis: expect.anything(), recipes: expect.any(Array) });
  });
});

import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { beforeEach, describe, expect, it } from "vitest";
import { deletedEmail } from "~/server/account";
import type { OutgoingEmail, SendEmail } from "~/server/email";
import { EmailNotSent } from "~/server/email";
import {
  hiddenRecipeIds,
  hideAuthor,
  listHiddenPeople,
  listReports,
  removeMember,
  reportRecipe,
  resolveReport,
  showAuthor,
} from "~/server/moderation";
import { readRecipeViewerData } from "~/server/recipes/viewer-data";
import { runtime } from "~/server/runtime";

type Services = Parameters<typeof runtime.runPromise>[0] extends Effect.Effect<any, any, infer R> ? R : never;
const run = <A, E>(effect: Effect.Effect<A, E, Services>) => runtime.runPromise(effect);
const sql = <A extends object = Record<string, unknown>>(build: (sql: SqlClient) => Effect.Effect<ReadonlyArray<A>, unknown>) =>
  run(Effect.flatMap(SqlClient, build));

const person = (id: string, first: string, role: "ADMIN" | "MEMBER" = "MEMBER") =>
  ({ id, email: `${id}@example.test`, firstName: first, lastName: "Homer", role }) as const;
const ADMIN = person("mod-admin", "Ada", "ADMIN");
const JUNE = person("mod-june", "June");
const MO = person("mod-mo", "Mo");
for (const p of [ADMIN, JUNE, MO]) {
  await sql((s) => s`INSERT INTO users (id, email, first_name, last_name, role) VALUES (${p.id}, ${p.email}, ${p.firstName}, 'Homer', ${p.role})`);
}

const SITE = "https://homerfamilycookbook.com";
const inbox: OutgoingEmail[] = [];
const send: SendEmail = (m) => Effect.sync(() => void inbox.push(m));
beforeEach(() => void (inbox.length = 0));

const recipe = async (id: string, owner = JUNE.id) => {
  await sql((s) => s`INSERT INTO recipes (id, title, instructions, user_id) VALUES (${id}, ${`Pie ${id}`}, 'Bake', ${owner})`);
  return id;
};
const errorOf = async (effect: Effect.Effect<unknown, { _tag: string }, Services>) => run(Effect.flip(effect));

describe("reporting a recipe", () => {
  it("saves the report and emails every admin", async () => {
    const id = await recipe("mod-r1");
    const { id: reportId } = await run(reportRecipe(MO, { recipeId: id, reason: "offensive", details: "Not <nice>" }, { siteUrl: SITE, send }));
    const admins = await sql<{ email: string }>((s) => s`SELECT email FROM users WHERE role = 'ADMIN' AND deleted_at IS NULL`);
    expect(inbox.map((m) => m.to).sort()).toEqual(admins.map((a) => a.email).sort());
    const mail = inbox.find((m) => m.to === ADMIN.email)!;
    expect(mail.subject).toBe("Report: Pie mod-r1");
    expect(mail.text).toContain("Mo Homer reported");
    expect(mail.text).toContain("Not family-friendly");
    expect(mail.html).not.toContain("<nice>");
    const [row] = await sql((s) => s`SELECT status, author_id, reporter_id FROM reports WHERE id = ${reportId}`);
    expect(row).toMatchObject({ status: "open", authorId: JUNE.id, reporterId: MO.id });
  });

  it("keeps the report when an email fails", async () => {
    const id = await recipe("mod-r2");
    const failing: SendEmail = () => Effect.fail(new EmailNotSent({ cause: "down" }));
    const { id: reportId } = await run(reportRecipe(MO, { recipeId: id, reason: "spam" }, { siteUrl: SITE, send: failing }));
    expect(await sql((s) => s`SELECT 1 FROM reports WHERE id = ${reportId}`)).toHaveLength(1);
  });

  it("refuses your own recipe, a bad reason and a missing recipe", async () => {
    const id = await recipe("mod-r3");
    expect((await errorOf(reportRecipe(JUNE, { recipeId: id, reason: "spam" }, { siteUrl: SITE, send })))._tag).toBe("InvalidInput");
    expect((await errorOf(reportRecipe(MO, { recipeId: id, reason: "boring" }, { siteUrl: SITE, send })))._tag).toBe("InvalidInput");
    expect((await errorOf(reportRecipe(MO, { recipeId: "nope", reason: "spam" }, { siteUrl: SITE, send })))._tag).toBe("NotFound");
  });
});

describe("hiding a person", () => {
  it("hides their recipes for you only, and shows them again", async () => {
    const id = await recipe("mod-h1");
    await run(hideAuthor(MO, { authorId: JUNE.id }));
    await run(hideAuthor(MO, { authorId: JUNE.id }));
    expect((await run(hiddenRecipeIds(MO))).has(id)).toBe(true);
    expect((await run(hiddenRecipeIds(ADMIN))).has(id)).toBe(false);
    expect((await run(hiddenRecipeIds(null))).size).toBe(0);
    expect(await run(listHiddenPeople(MO))).toEqual([{ id: JUNE.id, firstName: "June", lastName: "Homer" }]);
    expect(await run(readRecipeViewerData(MO, { recipeId: id }))).toMatchObject({ canReport: true, authorId: JUNE.id, isAuthorHidden: true });
    expect(await run(readRecipeViewerData(JUNE, { recipeId: id }))).toMatchObject({ canReport: false });

    await run(showAuthor(MO, { authorId: JUNE.id }));
    expect((await run(hiddenRecipeIds(MO))).has(id)).toBe(false);
  });

  it("can't hide yourself", async () => {
    expect((await errorOf(hideAuthor(MO, { authorId: MO.id })))._tag).toBe("InvalidInput");
  });
});

describe("admin reports", () => {
  it("lists open reports for admins only, and dismisses one", async () => {
    const id = await recipe("mod-a1");
    const { id: reportId } = await run(reportRecipe(MO, { recipeId: id, reason: "other" }, { siteUrl: SITE, send }));
    expect((await errorOf(listReports(MO)))._tag).toBe("Forbidden");
    const reports = await run(listReports(ADMIN));
    expect(reports.find((r) => r.id === reportId)).toMatchObject({ status: "open", authorName: "June Homer", reporterName: "Mo Homer", recipeTitle: "Pie mod-a1" });
    await run(resolveReport(ADMIN, { reportId, action: "dismiss" }));
    expect((await run(listReports(ADMIN))).find((r) => r.id === reportId)?.status).toBe("dismissed");
    expect(await sql((s) => s`SELECT 1 FROM recipes WHERE id = ${id}`)).toHaveLength(1);
  });

  it("deletes the recipe and closes every open report about it", async () => {
    const id = await recipe("mod-a2");
    const first = await run(reportRecipe(MO, { recipeId: id, reason: "spam" }, { siteUrl: SITE, send }));
    const second = await run(reportRecipe(ADMIN, { recipeId: id, reason: "offensive" }, { siteUrl: SITE, send }));
    await run(resolveReport(ADMIN, { reportId: first.id, action: "delete-recipe" }));
    expect(await sql((s) => s`SELECT 1 FROM recipes WHERE id = ${id}`)).toHaveLength(0);
    const rows = await sql<{ status: string; recipeId: string | null }>((s) => s`SELECT status, recipe_id FROM reports WHERE id IN (${first.id}, ${second.id})`);
    expect(rows).toEqual([
      { status: "recipe-deleted", recipeId: null },
      { status: "recipe-deleted", recipeId: null },
    ]);
  });

  it("removes a member: erased, can't sign in, recipes stay", async () => {
    const bea = person("mod-bea", "Bea");
    await sql((s) => s`INSERT INTO users (id, email, first_name, role) VALUES (${bea.id}, ${bea.email}, 'Bea', 'MEMBER')`);
    const id = await recipe("mod-a3", bea.id);
    const { id: reportId } = await run(reportRecipe(MO, { recipeId: id, reason: "offensive" }, { siteUrl: SITE, send }));
    await run(resolveReport(ADMIN, { reportId, action: "remove-member" }));
    const [row] = await sql<{ email: string; deletedAt: string | null }>((s) => s`SELECT email, deleted_at FROM users WHERE id = ${bea.id}`);
    expect(row!.email).toBe(deletedEmail(bea.id));
    expect(row!.deletedAt).not.toBeNull();
    expect(await sql((s) => s`SELECT 1 FROM recipes WHERE id = ${id}`)).toHaveLength(1);
    expect((await run(listReports(ADMIN))).find((r) => r.id === reportId)?.status).toBe("member-removed");
  });

  it("won't let an admin remove themselves, and only admins can remove", async () => {
    expect((await errorOf(removeMember(ADMIN, { userId: ADMIN.id })))._tag).toBe("InvalidInput");
    expect((await errorOf(removeMember(MO, { userId: JUNE.id })))._tag).toBe("Forbidden");
  });
});

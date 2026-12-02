import { D1Client } from "@effect/sql-d1/D1Client";
import { Clock, Effect, Schema } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import { eraseAccountStatements } from "./account";
import { assertAdmin } from "./admin";
import type { SessionUser } from "./auth/current-user";
import type { SendEmail } from "./email";
import { type Forbidden, InvalidInput, NotFound } from "./errors";
import { decodeInput, Id, OptionalText } from "./input";
import { deleteRecipe } from "./recipes/write";

// Reporting and hiding (App Store guideline 1.2). A member reports a recipe
// to the family admins (each admin gets an email, and it waits in Admin ›
// Reports), and can hide everything one person adds. Admins resolve a report
// by dismissing it, deleting the recipe, or removing the person, which erases
// their account the same way deleting your own account does.

export const REPORT_REASONS = ["offensive", "spam", "private-info", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const reasonLabel: Record<ReportReason, string> = {
  offensive: "Not family-friendly",
  spam: "Spam or not a recipe",
  "private-info": "Someone else's private information",
  other: "Something else",
};

const invalid = (fieldErrors: Record<string, string>) => new InvalidInput({ fieldErrors });
const fullName = (first: string, last: string | null) => [first, last].filter(Boolean).join(" ");
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ReportInput = Schema.Struct({
  recipeId: Id,
  reason: Schema.Literals(REPORT_REASONS),
  details: OptionalText(1000),
});

export const reportEmail = (input: {
  readonly reporter: string;
  readonly recipeTitle: string;
  readonly author: string;
  readonly reason: ReportReason;
  readonly details: string | null;
  readonly link: string;
}) => {
  const label = reasonLabel[input.reason];
  const note = input.details ? `Their note: ${input.details}\n\n` : "";
  return {
    subject: `Report: ${input.recipeTitle}`,
    text:
      `${input.reporter} reported "${input.recipeTitle}" (added by ${input.author}).\n\n` +
      `Reason: ${label}\n\n` +
      note +
      `Open Admin › Reports in the Homer Cookbook app to dismiss it, delete the recipe, or remove the person:\n${input.link}\n`,
    html:
      `<p>${escapeHtml(input.reporter)} reported <b>${escapeHtml(input.recipeTitle)}</b> (added by ${escapeHtml(input.author)}).</p>` +
      `<p>Reason: ${escapeHtml(label)}</p>` +
      (input.details ? `<p>Their note: ${escapeHtml(input.details).replace(/\n/g, "<br>")}</p>` : "") +
      `<p>Open Admin › Reports in the Homer Cookbook app to dismiss it, delete the recipe, or remove the person.</p>` +
      `<p><a href="${escapeHtml(input.link)}">Open the reports</a></p>`,
  };
};

/**
 * Report a recipe. You can't report your own. Every admin is emailed; a failed
 * email is logged and the report still waits in Admin › Reports.
 */
export const reportRecipe = (
  user: SessionUser,
  input: unknown,
  options: { readonly siteUrl: string; readonly send: SendEmail },
): Effect.Effect<{ readonly id: string }, InvalidInput | NotFound | SqlError, SqlClient> =>
  Effect.gen(function* () {
    const { recipeId, reason, details } = yield* decodeInput(ReportInput)(input);
    const sql = yield* SqlClient;
    const rows = yield* sql<{ title: string; userId: string; firstName: string; lastName: string | null }>`
      SELECT r.title, r.user_id, u.first_name, u.last_name FROM recipes r JOIN users u ON u.id = r.user_id WHERE r.id = ${recipeId}`;
    const recipe = rows[0];
    if (!recipe) return yield* Effect.fail(new NotFound({ entity: "Recipe", id: recipeId }));
    if (recipe.userId === user.id) return yield* invalid({ recipeId: "You can't report your own recipe" });

    const id = crypto.randomUUID();
    yield* sql`INSERT INTO reports (id, recipe_id, recipe_title, author_id, reporter_id, reason, details)
      VALUES (${id}, ${recipeId}, ${recipe.title}, ${recipe.userId}, ${user.id}, ${reason}, ${details ?? null})`;

    const admins = yield* sql<{ email: string }>`SELECT email FROM users WHERE role = 'ADMIN' AND deleted_at IS NULL`;
    const message = reportEmail({
      reporter: fullName(user.firstName, user.lastName ?? null) || "A family member",
      recipeTitle: recipe.title,
      author: fullName(recipe.firstName, recipe.lastName),
      reason,
      details: details ?? null,
      link: `${options.siteUrl.replace(/\/$/, "")}/admin/reports`,
    });
    for (const admin of admins) {
      yield* options.send({ to: admin.email, ...message }).pipe(
        Effect.catchTag("EmailNotSent", (error) => Effect.sync(() => console.error("Report email failed", error.cause))),
      );
    }
    return { id };
  });

// --- Hiding people -------------------------------------------------------

const AuthorInput = Schema.Struct({ authorId: Id });

export interface HiddenPerson {
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string | null;
}

/** Hide everything one person adds, for you only. They aren't told. */
export const hideAuthor = (user: SessionUser, input: unknown) =>
  Effect.gen(function* () {
    const { authorId } = yield* decodeInput(AuthorInput)(input);
    if (authorId === user.id) return yield* invalid({ authorId: "You can't hide yourself" });
    const sql = yield* SqlClient;
    const found = yield* sql`SELECT 1 FROM users WHERE id = ${authorId}`;
    if (found.length === 0) return yield* Effect.fail(new NotFound({ entity: "User", id: authorId }));
    yield* sql`INSERT INTO hidden_authors (user_id, author_id) VALUES (${user.id}, ${authorId})
      ON CONFLICT (user_id, author_id) DO NOTHING`;
    return { authorId, hidden: true };
  });

export const showAuthor = (user: SessionUser, input: unknown) =>
  Effect.gen(function* () {
    const { authorId } = yield* decodeInput(AuthorInput)(input);
    const sql = yield* SqlClient;
    yield* sql`DELETE FROM hidden_authors WHERE user_id = ${user.id} AND author_id = ${authorId}`;
    return { authorId, hidden: false };
  });

export const listHiddenPeople = (user: SessionUser) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    return yield* sql<HiddenPerson>`
      SELECT u.id, u.first_name, u.last_name FROM hidden_authors h JOIN users u ON u.id = h.author_id
      WHERE h.user_id = ${user.id} ORDER BY u.first_name COLLATE NOCASE, u.last_name COLLATE NOCASE, u.id`;
  });

/** Ids of recipes by people this viewer hid, to drop from lists. Empty when signed out. */
export const hiddenRecipeIds = (user: SessionUser | null) =>
  Effect.gen(function* () {
    if (!user) return new Set<string>();
    const sql = yield* SqlClient;
    const rows = yield* sql<{ id: string }>`
      SELECT r.id FROM recipes r JOIN hidden_authors h ON h.author_id = r.user_id WHERE h.user_id = ${user.id}`;
    return new Set(rows.map((row) => row.id));
  });

// --- Admin: reports and removing people ----------------------------------

export interface AdminReport {
  readonly id: string;
  readonly recipeId: string | null;
  readonly recipeTitle: string;
  readonly authorId: string | null;
  readonly authorName: string | null;
  readonly reporterName: string | null;
  readonly reason: ReportReason;
  readonly details: string | null;
  readonly status: "open" | "dismissed" | "recipe-deleted" | "member-removed";
  readonly createdAt: string;
  readonly resolvedAt: string | null;
}

/** Open reports first (oldest first), then the 50 most recently handled. */
export const listReports = (user: SessionUser) =>
  Effect.gen(function* () {
    yield* assertAdmin(user);
    const sql = yield* SqlClient;
    const rows = yield* sql<Omit<AdminReport, "authorName" | "reporterName"> & {
      authorFirst: string | null; authorLast: string | null; reporterFirst: string | null; reporterLast: string | null;
    }>`
      SELECT * FROM (
        SELECT p.id, p.recipe_id, p.recipe_title, p.author_id, p.reason, p.details, p.status, p.created_at, p.resolved_at,
          a.first_name AS author_first, a.last_name AS author_last, w.first_name AS reporter_first, w.last_name AS reporter_last
        FROM reports p LEFT JOIN users a ON a.id = p.author_id LEFT JOIN users w ON w.id = p.reporter_id
        WHERE p.status = 'open' ORDER BY p.created_at, p.id)
      UNION ALL
      SELECT * FROM (
        SELECT p.id, p.recipe_id, p.recipe_title, p.author_id, p.reason, p.details, p.status, p.created_at, p.resolved_at,
          a.first_name, a.last_name, w.first_name, w.last_name
        FROM reports p LEFT JOIN users a ON a.id = p.author_id LEFT JOIN users w ON w.id = p.reporter_id
        WHERE p.status != 'open' ORDER BY p.resolved_at DESC, p.id LIMIT 50)`;
    return rows.map(({ authorFirst, authorLast, reporterFirst, reporterLast, ...row }): AdminReport => ({
      ...row,
      authorName: authorFirst ? fullName(authorFirst, authorLast) : null,
      reporterName: reporterFirst ? fullName(reporterFirst, reporterLast) : null,
    }));
  });

const RemoveInput = Schema.Struct({ userId: Id });

/**
 * Remove someone from the cookbook: their account is erased as if they had
 * deleted it (they can't sign in; their name stays on what they added; admins
 * can delete those recipes). Not yourself, so the admin doing it is always left.
 */
export const removeMember = (
  user: SessionUser,
  input: unknown,
): Effect.Effect<{ readonly userId: string }, InvalidInput | NotFound | Forbidden | SqlError, D1Client> =>
  Effect.gen(function* () {
    yield* assertAdmin(user);
    const { userId } = yield* decodeInput(RemoveInput)(input);
    if (userId === user.id) return yield* invalid({ userId: "To leave, delete your own account from Account." });
    const db = yield* D1Client;
    const rows = yield* db<{ role: string }>`SELECT role FROM users WHERE id = ${userId} AND deleted_at IS NULL`;
    if (!rows[0]) return yield* Effect.fail(new NotFound({ entity: "User", id: userId }));
    const now = new Date(yield* Clock.currentTimeMillis).toISOString();
    yield* db.batch([
      ...eraseAccountStatements(db, userId, now),
      db`UPDATE reports SET status = 'member-removed', resolved_at = ${now}, resolved_by = ${user.id}
        WHERE author_id = ${userId} AND status = 'open'`,
    ]);
    return { userId };
  });

const ResolveInput = Schema.Struct({
  reportId: Id,
  action: Schema.Literals(["dismiss", "delete-recipe", "remove-member"]),
});

/** Act on a report. Deleting the recipe or removing the person also closes it. */
export const resolveReport = (user: SessionUser, input: unknown) =>
  Effect.gen(function* () {
    yield* assertAdmin(user);
    const { reportId, action } = yield* decodeInput(ResolveInput)(input);
    const db = yield* D1Client;
    const rows = yield* db<{ recipeId: string | null; authorId: string | null }>`
      SELECT recipe_id, author_id FROM reports WHERE id = ${reportId}`;
    const report = rows[0];
    if (!report) return yield* Effect.fail(new NotFound({ entity: "Report", id: reportId }));
    const now = new Date(yield* Clock.currentTimeMillis).toISOString();

    if (action === "remove-member") {
      if (!report.authorId) return yield* invalid({ action: "That person's account is already gone." });
      yield* removeMember(user, { userId: report.authorId });
      yield* db`UPDATE reports SET status = 'member-removed', resolved_at = ${now}, resolved_by = ${user.id} WHERE id = ${reportId}`;
      return { id: reportId, status: "member-removed" as const };
    }
    if (action === "delete-recipe") {
      // Close every open report about this recipe first: deleting it clears their recipe_id.
      yield* db`UPDATE reports SET status = 'recipe-deleted', resolved_at = ${now}, resolved_by = ${user.id}
        WHERE id = ${reportId} OR (status = 'open' AND recipe_id = ${report.recipeId})`;
      if (report.recipeId) yield* deleteRecipe(user, { recipeId: report.recipeId });
      return { id: reportId, status: "recipe-deleted" as const };
    }
    yield* db`UPDATE reports SET status = 'dismissed', resolved_at = ${now}, resolved_by = ${user.id} WHERE id = ${reportId}`;
    return { id: reportId, status: "dismissed" as const };
  });

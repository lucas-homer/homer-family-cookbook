import { Effect } from "effect";
import { adminOverview, assertAdmin, emailOf, listPeople, recipesWithoutPhotos, setRole, signOutEverywhere } from "../admin";
import { createInviteFor, revokeInviteById } from "../auth/flows";
import { sendInvites } from "../auth/invite-emails";
import { listInvites } from "../auth/invites";
import { requestPasswordReset } from "../auth/password-reset";
import { createCategory, deleteUnusedCategory, listAdminCategories, updateCategory } from "../categories-admin";
import { sendEmail } from "../email";
import { listReports, removeMember, resolveReport } from "../moderation";
import { type ApiRoute, json, readJson, requireUser, siteUrlFor } from "./http";

// Admin dashboard API, /api/v1/admin/*. Every route needs an admin's bearer token.

const asAdmin = (request: Request) => Effect.tap(requireUser(request), assertAdmin);

export const adminRoutes: ReadonlyArray<ApiRoute> = [
  {
    method: "GET",
    pattern: /^admin\/overview$/,
    run: (request) => Effect.map(Effect.flatMap(asAdmin(request), adminOverview), (o) => json(o)),
  },
  {
    method: "GET",
    pattern: /^admin\/people$/,
    run: (request) => Effect.map(Effect.flatMap(asAdmin(request), listPeople), (people) => json({ people })),
  },
  {
    method: "PUT",
    pattern: /^admin\/people\/([^/]+)\/role$/,
    run: (request, _url, [userId]) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        const body = yield* readJson(request);
        return json(yield* setRole(admin, { userId, role: body.role }));
      }),
  },
  {
    // Sign out on every device.
    method: "DELETE",
    pattern: /^admin\/people\/([^/]+)\/sessions$/,
    run: (request, _url, [userId]) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        return json(yield* signOutEverywhere(admin, { userId }));
      }),
  },
  {
    // Email them a password reset link (the same one "Forgot password" sends).
    method: "POST",
    pattern: /^admin\/people\/([^/]+)\/password-reset$/,
    run: (request, url, [userId]) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        const email = yield* emailOf(admin, { userId });
        yield* requestPasswordReset({ email }, { siteUrl: siteUrlFor(url), send: sendEmail });
        return json({ ok: true }, 202);
      }),
  },
  {
    // Remove someone from the cookbook (erases their account; their recipes stay until deleted).
    method: "DELETE",
    pattern: /^admin\/people\/([^/]+)$/,
    run: (request, _url, [userId]) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        return json(yield* removeMember(admin, { userId }));
      }),
  },
  {
    method: "GET",
    pattern: /^admin\/reports$/,
    run: (request) => Effect.map(Effect.flatMap(asAdmin(request), listReports), (reports) => json({ reports })),
  },
  {
    // { action: "dismiss" | "delete-recipe" | "remove-member" }
    method: "POST",
    pattern: /^admin\/reports\/([^/]+)\/resolve$/,
    run: (request, _url, [reportId]) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        const body = yield* readJson(request);
        return json(yield* resolveReport(admin, { reportId, action: body.action }));
      }),
  },
  {
    method: "GET",
    pattern: /^admin\/recipes\/without-photos$/,
    run: (request) => Effect.map(Effect.flatMap(asAdmin(request), recipesWithoutPhotos), (recipes) => json({ recipes })),
  },
  {
    method: "GET",
    pattern: /^admin\/invites$/,
    run: (request) => Effect.andThen(asAdmin(request), Effect.map(listInvites, (invites) => json({ invites }))),
  },
  {
    // A link to share by hand: one person (maxUses 1, optional email) or the family link (maxUses > 1).
    method: "POST",
    pattern: /^admin\/invites$/,
    run: (request, url) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        const body = yield* readJson(request);
        const invite = yield* createInviteFor(admin, body);
        return json({ id: invite.id, expiresAt: invite.expiresAt, url: `${siteUrlFor(url)}/join/${invite.token}` }, 201);
      }),
  },
  {
    method: "POST",
    pattern: /^admin\/invites\/send$/,
    run: (request, url) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        const body = yield* readJson(request);
        const results = yield* sendInvites(admin, body, { siteUrl: siteUrlFor(url), send: sendEmail });
        return json({ results });
      }),
  },
  {
    method: "DELETE",
    pattern: /^admin\/invites\/([^/]+)$/,
    run: (request, _url, [id]) =>
      Effect.gen(function* () {
        yield* asAdmin(request);
        yield* revokeInviteById({ id });
        return new Response(null, { status: 204 });
      }),
  },
  {
    method: "GET",
    pattern: /^admin\/tags$/,
    run: (request) => Effect.andThen(asAdmin(request), Effect.map(listAdminCategories, (tags) => json({ tags }))),
  },
  {
    method: "POST",
    pattern: /^admin\/tags$/,
    run: (request) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        return json(yield* createCategory(admin, yield* readJson(request)), 201);
      }),
  },
  {
    method: "PUT",
    pattern: /^admin\/tags\/([^/]+)$/,
    run: (request, _url, [categoryId]) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        const body = yield* readJson(request);
        return json(yield* updateCategory(admin, { ...body, categoryId }));
      }),
  },
  {
    method: "DELETE",
    pattern: /^admin\/tags\/([^/]+)$/,
    run: (request, _url, [categoryId]) =>
      Effect.gen(function* () {
        const admin = yield* asAdmin(request);
        return json(yield* deleteUnusedCategory(admin, categoryId ?? ""));
      }),
  },
];

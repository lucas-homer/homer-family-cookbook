import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import type { SendEmail } from "../email";
import { InvalidInput } from "../errors";
import { decodeInput, OptionalText } from "../input";
import type { SessionUser } from "./current-user";
import { INVITE_MAX_DAYS, createInvite, type Role } from "./invites";
import { normalizeEmail } from "./password";

// Emailed invites: an admin enters several addresses at once and the site
// emails each person their own invite, locked to that address. Each link is
// also returned once so the admin can text it instead (or as well).

export const MAX_INVITES_PER_SEND = 25;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type InviteSendResult =
  | { readonly email: string; readonly status: "sent" | "not-sent"; readonly link: string; readonly expiresAt: string }
  | { readonly email: string; readonly status: "has-account" | "invalid" };

const SendInvitesInput = Schema.Struct({
  emails: Schema.String.check(Schema.isMaxLength(10_000, { message: "That's too much text" })),
  role: Schema.Literals(["MEMBER", "ADMIN"]),
  expiresInDays: Schema.Number.check(
    Schema.isInt({ message: "Whole days only" }),
    Schema.isBetween({ minimum: 1, maximum: INVITE_MAX_DAYS }, { message: `Between 1 and ${INVITE_MAX_DAYS} days` }),
  ),
  message: OptionalText(1000),
});

const invalid = (fieldErrors: Record<string, string>) => new InvalidInput({ fieldErrors });

/** Splits pasted text (commas, semicolons, spaces or new lines) into unique addresses, in order. */
export const parseEmailList = (text: string): ReadonlyArray<string> => {
  const seen = new Set<string>();
  const out: Array<string> = [];
  for (const raw of text.split(/[\s,;]+/)) {
    // Accept "Name <name@example.com>" as pasted from a mail app.
    const email = raw.replace(/^<|>$/g, "").trim();
    if (email === "") continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(email);
  }
  return out;
};

export const joinLink = (siteUrl: string, token: string) => `${siteUrl.replace(/\/$/, "")}/join/${token}`;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });

export const inviteEmail = (input: {
  readonly fromName: string;
  readonly link: string;
  readonly expiresAt: string;
  readonly message: string | null;
}) => {
  const until = formatDay(input.expiresAt);
  const note = input.message ? `${input.message}\n\n` : "";
  return {
    subject: `${input.fromName} invited you to the Homer Family Cookbook`,
    text:
      `${input.fromName} invited you to join the Homer Family Cookbook, where the family keeps its recipes.\n\n` +
      note +
      `To make your account, open this link by ${until}:\n\n${input.link}\n\n` +
      `The link is just for you and works once. If you have the Homer Cookbook app on your iPhone or iPad, it opens there.\n`,
    html:
      `<p>${escapeHtml(input.fromName)} invited you to join the Homer Family Cookbook, where the family keeps its recipes.</p>` +
      (input.message ? `<p>${escapeHtml(input.message).replace(/\n/g, "<br>")}</p>` : "") +
      `<p>To make your account, open this link by ${escapeHtml(until)}:</p>` +
      `<p><a href="${escapeHtml(input.link)}">Join the cookbook</a></p>` +
      `<p>The link is just for you and works once. If you have the Homer Cookbook app on your iPhone or iPad, it opens there.</p>`,
  };
};

/**
 * Creates one invite per address (locked to it) and emails it. Addresses that
 * already have an account or don't look like an email get no invite. A failed
 * send keeps the invite; the result says so and carries the link to share by hand.
 */
export const sendInvites = (
  admin: SessionUser,
  input: unknown,
  options: { readonly siteUrl: string; readonly send: SendEmail },
): Effect.Effect<ReadonlyArray<InviteSendResult>, InvalidInput | SqlError, SqlClient> =>
  Effect.gen(function* () {
    const fields = yield* decodeInput(SendInvitesInput)(input);
    const emails = parseEmailList(fields.emails);
    if (emails.length === 0) return yield* invalid({ emails: "Add at least one email address" });
    if (emails.length > MAX_INVITES_PER_SEND) {
      return yield* invalid({ emails: `Up to ${MAX_INVITES_PER_SEND} people at a time` });
    }

    const sql = yield* SqlClient;
    const fromName = [admin.firstName, admin.lastName].filter(Boolean).join(" ") || "Someone in the family";
    const results: Array<InviteSendResult> = [];
    for (const email of emails) {
      if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
        results.push({ email, status: "invalid" });
        continue;
      }
      const existing = yield* sql`SELECT 1 FROM users WHERE email = ${normalizeEmail(email)}`;
      if (existing.length > 0) {
        results.push({ email, status: "has-account" });
        continue;
      }
      const invite = yield* createInvite({
        email,
        role: fields.role as Role,
        expiresInDays: fields.expiresInDays,
        createdBy: admin.id,
      });
      const link = joinLink(options.siteUrl, invite.token);
      const sent = yield* options
        .send({ to: email, ...inviteEmail({ fromName, link, expiresAt: invite.expiresAt, message: fields.message ?? null }) })
        .pipe(
          Effect.as(true),
          Effect.catchTag("EmailNotSent", (error) =>
            Effect.sync(() => {
              console.error("Invite email failed", error.cause);
              return false;
            }),
          ),
        );
      results.push({ email, status: sent ? "sent" : "not-sent", link, expiresAt: invite.expiresAt });
    }
    return results;
  });

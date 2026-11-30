import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_INVITES_PER_SEND, parseEmailList, sendInvites, type InviteSendResult } from "~/server/auth/invite-emails";
import { getOpenInvite } from "~/server/auth/invites";
import type { OutgoingEmail, SendEmail } from "~/server/email";
import { EmailNotSent } from "~/server/email";
import { runtime } from "~/server/runtime";

type Services = Parameters<typeof runtime.runPromise>[0] extends Effect.Effect<any, any, infer R> ? R : never;
const run = <A, E>(effect: Effect.Effect<A, E, Services>) => runtime.runPromise(effect);
const sql = <A extends object>(build: (sql: SqlClient) => Effect.Effect<ReadonlyArray<A>, unknown>) =>
  run(Effect.flatMap(SqlClient, build));

const ADMIN = { id: "ie-admin", email: "ie-admin@example.test", firstName: "Ada", lastName: "Homer", role: "ADMIN" } as const;
await sql((s) => s`INSERT INTO users (id, email, first_name, last_name, role) VALUES (${ADMIN.id}, ${ADMIN.email}, 'Ada', 'Homer', 'ADMIN')`);
await sql((s) => s`INSERT INTO users (id, email, first_name) VALUES ('ie-member', 'member@example.test', 'Mo')`);

const SITE = "https://homerfamilycookbook.com";
const inbox: OutgoingEmail[] = [];
const send: SendEmail = (m) => Effect.sync(() => void inbox.push(m));
beforeEach(() => void (inbox.length = 0));

const input = (emails: string, extra: Record<string, unknown> = {}) => ({
  emails,
  role: "MEMBER",
  expiresInDays: 14,
  message: "",
  ...extra,
});

const tokenOf = (result: InviteSendResult) => ("link" in result ? result.link.split("/join/")[1]! : "");

describe("parseEmailList", () => {
  it("splits on commas, semicolons, spaces and new lines and drops repeats", () => {
    expect(parseEmailList("a@x.test, b@x.test;\nA@X.test  <c@x.test>\n\n")).toEqual(["a@x.test", "b@x.test", "c@x.test"]);
  });
});

describe("sendInvites", () => {
  it("emails each person an invite locked to their address", async () => {
    const results = await run(sendInvites(ADMIN, input("june@example.test\nMay@Example.test", { message: "Come cook!" }), { siteUrl: SITE, send }));
    expect(results.map((r) => [r.email, r.status])).toEqual([
      ["june@example.test", "sent"],
      ["May@Example.test", "sent"],
    ]);
    expect(inbox.map((m) => m.to)).toEqual(["june@example.test", "May@Example.test"]);
    expect(inbox[0]!.subject).toBe("Ada Homer invited you to the Homer Family Cookbook");
    expect(inbox[0]!.text).toContain("Come cook!");
    expect(inbox[0]!.text).toContain(`${SITE}/join/${tokenOf(results[0]!)}`);
    const open = await run(getOpenInvite(tokenOf(results[1]!)));
    expect(open).toMatchObject({ email: "may@example.test", role: "MEMBER" });
  });

  it("skips people who already have an account and text that isn't an email", async () => {
    const results = await run(sendInvites(ADMIN, input("Member@example.test, not-an-email"), { siteUrl: SITE, send }));
    expect(results).toEqual([
      { email: "Member@example.test", status: "has-account" },
      { email: "not-an-email", status: "invalid" },
    ]);
    expect(inbox).toHaveLength(0);
  });

  it("keeps the invite and returns the link when the email fails", async () => {
    const failing: SendEmail = () => Effect.fail(new EmailNotSent({ cause: "down" }));
    const [result] = await run(sendInvites(ADMIN, input("fail@example.test"), { siteUrl: SITE, send: failing }));
    expect(result!.status).toBe("not-sent");
    expect(await run(getOpenInvite(tokenOf(result!)))).toMatchObject({ email: "fail@example.test" });
  });

  it("escapes the note in the HTML email", async () => {
    await run(sendInvites(ADMIN, input("html@example.test", { message: "<b>hi</b>" }), { siteUrl: SITE, send }));
    expect(inbox[0]!.html).not.toContain("<b>hi</b>");
  });

  it("rejects an empty list, too many people and bad days", async () => {
    const errorsOf = (data: unknown) =>
      run(Effect.flip(sendInvites(ADMIN, data, { siteUrl: SITE, send }))).then((e) => ("fieldErrors" in e ? e.fieldErrors : {}));
    expect(await errorsOf(input("  "))).toHaveProperty("emails");
    const many = Array.from({ length: MAX_INVITES_PER_SEND + 1 }, (_, i) => `p${i}@example.test`).join(",");
    expect(await errorsOf(input(many))).toHaveProperty("emails");
    expect(await errorsOf(input("ok@example.test", { expiresInDays: 0 }))).toHaveProperty("expiresInDays");
    expect(await errorsOf(input("ok@example.test", { role: "OWNER" }))).toHaveProperty("role");
  });
});

import type { D1Client } from "@effect/sql-d1/D1Client";
import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import type { SessionUser } from "../auth/current-user";
import { validateSession } from "../auth/session";
import { type AppError, Unauthenticated } from "../errors";

// Shared pieces of the /api/v1 handler (./handler.ts) and its route modules.

export type Handler = Effect.Effect<Response, AppError | SqlError, SqlClient | D1Client>;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

export const bearerToken = (request: Request): string | null => {
  const match = /^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(request.headers.get("Authorization") ?? "");
  return match?.[1] ?? null;
};

export const optionalUser = (request: Request): Effect.Effect<SessionUser | null, SqlError, SqlClient> =>
  Effect.gen(function* () {
    const token = bearerToken(request);
    if (!token) return null;
    const session = yield* validateSession(token);
    return session?.user ?? null;
  });

export const requireUser = (request: Request) =>
  Effect.flatMap(optionalUser(request), (user) => (user ? Effect.succeed(user) : Effect.fail(new Unauthenticated())));

// Request bodies are JSON objects. Anything else decodes as {} and fails the
// handler's own Schema with a field error.
export const readJson = (request: Request): Effect.Effect<Record<string, unknown>> =>
  Effect.promise(async () => {
    if (!(request.headers.get("Content-Type") ?? "").includes("application/json")) return {};
    try {
      const body: unknown = await request.json();
      return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  });


export interface ApiRoute {
  readonly method: string;
  readonly pattern: RegExp;
  readonly run: (request: Request, url: URL, params: readonly string[]) => Handler;
}

/** Links in emails point at the live site, except when the Worker runs locally (pnpm dev). */
export const siteUrlFor = (url: URL) =>
  url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) ? url.origin : "https://homerfamilycookbook.com";

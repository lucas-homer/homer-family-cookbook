import { createFileRoute } from "@tanstack/react-router";
import { handleApiRequest } from "~/server/api/handler";
import { runtime } from "~/server/runtime";

// JSON API for the app. Everything under /api/v1/ is handled by
// src/server/api/handler.ts, which maps errors to JSON responses itself.
//
// The deployed API sends no CORS headers: the app's web build is served from
// this same origin. Only when the Worker itself runs on localhost (pnpm dev) does
// it answer another localhost origin, so the Expo web dev server
// (pnpm --filter app web, port 8091) can talk to it with hot reload.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+$/;

const devCorsOrigin = (request: Request): string | null => {
  const origin = request.headers.get("Origin");
  if (!origin || !LOCAL.test(new URL(request.url).hostname) || !LOCAL_ORIGIN.test(origin)) return null;
  return origin;
};

const withDevCors = (request: Request, response: Response): Response => {
  const origin = devCorsOrigin(request);
  if (!origin) return response;
  const res = new Response(response.body, response);
  res.headers.set("Access-Control-Allow-Origin", origin);
  res.headers.append("Vary", "Origin");
  return res;
};

const handle = async ({ request }: { request: Request }) =>
  withDevCors(request, await runtime.runPromise(handleApiRequest(request)));

const preflight = ({ request }: { request: Request }) => {
  const origin = devCorsOrigin(request);
  if (!origin) return new Response(null, { status: 405 });
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    },
  });
};

export const Route = createFileRoute("/api/v1/$")({
  server: {
    handlers: { GET: handle, POST: handle, PUT: handle, DELETE: handle, OPTIONS: preflight },
  },
});

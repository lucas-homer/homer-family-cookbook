import { createFileRoute } from "@tanstack/react-router";
import { runtime } from "~/server/runtime";
import { serveWebApp } from "~/server/web-app";

// Every page of the site is the app's web build (apps/app). Only /api/v1,
// /privacy, /logout and /.well-known have routes of their own. See
// src/server/web-app.ts, which also redirects the old site's addresses.
const handle = ({ request }: { request: Request }) => runtime.runPromise(serveWebApp(request));

export const Route = createFileRoute("/$")({
  server: { handlers: { GET: handle, HEAD: handle } },
});

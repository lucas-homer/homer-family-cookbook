import { createFileRoute } from "@tanstack/react-router";
import { runtime } from "~/server/runtime";
import { serveWebApp } from "~/server/web-app";

// The new web app (the iPhone/iPad app's web build), previewed at /preview
// before it replaces the site. See src/server/web-app.ts.
const handle = ({ request }: { request: Request }) => runtime.runPromise(serveWebApp(request));

export const Route = createFileRoute("/preview/$")({
  server: { handlers: { GET: handle } },
});

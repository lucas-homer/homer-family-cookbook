import { createFileRoute } from "@tanstack/react-router";
import { runtime } from "~/server/runtime";
import { serveWebApp } from "~/server/web-app";

// The home page is the app's web build too (see $.ts).
const handle = ({ request }: { request: Request }) => runtime.runPromise(serveWebApp(request));

export const Route = createFileRoute("/")({
  server: { handlers: { GET: handle, HEAD: handle } },
});

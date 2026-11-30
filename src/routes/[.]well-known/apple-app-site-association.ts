import { createFileRoute } from "@tanstack/react-router";

// Universal links for the iOS app (apps/app, Apple team WH946W7Z59). iOS fetches
// this through Apple's CDN when the app is installed; matching links then open
// the app instead of Safari. Only invite links for now: the app has its own
// /join/[token] screen. Apple caches this file, so changes reach phones slowly.
const body = JSON.stringify({
  applinks: {
    details: [
      {
        appIDs: ["WH946W7Z59.com.homerfamilycookbook.app"],
        components: [{ "/": "/join/*", comment: "Invite links" }],
      },
    ],
  },
});

export const Route = createFileRoute("/.well-known/apple-app-site-association")({
  server: {
    handlers: {
      GET: () =>
        new Response(body, {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
        }),
    },
  },
});

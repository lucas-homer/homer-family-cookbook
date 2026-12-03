import { createFileRoute } from "@tanstack/react-router";

// Universal links for the iOS app (apps/app, Apple team WH946W7Z59). iOS fetches
// this through Apple's CDN when the app is installed; matching links then open
// the app instead of Safari: invite links (the app's /join/[token]) and shared
// recipe links (/recipe/[id]). Apple caches this file, so changes reach phones
// slowly (an app install or update fetches it again).
const body = JSON.stringify({
  applinks: {
    details: [
      {
        appIDs: ["WH946W7Z59.com.homerfamilycookbook.app"],
        components: [
          { "/": "/join/*", comment: "Invite links" },
          { "/": "/recipe/*", comment: "Shared recipe links" },
        ],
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

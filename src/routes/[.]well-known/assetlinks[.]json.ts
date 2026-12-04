import { createFileRoute } from "@tanstack/react-router";

// Android App Links for the app (apps/app, package com.homerfamilycookbook.app):
// the Android twin of apple-app-site-association. Android checks this file when
// the app is installed; when the signing certificate matches, invite links
// (/join/…) and shared recipe links (/recipe/…) open the app instead of the
// browser (app.json android.intentFilters list the paths).
//
// Add the SHA-256 fingerprint of each certificate that signs builds people
// install: the Play App Signing key (Play Console > Test and release > App
// integrity) and, for local release builds, the upload key. Until then links
// open in the browser on Android; on an emulator, e2e/emu.sh links approves
// them by hand for testing.
const fingerprints: string[] = [];

const body = JSON.stringify(
  fingerprints.length
    ? [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: { namespace: "android_app", package_name: "com.homerfamilycookbook.app", sha256_cert_fingerprints: fingerprints },
        },
      ]
    : [],
);

export const Route = createFileRoute("/.well-known/assetlinks.json")({
  server: {
    handlers: {
      GET: () =>
        new Response(body, {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
        }),
    },
  },
});

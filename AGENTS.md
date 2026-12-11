# Homer Family Cookbook

Family recipe site on Cloudflare Workers + D1. Being ported from the old Remix/Fly app, which lives in `legacy/` for reference only. Don't edit `legacy/` and don't import from it.

## Stack
- TanStack Start (React 19) on Workers via `@cloudflare/vite-plugin`. Routes are files in `src/routes/`. `src/routeTree.gen.ts` is generated.
- The website's pages are the Expo app's web build (`apps/app`), not TanStack pages: `pnpm build:web` copies it into `public/_expo`, `public/assets` and `public/app/index.html` (gitignored), and `src/routes/$.ts` + `src/server/web-app.ts` serve it for every path, with link previews and redirects from old addresses. The site itself only serves `/api/v1`, `/privacy`, `/logout` and `/.well-known`. New pages and features go in `apps/app`.
- Effect 4 on the server. DB access goes through `SqlClient` from `effect/sql/SqlClient`, backed by `@effect/sql-d1` (`src/server/runtime.ts`). SQL columns are snake_case and results come back camelCase.
- Server functions/loaders call `runServer(effect)` from `src/server/run.ts`, which maps the domain errors in `src/server/errors.ts` to notFound / redirect to /sign-in / 403.
- Who is signed in: `getOptionalUser`, `requireUser` and `requireAdmin` from `src/server/auth/current-user.ts`.
- Keep Effect logic in plain modules that take the `SessionUser` as an argument, and put `createServerFn` wrappers (which call `requireUser`) in separate `*.functions.ts` files. `current-user.ts` imports `@tanstack/react-start/server`, which vitest can't load, so tests import only the plain modules.
- CSRF: TanStack Start's built-in cross-site check for server functions applies only while there is no `src/start.ts`. If you add one, include `createCsrfMiddleware`. Auth functions and POST `/logout` also run their own same-origin check (`src/server/auth/csrf.ts`).
- D1 has no interactive transactions. For multi-statement writes, use `D1Client`'s batch or one statement at a time, ordered so a partial failure is harmless.
- Tailwind v4 (`src/styles/app.css`). Keep the legacy look.
- Validate all user input on the server with Effect `Schema`.

## Commands
- pnpm workspace: the site is the root package and the Expo app is `apps/app`. Run `pnpm install` once at the repo root (installs both; one `pnpm-lock.yaml`). Don't use npm or yarn.
- `pnpm dev`, `pnpm test` (vitest inside workerd with a fresh migrated D1), `pnpm typecheck`, `pnpm build`. vitest stays on 5.0.x: 5.1 breaks `@cloudflare/vitest-plugin` here ("Invalid regular expression flags").
- Schema changes are new files in `migrations/` (`NNNN_name.sql`). Never edit an applied migration.
- `pnpm dev` runs fully local, so voice ("Dictate", formerly "Talk it through") answers 503. `HFC_REMOTE_AI=1 pnpm dev` reaches the real Workers AI (billed, tiny) and needs `pnpm wrangler login` first.
- `pnpm db:migrate:local`. Remote migrations (`pnpm db:migrate:remote`) and `pnpm run deploy` (not `pnpm deploy`, which is a pnpm built-in) use the scoped `HFC_CLOUDFLARE_API_TOKEN`. Agents don't run them unless the task says so.
- Merging to `main` ships automatically (`.github/workflows/deploy.yml`): check, then `db:migrate:remote` if `migrations/` changed, then `deploy` if site files changed (not for `apps/`, `legacy/`, tests or docs alone). It uses the `CLOUDFLARE_API_TOKEN` repo secret. Pull requests run `check.yml` (typecheck, test, build).
- App builds spend Lucas's limited free EAS credits, so nothing builds on merge. `app-release.yml` builds on EAS and submits iOS to TestFlight and Android to Google Play's internal testing track (input `platform`: ios, android or all; one credit per platform; a hand-published release builds the `APP_PLATFORMS` repo variable, default ios). Don't start it unless Lucas asks. When he asks for a TestFlight/beta build or an app release, run it with workflow_dispatch on `main` (GitHub MCP `actions_run_trigger`, `workflow_id: app-release.yml`, inputs `profile: preview` for a beta, `production` for a release). It creates the tag and GitHub release itself (`app-v<version>-beta.N` or `app-v<version>`); production needs `version` in `apps/app/app.json` bumped first. Publishing a release by hand also works. Before you start a beta or release, follow "Before any EAS build" below: simulators, then Lucas checks a local build on his own iPhone, then ask him. Dev builds are local on his Mac. When telling Lucas how to try something, copy the steps word for word from "Development build on your iPhone" in `apps/app/README.md` (change the README first if they must change); pnpm only, never npx. PRs touching the app run `app-check.yml`.
- OTA updates (EAS Update, no build credits): `app-update.yml`, workflow_dispatch with inputs `channel` (`preview` reaches TestFlight builds, `production` reaches the family's App Store builds and only runs from `main`) and `platform`; "Use workflow from" picks the branch. `runtimeVersion` uses the `fingerprint` policy (`apps/app/fingerprint.config.js`), so an update only lands on builds with the same native code; a native change (new native package, config plugin, native `app.json` setting) needs a new build. Don't publish to `production` unless Lucas asks, and the same testing steps as a build apply before it.

## Rules
- Reading recipes is public. Every write checks that the signed-in user owns the row (or is an admin). Signup is invite-only.
- Never commit secrets, password hashes, or files built from the Postgres backup.

## Testing the app in the iOS Simulator
Everything runs locally on the Mac. Expo is on the free tier: don't use EAS cloud builds for this.

- Two simulators, iOS 27.0: **HFC iPhone** (iPhone 17 Pro) and **HFC iPad** (iPad Pro 13-inch M5). `apps/app/e2e/sim.sh` finds them by name and recreates them if they're gone. Don't use the ROSTR simulators.
- Ports: site `pnpm dev` on 5173, Metro on 8091 (ROSTR Metros use 8096-8098).
- One-time or after a native change (new native package, `app.json` plugins): `apps/app/e2e/sim.sh build` (or `pnpm --filter app ios:sim`). It runs `expo run:ios` locally (prebuild into the gitignored `apps/app/ios/`) and installs the same build on both simulators.
- Each session:
  1. Repo root: `pnpm db:migrate:local && pnpm dev --host 127.0.0.1 --port 5173 --strictPort` (background). Without `--host` the site listens only on IPv6 and the app shows "You're offline".
  2. `apps/app/e2e/sim.sh metro` (background). `metro live` points the app at homerfamilycookbook.com instead.
  3. `apps/app/e2e/sim.sh open` loads the app on both simulators (a small Maestro flow that also accepts iOS's "Open in Homer Cookbook?" prompt and the dev menu sheet).
- Look and tap: `e2e/sim.sh shot iphone|ipad [file]` for a screenshot (read the PNG). The iOS Simulator MCP tool (`control`: attach/screenshot/tap/swipe/text) works too, in device points. For anything longer, write a Maestro flow instead of chains of taps.
- E2E: Maestro flows in `apps/app/e2e/flows` (shared steps in `e2e/subflows`). `e2e/sim.sh test [iphone|ipad|all] [flow.yaml]` (or `pnpm --filter app e2e` for all flows on both) signs in as the test user. Maestro matches visible text and accessibility labels (`tapOn: "Sign in"`); add `testID` only where text is ambiguous. Screenshots from `takeScreenshot` land in `~/.maestro/tests/<run>/`. The first run on a fresh simulator can fail while the XCTest driver starts: run it again. Maestro's logs in `~/.maestro/tests/` include typed text, so the test password ends up there: never attach those logs or paste them anywhere.
- Test account: `claude-e2e@homerfamilycookbook.test`, MEMBER. The password lives only in the macOS Keychain (services `hfc-e2e-local` and `hfc-e2e-live`); `node scripts/e2e/test-user.mjs show local --password` prints it. `node scripts/e2e/test-user.mjs create local --reset` recreates the local one through the invite flow.
- Default to the local site: it's a copy of the live recipes in the local D1, so flows may write (favorites, notes, timers, photos). Against live (`metro live`, `HFC_TARGET=live`), only read and sign in. Anything that writes to the live database needs Lucas's OK first.

## Testing the app on Android emulators
Same setup as the iOS Simulator, on the same Mac, with `apps/app/e2e/emu.sh` in place of `sim.sh`. JDK 17 (`brew install openjdk@17`) and the Android SDK in `~/Library/Android/sdk` are installed; `emu.sh` sets `JAVA_HOME` and `ANDROID_HOME` itself. Setup and the differences from iOS are in "Android" in `apps/app/README.md`.

- Two emulators, Android 17 (API 37): **HFC Pixel** (AVD `HFC_Pixel`, Pixel 9, adb serial `emulator-5560`) and **HFC Pixel Tablet** (AVD `HFC_Pixel_Tablet`, serial `emulator-5562`). `emu.sh setup` recreates them if they're gone.
- One-time or after a native change: `apps/app/e2e/emu.sh build` (or `pnpm --filter app android:emu`) after `pnpm --filter app android:prebuild`.
- Each session: the site as for iOS, then `e2e/emu.sh dev` (boots both, Metro on the first free port from 8091, opens the app), or `metro` and `open` separately. `e2e/emu.sh stop` shuts the emulators down: do it when you're done. `emu.sh` forwards the emulators' Metro and site ports to the Mac with `adb reverse`, so `127.0.0.1` URLs work as on the Simulator. Set `HFC_METRO_PORT` / `HFC_SITE_PORT` to pick ports (worktrees).
- `e2e/emu.sh shot pixel|tablet [file]`, `e2e/emu.sh link pixel <url>`, and `e2e/emu.sh test [pixel|tablet|all] [flow.yaml]` (or `pnpm --filter app e2e:android`) with the same flows and test user as iOS. Flows branch on `platform:` where Android differs (cold start from the dev URL, permissions granted at launch, no blind iOS taps).
- `expo run:android` points the emulator at Metro on :8081, which can be another checkout's Metro; `emu.sh build` drops that forward. If an emulator shows a stale error, check which Metro it loaded.

## Before any EAS build
EAS credits are limited, and beta.4 shipped with a Join sheet bug that only showed when a link cold-started the app. Every app change goes through these steps, in order:
1. **Simulators.** Run all Maestro flows on HFC iPhone and HFC iPad, and check by eye with screenshots:
   - **iPad in landscape and portrait.** Run every iPad flow and hand check in both orientations (Maestro `setOrientation`), and report landscape results separately.
   - **Links from closed and from the background.** For invite (`/join/…`), reset (`/reset-password/…`) and recipe links, open both the `https://homerfamilycookbook.com/…` universal link and the `familycookbook://` link with the app fully closed (cold start) and with it already open. A cold start must land in the same place as a warm one. (On a dev build the Expo launcher catches a `familycookbook://` link when the app is closed, so test cold starts there with the https link.)
   - **Sheets sit below the status bar** on iPhone and iPad (both orientations): nothing under the clock, Cancel reachable, no second sheet stacked behind, and the keyboard never hides the field being typed in (it scrolls into view, and a drag down dismisses the keyboard).
   - Every path from a screen you changed (buttons, links, sheets it opens), not only the one in the bug report.
2. **Lucas's iPhone.** Install a local build on his phone from a separate worktree (never `~/dev/homer-family-cookbook`), give him the steps from "Development build on your iPhone" in `apps/app/README.md` and any test links somewhere he can tap (for example a note in Notes), and remind him to turn Tailscale off. He verifies it himself.
3. **Ask.** Start an EAS build only after Lucas says it works on his phone and asks for the build.

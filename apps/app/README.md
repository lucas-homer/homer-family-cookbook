# Homer Cookbook app (iOS, iPadOS, Android, web)

Expo app for the new Homer Family Cookbook. It talks to the Worker API in the
repo root; nothing here imports from the site or from `legacy/`.

## Design system

- Tokens: `global.css` (CSS variables used by NativeWind classes) and
  `src/theme/tokens.ts` (the same values for JS: icons, glass tint, shadows).
  Keep them in sync.
- Components: `src/components/ui`, in the react-native-reusables style
  (NativeWind classes, `cva` variants, `cn()` to merge).
- Glass: `Glass` uses Liquid Glass on iOS 26 (`expo-glass-effect`), a blur
  material on older iOS and Android, and `backdrop-filter` on web.

## Commands

```bash
pnpm install            # once, at the repo root (pnpm workspace)
pnpm expo start         # app
pnpm storybook          # component workshop on http://localhost:6006
pnpm build-storybook    # static build in storybook-static/
pnpm typecheck
pnpm expo lint
```

Install Expo packages with `pnpm expo install <pkg>` so versions match the SDK.

## App structure

- Routes: `src/app` (Expo Router). `(tabs)` holds Library, Favorites, Cooking
  and the system Search tab (`expo-router/native-tabs`, Liquid Glass on iOS 26).
  `recipe/[id]` and the `sign-in` sheet sit on the root stack.
- API client: `src/lib/api.ts`, matching `src/server/api/handler.ts` in the
  site. Data fetching uses TanStack Query.
- Sign-in: `src/lib/auth.tsx` trades email and password for a bearer token
  (POST `/api/v1/auth/token`) and keeps it in the iOS Keychain. It's a row in
  the site's `sessions` table, so signing out deletes it there too.

## Running against a local site

```bash
# repo root: local D1 + Worker on http://localhost:5173
pnpm db:migrate:local && pnpm dev
# apps/app
EXPO_PUBLIC_API_URL=http://localhost:5173 pnpm expo start
```

Without `EXPO_PUBLIC_API_URL` the app uses `extra.apiUrl` in `app.json`
(https://homerfamilycookbook.com).

## Web

The same app is the website. On the web the four tabs become a sidebar in
wide windows and a floating glass tab bar on phones (`src/components/web-shell.web.tsx`),
wide panes show a recipe's ingredients beside its steps, and `Alert.alert`
draws an in-page dialog (`src/components/web-dialogs.web.tsx`). Files ending
in `.web.tsx` replace their plain twin on the web only.

The website at homerfamilycookbook.com is this web build. The Worker answers
every page with it (`src/server/web-app.ts` and `src/routes/$.ts` in the site),
redirects the old site's addresses (`/recipes/:id` and so on) to the app's, and
calls the API on its own origin. Only `/api/v1`, `/privacy` and `/.well-known`
are served by the site itself.

Try it in a browser on the Mac, with hot reload, against the local site:

```bash
cd ~/dev/homer-family-cookbook
git fetch origin
git checkout <branch>
git pull
pnpm install
pnpm db:migrate:local
pnpm dev --host 127.0.0.1 --port 5173 --strictPort
```

Then, in a second Terminal tab:

```bash
cd ~/dev/homer-family-cookbook/apps/app
EXPO_PUBLIC_API_URL=http://127.0.0.1:5173 pnpm web --port 8091
```

Open http://localhost:8091. To try the built version the Worker serves, run
`pnpm build:web` at the repo root, restart `pnpm dev`, and open
http://127.0.0.1:5173.

## Development build on your iPhone

Local builds on the Mac, no EAS credits. These are the only steps; use them
as written.

```bash
cd ~/dev/homer-family-cookbook
git fetch origin
git checkout <branch>
git pull
pnpm install
cd apps/app
pnpm ios:prebuild
pnpm ios:device
```

`<branch>` is the PR's branch, or main. Run `pnpm ios:prebuild` only when the
native setup changed (plugins, `app.json` ios/plugins, identifiers); skip it
otherwise. `pnpm ios:device` builds and installs on the plugged-in iPhone.
Paste the commands without comments: zsh passes a `#` comment to pnpm as
arguments.

After `pnpm ios:prebuild` adds a new target or capability, the first build has
to come from Xcode so automatic signing can make profiles: `open
ios/HomerCookbook.xcworkspace`, pick the iPhone, press ⌘R. Then go back to
`pnpm ios:device`. JavaScript-only changes reload in the running app without a
rebuild. Use pnpm for everything here, never npx, npm or yarn.

## Android

Local builds on the Mac, no EAS credits, same as iOS. Set up once (done on
Lucas's Mac in Dec 2026):

- JDK 17: `brew install openjdk@17`. Gradle for Expo SDK 58 needs 17; the
  plain `openjdk` formula is too new.
- Android SDK in `~/Library/Android/sdk`, from the command-line tools
  (`brew install --cask android-commandlinetools`), with platform 37, build
  tools, the emulator and the `android-37.0;google_apis_playstore;arm64-v8a`
  system image. Android Studio is optional.
- `sdkmanager --licenses` has to be accepted by a person, once.

`e2e/emu.sh` sets `JAVA_HOME` and `ANDROID_HOME` itself, so nothing needs to
go in `~/.zshrc`. Two emulators, made by `e2e/emu.sh setup` and found by
name:

| Emulator | AVD name | Hardware |
| --- | --- | --- |
| HFC Pixel | `HFC_Pixel` | Pixel 9, Android 17 (API 37) |
| HFC Pixel Tablet | `HFC_Pixel_Tablet` | Pixel Tablet, Android 17 (API 37) |

### Try it on the emulator

```bash
cd ~/dev/homer-family-cookbook
git fetch origin
git checkout <branch>
git pull
pnpm install
pnpm dev:app
```

Then, in a second Terminal tab:

```bash
cd ~/dev/homer-family-cookbook/apps/app
pnpm android:dev
```

`pnpm dev:app` runs the local site on 5173. `pnpm android:dev` boots both
emulators, starts Metro on the first free port from 8091 (other checkouts may
hold 8091) and opens the app on both. Leave both tabs running; JavaScript
changes reload in the app. When you're done, Ctrl-C both tabs and shut the
emulators down:

```bash
pnpm android:stop
```

The first time, and again only when the native setup changed (plugins,
`app.json` android/plugins, identifiers), build and install the app before
`pnpm android:dev`:

```bash
pnpm android:prebuild
pnpm android:emu
```

Single steps, if you need them: `pnpm android:boot`, `pnpm android:metro`
(`e2e/emu.sh metro live` for homerfamilycookbook.com) and `pnpm android:open`
(finds the Metro that `android:metro` started). Metro forwards the
emulators' Metro and site ports to the Mac (`adb reverse`), so the app
reaches them on `127.0.0.1` like the iOS Simulator does.

### On an Android phone

Turn on Developer options and USB debugging on the phone, plug it in, then:

```bash
cd ~/dev/homer-family-cookbook/apps/app
pnpm android:prebuild
pnpm android:device
```

### Android differences

- Glass: Android has no Liquid Glass, so `Glass` draws a blur material
  (`expo-blur`), like older iOS.
- Tabs: `NativeTabs` is the Material bottom navigation bar, with the `md`
  icons from `src/app/(tabs)/_layout.tsx`.
- Timers: no Live Activities. A timer's notification uses the "Timers"
  channel (high importance). There's no exact alarm permission (Google Play
  only allows it for alarm and calendar apps), so while the phone sleeps a
  timer can go off a little late.
- Action sheets (`ActionSheetIOS`) are alerts with the same choices.
- App links: `android.intentFilters` in `app.json` send
  `https://homerfamilycookbook.com/join/…` and `/recipe/…` to the app once
  `/.well-known/assetlinks.json` (`src/routes/[.]well-known/assetlinks[.]json.ts`
  at the repo root) lists the signing certificate's SHA-256. It's empty until
  the app has a Play signing key, so on phones those links open in the
  browser. On the emulators, `e2e/emu.sh links` approves them by hand, and
  `e2e/emu.sh link pixel <url>` opens a link. `familycookbook://` links work
  everywhere.

## Google Play (internal testing)

Android ships to family through Play's internal testing track: up to 100
testers added by Google account, installed from Play through the testers link,
no public listing and no 12-tester closed test. One-time setup, by hand:

1. Play Console developer account, then create the app with package
   `com.homerfamilycookbook.app`. Fill in what Play asks for before the first
   release (privacy policy `https://homerfamilycookbook.com/privacy`, data
   safety, content rating, app access with a test account).
2. A Google Cloud service account with access to the app in Play Console, and
   its JSON key uploaded on expo.dev (the project's Credentials > Android >
   Google Service Account Key). Don't commit the key.
3. The first build: run "App release" with platform `android` and submit off,
   download the `.aab` from the EAS build page, and upload it to Internal
   testing in Play Console (Google's API can't create an app's first release).
   Add the testers' emails there and share the opt-in link.
4. Play Console > App integrity: copy the app signing key's SHA-256 into
   `fingerprints` in `src/routes/[.]well-known/assetlinks[.]json.ts` (repo
   root) and deploy, so invite and recipe links open the app.

After that, "App release" with platform `android` or `all` builds and submits
on its own. Set the `APP_PLATFORMS` repo variable to `all` to build both when a
release is published by hand.

## Signing and identifiers

Everything is signed by the paid Apple team **WH946W7Z59** (`ios.appleTeamId`
in `app.json`, so `expo prebuild --clean` keeps it).

| What | Identifier |
| --- | --- |
| App | `com.homerfamilycookbook.app` |
| Widget extension (Live Activities) | `com.homerfamilycookbook.app.liveactivities` |
| App Group (shared by the app and the widget) | `group.com.homerfamilycookbook.shared` |

The App Group is **not** `group.com.homerfamilycookbook.app`. That name was
registered by mistake to another team (most likely Lucas's free Personal Team,
in Nov 2026, when a prebuild lost the team setting and Xcode signed with the
Personal Team). App Group names are global and can't be moved between teams,
so we use `.shared`. The same happened to the widget id `com.homerfamilycookbook.app.widgets`, so the extension is `.liveactivities`. Don't switch back unless that name shows up under team
WH946W7Z59 in the developer portal.

The first build after a new target or capability needs automatic signing to
make profiles, which `expo run:ios` can't do (see the build steps above).

### Universal links (invite links open the app)

`ios.associatedDomains` in `app.json` is `applinks:homerfamilycookbook.com`,
and the site serves `/.well-known/apple-app-site-association`
(`src/routes/[.]well-known/apple-app-site-association.ts`) for app id
`WH946W7Z59.com.homerfamilycookbook.app`. Only `/join/*` opens the app (the
`join/[token]` screen); every other link stays in Safari. iOS reads the file
through Apple's CDN when the app is installed, so after the site changes,
delete and reinstall the app to pick it up quickly. Associated Domains is a
capability, so the first local build after adding it comes from Xcode, and
the release profiles need the credentials step below again.

## Over-the-air updates

JavaScript and asset changes can reach installed builds without a new build,
through EAS Update (free, no build credit, no App Store review). The "App
update (OTA)" GitHub workflow (`.github/workflows/app-update.yml`) publishes
them, and it runs from a phone browser too:

1. On github.com, open the repository, then Actions, then "App update (OTA)".
2. Tap "Run workflow". Under "Use workflow from", pick `main` or a PR's branch.
3. Pick a channel: `preview` reaches TestFlight builds, `production` reaches the
   App Store builds the family uses (only from `main`).
4. When the run finishes, its summary links to the update on expo.dev.
5. On the phone, open the app, wait a few seconds, close it fully, and open it
   again. The app downloads an update on launch and uses it on the next launch.

Each build gets its channel from its `eas.json` profile (`preview` or
`production`), so test updates never reach the family. An update only reaches
builds with the same native code: `runtimeVersion` in `app.json` is a
fingerprint of everything native (tuned in `fingerprint.config.js`). Adding a
package with native code, a config plugin, or a native `app.json` setting
changes the fingerprint, and that change needs a new build from "App release".
The workflow warns when no build on the channel matches. Builds made before
OTA updates were added (1.2.1 and older) can't receive them.

To undo a bad update, publish again from a good commit. Development builds on
the Mac load from Metro and ignore updates.

## TestFlight

Beta and release builds run on EAS from the "App release" GitHub workflow
(`.github/workflows/app-release.yml`), never on merge. Each build spends a free
EAS credit.

Done once already (Nov 2026): the app exists in App Store Connect, and the Expo
account has the distribution certificate and an App Store Connect API key.

### Signing credentials after a new target or capability

The release build can't answer prompts, so EAS needs a provisioning profile for
every target before it runs. After adding a capability (like Associated
Domains for universal links) or a target (like the Live Activity
extension `com.homerfamilycookbook.app.liveactivities`), run this once on the
Mac and sign in with the Apple account on team WH946W7Z59 when asked:

```bash
cd ~/dev/homer-family-cookbook/apps/app
pnpm dlx eas-cli credentials --platform ios
```

1. Build profile: `production`.
2. Choose "Build Credentials: Manage everything needed to build your project".
3. Choose "All: Set up all the required credentials to build your project".
4. Say yes to reusing the existing distribution certificate, and yes to
   generating new provisioning profiles for both targets.

`preview` builds use the same App Store profiles, so one run covers both.

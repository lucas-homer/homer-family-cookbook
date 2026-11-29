# Homer Cookbook app (iOS, iPadOS, web)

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

## Development build on your iPhone

Local builds on the Mac, no EAS credits. These are the only steps; use them
as written.

```bash
cd ~/dev/homer-family-cookbook
git fetch origin
git checkout <branch>         # the PR's branch, or main
git pull
pnpm install
cd apps/app
pnpm ios:prebuild             # only when native setup changed: plugins, app.json ios/plugins, identifiers
pnpm ios:device               # build and install on the plugged-in iPhone
```

After `pnpm ios:prebuild` adds a new target or capability, the first build has
to come from Xcode so automatic signing can make profiles: `open
ios/HomerCookbook.xcworkspace`, pick the iPhone, press ⌘R. Then go back to
`pnpm ios:device`. JavaScript-only changes reload in the running app without a
rebuild. Use pnpm for everything here, never npx, npm or yarn.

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

## TestFlight

Builds go through EAS (`eas.json`). One-time setup by the Apple account owner:
create the app in App Store Connect (bundle id `com.homerfamilycookbook.app`),
add an App Store Connect API key to the Expo account, then:

```bash
pnpm dlx eas-cli build --platform ios --profile preview
pnpm dlx eas-cli submit --platform ios --profile preview --latest
```

// Builds the Expo app's web version (apps/app) and puts it where the Worker
// serves it from: its bundles in public/_expo and public/assets, its page in
// public/app/index.html. The Worker answers every app route with that page
// (src/server/web-app.ts). All three are gitignored build output.
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = join(root, "apps/app/dist");
const pub = join(root, "public");

execSync("pnpm --filter app export:web", { cwd: root, stdio: "inherit" });

for (const dir of ["_expo", "assets", "app", "preview"]) rmSync(join(pub, dir), { recursive: true, force: true });
cpSync(join(dist, "_expo"), join(pub, "_expo"), { recursive: true });
if (existsSync(join(dist, "assets"))) cpSync(join(dist, "assets"), join(pub, "assets"), { recursive: true });
mkdirSync(join(pub, "app"), { recursive: true });
cpSync(join(dist, "index.html"), join(pub, "app/index.html"));
console.log("Web app copied into public/ (_expo, assets, app/index.html).");

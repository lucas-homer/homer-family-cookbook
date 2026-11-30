import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

// The AI binding ("remote": true in wrangler.jsonc) needs a Cloudflare login,
// and without one `pnpm dev` won't start. So local dev runs fully local by
// default (voice answers 503) and reaches the real Workers AI only with
// HFC_REMOTE_AI=1 pnpm dev.
const remoteBindings = process.env.HFC_REMOTE_AI === "1";

export default defineConfig({
  plugins: [
    tsconfigPaths(),
    cloudflare({ viteEnvironment: { name: "ssr" }, remoteBindings }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
});

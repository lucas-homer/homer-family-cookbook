import { env } from "cloudflare:workers";
import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";

// Serves the Expo app's web build (apps/app, exported into public/preview by
// `pnpm build:web`). Its files are static assets; any other path under the base
// is one of the app's routes, so it gets the app's index.html and the app's
// router takes it from there.
//
// Shared recipe links get a title and preview tags (Messages, Slack and the
// like don't run JavaScript), filled in from the database.

export const WEB_BASE = "/preview";

const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Preview {
  readonly title: string;
  readonly description: string;
  readonly image: string | null;
}

const recipePreview = (id: string, origin: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const rows = yield* sql<{ title: string; firstName: string; lastName: string | null; background: string | null; coverId: string | null }>`
      SELECT r.title, u.first_name, u.last_name, r.background,
        (SELECT m.id FROM recipe_media m WHERE m.recipe_id = r.id AND m.kind = 'photo' ORDER BY m.position, m.id LIMIT 1) AS cover_id
      FROM recipes r JOIN users u ON u.id = r.user_id WHERE r.id = ${id}`;
    const r = rows[0];
    if (!r) return null;
    const by = [r.firstName, r.lastName].filter(Boolean).join(" ");
    return {
      title: `${r.title} | Homer Family Cookbook`,
      description: (r.background ?? `${by}'s recipe in the Homer Family Cookbook.`).slice(0, 200),
      image: r.coverId ? `${origin}/api/v1/media/${encodeURIComponent(r.coverId)}` : null,
    } satisfies Preview;
  });

const withPreview = (html: Response, preview: Preview) =>
  new HTMLRewriter()
    .on("title", {
      element: (el) => {
        el.setInnerContent(preview.title);
      },
    })
    .on("head", {
      element: (el) => {
        const tags = [
          `<meta property="og:title" content="${escapeAttr(preview.title)}">`,
          `<meta property="og:description" content="${escapeAttr(preview.description)}">`,
          `<meta name="description" content="${escapeAttr(preview.description)}">`,
          preview.image ? `<meta property="og:image" content="${escapeAttr(preview.image)}">` : "",
          `<meta name="twitter:card" content="${preview.image ? "summary_large_image" : "summary"}">`,
        ];
        el.append(tags.join(""), { html: true });
      },
    })
    .transform(html);

export const serveWebApp = (request: Request) =>
  Effect.gen(function* () {
    const url = new URL(request.url);
    const index = yield* Effect.promise(() => env.ASSETS.fetch(new URL(`${WEB_BASE}/`, url.origin)));
    if (!index.ok) {
      return new Response("The web app isn't built. Run pnpm build:web.", { status: 503, headers: { "Content-Type": "text/plain" } });
    }
    const html = new Response(index.body, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
    });
    const recipe = /^\/preview\/recipe\/([^/]+)\/?$/.exec(url.pathname);
    if (recipe?.[1]) {
      const preview = yield* recipePreview(decodeURIComponent(recipe[1]), url.origin).pipe(Effect.orElseSucceed(() => null));
      if (preview) return withPreview(html, preview);
    }
    return html;
  });

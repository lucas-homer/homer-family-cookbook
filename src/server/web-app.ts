import { env } from "cloudflare:workers";
import { Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";

// The website is the Expo app's web build (apps/app). `pnpm build:web` puts its
// bundles in public/_expo and public/assets, which Cloudflare serves as static
// files, and its page in public/app/index.html. Every other path that isn't the
// API, /privacy or /.well-known is one of the app's routes, so it gets that
// page and the app's router takes it from there.
//
// Shared recipe links get a title and preview tags (Messages, Slack and the
// like don't run JavaScript), filled in from the database. Addresses from the
// old site redirect to the app's, so old bookmarks and texts keep working.

const APP_PAGE = "/app/";

/** Where an old site address lives in the app, or null if it's already an app address. */
export const legacyRedirect = (pathname: string): string | null => {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const exact: Record<string, string> = {
    "/login": "/sign-in",
    "/forgot-password": "/sign-in",
    "/profile": "/sign-in",
    "/recently-viewed": "/",
    "/categories": "/tags",
    "/recipes": "/",
    "/recipes/new": "/new-recipe",
    "/admin/categories": "/admin/tags",
    "/preview": "/",
  };
  if (exact[path]) return exact[path];
  let m: RegExpExecArray | null;
  if ((m = /^\/recipes\/([^/]+)\/edit$/.exec(path))) return `/edit-recipe/${m[1]}`;
  if ((m = /^\/recipes\/([^/]+)$/.exec(path))) return `/recipe/${m[1]}`;
  if ((m = /^\/categories\/([^/]+)$/.exec(path))) return `/tag/${m[1]}`;
  if (/^\/favorites\/[^/]+$/.test(path)) return "/favorites";
  // One leading slash only, so "/preview//evil.com" can't become an off-site "//evil.com".
  if ((m = /^\/preview(\/.*)$/.exec(path))) return "/" + m[1]!.replace(/^[/\\]+/, "");
  return null;
};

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

const JOIN_PREVIEW: Preview = {
  title: "You're invited | Homer Family Cookbook",
  description: "Join the Homer family's recipes: every family classic, with photos, notes and cook-along timers.",
  image: null,
};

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
    const moved = legacyRedirect(url.pathname);
    if (moved !== null) {
      return new Response(null, { status: 301, headers: { Location: moved + url.search } });
    }
    const index = yield* Effect.promise(() => env.ASSETS.fetch(new URL(APP_PAGE, url.origin)));
    if (!index.ok) {
      return new Response("The web app isn't built. Run pnpm build:web.", { status: 503, headers: { "Content-Type": "text/plain" } });
    }
    const headers: Record<string, string> = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" };
    // Invite and reset links carry a secret token in the address: never send it on as a referrer.
    const tokenPage = /^\/(join|reset-password)\//.test(url.pathname);
    if (tokenPage) headers["Referrer-Policy"] = "no-referrer";
    const html = new Response(index.body, { status: 200, headers });
    const recipe = /^\/recipe\/([^/]+)\/?$/.exec(url.pathname);
    if (recipe?.[1]) {
      const preview = yield* recipePreview(decodeURIComponent(recipe[1]), url.origin).pipe(Effect.orElseSucceed(() => null));
      if (preview) return withPreview(html, preview);
    }
    if (url.pathname.startsWith("/join/")) return withPreview(html, JOIN_PREVIEW);
    return html;
  });

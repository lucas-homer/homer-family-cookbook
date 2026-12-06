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
  /** The page's <title>. */
  readonly title: string;
  /** What link cards (Messages, Slack) show as the title: the recipe's name and its author. */
  readonly cardTitle: string;
  readonly description: string;
  readonly image: { readonly url: string; readonly width: number | null; readonly height: number | null; readonly alt: string };
}

const SITE_NAME = "Homer Family Cookbook";
/** The App Store app (Homer Cookbook), for Safari's "Open in the app" banner. */
export const APP_STORE_ID = "6840185203";

/** The card image for pages without a photo: the app icon on the cookbook's cream. */
const siteImage = (origin: string) => ({ url: `${origin}/og/cookbook.png`, width: 1200, height: 630, alt: SITE_NAME });

/**
 * A shared recipe's card title: its name and who added it ("Snowballs by June
 * Homer"). Messages shows only the title and the site on its link card, so the
 * author has to be in the title to show up there. Exported for tests.
 */
export const recipeCardTitle = (title: string, by: string): string => (by ? `${title} by ${by}` : title);

const recipePreview = (id: string, origin: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const rows = yield* sql<{
      title: string;
      firstName: string;
      lastName: string | null;
      background: string | null;
      coverId: string | null;
      coverWidth: number | null;
      coverHeight: number | null;
    }>`
      WITH cover AS (
        SELECT m.id, m.width, m.height FROM recipe_media m
        WHERE m.recipe_id = ${id} AND m.kind = 'photo' ORDER BY m.position, m.id LIMIT 1
      )
      SELECT r.title, u.first_name, u.last_name, r.background,
        (SELECT id FROM cover) AS cover_id, (SELECT width FROM cover) AS cover_width, (SELECT height FROM cover) AS cover_height
      FROM recipes r JOIN users u ON u.id = r.user_id WHERE r.id = ${id}`;
    const r = rows[0];
    if (!r) return null;
    const by = [r.firstName, r.lastName].filter(Boolean).join(" ").trim();
    const cardTitle = recipeCardTitle(r.title, by);
    const background = r.background?.trim();
    return {
      title: `${cardTitle} | ${SITE_NAME}`,
      cardTitle,
      description: (background || (by ? `${by}'s recipe in the ${SITE_NAME}.` : `A recipe in the ${SITE_NAME}.`)).slice(0, 200),
      image: r.coverId
        ? { url: `${origin}/api/v1/media/${encodeURIComponent(r.coverId)}`, width: r.coverWidth, height: r.coverHeight, alt: r.title }
        : siteImage(origin),
    } satisfies Preview;
  });

const joinPreview = (origin: string): Preview => ({
  title: `You're invited | ${SITE_NAME}`,
  cardTitle: "You're invited to the Homer Family Cookbook",
  description: "Join the Homer family's recipes: every family classic, with photos, notes and cook-along timers.",
  image: siteImage(origin),
});

const sitePreview = (origin: string): Preview => ({
  title: SITE_NAME,
  cardTitle: SITE_NAME,
  description: "The Homer family's recipes, with photos, notes and cook-along timers.",
  image: siteImage(origin),
});

/** The tags a page's <head> gets: link-card tags, and Safari's app banner. Exported for tests. */
export const headTags = (preview: Preview, pageUrl: URL, tokenPage: boolean): string => {
  // Token pages (invites, password resets) never put their address in the page:
  // the secret would end up in link-card caches.
  const url = tokenPage ? pageUrl.origin + "/" : pageUrl.origin + pageUrl.pathname;
  const meta = (attr: "property" | "name", key: string, value: string | number | null) =>
    value === null ? "" : `<meta ${attr}="${key}" content="${escapeAttr(String(value))}">`;
  return [
    meta("property", "og:site_name", SITE_NAME),
    meta("property", "og:type", "website"),
    meta("property", "og:url", url),
    meta("property", "og:title", preview.cardTitle),
    meta("property", "og:description", preview.description),
    meta("name", "description", preview.description),
    meta("property", "og:image", preview.image.url),
    meta("property", "og:image:width", preview.image.width),
    meta("property", "og:image:height", preview.image.height),
    meta("property", "og:image:alt", preview.image.alt),
    meta("name", "twitter:card", "summary_large_image"),
    // Safari on iPhone and iPad: "Open" when the app is installed, else a link to the App Store.
    // app-argument hands the app this page's address, so it opens the same screen.
    meta("name", "apple-itunes-app", `app-id=${APP_STORE_ID}, app-argument=${pageUrl.origin + pageUrl.pathname}`),
  ].join("");
};

const withPreview = (html: Response, preview: Preview, pageUrl: URL, tokenPage: boolean) =>
  new HTMLRewriter()
    .on("title", {
      element: (el) => {
        el.setInnerContent(preview.title);
      },
    })
    .on('meta[name="description"]', {
      element: (el) => {
        el.remove();
      },
    })
    .on("head", {
      element: (el) => {
        el.append(headTags(preview, pageUrl, tokenPage), { html: true });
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
      if (preview) return withPreview(html, preview, url, tokenPage);
    }
    if (url.pathname.startsWith("/join/")) return withPreview(html, joinPreview(url.origin), url, tokenPage);
    return withPreview(html, sitePreview(url.origin), url, tokenPage);
  });

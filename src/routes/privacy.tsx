import { createFileRoute } from "@tanstack/react-router";

// Privacy policy for the website and the iOS app (App Store Connect links here).
// Keep it true to what the code does: update it when data handling changes.
export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: [{ title: "Privacy | Homer Family Cookbook" }] }),
  component: Privacy,
});

const UPDATED = "November 30, 2026";

function Privacy() {
  return (
    <article className="max-w-prose pb-12 text-zinc-800">
      <h1 className="mb-2 text-3xl font-bold">Privacy</h1>
      <p className="mb-8 text-zinc-500">Last updated {UPDATED}</p>

      <p className="mb-6">
        The Homer Family Cookbook is a private, invite-only recipe collection for one family. This page covers the website
        at homerfamilycookbook.com and the Homer Cookbook app for iPhone and iPad. There are no ads, no analytics or
        tracking tools, and nothing is sold or shared with advertisers or data brokers.
      </p>

      <h2 className="mb-2 mt-8 text-2xl">What we keep</h2>
      <ul className="mb-6 list-disc pl-6">
        <li>Your account: name, email address, and your password (stored only as a one-way hash).</li>
        <li>What you add: recipes, notes, photos and videos.</li>
        <li>Your favorites and the recipes you recently viewed, so the app and site can show them to you.</li>
        <li>Sign-in sessions, so you stay signed in.</li>
        <li>Invites: the email address an invite was sent to, who sent it, and when it was used.</li>
        <li>Reports you make about a recipe (who reported it, why, and your note), and the people whose recipes you hid.</li>
      </ul>
      <p className="mb-6">
        Like most websites, our hosting provider briefly keeps request logs (such as IP address and the page asked for)
        to keep the site running and secure.
      </p>
      <p className="mb-6">
        Cook-along timers, the recipe you're cooking and your saved place in it stay on your device. Timer alerts are
        local notifications from your own phone; nothing is sent to us.
      </p>

      <h2 className="mb-2 mt-8 text-2xl">How it's used</h2>
      <p className="mb-6">
        Only to run the cookbook: to sign you in, show recipes, and send the emails you ask for (an invite or a
        password reset link). Recipes, notes and photos are part of the shared cookbook (recipes and their photos can be
        read without signing in). Your favorites and recently viewed are visible only to you.
      </p>

      <h2 className="mb-2 mt-8 text-2xl">Family rules</h2>
      <p className="mb-6">
        Keep it family-friendly. Nothing hurtful, explicit or spammy, and no one else's private information. Anything
        that breaks these rules is removed, and so are people who break them. Signed in, you can report a recipe from
        its More menu; the family admins get an email and act on it, and the person who added it isn't told who
        reported it. You can also hide someone's recipes so you don't see them; only you see the difference.
      </p>

      <h2 className="mb-2 mt-8 text-2xl">Where it's stored</h2>
      <p className="mb-6">
        Everything is stored with Cloudflare, which hosts the site, the database and photos, and sends our email. They
        process it only to provide that service.
      </p>

      <h2 className="mb-2 mt-8 text-2xl">Deleting your account</h2>
      <p className="mb-6">
        You can delete your account any time from the{" "}
        <a href="/sign-in" className="underline underline-offset-4">
          Account
        </a>{" "}
        screen, on the website or in the app. That removes your email, password, sessions, favorites and recently
        viewed right away. Recipes, notes and photos you added stay in the family cookbook under your name; ask a family
        admin if you'd like any of them removed.
      </p>

      <h2 className="mb-2 mt-8 text-2xl">Children</h2>
      <p className="mb-6">The cookbook isn't directed at children, and accounts are only made by invitation.</p>

      <h2 className="mb-2 mt-8 text-2xl">Questions</h2>
      <p className="mb-6">Ask the family admin who invited you. If this policy changes, we'll update this page.</p>
    </article>
  );
}

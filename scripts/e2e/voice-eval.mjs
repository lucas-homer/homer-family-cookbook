#!/usr/bin/env node
// Plays the Voice Recipe Lab's sample scripts through POST /api/v1/recipe-voice,
// one phrase at a time like the app, and prints the form each one ends with.
// For judging how well the model (src/server/ai.ts) fills the form.
//
//   node scripts/e2e/voice-eval.mjs            # local site (`HFC_REMOTE_AI=1 pnpm dev` on :5173), signs in as the E2E user
//   node scripts/e2e/voice-eval.mjs biscuits   # one script by name
//
// Uses the local test user's password from the macOS Keychain; it is never printed.
// Local only: the local Worker still calls the real Workers AI (billed, tiny).

import { execFileSync } from "node:child_process";

const API = process.env.HFC_LOCAL_API ?? "http://127.0.0.1:5173";
const EMAIL = "claude-e2e@homerfamilycookbook.test";

const SCRIPTS = {
  biscuits: [
    "It's Grandma's buttermilk biscuits.",
    "It's a bread, makes about a dozen,",
    "Actually, make that sixteen biscuits.",
    "She made these every Sunday before church.",
    "Next.",
    "Two cups flour, a tablespoon of baking powder,",
    "six tablespoons cold butter, cubed,",
    "and three quarters cup of buttermilk.",
    "Next.",
    "Heat the oven to four fifty and whisk the flour and baking powder.",
    "Next step.",
    "Cut in the butter until crumbly, then stir in the buttermilk.",
    "Next step.",
    "Pat it out, fold twice and cut. Bake about twelve minutes.",
    "That's it.",
  ],
  "pot-roast": [
    "okay so this is mom's sunday pot roast, um, it's a main dish",
    "feeds like six people, maybe eight if you've got sides",
    "she got it from her neighbor back in the seventies and kind of changed it a bunch over the years",
    "okay next",
    "you need a chuck roast, about three pounds",
    "salt and pepper, obviously",
    "two onions cut in big chunks and like a pound of carrots",
    "oh and a cup of beef broth and two tablespoons of flour for the gravy",
    "next",
    "so you salt the roast and brown it on all sides in the dutch oven, maybe ten minutes",
    "next step",
    "then throw in the onions and carrots and the broth, cover it, and it goes in the oven at three twenty five for three hours",
    "next step",
    "pull the meat out and whisk the flour into the juices to make the gravy",
    "that's it",
  ],
  "lemon-bars": [
    "lemon bars",
    "it's a dessert",
    "makes twenty four",
    "wait no, sixteen, it's a nine by nine pan",
    "next",
    "a cup of flour, half a cup of butter, a quarter cup of powdered sugar",
    "actually make that softened butter",
    "two eggs, a cup of sugar, and three tablespoons of lemon juice",
    "next",
    "press the crust into the pan and bake it twenty minutes at three fifty",
    "next step",
    "whisk the eggs, sugar and lemon juice and pour it over the hot crust, then bake another twenty to twenty five minutes",
    "go back to ingredients",
    "oh, add the zest of one lemon",
    "done",
  ],
  tags: [
    "Aunt Carol's cranberry bread",
    "it's a bread and a dessert, we make it for Christmas and Thanksgiving",
    "actually not a dessert, take that off",
    "it was in the newspaper back in the eighties, she cut it out and kept it in her recipe box",
    "and she always doubled it for the church bake sale",
    "done",
  ],
};

const password = execFileSync("security", ["find-generic-password", "-s", "hfc-e2e-local", "-a", EMAIL, "-w"], { encoding: "utf8" }).trim();
const signIn = await fetch(`${API}/api/v1/auth/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: EMAIL, password }) });
if (!signIn.ok) throw new Error(`Sign in failed: ${signIn.status}`);
const { token } = await signIn.json();

const names = process.argv[2] ? [process.argv[2]] : Object.keys(SCRIPTS);
for (const name of names) {
  let form = { title: "", tags: [], makes: "", story: "", ingredients: [], steps: [] };
  let section = "basics";
  console.log(`\n=== ${name}`);
  for (const phrase of SCRIPTS[name]) {
    const started = Date.now();
    const res = await fetch(`${API}/api/v1/recipe-voice`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ phrase, section, form }),
    });
    const body = await res.json();
    if (!res.ok) {
      console.log(`  “${phrase}” → ${res.status} ${JSON.stringify(body)}`);
      break;
    }
    form = body.form;
    section = body.section;
    console.log(`  “${phrase}” → ${section}${body.command ? ` [${body.command}]` : ""} · ${body.heard} · ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
  console.log(JSON.stringify(form, null, 2));
}
await fetch(`${API}/api/v1/auth/token`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });

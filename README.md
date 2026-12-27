# Shelf&Stir

A cocktail recipe site built around one question: **what can I make with the bottles I already have?**

Pick the ingredients on your shelf and Shelf&Stir shows which drinks you can make now, which are one or two ingredients away, and which single purchase would unlock the most new recipes.

**Live site:** https://decentkiwi.github.io/ShelfnStir/

## Features

- **Pantry matcher.** Ranks all recipes by how many ingredients you are missing and how hard those are to get (a lime is not the same as a bottle of Chartreuse). Understands equivalents, so bourbon or rye both satisfy "whiskey".
- **Best next buys.** Suggests the single ingredients that would complete the most drinks.
- **43 recipes**, each on its own crawlable page with ingredients, method, batch scaling, an oz / ml switch, smart substitutions, the right glass, background, and variations that link to related drinks.
- **60 ingredient pages**, one per bottle, juice, or mixer, listing every drink that uses it and what it is most often mixed with.
- **Search and filters** by spirit, style, flavor, and effort. Search ignores case and accents.
- **Bar Guide** covering which bottles to buy first and a glassware guide generated from the recipe data.
- **Optional accounts** to sync favorites and your shelf across devices, plus anonymous star ratings and signed-in comments with reporting and blocking.
- **Light and dark themes** that follow the device setting, with a manual switch.
- **No tracking.** No analytics, ads, or third-party scripts. Fonts and images are self-hosted.

## How it works

```
Postgres (Neon)  ──►  build.js  ──►  static HTML pages + data files  ──►  GitHub Pages / Cloudflare assets
       ▲
       └───────────  Cloudflare Worker (src/)  ◄──  /api/* requests from the site and the iOS app
```

- **Postgres is the source of truth for recipe content.** `db/schema.sql` defines the schema and `db/migrate.js` applies it and seeds content idempotently.
- **`build.js` is a small static-site generator.** It reads recipes from Postgres and writes one page per recipe (with schema.org `Recipe` structured data), one page per ingredient, the Bar Guide's glassware section, `data/recipes-data.js`, and `sitemap.xml`.
- **The front end is plain HTML, CSS, and JavaScript** with no framework and no bundler. Matching, search, and filter logic lives in `data/recipe-helpers.js`, which runs unchanged in the browser, in the Worker, and under the test runner.
- **The API is a Cloudflare Worker** (`src/`) that talks to Neon over its HTTP driver. It serves recipes and handles accounts, favorites, shelves, ratings, and comments.

> **Status:** the static site is live on GitHub Pages. The Worker API is complete and tested locally but not yet deployed, so accounts, ratings, and comments are inactive on the live site. On GitHub Pages the site runs in guest mode, keeping your shelf and favorites in the browser. GitHub asks that Pages sites not handle passwords, so once the Worker is deployed, set `fullSiteUrl` in `script.js` and Pages visitors get a link to sign in there.

## Project layout

| Path | What it is |
| --- | --- |
| `index.html`, `recipes.html`, `bar-guide.html` | Hand-written pages |
| `recipes/<id>/index.html` | Generated recipe pages (do not edit) |
| `ingredients/<slug>/index.html` | Generated ingredient pages (do not edit) |
| `script.js`, `styles.css` | Front-end behavior and styling |
| `theme.js` | Sets the light or dark theme before the page paints |
| `data/recipe-helpers.js` | Shared pure logic: matcher, search, filters, derived tags |
| `data/pantry-config.js` | Hand-written matcher configuration: presets, equivalents, cost tiers |
| `data/drink-plans.js`, `bar/` | The 3D bar: recipe steps, and the three.js scene |
| `assets/bar.js` | Bundled 3D bar (do not edit) |
| `data/glassware.js` | Glass descriptions and the per-recipe glass seed |
| `data/recipes-data.js` | Generated from Postgres (do not edit) |
| `db/` | Schema, migration, build-time queries, recipe notes seed |
| `src/` | Cloudflare Worker: routing, auth, rate limiting, API routes |
| `scripts/stage.js` | Copies an allowlist of public files into `.deploy/` |
| `test/` | Unit and data-integrity tests |
| `ios/` | SwiftUI companion app that uses the same API |

## Running it locally

Requirements: Node.js 20 or newer.

```bash
npm install
```

```bash
npm run dev       # site and API at http://localhost:8787
```

`npm run dev` runs the real API code against a temporary in-process Postgres ([PGlite](https://pglite.dev)), so you can create accounts and post comments without a database or any configuration. Everything resets when it stops.

### Working with the real database

Recipe content is built from Postgres (the project uses [Neon](https://neon.tech)). Create `.env.local` with your database connection string:

```
DATABASE_URL="postgresql://..."
DATABASE_URL_UNPOOLED="postgresql://..."
```

Then set up the database, build the site, and run the tests:

```bash
npm run migrate   # apply db/schema.sql and seed recipes
npm run build     # regenerate recipe pages, data, and sitemap from Postgres
npm test          # run the test suite
```

To run the API on Cloudflare's own local runtime, copy `.dev.vars.example` to `.dev.vars`, fill in the values, then:

```bash
npm run stage
npx wrangler dev
```

Current versions of Wrangler need Node.js 20 or newer.

## The 3D bar

Every recipe page has a 3D bar where you can make the drink: tap to pour the exact amount, or hold to free-pour and be scored on balance. Ingredient pages have a 3D bottle or fruit to spin, pour, or slice.

- `data/drink-plans.js` turns a recipe into steps and says what each ingredient looks like. It has no graphics code, so it is fully unit tested.
- `bar/` holds the [three.js](https://threejs.org) scene. Every model is built in code, so there are no 3D files or images to download. Glasses use real dimensions, and liquid levels come from the actual volume poured.
- `npm run build:bar` bundles it into `assets/bar.js`. Run it after changing anything in `bar/`.

If a browser has no WebGL, the 3D panel removes itself and the written recipe is unaffected.

## Tests

`npm test` runs Node's built-in test runner, and GitHub Actions runs it on every push to `main` and on pull requests. The suite covers:

- **Helpers** (`test/helpers.test.js`): ingredient scaling, oz to ml conversion, HTML escaping, derived flavor and effort tags, search, and filters.
- **Matcher** (`test/matcher.test.js`): equivalents, cost ranking, sort order, presets, and next-buy suggestions.
- **API** (`test/api.test.js`): the Worker end to end against an in-process Postgres: sign-up, sessions, password reset, favorites, ratings, comments, reporting, blocking, bans, and account deletion.
- **Content integrity** (`test/data.test.js`): every recipe has a valid glass, notes, and ingredients that can actually be selected, and no shaken drink is labeled "no shaker".

## Moderating comments

Three different signed-in people reporting a comment hides it until it is reviewed. Review from the terminal:

```bash
npm run moderate                      # reported and hidden comments
npm run moderate -- hide <comment>    # or: restore <comment>
npm run moderate -- ban <user>        # or: unban <user>
```

There is no admin page on purpose: only someone with the database connection string can moderate.

## Security

- Passwords are hashed with salted PBKDF2-SHA256 through Web Crypto. Sessions are signed JWTs in HttpOnly, SameSite cookies, and each request re-checks that the account still exists.
- No email is sent, so forgotten passwords are reset with a one-time recovery code shown at sign-up. Only its hash is stored. Changing or resetting a password signs out every other session.
- All SQL is parameterized. Request bodies are size-capped and validated, and write and sign-in endpoints are rate-limited per IP.
- State-changing requests from other origins are rejected. Private API responses are marked `no-store`.
- A strict Content Security Policy allows only same-origin scripts, styles, and images.
- Publishing uses an allowlist (`scripts/stage.js`), so source, database code, and configuration can never be published to the public site by accident. Secrets live in git-ignored `.env.local` and `.dev.vars` files.
- Accounts can be permanently deleted by their owner, which cascades to their favorites, shelf, and comments.

## Adding or editing a recipe

Recipe content lives in Postgres, so add or change the recipe there with SQL. Give it a glass in `data/glassware.js` notes in `db/recipe-notes.js`, and a technique in `data/drink-plans.js` for the 3D bar, then:

```bash
npm run build     # pull the new recipe into data/recipes-data.js
npm run migrate   # write its glass and notes into Postgres
npm run build     # regenerate the pages with everything in place
npm test
```

`npm run migrate` re-seeds recipes from `data/recipes-data.js`, so always run `npm run build` first after editing the database directly. Otherwise the migration writes the old values back.

The tests fail if a recipe is missing a glass, notes, or a 3D plan, or requires an ingredient nobody can select.

## Please drink responsibly

Shelf&Stir is intended for adults of legal drinking age. See the site's [responsible drinking](https://decentkiwi.github.io/ShelfnStir/responsible-drinking.html) page.

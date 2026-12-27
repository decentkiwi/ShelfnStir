import { db } from "../db.js";
import { json, jsonError, PUBLIC_CACHE } from "../respond.js";
import recipeHelpers from "../../data/recipe-helpers.js";
import glassware from "../../data/glassware.js";

const { buildRecipes } = recipeHelpers;
const { glassByKey } = glassware;

// Same shape as db/fetch-recipes.js, but that one runs at build time with
// the `pg` client; this runs on the Worker with Neon's HTTP driver, so the
// query is duplicated rather than shared across two different client APIs.
async function fetchAllBlueprints(sql) {
  const rows = await sql`
    select
      r.id, r.name, r.type, r.summary, r.time_minutes, r.strength, r.image_path, r.glass, r.about, r.variations,
      coalesce((select array_agg(tag) from recipe_tags t where t.recipe_id = r.id), '{}') as tags,
      coalesce((select array_agg(display_text order by position) from recipe_ingredients i where i.recipe_id = r.id), '{}') as ingredients,
      coalesce((select array_agg(instruction order by position) from recipe_method_steps m where m.recipe_id = r.id), '{}') as method,
      coalesce((select array_agg(ingredient_id) from recipe_required_ingredients req where req.recipe_id = r.id), '{}') as required
    from recipes r
    order by r.name
  `;
  return rows.map((row) => [
    row.id,
    row.name,
    row.type,
    row.tags,
    `${row.time_minutes} min`,
    row.strength,
    row.image_path,
    row.summary,
    row.ingredients,
    row.required,
    row.method,
    row.glass,
    row.about,
    row.variations,
  ]);
}

export async function listRecipes(request, env) {
  const sql = db(env);
  const recipes = buildRecipes(await fetchAllBlueprints(sql));
  return json({
    recipes: recipes.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      summary: r.summary,
      time: r.time,
      strength: r.strength,
      image: r.image,
      glass: r.glass,
      tags: r.tags,
      flavorTags: r.flavorTags,
      effortTags: r.effortTags,
      required: r.required,
    })),
  }, { headers: PUBLIC_CACHE });
}

export async function getRecipe(request, env, ctx, params) {
  const sql = db(env);
  const recipes = buildRecipes(await fetchAllBlueprints(sql));
  const recipe = recipes.find((r) => r.id === params.recipeId);
  if (!recipe) return jsonError("Recipe not found", 404);
  // Clients other than the website (the iOS app) don't ship the glassware
  // guide, so send the name and reason along with the recipe.
  const glass = glassByKey[recipe.glass];
  const glassInfo = glass ? { name: glass.name, why: glass.why } : null;
  return json({ ...recipe, glassInfo }, { headers: PUBLIC_CACHE });
}

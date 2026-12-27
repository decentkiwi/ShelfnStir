// Writes recipe content into a database that already has db/schema.sql applied.
// `client` needs query(text, params): db/migrate.js passes a pg client, and
// the local test database (test/support/local-db.js) passes PGlite.

const { recipeBlueprints, ingredientGroups } = require("../data/recipes-data.js");
const { ingredientEquivalents } = require("../data/pantry-config.js");
const { glassByKey, recipeGlass } = require("../data/glassware.js");
const recipeNotes = require("./recipe-notes.js");

function categoryOf(ingredientGroups, name) {
  const group = ingredientGroups.find((g) => g.items.includes(name));
  return group ? group.key : null;
}

// Ingredients that only exist as a category alias (e.g. "whiskey", satisfied
// by selecting "bourbon" or "rye whiskey" via ingredientEquivalents) rather
// than as their own selectable pantry item.
function virtualIngredients(ingredientGroups, ingredientEquivalents) {
  const known = new Set(ingredientGroups.flatMap((g) => g.items));
  const virtual = new Map();
  for (const [source, targets] of Object.entries(ingredientEquivalents)) {
    for (const target of targets) {
      if (known.has(target) || virtual.has(target)) continue;
      const category = categoryOf(ingredientGroups, source);
      if (category) virtual.set(target, category);
    }
  }
  return virtual;
}

async function seedContent(client) {
  for (const group of ingredientGroups) {
    for (const name of group.items) {
      await client.query(
        `insert into ingredients (id, category, is_selectable) values ($1, $2, true)
         on conflict (id) do update set category = excluded.category, is_selectable = true`,
        [name, group.key],
      );
    }
  }

  const virtual = virtualIngredients(ingredientGroups, ingredientEquivalents);
  for (const [name, category] of virtual) {
    await client.query(
      `insert into ingredients (id, category, is_selectable) values ($1, $2, false)
       on conflict (id) do update set category = excluded.category, is_selectable = false`,
      [name, category],
    );
  }

  // Sanity check: every "required" ingredient referenced by a recipe must
  // exist in the canonical ingredients table (literal or virtual/alias),
  // otherwise the pantry matcher's foreign key insert below will fail loudly.
  const knownIngredients = new Set([...ingredientGroups.flatMap((group) => group.items), ...virtual.keys()]);

  console.log(`Seeding ${recipeBlueprints.length} recipes...`);
  for (const [id, name, type, tags, time, strength, image, summary, ingredientsList, required, method] of recipeBlueprints) {
    const timeMinutes = Number.parseInt(time, 10);

    const glass = recipeGlass[id];
    if (!glassByKey[glass]) {
      throw new Error(`Recipe "${id}" has no valid glass (got "${glass}"); add it to recipeGlass in data/glassware.js`);
    }

    const notes = recipeNotes[id];
    if (!notes || !notes.about || !Array.isArray(notes.variations)) {
      throw new Error(`Recipe "${id}" has no notes; add it to db/recipe-notes.js`);
    }

    await client.query(
      `insert into recipes (id, name, type, summary, time_minutes, strength, image_path, glass, about, variations)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (id) do update set
         name = excluded.name,
         type = excluded.type,
         summary = excluded.summary,
         time_minutes = excluded.time_minutes,
         strength = excluded.strength,
         image_path = excluded.image_path,
         glass = excluded.glass,
         about = excluded.about,
         variations = excluded.variations`,
      [id, name, type, summary, timeMinutes, strength, image, glass, notes.about, notes.variations],
    );

    await client.query("delete from recipe_tags where recipe_id = $1", [id]);
    for (const tag of tags) {
      await client.query("insert into recipe_tags (recipe_id, tag) values ($1, $2)", [id, tag]);
    }

    await client.query("delete from recipe_ingredients where recipe_id = $1", [id]);
    for (const [position, displayText] of ingredientsList.entries()) {
      await client.query(
        "insert into recipe_ingredients (recipe_id, position, display_text) values ($1, $2, $3)",
        [id, position, displayText],
      );
    }

    await client.query("delete from recipe_method_steps where recipe_id = $1", [id]);
    for (const [position, instruction] of method.entries()) {
      await client.query(
        "insert into recipe_method_steps (recipe_id, position, instruction) values ($1, $2, $3)",
        [id, position, instruction],
      );
    }

    await client.query("delete from recipe_required_ingredients where recipe_id = $1", [id]);
    for (const ingredientId of required) {
      if (!knownIngredients.has(ingredientId)) {
        throw new Error(`Recipe "${id}" requires unknown ingredient "${ingredientId}" (not in ingredientGroups)`);
      }
      await client.query(
        "insert into recipe_required_ingredients (recipe_id, ingredient_id) values ($1, $2)",
        [id, ingredientId],
      );
    }
  }
}

module.exports = { seedContent };

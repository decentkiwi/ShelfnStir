const test = require("node:test");
const assert = require("node:assert/strict");
const { recipeBlueprints, ingredientGroups } = require("../data/recipes-data.js");
const { buildRecipes } = require("../data/recipe-helpers.js");
const { techniques, garnishNames, lookOf, parseIngredient, planFor, blend, judgePours } = require("../data/drink-plans.js");

const recipes = buildRecipes(recipeBlueprints);
const byId = Object.fromEntries(recipes.map((recipe) => [recipe.id, recipe]));
const labels = (id) => planFor(byId[id]).steps.map((step) => step.label);

test("every recipe has a plan, and every plan a recipe", () => {
  recipes.forEach((recipe) => assert.ok(planFor(recipe), recipe.id));
  Object.keys(techniques).forEach((id) => assert.ok(byId[id], id));
});

test("every plan uses every ingredient exactly once", () => {
  recipes.forEach((recipe) => {
    const { steps } = planFor(recipe);
    const used = steps.filter((step) => step.item).map((step) => step.item.text);
    recipe.ingredients.map(parseIngredient).forEach((item) => {
      const expected = ["garnish", "salt-rim"].includes(item.action) ? 0 : 1;
      assert.equal(used.filter((text) => text === item.text).length, expected, `${recipe.id}: ${item.text}`);
      if (item.action === "garnish") assert.ok(steps.some((step) => step.kind === "garnish"), `${recipe.id}: ${item.text}`);
      if (item.action === "salt-rim") assert.ok(steps.some((step) => step.kind === "salt-rim"), recipe.id);
    });
  });
});

test("plans agree with the written method about shaking, stirring, and garnishes", () => {
  recipes.forEach((recipe) => {
    const method = recipe.method.join(" ").toLowerCase();
    const styles = planFor(recipe).steps.filter((step) => step.kind === "mix").map((step) => step.style);
    if (styles.includes("shake")) assert.match(method, /shake/, recipe.id);
    if (styles.includes("stir")) assert.match(method, /stir|lift/, recipe.id);
    if (/\bungarnished\b/.test(method)) assert.equal(techniques[recipe.id].garnish, undefined, recipe.id);
    (techniques[recipe.id].garnish || []).forEach((key) => assert.ok(garnishNames[key], key));
  });
});

test("steps read in the order a bartender would work", () => {
  assert.deepEqual(labels("negroni"), [
    "Pour 1 oz gin", "Pour 1 oz Campari", "Pour 1 oz sweet vermouth", "Add ice", "Stir",
    "Add a large cube to the glass", "Strain into the glass", "Add the orange peel",
  ]);
  assert.deepEqual(labels("dark-n-stormy"), [
    "Fill the glass with ice", "Pour 1/2 oz lime juice", "Top with ginger beer", "Pour 2 oz dark rum", "Add the lime wheel",
  ]);
  assert.deepEqual(labels("mojito").slice(0, 3), ["Add 8 mint leaves", "Pour 3/4 oz simple syrup", "Pour 3/4 oz lime juice"]);
  assert.equal(labels("sazerac")[0], "Rinse the glass with absinthe");
  assert.equal(labels("whiskey-sour").at(-1), "Add a dash of Angostura bitters");
});

test("every pantry ingredient has a 3D look", () => {
  ingredientGroups.flatMap((group) => group.items).forEach((name) => assert.ok(lookOf(name), name));
});

test("lookalike names get the right look", () => {
  assert.equal(lookOf("ginger beer").shape, "can");
  assert.equal(lookOf("gin").shape, "spirit");
  assert.equal(lookOf("ginger").shape, "ginger");
  assert.equal(lookOf("orange bitters").shape, "dropper");
  assert.equal(lookOf("orange juice").fruit, "orange");
  assert.equal(lookOf("cherry").shape, "cherry");
  assert.equal(lookOf("lime juice").fruit, "lime");
  assert.equal(lookOf("creme de violette").shape, "liqueur");
});

test("amounts are read in ounces", () => {
  assert.equal(parseIngredient("1 1/2 oz Campari").ounces, 1.5);
  assert.ok(Math.abs(parseIngredient("1 tsp simple syrup").ounces - 1 / 6) < 1e-9);
  assert.equal(parseIngredient("2 dashes Angostura bitters").ounces, 1 / 16);
  assert.equal(parseIngredient("Soda water").action, "top");
});

test("blending keeps a Negroni red and a Piña Colada creamy", () => {
  const mix = (id) => blend(byId[id].ingredients.map(parseIngredient).filter((item) => item.ounces).map((item) => ({ ounces: item.ounces, ...item.look })));
  const [r, g, b] = mix("negroni").color;
  assert.ok(r > 0.5 && g < 0.2 && b < 0.2);
  assert.ok(mix("pina-colada").cloud > 0.6);
  assert.ok(mix("martini").color.every((channel) => channel > 0.9));
});

test("free pours are judged against the recipe", () => {
  assert.equal(judgePours([]).score, 100);
  assert.equal(judgePours([{ name: "gin", target: 1, actual: 1.02 }]).note, "Every pour was spot on.");
  assert.deepEqual(judgePours([{ name: "gin", target: 1, actual: 1 }, { name: "Campari", target: 1, actual: 1.4 }]), {
    score: 80,
    note: "It's very heavy on Campari.",
  });
  assert.match(judgePours([{ name: "gin", target: 1, actual: 0.8 }]).note, /a little light on gin/);
});

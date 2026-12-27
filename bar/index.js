// Entry point, bundled to assets/bar.js by `npm run build:bar`.
import { startIngredient } from "./ingredient.js";
import { startMaking } from "./make.js";

const root = document.querySelector("[data-bar3d]");

function start() {
  const { recipeId } = document.body.dataset;
  if (!recipeId) return startIngredient(root, root.dataset.bar3d);
  const recipe = window.ShelfStirHelpers.buildRecipes(window.ShelfStirData.recipeBlueprints).find((item) => item.id === recipeId);
  return recipe ? startMaking(root, recipe) : false;
}

if (root) {
  try {
    if (!start()) root.remove();
  } catch (error) {
    // No WebGL: the written recipe is complete without this.
    console.warn("3D bar unavailable:", error.message);
    root.remove();
  }
}

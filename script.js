const scriptUrl = document.currentScript ? document.currentScript.src : location.href;
const { recipeBlueprints, ingredientGroups } = window.ShelfStirData;
const { presets } = window.ShelfStirPantryConfig;
const pantryConfig = window.ShelfStirPantryConfig;
const { escapeHtml, fold, formatIngredient, convertToMl, defaultUnit, buildRecipes, recipeMatchesQuery, recipeMatchesFilter, pantryMatches: rankPantryMatches, bestNextBuys } = window.ShelfStirHelpers;
const { glassByKey } = window.ShelfStirGlassware;

const recipes = buildRecipes(recipeBlueprints);

const storageKey = "shelf-and-stir-ingredients";
const favoriteKey = "shelf-and-stir-favorites";
const recentKey = "shelf-and-stir-recent";
const grid = document.querySelector("#recipe-grid");
const count = document.querySelector("#recipe-count");
const search = document.querySelector("#recipe-search");
const searchPanel = document.querySelector(".search-panel");
const clearSearch = document.querySelector("#clear-search");
const filters = [...document.querySelectorAll(".filter")];
const ingredientPicker = document.querySelector("#ingredient-picker");
const selectedCount = document.querySelector("#selected-count");
const ingredientSearch = document.querySelector("#ingredient-search");
const shoppingPanel = document.querySelector("#shopping-panel");
const matchResults = document.querySelector("#match-results");
const matchTabs = [...document.querySelectorAll(".match-tab")];
const presetButtons = [...document.querySelectorAll("[data-preset]")];
const clearPantry = document.querySelector("#clear-pantry");
const shoppingInsights = document.querySelector("#shopping-insights");
const collectionButtons = [...document.querySelectorAll("[data-collection-filter]")];
const dialogFavorite = document.querySelector("#dialog-favorite");
const batchButtons = [...document.querySelectorAll("[data-batch]")];
const unitButtons = [...document.querySelectorAll("[data-unit]")];
const unitKey = "shelf-and-stir-unit";

let activeFilter = "all";
let activeMatchTab = "ready";
let currentRecipeId = document.body.dataset.recipeId || "";
let currentBatchSize = 1;
let currentUnit = "oz";
const selectedIngredients = new Set();
const favoriteRecipes = new Set();
const recentRecipes = [];

const apiBase = new URL("api/", scriptUrl).href;
// GitHub Pages hosts only the static pages, and GitHub asks that Pages sites
// not handle passwords. Set this to the address of the full site (the
// Cloudflare deployment, ending in "/") once it is live, and Pages visitors
// get a "Sign in" link that opens the same page there.
const fullSiteUrl = "";
const isStaticHost = location.hostname.endsWith(".github.io");
const myRatingsKey = "shelf-and-stir-my-ratings";
const voterKey = "shelf-and-stir-voter";
let currentUser = null;
let authDialog = null;
let authMode = "login";
let accountDialog = null;
let shelfSyncTimer = null;
let fallbackVoterToken = "";

function recipePath(id) {
  return `recipes/${id}/`;
}

function loadSavedShelf() {
  selectedIngredients.clear();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
    saved.forEach((ingredient) => selectedIngredients.add(ingredient));
  } catch {
    // The matcher still works when browser storage is unavailable.
  }
}

function writeShelfLocal() {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...selectedIngredients]));
  } catch {
    // The matcher still works when browser storage is unavailable.
  }
}

function saveShelf() {
  writeShelfLocal();
  scheduleShelfSync();
}

function loadFavorites() {
  try {
    favoriteRecipes.clear();
    JSON.parse(localStorage.getItem(favoriteKey) || "[]").forEach((id) => favoriteRecipes.add(id));
  } catch {
    favoriteRecipes.clear();
  }
}

function saveFavorites() {
  try {
    localStorage.setItem(favoriteKey, JSON.stringify([...favoriteRecipes]));
  } catch {
    // Favorites are a local enhancement, not a hard dependency.
  }
}

function loadRecentRecipes() {
  try {
    recentRecipes.length = 0;
    const saved = JSON.parse(localStorage.getItem(recentKey) || "[]");
    saved.forEach((id) => {
      if (id && !recentRecipes.includes(id)) recentRecipes.push(id);
    });
  } catch {
    recentRecipes.length = 0;
  }
}

function saveRecentRecipes() {
  try {
    localStorage.setItem(recentKey, JSON.stringify(recentRecipes.slice(0, 6)));
  } catch {
    // Recent picks are a local enhancement, not a hard dependency.
  }
}

function renderRecipePreview(containerSelector, ids, emptyText) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  const uniqueIds = [...new Set(ids)].slice(0, 4);
  const items = uniqueIds
    .map((id) => recipes.find((recipe) => recipe.id === id))
    .filter(Boolean);

  if (!items.length) {
    container.innerHTML = `<p class="mini-empty">${escapeHtml(emptyText)}</p>`;
    return;
  }

  container.innerHTML = items
    .map(
      (recipe) => `
        <a class="mini-item" href="${recipePath(recipe.id)}">
          <strong>${escapeHtml(recipe.name)}</strong>
          <span>${escapeHtml(recipe.type)} · ${escapeHtml(recipe.time)}</span>
        </a>
      `,
    )
    .join("");
}

function renderSmartLists() {
  renderRecipePreview("#favorite-preview", [...favoriteRecipes], "Save a few favorites to build your regular rotation.");
  renderRecipePreview("#recent-recipes", recentRecipes, "Open a recipe and it will show up here.");
}

function recordRecentRecipe(id) {
  if (!id) return;
  const nextRecent = [id, ...recentRecipes.filter((entry) => entry !== id)].slice(0, 6);
  recentRecipes.splice(0, recentRecipes.length, ...nextRecent);
  saveRecentRecipes();
  renderSmartLists();
}

function toggleFavorite(id) {
  if (favoriteRecipes.has(id)) {
    favoriteRecipes.delete(id);
  } else {
    favoriteRecipes.add(id);
  }
  saveFavorites();
  syncFavorite(id, favoriteRecipes.has(id));
  renderRecipes();
  renderSmartLists();
  updateDialogFavorite();
}

function glassName(recipe) {
  return recipe.glass && glassByKey[recipe.glass] ? glassByKey[recipe.glass].name : "";
}

function visibleRecipes() {
  const query = search ? search.value : "";
  return recipes.filter((recipe) => recipeMatchesFilter(recipe, activeFilter, favoriteRecipes) && recipeMatchesQuery(recipe, query, glassName(recipe)));
}

function renderRecipes() {
  if (!grid || !count) return;
  const matches = visibleRecipes();
  count.textContent = `${matches.length} recipe${matches.length === 1 ? "" : "s"}`;

  if (!matches.length) {
    grid.innerHTML = `<p class="empty-state">No recipes match that search.</p>`;
    return;
  }

  grid.innerHTML = matches
    .map(
      (recipe) => `
      <article class="recipe-card">
        <div class="recipe-card-content">
          <div class="tag-row">
            ${displayRecipeTags(recipe)
              .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`)
              .join("")}
          </div>
          <h3><a href="${recipePath(recipe.id)}">${escapeHtml(recipe.name)}</a></h3>
          <p>${escapeHtml(recipe.summary)}</p>
          <div class="spec">
            <span>${escapeHtml(recipe.type)}</span>
            <span>${escapeHtml(recipe.time)}</span>
            <span>${escapeHtml(recipe.strength)}</span>
            ${glassName(recipe) ? `<span>${escapeHtml(glassName(recipe))}</span>` : ""}
          </div>
          <div class="card-actions">
            <a href="${recipePath(recipe.id)}">View recipe</a>
            <button class="favorite-button ${favoriteRecipes.has(recipe.id) ? "saved" : ""}" type="button" data-favorite="${recipe.id}">
              ${favoriteRecipes.has(recipe.id) ? "Saved" : "Save"}
            </button>
          </div>
        </div>
      </article>
    `,
    )
    .join("");
}

function displayRecipeTags(recipe) {
  const spiritTags = ["gin", "vodka", "whiskey", "tequila", "mezcal", "rum", "amaro"];
  const formatTags = ["zero-proof", "tiki", "spritz", "sparkling", "stirred", "shaken"];
  const flavorTags = ["citrus", "bitter", "smoky", "herbal", "creamy", "refreshing", "boozy"];
  const tags = [
    recipe.tags.find((tag) => spiritTags.includes(tag)),
    recipe.tags.find((tag) => formatTags.includes(tag)),
    recipe.flavorTags.find((tag) => flavorTags.includes(tag)) || recipe.tags.find((tag) => flavorTags.includes(tag)),
  ];
  return [...new Set(tags.filter(Boolean))]
    .slice(0, 2)
    .map(formatDisplayTag);
}

function formatDisplayTag(tag) {
  const labels = {
    "zero-proof": "Zero proof",
    spritz: "Spritz",
    sparkling: "Bubbly",
    stirred: "Stirred",
    shaken: "Shaken",
    citrus: "Bright",
    refreshing: "Fresh",
    boozy: "Spirit-forward",
    tiki: "Tiki",
    amaro: "Amaro",
  };
  return labels[tag] || tag.charAt(0).toUpperCase() + tag.slice(1);
}

function pantryMatches() {
  return rankPantryMatches(recipes, selectedIngredients, pantryConfig);
}

function groupCountText(group) {
  const selected = group.items.filter((item) => selectedIngredients.has(item)).length;
  return selected ? `${selected} selected` : "";
}

function renderIngredientPicker() {
  if (!ingredientPicker) return;
  const query = fold(ingredientSearch ? ingredientSearch.value.trim() : "");
  const visibleGroups = ingredientGroups
    .map((group) => ({ ...group, visible: group.items.filter((item) => fold(item).includes(query)) }))
    .filter((group) => group.visible.length);

  if (!visibleGroups.length) {
    ingredientPicker.innerHTML = `<p class="shelf-empty">No ingredient matches that search.</p>`;
    return;
  }

  ingredientPicker.innerHTML = visibleGroups
    .map(
      (group) => `
      <fieldset class="shelf-group">
        <legend>${escapeHtml(group.title)}<span class="shelf-group-count" data-group-count="${escapeHtml(group.key)}">${groupCountText(group)}</span></legend>
        <div class="ingredient-options">
          ${group.visible
            .map(
              (item) => `
              <label class="ingredient-option">
                <input type="checkbox" value="${escapeHtml(item)}" ${selectedIngredients.has(item) ? "checked" : ""}>
                <span>${escapeHtml(item)}</span>
              </label>
            `,
            )
            .join("")}
        </div>
      </fieldset>
    `,
    )
    .join("");
}

function updateGroupCounts() {
  ingredientGroups.forEach((group) => {
    const el = ingredientPicker.querySelector(`[data-group-count="${group.key}"]`);
    if (el) el.textContent = groupCountText(group);
  });
}

function matchRowHtml(recipe) {
  const detail = recipe.missing.length
    ? `Add ${recipe.missing.map((ingredient) => `<strong>${escapeHtml(ingredient)}</strong>`).join(" and ")}`
    : `${escapeHtml(recipe.type)} · ${escapeHtml(recipe.time)}`;
  return `
    <a class="match-row" href="${recipePath(recipe.id)}">
      <span class="match-name">${escapeHtml(recipe.name)}</span>
      <span class="match-detail">${detail}</span>
      <span class="match-arrow" aria-hidden="true">&rarr;</span>
    </a>
  `;
}

function renderMatches() {
  if (!matchResults || !selectedCount) return;
  const matches = pantryMatches();
  const ready = matches.filter((recipe) => recipe.missing.length === 0);
  const near = matches.filter((recipe) => recipe.missing.length > 0);
  const activeMatches = activeMatchTab === "ready" ? ready : near;
  const hasShelf = selectedIngredients.size > 0;

  selectedCount.textContent = hasShelf ? `${selectedIngredients.size} on your shelf` : "Nothing selected yet";
  if (clearPantry) clearPantry.hidden = !hasShelf;
  matchTabs.forEach((tab) => {
    const isActive = tab.dataset.matchTab === activeMatchTab;
    const label = tab.dataset.matchTab === "ready" ? "Ready now" : "1 or 2 away";
    const total = tab.dataset.matchTab === "ready" ? ready.length : near.length;
    tab.innerHTML = hasShelf ? `${label}<span class="match-tab-count">${total}</span>` : label;
    tab.classList.toggle("active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
  });

  const jump = document.querySelector("#match-jump");
  if (jump) {
    jump.hidden = !hasShelf;
    jump.innerHTML = `<span>${ready.length} ready now, ${near.length} close</span><span aria-hidden="true">See drinks &darr;</span>`;
  }

  renderShoppingInsights(matches);

  if (!hasShelf) {
    matchResults.innerHTML = `<p class="empty-state compact">Tick a few ingredients, or use a quick start shelf, to see what you can make.</p>`;
    return;
  }

  if (!activeMatches.length) {
    matchResults.innerHTML = `<p class="empty-state compact">${activeMatchTab === "ready" ? "Nothing is fully ready yet. Check the drinks that are 1 or 2 ingredients away." : "No close matches yet. Add a spirit, some citrus, or a sweetener."}</p>`;
    return;
  }

  matchResults.innerHTML = activeMatches.map(matchRowHtml).join("");
}

function renderShoppingInsights(matches = pantryMatches()) {
  if (!shoppingInsights || !shoppingPanel) return;
  const ranked = selectedIngredients.size ? bestNextBuys(matches, selectedIngredients, pantryConfig) : [];
  shoppingPanel.hidden = !ranked.length;
  shoppingInsights.innerHTML = ranked
    .map(
      (item) => `
      <button type="button" data-add-ingredient="${escapeHtml(item.ingredient)}" title="Add ${escapeHtml(item.ingredient)} to your shelf">
        + ${escapeHtml(item.ingredient)}<span>unlocks ${item.names.length}</span>
      </button>
    `,
    )
    .join("");
}

function renderPantry() {
  renderIngredientPicker();
  renderMatches();
}

function renderDialogIngredients(recipe) {
  const ingredientList = document.querySelector("#dialog-ingredients");
  if (!ingredientList) return;
  ingredientList.innerHTML = recipe.ingredients
    .map((ingredient) => `<li>${escapeHtml(formatIngredient(ingredient, currentBatchSize, currentUnit))}</li>`)
    .join("");
}

function updateDialogFavorite() {
  if (!dialogFavorite || !currentRecipeId) return;
  const saved = favoriteRecipes.has(currentRecipeId);
  dialogFavorite.textContent = saved ? "Saved favorite" : "Save favorite";
  dialogFavorite.classList.toggle("saved", saved);
}

function updateBatchButtons() {
  batchButtons.forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.batch) === currentBatchSize);
  });
}

// Recipes are written in ounces. The first visit picks a unit from the
// browser's locale; after that the visitor's own choice is remembered.
function loadUnit() {
  try {
    const saved = localStorage.getItem(unitKey);
    if (saved === "oz" || saved === "ml") return saved;
  } catch {
    // Fall through to the locale default.
  }
  return defaultUnit(navigator.language);
}

function applyUnit(recipe) {
  renderDialogIngredients(recipe);
  // Amounts inside the method and variations text are marked up by build.js.
  document.querySelectorAll("[data-measure]").forEach((span) => {
    span.textContent = currentUnit === "ml" ? convertToMl(span.dataset.measure) : span.dataset.measure;
  });
  unitButtons.forEach((button) => {
    const isActive = button.dataset.unit === currentUnit;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

function initRecipeDetailPage() {
  if (!currentRecipeId) return;
  const recipe = recipes.find((item) => item.id === currentRecipeId);
  if (!recipe) return;
  currentUnit = loadUnit();
  applyUnit(recipe);
  recordRecentRecipe(currentRecipeId);
  updateDialogFavorite();
  updateBatchButtons();
}

filters.forEach((button) => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter;
    filters.forEach((filter) => filter.classList.toggle("active", filter === button));
    renderRecipes();
  });
});

document.addEventListener("click", (event) => {
  const favoriteButton = event.target.closest("[data-favorite]");
  if (favoriteButton) {
    toggleFavorite(favoriteButton.dataset.favorite);
  }
});

if (ingredientPicker) {
  ingredientPicker.addEventListener("change", (event) => {
    if (!event.target.matches('input[type="checkbox"]')) return;
    if (event.target.checked) {
      selectedIngredients.add(event.target.value);
    } else {
      selectedIngredients.delete(event.target.value);
    }
    saveShelf();
    updateGroupCounts();
    renderMatches();
  });
}

if (ingredientSearch) ingredientSearch.addEventListener("input", renderIngredientPicker);

matchTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    activeMatchTab = tab.dataset.matchTab;
    renderMatches();
  });
});

presetButtons.forEach((button) => {
  button.addEventListener("click", () => {
    selectedIngredients.clear();
    presets[button.dataset.preset].forEach((ingredient) => selectedIngredients.add(ingredient));
    if (ingredientSearch) ingredientSearch.value = "";
    activeMatchTab = "ready";
    saveShelf();
    renderPantry();
  });
});

collectionButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.collectionFilter;
    filters.forEach((filter) => filter.classList.toggle("active", filter.dataset.filter === activeFilter));
    renderRecipes();
    document.querySelector("#recipe-grid")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

if (dialogFavorite) {
  dialogFavorite.addEventListener("click", () => {
    if (currentRecipeId) toggleFavorite(currentRecipeId);
  });
}

batchButtons.forEach((button) => {
  button.addEventListener("click", () => {
    currentBatchSize = Number(button.dataset.batch);
    const recipe = recipes.find((item) => item.id === currentRecipeId);
    if (recipe) renderDialogIngredients(recipe);
    updateBatchButtons();
  });
});

unitButtons.forEach((button) => {
  button.addEventListener("click", () => {
    currentUnit = button.dataset.unit;
    try {
      localStorage.setItem(unitKey, currentUnit);
    } catch {
      // The choice still applies to this page view.
    }
    const recipe = recipes.find((item) => item.id === currentRecipeId);
    if (recipe) applyUnit(recipe);
  });
});

if (shoppingInsights) {
  shoppingInsights.addEventListener("click", (event) => {
    const button = event.target.closest("[data-add-ingredient]");
    if (!button) return;
    selectedIngredients.add(button.dataset.addIngredient);
    saveShelf();
    renderPantry();
  });
}

if (search) search.addEventListener("input", renderRecipes);
if (searchPanel) searchPanel.addEventListener("submit", (event) => event.preventDefault());
if (clearSearch) clearSearch.addEventListener("click", () => window.setTimeout(renderRecipes, 0));

const clearSelectedShelf = () => {
  selectedIngredients.clear();
  saveShelf();
  renderPantry();
};

if (clearPantry) {
  clearPantry.addEventListener("click", clearSelectedShelf);
}

// ---------------------------------------------------------------------------
// Optional accounts, ratings, and comments.
// These depend on the Worker API (/api/*), which only exists on the Cloudflare
// deployment. On hosts without it (e.g. GitHub Pages) initAccount() detects
// that and the site stays in its guest-only, localStorage-backed mode.
// ---------------------------------------------------------------------------

async function api(path, options = {}) {
  const headers = options.body ? { "Content-Type": "application/json" } : {};
  const response = await fetch(apiBase + path, { ...options, headers });
  // A host without the Worker answers /api/* with an HTML 404, not JSON.
  if (!(response.headers.get("content-type") || "").includes("application/json")) {
    throw new Error("API unavailable");
  }
  return { ok: response.ok, status: response.status, data: await response.json() };
}

const selectableIngredients = new Set(ingredientGroups.flatMap((group) => group.items));

function refreshAfterAccountChange() {
  renderRecipes();
  renderSmartLists();
  renderPantry();
  updateDialogFavorite();
}

function syncFavorite(id, saved) {
  if (!currentUser) return;
  api(`favorites/${encodeURIComponent(id)}`, { method: saved ? "PUT" : "DELETE" }).catch(() => {});
}

function scheduleShelfSync() {
  if (!currentUser) return;
  clearTimeout(shelfSyncTimer);
  shelfSyncTimer = setTimeout(() => {
    api("shelf", { method: "PUT", body: JSON.stringify({ ingredientIds: [...selectedIngredients] }) }).catch(() => {});
  }, 600);
}

// Returning session: the server is the source of truth.
async function pullServerState() {
  const [favorites, shelf] = await Promise.all([api("favorites"), api("shelf")]);
  if (favorites.ok) {
    favoriteRecipes.clear();
    favorites.data.recipeIds.forEach((id) => favoriteRecipes.add(id));
    saveFavorites();
  }
  if (shelf.ok) {
    selectedIngredients.clear();
    shelf.data.ingredientIds.forEach((id) => selectedIngredients.add(id));
    writeShelfLocal();
  }
  refreshAfterAccountChange();
}

// Moment of sign-in/sign-up: fold whatever the visitor built as a guest into
// their account (union), so nothing they saved before signing in is lost.
async function mergeLocalIntoServer() {
  const [favorites, shelf] = await Promise.all([api("favorites"), api("shelf")]);

  if (favorites.ok) {
    const onServer = new Set(favorites.data.recipeIds);
    const missing = [...favoriteRecipes].filter((id) => !onServer.has(id));
    await Promise.all(missing.map((id) => api(`favorites/${encodeURIComponent(id)}`, { method: "PUT" }).catch(() => {})));
    onServer.forEach((id) => favoriteRecipes.add(id));
    saveFavorites();
  }

  if (shelf.ok) {
    const merged = new Set([...shelf.data.ingredientIds, ...selectedIngredients].filter((id) => selectableIngredients.has(id)));
    const changed = merged.size !== shelf.data.ingredientIds.length;
    selectedIngredients.clear();
    merged.forEach((id) => selectedIngredients.add(id));
    writeShelfLocal();
    if (changed) {
      await api("shelf", { method: "PUT", body: JSON.stringify({ ingredientIds: [...merged] }) }).catch(() => {});
    }
  }
}

function accountControl() {
  const nav = document.querySelector(".site-header nav");
  if (!nav) return null;
  let control = nav.querySelector(".account-control");
  if (!control) {
    control = document.createElement("span");
    control.className = "account-control";
    nav.append(control);
  }
  return control;
}

function renderAccountControls() {
  const control = accountControl();
  if (!control) return;
  control.innerHTML = currentUser
    ? `<button type="button" class="account-name" data-account-action="account" aria-label="Account settings for ${escapeHtml(currentUser.displayName)}">${escapeHtml(currentUser.displayName)}</button>`
    : `<button type="button" data-account-action="login">Sign in</button>`;
}

function renderFullSiteLink() {
  const control = fullSiteUrl ? accountControl() : null;
  if (!control) return;
  const page = location.pathname.split("/").slice(2).join("/");
  control.innerHTML = `<a class="account-link" href="${escapeHtml(new URL(page, fullSiteUrl).href)}">Sign in</a>`;
}

// Legal pages sit at the site root; recipe pages are two levels deep.
function legalPath(page) {
  return location.pathname.includes("/recipes/") ? `../../${page}` : page;
}

// All account dialogs share one shell: a close button, and closing when the
// backdrop is clicked.
function createDialog(titleId, title, content) {
  const dialog = document.createElement("dialog");
  dialog.className = "auth-dialog";
  dialog.setAttribute("aria-labelledby", titleId);
  dialog.innerHTML = `
    <div class="auth-form">
      <div class="dialog-head">
        <h2 id="${titleId}">${title}</h2>
        <button type="button" class="auth-close" aria-label="Close">&times;</button>
      </div>
      ${content}
    </div>
  `;
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.querySelector(".auth-close").addEventListener("click", () => dialog.close());
  document.body.append(dialog);
  return dialog;
}

// Sends a form to the API and shows any problem in its .auth-error line.
// Returns the response data, or null if it failed.
async function submitForm(form, path, method, payload) {
  const errorEl = form.querySelector(".auth-error");
  const submit = form.querySelector('button[type="submit"]');
  errorEl.textContent = "";
  submit.disabled = true;
  try {
    const result = await api(path, { method, body: JSON.stringify(payload) });
    if (result.ok) return result.data;
    errorEl.textContent = result.data.error || "Something went wrong. Please try again.";
  } catch {
    errorEl.textContent = "Could not reach the server. Please try again.";
  } finally {
    submit.disabled = false;
  }
  return null;
}

const authModes = {
  login: {
    title: "Sign in",
    note: "Accounts are optional. Sign in to sync your favorites and shelf across devices and to leave comments.",
    submit: "Sign in",
    path: "auth/login",
  },
  signup: {
    title: "Create an account",
    note: "Sync your favorites and shelf across devices, and leave comments.",
    submit: "Create account",
    path: "auth/signup",
  },
  recover: {
    title: "Reset your password",
    note: "Enter the recovery code you saved when you created your account. We don't send email, so the code is the only way to reset a forgotten password.",
    submit: "Set new password",
    path: "auth/recover",
  },
};

function setAuthMode(mode) {
  authMode = mode;
  const config = authModes[mode];
  authDialog.querySelector("#auth-title").textContent = config.title;
  authDialog.querySelector(".auth-note").textContent = config.note;
  authDialog.querySelector(".auth-submit").textContent = config.submit;
  authDialog.querySelector(".auth-password-label").textContent = mode === "recover" ? "New password" : "Password";
  authDialog.querySelectorAll("[data-modes]").forEach((el) => {
    el.hidden = !el.dataset.modes.split(" ").includes(mode);
  });
  authDialog.querySelector('input[name="password"]').autocomplete = mode === "login" ? "current-password" : "new-password";
  authDialog.querySelector(".auth-error").textContent = "";
}

function ensureAuthDialog() {
  if (authDialog) return authDialog;
  authDialog = createDialog(
    "auth-title",
    "Sign in",
    `<p class="auth-note"></p>
    <form class="auth-fields" novalidate>
      <label data-modes="signup">Display name (shown with your comments)
        <input name="displayName" maxlength="40" autocomplete="nickname">
      </label>
      <label>Email
        <input name="email" type="email" autocomplete="email" autofocus>
      </label>
      <label data-modes="recover">Recovery code
        <input name="recoveryCode" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX">
      </label>
      <label><span class="auth-password-label">Password</span>
        <input name="password" type="password" minlength="8" maxlength="128">
      </label>
      <p class="auth-hint" data-modes="signup recover">Use at least 8 characters.</p>
      <label class="auth-consent" data-modes="signup">
        <input name="agree" type="checkbox">
        <span>I'm of legal drinking age (and at least 18), and I agree to the <a href="${legalPath("terms.html")}" target="_blank" rel="noopener">Terms of Use</a> and <a href="${legalPath("privacy.html")}" target="_blank" rel="noopener">Privacy Policy</a>.</span>
      </label>
      <p class="auth-error" role="alert"></p>
      <button type="submit" class="auth-submit">Sign in</button>
    </form>
    <div class="auth-links">
      <button type="button" class="auth-switch" data-modes="login" data-auth-mode="signup">Create an account</button>
      <button type="button" class="auth-switch" data-modes="login" data-auth-mode="recover">Forgot your password?</button>
      <button type="button" class="auth-switch" data-modes="signup recover" data-auth-mode="login">Back to sign in</button>
    </div>`,
  );
  authDialog.addEventListener("click", (event) => {
    const link = event.target.closest("[data-auth-mode]");
    if (link) setAuthMode(link.dataset.authMode);
  });
  authDialog.querySelector("form").addEventListener("submit", submitAuth);
  return authDialog;
}

function openAuthDialog(mode) {
  ensureAuthDialog();
  setAuthMode(mode);
  authDialog.showModal();
}

async function submitAuth(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = new FormData(form);
  const payload = { email: fields.get("email") };
  if (authMode === "recover") {
    payload.recoveryCode = fields.get("recoveryCode");
    payload.newPassword = fields.get("password");
  } else {
    payload.password = fields.get("password");
  }
  if (authMode === "signup") {
    payload.displayName = fields.get("displayName");
    if (!fields.get("agree")) {
      form.querySelector(".auth-error").textContent = "Please confirm your age and agree to the Terms and Privacy Policy to create an account.";
      return;
    }
  }

  const data = await submitForm(form, authModes[authMode].path, "POST", payload);
  if (!data) return;
  const { recoveryCode, ...user } = data;
  currentUser = user;
  form.reset();
  authDialog.close();
  renderAccountControls();
  if (recoveryCode) showRecoveryCode(recoveryCode);
  await mergeLocalIntoServer().catch(() => {});
  refreshAfterAccountChange();
  renderCommentForm();
  refreshComments();
}

// The code is only ever available at this moment, so the dialog can't be
// dismissed by accident: no close button, no backdrop click, no Escape.
function showRecoveryCode(code) {
  const dialog = document.createElement("dialog");
  dialog.className = "auth-dialog";
  dialog.setAttribute("aria-labelledby", "recovery-title");
  dialog.innerHTML = `
    <div class="auth-form">
      <h2 id="recovery-title">Save your recovery code</h2>
      <p class="auth-note">If you forget your password, this code is the only way back into your account. We can't show it again. Keep it in a password manager or write it down.</p>
      <output class="recovery-code">${escapeHtml(code)}</output>
      <button type="button" class="auth-switch recovery-copy">Copy code</button>
      <label class="auth-consent"><input type="checkbox"><span>I've saved my recovery code.</span></label>
      <button type="button" class="auth-submit" disabled>Done</button>
    </div>
  `;
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  dialog.querySelector(".recovery-copy").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    try {
      await navigator.clipboard.writeText(code);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select the code above to copy it";
    }
  });
  const done = dialog.querySelector(".auth-submit");
  dialog.querySelector("input").addEventListener("change", (event) => {
    done.disabled = !event.target.checked;
  });
  done.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

// Back to guest mode. The next person on a shared browser shouldn't inherit
// this account's data.
function becomeGuest() {
  currentUser = null;
  favoriteRecipes.clear();
  selectedIngredients.clear();
  saveFavorites();
  writeShelfLocal();
  if (accountDialog) accountDialog.close();
  renderAccountControls();
  refreshAfterAccountChange();
  renderCommentForm();
  refreshComments();
}

async function signOut() {
  try {
    await api("auth/logout", { method: "POST" });
  } catch {
    return;
  }
  becomeGuest();
}

const accountForms = {
  async password(form, fields) {
    const data = await submitForm(form, "me/password", "POST", {
      currentPassword: fields.get("currentPassword"),
      newPassword: fields.get("newPassword"),
    });
    if (!data) return;
    form.reset();
    form.querySelector(".auth-status").textContent = "Password changed. Other devices have been signed out.";
  },
  async recovery(form, fields) {
    const data = await submitForm(form, "me/recovery-code", "POST", { password: fields.get("password") });
    if (!data) return;
    form.reset();
    accountDialog.close();
    showRecoveryCode(data.recoveryCode);
  },
  async delete(form, fields) {
    if (!fields.get("confirm")) {
      form.querySelector(".auth-error").textContent = "Tick the box to confirm.";
      return;
    }
    const data = await submitForm(form, "me", "DELETE", { password: fields.get("password") });
    if (data) becomeGuest();
  },
};

function openAccountDialog() {
  if (accountDialog) accountDialog.remove();
  accountDialog = createDialog(
    "account-title",
    escapeHtml(currentUser.displayName),
    `<p class="auth-note">${escapeHtml(currentUser.email)}</p>
    <details class="account-section">
      <summary>Change password</summary>
      <form class="auth-fields" data-account-form="password" novalidate>
        <label>Current password <input name="currentPassword" type="password" autocomplete="current-password"></label>
        <label>New password <input name="newPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password"></label>
        <p class="auth-error" role="alert"></p>
        <p class="auth-status" role="status"></p>
        <button type="submit" class="auth-submit">Change password</button>
      </form>
    </details>
    <details class="account-section">
      <summary>Get a new recovery code</summary>
      <form class="auth-fields" data-account-form="recovery" novalidate>
        <p class="auth-note">Your old code stops working.</p>
        <label>Password <input name="password" type="password" autocomplete="current-password"></label>
        <p class="auth-error" role="alert"></p>
        <button type="submit" class="auth-submit">Get new code</button>
      </form>
    </details>
    <details class="account-section" id="blocked-section">
      <summary>Blocked people</summary>
      <ul class="blocked-list"></ul>
    </details>
    <details class="account-section">
      <summary>Delete account</summary>
      <form class="auth-fields" data-account-form="delete" novalidate>
        <p class="auth-note">This permanently deletes your account, favorites, shelf, and comments. It can't be undone.</p>
        <label>Password <input name="password" type="password" autocomplete="current-password"></label>
        <label class="auth-consent"><input name="confirm" type="checkbox"><span>Permanently delete my account.</span></label>
        <p class="auth-error" role="alert"></p>
        <button type="submit" class="auth-submit danger">Delete my account</button>
      </form>
    </details>
    <button type="button" class="auth-submit" data-account-action="logout">Sign out</button>`,
  );
  accountDialog.addEventListener("submit", (event) => {
    event.preventDefault();
    accountForms[event.target.dataset.accountForm](event.target, new FormData(event.target));
  });
  accountDialog.querySelector("#blocked-section").addEventListener("toggle", (event) => {
    if (event.target.open) refreshBlocked();
  });
  accountDialog.showModal();
}

async function refreshBlocked() {
  const list = accountDialog.querySelector(".blocked-list");
  try {
    const { data } = await api("blocks");
    list.innerHTML = data.blocks.length
      ? data.blocks.map((block) => `<li>${escapeHtml(block.displayName)} <button type="button" class="auth-switch" data-unblock="${block.id}">Unblock</button></li>`).join("")
      : "<li>You haven't blocked anyone.</li>";
  } catch {
    list.innerHTML = "<li>Could not load your blocked list.</li>";
  }
}

document.addEventListener("click", async (event) => {
  const unblock = event.target.closest("[data-unblock]");
  if (unblock) {
    await api(`blocks/${unblock.dataset.unblock}`, { method: "DELETE" }).catch(() => {});
    refreshBlocked();
    refreshComments();
    return;
  }
  const action = event.target.closest("[data-account-action]");
  if (!action) return;
  if (action.dataset.accountAction === "login") openAuthDialog("login");
  if (action.dataset.accountAction === "logout") signOut();
  if (action.dataset.accountAction === "account") openAccountDialog();
});

function randomToken() {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function getVoterToken() {
  try {
    const existing = localStorage.getItem(voterKey);
    if (existing) return existing;
    const created = randomToken();
    localStorage.setItem(voterKey, created);
    return created;
  } catch {
    fallbackVoterToken = fallbackVoterToken || randomToken();
    return fallbackVoterToken;
  }
}

function loadMyRatings() {
  try {
    return JSON.parse(localStorage.getItem(myRatingsKey) || "{}");
  } catch {
    return {};
  }
}

function saveMyRating(recipeId, rating) {
  try {
    localStorage.setItem(myRatingsKey, JSON.stringify({ ...loadMyRatings(), [recipeId]: rating }));
  } catch {
    // Remembering your own rating is a convenience, not a requirement.
  }
}

function ratingSummaryText({ average, count }) {
  if (!count) return "No ratings yet. Be the first to rate this drink.";
  return `${average.toFixed(1)} out of 5 from ${count} rating${count === 1 ? "" : "s"}`;
}

function renderMyRating() {
  const mine = loadMyRatings()[currentRecipeId] || 0;
  document.querySelectorAll("[data-rating]").forEach((star) => {
    const value = Number(star.dataset.rating);
    star.classList.toggle("active", value <= mine);
    star.setAttribute("aria-pressed", String(value === mine));
  });
}

async function refreshRatingSummary() {
  const summary = document.querySelector("#rating-summary");
  try {
    const result = await api(`recipes/${encodeURIComponent(currentRecipeId)}/ratings`);
    if (result.ok && summary) summary.textContent = ratingSummaryText(result.data);
  } catch {
    // Keep whatever summary is already on the page.
  }
}

async function submitRating(value) {
  const status = document.querySelector("#rating-status");
  try {
    const result = await api(`recipes/${encodeURIComponent(currentRecipeId)}/ratings`, {
      method: "POST",
      body: JSON.stringify({ rating: value, voterToken: getVoterToken() }),
    });
    if (!result.ok) {
      status.textContent = result.data.error || "Could not save your rating.";
      return;
    }
    saveMyRating(currentRecipeId, value);
    renderMyRating();
    status.textContent = "Thanks for rating!";
    await refreshRatingSummary();
  } catch {
    status.textContent = "Could not reach the server. Please try again.";
  }
}

document.addEventListener("click", (event) => {
  const star = event.target.closest("[data-rating]");
  if (star && currentRecipeId) submitRating(Number(star.dataset.rating));
});

function commentHtml(comment) {
  const date = new Date(comment.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  return `
    <li class="comment">
      <div class="comment-meta">
        <strong>${escapeHtml(comment.displayName)}</strong>
        <time datetime="${escapeHtml(comment.createdAt)}">${escapeHtml(date)}</time>
      </div>
      <p>${escapeHtml(comment.body)}</p>
      ${commentActionsHtml(comment)}
    </li>
  `;
}

function commentActionsHtml(comment) {
  if (!currentUser) return "";
  if (comment.mine) {
    return `<div class="comment-actions"><button type="button" data-comment-delete="${comment.id}">Delete</button></div>`;
  }
  return `
    <details class="comment-actions">
      <summary>Report or block</summary>
      <form class="report-form" data-comment-report="${comment.id}">
        <label>Reason
          <select name="reason">
            <option value="spam">Spam or advertising</option>
            <option value="abuse">Abusive or hateful</option>
            <option value="unsafe">Encourages unsafe drinking</option>
            <option value="personal-info">Shares personal information</option>
            <option value="other">Something else</option>
          </select>
        </label>
        <button type="submit">Report comment</button>
        <button type="button" data-comment-block="${comment.id}">Block ${escapeHtml(comment.displayName)}</button>
      </form>
      <p class="comment-status" role="status"></p>
    </details>
  `;
}

document.addEventListener("click", async (event) => {
  const remove = event.target.closest("[data-comment-delete]");
  const block = event.target.closest("[data-comment-block]");
  if (!remove && !block) return;
  const request = remove
    ? api(`comments/${remove.dataset.commentDelete}`, { method: "DELETE" })
    : api(`comments/${block.dataset.commentBlock}/block`, { method: "POST" });
  await request.catch(() => {});
  refreshComments();
});

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-comment-report]");
  if (!form) return;
  event.preventDefault();
  const status = form.parentElement.querySelector(".comment-status");
  try {
    const result = await api(`comments/${form.dataset.commentReport}/report`, {
      method: "POST",
      body: JSON.stringify({ reason: new FormData(form).get("reason") }),
    });
    status.textContent = result.ok ? "Thanks. We'll review this comment." : result.data.error;
  } catch {
    status.textContent = "Could not reach the server. Please try again.";
  }
});

function renderCommentForm() {
  const slot = document.querySelector("#comment-form-slot");
  if (!slot) return;
  if (!currentUser) {
    slot.innerHTML = `<p class="comment-signin"><button type="button" data-account-action="login">Sign in</button> to leave a comment.</p>`;
    return;
  }
  slot.innerHTML = `
    <form class="comment-form">
      <label for="comment-body">Comment as ${escapeHtml(currentUser.displayName)}</label>
      <textarea id="comment-body" name="body" rows="3" maxlength="2000"></textarea>
      <p class="comment-error" role="alert"></p>
      <button type="submit">Post comment</button>
    </form>
  `;
}

async function refreshComments() {
  const list = document.querySelector("#comment-list");
  if (!list) return;
  try {
    const result = await api(`recipes/${encodeURIComponent(currentRecipeId)}/comments`);
    if (!result.ok) return;
    list.innerHTML = result.data.comments.length
      ? result.data.comments.map(commentHtml).join("")
      : `<li class="comment-empty">No comments yet.</li>`;
  } catch {
    // Leave the list as it is.
  }
}

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!form.matches || !form.matches(".comment-form")) return;
  event.preventDefault();
  const errorEl = form.querySelector(".comment-error");
  const textarea = form.querySelector("textarea");
  const submit = form.querySelector('button[type="submit"]');

  errorEl.textContent = "";
  submit.disabled = true;
  try {
    const result = await api(`recipes/${encodeURIComponent(currentRecipeId)}/comments`, {
      method: "POST",
      body: JSON.stringify({ body: textarea.value }),
    });
    if (result.status === 401) {
      becomeGuest();
      return;
    }
    if (!result.ok) {
      errorEl.textContent = result.data.error || "Could not post your comment.";
      return;
    }
    textarea.value = "";
    await refreshComments();
  } catch {
    errorEl.textContent = "Could not reach the server. Please try again.";
  } finally {
    submit.disabled = false;
  }
});

function initCommunity() {
  const community = document.querySelector("#community");
  if (!community || !currentRecipeId) return;
  community.hidden = false;
  document.querySelector("#rating-input").hidden = false;
  document.querySelector("#comments").hidden = false;
  renderMyRating();
  refreshRatingSummary();
  renderCommentForm();
  refreshComments();
}

async function initAccount() {
  if (isStaticHost) {
    renderFullSiteLink();
    return;
  }
  try {
    const me = await api("me");
    currentUser = me.ok ? me.data : null;
  } catch {
    return;
  }
  renderAccountControls();
  if (currentUser) await pullServerState().catch(() => {});
  initCommunity();
}

loadSavedShelf();
loadFavorites();
loadRecentRecipes();
renderRecipes();
renderSmartLists();
renderPantry();
initRecipeDetailPage();
initAccount();

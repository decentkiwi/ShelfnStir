// Turns a recipe into the steps of the 3D "Make it yourself" bar, and says
// what each ingredient looks like. No rendering here, so it can be tested in
// Node; the scene itself lives in bar/.
(function (root, factory) {
  const plans = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = plans;
  } else {
    root.ShelfStirPlans = plans;
  }
})(typeof self !== "undefined" ? self : this, function () {
  // How each drink is made, following its written method.
  //   mix      shake | dry-shake (without ice, then with) | stir | build (in the glass)
  //   ice      what is in the serving glass: none | large | cubes | crushed
  //   order    ingredient positions, when it differs from the ingredient list
  //   after    positions added after straining (toppers and floats)
  //   iceLast  a build where the ice goes in after the liquid
  //   stir     a build that is stirred in the glass
  //   garnish  what goes on top
  const techniques = {
    "americano": { mix: "build", ice: "cubes", garnish: ["orange-wheel"] },
    "aperol-spritz": { mix: "build", ice: "cubes", stir: true, garnish: ["orange-wheel"] },
    "aviation": { mix: "shake", garnish: ["cherry"] },
    "bee-knees": { mix: "shake", garnish: ["lemon-peel"] },
    "bijou": { mix: "stir", garnish: ["lemon-peel"] },
    "boulevardier": { mix: "stir", ice: "large", garnish: ["orange-peel"] },
    "clover-club": { mix: "dry-shake" },
    "corpse-reviver-2": { mix: "shake" },
    "cosmopolitan": { mix: "shake", garnish: ["orange-peel"] },
    "daiquiri": { mix: "shake", garnish: ["lime-wheel"] },
    "dark-n-stormy": { mix: "build", ice: "cubes", order: [1, 2, 0], garnish: ["lime-wheel"] },
    "division-bell": { mix: "shake", garnish: ["grapefruit-peel"] },
    "eastside": { mix: "shake", order: [3, 4, 0, 1, 2] },
    "espresso-martini": { mix: "shake", garnish: ["coffee-beans"] },
    "french-75": { mix: "shake", after: [3], garnish: ["lemon-peel"] },
    "garden-spritz": { mix: "build", ice: "cubes", stir: true, garnish: ["mint"] },
    "garibaldi": { mix: "build", ice: "cubes", stir: true },
    "ginger-tea-collins": { mix: "shake", ice: "cubes", after: [4] },
    "jungle-bird": { mix: "shake", ice: "crushed", garnish: ["pineapple-leaves"] },
    "last-word": { mix: "shake", garnish: ["cherry"] },
    "mai-tai": { mix: "shake", ice: "crushed", garnish: ["mint", "lime-wheel"] },
    "manhattan": { mix: "stir", garnish: ["cherry"] },
    "margarita": { mix: "shake", ice: "cubes", garnish: ["lime-wheel"] },
    "martini": { mix: "stir", garnish: ["lemon-peel"] },
    "mojito": { mix: "build", ice: "cubes", order: [3, 2, 1, 0, 4], stir: true, garnish: ["mint"] },
    "moscow-mule": { mix: "build", ice: "cubes", stir: true, garnish: ["lime-wheel"] },
    "naked-and-famous": { mix: "shake" },
    "negroni": { mix: "stir", ice: "large", garnish: ["orange-peel"] },
    "no-groni": { mix: "build", ice: "cubes", garnish: ["orange-wheel"] },
    "oaxaca-old-fashioned": { mix: "stir", ice: "large", garnish: ["orange-peel"] },
    "old-fashioned": { mix: "build", ice: "large", iceLast: true, order: [1, 2, 0], stir: true, garnish: ["orange-peel"] },
    "painkiller": { mix: "shake", ice: "crushed", garnish: ["nutmeg"] },
    "paloma": { mix: "build", ice: "cubes", order: [0, 1, 3, 2], stir: true, garnish: ["grapefruit-wheel"] },
    "paper-plane": { mix: "shake" },
    "penicillin": { mix: "shake", ice: "cubes", after: [3] },
    "pina-colada": { mix: "shake", ice: "crushed", garnish: ["pineapple-wedge"] },
    "ramos-gin-fizz": { mix: "dry-shake", after: [7] },
    "remember-the-maine": { mix: "stir" },
    "sazerac": { mix: "stir", garnish: ["lemon-peel"] },
    "siesta": { mix: "shake", garnish: ["grapefruit-peel"] },
    "southside": { mix: "shake", garnish: ["mint"] },
    "vesper": { mix: "stir", garnish: ["lemon-peel"] },
    "whiskey-sour": { mix: "dry-shake", after: [4] },
  };

  const garnishNames = {
    "orange-wheel": "orange slice",
    "lime-wheel": "lime wheel",
    "grapefruit-wheel": "grapefruit slice",
    "orange-peel": "orange peel",
    "lemon-peel": "lemon peel",
    "grapefruit-peel": "grapefruit peel",
    "cherry": "cherry",
    "mint": "mint sprig",
    "coffee-beans": "coffee beans",
    "nutmeg": "grated nutmeg",
    "pineapple-wedge": "pineapple wedge",
    "pineapple-leaves": "pineapple leaves",
  };

  // [pattern, shape, light let through (red, green, blue), cloudiness, extras]
  // Colours are what a deep glass of the undiluted liquid lets through, so
  // mixing can multiply them the way real dyes combine.
  const CLEAR = [0.97, 0.98, 0.98];
  const looks = [
    [/orange flower water/, "dropper", CLEAR, 0],
    [/angostura/, "dropper", [0.35, 0.06, 0.02], 0],
    [/peychaud/, "dropper", [0.75, 0.05, 0.08], 0],
    [/bitters/, "dropper", [0.75, 0.32, 0.05], 0],
    [/egg/, "egg", [0.97, 0.95, 0.88], 0.55, { foam: 1 }],
    [/coconut/, "can", [0.99, 0.98, 0.95], 1],
    [/cream$/, "carton", [0.99, 0.97, 0.91], 1, { foam: 0.4 }],
    [/creme de violette/, "liqueur", [0.12, 0.05, 0.6], 0],
    [/espresso/, "cup", [0.1, 0.035, 0.01], 0.75, { foam: 0.35 }],
    [/coffee liqueur/, "liqueur", [0.14, 0.05, 0.02], 0.1],
    [/ginger beer/, "can", [0.96, 0.88, 0.62], 0.3, { fizz: true }],
    [/grapefruit soda/, "can", [0.98, 0.74, 0.66], 0.3, { fizz: true }],
    [/(soda|sparkling) water/, "can", CLEAR, 0, { fizz: true }],
    [/prosecco|sparkling wine/, "sparkling", [0.97, 0.9, 0.62], 0, { fizz: true }],
    [/honey-ginger syrup|ginger syrup/, "syrup", [0.92, 0.68, 0.25], 0.35],
    [/honey/, "syrup", [0.94, 0.66, 0.16], 0.1],
    [/agave/, "syrup", [0.95, 0.76, 0.36], 0],
    [/raspberry/, "syrup", [0.74, 0.03, 0.14], 0.1],
    [/orgeat/, "syrup", [0.95, 0.9, 0.78], 0.85],
    [/simple syrup/, "syrup", CLEAR, 0],
    [/lemon juice/, "juice", [0.96, 0.9, 0.5], 0.6, { fruit: "lemon" }],
    [/lime juice/, "juice", [0.86, 0.92, 0.58], 0.6, { fruit: "lime" }],
    [/orange juice/, "juice", [0.99, 0.62, 0.08], 0.9, { fruit: "orange" }],
    [/grapefruit juice/, "juice", [0.98, 0.52, 0.42], 0.8, { fruit: "grapefruit" }],
    [/pineapple/, "carafe", [0.98, 0.83, 0.28], 0.8],
    [/cranberry/, "carafe", [0.78, 0.05, 0.1], 0.1],
    [/pomegranate/, "carafe", [0.5, 0.02, 0.08], 0.2],
    [/black tea/, "carafe", [0.62, 0.24, 0.05], 0],
    [/campari/, "liqueur", [0.86, 0.012, 0.015], 0],
    [/aperol/, "liqueur", [0.98, 0.1, 0.004], 0],
    [/green chartreuse/, "liqueur", [0.6, 0.78, 0.22], 0],
    [/yellow chartreuse/, "liqueur", [0.96, 0.83, 0.22], 0],
    [/absinthe/, "liqueur", [0.68, 0.86, 0.42], 0],
    [/amaro/, "liqueur", [0.62, 0.22, 0.05], 0],
    [/cherry liqueur/, "liqueur", [0.5, 0.02, 0.05], 0],
    [/maraschino/, "liqueur", CLEAR, 0],
    [/orange liqueur|curacao/, "liqueur", [0.98, 0.9, 0.7], 0],
    [/lillet/, "wine", [0.97, 0.88, 0.5], 0],
    [/sweet vermouth/, "wine", [0.48, 0.09, 0.03], 0],
    [/dry vermouth/, "wine", [0.96, 0.94, 0.76], 0],
    [/aged rum/, "spirit", [0.86, 0.45, 0.1], 0],
    [/dark rum/, "spirit", [0.38, 0.1, 0.02], 0],
    [/scotch/, "spirit", [0.94, 0.66, 0.22], 0],
    [/bourbon|rye|whiskey/, "spirit", [0.86, 0.42, 0.09], 0],
    [/reposado/, "spirit", [0.96, 0.82, 0.48], 0],
    [/tequila|vodka|\bgin\b|mezcal|white rum/, "spirit", CLEAR, 0],
    [/cucumber/, "cucumber"],
    [/mint/, "mint"],
    [/ginger/, "ginger"],
    [/grapefruit/, "grapefruit"],
    [/lemon/, "lemon"],
    [/orange/, "orange"],
    [/lime/, "lime"],
    [/cherry/, "cherry"],
    [/nutmeg/, "nutmeg"],
    [/salt/, "salt"],
  ];

  function lookOf(name) {
    const found = looks.find(([pattern]) => pattern.test(name.toLowerCase()));
    if (!found) return null;
    const [, shape, color, cloud, extras] = found;
    return { shape, ...(color ? { color, cloud } : {}), ...extras };
  }

  function amountOf(text) {
    return text
      .trim()
      .split(/\s+/)
      .reduce((sum, part) => {
        const [top, bottom] = part.split("/").map(Number);
        return sum + (bottom ? top / bottom : top);
      }, 0);
  }

  const OUNCES = { oz: 1, tsp: 1 / 6, dash: 1 / 32 };

  // "1 1/2 oz sweet vermouth" -> what it is, how much, and how it's added.
  function parseIngredient(text) {
    const optional = /, optional$/i.test(text);
    const clean = text.replace(/, optional$/i, "");
    const match = clean.match(/^(\d[\d/]*(?:\s+\d+\/\d+)?)\s+(?:(oz|tsp|dash)(?:es)?\s+)?(.+)$/i);
    const count = match ? amountOf(match[1]) : null;
    const unit = match && match[2] ? match[2].toLowerCase() : null;
    // "Absinthe rinse" is a coating, and "bourbon or rye" is drawn as the first.
    const name = (match ? match[3] : clean).replace(/ rinse$/i, "").replace(/^(fresh|strong) /i, "");
    const look = lookOf(name.split(" or ")[0]);
    const item = { text, name, optional, look };
    if (!look) return item;
    if (/ rinse$/i.test(clean)) return { ...item, action: "rinse" };
    if (/^salt$/i.test(clean)) return { ...item, action: "salt-rim" };
    if (/pinch of salt/i.test(clean)) return { ...item, name: "salt", action: "pinch" };
    if (look.shape === "mint" && count) return { ...item, action: "drop", count };
    if (look.shape === "cucumber") return { ...item, action: "drop", count };
    if (!look.color) return { ...item, action: "garnish" };
    if (look.shape === "egg") return { ...item, action: "egg", ounces: 1 };
    if (unit) return { ...item, action: unit === "oz" ? "pour" : "dash", ounces: count * OUNCES[unit] };
    if (look.fizz) return { ...item, action: "top" };
    return { ...item, action: "dash", ounces: look.shape === "syrup" ? 0.25 : OUNCES.dash };
  }

  function addLabel(item) {
    if (item.action === "top") return `Top with ${item.name.toLowerCase()}`;
    if (item.action === "pinch") return "Add a pinch of salt";
    if (item.action === "pour") return `Pour ${item.text}`;
    if (/^\d/.test(item.text)) return `Add ${item.text.replace(/, optional$/i, "")}`;
    if (item.look.shape === "dropper") return `Add a dash of ${item.name.replace(/^O/, "o")}`;
    return `Add ${item.name.toLowerCase()}`;
  }

  // Returns { glass, steps }, or null if the drink has no plan (a new recipe
  // simply has no 3D bar until it is added to `techniques`).
  function planFor(recipe) {
    const technique = techniques[recipe.id];
    if (!technique) return null;
    const items = recipe.ingredients.map(parseIngredient);
    if (items.some((item) => !item.look)) return null;

    const { mix, ice = "none", after = [], garnish = [] } = technique;
    const order = technique.order || items.map((_, index) => index);
    const added = order.map((index) => ({ ...items[index], late: after.includes(index) }));
    const into = (item) => ({ kind: "add", item, label: addLabel(item) });
    const isAdded = (item) => ["pour", "dash", "egg", "top", "drop", "pinch"].includes(item.action);
    const steps = [];

    items.filter((item) => item.action === "rinse").forEach((item) => {
      steps.push({ kind: "rinse", item, label: `Rinse the glass with ${item.name.toLowerCase()}` });
    });
    if (items.some((item) => item.action === "salt-rim")) steps.push({ kind: "salt-rim", label: "Salt the rim" });

    if (mix === "build") {
      const solids = added.filter((item) => item.action === "drop");
      const early = solids.length || technique.iceLast ? added.filter((item) => isAdded(item) && item.action !== "top") : [];
      early.forEach((item) => steps.push(into(item)));
      if (ice !== "none") steps.push({ kind: "ice", into: "glass", ice, label: ice === "large" ? "Add a large ice cube" : "Fill the glass with ice" });
      added.filter((item) => isAdded(item) && !early.includes(item)).forEach((item) => steps.push(into(item)));
      if (technique.stir) steps.push({ kind: "mix", style: "stir", in: "glass", label: "Stir gently" });
    } else {
      const shaking = mix !== "stir";
      added.filter((item) => isAdded(item) && !item.late).forEach((item) => steps.push({ ...into(item), into: "mixer" }));
      if (mix === "dry-shake") steps.push({ kind: "mix", style: "shake", in: "mixer", dry: true, label: "Shake without ice" });
      steps.push({ kind: "ice", into: "mixer", ice: "cubes", label: "Add ice" });
      steps.push({
        kind: "mix",
        style: shaking ? "shake" : "stir",
        in: "mixer",
        label: mix === "dry-shake" ? "Shake again with ice" : shaking ? "Shake" : "Stir",
      });
      if (ice !== "none") {
        steps.push({
          kind: "ice",
          into: "glass",
          ice,
          label: { large: "Add a large cube to the glass", crushed: "Fill the glass with crushed ice", cubes: "Add fresh ice to the glass" }[ice],
        });
      }
      steps.push({ kind: "strain", label: ice === "crushed" ? "Pour into the glass" : "Strain into the glass" });
      added.filter((item) => item.late).forEach((item) => steps.push(into(item)));
    }

    garnish.forEach((key) => steps.push({
        kind: "garnish",
        garnish: key,
        label: key === "nutmeg" ? "Grate nutmeg on top" : `Add the ${garnishNames[key]}`,
      }));
    return { glass: recipe.glass, steps };
  }

  // A little juice clouds a whole drink, so cloudiness counts for more than
  // its share of the volume.
  const CLOUDING = 2.4;

  // Combines liquids given as { ounces, color, cloud }. Light that passes
  // through a mix is the product of what each part lets through, weighted by
  // how much of the mix it makes up.
  function blend(parts) {
    const total = parts.reduce((sum, part) => sum + part.ounces, 0) || 1;
    const color = [0, 1, 2].map((channel) =>
      Math.exp(parts.reduce((sum, part) => sum + (part.ounces / total) * Math.log(Math.max(part.color[channel], 0.004)), 0)),
    );
    const cloud = Math.min(1, CLOUDING * parts.reduce((sum, part) => sum + (part.ounces / total) * part.cloud, 0));
    return { ounces: total, color, cloud };
  }

  // Compares what was poured with the recipe: pours are [{ name, target, actual }].
  function judgePours(pours) {
    if (!pours.length) return { score: 100, note: "Every pour was spot on." };
    const off = pours.map((pour) => ({ ...pour, error: (pour.actual - pour.target) / pour.target }));
    const mean = off.reduce((sum, pour) => sum + Math.min(1, Math.abs(pour.error)), 0) / off.length;
    const score = Math.round(100 * (1 - mean));
    const worst = off.reduce((a, b) => (Math.abs(b.error) > Math.abs(a.error) ? b : a));
    if (Math.abs(worst.error) < 0.08) return { score, note: "Every pour was spot on." };
    const amount = Math.abs(worst.error) < 0.25 ? "a little" : "very";
    return { score, note: `It's ${amount} ${worst.error > 0 ? "heavy" : "light"} on ${worst.name}.` };
  }

  return { techniques, garnishNames, lookOf, parseIngredient, planFor, blend, CLOUDING, judgePours };
});

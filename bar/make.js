// "Make it yourself": the finished drink to look at, then an empty glass and
// every step of the recipe to do by hand.
import * as THREE from "three";
import { ease, reducedMotion, Stage } from "./stage.js";
import { barSpoon, bitterDots, cucumberSlice, eggShell, garnish, ingredientModel, mintLeaf, saltRim, shakerTin } from "./models.js";
import { moveTo, pourPose, Stream } from "./pour.js";
import { clink, pouring, rattle, toggleSound } from "./sound.js";
import { Vessel } from "./vessel.js";

const HOLD_AFTER = 220;
const READY = [-7.4, 0, 2.5];
const MELT = { shake: 0.24, stir: 0.18, glass: 0.06 };
const FOAM = { color: [0.99, 0.96, 0.89], cloud: 1, foam: true };
const FIZZ_MIX = 0.7;
const isPour = (step) => step?.kind === "add" && step.item.action === "pour";

export function startMaking(root, recipe) {
  const { planFor, blend, CLOUDING, judgePours } = window.ShelfStirPlans;
  const { convertToMl } = window.ShelfStirHelpers;
  const plan = planFor(recipe);
  if (!plan) return false;

  root.innerHTML = `
    <div class="bar3d-stage"></div>
    <button type="button" class="bar3d-sound" aria-pressed="false">Sound off</button>
    <div class="bar3d-panel">
      <p class="bar3d-status" role="status"></p>
      <div class="bar3d-progress" aria-hidden="true"></div>
      <div class="bar3d-actions">
        <button type="button" class="bar3d-main"></button>
        <button type="button" class="bar3d-skip"></button>
      </div>
      <p class="bar3d-hint"></p>
    </div>`;
  const $ = (name) => root.querySelector(`.bar3d-${name}`);
  const stage = new Stage($("stage"), `3D ${recipe.name}`);
  const stream = new Stream(stage.scene);

  let glass;
  let mixer;
  let bottles;
  let active;
  let props;
  let mode; // "show" (finished, looking), "make", or "done"
  let index;
  let busy;
  let pours;
  let manual = null;
  let shaking = null;
  let progress = 0;
  let sips = 0;

  const tin = shakerTin();
  const spoon = barSpoon();
  const target = new THREE.Mesh(new THREE.TorusGeometry(1, 0.055, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, depthTest: false }));
  target.rotation.x = Math.PI / 2;
  target.renderOrder = 20;

  const usesMl = () => document.querySelector('[data-unit="ml"]')?.classList.contains("active");
  const inUnits = (text) => (usesMl() ? convertToMl(text) : text);
  const reading = (ounces) => (usesMl() ? `${Math.round(ounces * 30)} ml` : `${Number(ounces.toFixed(2))} oz`);

  // --- Setting up ---------------------------------------------------------

  function clear() {
    stage.cancelAll();
    stream.hide();
    [glass, mixer].filter(Boolean).forEach((vessel) => remove(vessel.group));
    (props || []).forEach(remove);
    (bottles || []).filter(Boolean).forEach((bottle) => remove(bottle));
    [tin, spoon, target].forEach((object) => stage.scene.remove(object));
    props = [];
    manual = null;
    shaking = null;
    progress = 0;
    pours = [];
    sips = 0;
    index = 0;
    busy = false;
  }

  function remove(object) {
    stage.scene.remove(object);
    if (object.userData.shadow) stage.scene.remove(object.userData.shadow);
    object.userData.shadow = null;
  }

  function stand(object, position, shadow) {
    object.position.set(...position);
    stage.scene.add(object);
    stage.addShadow(object, shadow);
    return object;
  }

  const drop = (object, x, y, z) => {
    object.position.set(x, y, z);
    stage.scene.add(object);
    props.push(object);
    return object;
  };

  function frameDrink() {
    const tall = glass.rimY;
    stage.frame = { y: tall * 0.52 + 0.6, height: tall * 1.45 + 5, width: Math.max(13, glass.rimR * 2 + 6) };
  }

  // --- What each step leaves behind ----------------------------------------
  // Used directly for the finished drink, and at the end of each animation.

  const vesselFor = (step) => (step.into === "mixer" || step.in === "mixer" ? mixer : glass);
  const topUp = (vessel) => vessel.roomTo(vessel.shape.foot ? 0.8 : 0.9);
  const ouncesOf = (step) => (step.item.action === "top" ? topUp(vesselFor(step)) : step.item.ounces || 0);

  function pieces({ look, count }, vessel) {
    return Array.from({ length: count }, (_, i) => {
      const leaf = look.shape === "mint";
      const object = leaf ? mintLeaf(0.75) : cucumberSlice();
      if (!leaf) object.scale.setScalar(0.8);
      const angle = (i / count) * Math.PI * 2 + Math.random();
      const reach = vessel.radiusAt(vessel.shape.base + 1.5) - (leaf ? 0.6 : 1.3);
      object.position.set(Math.cos(angle) * reach, 0, Math.sin(angle) * reach);
      object.rotation.set(Math.random() * 2, angle, Math.random() * 2);
      return { object, share: 0.1 + (0.85 * i) / count };
    });
  }

  function afterMix(vessel, step) {
    const liquids = vessel.layers.filter((layer) => !layer.foam);
    const mixed = blend(liquids);
    const melt = step.dry ? 0 : MELT[step.in === "glass" ? "glass" : step.style] * mixed.ounces;
    const shaken = step.style === "shake";
    // Shaking works in tiny air bubbles, which is why it turns a drink cloudy.
    const result = blend([{ ...mixed, cloud: mixed.cloud / CLOUDING }, { ounces: Math.max(melt, 0.001), color: [0.97, 0.98, 0.98], cloud: 0 }]);
    result.cloud = Math.min(1, result.cloud + (shaken ? 0.12 : 0));
    const foam = shaken ? foamFor() : 0;
    return [result, ...(foam ? [{ ...FOAM, ounces: foam }] : [])];
  }

  const foamFor = () => {
    const amounts = plan.steps.filter((step) => step.item && !step.item.late).map((step) => step.item.look.foam || 0);
    return Math.max(0, ...amounts) * 0.8;
  };

  function garnishFor(step) {
    const object = garnish(step.garnish, glass);
    object.position.y = 0;
    return object;
  }

  function finishInstantly() {
    plan.steps.forEach((step) => {
      const vessel = vesselFor(step);
      if (step.kind === "add") {
        const { item } = step;
        if (item.action === "drop") pieces(item, vessel).forEach(({ object, share }) => vessel.float(object, share));
        else if (item.late && item.action === "dash") glass.float(bitterDots(glass.rimR * 0.6), 1.02);
        else if (item.action !== "pinch") vessel.addLayer({ ...item.look, foam: false, fizz: item.look.fizz, ounces: ouncesOf(step) });
        if (item.look.fizz) vessel.partlyMix(blend(vessel.layers.filter((layer) => !layer.foam)), FIZZ_MIX);
      } else if (step.kind === "ice" && step.into === "glass") glass.buildIce(step.ice);
      else if (step.kind === "mix") vessel.settle(afterMix(vessel, step));
      else if (step.kind === "strain") glass.settle(mixer.layers);
      else if (step.kind === "garnish") glass.contents.add(garnishFor(step));
      else if (step.kind === "salt-rim") glass.contents.add(saltRim(glass));
    });
  }

  function show() {
    clear();
    mode = "show";
    glass = new Vessel(plan.glass);
    mixer = new Vessel("mixer");
    active = glass;
    stand(glass.group, [0, 0, 0], glass.shape.foot || glass.rimR);
    finishInstantly();
    frameDrink();
    stage.pitch = 0.26;
    stage.idleSpin = !reducedMotion;
    describe();
  }

  function begin() {
    clear();
    mode = "make";
    glass = new Vessel(plan.glass);
    mixer = new Vessel("mixer");
    const mixing = plan.steps.some((step) => step.into === "mixer");
    active = mixing ? mixer : glass;
    if (mixing) stand(mixer.group, [0, 0, 0], 3.4);
    stand(glass.group, mixing ? [9.5, 0, -6] : [0, 0, 0], glass.shape.foot || glass.rimR);

    const pourable = plan.steps.filter((step) => step.kind === "add" || step.kind === "rinse");
    bottles = plan.steps.map((step) => {
      const place = pourable.indexOf(step);
      if (place < 0) return null;
      const model = step.item.action === "pinch" ? ingredientModel("salt", { shape: "salt" }) : ingredientModel(step.item.name.split(" or ")[0], step.item.look);
      const home = [(place - (pourable.length - 1) / 2) * 5.6, 0, -11 - Math.abs(place - (pourable.length - 1) / 2) * 0.4];
      model.userData.home = home;
      return stand(model, home, 2.1);
    });

    const height = Math.max(active.rimY + 13, 23);
    stage.frame = { y: height * 0.42, height, width: 21 };
    stage.yaw = 0;
    stage.pitch = 0.2;
    stage.idleSpin = false;
    ready();
  }

  // --- The panel -------------------------------------------------------------

  function describe(message) {
    const step = plan.steps[index];
    const main = $("main");
    const skip = $("skip");
    main.disabled = busy && !manual && !shaking;
    root.dataset.mode = mode;
    $("progress").innerHTML = mode === "make" ? plan.steps.map((_, i) => `<span class="${i < index ? "done" : i === index ? "now" : ""}"></span>`).join("") : "";
    if (mode === "show") {
      $("status").textContent = "Drag to look around.";
      main.textContent = "Make it yourself";
      skip.hidden = true;
      $("hint").textContent = "";
      return;
    }
    skip.hidden = false;
    if (mode === "done") {
      $("status").textContent = message;
      main.textContent = sips < 5 ? "Take a sip" : "Make another";
      skip.textContent = sips < 5 ? "Make it again" : "Back to the drink";
      $("hint").textContent = "";
      return;
    }
    main.textContent = inUnits(step.label);
    skip.textContent = "Skip to the end";
    $("status").textContent = message || `Step ${index + 1} of ${plan.steps.length}`;
    $("hint").textContent = isPour(step)
      ? "Tap for the exact amount, or hold to pour it yourself. Stop at the gold line."
      : step.kind === "mix" && step.style === "shake"
        ? "Tap, hold, or drag the shaker up and down."
        : step.kind === "mix"
          ? "Tap, hold, or drag to stir."
          : "";
  }

  function ready(message) {
    busy = false;
    const step = plan.steps[index];
    stage.scene.remove(target);
    if (isPour(step)) {
      const vessel = vesselFor(step);
      const level = vessel.shape.base + vessel.levelFor(vessel.ounces + step.item.ounces);
      const r = vessel.radiusAt(level) + 0.12;
      target.scale.set(r, r, 1);
      target.position.set(0, level, 0);
      stage.scene.add(target);
    }
    const bottle = bottles[index];
    if (bottle) stage.move(bottle, READY, 0.55, ease.out);
    if (step.kind === "mix") {
      if (step.style === "shake") {
        tin.position.set(0, active.rimY + 9, 0);
        tin.rotation.set(0, 0, 0);
        active.group.add(tin);
        stage.move(tin, [0, active.rimY - 1.6, 0], 0.5, ease.bounce).then(() => clink(0.7));
      } else {
        spoon.position.set(1.4, active.rimY + 8, 0);
        active.group.add(spoon);
        stage.move(spoon, [1.4, active.shape.base + 0.3, 0], 0.5);
      }
    }
    $("stage").classList.toggle("is-grabby", step.kind === "mix");
    describe(message);
  }

  function next(message) {
    index += 1;
    if (index < plan.steps.length) {
      ready(message);
      return;
    }
    finale();
  }

  function finale() {
    mode = "done";
    busy = false;
    stage.scene.remove(target);
    bottles.filter(Boolean).forEach((bottle) => stage.animate(0.6, (t) => bottle.scale.setScalar(Math.max(0.001, 1 - t))));
    frameDrink();
    stage.idleSpin = !reducedMotion;
    stage.clock = 0;
    $("stage").classList.remove("is-grabby");
    clink();
    const { score, note } = judgePours(pours);
    describe(pours.length ? `Your ${recipe.name} is ${score}% balanced. ${note}` : `Your ${recipe.name} is ready.`);
  }

  // --- Doing a step ------------------------------------------------------------

  const spout = (vessel) => [vessel.group.position.x - 0.7, vessel.rimY + 2.4, vessel.group.position.z];

  async function lift(bottle, vessel) {
    const { mouth, cap } = bottle.userData;
    if (cap) cap.visible = false;
    const pose = pourPose(mouth, spout(vessel));
    await moveTo(stage, bottle, pose.position, pose.tilt, 0.45);
  }

  async function putBack(bottle) {
    const { cap, home } = bottle.userData;
    await moveTo(stage, bottle, home, 0, 0.6);
    if (cap) cap.visible = true;
  }

  const flow = (look, vessel, width) => stream.show(look, spout(vessel), Math.max(vessel.surfaceY, vessel.shape.base + 0.2), width);

  async function pourExact(step, seconds = 0.9) {
    const vessel = vesselFor(step);
    const bottle = bottles[index];
    const { look } = step.item;
    const ounces = ouncesOf(step);
    await lift(bottle, vessel);
    const layer = vessel.addLayer({ ...look, foam: false, fizz: look.fizz, ounces: 0.001 });
    const quiet = pouring();
    await stage.animate(seconds, (t) => {
      layer.ounces = Math.max(0.001, ounces * t);
      vessel.refresh();
      flow(look, vessel);
    }, ease.linear);
    quiet();
    stream.hide();
    vessel.nudge(0.6, 0.3);
    putBack(bottle);
    if (look.fizz) await swirlIn(vessel);
  }

  // Fizz stirs a drink on its own, so a topped layer half blends in.
  async function swirlIn(vessel) {
    const mixed = blend(vessel.layers.filter((layer) => !layer.foam));
    await stage.animate(0.6, (t) => vessel.previewMix(mixed, FIZZ_MIX * t));
    vessel.partlyMix(mixed, FIZZ_MIX);
  }

  async function dashes(step) {
    const vessel = vesselFor(step);
    const bottle = bottles[index];
    const { look, ounces, late } = step.item;
    const drops = Math.max(1, Math.round((ounces || 0) * 32));
    if (ounces > 0.12) return pourExact(step, 0.4);
    await lift(bottle, vessel);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...look.color, THREE.SRGBColorSpace), roughness: 0.1 }));
    for (let i = 0; i < drops; i += 1) {
      const [x, y, z] = spout(vessel);
      drop(bead, x, y, z);
      await stage.move(bead, [x, vessel.surfaceY, z], 0.28, (t) => t * t);
      vessel.nudge(0.25, 0.1);
    }
    stage.scene.remove(bead);
    if (late) vessel.float(bitterDots(vessel.rimR * 0.6), 1.02);
    else vessel.addLayer({ ...look, foam: false, ounces: Math.max(ounces, 0.04) });
    putBack(bottle);
  }

  async function dropIn(step) {
    const vessel = vesselFor(step);
    const bottle = bottles[index];
    const items = step.item.action === "pinch" ? [] : pieces(step.item, vessel);
    await Promise.all(items.map(async ({ object, share }, i) => {
      const { x, z } = object.position;
      await stage.animate(i * 0.08, () => {});
      drop(object, x + vessel.group.position.x, vessel.rimY + 7, z);
      await stage.move(object, [x, vessel.shape.base + 0.4, z], 0.5, (t) => t * t);
      vessel.float(object, share);
    }));
    if (!items.length) {
      const grains = new THREE.Group();
      const salt = new THREE.MeshStandardMaterial({ color: 0xffffff });
      for (let i = 0; i < 24; i += 1) {
        const grain = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), salt);
        grain.position.set((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2);
        grains.add(grain);
      }
      drop(grains, 0, vessel.rimY + 5, 0);
      await stage.move(grains, [0, vessel.surfaceY - 1, 0], 0.6, (t) => t * t);
      stage.scene.remove(grains);
    }
    if (bottle) stage.move(bottle, bottle.userData.home, 0.5);
  }

  async function crackEgg(step) {
    const vessel = vesselFor(step);
    const egg = bottles[index];
    const { look } = step.item;
    await stage.move(egg, [0, vessel.rimY + 2.5, 0], 0.5);
    clink(0.4);
    const [bottom, top] = egg.userData.parts;
    await stage.animate(0.3, (t) => {
      bottom.position.x = -1.4 * t;
      bottom.rotation.z = 0.6 * t;
      top.position.x = 1.4 * t;
      top.rotation.z = -0.6 * t;
    });
    const layer = vessel.addLayer({ ...look, foam: false, ounces: 0.001 });
    await stage.animate(0.7, (t) => {
      layer.ounces = Math.max(0.001, t);
      vessel.refresh();
      stream.show(look, [0, vessel.rimY + 3.5, 0], vessel.surfaceY, 2.4);
    });
    stream.hide();
    vessel.nudge(0.8, 0);
    remove(egg);
    bottles[index] = null;
    drop(eggShell(), 0, -100, 0);
  }

  async function addIce(step) {
    const vessel = vesselFor(step);
    const ice = vessel.buildIce(step.ice);
    const rests = ice.map((mesh) => mesh.position.y);
    const wait = Math.min(0.12, 0.9 / ice.length);
    ice.forEach((mesh, i) => { mesh.position.y = vessel.rimY + 10 + i; mesh.visible = false; });
    await Promise.all(ice.map(async (mesh, i) => {
      await stage.animate(i * wait, () => {}, ease.linear);
      mesh.visible = true;
      const from = vessel.rimY + 9;
      await stage.animate(0.5, (t) => { mesh.position.y = from + (rests[i] - from) * t; }, ease.bounce);
      if (i % 4 === 0) clink(0.8 + Math.random() * 0.5);
      vessel.nudge((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8);
    }));
    vessel.refresh();
  }

  function startMix(step, auto) {
    if (!shaking) {
      const vessel = vesselFor(step);
      shaking = { step, vessel, result: afterMix(vessel, step), energy: 0, phase: 0, rattled: 0, auto: false, held: false };
      busy = true;
    }
    if (auto) shaking.auto = true;
  }

  function mixFrame(dt) {
    if (!shaking) return;
    const { vessel, step, result } = shaking;
    const wanted = shaking.auto || shaking.held ? 1 : 0;
    shaking.energy += (Math.max(wanted, shaking.dragged || 0) - shaking.energy) * Math.min(1, dt * 9);
    shaking.dragged = Math.max(0, (shaking.dragged || 0) - dt * 3);
    const { energy } = shaking;
    progress = Math.min(1, progress + (energy * dt) / 1.9);
    vessel.previewMix(result[0], ease.inOut(progress));
    if (step.style === "shake") {
      shaking.phase += dt * 34 * energy;
      const beat = Math.sin(shaking.phase);
      vessel.group.position.set(beat * 0.5 * energy, 3.4 * energy + beat * 2 * energy, 0);
      vessel.group.rotation.z = energy * (0.42 + beat * 0.06);
      vessel.nudge(beat * 2.2 * energy, Math.cos(shaking.phase * 0.8) * energy);
      if (Math.floor(shaking.phase / Math.PI) > shaking.rattled) {
        shaking.rattled = Math.floor(shaking.phase / Math.PI);
        if (energy > 0.3) rattle();
      }
    } else {
      shaking.phase += dt * 9 * energy;
      const r = vessel.radiusAt(vessel.shape.base + 2) * 0.62;
      spoon.position.x = Math.cos(shaking.phase) * r;
      spoon.position.z = Math.sin(shaking.phase) * r;
      spoon.rotation.set(-Math.sin(shaking.phase) * 0.06, 0, Math.cos(shaking.phase) * -0.06);
      vessel.nudge(Math.cos(shaking.phase) * 0.35 * energy, Math.sin(shaking.phase) * 0.35 * energy);
      vessel.contents.rotation.y = shaking.phase * 0.5;
    }
    if (progress >= 1) endMix();
  }

  async function endMix() {
    const { vessel, result, step } = shaking;
    shaking = null;
    progress = 0;
    vessel.settle(result);
    const { group } = vessel;
    const angle = group.rotation.z;
    describe();
    await Promise.all([
      stage.move(group, [0, 0, 0], 0.35),
      stage.animate(0.35, (t) => { group.rotation.z = angle * (1 - t); }),
    ]);
    const tool = step.style === "shake" ? tin : spoon;
    const { x, y, z } = tool.position;
    await stage.move(tool, [x, y + 14, z], 0.45, (t) => t * t);
    vessel.group.remove(tool);
    next();
  }

  async function strain() {
    const layers = mixer.layers;
    const total = mixer.ounces;
    // A free pour can be more than the glass holds; the rest stays behind.
    const fits = Math.min(1, glass.roomTo(0.96) / total);
    const share = (t) => layers.map((layer) => ({ ...layer, ounces: Math.max(0.0005, layer.ounces * t) }));
    active = glass;
    const pose = pourPose({ r: mixer.rimR, y: mixer.rimY }, [-0.9, glass.rimY + 1.6, 0], 1.25);
    await Promise.all([
      stage.move(glass.group, [0, 0, 0], 0.8),
      moveTo(stage, mixer.group, pose.position, pose.tilt, 0.8),
    ]);
    const quiet = pouring();
    const look = layers[0];
    await stage.animate(1.5, (t) => {
      mixer.settle(share(Math.max(0.001, 1 - t)));
      glass.settle(share(Math.max(0.001, t * fits)));
      stream.show(look, [-0.9, glass.rimY + 1.6, 0], glass.surfaceY, 1.3);
    }, ease.linear);
    quiet();
    stream.hide();
    glass.nudge(0.7, 0.3);
    stage.move(mixer.group, [-26, 0, -14], 0.9);
    stage.animate(0.9, (t) => { mixer.group.rotation.z = pose.tilt * (1 - t); }).then(() => { mixer.group.visible = false; });
    const height = Math.max(glass.rimY + 11, 20);
    stage.frame = { y: height * 0.44, height, width: 18 };
  }

  async function rinse(step) {
    const bottle = bottles[index];
    const { position } = glass.group;
    const home = position.toArray();
    await Promise.all([stage.move(glass.group, [0, 0, 0], 0.5), active === mixer ? stage.move(mixer.group, [10, 0, -8], 0.5) : null]);
    await lift(bottle, glass);
    const layer = glass.addLayer({ ...step.item.look, ounces: 0.001 });
    await stage.animate(0.4, (t) => {
      layer.ounces = Math.max(0.001, 0.3 * t);
      glass.refresh();
      flow(step.item.look, glass, 0.8);
    });
    stream.hide();
    putBack(bottle);
    await stage.animate(1.1, (t) => {
      const angle = t * Math.PI * 4;
      glass.group.rotation.set(Math.sin(angle) * 0.22 * (1 - t), 0, Math.cos(angle) * 0.22 * (1 - t));
      layer.ounces = Math.max(0.001, 0.3 * (1 - t));
      glass.refresh();
    });
    glass.group.rotation.set(0, 0, 0);
    glass.settle([]);
    await Promise.all([stage.move(glass.group, home, 0.5), active === mixer ? stage.move(mixer.group, [0, 0, 0], 0.5) : null]);
  }

  async function addGarnish(step) {
    const object = garnishFor(step);
    glass.contents.add(object);
    object.position.y = 9;
    await stage.move(object, [0, 0, 0], 0.7, ease.bounce);
    glass.nudge(0.4, 0.2);
  }

  async function addSalt() {
    const rim = saltRim(glass);
    glass.contents.add(rim);
    await stage.animate(0.6, (t) => rim.scale.setScalar(0.001 + t));
  }

  async function perform() {
    const step = plan.steps[index];
    if (step.kind === "mix") {
      startMix(step, true);
      return;
    }
    busy = true;
    describe();
    stage.scene.remove(target);
    if (step.kind === "add") {
      const { action } = step.item;
      if (action === "pour" || action === "top") await pourExact(step);
      else if (action === "egg") await crackEgg(step);
      else if (action === "dash") await dashes(step);
      else await dropIn(step);
    } else if (step.kind === "ice") await addIce(step);
    else if (step.kind === "strain") await strain();
    else if (step.kind === "rinse") await rinse(step);
    else if (step.kind === "garnish") await addGarnish(step);
    else await addSalt();
    next();
  }

  // --- Holding to pour, holding to shake -----------------------------------

  function holdStart() {
    const step = plan.steps[index];
    if (step.kind === "mix") {
      startMix(step);
      shaking.held = true;
      return;
    }
    if (!isPour(step)) return;
    busy = true;
    const vessel = vesselFor(step);
    manual = { step, vessel, ounces: 0, layer: null, quiet: null };
    const pour = manual;
    manual.lifted = lift(bottles[index], vessel);
    manual.lifted.then(() => {
      if (manual !== pour) return;
      pour.layer = vessel.addLayer({ ...step.item.look, foam: false, fizz: step.item.look.fizz, ounces: 0.001 });
      pour.quiet = pouring();
    });
    describe("Keep holding…");
  }

  function pourFrame(dt) {
    if (!manual?.layer) return;
    const { step, vessel, layer } = manual;
    const goal = step.item.ounces;
    manual.ounces += (goal / 2.1) * dt;
    layer.ounces = manual.ounces;
    vessel.refresh();
    flow(step.item.look, vessel);
    $("status").textContent = `${reading(manual.ounces)} of ${reading(goal)}`;
    if (manual.ounces > goal * 1.8 || vessel.level > vessel.shape.depth * 0.96) holdEnd();
  }

  async function holdEnd() {
    if (shaking) {
      shaking.held = false;
      return;
    }
    if (!manual) return;
    const { step, vessel, ounces, layer, quiet, lifted } = manual;
    manual = null;
    const bottle = bottles[index];
    stream.hide();
    quiet?.();
    if (!layer) {
      await lifted;
      await moveTo(stage, bottle, READY, 0, 0.4);
      ready("Hold a little longer to pour.");
      return;
    }
    putBack(bottle);
    vessel.nudge(0.6, 0.3);
    const goal = step.item.ounces;
    pours.push({ name: step.item.name, target: goal, actual: ounces });
    const error = (ounces - goal) / goal;
    const verdict = Math.abs(error) < 0.04 ? "Perfect pour!" : Math.abs(error) < 0.1 ? "Close enough for any bar." : error > 0 ? "A bit heavy." : "A bit short.";
    next(`${verdict} ${reading(ounces)} of ${reading(goal)}`);
  }

  // One gesture everywhere: a tap does the step, a hold does it by hand.
  let press = null;
  function pressStart() {
    if (press || busy && !shaking || mode !== "make") return;
    press = { held: false };
    const current = press;
    press.timer = setTimeout(() => {
      if (press !== current) return;
      current.held = true;
      holdStart();
    }, HOLD_AFTER);
  }

  function pressEnd() {
    if (!press) return;
    const { held, timer } = press;
    clearTimeout(timer);
    press = null;
    if (held) holdEnd();
    else perform();
  }

  function sip() {
    if (sips >= 5) {
      begin();
      return;
    }
    sips += 1;
    const layers = glass.layers.map((layer) => ({ ...layer }));
    const before = 1 - (sips - 1) / 5;
    const after = 1 - sips / 5;
    glass.nudge(1.2, 0.2);
    stage.animate(0.8, (t) => {
      const share = Math.max(0.0005, (before + (after - before) * t) / before);
      glass.settle(layers.map((layer) => ({ ...layer, ounces: layer.ounces * share })));
    });
    clink(1.1);
    describe(sips < 5 ? "Cheers!" : "All gone.");
  }

  const main = $("main");
  main.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || mode !== "make") return;
    main.setPointerCapture(event.pointerId);
    pressStart();
  });
  ["pointerup", "pointercancel"].forEach((type) => main.addEventListener(type, pressEnd));
  main.addEventListener("contextmenu", (event) => event.preventDefault());
  main.addEventListener("keydown", (event) => {
    if (mode !== "make" || (event.key !== " " && event.key !== "Enter")) return;
    event.preventDefault();
    if (!event.repeat) pressStart();
  });
  main.addEventListener("keyup", (event) => {
    if (event.key === " " || event.key === "Enter") pressEnd();
  });
  main.addEventListener("blur", pressEnd);
  main.addEventListener("click", (event) => {
    if (mode === "show") begin();
    else if (mode === "done") sip();
    // Screen readers and voice control click without pointer or key events.
    else if (event.detail === 0 && !press && !busy) perform();
  });

  $("skip").addEventListener("click", () => {
    if (mode === "done" && sips < 5) begin();
    else show();
    main.focus({ preventScroll: true });
  });

  $("sound").addEventListener("click", (event) => {
    const on = toggleSound();
    event.currentTarget.textContent = on ? "Sound on" : "Sound off";
    event.currentTarget.setAttribute("aria-pressed", String(on));
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-unit]") && mode === "make" && !busy) describe();
  });

  stage.onPress = (ray) => {
    if (mode !== "make") return null;
    const step = plan.steps[index];
    const reachable = step.kind === "mix" ? null : bottles[index];
    if (!reachable || !ray.intersectObject(reachable, true).length) return null;
    pressStart();
    return pressEnd;
  };

  stage.onDrag = (dx, dy) => {
    const step = plan.steps[index];
    if (mode !== "make" || step?.kind !== "mix" || (busy && !shaking)) return false;
    startMix(step);
    shaking.dragged = Math.min(1.4, (shaking.dragged || 0) + Math.hypot(dx, dy) / 60);
    return true;
  };

  stage.onFrame = (dt, time) => {
    pourFrame(dt);
    mixFrame(dt);
    glass.update(dt, time);
    if (mode === "make") mixer.update(dt, time);
    if (mode === "make" && !busy && bottles[index] && !reducedMotion) bottles[index].rotation.y = Math.sin(time * 1.6) * 0.18;
    target.material.opacity = 0.65 + Math.sin(time * 4) * 0.3;
  };

  show();
  stage.snap();
  return true;
}

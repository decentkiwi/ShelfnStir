// The ingredient pages: one object to spin, and one thing to do with it.
import { Stage, ease, reducedMotion } from "./stage.js";
import { ingredientModel } from "./models.js";
import { moveTo, pourPose, Stream } from "./pour.js";
import { clink, pouring } from "./sound.js";
import { Vessel } from "./vessel.js";

export function startIngredient(root, name) {
  const look = window.ShelfStirPlans.lookOf(name);
  if (!look) return false;

  root.innerHTML = `
    <div class="bar3d-stage"></div>
    <div class="bar3d-panel">
      <p class="bar3d-status" role="status">Drag to look around.</p>
      <div class="bar3d-actions"><button type="button" class="bar3d-main" hidden></button></div>
    </div>`;
  const button = root.querySelector(".bar3d-main");
  const stage = new Stage(root.querySelector(".bar3d-stage"), `3D ${name}`);
  const model = ingredientModel(name, look);
  stage.scene.add(model);
  stage.addShadow(model, 3);
  const { mouth, halves, parts } = model.userData;
  let action = null;
  let glass = null;

  if (look.color && look.shape !== "egg") {
    // Pour a little into a glass to see its real colour and cloudiness.
    glass = new Vessel("rocks");
    const stream = new Stream(stage.scene);
    model.position.set(-3.6, 0, 0);
    glass.group.position.set(4, 0, 0.5);
    stage.scene.add(glass.group);
    stage.addShadow(glass.group, 4);
    stage.frame = { y: 7, height: 23, width: 21 };
    action = {
      labels: ["Pour some", "Empty the glass"],
      async do() {
        const spout = [glass.group.position.x - 0.7, glass.rimY + 2, 0.5];
        const pose = pourPose(mouth, spout);
        if (model.userData.cap) model.userData.cap.visible = false;
        await moveTo(stage, model, pose.position, pose.tilt, 0.6);
        const layer = glass.addLayer({ ...look, foam: false, fizz: look.fizz, ounces: 0.001 });
        const quiet = pouring();
        await stage.animate(1.4, (t) => {
          layer.ounces = Math.max(0.001, 5 * t);
          glass.refresh();
          stream.show(look, spout, glass.surfaceY);
        }, ease.linear);
        quiet();
        stream.hide();
        glass.nudge(0.8, 0.3);
        await moveTo(stage, model, [-3.6, 0, 0], 0, 0.7);
        if (model.userData.cap) model.userData.cap.visible = true;
      },
      async undo() {
        const [layer] = glass.layers;
        await stage.animate(0.6, (t) => {
          layer.ounces = Math.max(0.001, 5 * (1 - t));
          glass.refresh();
        });
        glass.empty();
      },
    };
  } else if (halves) {
    stage.frame = { y: 4, height: 15, width: 17 };
    const [right, left] = halves;
    const y = left.position.y;
    // Halves swing open to show the cut faces.
    const open = (t) => {
      left.position.set(-t * y * 1.15, y, t * 0.6);
      right.position.set(t * y * 1.15, y, t * 0.6);
      left.rotation.set(t * -0.3, t * -1.2, Math.PI / 2);
      right.rotation.set(t * -0.3, t * 1.2, Math.PI / 2);
    };
    open(0);
    action = {
      labels: ["Slice it", "Put it back together"],
      do: () => stage.animate(0.6, open, ease.out),
      undo: () => stage.animate(0.6, (t) => open(1 - t)),
    };
  } else if (parts) {
    stage.frame = { y: 3.2, height: 13, width: 14 };
    const [bottom, top] = parts;
    const open = (t) => {
      bottom.position.x = -1.7 * t;
      bottom.rotation.z = 0.35 * t;
      top.position.set(1.7 * t, -0.6 * t, 0);
      top.rotation.z = -0.9 * t;
    };
    action = {
      labels: ["Crack it", "Put it back together"],
      do: () => stage.animate(0.35, open, ease.out),
      undo: () => stage.animate(0.6, (t) => open(1 - t)),
    };
  } else {
    stage.frame = { y: 3, height: 13, width: 16 };
  }

  if (action) {
    let done = false;
    button.hidden = false;
    button.textContent = action.labels[0];
    button.addEventListener("click", async () => {
      button.disabled = true;
      clink(0.8);
      await (done ? action.undo() : action.do());
      done = !done;
      button.textContent = action.labels[done ? 1 : 0];
      button.disabled = false;
    });
  }

  stage.pitch = 0.24;
  stage.idleSpin = !reducedMotion;
  stage.onFrame = (dt, time) => glass?.update(dt, time);
  stage.snap();
  return true;
}

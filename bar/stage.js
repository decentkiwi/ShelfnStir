// The room everything stands in: renderer, light, camera, timing, and
// drag-to-spin. Knows nothing about drinks.
import * as THREE from "three";

export const ease = {
  linear: (t) => t,
  inOut: (t) => t * t * (3 - 2 * t),
  out: (t) => 1 - (1 - t) ** 3,
  bounce(t) {
    const n = 7.5625;
    if (t < 1 / 2.75) return n * t * t;
    if (t < 2 / 2.75) return n * (t -= 1.5 / 2.75) * t + 0.75;
    if (t < 2.5 / 2.75) return n * (t -= 2.25 / 2.75) * t + 0.9375;
    return n * (t -= 2.625 / 2.75) * t + 0.984375;
  },
};

export const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const FOV = 26;

export function canvasTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Soft light panels to reflect in the glass, so no image has to be downloaded.
function studioLight(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x0c1a1b);
  const panel = (color, strength, w, h, x, y, z) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }),
    );
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel(0xfff1d8, 9, 5, 12, -10, 5, 5);
  panel(0xcfeaf0, 5, 3, 12, 11, 4, 2);
  panel(0xffffff, 6, 12, 5, 0, 12, 0);
  panel(0xffc98a, 3, 14, 3, 0, 2, -12);
  panel(0x5a2f1c, 1, 30, 30, 0, -8, 0);
  const generator = new THREE.PMREMGenerator(renderer);
  const map = generator.fromScene(room, 0.03).texture;
  generator.dispose();
  return map;
}

function counter() {
  const texture = canvasTexture(512, 512, (ctx, w) => {
    ctx.fillStyle = "#4a2418";
    ctx.fillRect(0, 0, w, w);
    for (let i = 0; i < 260; i += 1) {
      const y = Math.random() * w;
      ctx.strokeStyle = `rgba(${Math.random() > 0.5 ? "20,8,4" : "140,82,52"},${0.04 + Math.random() * 0.12})`;
      ctx.lineWidth = 0.5 + Math.random() * 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w * 0.3, y + Math.random() * 14 - 7, w * 0.6, y + Math.random() * 14 - 7, w, y);
      ctx.stroke();
    }
    const fade = ctx.createRadialGradient(w / 2, w / 2, w * 0.14, w / 2, w / 2, w * 0.5);
    fade.addColorStop(0, "rgba(0,0,0,0)");
    fade.addColorStop(1, "rgba(0,0,0,1)");
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, w);
  });
  const top = new THREE.Mesh(
    new THREE.CircleGeometry(44, 64),
    new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.42, metalness: 0, depthWrite: false }),
  );
  top.rotation.x = -Math.PI / 2;
  top.renderOrder = -10;
  return top;
}

const shadowTexture = () =>
  canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, "rgba(10,3,1,.75)");
    g.addColorStop(1, "rgba(10,3,1,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });

export class Stage {
  constructor(container, label) {
    this.container = container;
    container.stage = this; // lets browser tests step time by hand
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    const canvas = this.renderer.domElement;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    container.append(canvas);

    this.scene = new THREE.Scene();
    this.scene.environment = studioLight(this.renderer);
    this.scene.environmentIntensity = 0.75;
    const key = new THREE.DirectionalLight(0xfff0dc, 1.6);
    key.position.set(-12, 24, 18);
    this.scene.add(key, counter());
    this.shadowMap = shadowTexture();

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 300);
    this.frame = { y: 8, width: 14, height: 18 };
    this.view = { ...this.frame };
    this.yaw = 0;
    this.pitch = 0.2;
    this.idleSpin = !reducedMotion;
    this.tweens = new Set();
    this.onFrame = () => {};
    this.onPress = () => null;
    this.clock = 0;

    this.watchSize();
    this.watchPointer(canvas);
    this.watchVisibility();
  }

  // A soft contact shadow that follows an object standing on the bar.
  addShadow(object, radius) {
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 3.2, radius * 3.2),
      new THREE.MeshBasicMaterial({ map: this.shadowMap, transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = -9;
    this.scene.add(shadow);
    object.userData.shadow = shadow;
    return shadow;
  }

  updateShadows() {
    this.scene.traverse((object) => {
      const shadow = object.userData.shadow;
      if (!shadow) return;
      shadow.visible = object.visible && object.scale.x > 0.05;
      shadow.position.set(object.position.x, 0.02, object.position.z);
      shadow.material.opacity = Math.max(0, 1 - object.position.y / 9);
    });
  }

  animate(seconds, update, easing = ease.inOut) {
    const duration = reducedMotion ? Math.min(seconds, 0.35) : seconds;
    return new Promise((resolve) => this.tweens.add({ age: 0, duration, update, easing, resolve }));
  }

  // Drops every running animation. Their promises never settle, which stops
  // whatever sequence was waiting on them.
  cancelAll() {
    this.tweens.clear();
  }

  move(object, to, seconds, easing) {
    const from = object.position.clone();
    const target = new THREE.Vector3(...to);
    return this.animate(seconds, (t) => object.position.lerpVectors(from, target, t), easing);
  }

  watchSize() {
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = this.container;
      if (!width || !height) return;
      this.renderer.setSize(width, height);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.render();
    };
    new ResizeObserver(resize).observe(this.container);
  }

  watchPointer(canvas) {
    let last = null;
    const ray = new THREE.Raycaster();
    const pick = (event) => {
      const box = canvas.getBoundingClientRect();
      const point = new THREE.Vector2(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        1 - ((event.clientY - box.top) / box.height) * 2,
      );
      ray.setFromCamera(point, this.camera);
      return ray;
    };
    let release = null;
    canvas.addEventListener("pointerdown", (event) => {
      canvas.setPointerCapture(event.pointerId);
      last = { x: event.clientX, y: event.clientY };
      release = this.onPress(pick(event));
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!last) return;
      const dx = event.clientX - last.x;
      const dy = event.clientY - last.y;
      last = { x: event.clientX, y: event.clientY };
      if (release || this.onDrag?.(dx, dy)) return;
      this.idleSpin = false;
      this.yaw -= dx * 0.009;
      this.pitch = Math.min(1.15, Math.max(0.04, this.pitch + dy * 0.006));
    });
    const end = () => {
      last = null;
      if (release) release();
      release = null;
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  // Draws only while the stage is on screen.
  watchVisibility() {
    let previous = 0;
    const tick = (now) => {
      this.step(Math.min(0.1, (now - previous) / 1000));
      previous = now;
    };
    new IntersectionObserver(([entry]) => {
      previous = performance.now();
      this.renderer.setAnimationLoop(entry.isIntersecting ? tick : null);
    }).observe(this.container);
  }

  step(dt) {
    this.clock += dt;
    [...this.tweens].forEach((tween) => {
      if (!this.tweens.has(tween)) return;
      tween.age += dt;
      const t = tween.duration ? Math.min(1, tween.age / tween.duration) : 1;
      tween.update(tween.easing(t));
      if (t < 1) return;
      this.tweens.delete(tween);
      tween.resolve();
    });
    if (this.idleSpin) this.yaw = Math.sin(this.clock * 0.35) * 0.55;
    this.onFrame(dt, this.clock);
    this.render(dt);
  }

  render(dt = 0) {
    const follow = 1 - Math.exp(-dt * 4);
    Object.keys(this.frame).forEach((key) => {
      this.view[key] += (this.frame[key] - this.view[key]) * follow;
    });
    const half = Math.tan((FOV * Math.PI) / 360);
    const distance = Math.max(this.view.height / 2 / half, this.view.width / 2 / half / this.camera.aspect);
    this.camera.position.set(
      Math.sin(this.yaw) * Math.cos(this.pitch) * distance,
      this.view.y + Math.sin(this.pitch) * distance,
      Math.cos(this.yaw) * Math.cos(this.pitch) * distance,
    );
    this.camera.lookAt(0, this.view.y, 0);
    this.updateShadows();
    this.renderer.render(this.scene, this.camera);
  }

  // Jumps the camera straight to its frame instead of gliding there.
  snap() {
    Object.assign(this.view, this.frame);
  }
}

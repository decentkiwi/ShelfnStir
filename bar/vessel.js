// Glasses and the liquid in them. One unit is one centimetre, so levels come
// from the real volume of each glass.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { glassMaterial, iceMaterial, liquidRgba } from "./materials.js";

const ML_PER_OZ = 29.57;
const SEGMENTS = 48;
const ROWS = 22;
const RINGS = 6;
const SHADES = 128;

const round = (t) => Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, t)) ** 2));

// Each glass: where the inside starts (base), how deep it is, the inside
// radius at height t (0 to 1), wall thickness, and an optional foot radius.
const shapes = {
  rocks: { base: 1.4, depth: 7.9, radius: (t) => 3.75 * round(t * 9) + 0.25 * t, wall: 0.3 },
  highball: { base: 1, depth: 13.6, radius: (t) => 2.95 * round(t * 12), wall: 0.22 },
  collins: { base: 1, depth: 16.4, radius: (t) => 2.75 * round(t * 14), wall: 0.2 },
  coupe: { base: 8.4, depth: 4.5, radius: (t) => 4.8 * round(t), wall: 0.13, foot: 3.5 },
  martini: { base: 9, depth: 6, radius: (t) => 0.1 + 5.6 * t, wall: 0.13, foot: 3.7 },
  flute: { base: 7, depth: 13.5, radius: (t) => 2.55 * round(t / 0.42) - 0.35 * Math.max(0, t - 0.42), wall: 0.12, foot: 3.2 },
  wine: { base: 7.6, depth: 10.6, radius: (t) => 4.4 * round(t / 0.46) - 1.3 * Math.max(0, t - 0.46) ** 1.4, wall: 0.12, foot: 3.7 },
  "copper-mug": { base: 0.5, depth: 9.2, radius: (t) => 3.95 * round(t * 5) + 0.25 * Math.sin(t * Math.PI), wall: 0.2, copper: true },
  tiki: { base: 3, depth: 15, radius: (t) => 3.5 * round(t / 0.28) - 0.75 * Math.sin(Math.max(0, t - 0.3) * 4.5) ** 2 + 0.7 * t ** 3, wall: 0.16, foot: 3.3 },
  mixer: { base: 0.8, depth: 12.6, radius: (t) => (3 + 1.35 * t) * round(t * 14), wall: 0.24 },
};

function glassMesh(shape) {
  const { base, depth, wall, foot } = shape;
  const points = [];
  const at = (r, y) => points.push(new THREE.Vector2(Math.max(0, r), y));
  if (foot) {
    at(0, 0);
    at(foot, 0);
    at(foot, 0.12);
    at(foot * 0.45, 0.4);
    at(0.42, 1.1);
    at(0.3, base * 0.5);
    at(0.4, base - 0.35);
  } else {
    at(0, 0);
    at(shape.radius(0.12) + wall - 0.15, 0);
    at(shape.radius(0.12) + wall, 0.2);
  }
  // Tumblers have straight outer walls even where the inside curves in.
  for (let i = foot ? 1 : 3; i <= 40; i += 1) at(shape.radius(foot ? i / 40 : Math.max(0.12, i / 40)) + wall, base + (depth * i) / 40);
  for (let i = 40; i >= 0; i -= 1) at(i ? shape.radius(i / 40) : 0, base + (depth * i) / 40);
  const material = shape.copper
    ? new THREE.MeshPhysicalMaterial({ color: 0xc46a3c, metalness: 0.9, roughness: 0.28, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })
    : glassMaterial();
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(points, 72), material);
  mesh.renderOrder = 5;
  return mesh;
}

export class Vessel {
  constructor(key) {
    this.shape = shapes[key];
    this.group = new THREE.Group();
    this.group.add(glassMesh(this.shape));
    this.rimY = this.shape.base + this.shape.depth;
    this.rimR = this.shape.radius(1);
    if (this.shape.copper) this.addHandle();

    // Volume below each height, so a volume can be turned into a level.
    this.volumes = [0];
    const slice = this.shape.depth / 200;
    for (let i = 0; i < 200; i += 1) {
      this.volumes.push(this.volumes[i] + Math.PI * this.shape.radius((i + 0.5) / 200) ** 2 * slice);
    }

    this.contents = new THREE.Group();
    this.group.add(this.contents);
    this.tilt = new THREE.Vector2();
    this.tiltSpeed = new THREE.Vector2();
    this.makeLiquid();
    this.empty();
  }

  addHandle() {
    const curve = new THREE.CatmullRomCurve3([[4, 8], [6.4, 8], [7, 5.4], [6.2, 2.8], [4, 2.4]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
    const handle = new THREE.Mesh(new THREE.TubeGeometry(curve, 30, 0.35, 12), new THREE.MeshStandardMaterial({ color: 0xc46a3c, metalness: 0.9, roughness: 0.28 }));
    this.group.add(handle);
  }

  makeLiquid() {
    const count = SEGMENTS * (ROWS + 1 + RINGS + 1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const uv = new Float32Array(count * 2);
    const index = [];
    for (let row = 0; row <= ROWS + RINGS + 1; row += 1) {
      for (let s = 0; s < SEGMENTS; s += 1) {
        uv[(row * SEGMENTS + s) * 2] = 0.5;
        uv[(row * SEGMENTS + s) * 2 + 1] = Math.min(1, row / ROWS);
        // The wall and the surface don't share vertices, to keep a crisp edge.
        if (row === ROWS || row === ROWS + RINGS + 1) continue;
        const a = row * SEGMENTS + s;
        const b = row * SEGMENTS + ((s + 1) % SEGMENTS);
        index.push(a, b, a + SEGMENTS, b, b + SEGMENTS, a + SEGMENTS);
      }
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(index);

    this.shades = new THREE.DataTexture(new Uint8Array(SHADES * 4), 1, SHADES);
    this.shades.colorSpace = THREE.SRGBColorSpace;
    this.shades.magFilter = THREE.LinearFilter;
    this.shades.minFilter = THREE.LinearFilter;
    const material = new THREE.MeshPhysicalMaterial({
      map: this.shades, emissiveMap: this.shades, emissive: 0xffffff, emissiveIntensity: 0.22,
      transparent: true, roughness: 0.1, side: THREE.DoubleSide, envMapIntensity: 0.6,
    });
    this.liquid = new THREE.Mesh(geometry, material);
    this.liquid.renderOrder = 3;
    this.liquid.frustumCulled = false;
    this.group.add(this.liquid);

    const bubbles = new THREE.BufferGeometry();
    this.bubbleSeeds = Array.from({ length: 70 }, () => [Math.random(), Math.random() * Math.PI * 2, Math.sqrt(Math.random()), 0.12 + Math.random() * 0.2]);
    bubbles.setAttribute("position", new THREE.BufferAttribute(new Float32Array(70 * 3), 3));
    this.bubbles = new THREE.Points(bubbles, new THREE.PointsMaterial({ color: 0xffffff, size: 0.16, transparent: true, opacity: 0.6, depthWrite: false }));
    this.bubbles.renderOrder = 4;
    this.bubbles.frustumCulled = false;
    this.group.add(this.bubbles);
  }

  // --- Contents -----------------------------------------------------------

  empty() {
    this.layers = [];
    this.blended = null;
    this.mixed = 0;
    this.fizzy = false;
    this.floaters = [];
    this.ice = [];
    this.iceVolume = 0;
    this.contents.clear();
    this.refresh();
  }

  get ounces() {
    return this.layers.reduce((sum, layer) => sum + layer.ounces, 0);
  }

  // Adds liquid on top. Growing the returned layer and calling refresh() is
  // how a pour is animated.
  addLayer({ ounces, color, cloud, foam = false, fizz = false }) {
    const layer = { ounces, color, cloud, foam };
    // Foam floats, whatever is poured after it.
    const foamAt = this.layers.findIndex((other) => other.foam);
    this.layers.splice(foamAt < 0 ? this.layers.length : foamAt, 0, layer);
    if (fizz) this.fizzy = true;
    this.refresh();
    return layer;
  }

  // Shows the layers partly combined: 0 is separate, 1 is fully mixed.
  previewMix(blended, amount) {
    this.blended = blended;
    this.mixed = amount;
    this.paint();
  }

  partlyMix(blended, amount) {
    this.settle(this.layers.map((layer) => (layer.foam ? layer : {
      ...layer,
      color: layer.color.map((value, i) => value + (blended.color[i] - value) * amount),
      cloud: layer.cloud + (blended.cloud - layer.cloud) * amount,
    })));
  }

  settle(layers) {
    this.layers = layers;
    this.mixed = 0;
    this.refresh();
  }

  float(object, share) {
    this.floaters.push({ object, share });
    this.contents.add(object);
    this.refresh();
  }

  radiusAt(y) {
    return this.shape.radius(Math.min(1, Math.max(0, (y - this.shape.base) / this.shape.depth)));
  }

  levelFor(ounces) {
    // Ice takes up room in proportion to how much of it is under the surface.
    const volume = ounces * ML_PER_OZ;
    const { depth } = this.shape;
    let level = 0;
    for (let i = 0; i <= 200; i += 1) {
      const height = (i / 200) * depth;
      const sunk = this.iceVolume * Math.min(1, height / (this.iceTop || 1));
      if (this.volumes[i] - sunk > volume) break;
      level = height;
    }
    return ounces > 0 ? Math.max(0.12, level) : 0;
  }

  // Ounces still needed to bring the drink to a share of the glass.
  roomTo(share) {
    let ounces = this.ounces;
    while (this.levelFor(ounces) < this.shape.depth * share && ounces < 30) ounces += 0.1;
    return Math.max(0.5, ounces - this.ounces);
  }

  // --- Ice ----------------------------------------------------------------

  buildIce(kind) {
    const { base, depth } = this.shape;
    const material = iceMaterial();
    material.depthWrite = true;
    const pieces = [];
    const cube = (size) => {
      const geometry = new RoundedBoxGeometry(size, size, size, 4, size * 0.13);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = 2;
      return mesh;
    };

    if (kind === "large") {
      const size = Math.min(4.6, this.radiusAt(base + 3) * 1.25);
      const mesh = cube(size);
      mesh.position.y = base + size / 2;
      mesh.rotation.y = 0.5;
      pieces.push(mesh);
      this.iceVolume = size ** 3;
      this.iceTop = size;
    } else if (kind === "crushed") {
      const geometry = new THREE.IcosahedronGeometry(0.62, 0);
      const levels = Math.floor((depth * 0.97) / 0.85);
      for (let level = 0; level < levels; level += 1) {
        const y = base + 0.6 + level * 0.85;
        const r = this.radiusAt(y) - 0.65;
        const around = Math.max(1, Math.round((2 * Math.PI * r) / 1.35));
        for (let i = 0; i < around; i += 1) {
          const mesh = new THREE.Mesh(geometry, material);
          const angle = ((i + Math.random() * 0.5) / around) * Math.PI * 2;
          mesh.position.set(Math.cos(angle) * r, y + Math.random() * 0.3, Math.sin(angle) * r);
          mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
          mesh.renderOrder = 2;
          pieces.push(mesh);
        }
      }
      for (let i = 0; i < 22; i += 1) {
        const mesh = new THREE.Mesh(geometry, material);
        const r = this.rimR * 0.8 * Math.sqrt(Math.random());
        const angle = Math.random() * Math.PI * 2;
        mesh.position.set(Math.cos(angle) * r, this.rimY + 0.5 - r * 0.2, Math.sin(angle) * r);
        mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        mesh.renderOrder = 2;
        pieces.push(mesh);
      }
      this.iceVolume = this.volumes[200] * 0.4;
      this.iceTop = depth;
    } else {
      let y = base + (this.shape.foot ? depth * 0.16 : 0.1);
      let turn = 0.4;
      const ceiling = base + depth * (this.shape.foot ? 0.8 : 0.9);
      while (true) {
        const r = this.radiusAt(y + 1.2);
        const pair = r > 3.4;
        const size = pair ? r * 0.76 : Math.min(3, r * 1.18);
        if (y + size > ceiling) break;
        (pair ? [-0.54, 0.54] : [0]).forEach((side) => {
          const mesh = cube(size);
          mesh.position.set(Math.cos(turn) * side * size, y + size / 2 + (side > 0 ? 0.25 : 0), Math.sin(turn) * side * size);
          mesh.rotation.set(0, -turn + side * 0.2, side * 0.1);
          pieces.push(mesh);
          this.iceVolume += size ** 3 * 0.9;
        });
        y += size * 1.03;
        turn += 1.1;
      }
      this.iceTop = y - base;
    }
    pieces.forEach((mesh) => {
      mesh.userData.rest = mesh.position.y;
      this.contents.add(mesh);
    });
    this.ice = pieces;
    this.iceKind = kind;
    this.refresh();
    return pieces;
  }

  removeIce() {
    this.ice.forEach((mesh) => this.contents.remove(mesh));
    this.ice = [];
    this.iceVolume = 0;
  }

  // --- Drawing ------------------------------------------------------------

  refresh() {
    this.level = this.levelFor(this.ounces);
    this.surfaceY = this.shape.base + this.level;
    if (this.iceKind === "large" && this.ice[0]) {
      const cube = this.ice[0];
      cube.position.y = Math.max(cube.userData.rest, this.surfaceY - this.iceTop / 2 + 0.6);
    }
    this.floaters.forEach(({ object, share }) => {
      object.position.y = this.shape.base + 0.25 + Math.max(0, this.level - 0.3) * share;
    });
    this.paint();
    this.shapeLiquid();
  }

  // Colours the liquid from bottom to top, softening where layers meet.
  paint() {
    const total = this.ounces;
    if (!total) return;
    const mixedRgba = this.blended && this.mixed ? liquidRgba(this.blended) : null;
    const bands = [];
    let below = 0;
    this.layers.forEach((layer) => {
      const rgba = liquidRgba(layer);
      const start = below;
      below += layer.ounces;
      bands.push({
        start: this.levelFor(start) / this.level,
        end: this.levelFor(below) / this.level,
        rgba: mixedRgba && !layer.foam ? rgba.map((v, i) => v + (mixedRgba[i] - v) * this.mixed) : rgba,
        foam: layer.foam,
      });
    });
    const data = this.shades.image.data;
    for (let i = 0; i < SHADES; i += 1) {
      const v = i / (SHADES - 1);
      const current = Math.max(0, bands.findIndex((band) => v <= band.end + 1e-6));
      const band = bands[current];
      const next = bands[current + 1];
      const soft = next && !next.foam ? 0.07 : 0.012;
      const edge = next ? Math.max(0, 1 - (band.end - v) / soft) : 0;
      for (let c = 0; c < 4; c += 1) {
        data[i * 4 + c] = 255 * (next ? band.rgba[c] + (next.rgba[c] - band.rgba[c]) * edge * edge : band.rgba[c]);
      }
    }
    this.shades.needsUpdate = true;
  }

  shapeLiquid() {
    this.liquid.visible = this.level > 0.01;
    if (!this.liquid.visible) return;
    const { base } = this.shape;
    const position = this.liquid.geometry.attributes.position;
    const put = (row, r, y, lean) => {
      for (let s = 0; s < SEGMENTS; s += 1) {
        const angle = (s / SEGMENTS) * Math.PI * 2;
        const x = Math.cos(angle) * r;
        const z = Math.sin(angle) * r;
        position.setXYZ(row * SEGMENTS + s, x, y + (this.tilt.x * x + this.tilt.y * z) * lean, z);
      }
    };
    for (let row = 0; row <= ROWS; row += 1) {
      const share = row / ROWS;
      const y = base + this.level * share;
      put(row, Math.max(0.01, this.radiusAt(y) - 0.03), y, share ** 3);
    }
    const top = this.radiusAt(this.surfaceY) - 0.03;
    for (let ring = 0; ring <= RINGS; ring += 1) put(ROWS + 1 + ring, Math.max(0.001, top * (1 - ring / RINGS)), this.surfaceY, 1);
    position.needsUpdate = true;
    this.liquid.geometry.computeVertexNormals();
  }

  nudge(x, z) {
    this.tiltSpeed.x += x;
    this.tiltSpeed.y += z;
  }

  update(dt, time) {
    // The surface swings back and forth like a damped spring.
    this.tiltSpeed.addScaledVector(this.tilt, -90 * dt).multiplyScalar(Math.exp(-2.6 * dt));
    this.tilt.addScaledVector(this.tiltSpeed, dt);
    this.tilt.clampLength(0, 0.32);
    if (this.level && this.tilt.lengthSq() + this.tiltSpeed.lengthSq() > 1e-5) this.shapeLiquid();

    this.bubbles.visible = this.fizzy && this.level > 0.5;
    if (!this.bubbles.visible) return;
    const position = this.bubbles.geometry.attributes.position;
    this.bubbleSeeds.forEach(([offset, angle, spread, speed], i) => {
      const share = (offset + time * speed) % 1;
      const y = this.shape.base + this.level * share;
      const r = (this.radiusAt(y) - 0.12) * (0.55 + 0.45 * spread);
      const sway = angle + Math.sin(time * 2 + offset * 20) * 0.04;
      position.setXYZ(i, Math.cos(sway) * r, y, Math.sin(sway) * r);
    });
    position.needsUpdate = true;
  }
}

// Bottles, fruit, tools, and garnishes, all built in code. Each ingredient
// model is a group standing on y = 0. Pourable ones carry `mouth`, the point
// (radius, height) that liquid leaves from.
import * as THREE from "three";
import { canvasTexture } from "./stage.js";
import { glassMaterial, liquidMaterial, solid } from "./materials.js";

const lathe = (points, material, segments = 48) =>
  new THREE.Mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments), material);

const fruitColors = {
  lemon: { rind: "#f2c92e", pith: "#fff7d8", flesh: "#f7e27a", line: "#fffbe6" },
  lime: { rind: "#5b9a35", pith: "#eef4d3", flesh: "#b9d56a", line: "#f4f9dc" },
  orange: { rind: "#ee8420", pith: "#fff0d2", flesh: "#f79a2e", line: "#ffe0ab" },
  grapefruit: { rind: "#f0a24e", pith: "#fdeedd", flesh: "#e8645a", line: "#fbc9bd" },
};
const fruitSize = { lemon: 2.7, lime: 2.3, orange: 3.4, grapefruit: 4.2 };

function citrusFace(fruit) {
  const { rind, pith, flesh, line } = fruitColors[fruit];
  return canvasTexture(256, 256, (ctx) => {
    const disc = (r, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(128, 128, r, 0, Math.PI * 2);
      ctx.fill();
    };
    disc(128, rind);
    disc(119, pith);
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2;
      const b = ((i + 1) / 10) * Math.PI * 2;
      const mid = (a + b) / 2;
      ctx.fillStyle = flesh;
      ctx.strokeStyle = flesh;
      ctx.lineJoin = "round";
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(mid) * 18, 128 + Math.sin(mid) * 18);
      ctx.arc(128, 128, 98, a + 0.1, b - 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = line;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 1.4;
      for (let k = 0; k < 9; k += 1) {
        const angle = a + 0.12 + Math.random() * (b - a - 0.24);
        const r = 40 + Math.random() * 40;
        ctx.beginPath();
        ctx.moveTo(128 + Math.cos(angle) * r, 128 + Math.sin(angle) * r);
        ctx.lineTo(128 + Math.cos(angle) * (r + 16), 128 + Math.sin(angle) * (r + 16));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  });
}

export function citrusWheel(fruit, radius = 2) {
  const face = new THREE.MeshStandardMaterial({ map: citrusFace(fruit), roughness: 0.35 });
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.35, 48), [solid(fruitColors[fruit].rind), face, face]);
  wheel.rotation.x = Math.PI / 2;
  const group = new THREE.Group();
  group.add(wheel);
  return group;
}

function peel(fruit) {
  const { rind, pith } = fruitColors[fruit];
  const geometry = new THREE.PlaneGeometry(6.4, 1.15, 40, 4);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    const t = position.getX(i) / 6.4 + 0.5;
    const across = position.getY(i);
    const turn = t * Math.PI * 2.7;
    const taper = across * Math.sin(Math.PI * (0.08 + t * 0.84)) ** 0.4;
    position.setXYZ(i, Math.cos(turn) * 0.85, (t - 0.5) * 3.2 + taper * 0.75, Math.sin(turn) * 0.85);
  }
  geometry.computeVertexNormals();
  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(geometry, solid(rind, { side: THREE.BackSide, roughness: 0.4 })),
    new THREE.Mesh(geometry, solid(pith, { side: THREE.FrontSide })),
  );
  return group;
}

export function mintLeaf(size = 1) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(0.65, 0.35, 0.6, 1.15, 0, 1.8);
  shape.bezierCurveTo(-0.6, 1.15, -0.65, 0.35, 0, 0);
  const geometry = new THREE.ShapeGeometry(shape, 10);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    position.setZ(i, Math.abs(x) * 0.45 - (y / 1.8) ** 2 * 0.45);
  }
  geometry.computeVertexNormals();
  const leaf = new THREE.Mesh(geometry, solid("#4f9a4a", { side: THREE.DoubleSide, roughness: 0.6 }));
  leaf.scale.setScalar(size);
  return leaf;
}

export function mintSprig(tiers = 3, size = 1.3) {
  const group = new THREE.Group();
  const height = tiers * 0.95;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, height + 2, 8), solid("#5d8a45"));
  stem.position.y = (height - 2) / 2 + 1;
  group.add(stem);
  for (let tier = 0; tier < tiers; tier += 1) {
    const last = tier === tiers - 1;
    for (let i = 0; i < 4; i += 1) {
      const holder = new THREE.Group();
      const leaf = mintLeaf(size * (last ? 0.75 : 1.1 - tier * 0.12));
      leaf.rotation.x = last ? 0.45 : 1;
      holder.add(leaf);
      holder.position.y = 1 + tier * 0.95;
      holder.rotation.y = (i / 4) * Math.PI * 2 + tier * 0.75;
      group.add(holder);
    }
  }
  return group;
}

export function cucumberSlice() {
  const face = new THREE.MeshStandardMaterial({
    roughness: 0.35,
    map: canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = "#e3f0bf";
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = "#cbe19a";
      ctx.beginPath();
      ctx.arc(64, 64, 34, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#f3f6da";
      for (let i = 0; i < 15; i += 1) {
        ctx.save();
        ctx.translate(64, 64);
        ctx.rotate((i / 15) * Math.PI * 2);
        ctx.beginPath();
        ctx.ellipse(24, 0, 7, 2.6, 0, 0, 7);
        ctx.fill();
        ctx.restore();
      }
    }),
  });
  return new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.28, 32), [solid("#3f7a3a"), face, face]);
}

function cherry() {
  const group = new THREE.Group();
  const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.95, 32, 24), new THREE.MeshPhysicalMaterial({ color: "#6d0a1c", roughness: 0.15, clearcoat: 1 }));
  fruit.position.y = 0.95;
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 1.8, 0), new THREE.Vector3(0.1, 3.4, 0), new THREE.Vector3(1.2, 4.4, 0));
  group.add(fruit, new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.06, 6), solid("#6b5a2a")));
  return group;
}

function pineappleLeaves() {
  const group = new THREE.Group();
  for (let i = 0; i < 3; i += 1) {
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.5, 7, 4), solid("#3e7f43", { flatShading: true }));
    leaf.scale.z = 0.22;
    leaf.position.set((i - 1) * 0.7, 3.2 - Math.abs(i - 1) * 0.5, 0);
    leaf.rotation.z = (1 - i) * 0.24;
    group.add(leaf);
  }
  return group;
}

function pineappleWedge() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.absarc(0, 0, 3.4, Math.PI * 0.32, Math.PI * 0.68, false);
  shape.lineTo(0, 0);
  const wedge = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.55, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2 }), solid("#f6cd45", { roughness: 0.4 }));
  const rind = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.2, 8, 24, Math.PI * 0.38), solid("#9a6b26", { roughness: 0.9 }));
  rind.rotation.z = Math.PI * 0.31;
  rind.position.z = 0.28;
  const group = new THREE.Group();
  group.add(wedge, rind);
  return group;
}

function bean() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), solid("#2f170c", { roughness: 0.4 }));
  mesh.scale.set(1, 0.5, 0.68);
  const crease = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.05, 0.07), solid("#120804"));
  crease.position.y = 0.2;
  const group = new THREE.Group();
  group.add(mesh, crease);
  return group;
}

function scatter(count, radius, make) {
  const group = new THREE.Group();
  for (let i = 0; i < count; i += 1) {
    const piece = make(i);
    const r = radius * Math.sqrt(Math.random());
    const angle = Math.random() * Math.PI * 2;
    piece.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
    group.add(piece);
  }
  return group;
}

export function bitterDots(radius) {
  const material = solid("#7a2413", { roughness: 0.3 });
  return scatter(6, radius, () => {
    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 18), material);
    dot.scale.setScalar(0.6 + Math.random() * 0.7);
    return dot;
  });
}

// Builds a garnish already posed for this glass.
export function garnish(key, vessel) {
  const { rimY, rimR, surfaceY } = vessel;
  const group = new THREE.Group();
  const place = (object, x, y, z, [rx, ry, rz] = [0, 0, 0]) => {
    object.position.set(x, y, z);
    object.rotation.set(rx, ry, rz);
    group.add(object);
  };
  const iced = vessel.ice.length > 0;
  const resting = iced ? Math.max(surfaceY, ...vessel.ice.map((mesh) => mesh.position.y + (vessel.iceKind === "crushed" ? 0.3 : 0.9))) : surfaceY;
  if (key.endsWith("-wheel")) {
    const fruit = key.replace("-wheel", "");
    const size = { lime: 1.7, orange: 2.3, grapefruit: 2.6 }[fruit];
    place(citrusWheel(fruit, size), rimR * 0.92, rimY + size * 0.35, 0.3, [0, 0.35, -0.2]);
  } else if (key.endsWith("-peel")) {
    place(peel(key.replace("-peel", "")), rimR * 0.62, iced ? resting + 0.5 : rimY - 0.1, rimR * 0.35, [0.2, 0.4, -1.05]);
  } else if (key === "cherry") {
    place(cherry(), rimR * 0.15, Math.max(vessel.shape.base + 0.1, surfaceY - 1.35), 0, [0, 0, -0.35]);
  } else if (key === "mint") {
    place(mintSprig(3, 1.15), -rimR * 0.45, resting - 0.9, rimR * 0.2, [0.15, 0, 0.28]);
  } else if (key === "coffee-beans") {
    [0, 1, 2].forEach((i) => {
      const angle = (i / 3) * Math.PI * 2 + 0.5;
      place(bean(), Math.cos(angle) * 0.75, surfaceY + 0.12, Math.sin(angle) * 0.75, [0, -angle, 0]);
    });
  } else if (key === "nutmeg") {
    const speck = solid("#6d3f1d", { roughness: 1 });
    const dust = scatter(70, rimR * 0.7, () => new THREE.Mesh(new THREE.TetrahedronGeometry(0.07 + Math.random() * 0.08), speck));
    dust.children.forEach((piece) => { piece.position.y = Math.random() * 0.25; });
    place(dust, 0, resting + 0.15, 0);
  } else if (key === "pineapple-wedge") {
    place(pineappleWedge(), rimR * 0.9, rimY - 1.4, 0, [0, 0.3, -0.25]);
  } else if (key === "pineapple-leaves") {
    place(pineappleLeaves(), -rimR * 0.35, rimY - 1.5, -rimR * 0.2, [0, 0.2, 0.2]);
  }
  return group;
}

export function saltRim(vessel) {
  const rim = new THREE.Group();
  const material = solid("#ffffff", { roughness: 0.95 });
  const grain = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  const grains = new THREE.InstancedMesh(grain, material, 420);
  const placeholder = new THREE.Object3D();
  for (let i = 0; i < 420; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const r = vessel.rimR + 0.12 + Math.random() * 0.2;
    placeholder.position.set(Math.cos(angle) * r, vessel.rimY - Math.random() ** 1.6 * 0.8 + 0.08, Math.sin(angle) * r);
    placeholder.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    placeholder.updateMatrix();
    grains.setMatrixAt(i, placeholder.matrix);
  }
  rim.add(grains);
  return rim;
}

export function shakerTin() {
  const metal = new THREE.MeshStandardMaterial({ color: 0xd7dadb, metalness: 1, roughness: 0.2, side: THREE.DoubleSide });
  const tin = lathe([[4.75, 0], [4.8, 0.3], [4.45, 7], [3.9, 9.6], [3.5, 10], [0, 10.1]], metal, 64);
  tin.renderOrder = 6;
  return tin;
}

export function barSpoon() {
  const metal = new THREE.MeshStandardMaterial({ color: 0xe0dccf, metalness: 1, roughness: 0.2 });
  const group = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 22, 10), metal);
  stem.position.y = 11.5;
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 14), metal);
  bowl.scale.set(0.75, 1, 0.3);
  bowl.position.y = 0.7;
  group.add(stem, bowl);
  return group;
}

// --- Ingredients -----------------------------------------------------------

function label(name, accent, radius, height, y) {
  const texture = canvasTexture(512, Math.round((512 * height) / (radius * 2.3)), (ctx, w, h) => {
    ctx.fillStyle = "#f6ecd9";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, w, h * 0.09);
    ctx.fillRect(0, h * 0.91, w, h * 0.09);
    ctx.fillStyle = "#1f1b17";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const words = name.charAt(0).toUpperCase() + name.slice(1);
    const lines = words.length > 9 ? words.split(" ") : [words];
    let size = Math.min(110, (h * 0.68) / lines.length);
    ctx.font = `700 ${size}px Georgia, serif`;
    const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
    size *= Math.min(1, (w * 0.86) / widest);
    ctx.font = `700 ${size}px Georgia, serif`;
    lines.forEach((line, i) => ctx.fillText(line, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.05));
  });
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius + 0.05, radius + 0.05, height, 40, 1, true, -1.15, 2.3),
    new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85 }),
  );
  mesh.position.y = y;
  mesh.renderOrder = 7;
  return mesh;
}

// Outlines as [radius, height] from the base up, the fill line, and the label.
const bottles = {
  spirit: { outline: [[2.3, 0], [2.4, 0.3], [2.4, 9.8], [2.1, 10.8], [0.95, 12.2], [0.8, 13], [0.8, 16]], fill: 9.4, label: [4.6, 5.2], cap: ["#2b211a", 1.5] },
  liqueur: { outline: [[1.9, 0], [2.1, 0.3], [2.3, 8.6], [2.2, 9.4], [0.9, 10.4], [0.75, 11], [0.75, 14.6]], fill: 8.6, label: [4, 4.8], cap: ["#a67a2c", 1.4] },
  wine: { outline: [[2, 0], [2.1, 0.3], [2.1, 9.4], [1.7, 11], [0.95, 12.8], [0.75, 14], [0.75, 17]], fill: 9.6, label: [4.4, 4.8], cap: ["#5c1a28", 2.4] },
  sparkling: { outline: [[2.4, 0], [2.5, 0.3], [2.5, 7.6], [2.1, 9.6], [1.1, 12.4], [0.85, 14], [0.95, 17]], fill: 9, label: [3.6, 4.2], cap: ["#c9a24b", 4], glass: 0x2f4a2c, tint: 0.55 },
  syrup: { outline: [[1.6, 0], [1.7, 0.2], [1.7, 6], [1.4, 7], [0.75, 7.8], [0.75, 9.2]], fill: 5.9, label: [2.8, 3.3], cap: ["#b98a5a", 1] },
  carafe: { outline: [[2.3, 0], [2.6, 0.6], [2.7, 4], [1.9, 7.6], [1.25, 9.4], [1.3, 10.6], [1.8, 12.2]], fill: 7.4, label: [2.7, 2.9] },
  juice: { outline: [[1.7, 0], [1.95, 0.5], [2, 3.2], [1.4, 5.8], [1, 7], [1.05, 7.8], [1.4, 8.8]], fill: 5.2, label: [2, 2.2] },
  carton: { outline: [[1.9, 0], [2, 0.3], [2, 6.4], [1.2, 8.4], [1.05, 9], [1.2, 10.2]], fill: 7.2, label: [2.8, 3.4] },
};

function bottle(shape, name, look) {
  const spec = bottles[shape];
  const group = new THREE.Group();
  const top = spec.outline.at(-1);
  const inner = [[0, 0.25]];
  const radiusAt = (y) => {
    const next = spec.outline.findIndex(([, height]) => height >= y);
    const [r0, y0] = spec.outline[Math.max(0, next - 1)];
    const [r1, y1] = spec.outline[Math.max(0, next)];
    return y1 === y0 ? r1 : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  };
  for (let y = 0.25; y <= spec.fill; y += spec.fill / 24) inner.push([radiusAt(y) - 0.16, y]);
  inner.push([0, inner.at(-1)[1]]);
  const liquid = lathe(inner, liquidMaterial(look));
  liquid.renderOrder = 3;
  const shell = lathe([[0, 0], ...spec.outline], glassMaterial(spec.glass ? { color: spec.glass, opacity: spec.tint, edge: 0.4 } : {}));
  shell.renderOrder = 5;
  const [height, y] = spec.label;
  const [r, g, b] = look.color;
  const pale = Math.min(r, g, b) > 0.85;
  const accent = pale ? "#24636b" : `rgb(${[r, g, b].map((v) => Math.round(v * 200)).join(",")})`;
  group.add(liquid, shell, label(name, accent, radiusAt(y), height, y));
  if (spec.cap) {
    const [color, tall] = spec.cap;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(top[0] + 0.12, top[0] + 0.12, tall, 28), solid(color, { roughness: 0.4 }));
    cap.position.y = top[1] - tall / 2 + 0.25;
    group.add(cap);
    group.userData.cap = cap;
  }
  if (look.fruit) {
    const half = citrusHalf(look.fruit);
    half.scale.setScalar(0.62);
    half.position.set(2.5, 1.1, 1.6);
    half.rotation.x = -0.5;
    group.add(half);
  }
  group.userData.mouth = { r: top[0], y: top[1] };
  return group;
}

function dropper(name, look) {
  const group = new THREE.Group();
  const accent = `rgb(${look.color.map((v) => Math.round(v * 170)).join(",")})`;
  const body = lathe([[0, 0], [1.25, 0], [1.3, 0.2], [1.3, 5], [0.6, 6], [0.6, 6.6]], new THREE.MeshPhysicalMaterial({ color: "#3a1a0c", roughness: 0.2, clearcoat: 0.6 }));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 1, 24), solid("#e9c12f"));
  cap.position.y = 7;
  group.add(body, label(name, accent, 1.3, 3.8, 2.6), cap);
  group.userData.mouth = { r: 0.6, y: 6.6 };
  group.userData.cap = cap;
  return group;
}

function can(name, look) {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: "#d9dcdc", metalness: 1, roughness: 0.25 });
  const accent = Math.min(...look.color) > 0.9 ? "#24636b" : `rgb(${look.color.map((v) => Math.round(v * 215)).join(",")})`;
  const paint = new THREE.Mesh(new THREE.CylinderGeometry(2.02, 2.02, 7.6, 48, 1, true), solid(accent, { roughness: 0.35, metalness: 0.3 }));
  paint.position.y = 4.4;
  group.add(lathe([[0, 0.2], [1.6, 0], [2, 0.6], [2, 8.2], [1.65, 9], [1.7, 9.2], [1.5, 9.05], [0, 9]], metal), paint, label(name, accent, 2.03, 4.4, 4.4));
  group.userData.mouth = { r: 1.2, y: 9 };
  return group;
}

function cup(look) {
  const group = new THREE.Group();
  const china = new THREE.MeshPhysicalMaterial({ color: "#f7f1e6", roughness: 0.2, clearcoat: 0.8, side: THREE.DoubleSide });
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.2, 10, 24), china);
  handle.position.set(2.5, 2.7, 0);
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(2.05, 40), liquidMaterial({ ...look, cloud: 1 }));
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = 3.7;
  const crema = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.08, 40), solid("#9a5f2c"));
  crema.rotation.x = -Math.PI / 2;
  crema.position.y = 3.72;
  group.add(lathe([[0, 0.6], [1.2, 0.5], [2, 1.8], [2.3, 4.4], [2.15, 4.4], [1.85, 1.9], [1.1, 0.7], [0, 0.7]], china), lathe([[0, 0.1], [2.4, 0.15], [3.7, 0.7], [3.7, 0.8], [2.4, 0.35], [0, 0.3]], china), handle, coffee, crema);
  group.userData.mouth = { r: 2.2, y: 4.4 };
  return group;
}

export function eggShell() {
  const points = Array.from({ length: 33 }, (_, i) => {
    const t = (i / 32) * Math.PI;
    return [Math.sin(t) * 2 * (1 - 0.13 * -Math.cos(t)), 2.6 - Math.cos(t) * 2.6];
  });
  const cut = 17;
  const shell = solid("#ecd3b4", { roughness: 0.75, side: THREE.DoubleSide });
  const group = new THREE.Group();
  const bottom = lathe(points.slice(0, cut + 1), shell);
  const top = lathe(points.slice(cut), shell);
  group.add(bottom, top);
  group.userData.parts = [bottom, top];
  group.userData.mouth = { r: 1.8, y: 2.6 };
  return group;
}

function citrusHalf(fruit, flip = false) {
  const size = fruitSize[fruit];
  const group = new THREE.Group();
  const dome = new THREE.SphereGeometry(size, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2);
  const position = dome.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    // Lemons and limes come to a point at the ends.
    if (fruit === "lemon" || fruit === "lime") position.setY(i, y * 1.12 + Math.max(0, y / size - 0.85) * size * 0.9);
  }
  dome.computeVertexNormals();
  const rind = new THREE.Mesh(dome, new THREE.MeshPhysicalMaterial({ color: fruitColors[fruit].rind, roughness: 0.42, clearcoat: 0.25, bumpMap: peelBumps(), bumpScale: 1.2 }));
  rind.rotation.x = Math.PI;
  const face = new THREE.Mesh(new THREE.CircleGeometry(size, 48), new THREE.MeshPhysicalMaterial({ map: citrusFace(fruit), roughness: 0.3, clearcoat: 0.5 }));
  face.rotation.x = -Math.PI / 2;
  group.add(rind, face);
  if (flip) group.rotation.x = Math.PI;
  return group;
}

const peelBumps = () => {
  const texture = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = "#999";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i += 1) {
      ctx.fillStyle = Math.random() > 0.4 ? "#777" : "#aaa";
      ctx.beginPath();
      ctx.arc(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 1.6, 0, 7);
      ctx.fill();
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 2);
  return texture;
};

function wholeCitrus(fruit) {
  const size = fruitSize[fruit];
  const group = new THREE.Group();
  const halves = [citrusHalf(fruit), citrusHalf(fruit, true)];
  halves.forEach((half) => {
    const turn = new THREE.Group();
    turn.add(half);
    turn.position.y = size;
    turn.rotation.z = Math.PI / 2;
    group.add(turn);
  });
  group.userData.halves = group.children.slice();
  return group;
}

function ginger() {
  const group = new THREE.Group();
  const skin = solid("#c89a5b", { roughness: 0.9 });
  [[0, 1.5, 0, 2.6, 1.4, 1.5, 0.1], [2.7, 1.9, 0.2, 1.7, 1.1, 1.2, 0.5], [-2.5, 1.4, 0.3, 1.8, 1.1, 1.2, -0.3], [0.8, 3, 0, 1, 1.6, 1, -0.2], [-1.6, 2.7, -0.2, 0.9, 1.3, 0.9, 0.4]].forEach(([x, y, z, sx, sy, sz, tilt]) => {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), skin);
    knob.position.set(x, y, z);
    knob.scale.set(sx, sy, sz);
    knob.rotation.z = tilt;
    group.add(knob);
  });
  return group;
}

function nutmeg() {
  const group = new THREE.Group();
  const shell = solid("#8a5a34", { roughness: 0.9 });
  [[-1.4, 0, 0.2], [1.5, 0.6, -0.4], [0.2, 1.8, 1.6]].forEach(([x, z, turn]) => {
    const seed = new THREE.Mesh(new THREE.SphereGeometry(1.25, 28, 20), shell);
    seed.scale.set(1.3, 1, 1);
    seed.position.set(x, 1.25, z);
    seed.rotation.y = turn;
    group.add(seed);
  });
  return group;
}

function saltCellar() {
  const group = new THREE.Group();
  const wood = solid("#7a4a28", { roughness: 0.7, side: THREE.DoubleSide });
  group.add(lathe([[0, 0], [2.4, 0], [3, 1], [3, 2.4], [2.7, 2.4], [2.5, 1], [0, 0.6]], wood));
  const crystal = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), solid("#ffffff", { roughness: 0.6 }), 700);
  const spot = new THREE.Object3D();
  for (let i = 0; i < 700; i += 1) {
    const r = 2.6 * Math.sqrt(Math.random());
    const angle = Math.random() * Math.PI * 2;
    spot.position.set(Math.cos(angle) * r, 1.5 + (1 - (r / 2.6) ** 2) * 1.5 * Math.random() ** 0.3, Math.sin(angle) * r);
    spot.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    spot.updateMatrix();
    crystal.setMatrixAt(i, spot.matrix);
  }
  group.add(crystal);
  return group;
}

function cucumber() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.5, 6, 12, 32), solid("#39713a", { roughness: 0.5 }));
  body.rotation.z = Math.PI / 2;
  body.position.set(-2, 1.5, -0.8);
  group.add(body);
  [0, 1, 2].forEach((i) => {
    const slice = cucumberSlice();
    slice.position.set(2.2 + i * 1.5, 1.45, 1.4 + i * 0.35);
    slice.rotation.set(Math.PI / 2 - 0.25, 0, -0.25);
    group.add(slice);
  });
  return group;
}

export function ingredientModel(name, look) {
  const { shape } = look;
  if (bottles[shape]) return bottle(shape, name, look);
  if (shape === "dropper") return dropper(name, look);
  if (shape === "can") return can(name, look);
  if (shape === "cup") return cup(look);
  if (shape === "egg") return eggShell();
  if (fruitColors[shape]) return wholeCitrus(shape);
  if (shape === "mint") return mintSprig(4, 1.5);
  if (shape === "cucumber") return cucumber();
  if (shape === "ginger") return ginger();
  if (shape === "nutmeg") return nutmeg();
  if (shape === "salt") return saltCellar();
  return cherry();
}

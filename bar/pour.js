import * as THREE from "three";
import { liquidRgba } from "./materials.js";

const TILT = 1.85;

// The falling stream between a mouth and a surface.
export class Stream {
  constructor(scene) {
    const geometry = new THREE.CylinderGeometry(0.2, 0.13, 1, 14, 1, true);
    geometry.translate(0, -0.5, 0);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ transparent: true, roughness: 0.05 }));
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  show(look, from, toY, width = 1) {
    const [r, g, b, a] = liquidRgba(look);
    this.mesh.material.color.setRGB(r, g, b, THREE.SRGBColorSpace);
    this.mesh.material.emissive.copy(this.mesh.material.color).multiplyScalar(0.3);
    this.mesh.material.opacity = Math.max(0.55, a);
    this.mesh.position.set(...from);
    this.mesh.scale.set(width, Math.max(0.01, from[1] - toY), width);
    this.mesh.visible = true;
  }

  hide() {
    this.mesh.visible = false;
  }
}

// Where to put something, and how far to turn it, so that its mouth ends up
// at the given point while it pours to the right.
export function pourPose(mouth, [x, y, z], tilt = TILT) {
  const sin = Math.sin(tilt);
  const cos = Math.cos(tilt);
  const lip = { x: mouth.r, y: mouth.y };
  return { position: [x - (lip.x * cos + lip.y * sin), y - (-lip.x * sin + lip.y * cos), z], tilt: -tilt };
}

export function moveTo(stage, object, position, tilt, seconds) {
  const from = object.rotation.z;
  return Promise.all([
    stage.move(object, position, seconds),
    stage.animate(seconds, (t) => { object.rotation.z = from + (tilt - from) * t; }),
  ]);
}

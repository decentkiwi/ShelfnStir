import * as THREE from "three";

// Clear glass without the cost of real refraction: nearly invisible face-on,
// brighter toward the edges and wherever it catches a light.
export function glassMaterial({ color = 0xe4f2f2, opacity = 0.07, edge = 0.5, side = THREE.DoubleSide } = {}) {
  const material = new THREE.MeshPhysicalMaterial({
    color, opacity, side, transparent: true, roughness: 0.03, metalness: 0, envMapIntensity: 1.5, depthWrite: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.edge = { value: edge };
    shader.fragmentShader = `uniform float edge;\n${shader.fragmentShader}`.replace(
      "#include <opaque_fragment>",
      `float facing = abs(dot(normalize(normal), normalize(vViewPosition)));
      float shine = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
      diffuseColor.a = clamp(opacity + edge * pow(1.0 - facing, 2.4) + smoothstep(0.55, 2.2, shine) * 0.75, 0.0, 1.0);
      #include <opaque_fragment>`,
    );
  };
  material.customProgramCacheKey = () => `glass-${edge}`;
  return material;
}

export function iceMaterial() {
  const material = glassMaterial({ color: 0xe9f7fb, opacity: 0.3, edge: 0.4, side: THREE.FrontSide });
  material.emissive.set(0x9fc4cf);
  material.emissiveIntensity = 0.28;
  material.roughness = 0.12;
  return material;
}

export function solid(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...options });
}

// How a liquid with this transmitted colour and cloudiness looks: [r, g, b, a].
export function liquidRgba({ color, cloud }) {
  const [r, g, b] = color;
  const lightness = 0.3 * r + 0.55 * g + 0.15 * b;
  const saturation = Math.max(r, g, b) - Math.min(r, g, b);
  const clear = 0.2 + 0.72 * Math.min(1, (1 - lightness) * 0.9 + saturation * 0.6);
  const alpha = clear + (0.97 - clear) * Math.min(1, cloud * 1.35);
  return [r, g, b, alpha];
}

export function liquidMaterial(liquid) {
  const [r, g, b, a] = liquidRgba(liquid);
  const color = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  return new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.22, opacity: a, transparent: true, roughness: 0.12 });
}

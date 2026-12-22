// What the racers are made of: one coat material for fur, eyes, brass and
// lantern glass, and (on a TV or desktop) real fur over it.
//
// scripts/blender/critters.py paints each vertex and stores two more numbers in
// its texture coordinate: how long the fur is there, and the finish (0 matte,
// 0.5 glossy, 1 glowing). The fur itself is SHELLS: the same skin drawn seven
// more times, each a little further out, thinned to strands by a noise that is
// fixed to the skin. One instanced draw per racer, moved by the same bones.

import * as THREE from 'three';

/** Fur length stored as 1.0 (sculpt.py FUR_MAX), in model units. */
const FUR_MAX = 0.1;
const SHELLS = 7;

export interface CoatUniforms {
  uTime: { value: number };
  /** Fur standing up: 1 at rest, more when startled. */
  uPuff: { value: number };
  /** 1 while shells grow over the skin, which is then the shaded undercoat. */
  uFurred: { value: number };
  /** The lantern: 1 lit, 0 asleep. */
  uGlow: { value: number };
}

export const coatUniforms = (): CoatUniforms => ({
  uTime: { value: 0 },
  uPuff: { value: 1 },
  uFurred: { value: 0 },
  uGlow: { value: 1 },
});

const VERTEX_PARS = /* glsl */ `
  varying vec2 vCoat;
  varying vec3 vRest;
  uniform float uTime, uPuff;
  #ifdef COAT_SHELL
    attribute float aShell;
    varying float vShell;
  #endif`;

const VERTEX = /* glsl */ `
  vCoat = uv;
  vRest = position;
  #ifdef COAT_SHELL
    vShell = aShell;
    float furLen = uv.x * ${FUR_MAX.toFixed(2)} * uPuff;
    // Combed back and down along the skin, tips drooping and stirring in the wind.
    vec3 comb = vec3(0.22 * sin(uTime * 1.7 + position.z * 9.0 + position.y * 5.0), -0.5, 1.0);
    comb -= normal * dot(comb, normal);
    // The shells grow from the low-poly twin, whose flats dip under the real skin: start a hair above.
    transformed += normal * (0.0035 + furLen * (aShell - 0.26 * aShell * aShell))
                 + comb * furLen * 0.62 * pow(aShell, 1.7) / max(uPuff, 0.5);
  #endif`;

const FRAGMENT_PARS = /* glsl */ `
  varying vec2 vCoat;
  varying vec3 vRest;
  uniform float uFurred, uGlow;
  #ifdef COAT_SHELL
    varying float vShell;
  #endif
  vec3 coatHash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }`;

const COLOUR = /* glsl */ `
  #include <color_fragment>
  float coatFur = smoothstep(0.02, 0.12, vCoat.x);
  #ifdef COAT_SHELL
    if (vCoat.x < 0.03) discard;
    // Two pixels a strand from the sofa's camera; finer when it comes in for the winner.
    vec3 strand = vRest * (vViewPosition.z > 12.0 ? 84.0 : 190.0);
    vec3 cell = floor(strand);
    vec3 jig = coatHash(cell + 71.0);
    float away = length(fract(strand) - 0.5 - (jig - 0.5) * 0.55);
    float tall = 0.45 + 0.55 * jig.z;
    float thick = 0.66 * (1.0 - vShell / tall);
    float soft = max(fwidth(away), 0.06);
    diffuseColor.a *= 1.0 - smoothstep(thick - soft, thick + soft, away);
    if (diffuseColor.a < 0.03) discard;
    // Dark at the root, bright at the tip, no two strands alike.
    diffuseColor.rgb *= mix(0.66, 1.32, vShell) * (0.82 + 0.36 * jig.x);
  #else
    // Without shells the skin carries the strokes itself.
    vec3 stroke = coatHash(floor(vRest * (vViewPosition.z > 12.0 ? vec3(95.0, 70.0, 26.0) : vec3(260.0, 200.0, 70.0))));
    diffuseColor.rgb *= mix(1.0, mix(0.86 + 0.24 * stroke.x, 0.72, uFurred), coatFur);
  #endif`;

const FINISH = /* glsl */ `
  #include <roughnessmap_fragment>
  float coatShine = smoothstep(0.25, 0.48, vCoat.y) * (1.0 - smoothstep(0.55, 0.7, vCoat.y));
  roughnessFactor = mix(roughnessFactor, 0.13, coatShine);`;

// After three has lit it: `directLight` still holds the sun, already dimmed by
// shadow and leaves. Fur scatters light round the edge, and glows when lit from behind.
const FUZZ = /* glsl */ `
  #include <lights_fragment_end>
  {
    vec3 toEye = normalize(vViewPosition);
    float edge = pow(clamp(1.0 - dot(normal, toEye), 0.0, 1.0) + 1e-4, 2.5);
    #if NUM_DIR_LIGHTS > 0
      float lit = dot(normal, directLight.direction);
      float through = clamp(-dot(toEye, directLight.direction) * 0.5 + 0.5, 0.0, 1.0);
      vec3 sun = directLight.color * RECIPROCAL_PI;
      float wrap = clamp((lit + 0.5) / 1.5, 0.0, 1.0) - clamp(lit, 0.0, 1.0);
      reflectedLight.directDiffuse += sun * coatFur * (
        diffuseColor.rgb * wrap * 0.55
        + (diffuseColor.rgb * 0.8 + 0.07) * edge * (0.35 + 1.1 * through) * clamp(lit + 0.7, 0.0, 1.0));
    #endif
    // A thin pale line round every animal, sun or shade: two side by side stay two,
    // and a dark one never sinks into a dark hedge.
    float rim = smoothstep(0.62, 0.92, 1.0 - clamp(dot(normal, toEye), 0.0, 1.0));
    reflectedLight.indirectDiffuse += edge * diffuseColor.rgb * 0.5 + rim * vec3(0.34, 0.31, 0.26) * (0.35 + 0.65 * coatFur);
  }`;

const GLOW = /* glsl */ `
  #include <emissivemap_fragment>
  // A hit flushes the edges red rather than painting the whole animal.
  totalEmissiveRadiance *= 0.25 + 0.75 * pow(clamp(1.0 - abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0) + 1e-4, 1.5);
  totalEmissiveRadiance += diffuseColor.rgb * smoothstep(0.7, 0.95, vCoat.y) * 2.6 * uGlow;`;

function teach(material: THREE.MeshStandardMaterial, uniforms: CoatUniforms, shell: boolean): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const define = shell ? '#define COAT_SHELL\n' : '';
    shader.vertexShader = define + shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`);
    shader.fragmentShader = define + shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', FINISH)
      .replace('#include <emissivemap_fragment>', GLOW)
      .replace('#include <lights_fragment_end>', FUZZ);
  };
  material.customProgramCacheKey = () => (shell ? 'racer-shell' : 'racer-coat');
  material.needsUpdate = true;
}

/** One shell geometry per species, shared by every racer wearing it. */
const shellGeometries = new WeakMap<THREE.BufferGeometry, THREE.InstancedBufferGeometry>();

function shellGeometry(thin: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  let geom = shellGeometries.get(thin);
  if (geom) return geom;
  geom = new THREE.InstancedBufferGeometry();
  for (const name of Object.keys(thin.attributes)) geom.setAttribute(name, thin.getAttribute(name));
  // Only the triangles that grow fur: not eyes, nose, brass or quills.
  const fur = thin.getAttribute('uv');
  const src = thin.index!;
  const index: number[] = [];
  for (let i = 0; i < src.count; i += 3) {
    const tri = [src.getX(i), src.getX(i + 1), src.getX(i + 2)];
    if (tri.some((v) => fur.getX(v) > 0.03)) index.push(...tri);
  }
  geom.setIndex(index);
  geom.setAttribute(
    'aShell',
    new THREE.InstancedBufferAttribute(Float32Array.from({ length: SHELLS }, (_, i) => (i + 1) / SHELLS), 1),
  );
  geom.instanceCount = SHELLS;
  thin.addEventListener('dispose', () => geom.dispose());
  shellGeometries.set(thin, geom);
  return geom;
}

/** Teach a coat its finish. `coat.material` must already be this racer's own. */
export function dressCoat(coat: THREE.SkinnedMesh, uniforms: CoatUniforms): void {
  teach(coat.material as THREE.MeshStandardMaterial, uniforms, false);
}

/** Grow fur on a dressed coat: a second mesh on the same bones, from the same animal in fewer triangles (`thin`). */
export function growFur(coat: THREE.SkinnedMesh, thin: THREE.BufferGeometry, uniforms: CoatUniforms): THREE.SkinnedMesh {
  const skin = coat.material as THREE.MeshStandardMaterial;
  const material = skin.clone();
  material.transparent = true;
  // One flash, one fade: the shells follow whatever the rig does to the skin.
  material.emissive = skin.emissive;
  teach(material, uniforms, true);
  const fur = new THREE.SkinnedMesh(shellGeometry(thin), material);
  fur.name = 'fur';
  fur.bind(coat.skeleton, coat.bindMatrix);
  fur.frustumCulled = false;
  fur.receiveShadow = coat.receiveShadow;
  fur.renderOrder = 1;
  fur.userData.noAO = true;
  fur.onBeforeRender = () => {
    material.opacity = skin.opacity;
    material.emissiveIntensity = skin.emissiveIntensity;
  };
  coat.parent!.add(fur);
  uniforms.uFurred.value = 1;
  return fur;
}

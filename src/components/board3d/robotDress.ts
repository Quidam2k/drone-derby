// What the classic board puts on a robot over its bare rig (#8435, glow-up 3
// P4): a bigger body, richer paint, a pool of its own colour on the deck so you
// can find it from the sofa, and soot that builds with its damage.
//
// Kept out of RobotRig because the hex board drives the same rig and wants none
// of it.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { facingArrow } from './facingArrow';
import { SEAT_COLORS } from './robots';
import { NOISE } from './surfaces';

/** Fills the tile: the widest bot (Tack) and the longest (Zephyr) just reach its edges. */
export const ROBOT_SCALE = 1.36;
/** Damage at which a robot trails smoke, and at which it also spits sparks. */
export const SMOKES_AT = 3;
export const SPARKS_AT = 6;
/** Damage that destroys a robot; soot is at its darkest just before. */
const WRECKED_AT = 10;

/** The finish of bodywork, which is also how the shader knows it. */
const PAINT = { roughness: 0.26, metalness: 0.35 };
/** How rough a coat gets under full soot. */
const SOOTY = 0.9;

/** How dark the soot is, 0 (clean) to 1. */
export function sootLevel(damage: number): number {
  return Math.min(1, Math.max(0, damage) / (WRECKED_AT - 1));
}

const HALO = new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2);

function haloMaterial(color: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Premultiplied: the glow adds light, and the shadow under the robot takes it away.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uColor: { value: new THREE.Color(color) } },
    vertexShader: `
      varying vec2 vP;
      void main() {
        vP = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec2 vP;
      void main() {
        float r = length(vP);
        float pool = pow(max(0.0, 1.0 - r), 1.5) * 0.3;
        float ring = smoothstep(0.035, 0.0, abs(r - 0.6)) * 0.8;
        float shade = 0.85 * (1.0 - smoothstep(0.2, 0.58, r));
        gl_FragColor = vec4(uColor * (pool * (1.0 - shade) + ring), shade);
      }`,
  });
}

/** Light lying on the floor, not a sheet of paper over it: faint, soft on every side. */
function headlightMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { opacity: { value: 1 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float opacity;
      varying vec2 vUv;
      void main() {
        float wide = mix(0.3, 1.0, vUv.y);
        float across = max(0.0, 1.0 - abs(vUv.x * 2.0 - 1.0) / wide);
        float light = across * across * (3.0 - 2.0 * across) * pow(max(0.0, 1.0 - vUv.y), 1.3) * smoothstep(0.0, 0.12, vUv.y);
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.58) * light * 0.34 * opacity, 1.0);
      }`,
  });
}

/**
 * Bodywork is whatever wears the seat's colour. ACES washes a pale colour out,
 * so it goes on deeper than it should read, under a gloss coat.
 */
function paintwork(material: THREE.MeshStandardMaterial, seat: THREE.Color): { color: THREE.Color; roughness: number; metalness: number } {
  const color = material.color.clone();
  if (color.getHex() !== seat.getHex()) return { color, roughness: material.roughness, metalness: material.metalness };
  // The green is dark already, and the deck is darker: it goes the other way.
  const { l } = seat.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  return { color: color.offsetHSL(0, 0.06, l < 0.42 ? 0.1 : -0.1), ...PAINT };
}

const seatColor = (look: number) => new THREE.Color(SEAT_COLORS[look % SEAT_COLORS.length]);

/**
 * The same chassis with every moving part drawn in one go: each paint and metal
 * becomes a colour and a finish on the vertices. A bot is 10 to 31 meshes, twice
 * over with its shadow; this makes it 3 to 8. The eyes stay apart (they blink).
 * Only for a robot that goes through `dressRobot`, which reads the finish.
 */
export function oneCoat(chassis: THREE.Group, look: number): THREE.Group {
  const seat = seatColor(look);
  const out = chassis.clone(true);
  const parts: THREE.Object3D[] = [];
  out.traverse((o) => parts.push(o));
  for (const part of parts) {
    const plain = part.children.filter((o): o is THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      return !!m?.isMeshStandardMaterial && m.emissive.getHex() === 0 && !m.transparent;
    });
    if (plain.length < 2) continue;
    const geometries = plain.map((mesh) => {
      mesh.updateMatrix();
      // Some parts are indexed and some are not; a merge wants them all alike.
      const g = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(mesh.matrix);
      const { color, roughness, metalness } = paintwork(mesh.material, seat);
      const n = g.getAttribute('position').count;
      g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => color.toArray()).flat(), 3));
      g.setAttribute('aFinish', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [roughness, metalness]).flat(), 2));
      return g;
    });
    const merged = mergeGeometries(geometries, false);
    for (const g of geometries) g.dispose();
    if (!merged) continue; // unlike parts: leave this one as it was
    part.remove(...plain);
    // Its roughness is how sooty it is; the finish itself is on the vertices.
    const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0, metalness: 0 }));
    mesh.castShadow = true;
    part.add(mesh);
  }
  return out;
}

/**
 * What use does to a coat: seams between panels, chips down to the steel, a
 * gloss that isn't even, and rubber (anything black that isn't metal) with no
 * gloss at all. Measured in the part's own space, so it moves with the part.
 */
const WEAR = `
  float ddRough = vFinish.x;
  float ddChip = 0.0;
  if (abs(vFinish.x - ${PAINT.roughness}) < 0.01 && abs(vFinish.y - ${PAINT.metalness}) < 0.01) {
    vec3 ddQ = vPart * vec3(4.6, 5.3, 4.6) + vec3(0.5, 0.31, 0.27);
    vec3 ddW = fwidth(ddQ);
    vec3 ddLine = (1.0 - smoothstep(vec3(0.0), max(ddW * 1.3, vec3(0.03)), abs(fract(ddQ) - 0.5))) * smoothstep(vec3(0.002), vec3(0.01), ddW);
    // From far off a seam is thinner than a pixel and would only be noise.
    float ddSeam = max(ddLine.x, max(ddLine.y, ddLine.z)) * (1.0 - smoothstep(0.12, 0.3, max(ddW.x, max(ddW.y, ddW.z))));
    vec2 ddAt = vPart.xz * 7.0 + vPart.y * vec2(9.3, 6.1);
    float ddWorn = ddNoise(ddAt) * 0.6 + ddNoise(ddAt * 3.3 + 4.0) * 0.4;
    ddChip = smoothstep(0.73, 0.78, ddWorn);
    diffuseColor.rgb *= (0.86 + 0.24 * ddWorn) * (1.0 - 0.6 * ddSeam);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.29, 0.28), ddChip);
    ddRough = clamp(0.14 + 0.36 * ddWorn + 0.3 * ddSeam, 0.1, 1.0);
  } else if (vFinish.y < 0.3 && dot(diffuseColor.rgb, vec3(0.333)) < 0.05) ddRough = 0.88;`;

/** A thin edge of the robot's own colour, so a dark one still stands off a dark floor. */
function rimLight(material: THREE.MeshStandardMaterial, color: THREE.Color): void {
  // Blue and purple are dark however bright they are painted: they get more of it.
  const dark = 1 - Math.min(1, (color.r * 0.21 + color.g * 0.72 + color.b * 0.07) / 0.4);
  const uRim = { value: color.clone().lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(0.8 + 0.7 * dark) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = uRim;
    if (material.vertexColors) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aFinish;\nvarying vec2 vFinish;\nvarying vec3 vPart;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = aFinish;\nvPart = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec2 vFinish;\nvarying vec3 vPart;\n${NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${WEAR}`)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(mix(ddRough, 0.4, ddChip), ${SOOTY}, roughness / ${SOOTY});`)
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vFinish.y, 0.9, ddChip);');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6);`,
      );
  };
  material.customProgramCacheKey = () => (material.vertexColors ? 'dd-rim-coat-2' : 'dd-rim');
}

export interface RobotDress {
  /** `lit`: its glow is on. `facing`: its arrow shows (not once it is gone, or the race is won). */
  update(state: { damage: number; lit: boolean; facing: boolean }): void;
}

export function dressRobot(robot: THREE.Object3D, look: number): RobotDress {
  const seat = seatColor(look);
  const coats: { material: THREE.MeshStandardMaterial; clean: THREE.Color; roughness: number }[] = [];
  robot.traverse((o) => {
    const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!material?.isMeshStandardMaterial) return;
    if (!material.vertexColors) material.setValues(paintwork(material, seat));
    rimLight(material, seat);
    coats.push({ material, clean: material.color.clone(), roughness: material.roughness });
  });
  const halo = new THREE.Mesh(HALO, haloMaterial(SEAT_COLORS[look % SEAT_COLORS.length]));
  const headlight = robot.getObjectByName('headlight') as THREE.Mesh | undefined;
  if (headlight) headlight.material = headlightMaterial();
  halo.position.y = 0.066;
  halo.renderOrder = 1;
  // Not part of the glow: a sleeping or virtual robot still faces somewhere.
  const arrow = facingArrow(SEAT_COLORS[look % SEAT_COLORS.length], undefined, 0.45);
  arrow.scale.setScalar(1 / ROBOT_SCALE); // its size is in tiles
  robot.add(halo, arrow);
  robot.scale.setScalar(ROBOT_SCALE);

  let worn = 0;
  return {
    update({ damage, lit, facing }) {
      halo.visible = lit;
      arrow.visible = facing;
      const soot = sootLevel(damage);
      if (soot === worn) return;
      worn = soot;
      for (const c of coats) {
        c.material.color.copy(c.clean).multiplyScalar(1 - 0.28 * soot);
        c.material.roughness = c.roughness + (SOOTY - c.roughness) * soot;
      }
    },
  };
}

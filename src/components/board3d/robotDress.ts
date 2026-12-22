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

/** Fills the tile: the widest bot (Tack) and the longest (Zephyr) just reach its edges. */
export const ROBOT_SCALE = 1.36;
/** Damage at which a robot trails smoke, and at which it also spits sparks. */
export const SMOKES_AT = 3;
export const SPARKS_AT = 6;
/** Damage that destroys a robot; soot is at its darkest just before. */
const WRECKED_AT = 10;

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
        float shade = 0.75 * (1.0 - smoothstep(0.12, 0.56, r));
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
  return { color: color.offsetHSL(0, 0.06, l < 0.42 ? 0.1 : -0.1), roughness: 0.26, metalness: 0.35 };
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

/** A thin edge of the robot's own colour, so a dark one still stands off a dark floor. */
function rimLight(material: THREE.MeshStandardMaterial, color: THREE.Color): void {
  const uRim = { value: color.clone().lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(0.8) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = uRim;
    if (material.vertexColors) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aFinish;\nvarying vec2 vFinish;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = aFinish;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFinish;')
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(vFinish.x, ${SOOTY}, roughness / ${SOOTY});`)
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6);`,
      );
  };
  material.customProgramCacheKey = () => (material.vertexColors ? 'dd-rim-coat' : 'dd-rim');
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
  const arrow = facingArrow(SEAT_COLORS[look % SEAT_COLORS.length]);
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

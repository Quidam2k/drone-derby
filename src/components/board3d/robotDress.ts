// What the classic board puts on a robot over its bare rig (#8435, glow-up 3
// P4): a bigger body, richer paint, a pool of its own colour on the deck so you
// can find it from the sofa, and soot that builds with its damage.
//
// Kept out of RobotRig because the hex board drives the same rig and wants none
// of it.

import * as THREE from 'three';
import { SEAT_COLORS } from './robots';

/** Fills the tile: the widest bot (Tack) and the longest (Zephyr) just reach its edges. */
export const ROBOT_SCALE = 1.36;
/** Damage at which a robot trails smoke, and at which it also spits sparks. */
export const SMOKES_AT = 3;
export const SPARKS_AT = 6;
/** Damage that destroys a robot; soot is at its darkest just before. */
const WRECKED_AT = 10;

/** How dark the soot is, 0 (clean) to 1. */
export function sootLevel(damage: number): number {
  return Math.min(1, Math.max(0, damage) / (WRECKED_AT - 1));
}

const HALO = new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2);

function haloMaterial(color: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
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
        gl_FragColor = vec4(uColor * (pool + ring), 1.0);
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

/** A thin edge of the robot's own colour, so a dark one still stands off a dark floor. */
function rimLight(material: THREE.MeshStandardMaterial, color: THREE.Color): void {
  const uRim = { value: color.clone().lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(0.55) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = uRim;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6);`,
      );
  };
  material.customProgramCacheKey = () => 'dd-rim';
}

export interface RobotDress {
  update(state: { damage: number; lit: boolean }): void;
}

export function dressRobot(robot: THREE.Object3D, look: number): RobotDress {
  const seat = new THREE.Color(SEAT_COLORS[look % SEAT_COLORS.length]);
  const coats: { material: THREE.MeshStandardMaterial; clean: THREE.Color; roughness: number }[] = [];
  robot.traverse((o) => {
    const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!material?.isMeshStandardMaterial) return;
    // The bodywork is whatever wears the seat's colour. ACES washes a pale
    // colour out, so it goes on deeper than it should read, under a gloss coat.
    if (material.color.getHex() === seat.getHex()) {
      // The green is dark already, and the deck is darker: it goes the other way.
      const { l } = seat.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
      material.color.offsetHSL(0, 0.06, l < 0.42 ? 0.06 : -0.13);
      material.metalness = 0.35;
      material.roughness = 0.26;
    }
    rimLight(material, seat);
    coats.push({ material, clean: material.color.clone(), roughness: material.roughness });
  });
  const halo = new THREE.Mesh(HALO, haloMaterial(SEAT_COLORS[look % SEAT_COLORS.length]));
  const headlight = robot.getObjectByName('headlight') as THREE.Mesh | undefined;
  if (headlight) headlight.material = headlightMaterial();
  halo.position.y = 0.066;
  halo.renderOrder = 1;
  robot.add(halo);
  robot.scale.setScalar(ROBOT_SCALE);

  let worn = 0;
  return {
    update({ damage, lit }) {
      halo.visible = lit;
      const soot = sootLevel(damage);
      if (soot === worn) return;
      worn = soot;
      for (const c of coats) {
        c.material.color.copy(c.clean).multiplyScalar(1 - 0.28 * soot);
        c.material.roughness = c.roughness + (0.9 - c.roughness) * soot;
      }
    },
  };
}

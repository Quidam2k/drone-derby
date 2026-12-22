// What the classic board puts on a robot over its bare rig (#8435, glow-up 3
// P4): a bigger body, richer paint, a pool of its own colour on the deck so you
// can find it from the sofa, and soot that builds with its damage.
//
// Kept out of RobotRig because the hex board drives the same rig and wants none
// of it.

import * as THREE from 'three';
import { SEAT_COLORS } from './robots';

/** Fills the tile: the widest bot (Tack) and the longest (Zephyr) just reach its edges. */
export const ROBOT_SCALE = 1.18;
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
        float pool = pow(max(0.0, 1.0 - r), 1.5) * 0.75;
        float ring = smoothstep(0.07, 0.0, abs(r - 0.62)) * 0.9;
        gl_FragColor = vec4(uColor * (pool + ring), 1.0);
      }`,
  });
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
      material.color.offsetHSL(0, 0.06, -0.13);
      material.metalness = 0.35;
      material.roughness = 0.26;
    }
    coats.push({ material, clean: material.color.clone(), roughness: material.roughness });
  });
  const halo = new THREE.Mesh(HALO, haloMaterial(SEAT_COLORS[look % SEAT_COLORS.length]));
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
        c.material.color.copy(c.clean).multiplyScalar(1 - 0.55 * soot);
        c.material.roughness = c.roughness + (0.9 - c.roughness) * soot;
      }
    },
  };
}

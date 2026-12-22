// The crowd: whichever animals are not racing stand on the far bank and watch.
// They hop when a flag is claimed and go wild for a win. Each is one baked
// geometry, so a full bank costs one draw call per animal.

import * as THREE from 'three';
import { parseKey } from '../engine';
import type { HexBoardDef } from '../engine';
import { boardBounds, hexToWorld } from './hexLayout';
import { bakeModel, stumpGeometry } from './woodlandGeometry';
import { groundHeight, hash01, rimDistance } from './woodlandLayout';

export interface Spectators {
  group: THREE.Group;
  /** Hop for this long. */
  cheer(seconds: number): void;
  /** True while anyone is still in the air. */
  step(dt: number): boolean;
  dispose(): void;
}

/** How far back from the rim they stand: clear of the ditch, in front of the trees. */
const BACK = 1.75;
const STUMP_H = 0.16;
const HOP = 0.32;

export function buildSpectators(models: THREE.Object3D[], board: HexBoardDef): Spectators {
  const group = new THREE.Group();
  const b = boardBounds(board);
  const centres = Object.keys(board.cells).map((k) => hexToWorld(parseKey(k)));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const stump = stumpGeometry(0.27, STUMP_H);
  const geoms: THREE.BufferGeometry[] = [stump];
  const crowd = models.map((model, i) => {
    const x = b.minX + b.width * ((i + 0.5) / models.length) + (hash01(i, 200) - 0.5) * 0.4;
    const z = b.minZ - BACK - hash01(i, 201) * 0.35;
    const y = groundHeight(rimDistance(centres, x, z), x, z) - 0.03;
    const geom = bakeModel(model);
    geoms.push(geom);
    const animal = new THREE.Mesh(geom, mat);
    const seat = new THREE.Mesh(stump, mat);
    seat.position.set(x, y, z);
    seat.receiveShadow = true;
    animal.position.set(x, y + STUMP_H, z);
    animal.scale.setScalar(1.1);
    // Models face north; the race is to the south, give or take a glance.
    animal.rotation.y = Math.PI + (b.centre.x - x) * -0.05 + (hash01(i, 202) - 0.5) * 0.3;
    animal.castShadow = true;
    group.add(seat, animal);
    return { animal, y: y + STUMP_H, beat: 0.36 + hash01(i, 203) * 0.16, lag: hash01(i, 204) * 0.3 };
  });
  let left = 0;
  let t = 0;
  return {
    group,
    cheer(seconds) {
      t = 0;
      left = seconds;
    },
    step(dt) {
      if (left <= 0) return false;
      left -= dt;
      t += dt;
      for (const s of crowd) {
        const hop = left > 0 && t > s.lag ? Math.abs(Math.sin(((t - s.lag) / s.beat) * Math.PI)) : 0;
        s.animal.position.y = s.y + hop * HOP;
      }
      return left > 0;
    },
    dispose() {
      for (const g of geoms) g.dispose();
      mat.dispose();
    },
  };
}

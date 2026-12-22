// The thin red line every board laser always shows (#8435, glow-up 3 P3).
//
// A laser used to be a small box on a wall until the moment it fired. The line
// says where the danger is while you plan. It follows the rule the engine
// fires by: from the emitter's own square, on through each square until a wall
// or the board's edge, and no further than the first robot that would stop it.

import * as THREE from 'three';
import { inBounds, step, wallBlocked, type BoardDef, type Position } from '../../engine';
import { laserMuzzle } from './boardMesh';

/** The squares a board laser crosses, stopping at the first `blocked` one. */
export function laserReach(
  board: BoardDef,
  laser: BoardDef['lasers'][number],
  blocked: (cell: Position) => boolean,
): Position[] {
  const path = [laser.pos];
  let cur = laser.pos;
  while (!blocked(cur) && !wallBlocked(board, cur, laser.facing)) {
    cur = step(cur, laser.facing);
    if (!inBounds(board, cur)) break;
    path.push(cur);
  }
  return path;
}

export interface LaserLines {
  group: THREE.Object3D;
  /** Re-aim after robots move. */
  aim(blocked: (cell: Position) => boolean): void;
  dispose(): void;
}

export function createLaserLines(board: BoardDef): LaserLines {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial({
    color: 0xff3b30,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, board.lasers.length);
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const still = new THREE.Quaternion();
  return {
    group: mesh,
    aim(blocked) {
      board.lasers.forEach((laser, i) => {
        const path = laserReach(board, laser, blocked);
        const end = path[path.length - 1];
        const from = laserMuzzle(laser);
        const { x: dx, y: dz } = step({ x: 0, y: 0 }, laser.facing);
        // To the far side of the last square, or the middle of the robot in it.
        const stop = blocked(end) ? 0 : 0.5;
        const tx = dx ? end.x + 0.5 + dx * stop : from.x;
        const tz = dz ? end.y + 0.5 + dz * stop : from.z;
        const wide = 0.016 + 0.01 * laser.strength;
        at.set((from.x + tx) / 2, from.y, (from.z + tz) / 2);
        size.set(dx ? Math.abs(tx - from.x) : wide, wide, dz ? Math.abs(tz - from.z) : wide);
        mesh.setMatrixAt(i, m.compose(at, still, size));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

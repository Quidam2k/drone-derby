// The crowd: whichever animals are not racing stand on the bank and watch, along
// the far side, or down both sides on a TV, whose picture is wide and not tall.
// They are the racers' own animals in their low-poly coats, so they breathe,
// blink and look about, hop when a flag is claimed and go wild for a win.

import * as THREE from 'three';
import { parseKey } from '../engine';
import type { HexBoardDef } from '../engine';
import { boardBounds, hexToWorld, type BoardBounds } from './hexLayout';
import { makeCritter } from './racerModels';
import { stumpGeometry } from './woodlandGeometry';
import { groundHeight, hash01, rimDistance } from './woodlandLayout';

export interface Spectators {
  group: THREE.Group;
  /** Hop for this long. */
  cheer(seconds: number): void;
  /** True while anyone is still cheering; just watching does not count. 0 holds them still. */
  step(dt: number): boolean;
  dispose(): void;
}

/** How far back from the rim they stand: clear of the ditch, in front of the trees. */
const BACK = 1.75;
const STUMP_H = 0.16;
/** Undyed wool: the bright scarves belong to the racers. */
const SCARVES = ['#b9a88a', '#8f8a6a', '#a98f7a', '#8b8f86'];

/** Where the i-th of `n` watchers stands, and which way it looks (radians, 0 = north). */
function standAt(i: number, n: number, b: BoardBounds, flanks: boolean): { x: number; z: number; yaw: number } {
  if (flanks) {
    const side = i % 2 ? 1 : -1;
    return {
      x: (side < 0 ? b.minX : b.maxX) + side * (BACK - 0.25 + hash01(i, 201) * 0.2),
      z: b.minZ + 0.3 + Math.floor(i / 2) * 1.2 + (hash01(i, 200) - 0.5) * 0.3,
      // Across the course, and a little toward the camera.
      yaw: side * (Math.PI / 2 + 0.55),
    };
  }
  const x = b.minX + b.width * ((i + 0.5) / n) + (hash01(i, 200) - 0.5) * 0.4;
  return { x, z: b.minZ - BACK - hash01(i, 201) * 0.35, yaw: Math.PI + (b.centre.x - x) * -0.05 };
}

export function buildSpectators(models: THREE.Object3D[], board: HexBoardDef, flanks: boolean): Spectators {
  const group = new THREE.Group();
  const b = boardBounds(board);
  const centres = Object.keys(board.cells).map((k) => hexToWorld(parseKey(k)));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const stump = stumpGeometry(0.27, STUMP_H);
  const crowd = models.map((model, i) => {
    const { x, z, yaw } = standAt(i, models.length, b, flanks);
    const y = groundHeight(rimDistance(centres, x, z), x, z) - 0.03;
    // Seats past the racers' own, so nobody in the crowd moves in step with one.
    const { object, critter } = makeCritter(model, { seat: 20 + i, lite: true, scarf: SCARVES[i % SCARVES.length] });
    const seat = new THREE.Mesh(stump, mat);
    seat.position.set(x, y, z);
    seat.receiveShadow = true;
    object.position.set(x, y + STUMP_H, z);
    object.rotation.y = yaw + (hash01(i, 202) - 0.5) * 0.3;
    // Too far off for contact shade to show.
    object.userData.noAO = true;
    group.add(seat, object);
    return { object, critter, wait: 0, seconds: 0 };
  });
  return {
    group,
    cheer(seconds) {
      crowd.forEach((c, i) => {
        c.wait = 0.05 + hash01(i, 204) * 0.35;
        c.seconds = seconds;
      });
    },
    step(dt) {
      let busy = false;
      for (const c of crowd) {
        if (c.wait > 0 && dt > 0) {
          c.wait -= dt;
          if (c.wait <= 0) c.critter.life.react('cheer', c.seconds);
          busy = true;
        }
        busy = c.critter.life.step(dt) || busy;
      }
      return busy;
    },
    dispose() {
      stump.dispose();
      mat.dispose();
      for (const c of crowd) {
        c.critter.dispose();
        c.object.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) ((o as THREE.Mesh).material as THREE.Material).dispose();
        });
      }
    },
  };
}

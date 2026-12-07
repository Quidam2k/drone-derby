// Where a hex is on screen. The engine knows only axial coordinates and six
// clockwise facings; FLAT-TOP is decided here and nowhere else. Pure — no DOM,
// no three — so the 3D scene, the SVG fallback and the tests share one answer.
//
// World units: adjacent hex centres are exactly 1 apart, the same spacing the
// square board gives its tiles, so the robot models and every effect radius
// carry over unscaled. +x is east, +z is south, facing 0 points north (−z).

import { FACINGS, FACING_VECTORS, neighbors, parseKey } from '../engine';
import type { Facing, Hex, HexBoardDef } from '../engine';

/** Centre-to-corner radius of a hex whose neighbours sit 1 apart. */
export const HEX_SIZE = 1 / Math.sqrt(3);
const COL_STEP = Math.sqrt(3) / 2;

export interface Ground {
  x: number;
  z: number;
}

/** Ground position of a hex centre. */
export function hexToWorld(h: Hex): Ground {
  return { x: COL_STEP * h.q, z: h.r + h.q / 2 };
}

/** Unit ground vector of a facing (the step to that neighbour). */
export function facingVector(f: Facing): Ground {
  return hexToWorld(FACING_VECTORS[f]);
}

/**
 * Yaw for a model that faces −z at 0, negative = clockwise seen from above —
 * the convention the square board's DIR_YAW uses.
 */
export function facingYaw(f: Facing): number {
  return (-f * Math.PI) / 3;
}

/** Degrees clockwise from north, for the SVG board. */
export function facingDegrees(f: Facing): number {
  return f * 60;
}

/**
 * The facing whose direction is closest to the ground vector `from` -> `to`:
 * which side of a hex a pointer is nearest (the editor's wall tool). A zero
 * vector gives facing 0.
 */
export function nearestFacing(from: Ground, to: Ground): Facing {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  let best: Facing = 0;
  let bestDot = -Infinity;
  for (const f of FACINGS) {
    const v = facingVector(f);
    const dot = v.x * dx + v.z * dz;
    if (dot > bestDot + 1e-9) {
      best = f;
      bestDot = dot;
    }
  }
  return best;
}

/** Midpoint of the edge of `h` on `side` — where a wall stands. */
export function edgeMidpoint(h: Hex, side: Facing): Ground {
  const c = hexToWorld(h);
  const v = facingVector(side);
  return { x: c.x + v.x / 2, z: c.z + v.z / 2 };
}

/** The six corners of a hex, clockwise from the east corner. */
export function hexCorners(h: Hex, size = HEX_SIZE): Ground[] {
  const c = hexToWorld(h);
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return { x: c.x + size * Math.cos(a), z: c.z + size * Math.sin(a) };
  });
}

export interface BoardBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
  centre: Ground;
}

/** Ground rectangle that contains every cell, corner to corner. */
export function boardBounds(board: HexBoardDef): BoardBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const key of Object.keys(board.cells)) {
    const c = hexToWorld(parseKey(key));
    minX = Math.min(minX, c.x - HEX_SIZE);
    maxX = Math.max(maxX, c.x + HEX_SIZE);
    minZ = Math.min(minZ, c.z - 0.5);
    maxZ = Math.max(maxZ, c.z + 0.5);
  }
  if (!Number.isFinite(minX)) minX = maxX = minZ = maxZ = 0;
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    width: maxX - minX,
    depth: maxZ - minZ,
    centre: { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 },
  };
}

/**
 * The board hex whose centre is nearest a ground point, or null when the
 * point is more than one hex radius from every centre (off the board). A
 * linear scan: boards are a few hundred hexes and this runs per tooltip.
 */
export function nearestHex(board: HexBoardDef, p: Ground): Hex | null {
  let best: Hex | null = null;
  let bestD = HEX_SIZE * HEX_SIZE;
  for (const key of Object.keys(board.cells)) {
    const [q, r] = key.split(',').map(Number);
    const c = hexToWorld({ q, r });
    const d = (c.x - p.x) ** 2 + (c.z - p.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = { q, r };
    }
  }
  if (!best) return null;
  // Exact: the point belongs to the lattice hex nearest it. If an off-board
  // neighbour is nearer, the point is in a hole or past the rim (#16450 review).
  for (const n of neighbors(best)) {
    if (board.cells[`${n.q},${n.r}`]) continue;
    const c = hexToWorld(n);
    if ((c.x - p.x) ** 2 + (c.z - p.z) ** 2 < bestD) return null;
  }
  return best;
}

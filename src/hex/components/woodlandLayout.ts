// Where the woodland goes: hedge leaves along walls, tufts on plain grass,
// reeds on the banks, and the glade the course stands in. Pure numbers — no
// DOM, no three — so ./woodland.ts only draws and the tests can check the one
// rule that matters: DECORATION NEVER SITS ON A HEX THAT DOES SOMETHING.
//
// Everything is a fixed function of the board (a hash, never Math.random), so
// a course looks the same on every screen and every visit.

import { FACINGS, hexKey, parseKey, step } from '../engine';
import type { HexBoardDef, HexWallDef } from '../engine';
import { HEX_SIZE, edgeMidpoint, facingVector, hexToWorld, type BoardBounds, type Ground } from './hexLayout';

/** One placed thing: ground position, height off the deck, size, turn, and a 0-1 dial for its tint. */
export interface Spot {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  tint: number;
}

/** A fixed pseudo-random number in [0, 1) for a set of numbers. */
export function hash01(...n: number[]): number {
  let h = 2166136261;
  for (const v of n) {
    // Hundredths are as fine as any caller needs, and keep floats stable.
    h = Math.imul(h ^ Math.round(v * 100), 16777619);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ------------------------------------------------------------------ hedges
/** Tallest a hedge stands. Below BEAM_HEIGHT, and low enough to see a racer over. */
export const HEDGE_HEIGHT = 0.38;
const HEDGE_LEAVES = 13;

export interface Hedge {
  leaves: Spot[];
  flowers: Spot[];
}

/** The leaf clumps and blossoms of one wall, along its edge. */
export function hedgeFor(w: HexWallDef): Hedge {
  const mid = edgeMidpoint(w, w.side);
  const v = facingVector(w.side);
  const along = { x: -v.z, z: v.x };
  const leaves: Spot[] = [];
  const flowers: Spot[] = [];
  const place = (list: Spot[], t: number, across: number, y: number, scale: number, i: number) =>
    list.push({
      x: mid.x + along.x * t + v.x * across,
      y,
      z: mid.z + along.z * t + v.z * across,
      scale,
      yaw: hash01(w.q, w.r, w.side, i, 3) * Math.PI * 2,
      tint: hash01(w.q, w.r, w.side, i, 4),
    });
  for (let i = 0; i < HEDGE_LEAVES; i++) {
    const row = i % 2;
    const t = ((i + 0.5) / HEDGE_LEAVES - 0.5) * HEX_SIZE;
    const jitter = hash01(w.q, w.r, w.side, i, 1) - 0.5;
    const scale = 0.115 + hash01(w.q, w.r, w.side, i, 2) * 0.035;
    place(leaves, t, jitter * 0.05, row ? HEDGE_HEIGHT - scale : 0.1, scale, i);
  }
  for (let i = 0; i < 7; i++) {
    const side = i % 2 ? 1 : -1;
    const t = (hash01(w.q, w.r, w.side, i, 5) - 0.5) * HEX_SIZE * 0.9;
    const y = 0.14 + hash01(w.q, w.r, w.side, i, 6) * 0.2;
    place(flowers, t, side * 0.12, y, 1.1 + hash01(w.q, w.r, w.side, i, 7) * 0.5, 20 + i);
  }
  return { leaves, flowers };
}

// ------------------------------------------------------------ on the board
/** Hexes that are plain grass and carry nothing else: the only ones decoration may use. */
export function plainHexes(board: HexBoardDef): string[] {
  const used = new Set<string>();
  for (const list of [board.lasers, board.pushers, board.crushers, board.flamers, board.flags]) {
    for (const p of list ?? []) used.add(hexKey(p.pos));
  }
  return Object.keys(board.cells).filter((k) => board.cells[k].kind === 'floor' && !used.has(k));
}

/** Nothing on a hex stands closer to its centre than this, so a racer never stands in it. */
export const CLEAR_RADIUS = 0.34;

/** Grass tufts and small flowers near the corners of some plain hexes. */
export function meadowSpots(board: HexBoardDef): { tufts: Spot[]; flowers: Spot[] } {
  const tufts: Spot[] = [];
  const flowers: Spot[] = [];
  for (const key of plainHexes(board)) {
    const { q, r } = parseKey(key);
    const c = hexToWorld({ q, r });
    const count = Math.floor(hash01(q, r, 11) * 4);
    for (let i = 0; i < count; i++) {
      // Toward a corner, where there is room between two racers' rings.
      const a = Math.floor(hash01(q, r, i, 12) * 6) * (Math.PI / 3) + (hash01(q, r, i, 13) - 0.5) * 0.5;
      const d = 0.37 + hash01(q, r, i, 14) * 0.09;
      const spot: Spot = {
        x: c.x + Math.cos(a) * d,
        y: 0,
        z: c.z + Math.sin(a) * d,
        scale: 0.7 + hash01(q, r, i, 15) * 0.6,
        yaw: hash01(q, r, i, 16) * Math.PI * 2,
        tint: hash01(q, r, i, 17),
      };
      (hash01(q, r, i, 18) < 0.3 ? flowers : tufts).push(spot);
    }
  }
  return { tufts, flowers };
}

/** Reeds on plain hexes that touch water, along the shared edge. */
export function reedSpots(board: HexBoardDef): Spot[] {
  const out: Spot[] = [];
  for (const key of plainHexes(board)) {
    const h = parseKey(key);
    for (const f of FACINGS) {
      const n = board.cells[hexKey(step(h, f))];
      if (n?.kind !== 'water' || hash01(h.q, h.r, f, 21) < 0.35) continue;
      const mid = edgeMidpoint(h, f);
      const v = facingVector(f);
      for (let i = 0; i < 2; i++) {
        const t = (hash01(h.q, h.r, f, i, 22) - 0.5) * HEX_SIZE * 0.8;
        out.push({
          x: mid.x - v.x * 0.06 - v.z * t,
          y: 0,
          z: mid.z - v.z * 0.06 + v.x * t,
          scale: 0.8 + hash01(h.q, h.r, f, i, 23) * 0.5,
          yaw: hash01(h.q, h.r, f, i, 24) * Math.PI * 2,
          tint: hash01(h.q, h.r, f, i, 25),
        });
      }
    }
  }
  return out;
}

// --------------------------------------------------------- around the board
/** The bramble ditch at the foot of the course. Going over the edge is a long way down. */
export const DITCH_Y = -1;
const BANK_START = 0.6;
const BANK_END = 2.3;

const smooth = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

/** How far a ground point is outside the board, measured to the nearest cell. Negative = on it. */
export function rimDistance(centres: readonly Ground[], x: number, z: number): number {
  let best = Infinity;
  for (const c of centres) {
    const d = (c.x - x) ** 2 + (c.z - z) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best) - 0.5;
}

/** Ground height `d` outside the rim: a ditch, a bank, then gentle woodland floor. */
export function groundHeight(d: number, x: number, z: number): number {
  const bank = smooth((d - BANK_START) / (BANK_END - BANK_START));
  const roll = Math.sin(x * 0.55 + 1.3) * Math.cos(z * 0.47) * 0.14;
  const hill = 0.09 * Math.max(0, d - 4);
  return DITCH_Y + bank * (-DITCH_Y - 0.12) + bank * (roll + hill);
}

/** How far outside the rim the woodland reaches. */
export const GLADE_REACH = 9;
/** Trees keep this far back, and stay small near it, so the course shows down to a 30 degree tilt. */
export const TREE_CLEAR = 2.2;

export interface Glade {
  trees: Spot[];
  bushes: Spot[];
  brambles: Spot[];
  rocks: Spot[];
  mushrooms: Spot[];
  tufts: Spot[];
}

/** Everything standing round the course. `density` 0-1 thins it out for phones. */
export function gladeFor(centres: readonly Ground[], b: BoardBounds, density: number): Glade {
  const glade: Glade = { trees: [], bushes: [], brambles: [], rocks: [], mushrooms: [], tufts: [] };
  const scatter = (
    pitch: number,
    salt: number,
    chance: (d: number) => number,
    size: (r: number, d: number) => number,
    list: Spot[],
  ) => {
    const x0 = Math.floor((b.minX - GLADE_REACH) / pitch);
    const x1 = Math.ceil((b.maxX + GLADE_REACH) / pitch);
    const z0 = Math.floor((b.minZ - GLADE_REACH) / pitch);
    const z1 = Math.ceil((b.maxZ + GLADE_REACH) / pitch);
    for (let i = x0; i <= x1; i++) {
      for (let j = z0; j <= z1; j++) {
        const x = (i + (hash01(i, j, salt, 1) - 0.5) * 0.8) * pitch;
        const z = (j + (hash01(i, j, salt, 2) - 0.5) * 0.8) * pitch;
        const d = rimDistance(centres, x, z);
        if (d > GLADE_REACH || hash01(i, j, salt, 3) >= chance(d) * density) continue;
        list.push({
          x,
          y: groundHeight(d, x, z),
          z,
          scale: size(hash01(i, j, salt, 4), d),
          yaw: hash01(i, j, salt, 5) * Math.PI * 2,
          tint: hash01(i, j, salt, 6),
        });
      }
    }
  };
  // Sparse at the clearing's edge, a proper wood further out.
  scatter(1.8, 31, (d) => (d < TREE_CLEAR ? 0 : Math.min(0.85, 0.4 + (d - TREE_CLEAR) * 0.12)), (r, d) => (0.62 + r * 0.45) * Math.min(1.35, 0.25 + d * 0.16), glade.trees);
  scatter(1.1, 32, (d) => (d < 1.5 ? 0 : 0.28), (r) => 0.22 + r * 0.26, glade.bushes);
  scatter(0.5, 33, (d) => (d > 0.16 && d < 0.95 ? 0.75 : 0), (r) => 0.17 + r * 0.14, glade.brambles);
  scatter(1.3, 34, (d) => (d < 1 ? 0 : 0.2), (r) => 0.12 + r * 0.24, glade.rocks);
  scatter(0.8, 35, (d) => (d < 1.4 || d > 6 ? 0 : 0.14), (r) => 0.8 + r * 1.3, glade.mushrooms);
  scatter(0.62, 36, (d) => (d < 1.2 || d > 7 ? 0 : 0.4), (r) => 1.2 + r * 1.2, glade.tufts);
  return glade;
}

// ------------------------------------------------------------------ banners
/** The flag's cloth: its size, and the pole it hangs from. */
export const BANNER = { w: 0.84, h: 0.55, pole: 1.3 };

interface Point3 extends Ground {
  y: number;
}

/** Does a banner turned to `yaw`, on a pole at `pole`, hang between the eye and a racer? */
export function bannerHides(eye: Point3, pole: Ground, yaw: number, racer: Ground): boolean {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // Into the cloth's own frame: x along it, z toward the camera.
  const local = (p: Ground) => {
    const dx = p.x - pole.x;
    const dz = p.z - pole.z;
    return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
  };
  const e = local(eye);
  const r = local(racer);
  if (r.z >= 0 || e.z <= 0) return false;
  const s = e.z / (e.z - r.z);
  const x = e.x + (r.x - e.x) * s;
  const y = eye.y + (RACER_MIDDLE - eye.y) * s;
  const top = BANNER.pole - 0.03;
  return x > -RACER_HALF && x < BANNER.w + RACER_HALF && y > top - BANNER.h - RACER_MIDDLE && y < top + RACER_MIDDLE;
}
const RACER_MIDDLE = 0.32;
const RACER_HALF = 0.2;

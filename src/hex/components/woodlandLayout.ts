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

/** A stream of fixed pseudo-random numbers in [0, 1), for shapes built from many draws. */
export function seeded(seed: number): () => number {
  let a = Math.imul(seed + 1, 0x9e3779b1);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ hedges
/** Tallest a hedge stands. Below BEAM_HEIGHT, and low enough to see a racer over. */
export const HEDGE_HEIGHT = 0.38;
/** Half the thickness of a hedge, leaf tips and all. */
export const HEDGE_HALF = 0.19;
const HEDGE_LEAVES = 262;
/** Sets of leaves to choose from, so two hedges in a row are not twins. */
export const HEDGE_VARIANTS = 3;

/** One leaf in a hedge's own frame: along the wall, across it, up. */
export interface HedgeLeaf {
  along: number;
  across: number;
  up: number;
  size: number;
  tint: number;
  /** Which way is out of the hedge here. */
  out: { x: number; y: number; z: number };
}

/** How far a leaf of `size` reaches from its middle. */
const leafReach = (size: number) => size * 0.62;

/** The leaves over one hedge: a clipped, round-shouldered box, shaggy at the edges. */
export function hedgeLeaves(variant: number, density = 1): HedgeLeaf[] {
  const rnd = seeded(300 + variant);
  const count = Math.round(HEDGE_LEAVES * density);
  // Fewer leaves have to be bigger ones, or the dark inside shows.
  const grow = density < 1 ? 1.3 : 1;
  return Array.from({ length: count }, (_, i) => {
    const size = (0.082 + rnd() * 0.036) * grow;
    const reach = leafReach(size);
    // Round the section from one foot over the top to the other.
    const a = -0.95 + ((i + rnd()) / count) * (Math.PI + 1.9);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const squared = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.6);
    // One in five closes off an end.
    const cap = i % 5 === 0;
    const along = cap ? (i % 2 ? 1 : -1) * (HEX_SIZE / 2 - 0.03 + rnd() * 0.03) : (rnd() * 2 - 1) * (HEX_SIZE / 2 - 0.02);
    const end = Math.pow(Math.abs(along) / (HEX_SIZE / 2), 6);
    const up = 0.2 + squared(sin) * (sin > 0 ? HEDGE_HEIGHT - reach - 0.2 : 0.17) * (0.94 + rnd() * 0.06);
    const across = squared(cos) * (HEDGE_HALF - reach) * (cap ? rnd() : 0.82 + rnd() * 0.18) * (1 - end * 0.25);
    const x = Math.sign(along) * end * (cap ? 1.6 : 0.8);
    const len = Math.hypot(x, sin, cos);
    return { along, across, up, size, tint: rnd(), out: { x: x / len, y: sin / len, z: cos / len } };
  });
}

export interface Hedge {
  /** Which set of leaves it wears. */
  variant: number;
  /** The whole hedge: the middle of its edge, turned along it. */
  spot: Spot;
  /** Where each leaf ends up, `scale` being its reach. */
  leaves: Spot[];
  /** Blossoms, their faces turned out of the hedge. */
  flowers: Spot[];
}

/** One wall's hedge, along its edge. */
export function hedgeFor(w: HexWallDef): Hedge {
  const mid = edgeMidpoint(w, w.side);
  const v = facingVector(w.side);
  const variant = Math.floor(hash01(w.q, w.r, w.side, 1) * HEDGE_VARIANTS);
  // Local x runs along the wall; half of them stand the other way round.
  const flip = hash01(w.q, w.r, w.side, 2) < 0.5 ? Math.PI : 0;
  const yaw = Math.atan2(v.x, v.z) + flip;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const place = (along: number, across: number, y: number, scale: number, turn: number, tint: number): Spot => ({
    x: mid.x + along * cos + across * sin,
    y,
    z: mid.z - along * sin + across * cos,
    scale,
    yaw: turn,
    tint,
  });
  const leaves = hedgeLeaves(variant).map((l) => place(l.along, l.across, l.up, leafReach(l.size), yaw, l.tint));
  const flowers: Spot[] = [];
  for (let i = 0; i < 6; i++) {
    const h = (salt: number) => hash01(w.q, w.r, w.side, i, salt);
    if (h(8) < 0.2) continue;
    const side = i % 2 ? 1 : -1;
    const y = 0.16 + h(6) * 0.18;
    flowers.push(place((h(5) - 0.5) * HEX_SIZE * 0.88, side * (y > 0.28 ? 0.12 : 0.165), y, 0.75 + h(7) * 0.45, yaw + (side < 0 ? Math.PI : 0) + (h(9) - 0.5) * 0.9, h(4)));
  }
  return { variant, spot: { x: mid.x, y: 0, z: mid.z, scale: 1, yaw, tint: hash01(w.q, w.r, w.side, 3) }, leaves, flowers };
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

/** Is this ground within `reach` of a pit's middle? Nothing grows close enough to lean over one. */
export function nearPit(board: HexBoardDef): (p: Ground, reach: number) => boolean {
  const pits = Object.keys(board.cells).filter((k) => board.cells[k].kind === 'pit').map((k) => hexToWorld(parseKey(k)));
  return (p, reach) => pits.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < reach);
}
/** A pit's own half-width, and as far again as a plant this tall hides from the lowest view of play. */
const pitClear = (tall: number) => HEX_SIZE + tall * 1.8;

/** Grass tufts and small flowers near the corners of some plain hexes. */
export function meadowSpots(board: HexBoardDef): { tufts: Spot[]; flowers: Spot[] } {
  const tufts: Spot[] = [];
  const flowers: Spot[] = [];
  const pitBy = nearPit(board);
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
      if (pitBy(spot, pitClear(0.17 * spot.scale))) continue;
      (hash01(q, r, i, 18) < 0.3 ? flowers : tufts).push(spot);
    }
  }
  return { tufts, flowers };
}

const REED_HEIGHT = 0.48;
/** Reeds on plain hexes that touch water, along the shared edge. */
export function reedSpots(board: HexBoardDef): Spot[] {
  const out: Spot[] = [];
  const pitBy = nearPit(board);
  for (const key of plainHexes(board)) {
    const h = parseKey(key);
    for (const f of FACINGS) {
      const n = board.cells[hexKey(step(h, f))];
      if (n?.kind !== 'water' || hash01(h.q, h.r, f, 21) < 0.35) continue;
      const mid = edgeMidpoint(h, f);
      const v = facingVector(f);
      for (let i = 0; i < 2; i++) {
        const t = (hash01(h.q, h.r, f, i, 22) - 0.5) * HEX_SIZE * 0.8;
        const spot: Spot = {
          x: mid.x - v.x * 0.06 - v.z * t,
          y: 0,
          z: mid.z - v.z * 0.06 + v.x * t,
          scale: 0.8 + hash01(h.q, h.r, f, i, 23) * 0.5,
          yaw: hash01(h.q, h.r, f, i, 24) * Math.PI * 2,
          tint: hash01(h.q, h.r, f, i, 25),
        };
        if (!pitBy(spot, pitClear(REED_HEIGHT * spot.scale))) out.push(spot);
      }
    }
  }
  return out;
}

// --------------------------------------------------------- around the board
/** The bramble ditch at the foot of the course. Going over the edge is a long way down. */
export const DITCH_Y = -1;
const BANK_START = 0.6;
const BANK_END = 1.25;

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

/** How far outside the rim the garden reaches, trees over the wall and all. */
export const GLADE_REACH = 17;
/** Trees keep this far back: over the garden wall. */
export const TREE_CLEAR = 9;
/** The garden wall, by how far it stands from the course. There is none to the south, where the camera is. */
export const WALL = { north: 7.4, side: 8.6, height: 3.1 };
/** The worn path round the bed: its middle, and half its width. */
export const PATH = { ring: 3, half: 0.6 };
/** The brick edging of the bed the course stands in. */
export const EDGING = 1.14;

/** Tiles outside the rectangle the course fills; 0 anywhere inside it. */
export function outside(b: BoardBounds, x: number, z: number): number {
  return Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ));
}

/** Where the path leaves for the gate in the north wall, and for the south. */
export const gateX = (b: BoardBounds) => b.centre.x - b.width * 0.12;
const southX = (b: BoardBounds) => b.centre.x + b.width * 0.2;

/** How far a ground point is from the middle of the nearest path. */
export function pathDistance(b: BoardBounds, x: number, z: number): number {
  const ring = Math.abs(outside(b, x, z) - PATH.ring - Math.sin(x * 0.7 + z * 0.5) * 0.12);
  const wander = Math.sin(z * 0.9) * 0.22;
  if (z < b.minZ - PATH.ring) return Math.min(ring, Math.abs(x - gateX(b) - wander));
  if (z > b.maxZ + PATH.ring) return Math.min(ring, Math.abs(x - southX(b) - wander));
  return ring;
}

/** Where the racers sitting this one out stand (./spectators): nothing tall grows here. */
export function crowdLane(b: BoardBounds, x: number, z: number): boolean {
  const flank = Math.max(b.minX - x, x - b.maxX);
  if (flank > 0.9 && flank < 2.3 && z > b.minZ - 0.5 && z < b.minZ + 6) return true;
  const north = b.minZ - z;
  return north > 1.2 && north < 2.7 && x > b.minX - 0.4 && x < b.maxX + 0.4;
}

/** Lowest slope the camera looks along: whatever stands south of the course stays under it. */
export const SIGHT = 0.2;

/**
 * The opening shot stands south-east of the start line, almost on the ground,
 * looking north-west past the racers (./hexCamera `opening`). Is this ground
 * point between that camera, wherever along its climb it is, and the course?
 */
export function openingView(b: BoardBounds, x: number, z: number): boolean {
  const dx = x - b.centre.x;
  const dz = z - (b.maxZ - 0.5);
  // Along the line from the start squares back to the camera, and off to the side of it.
  const back = dx * Math.sin(OPENING.yaw) + dz * Math.cos(OPENING.yaw);
  const aside = Math.abs(dx * Math.cos(OPENING.yaw) - dz * Math.sin(OPENING.yaw));
  return back > 0 && back < OPENING.reach && aside < (OPENING.reach - back) * OPENING.spread + 0.5 && outside(b, x, z) > 0;
}
/** Radians round from due south; how far back it stands; half the picture's width per unit of distance. */
const OPENING = { yaw: (34 * Math.PI) / 180, reach: 22, spread: 0.32 };
/** Nothing in the opening's view stands higher than this over the course's level. */
export const OPENING_LOW = 0.6;

/** How tall each plant is at scale 1. */
export const HEIGHT = {
  foxgloves: 1.05,
  lavender: 1,
  poppies: 1.05,
  daisies: 0.36,
  shrubs: 1,
  ferns: 0.95,
  broads: 0.85,
  brambles: 0.85,
  stones: 0.7,
  grass: 0.26,
  trees: 6.3,
} as const;
/** How far each plant on the bank spreads at scale 1: its leaves must not lie over a hex. */
export const SPREAD: Partial<Record<Planting, number>> = { ferns: 1.05, broads: 1, brambles: 0.85, foxgloves: 0.3 };
export type Planting = keyof typeof HEIGHT;

export type Glade = Record<Planting, Spot[]>;

/** Everything growing round the course. `density` 0-1 thins it out for phones. */
export function gladeFor(centres: readonly Ground[], b: BoardBounds, density: number): Glade {
  const glade = Object.fromEntries(Object.keys(HEIGHT).map((k) => [k, []])) as unknown as Glade;
  interface Here {
    x: number;
    z: number;
    /** From the rim, from the path's middle, and whether it is between camera and course. */
    d: number;
    path: number;
    south: boolean;
    north: boolean;
  }
  const scatter = (kind: Planting, salt: number, pitch: number, chance: (h: Here) => number, size: (r: number, h: Here) => number, reach = 7, sink = 0) => {
    const x0 = Math.floor((b.minX - reach) / pitch);
    const x1 = Math.ceil((b.maxX + reach) / pitch);
    const z0 = Math.floor((b.minZ - reach) / pitch);
    const z1 = Math.ceil((b.maxZ + reach) / pitch);
    for (let i = x0; i <= x1; i++) {
      for (let j = z0; j <= z1; j++) {
        const x = (i + (hash01(i, j, salt, 1) - 0.5) * 0.85) * pitch;
        const z = (j + (hash01(i, j, salt, 2) - 0.5) * 0.85) * pitch;
        const roll = hash01(i, j, salt, 3);
        if (roll >= density || outside(b, x, z) > reach) continue;
        const d = rimDistance(centres, x, z);
        if (d <= 0.12) continue;
        const h: Here = { x, z, d, path: pathDistance(b, x, z), south: z > b.maxZ && x > b.minX - 0.4 && x < b.maxX + 0.4, north: z < b.minZ };
        if (roll >= chance(h) * density) continue;
        const y = groundHeight(d, x, z) - sink;
        let scale = size(hash01(i, j, salt, 4), h);
        if (kind !== 'grass' && kind !== 'daisies' && kind !== 'stones' && crowdLane(b, x, z)) continue;
        const wide = SPREAD[kind];
        if (wide && d < 2) {
          if (d / wide < scale * 0.55) continue;
          scale = Math.min(scale, d / wide);
        }
        const top = Math.min(h.south ? SIGHT * d + 0.04 : Infinity, openingView(b, x, z) ? OPENING_LOW : Infinity);
        if (top < Infinity) {
          const cap = (top - y) / HEIGHT[kind];
          if (cap < scale * 0.55) continue;
          scale = Math.min(scale, cap);
        }
        glade[kind].push({ x, y, z, scale, yaw: hash01(i, j, salt, 5) * Math.PI * 2, tint: hash01(i, j, salt, 6) });
      }
    }
  };
  const verge = (h: Here) => h.path > PATH.half + 0.05;
  /** Clumps, not confetti: planted where a slow wave is high. */
  const drift = (h: Here, salt: number) => Math.sin(h.x * 0.9 + salt) * Math.cos(h.z * 0.8 + salt * 1.7) > 0 ? 1 : 0.12;
  // The bank of the bed: brambles in the ditch, ferns and foxgloves on the slope.
  scatter('brambles', 33, 0.62, (h) => (h.d > 0.22 && h.d < 0.95 ? 0.4 : 0), (r) => 0.5 + r * 0.3, 1.5, 0.05);
  scatter('ferns', 34, 0.55, (h) => (h.d > 0.3 && h.d < 1.0 ? 0.42 : h.d > 3.8 && verge(h) ? 0.12 : 0), (r, h) => (h.d < 2 ? 0.6 + r * 0.5 : 0.7 + r * 0.6), 7);
  scatter('broads', 35, 0.7, (h) => (h.d > 0.4 && h.d < 1.0 ? 0.22 : h.d > 3.8 && verge(h) ? 0.1 * drift(h, 5) : 0), (r, h) => (h.d < 2 ? 0.55 + r * 0.4 : 0.8 + r * 0.6), 7);
  // The borders beyond the path: low by the path, tall by the wall.
  scatter('lavender', 36, 0.72, (h) => (h.d > PATH.ring + 0.6 && h.path > PATH.half + 0.08 && h.path < PATH.half + 0.8 ? 0.85 * drift(h, 1) : 0), (r) => 0.62 + r * 0.3, 7);
  scatter('poppies', 37, 0.6, (h) => (h.d > 4 && verge(h) ? 0.16 * drift(h, 2) : 0), (r) => 0.85 + r * 0.45, 7);
  scatter('foxgloves', 38, 0.66, (h) => (h.d > 4.2 && verge(h) ? 0.25 * drift(h, 3) : h.d > 0.75 && h.d < 1.15 ? 0.09 : 0), (r, h) => (h.d < 2 ? 0.95 + r * 0.3 : 1.5 + r * 0.8), 7);
  scatter('shrubs', 39, 1.5, (h) => (h.d > 5 && h.path > 1.3 ? 0.28 : 0), (r) => 1.3 + r * 0.9, 7.2, 0.05);
  // The lawn.
  scatter('daisies', 40, 0.55, (h) => (h.d > 1.3 && verge(h) && h.d < 5.5 ? 0.24 * Math.max(0, drift(h, 4) - 0.1) : 0), (r) => 0.55 + r * 0.5, 6);
  scatter('stones', 41, 0.7, (h) => (h.d < 0.3 ? 0 : h.path < PATH.half + 0.3 && h.path > PATH.half - 0.1 ? 0.35 : h.d < 1 ? 0.3 : 0.04), (r) => 0.07 + r * r * 0.2, 6, 0.03);
  scatter('grass', 42, 0.43, (h) => (h.d > 0.85 && h.path > PATH.half - 0.12 ? 0.95 - h.d * 0.07 : 0), (r, h) => (0.75 + r * 0.7) * (h.path < PATH.half + 0.15 ? 0.7 : 1), 7);
  // An orchard over the wall, thicker and dimmer into the distance.
  scatter('trees', 31, 3.9, (h) => (h.d < TREE_CLEAR || h.path < 1.4 || h.z > b.centre.z + 2 ? 0 : 0.85), (r) => 0.85 + r * 0.45, GLADE_REACH);
  return glade;
}

/** Points every `pitch` round the bed, `off` from the course; `yaw` runs along the line. */
export function ringSpots(b: BoardBounds, off: number, pitch: number): { x: number; z: number; yaw: number }[] {
  const out: { x: number; z: number; yaw: number }[] = [];
  const arc = (off * Math.PI) / 2;
  const sides = [
    { x: b.minX, z: b.minZ - off, dx: 1, dz: 0, len: b.width, cx: b.maxX, cz: b.minZ, a: -Math.PI / 2 },
    { x: b.maxX + off, z: b.minZ, dx: 0, dz: 1, len: b.depth, cx: b.maxX, cz: b.maxZ, a: 0 },
    { x: b.maxX, z: b.maxZ + off, dx: -1, dz: 0, len: b.width, cx: b.minX, cz: b.maxZ, a: Math.PI / 2 },
    { x: b.minX - off, z: b.maxZ, dx: 0, dz: -1, len: b.depth, cx: b.minX, cz: b.minZ, a: Math.PI },
  ];
  const total = 2 * (b.width + b.depth) + 4 * arc;
  const count = Math.round(total / pitch);
  for (let i = 0; i < count; i++) {
    let s = (i / count) * total;
    for (const e of sides) {
      if (s < e.len) {
        out.push({ x: e.x + e.dx * s, z: e.z + e.dz * s, yaw: Math.atan2(-e.dz, e.dx) });
        break;
      }
      s -= e.len;
      if (s < arc) {
        const a = e.a + s / off;
        out.push({ x: e.cx + Math.cos(a) * off, z: e.cz + Math.sin(a) * off, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) });
        break;
      }
      s -= arc;
    }
  }
  return out;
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

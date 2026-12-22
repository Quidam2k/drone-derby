// Where the water is and which way it runs. Pure numbers — no DOM, no three —
// so ./water.ts only draws and the tests can check the parts that say
// something about the rules: which hexes join up, and which way each one flows.
//
// Everything is a fixed function of the board (a hash, never Math.random).

import { FACINGS, hexKey, opposite, parseKey, step } from '../engine';
import type { Facing, Hex, HexBoardDef } from '../engine';
import { HEX_SIZE, edgeMidpoint, facingVector, hexToWorld, type Ground } from './hexLayout';
import { hash01 } from './woodlandLayout';

export interface WaterHex {
  key: string;
  pos: Hex;
  centre: Ground;
  /** Which way the surface drifts. Length 1 = a real current; still water only idles (<= STILL_DRIFT). */
  flow: Ground;
  current: Facing | null;
  /** Whirlpools: 1 clockwise, -1 counter-clockwise; 0 for any other water. */
  spin: -1 | 0 | 1;
}

/** One side of a water hex that has no water beyond it. */
export interface BankEdge {
  hex: WaterHex;
  side: Facing;
  a: Ground;
  b: Ground;
  /** There is ground on the far side for the bank to lie on (not a pit, not the board's edge). */
  solid: boolean;
}

/** Where a current runs off the board or into a pit, and spills. */
export interface Mouth {
  at: Ground;
  dir: Ground;
  /** Into a pit rather than over the board's edge. */
  pit: boolean;
}

export interface WaterMap {
  hexes: Map<string, WaterHex>;
  /** Hexes that touch, each group one body of water. */
  groups: string[][];
  banks: BankEdge[];
  mouths: Mouth[];
}

/** Still water beside a stream or whirlpool drifts at most this fast. Never enough to read as a current. */
export const STILL_DRIFT = 0.3;

const isWater = (board: HexBoardDef, h: Hex) => {
  const kind = board.cells[hexKey(h)]?.kind;
  return kind === 'water' || kind === 'whirlpool';
};

/** Hexes that touch each other, as separate bodies, in board order. */
export function waterGroups(board: HexBoardDef): string[][] {
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const start of Object.keys(board.cells)) {
    if (seen.has(start) || !isWater(board, parseKey(start))) continue;
    const group = [start];
    seen.add(start);
    for (let i = 0; i < group.length; i++) {
      const h = parseKey(group[i]);
      for (const f of FACINGS) {
        const n = step(h, f);
        const k = hexKey(n);
        if (seen.has(k) || !isWater(board, n)) continue;
        seen.add(k);
        group.push(k);
      }
    }
    groups.push(group);
  }
  return groups;
}

/** The drift of still water: carried on a little by a stream running in, and round by a whirlpool. */
function stillDrift(board: HexBoardDef, h: Hex): Ground {
  let x = 0;
  let z = 0;
  for (const f of FACINGS) {
    const t = board.cells[hexKey(step(h, f))];
    const v = facingVector(f);
    if (t?.kind === 'whirlpool') {
      // Seen from above (x right, z down), clockwise is (x, z) -> (-z, x); we sit at -v from its middle.
      const s = t.cw ? 1 : -1;
      x += v.z * s;
      z -= v.x * s;
    } else if (t?.kind === 'water' && t.current !== undefined && t.current === opposite(f)) {
      x -= v.x;
      z -= v.z;
    }
  }
  const len = Math.hypot(x, z);
  if (len < 1e-3) return { x: 0, z: 0 };
  const k = STILL_DRIFT / Math.max(1, len);
  return { x: x * k, z: z * k };
}

export function waterMap(board: HexBoardDef): WaterMap {
  const groups = waterGroups(board);
  const hexes = new Map<string, WaterHex>();
  const banks: BankEdge[] = [];
  const mouths: Mouth[] = [];
  for (const key of groups.flat()) {
    const pos = parseKey(key);
    const tile = board.cells[key];
    const current = tile.kind === 'water' ? (tile.current ?? null) : null;
    const hex: WaterHex = {
      key,
      pos,
      centre: hexToWorld(pos),
      flow: current !== null ? facingVector(current) : tile.kind === 'water' ? stillDrift(board, pos) : { x: 0, z: 0 },
      current,
      spin: tile.kind === 'whirlpool' ? (tile.cw ? 1 : -1) : 0,
    };
    hexes.set(key, hex);
    for (const side of FACINGS) {
      const next = step(pos, side);
      if (isWater(board, next)) continue;
      const beyond = board.cells[hexKey(next)];
      const mid = edgeMidpoint(pos, side);
      const v = facingVector(side);
      if (current === side && (!beyond || beyond.kind === 'pit')) {
        mouths.push({ at: mid, dir: v, pit: !!beyond });
        continue;
      }
      const h = HEX_SIZE / 2;
      banks.push({
        hex,
        side,
        a: { x: mid.x - v.z * h, z: mid.z + v.x * h },
        b: { x: mid.x + v.z * h, z: mid.z - v.x * h },
        solid: !!beyond && beyond.kind !== 'pit',
      });
    }
  }
  return { hexes, groups, banks, mouths };
}

// ------------------------------------------------------------------- flow
/**
 * Mix the drift of the (up to three) hexes a point lies between. `w` are its
 * barycentric weights in the triangle of their centres; a corner with no water
 * (null) has no say, so a stream runs true right up to its bank. The shader in
 * ./water.ts does the same sum.
 */
export function blendFlow(w: readonly number[], flows: readonly (Ground | null)[]): Ground {
  let x = 0;
  let z = 0;
  let sum = 0;
  flows.forEach((f, i) => {
    if (!f) return;
    const k = w[i] * w[i] * (3 - 2 * w[i]);
    x += f.x * k;
    z += f.z * k;
    sum += k;
  });
  return sum > 1e-6 ? { x: x / sum, z: z / sum } : { x: 0, z: 0 };
}

/** The key of the hex a ground point is in (cube rounding). */
export function hexKeyAt(x: number, z: number): string {
  const q = x / (Math.sqrt(3) / 2);
  const r = z - q / 2;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(-q - r);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs + q + r);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  // Adding zero turns -0 into 0.
  return `${rq + 0},${rr + 0}`;
}

/** The two sides that meet at corner `i` of a hex (hexLayout.hexCorners order). */
export const cornerSides = (i: number): [Facing, Facing] => [((i + 1) % 6) as Facing, ((i + 2) % 6) as Facing];

/** Surface drift at a ground point, a whirlpool's spin included. Zero where there is no water. */
export function flowAt(map: WaterMap, x: number, z: number): Ground {
  const hex = map.hexes.get(hexKeyAt(x, z));
  if (!hex) return { x: 0, z: 0 };
  const dx = x - hex.centre.x;
  const dz = z - hex.centre.z;
  const i = ((Math.round((Math.atan2(dz, dx) * 3) / Math.PI) % 6) + 6) % 6;
  const [f1, f2] = cornerSides(i);
  const v1 = facingVector(f1);
  const v2 = facingVector(f2);
  // The point as w1 v1 + w2 v2 from the hex's centre.
  const det = v1.x * v2.z - v2.x * v1.z;
  const w1 = Math.max(0, (dx * v2.z - v2.x * dz) / det);
  const w2 = Math.max(0, (v1.x * dz - dx * v1.z) / det);
  const flow = (f: Facing) => map.hexes.get(hexKey(step(hex.pos, f)))?.flow ?? null;
  const out = blendFlow([Math.max(0, 1 - w1 - w2), w1, w2], [hex.flow, flow(f1), flow(f2)]);
  if (hex.spin) {
    const r = Math.max(0.05, Math.hypot(dx, dz));
    const k = Math.min(1, Math.max(0, (WHIRL_RADIUS + 0.06 - r) / 0.2));
    // Round, faster toward the middle, and in.
    const round = (hex.spin * k * 0.36) / (r + 0.12);
    const inward = (k * 0.09) / r;
    out.x += -dz * round - dx * inward;
    out.z += dx * round - dz * inward;
  }
  return out;
}

// ------------------------------------------------------------------ banks
/** The funnel's mouth. Inside the hex, so it never shows on the next one. */
export const WHIRL_RADIUS = 0.46;
/** How far the waterline stands inside the hex's edge, on average. */
const INSET = 0.075;
/** How tightly the waterline turns a hexagon's corner: higher = sharper. */
const CORNER = 15;

/** Smooth noise in [-1, 1], fixed for a place. */
export function groundNoise(x: number, z: number, salt: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const at = (i: number, j: number) => hash01(ix + i, iz + j, salt);
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * sx;
  const low = at(0, 1) + (at(1, 1) - at(0, 1)) * sx;
  return (top + (low - top) * sz) * 2 - 1;
}

const segmentDistance = (x: number, z: number, a: Ground, b: Ground) => {
  const ex = b.x - a.x;
  const ez = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez)));
  return Math.hypot(x - a.x - ex * t, z - a.z - ez * t);
};

export type Shore = (x: number, z: number) => number;

/**
 * Distance from the waterline: positive over water, negative on land. The line
 * wanders and rounds off the hexagons' corners, but always stays inside the
 * water hexes, so what is wet on screen is what is wet in the rules.
 */
export function shoreline(map: WaterMap): Shore {
  const near = new Map<string, BankEdge[]>();
  for (const e of map.banks) {
    // Every hex within two steps can feel this edge.
    for (let dq = -2; dq <= 2; dq++) {
      for (let dr = -2; dr <= 2; dr++) {
        const k = `${e.hex.pos.q + dq},${e.hex.pos.r + dr}`;
        const list = near.get(k);
        if (list) list.push(e);
        else near.set(k, [e]);
      }
    }
  }
  const memo = new Map<string, number>();
  return (x, z) => {
    const place = `${Math.round(x * 4096)},${Math.round(z * 4096)}`;
    const known = memo.get(place);
    if (known !== undefined) return known;
    const key = hexKeyAt(x, z);
    let min = 1;
    let sum = Math.exp(-CORNER);
    for (const e of near.get(key) ?? []) {
      const d = segmentDistance(x, z, e.a, e.b);
      if (d < min) min = d;
      sum += Math.exp(-CORNER * d);
    }
    // How much a corner is rounded off: next to nothing beside one straight edge.
    const round = Math.max(0, min + Math.log(sum) / CORNER);
    const wander = groundNoise(x * 2.7, z * 2.7, 71) * 0.03 + groundNoise(x * 7.5, z * 7.5, 72) * 0.013;
    const d = (map.hexes.has(key) ? min : -min) - round - INSET + wander;
    memo.set(place, d);
    return d;
  };
}

export interface BankStone {
  x: number;
  z: number;
  size: number;
  yaw: number;
  /** 0 bare .. 1 mossed over. */
  moss: number;
  tint: number;
}

/** Stones along the waterline, in loose clusters, and a heap where a stream rises at the board's edge. */
export function bankStones(map: WaterMap, shore: Shore): BankStone[] {
  const out: BankStone[] = [];
  for (const e of map.banks) {
    const { q, r } = e.hex.pos;
    const v = facingVector(e.side);
    const spring = !e.solid && e.hex.current !== null && v.x * e.hex.flow.x + v.z * e.hex.flow.z < -0.4;
    // Whole stretches are nearly bare: clusters read as nature, an even row as a kerb.
    const busy = hash01(q, r, e.side, 41);
    const count = spring ? 5 : busy < 0.3 ? 1 : 2 + Math.floor(busy * 5);
    const middle = spring ? 0 : (hash01(q, r, e.side, 42) - 0.5) * 0.6;
    for (let i = 0; i < count; i++) {
      const spread = (hash01(q, r, e.side, i, 43) - 0.5) * (spring ? 1 : 0.75);
      const t = Math.min(0.96, Math.max(0.04, 0.5 + middle + spread));
      let x = e.a.x + (e.b.x - e.a.x) * t;
      let z = e.a.z + (e.b.z - e.a.z) * t;
      const big = hash01(q, r, e.side, i, 44);
      const size = spring ? 0.045 + big * 0.045 : 0.02 + big * big * big * 0.06;
      // Walk in from the hex's edge to where the stone sits against the water.
      const want = -0.03 + hash01(q, r, e.side, i, 45) * 0.045;
      for (let n = 0; n < 14 && shore(x, z) < want; n++) {
        x -= v.x * 0.014;
        z -= v.z * 0.014;
      }
      out.push({
        x,
        z,
        size,
        yaw: hash01(q, r, e.side, i, 46) * Math.PI * 2,
        moss: hash01(q, r, e.side, i, 47),
        tint: hash01(q, r, e.side, i, 48),
      });
    }
  }
  return out;
}

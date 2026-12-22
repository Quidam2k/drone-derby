// Where the camera wants to be on a Hedgerow course (#8436). Pure numbers, no
// three.js: hexScene eases toward these and owns the lens.
//
// Todd's rule for play (msg 80404): every racer stays in the picture, it draws
// in only when they are close together, and it never drifts, spins or shakes.
// So the camera is planned once per REGISTER, not once per event: it frames
// everywhere every racer will be before the next register starts, then holds
// still. Each racer gets a clear margin and, where there is room, the flag it
// is running for. A new plan the current frame already covers is ignored.
//
// The showy moves are kept for the two moments nobody is reading the board:
// the opening, and the win.

import { FACINGS, hexKey, parseKey, step } from '../engine';
import type { Hex, HexBoardDef, HexEvent } from '../engine';
import { facingVector, hexToWorld, type Ground } from './hexLayout';

export interface Frame {
  /** The ground point aimed at, and how far back the camera stands. */
  x: number;
  z: number;
  distance: number;
}

export interface Lens {
  /** Degrees. */
  yaw: number;
  tilt: number;
  fov: number;
  aspect: number;
}

/** Share of the half-picture the action may fill, its margin included. */
const FILL = 0.94;
/** Clear ground kept on every side of every racer, in hexes (msg 80404: "seems to zoom in too much"). */
export const MARGIN = 1.5;
/** A racer's height with its ears up, so heads are never cropped. */
const HEAD = 0.75;
/** Closest the play camera comes, however tightly they bunch up. */
const NEAREST = 21;
const RAD = Math.PI / 180;

/** Where a ground point lands on the picture, in half-pictures (-1 to 1). */
function project(p: Ground, height: number, f: Frame, lens: Lens): { x: number; y: number } {
  const yaw = lens.yaw * RAD;
  const tilt = lens.tilt * RAD;
  const tan = Math.tan((lens.fov * RAD) / 2);
  const dx = p.x - f.x;
  const dz = p.z - f.z;
  const side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const near = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  const depth = Math.max(0.5, f.distance - near * Math.cos(tilt) - height * Math.sin(tilt));
  return { x: side / (depth * tan * lens.aspect), y: (height * Math.cos(tilt) - near * Math.sin(tilt)) / (depth * tan) };
}

/** The picture's extremes over some points: feet for the bottom, heads for the top. */
function extent(points: readonly Ground[], f: Frame, lens: Lens) {
  let left = Infinity;
  let right = -Infinity;
  let top = -Infinity;
  let bottom = Infinity;
  for (const p of points) {
    const foot = project(p, 0, f, lens);
    const head = project(p, HEAD, f, lens);
    left = Math.min(left, foot.x, head.x);
    right = Math.max(right, foot.x, head.x);
    top = Math.max(top, head.y);
    bottom = Math.min(bottom, foot.y);
  }
  return { left, right, top, bottom };
}

/** The closest frame that holds every point, solved in true perspective. */
export function frameFor(points: readonly Ground[], lens: Lens, nearest = NEAREST): Frame | null {
  if (!points.length) return null;
  const yaw = lens.yaw * RAD;
  const tan = Math.tan((lens.fov * RAD) / 2);
  const mid = (k: 'x' | 'z') => (Math.min(...points.map((p) => p[k])) + Math.max(...points.map((p) => p[k]))) / 2;
  const f: Frame = { x: mid('x'), z: mid('z'), distance: nearest * 2 };
  for (let i = 0; i < 24; i++) {
    const e = extent(points, f, lens);
    // Slide until the action is centred, then come as close as it allows.
    const side = ((e.left + e.right) / 2) * f.distance * tan * lens.aspect;
    const up = ((e.top + e.bottom) / 2) * f.distance * tan / Math.sin(lens.tilt * RAD);
    f.x += side * Math.cos(yaw) - up * Math.sin(yaw);
    f.z += -side * Math.sin(yaw) - up * Math.cos(yaw);
    const need = Math.max(e.right - e.left, e.top - e.bottom) / 2 / FILL;
    f.distance = Math.max(nearest, f.distance * (1 + (need - 1) * 0.7));
  }
  return f;
}

/** Is every point comfortably inside this frame? */
export function holds(points: readonly Ground[], f: Frame, lens: Lens): boolean {
  if (!points.length) return true;
  const e = extent(points, f, lens);
  return e.left >= -1 && e.right <= 1 && e.top <= 1 && e.bottom >= -1;
}

/** A point with its clear margin round it. */
export const roomy = (points: readonly Ground[], by = MARGIN): Ground[] =>
  points.flatMap(({ x, z }) => [{ x: x - by, z }, { x: x + by, z }, { x, z: z - by }, { x, z: z + by }]);

/** Everywhere a racer is, or will be before the next register starts, falls included. */
export function registerPoints(
  board: HexBoardDef,
  racers: readonly Hex[],
  events: readonly HexEvent[],
  cursor: number,
): Ground[] {
  const points = racers.map(hexToWorld);
  const add = (...hexes: Hex[]) => points.push(...hexes.map(hexToWorld));
  for (let i = cursor; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'register-started' && i > cursor) break;
    if ('from' in e && typeof e.from === 'object') add(e.from, e.to as Hex);
    else if (e.type === 'racer-respawned') add(e.pos);
    else if (e.type === 'conveyor-bumped') add(...e.riders.flatMap((r) => [r.from, r.to]));
    else if (e.type === 'racer-fell' && e.cause === 'edge') {
      const c = hexToWorld(e.at);
      for (const f of FACINGS) {
        if (board.cells[hexKey(step(e.at, f))]) continue;
        const v = facingVector(f);
        points.push({ x: c.x + v.x * 1.3, z: c.z + v.z * 1.3 });
      }
    }
  }
  return points;
}

/** The flag each racer is running for, nearest the action first. */
export function nextFlags(board: HexBoardDef, racers: readonly { pos: Hex; checkpoints: number }[]): Ground[] {
  const at = new Map<number, Ground>();
  for (const [key, tile] of Object.entries(board.cells)) if (tile.kind === 'checkpoint') at.set(tile.n, hexToWorld(parseKey(key)));
  for (const f of board.flags ?? []) at.set(f.n, hexToWorld(f.pos));
  const wanted = [...new Set(racers.map((r) => r.checkpoints + 1))].flatMap((n) => at.get(n) ?? []);
  const reach = (p: Ground) => Math.min(...racers.map((r) => Math.hypot(hexToWorld(r.pos).x - p.x, hexToWorld(r.pos).z - p.z)));
  return wanted.sort((a, b) => reach(a) - reach(b));
}

/** Come in only for a clearly closer picture; a small difference is not worth moving for. */
const WORTH_CLOSING = 0.75;
/** Flags are kept in while the picture stays at least this much closer than the whole course. */
const FLAG_LIMIT = 0.9;

/**
 * The frame to hold for this register. Keeps `now` when it already shows every
 * racer with room to spare and a new one would not be clearly closer; never
 * wider than `whole`.
 */
export function planFrame(points: readonly Ground[], flags: readonly Ground[], now: Frame, whole: Frame, lens: Lens): Frame {
  const must = roomy(points);
  let next = frameFor(must, lens);
  if (!next || next.distance >= whole.distance * 0.96) return whole;
  const kept = [...must];
  for (const flag of flags) {
    const wider = frameFor([...kept, ...roomy([flag], 0.6)], lens);
    if (!wider || wider.distance > whole.distance * FLAG_LIMIT) break;
    kept.push(...roomy([flag], 0.6));
    next = wider;
  }
  if (holds(must, now, lens) && next.distance > now.distance * WORTH_CLOSING) return now;
  return next;
}

/** One step of a critically damped spring: leaves gently, lands gently, never overshoots. */
export function spring(value: number, speed: number, target: number, rate: number, dt: number): { value: number; speed: number } {
  const gap = value - target;
  const push = (speed + rate * gap) * dt;
  const fade = Math.exp(-rate * dt);
  return { value: target + (gap + push) * fade, speed: (speed - rate * push) * fade };
}

// ------------------------------------------------------------- the showy ones
/** A whole camera pose: a frame, the height it looks at, and the angle it is seen from. */
export interface Pose extends Frame {
  y: number;
  yaw: number;
  tilt: number;
}

/** From one pose to another. Distances blend by ratio, so a long pull-back feels even. */
export function blend(a: Pose, b: Pose, k: number): Pose {
  const mix = (p: number, q: number) => p + (q - p) * k;
  const turn = ((((b.yaw - a.yaw) % 360) + 540) % 360) - 180;
  return {
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    z: mix(a.z, b.z),
    distance: a.distance * Math.pow(b.distance / a.distance, k),
    yaw: a.yaw + turn * k,
    tilt: mix(a.tilt, b.tilt),
  };
}

const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const ease = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);

export const OPENING_SECONDS = 4.2;
/** Down in the grass behind the start line, every racer in view against the sun. */
export function openingPose(racers: readonly Ground[], lens: Lens): Pose {
  const low = { yaw: 34, tilt: 12 };
  const f = frameFor(roomy(racers, 0.6), { ...lens, ...low }, 8) ?? { x: 0, z: 0, distance: 12 };
  return { ...f, ...low, y: 0.2 };
}
/** How much of the opening is left: held low for a breath, then the climb. Exactly 0 once done. */
export const openingLeft = (t: number) => (t < OPENING_SECONDS ? 1 - ease(clamp01((t - 0.9) / (OPENING_SECONDS - 0.9))) : 0);

export const WIN_SECONDS = 1.7;
/** The win: one long move down to the winner's eye line. */
export const winPose = (at: Ground): Pose => ({ ...at, y: 0.46, distance: 4.9, yaw: -18, tilt: 14 });
export const winShare = (t: number) => ease(clamp01(t / WIN_SECONDS));

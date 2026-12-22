// Where the camera wants to be on a Hedgerow course (#8436). Pure numbers, no
// three.js: hexScene eases toward these and owns the lens.
//
// Todd's rule for play (msg 80404): every racer stays in the picture, it draws
// in only when they are close together, and it never drifts, spins or shakes.
// So the camera is planned once per REGISTER, not once per event: it frames
// everywhere every racer will be before the next register starts, then holds
// still. A new plan that the current frame already covers is ignored.
//
// The showy moves are kept for the two moments nobody is reading the board:
// the opening, and the win.

import { FACINGS, hexKey, step } from '../engine';
import type { Hex, HexBoardDef, HexEvent } from '../engine';
import { facingVector, hexToWorld, type BoardBounds, type Ground } from './hexLayout';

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

/** Share of the half-picture the action may fill; the rest is breathing room. */
const FILL_X = 0.84;
const FILL_TOP = 0.8;
const FILL_BOTTOM = 0.84;
/** A racer's height with its ears up, so heads are never cropped. */
const HEAD = 0.75;
/** Closest the play camera comes, however tightly they bunch up. */
const NEAREST = 13.5;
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
    const up = ((e.top - FILL_TOP + (e.bottom + FILL_BOTTOM)) / 2) * f.distance * tan / Math.sin(lens.tilt * RAD);
    f.x += side * Math.cos(yaw) - up * Math.sin(yaw);
    f.z += -side * Math.sin(yaw) - up * Math.cos(yaw);
    const need = Math.max((e.right - e.left) / 2 / FILL_X, (e.top - e.bottom) / (FILL_TOP + FILL_BOTTOM));
    f.distance = Math.max(nearest, f.distance * (1 + (need - 1) * 0.7));
  }
  return f;
}

/** Is every point comfortably inside this frame? */
export function holds(points: readonly Ground[], f: Frame, lens: Lens): boolean {
  if (!points.length) return true;
  const e = extent(points, f, lens);
  return e.left >= -0.93 && e.right <= 0.93 && e.top <= 0.93 && e.bottom >= -0.93;
}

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

/** Come in only for a clearly closer picture; a hair's difference is not worth moving for. */
const WORTH_CLOSING = 0.8;

/**
 * The frame to hold for this register. Keeps `now` when it already shows
 * everything and a new one would not be clearly closer; never wider than `whole`.
 */
export function planFrame(points: readonly Ground[], now: Frame, whole: Frame, lens: Lens): Frame {
  const next = frameFor(points, lens);
  if (!next || next.distance >= whole.distance * 0.96) return whole;
  if (now.distance < whole.distance * 0.96 && holds(points, now, lens) && next.distance > now.distance * WORTH_CLOSING) return now;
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
/** A change of view, laid over the play camera's own: degrees, degrees, and a share of its distance. */
export interface Flourish {
  yaw: number;
  tilt: number;
  /** Multiplies the distance. */
  reach: number;
  /** 0 = aim where the play camera aims, 1 = aim at the flourish's own subject. */
  pull: number;
}

export const NO_FLOURISH: Flourish = { yaw: 0, tilt: 0, reach: 1, pull: 0 };

export const OPENING_SECONDS = 5;
const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const ease = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);

/**
 * The opening: down in the grass beside the start line, racers against the sun,
 * then up and back over the hedges into the play view. Exactly nothing once done.
 */
export function opening(t: number, tilt: number): Flourish {
  if (!(t < OPENING_SECONDS)) return NO_FLOURISH;
  // A held breath down low first, creeping forward, then the climb.
  const climb = 1 - ease(clamp01((t - 1.1) / (OPENING_SECONDS - 1.1)));
  const creep = clamp01(t / 1.6);
  return { yaw: 38 * climb, tilt: (11 - tilt) * climb, reach: 1 - (0.7 + 0.03 * creep) * climb, pull: climb };
}

export const WIN_SECONDS = 1.7;
/** The win: one long move down to the winner's eye line, and stay there. */
export function winning(t: number, tilt: number): Flourish {
  const k = ease(clamp01(t / WIN_SECONDS));
  return { yaw: -24 * k, tilt: (24 - tilt) * k, reach: 1 - 0.62 * k, pull: k };
}

/** The middle of the start line, where the opening looks. */
export function startLine(board: HexBoardDef, bounds: BoardBounds): Ground {
  const starts = Object.keys(board.cells).filter((k) => board.cells[k].kind === 'spawn');
  if (!starts.length) return bounds.centre;
  const at = starts.map((k) => {
    const [q, r] = k.split(',').map(Number);
    return hexToWorld({ q, r });
  });
  return { x: at.reduce((s, p) => s + p.x, 0) / at.length, z: at.reduce((s, p) => s + p.z, 0) / at.length };
}

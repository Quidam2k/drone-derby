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
import { frameFor, roomy, type Lens, type Pose } from '../../components/board3d/playCamera';
import type { Ground } from '../../components/board3d/playCamera';
import { facingVector, hexToWorld } from './hexLayout';

export { MARGIN, blend, frameFor, holds, planFrame, roomy, spring, type Frame, type Lens, type Pose } from '../../components/board3d/playCamera';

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

/** Every flag by number, as tall as its banner's pole. */
export function flagPoints(board: HexBoardDef): Map<number, Ground> {
  const at = new Map<number, Ground>();
  const add = (n: number, pos: Hex) => at.set(n, { ...hexToWorld(pos), h: 1.35 });
  for (const [key, tile] of Object.entries(board.cells)) if (tile.kind === 'checkpoint') add(tile.n, parseKey(key));
  for (const f of board.flags ?? []) add(f.n, f.pos);
  return at;
}

/** The flag each racer is running for, nearest the action first. */
export function nextFlags(board: HexBoardDef, racers: readonly { pos: Hex; checkpoints: number }[]): Ground[] {
  const at = flagPoints(board);
  const wanted = [...new Set(racers.map((r) => r.checkpoints + 1))].flatMap((n) => at.get(n) ?? []);
  const reach = (p: Ground) => Math.min(...racers.map((r) => Math.hypot(hexToWorld(r.pos).x - p.x, hexToWorld(r.pos).z - p.z)));
  return wanted.sort((a, b) => reach(a) - reach(b));
}

// ------------------------------------------------------------- the showy ones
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

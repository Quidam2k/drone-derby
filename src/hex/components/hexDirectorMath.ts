// The camera director's decisions for Hedgerow Hustle, deliberately free of
// `three`. The classic director (components/board3d/directorMath.ts) owns the
// rules — interest floor, look-ahead, clustering, dwell — and its header says
// why each exists; this module supplies only what is hex-specific: how much
// each HexEvent is worth, and which points it needs in frame.
//
// Points are WORLD GROUND coordinates ({ x: world x, y: world z }), not hexes.
// hexLayout puts adjacent hex centres exactly 1 apart, the same spacing the
// square board's tiles have, so every classic constant in tiles (MIN_RADIUS,
// MAX_SPREAD, OVERHANG_TILES, EDGE_MARGIN) carries over unscaled.

import { FACINGS, inBounds, step } from '../engine';
import type { Hex, HexBoardDef, HexEvent, PlayerId } from '../engine';
import {
  MIN_RADIUS,
  OVERHANG_TILES,
  planShotBy,
  type FramePoint,
  type Shot,
} from '../../components/board3d/directorMath';
import { facingVector, hexToWorld } from './hexLayout';

/** Why the hex camera is where it is. `'robot'` is the follow-my-racer lock. */
export type HexShotReason = HexEvent['type'] | 'robot';
export type HexShot = Shot<HexShotReason>;

export interface HexDirectorContext {
  board: HexBoardDef;
  /** Where a player's racer is right now, or null if it isn't on the board. */
  racerAt(player: PlayerId): Hex | null;
}

/**
 * How much a shot is worth, in [0, 1] — the classic table (see `interestOf`
 * there for the reasoning behind each number) under the hex event names.
 */
export function hexInterestOf(e: HexEvent): number {
  switch (e.type) {
    case 'game-won':
      return 1;
    case 'racer-destroyed':
    case 'racer-fell':
      return 0.9;
    case 'checkpoint-claimed':
      return 0.8;
    case 'laser-fired':
      // A hit is a story; magic missiles flying down an empty row every
      // register are scenery, a racer's missed blowgun dart is worth a glance.
      if (e.hit) return 0.7;
      return e.source === 'racer' ? 0.4 : 0.15;
    case 'racer-teleported':
      return 0.7;
    case 'racer-respawned':
      return 0.65;
    case 'racer-materialized':
      return 0.3;
    case 'repulsed':
    case 'crusher-crushed':
      return 0.6;
    case 'damage':
      return 0.55;
    case 'racer-blocked':
    case 'pusher-fired':
    case 'conveyor-bumped':
      return 0.5;
    case 'racer-powered-down':
    case 'racer-powered-up':
      return 0.45;
    case 'racer-moved':
    case 'repair':
      return 0.35;
    case 'conveyor-moved':
      return 0.3;
    case 'racer-rotated':
    case 'gear-rotated':
    case 'conveyor-rotated':
      return 0.25;
    case 'card-revealed':
      return 0.05;
    case 'register-locked':
    case 'register-unlocked':
    case 'life-lost':
    case 'player-eliminated':
    case 'turn-started':
    case 'turn-ended':
    case 'register-started':
      return 0;
    default:
      // An event this build doesn't know (a newer server): not worth a cut.
      return 0;
  }
}

const ground = (h: Hex): FramePoint => {
  const w = hexToWorld(h);
  return { x: w.x, y: w.z };
};

/** Every point that must be in frame for a hex event to read. */
export function hexEventPoints(e: HexEvent, ctx: HexDirectorContext): FramePoint[] {
  const of = (player: PlayerId) => {
    const h = ctx.racerAt(player);
    return h ? [ground(h)] : [];
  };
  switch (e.type) {
    case 'racer-moved':
    case 'conveyor-moved':
    case 'racer-teleported':
    case 'repulsed':
      // Both ends: a push that starts off-frame and ends on it reads as a teleport.
      return [ground(e.from), ground(e.to)];
    case 'racer-blocked':
    case 'racer-destroyed':
    case 'crusher-crushed':
      return [ground(e.at)];
    case 'conveyor-bumped':
      // Every rider and the hex it was bound for (#8413).
      return e.riders.flatMap((r) => [ground(r.from), ground(r.to)]);
    case 'pusher-fired':
      return [ground(e.at), ground(step(e.at, e.dir))];
    case 'racer-fell':
      return e.cause === 'edge' ? [ground(e.at), ...offBoardPoints(e.at, ctx.board)] : [ground(e.at)];
    case 'racer-respawned':
    case 'racer-materialized':
      return [ground(e.pos)];
    case 'laser-fired': {
      // Both ends of the beam, so muzzle and impact are both on screen.
      if (e.path.length === 0) return [ground(e.origin)];
      return [ground(e.origin), ground(e.path[e.path.length - 1])];
    }
    case 'racer-rotated':
    case 'gear-rotated':
    case 'conveyor-rotated':
    case 'damage':
    case 'repair':
    case 'register-locked':
    case 'register-unlocked':
    case 'life-lost':
    case 'player-eliminated':
    case 'checkpoint-claimed':
    case 'game-won':
    case 'card-revealed':
    case 'racer-powered-down':
    case 'racer-powered-up':
      return of(e.player);
    case 'turn-started':
    case 'turn-ended':
    case 'register-started':
      return [];
    default:
      return [];
  }
}

/**
 * Where a racer thrown off the rim lands, as points past the edge.
 *
 * `racer-fell`'s `at` is the last on-board hex. A hex board has no four rims to
 * test against, so every side of `at` that faces off the board gets a point
 * OVERHANG_TILES out — a corner hex extends several ways, which over-widens the
 * shot by a fraction of a tile and is the safe answer, as in classic.
 */
function offBoardPoints(at: Hex, board: HexBoardDef): FramePoint[] {
  const c = ground(at);
  const out: FramePoint[] = [];
  for (const f of FACINGS) {
    if (inBounds(board, step(at, f))) continue;
    const v = facingVector(f);
    out.push({ x: c.x + v.x * OVERHANG_TILES, y: c.y + v.z * OVERHANG_TILES });
  }
  return out;
}

/** The shot for a look-ahead window of hex events; null frames the whole board. */
export function planHexShot(
  window: readonly HexEvent[],
  ctx: HexDirectorContext,
  minRadius = MIN_RADIUS,
): HexShot | null {
  return planShotBy(window, hexInterestOf, (e) => hexEventPoints(e, ctx), minRadius);
}

// #8410: Hedgerow Hustle twin of src/components/tv/pendingFacing.ts. A
// just-respawned racer's player taps one of six facings on their phone before
// submitting; the TV turns the racer as soon as the tap lands, through the same
// visual override HexProgrammingView.liveVisual uses. Display only.

import type { Facing } from '../engine';
import type { HexVisual } from './hexVisualState';

const isHexFacing = (f: unknown): f is Facing =>
  typeof f === 'number' && Number.isInteger(f) && f >= 0 && f <= 5;

/** The visual with each pending facing applied; the input is never mutated. */
export function applyHexPendingFacings(
  visual: HexVisual,
  players: readonly { seat: number; pendingFacing: unknown }[],
): HexVisual {
  let racers = visual.racers;
  for (const p of players) {
    const racer = racers[p.seat];
    // Only a hex facing (a classic compass letter is ignored) and only a racer
    // actually on the board; the server already limits picks to respawned ones.
    if (!racer || !racer.visible || !isHexFacing(p.pendingFacing)) continue;
    if (racer.facing === p.pendingFacing) continue;
    if (racers === visual.racers) racers = [...racers];
    racers[p.seat] = { ...racer, facing: p.pendingFacing };
  }
  return racers === visual.racers ? visual : { ...visual, racers };
}

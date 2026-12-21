// #8409: a just-respawned robot's player taps a re-entry facing on their phone
// before submitting. The TV turns the robot as soon as the tap lands, using the
// same visual override the phone's own board uses (ProgrammingView.liveVisual).

import type { Direction } from '../../engine';
import type { VisualState } from '../replay/visualState';

const COMPASS = new Set<unknown>(['N', 'E', 'S', 'W']);

/** The visual with each pending facing applied; the input is never mutated. */
export function applyPendingFacings(
  visual: VisualState,
  players: readonly { seat: number; pendingFacing: unknown }[],
): VisualState {
  let robots = visual.robots;
  for (const p of players) {
    const robot = robots[p.seat];
    // Only a compass letter (this is the classic TV) and only a robot that is
    // actually on the board; the server already limits picks to respawned robots.
    if (!robot || !robot.visible || !COMPASS.has(p.pendingFacing)) continue;
    if (robot.facing === p.pendingFacing) continue;
    if (robots === visual.robots) robots = [...robots];
    robots[p.seat] = { ...robot, facing: p.pendingFacing as Direction };
  }
  return robots === visual.robots ? visual : { ...visual, robots };
}

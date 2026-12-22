// What the derby's play camera has to keep in the picture (#8435).
// ./playCamera solves the frame round it.

import type { BoardDef, EngineEvent, Position } from '../../engine';
import { checkpointPositions } from '../../engine';
import { laserMuzzle } from './boardMesh';
import { laserReach } from './laserLines';
import { eventDuration } from '../replay/eventPresentation';
import type { RobotVisual } from '../replay/visualState';
import { clearFloor, holds, planFrame, type Frame, type Ground, type Lens } from './playCamera';

/** The margin is a full square and a bit beyond a robot's own tile; `nearest` suits the derby's 27 degree lens. */
export const DERBY_FRAMING = { nearest: 11.5, fill: 0.98, margin: 1.7, stretch: 1.2, centre: true };
/** Top of a flag on its pole. */
const FLAG_TALL = 1.15;

/** How long before a robot lands on the start row the picture starts to open, in ms: about as long as the move takes. */
const PULL_BACK = 1000;

const ground = (p: Position): Ground => ({ x: p.x + 0.5, z: p.y + 0.5 });
const flagGround = (p: Position): Ground => ({ ...ground(p), h: FLAG_TALL });

/** Everywhere a robot is, or will be before the next register starts. */
export function registerPath(robots: readonly RobotVisual[], events: readonly EngineEvent[], cursor: number): Ground[] {
  const cells = robots.filter((r) => r.visible).map((r) => r.pos);
  // From cursor - 1: the event on screen now is still being acted out.
  let ahead = 0;
  for (let i = Math.max(0, cursor - 1); i < events.length; i++) {
    const e = events[i];
    const until = ahead;
    ahead += eventDuration(e);
    // Register 1 is framed from the very top of the turn, so the turn opens with one move, not two.
    if (e.type === 'register-started' && i >= cursor && e.register > 1) break;
    // A robot back on the start row would hold the picture wide for a whole
    // register: wait until it is about to land.
    if (e.type === 'robot-respawned' && until > PULL_BACK) continue;
    if ('from' in e && typeof e.from === 'object') cells.push(e.from, e.to as Position);
    else if (e.type === 'conveyor-bumped') cells.push(...e.riders.flatMap((r) => [r.from, r.to]));
    else if ('at' in e) cells.push(e.at);
    else if ('pos' in e) cells.push(e.pos);
  }
  return cells.map(ground);
}

/** The flag each robot is racing for, nearest to one of them first. */
export function nextFlags(board: BoardDef, robots: readonly RobotVisual[]): Ground[] {
  const flags = checkpointPositions(board);
  const on = robots.filter((r) => r.visible);
  const reach = (p: Position) => Math.min(...on.map((r) => Math.hypot(r.pos.x - p.x, r.pos.y - p.y)));
  return [...new Set(on.flatMap((r) => flags[r.checkpoints] ?? []))].sort((a, b) => reach(a) - reach(b)).map(flagGround);
}

/** Where the emitters stand whose beams cross the floor the robots are on: a beam must not come from nowhere. */
export function emittersNear(board: BoardDef, path: readonly Ground[]): Ground[] {
  const xs = path.map((p) => p.x);
  const zs = path.map((p) => p.z);
  const inside = (p: Position) =>
    p.x + 0.5 >= Math.min(...xs) - 1 && p.x + 0.5 <= Math.max(...xs) + 1 && p.y + 0.5 >= Math.min(...zs) - 1 && p.y + 0.5 <= Math.max(...zs) + 1;
  return board.lasers.filter((l) => laserReach(board, l, () => false).some(inside)).map((l) => {
    const { x, z } = laserMuzzle(l);
    return { x, z };
  });
}

/** The frame to hold right now. Within a register it only ever opens up, and only if someone would leave it. */
export function playFrameFor(
  board: BoardDef,
  robots: readonly RobotVisual[],
  events: readonly EngineEvent[],
  cursor: number,
  now: Frame,
  whole: Frame,
  lens: Lens,
  newTurn = false,
): Frame {
  const path = registerPath(robots, events, cursor);
  const fresh = newTurn || cursor === 0 || events[cursor - 1]?.type === 'register-started';
  if (!fresh && (now.distance === whole.distance || holds(clearFloor(path, DERBY_FRAMING.margin, board), now, lens))) return now;
  return planFrame(path, nextFlags(board, robots), now, whole, lens, {
    ...DERBY_FRAMING,
    bounds: board,
    extras: emittersNear(board, path),
    things: checkpointPositions(board).map(flagGround),
  });
}

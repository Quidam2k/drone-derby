// When the opening shot plays: at the start of a game, once, and never again.
// A reload, a reopened tab or a second look at turn 1 goes straight to the board.

import { hexKey } from '../engine';
import type { HexBoardProps } from './hexBoardShared';

type Shown = Pick<HexBoardProps, 'board' | 'visual' | 'events'>;

const KEY = (course: string) => `hh-opening:${course}`;

/** Every racer still unhurt on a start square, and no replay running. */
export function atTheStart({ board, visual, events }: Shown): boolean {
  return (
    !events &&
    visual.winner === null &&
    visual.racers.length > 0 &&
    visual.racers.every((r) => r.visible && r.checkpoints === 0 && r.damage === 0 && board.cells[hexKey(r.pos)]?.kind === 'spawn')
  );
}

/** Should the opening play now? Says yes once a game. */
export function opensNow(shown: Shown): boolean {
  if (!atTheStart(shown)) return false;
  try {
    // Survives a reload, so the reloaded page knows it has been seen.
    if (sessionStorage.getItem(KEY(shown.board.name))) return false;
    sessionStorage.setItem(KEY(shown.board.name), '1');
    return true;
  } catch {
    // Nowhere to remember it: better no opening than one after every turn.
    return false;
  }
}

/** Once the race is under way, the next game on this course may open again. */
export function noteRace(shown: Shown): void {
  if (shown.events || atTheStart(shown)) return;
  try {
    sessionStorage.removeItem(KEY(shown.board.name));
  } catch {
    // Nothing was remembered either.
  }
}

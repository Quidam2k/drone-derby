// Board sanity lint (#8407): every built-in board, and every course part,
// must have (a) each board laser mounted on a wall — a wall on the edge
// behind its emitter — and (b) each curved belt fed at its entry edge, so a
// rider is never turned by a curve no belt can carry it onto. Both were found
// broken on 12/21: floating lasers on The Gauntlet and our other own boards,
// and curves on several boards that pointed the wrong way out of their chain.
// Custom boards get (a) as an editor warning through validateBoard.

import { describe, expect, it } from 'vitest';
import { BUILTIN_BOARDS, PART_BOARDS } from '../boards';
import { DIR_VECTORS, inBounds, opposite, rotate, step } from '../board';
import type { BoardDef, Direction, Position } from '../types';
import { unmountedLasers } from '../validate';

/**
 * Curves allowed to be unfed, each with its reason. Key: `<board key> x,y`.
 * Empty is the goal; add an entry only for a deliberate design.
 */
const UNFED_CURVE_OK: Record<string, string> = {};

/**
 * Boards allowed an unmounted laser for now, each with its reason. The
 * Gauntlet's fix moves its checkpoint, which changes the golden-game
 * fixture, so it lands with the #8404/#8405 engine work and its single
 * fixture regeneration.
 */
const UNMOUNTED_LASER_OK: Record<string, string> = {
  'the-gauntlet': 'fixed with #8404/#8405 (one golden-game regen)',
};

/** Curves whose entry edge has no belt pointing into them. */
function unfedCurves(board: BoardDef): Position[] {
  const out: Position[] = [];
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const t = board.tiles[y][x];
      if (t.kind !== 'conveyor' || !t.curve) continue;
      // A rider enters moving `heading`, a quarter turn back from the exit.
      const heading: Direction = rotate(t.dir, t.curve === 'cw' ? -1 : 1);
      const from = step({ x, y }, opposite(heading));
      if (!inBounds(board, from)) continue; // fed from off the board (course edge)
      const f = board.tiles[from.y][from.x];
      const fed =
        f.kind === 'conveyor' &&
        from.x + DIR_VECTORS[f.dir].x === x &&
        from.y + DIR_VECTORS[f.dir].y === y;
      if (!fed) out.push({ x, y });
    }
  }
  return out;
}

const ALL: [string, () => BoardDef][] = [
  ...Object.entries(BUILTIN_BOARDS).map(([k, b]) => [k, b.factory] as [string, () => BoardDef]),
  ...Object.entries(PART_BOARDS).map(([k, b]) => [`part:${k}`, b.factory] as [string, () => BoardDef]),
];

describe('board lint (#8407)', () => {
  it.each(ALL)('%s: every laser is mounted on a wall', (key, factory) => {
    const bare = key.replace(/^part:/, '');
    if (UNMOUNTED_LASER_OK[bare]) return;
    const bad = unmountedLasers(factory()).map((l) => `${l.pos.x},${l.pos.y} ${l.facing}`);
    expect(bad).toEqual([]);
  });

  // Bare parts only: a curve fed from off the board edge is how a course
  // part joins its neighbour, and the composed built-ins put docks there.
  const PARTS = ALL.filter(([key]) => key.startsWith('part:'));
  it.each(PARTS)('%s: every curved belt is fed at its entry edge', (key, factory) => {
    const bare = key.replace(/^part:/, '');
    const bad = unfedCurves(factory())
      .map((p) => `${p.x},${p.y}`)
      .filter((cell) => !UNFED_CURVE_OK[`${bare} ${cell}`]);
    expect(bad).toEqual([]);
  });

  it('allowlists name only real problems', () => {
    for (const key of Object.keys(UNMOUNTED_LASER_OK)) {
      expect(unmountedLasers(BUILTIN_BOARDS[key].factory()).length).toBeGreaterThan(0);
    }
  });
});

// Multi-board composition: lay part boards edge-to-edge into one larger
// BoardDef — stacked vertically (factory floor above, docks below) and/or side
// by side. Pure and dependency-free like the rest of the engine — composition
// is purely a BoardDef concern; turn execution never knows a board was composed.

import type { BoardDef, TileDef } from './types';
import { emptyBoard } from './board';
import { MAX_BOARD_SIZE, validateBoard } from './validate';

/**
 * Stack `parts` top-to-bottom (`parts[0]` is the northmost) into one board.
 * A one-column {@link composeGrid}; see it for the spawn / checkpoint / padding
 * rules.
 */
export function composeBoards(parts: BoardDef[], name: string): BoardDef {
  if (parts.length === 0) {
    throw new Error('composeBoards needs at least one part board');
  }
  return composeGrid(
    parts.map((p) => [p]),
    name,
  );
}

/**
 * Lay out `rows` of part boards into one board: each inner array is a row of
 * boards left-to-right, and `rows[0]` is the northmost row.
 *
 * - Spawns are kept ONLY from the first part that has any, scanning the
 *   bottom row first and each row left to right (the docks); spawns in every
 *   other part are stripped.
 * - Checkpoints renumber in that same scan order (bottom row first, left to
 *   right, then upward), preserving each part's internal order, so the race
 *   flows out of the docks.
 * - Parts narrower or shorter than their row/the board are centered and
 *   padded with floor; walls, lasers and the other overlays are offset along
 *   with their part.
 * - Parts must not carry custom flag overlays (those only exist after game
 *   creation).
 *
 * Throws if there are no parts, a row is empty, or the composed board fails
 * `validateBoard` (size outside 6..`maxSize`, bad spawn count, no checkpoints, …).
 */
export function composeGrid(
  rows: BoardDef[][],
  name: string,
  maxSize: number = MAX_BOARD_SIZE,
): BoardDef {
  if (rows.length === 0 || rows.some((r) => r.length === 0)) {
    throw new Error('composeGrid needs at least one part board in every row');
  }
  if (rows.some((r) => r.some((p) => (p.flags?.length ?? 0) > 0))) {
    throw new Error('composeGrid parts must not carry custom flags');
  }

  const rowWidths = rows.map((r) => r.reduce((sum, p) => sum + p.width, 0));
  const rowHeights = rows.map((r) => Math.max(...r.map((p) => p.height)));
  const width = Math.max(...rowWidths);
  const board = emptyBoard(
    name,
    width,
    rowHeights.reduce((a, b) => a + b, 0),
  );

  // Parts in reading order (top row first, left to right), each with its
  // offset and its place in the race (bottom row first, left to right).
  // Spawns and checkpoint numbering follow the race; overlay lists follow
  // reading order.
  const placed: { part: BoardDef; xOff: number; yOff: number; race: number }[] = [];
  let rowY = 0;
  const raceStart: number[] = [];
  for (let r = rows.length - 1, start = 0; r >= 0; r--) {
    raceStart[r] = start;
    start += rows[r].length;
  }
  rows.forEach((row, r) => {
    let x = Math.floor((width - rowWidths[r]) / 2);
    row.forEach((part, c) => {
      placed.push({
        part,
        xOff: x,
        yOff: rowY + Math.floor((rowHeights[r] - part.height) / 2),
        race: raceStart[r] + c,
      });
      x += part.width;
    });
    rowY += rowHeights[r];
  });

  const hasSpawn = (p: BoardDef) => p.tiles.some((row) => row.some((t) => t.kind === 'spawn'));
  const spawnOwner = placed
    .filter((o) => hasSpawn(o.part))
    .reduce((best, o) => Math.min(best, o.race), Infinity);

  const cpCount = (p: BoardDef) => p.tiles.flat().filter((t) => t.kind === 'checkpoint').length;

  placed.forEach(({ part, xOff, yOff, race }) => {
    // Rank this part's checkpoints by their internal numbers, then shift the
    // whole block up past everything earlier in the race.
    const cpBefore = placed
      .filter((o) => o.race < race)
      .reduce((sum, o) => sum + cpCount(o.part), 0);
    const cpNumbers = part.tiles
      .flat()
      .filter((t) => t.kind === 'checkpoint')
      .map((t) => t.n)
      .sort((a, b) => a - b);
    const renumber = new Map(cpNumbers.map((n, rank) => [n, cpBefore + rank + 1]));

    for (let y = 0; y < part.height; y++) {
      for (let x = 0; x < part.width; x++) {
        const t = part.tiles[y][x];
        if (t.kind === 'floor') continue;
        if (t.kind === 'spawn' && race !== spawnOwner) continue;
        const copy: TileDef =
          t.kind === 'checkpoint'
            ? { kind: 'checkpoint', n: renumber.get(t.n) ?? t.n }
            : { ...t };
        board.tiles[yOff + y][xOff + x] = copy;
      }
    }

    for (const w of part.walls) {
      board.walls.push({ ...w, x: w.x + xOff, y: w.y + yOff });
    }
    for (const l of part.lasers) {
      board.lasers.push({
        pos: { x: l.pos.x + xOff, y: l.pos.y + yOff },
        facing: l.facing,
        strength: l.strength,
      });
    }
    for (const p of part.pushers ?? []) {
      (board.pushers ??= []).push({
        pos: { x: p.pos.x + xOff, y: p.pos.y + yOff },
        facing: p.facing,
        registers: [...p.registers],
      });
    }
    for (const c of part.crushers ?? []) {
      (board.crushers ??= []).push({
        pos: { x: c.pos.x + xOff, y: c.pos.y + yOff },
        registers: [...c.registers],
      });
    }
    for (const f of part.flamers ?? []) {
      (board.flamers ??= []).push({
        pos: { x: f.pos.x + xOff, y: f.pos.y + yOff },
        registers: [...f.registers],
      });
    }
  });

  const { errors } = validateBoard(board, maxSize);
  if (errors.length > 0) {
    throw new Error(`Can't compose "${name}": ${errors[0]}`);
  }
  return board;
}

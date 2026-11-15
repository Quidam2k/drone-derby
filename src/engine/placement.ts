// Flag (checkpoint) placement at game creation — the tabletop rule that
// flags move from game to game. Pure board-to-board transform shared by the
// client (setup preview, hot-seat) and Convex createGame (authoritative
// re-application on the server's copy of the board).

import type { BoardDef, FlagOverlay, Position, TileDef } from './types';
import { inBounds, NO_FLAG_KINDS } from './board';

/** Positions of the board's flags (tiles and overlays), sorted by flag number. */
export function checkpointPositions(board: BoardDef): Position[] {
  const flags: { n: number; pos: Position }[] = [];
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const t = board.tiles[y][x];
      if (t.kind === 'checkpoint') flags.push({ n: t.n, pos: { x, y } });
    }
  }
  for (const f of board.flags ?? []) flags.push({ n: f.n, pos: { ...f.pos } });
  return flags.sort((a, b) => a.n - b.n).map((f) => f.pos);
}

/**
 * Replace the board's printed flags: strip every flag (tile or overlay), then
 * place flag 1..n at `placements` in array order. A flag on plain floor becomes
 * a `checkpoint` tile; a flag on any other standable square (belt, gear,
 * wrench, ...) becomes a `board.flags` overlay so the square keeps its own
 * effect. Never mutates the input.
 *
 * Throws on a target that is off the board, duplicated, or unstandable (pit,
 * trap-door, spawn dock). The strip happens first, so a printed flag's cell is
 * a legal target. Callers still run validateBoard on the result for everything
 * it CAN see (flag count etc.).
 */
export function applyFlagPlacements(board: BoardDef, placements: Position[]): BoardDef {
  const tiles: TileDef[][] = board.tiles.map((row) =>
    row.map((t) => (t.kind === 'checkpoint' ? { kind: 'floor' } : t)),
  );
  const overlays: FlagOverlay[] = [];
  const seen = new Set<string>();
  placements.forEach((p, i) => {
    const flag = `flag ${i + 1}`;
    if (!Number.isInteger(p.x) || !Number.isInteger(p.y) || !inBounds(board, p)) {
      throw new Error(`${flag} at (${p.x},${p.y}) is off the board`);
    }
    const key = `${p.x},${p.y}`;
    if (seen.has(key)) throw new Error(`${flag} at (${p.x},${p.y}) is on another flag's square`);
    seen.add(key);
    const target = tiles[p.y][p.x];
    if (target.kind === 'floor') {
      tiles[p.y][p.x] = { kind: 'checkpoint', n: i + 1 };
    } else if (NO_FLAG_KINDS.has(target.kind)) {
      throw new Error(`${flag} at (${p.x},${p.y}) can't sit on a ${target.kind}`);
    } else {
      overlays.push({ pos: { x: p.x, y: p.y }, n: i + 1 });
    }
  });
  const { flags: _printed, ...rest } = board;
  void _printed;
  return { ...rest, tiles, ...(overlays.length > 0 ? { flags: overlays } : {}) };
}

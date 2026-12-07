// What the tooltip says about one board cell (#16450), for both games and
// every renderer: the 3D boards have no DOM titles at all, and the DOM
// board's overlay pieces are pointer-events:none, so their title= never
// showed. One pure function per game builds the lines from board data alone.

import { PIECE_TIP, phaseText, tileTitle } from '../help/pieces';

interface Overlay<P> {
  pos: P;
  registers: number[];
}

function phaseLines<P>(
  board: { pushers?: Overlay<P>[]; crushers?: Overlay<P>[]; flamers?: Overlay<P>[] },
  here: (p: P) => boolean,
): string[] {
  const out: string[] = [];
  for (const p of board.pushers ?? []) if (here(p.pos)) out.push(phaseText('pusher', p.registers));
  for (const c of board.crushers ?? []) if (here(c.pos)) out.push(phaseText('crusher', c.registers));
  for (const f of board.flamers ?? []) if (here(f.pos)) out.push(phaseText('flamer', f.registers));
  return out;
}

function finish(lines: (string | undefined)[]): string[] {
  return [...new Set(lines.filter((l): l is string => !!l))];
}

type Tile = { kind: string; express?: boolean; style?: string; n?: number; registers?: number[] };

/** Tooltip lines for square (x, y) of a Drone Derby board; [] off the board or on bare floor. */
export function classicCellTips(
  board: {
    width: number;
    height: number;
    tiles: Tile[][];
    walls: { x: number; y: number; oneWay?: 'in' | 'out' }[];
    lasers: { pos: { x: number; y: number } }[];
    pushers?: Overlay<{ x: number; y: number }>[];
    crushers?: Overlay<{ x: number; y: number }>[];
    flamers?: Overlay<{ x: number; y: number }>[];
    flags?: { pos: { x: number; y: number }; n: number }[];
  },
  cell: { x: number; y: number },
): string[] {
  const { x, y } = cell;
  if (x < 0 || y < 0 || x >= board.width || y >= board.height) return [];
  const here = (p: { x: number; y: number }) => p.x === x && p.y === y;
  const flag = board.flags?.find((f) => here(f.pos));
  return finish([
    tileTitle(board.tiles[y][x]),
    flag && tileTitle({ kind: 'checkpoint', n: flag.n }),
    ...phaseLines(board, here),
    board.lasers.some((l) => here(l.pos)) ? PIECE_TIP.laser : undefined,
    ...board.walls.filter((w) => w.x === x && w.y === y).map((w) => (w.oneWay ? PIECE_TIP.oneWay : PIECE_TIP.wall)),
  ]);
}

/** Tooltip lines for hex (q, r) of a Hedgerow Hustle board; [] off the board or on bare floor. */
export function hexCellTips(
  board: {
    cells: Record<string, Tile>;
    walls: { q: number; r: number; oneWay?: 'in' | 'out' }[];
    lasers?: { pos: { q: number; r: number } }[];
    pushers?: Overlay<{ q: number; r: number }>[];
    crushers?: Overlay<{ q: number; r: number }>[];
    flamers?: Overlay<{ q: number; r: number }>[];
    flags?: { pos: { q: number; r: number }; n: number }[];
  },
  cell: { q: number; r: number },
): string[] {
  const tile = board.cells[`${cell.q},${cell.r}`];
  if (!tile) return [];
  const here = (p: { q: number; r: number }) => p.q === cell.q && p.r === cell.r;
  const flag = board.flags?.find((f) => here(f.pos));
  return finish([
    tileTitle(tile),
    flag && tileTitle({ kind: 'checkpoint', n: flag.n }),
    ...phaseLines(board, here),
    (board.lasers ?? []).some((l) => here(l.pos)) ? PIECE_TIP.laser : undefined,
    ...board.walls.filter((w) => here(w)).map((w) => (w.oneWay ? PIECE_TIP.oneWay : PIECE_TIP.wall)),
  ]);
}

// Cached board thumbnails (#8406): one SVG image per board, built from the
// real sprites, static (no animation), and cached by BoardDef identity.
import { describe, expect, it } from 'vitest';
import { BUILTIN_BOARDS, type BoardDef } from '../../engine';
import { boardCellMaps } from './Board';
import { thumbSize } from './BoardThumb';
import { boardThumbMarkup, boardThumbUrl } from './thumbSvg';

/** Open/close tags balance, so the string parses as a standalone SVG image. */
function balanced(markup: string): boolean {
  const stack: string[] = [];
  for (const m of markup.matchAll(/<(\/?)([a-zA-Z][\w:-]*)[^>]*?(\/?)>/g)) {
    const [, close, name, self] = m;
    if (self) continue;
    if (!close) stack.push(name);
    else if (stack.pop() !== name) return false;
  }
  return stack.length === 0;
}

const boards = Object.entries(BUILTIN_BOARDS).map(([key, b]) => [key, b.factory()] as const);

describe('boardThumbMarkup', () => {
  it.each(boards)('%s: a well-formed, static SVG sized 52 units per cell', (_key, board) => {
    const svg = boardThumbMarkup(board);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain(`viewBox="0 0 ${board.width * 52} ${board.height * 52}"`);
    expect(balanced(svg)).toBe(true);
    expect(svg).not.toMatch(/@keyframes|animation:/);
  });

  it('places one sprite per non-floor tile and per wall fixture, and draws every wall', () => {
    for (const [, board] of boards) {
      const svg = boardThumbMarkup(board);
      const maps = boardCellMaps(board);
      const count = (m: Map<string, unknown[]>) => [...m.values()].reduce((n, v) => n + v.length, 0);
      const tiles = board.tiles.flat().filter((t) => t.kind !== 'floor').length;
      const fixtures =
        maps.flagsByCell.size +
        count(maps.emittersByCell) +
        count(maps.pushersByCell) +
        count(maps.crushersByCell) +
        count(maps.flamersByCell);
      // Placement wrappers are the only <svg> elements carrying x=.
      expect(svg.match(/<svg x="/g)?.length ?? 0).toBe(tiles + fixtures);
      const solid = board.walls.filter((w) => !w.oneWay).length;
      const oneWay = board.walls.length - solid;
      expect(svg.match(/fill="#e8b830"/g)?.length ?? 0).toBe(solid);
      expect(svg.match(/<rect[^>]*fill="#e05555"/g)?.length ?? 0).toBe(oneWay);
    }
  });
});

describe('boardThumbUrl', () => {
  it('is cached per BoardDef object, and a new object (an edited board) gets its own', () => {
    const board = BUILTIN_BOARDS['proving-grounds'].factory();
    const url = boardThumbUrl(board);
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,%3Csvg')).toBe(true);
    expect(boardThumbUrl(board)).toBe(url);
    const edited: BoardDef = { ...board, walls: [] };
    expect(boardThumbUrl(edited)).not.toBe(url);
  });
});

describe('thumbSize', () => {
  it('caps the tile at tilePx and fits maxPx on both axes', () => {
    const b = (width: number, height: number) => ({ width, height }) as BoardDef;
    expect(thumbSize(b(12, 12))).toEqual({ width: 96, height: 96 });
    expect(thumbSize(b(24, 12))).toEqual({ width: 160, height: 80 });
    expect(thumbSize(b(12, 40), 10, 220)).toEqual({ width: 66, height: 220 });
  });
});

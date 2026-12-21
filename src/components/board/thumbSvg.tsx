// Board thumbnail as ONE cached SVG image, composed from the real tile sprites (#8406).
// A thumbnail used to be ~1,000 DOM nodes; the lobby's 31 of them made a laptop
// lag on every click and keystroke. Static on purpose: no animation CSS.

import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import type { BoardDef, Direction } from '../../engine';
import { boardCellMaps } from './Board';
import { tileContent } from './Tile';
import { CheckpointSprite, EmitterSprite, PusherSprite, CrusherSprite, FlamerSprite } from './sprites';

const U = 52;
const STYLE =
  'svg{--panel:#1f2230;--line:#363b52;--text-dim:#9aa0b8;--accent:#4cc9f0;--danger:#f25c54;--wall:#e8b830}';

const TILE_BG: Record<string, string> = {
  pit: '#0a0b11',
  trapdoor: '#171a24',
  radiation: '#232a18',
  waste: '#1c2a1a',
  portal: '#171a24',
  teleporter: '#171a24',
  repulsor: '#1f1815',
  conveyor: '#262c3d',
};

function place(x: number, y: number, w: number, h: number, node: ReactNode, key: string) {
  return (
    <svg key={key} x={x} y={y} width={w} height={h}>
      {node}
    </svg>
  );
}

function wallRects(
  x: number,
  y: number,
  side: Direction,
  oneWay: 'in' | 'out' | undefined,
  key: string,
): ReactNode[] {
  const horizontal = side === 'N' || side === 'S';
  const positive = side === 'S' || side === 'E';
  const edge = horizontal ? y * U + (positive ? U : 0) : x * U + (positive ? U : 0);
  const strip = (start: number, thick: number, fill: string, k: string) =>
    horizontal ? (
      <rect key={k} x={x * U + 1} y={start} width={U - 2} height={thick} fill={fill} />
    ) : (
      <rect key={k} x={start} y={y * U + 1} width={thick} height={U - 2} fill={fill} />
    );
  if (!oneWay) return [strip(edge - 6, 12, '#e8b830', key)];
  const outsideStart = positive ? edge : edge - 6;
  const insideStart = positive ? edge - 6 : edge;
  const redOutside = oneWay === 'in';
  return [
    strip(outsideStart, 6, redOutside ? '#e05555' : '#58c470', `${key}o`),
    strip(insideStart, 6, redOutside ? '#58c470' : '#e05555', `${key}i`),
  ];
}

function emitterPos(x: number, y: number, f: Direction): [number, number] {
  switch (f) {
    case 'E':
      return [x * U, y * U + 17.68];
    case 'W':
      return [x * U + 35.36, y * U + 17.68];
    case 'S':
      return [x * U + 17.68, y * U];
    default:
      return [x * U + 17.68, y * U + 35.36];
  }
}

function ThumbSvg({ board }: { board: BoardDef }) {
  const w = board.width * U;
  const h = board.height * U;
  const maps = boardCellMaps(board);
  const tileBgs: ReactNode[] = [];
  const base: ReactNode[] = [];
  const over: ReactNode[] = [];
  const crushers: ReactNode[] = [];

  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const def = board.tiles[y][x];
      const bg = TILE_BG[def.kind];
      if (bg) tileBgs.push(<rect key={`b${x},${y}`} x={x * U} y={y * U} width={U} height={U} fill={bg} />);
      const content = tileContent(def);
      if (content) base.push(place(x * U, y * U, U, U, content, `t${x},${y}`));
    }
  }

  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const c = `${x},${y}`;
      const flag = maps.flagsByCell.get(c);
      if (flag !== undefined) {
        over.push(place(x * U + 19.89, y * U + 3.51, 28.6, 28.6, <CheckpointSprite n={flag} />, `f${c}`));
      }
      (maps.wallsByCell.get(c) ?? []).forEach((wl, i) => {
        over.push(...wallRects(x, y, wl.side, wl.oneWay, `w${c}:${i}`));
      });
      (maps.emittersByCell.get(c) ?? []).forEach((f, i) => {
        const [ex, ey] = emitterPos(x, y, f);
        over.push(place(ex, ey, 16.64, 16.64, <EmitterSprite facing={f} />, `e${c}:${i}`));
      });
      (maps.pushersByCell.get(c) ?? []).forEach((p, i) => {
        over.push(
          place(x * U, y * U, U, U, <PusherSprite facing={p.facing} registers={p.registers} />, `p${c}:${i}`),
        );
      });
      (maps.flamersByCell.get(c) ?? []).forEach((fl, i) => {
        over.push(place(x * U, y * U, U, U, <FlamerSprite registers={fl.registers} />, `fl${c}:${i}`));
      });
      (maps.crushersByCell.get(c) ?? []).forEach((cr, i) => {
        crushers.push(place(x * U, y * U, U, U, <CrusherSprite registers={cr.registers} />, `c${c}:${i}`));
      });
    }
  }

  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${w} ${h}`} width={w} height={h}>
      <style>{STYLE}</style>
      <defs>
        {/* .tile's 1px inset hairline, at the 8px thumb scale (1px = 6.5 units). */}
        <pattern id="cell" width={U} height={U} patternUnits="userSpaceOnUse">
          <rect x={3.25} y={3.25} width={U - 6.5} height={U - 6.5} fill="none" stroke="rgba(255,255,255,0.045)" strokeWidth={6.5} />
        </pattern>
      </defs>
      <rect x={0} y={0} width={w} height={h} fill="#1f2230" />
      {tileBgs}
      <rect x={0} y={0} width={w} height={h} fill="url(#cell)" />
      {base}
      {over}
      <g opacity="0.9">{crushers}</g>
    </svg>
  );
}

export function boardThumbMarkup(board: BoardDef): string {
  return renderToStaticMarkup(<ThumbSvg board={board} />);
}

const cache = new WeakMap<BoardDef, string>();

/** The cached image if this board's has been built already, else undefined. */
export function cachedThumbUrl(board: BoardDef): string | undefined {
  return cache.get(board);
}

export function boardThumbUrl(board: BoardDef): string {
  let url = cache.get(board);
  if (url === undefined) {
    url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(boardThumbMarkup(board));
    cache.set(board, url);
  }
  return url;
}

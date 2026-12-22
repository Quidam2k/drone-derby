// Hedgerow Hustle's "What's on this board?" legend: the shared rows, each
// drawn as a little hex in the colour and mark the board gives that piece
// (tileLook, the same table both hex renderers read).

import { useMemo } from 'react';
import type { HexBoardDef, HexTileDef } from '../engine';
import { BoardLegend } from '../../components/help/HelpPanels';
import { piecesOn, type PieceKey } from '../../components/help/pieces';
import { CARD_GLYPH, CARD_HELP, CARD_LABEL } from './hexCards';
import { DANGER_COLOR, tileLook, WALL_COLOR } from './hexBoardShared';

const SAMPLE: Partial<Record<PieceKey, HexTileDef>> = {
  checkpoint: { kind: 'checkpoint', n: 1 },
  wrench: { kind: 'wrench' },
  spawn: { kind: 'spawn', n: 1 },
  conveyor: { kind: 'conveyor', dir: 0, express: false },
  express: { kind: 'conveyor', dir: 0, express: true },
  gear: { kind: 'gear', cw: true },
  pit: { kind: 'pit' },
  drain: { kind: 'pit' },
  trapdoor: { kind: 'trapdoor', registers: [1, 3, 5] },
  radiation: { kind: 'radiation' },
  waste: { kind: 'waste' },
  portal: { kind: 'portal', color: 'red' },
  teleporter: { kind: 'teleporter' },
  repulsor: { kind: 'repulsor' },
  oil: { kind: 'oil' },
  water: { kind: 'water', current: 0 },
  whirlpool: { kind: 'whirlpool', cw: true },
};

/** Marks for the pieces drawn on top of a hex rather than as its tile. */
const OVERLAY: Partial<Record<PieceKey, { mark: string; color: string }>> = {
  laser: { mark: '▲', color: DANGER_COLOR },
  pusher: { mark: '⇧', color: '#ffd9a0' },
  crusher: { mark: '▼', color: '#e8e8f0' },
  flamer: { mark: '♨', color: '#ff9a4a' },
  wall: { mark: '▬', color: WALL_COLOR },
  oneWay: { mark: '▭', color: WALL_COLOR },
};

/** Hex acting order is priority plus the racer's initiative (execute.ts). */
export const HEX_PRIORITY_ORDER = "higher goes first, shifted by your racer's initiative";

const HEX = '12,1 22.5,7 22.5,19 12,25 1.5,19 1.5,7';

function HexIcon({ piece }: { piece: PieceKey }) {
  const sample = SAMPLE[piece];
  const look = sample ? tileLook(sample, { q: 0, r: 0 }) : { color: '#5f8f4c' };
  const over = OVERLAY[piece];
  const mark = over?.mark ?? look.mark;
  return (
    <svg width="28" height="28" viewBox="0 0 24 26" className="hex-legend-icon">
      <polygon points={HEX} fill={look.color} stroke="#14161f" strokeWidth={1} />
      {mark && (
        <text
          x="12"
          y="13"
          fontSize={mark.length > 2 ? 7 : 11}
          fill={over?.color ?? look.markColor ?? '#f3f1e6'}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {mark}
        </text>
      )}
    </svg>
  );
}

const CARDS = (Object.keys(CARD_LABEL) as (keyof typeof CARD_LABEL)[]).map((t) => ({
  glyph: CARD_GLYPH[t],
  label: CARD_LABEL[t],
  help: CARD_HELP[t],
}));

export function HexBoardLegend({ board, open }: { board: HexBoardDef; open?: boolean }) {
  const pieces = useMemo(() => piecesOn({ ...board, tiles: Object.values(board.cells) }), [board]);
  return <BoardLegend open={open} pieces={pieces} cards={CARDS} order={HEX_PRIORITY_ORDER} edge="a cliff over the brambles, not a wall. Go over it and your racer is out of the turn and loses a life." icon={(key) => <HexIcon piece={key} />} />;
}

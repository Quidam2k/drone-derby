// The flat hex board: plain SVG. It is the FALLBACK — what a machine without
// WebGL2 gets, what `?render=dom` forces, and what HexBoard3D hands back to
// when its scene throws — and it is what the headless checks read, so every
// racer carries its hex and facing as data attributes.

import { phaseText, registersBadge, tileTitle, VIRTUAL_TIP } from '../../components/help/pieces';
import { STACK_SHIFT, stackIndex } from '../../components/replay/stacking';
import { hexPhasePieces, isArmed, liveRegister, type PhaseKind } from '../../components/board/phaseTimed';
import { useEffect, useRef, type CSSProperties } from 'react';
import { registerCellLocator } from '../../components/board/cellLocator';
import { nearestHex } from './hexLayout';
import { parseKey, sameHex } from '../engine';
import type { Facing } from '../engine';
import type { Hex } from '../engine';
import {
  DANGER_COLOR,
  SEAT_COLORS,
  racerInitial,
  WALL_COLOR,
  tileLook,
  type HexBoardProps,
} from './hexBoardShared';
import {
  HEX_SIZE,
  boardBounds,
  edgeMidpoint,
  facingDegrees,
  facingVector,
  hexCorners,
  hexToWorld,
} from './hexLayout';

/** SVG units per world unit; only the viewBox ratio matters on screen. */
export const SVG_PX = 40;
const PX = SVG_PX;
/** How far a belt rider slides toward the hex it couldn't have (#8413), as a fraction of the step. */
const BUMP_FRACTION = 0.36;

const at = (h: Hex) => {
  const c = hexToWorld(h);
  return { x: c.x * PX, y: c.z * PX };
};

function points(h: Hex): string {
  return hexCorners(h, HEX_SIZE * 0.96)
    .map((c) => `${(c.x * PX).toFixed(1)},${(c.z * PX).toFixed(1)}`)
    .join(' ');
}

/** The overlay glyph per phase-timed piece; trap doors draw as their tile. */
const PHASE_GLYPH: Record<PhaseKind, { mark: string; fill: string } | null> = {
  trapdoor: null,
  pusher: { mark: '⇧', fill: '#ffd9a0' },
  crusher: { mark: '▼', fill: '#e8e8f0' },
  flamer: { mark: '♨', fill: '#ff9a4a' },
};

/** A racer token: a disc in the seat colour with a nose showing its facing. */
/** `spin` is the token's own rotation in degrees: the initial counter-turns to stay upright. */
function Token({
  seat,
  ghost,
  initial,
  spin = 0,
}: {
  seat: number;
  ghost?: boolean;
  initial?: string;
  spin?: number;
}) {
  const color = SEAT_COLORS[seat % SEAT_COLORS.length];
  return (
    <g opacity={ghost ? 0.4 : 1}>
      <circle r={PX * 0.3} fill={color} stroke="#14161f" strokeWidth={2} />
      <path d={`M0,${-PX * 0.44} L${PX * 0.15},${-PX * 0.2} L${-PX * 0.15},${-PX * 0.2} Z`} fill="#14161f" />
      {initial && (
        <text
          fontSize={PX * 0.26}
          fontWeight={800}
          fill="#14161f"
          textAnchor="middle"
          dominantBaseline="central"
          transform={`rotate(${-spin})`}
        >
          {initial}
        </text>
      )}
    </g>
  );
}

/**
 * `holes` (editor only): hexes off the board but inside the editor's frame,
 * drawn as dashed outlines with `data-kind="hole"` so they can be painted
 * back. They count towards the view box, so the board never shifts as hexes
 * are removed.
 */
export function HexBoardSvg({
  board,
  visual,
  currentEvent,
  ghosts,
  holes,
}: HexBoardProps & { holes?: Hex[] }) {
  const b = boardBounds(
    holes && holes.length > 0
      ? { ...board, cells: { ...board.cells, ...Object.fromEntries(holes.map((h) => [`${h.q},${h.r}`, { kind: 'floor' as const }])) } }
      : board,
  );
  const pad = 0.15;
  const viewBox = [
    (b.minX - pad) * PX,
    (b.minZ - pad) * PX,
    (b.width + pad * 2) * PX,
    (b.depth + pad * 2) * PX,
  ].join(' ');
  const aspect = (b.width + pad * 2) / (b.depth + pad * 2);
  const style: CSSProperties = {
    display: 'block',
    width: `min(calc(100vw - var(--fit-w, 3rem)), calc((100dvh - var(--fit-h, 12rem)) * ${aspect.toFixed(3)}), calc(var(--hex-max-scale, 1) * ${Math.round(b.width * 62)}px))`,
    aspectRatio: aspect.toFixed(3),
  };

  // The tooltip layer finds the hex under a point through the SVG's own transform (#16450).
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    return registerCellLocator(svg, (cx, cy) => {
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const p = new DOMPoint(cx, cy).matrixTransform(ctm.inverse());
      return nearestHex(board, { x: p.x / PX, z: p.y / PX });
    });
  }, [board]);

  const beam = currentEvent?.type === 'laser-fired' && currentEvent.path.length > 0 ? currentEvent : null;

  return (
    <svg ref={svgRef} className="hex-board-svg" viewBox={viewBox} style={style} data-testid="hex-board-svg">
      {holes?.map((h) => (
        <g key={`hole-${h.q},${h.r}`} data-q={h.q} data-r={h.r} data-kind="hole">
          <polygon points={points(h)} fill="transparent" stroke="#5a5f70" strokeWidth={1} strokeDasharray="4 3" />
        </g>
      ))}
      {Object.entries(board.cells).map(([key, tile]) => {
        const pos = parseKey(key);
        const look = tileLook(tile, pos);
        const c = at(pos);
        return (
          <g key={key} data-q={pos.q} data-r={pos.r} data-kind={tile.kind}>
            {tileTitle(tile) && <title>{tileTitle(tile)}</title>}
            <polygon points={points(pos)} fill={look.color} stroke="#14161f" strokeWidth={1} />
            {look.mark && (
              <text
                x={c.x}
                y={c.y}
                fontSize={PX * (look.mark.length > 2 ? 0.3 : 0.42)}
                fill={look.markColor ?? '#f3f1e6'}
                textAnchor="middle"
                dominantBaseline="central"
                transform={look.dir === undefined ? undefined : `rotate(${facingDegrees(look.dir)} ${c.x} ${c.y})`}
              >
                {look.mark}
              </text>
            )}
          </g>
        );
      })}

      {(board.flags ?? []).map((f) => {
        const c = at(f.pos);
        return (
          <text key={`flag-${f.n}`} x={c.x} y={c.y} fontSize={PX * 0.4} fill="#ffe27a" textAnchor="middle" dominantBaseline="central">
            ⚑{f.n}
          </text>
        );
      })}

      {board.walls.map((w, i) => {
        const mid = edgeMidpoint(w, w.side);
        const v = facingVector(w.side);
        // The edge runs across the facing: perpendicular, one hex side long.
        const dx = (-v.z * HEX_SIZE) / 2;
        const dz = (v.x * HEX_SIZE) / 2;
        return (
          <line
            key={i}
            x1={(mid.x - dx) * PX}
            y1={(mid.z - dz) * PX}
            x2={(mid.x + dx) * PX}
            y2={(mid.z + dz) * PX}
            stroke={WALL_COLOR}
            strokeWidth={w.oneWay ? 3.5 : 6}
            strokeDasharray={w.oneWay ? '5 3' : undefined}
            strokeLinecap="round"
          />
        );
      })}

      {(board.lasers ?? []).map((l, i) => {
        const c = at(l.pos);
        return (
          <path
            key={`laser-${i}`}
            d={`M0,${-PX * 0.2} L${PX * 0.12},${PX * 0.12} L${-PX * 0.12},${PX * 0.12} Z`}
            fill={DANGER_COLOR}
            transform={`translate(${c.x} ${c.y}) rotate(${facingDegrees(l.facing)})`}
          />
        );
      })}
      {hexPhasePieces(board).map((piece, i) => {
        const c = at(piece.at);
        const glyph = PHASE_GLYPH[piece.kind];
        const armed = isArmed(piece.registers, liveRegister(visual.register, currentEvent));
        const facing = piece.facing as Facing | undefined;
        return (
          <g
            key={`phase-${i}`}
            className={`phase-piece${armed ? ' phase-armed' : ''}`}
            data-q={piece.at.q}
            data-r={piece.at.r}
            data-phase={piece.kind}
            data-armed={armed || undefined}
          >
            <title>{phaseText(piece.kind, piece.registers)}</title>
            {armed && <circle className="phase-ring" cx={c.x} cy={c.y} r={PX * 0.44} />}
            {glyph && (
              <text
                className="phase-glyph"
                x={c.x}
                y={c.y}
                fontSize={PX * 0.34}
                fill={glyph.fill}
                textAnchor="middle"
                dominantBaseline="central"
                transform={facing === undefined ? undefined : `rotate(${facingDegrees(facing)} ${c.x} ${c.y})`}
              >
                {glyph.mark}
              </text>
            )}
            {piece.kind !== 'trapdoor' && (
              <text
                className="phase-badge"
                x={c.x}
                y={c.y + PX * 0.3}
                fontSize={PX * 0.19}
                fontWeight={800}
                fill={armed ? '#ffd24a' : '#f3f1e6'}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {registersBadge(piece.registers)}
              </text>
            )}
          </g>
        );
      })}

      {ghosts && ghosts.trail.length > 1 && (
        <polyline
          points={ghosts.trail.map((h) => `${at(h).x},${at(h).y}`).join(' ')}
          fill="none"
          stroke={SEAT_COLORS[ghosts.seat % SEAT_COLORS.length]}
          strokeWidth={2}
          strokeDasharray="6 4"
          opacity={0.85}
        />
      )}
      {ghosts?.marks.map((m, i) => {
        const c = at(m.pos);
        return (
          <g key={`ghost-${i}`} data-testid={`ghost-${m.label}`} data-q={m.pos.q} data-r={m.pos.r} data-alive={m.alive}>
            {m.alive && (
              <g transform={`translate(${c.x} ${c.y}) rotate(${facingDegrees(m.facing)})`}>
                <Token seat={ghosts.seat} ghost />
              </g>
            )}
            <text x={c.x} y={c.y} fontSize={PX * 0.3} fontWeight={700} fill={m.alive ? '#fff' : DANGER_COLOR} textAnchor="middle" dominantBaseline="central">
              {m.alive ? m.label : `✕${m.label}`}
            </text>
          </g>
        );
      })}

      {visual.racers.map((r, seat) => {
        if (!r.visible) return null;
        // Nudged aside when it shares its hex with a virtual racer (#8405).
        const shift = STACK_SHIFT * PX * stackIndex(visual.racers, seat, (a, b) => sameHex(a.pos, b.pos));
        const c0 = at(r.pos);
        const c = { x: c0.x + shift, y: c0.y - shift };
        // Belt bump (#8413): slide toward the hex it couldn't have, and back.
        const rider =
          currentEvent?.type === 'conveyor-bumped'
            ? currentEvent.riders.find((x) => x.player === r.player)
            : undefined;
        const bumpTo = rider ? at(rider.to) : null;
        const bumpFrom = rider ? at(rider.from) : null;
        return (
          <g
            key={r.player}
            className={bumpTo ? 'hex-belt-bump' : undefined}
            style={
              bumpTo && bumpFrom
                ? ({
                    '--bump-x': `${BUMP_FRACTION * (bumpTo.x - bumpFrom.x)}px`,
                    '--bump-y': `${BUMP_FRACTION * (bumpTo.y - bumpFrom.y)}px`,
                  } as CSSProperties)
                : undefined
            }
          >
            <g
              className="hex-racer"
              data-testid={`racer-${seat}`}
              data-q={r.pos.q}
              data-r={r.pos.r}
              data-facing={r.facing}
              data-virtual={r.virtual || undefined}
              opacity={r.poweredDown ? 0.55 : r.virtual ? 0.5 : 1}
              style={{ transition: 'transform 0.32s ease', transform: `translate(${c.x}px, ${c.y}px) rotate(${facingDegrees(r.facing)}deg)` }}
            >
              <Token seat={seat} initial={racerInitial(r.species)} spin={facingDegrees(r.facing)} />
              {r.virtual && (
                <>
                  <title>{VIRTUAL_TIP}</title>
                  <circle r={PX * 0.42} fill="none" stroke="#fff" strokeWidth={2} strokeDasharray="4 3" />
                </>
              )}
            </g>
          </g>
        );
      })}

      {beam && (
        <line
          x1={at(beam.origin).x}
          y1={at(beam.origin).y}
          x2={at(beam.path[beam.path.length - 1]).x}
          y2={at(beam.path[beam.path.length - 1]).y}
          stroke={beam.source === 'board' ? DANGER_COLOR : SEAT_COLORS[Math.max(0, visual.racers.findIndex((r) => r.player === beam.shooter)) % SEAT_COLORS.length]}
          strokeWidth={4}
          strokeLinecap="round"
          opacity={0.85}
          data-testid="hex-beam"
        />
      )}
    </svg>
  );
}

// DOM/CSS-grid board renderer. Input is a VisualState (never GameState) so
// the exact same component serves the live programming view and the replay
// player. Robot elements are absolutely positioned and move via CSS
// transform transitions; transient effects (laser beams, blocked bumps)
// render as overlays keyed off the current replay event.

import { useEffect, useRef, type CSSProperties } from 'react';
import type { BoardDef, Direction, EngineEvent, EventLog, PlayerId, Position, TileDef } from '../../engine';
import type { RobotVisual, VisualState } from '../replay/visualState';
import { samePos } from '../../engine'; // #8405
import { STACK_SHIFT, stackIndex } from '../replay/stacking'; // #8405
import { VIRTUAL_TIP } from '../help/pieces'; // #8405
import { ghostCoversRobot, type GhostMark } from './ghosts';
import { Tile, type WallSeg } from './Tile';
import { RobotSprite } from './sprites';
import { gridCell, registerCellLocator } from './cellLocator';
import { liveRegister } from './phaseTimed';
import { isAltDeckZone } from './deckZone';
import { colourOf } from '../../online/robotColours';
import { bumpRingRiders } from '../replay/eventPresentation';

const DIR_ANGLE: Record<Direction, number> = { N: 0, E: 90, S: 180, W: 270 };

/**
 * Cumulative rotation angles so a W→N turn animates 90° CW instead of
 * spinning 270° back. Persists across renders per player.
 */
function useSmoothAngles(robots: RobotVisual[]): Record<PlayerId, number> {
  const anglesRef = useRef<Record<PlayerId, number>>({});
  const next: Record<PlayerId, number> = {};
  for (const r of robots) {
    const target = DIR_ANGLE[r.facing];
    const prev = anglesRef.current[r.player] ?? target;
    let delta = (((target - prev) % 360) + 360) % 360;
    if (delta > 180) delta -= 360;
    next[r.player] = prev + delta;
  }
  anglesRef.current = next;
  return next;
}

function cellPx(n: number): string {
  return `calc(var(--tile) * ${n})`;
}

/** Where a robot sits; nudged aside when it shares its square (#8405). */
function robotTransform(robots: RobotVisual[], seat: number): string {
  const { pos } = robots[seat];
  const shift = STACK_SHIFT * stackIndex(robots, seat, (a, b) => samePos(a.pos, b.pos));
  return `translate(${cellPx(pos.x + shift)}, ${cellPx(pos.y - shift)})`;
}

/**
 * Robots are Blender renders with the seat colour baked into the image, so
 * the wrapper carries nothing but the facing rotation now.
 */
function robotBodyStyle(angle: number): CSSProperties {
  return { transform: `rotate(${angle}deg)` };
}

/** Compass letters of the orthogonal neighbours that are the same pit/oil kind as (x, y), or ''. */
export function likeNeighbours(board: { tiles: TileDef[][] }, x: number, y: number): string {
  const me = board.tiles[y]?.[x];
  if (!me || !((me.kind === 'pit' && me.style !== 'drain') || me.kind === 'oil')) return '';
  const same = (t: TileDef | undefined) =>
    !!t && t.kind === me.kind && (t.kind !== 'pit' || t.style !== 'drain');
  let out = '';
  if (same(board.tiles[y - 1]?.[x])) out += 'N';
  if (same(board.tiles[y]?.[x + 1])) out += 'E';
  if (same(board.tiles[y + 1]?.[x])) out += 'S';
  if (same(board.tiles[y]?.[x - 1])) out += 'W';
  return out;
}

/**
 * Tile size that fits the whole board in the viewport (52px cap = the
 * desktop size, unchanged there), floored at 24px so tall composed boards
 * stay legible on phones — past the floor, the board pans inside
 * `.board-viewport` instead of shrinking further. Exported so the editor
 * can put the same value on its wrapper, keeping the hit layer aligned
 * with the tiles.
 */
export function tileFit(board: { width: number; height: number }): string {
  // The --fit-* vars are unset everywhere except the TV screen (#7127), which
  // budgets its own chrome and lifts the 52px cap so the board fills a TV.
  return `clamp(24px, min(calc((100vw - var(--fit-w, 3rem)) / ${board.width}), calc((100dvh - var(--fit-h, 12rem)) / ${board.height})), var(--tile-max, 52px))`;
}

function BeamOverlay({ path }: { path: Position[] }) {
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const horizontal = Math.max(...ys) === minY;
  const style = horizontal
    ? {
        left: cellPx(minX),
        top: `calc(${cellPx(minY + 0.5)} - 2px)`,
        width: cellPx(Math.max(...xs) - minX + 1),
        height: '4px',
      }
    : {
        left: `calc(${cellPx(minX + 0.5)} - 2px)`,
        top: cellPx(minY),
        width: '4px',
        height: cellPx(Math.max(...ys) - minY + 1),
      };
  return <div className="laser-beam" style={style} />;
}

interface BoardProps {
  board: BoardDef;
  visual: VisualState;
  /** Current replay event, for transient overlays. Omit in live views. */
  currentEvent?: EngineEvent | null;
  /** Speech bubbles to draw over robots (replay taunts). */
  bubbles?: { player: PlayerId; text: string }[];
  /** Programming preview: one translucent, register-numbered ghost per square. */
  ghosts?: { marks: GhostMark[]; seat: number; trail: Position[] };
  /**
   * Replay look-ahead: the whole turn's log and the cursor into it. THIS board
   * ignores both — it is declared here because Board3D's props are derived from
   * this type, and its camera director needs to know what is about to happen so
   * it can be framed on the laser before the beam appears rather than setting
   * off toward it as the beam ends (see board3d/directorMath.ts).
   *
   * Optional, and only ReplayPlayer passes them: the live views have no future
   * to look at.
   */
  events?: EventLog;
  cursor?: number;
  /**
   * Highlight-reel framing, when a HighlightReel is what mounted this board.
   * IGNORED HERE too, and declared for the same reason as `events`/`cursor`.
   *
   * `beat` is the index of the beat on screen; when it changes the 3D camera
   * HARD-CUTS instead of easing, which is legitimate only because the reel puts
   * a beat counter on screen to cue it. `until` is the beat's exclusive end, so
   * the camera's look-ahead cannot frame an event the reel never shows.
   */
  reel?: { beat: number; until: number };
}

/** Walls, emitters, pushers, crushers and flamers grouped by `"x,y"` cell key, in Tile-prop shape. */
export function boardCellMaps(board: BoardDef): {
  wallsByCell: Map<string, WallSeg[]>;
  emittersByCell: Map<string, Direction[]>;
  pushersByCell: Map<string, { facing: Direction; registers: number[] }[]>;
  crushersByCell: Map<string, { registers: number[] }[]>;
  flamersByCell: Map<string, { registers: number[] }[]>;
  /** Flags standing on non-floor squares, by cell (see FlagOverlay). */
  flagsByCell: Map<string, number>;
} {
  const wallsByCell = new Map<string, WallSeg[]>();
  for (const w of board.walls) {
    const key = `${w.x},${w.y}`;
    wallsByCell.set(key, [
      ...(wallsByCell.get(key) ?? []),
      { side: w.side, ...(w.oneWay ? { oneWay: w.oneWay } : {}) },
    ]);
  }
  const emittersByCell = new Map<string, Direction[]>();
  for (const l of board.lasers) {
    const key = `${l.pos.x},${l.pos.y}`;
    emittersByCell.set(key, [...(emittersByCell.get(key) ?? []), l.facing]);
  }
  const pushersByCell = new Map<string, { facing: Direction; registers: number[] }[]>();
  for (const p of board.pushers ?? []) {
    const key = `${p.pos.x},${p.pos.y}`;
    pushersByCell.set(key, [
      ...(pushersByCell.get(key) ?? []),
      { facing: p.facing, registers: p.registers },
    ]);
  }
  const crushersByCell = new Map<string, { registers: number[] }[]>();
  for (const c of board.crushers ?? []) {
    const key = `${c.pos.x},${c.pos.y}`;
    crushersByCell.set(key, [...(crushersByCell.get(key) ?? []), { registers: c.registers }]);
  }
  const flamersByCell = new Map<string, { registers: number[] }[]>();
  for (const f of board.flamers ?? []) {
    const key = `${f.pos.x},${f.pos.y}`;
    flamersByCell.set(key, [...(flamersByCell.get(key) ?? []), { registers: f.registers }]);
  }
  const flagsByCell = new Map<string, number>();
  for (const f of board.flags ?? []) flagsByCell.set(`${f.pos.x},${f.pos.y}`, f.n);
  return { wallsByCell, emittersByCell, pushersByCell, crushersByCell, flamersByCell, flagsByCell };
}

/** How far a belt rider slides toward the square it couldn't have (#8413), in tiles. */
const BUMP_TILES = 0.36;

/** The rider's belt-bump slide for this event (#8413), as CSS custom properties. */
function beltBumpStyle(e: EngineEvent | null | undefined, player: string): Record<string, string> | null {
  if (e?.type !== 'conveyor-bumped') return null;
  const r = e.riders.find((x) => x.player === player);
  if (!r) return null;
  return {
    '--bump-x': cellPx(BUMP_TILES * (r.to.x - r.from.x)),
    '--bump-y': cellPx(BUMP_TILES * (r.to.y - r.from.y)),
  };
}

export function Board({ board, visual, currentEvent, bubbles, ghosts }: BoardProps) {
  const angles = useSmoothAngles(visual.robots);
  const { wallsByCell, emittersByCell, pushersByCell, crushersByCell, flamersByCell, flagsByCell } =
    boardCellMaps(board);

  // The tooltip layer finds the square under a point from the grid's box (#16450).
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    return registerCellLocator(el, (cx, cy) => gridCell(el, board.width, board.height, cx, cy));
  }, [board.width, board.height]);

  return (
    <div className="board-viewport">
      <div
        ref={gridRef}
        className="board"
        style={
          {
            gridTemplateColumns: `repeat(${board.width}, var(--tile))`,
            '--tile': tileFit(board),
          } as CSSProperties
        }
        data-testid="board"
      >
        {board.tiles.map((row, y) =>
          row.map((def, x) => (
            <Tile
              key={`${x},${y}`}
              def={def}
              walls={wallsByCell.get(`${x},${y}`) ?? []}
              emitterFacings={emittersByCell.get(`${x},${y}`) ?? []}
              pushers={pushersByCell.get(`${x},${y}`)}
              crushers={crushersByCell.get(`${x},${y}`)}
              flamers={flamersByCell.get(`${x},${y}`)}
              flag={flagsByCell.get(`${x},${y}`)}
              joined={likeNeighbours(board, x, y)}
              register={liveRegister(visual.register, currentEvent)}
              altZone={isAltDeckZone(x, y)}
            />
          )),
        )}

        <div className="robots-layer">
          {visual.robots.map((r, seat) => {
            if (!r.visible) return null;
            const bump = beltBumpStyle(currentEvent, r.player);
            return (
              <div
                key={r.player}
                className={`robot ${r.poweredDown ? 'powered-down ' : ''}${ghostCoversRobot(ghosts, seat, r.pos) ? 'headlight-covered ' : ''}${currentEvent?.type === 'damage' && currentEvent.player === r.player ? 'damage-flash ' : ''}${bump ? 'belt-bump' : ''}`}
                data-testid={`robot-${r.player}`}
                data-x={r.pos.x}
                data-y={r.pos.y}
                data-virtual={r.virtual || undefined}
                title={r.virtual ? VIRTUAL_TIP : undefined}
                style={{ transform: robotTransform(visual.robots, seat), ...bump }} // #8405, #8413
              >
                <div className="robot-body" style={robotBodyStyle(angles[r.player])}>
                  <span className="robot-headlight" aria-hidden="true" />
                  <RobotSprite colour={colourOf(r, seat)} />
                </div>
              </div>
            );
          })}

          {ghosts && ghosts.trail.length > 1 && (
            <svg
              className="ghost-trail"
              viewBox={`0 0 ${board.width} ${board.height}`}
              preserveAspectRatio="none"
              style={{ color: `var(--player-${colourOf(visual.robots[ghosts.seat], ghosts.seat)})` }}
            >
              <polyline points={ghosts.trail.map((p) => `${p.x + 0.5},${p.y + 0.5}`).join(' ')} />
            </svg>
          )}
          {ghosts?.marks.map((m, i) => (
            <div
              key={i}
              className={`robot ghost${m.alive ? '' : ' ghost-dead'}`}
              data-testid="robot-ghost"
              data-x={m.pos.x}
              data-y={m.pos.y}
              style={{ transform: `translate(${cellPx(m.pos.x)}, ${cellPx(m.pos.y)})` }}
            >
              {m.alive ? (
                <div className="robot-body" style={robotBodyStyle(DIR_ANGLE[m.facing])}>
                  {/* #8390: ghosts show which way they end up facing */}
                  <span className="robot-headlight" aria-hidden="true" />
                  <RobotSprite colour={colourOf(visual.robots[ghosts.seat], ghosts.seat)} />
                </div>
              ) : (
                <div className="ghost-wreck">✕</div>
              )}
              <span className="ghost-badge">{m.label}</span>
            </div>
          ))}

          {currentEvent?.type === 'laser-fired' && <BeamOverlay path={currentEvent.path} />}
          {(currentEvent?.type === 'robot-blocked' || currentEvent?.type === 'pusher-fired') && (
            <div
              className="bump-flash"
              style={{ left: cellPx(currentEvent.at.x), top: cellPx(currentEvent.at.y) }}
            />
          )}
          {/* #8413: a clash flashes the square they fought over; the others
              flash where each rider met what stopped it. */}
          {currentEvent?.type === 'conveyor-bumped' &&
            bumpRingRiders(currentEvent).map((r) => {
              const k = currentEvent.reason === 'clash' ? 1 : 0.5;
              return (
                <div
                  key={r.player}
                  className="bump-flash belt-bump-flash"
                  style={{
                    left: cellPx(r.from.x + (r.to.x - r.from.x) * k),
                    top: cellPx(r.from.y + (r.to.y - r.from.y) * k),
                  }}
                />
              );
            })}
        </div>

        {/* #8392: speech bubbles live outside .robots-layer, which clips its
            contents to the board so a headlight at the edge cannot spill out and
            add scroll bars. A bubble above the top row may still reach past it. */}
        <div className="bubbles-layer">
          {bubbles?.map((b) => {
            const robot = visual.robots.find((r) => r.player === b.player);
            if (!robot || !robot.visible) return null;
            return (
              <div
                key={b.player}
                className="speech-bubble"
                data-testid={`bubble-${b.player}`}
                style={{ left: cellPx(robot.pos.x + 0.5), top: cellPx(robot.pos.y) }}
              >
                {b.text}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

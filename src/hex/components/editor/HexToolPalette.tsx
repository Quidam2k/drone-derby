// Tool palette of the hex course editor: sections + hotkeys from
// hexEditorHotkeys.ts, one flat-top hexagon icon per tool (the tile's own
// colour and mark, so the palette shows what will be painted), and the option
// rows of the active tool. The classic ToolPalette's structure and classes.

import { Fragment, type ReactNode } from 'react';
import { FACINGS } from '../../engine';
import type { Facing, HexTileDef, PortalColor } from '../../engine';
import { DANGER_COLOR, WALL_COLOR, tileLook } from '../hexBoardShared';
import { facingDegrees } from '../hexLayout';
import {
  FIXTURE_TOOLS,
  TILE_TOOLS,
  useHexEditorStore,
  type HexToolId,
} from '../../store/hexEditorStore';
import { HEX_TOOL_SECTIONS } from './hexEditorHotkeys';

const R = 22;
const ORIGIN = { q: 0, r: 0 };

/** Corner `i` of the icon hexagon: flat-top, clockwise from the east corner. */
function corner(i: number): { x: number; y: number } {
  const a = (Math.PI / 3) * i;
  return { x: R * Math.cos(a), y: R * Math.sin(a) };
}
const HEX_POINTS = Array.from({ length: 6 }, (_, i) => corner(i))
  .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
  .join(' ');

const FLOOR_COLOR = tileLook({ kind: 'floor' }, ORIGIN).color;

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="sprite" viewBox="-26 -26 52 52" aria-hidden="true">
      {children}
    </svg>
  );
}

function HexShape({ fill }: { fill: string }) {
  return <polygon points={HEX_POINTS} fill={fill} stroke="rgba(255,255,255,0.35)" strokeWidth={2} />;
}

function TileIcon({ tile }: { tile: HexTileDef }) {
  const look = tileLook(tile, ORIGIN);
  return (
    <Icon>
      <HexShape fill={look.color} />
      {look.mark && (
        <text
          fontSize={look.mark.length > 2 ? 14 : 22}
          fill={look.markColor ?? '#f3f1e6'}
          textAnchor="middle"
          dominantBaseline="central"
          transform={look.dir === undefined ? undefined : `rotate(${facingDegrees(look.dir)})`}
        >
          {look.mark}
        </text>
      )}
    </Icon>
  );
}

function FixtureIcon({ glyph, color }: { glyph: string; color: string }) {
  return (
    <Icon>
      <HexShape fill={FLOOR_COLOR} />
      <text fontSize={24} fill={color} textAnchor="middle" dominantBaseline="central">
        {glyph}
      </text>
    </Icon>
  );
}

const SAMPLE_TILES: Record<string, HexTileDef> = {
  floor: { kind: 'floor' },
  pit: { kind: 'pit' },
  trapdoor: { kind: 'trapdoor', registers: [1, 3, 5] },
  radiation: { kind: 'radiation' },
  waste: { kind: 'waste' },
  oil: { kind: 'oil' },
  portal: { kind: 'portal', color: 'red' },
  teleporter: { kind: 'teleporter' },
  repulsor: { kind: 'repulsor' },
  conveyor: { kind: 'conveyor', dir: 0, express: false },
  water: { kind: 'water', current: 0 },
  whirlpool: { kind: 'whirlpool', cw: true },
  gear: { kind: 'gear', cw: true },
  checkpoint: { kind: 'checkpoint', n: 1 },
  spawn: { kind: 'spawn', n: 1 },
  wrench: { kind: 'wrench' },
};

const WALL_ICON = (
  <Icon>
    <polygon points={HEX_POINTS} fill="none" stroke="currentColor" strokeWidth={2} />
    <line
      x1={corner(4).x}
      y1={corner(4).y}
      x2={corner(5).x}
      y2={corner(5).y}
      stroke={WALL_COLOR}
      strokeWidth={6}
      strokeLinecap="round"
    />
  </Icon>
);

const ERASE_HEX_ICON = (
  <Icon>
    <polygon points={HEX_POINTS} fill="none" stroke="currentColor" strokeWidth={2.5} strokeDasharray="6 4" />
  </Icon>
);

const LASER_ICON = (
  <Icon>
    <HexShape fill={FLOOR_COLOR} />
    <path d="M0,-12 L7,8 L-7,8 Z" fill={DANGER_COLOR} />
  </Icon>
);

function iconFor(id: HexToolId): ReactNode {
  if (TILE_TOOLS.has(id)) return <TileIcon tile={SAMPLE_TILES[id]} />;
  switch (id) {
    case 'wall':
      return WALL_ICON;
    case 'eraseHex':
      return ERASE_HEX_ICON;
    case 'laser':
      return LASER_ICON;
    case 'pusher':
      return <FixtureIcon glyph="⇧" color="#ffd9a0" />;
    case 'crusher':
      return <FixtureIcon glyph="▼" color="#e8e8f0" />;
    case 'flamer':
      return <FixtureIcon glyph="♨" color="#ff9a4a" />;
    case 'flag':
      return <FixtureIcon glyph="⚑" color="#ffe27a" />;
    default:
      return null;
  }
}

const PORTAL_COLORS: PortalColor[] = ['red', 'blue', 'green', 'purple', 'orange', 'yellow'];
const REGISTER_NUMBERS = [1, 2, 3, 4, 5];
const SCHEDULED_TOOLS: HexToolId[] = ['trapdoor', 'pusher', 'crusher', 'flamer'];

export function HexToolPalette() {
  const activeTool = useHexEditorStore((s) => s.activeTool);
  const facing = useHexEditorStore((s) => s.facing);
  const cw = useHexEditorStore((s) => s.cw);
  const turns = useHexEditorStore((s) => s.turns);
  const express = useHexEditorStore((s) => s.express);
  const waterCurrent = useHexEditorStore((s) => s.waterCurrent);
  const portalColor = useHexEditorStore((s) => s.portalColor);
  const registers = useHexEditorStore((s) => s.registers);
  const wallOneWay = useHexEditorStore((s) => s.wallOneWay);
  const {
    setTool,
    setFacing,
    setCw,
    setTurns,
    setExpress,
    setWaterCurrent,
    setPortalColor,
    toggleRegister,
    setWallOneWay,
  } = useHexEditorStore.getState();

  const showFacing =
    activeTool === 'conveyor' ||
    activeTool === 'laser' ||
    activeTool === 'pusher' ||
    (activeTool === 'water' && waterCurrent);

  return (
    <div className="tool-palette">
      {HEX_TOOL_SECTIONS.map((section) => (
        <Fragment key={section.title}>
          <div className="tool-section-label">{section.title}</div>
          {section.tools.map((t) => (
            <button
              key={t.id}
              className={`tool-btn${activeTool === t.id ? ' selected' : ''}`}
              onClick={() => setTool(t.id)}
              title={`${t.label} — press ${t.key.toUpperCase()}`}
              data-testid={`tool-${t.id}`}
            >
              <span className="tool-glyph">{iconFor(t.id)}</span>
              {t.label}
              <kbd className="tool-key">{t.key.toUpperCase()}</kbd>
            </button>
          ))}
        </Fragment>
      ))}

      {showFacing && (
        <div className="tool-options">
          <div className="tool-option-row">
            {FACINGS.map((f: Facing) => (
              <button
                key={f}
                className={facing === f ? 'selected' : ''}
                onClick={() => setFacing(f)}
                title={`facing ${f * 60}°`}
                data-testid={`facing-${f}`}
              >
                <span className="facing-arrow" style={{ transform: `rotate(${facingDegrees(f)}deg)` }}>
                  ↑
                </span>
              </button>
            ))}
          </div>
          <p className="tool-hint">[ and ] turn it</p>
        </div>
      )}

      {activeTool === 'conveyor' && (
        <div className="tool-options">
          <label className="tool-option-row">
            <input
              type="checkbox"
              checked={express}
              onChange={(e) => setExpress(e.target.checked)}
              data-testid="opt-express"
            />
            Express (double speed)
          </label>
        </div>
      )}

      {activeTool === 'water' && (
        <div className="tool-options">
          <label className="tool-option-row">
            <input
              type="checkbox"
              checked={waterCurrent}
              onChange={(e) => setWaterCurrent(e.target.checked)}
              data-testid="opt-current"
            />
            Current
          </label>
        </div>
      )}

      {(activeTool === 'gear' || activeTool === 'whirlpool') && (
        <div className="tool-options">
          <div className="tool-option-row">
            <button className={cw ? 'selected' : ''} onClick={() => setCw(true)} data-testid="opt-cw">
              ↻ CW
            </button>
            <button className={!cw ? 'selected' : ''} onClick={() => setCw(false)} data-testid="opt-ccw">
              ↺ CCW
            </button>
          </div>
          <div className="tool-option-row">
            <button className={turns === 1 ? 'selected' : ''} onClick={() => setTurns(1)} data-testid="opt-turns-1">
              60°
            </button>
            <button className={turns === 2 ? 'selected' : ''} onClick={() => setTurns(2)} data-testid="opt-turns-2">
              120°
            </button>
          </div>
        </div>
      )}

      {activeTool === 'portal' && (
        <div className="tool-options">
          <div className="tool-option-row">
            {PORTAL_COLORS.map((c) => (
              <button
                key={c}
                className={portalColor === c ? 'selected' : ''}
                onClick={() => setPortalColor(c)}
                title={`${c} portal pair`}
                data-testid={`portal-color-${c}`}
              >
                {c}
              </button>
            ))}
          </div>
          <p className="tool-hint">Portals work in same-colour pairs: place exactly two.</p>
        </div>
      )}

      {SCHEDULED_TOOLS.includes(activeTool) && (
        <div className="tool-options">
          <div className="tool-option-row">
            {REGISTER_NUMBERS.map((n) => (
              <button
                key={n}
                className={registers.includes(n) ? 'selected' : ''}
                onClick={() => toggleRegister(n)}
                title={`register ${n}`}
                data-testid={`opt-reg-${n}`}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="tool-hint">Active on the lit registers.</p>
        </div>
      )}

      {activeTool === 'wall' && (
        <div className="tool-options">
          <div className="tool-option-row">
            <button
              className={wallOneWay === null ? 'selected' : ''}
              onClick={() => setWallOneWay(null)}
              title="blocks both directions"
              data-testid="wall-solid"
            >
              Solid
            </button>
            <button
              className={wallOneWay === 'out' ? 'selected' : ''}
              onClick={() => setWallOneWay('out')}
              title="one-way: blocks leaving the clicked hex through this side"
              data-testid="wall-oneway-out"
            >
              1-way out
            </button>
            <button
              className={wallOneWay === 'in' ? 'selected' : ''}
              onClick={() => setWallOneWay('in')}
              title="one-way: blocks entering the clicked hex through this side"
              data-testid="wall-oneway-in"
            >
              1-way in
            </button>
          </div>
          <p className="tool-hint">Click near a side of a hex to wall it; click again to remove.</p>
        </div>
      )}

      {FIXTURE_TOOLS.has(activeTool) && (
        <p className="tool-hint">Click a hex to place; click again to remove.</p>
      )}
      {activeTool === 'eraseHex' && (
        <p className="tool-hint">
          Removes the hex from the course. Paint any tile on the hole to bring it back.
        </p>
      )}
      <p className="tool-hint">Right-click erases. Drag to paint.</p>
    </div>
  );
}

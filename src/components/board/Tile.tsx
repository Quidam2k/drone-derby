import type { Direction, TileDef } from '../../engine';
import {
  CheckpointSprite,
  ConveyorSprite,
  CrusherSprite,
  DrainSprite,
  EmitterSprite,
  FlamerSprite,
  GearSprite,
  OilSprite,
  PoolSprite,
  PitSprite,
  PortalSprite,
  PusherSprite,
  RadiationSprite,
  RepulsorSprite,
  SpawnSprite,
  TeleporterSprite,
  TrapdoorSprite,
  WasteSprite,
  WaterSprite,
  WhirlpoolSprite,
  WrenchSprite,
} from './sprites';
import { PIECE_TIP, phaseText, tileTitle } from '../help/pieces';
import { isArmed } from './phaseTimed';

/** One wall on a cell edge, with the one-way variant when present. */
export interface WallSeg {
  side: Direction;
  oneWay?: 'in' | 'out';
}

interface TileProps {
  def: TileDef;
  /** Walls on this cell's edges (drawn as thick edge strips). */
  walls: WallSeg[];
  /** Facings of board-laser emitters located in this cell (mounted on the opposite wall). */
  emitterFacings: Direction[];
  /** Pushers in this cell (mounted on the wall opposite their push direction). */
  pushers?: { facing: Direction; registers: number[] }[];
  /** Overhead crushers over this cell (register schedule on the plate). */
  crushers?: { registers: number[] }[];
  /** Flamer jets in this cell (register schedule in the flame). */
  flamers?: { registers: number[] }[];
  /** The darker of the two deck tones (board/deckZone.ts). */
  altZone?: boolean;
  /** A flag standing on this square without replacing its tile (belt, gear, ...). */
  flag?: number;
  /** The register playing now (1-5), or null outside a replay: lights the pieces due on it. */
  register?: number | null;
  /** Compass letters of the orthogonal neighbours of the same pit/oil kind ("NE"): drawn as one pool. */
  joined?: string;
}

/** A tile kind's sprite (null for floor); also composed into cached thumbnails (thumbSvg.tsx, #8406). */
export function tileContent(def: TileDef, joined = '') {
  if (joined && ((def.kind === 'pit' && def.style !== 'drain') || def.kind === 'oil'))
    return <PoolSprite kind={def.kind} joined={joined} />;
  switch (def.kind) {
    case 'floor':
      return null;
    case 'pit':
      return def.style === 'drain' ? <DrainSprite /> : <PitSprite />;
    case 'trapdoor':
      return <TrapdoorSprite registers={def.registers} />;
    case 'radiation':
      return <RadiationSprite />;
    case 'waste':
      return <WasteSprite />;
    case 'portal':
      return <PortalSprite color={def.color} />;
    case 'teleporter':
      return <TeleporterSprite />;
    case 'repulsor':
      return <RepulsorSprite />;
    case 'conveyor':
      return <ConveyorSprite dir={def.dir} express={def.express} curve={def.curve} />;
    case 'gear':
      return <GearSprite cw={def.cw} />;
    case 'oil':
      return <OilSprite />;
    case 'water':
      return <WaterSprite current={def.current} />;
    case 'whirlpool':
      return <WhirlpoolSprite cw={def.cw} />;
    case 'checkpoint':
      return <CheckpointSprite n={def.n} />;
    case 'spawn':
      return <SpawnSprite n={def.n} />;
    case 'wrench':
      return <WrenchSprite />;
  }
}

export function Tile({ def, walls, emitterFacings, pushers, crushers, flamers, flag, register = null, altZone = false, joined = '' }: TileProps) {
  // The static twin of the pre-activation tell (#16452/#16453): a piece due
  // on the register now playing gets `phase-armed` — a glow ring that stays
  // under reduced motion; the quiver on top is CSS motion only.
  const armed = (rs: number[]) => (isArmed(rs, register) ? ' phase-armed' : '');
  const tileArmed = def.kind === 'trapdoor' ? armed(def.registers) : '';
  return (
    <div className={`tile tile-${def.kind}${tileArmed}${altZone ? ' zone-alt' : ''}${joined ? ' pool-joined' : ''}`} title={tileTitle(def)}>
      {tileContent(def, joined)}
      {flag !== undefined && (
        <div className="flag-overlay" title={tileTitle({ kind: 'checkpoint', n: flag })} data-flag={flag}>
          <CheckpointSprite n={flag} />
        </div>
      )}
      {walls.map((w) => (
        <div
          key={w.side}
          className={`wall wall-${w.side.toLowerCase()}${w.oneWay ? ` oneway-${w.oneWay}` : ''}`}
          title={w.oneWay ? `${PIECE_TIP.oneWay} Passable from the green side.` : PIECE_TIP.wall}
        />
      ))}
      {emitterFacings.map((facing) => (
        <div key={facing} className={`emitter emitter-${facing.toLowerCase()}`} title={PIECE_TIP.laser}>
          <EmitterSprite facing={facing} />
        </div>
      ))}
      {pushers?.map((p) => (
        <div key={p.facing} className={`pusher${armed(p.registers)}`} title={phaseText('pusher', p.registers)}>
          <PusherSprite facing={p.facing} registers={p.registers} />
        </div>
      ))}
      {crushers?.map((c, i) => (
        <div key={i} className={`crusher${armed(c.registers)}`} title={phaseText('crusher', c.registers)}>
          <CrusherSprite registers={c.registers} />
        </div>
      ))}
      {flamers?.map((f, i) => (
        <div key={i} className={`flamer${armed(f.registers)}`} title={phaseText('flamer', f.registers)}>
          <FlamerSprite registers={f.registers} />
        </div>
      ))}
    </div>
  );
}

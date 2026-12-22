// What both hex board renderers (three.js and the SVG fallback) agree on: the
// props, the ghost marks, and how each tile kind is coloured and marked.
// Pure data — no DOM, no three — so it stays in the main chunk.

import type { Facing, GhostPose, Hex, HexBoardDef, HexEvent, HexTileDef, RacerId } from '../engine';
import { sameHex } from '../engine';
import type { HexVisual } from './hexVisualState';

export interface HexGhostMark {
  pos: Hex;
  /** Facing of the latest register that ends here. */
  facing: Facing;
  /** Register numbers ending on this hex, e.g. "1" or "2·3". */
  label: string;
  /** False for the death hex: drawn as a marker, not a racer. */
  alive: boolean;
}

export interface HexGhosts {
  marks: HexGhostMark[];
  seat: number;
  /** The live racer's hex, then each ghost's, in register order. */
  trail: Hex[];
}

/** Props of BOTH renderers — identical, so they are a drop-in swap. */
export interface HexBoardProps {
  board: HexBoardDef;
  visual: HexVisual;
  /** The replay's current event: beams, bumps and other transient effects. */
  currentEvent?: HexEvent | null;
  /**
   * The replay's whole event log and cursor (events applied so far): the 3D
   * camera director frames what is ABOUT to happen from these. Ignored by the
   * SVG board; absent outside a replay, where the director sees only
   * currentEvent.
   */
  events?: readonly HexEvent[];
  cursor?: number;
  ghosts?: HexGhosts;
}

/** One mark per hex: two registers ending on the same hex read as "2·3". */
export function ghostMarks(poses: GhostPose[]): HexGhostMark[] {
  const marks: HexGhostMark[] = [];
  for (const p of poses) {
    const same = marks.find((m) => m.alive === p.alive && sameHex(m.pos, p.pos));
    if (same) {
      same.label += `·${p.register}`;
      same.facing = p.facing;
    } else {
      marks.push({ pos: p.pos, facing: p.facing, label: String(p.register), alive: p.alive });
    }
  }
  return marks;
}

/** Two letters a 2D token carries, unique across the roster. */
const RACER_INITIALS: Record<RacerId, string> = {
  hare: 'Ha',
  badger: 'Ba',
  otter: 'Ot',
  mouse: 'Mu',
  squirrel: 'Sq',
  mole: 'Mo',
  hedgehog: 'Hg',
  fox: 'Fx',
  shrew: 'Sh',
  stoat: 'St',
};

export function racerInitial(species: RacerId | undefined): string | undefined {
  return species === undefined ? undefined : RACER_INITIALS[species];
}

export const SEAT_COLORS = ['#f94144', '#f9c74f', '#43aa8b', '#9d6bf2', '#dfe3ea', '#3a86ff'];

// ------------------------------------------------------------------- art
// Made by `npm run art:racers` (scripts/blender/critters.py) and
// `npm run art:hex-textures` (scripts/blender/hex_textures.py). Every one is
// optional at runtime: a model that fails to load falls back to the robot
// chassis, a texture that fails leaves the flat colour.

/** The racer's 3D model on the hex board. */
export const racerModelUrl = (species: RacerId) => `/models/racer-${species}.glb`;
/** The racer's portrait for the pick cards, player strip and game over. */
export const racerPortraitUrl = (species: RacerId) => `/racers/${species}.png`;

/** Which detail texture a tile wears. The tile's rule colour tints it. */
export type HexSurface = 'grass' | 'dirt' | 'water' | 'stone' | 'moss' | 'none';
export const HEX_SURFACES = ['grass', 'dirt', 'water', 'stone', 'moss'] as const;
/** The soil under the board, seen between and beside the hexes. */
export const EARTH_TEXTURE = 'earth';
export const hexTextureUrl = (name: string) => `/textures/hex/${name}.png`;

export function tileSurface(tile: HexTileDef): HexSurface {
  switch (tile.kind) {
    case 'floor':
    case 'checkpoint':
    case 'wrench':
      return 'grass';
    case 'conveyor':
    case 'spawn':
    case 'trapdoor':
      return 'dirt';
    case 'water':
    case 'whirlpool':
      return 'water';
    case 'gear':
      return 'stone';
    case 'pit':
      return 'none';
    default:
      return 'moss';
  }
}

const PORTAL_COLORS: Record<string, string> = {
  red: '#d9534f',
  blue: '#4f8fd9',
  green: '#4fb36a',
  purple: '#9a5fd0',
  orange: '#e08a3c',
  yellow: '#d9c84f',
};

/** Meadow floor, in two tones so neighbouring hexes read as separate cells. */
const FLOOR = ['#5f8f4c', '#588646'];

export interface TileLook {
  color: string;
  /** Text drawn flat on the tile, if any. */
  mark?: string;
  /** Mark colour; defaults to a soft white. */
  markColor?: string;
  /** The mark points this way (belts, currents). Absent = upright. */
  dir?: Facing;
  /** Sunk below the deck (pits). */
  sunk?: boolean;
}

/** Placeholder look per tile kind, until the woodland tile art lands. */
export function tileLook(tile: HexTileDef, pos: Hex): TileLook {
  const floor = FLOOR[(((pos.q - pos.r) % 2) + 2) % 2];
  switch (tile.kind) {
    case 'floor':
      return { color: floor };
    case 'pit':
      return { color: '#16120f', sunk: true };
    case 'trapdoor':
      return { color: '#6b5a3a', mark: `▦${tile.registers.join('')}` };
    case 'radiation':
      return { color: '#6d4a8f', mark: '☠' };
    case 'waste':
      return { color: '#7d8f2a', mark: '☣' };
    case 'portal':
      return { color: PORTAL_COLORS[tile.color] ?? '#888', mark: '◎' };
    case 'teleporter':
      return { color: '#3a9cb8', mark: '⇪' };
    case 'repulsor':
      return { color: '#c29a3a', mark: '◈' };
    case 'conveyor':
      return {
        color: tile.express ? '#9a6f3c' : '#86684a',
        // An arrow, not a triangle: a ▲ turned 120° looks the same as one unturned.
        mark: tile.express ? '⇈' : '↑',
        dir: tile.dir,
      };
    case 'oil':
      return { color: '#2c2c36', mark: '●', markColor: '#55556a' };
    case 'water':
      return tile.current === undefined
        ? { color: '#3f7fc4' }
        : { color: '#3f7fc4', mark: '↑', markColor: '#bfe0ff', dir: tile.current };
    case 'whirlpool':
      return { color: '#2c5f9e', mark: tile.cw ? '⟳' : '⟲', markColor: '#bfe0ff' };
    case 'gear':
      return { color: '#8d8f97', mark: tile.cw ? '⟳' : '⟲' };
    case 'checkpoint':
      return { color: floor, mark: `⚑${tile.n}`, markColor: '#ffe27a' };
    case 'spawn':
      return { color: '#4f7a43', mark: String(tile.n), markColor: '#d7f0c8' };
    case 'wrench':
      return { color: floor, mark: '✚', markColor: '#bfe9ff' };
  }
}

/** Walls are hedges: a deep green that stands off the meadow on the flat board and in the key. */
export const WALL_COLOR = '#16401f';
export const DANGER_COLOR = '#f25c54';

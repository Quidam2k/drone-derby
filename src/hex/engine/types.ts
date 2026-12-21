/**
 * Hex engine core types. Pure data; no orientation (flat-top vs pointy-top is
 * a renderer concern — the engine only knows axial coordinates and six
 * clockwise facings). Names stay mechanical here; the woodland names
 * (Blowgun, Magic Missiles, ...) are a UI layer.
 */

import type { RacerId } from './racers';

/** Axial hex coordinate. */
export interface Hex {
  q: number;
  r: number;
}

/** One of the six hex sides / headings, numbered clockwise. */
export type Facing = 0 | 1 | 2 | 3 | 4 | 5;

export type CardType =
  | 'move1'
  | 'move2'
  | 'move3'
  | 'backUp'
  | 'softLeft'
  | 'softRight'
  | 'hardLeft'
  | 'hardRight'
  | 'aboutFace';

export interface Card {
  /** Globally unique — one shared deck, e.g. "move1-490". */
  id: string;
  type: CardType;
  priority: number;
}

export type PlayerId = string;

/**
 * A programmed register set for one turn. Exactly 5 slots. Slots covered by a
 * locked register are ignored (the locked card runs); `null` in an unlocked
 * slot idles that register.
 */
export type Program = (Card | null)[];

export type PortalColor = 'red' | 'blue' | 'green' | 'purple' | 'orange' | 'yellow';

/**
 * The classic tile set on hexes. Rules are the classic ones unless noted:
 * belts have only an exit facing (a racer carried onto a belt pointing
 * another way turns by the difference), and gears / whirlpools turn one
 * sixth (60°) unless `turns: 2` (120°).
 */
export type HexTileDef =
  | { kind: 'floor' }
  | { kind: 'pit' }
  /** Covered pit, open for the whole of each listed register (1-based). */
  | { kind: 'trapdoor'; registers: number[] }
  /** 1 damage to a racer ending the TURN here. */
  | { kind: 'radiation' }
  /** 1 damage to a racer ending ANY register here. */
  | { kind: 'waste' }
  /** Entering during card movement relocates to the same-color twin. */
  | { kind: 'portal'; color: PortalColor }
  /** A movement card begun here jumps (card + 2) forward; Back-Up jumps 2. */
  | { kind: 'teleporter' }
  /** Card movement into it is flung straight back by the card's value. */
  | { kind: 'repulsor' }
  | { kind: 'conveyor'; dir: Facing; express: boolean }
  /** A movement card ending here slides on, one hex at a time. */
  | { kind: 'oil' }
  /** A movement card begun here moves 1 less; `current` pulses like a belt. */
  | { kind: 'water'; current?: Facing }
  /** Turns like a gear and deals 1 damage at the end of each register. */
  | { kind: 'whirlpool'; cw: boolean; turns?: 1 | 2 }
  | { kind: 'gear'; cw: boolean; turns?: 1 | 2 }
  | { kind: 'checkpoint'; n: number }
  | { kind: 'spawn'; n: number }
  | { kind: 'wrench' };

/**
 * A wall sits on one edge of a cell and blocks crossing in both directions.
 * The edge is shared with the neighbour on that side, so either cell may own
 * the wall; lookups check both.
 */
export interface HexWallDef {
  q: number;
  r: number;
  side: Facing;
  /**
   * One-way wall: 'out' blocks only LEAVING this cell through the edge; 'in'
   * blocks only ENTERING it. Absent = two-way. Movement and line of fire
   * share the check.
   */
  oneWay?: 'in' | 'out';
}

/** Board laser: the beam starts in the emitter's own cell. */
export interface HexLaserDef {
  pos: Hex;
  facing: Facing;
  strength: number;
}

/** Shoves the racer in its cell one hex in `facing` on the listed registers. */
export interface HexPusherDef {
  pos: Hex;
  facing: Facing;
  registers: number[];
}

/** Destroys the racer in its cell on the listed registers (after gears). */
export interface HexCrusherDef {
  pos: Hex;
  registers: number[];
}

/** Burns 1 on the listed registers: moved onto, turned on, or ended on. */
export interface HexFlamerDef {
  pos: Hex;
  registers: number[];
}

/** A flag standing on a cell that keeps its own tile (belt, gear, ...). */
export interface HexFlagOverlay {
  pos: Hex;
  n: number;
}

/** Sparse board: a hex is on the board iff it has an entry in `cells`. */
export interface HexBoardDef {
  name: string;
  /** Keyed by `hexKey(pos)` = `"q,r"`. */
  cells: Record<string, HexTileDef>;
  walls: HexWallDef[];
  lasers?: HexLaserDef[];
  pushers?: HexPusherDef[];
  crushers?: HexCrusherDef[];
  flamers?: HexFlamerDef[];
  flags?: HexFlagOverlay[];
}

export interface RacerState {
  player: PlayerId;
  /** Which racer of the roster this is (racers.ts). Absent = the plain racer. */
  species?: RacerId;
  pos: Hex;
  facing: Facing;
  /** 0–9 while operating; reaching the racer's `destroyAt` (10) destroys it. */
  damage: number;
  lives: number;
  /** Highest checkpoint claimed so far; next target is checkpoints + 1. */
  checkpoints: number;
  /** Respawn point: last flag / wrench ended on, else the spawn. */
  archive: Hex;
  /**
   * Cards held by locked registers, index 0 = register 1. Register r is
   * locked iff damage >= 5 and r > 5 - (damage - 4) (5 = the racer's
   * `lockFrom`).
   */
  lockedRegisters: (Card | null)[];
  /** Fell / was destroyed this turn; respawns at end of turn if lives remain. */
  destroyed: boolean;
  /** Re-entered play at the end of the previous turn: gates the facing choice. */
  justRespawned?: boolean;
  /** Powered down for the CURRENT turn. */
  poweredDown?: boolean;
  /** Out of lives. Permanent. */
  eliminated: boolean;
  /**
   * Virtual (#8405): respawned onto an archive another racer shared. Other
   * racers pass through it — it can't push, be pushed, block, shoot or be
   * shot by racers — but board elements and board lasers still act on it.
   * Becomes solid at the start of a turn it begins alone on its hex.
   * Optional so stored states stay valid (absent = solid).
   */
  virtual?: boolean;
}

/** The single shared 84-card deck all players draw from. */
export interface Deck {
  drawPile: Card[];
  discardPile: Card[];
}

export interface GameState {
  board: HexBoardDef;
  /** Seat order; fixed for the whole game. */
  racers: RacerState[];
  deck: Deck;
  hands: Record<PlayerId, Card[]>;
  /** 1-based number of the turn currently being programmed/executed. */
  turn: number;
  /** Seat index that wins priority ties this turn; rotates every turn. */
  startPlayerIndex: number;
  winner: PlayerId | null;
}

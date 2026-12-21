import type { Card, Facing, Hex, PlayerId } from './types';

/**
 * The EventLog is the animation contract: the replay player consumes ONLY
 * this stream. Events are atomic, ordered, and grouped by the
 * register-started markers. Every visible change on the board has an event.
 * The classic union with hex payloads — extend, don't reshape.
 */
export type HexEvent =
  | { type: 'turn-started'; turn: number }
  | { type: 'register-started'; register: number }
  | { type: 'card-revealed'; player: PlayerId; register: number; card: Card }
  /** `leap`: a single bound of 2 hexes (the Hare), over whatever lies between. */
  | { type: 'racer-moved'; player: PlayerId; from: Hex; to: Hex; pushed: boolean; leap?: true }
  | { type: 'racer-blocked'; player: PlayerId; at: Hex; dir: Facing }
  | { type: 'racer-rotated'; player: PlayerId; from: Facing; to: Facing }
  | { type: 'conveyor-moved'; player: PlayerId; from: Hex; to: Hex; express: boolean }
  /**
   * Belt riders that could not go (#8413): belts carrying two or more robots
   * into one square ('clash'), two riders swapping squares head-on ('swap'),
   * or a rider stopped by a robot that is not moving ('robot'). Nobody moves:
   * each rider bumps toward `to` and slides back. One event per contest (all
   * 'robot' riders of a pulse share one), so its riders bump together.
   */
  | {
      type: 'conveyor-bumped';
      reason: 'clash' | 'swap' | 'robot';
      riders: { player: PlayerId; from: Hex; to: Hex }[];
    }
  | { type: 'gear-rotated'; player: PlayerId; cw: boolean; from: Facing; to: Facing }
  /** A belt bend turned its rider; `cw` is the way round, from/to the amount. */
  | { type: 'conveyor-rotated'; player: PlayerId; cw: boolean; from: Facing; to: Facing }
  | { type: 'pusher-fired'; at: Hex; dir: Facing; player: PlayerId }
  | {
      type: 'laser-fired';
      source: 'board' | 'racer';
      /** Set when source === 'racer'. */
      shooter?: PlayerId;
      /** Cells the beam crosses, in order. Last cell = hit cell if hit. */
      path: Hex[];
      /** Where the beam starts: the emitter's cell, or the shooter's. */
      origin: Hex;
      facing: Facing;
      hit?: PlayerId;
      strength: number;
    }
  | {
      type: 'damage';
      player: PlayerId;
      amount: number;
      total: number;
      /** Absent = laser fire. Environmental otherwise; `spines` / `bully`
       * are racer traits hurting on a shove. */
      source?: DamageSource;
    }
  /** The slam visual; the kill itself follows as a normal racer-destroyed. */
  | { type: 'crusher-crushed'; player: PlayerId; at: Hex }
  | { type: 'repair'; player: PlayerId; amount: number; total: number }
  | { type: 'register-locked'; player: PlayerId; register: number; card: Card | null }
  | { type: 'register-unlocked'; player: PlayerId; register: number; card: Card | null }
  | { type: 'racer-teleported'; player: PlayerId; from: Hex; to: Hex; via: 'portal' | 'teleporter' }
  /** Summary of a repulsor fling, emitted AFTER its racer-moved steps. */
  | { type: 'repulsed'; player: PlayerId; from: Hex; to: Hex }
  | {
      type: 'racer-fell';
      player: PlayerId;
      cause: 'pit' | 'edge';
      /** Pit: the pit cell. Edge: the last on-board cell before falling off. */
      at: Hex;
    }
  | { type: 'racer-destroyed'; player: PlayerId; at: Hex }
  | { type: 'life-lost'; player: PlayerId; remaining: number }
  | { type: 'player-eliminated'; player: PlayerId }
  | {
      type: 'racer-respawned';
      player: PlayerId;
      pos: Hex;
      facing: Facing;
      /** Came back onto a shared archive, so it is virtual (#8405). */
      virtual?: true;
    }
  /** A virtual racer started a turn alone on its hex and is solid again (#8405). */
  | { type: 'racer-materialized'; player: PlayerId; pos: Hex }
  | { type: 'racer-powered-down'; player: PlayerId }
  | { type: 'racer-powered-up'; player: PlayerId }
  | { type: 'checkpoint-claimed'; player: PlayerId; checkpoint: number }
  | { type: 'game-won'; player: PlayerId; reason: 'checkpoints' | 'last-standing' }
  | { type: 'turn-ended'; turn: number };

export type DamageSource = 'flamer' | 'radiation' | 'waste' | 'whirlpool' | 'spines' | 'bully';

export type HexEventLog = HexEvent[];

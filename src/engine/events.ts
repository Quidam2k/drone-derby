import type { Card, Direction, PlayerId, Position } from './types';

/**
 * The EventLog is the animation contract: the Phase 2 replay player consumes
 * ONLY this stream. Events are atomic, ordered, and grouped by the
 * register-started markers. Every visible change on the board has an event.
 */
export type EngineEvent =
  | { type: 'turn-started'; turn: number }
  | { type: 'register-started'; register: number }
  | { type: 'card-revealed'; player: PlayerId; register: number; card: Card }
  | { type: 'robot-moved'; player: PlayerId; from: Position; to: Position; pushed: boolean }
  | { type: 'robot-blocked'; player: PlayerId; at: Position; dir: Direction }
  | { type: 'robot-rotated'; player: PlayerId; from: Direction; to: Direction }
  | { type: 'conveyor-moved'; player: PlayerId; from: Position; to: Position; express: boolean }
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
      riders: { player: PlayerId; from: Position; to: Position }[];
    }
  | { type: 'gear-rotated'; player: PlayerId; cw: boolean; from: Direction; to: Direction }
  | { type: 'conveyor-rotated'; player: PlayerId; cw: boolean; from: Direction; to: Direction }
  | { type: 'pusher-fired'; at: Position; dir: Direction; player: PlayerId }
  | {
      type: 'laser-fired';
      source: 'board' | 'robot';
      /** Set when source === 'robot'. */
      shooter?: PlayerId;
      /** Cells the beam crosses, emitter/muzzle first. Last cell = hit cell if hit. */
      path: Position[];
      hit?: PlayerId;
      strength: number;
    }
  | {
      type: 'damage';
      player: PlayerId;
      amount: number;
      total: number;
      /** Absent = laser fire (the original source). Environmental otherwise. */
      source?: 'flamer' | 'radiation' | 'waste' | 'whirlpool';
    }
  /** The slam visual; the kill itself follows as a normal robot-destroyed. */
  | { type: 'crusher-crushed'; player: PlayerId; at: Position }
  | { type: 'repair'; player: PlayerId; amount: number; total: number }
  | { type: 'register-locked'; player: PlayerId; register: number; card: Card | null }
  | { type: 'register-unlocked'; player: PlayerId; register: number; card: Card | null }
  /** Instant relocation through a portal pair or a teleporter jump. */
  | { type: 'robot-teleported'; player: PlayerId; from: Position; to: Position; via: 'portal' | 'teleporter' }
  /** Summary of a repulsor-field fling, emitted AFTER its robot-moved steps. */
  | { type: 'repulsed'; player: PlayerId; from: Position; to: Position }
  | {
      type: 'robot-fell';
      player: PlayerId;
      cause: 'pit' | 'edge';
      /** Pit: the pit cell. Edge: the last in-bounds cell before falling off. */
      at: Position;
    }
  | { type: 'robot-destroyed'; player: PlayerId; at: Position }
  | { type: 'life-lost'; player: PlayerId; remaining: number }
  | { type: 'player-eliminated'; player: PlayerId }
  | {
      type: 'robot-respawned';
      player: PlayerId;
      pos: Position;
      facing: Direction;
      /** Came back onto a shared archive, so it is virtual (#8405). */
      virtual?: true;
    }
  /** A virtual robot started a turn alone on its square and is solid again (#8405). */
  | { type: 'robot-materialized'; player: PlayerId; pos: Position }
  | { type: 'robot-powered-down'; player: PlayerId }
  | { type: 'robot-powered-up'; player: PlayerId }
  | { type: 'checkpoint-claimed'; player: PlayerId; checkpoint: number }
  | { type: 'game-won'; player: PlayerId; reason: 'checkpoints' | 'last-standing' }
  | { type: 'turn-ended'; turn: number };

export type EventLog = EngineEvent[];

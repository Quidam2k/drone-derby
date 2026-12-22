// What the hex board renderers draw. Derived EITHER from a live GameState
// (programming view) OR by folding HexEvents (replay) — never from state
// diffs: the EventLog is the animation contract.

import type { Facing, GameState, Hex, HexEvent, HexEventLog, PlayerId, RacerId } from '../engine';
import { RESPAWN_DAMAGE } from '../engine';
import { noteUnknownEvent } from '../../services/telemetry';

export interface RacerVisual {
  player: PlayerId;
  /** Which racer of the roster; absent = the plain racer. */
  species?: RacerId;
  pos: Hex;
  facing: Facing;
  damage: number;
  lives: number;
  checkpoints: number;
  /** False while destroyed (fell/exploded) or eliminated — not drawn. */
  visible: boolean;
  poweredDown?: boolean;
  /** Drawn see-through — respawned onto a shared archive (#8405). */
  virtual?: boolean;
  eliminated: boolean;
}

export interface HexVisual {
  /** Seat order, same as GameState.racers. */
  racers: RacerVisual[];
  /** 1–5 during a turn, 0 before the first register-started event. */
  register: number;
  winner: PlayerId | null;
}

export function initialVisual(state: GameState): HexVisual {
  return {
    racers: state.racers.map((r) => ({
      player: r.player,
      species: r.species,
      pos: { ...r.pos },
      facing: r.facing,
      damage: r.damage,
      lives: r.lives,
      checkpoints: r.checkpoints,
      visible: !r.destroyed && !r.eliminated,
      poweredDown: r.poweredDown === true,
      virtual: r.virtual === true,
      eliminated: r.eliminated,
    })),
    register: 0,
    winner: state.winner,
  };
}

function patch(v: HexVisual, player: PlayerId, p: Partial<RacerVisual>): HexVisual {
  return { ...v, racers: v.racers.map((r) => (r.player === player ? { ...r, ...p } : r)) };
}

/** Pure reducer: fold one event into the visual state. */
export function applyEvent(v: HexVisual, e: HexEvent): HexVisual {
  switch (e.type) {
    case 'register-started':
      return { ...v, register: e.register };
    case 'racer-moved':
    case 'conveyor-moved':
    case 'racer-teleported':
    case 'repulsed':
      return patch(v, e.player, { pos: { ...e.to } });
    case 'racer-rotated':
    case 'gear-rotated':
    case 'conveyor-rotated':
      return patch(v, e.player, { facing: e.to });
    case 'damage':
    case 'repair':
      return patch(v, e.player, { damage: e.total });
    case 'racer-fell':
    case 'racer-destroyed':
      return patch(v, e.player, { visible: false });
    case 'life-lost':
      return patch(v, e.player, { lives: e.remaining });
    case 'player-eliminated':
      return patch(v, e.player, { eliminated: true, visible: false });
    case 'racer-respawned':
      // The engine resets damage on respawn without a damage event, and
      // destruction ends a power-down without a powered-up event.
      return patch(v, e.player, {
        pos: { ...e.pos },
        facing: e.facing,
        damage: RESPAWN_DAMAGE,
        visible: true,
        poweredDown: false,
        virtual: e.virtual === true,
      });
    case 'racer-materialized':
      return patch(v, e.player, { virtual: false });
    case 'racer-powered-down':
      return patch(v, e.player, { poweredDown: true });
    case 'racer-powered-up':
      return patch(v, e.player, { poweredDown: false });
    case 'checkpoint-claimed':
      return patch(v, e.player, { checkpoints: e.checkpoint });
    case 'game-won':
      return { ...v, winner: e.player };
    case 'turn-started':
    case 'turn-ended':
    case 'card-revealed':
    case 'conveyor-bumped': // #8413: nobody moved
    case 'racer-blocked':
    case 'pusher-fired':
    case 'crusher-crushed':
    case 'laser-fired':
    case 'register-locked':
    case 'register-unlocked':
      return v;
    default:
      // An event this build doesn't know (a newer server): leave the board be, and say so once.
      noteUnknownEvent('hex', e);
      return v;
  }
}

/** Visual state after the first `cursor` events (0 = none). */
export function visualAt(initial: HexVisual, events: HexEventLog, cursor: number): HexVisual {
  let v = initial;
  const n = Math.max(0, Math.min(cursor, events.length));
  for (let i = 0; i < n; i++) v = applyEvent(v, events[i]);
  return v;
}

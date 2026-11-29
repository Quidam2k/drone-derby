// Ghost preview for the programming screen: run one player's turn-so-far on
// a solo copy of the state so board effects — belts, gears, walls, pits,
// board lasers, checkpoints — play out as engine truth. Other racers are
// EXCLUDED, not frozen: their programs are unknown, so a predicted push would
// usually be wrong. The ghost may pass through them.

import type { Card, Facing, GameState, Hex, PlayerId, Program } from './types';
import type { HexEventLog } from './events';
import { isRegisterLocked } from './deck';
import { executeTurn, isGameOver } from './execute';

/**
 * Simulate `player`'s partially-programmed turn and return the EventLog,
 * truncated after the last filled register (locked registers count as
 * filled). Returns [] when nothing is filled. If the ghost dies, the log ends
 * with the death — no respawn.
 */
export function previewProgram(
  state: GameState,
  player: PlayerId,
  program: Program,
  respawnFacing?: Facing,
): HexEventLog {
  const racer = state.racers.find((r) => r.player === player);
  if (!racer || racer.destroyed || racer.eliminated || racer.poweredDown || isGameOver(state)) {
    return [];
  }

  const padded: (Card | null)[] = Array.from({ length: 5 }, (_, i) => program[i] ?? null);
  let last = 0;
  for (let r = 1; r <= 5; r++) {
    if (isRegisterLocked(racer.damage, r) || padded[r - 1] !== null) last = r;
  }
  if (last === 0) return [];

  // Solo state: only this racer exists. executeTurn clones its input, so
  // sharing references to the real board/deck/hand is safe.
  const solo: GameState = {
    board: state.board,
    racers: [racer],
    deck: state.deck ?? { drawPile: [], discardPile: [] },
    hands: { [player]: state.hands[player] ?? [] },
    turn: state.turn,
    startPlayerIndex: 0,
    winner: null,
  };

  // The seed only feeds the end-of-turn deal, which the preview discards.
  const { events } = executeTurn(
    solo,
    { [player]: padded },
    0,
    respawnFacing !== undefined ? { respawnFacing: { [player]: respawnFacing } } : undefined,
  );

  const cut = events.findIndex(
    (e) =>
      (e.type === 'register-started' && e.register > last) ||
      e.type === 'racer-respawned' ||
      e.type === 'turn-ended',
  );
  return cut === -1 ? events : events.slice(0, cut);
}

/** Where the ghost stands at the end of one programmed register. */
export interface GhostPose {
  register: number;
  pos: Hex;
  facing: Facing;
  /** False on the register the ghost dies in: `pos` is the death cell. */
  alive: boolean;
}

/**
 * One pose per programmed register (hand-placed or locked): the racer's cell
 * and facing once that register's board effects have run. Poses stop after
 * the register the ghost dies in.
 */
export function previewPoses(
  state: GameState,
  player: PlayerId,
  program: Program,
  respawnFacing?: Facing,
): GhostPose[] {
  const events = previewProgram(state, player, program, respawnFacing);
  const racer = state.racers.find((r) => r.player === player);
  if (!racer || events.length === 0) return [];

  const programmed = (r: number) =>
    isRegisterLocked(racer.damage, r) || (program[r - 1] ?? null) !== null;
  const poses: GhostPose[] = [];
  let pos = racer.pos;
  let facing = racer.facing;
  let register = 0;
  const close = () => {
    if (register > 0 && programmed(register)) poses.push({ register, pos, facing, alive: true });
  };

  for (const e of events) {
    switch (e.type) {
      case 'register-started':
        close();
        register = e.register;
        break;
      case 'racer-moved':
      case 'conveyor-moved':
      case 'racer-teleported':
      case 'repulsed':
        pos = e.to;
        break;
      case 'racer-rotated':
      case 'gear-rotated':
      case 'conveyor-rotated':
        facing = e.to;
        break;
      case 'racer-fell':
      case 'racer-destroyed':
        if (register > 0) poses.push({ register, pos: e.at, facing, alive: false });
        return poses;
    }
  }
  close();
  return poses;
}

import type { GameState, HexBoardDef, PlayerId, RacerState } from './types';
import { spawnPos } from './board';
import { buildDeck, dealHands } from './deck';
import { createRng, shuffle } from '../../engine/rng';

export const STARTING_LIVES = 3;

/**
 * Create a fresh game: racers on their numbered spawns (seat i gets spawn
 * i+1) facing 0, one shared shuffled deck, first hands dealt. Deterministic
 * in (board, playerIds, seed).
 */
export function createGame(board: HexBoardDef, playerIds: PlayerId[], seed: number): GameState {
  if (playerIds.length < 1) throw new Error('createGame: need at least one player');
  if (new Set(playerIds).size !== playerIds.length) {
    throw new Error('createGame: duplicate player ids');
  }

  const rng = createRng(seed);
  const racers: RacerState[] = playerIds.map((player, i) => {
    const pos = spawnPos(board, i + 1);
    if (!pos) throw new Error(`createGame: board has no spawn ${i + 1}`);
    return {
      player,
      pos,
      facing: 0,
      damage: 0,
      lives: STARTING_LIVES,
      checkpoints: 0,
      archive: { ...pos }, // distinct object: pos and archive must never alias
      lockedRegisters: [null, null, null, null, null],
      destroyed: false,
      eliminated: false,
    };
  });

  const state: GameState = {
    board,
    racers,
    deck: { drawPile: shuffle(buildDeck(), rng), discardPile: [] },
    hands: Object.fromEntries(playerIds.map((p) => [p, []])),
    turn: 1,
    startPlayerIndex: 0,
    winner: null,
  };

  dealHands(state, rng);
  return state;
}

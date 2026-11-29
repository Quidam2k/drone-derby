import type { GameState, HexBoardDef, PlayerId, RacerState } from './types';
import { spawnPos } from './board';
import { buildDeck, dealHands } from './deck';
import { createRng, shuffle } from '../../engine/rng';
import type { RacerId } from './racers';
import { racerDef, statsOf } from './racers';

export const STARTING_LIVES = 3;

/**
 * Create a fresh game: racers on their numbered spawns (seat i gets spawn
 * i+1) facing 0, one shared shuffled deck, first hands dealt. Deterministic
 * in (board, playerIds, seed, species).
 *
 * `species[i]` is seat i's racer; a missing entry is the plain racer. There
 * is one of each racer per game.
 */
export function createGame(
  board: HexBoardDef,
  playerIds: PlayerId[],
  seed: number,
  species: readonly (RacerId | undefined)[] = [],
): GameState {
  if (playerIds.length < 1) throw new Error('createGame: need at least one player');
  if (new Set(playerIds).size !== playerIds.length) {
    throw new Error('createGame: duplicate player ids');
  }

  const picked = species.filter((s): s is RacerId => s !== undefined);
  for (const id of picked) {
    if (!racerDef(id)) throw new Error(`createGame: unknown racer "${id}"`);
  }
  if (new Set(picked).size !== picked.length) {
    throw new Error('createGame: each racer can be picked only once');
  }

  const rng = createRng(seed);
  const racers: RacerState[] = playerIds.map((player, i) => {
    const pos = spawnPos(board, i + 1);
    if (!pos) throw new Error(`createGame: board has no spawn ${i + 1}`);
    const pick = species[i];
    return {
      player,
      ...(pick ? { species: pick } : {}),
      pos,
      facing: 0,
      damage: 0,
      lives: statsOf({ species: pick }).lives,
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

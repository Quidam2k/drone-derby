// A player's favourite robot colours and racers live on their device (#8411),
// so every lobby they create or join starts with them: no re-tapping per game.

import type { GameKind } from './gameKinds';

const KEY = 'droneDerby.ranks.';

export function loadRanks(kind: GameKind): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY + kind) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((r): r is string => typeof r === 'string') : [];
  } catch {
    return [];
  }
}

export function saveRanks(kind: GameKind, ranks: readonly string[]): void {
  try {
    localStorage.setItem(KEY + kind, JSON.stringify(ranks));
  } catch {
    // Private mode / full storage: the ranking still reaches this game's lobby.
  }
}

/**
 * Both games' favourites in one list, for create/join calls that do not know
 * (or care) which game it is: colour ids and racer ids never overlap, and the
 * server keeps only the ones that belong to the game.
 */
export function allSavedRanks(): string[] {
  return [...loadRanks('classic'), ...loadRanks('hex')];
}

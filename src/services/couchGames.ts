// Per-game "couch controller" memory: which online games this phone plays as a
// controller while the board is on a shared TV. A couch phone skips the turn
// replay (the TV plays it) and shows the cards first.
//
// It is per GAME, not global, on purpose: the same phone is a couch controller
// in tonight's living-room game and a normal full-screen player in a game
// against friends elsewhere. The global `controllerMode` preference in
// viewSettings.ts cannot say that, and this module neither reads nor writes it.
//
// Follows viewSettings.ts / audio.ts: a module-level value, a localStorage
// mirror, and every read and write wrapped so a denied or full storage can
// never break the game. `typeof localStorage` is guarded because the vitest
// environment is node.

import { useSyncExternalStore } from 'react';

const KEY = 'dd-couch-games';

/** Oldest ids are dropped past this, so the list can't grow without bound. */
export const MAX_COUCH_GAMES = 50;

/** Game ids in insertion order — oldest first. Null until first access. */
let ids: string[] | null = null;
const listeners = new Set<() => void>();

function read(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    for (const entry of parsed) {
      if (typeof entry === 'string' && entry !== '') seen.add(entry);
    }
    return [...seen].slice(-MAX_COUCH_GAMES);
  } catch {
    // Unreadable or unparseable — an empty list is always safe.
    return [];
  }
}

function write(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Quota or access denied — fail silently.
  }
}

function load(): string[] {
  if (ids === null) ids = read();
  return ids;
}

function notify(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      // One bad listener must not stop the others.
    }
  }
}

export function isCouchGame(gameId: string | null | undefined): boolean {
  if (!gameId) return false;
  return load().includes(gameId);
}

/** Mark a game as a couch game. Re-marking moves it to the end (newest). */
export function markCouchGame(gameId: string): void {
  if (!gameId) return;
  const list = load();
  if (list[list.length - 1] === gameId) return;
  const next = list.filter((id) => id !== gameId);
  next.push(gameId);
  ids = next.slice(-MAX_COUCH_GAMES);
  write();
  notify();
}

export function unmarkCouchGame(gameId: string): void {
  const list = load();
  if (!list.includes(gameId)) return;
  ids = list.filter((id) => id !== gameId);
  write();
  notify();
}

/** Subscribe to any change above. Returns the unsubscribe. */
export function subscribeCouchGames(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** React view of one game's couch flag — re-renders when it flips. */
export function useCouchGame(gameId: string | null | undefined): boolean {
  return useSyncExternalStore(subscribeCouchGames, () => isCouchGame(gameId));
}

/** Test hook: reload from storage (or empty) and drop every listener. */
export function _resetCouchGamesForTests(): void {
  ids = read();
  listeners.clear();
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetCouchGamesForTests,
  isCouchGame,
  markCouchGame,
  MAX_COUCH_GAMES,
  subscribeCouchGames,
  unmarkCouchGame,
} from './couchGames';

const KEY = 'dd-couch-games';

interface StubStorage {
  data: Map<string, string>;
  getItem: (k: string) => string | null;
  setItem: (k: string, v: string) => void;
  removeItem: (k: string) => void;
}

function makeStorage(): StubStorage {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => (data.has(k) ? (data.get(k) as string) : null),
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

let storage: StubStorage;

function install(stub: unknown): void {
  vi.stubGlobal('localStorage', stub);
  _resetCouchGamesForTests();
}

function stored(): unknown {
  return JSON.parse(storage.data.get(KEY) ?? 'null');
}

beforeEach(() => {
  storage = makeStorage();
  install(storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mark / is / unmark', () => {
  it('is false for null, undefined, empty and unknown ids', () => {
    expect(isCouchGame(null)).toBe(false);
    expect(isCouchGame(undefined)).toBe(false);
    expect(isCouchGame('')).toBe(false);
    expect(isCouchGame('g1')).toBe(false);
  });

  it('marks and unmarks a game', () => {
    markCouchGame('g1');
    expect(isCouchGame('g1')).toBe(true);
    expect(isCouchGame('g2')).toBe(false);
    unmarkCouchGame('g1');
    expect(isCouchGame('g1')).toBe(false);
  });
});

describe('persistence', () => {
  it('writes a JSON array in insertion order', () => {
    markCouchGame('g1');
    markCouchGame('g2');
    expect(stored()).toEqual(['g1', 'g2']);
    unmarkCouchGame('g1');
    expect(stored()).toEqual(['g2']);
  });

  it('a fresh reset reads the stored list back', () => {
    markCouchGame('g1');
    markCouchGame('g2');
    _resetCouchGamesForTests();
    expect(isCouchGame('g1')).toBe(true);
    expect(isCouchGame('g2')).toBe(true);
    expect(isCouchGame('g3')).toBe(false);
  });
});

describe('cap and ordering', () => {
  it('drops the oldest ids past MAX_COUCH_GAMES', () => {
    expect(MAX_COUCH_GAMES).toBe(50);
    for (let i = 0; i < MAX_COUCH_GAMES + 3; i++) markCouchGame(`g${i}`);
    expect(isCouchGame('g0')).toBe(false);
    expect(isCouchGame('g1')).toBe(false);
    expect(isCouchGame('g2')).toBe(false);
    expect(isCouchGame('g3')).toBe(true);
    expect(isCouchGame(`g${MAX_COUCH_GAMES + 2}`)).toBe(true);
    const list = stored() as string[];
    expect(list).toHaveLength(MAX_COUCH_GAMES);
    expect(list[0]).toBe('g3');
  });

  it('re-marking moves an id to the end so it outlives older ones', () => {
    for (let i = 0; i < MAX_COUCH_GAMES; i++) markCouchGame(`g${i}`);
    markCouchGame('g0');
    expect((stored() as string[]).at(-1)).toBe('g0');
    markCouchGame('new');
    expect(isCouchGame('g0')).toBe(true);
    expect(isCouchGame('g1')).toBe(false);
    expect(isCouchGame('new')).toBe(true);
  });
});

describe('listeners', () => {
  it('notifies once per real change', () => {
    const fn = vi.fn();
    subscribeCouchGames(fn);
    markCouchGame('g1');
    expect(fn).toHaveBeenCalledTimes(1);
    markCouchGame('g2');
    expect(fn).toHaveBeenCalledTimes(2);
    markCouchGame('g1'); // moves to end: a real change
    expect(fn).toHaveBeenCalledTimes(3);
    unmarkCouchGame('g1');
    expect(fn).toHaveBeenCalledTimes(4);
  });

  it('does not notify for no-op calls', () => {
    markCouchGame('g1');
    const fn = vi.fn();
    subscribeCouchGames(fn);
    markCouchGame('g1'); // already last
    unmarkCouchGame('absent');
    expect(fn).not.toHaveBeenCalled();
  });

  it('unsubscribe stops notifications', () => {
    const fn = vi.fn();
    const off = subscribeCouchGames(fn);
    markCouchGame('g1');
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    markCouchGame('g2');
    unmarkCouchGame('g1');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('reset clears listeners', () => {
    const fn = vi.fn();
    subscribeCouchGames(fn);
    _resetCouchGamesForTests();
    markCouchGame('g1');
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('malformed storage', () => {
  it('tolerates unparseable JSON', () => {
    storage.data.set(KEY, 'not json');
    _resetCouchGamesForTests();
    expect(isCouchGame('g1')).toBe(false);
    markCouchGame('g1');
    expect(isCouchGame('g1')).toBe(true);
  });

  it('tolerates a non-array value', () => {
    storage.data.set(KEY, '{"a":1}');
    _resetCouchGamesForTests();
    expect(isCouchGame('a')).toBe(false);
    markCouchGame('g1');
    expect(stored()).toEqual(['g1']);
  });

  it('filters non-string entries', () => {
    storage.data.set(KEY, '["g1",5,null,"g2"]');
    _resetCouchGamesForTests();
    expect(isCouchGame('g1')).toBe(true);
    expect(isCouchGame('g2')).toBe(true);
    expect(isCouchGame('5')).toBe(false);
    markCouchGame('g3');
    expect(stored()).toEqual(['g1', 'g2', 'g3']);
  });
});

describe('storage failures', () => {
  it('a throwing getItem never throws out of the API', () => {
    install({
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {},
    });
    expect(() => isCouchGame('g1')).not.toThrow();
    expect(isCouchGame('g1')).toBe(false);
    expect(() => markCouchGame('g1')).not.toThrow();
    expect(isCouchGame('g1')).toBe(true);
  });

  it('a throwing setItem never throws and the in-memory state still works', () => {
    install({
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    });
    const fn = vi.fn();
    subscribeCouchGames(fn);
    expect(() => markCouchGame('g1')).not.toThrow();
    expect(isCouchGame('g1')).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(() => unmarkCouchGame('g1')).not.toThrow();
    expect(isCouchGame('g1')).toBe(false);
  });
});

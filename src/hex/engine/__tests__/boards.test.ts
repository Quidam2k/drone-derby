import { describe, expect, it } from 'vitest';
import type { Hex } from '../types';
import { allHexes, flagAt, inBounds, slabHex, spawnPos, tileAt } from '../board';
import { FIRST_MEADOW, HEX_BOARDS } from '../boards';
import { handSize } from '../deck';
import { hexKey, sameHex } from '../hex';
import { createGame } from '../setup';

const ids = (n: number) => ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, n);

describe('FIRST_MEADOW', () => {
  it('is registered in HEX_BOARDS', () => {
    expect(HEX_BOARDS).toContain(FIRST_MEADOW);
    expect(FIRST_MEADOW.name).toBe('First Meadow');
  });

  it('is a 12 x 10 slab: 120 cells', () => {
    expect(Object.keys(FIRST_MEADOW.cells)).toHaveLength(120);
    expect(allHexes(FIRST_MEADOW)).toHaveLength(120);
    // corners of the odd-q slab are on, the hexes just beyond are off
    for (const [col, row] of [[0, 0], [11, 0], [0, 9], [11, 9]]) {
      expect(inBounds(FIRST_MEADOW, slabHex(col, row)), `${col},${row}`).toBe(true);
    }
    expect(inBounds(FIRST_MEADOW, slabHex(12, 0))).toBe(false);
    expect(inBounds(FIRST_MEADOW, slabHex(0, 10))).toBe(false);
    expect(inBounds(FIRST_MEADOW, slabHex(0, -1))).toBe(false);
  });

  it('has six spawns numbered 1-6 along the south edge', () => {
    const spawns = Object.entries(FIRST_MEADOW.cells).flatMap(([key, t]) =>
      t.kind === 'spawn' ? [{ key, n: t.n }] : [],
    );
    expect(spawns.map((s) => s.n).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect([1, 2, 3, 4, 5, 6].map((n) => spawnPos(FIRST_MEADOW, n))).toEqual([
      slabHex(5, 9),
      slabHex(6, 9),
      slabHex(3, 9),
      slabHex(8, 9),
      slabHex(1, 9),
      slabHex(10, 9),
    ]);
    // pinned axial values of the odd-q layout
    expect(spawnPos(FIRST_MEADOW, 1)).toEqual({ q: 5, r: 7 });
    expect(spawnPos(FIRST_MEADOW, 6)).toEqual({ q: 10, r: 4 });
    expect(spawnPos(FIRST_MEADOW, 7)).toBeNull();
  });

  it('has flags 1-3, all checkpoint tiles, in the pinned places', () => {
    const flags = Object.values(FIRST_MEADOW.cells)
      .flatMap((t) => (t.kind === 'checkpoint' ? [t.n] : []))
      .sort();
    expect(flags).toEqual([1, 2, 3]);
    expect(flagAt(FIRST_MEADOW, slabHex(9, 3))).toBe(1);
    expect(flagAt(FIRST_MEADOW, slabHex(2, 1))).toBe(2);
    expect(flagAt(FIRST_MEADOW, slabHex(6, 5))).toBe(3);
    expect(FIRST_MEADOW.flags ?? []).toEqual([]);
  });

  it('has four pits and two wrenches, none overwriting a spawn or a flag', () => {
    const kinds = Object.values(FIRST_MEADOW.cells).map((t) => t.kind);
    expect(kinds.filter((k) => k === 'pit')).toHaveLength(4);
    expect(kinds.filter((k) => k === 'wrench')).toHaveLength(2);
    // spawn + checkpoint + pit + wrench + floor account for every cell
    const special = kinds.filter((k) => k !== 'floor');
    expect(special).toHaveLength(6 + 3 + 4 + 2);
  });

  it('every wall stands on a real cell, with a side 0-5 and no one-way flag', () => {
    expect(FIRST_MEADOW.walls).toHaveLength(6);
    for (const w of FIRST_MEADOW.walls) {
      expect(inBounds(FIRST_MEADOW, w), `wall ${hexKey(w)}`).toBe(true);
      expect([0, 1, 2, 3, 4, 5]).toContain(w.side);
      expect(w.oneWay).toBeUndefined();
    }
  });

  it('every spawn, flag and pit hex is distinct (nothing stacked)', () => {
    const seen = new Set<string>();
    for (const [key, t] of Object.entries(FIRST_MEADOW.cells)) {
      if (t.kind === 'floor') continue;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
  });

  it('has no board lasers, pushers, crushers or flamers', () => {
    expect(FIRST_MEADOW.lasers ?? []).toEqual([]);
    expect(FIRST_MEADOW.pushers ?? []).toEqual([]);
    expect(FIRST_MEADOW.crushers ?? []).toEqual([]);
    expect(FIRST_MEADOW.flamers ?? []).toEqual([]);
  });
});

describe('createGame on FIRST_MEADOW', () => {
  it.each([2, 3, 4, 5, 6])('sets up %i players, one per numbered spawn', (n) => {
    const game = createGame(FIRST_MEADOW, ids(n), 42);
    expect(game.racers).toHaveLength(n);
    game.racers.forEach((r, i) => {
      expect(r.player).toBe(ids(n)[i]);
      expect(r.pos).toEqual(spawnPos(FIRST_MEADOW, i + 1));
      expect(r.archive).toEqual(r.pos);
      expect(r.archive).not.toBe(r.pos); // never aliased
      expect(r.facing).toBe(0);
      expect(r.damage).toBe(0);
      expect(r.lives).toBe(3);
      expect(r.checkpoints).toBe(0);
      expect(tileAt(FIRST_MEADOW, r.pos)).toEqual({ kind: 'spawn', n: i + 1 });
    });
    // all on different hexes
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        expect(sameHex(game.racers[i].pos, game.racers[j].pos)).toBe(false);
      }
    }
    // everyone holds a full hand; the shared 84-card deck is whole
    for (const r of game.racers) expect(game.hands[r.player]).toHaveLength(handSize(0));
    const inHands = Object.values(game.hands).reduce((c, h) => c + h.length, 0);
    expect(inHands).toBe(9 * n);
    expect(game.deck.drawPile.length + game.deck.discardPile.length + inHands).toBe(84);
    expect(game.turn).toBe(1);
    expect(game.startPlayerIndex).toBe(0);
    expect(game.winner).toBeNull();
  });

  it('seat i takes spawn i+1 even for six players: the spawn list order, not geometry', () => {
    const game = createGame(FIRST_MEADOW, ids(6), 1);
    const expected: Hex[] = [slabHex(5, 9), slabHex(6, 9), slabHex(3, 9), slabHex(8, 9), slabHex(1, 9), slabHex(10, 9)];
    expect(game.racers.map((r) => r.pos)).toEqual(expected);
  });

  it('throws for a seventh player (no spawn 7), duplicate ids, or nobody', () => {
    expect(() => createGame(FIRST_MEADOW, [...ids(6), 'g'], 1)).toThrow('no spawn 7');
    expect(() => createGame(FIRST_MEADOW, ['a', 'a'], 1)).toThrow('duplicate');
    expect(() => createGame(FIRST_MEADOW, [], 1)).toThrow('at least one player');
  });

  it('is deterministic in (board, players, seed) and the seed changes the deal', () => {
    const one = createGame(FIRST_MEADOW, ids(3), 7);
    expect(createGame(FIRST_MEADOW, ids(3), 7)).toEqual(one);
    expect(createGame(FIRST_MEADOW, ids(3), 8).hands).not.toEqual(one.hands);
  });
});

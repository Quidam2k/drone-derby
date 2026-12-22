import { describe, expect, it } from 'vitest';
import type { Hex, HexBoardDef } from '../types';
import { allHexes, flagAt, inBounds, lineOfFire, slabHex, spawnPos, tileAt, wallBlocked } from '../board';
import { ANT_TRAILS, FIRST_MEADOW, HEDGE_GARDEN, HEX_BOARDS, HEX_COURSE_INFO, MILLPOND } from '../boards';
import { handSize } from '../deck';
import { hexKey, neighbors, opposite, parseKey, sameHex, step } from '../hex';
import { createGame } from '../setup';
import { validateBoard, walkable } from '../validate';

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

// ---------------------------------------------------------------------------
// H5a: the element courses, and the promises every starter course keeps.

const count = (board: HexBoardDef, kind: string) =>
  Object.values(board.cells).filter((t) => t.kind === kind).length;

describe('ANT_TRAILS', () => {
  it('is the second course, a 12 x 10 slab with the same six spawns as First Meadow', () => {
    expect(HEX_BOARDS[1]).toBe(ANT_TRAILS);
    expect(ANT_TRAILS.name).toBe('Ant Trails');
    expect(Object.keys(ANT_TRAILS.cells)).toHaveLength(120);
    for (let n = 1; n <= 6; n++) {
      expect(spawnPos(ANT_TRAILS, n)).toEqual(spawnPos(FIRST_MEADOW, n));
    }
  });

  it('has flags 1-3 in the pinned places', () => {
    expect(flagAt(ANT_TRAILS, slabHex(2, 2))).toBe(1);
    expect(flagAt(ANT_TRAILS, slabHex(10, 3))).toBe(2);
    expect(flagAt(ANT_TRAILS, slabHex(4, 7))).toBe(3);
    expect(count(ANT_TRAILS, 'checkpoint')).toBe(3);
  });

  it('shows belts and gears: three ant columns (one express) and two gears', () => {
    const belts = Object.values(ANT_TRAILS.cells).flatMap((t) => (t.kind === 'conveyor' ? [t] : []));
    expect(belts).toHaveLength(14);
    expect(belts.filter((b) => b.express)).toHaveLength(4);
    expect(new Set(belts.map((b) => b.dir))).toEqual(new Set([0, 2, 3]));
    expect(count(ANT_TRAILS, 'gear')).toBe(2);
    expect(count(ANT_TRAILS, 'pit')).toBe(2);
    expect(count(ANT_TRAILS, 'wrench')).toBe(2);
  });

  it('the long trail is one straight line: each belt carries onto the next, then the gear', () => {
    let pos = slabHex(1, 3);
    for (let i = 0; i < 7; i++) {
      expect(tileAt(ANT_TRAILS, pos), `step ${i}`).toEqual({ kind: 'conveyor', dir: 2, express: false });
      pos = step(pos, 2);
    }
    expect(tileAt(ANT_TRAILS, pos)).toEqual({ kind: 'gear', cw: false });
  });

  it('the express column runs south onto a gear', () => {
    let pos = slabHex(6, 0);
    for (let i = 0; i < 4; i++) {
      expect(tileAt(ANT_TRAILS, pos)).toEqual({ kind: 'conveyor', dir: 3, express: true });
      pos = step(pos, 3);
    }
    expect(tileAt(ANT_TRAILS, pos)).toEqual({ kind: 'gear', cw: true });
  });

  it('no belt carries a racer off the board or into a pit', () => {
    for (const [key, t] of Object.entries(ANT_TRAILS.cells)) {
      if (t.kind !== 'conveyor') continue;
      const to = tileAt(ANT_TRAILS, step(parseKey(key), t.dir));
      expect(to, key).toBeDefined();
      expect(to!.kind, key).not.toBe('pit');
    }
  });
});

describe('MILLPOND', () => {
  it('is the third course, a 12 x 10 slab with the same six spawns as First Meadow', () => {
    expect(HEX_BOARDS[2]).toBe(MILLPOND);
    expect(MILLPOND.name).toBe('Millpond');
    expect(Object.keys(MILLPOND.cells)).toHaveLength(120);
    for (let n = 1; n <= 6; n++) {
      expect(spawnPos(MILLPOND, n)).toEqual(spawnPos(FIRST_MEADOW, n));
    }
  });

  it('has flags 1-3 in the pinned places', () => {
    expect(flagAt(MILLPOND, slabHex(3, 1))).toBe(1);
    expect(flagAt(MILLPOND, slabHex(10, 2))).toBe(2);
    expect(flagAt(MILLPOND, slabHex(10, 7))).toBe(3);
    expect(count(MILLPOND, 'checkpoint')).toBe(3);
  });

  it('shows water with a current, a whirlpool, pushers, board lasers and a portal pair', () => {
    const water = Object.values(MILLPOND.cells).flatMap((t) => (t.kind === 'water' ? [t] : []));
    expect(water.filter((w) => w.current === 2)).toHaveLength(7);
    expect(water.filter((w) => w.current === undefined)).toHaveLength(6);
    expect(count(MILLPOND, 'whirlpool')).toBe(1);
    expect(MILLPOND.pushers).toHaveLength(2);
    expect(MILLPOND.lasers).toHaveLength(2);
    expect(count(MILLPOND, 'portal')).toBe(2);
    expect(count(MILLPOND, 'pit')).toBe(4);
    expect(count(MILLPOND, 'wrench')).toBe(2);
  });

  it('the stream is one straight line that empties into still water, never off the board', () => {
    let pos = slabHex(0, 2);
    for (let i = 0; i < 7; i++) {
      expect(tileAt(MILLPOND, pos), `step ${i}`).toEqual({ kind: 'water', current: 2 });
      pos = step(pos, 2);
    }
    expect(tileAt(MILLPOND, pos)).toEqual({ kind: 'water' });
    // the whirlpool is ringed by the pond
    for (const n of neighbors(slabHex(8, 5))) expect(tileAt(MILLPOND, n)?.kind).toBe('water');
  });

  it('both pushers shove off the bank into the pond, not into a pit', () => {
    for (const p of MILLPOND.pushers!) {
      expect(tileAt(MILLPOND, p.pos)?.kind).toBe('floor');
      expect(tileAt(MILLPOND, step(p.pos, p.facing))?.kind).toBe('water');
    }
  });

  it('both Magic Missile beams cross flag 3 and neither reaches a spawn', () => {
    const flag3 = slabHex(10, 7);
    for (const l of MILLPOND.lasers!) {
      const cells = [l.pos, ...lineOfFire(MILLPOND, l.pos, l.facing, () => false).path];
      expect(cells.some((c) => sameHex(c, flag3)), hexKey(l.pos)).toBe(true);
      for (const c of cells) expect(tileAt(MILLPOND, c)?.kind, hexKey(c)).not.toBe('spawn');
    }
  });
});

describe('HEDGE_GARDEN', () => {
  const centre = slabHex(6, 4);

  it('puts the last flag in the middle of the garden', () => {
    expect(flagAt(HEDGE_GARDEN, slabHex(1, 2))).toBe(1);
    expect(flagAt(HEDGE_GARDEN, slabHex(11, 3))).toBe(2);
    expect(flagAt(HEDGE_GARDEN, centre)).toBe(3);
  });

  it('the ant ring is one closed loop of twelve belts round the garden', () => {
    const start = { q: centre.q, r: centre.r - 2 };
    const seen = new Set<string>();
    let pos: Hex = start;
    do {
      const t = tileAt(HEDGE_GARDEN, pos);
      if (t?.kind !== 'conveyor') throw new Error(`no belt at ${hexKey(pos)}`);
      seen.add(hexKey(pos));
      pos = step(pos, t.dir);
    } while (!sameHex(pos, start) && seen.size < 20);
    expect(seen.size).toBe(12);
  });

  it('opens at three gates; the south stile lets you out but not in', () => {
    const inner = neighbors(centre);
    const entries = inner.flatMap((h, f) =>
      ([0, 1, 2, 3, 4, 5] as const).flatMap((side) => {
        const outside = step(h, side);
        if (tileAt(HEDGE_GARDEN, outside)?.kind !== 'conveyor') return [];
        return wallBlocked(HEDGE_GARDEN, outside, opposite(side)) ? [] : [f];
      }),
    );
    expect(entries).toEqual([0, 2, 4]);
    expect(wallBlocked(HEDGE_GARDEN, inner[3], 3)).toBe(false);
  });
});

/** Hexes a racer can walk to from `from`: walls block, pits are never entered. */
describe.each(HEX_BOARDS.map((b) => [b.name, b] as const))('starter course %s', (_name, board) => {
  it('validates clean', () => {
    expect(validateBoard(board)).toEqual({ errors: [], warnings: [] });
  });

  it('has a picker entry with a level', () => {
    expect(['easy', 'medium', 'hard']).toContain(HEX_COURSE_INFO[board.name]?.level);
    expect(HEX_COURSE_INFO[board.name].blurb.length).toBeGreaterThan(0);
  });

  it.each([2, 3, 4, 5, 6])('createGame seats %i players on their spawns', (n) => {
    const game = createGame(board, ids(n), 9);
    expect(game.racers.map((r) => r.pos)).toEqual(ids(n).map((_, i) => spawnPos(board, i + 1)));
  });

  it('every flag can be walked to from every spawn, and from every other flag', () => {
    const flags = allHexes(board).filter((h) => flagAt(board, h) !== null);
    expect(flags.length).toBeGreaterThan(0);
    const starts = [1, 2, 3, 4, 5, 6].map((n) => spawnPos(board, n)!).concat(flags);
    for (const start of starts) {
      const reach = walkable(board, start);
      for (const flag of flags) {
        expect(reach.has(hexKey(flag)), `${hexKey(start)} -> flag ${flagAt(board, flag)}`).toBe(true);
      }
    }
  });

  it('every laser emitter and pusher stands on plain floor', () => {
    const devices = [...(board.lasers ?? []), ...(board.pushers ?? [])].map((d) => hexKey(d.pos));
    for (const key of devices) expect(board.cells[key].kind, key).toBe('floor');
  });
});

describe('HEX_BOARDS', () => {
  it('is First Meadow, Ant Trails, Millpond, Hedge Garden', () => {
    expect(HEX_BOARDS.map((b) => b.name)).toEqual(['First Meadow', 'Ant Trails', 'Millpond', 'Hedge Garden']);
  });
});

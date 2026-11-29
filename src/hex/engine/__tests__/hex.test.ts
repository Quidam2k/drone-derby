import { describe, expect, it } from 'vitest';
import {
  FACINGS,
  FACING_VECTORS,
  distance,
  hexKey,
  neighbors,
  opposite,
  parseKey,
  rotate,
  sameHex,
  step,
  turnBetween,
} from '../hex';
import type { Facing, Hex } from '../types';

describe('rotate', () => {
  it('wraps forwards and backwards', () => {
    expect(rotate(0, 1)).toBe(1);
    expect(rotate(5, 1)).toBe(0);
    expect(rotate(0, -1)).toBe(5);
    expect(rotate(2, 4)).toBe(0);
    expect(rotate(3, -4)).toBe(5);
  });

  it('handles large positive and negative turn counts', () => {
    expect(rotate(0, -13)).toBe(5); // -13 mod 6 = 5
    expect(rotate(2, -13)).toBe(1);
    expect(rotate(0, 600)).toBe(0);
    expect(rotate(1, 600)).toBe(1);
    expect(rotate(4, 601)).toBe(5);
    expect(rotate(0, -600)).toBe(0);
  });

  it('six single turns is the identity for every facing', () => {
    for (const f of FACINGS) {
      let cur: Facing = f;
      for (let i = 0; i < 6; i++) cur = rotate(cur, 1);
      expect(cur).toBe(f);
      let ccw: Facing = f;
      for (let i = 0; i < 6; i++) ccw = rotate(ccw, -1);
      expect(ccw).toBe(f);
    }
  });

  it('always returns a valid facing', () => {
    for (const f of FACINGS) {
      for (let t = -20; t <= 20; t++) {
        expect(FACINGS).toContain(rotate(f, t));
      }
    }
  });
});

describe('opposite', () => {
  it('equals rotate by 3', () => {
    for (const f of FACINGS) {
      expect(opposite(f)).toBe(rotate(f, 3));
    }
  });

  it('is an involution that never returns the same facing', () => {
    for (const f of FACINGS) {
      expect(opposite(opposite(f))).toBe(f);
      expect(opposite(f)).not.toBe(f);
    }
  });
});

describe('FACING_VECTORS', () => {
  it('matches the clockwise axial table', () => {
    expect(FACING_VECTORS[0]).toEqual({ q: 0, r: -1 });
    expect(FACING_VECTORS[1]).toEqual({ q: 1, r: -1 });
    expect(FACING_VECTORS[2]).toEqual({ q: 1, r: 0 });
    expect(FACING_VECTORS[3]).toEqual({ q: 0, r: 1 });
    expect(FACING_VECTORS[4]).toEqual({ q: -1, r: 1 });
    expect(FACING_VECTORS[5]).toEqual({ q: -1, r: 0 });
  });

  it('sums to zero', () => {
    const sum = FACINGS.reduce(
      (acc, f) => ({ q: acc.q + FACING_VECTORS[f].q, r: acc.r + FACING_VECTORS[f].r }),
      { q: 0, r: 0 },
    );
    expect(sum).toEqual({ q: 0, r: 0 });
  });

  it('opposite facings are negatives of each other', () => {
    for (const f of FACINGS) {
      const v = FACING_VECTORS[f];
      const o = FACING_VECTORS[opposite(f)];
      expect(o.q + v.q).toBe(0);
      expect(o.r + v.r).toBe(0);
    }
  });
});

describe('step', () => {
  it('moves by the facing vector', () => {
    expect(step({ q: 3, r: -2 }, 0)).toEqual({ q: 3, r: -3 });
    expect(step({ q: 3, r: -2 }, 2)).toEqual({ q: 4, r: -2 });
    expect(step({ q: 3, r: -2 }, 4)).toEqual({ q: 2, r: -1 });
  });

  it('step then step opposite returns home for every facing', () => {
    const home: Hex = { q: 2, r: -5 };
    for (const f of FACINGS) {
      expect(step(step(home, f), opposite(f))).toEqual(home);
    }
  });

  it('does not mutate its input', () => {
    const pos: Hex = { q: 1, r: 1 };
    for (const f of FACINGS) {
      const out = step(pos, f);
      expect(pos).toEqual({ q: 1, r: 1 });
      expect(out).not.toBe(pos);
    }
  });
});

describe('neighbors', () => {
  const origin: Hex = { q: 4, r: -3 };

  it('returns six distinct hexes', () => {
    const ns = neighbors(origin);
    expect(ns).toHaveLength(6);
    expect(new Set(ns.map(hexKey)).size).toBe(6);
  });

  it('are all at distance 1 and never include the origin', () => {
    for (const n of neighbors(origin)) {
      expect(distance(origin, n)).toBe(1);
      expect(sameHex(n, origin)).toBe(false);
    }
  });

  it('are in facing order', () => {
    const ns = neighbors(origin);
    FACINGS.forEach((f, i) => {
      expect(ns[i]).toEqual(step(origin, f));
    });
  });

  it('walking one step in each facing 0..5 returns to the start', () => {
    let pos: Hex = origin;
    for (const f of FACINGS) pos = step(pos, f);
    expect(pos).toEqual(origin);
  });
});

describe('distance', () => {
  const samples: Hex[] = [
    { q: 0, r: 0 },
    { q: 3, r: -1 },
    { q: -4, r: 2 },
    { q: 5, r: 5 },
    { q: -2, r: -6 },
  ];

  it('is zero on self', () => {
    for (const a of samples) expect(distance(a, a)).toBe(0);
  });

  it('is symmetric', () => {
    for (const a of samples) {
      for (const b of samples) {
        expect(distance(a, b)).toBe(distance(b, a));
      }
    }
  });

  it('equals n after n straight steps in every facing', () => {
    for (const f of FACINGS) {
      for (let n = 0; n <= 7; n++) {
        const start: Hex = { q: -1, r: 2 };
        let pos = start;
        for (let i = 0; i < n; i++) pos = step(pos, f);
        expect(distance(start, pos)).toBe(n);
      }
    }
  });

  it('matches known non-straight distances', () => {
    expect(distance({ q: 0, r: 0 }, { q: 1, r: 1 })).toBe(2);
    expect(distance({ q: 0, r: 0 }, { q: 2, r: -1 })).toBe(2);
    expect(distance({ q: 0, r: 0 }, { q: 3, r: -3 })).toBe(3);
  });
});

describe('hexKey / parseKey', () => {
  it('formats as "q,r"', () => {
    expect(hexKey({ q: 3, r: -2 })).toBe('3,-2');
  });

  it('round-trips including negative and zero coordinates', () => {
    const cases: Hex[] = [
      { q: 0, r: 0 },
      { q: 5, r: 7 },
      { q: -3, r: 4 },
      { q: 3, r: -4 },
      { q: -12, r: -9 },
    ];
    for (const h of cases) {
      expect(parseKey(hexKey(h))).toEqual(h);
    }
  });
});

describe('sameHex', () => {
  it('compares both coordinates', () => {
    expect(sameHex({ q: 1, r: 2 }, { q: 1, r: 2 })).toBe(true);
    expect(sameHex({ q: 1, r: 2 }, { q: 2, r: 1 })).toBe(false);
    expect(sameHex({ q: 1, r: 2 }, { q: 1, r: 3 })).toBe(false);
    expect(sameHex({ q: 1, r: 2 }, { q: 0, r: 2 })).toBe(false);
  });
});

describe('turnBetween', () => {
  it('is within -2..3 for all 36 pairs', () => {
    for (const a of FACINGS) {
      for (const b of FACINGS) {
        const t = turnBetween(a, b);
        expect(t).toBeGreaterThanOrEqual(-2);
        expect(t).toBeLessThanOrEqual(3);
      }
    }
  });

  it('is 0 for the same facing and 3 for opposites', () => {
    for (const f of FACINGS) {
      expect(turnBetween(f, f)).toBe(0);
      expect(turnBetween(f, opposite(f))).toBe(3);
    }
  });

  it('takes the short way round', () => {
    expect(turnBetween(0, 1)).toBe(1);
    expect(turnBetween(0, 2)).toBe(2);
    expect(turnBetween(0, 4)).toBe(-2);
    expect(turnBetween(0, 5)).toBe(-1);
    expect(turnBetween(5, 0)).toBe(1);
  });

  it('rotate(from, turnBetween(from, to)) === to for all 36 pairs', () => {
    for (const a of FACINGS) {
      for (const b of FACINGS) {
        expect(rotate(a, turnBetween(a, b))).toBe(b);
      }
    }
  });
});

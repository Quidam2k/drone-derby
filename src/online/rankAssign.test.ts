import { describe, expect, it } from 'vitest';
import { assignByRank, ordinal, toggleRank } from './rankAssign';

const COLOURS = ['red', 'yellow', 'green', 'purple', 'silver', 'blue'];

describe('assignByRank (#8411)', () => {
  it('is deterministic in (seats, pool, seed)', () => {
    const seats = [{ ranks: ['red', 'blue'] }, { ranks: ['red'] }, {}];
    expect(assignByRank(seats, COLOURS, 42)).toEqual(assignByRank(seats, COLOURS, 42));
  });

  it('deals one distinct pool item per seat', () => {
    for (let seed = 0; seed < 50; seed++) {
      const out = assignByRank([{ ranks: ['red'] }, { ranks: ['red'] }, {}, {}, {}, {}], COLOURS, seed);
      expect(out).toHaveLength(6);
      expect(new Set(out).size).toBe(6);
      for (const c of out) expect(COLOURS).toContain(c);
    }
  });

  it('gives everyone their first choice when nobody clashes', () => {
    const seats = [{ ranks: ['blue'] }, { ranks: ['green', 'red'] }, { ranks: ['silver'] }];
    for (let seed = 0; seed < 20; seed++) {
      expect(assignByRank(seats, COLOURS, seed)).toEqual(['blue', 'green', 'silver']);
    }
  });

  it('settles a clash fairly at random, and the loser gets their second choice', () => {
    const seats = [{ ranks: ['red', 'blue'] }, { ranks: ['red', 'green'] }];
    let firstWins = 0;
    for (let seed = 0; seed < 200; seed++) {
      const [a, b] = assignByRank(seats, COLOURS, seed);
      if (a === 'red') {
        firstWins++;
        expect(b).toBe('green');
      } else {
        expect([a, b]).toEqual(['blue', 'red']);
      }
    }
    // Neither seat (so neither join order) is favoured.
    expect(firstWins).toBeGreaterThan(60);
    expect(firstWins).toBeLessThan(140);
  });

  it('fills unranked seats from what is left, never from a ranked pick', () => {
    for (let seed = 0; seed < 50; seed++) {
      const out = assignByRank([{}, { ranks: ['purple'] }, { ranks: null }], COLOURS, seed);
      expect(out[1]).toBe('purple');
      expect(out[0]).not.toBe('purple');
      expect(out[2]).not.toBe('purple');
    }
  });

  it('keeps fixed seats, and a latecomer whose first choice is held gets their next', () => {
    const out = assignByRank(
      [{ fixed: 'red', ranks: ['blue'] }, { fixed: 'green' }, { ranks: ['red', 'green', 'yellow'] }],
      COLOURS,
      7,
    );
    expect(out).toEqual(['red', 'green', 'yellow']);
  });

  it('ignores ranked entries outside the pool, and repeats', () => {
    const out = assignByRank([{ ranks: ['gold', 'gold', 'yellow'] }], COLOURS, 1);
    expect(out).toEqual(['yellow']);
  });

  it('works on numbers too', () => {
    expect(assignByRank([{ ranks: [5] }, { ranks: [5, 0] }, { fixed: 3 }], [0, 1, 2, 3, 4, 5], 3)).toHaveLength(3);
  });

  it('refuses impossible deals', () => {
    expect(() => assignByRank([{}, {}, {}], ['a', 'b'], 1)).toThrow(/More players than choices/);
    expect(() => assignByRank([{ fixed: 'red' }, { fixed: 'red' }], COLOURS, 1)).toThrow(/dealt twice/);
    expect(() => assignByRank([{ fixed: 'gold' }], COLOURS, 1)).toThrow(/not one of the choices/);
  });
});

describe('toggleRank', () => {
  it('appends an unranked item and removes a ranked one, closing the gap', () => {
    expect(toggleRank(['red', 'blue'], 'green')).toEqual(['red', 'blue', 'green']);
    expect(toggleRank(['red', 'blue', 'green'], 'red')).toEqual(['blue', 'green']);
    expect(toggleRank([], 'red')).toEqual(['red']);
  });
});

describe('ordinal', () => {
  it('says places the way players do', () => {
    expect([1, 2, 3, 4, 10, 11, 12, 13, 21, 22].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '10th', '11th', '12th', '13th', '21st', '22nd',
    ]);
  });
});

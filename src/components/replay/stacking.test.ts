import { describe, expect, it } from 'vitest';
import { stackIndex } from './stacking';

const at = (x: number, visible = true) => ({ x, visible });
const same = (a: { x: number }, b: { x: number }) => a.x === b.x;

describe('stackIndex (#8405)', () => {
  it('counts earlier visible items on the same square', () => {
    const items = [at(1), at(2), at(1), at(1)];
    expect(items.map((_, i) => stackIndex(items, i, same))).toEqual([0, 0, 1, 2]);
  });

  it('ignores hidden items, so a destroyed robot leaves no gap', () => {
    const items = [at(1, false), at(1)];
    expect(stackIndex(items, 1, same)).toBe(0);
  });
});

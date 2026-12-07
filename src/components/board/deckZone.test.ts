import { describe, expect, it } from 'vitest';
import { isAltDeckZone } from './deckZone';

describe('isAltDeckZone', () => {
  it('lays 4x4 blocks in a checker', () => {
    expect(isAltDeckZone(0, 0)).toBe(false);
    expect(isAltDeckZone(3, 3)).toBe(false);
    expect(isAltDeckZone(4, 0)).toBe(true);
    expect(isAltDeckZone(0, 7)).toBe(true);
    expect(isAltDeckZone(4, 4)).toBe(false);
    expect(isAltDeckZone(11, 0)).toBe(false);
  });
});

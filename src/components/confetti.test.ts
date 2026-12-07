import { describe, expect, it } from 'vitest';
import { confettiPieces } from './Confetti';

describe('confettiPieces', () => {
  it('is deterministic for a seed and stays inside its ranges', () => {
    const a = confettiPieces(7, 40, ['#fff', '#000']);
    expect(a).toEqual(confettiPieces(7, 40, ['#fff', '#000']));
    expect(a).toHaveLength(40);
    for (const p of a) {
      expect(p.left).toBeGreaterThanOrEqual(0);
      expect(p.left).toBeLessThan(100);
      expect(p.duration).toBeGreaterThanOrEqual(2.6);
      expect(p.duration).toBeLessThan(4.2);
      expect(['#fff', '#000']).toContain(p.color);
    }
  });

  it('falls back to the default palette when given no colours', () => {
    expect(confettiPieces(1, 5, []).every((p) => p.color.startsWith('#'))).toBe(true);
  });
});

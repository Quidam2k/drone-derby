import { describe, expect, it } from 'vitest';
import { FACINGS } from '../engine';
import { edgeMidpoint, facingVector, hexToWorld, nearestFacing } from './hexLayout';

describe('nearestFacing', () => {
  const centre = hexToWorld({ q: 3, r: 2 });

  it('names the side whose edge midpoint the point sits on', () => {
    for (const f of FACINGS) {
      expect(nearestFacing(centre, edgeMidpoint({ q: 3, r: 2 }, f))).toBe(f);
    }
  });

  it('picks the nearer side for a point between two sides', () => {
    for (const f of FACINGS) {
      const a = facingVector(f);
      const b = facingVector(((f + 1) % 6) as typeof f);
      // 70% of the way towards side f from the bisector: still side f.
      const p = { x: centre.x + 0.3 * (0.7 * a.x + 0.3 * b.x), z: centre.z + 0.3 * (0.7 * a.z + 0.3 * b.z) };
      expect(nearestFacing(centre, p)).toBe(f);
    }
  });

  it('gives facing 0 (north) for the centre itself', () => {
    expect(nearestFacing(centre, centre)).toBe(0);
  });

  it('north is up the screen (negative z)', () => {
    expect(nearestFacing({ x: 0, z: 0 }, { x: 0, z: -1 })).toBe(0);
    expect(nearestFacing({ x: 0, z: 0 }, { x: 0, z: 1 })).toBe(3);
  });
});

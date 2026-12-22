import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARROW, arrowOutline, facingArrow } from './facingArrow';

describe('the facing arrow (asg 19192)', () => {
  it('points along -Z, the way a rig faces, and turns with it', () => {
    const rig = new THREE.Group();
    rig.add(facingArrow(0xff0000));
    const box = () => new THREE.Box3().setFromObject(rig);
    expect(box().max.z).toBeLessThan(0);
    expect(box().min.z).toBeLessThanOrEqual(-ARROW.to);
    rig.rotation.y = -Math.PI / 2; // east
    expect(box().min.x).toBeGreaterThan(0);
    expect(box().max.x).toBeGreaterThanOrEqual(ARROW.to);
  });

  it('has a dark edge of the same width on every side', () => {
    const inner = arrowOutline(ARROW);
    const outer = arrowOutline(ARROW, ARROW.edge);
    inner.forEach((a, i) => {
      const b = inner[(i + 1) % 4];
      const o = outer[i];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      // Distance from the grown corner to the side it belongs to, outward.
      expect(((o[1] - a[1]) * dx - (o[0] - a[0]) * dy) / Math.hypot(dx, dy)).toBeCloseTo(ARROW.edge, 6);
    });
  });

  it('writes no depth, so it neither hides a racer nor casts contact shade', () => {
    facingArrow(0xffffff).traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) expect([m.transparent, m.depthWrite]).toEqual([true, false]);
    });
  });
});

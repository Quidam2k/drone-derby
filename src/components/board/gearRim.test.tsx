// #8393: a gear's turn direction is drawn in the tile's corners as well as the
// centre, so a robot standing on the gear cannot hide it.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { GearSprite } from './sprites';

describe('gear rim arrows (2D)', () => {
  it('draws four corner arrows for a clockwise and a counter-clockwise gear', () => {
    for (const cw of [true, false]) {
      const html = renderToStaticMarkup(<GearSprite cw={cw} />);
      expect(html.match(/data-testid="gear-rim-arrow"/g)).toHaveLength(4);
    }
  });

  it('the counter-clockwise gear is the clockwise drawing mirrored', () => {
    expect(renderToStaticMarkup(<GearSprite cw={false} />)).toContain('matrix(-1 0 0 1 52 0)');
    expect(renderToStaticMarkup(<GearSprite cw />)).not.toContain('matrix(-1 0 0 1 52 0)');
  });

  it('keeps every arrow inside the 52x52 tile', () => {
    const html = renderToStaticMarkup(<GearSprite cw />);
    const nums = [...html.matchAll(/gear-rim-arrow.*?<\/g>/g)].flatMap((m) =>
      [...m[0].matchAll(/-?\d+\.\d+/g)].map((n) => parseFloat(n[0])),
    );
    expect(nums.length).toBeGreaterThan(0);
    expect(Math.min(...nums.filter((n) => n < 60))).toBeGreaterThanOrEqual(-0.5);
    expect(Math.max(...nums.filter((n) => n < 60))).toBeLessThanOrEqual(52.5);
  });
});

describe('gear chevron yaw (3D)', () => {
  it('points a chevron along the turn: clockwise at t=PI/4 heads (-sin t, cos t), counter-clockwise the opposite', async () => {
    const { gearChevronYaw } = await import('../board3d/boardMesh');
    // A chevron points -Z at yaw 0, so its heading at yaw y is (-sin y, -cos y) in x,z.
    const heading = (y: number) => [-Math.sin(y), -Math.cos(y)];
    const t = Math.PI / 4;
    const cw = heading(gearChevronYaw(true, t));
    expect(cw[0]).toBeCloseTo(-Math.sin(t));
    expect(cw[1]).toBeCloseTo(Math.cos(t));
    const ccw = heading(gearChevronYaw(false, t));
    expect(ccw[0]).toBeCloseTo(Math.sin(t));
    expect(ccw[1]).toBeCloseTo(-Math.cos(t));
  });
});
